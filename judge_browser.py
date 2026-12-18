"""选做：本机装有 Playwright 和 Chrome 时，可执行 python -B -X utf8 judge_browser.py。"""
from playwright.sync_api import sync_playwright
from threading import Thread
from server import make_server
from pathlib import Path
import json

def run():
    with make_server(0) as server, sync_playwright() as pw:
        worker=Thread(target=server.serve_forever,daemon=True)
        worker.start()
        base=f"http://127.0.0.1:{server.server_port}/"
        errors=[]
        b=pw.chromium.launch(channel="chrome",headless=True)
        ctx=b.new_context(viewport={"width":390,"height":844},locale="zh-CN",reduced_motion="reduce")
        p=ctx.new_page()
        p.on("pageerror",lambda e: errors.append(str(e)))
        p.set_default_timeout(4800)
        def click(name):p.locator('[data-do="'+name+'"]').first.click()
        def fill(id_,val):p.locator('#'+id_).fill(val)
        def val(id_):return p.locator('#'+id_).input_value()
        def state():return ctx.request.get(base+'api/state').json()
        def at(stage):
            p.locator('body[data-stage='+stage+']').wait_for()
            assert state()['stage']==stage
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"),stage
        def reset():
            click('restart');click('yes');at('start')
        p.goto(base+"classic");at("start")
        assert p.locator('#lesson').is_visible()
        for i in (2,3,4):
            click('tournext')
            assert str(i)+'/4' in p.locator('#lesson').inner_text()
            spot=p.locator('.spot').bounding_box()
            lesson=p.locator('#lesson').bounding_box()
            assert 0<=lesson['y']<730 and lesson['y']+lesson['height']-2<spot['y']<840,(i,lesson,spot)
        click('tourprev');click('tournext');click('tournext')
        p.reload();at('start')
        assert p.locator('#lesson').is_hidden()
        click("tutorial");click("tourskip");p.reload();at('start')
        assert p.locator('#lesson').is_hidden() and state()['events']==[]
        print("PASS tutorial: visible targets, back, finish, skip, replay, refresh")
        for w in [320,360,390,412,768,820,1024,1100,1280,1366,1440,1920]:
            p.set_viewport_size({"width":w,"height":844})
            at('start')
        click('rotate');click('filter:面食')
        assert p.locator('.dish').count()==2
        click('dishpick:热干面');assert '热干面' in val('say')
        click('person:s03');assert '8 积分' in p.locator('#content').inner_text()
        click('close');click('example:1');click('parse');at('draft')
        p.locator('#dish').select_option(label="牛肉面");fill('qty','2')
        fill('more','三号楼大堂，12点25分前，6积分')
        click('more')
        p.locator('#place').locator('option:checked').filter(has_text='3号楼大堂').wait_for(state='attached')
        assert val('dish')=='牛肉面' and val('qty')=='2'
        fill('qty','1.5');click('publish');at('draft')
        fill('qty','2');fill('fee','0');click('publish');at('draft')
        assert not state()['events']
        fill('fee','1');click('publish');at('empty')
        old=state()['taskId']
        click('retry');click('yes');at('draft')
        assert state()['taskId']!=old and val('fee')=='1' and val('qty')=='2' and val('dish')=='牛肉面' and not state()['events']
        print('PASS 12 screen widths, menu, follow-up preserves edits, invalid input, retry')
        reset()
        click('parse');at('draft');click('publish');at('matching')
        fill('eta','12:19');fill('ask','5')
        click('choose:s05');assert val('eta')=='12:17' and val('ask')=='6'
        click('choose:s02');assert val('eta')=='12:19' and val('ask')=='5'
        p.locator('[data-do=propose]').dblclick()
        at('offered')
        assert state()['terms']['points']==5 and state()['terms']['eta']=='12:19'
        click('cancel');click('yes');at('cancelled')
        assert state()['balances']['s01']==30
        print("PASS candidate switching, double-click, cancellation")
        reset();p.set_viewport_size({"width":320,"height":720})
        other=ctx.new_page();other.goto(base+"classic");other.locator('#say').wait_for()
        click('parse');at('draft')
        other.locator('#dish').wait_for(timeout=4800)
        other.locator('[data-do=publish]').click()
        at('matching');other.close()
        click('decline');p.get_by_text('小竹愿意',exact=False).wait_for()
        for action,stage in [('propose','offered'),('accept','accepted'),('confirm','agreed'),('pickup','picked'),('arrive','arrived'),('receive','received')]:
            click(action);at(stage)
            assert state()['balances']['s01']==30
        ctx.set_offline(True)
        p.locator('body.offline').wait_for()
        assert p.locator('[data-do=settle]').is_disabled()
        ctx.set_offline(False)
        p.locator('body:not(.offline)').wait_for()
        at('received')
        p.locator('[data-do=settle]').dblclick()
        at('settled')
        p.reload();at('settled')
        assert state()['balances']['s01']==24
        click('star:s05:3')
        p.locator('#rates05').select_option(label='还可改进')
        click('rate:s01');p.locator('#rates01').wait_for(state='detached')
        assert val('rates05')=='还可改进'
        click('rate:s05');at('done')
        assert state()['reviews']['s05']==dict(stars=3,tag='还可改进')
        assert sum(e['type']=='points.settle' for e in state()['events'])==1
        with p.expect_download() as dl:
            click('save')
        saved=json.loads(Path(dl.value.path()).read_text(encoding="utf-8"))
        assert saved==state() and saved['helper']=='s05'
        print("PASS 320px order: multi-tab, decline, offline, single transfer, ratings, export")
        assert not errors,errors
        b.close();server.shutdown()
        print('PASS browser JavaScript errors: 0')

if __name__=="__main__":
    run()
