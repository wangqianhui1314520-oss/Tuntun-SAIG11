"""离线任务卡草稿。只输出虚构菜单、公共点位和数值，不回传原句。"""
import re
import unicodedata

PLACES = ["3号楼大堂", "5号楼门口", "图书馆东门", "实验楼大厅", "体育馆南门"]
MENU = [
    "照烧鸡腿饭", "鸡腿饭", "牛肉面", "热干面", "黄焖鸡", "黄焖鸡米饭", "黄焖鸡饭",
    "番茄炒蛋", "番茄炒蛋饭", "番茄炒蛋盖饭", "三鲜豆皮", "牛肉饭", "鸡排饭",
    "鱼香肉丝饭", "青椒肉丝饭", "宫保鸡丁饭", "鸡蛋炒饭", "蛋炒饭", "麻辣烫",
]
_TASTE = re.compile(r"不要辣椒?|不加辣|不吃辣|不辣|微辣|少辣|中辣|加辣|少油|少盐|"
                    r"(?:不要|不加|去)(?:香菜|葱花?|洋葱|蒜)|加饭")
_DISH = re.compile("|".join(sorted(MENU, key=len, reverse=True)))
_DIG = "0-9零〇一二两三四五六七八九十百"
_N = rf"[{_DIG}]+"
_MAP = str.maketrans("零〇一二两三四五六七八九", "001223456789")
_BUILDING = r"(?:号楼|栋|幢)"
_LOCATION = [
    rf"(?<![{_DIG}])[3三]{_BUILDING}(?:大堂|大厅|(?![东西南北门楼前后{_DIG}]))",
    rf"(?<![{_DIG}])[5五]{_BUILDING}(?:门口|正门|(?![东西南北大楼前后{_DIG}]))",
    r"图书馆东门", r"实验楼大[厅堂]", r"体育馆南门",
]
_TIME = re.compile(
    rf"(凌晨|清晨|早上|上午|中午|下午|傍晚|晚上)?({_N})"
    rf"(?::({_N})分?|[点时](?:(半|一刻|三刻)|({_N})(?![{_DIG}]|号|栋|幢|份|碗|盒|积分)分?)?)"
)
_FEE = re.compile(
    rf"(?<![{_DIG}.+\-负减])({_N})(?:积分|分(?!钟|钱|熟|之))"
    rf"|(?:跑腿费|愿付|愿意付|酬谢|酬金|积分)[:是给]?({_N})(?=$|[,。!?，、；;])"
)
_CASH = re.compile(rf"现金|人民币|[¥￥$]|{_N}(?:元|块|角|毛|分钱)")
_CHANGE = re.compile(r"改成|改为|改到|换成|换到")


def _num(s):
    # “两三份”“五六积分”是模糊数量，不是 23 份或 56 积分。
    if len(s) > 1 and not s.isascii() and "十" not in s and not s.startswith(("零", "〇")):
        return None
    s = s.translate(_MAP)
    if re.fullmatch("[0-9]{1,3}", s):
        return int(s)
    tens = re.fullmatch("([1-9]?)十([1-9]?)", s)
    if tens:
        return int(tens[1] or 1) * 10 + int(tens[2] or 0)
    return None


def _single(values, empty=""):
    options = set(values)
    return next(iter(options)) if len(options) == 1 else empty


def _food(s):
    dish = _single(_DISH.findall(s))
    if not dish or re.search(rf"(?:不要|不吃|别买|别带|不想吃)(?:(?:{_N})?[份碗盒])?{dish}|{dish}不要了", s):
        return ""
    if re.search(rf"(?:[.+\-负约~至]|{_N}到){_N}[份碗盒]|半[份碗盒]|[×*](?![{_DIG}])|[xX][+\-负]|[×xX*]{_N}(?:\.|到|至|~|-)[{_DIG}]", s):
        return ""
    counts = re.findall(rf"({_N})[份碗盒]|[×xX*]({_N})", s)
    qty = _single((_num(a or b) for a, b in counts), None) if counts else 1
    if not qty or qty > 99:
        return ""
    s = re.sub(r"(?:不要|不用|不想|别)加饭", "", s)
    tastes = "、".join(dict.fromkeys(_TASTE.findall(s)))
    item = f"{dish} × {qty}" + (f"（{tastes}）" if tastes else "")
    return item if len(item) <= 160 else ""


