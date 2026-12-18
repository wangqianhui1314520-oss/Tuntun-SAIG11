"""离线端到端验收：python -B -m unittest -v test_flow。只访问临时本地端口。"""
import json
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener

from server import make_server


ASK = "帮我带一份照烧鸡腿饭，12:25 前送到 3 号楼大堂，跑腿费 6 积分。"
CARD = {"item": "照烧鸡腿饭 × 1", "place": "3号楼大堂", "deadline": "12:25", "points": 6}
OFFER = {"eta": "12:14", "points": 6}


class FlowHTTPTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = make_server(0)
        cls.base = f"http://127.0.0.1:{cls.httpd.server_port}"
        cls.worker = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.worker.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.worker.join(timeout=3)

    def request(self, path, body=None):
        data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        req = Request(self.base + path, data=data, headers={"Content-Type": "application/json"})
        try:
            response = build_opener(ProxyHandler({})).open(req, timeout=5)
        except HTTPError as err:
            response = err
        with response:
            return response.status, json.load(response)

    def ok(self, path, body=None):
        status, result = self.request(path, body)
        self.assertEqual(status, 200, result)
        return result

    def setUp(self):
        rev = self.ok("/api/state")["rev"]
        self.state = self.ok("/api/act", {"action": "reset", "rev": rev})
        self.initial = self.state["balances"].copy()
        self.assertEqual((self.initial["s01"], self.initial["s02"]), (30, 30))

    def step(self, action, owner, stage, **fields):
        before = self.state
        self.state = self.ok("/api/act", {
            "action": action, "rev": before["rev"], "owner": owner, **fields,
        })
        self.assertEqual(self.state["stage"], stage, action)
        self.assertNotEqual(self.state["rev"], before["rev"])
        self.assertGreaterEqual(self.state["online"], 3)
        if action != "settle":
            self.assertEqual(self.state["balances"], before["balances"], action)

    def reject(self, path, body):
        code, error = self.request(path, body)
        self.assertIn(code, range(400, 500), error)
        self.assertTrue(error.get("error"))
        current = self.ok("/api/state")
        for key in ("rev", "stage", "helper", "balances", "reviews", "events", "approvals"):
            self.assertEqual(current[key], self.state[key], (body.get("action", path), key))

    def deny(self, action, owner, **fields):
        self.reject("/api/act", {"action": action, "rev": self.state["rev"], "owner": owner, **fields})

    def publish(self):
        self.step("parse", "s01", "draft", text=ASK)
        self.assertEqual(self.state["card"], CARD)
        self.step("publish", "s01", "matching", card=self.state["card"])

    def test_virtual_roster(self):
        profiles = self.ok("/api/config")["people"]
        ids = {profile["id"] for profile in profiles}
        self.assertGreaterEqual(len(ids), 20)
        self.assertEqual(len(ids), len(profiles))
        self.assertGreaterEqual(len(set(self.state["agents"]) & ids), 3)
        for person in profiles:
            for prop in ("name", "trait", "building", "free"):
                self.assertTrue(person[prop].strip())
            self.assertFalse({"phone", "email", "studentId", "address"} & person.keys())

    def test_one_request_to_two_reviews(self):
        self.publish()
        results = self.state["results"]
        self.assertTrue(results["s02"]["ok"])
        self.assertTrue(results["s05"]["ok"])
        self.assertFalse(results["s03"]["ok"])  # 主人设定最低 8 积分
        self.assertFalse(results["s04"]["ok"])  # 主人只空到 12:06
        self.assertNotIn("s08", results)         # 距离超出 600 米
        self.assertFalse(self.state["helper"])

        self.deny("pickup", "s02")
        self.step("propose", "s02", "offered", **OFFER)
        self.deny("confirm", "s02")
        self.deny("accept", "s02")
        self.step("accept", "s01", "accepted")
        self.deny("confirm", "s01")
        self.deny("confirm", "s05")
        self.deny("pickup", "s02")
        self.step("confirm", "s02", "agreed")
        self.deny("pickup", "s05")
        self.deny("arrive", "s02")
        self.step("pickup", "s02", "picked")
        self.deny("cancel", "s01")
        self.step("arrive", "s02", "arrived")
        self.deny("settle", "s01")
        self.deny("receive", "s02")
        self.step("receive", "s01", "received")
        self.deny("settle", "s02")
        self.assertEqual(self.state["balances"], self.initial)
        before_pay = self.state["rev"]
        self.step("settle", "s01", "settled")
        self.assertEqual(self.state["balances"], {**self.initial, "s01": 24, "s02": 36})
        self.deny("settle", "s01", rev=before_pay)
        self.deny("settle", "s01")

        self.deny("rate", "s05", stars=5, tag="准时送达")
        self.deny("rate", "s01", stars=6, tag="准时送达")
        self.step("rate", "s01", "settled", stars=5, tag="准时送达")
        self.deny("rate", "s01", stars=4, tag="还可改进")
        self.step("rate", "s02", "done", stars=5, tag="沟通顺畅")
        self.assertEqual(set(self.state["reviews"]), {"s01", "s02"})
        self.assertEqual(self.state["reviews"]["s02"]["tag"], "沟通顺畅")
        events = self.state["events"]
        types = [e["type"] for e in events]
        self.assertEqual(types.count("points.settle"), 1)
        self.assertEqual(types.count("review.submit"), 2)
        self.assertGreaterEqual(len({e["to"] for e in events if e["type"] == "task.invite"}), 2)
        for event in events:
            if event["type"] in ("offer.propose", "offer.accept", "deal.confirm"):
                self.assertEqual(event["body"], {**OFFER, "place": CARD["place"]})
        self.assertTrue({"offer.propose", "offer.accept", "deal.confirm"}.issubset(types))

    def test_counteroffer_requires_the_same_terms_on_both_sides(self):
        self.publish()
        self.deny("propose", "s02", points=3, eta="12:14")  # 低于帮带方预设
        self.deny("propose", "s02", points=5, eta="12:13")  # 早于可达时间
        self.step("propose", "s02", "offered", points=5, eta="12:19")
        self.step("accept", "s01", "accepted")
        self.step("confirm", "s02", "agreed")
        terms = {"place": "3号楼大堂", "points": 5, "eta": "12:19"}
        self.assertEqual(self.state["terms"], terms)
        evidence = [(a["action"], a["owner"], a["detail"]) for a in self.state["approvals"]]
        self.assertEqual(evidence[-3:], [
            ("propose", "s02", terms), ("accept", "s01", terms), ("confirm", "s02", terms),
        ])
        self.step("pickup", "s02", "picked")
        self.step("arrive", "s02", "arrived")
        self.step("receive", "s01", "received")
        self.step("settle", "s01", "settled")
        self.assertEqual(self.state["balances"], {**self.initial, "s01": 25, "s02": 35})

    def test_incomplete_or_invalid_card_does_not_broadcast(self):
        self.step("parse", "s01", "draft", text="谁能帮我带份饭")
        self.deny("publish", "s01", card=self.state["card"])
        for invalid in ({"points": True}, {"points": 31}, {"place": "未知地点"},
                        {"item": ""}, {"deadline": "12:90"}):
            with self.subTest(invalid=invalid):
                self.deny("publish", "s01", card={**CARD, **invalid})
        self.assertNotIn("task.invite", [e["type"] for e in self.ok("/api/state")["events"]])

    def test_rejected_or_expired_cannot_take_order(self):
        self.publish()
        stale = self.state["rev"]
        self.deny("propose", "s03", **OFFER)
        self.deny("propose", "s01", **OFFER)
        self.deny("propose", "s02", points=7, eta="12:14")
        self.deny("propose", "s02", points=6, eta="12:26")
        self.step("decline", "s02", "matching")
        self.deny("propose", "s02", **OFFER)
        self.deny("propose", "s05", rev=stale, points=6, eta="12:17")
        self.step("decline", "s05", "empty")

    def test_no_eligible_owner(self):
        self.step("parse", "s01", "draft", text=ASK.replace("6 积分", "1 积分"))
        self.step("publish", "s01", "empty", card=self.state["card"])
        self.assertFalse(any(r["ok"] for r in self.state["results"].values()))
        self.deny("propose", "s02", points=1, eta="12:14")

    def test_conversational_follow_up(self):
        self.step("parse", "s01", "draft", text="谁能帮我带份饭？")
        self.step("supplement", "s01", "draft", text="照烧鸡腿饭，三号楼大堂。")
        self.deny("supplement", "s02", text="愿出 10 积分")
        self.step("supplement", "s01", "draft", text="12点25分前，跑腿费六积分")
        self.assertEqual(self.state["card"], CARD)
        self.assertEqual(self.state["events"], [])
        self.step("publish", "s01", "matching", card=self.state["card"])
        self.deny("supplement", "s01", text="愿出 10 积分")

    def test_cancel_before_pickup(self):
        self.publish()
        self.step("propose", "s02", "offered", **OFFER)
        self.step("cancel", "s01", "cancelled")
        self.deny("accept", "s01")
        self.deny("settle", "s01")

    def test_two_helpers_one_winner(self):
        self.publish()
        rev = self.state["rev"]
        gate = threading.Barrier(2)

        def race(owner):
            eta = self.state["results"][owner]["eta"]
            gate.wait(timeout=3)
            code, _ = self.request("/api/act", {"action": "propose", "owner": owner,
                                                "points": 6, "eta": eta, "rev": rev})
            return owner, code

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = dict(pool.map(race, ("s02", "s05")))
        self.assertEqual(sum(code == 200 for code in outcomes.values()), 1, outcomes)
        self.assertEqual(sum(400 <= code < 500 for code in outcomes.values()), 1, outcomes)
        self.state = self.ok("/api/state")
        self.assertEqual(self.state["stage"], "offered")
        self.assertEqual(outcomes[self.state["helper"]], 200)
        self.assertEqual(self.state["balances"], self.initial)

    def test_a2a_invite_retry_and_id_conflict(self):
        message = {"v": "1.0", "id": "msgtest", "taskId": "t01", "from": "s01", "to": "s02",
                   "type": "task.invite", "at": "2026-12-18T03:45:00Z", "body": CARD}
        reply = self.ok("/api/a2a", message)
        self.assertEqual(reply["type"], "rule.pass")
        self.assertEqual((reply["from"], reply["to"], reply["taskId"]), ("s02", "s01", "t01"))
        self.assertEqual(reply["body"]["eta"], "12:14")
        self.assertEqual(self.ok("/api/a2a", message), reply)
        self.reject("/api/a2a", {**message, "body": {**CARD, "points": 5}})
        self.assertEqual(self.ok("/api/a2a", message), reply)
        rejected = self.ok("/api/a2a", {**message, "id": "msgtest2", "to": "s03"})
        self.assertEqual(rejected["type"], "rule.reject")
        self.assertTrue(rejected["body"]["reason"])
        self.reject("/api/a2a", {**message, "id": "msgtest3", "at": "无效时间"})
        self.reject("/api/a2a", {**message, "id": "msgtest4", "body": {**CARD, "cash": 6}})
        self.reject("/api/a2a", {**message, "id": "msgtest5", "type": "points.settle",
                                 "body": {"points": 6}})
        self.assertEqual(self.ok("/api/state")["balances"], self.initial)


if __name__ == "__main__":
    unittest.main()
