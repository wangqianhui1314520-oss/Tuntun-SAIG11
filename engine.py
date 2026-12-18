"""24 local actors. Each has its own inbox, owner policy and conversation memory."""
from concurrent.futures import Future
from copy import deepcopy
from datetime import datetime, timezone
import json
from queue import Queue
import re
import sqlite3
from threading import Thread, RLock
from uuid import uuid4

from language import PLACES, MENU, parse
from ledger import Ledger, Rejected, screen_text
from matching import PEOPLE, nearby, screen

P = {p["id"]:p for p in PEOPLE}
NEAR = [p["id"] for p in nearby()]
A = "s01"
TAGS = ["准时送达", "沟通顺畅", "认真负责", "还可改进"]

# A confirmation does not carry replacements for the already approved terms.
ACTION_FIELDS = {
    "parse": {"text", "scope", "source", "orderNo"}, "supplement": {"text"},
    "publish": {"card", "source", "orderNo"},
    "propose": {"points", "eta"}, "rate": {"stars", "tag"},
    **{key: set() for key in ("reset", "retry", "decline", "accept", "confirm", "pickup",
                               "arrive", "receive", "settle", "cancel")},
}


class Problem(Exception):
    def __init__(self, error, code=400):
        super().__init__(error)
        self.code = code


def need(ok, message, code=400):
    if not ok:
        raise Problem(message, code)


