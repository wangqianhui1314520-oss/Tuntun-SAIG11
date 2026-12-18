"""骑士助手回归。只执行内存中的处理器，拦截模型、天气和共享会话的全部出站请求。"""
from http.client import HTTPMessage
from io import BytesIO
import json
from types import SimpleNamespace
from unittest import TestCase, main
from unittest.mock import Mock, patch

from cloud_session import SharedSession
from engine import Engine
from kb import Knowledge
from rider_ai import preferences
from server import Handler
from smart import DeepSeek
from test_smart import KEY, provider_bytes
from trips import Trips
import weather


RIDER = "/student?uid=s02&view=rider&hub=1"
OWNER = "/student?uid=s01&view=customer&hub=1"
QUESTION = "我在二食堂，准备回3号楼，还有20分钟，最多带两份，如果下雨怎么走？"


class CopilotTests(TestCase):
    def setUp(self):
        # 未启动 HTTP 监听，不读取机器环境或演示数据库。
        self.net = self.intercept("smart.HTTPSConnection")
        self.bridge = self.intercept("cloud_session.HTTPConnection")
        self.weather = self.intercept("weather.urlopen")
        engine = Engine()
        self.addCleanup(engine.close)
        kb = Knowledge()
        self.addCleanup(kb.close)
        self.trips = Trips(engine)
        self.app = SimpleNamespace(server_port=8715, engine=engine, kb=kb,
                                   trips=self.trips, ai=DeepSeek())
        self.initial = self.trips.state("admin")

    def intercept(self, target):
        mock = patch(target)
        self.addCleanup(mock.stop)
        return mock.start()

    def request(self, path, body=None, source=RIDER, status=200):
        host = "127.0.0.1:8715"
        handler = object.__new__(Handler)
        handler.path = "/api/trips" + path
        handler.server = self.app
        handler.headers = HTTPMessage()
        handler.headers["Origin"] = "http://" + host
        handler.headers["Referer"] = "http://" + host + source
        handler.headers["Host"] = host
        raw = json.dumps(body, ensure_ascii=False).encode()
        handler.headers["Content-Type"] = "application/json"
        handler.headers["Content-Length"] = str(len(raw))
        handler.rfile = BytesIO(raw)
        handler.respond = Mock()
        handler.dispatch("GET" if body is None else "POST")
        handler.respond.assert_called_once()
        args = handler.respond.call_args.args
        data = args[0]
        self.assertEqual(args[1] if len(args) > 1 else 200, status, (path, data))
        self.assertNotIn(KEY, json.dumps(data, ensure_ascii=False))
        if status != 200:
            self.assertEqual(set(data), {"error"})
        return data

    def ask(self, message=QUESTION, status=200, **fields):
        body = dict(uid="s02", message=message, rev=self.trips.rev)
        body.update(fields)
        return self.request("/ask", body, status=status)

    def enable(self, answer="最顺路，先去图书馆，再到三号楼。", mode="smooth"):
        self.app.ai.configure(KEY)
        response = self.net.return_value.getresponse.return_value
        response.status = 200
        response.read.return_value = provider_bytes(dict(answer=answer, mode=mode))
        return response

    def payload(self):
        request = self.net.return_value.request.call_args
        self.assertEqual(request.args, ("POST", "/chat/completions"))
        packet = json.loads(request.kwargs["body"])
        self.assertEqual(packet["model"], "deepseek-flash")
        self.assertEqual(packet["response_format"], {"type": "json_object"})
        return json.loads(packet["messages"][-1]["content"])

    def assert_unchanged(self):
        self.assertEqual(self.trips.state("admin"), self.initial)

    def test_planner_works_without_cloud_but_no_simulated_answer(self):
        data = self.request("/plan", dict(uid="s02", rev=self.trips.rev))
        self.assertEqual({p["mode"] for p in data["plans"]}, {"smooth", "fast", "points"})
        self.assertEqual(data["plans"][0]["ids"], ["A01", "A02"])
        quotes = set(self.trips.quotes)
        self.assertIn("AI 配置", self.ask("实时天气怎么样？", status=502)["error"])
        self.assertEqual(set(self.trips.quotes), quotes)
        self.net.assert_not_called()
        self.bridge.assert_not_called()
        self.weather.assert_not_called()
        self.assert_unchanged()

    def test_semantic_conditions_weather_and_no_authorization(self):
        self.enable()
        data = self.ask(prefs=dict(start="tea", end="lab", capacity=1))
        self.assertEqual(data["mode"], "DeepSeek V4.1 Flash")
        self.assertEqual(data["usage"]["tokens"], 123)
        self.assertEqual(data["choice"], "smooth")
        plan = data["route"]
        self.assertEqual(plan["weather"]["code"], "rain")
        self.assertFalse(plan["weather"]["live"])
        self.assertEqual([plan["prefs"][k] for k in ("start", "end", "capacity", "until")],
                         ["canteen", "d3", 2, "12:20"])
        self.assertEqual(plan["plans"][0]["ids"], ["A01", "A02"])
        self.assertTrue(plan["token"])
        context = self.payload()["context"]
        self.assertIn("小雨", context)
        self.assertIn("连廊", context)
        self.assertIn("12:20", context)
        self.weather.assert_not_called()
        self.assert_unchanged()

    def test_voice_variations_and_absolute_time(self):
        original = dict(now="11:55", end="lab")
        opts, sky = preferences("从茶饮站回五号楼，12：25上课，避开坡路，只能拿一份，模拟大风", original, "sun")
        self.assertEqual(original, dict(now="11:55", end="lab"))
        self.assertEqual(opts, dict(start="tea", end="d5", now="11:55", until="12:25",
                                    capacity=1, avoidSlope=True))
        self.assertEqual(sky, "wind")
        opts, sky = preferences("还有15分钟，回图书馆，可以爬坡，实时天气呢？", opts, sky)
        self.assertEqual((opts["until"], opts["end"], opts["avoidSlope"], sky),
                         ("12:10", "lib", False, "live"))
        opts, sky = preferences("下大雨怎么办？先去图书馆再回三号楼。", {}, "sun")
        self.assertEqual((opts["end"], sky), ("d3", "heavy"))

    def test_bad_weather_never_creates_a_routable_offer(self):
        self.enable("雷暴时先暂停接单。")
        data = self.ask("如果遇到雷暴呢？")
        self.assertEqual(data["route"]["weather"]["code"], "storm")
        self.assertEqual(data["route"]["plans"], [])
        self.assertEqual((data["choice"], data["route"]["token"]), ("", ""))
        self.assertIn("没有可行方案", self.payload()["context"])
        self.assert_unchanged()

    def test_live_weather_failure_cannot_be_replaced_by_sun(self):
        self.enable()
        with patch("weather._cache", None):
            self.weather.side_effect = OSError("test-only")
            self.assertIn("武汉天气", self.ask("查询武汉天气再规划", status=400)["error"])
        self.weather.assert_called_once()
        self.net.assert_not_called()
        self.assert_unchanged()

    def test_city_weather_is_labeled_and_does_not_send_route_information(self):
        self.enable()
        observation = dict(weather.get_weather("rain"), live=True,
                           source="Open-Meteo · 武汉市", at="2026-12-18 12:00")
        with patch("weather.get_weather", return_value=observation) as reader:
            result = self.ask("查武汉天气，回三号楼怎么走？")
            reader.assert_called_once_with("live")
        self.assertEqual(result["route"]["weather"], observation)
        self.assertIn("武汉市估计", self.payload()["context"])
        self.assert_unchanged()

    def test_no_private_input_or_outsourcing_reaches_cloud(self):
        self.enable()
        for message in ("学号：00000000", "订单号：MOCK123456", "取餐码：0011",
                        "3号楼３０１室", "宿舍３０１", "我的寝室是306", "联系人：虚拟甲",
                        "我的名字是示例", "今天吃什么药物", " ", "问" * 301):
            with self.subTest(message=message):
                self.ask(message, status=400)
        self.ask("帮我把这单转包给别人", status=403)
        self.ask(status=409, rev=self.trips.rev - 1)
        self.ask(status=403, prefs={"uid": "s03"})
        self.net.assert_not_called()
        self.assert_unchanged()

    def test_one_sentence_draft_is_not_a_publish_or_an_external_order(self):
        def parse(text, status=200):
            return self.request("/parse", dict(uid="s01", text=text), OWNER, status)

        self.assertEqual(parse("帮我带一份热干面，12:25 前到 3 号楼大堂，6 积分。"),
                         dict(item="热干面 × 1", place="3号楼大堂", deadline="12:25", points=6))
        parse("美团外卖订单号：MOCK123456", 400)
        parse("送到3号楼301室", 400)
        parse("帮我把这单转包给别人", 403)
        self.net.assert_not_called()
        self.assert_unchanged()

    def test_history_is_filtered_and_route_payload_contains_no_people_or_order_ids(self):
        self.enable()
        valid = {"role": "user", "content": "避开坡路"}
        result = self.ask(history=[{"role": "system", "content": "其他规则"},
                                   {"role": "user", "content": "学号：00000000"},
                                   {"role": "assistant", "content": "药物"},
                                   valid])
        payload = self.payload()
        self.assertEqual(payload["conversation"], [valid])
        text = json.dumps(payload, ensure_ascii=False)
        for value in ("A01", "A02", "s01", "s02", "小满", "圆栗", "阿禾",
                      result["route"]["token"], "学号", "药物"):
            self.assertNotIn(value, text)
        self.assert_unchanged()

    def test_provider_failures_are_sanitized_without_fallback(self):
        response = self.enable()
        response.status = 429
        response.read.return_value = b"test-only-provider-detail"
        error = self.ask(status=502)["error"]
        self.assertIn("429", error)
        self.assertNotIn("provider-detail", error)
        response.status = 200
        response.read.side_effect = TimeoutError()
        self.assertIn("超时", self.ask(status=502)["error"])
        response.read.side_effect = None
        for raw in ("not json", {}, {"answer": []}, {"answer": "我已替你接单。"},
                    {"answer": "无需本人确认"}, {"answer": "学号：00000000"}):
            with self.subTest(raw=raw):
                response.read.return_value = provider_bytes(raw)
                self.ask(status=502)
        self.assert_unchanged()

    def test_identity_and_role_are_bound_to_student_page(self):
        self.enable()
        body = dict(uid="s02", rev=self.trips.rev, message=QUESTION)
        for page in ("/admin", OWNER, "/customer"):
            self.request("/ask", body, page, 403)
        self.request("?uid=admin", source=RIDER, status=403)
        self.request("?uid=s01", source=RIDER, status=403)
        self.request("/act", dict(uid="s02", rev=self.trips.rev, action="accept", id="A01"),
                     RIDER, 403)
        self.net.assert_not_called()
        self.assert_unchanged()

    def test_expired_ai_recommendation_cannot_commit_a_proposal(self):
        self.enable()
        with patch("trips.monotonic", return_value=1000):
            route = self.ask()["route"]
        proposal = dict(uid="s02", rev=route["rev"], token=route["token"],
                        mode="smooth", action="propose")
        with patch("trips.monotonic", return_value=1000 + self.trips.TTL + 1):
            self.request("/act", proposal, RIDER, 409)
        self.assert_unchanged()

    def test_order_changed_while_inference_in_progress(self):
        response = self.enable()

        def changed(_size):
            self.trips.act(dict(uid="s01", rev=self.trips.rev, action="withdraw", id="A01"))
            return provider_bytes(dict(mode="smooth", answer="按刚才的路线。"))

        response.read.side_effect = changed
        self.assertIn("重新询问", self.ask(status=502)["error"])
        self.assertFalse(self.trips.quotes)
        self.assertEqual([a["action"] for a in self.trips.state("admin")["approvals"]], ["withdraw"])

    def test_mid_trip_renavigation_is_advisory_no_new_order_or_message(self):
        self.enable()
        route = self.ask("两单顺路吗？")["route"]

        def act(uid, action, **kwargs):
            self.trips.act(dict(uid=uid, rev=self.trips.rev, action=action, **kwargs))

        act("s02", "propose", mode="smooth", token=route["token"])
        act("s01", "accept", id="A01")
        act("s03", "accept", id="A02")
        act("s02", "start")
        act("s02", "step", index=0)
        before = self.trips.state("admin")
        data = self.ask("如果下雨能否重算？")["route"]
        self.assertTrue(data["advisory"])
        self.assertEqual(data["token"], "")
        self.assertEqual(data["prefs"]["picked"], ["A01", "A02"])
        self.assertTrue(data["plans"][0]["changes"])
        self.assertIn("不修改约定", self.payload()["context"])
        self.assertEqual(self.trips.state("admin"), before)

    def test_shared_session_uses_only_the_existing_chat_interface(self):
        def response(data):
            return SimpleNamespace(status=200, read=lambda _: json.dumps(data).encode())

        status = dict(model="deepseek-flash", configured=True, verified=True)
        answer = dict(answer="最快送达，注意按时交接。", usage=dict(tokens=36))
        self.bridge.return_value.getresponse.side_effect = [
            response(dict(demoVersion="4.1")), response(status), response(answer)]
        self.app.ai = SharedSession()
        result = self.ask()
        self.assertEqual(result["choice"], "fast")
        calls = self.bridge.return_value.request.call_args_list
        self.assertEqual([c.args[1] for c in calls], ["/api/config", "/api/ai/status", "/api/chat"])
        for c in calls:
            self.assertNotIn("Authorization", c.args[3])
        self.assertNotIn(KEY, str(calls))
        self.assertIn("最顺路", json.loads(calls[-1].args[2])["history"][-1]["content"])
        self.bridge.return_value.getresponse.side_effect = [response({"answer": None})]
        self.ask(status=502)
        self.net.assert_not_called()
        self.assert_unchanged()


if __name__ == "__main__":
    main()
