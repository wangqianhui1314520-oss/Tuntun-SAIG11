"""云端版 UI 联调：Chrome、临时内存库。语音事件和模型传输均用测试桩，不录音、不出网。"""
from playwright.sync_api import sync_playwright, expect
from threading import Thread
from server import make_server
from test_smart import KEY, provider_bytes
from unittest.mock import patch
import json


class FakeProvider:
    """只在本回归脚本中拦截 HTTPSConnection，按收到的上下文返回固定模拟响应。"""
    calls = []

    def __init__(self, host, **kwargs):
        assert host == "api.deepseek.com"

    def request(self, method, path, body, headers):
        assert method == "POST" and path == "/chat/completions"
        assert headers["Authorization"] == "Bearer " + KEY
        packet = json.loads(body)
        assert packet["model"] == "deepseek-flash"
        data = json.loads(packet["messages"][-1]["content"])
        self.calls.append(data)
        self.status = 200
        if isinstance(data, list):
            self.result = dict(items=[dict(category="校园服务", tags=[]) for _ in data])
        elif len(self.calls) == 1:
            self.status = 429
            self.result = "provider busy"
        elif "问候" in data["question"]:
            assert data["conversation"] == []
            self.result = dict(answer="你好，我是豚豚。", dishes=[])
        elif "雨天" in data["question"]:
            answer = next(row["body"] for row in data["facts"] if "雨棚" in row["body"])
            self.result = dict(answer=answer, dishes=[])
        elif "历史" in data["question"]:
            assert data["recent_meals"] == ["牛肉面"]
            self.result = dict(answer="牛肉面点过 1 次，今天试试蛋炒饭。", dishes=["蛋炒饭"])
        else:
            assert "清淡" in data["question"] and "番茄炒蛋饭" in data["options"]
            self.result = dict(answer="试试番茄炒蛋饭吧。", dishes=["番茄炒蛋饭"])

    def getresponse(self):
        return self

    def read(self, size=-1):
        return provider_bytes(self.result)

    def close(self):
        pass


