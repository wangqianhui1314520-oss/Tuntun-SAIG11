"""三端真实页面验收：安装 Python Playwright 和 Chrome，运行 python -B -X utf8 judge_trio.py。
使用临时本机端口，不连接或重置正在演示的那一单。所有业务动作均由页面点击触发。
"""
import json
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from server import make_server

ROLES = ("customer", "rider", "admin")
CUSTOMER_ONLY = {"parse", "publish", "supplement", "accept", "receive", "settle", "retry", "reset"}
RIDER_ONLY = {"decline", "propose", "confirm", "pickup", "arrive"}
FORBIDDEN = {
    "customer": RIDER_ONLY,
    "rider": CUSTOMER_ONLY,
    "admin": CUSTOMER_ONLY | RIDER_ONLY | {"rate", "cancel"},
}


def check_width(panel, role, stage):
    actual, visible = panel.locator("html").evaluate("el => [el.scrollWidth, el.clientWidth]")
    assert 0 < actual <= visible, (role, stage, "horizontal overflow", actual, visible)


def exercise(browser, base, wall):
    errors, writes, expected = [], [], []

    def capture(req):
        if req.method == "POST":
            origin = urlsplit(req.frame.url).path
            writes.append((origin, urlsplit(req.url).path, req.post_data_json["action"]))

    def open_page(path, width, height):
        # browser.new_page 为每页创建独立上下文，不靠同源 localStorage 传递订单。
        page = browser.new_page(viewport={"width": width, "height": height},
                                locale="zh-CN", reduced_motion="reduce")
        page.set_default_timeout(6500)
        page.on("pageerror", lambda e: errors.append((path, str(e))))
        page.on("request", capture)
        response = page.goto(base + path)
        assert response.ok, (path, response.status)
        return page

    if wall:
        main = open_page("/", 1366, 850)
        pages = dict.fromkeys(ROLES, main)
        panels = {role: main.frame_locator(f'iframe[src^="/{role}"]') for role in ROLES}
    else:
        pages = {role: open_page("/" + role, 448, 810) for role in ROLES}
        panels = pages

    admin = panels["admin"]

    def read():
        res = pages["admin"].request.get(base + "/api/state")
        assert res.ok, res.status
        return res.json()

    def synced(s):
        selector = (f'body[data-task-id="{s["taskId"]}"][data-stage="{s["stage"]}"]'
                    f'[data-rev="{s["rev"]}"]')
        for role, panel in panels.items():
            panel.locator(selector).wait_for()
            check_width(panel, role, s["stage"])
            visible = panel.locator("[data-act]:visible").evaluate_all(
                "els => els.map(el => el.dataset.act)")
            invalid = FORBIDDEN[role].intersection(visible)
            assert not invalid, (role, s["stage"], invalid)
        if wall:
            check_width(main, "wall", s["stage"])
        # 不能只看同步标记：后台实际显示的数字也必须与服务端流水相符。
        counts = {key: admin.locator("#" + key).inner_text().strip()
                  for key in ("online", "msgCount", "approveCount")}
        assert counts == {"online": str(s["online"]), "msgCount": str(len(s["events"])),
                          "approveCount": str(len(s["approvals"]))}, (s["stage"], counts)
        assert not errors, errors
        assert writes == expected, ("unexpected write", writes, expected)
        assert read() == s, "server changed without an owner click"

    def inspect(view):
        admin.locator(f'[data-view="{view}"]').click()
        admin.locator("#panel").wait_for()
        assert admin.locator("#detail").inner_text().strip(), view
        admin.locator("[data-close]").click()
        admin.locator("#panel").wait_for(state="hidden")
        synced(s)

    s = read()
    assert s["online"] == 24 and s["stage"] == "start"
    assert not s["events"] and not s["approvals"]
    synced(s)
    assert panels["customer"].locator("#say").input_value().strip()
    helper = "s02" if wall else "s05"
    approvals = []

    def click(role, action, stage):
        nonlocal s
        owner = "s01" if role == "customer" else "s02" if action == "decline" else helper
        route = f"/api/{role}/act"
        expected.append(("/" + role, route, action))
        with pages[role].expect_response(
                lambda r: r.request.method == "POST" and urlsplit(r.url).path == route) as pending:
            panels[role].locator(f'[data-act="{action}"]:visible').click()
        reply = pending.value
        assert reply.status == 200, (role, action, reply.status, reply.text())
        req = reply.request.post_data_json
        assert req["taskId"] == s["taskId"] and req["rev"] == s["rev"], req
        assert req["owner"] == owner and req["action"] == action, req
        nxt = reply.json()
        assert nxt["taskId"] == s["taskId"] and nxt["rev"] == s["rev"] + 1
        assert nxt["stage"] == stage and nxt["online"] == 24, (action, nxt["stage"])
        if action != "parse":
            approvals.append((owner, action))
        assert [(a["owner"], a["action"]) for a in nxt["approvals"]] == approvals
        balances = s["balances"].copy()
        if action == "settle":
            balances["s01"] -= 6
            balances[helper] += 6
        assert nxt["balances"] == balances and sum(balances.values()) == 720, action
        transfers = [e for e in nxt["events"] if e["type"] == "points.settle"]
        assert len(transfers) == int(stage in ("settled", "done")), (action, transfers)
        s = nxt
        synced(s)

    click("customer", "parse", "draft")
    assert not s["events"] and s["card"]["points"] == 6
    click("customer", "publish", "matching")
    assert len(s["events"]) == 12 and len(s["results"]) == 6
    inspect("rules")
    assert {p for p, result in s["results"].items() if result["ok"]} == {"s02", "s05"}
    if not wall:
        click("rider", "decline", "matching")
        assert not s["results"]["s02"]["ok"] and s["results"]["s05"]["ok"]
    click("rider", "propose", "offered")
    assert s["helper"] == helper
    click("customer", "accept", "accepted")
    if not wall:
        pages["rider"].reload()
        synced(s)
    click("rider", "confirm", "agreed")
    click("rider", "pickup", "picked")
    click("rider", "arrive", "arrived")
    click("customer", "receive", "received")
    assert s["balances"]["s01"] == s["balances"][helper] == 30
    click("customer", "settle", "settled")
    # 交换评价顺序，验证两端独立提交。
    first, last = ("customer", "rider") if wall else ("rider", "customer")
    click(first, "rate", "settled")
    assert len(s["reviews"]) == 1
    click(last, "rate", "done")
    assert set(s["reviews"]) == {"s01", helper}
    assert len(s["events"]) == 21 and len(approvals) == (10 if wall else 11)
    assert (s["balances"]["s01"], s["balances"][helper]) == (24, 36)
    assert all(e["taskId"] == s["taskId"] for e in s["events"])
    inspect("ledger")
    for tab in ("events", "approvals"):
        admin.locator(f'[data-tab="{tab}"]').click()
        admin.locator("#log .entry").first.click()
        latest = json.loads(admin.locator("#detail pre").inner_text())
        assert latest == s[tab][-1], (tab, latest)
        admin.locator("[data-close]").click()
    inspect("log")
    with pages["admin"].expect_download() as download:
        admin.locator("#export").click()
    saved = json.loads(download.value.path().read_text(encoding="utf-8-sig"))
    assert saved == s, "exported record differs from completed order"
    synced(s)
    case = "wall 1366x850" if wall else "3 isolated pages 448x810, decline, switch, reload"
    print(f"PASS {case} | {helper} | 21 messages | {len(approvals)} owner actions | "
          "24+36 | 1 transfer | 2 reviews | admin details + export | 0 admin writes | 0 JS errors")
    for page in set(pages.values()):
        page.close()


def run():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        try:
            for wall in (False, True):
                with make_server(0) as server:
                    worker = Thread(target=server.serve_forever, daemon=True)
                    worker.start()
                    try:
                        exercise(browser, f"http://127.0.0.1:{server.server_port}", wall)
                    finally:
                        server.shutdown()
                        worker.join(timeout=3)
        finally:
            browser.close()


if __name__ == "__main__":
    run()
