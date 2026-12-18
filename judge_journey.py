"""V5 多单真实 Chrome 回归：python -B -X utf8 judge_journey.py

四个隔离上下文，临时端口与内存状态。业务写入只来自页面点击；
不使用真实用户、定位、支付、天气接口、DeepSeek 或运行中的演示服务。
"""
import json
from threading import Thread
from unittest.mock import patch
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from server import make_server


def exercise(browser, base):
    errors, writes, expected = [], [], []

    def open_page(uid, width, height):
        view = "rider" if uid == "s02" else "customer"
        path = "/admin?tab=dispatch" if uid == "admin" else f"/student?uid={uid}&view={view}&hub=1"
        page = browser.new_page(viewport={"width": width, "height": height},
                                locale="zh-CN", reduced_motion="reduce")
        page.set_default_timeout(6500)

        def request(req):
            route = urlsplit(req.url).path
            if req.method == "POST":
                if uid == "admin" or route not in ("/api/trips/plan", "/api/trips/act", "/api/trips/parse"):
                    errors.append((uid, "unexpected POST", route))
                if route == "/api/trips/act":
                    data = req.post_data_json
                    writes.append((uid, data["uid"], data["action"]))

        page.on("request", request)
        page.on("pageerror", lambda e: errors.append((uid, str(e))))
        assert page.goto(base + path).ok
        return page

    rider = open_page("s02", 1190, 900)
    first = open_page("s01", 390, 844)
    second = open_page("s03", 342, 740)
    admin = open_page("admin", 444, 816)
    pages = {"s02": rider, "s01": first, "s03": second, "admin": admin}

    def snapshot():
        res = admin.request.get(base + "/api/trips?uid=admin", headers={"Referer": admin.url})
        assert res.ok, res.status
        return res.json()

    def sync(s):
        rev = s["rev"]
        expect(admin.locator("#dispatch")).to_have_attribute("data-rev", str(rev))
        # 每个同学独立轮询，不能因后台已更新就假定其余页面也已同步。
        for uid, page in pages.items():
            if uid != "admin":
                expect(page.locator("#journey")).to_have_attribute("data-rev", str(rev))
            width, visible = page.locator("html").evaluate("el => [el.scrollWidth,el.clientWidth]")
            assert 0 < width <= visible, (uid, "overflow", width, visible)
        expect(admin.locator("#dEventCount")).to_have_text(str(len(s["events"])))
        expect(admin.locator("#dApproveCount")).to_have_text(str(len(s["approvals"])))
        assert sum(s["balances"].values()) == 720
        assert not errors, errors
        assert writes == expected, (writes, expected)

    def button(page, name, oid=None):
        suffix = f'[data-id="{oid}"]' if oid else ""
        return page.locator(f'button[data-j="{name}"]{suffix}:visible')

    def click(target):
        target.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
        target.click()

    s = snapshot()
    sync(s)
    assert not s["events"] and not s["trip"] and len(s["orders"]) == 6
    expect(rider.locator("#jmap .cm-view")).to_be_visible()
    expect(button(rider, "pick")).to_have_count(3)
    expect(button(rider, "toggle", "A06")).to_have_count(0)
    for mode, points, count in (("fast", 6, 1), ("points", 16, 2), ("smooth", 13, 2)):
        click(rider.locator(f'[data-j="pick"][data-mode="{mode}"]'))
        expect(rider.locator("#mainRoute .stats5")).to_contain_text(f"+{points}")
        expect(button(rider, "propose")).to_contain_text(f"{count} 单")
    for weather, marker in (("rain", "720"), ("storm", None), ("sun", "680")):
        with rider.expect_response("**/api/trips/plan") as plan:
            rider.locator("#weather5").select_option(weather)
        data = plan.value.json()
        assert data["weather"]["code"] == weather and not data["weather"]["live"]
        if not marker:
            expect(rider.locator("#mainRoute")).to_contain_text("暂无可行方案")
            expect(button(rider, "propose")).to_have_count(0)
            assert data["plans"] == [] and not data["token"]
        else:
            expect(rider.locator("#mainRoute .stats5")).to_contain_text(marker)
            assert data["plans"][0]["ids"] == ["A01", "A02"]
            if weather == "rain":
                expect(rider.locator("#mainRoute")).to_contain_text("连廊 390 m")
    click(button(rider, "propose"))
    expect(rider.locator("#dialog .terms5")).to_have_count(2)
    click(button(rider, "back"))
    assert snapshot() == s and not writes
    print("PASS 3 objectives | rain 720 m / 390 m covered | storm paused | no auto-accept")

    def commit(uid, action, oid=None):
        nonlocal s
        page = pages[uid]
        if action == "create":
            confirm = button(page, "create")
        else:
            click(button(page, action, oid))
            if action == "notify":
                click(page.locator('[data-j="preview"][data-reason="rain"]'))
            if action == "rate":
                click(page.locator('[data-j="stars"][data-stars="5"]'))
            confirm = button(page, "yes")
        expect(confirm).to_be_visible()
        assert snapshot() == s and writes == expected, ("changed before confirmation", uid, action)
        expected.append((uid, uid, action))
        with page.expect_response("**/api/trips/act") as pending:
            click(confirm)
        res = pending.value
        assert res.ok, (uid, action, res.status, res.text())
        req = res.request.post_data_json
        assert req["rev"] == s["rev"] and (not oid or req["id"] == oid)
        new = snapshot()
        assert new["rev"] == s["rev"] + 1 == res.json()["rev"]
        if action != "reset":
            last = new["approvals"][-1]
            assert (last["uid"], last["action"]) == (uid, action)
        if action not in ("settle", "reset"):
            assert new["balances"] == s["balances"]
        s = new
        sync(s)

    commit("s02", "propose")
    expect(admin.locator("#dStage")).to_contain_text("0/2")
    for page, hidden in ((first, "A02"), (second, "A01")):
        expect(page.locator("#journey")).not_to_contain_text(hidden)
        expect(page.locator("#jmap")).to_have_count(0)
    commit("s01", "accept", "A01")
    expect(admin.locator("#dStage")).to_contain_text("1/2")
    expect(button(rider, "start")).to_have_count(0)
    commit("s03", "accept", "A02")
    commit("s02", "start")
    commit("s02", "step")
    expect(second.locator(".track5")).to_contain_text("1 个交接点")
    click(button(rider, "replan"))
    rider.locator("#jsky").select_option("rain")
    with rider.expect_response("**/api/trips/plan") as mid:
        click(button(rider, "mid"))
    advice = mid.value.json()
    assert advice["advisory"] and not advice["token"] and advice["prefs"]["picked"] == ["A01", "A02"]
    expect(rider.locator(".preview5")).to_contain_text("12:19")
    assert snapshot() == s and writes == expected
    commit("s02", "notify", "A02")
    expect(second.locator("#journey")).to_contain_text(s["notices"]["rain"])
    expect(first.locator("#journey")).not_to_contain_text(s["notices"]["rain"])
    expect(admin.locator("#dAlertCount")).to_have_text("1")
    assert s["trip"]["weather"]["code"] == "sun"
    print("PASS 2 independent approvals | rider recheck | pickup | read-only replan | scoped alert")

    for uid, oid in (("s01", "A01"), ("s03", "A02")):
        commit("s02", "step")
        expect(button(rider, "step")).to_have_count(0)
        expect(button(pages[uid], "settle", oid)).to_have_count(0)
        commit(uid, "receive", oid)
        assert s["balances"][uid] == 30
    commit("s02", "step")
    for uid, oid in (("s01", "A01"), ("s03", "A02")):
        commit(uid, "settle", oid)
        commit(uid, "rate", oid)
        commit("s02", "rate", oid)
    assert s["trip"]["stage"] == "done" and not s["busy"]
    assert [s["balances"][uid] for uid in ("s01", "s02", "s03")] == [24, 43, 23]
    assert len(s["events"]) == 19 and len(s["approvals"]) == 17
    assert all(len(o["reviews"]) == 2 for o in s["orders"] if o["id"] in ("A01", "A02"))
    expect(admin.locator("#dStage")).to_contain_text("本趟已完成")
    expect(admin.locator("#dProgress")).to_contain_text("13 / 13")
    for feed, n in (("approvals", 17), ("events", 19), ("alerts", 1)):
        click(admin.locator(f'[data-feed="{feed}"]'))
        expect(admin.locator("#dLog [data-packet]")).to_have_count(n)
    click(admin.locator("#dLog [data-packet]"))
    expect(admin.locator("#dDetail pre")).to_contain_text("weather.alert")
    click(admin.locator("#dClose"))
    with admin.expect_download() as download:
        click(admin.locator("#dispatchExport"))
    assert json.loads(download.value.path().read_text("utf-8-sig")) == s
    print("PASS 2 handoffs | 2 settlements | 4 reviews | 24+43+23 | 19 A2A | 17 approvals | JSON exact")

    commit("s02", "reset")
    first.locator("#wish").fill("帮我带份热干面，12:25 前到 3 号楼大堂，6 积分。")
    click(button(first, "draft"))
    for field, value in (("jitem", "热干面"), ("jd", "d3"), ("jdue", "12:25"), ("jpoints", "6")):
        expect(first.locator("#" + field)).to_have_value(value)
    commit("s01", "create")
    expect(button(rider, "toggle", "A07")).to_be_visible()
    with rider.expect_response("**/api/trips/plan") as selected:
        click(button(rider, "toggle", "A07"))
    quote = selected.value.json()
    assert quote["prefs"]["required"] == ["A07"]
    assert quote["plans"] and all("A07" in p["ids"] for p in quote["plans"])
    expect(rider.locator("#mainRoute .stops5")).to_contain_text("A07")
    commit("s01", "withdraw", "A07")
    expect(button(rider, "toggle", "A07")).to_have_count(0)
    expect(rider.locator("#mainRoute .stops5")).not_to_contain_text("A07")
    click(rider.locator(".from5"))
    rider.locator("#jstart").select_option("tea")
    rider.locator("#jend").select_option("d5")
    rider.locator("#jcap").select_option("1")
    rider.locator("#jslope").check()
    with rider.expect_response("**/api/trips/plan") as revised:
        click(button(rider, "save"))
    quote = revised.value.json()
    assert quote["prefs"]["start"] == "tea" and quote["prefs"]["end"] == "d5"
    assert quote["prefs"]["capacity"] == 1 and quote["prefs"]["avoidSlope"]
    assert quote["plans"] and all(p["peak"] <= 1 and not p["slope"] for p in quote["plans"])
    assert writes == expected
    assert not errors and snapshot() == s
    print("PASS clean reset | sentence to pool | required order | withdraw | route prefs | 4 browser contexts | 0 JS errors")


def run():
    with make_server(0) as server, patch("smart.HTTPSConnection") as ai, patch("weather.urlopen") as live:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(channel="chrome", headless=True, args=["--disable-gpu"])
                try:
                    exercise(browser, f"http://127.0.0.1:{server.server_port}")
                finally:
                    browser.close()
            ai.assert_not_called()
            live.assert_not_called()
        finally:
            server.shutdown()
            worker.join(3)


if __name__ == "__main__":
    run()
