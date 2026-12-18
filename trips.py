"""校园顺路池：限定虚拟菜单、带版本的报价、逐人授权与多单履约。

本轮和单任务演示的积分相互独立；仅共用虚拟同学和它们的真实消息队列。
规划、天气查询不属于主人授权。任何写入都由 act 以一个版本原子提交。
"""
from copy import deepcopy
from datetime import datetime, timezone
from secrets import randbits, token_urlsafe
from threading import RLock
from time import monotonic
from uuid import uuid4

from engine import P, MENU, clock, envelope, need, Problem
import routing
import weather


DEMO = (
    ("s01", "照烧鸡腿饭", 6, "canteen", "lib", "12:00", "12:16"),
    ("s03", "番茄炒蛋饭", 7, "canteen", "d3",  "12:01", "12:25"),
    ("s05", "牛肉饭",     9, "canteen", "d5",  "12:02", "12:21"),
    ("s06", "热干面",     5, "tea",     "lab", "12:05", "12:14"),
    ("s07", "鸡排饭",     3, "canteen", "gym", "12:04", "12:25"),
    ("s02", "黄焖鸡饭",   5, "canteen", "d5",  "12:00", "12:23"),
)
NOTICES = {
    "rain": "路上有雨，我会把餐袋护好，到了再提醒你下楼，不用在雨里等。",
    "wait": "窗口还在备餐，我正在等。取到餐会马上告诉你。",
    "delay": "路上比预计慢一些，请先别出门。如果需要改时间，我们再一起确认。",
    "wind": "现在风有点大，请在约定地点内侧等候，我到后会提醒你。",
    "hot": "天气炎热，请先在阴凉处等候。我到约定地点后会提醒你。",
}
# 所有订单细节只允许在发单时传入；提议和同意均引用已锁定的报价。
FIELDS = {
    "create": {"item", "qty", "points", "pickup", "drop", "ready", "deadline"},
    "propose": {"token", "mode"}, "step": {"index"}, "notify": {"id", "reason"},
    "rate": {"id", "stars"},
    **{a: {"id"} for a in ("accept", "decline", "receive", "settle", "withdraw")},
    **{a: set() for a in ("start", "cancel", "reset")},
}
PREFS = {"uid", "start", "end", "now", "until", "capacity", "minPoints", "avoidSlope", "required"}
TERMS = ("item", "qty", "points", "pickup", "drop", "deadline", "eta")


def _integer(n, lo, hi):
    return type(n) is int and lo <= n <= hi


def _student(uid):
    need(isinstance(uid, str) and uid in P, "请用虚拟同学身份操作。", 403)


def _fresh():
    return dict(stage="open", rider="", eta="", reviews={}, ahead=0, notice="")


def _new(data, owner, item, points, pickup, drop, ready, deadline, qty=1):
    key = f"A{len(data['orders']) + 1:02d}"
    data["orders"][key] = dict(id=key, owner=owner, item=item, qty=qty, points=points,
                               pickup=pickup, drop=drop, ready=ready, deadline=deadline, **_fresh())
    return key


def _round():
    d = dict(orders={}, balances={uid: 30 for uid in P}, events=[], approvals=[], trip=None)
    for demo in DEMO:
        _new(d, *demo)
    return d


def _terms(order):
    return {k: order[k] for k in TERMS}


