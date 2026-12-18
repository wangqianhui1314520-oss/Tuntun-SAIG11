"""V3 三端验收。仅临时本地端口；浏览器启动调用全部用 mock，不会弹窗。"""
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from unittest import TestCase, main
from unittest.mock import patch
import json

import demo_windows as windows
import server
from test_flow import ASK, CARD, OFFER


class ThreeRoles(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.svc=server.make_server(0)
        cls.port=cls.svc.server_port
        cls.base=f"http://127.0.0.1:{cls.port}"
        cls.worker=Thread(target=cls.svc.serve_forever,daemon=True)
        cls.worker.start()

    @classmethod
    def tearDownClass(cls):
        cls.svc.shutdown()
        cls.svc.server_close()
        cls.worker.join(timeout=3)

    def request(self,route,body=None,source=None):
        http=HTTPConnection("127.0.0.1",self.port,timeout=5)
        try:
            headers={"Content-Type":"application/json"}
            if source is not None:
                headers.update(Origin=self.base,Referer=self.base+source)
            raw=None if body is None else json.dumps(body).encode()
            http.request("GET" if raw is None else "POST",route,raw,headers)
            result=http.getresponse()
            data=result.read()
            if result.headers.get_content_type()=="application/json":
                data=json.loads(data)
            return result.status,data,result.headers
        finally:
            http.close()

    def setUp(self):
        self.s=self.request("/api/state")[1]
        self.step("customer","reset","s01")

    def command(self,action,owner,**fields):
        return dict(action=action,owner=owner,rev=self.s["rev"],taskId=self.s["taskId"],**fields)

    def step(self,role,action,owner,**fields):
        cmd=self.command(action,owner,**fields)
        status,data,_=self.request("/api/"+role+"/act",cmd,"/"+role+"?wall=1")
        self.assertEqual(status,200,(action,data))
        self.assertEqual(data["rev"],self.s["rev"]+1)
        self.assertEqual(self.request("/api/state",source="/admin")[1],data)
        self.s=data

    def reject(self,path,cmd,referrer=None,code=403):
        status,data,_=self.request(path,cmd,referrer)
        self.assertEqual(status,code,(path,data))
        self.assertIn("error",data)
        self.assertEqual(self.request("/api/state")[1],self.s)

    def test_page_mapping(self):
        for path,filename in (("/","wall.html"), ("/classic","index.html"), ("/index.html","index.html"),
                              ("/customer","role.html"), ("/rider","role.html"), ("/admin","ops.html")):
            embedded=path in ("/customer","/rider","/admin")
            code,body,headers=self.request(path+("?wall=1" if embedded else ""))
            self.assertEqual(code,200,path)
            self.assertEqual(body,(server.ROOT/filename).read_bytes())
            policy="frame-ancestors 'self'" if embedded else "frame-ancestors 'none'"
            self.assertIn(policy,headers["Content-Security-Policy"])
        self.assertEqual(self.request("/engine.py")[0],404)

    def test_read_only_and_wrong_role(self):
        cmd=self.command("parse","s01",text=ASK)
        self.reject("/api/admin/act",cmd)
        for path in ("/api/act","/api/customer/act","/api/rider/act","/api/a2a"):
            self.reject(path,cmd,"/admin?wall=1")
        self.reject("/api/act",cmd,"/customer")
        self.reject("/api/customer/act",cmd,"/rider")
        self.reject("/api/customer/act",cmd,"/")
        self.reject("/api/rider/act",cmd,"/rider")
        self.reject("/api/rider/act",self.command("reset","s02"))
        self.reject("/api/customer/act",self.command("reset","s02"))
        for key in ("rev","taskId","owner","action"):
            self.reject("/api/customer/act",{k:v for k,v in cmd.items() if k!=key},code=400)
        self.reject("/api/customer/act",{**cmd,"taskId":"tt-stale"},code=409)
        # Only a deliberate reset can be initiated by the common presentation shell.
        code,data,_=self.request("/api/customer/act",self.command("reset","s01"),"/")
        self.assertEqual(code,200)
        self.assertNotEqual(self.s["taskId"],data["taskId"])
        self.assertEqual(self.request("/api/act",{"rev":data["rev"],"action":"reset"},"/classic")[0],200)

    def test_owners_alternate_with_read_only_observer(self):
        self.step("customer","parse","s01",text=ASK)
        self.step("customer","publish","s01",card=CARD)
        self.reject("/api/rider/act",self.command("propose","s03",**OFFER))
        self.reject("/api/customer/act",self.command("propose","s02",**OFFER))
        self.step("rider","propose","s02",**OFFER)
        self.step("customer","accept","s01")
        self.reject("/api/rider/act",self.command("confirm","s05"))
        for action in ("confirm","pickup","arrive"):
            self.step("rider",action,"s02")
        self.step("customer","receive","s01")
        self.assertEqual(self.s["balances"]["s01"],30)
        settle=self.command("settle","s01")
        self.reject("/api/customer/act",settle,"/admin")
        self.reject("/api/rider/act",settle)
        self.step("customer","settle","s01")
        self.reject("/api/customer/act",settle,code=409)
        self.step("rider","rate","s02",stars=4,tag="沟通顺畅")
        self.step("customer","rate","s01",stars=5,tag="准时送达")
        self.assertEqual(self.s["stage"],"done")
        self.assertEqual((len(self.s["events"]),len(self.s["approvals"])),(21,10))
        self.assertEqual((self.s["balances"]["s01"],self.s["balances"]["s02"]),(24,36))

    def test_reuse_existing_service_keeps_order(self):
        self.step("customer","parse","s01",text=ASK)
        reused,port=server.start_or_reuse(self.port)
        if reused:
            reused.server_close()
        self.assertIsNone(reused)
        self.assertEqual(port,self.port)
        self.assertEqual(self.request("/api/state")[1],self.s)


class Launcher(TestCase):
    def test_other_service_does_not_capture_launch(self):
        # Force an occupied non-demo port; never contact the user's running services.
        with server.make_server(0) as spare:
            with patch.object(server,"make_server",side_effect=[OSError(),spare]) as create, \
                    patch.object(server,"running_here",return_value=False):
                self.assertEqual(server.start_or_reuse(56000),(spare,spare.server_port))
                self.assertEqual([m.args[0] for m in create.call_args_list],[56000,56001])

    def test_three_isolated_windows(self):
        base="http://127.0.0.1:1234/"
        with TemporaryDirectory() as tmp, patch.dict(windows.os.environ,{"LOCALAPPDATA":tmp}), patch("builtins.print"), \
                patch.object(windows,"installed_browser",return_value=Path("chrome.exe")), \
                patch.object(windows,"work_area",return_value=(0,0,1463,823)), \
                patch.object(windows.subprocess,"Popen") as launch, patch.object(windows.webbrowser,"open_new_tab") as tab:
            windows.display(base,True)
            tab.assert_not_called()
            self.assertEqual(launch.call_count,3)
            for m,role,x,w in zip(launch.call_args_list,("customer","rider","admin"),(0,487,975),(487,488,488)):
                args=m.args[0]
                self.assertIn("--app="+base+role,args)
                self.assertIn("--user-data-dir="+str(Path(tmp)/"TuntunA2ADemo"/"chrome"/role),args)
                self.assertIn("--window-position=%d,0"%x,args)
                self.assertIn("--window-size=%d,823"%w,args)

    def test_default_browser_fallback(self):
        base="http://127.0.0.1:1234/"
        with patch.object(windows,"installed_browser",return_value=None), patch("builtins.print"), \
                patch.object(windows.webbrowser,"open") as wall, patch.object(windows.webbrowser,"open_new_tab") as tab:
            windows.display(base)
            wall.assert_called_once_with(base)
            windows.display(base,True)
            self.assertEqual([m.args[0] for m in tab.call_args_list],
                             [base+role for role in ("customer","rider","admin")])


if __name__=="__main__":
    main()
