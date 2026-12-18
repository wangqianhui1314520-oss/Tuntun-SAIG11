"""模拟 Chrome 麦克风和供应商网络，真实交互测试骑士语音 → 采用路线。"""
from threading import Thread
from unittest.mock import patch
from playwright.sync_api import sync_playwright, expect
from judge_smart import VOICE
from server import make_server
from test_smart import KEY,provider_bytes

def run():
    with make_server(0) as svc, patch('smart.HTTPSConnection') as provider:
        svc.ai.configure(KEY)
        res=provider.return_value.getresponse.return_value
        res.status=200
        res.read.return_value=provider_bytes(dict(mode='smooth',answer='从二食堂到图书馆，注意雨天路滑。'))
        worker=Thread(target=svc.serve_forever,daemon=True)
        worker.start()
        try:
            with sync_playwright() as pw:
                browser=pw.chromium.launch(channel='chrome',headless=True,args=['--disable-gpu'])
                p=browser.new_page(locale='zh-CN',viewport=dict(width=420,height=890))
                errors=[]
                p.on('pageerror',lambda e:errors.append(str(e)))
                p.add_init_script(VOICE.replace('今天吃什么？我想清淡一点','我在二食堂，只有20分钟，回3号楼，假如下雨怎么走'))
                p.goto(f'http://127.0.0.1:{svc.server_port}/student?uid=s02&view=rider&hub=1')
                p.locator('[data-j=propose]').wait_for()
                p.locator('.jHero [data-j=voice]').click()
                p.locator('#aiContinuous').click()
                expect(p.locator('#aiLog')).to_contain_text('从二食堂')
                expect(p.locator('body')).to_have_attribute('data-heard','ok')
                p.locator('#aiContinuous').click()
                p.locator('[data-ai=useRoute]').click()
                expect(p.locator('.stats5')).to_contain_text('720')
                expect(p.locator('.caps5')).to_contain_text('12:20')
                assert not svc.trips.data['events'] and not svc.trips.data['approvals']
                assert not errors,errors
                print('PASS rider ASR + TTS, weather and time extraction, apply plan without accepting (mock voice/model)')
                browser.close()
        finally:
            svc.shutdown()
            worker.join(2)
if __name__=='__main__':
    run()
