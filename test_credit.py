"""Isolated tests for the credit module. No real accounts, scheduler or cloud."""
import sqlite3
from unittest import TestCase
from unittest.mock import patch

import credit
from credit import DAY


class Credit(TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.addCleanup(self.db.close)
        self.db.execute("""CREATE TABLE escrow_orders(id TEXT PRIMARY KEY,owner TEXT,helper TEXT,
                        title TEXT,status TEXT,closed INTEGER,paid INTEGER,fault TEXT,arrived INTEGER,deadline INTEGER)""")
        self.db.execute("CREATE TABLE escrow_events(id TEXT, actor TEXT, action TEXT)")
        credit.setup(self)
        self.now = 1750000000
        timer = patch("credit.time.time", side_effect=lambda:self.now)
        timer.start()
        self.addCleanup(timer.stop)

    @staticmethod
    def user(uid):
        return {"nick":uid}

    def add(self, oid="t", a="a", b="b", status="settled", paid=8, fault=None, late=False):
        self.db.execute("INSERT INTO escrow_orders VALUES(?,?,?,?,?,?,?,?,?,?)",
                        (oid,a,b,"归还图书",status,self.now,paid,fault,self.now+int(late),self.now))
        credit.tick(self)

    def call(self, uid, verb, admin=False, **kw):
        return credit.act(self,uid,admin,verb,kw)

    def rate(self, uid, oid="t", stars=5, text="不该被提前看到"):
        return self.call(uid,"rate",id=oid,stars=[stars]*4,text=text)

    def info(self, uid="a"):
        return credit.view(self,uid,uid=="admin")

    def queue(self):
        return self.info("admin")["queue"]

    def resolve(self, seq, result="clear", user="admin"):
        self.call(user,"resolve",True,seq=seq,result=result,note="已查验订单证据")

    def test_blind_until_mutual(self):
        self.add()
        before = self.info("a"),self.info("admin")
        self.rate("b",stars=1)
        self.assertEqual(before,(self.info("a"),self.info("admin")))
        self.assertNotIn("不该被提前看到",str(credit.card(self,"a")))
        self.assertEqual(len(self.info("b")["wait"]),1)
        self.assertRaises(ValueError,self.rate,"b")
        self.assertRaises(ValueError,self.rate,"outsider")
        self.assertRaises(ValueError,self.call,"a","appeal",id="t",text="猜测被差评了")
        self.assertTrue(self.rate("a")["published"])
        self.assertEqual(self.info()["history"][0]["received"]["avg"],1)
        self.assertEqual(self.info("b")["score"],83)
        self.assertEqual(self.info("a")["score"],81)
        self.assertEqual(self.info("a")["stats"]["owner"],[1]*4)
        self.assertRaises(ValueError,self.rate,"a")

    def test_empty_and_one_side_expiration(self):
        self.add(late=True)
        self.rate("a")
        self.add("u","c","d")
        self.now += 7*DAY-1
        credit.tick(self)
        self.assertEqual(self.info("b")["score"],80)
        self.now += 1
        credit.tick(self)
        self.assertRaises(ValueError,self.rate,"b")
        self.assertEqual(self.info("b")["onTime"],0)
        self.assertEqual(self.info("b")["score"],82)
        self.assertEqual(self.info()["stars"],None)
        self.assertEqual(self.info("c")["history"][0]["received"],None)
        self.assertEqual(self.info("d")["score"],82)
        before = self.info("d")
        credit.setup(self)
        credit.tick(self)
        self.assertEqual(before,self.info("d"))

    def test_invalid_votes_and_refund(self):
        self.add(status="cancelled")
        self.add("u",status="refunded",paid=0,fault="a")
        self.assertEqual(self.info()["score"],75)
        self.assertEqual(self.info()["pending"],[])
        self.assertRaises(ValueError,self.rate,"a","u")
        self.assertRaises(ValueError,self.rate,"a")
        self.add("v",fault="b")
        for invalid in [(1,2,3,4),[1]*3,[5]*5,[True]*4,[1,2,3.5,4],[1,2,3,8],[1,2,3,0]]:
            self.assertRaises(ValueError,self.call,"a","rate",id="v",stars=invalid)
        self.assertRaises(ValueError,self.rate,"a","v",text="x"*181)
        self.assertRaises(ValueError,self.rate,"a","v",text="取餐码：6578")
        self.rate("b","v")
        self.rate("a","v")
        self.assertEqual(self.info("b")["score"],75)
        self.assertEqual(self.info("a")["score"],77)

    def test_pair_repeat_and_role_swap(self):
        for i in range(3):
            self.add(str(i),*("ab" if i%2==0 else "ba"))
            self.rate("a",str(i))
            self.rate("b",str(i))
            self.now += 1
        self.assertEqual(self.info()["score"],82)
        self.assertEqual(self.info("b")["score"],83)
        self.assertEqual(self.info("b")["rated"],1)
        self.assertEqual(len(self.queue()),2)
        self.assertEqual(self.info()["queue"],[])
        case = next(c for c in self.queue() if c["target"]=="a")
        self.assertEqual(case["kind"],"pair")
        self.assertEqual(set(case["related"]),{"0","1"})
        seq = case["seq"]
        self.assertRaises(ValueError,self.resolve,seq,"abuse","a")
        self.assertRaises(ValueError,self.resolve,seq,"abuse","b")
        self.assertRaises(ValueError,self.call,"guest","resolve",seq=seq,result="abuse",note="恶意请求")
        self.resolve(seq,"abuse")
        self.assertRaises(ValueError,self.resolve,seq)
        self.assertEqual(self.info()["score"],67)
        self.assertEqual(self.info("b")["score"],83)
        self.now += 7*DAY
        self.add("new")
        self.rate("a","new")
        self.rate("b","new")
        self.assertEqual(self.info()["score"],69)

    def test_burst_hold_and_reinstate(self):
        for peer in "bcd":
            self.add(peer,"a",peer)
            self.rate("a",peer)
            self.rate(peer,peer)
        self.assertEqual(self.info()["score"],85)
        self.assertEqual(self.info()["rated"],2)
        case, = self.queue()
        self.assertEqual(case["kind"],"burst")
        self.resolve(case["seq"])
        self.assertEqual(self.info()["score"],86)
        self.assertEqual(self.info()["rated"],3)
        self.assertEqual(len(self.info()["changes"]),6)

    def test_triangle(self):
        for ab in ["ab","bc","ca"]:
            self.add(ab,*ab)
            self.rate(ab[0],ab)
            self.rate(ab[1],ab,stars=4)
        case, = self.queue()
        self.assertEqual(case["kind"],"ring")
        self.assertEqual(case["target"],"a")
        self.assertEqual(set(case["related"]),{"ab","bc"})
        self.assertEqual(self.info()["rated"],1)

    def test_appeal_reversal_and_permissions(self):
        self.add()
        self.rate("a")
        self.rate("b")
        for user in ["guest","a"]:
            self.assertRaises(ValueError,self.call,user,"appeal",id="t",text="缺字")
        args=dict(id="t",text="评价含不实信息")
        self.call("a","appeal",**args)
        self.assertRaises(ValueError,self.call,"a","appeal",**args)
        case, = self.queue()
        self.assertRaises(ValueError,self.resolve,case["seq"],"abuse")
        self.assertEqual(self.info()["score"],82)
        self.resolve(case["seq"],"void")
        self.assertEqual(self.info()["score"],81)
        self.assertEqual(self.info()["rated"],0)
        self.assertEqual(self.info("b")["rated"],1)
        self.assertIsNone(self.info()["history"][0]["received"])
        self.assertEqual(self.info()["history"][0]["appeal"]["result"],"void")

    def test_cap_with_no_ghost_debit(self):
        for i in range(11):
            oid = str(i)
            self.add(oid,"a",oid)
            self.rate("a",oid)
            self.rate(oid,oid)
            self.now += 2*DAY
        self.assertEqual(self.info()["score"],100)
        self.call("a","appeal",id="10",text="无效奖励测试")
        self.resolve(self.queue()[0]["seq"],"void")
        self.assertEqual(self.info()["score"],100)
        self.assertEqual(sum(r["delta"] for r in self.info()["changes"]),20)

    def test_audit_history_is_append_only(self):
        self.add()
        self.rate("b")
        self.rate("a")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE cr_log SET score=99")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("DELETE FROM cr_log")

    def test_fulfillment_is_not_punctuality(self):
        self.assertIsNone(self.info("b")["fulfillment"])
        self.add("kept")
        self.add("late", "c", "b", late=True)
        self.add("repeat")
        self.add("no-fault", "d", "b", status="refunded", paid=0)
        self.add("failed", "e", "b", status="refunded", paid=0, fault="b")
        self.add("partial", "f", "b", paid=3, fault="b")
        self.add("in-progress", "h", "b", status="disputed", paid=0)
        me = self.info("b")
        self.assertEqual((me["fulfilled"], me["committed"], me["fulfillment"]), (2, 4, 50))
        self.assertEqual((me["timely"], me["deliveries"], me["onTime"]), (1, 2, 50))
        self.assertEqual(self.info("c")["fulfillment"], 100)
        self.assertIsNone(self.info("c")["onTime"])  # Only the helper delivers.
        self.assertIsNone(self.info("e")["fulfillment"])
        self.assertEqual(self.info("f")["fulfillment"], 100)
        self.assertEqual(self.info("b")["score"], 70)
        self.add("late-again", "g", "b", late=True)
        me = credit.card(self, "b")
        self.assertEqual((me["fulfillment"], me["onTime"]), (60, 33))
        self.assertEqual(credit.percent(1, 8), 13)

    def test_failed_commitment_requires_accept_and_responsible_party(self):
        self.add("cancelled", status="cancelled", paid=0)
        self.add("expired", status="expired", paid=0)
        self.db.execute("INSERT INTO escrow_events VALUES('cancelled','a','cancel')")
        self.assertIsNone(self.info("a")["fulfillment"])
        self.assertIsNone(self.info("b")["fulfillment"])
        self.db.execute("INSERT INTO escrow_events VALUES('cancelled','a','accept')")
        self.assertEqual(self.info("a")["fulfillment"], 0)
        self.assertIsNone(self.info("b")["fulfillment"])
        self.db.execute("INSERT INTO escrow_events VALUES('expired','a','accept')")
        self.assertEqual(self.info("b")["fulfillment"], 0)
        self.assertEqual(self.info("a")["committed"], 1)
        self.assertEqual(self.info("a")["score"], 80)
        self.assertEqual(self.info("b")["score"], 80)

    def test_sandbox_replay_isolated_and_paged(self):
        import history_one
        self.add("live")
        self.assertIsNone(self.info()["lab"])
        self.assertRaises(ValueError, self.call, "a", "sample")
        history_one.seed(self)
        report = self.info()["lab"]
        self.assertEqual((report["total"],report["users"],report["votes"]), (500,120,860))
        self.assertEqual(report["counts"], dict(normal=380,late=50,cancel=40,refund=30,
                                                pair=10,burst=10,ring=6))
        self.assertEqual(report["flags"],36)
        self.assertEqual((report["fulfilled"],report["committed"],report["fulfillment"]),(830,870,95))
        self.assertEqual((report["timely"],report["deliveries"],report["onTime"]),(365,415,88))
        # No live user profile, review, wallet, or queue is populated by examples.
        self.assertNotIn("lab",credit.card(self,"a"))
        self.assertNotIn("S001",str(self.info()))
        self.assertEqual(self.queue(), [])
        self.assertEqual(self.info()["score"],80)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM escrow_orders").fetchone()[0],1)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM cr_round").fetchone()[0],1)
        before=self.db.total_changes
        history_one.seed(self)
        self.assertEqual(before,self.db.total_changes)
        for bad in [dict(kind="users"),dict(kind=[]),dict(page=True),dict(page=0),
                    dict(page=51),dict(kind="ring",page=2)]:
            self.assertRaises(ValueError,self.call,"a","sample",**bad)
        for kind in ("pair", "burst", "ring"):
            hits=self.call("a","sample",kind=kind)
            self.assertEqual(len(hits["items"]),report["counts"][kind])
            for row in hits["items"]:
                self.assertEqual(row["flags"][0]["kind"],kind)
                for case in row["flags"]:
                    self.assertGreaterEqual(len(case["related"]),2)
                    self.assertTrue(all(r<row["id"] for r in case["related"]))

    def test_independent_recalculation_of_all_500_orders(self):
        import history_one
        history_one.seed(self)
        result=self.call("a","sample")
        rows=result["items"].copy()
        for page in range(2,result["pages"]+1):
            rows.extend(self.call("a","sample",page=page)["items"])
        self.assertEqual(len({r["id"] for r in rows}),500)
        scores,last_paid={},{}
        for row in rows:
            people=row["participants"]
            pair=tuple(sorted(p["person"] for p in people))
            repeat=last_paid.get(pair,0)>row["at"] - 7*DAY
            if row["mode"] in ("normal","late"):
                last_paid[pair]=row["at"]
            for i,p in enumerate(people):
                who=p["person"]
                old=scores.get(who,80)
                flagged=any(f["target"]==who for f in row["flags"])
                points=0
                if row["mode"]=="refund" and who+" 有责" in row["outcome"]:
                    points=-5
                elif row["mode"] in ("normal","late") and not repeat:
                    points=1 + (i==1 and row["mode"]=="normal") + (not flagged and p["received"]==5)
                scores[who]=max(0,min(100,old+points))
                self.assertEqual((p["before"],p["after"]),(old,scores[who]),row["id"])
                self.assertEqual(old+sum(a["delta"] for a in p["changes"]),p["after"])
        self.assertEqual(len(scores),120)
        self.assertFalse(rows[498]["flags"] or rows[499]["flags"])  # No full cycle.