def _deadline(s):
    times, explicit = [], []
    for m in _TIME.finditer(s):
        period, hour, colon, fraction, minute = m.groups()
        h = _num(hour)
        mm = {"半": 30, "一刻": 15, "三刻": 45}.get(fraction, _num(colon or minute or "0"))
        before, after = s[:m.start()], s[m.end():]
        if h is None or mm is None or h > 23 or mm > 59 or len(colon or "") > 2:
            return ""
        if before.endswith(("-", "负", ".")) or re.match(r"[:.]\d|秒", after):
            return ""
        if (period in ("下午", "傍晚", "晚上") and 1 <= h <= 11) or (period == "中午" and 1 <= h <= 2):
            h += 12
        t = f"{h:02d}:{mm:02d}"
        if re.match(r"(?:可以?|能)?(?:取餐?|出餐|拿餐)|做好", after) or before.endswith(("可取", "出餐", "取餐时间")):
            continue
        times.append(t)
        if re.match("[以之]?前|送到|送达", after) or before.endswith(("最晚", "最迟", "截止", "不晚于")):
            explicit.append(t)
    if len(set(times)) > 1 and re.search(r"或|还是|或者", s):
        return ""
    return _single(explicit or times)


def _part(s):
    # 数字时刻后紧跟楼号、份数或积分时，优先保留完整的两位分钟。
    s = re.sub(rf"([0-9]{{1,2}}[:点时][0-9]{{2}})(?={_N}(?:[份盒碗]|{_BUILDING}|积分))", r"\1，", s)
    s = re.sub(rf"({_BUILDING})(?={_N}(?:[份盒碗]|积分|分))", r"\1，", s)
    s = re.sub(rf"(?<=[{_DIG}点时])三鲜豆皮", "，三鲜豆皮", s)
    # 遮掉时刻，不能将“十二点二十五分”误作二十五积分。
    rest = _TIME.sub("，", s)
    fee = _single((_num(a or b) for a, b in _FEE.findall(rest)), None)
    if (_CASH.search(s) or not fee or fee > 30
            or re.search(rf"{_N}(?:到|至|~|或){_N}(?:积分|分)|不要{_N}积分", rest)):
        fee = None
    return {
        "item": _food(rest),
        "place": _single(p for p, pattern in zip(PLACES, _LOCATION) if re.search(pattern, rest)),
        "deadline": _deadline(s),
        "points": fee,
    }


def parse(text):
    """仅明确的改口才覆盖对应字段；缺失、冲突和含混的数字交由主人确认。"""
    s = unicodedata.normalize("NFKC", text if isinstance(text, str) else "")
    s = re.sub(rf"(?<=[{_DIG}])\s+(?=[{_DIG}])", "，", s)
    s = re.sub(r"\s+", "", s)
    s = re.sub(r"[个点]?(?:虚拟)?积分", "积分", s)
    # “清淡一点”说的是程度，不是凌晨 01:00。“中午一点前”“一点半”仍是时间。
    s = re.sub(r"(?<=[淡油盐辣咸甜热凉多冷少快慢早晚清吃来换轻软酸硬香])(?:一|1)点(?:儿)?(?![钟分前到半刻\d]|[一三]刻)", "些", s)
    base, *changes = _CHANGE.split(s)
    result = _part(base)
    for change in changes:
        fields = _part(change)
        if result["item"]:
            dish, _, count_and_taste = result["item"].partition(" × ")
            qty, _, taste = count_and_taste.partition("（")
            if re.fullmatch(rf"{_N}[份碗盒][。!]?", change):
                fields["item"] = _food(dish + change + taste)
            elif _TASTE.fullmatch(change.rstrip("。!")):
                fields["item"] = _food(dish + "×" + qty + change)
        if not any(fields.values()):
            return _part("")  # 不明确的改口不能沿用旧决定。
        result.update((key, value) for key, value in fields.items() if value)
    return result
