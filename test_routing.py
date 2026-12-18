"""可复现的校园路网、时窗和天气测试；实况解析用隔离响应，不请求网络。"""
import io
import json
import unittest
from copy import deepcopy
from datetime import datetime, timedelta
from itertools import product
from unittest.mock import patch

import routing
import weather


def _order(key, owner, points, pickup, drop, ready, due):
    return dict(id=key, owner=owner, item="照烧鸡腿饭", qty=1, points=points, pickup=pickup,
                drop=drop, ready="12:" + ready, deadline="12:" + due)


class RouteTest(unittest.TestCase):
    def setUp(self):
        self.prefs = dict(uid="s02", start="canteen", end="d3", now="12:00", until="12:30",
                          capacity=2, minPoints=4, avoidSlope=False, required=[])
        self.orders = [
            _order("A01", "s01", 6, "canteen", "lib", "00", "16"),
            _order("A02", "s03", 7, "canteen", "d3", "01", "25"),
            _order("A03", "s05", 9, "canteen", "d5", "02", "21"),
            _order("A04", "s06", 5, "tea", "lab", "05", "14"),
            _order("A05", "s07", 3, "canteen", "gym", "04", "25"),
            _order("A06", "s02", 5, "canteen", "d5", "00", "23"),
        ]

    def plan(self, code="sun", **patches):
        return routing.solve(self.orders, {**self.prefs, **patches}, weather.get_weather(code))

    def test_default_goals_are_distinct_and_read_only(self):
        before = deepcopy((self.orders, self.prefs))
        result = self.plan()
        self.assertEqual(before, (self.orders, self.prefs))
        best, fast, reward = result["plans"]
        self.assertEqual((best["mode"], best["ids"], best["score"], best["slack"]),
                         ("smooth", ["A01", "A02"], 98, 7))
        self.assertEqual((best["meters"], best["minutes"], best["points"]), (680, 16, 13))
        self.assertEqual([s["eta"] for s in best["steps"]], ["12:02", "12:09", "12:16", "12:16"])
        self.assertEqual(best["steps"][0]["wait"], 1)
        self.assertEqual((fast["mode"], fast["ids"], fast["minutes"]), ("fast", ["A01"], 13))
        self.assertEqual((reward["mode"], reward["ids"], reward["points"]),
                         ("points", ["A02", "A03"], 16))
        self.assertEqual([o["id"] for o in result["excluded"]], ["A04", "A05", "A06"])
        self.orders.reverse()
        self.assertEqual(result["plans"], self.plan()["plans"])

    def test_weather_changes_path_durations_and_recommendation(self):
        dry = self.plan()["plans"][0]
        wet = self.plan("rain")["plans"][0]
        self.assertEqual(dry["path"], ["canteen", "x1", "lib", "x2", "d3"])
        self.assertEqual(wet["path"], ["canteen", "x4", "lib", "x2", "d3"])
        self.assertEqual((wet["minutes"], wet["covered"], wet["detour"]), (19, 390, 40))
        self.assertEqual(self.plan("heavy")["plans"][0]["ids"], ["A02"])
        blocked = self.plan("storm")
        self.assertEqual(blocked["plans"], [])
        self.assertEqual(len(blocked["excluded"]), 6)

    def test_avoid_slope_changes_points_route(self):
        slope = self.plan()["plans"][2]
        flat = self.plan(avoidSlope=True)["plans"][2]
        self.assertEqual((slope["slope"], flat["slope"]), (255, 0))
        self.assertGreater(flat["minutes"], slope["minutes"])

    def test_time_windows_include_wait_handoff_and_return(self):
        self.orders = [dict(self.orders[0], deadline="12:08")]
        self.assertEqual(self.plan(until="12:13")["plans"][0]["slack"], 0)
        self.assertFalse(self.plan(until="12:12")["plans"])
        self.orders[0]["ready"] = "12:01"
        self.assertFalse(self.plan()["plans"])

    def test_same_stop_merges_handoffs(self):
        self.orders = [self.orders[0], dict(self.orders[1], drop="lib")]
        best = self.plan(required=["A01", "A02"])["plans"][0]
        self.assertEqual(len(best["steps"]), 3)
        self.assertEqual(best["steps"][1]["ids"], ["A01", "A02"])
        self.assertEqual(best["steps"][1]["load"], 0)

    def test_capacity_released_by_delivery(self):
        self.orders = [self.orders[0], dict(self.orders[1], ready="12:15", deadline="12:29")]
        best = self.plan(required=["A01", "A02"], capacity=1)["plans"][0]
        self.assertEqual([s["load"] for s in best["steps"]], [1, 0, 1, 0, 0])
        self.assertEqual(best["peak"], 1)
        self.orders[1]["qty"] = 2
        self.assertFalse(self.plan(required=["A01", "A02"], capacity=1)["plans"])

    def test_replan_keeps_committed_orders_and_never_repeats_pickups(self):
        args = dict(now="12:03", required=["A01", "A02"], picked=["A01", "A02"])
        for plan in self.plan(minPoints=15, **args)["plans"]:
            self.assertEqual(plan["ids"], ["A01", "A02"])
            self.assertNotIn("pickup", [s["kind"] for s in plan["steps"]])
        self.assertEqual(len(self.plan(**args)["plans"]), 3)
        self.assertFalse(self.plan(capacity=1, **args)["plans"])
        self.assertFalse(self.plan(now="12:15", picked=["A01"])["plans"])
        self.assertFalse(self.plan(required=["missing"])["plans"])

    def test_ineligible_never_forced_and_duplicate_id_rejected(self):
        for k in ("A04", "A05", "A06"):
            self.assertFalse(self.plan(required=[k])["plans"])
        self.orders.append(dict(self.orders[0], points=10))
        result = self.plan()
        self.assertTrue(all("A01" not in p["ids"] for p in result["plans"]))
        self.assertTrue(any("重复" in x["reason"] for x in result["excluded"]))

    def test_invalid_preferences_and_limits(self):
        for invalid in ({"now": "12:60"}, {"until": "12:00"}, {"capacity": True}, {"end": "unknown"},
                        {"minPoints": -1}, {"required": [{}]}, {"required": ["A01", "A01"]},
                        {"avoidSlope": 1}, {"picked": "A01"}):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                self.plan(**invalid)
        self.orders = [dict(self.orders[0], id=f"B{i}") for i in range(13)]
        with self.assertRaises(ValueError):
            self.plan()

    def test_invariants_across_weather_capacity_and_locations(self):
        edges = {frozenset((a, b)): (m, roof, hill) for a, b, m, roof, hill in routing.EDGES}
        orders = {o["id"]: o for o in self.orders}
        for code, cap, start, end, avoid in product(weather.SCENARIOS, (1, 2, 3),
                                                   ("canteen", "tea"), ("d3", "d5"), (True, False)):
            for p in self.plan(code, capacity=cap, start=start, end=end, avoidSlope=avoid)["plans"]:
                path = p["path"]
                self.assertEqual((path[0], path[-1]), (start, end))
                legs = [edges[frozenset(pair)] for pair in zip(path, path[1:])]
                self.assertEqual(sum(m for m, *_ in legs), p["meters"])
                self.assertFalse(avoid and any(hill for _, _, hill in legs))
                self.assertLessEqual(len(p["ids"]), 3)
                bag, delivered = set(), set()
                for step in p["steps"]:
                    self.assertIn(step["node"], path)
                    self.assertLessEqual(step["eta"], self.prefs["until"])
                    for k in step["ids"]:
                        if step["kind"] == "pickup":
                            self.assertGreater(step["eta"], orders[k]["ready"])
                            self.assertNotIn(k, bag | delivered)
                            bag.add(k)
                        else:
                            self.assertLessEqual(step["eta"], orders[k]["deadline"])
                            bag.remove(k)
                            delivered.add(k)
                    self.assertEqual(len(bag), step["load"])
                    self.assertLessEqual(step["load"], cap)
                self.assertEqual(delivered, set(p["ids"]))
                self.assertFalse(bag)


