"""武汉市级天气；默认仅使用标明的演示场景，live 才访问外部数据。

https://open-meteo.com/en/docs  current 为模型估计的当前天气，并非校内测站。
阈值是此虚构校园的路线演示策略，不表示官方天气预警。
"""
import json
from datetime import datetime, timedelta, timezone
from http.client import HTTPException
from math import isfinite
from threading import Lock
from time import monotonic
from urllib.request import urlopen

# URL 固定，不接受用户输入坐标，也不发送订单、主人标识或上下文。
_URL = ("https://api.open-meteo.com/v1/forecast?latitude=30.59&longitude=114.30"
        "&current=temperature_2m,weather_code,wind_speed_10m,precipitation"
        "&timezone=Asia%2FShanghai")
_CST = timezone(timedelta(hours=8))
_lock = Lock()
_cache = None
SCENARIOS = {
    "sun": ("晴朗", 23, "按常规步速规划，取餐时核对份数和备注。"),
    "rain": ("小雨", 18, "餐盒加防水袋，尽量走连廊，已计入雨天减速。"),
    "heavy": ("大雨", 16, "路面湿滑，优先走连廊；余量不足时先联系同学。"),
    "storm": ("雷暴", 17, "暂停新增行程。已有订单请联系同学协商，勿冒险赶路。"),
    "hot": ("高温", 36, "注意补水，优先走遮阴路段，减少餐品在途时间。"),
    "wind": ("大风", 14, "固定杯盖和餐袋，绕开风口，已计入逆风减速。"),
}


def _report(code, label, temp, at="", extra=""):
    live = bool(at)
    tips = list(dict.fromkeys(t for t in (extra, SCENARIOS[code][2]) if t))
    return {"code": code, "label": label, "temp": round(temp),
            "source": "Open-Meteo · 武汉市" if live else "模拟天气",
            "live": live, "at": at, "tips": tips}


def _parse(data):
    current = data["current"]
    stamp = datetime.strptime(current["time"], "%Y-%m-%dT%H:%M").replace(tzinfo=_CST)
    age = datetime.now(_CST) - stamp
    if not timedelta(minutes=-5) <= age <= timedelta(hours=1):
        raise ValueError("数据过期")
    temp, wmo, wind, amount = (current[k] for k in
                              ("temperature_2m", "weather_code", "wind_speed_10m", "precipitation"))
    if (type(wmo) is not int
            or not all(type(n) in (int, float) and isfinite(n) for n in (temp, wind, amount))
            or not (-80 <= temp <= 65 and 0 <= wind <= 500 and 0 <= amount <= 500)):
        raise ValueError("气象值无效")
    extra = ""
    if wmo in (95, 96, 97, 99):
        code, label = "storm", "雷暴"
    elif wmo in (56, 57, 66, 67, 75, 86):
        code, label = "storm", "冰冻或强降雪"
    elif wind >= 60:
        code, label = "storm", "强风"
    elif wmo in (45, 48, 71, 73, 77, 85):
        code, label = "heavy", "雾" if wmo in (45, 48) else "降雪"
        extra = "能见度或路况不佳，按低速路线估算。"
    elif wmo in (65, 82) or amount >= 2:
        code, label = "heavy", "强降雨"
    elif wmo in (51, 53, 55, 61, 63, 80, 81) or amount > 0:
        code, label = "rain", "降雨"
    elif wind >= 35:
        code, label = "wind", "大风"
    elif temp >= 35:
        code, label = "hot", "高温"
    elif wmo in (0, 1, 2, 3):
        code, label = "sun", ("晴", "少云", "多云", "阴")[wmo]
    else:
        raise ValueError("天气代码未知")
    if not extra and code not in ("storm", "wind") and wind >= 35:
        extra = "同时有大风，注意固定餐袋。"
    if not extra and code != "storm" and temp <= 5:
        extra = "气温较低，记得为热餐保温。"
    return _report(code, label, temp, stamp.strftime("%Y-%m-%d %H:%M"), extra)


def get_weather(code="sun"):
    """仅缓存成功的实况，十分钟内共享。实况失败不静默切换为模拟。"""
    global _cache
    if not isinstance(code, str) or code not in (*SCENARIOS, "live"):
        raise ValueError("请选择有效的天气场景。")
    if code != "live":
        label, temp, _ = SCENARIOS[code]
        return _report(code, label, temp)
    with _lock:
        if not _cache or monotonic() - _cache[0] >= 600:
            try:
                with urlopen(_URL, timeout=4) as response:
                    report = _parse(json.loads(response.read(16384)))
            except (OSError, HTTPException, KeyError, TypeError, ValueError, OverflowError):
                raise ValueError("暂时取不到武汉天气，请稍后重试，或手动选择模拟天气。") from None
            _cache = monotonic(), report
        report = _cache[1]
        return {**report, "tips": report["tips"].copy()}
