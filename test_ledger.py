"""V4 订单验收：python -B -X utf8 -m unittest -v test_ledger。仅临时本地数据。"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from threading import Barrier
from unittest import TestCase, main
from unittest.mock import patch

from engine import Engine, NEAR, P, Problem
from ledger import normalize_order

ASK = "帮我带一份照烧鸡腿饭，12:25 前送到 3 号楼大堂，跑腿费 6 积分。"
EXT = dict(source="美团", orderNo="MT-20261218-0123")
ALIAS = dict(source="饿了么", orderNo="ｍＴ ２０２６_１２１８—０１\u200b２３")


def act(core, action, owner, **body):
    state = core.state()
    return core.action(dict(action=action, owner=owner, rev=state["rev"], taskId=state["taskId"], **body))


def complete(core, requester, helper):
    state = core.state()
    act(core, "propose", helper, eta=state["results"][helper]["eta"], points=state["card"]["points"])
    act(core, "accept", requester)
    for name in ("confirm", "pickup", "arrive"):
        act(core, name, helper)
    act(core, "receive", requester)
    act(core, "settle", requester)
    act(core, "rate", requester, stars=5, tag="准时送达")
    return act(core, "rate", helper, stars=4, tag="沟通顺畅")


class V4Ledger(TestCase):
    def reject(self, code, core, *args, **kwargs):
        previous = core.state()
        with self.assertRaises(Problem) as caught:
            act(core, *args, **kwargs)
        self.assertEqual(caught.exception.code, code)
        self.assertEqual(core.state(), previous)

    def test_every_student_on_both_sides(self):
        ids = list(P)
        with closing(Engine()) as core:
            for i, requester in enumerate(ids):
                helper = ids[i - 1]
                place = P[helper]["places"][0]
                draft = act(core, "parse", requester, text=f"牛肉面，{place}，13:10前，8积分", scope="campus")
                self.assertEqual(draft["requester"], requester)
                self.assertEqual(set(draft["near"]), set(ids) - {requester})
                target = act(core, "publish", requester, card=draft["card"])
                self.assertEqual(list(target["results"]), draft["near"])
                self.assertTrue(target["results"][helper]["ok"], helper)
                self.reject(403, core, "propose", requester, points=8, eta="12:25")
                final = complete(core, requester, helper)
                self.assertTrue(all(e["from"] != e["to"] for e in final["events"]))
                self.assertEqual((final["stage"], final["helper"]), ("done", helper))
                self.assertEqual((final["balances"][requester], final["balances"][helper]), (22, 38))
                self.assertEqual(set(final["reviews"]), {requester, helper})
                self.reject(403, core, "reset", helper)
                start = act(core, "reset", requester)
                self.assertEqual((start["requester"], start["near"]), ("s01", NEAR))
            self.assertEqual([x["requester"] for x in core.history()], ids[::-1])
            self.assertEqual({x["kind"] for x in core.risks()}, {"self"})
            self.assertTrue(all(len(core.history(u)) == 2 for u in ids))

    def test_retry_and_identity(self):
        with closing(Engine()) as core:
            self.reject(403, core, "parse", "s00", text=ASK)
            self.reject(400, core, "parse", "s02", text=ASK, scope="world")
            draft = act(core, "parse", "s02", text=ASK)
            self.assertNotIn("s02", draft["near"])
            self.reject(403, core, "parse", "s01", text=ASK)
            self.reject(403, core, "publish", "s01", card=draft["card"])
            self.reject(403, core, "supplement", "s01", text="改到12:30")
            act(core, "publish", "s02", card=draft["card"])
            act(core, "cancel", "s02")
            self.reject(403, core, "retry", "s03")
            latest = act(core, "retry", "s02")
            self.assertEqual((latest["requester"], latest["card"]), ("s02", draft["card"]))
            self.assertNotEqual(draft["taskId"], latest["taskId"])
            self.assertEqual(core.history()[0]["stage"], "cancelled")

    def test_validation_binding_and_history(self):
        self.assertEqual(normalize_order(EXT["orderNo"]), normalize_order(ALIAS["orderNo"]))
        with closing(Engine()) as core:
            for bad in ("", "A123", "abcdef", "123456**", "13900000000", "1"*41, 123456, None):
                self.reject(400, core, "parse", "s08", text=ASK, source="美团", orderNo=bad)
            self.reject(400, core, "parse", "s08", text=ASK, orderNo=EXT["orderNo"])
            self.reject(400, core, "parse", "s08", text=ASK, source="自填", orderNo="DEMO01")
            d = act(core, "parse", "s08", text=ASK, **EXT)
            self.assertEqual((d["orderRef"], d["source"]), ("0123", "美团"))
            act(core, "cancel", "s08")
            retry = act(core, "retry", "s08")
            self.assertEqual((retry["orderRef"], retry["source"]), ("0123", "美团"))
            self.reject(409, core, "parse", "s08", text=ASK, **ALIAS)
            self.reject(400, core, "publish", "s08", card=d["card"], source="", orderNo="")
            self.reject(409, core, "publish", "s08", card=d["card"], source="美团", orderNo="XYZ0123")
            self.assertEqual(core.history(), [])
            act(core, "publish", "s08", card=d["card"])
            act(core, "cancel", "s08")
            self.reject(409, core, "retry", "s08")
            self.assertEqual(core.risks()[0]["kind"], "duplicate")
            act(core, "reset", "s08")
            self.reject(409, core, "parse", "s03", text=ASK, **ALIAS)
            act(core, "parse", "s03", text=ASK)
            self.reject(409, core, "publish", "s03", card=d["card"], **ALIAS)
            # Same last four digits do not imply a duplicate.
            act(core, "publish", "s03", card=d["card"], source="京东外卖", orderNo="XYZ0123")
            self.assertEqual([x["stage"] for x in core.history()], ["matching", "cancelled"])

    def test_preview_is_not_a_reservation_and_empty_is_published(self):
        with closing(Engine()) as core:
            old = core.state()
            for owner in ("s01", "s02"):
                self.assertEqual(core.check_order(EXT["source"], EXT["orderNo"], owner), "0123")
            with self.assertRaises(Problem) as invalid:
                core.check_order("美团", "123", "s01")
            self.assertEqual(invalid.exception.code, 400)
            self.assertEqual(core.state(), old)
            draft = act(core, "parse", "s01", text=ASK, **EXT)
            empty = act(core, "publish", "s01", card={**draft["card"], "points": 1})
            self.assertEqual(empty["stage"], "empty")
            self.reject(409, core, "retry", "s01")
            with self.assertRaises(Problem) as duplicate:
                core.check_order(ALIAS["source"], ALIAS["orderNo"], "s02")
            self.assertEqual(duplicate.exception.code, 409)
            self.assertEqual(core.risks()[0]["action"], "import")
            self.assertEqual([r["kind"] for r in core.risks()], ["duplicate", "duplicate", "order"])
            self.assertEqual(len(core.history()), 1)

    def test_restart_and_no_plaintext(self):
        with TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            db = Path(tmp) / "orders.sqlite"
            marker = "虚构原文标志"
            with closing(Engine(db)) as core:
                d = act(core, "parse", "s24", text=marker + ASK)
                act(core, "publish", "s24", card=d["card"], **EXT)
                final = complete(core, "s24", "s02")
                act(core, "reset", "s24")
                self.reject(409, core, "parse", "s01", text=ASK, **ALIAS)
            with closing(Engine(db)) as core:
                self.reject(409, core, "parse", "s02", text=ASK, **ALIAS)
                self.assertEqual(core.history("s02"), core.history("s24"))
                self.assertEqual(core.history("s01"), [])
                self.assertEqual(core.history()[0]["stage"], "done")
                self.assertEqual(core.history()[0]["orderRef"], "0123")
                self.assertEqual(len(core.risks()), 2)
                payload = json.dumps([final, core.history(), core.risks()], ensure_ascii=False)
            for token in (marker, EXT["orderNo"], ALIAS["orderNo"], normalize_order(EXT["orderNo"])):
                self.assertNotIn(token, payload)
                self.assertNotIn(token.encode("utf-8"), db.read_bytes())

    def test_competing_connections(self):
        with TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            db = Path(tmp) / "race.sqlite"
            with closing(Engine(db)) as one, closing(Engine(db)) as two:
                gate = Barrier(2)
                def race(args):
                    core, uid, order = args
                    draft = act(core, "parse", uid, text=ASK, **order)
                    gate.wait(timeout=4)
                    try:
                        act(core, "publish", uid, card=draft["card"])
                        return 200
                    except Problem as err:
                        self.assertEqual(core.state(), draft)
                        return err.code
                with ThreadPoolExecutor(max_workers=2) as pool:
                    results = pool.map(race, [(one, "s01", EXT), (two, "s24", ALIAS)])
                    self.assertEqual(sorted(results), [200, 409])
                self.assertEqual(len(one.history()), 1)
                self.assertEqual(one.history(), two.history())
                self.assertEqual(one.risks()[0]["kind"], "duplicate")

    def test_failure_rolls_back_number_and_mailboxes(self):
        with closing(Engine()) as core:
            draft = act(core, "parse", "s01", text=ASK)
            with patch.object(core.peers["s02"], "receive", side_effect=TimeoutError()):
                with self.assertRaises(TimeoutError):
                    act(core, "publish", "s01", card=draft["card"], **EXT)
            self.assertEqual(core.state(), draft)
            with patch.object(core.ledger, "save", side_effect=sqlite3.OperationalError()):
                self.reject(503, core, "publish", "s01", card=draft["card"], **EXT)
            self.assertTrue(all(not t.memory for t in core.peers.values()))
            self.assertEqual(core.history(), [])
            act(core, "publish", "s01", card=draft["card"], **EXT)
            self.assertEqual(len(core.history()), 1)

    def test_guard_all_entries(self):
        with closing(Engine()) as core:
            for text in ("帮我代 接一份配送任务", "转\u200b🤲包给别人", "外·包给其他人", "我接单你送",
                         "骑手已接了这单，找人帮忙送", "加 Ｖ ｘ", "站-外交易", "加微 信"):
                self.reject(403, core, "parse", "s08", text=text)
            self.assertEqual({x["kind"] for x in core.risks()}, {"transfer", "diversion"})
            for text in ("美团外卖单号 MT123456", "ＭＴ\u200b１２ ３４", "外卖号码12-34-56"):
                self.reject(400, core, "parse", "s08", text=text)
            core.check_text("美团外卖单号MT123456，帮我取自己的牛肉面", "s08")
            with self.assertRaises(Problem):
                core.check_text("订单号 MT123456，帮我转 包", "s08")
            self.assertEqual(core.risks()[0]["action"], "import")
            self.assertNotIn("MT123456", json.dumps(core.risks(), ensure_ascii=False))
            act(core, "parse", "s08", text="帮我带饭")
            self.reject(403, core, "supplement", "s08", text="私聊接单")
            draft = act(core, "supplement", "s08", text="一份牛肉面，加微辣，12:2510积分，3号楼大堂")
            self.reject(403, core, "publish", "s08", card={**draft["card"], "item": "外包配送"})
            self.assertFalse(core.history())


if __name__ == "__main__":
    main()
