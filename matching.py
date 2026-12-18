"""虚构校园午餐时段。规则通过仅代表可询问主人，不是承诺接单。"""

import json
import re
from math import ceil
from pathlib import Path

PEOPLE = json.loads(Path(__file__).with_name("classmates.json").read_text("utf-8"))
RADIUS = 600
NOW = 11 * 60 + 45
MEAL_READY = 12 * 60
# 全校场景有一批提前配好的餐，可赶上只在午间早段空闲的同学。
CAMPUS_READY = 11 * 60 + 50
WALK_M_PER_MIN = 70
PICKUP_MIN = 4
HANDOFF_MIN = 2
# 二食堂到交接点的步行分钟数，全部为演示设定，不采集坐标。
WALK_MIN = {
    "3号楼大堂": 8, "5号楼门口": 10, "图书馆东门": 6,
    "实验楼大厅": 9, "体育馆南门": 11,
}


def _invited(person, requester, scope):
    return person["id"] != requester and (
        scope == "campus" or (scope == "near" and person["distance"] <= RADIUS)
    )


def nearby(requester="s01", scope="near"):
    """按距食堂的模拟距离排序。发单人不能给自己发邀请。"""
    return sorted(
        (p for p in PEOPLE if _invited(p, requester, scope)),
        key=lambda p: (p["distance"], p["id"]),
    )


def _mins(clock):
    hour, minute = map(int, clock.split(":"))
    return hour * 60 + minute


def screen(person, card, requester="s01", scope="near"):
    """收件豚豚在本地执行主人的规则。返回最早交接时间，不变更积分或容量。"""
    def reject(reason):
        return {"ok": False, "reason": reason, "eta": ""}

    if not _invited(person, requester, scope):
        return reject("不在本次邀请范围内。")
    place = card.get("place")
    if place not in person["places"] or place not in WALK_MIN:
        return reject("这趟不顺路，就不打扰主人啦。")
    points = card.get("points")
    if type(points) is not int or points < person["minPoints"]:
        return reject(f"主人设了至少 {person['minPoints']} 积分。")
    item = card.get("item") or ""
    if not isinstance(item, str) or not item.strip():
        return reject("还没说要带什么。")
    count = re.search(r"[×xX*]\s*(\d+)|(\d+)\s*份", item)
    qty = int(count.group(1) or count.group(2)) if count else 1
    if qty < 1 or qty > person["capacity"]:
        return reject(f"这趟最多能带 {person['capacity']} 份。")
    deadline = card.get("deadline")
    if not isinstance(deadline, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", deadline):
        return reject("请先确认几点前送到。")
    start, end = map(_mins, person["free"].split("-"))
    at_canteen = max(NOW, start) + ceil(person["distance"] / WALK_M_PER_MIN)
    ready = CAMPUS_READY if scope == "campus" else MEAL_READY
    depart = max(ready, at_canteen) + PICKUP_MIN
    finish = depart + WALK_MIN[place] + HANDOFF_MIN
    eta = f"{finish // 60:02d}:{finish % 60:02d}"
    if finish > end:
        return reject(f"主人只空到 {person['free'][-5:]}，赶不上交接。")
    if finish > _mins(deadline):
        return reject(f"最快 {eta} 到，赶不上约定时间。")
    return {"ok": True, "reason": f"顺路，预计 {eta} 到，先问问主人。", "eta": eta}