class WeatherTest(unittest.TestCase):
    @staticmethod
    def response(age=0, **kwargs):
        stamp = datetime.now(weather._CST) - timedelta(minutes=age)
        current = dict(time=stamp.strftime("%Y-%m-%dT%H:%M"), weather_code=61, temperature_2m=17.1,
                       wind_speed_10m=15.0, precipitation=0.2)
        current.update(kwargs)
        return io.BytesIO(json.dumps({"current": current}).encode())

    def test_simulation_never_requests_location_or_network(self):
        with patch.object(weather, "urlopen") as fetch:
            for k in weather.SCENARIOS:
                report = weather.get_weather(k)
                self.assertFalse(report["live"])
                self.assertIn("模拟", report["source"])
            with self.assertRaises(ValueError):
                weather.get_weather("http://invalid")
            fetch.assert_not_called()

    def test_current_conditions_are_attributed_and_cached(self):
        with patch.object(weather, "_cache", None), patch.object(weather, "urlopen", return_value=self.response()) as fetch:
            sky = weather.get_weather("live")
            self.assertEqual(sky["code"], "rain")
            self.assertTrue(sky["live"] and sky["at"])
            self.assertIn("Open-Meteo", sky["source"])
            sky["tips"].clear()
            self.assertTrue(weather.get_weather("live")["tips"])
            fetch.assert_called_once_with(weather._URL, timeout=4)

    def test_missing_stale_and_failed_conditions_never_fall_back(self):
        responses = [OSError(), io.BytesIO(b"{}"), self.response(age=70), self.response(temperature_2m=None)]
        with patch.object(weather, "_cache", None), patch.object(weather, "urlopen", side_effect=responses):
            for _ in responses:
                with self.assertRaisesRegex(ValueError, "武汉天气"):
                    weather.get_weather("live")

    def test_classify_precipitation_thunder_wind_heat(self):
        for params, code in (({"weather_code": 95}, "storm"), ({"weather_code": 82}, "heavy"),
                             ({"weather_code": 3, "precipitation": 0, "wind_speed_10m": 38}, "wind"),
                             ({"weather_code": 0, "precipitation": 0, "temperature_2m": 37}, "hot")):
            with patch.object(weather, "_cache", None), patch.object(weather, "urlopen", return_value=self.response(**params)):
                self.assertEqual(weather.get_weather("live")["code"], code)


if __name__ == "__main__":
    unittest.main()