VOICE = """
    window.SpeechRecognition=class {
      start(){
        if (window.denyMic) {this.onerror({error:'not-allowed'});return}
        if (++window.started > 1){if (window.spoken) document.body.dataset.heard='ok';return;}
        const r=Object.assign([{transcript:'今天吃什么？我想清淡一点'}],{isFinal:true});
        setTimeout(()=>{this.onresult({results:[r]});this.onend()},70);
      }
      abort(){window.aborted=true;}
    };
    window.started=0;
    Object.defineProperty(window,'speechSynthesis',{value:{
      speak(u){window.spoken=u.text;setTimeout(()=>u.onend(),120)},cancel(){}
    }});
"""
def exercise(browser, url):
    errors=[]
    page=browser.new_page(viewport={'width':1440,'height':900},locale='zh-CN',reduced_motion='reduce')
    page.add_init_script(VOICE)
    page.set_default_timeout(6000)
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.goto(url)
    c,r,a=[page.frame_locator('iframe').nth(i) for i in range(3)]
    def S():return page.request.get(url+'/api/state').json()
    def sync(stage):
        for f in (c,r,a):
            expect(f.locator('body')).to_have_attribute('data-rev',str(S()['rev']))
        assert S()['stage']==stage and not errors,(S()['stage'],errors)
    def reset():
        page.locator('#reset').click()
        page.locator('#yes').click()
        page.locator('#yes').wait_for(state='hidden')
        sync('start')
    def btn(f,key):return f.locator('[data-act='+key+']').first
    def mode(key):c.locator('[data-act=assist][data-mode='+key+']').first.click()
    def chat(message):
        c.locator('#aiChatInput').fill(message)
        c.locator('#aiSend').click()
    def close():c.locator('#aiClose').click()
    c.locator('#say').wait_for()
    sync('start')
    # 首次请求故意限流，不显示本地替代回复；手动重试时不夹带失败的上下文。
    mode('chat')
    chat('先问候一下')
    expect(c.locator('#aiRetryChat')).to_be_visible()
    expect(c.locator('#aiChatInput')).to_have_value('先问候一下')
    expect(c.locator('[data-ai=suggestion]')).to_have_count(0)
    c.locator('#aiRetryChat').click()
    expect(c.locator('#aiLog')).to_contain_text('你好，我是豚豚。')
    expect(c.locator('#aiLog')).to_contain_text('DeepSeek V4.1 Flash')
    close()
    print('PASS mocked 429, no local reply, explicit retry, DeepSeek V4.1 Flash label')
    # 预览、选择和发布分离
    mode('templates')
    expect(c.locator('[data-ai=template]')).to_have_count(10)
    c.locator('[data-ai=filter]').filter(has_text='自习').click()
    expect(c.locator('[data-ai=template]')).to_have_count(2)
    c.locator('[data-ai=template]').first.click()
    btn(c,'publish').wait_for()
    sync('draft')
    assert S()['card']['place']=='图书馆东门' and not S()['events']
    reset()
    mode('voice')
    c.locator('#aiContinuous').click()
    c.locator('[data-ai=suggestion]').first.wait_for()
    frame=next(f for f in page.frames if '/customer' in f.url)
    expect(c.locator('body')).to_have_attribute('data-heard','ok')
    c.locator('#aiContinuous').click()
    assert frame.evaluate('window.aborted')
    frame.evaluate('window.denyMic=true')
    c.locator('#aiMic').click()
    expect(c.locator('#aiNotice')).to_contain_text('未获授权')
    c.locator('[data-ai=suggestion]').first.click()
    btn(c,'publish').wait_for()
    sync('draft')
    assert S()['card']['deadline']=='12:30' and '番茄炒蛋饭' in S()['card']['item'] and not S()['events']
    print('PASS 10 templates, category, simulated ASR/TTS, continuous chat, mic denial, editable drafts')
    reset()
    mode('import')
    c.locator('#aiImportExample').click()
    c.locator('#aiPreview').click()
    expect(c.locator('#aiSummary')).to_contain_text('照烧鸡腿饭')
    assert S()['stage']=='start'
    c.locator('#aiImportDraft').click()
    btn(c,'publish').wait_for()
    sync('draft')
    assert S()['source']=='美团' and S()['orderRef'].endswith('0087')
    btn(c,'publish').click()
    btn(r,'propose').wait_for()
    sync('matching')
    reset()
    mode('import')
    c.locator('#aiImportExample').click()
    box=c.locator('#aiImportText')
    box.fill(box.input_value().replace('MT202612180087','ＭＴ２０２６—１２１８００８７'))
    c.locator('#aiPreview').click()
    expect(c.locator('#aiNotice')).to_contain_text('重复')
    close()
    c.locator('#say').fill('我接单你送，帮我转包')
    btn(c,'parse').click()
    expect(c.locator('#toast')).to_contain_text('转包')
    assert S()['stage']=='start'
    a.locator('[data-page=risk]').click()
    expect(a.locator('body')).to_contain_text('重复发单')
    expect(a.locator('body')).to_contain_text('外包配送')
    print('PASS pasted receipt, obfuscated duplicate and subcontract denied, ops audit')
    a.locator('[data-page=library]').click()
    a.locator('#example').click()
    a.locator('#organize').click()
    expect(a.locator('#drafts fieldset')).to_have_count(2)
    a.locator('#publish').click()
    expect(a.locator('#kbList')).to_contain_text('雨棚')
    mode('chat')
    chat('雨天图书馆交接在哪里？')
    expect(c.locator('#aiLog')).to_contain_text('雨棚')
    close()
    print('PASS KB import, mocked classification, 3 rows to 2 entries, preview, publish, retrieval')
    student=browser.new_page(viewport={'width':390,'height':844},locale='zh-CN')
    student.set_default_timeout(6000)
    student.on('pageerror',lambda err:errors.append(str(err)))
    student.goto(url+'/student')
    def switch(role):
        student.locator('[data-act=mode][data-val='+role+']').click()
        student.wait_for_url('**view='+role+'**')
    def identity(uid):
        btn(student,'profile').click()
        student.locator('dialog [data-act=as][data-uid='+uid+']').click()
        expect(student.locator('body')).to_have_attribute('data-uid',uid)
    identity('s02')
    switch('rider')
    switch('customer')
    student.locator('#scope').select_option('campus')
    student.locator('#say').fill('帮我带份牛肉面，13:10 前送到 3号楼大堂，8 积分')
    btn(student,'parse').click()
    btn(student,'publish').click()
    btn(r,'propose').wait_for()
    sync('matching')
    assert S()['requester']=='s02' and len(S()['near'])==23 and S()['results']['s01']['ok']
    switch('rider')
    expect(student.locator('body')).to_contain_text('不能自己接')
    assert not btn(student,'propose').count()
    identity('s01')
    for f,k in [(student,'propose'),(c,'accept'),(student,'confirm'),(student,'pickup'),(student,'arrive'),(c,'receive'),(c,'settle'),(student,'rate'),(c,'rate')]:
        btn(f,k).click()
    expect(c.locator('body')).to_have_attribute('data-stage','done')
    sync('done')
    assert S()['helper']=='s01' and sum(S()['balances'].values())==720
    assert student.evaluate('document.documentElement.scrollWidth<=innerWidth')
    reset()
    btn(c,'profile').click()
    c.locator('[data-act=as][data-uid=s02]').click()
    mode('chat')
    chat('根据我的历史订单推荐今天吃什么')
    expect(c.locator('#aiLog')).to_contain_text('牛肉面点过 1 次')
    close()
    mode('history')
    c.locator('[data-ai=repeat]').first.click()
    btn(c,'publish').wait_for()
    sync('draft')
    assert S()['requester']=='s02' and '牛肉面' in S()['card']['item'] and all(S()['card'].values())
    print('PASS unified student, 23 peers, self blocked, reversed roles complete, own history to draft, 0 JS errors')
@patch('smart.HTTPSConnection', FakeProvider)
def run():
    FakeProvider.calls.clear()
    service=make_server(0)
    service.ai.configure(KEY)
    Thread(target=service.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as pw:
            chrome=pw.chromium.launch(channel='chrome',headless=True,args=['--disable-gpu','--lang=zh-CN'])
            exercise(chrome,'http://127.0.0.1:'+str(service.server_port))
            assert len(FakeProvider.calls)==6, len(FakeProvider.calls)
            chrome.close()
    finally:
        service.shutdown()
        service.server_close()


if __name__=='__main__':
    run()
