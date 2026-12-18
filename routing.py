"""校园步行方案。只读求解，不改订单、不代替任何一方确认。

图边是虚构道路，距离单位米。天气影响路段耗时；每个停靠点向上取整
到分钟。最多组合三单，枚举所有先取后送、可合并停靠的顺序。
"""
import re
from collections import Counter, defaultdict
from functools import lru_cache
from heapq import heappop, heappush
from itertools import combinations
from math import ceil
from typing import NamedTuple

NODES = {
    "canteen": {"x": 59, "y": 158, "name": "二食堂"},
    "tea": {"x": 85, "y": 64, "name": "茶饮站"},
    "lib": {"x": 205, "y": 115, "name": "图书馆东门"},
    "d3": {"x": 358, "y": 70, "name": "3号楼大堂"},
    "d5": {"x": 339, "y": 207, "name": "5号楼门口"},
    "lab": {"x": 205, "y": 209, "name": "实验楼大厅"},
    "gym": {"x": 232, "y": 40, "name": "体育馆南门"},
    "x1": {"x": 114, "y": 115, "name": "西路口"},
    "x2": {"x": 280, "y": 115, "name": "东路口"},
    "x3": {"x": 280, "y": 160, "name": "连廊东口"},
    "x4": {"x": 205, "y": 160, "name": "连廊西口"},
}
EDGES = [
    # 两端、米数、连廊、坡路
    ["canteen", "x1", 160, False, False], ["x1", "lib", 190, False, False],
    ["lib", "x2", 150, False, False], ["x2", "d3", 180, False, False],
    ["canteen", "tea", 210, False, False], ["tea", "x1", 120, False, False],
    ["tea", "gym", 300, False, True], ["gym", "lib", 160, False, False],
    ["gym", "d3", 260, False, True], ["canteen", "x4", 300, True, False],
    ["lib", "x4", 90, True, False], ["x4", "x3", 150, True, False],
    ["x3", "x2", 90, True, False], ["x3", "d5", 150, True, False],
    ["x4", "lab", 100, False, False], ["lab", "d5", 280, False, False],
    ["d3", "d5", 255, False, True],
]
# 露天与连廊的步行速度，米/分钟；雷暴不提供新增行程。
_SPEED = {"sun": (70, 70), "rain": (50, 65), "heavy": (36, 52),
          "hot": (55, 66), "wind": (47, 61)}
_MAX_BATCH = 3
_PICK_MIN, _DROP_MIN = 1, 2


class _Leg(NamedTuple):
    minutes: int
    path: tuple
    meters: int
    covered: int
    slope: int


@lru_cache(maxsize=10)
def _paths(code, avoid_slope):
    """Dijkstra；转弯处不重复取整。存储完整路口序列，供地图按路段画线。"""
    open_speed, covered_speed = _SPEED[code]
    graph = defaultdict(list)
    for a, b, length, covered, slope in EDGES:
        if avoid_slope and slope:
            continue
        # 以两种步速之积为分母的整数代价，避免浮点误差造成 ETA 跳变。
        weight = length * (open_speed if covered else covered_speed)
        for src, dst in ((a, b), (b, a)):
            graph[src].append((dst, weight, length, covered * length, slope * length))
    legs = {}
    divisor = open_speed * covered_speed
    for start in NODES:
        queue = [(0, 0, (start,), 0, 0)]
        while queue:
            cost, meters, path, cover, uphill = heappop(queue)
            here = path[-1]
            if (start, here) in legs:
                continue
            legs[start, here] = _Leg(ceil(cost / divisor), path, meters, cover, uphill)
            for dst, weight, length, dry, slope in graph[here]:
                if (start, dst) not in legs:
                    heappush(queue, (cost + weight, meters + length, (*path, dst),
                                     cover + dry, uphill + slope))
    return legs


def _minutes(clock):
    if not isinstance(clock, str) or not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", clock):
        raise ValueError("请填写 HH:MM 格式的时间。")
    return 60 * int(clock[:2]) + int(clock[3:])


@lru_cache(maxsize=1440)
def _clock(t):
    return f"{t // 60:02d}:{t % 60:02d}"


def _ids(items):
    if (not isinstance(items, list) or not all(isinstance(i, str) and i for i in items)
            or len(set(items)) != len(items)):
        raise ValueError("请核对必带单或已取餐的订单号。")
    return set(items)


def _score(meters, detour, points, slack, count, cover, code):
    """30 顺路度、25 余量、15 绕行成本、15 积分、10 天气、5 合单偏好。"""
    route = 30 * (1 - detour / max(1, meters))
    punctual = 25 * min(1, (slack + 3) / 10)
    extra = 15 * max(0, 1 - detour / 700)
    reward = min(15, points)
    shelter = 10 if code == "sun" or not meters else 2 + 8 * cover / meters
    batch = min(5, count * 2.5)
    return round(route + punctual + extra + reward + shelter + batch)