class Trips:
    TTL = 300

    def __init__(self, core=None):
        # 使用同一把锁，单单的重置或消息回滚不可能覆盖另一笔正在投递的状态。
        self.core = core
        self.lock = core.lock if core else RLock()
        self.rev = randbits(30) + 1  # 服务重启后旧页面的确认不应作用于同名示例单
        self.data = _round()
        self.quotes = {}

    def _busy(self):
        trip = self.data["trip"]
        return bool(trip and trip["stage"] != "done")

    def state(self, uid):
        admin = uid == "admin"
        if not admin:
            _student(uid)
        with self.lock:
            d = self.data
            trip = d["trip"]
            rider = trip["rider"] if trip else ""
            orders = [o for o in d["orders"].values()
                      if admin or o["stage"] == "open" or uid in (o["owner"], o["rider"])]
            # 发单人只看到自己这单的 ETA、前方交接站计数与涉及自己的消息。
            out = dict(rev=self.rev, uid=uid, rider=rider, busy=self._busy(), orders=orders,
                       trip=trip if admin or uid == rider else None, notices=NOTICES,
                       events=[e for e in d["events"] if admin or uid in (e["from"], e["to"])],
                       approvals=[a for a in d["approvals"] if admin or uid == a["uid"]],
                       balance=d["balances"].get(uid, 0))
            if admin:
                out["balances"] = d["balances"]
            return deepcopy(out)

    def _check(self, cmd):
        need(isinstance(cmd, dict), "请提交 JSON 对象。")
        _student(cmd.get("uid"))
        need(type(cmd.get("rev")) is int and cmd["rev"] == self.rev,
             "订单有新进展，请刷新并重新核对。", 409)
        return cmd["uid"]

    def _inputs(self, cmd):
        uid = self._check(cmd)
        need(set(cmd) <= {"uid", "rev", "prefs", "weather"}, "规划请求含多余信息。")
        raw = cmd.get("prefs", {})
        need(isinstance(raw, dict) and set(raw) <= PREFS, "请核对路线偏好。")
        need(raw.get("uid", uid) == uid, "只能为自己规划行程。", 403)
        advisory = self._busy()
        d = self.data
        prefs = dict(uid=uid, start="canteen", end="d3", now="12:00", until="12:30",
                     capacity=P[uid]["capacity"], minPoints=P[uid]["minPoints"],
                     avoidSlope=False, required=[])
        if advisory:
            t = d["trip"]
            need(t["rider"] == uid and t["stage"] == "active", "本轮还有行程在处理，请先完成它。", 409)
            last = t["plan"]["steps"][t["index"]-1] if t["index"] else None
            start = last["node"] if last else t["prefs"]["start"]
            now = last["eta"] if last else t["prefs"]["now"]
            orders = [d["orders"][k] for k in t["plan"]["ids"]
                      if d["orders"][k]["stage"] in ("agreed", "picked")]
            prefs.update(t["prefs"])
            prefs.update(now=now)
            prefs.update(raw)
            # 前端可复用原出发参数，但不能让已走过的路在重算时倒退。
            if prefs["now"] == t["prefs"]["now"]:
                prefs["now"] = now
            prefs.update(start=start, required=[o["id"] for o in orders],
                         picked=[o["id"] for o in orders if o["stage"] == "picked"])
            need(clock(prefs["now"]) and prefs["now"] >= now,
                 "当前时间不得早于上一站，建议按已完成进度重算。")
        else:
            prefs.update(raw)
            orders = [o for o in d["orders"].values() if o["stage"] == "open"]
        need(clock(prefs["now"]) and clock(prefs["until"])
             and "11:30" <= prefs["now"] < prefs["until"] <= "13:30",
             "请在模拟午间 11:30–13:30 内选择有效时段。")
        need(_integer(prefs["capacity"], 1, 3) and _integer(prefs["minPoints"], 1, 30),
             "携带量应为 1–3 份，最低积分应为 1–30。")
        required = prefs["required"]
        need(isinstance(required, list) and all(isinstance(k, str) for k in required)
             and len(required) == len(set(required)) and set(required) <= {o["id"] for o in orders},
             "必选订单重复或已经离开订单池。", 409)
        code = cmd.get("weather", "sun")
        need(code in ("sun", "rain", "heavy", "storm", "hot", "wind", "live"), "请选择支持的天气。")
        return deepcopy((orders, prefs, code, advisory))

    def plan(self, command):
        # 网络和路线搜索绝不占用订单锁。搜索期间若订单变化，丢弃过时结果。
        cmd = deepcopy(command)
        with self.lock:
            orders, prefs, code, advisory = self._inputs(cmd)
        try:
            sky = weather.get_weather(code)
            result = routing.solve(orders, prefs, sky)
        except ValueError as err:
            raise Problem(str(err)) from None
        if advisory:
            expected = {o["id"]: o["eta"] for o in orders}
            for plan in result["plans"]:
                plan["changes"] = [
                    dict(id=k, agreed=expected[k], predicted=s["eta"])
                    for s in plan["steps"] if s["kind"] == "drop" for k in s["ids"]
                    if expected[k] != s["eta"]
                ]
                if plan["changes"]:
                    plan["tips"].append("重算是预估，不会修改双方约定；时间有变请先通知对方。")
        with self.lock:
            self._check(cmd)
            ticket = token_urlsafe(18) if result["plans"] and not advisory else ""
            result.update(rev=self.rev, token=ticket, prefs=prefs, weather=sky, advisory=advisory)
            if ticket:
                if len(self.quotes) >= 64:
                    del self.quotes[next(iter(self.quotes))]
                self.quotes[ticket] = (monotonic() + self.TTL, deepcopy(result))
            return result

    def _deliver(self, messages):
        """把同一批消息先并发入队再逐一等候；失败时恢复各个收件箱的记忆。"""
        if not self.core or not messages:
            return
        peers = self.core.peers
        before = {k: deepcopy(peers[k].memory) for k in {m["to"] for m in messages}}
        try:
            jobs = [peers[m["to"]].send(m) for m in messages]
            for job in jobs:
                need(job.result(timeout=4) is True, "收件豚豚没有确认，请刷新重试。", 503)
        except Exception:
            # 迟到的任务将继续写入已被丢弃的旧字典，不会污染新一轮。
            for k, memory in before.items():
                peers[k].memory = memory
            raise Problem("豚豚暂时没有回应。订单和积分未变，请刷新后重试。", 503) from None

    def act(self, command):
        cmd = deepcopy(command)
        with self.lock:
            uid = self._check(cmd)
            action = cmd.get("action")
            need(isinstance(action, str) and action in FIELDS, "未知行程操作。")
            extras = {"role"} if action == "rate" and "role" in cmd else set()
            need(set(cmd) == {"uid", "rev", "action"} | FIELDS[action] | extras,
                 "本步骤字段不完整或含额外内容，请核对。")
            before = self.data
            self.data = deepcopy(before)
            try:
                self._apply(uid, action, cmd)
                self._deliver(self.data["events"][len(before["events"]):])
            except Exception:
                self.data = before
                raise
            self.rev += 1
            self.quotes.clear()
            return self.state(uid)

    def _apply(self, uid, action, cmd):
        d = self.data
        orders, balances, t = d["orders"], d["balances"], d["trip"]
        key = cmd.get("id", "")
        if "id" in cmd:
            need(isinstance(key, str) and key in orders, "没有该订单。", 409)
        order = orders.get(key)
        log = dict(uid=uid, rev=self.rev+1, action=action, id=key,
                   at=datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"))

        def send(o, kind, text, *, sender=None, **fields):
            src = sender or uid
            dst = o["owner"] if src == o["rider"] else o["rider"]
            need(dst in P and src in (o["owner"], o["rider"]) and src != dst, "本单身份不符。", 403)
            body = dict(id=o["id"], action=action, text=text, **fields)
            msg = envelope(t["id"] + "-" + o["id"], src, dst, kind, body)
            msg["v"] = "1.1"
            d["events"].append(msg)

        def customer(*stages):
            need(uid == order["owner"], "请由本单发单人亲自确认。", 403)
            need(order["stage"] in stages, "本单进度已变化，请刷新。", 409)

        def rider(*stages):
            need(t and uid == t["rider"], "请由本趟骑士亲自确认。", 403)
            need(t["stage"] in stages, "当前行程阶段不支持此操作。", 409)

        if action == "reset":
            need(not self._busy(), "行程未完成，请先履约或撤回提议。", 409)
            need(not t or t["rider"] == uid, "请由上趟骑士重置演示。", 403)
            self.data = _round()
            return
        if action == "create":
            need(cmd["item"] in MENU and _integer(cmd["qty"], 1, 3), "请在虚拟菜单选择 1–3 份餐品。")
            need(cmd["pickup"] in ("canteen", "tea") and cmd["drop"] in ("lib", "d3", "d5", "lab", "gym"),
                 "请选择校园公共取餐点和交接点。")
            need(clock(cmd["ready"]) and clock(cmd["deadline"])
                 and "11:30" <= cmd["ready"] < cmd["deadline"] <= "13:30",
                 "请在 11:30–13:30 内选择出餐和送达时间。")
            need(_integer(cmd["points"], 1, 30), "仅限 1–30 的整数虚拟积分。")
            pending = [o for o in orders.values() if o["owner"] == uid
                       and o["stage"] not in ("withdrawn", "settled", "done")]
            need(cmd["points"] + sum(o["points"] for o in pending) <= balances[uid],
                 "扣除其他未结单的预算后，剩余积分不足。", 409)
            need(not any(all(o[x] == cmd[x] for x in FIELDS[action] - {"points"}) for o in pending),
                 "已存在相同需求，请勿重复发单。", 409)
            # 待确认单仍保留位置，保证整趟撤回时不会超出规划器的候选池上限。
            need(len(orders) < 48 and sum(o["stage"] in ("open", "offered", "accepted")
                                         for o in orders.values()) < 12,
                 "本轮订单池已满，请先完成已有任务。", 409)
            log["id"] = _new(d, uid, **{k: cmd[k] for k in FIELDS[action]})
        elif action == "withdraw":
            customer("open")
            order["stage"] = "withdrawn"
        elif action == "propose":
            need(not self._busy(), "本轮已有行程占用订单。", 409)
            token = cmd["token"]
            need(isinstance(token, str) and token in self.quotes, "方案已失效，请重新规划。", 409)
            expiry, quote = self.quotes[token]
            need(quote["prefs"]["uid"] == uid, "这不是你的路线方案。", 403)
            need(expiry > monotonic() and quote["rev"] == self.rev, "方案已过期，请重新规划。", 409)
            plan = next((p for p in quote["plans"] if p["mode"] == cmd["mode"]), None)
            need(plan, "请选择本次生成的方案。")
            keys = plan["ids"]
            eta = {k: s["eta"] for s in plan["steps"] if s["kind"] == "drop" for k in s["ids"]}
            need(keys and len(set(keys)) == len(keys) and set(keys) == set(eta), "路线缺少交接站。", 409)
            t = d["trip"] = dict(id="trip-" + uuid4().hex[:16], stage="waiting", rider=uid, index=0,
                                  prefs=quote["prefs"], weather=quote["weather"], plan=plan)
            for k in keys:
                o = orders[k]
                need(o["stage"] == "open" and o["owner"] != uid and eta[k] <= o["deadline"],
                     "订单不可接，请重新规划。", 409)
                o.update(stage="offered", rider=uid, eta=eta[k])
                send(o, "batch.propose", "骑士已核对路线，请确认积分、时间和见面地点。", **_terms(o))
            log.update(ids=keys, mode=cmd["mode"])
        elif action == "accept":
            customer("offered")
            order["stage"] = "accepted"
            send(order, "batch.accept", "发单人已同意这单的交接安排。", **_terms(order))
            if all(orders[k]["stage"] == "accepted" for k in t["plan"]["ids"]):
                t["stage"] = "ready"
        elif action in ("cancel", "decline"):
            if action == "cancel":
                rider("waiting", "ready")
            else:
                customer("offered", "accepted")
                need(t["stage"] in ("waiting", "ready"), "请先核对当前阶段。", 409)
                send(order, "batch.decline", "这次不方便，整趟提议撤回。")
            for k in t["plan"]["ids"]:
                o = orders[k]
                if k != key:
                    send(o, "batch.release", "拼单方案已撤回，您的单已回到顺路池，积分未变。", sender=t["rider"])
                o.update(_fresh())
            d["trip"] = t = None
        elif action == "start":
            rider("ready")
            for k in t["plan"]["ids"]:
                o = orders[k]
                need(o["stage"] == "accepted", "还有发单人未确认。", 409)
                o["stage"] = "agreed"
                send(o, "route.confirm", "骑士已确认，按约定路线出发。", **_terms(o))
            t["stage"] = "active"
        elif action == "step":
            rider("active")
            steps = t["plan"]["steps"]
            i = t["index"]
            need(type(cmd["index"]) is int and cmd["index"] == i < len(steps), "请按行程顺序确认本站。", 409)
            need(not any(orders[k]["stage"] == "arrived" for k in t["plan"]["ids"]),
                 "本站还有同学未当面确认收餐，请先完成交接。", 409)
            step = steps[i]
            picking = step["kind"] == "pickup"
            for k in step["ids"]:
                o = orders[k]
                need(o["stage"] == ("agreed" if picking else "picked"), "请先逐站核对取送状态。", 409)
                o["stage"] = "picked" if picking else "arrived"
                if not picking:
                    o["ahead"] = 0
                send(o, "delivery.update", "餐已取好，正在送来。" if picking else "已到约定地点，请当面核对餐品。",
                     node=step["node"], stage=o["stage"], eta=step["eta"])
            t["index"] += 1
            if t["index"] == len(steps):
                t["stage"] = "finished"
            log.update(index=i, ids=step["ids"], kind=step["kind"])
        elif action == "notify":
            rider("active")
            reason = cmd["reason"]
            need(order["rider"] == uid and order["stage"] in ("agreed", "picked"),
                 "仅可通知本趟未送达的发单人。", 409)
            need(isinstance(reason, str) and reason in NOTICES, "请选择提示模板。")
            need(order["notice"] != NOTICES[reason], "刚发送过相同提醒。", 409)
            need(not (reason == "wait" and order["stage"] == "picked"), "餐已取好，请选择其他提醒。", 409)
            order["notice"] = NOTICES[reason]
            send(order, "weather.alert" if reason in ("rain", "wind", "hot") else "delay.predict",
                 order["notice"], reason=reason)
            log["reason"] = reason
        elif action == "receive":
            customer("arrived")
            order["stage"] = "received"
            send(order, "delivery.receive", "发单人已当面确认收餐，尚未结算。")
        elif action == "settle":
            customer("received")
            amount = order["points"]
            need(balances[uid] >= amount, "虚拟积分不足。", 409)
            balances[uid] -= amount
            balances[order["rider"]] += amount
            order["stage"] = "settled"
            send(order, "points.settle", f"发单人已确认结算 {amount} 虚拟积分。", points=amount)
            log["points"] = amount
        elif action == "rate":
            need(uid in (order["owner"], order["rider"]), "仅本单双方可以评价。", 403)
            role = "customer" if uid == order["owner"] else "rider"
            need(cmd.get("role", role) == role, "请切换到本单对应身份再评价。", 403)
            need(order["stage"] == "settled" and uid not in order["reviews"], "请先结算，每人仅可评价一次。", 409)
            need(_integer(cmd["stars"], 1, 5), "请选择 1–5 星。")
            order["reviews"][uid] = cmd["stars"]
            if len(order["reviews"]) == 2:
                order["stage"] = "done"
            send(order, "review.submit", "已完成评价。", stars=cmd["stars"])
            log["stars"] = cmd["stars"]

        if t and action not in ("create", "withdraw"):
            log["tripId"] = t["id"]
            # 计的是尚未交接的其他站数，不暴露其他同学的地址、菜名或身份。
            ahead = 0
            for step in t["plan"]["steps"][t["index"]:]:
                if step["kind"] == "drop":
                    for k in step["ids"]:
                        orders[k]["ahead"] = ahead
                    ahead += 1
            if t["stage"] == "finished" and all(orders[k]["stage"] == "done" for k in t["plan"]["ids"]):
                t["stage"] = "done"
        d["approvals"].append(log)
