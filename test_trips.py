"""多单履约回归。独立内存环境；不访问天气、AI 服务或演示中的订单。"""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
import json
from threading import Barrier, Event, Thread
from unittest import TestCase, main
from unittest.mock import patch

from engine import Engine, Problem
from trips import Trips
import weather


CREATE = dict(item="热干面", qty=1, points=5, pickup="canteen", drop="lib",
              ready="12:02", deadline="12:25")


class TripTests(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.core = Engine()
        cls.addClassCleanup(cls.core.close)

    def setUp(self):
        self.t = Trips(self.core)
        self.before = self.core.state()

    def tearDown(self):
        self.assertEqual(self.core.state(), self.before, "顺路池影响了原有单任务")
        self.assertEqual(sum(self.full()["balances"].values()), 720)

    def full(self):
        return self.t.state("admin")

    def cmd(self, uid, **fields):
        return {"uid": uid, "rev": self.t.rev, **fields}

    def plan(self, uid="s02", **kwargs):
        return self.t.plan(self.cmd(uid, **kwargs))

    def act(self, uid, action, **kwargs):
        cmd = self.cmd(uid, action=action, **kwargs)
        result = self.t.act(cmd)
        self.assertEqual(result["rev"], cmd["rev"] + 1)
        self.assertEqual(result, self.t.state(uid))
        return result

    def deny(self, uid, action, code=409, **kwargs):
        state = self.full()
        with self.assertRaises(Problem) as ctx:
            self.t.act(self.cmd(uid, action=action, **kwargs))
        self.assertEqual(ctx.exception.code, code, str(ctx.exception))
        self.assertEqual(self.full(), state)

    def offer(self):
        q = self.plan()
        self.assertEqual(q["plans"][0]["ids"], ["A01", "A02"])
        return self.act("s02", "propose", mode="smooth", token=q["token"])

    def start(self):
        self.offer()
        self.act("s01", "accept", id="A01")
        self.act("s03", "accept", id="A02")
        self.act("s02", "start")

    def test_delivery_separate_acknowledgment_settlement_and_ratings(self):
        self.start()
        self.act("s02", "step", index=0)  # 一次取两份
        self.act("s02", "step", index=1)
        self.deny("s02", "step", index=2)  # 等第一位本人收餐
        self.deny("s01", "settle", id="A01")
        self.deny("s03", "receive", id="A01", code=403)
        self.act("s01", "receive", id="A01")
        self.assertEqual(self.t.state("s01")["balance"], 30)
        self.act("s02", "step", index=2)  # 收餐即可下一站，不催付
        self.act("s03", "receive", id="A02")
        self.act("s02", "step", index=3)
        self.assertEqual(self.full()["trip"]["stage"], "finished")
        self.deny("s02", "reset")
        for who, key in (("s03", "A02"), ("s01", "A01")):
            self.deny("s02", "settle", id=key, code=403)
            self.deny(who, "settle", id=key, points=30, code=400)
            self.deny(who, "rate", id=key, stars=5)
            old = self.cmd(who, action="settle", id=key)
            self.act(who, "settle", id=key)
            self.deny(who, "settle", id=key)
            with self.assertRaises(Problem):
                self.t.act(old)
            self.deny(who, "rate", id=key, stars=5, role="rider", code=403)
            self.deny("s02", "rate", id=key, stars=5, role="customer", code=403)
            self.deny("s02", "rate", id=key, stars=True, code=400)
            self.act(who, "rate", id=key, stars=5, role="customer")
            self.deny(who, "rate", id=key, stars=4)
            self.act("s02", "rate", id=key, stars=4, role="rider")
        final = self.full()
        self.assertEqual(final["trip"]["stage"], "done")
        self.assertFalse(final["busy"])
        self.assertEqual([final["balances"][k] for k in ("s01", "s02", "s03")], [24, 43, 23])
        self.assertEqual(len(final["approvals"]), 16)
        self.assertEqual(len(final["events"]), 18)
        self.assertEqual(len({e["id"] for e in final["events"]}), 18)
        for e in final["events"]:
            self.assertEqual(e["v"], "1.1")
            self.assertNotEqual(e["from"], e["to"])
            self.assertIn(e["taskId"], self.core.peers[e["to"]].memory)
        self.assertTrue(self.plan("s05")["plans"])
        self.deny("s05", "reset", code=403)
        self.act("s02", "reset")
        self.assertEqual(self.full()["events"], [])

    def test_each_customer_and_rider_must_approve(self):
        self.offer()
        self.deny("s02", "start")
        self.deny("s02", "accept", id="A01", code=403)
        self.deny("s01", "accept", id="A02", code=403)
        self.deny("s01", "accept", id="A01", status="settled", code=400)
        self.act("s01", "accept", id="A01")
        self.deny("s02", "start")
        self.deny("s01", "accept", id="A01")
        self.act("s03", "accept", id="A02")
        self.deny("s03", "start", code=403)
        self.deny("s02", "step", index=0)
        self.act("s02", "start")
        self.deny("s02", "cancel")
        self.deny("s01", "decline", id="A01")
        self.deny("s02", "step", index=1)
        self.deny("s02", "step", index=False)
        self.deny("s01", "step", index=0, code=403)
        self.act("s02", "step", index=0)
        self.deny("s02", "step", index=0)

    def test_read_only_mid_trip_weather_and_explicit_notice(self):
        self.start()
        self.act("s02", "step", index=0)
        prior = self.full()
        revised = self.plan(weather="rain", prefs={"start": "gym", "required": []})
        self.assertTrue(revised["advisory"])
        self.assertEqual(revised["token"], "")
        self.assertEqual(revised["prefs"]["start"], "canteen")
        self.assertEqual(revised["prefs"]["picked"], ["A01", "A02"])
        self.assertEqual(revised["plans"][0]["steps"][0]["kind"], "drop")
        self.assertEqual([c["id"] for c in revised["plans"][0]["changes"]], ["A01", "A02"])
        self.assertEqual(self.plan(weather="storm")["plans"], [])
        self.assertEqual(self.full(), prior)
        self.deny("s02", "propose", mode="smooth", token="")
        self.deny("s02", "notify", reason="wait", id="A01")
        self.deny("s03", "notify", reason="rain", id="A02", code=403)
        self.deny("s02", "notify", reason="自己加微信", id="A01", code=400)
        self.act("s02", "notify", reason="rain", id="A02")
        self.deny("s02", "notify", reason="rain", id="A02")
        owner = self.t.state("s03")
        self.assertEqual(owner["events"][-1]["body"]["text"], owner["notices"]["rain"])
        self.assertEqual(owner["orders"][0]["ahead"], 1)
        self.act("s02", "step", index=1)
        self.assertEqual(self.t.state("s03")["orders"][0]["ahead"], 0)
        self.assertEqual(self.plan()["prefs"]["picked"], ["A02"])
        self.deny("s02", "notify", reason="rain", id="A01")

    def test_decline_or_cancel_releases_all_and_never_spends(self):
        for uid, action, fields in (("s03", "decline", {"id": "A02"}), ("s02", "cancel", {})):
            self.offer()
            self.act("s01", "accept", id="A01")
            self.act(uid, action, **fields)
            self.assertIsNone(self.full()["trip"])
            self.assertTrue(all(o["stage"] == "open" and not o["rider"] for o in self.full()["orders"]))
            self.assertEqual(set(self.full()["balances"].values()), {30})

    def test_two_customers_at_one_stop_must_both_acknowledge(self):
        self.act("s04", "create", **CREATE)
        q = self.plan(prefs={"required": ["A01", "A07"]})
        self.act("s02", "propose", token=q["token"], mode="fast")
        self.act("s01", "accept", id="A01")
        self.act("s04", "accept", id="A07")
        self.act("s02", "start")
        self.act("s02", "step", index=0)
        original = self.full()["trip"]["prefs"]
        self.assertEqual(self.plan(prefs=original)["prefs"]["now"], "12:03")
        self.act("s02", "step", index=1)
        self.act("s01", "receive", id="A01")
        self.deny("s02", "step", index=2)
        self.act("s04", "receive", id="A07")
        self.act("s02", "step", index=2)
        self.assertEqual(self.full()["trip"]["stage"], "finished")

    def test_pool_create_unique_budget_and_closed_inputs(self):
        self.deny("s01", "create", **CREATE, orderNo="X99999", code=400)
        for fields in (dict(item="帮人转包"), dict(points=True), dict(pickup="外卖站"),
                       dict(drop="宿舍床位"), dict(ready="12:27"), dict(qty=4)):
            self.deny("s01", "create", **(CREATE | fields), code=400)
        self.deny("s01", "create", **(CREATE | dict(points=25)))
        self.act("s01", "create", **CREATE)
        self.deny("s01", "create", **(CREATE | dict(points=6)))
        self.assertEqual(self.full()["orders"][-1]["id"], "A07")
        self.assertEqual(self.plan("s01", prefs={"required": ["A07"]})["plans"], [])
        self.assertIn("A07", self.plan(prefs={"required": ["A07"]})["plans"][0]["ids"])
        self.deny("s03", "withdraw", id="A07", code=403)
        self.act("s01", "withdraw", id="A07")
        self.assertNotIn("A07", [o["id"] for o in self.t.state("s02")["orders"]])

    def test_only_own_approvals_and_no_private_route(self):
        self.start()
        other = self.t.state("s04")
        self.assertIsNone(other["trip"])
        self.assertFalse(other["events"] or other["approvals"])
        self.assertNotIn("balances", other)
        for uid, key, hidden in (("s01", "A01", "A02"), ("s03", "A02", "A01")):
            view = self.t.state(uid)
            self.assertIsNone(view["trip"])
            self.assertNotIn(hidden, [o["id"] for o in view["orders"]])
            self.assertEqual({e["body"]["id"] for e in view["events"]}, {key})
            self.assertEqual({a["uid"] for a in view["approvals"]}, {uid})
        other["orders"].clear()
        self.assertTrue(self.t.state("s04")["orders"])

    def test_version_expiry_immutability_and_role(self):
        initial = self.full()
        quote = self.plan()
        self.assertEqual(self.full(), initial)
        self.deny("admin", "reset", code=403)
        self.deny("s03", "propose", mode="smooth", token=quote["token"], code=403)
        self.deny("s02", "propose", mode="smooth", token=quote["token"], points=100, code=400)
        self.deny("s02", "propose", mode="fake", token=quote["token"], code=400)
        quote["plans"][0]["ids"].clear()
        self.act("s02", "propose", mode="smooth", token=quote["token"])
        self.assertEqual(self.full()["trip"]["plan"]["ids"], ["A01", "A02"])
        self.act("s02", "cancel")
        self.deny("s02", "propose", mode="smooth", token=quote["token"])
        with patch("trips.monotonic", return_value=100):
            ticket = self.plan()["token"]
        with patch("trips.monotonic", return_value=401):
            self.deny("s02", "propose", mode="smooth", token=ticket)

    def test_reject_invalid_plan_fields(self):
        for prefs in ({"uid": "s04"}, {"avoidSlope": 1}, {"picked": ["A01"]},
                      {"required": ["A01", "A01"]}, {"capacity": 4}, {"minPoints": False},
                      {"until": "13:31"}, {"now": "10:00"}, {"start": "宿舍门牌"}):
            with self.subTest(prefs=prefs), self.assertRaises(Problem):
                self.plan(prefs=prefs)
        with self.assertRaises(Problem):
            self.plan(weather="secret")
        with patch("weather.get_weather", side_effect=ValueError("不可用")), self.assertRaises(Problem):
            self.plan(weather="live")
        self.assertEqual(self.full()["events"], [])

    def test_interrupted_peer_rolls_back_order_and_memory(self):
        q = self.plan()
        memory = dict(self.core.peers["s01"].memory)
        with patch.object(self.core.peers["s03"], "send", side_effect=TimeoutError()):
            self.deny("s02", "propose", token=q["token"], mode="smooth", code=503)
        self.assertEqual(self.core.peers["s01"].memory, memory)
        self.act("s02", "propose", token=q["token"], mode="smooth")

    def test_two_riders_racing_for_same_orders(self):
        barrier = Barrier(2)
        def race(uid):
            q = self.plan(uid, prefs=dict(capacity=2, minPoints=4))
            cmd = self.cmd(uid, action="propose", token=q["token"], mode="smooth")
            self.assertEqual(q["plans"][0]["ids"], ["A01", "A02"])
            barrier.wait(timeout=3)
            try:
                self.t.act(cmd)
                return 200
            except Problem as err:
                return err.code

        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(race, ("s02", "s04"))), [200, 409])
        self.assertEqual(len(self.full()["events"]), 2)
        self.assertEqual(len(self.full()["approvals"]), 1)

    def test_weather_does_not_hold_order_lock_and_stale_plan_is_discarded(self):
        started, release = Event(), Event()
        clear = weather.get_weather("sun")

        def blocked_weather(code):
            started.set()
            if not release.wait(timeout=3):
                raise TimeoutError()
            return clear

        with ThreadPoolExecutor(max_workers=1) as pool, patch("weather.get_weather", blocked_weather):
            future = pool.submit(self.plan)
            self.assertTrue(started.wait(timeout=3))
            self.act("s01", "withdraw", id="A01")
            release.set()
            with self.assertRaises(Problem) as ctx:
                future.result(timeout=3)
            self.assertEqual(ctx.exception.code, 409)
        self.assertFalse(self.t.quotes)