def _tips(plan):
    advice = []
    for step in plan["steps"]:
        if step["kind"] == "pickup" and len(step["ids"]) > 1:
            advice.append(f"{NODES[step['node']]['name']}一次取齐 {len(step['ids'])} 单，分袋核对。")
    if plan["covered"]:
        advice.append(f"沿途有 {plan['covered']} 米连廊。")
    if plan["slope"]:
        advice.append("途中有坡路，可选择避坡后重新规划。")
    if plan["slack"] < 4:
        advice.append(f"最紧只余 {plan['slack']} 分钟，出餐延迟请先沟通。")
    if not advice:
        advice.append(f"最少留有 {plan['slack']} 分钟机动时间。")
    return advice


def solve(orders, prefs, weather):
    """返回三种优化目标的计划及不可行原因；required/picked 缺失时不擅自删单。"""
    if not isinstance(orders, list) or not isinstance(prefs, dict) or not isinstance(weather, dict):
        raise ValueError("请核对订单、行程与天气。")
    code = weather.get("code")
    uid, start, end = (prefs.get(k) for k in ("uid", "start", "end"))
    capacity, minimum = prefs.get("capacity"), prefs.get("minPoints", 0)
    avoid = prefs.get("avoidSlope", False)
    now, until = _minutes(prefs.get("now")), _minutes(prefs.get("until"))
    if (not isinstance(uid, str) or not uid or not isinstance(code, str)
            or code not in (*_SPEED, "storm") or type(avoid) is not bool
            or any(not isinstance(p, str) or p not in NODES for p in (start, end))
            or type(capacity) is not int or not 1 <= capacity <= 3
            or type(minimum) is not int or not 0 <= minimum <= 30 or now >= until):
        raise ValueError("请核对起终点、时间、天气、载量与积分设置。")
    picked = _ids(prefs.get("picked", []))
    required = _ids(prefs.get("required", [])) | picked
    if not all(isinstance(o, dict) and isinstance(o.get("id"), str) and o["id"] for o in orders):
        raise ValueError("订单号无效。")
    counts = Counter(o["id"] for o in orders)
    excluded = {}
    accepted = {}
    ready, due, lower_bounds = {}, {}, {}
    roads = _paths("sun", avoid)
    legs = _paths(code, avoid) if code != "storm" else None
    for o in orders:
        k = o["id"]
        if counts[k] > 1:
            excluded[k] = "订单号重复，不参与合单。"
        elif code == "storm":
            excluded[k] = "恶劣天气，暂停新行程，请先联系同学。"
        elif o.get("owner") == uid:
            excluded[k] = "自己的订单不能自己接。"
        elif (not isinstance(o.get("owner"), str) or not o["owner"]
              or type(o.get("points")) is not int or not 1 <= o["points"] <= 30
              or type(o.get("qty")) is not int or o["qty"] < 1
              or any(not isinstance(o.get(s), str) or o[s] not in NODES for s in ("pickup", "drop"))):
            excluded[k] = "订单信息无效。"
        elif o["qty"] > capacity:
            excluded[k] = f"单笔超过 {capacity} 份的载量。"
        elif o["points"] < minimum and k not in picked and o.get("stage") not in ("agreed", "picked"):
            excluded[k] = f"未达到 {minimum} 积分门槛。"
        else:
            try:
                ready[k], due[k] = _minutes(o.get("ready")), _minutes(o.get("deadline"))
            except ValueError:
                excluded[k] = "订单时刻有误。"
                continue
            a, b = o["pickup"], o["drop"]
            if k in picked:
                earliest = now + legs[start, b].minutes + _DROP_MIN
            else:
                take = max(now + legs[start, a].minutes, ready[k]) + _PICK_MIN
                earliest = take + legs[a, b].minutes + _DROP_MIN
            finish = earliest + legs[b, end].minutes
            if earliest > due[k]:
                excluded[k] = f"最快 {_clock(earliest)} 交接，赶不上 {o['deadline']}。"
            elif finish > until:
                excluded[k] = f"最快 {_clock(finish)} 回到终点，超过 {_clock(until)}。"
            else:
                accepted[k] = o
                before = roads[start, b].meters if k in picked else roads[start, a].meters + roads[a, b].meters
                lower_bounds[k] = (finish, before + roads[b, end].meters, due[k] - earliest)

    def result(plans):
        return {"plans": plans, "excluded": [{"id": k, "reason": v} for k, v in excluded.items()]}

    if not required <= accepted.keys() or len(required) > _MAX_BATCH:
        for k in sorted(required - counts.keys()):
            excluded[k] = "找不到必带单，请先同步。"
        for k in accepted:
            excluded[k] = "必带单缺失、超出上限或无法准时完成。"
        return result([])
    if not accepted:
        return result([])
    if len(accepted) > 12:
        raise ValueError("每次最多比较 12 笔候选订单。")

    direct = roads[start, end].meters
    feasible, winners = set(), {}

    def promising():
        # 每条路线至少要走完每个单自己的最短行程，且相同交接点至少服务一次。
        # 用不可能比实际更差的上界剪枝；未证明可行的单必须参与判断排除原因。
        if not all(k in feasible for k in ids):
            return True
        finish, length, margin = zip(*(lower_bounds[k] for k in ids))
        service = (_PICK_MIN * len({accepted[k]["pickup"] for k in todo})
                   + _DROP_MIN * len({accepted[k]["drop"] for k in ids}))
        eta = max(max(finish), now + legs[start, end].minutes + service)
        meters = max(length)
        detour = meters - direct
        slack = min(until - eta, min(margin))
        if slack < 0:
            return False
        score = _score(meters, detour, points, slack, len(ids), meters, code)
        return (eta <= -winners["fast"][0][0]
                or (score, -detour, len(ids), -eta, slack, points) > winners["smooth"][0]
                or (points, score, -eta, slack, -meters) > winners["points"][0])

    def finish_route(at, here, path, steps, meters, cover, slope, slack, peak):
        last = legs[here, end]
        eta = at + last.minutes
        if eta > until:
            return
        slack = min(slack, until - eta)
        meters += last.meters
        cover += last.covered
        slope += last.slope
        detour = max(0, meters - direct)
        score = _score(meters, detour, points, slack, len(ids), cover, code)
        feasible.update(ids)
        ranks = {"smooth": (score, -detour, len(ids), -eta, slack, points),
                 "fast": (-eta, -at, slack, points, -meters),
                 "points": (points, score, -eta, slack, -meters)}
        for mode, rank in ranks.items():
            if mode in winners and winners[mode][0] >= rank:
                continue
            end_step = {"kind": "end", "node": end, "ids": [], "eta": _clock(eta),
                        "load": 0, "wait": 0, "meters": last.meters}
            plan = dict(mode=mode, ids=list(ids), path=[*path, *last.path[1:]],
                        steps=[*steps, end_step], minutes=eta - now, meters=meters,
                        detour=detour, points=points, slack=slack, score=score,
                        covered=cover, slope=slope, peak=peak)
            plan["tips"] = _tips(plan)
            winners[mode] = rank, plan

    def visit(here, at, pending, bag, path, steps, meters, cover, slope, slack, load, peak):
        if at + legs[here, end].minutes > until:
            return
        if not pending and not bag:
            finish_route(at, here, path, steps, meters, cover, slope, slack, peak)
            return
        # 到同一交接点的已取餐订单可一起交付；不同出餐时间的订单可分开取。
        groups = defaultdict(list)
        for k in bag:
            groups["drop", accepted[k]["drop"]].append(k)
        for k in pending:
            groups["pickup", accepted[k]["pickup"]].append(k)
        for (kind, node), keys in groups.items():
            pickup = kind == "pickup"
            if pickup and steps and steps[-1]["kind"] == kind and node == here:
                continue  # 同点连续取餐已由合并取餐覆盖
            leg = legs[here, node]
            arrive = at + leg.minutes
            sizes = range(1, len(keys) + 1) if pickup else [len(keys)]
            for size in sizes:
                for bundle in combinations(keys, size):
                    qty = sum(accepted[k]["qty"] for k in bundle)
                    if pickup:
                        if load + qty > capacity:
                            continue
                        wait = max(0, max(ready[k] for k in bundle) - arrive)
                        done = arrive + wait + _PICK_MIN
                        left = tuple(k for k in pending if k not in bundle)
                        carried, weight, margin = (*bag, *bundle), load + qty, slack
                    else:
                        wait, done = 0, arrive + _DROP_MIN
                        margin = min(slack, min(due[k] for k in bundle) - done)
                        if margin < 0:
                            continue
                        left, weight = pending, load - qty
                        carried = tuple(k for k in bag if k not in bundle)
                    if any(done + legs[node, accepted[k]["drop"]].minutes + _DROP_MIN > due[k]
                           for k in carried):
                        continue
                    step = dict(kind=kind, node=node, ids=list(bundle), eta=_clock(done),
                                load=weight, wait=wait, meters=leg.meters)
                    visit(node, done, left, carried, (*path, *leg.path[1:]), (*steps, step),
                          meters + leg.meters, cover + leg.covered, slope + leg.slope,
                          margin, weight, max(peak, weight))

    initial_load = sum(accepted[k]["qty"] for k in picked)
    optional = sorted(accepted.keys() - required)
    if initial_load <= capacity:
        for n in range(0 if required else 1, _MAX_BATCH + 1 - len(required)):
            for extra in combinations(optional, n):
                ids = tuple(sorted((*required, *extra)))
                points = sum(accepted[k]["points"] for k in ids)
                todo = tuple(k for k in ids if k not in picked)
                if not promising():
                    continue
                visit(start, now, todo, tuple(sorted(picked)), (start,), (),
                      0, 0, 0, until - now, initial_load, initial_load)
    for k in sorted(accepted.keys() - feasible):
        excluded[k] = "与必带单的时间或载量冲突，请先协商调整。"
    return result([plan for _, plan in winners.values()])
