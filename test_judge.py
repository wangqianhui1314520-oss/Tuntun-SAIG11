"""评委复测：python -B -X utf8 -m unittest -v test_judge（只连临时本机端口）。"""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
import json
from threading import Barrier, Thread
from unittest import TestCase, main
from unittest.mock import patch

from server import make_server
from test_flow import ASK, CARD, OFFER


class JudgeTests(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = make_server(0)
        cls.worker = Thread(target=cls.server.serve_forever, daemon=True)
        cls.worker.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.worker.join(timeout=3)
        cls.server.server_close()

    def http(self, path, packet=None):
        client = HTTPConnection("127.0.0.1", self.server.server_port, timeout=8)
        try:
            body = packet if isinstance(packet, bytes) else (
                json.dumps(packet, ensure_ascii=False).encode() if packet is not None else None
            )
            client.request("POST" if body is not None else "GET", path, body,
                           {"Content-Type":"application/json; charset=utf-8"})
            reply = client.getresponse()
            return reply.status, json.load(reply)
        finally:
            client.close()

    def read(self, query=""):
        code, data = self.http("/api/state" + query)
        self.assertEqual(code, 200, data)
        return data

    def command(self, name, owner="s01", **extra):
        return {"action":name, "owner":owner, "rev":self.s["rev"], "taskId":self.s["taskId"], **extra}

    def do(self, name, owner="s01", **extra):
        code, data = self.http("/api/act", self.command(name, owner, **extra))
        self.assertEqual(code, 200, (name, data))
        self.assertEqual(self.s["rev"]+1, data["rev"])
        self.assertEqual(data["online"], 24)
        if name not in ("reset", "settle"):
            self.assertEqual(data["balances"], self.s["balances"])
        self.s = data

    def refuse(self, payload, expected, path="/api/act"):
        code, result = self.http(path, payload)
        self.assertEqual(code, expected, (payload, result))
        self.assertTrue(result.get("error"))
        self.assertEqual(self.read(), self.s, "拒绝后任务快照发生变化")

    def setUp(self):
        self.s = self.read()
        self.do("reset")

    def test_invalid_fields_are_side_effect_free(self):
        self.refuse(self.command("reset", "s24"), 403)
        self.refuse(self.command("parse", text=ASK, taskId="tt-old"), 409)
        self.refuse(self.command("parse", text=ASK, cash=42), 400)
        raw = '{"action":"reset","rev":%d,"owner":"s24","owner":"s01"}' % self.s["rev"]
        self.refuse(raw.encode(), 400)
        self.refuse(b'{"rev":NaN}', 400)
        self.do("parse", text=ASK)
        for field, value in (("deadline","12:2９"), ("deadline","24:00"),
                             ("points",True), ("points",6.0), ("points","6"),
                             ("place",[]), ("item",{"name":"鸡腿饭"}), ("cash",12)):
            with self.subTest(field=field, value=value):
                self.refuse(self.command("publish",card={**CARD,field:value}), 400)
        msg={"v":"1.0","from":"s01","to":"s02","type":"task.invite","id":"q1",
             "taskId":"lunch","at":"2026-12-18T09:00:00+08:78","body":CARD}
        self.refuse(msg, 400, "/api/a2a")

    def test_retry_creates_unpublished_copy(self):
        self.do("parse",text="热干面，12:30前图书馆东门，1积分")
        card=self.s["card"]
        original=self.s["taskId"]
        self.do("publish",card=card)
        self.assertEqual(self.s["stage"],"empty")
        self.refuse(self.command("retry","s03"),403)
        self.do("retry")
        self.assertNotEqual(self.s["taskId"],original)
        self.assertEqual(self.s["card"],card)
        self.assertEqual(self.s["stage"],"draft")
        self.assertFalse(self.s["events"] or self.s["approvals"])
        self.do("publish",card={**card,"points":6})
        self.refuse(self.command("retry"),409)

    def test_previous_session_same_revision(self):
        # 模拟重启后版本号相同，旧标签页不能把同意提交到新单。
        self.do("parse",text=ASK)
        self.do("publish",card=CARD)
        self.do("propose","s02",**OFFER)
        url="?rev="+str(self.s["rev"])
        for suffix in ("", "&taskId="+self.s["taskId"]):
            self.assertEqual(self.read(url+suffix), {"rev":self.s["rev"],"online":24})
        self.assertEqual(self.read(url+"&taskId=tt-old"), self.s)
        self.refuse(self.command("accept",taskId="tt-old"), 409)
        self.refuse(self.command("accept",points=1), 400)
        self.do("accept")
        self.refuse(self.command("confirm","s02",place="体育馆南门"), 400)

    def test_duplicate_clicks_and_busy_candidates(self):
        # 每轮 8 个并发请求都拿到同一版本，仅有一次可以提交。
        self.do("parse", text=ASK)
        width = 8
        wins = conflicts = 0
        with ThreadPoolExecutor(max_workers=width) as pool:
            for action in ("publish","propose","accept","confirm","pickup","arrive",
                           "receive","settle","rate","rate"):
                helper = self.s["helper"]
                def click(i):
                    if action == "publish":
                        return self.command(action,card=CARD)
                    if action == "propose":
                        peer = ("s02","s05")[i%2]
                        return self.command(action,peer,points=6,eta=self.s["results"][peer]["eta"])
                    if action == "rate":
                        owner = helper if self.s["reviews"] else "s01"
                        return self.command(action,owner,stars=4,tag="沟通顺畅")
                    return self.command(action,helper if action in ("confirm","pickup","arrive") else "s01")

                gate = Barrier(width)
                def submit(message):
                    gate.wait(timeout=5)
                    return self.http("/api/act",message)

                messages=[click(i) for i in range(width)]
                replies=list(pool.map(submit,messages))
                codes=[code for code,_ in replies]
                self.assertEqual(sorted(codes),[200]+[409]*(width-1), action)
                wins += codes.count(200)
                conflicts += codes.count(409)
                after=self.read()
                self.assertEqual(after,replies[codes.index(200)][1])
                self.assertEqual(after["rev"],self.s["rev"]+1)
                if action!="settle":
                    self.assertEqual(after["balances"],self.s["balances"])
                self.s=after
        self.assertEqual(self.s["stage"],"done")
        self.assertEqual(len(self.s["approvals"]),10)
        self.assertEqual(len(self.s["events"]),21)
        self.assertEqual([e["type"] for e in self.s["events"]].count("points.settle"),1)
        self.assertEqual(self.s["balances"]["s01"],24)
        self.assertEqual(self.s["balances"][self.s["helper"]],36)
        self.assertEqual(sum(self.s["balances"].values()),720)
        print(f"Concurrent: {wins+conflicts} requests in 10 waves of {width}: {wins} committed, {conflicts} stale, 1 settlement")

    def test_failed_peer_does_not_commit(self):
        # 故障注入：对方未应答，恢复后仍可按原版本重试，流水不重复。
        self.do("parse",text=ASK)
        self.do("publish",card=CARD)
        self.do("propose","s02",**OFFER)
        self.do("accept")
        self.do("confirm","s02")
        self.do("pickup","s02")
        self.do("arrive","s02")
        self.do("receive")
        with patch.object(self.server.engine.peers["s02"],"receive",side_effect=TimeoutError()):
            self.refuse(self.command("settle"),503)
        self.do("settle")
        self.assertEqual(self.s["balances"]["s01"],24)
        self.assertEqual([e["type"] for e in self.s["events"]].count("points.settle"),1)

    def test_menu_tour(self):
        code, config = self.http("/api/config")
        self.assertEqual(code,200)
        places=config["places"]
        seen=set()
        for i, dish in enumerate(config["menu"]):
            dest=places[i%len(places)]
            with self.subTest(dish=dish,place=dest):
                self.do("reset")
                self.do("parse",text=f"请捎一份{dish}，12:30 前到{dest}，6积分。")
                self.assertEqual(self.s["card"],{"item":dish+" × 1","place":dest,"deadline":"12:30","points":6})
                self.do("publish",card=self.s["card"])
                self.assertEqual(self.s["stage"],"matching")
                helper=next(k for k,v in self.s["results"].items() if v["ok"])
                self.do("propose",helper,eta=self.s["results"][helper]["eta"],points=6)
                self.do("accept")
                self.do("confirm",helper)
                self.do("pickup",helper)
                self.do("arrive",helper)
                self.do("receive")
                self.do("settle")
                self.do("rate",helper,stars=4,tag="认真负责")
                self.do("rate",stars=5,tag="准时送达")
                self.assertEqual(self.s["stage"],"done")
                self.assertEqual(sum(self.s["balances"].values()),720)
                seen.add(dest)
        self.assertEqual(seen,set(places))
        print(f"Menu: {len(config['menu'])} completed orders across {len(seen)} meeting points")

if __name__=="__main__":
    main()