class TripHTTPTests(TestCase):
    """临时端口，校验真实路由、角色隔离和浏览器轮询约定。"""
    def test_role_bound_requests(self):
        from server import make_server
        with make_server(0) as app:
            thread = Thread(target=app.serve_forever, args=(0.02,), daemon=True)
            thread.start()
            try:
                self.run_flow(app.server_port)
            finally:
                app.shutdown()
                thread.join(timeout=2)

    def run_flow(self, port):
        rider = "/student?uid=s02&view=rider"
        first = "/student?uid=s01&view=customer"
        host = f"http://127.0.0.1:{port}"

        def request(path, source, payload=None, status=200):
            conn = HTTPConnection("127.0.0.1", port, timeout=4)
            headers = {"Content-Type": "application/json", "Referer": host + source, "Origin": host}
            data = json.dumps(payload).encode("utf-8") if payload is not None else None
            try:
                conn.request("POST" if data else "GET", "/api/trips" + path, data, headers)
                response = conn.getresponse()
                obj = json.loads(response.read())
                self.assertEqual(response.status, status, obj)
                return obj
            finally:
                conn.close()

        request("?uid=admin", rider, status=403)
        request("?uid=s02", first, status=403)
        initial = request("?uid=s02", rider)
        rev = initial["rev"]
        self.assertEqual(request(f"?uid=s02&rev={rev}", rider), {"rev": rev})
        args = dict(uid="s02", rev=rev, weather="sun")
        request("/plan", "/admin", args, 403)
        quote = request("/plan", rider, args)
        action = dict(uid="s02", rev=rev, token=quote["token"], mode="smooth", action="propose")
        request("/act", "/admin", action, 403)
        request("/act", first, action, 403)
        held = request("/act", rider, action)
        request("/act", rider, action, 409)
        approve = dict(uid="s01", rev=held["rev"], action="accept", id="A01")
        request("/act", "/student?uid=s01&view=rider", approve, 403)
        self.assertIsNone(request("/act", first, approve)["trip"])
        admin = request("?uid=admin", "/admin")
        self.assertEqual(admin["trip"]["stage"], "waiting")
        self.assertEqual([x["stage"] for x in admin["orders"][:2]], ["accepted", "offered"])
        self.assertEqual(len(admin["events"]), 3)
        self.assertEqual(set(admin["balances"].values()), {30})


if __name__ == "__main__":
    main()