def clock(text):
    return isinstance(text, str) and bool(re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", text))


def check_card(c):
    need(isinstance(c, dict) and set(c) == {"item","place","points","deadline"}, "请填写任务卡的四个字段。")
    need(isinstance(c["item"], str) and c["item"] and len(c["item"]) <= 160 and
         parse(c["item"])["item"] == c["item"], "请从虚拟菜单选择餐品与份数。")
    need(c["place"] in PLACES, "请从虚构校园选择一个公共交接点。")
    need(clock(c["deadline"]), "请确认最晚送达时间，格式 HH:MM。")
    need(type(c["points"]) is int and 1 <= c["points"] <= 30, "请给出 1–30 的整数虚拟积分。")


def envelope(task, src, dst, kind, body):
    return dict(v="1.0", id="m-"+uuid4().hex[:16], taskId=task, type=kind,
                at=datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00","Z"),
                body=body, **{"from":src, "to":dst})


class Tuntun(Thread):
    """Each fictional owner's rules run inside that owner's independent worker."""
    def __init__(self, profile):
        super().__init__(name="tuntun-"+profile["id"], daemon=True)
        self.profile = profile
        self.uid = profile["id"]
        self.box = Queue()
        self.memory = {}
        self.start()

    def send(self, packet, probe=False, scope="near"):
        future = Future()
        # Scope is local policy context, not an extra TUNTUN/1.0 wire field.
        # A late response after a timeout must write to the discarded memory only.
        self.box.put((json.dumps(packet,ensure_ascii=False), probe, scope, self.memory, future))
        return future

    def run(self):
        while True:
            item = self.box.get()
            if item is None:
                return
            raw, probe, scope, memory, result = item
            try:
                result.set_result(self.receive(json.loads(raw), probe, scope, memory))
            except Exception as err:
                result.set_exception(err)

    def receive(self, msg, probe, scope="near", memory=None):
        assert msg["to"] == self.uid
        if memory is None:
            memory = self.memory
        task, src, kind, body = msg["taskId"], msg["from"], msg["type"], msg["body"]
        if kind == "task.invite":
            verdict = screen(self.profile, body, src, scope)
            if not probe:
                memory[task] = {"card":body, "eligible":verdict["ok"], "stage":kind}
            out = {"reason":verdict["reason"]}
            if verdict["ok"]:
                out["eta"] = verdict["eta"]
            return envelope(task, self.uid, src, "rule.pass" if verdict["ok"] else "rule.reject", out)
        record = memory.setdefault(task, {})
        if kind in ("rule.reject", "rule.pass"):
            record[src] = {"ok":kind == "rule.pass", "eta":body.get("eta",""),"reason":body["reason"]}
            return record[src].copy()
        if kind == "offer.propose":
            need(record.get(src,{}).get("ok"), "提议方尚未通过筛选。",409)
            record["terms"] = body
        if kind == "offer.accept":
            need(record.get("eligible") and body["place"] == record["card"]["place"], "交接地点不符。",409)
            record["terms"] = body
        if kind == "deal.confirm":
            need(body == record.get("terms"), "双方条款不一致，须重新确认。",409)
        record["stage"] = kind
        return True


class Engine:
    def __init__(self, db_path=":memory:"):
        self.lock = RLock()
        self.ledger = Ledger(db_path)
        self.peers = {key:Tuntun(value) for key,value in P.items()}
        self.cache = {}
        self.rev = 0
        self.reset()

    def close(self):
        with self.lock:
            for peer in self.peers.values():
                peer.box.put(None)
            for peer in self.peers.values():
                peer.join(timeout=1)
            self.ledger.db.close()

    def reset(self):
        with self.lock, self.ledger.db:
            self._reset()

    def _reset(self, requester=A, scope="near"):
        task = self.ledger.issue()
        for peer in self.peers.values():
            peer.memory = {}
        self._digest = None
        self.data = dict(stage="start", taskId=task, card={}, events=[], approvals=[],
                         requester=requester, scope=scope, near=[p["id"] for p in nearby(requester, scope)],
                         source="", orderRef="",
                         helper="", results={}, terms={}, reviews={}, balances={key:30 for key in P})

    def history(self, uid=None):
        with self.lock:
            need(uid is None or (isinstance(uid, str) and uid in P), "请从模拟名单选择主人。")
            return self.ledger.history(uid)

    def risks(self):
        with self.lock:
            return self.ledger.risks()

    def _deny(self, owner, action, failure):
        try:
            self.ledger.audit(self.data["taskId"], owner, action, failure)
        except sqlite3.Error:
            raise Problem("拦截记录暂时无法保存，请稍后再试。", 503) from None
        raise Problem(str(failure), failure.code) from None

    def check_text(self, text, owner, action="import", allow_order=True):
        """导入入口在提取信息前检查原文；失败仅记录固定分类和提示语。"""
        with self.lock:
            need(isinstance(owner, str) and owner in P, "请从模拟名单选择主人。")
            need(isinstance(text, str) and text.strip() and len(text) <= 16384, "请输入有效内容。")
            try:
                screen_text(text, allow_order)
            except Rejected as failure:
                label = action if action in ("import", "parse", "supplement", "publish", "chat") else "import"
                self._deny(owner, label, failure)

    def check_order(self, source, order_no, owner):
        """预览仅校验、查重和返回尾号；确认发布才会占用外卖单号。"""
        with self.lock:
            need(isinstance(owner, str) and owner in P, "请从模拟名单选择主人。")
            try:
                digest, ref = self.ledger.identify(source, order_no)
                self.ledger.check_unused(digest)
                return ref
            except Rejected as failure:
                self._deny(owner, "import", failure)
            except sqlite3.Error:
                raise Problem("本地订单记录暂时不可用，请稍后再试。", 503) from None

    def _bind_order(self, request):
        """导入时绑定，发布时只允许沿用或复述，不能在草稿中擦除或换号。"""
        if "source" not in request and "orderNo" not in request:
            return
        source, number = request.get("source", ""), request.get("orderNo", "")
        if not self._digest and source == number == "":
            return
        digest, ref = self.ledger.identify(source, number)
        if self._digest and (digest != self._digest or source != self.data["source"]):
            raise Rejected("order", "外卖草稿已绑定订单，请勿更换来源或号码。", 409)
        self.ledger.check_unused(digest)
        self._digest = digest
        self.data.update(source=source, orderRef=ref)

    def state(self):
        with self.lock:
            workers = [k for k,p in self.peers.items() if p.is_alive()]
            return dict(deepcopy(self.data), rev=self.rev, online=len(workers),agents=workers)

    def deliver(self, msg):
        self.data["events"].append(msg)
        return self.peers[msg["to"]].send(msg, scope=self.data["scope"])

    def transmit(self, src, dst, kind, body):
        return self.deliver(envelope(self.data["taskId"],src,dst,kind,body)).result(timeout=4)

    def broadcast(self, card):
        d = self.data
        # All invite packets enter separate mailboxes before we wait for replies.
        jobs = [self.deliver(envelope(d["taskId"],d["requester"],k,"task.invite",card)) for k in d["near"]]
        for job in jobs:
            reply = job.result(timeout=4)
            d["results"][reply["from"]] = self.deliver(reply).result(timeout=4)

    def probe(self, m):
        """External protocol test: real rule processing; no task memory or point changes."""
        need(isinstance(m,dict) and set(m) == {"v","id","taskId","from","to","type","at","body"}, "消息字段不完整或多余。")
        need(m["v"] == "1.0" and m["type"] == "task.invite", "联调仅支持 1.0 task.invite。")
        need(m["from"] == A and m["to"] in NEAR, "发件人或目标不在联调范围。",403)
        for key in ("id","taskId"):
            need(isinstance(m[key],str) and re.fullmatch("[a-zA-Z0-9_-]{1,64}",m[key]),"消息或任务 ID 格式错误。")
        try:
            stamp = m["at"]
            need(isinstance(stamp,str) and re.fullmatch(
                 r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)",stamp,re.ASCII)
                 and datetime.fromisoformat(stamp.replace("Z","+00:00")).tzinfo, "请使用含时区的时间戳。")
        except ValueError:
            raise Problem("时间戳无效。")
        check_card(m["body"])
        if m["id"] in self.cache:
            original,reply = self.cache[m["id"]]
            need(original == m, "同 ID 消息内容冲突。",409)
            return reply
        reply = self.peers[m["to"]].send(m,True).result(timeout=4)
        self.cache[m["id"]] = (m,reply)
        return reply

    def action(self, req):
        # One version check, one owner decision, and all its effects commit together.
        # Do not expose partial inbox messages if a peer failed to acknowledge.
        with self.lock:
            previous = deepcopy(self.data)
            previous_rev, previous_digest = self.rev, self._digest
            memory = {k:deepcopy(t.memory) for k,t in self.peers.items()}
            try:
                with self.ledger.db:
                    result = self._apply(deepcopy(req))
                    if self.data["events"]:  # drafts are not published history
                        self.ledger.save(self.data)
                return result
            except Exception as err:
                self.data, self.rev, self._digest = previous, previous_rev, previous_digest
                for k, t in self.peers.items():
                    t.memory = memory[k]
                if isinstance(err, Rejected):
                    self._deny(req["owner"], req["action"], err)
                if isinstance(err, sqlite3.Error):
                    raise Problem("本地订单记录暂时不可用，请稍后再试。", 503) from None
                raise

    def _apply(self, req):
        need(isinstance(req,dict), "请求必须是 JSON 对象。")
        need(type(req.get("rev")) is int and req["rev"] == self.rev, "页面状态已变化，请同步后再确认。",409)
        a, owner = req.get("action"),req.get("owner")
        d = self.data
        # A new process starts from revision zero. The optional task ID also guards
        # against a tab with the same revision, but from a previous session.
        need("taskId" not in req or req["taskId"] == d["taskId"], "本单已切换，请同步后重新核对。",409)
        need(isinstance(a,str) and a in ACTION_FIELDS, "未识别的操作。")
        need(set(req) <= {"taskId","rev","action","owner"} | ACTION_FIELDS[a],
             "存在本步骤不支持的字段，请重新核对。")
        requester = d["requester"]
        # The optional owner-less reset is kept only for the V3 default identity.
        if not (a == "reset" and "owner" not in req and requester == A):
            need(isinstance(owner, str) and owner in P, "请从模拟名单选择主人。", 403)
        stage, helper, card, terms = d["stage"], d["helper"], d["card"], d["terms"]
        def gate(allowed, who):
            need(stage in allowed.split(), "当前进度不允许该操作。",409)
            need(owner == who, "只能由指定主人亲自确认。",403)

        def mark(stage2, detail=None):
            d["stage"] = stage2
            d["approvals"].append(dict(action=a, owner=owner, detail=detail or {}, rev=self.rev+1))

        if a == "reset":
            need("owner" not in req or owner == requester, "仅发单方可重置本轮演示。",403)
            self._reset()
        elif a == "retry":
            gate("empty cancelled",requester)
            digest = self._digest
            self.ledger.check_unused(digest)
            self._reset(requester, d["scope"])
            self._digest = digest
            self.data.update(stage="draft", card=deepcopy(card), source=d["source"], orderRef=d["orderRef"])
        elif a == "parse":
            gate("start draft", owner if stage == "start" else requester)
            text = req.get("text")
            need(isinstance(text,str) and text.strip() and len(text)<=200, "请说一句带饭需求（200 字以内）。")
            screen_text(text)
            scope = req.get("scope", d["scope"])
            need(scope in ("near", "campus"), "请选择附近或全校范围。")
            self._bind_order(req)
            d.update(requester=owner, scope=scope, near=[p["id"] for p in nearby(owner, scope)])
            d["card"] = parse(text)
            d["stage"] = "draft"   # no raw text is stored
        elif a == "supplement":
            gate("draft", requester)
            text = req.get("text")
            need(isinstance(text,str) and text.strip() and len(text)<=200, "请输入需要补充的餐品、地点、时间或积分。")
            screen_text(text)
            fields = {k:v for k,v in parse(text).items() if v not in ("", None)}
            need(fields, "还没识别出有效信息，可以从下方直接选择。")
            d["card"] = {**card, **fields}
        elif a == "publish":
            gate("draft",requester)
            card = req.get("card")
            if isinstance(card, dict):
                for value in card.values():
                    if isinstance(value, str):
                        screen_text(value)
            check_card(card)
            need(card["deadline"]>"11:45","约定时间应晚于模拟发单时间 11:45。")
            self._bind_order(req)
            self.ledger.reserve(d["taskId"], self._digest)
            d["card"] = card
            self.broadcast(card)
            mark("matching" if any(r["ok"] for r in d["results"].values()) else "empty", card)
        elif a in ("propose","decline"):
            need(stage == "matching","请等待有效的询问。",409)
            if owner == requester:
                raise Rejected("self", "发单人不能接自己的任务。", 403)
            need(owner in d["near"] and d["results"].get(owner,{}).get("ok"),"此主人没有待答复的邀请。",403)
            if a == "decline":
                reason = "主人这次不方便，先婉拒啦。"
                self.transmit(owner,requester,"offer.decline",{"reason":reason})
                d["results"][owner] = dict(ok=False,eta="",reason=reason)
                mark("matching" if any(r["ok"] for r in d["results"].values()) else "empty")
            else:
                points, eta = req.get("points"),req.get("eta")
                need(type(points) is int and P[owner]["minPoints"]<=points<=card["points"], "提议须在本人最低积分与任务预算之间。")
                need(clock(eta) and d["results"][owner]["eta"]<=eta<=min(card["deadline"],P[owner]["free"][-5:]),
                     "交接时间不能早于可达时间或超过双方时限。")
                proposal = dict(place=card["place"], points=points, eta=eta)
                self.transmit(owner,requester,"offer.propose",proposal)
                d["terms"],d["helper"] = proposal,owner
                for k,v in d["results"].items():
                    if k!=owner and v["ok"]:
                        self.transmit(requester,k,"task.cancel",{"reason":"已有同学提出方案，本轮先不打扰啦。"})
                mark("offered",proposal)
        elif a=="accept":
            gate("offered",requester)
            self.transmit(requester,helper,"offer.accept",terms)
            mark("accepted",terms)
        elif a=="confirm":
            gate("accepted",helper)
            self.transmit(helper,requester,"deal.confirm",terms)
            mark("agreed",terms)
        elif a in ("pickup","arrive"):
            gate("agreed" if a=="pickup" else "picked",helper)
            destination = dict(place=terms["place"])
            self.transmit(helper,requester,"meal.picked" if a=="pickup" else "meal.arrived",destination)
            mark("picked" if a=="pickup" else "arrived", destination)
        elif a=="receive":
            gate("arrived",requester)
            mark("received",terms)
        elif a=="settle":
            gate("received",requester)
            amount = terms["points"]
            need(d["balances"][requester]>=amount, "虚拟积分不足。",409)
            self.transmit(requester,helper,"points.settle",dict(points=amount))
            d["balances"][requester] -= amount
            d["balances"][helper] += amount
            mark("settled",dict(points=amount))
        elif a=="rate":
            need(stage=="settled","请等待积分确认，或本单已经结束。",409)
            need(owner in (requester,helper), "只允许本单双方互评。",403)
            need(owner not in d["reviews"],"这位主人已评价。",409)
            stars,tag = req.get("stars"),req.get("tag")
            need(type(stars) is int and 1<=stars<=5 and tag in TAGS,"请选择 1–5 星和一条评价。")
            rating = dict(stars=stars,tag=tag)
            self.transmit(owner,helper if owner==requester else requester,"review.submit",rating)
            d["reviews"][owner]=rating
            mark("done" if len(d["reviews"])==2 else "settled",rating)
        elif a=="cancel":
            need(stage in ("draft","matching","offered","accepted","agreed","empty"), "已取餐后不能直接撤单。",409)
            need(owner == requester or (helper and owner == helper), "仅本单当事主人能撤回。",403)
            for dest in ([helper] if helper else [k for k,v in d["results"].items() if v["ok"]]):
                self.transmit(owner, requester if owner==helper else dest,"task.cancel",dict(reason="主人撤回约定，积分没有变化。"))
            mark("cancelled")
        else:
            raise Problem("未识别的操作。")
        self.rev+=1
        return self.state()
