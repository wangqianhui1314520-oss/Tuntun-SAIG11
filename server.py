"""Local-only demo server. --open: one wall. --windows: three standalone roles."""
import argparse
import json
import os
import sqlite3
from trips import Trips
from routing import NODES, EDGES
from rider_ai import advise
from smart import DeepSeek, RemoteError, templates, reply
from kb import Knowledge
from receipt import receipt
from concurrent.futures import TimeoutError as FutureTimeoutError
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Timer
from urllib.parse import parse_qs, urlsplit
from engine import A, Engine, MENU, PLACES, TAGS, PEOPLE, NEAR, Problem, need

ROOT = Path(__file__).resolve().parent
DEMO_VERSION = "5.0"
DEFAULT_PORT = 8715
PAGES = {"/":"wall.html", "/classic":"index.html", "/customer":"role.html",
         "/multi":"multi.html", "/student":"role.html", "/rider":"role.html", "/admin":"ops.html"}
ASSETS = {"index.html":"text/html; charset=utf-8","app.js":"text/javascript; charset=utf-8",
          "style.css":"text/css; charset=utf-8","lunch.png":"image/png","tuntun.png":"image/png",
          "menu.png":"image/png","tutorial.js":"text/javascript; charset=utf-8",
          "icons.js":"text/javascript; charset=utf-8",
          "message.schema.json":"application/json; charset=utf-8","protocol":"text/plain; charset=utf-8"}
ASSETS["assistant.css"]="text/css; charset=utf-8"
ASSETS["assistant.js"]="text/javascript; charset=utf-8"
for name in ("campus-map","journey","dispatch"):
    ASSETS[name+".css"]="text/css; charset=utf-8"
    ASSETS[name+".js"]="text/javascript; charset=utf-8"
ASSETS["trips-protocol"]="text/plain; charset=utf-8"
for name in ("wall","role","ops","multi"):
    for ext,mime in (("html","text/html"),("js","text/javascript"),("css","text/css")):
        ASSETS[name+"."+ext] = mime+"; charset=utf-8"

BUY = "/api/customer/act"
BRING = "/api/rider/act"
ALLOWED = {
    BUY: {"parse","supplement","publish","accept","receive","settle","rate","cancel","retry","reset"},
    BRING: {"propose","decline","confirm","pickup","arrive","rate","cancel"},
}


def check_role(route, command, source, core):
    """Local role separation, not user authentication. Non-browser clients can omit Referer."""
    need(route!="/api/admin/act" and source not in ("/admin","/ops.html"),"企业端只读。",403)
    if source is not None:
        if source=="/student":
            need(route in ALLOWED,"请在学生端提交。",403)
        elif source in ("/","/wall.html"):
            need(route==BUY and isinstance(command,dict) and command.get("action")=="reset",
                 "请在对应的角色窗口操作。",403)
        else:
            pages={"/customer":BUY, "/rider":BRING, "/classic":"/api/act", "/index.html":"/api/act"}
            need(pages.get(source)==route, "请在对应的角色窗口操作。",403)
    if route not in ALLOWED:
        return
    need(isinstance(command,dict) and {"rev","taskId","owner","action"} <= command.keys(),
         "操作必须包含任务号、版本、主人和动作。")
    need(isinstance(command["taskId"],str) and bool(command["taskId"]) and type(command["rev"]) is int,
         "请核对任务号与版本。")
    action,owner=command["action"],command["owner"]
    need(isinstance(action,str) and action in ALLOWED[route], "该操作不属于当前角色。",403)
    need(isinstance(owner,str) and any(p["id"]==owner for p in PEOPLE),"请从虚构同学中选择。",403)
    requester=core.data["requester"]
    if route==BUY:
        need((action=="parse" and core.data["stage"]=="start") or owner==requester,"仅发单人可操作。",403)
    elif action not in ("propose","decline"):
        need(owner==core.data["helper"] and owner!=requester,"仅本单帮带人可操作。",403)
    # Engine gates the exact helper/eligible set, stage, task and revision in one lock.


def unique_fields(pairs):
    """Repeated JSON keys would make e.g. two owner values silently become one."""
    obj = dict(pairs)
    need(len(obj)==len(pairs), "JSON 字段重复，请只提供一份确认信息。")
    return obj


def reject_constant(value):
    raise Problem("JSON 不能包含非有限数值。")


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def respond(self,data,status=200,ctype="application/json; charset=utf-8"):
        if not isinstance(data,bytes):
            data=json.dumps(data,ensure_ascii=False,allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type",ctype)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","same-origin")
        ancestors="'self'" if self.path.partition("?")[0] in ("/customer","/rider","/student","/admin") else "'none'"
        self.send_header("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "object-src 'none'; frame-ancestors "+ancestors+"; base-uri 'none'")
        self.end_headers()
        self.wfile.write(data)

    def handle_api(self,method):
        route=urlsplit(self.path).path
        host=self.headers.get("Host","")
        port=self.server.server_port
        need(host in ("127.0.0.1:"+str(port),"localhost:"+str(port)), "演示仅供本机访问。",403)
        core=self.server.engine
        if method=="GET":
            if route=="/api/state":
                query=parse_qs(urlsplit(self.path).query, keep_blank_values=True)
                with core.lock:
                    if (query.get("rev")==[str(core.rev)]
                            and ("taskId" not in query or query["taskId"]==[core.data["taskId"]])):
                        data={"rev":core.rev,"online":sum(t.is_alive() for t in core.peers.values())}
                    else:
                        data=core.state()
                return self.respond(data)
            if route=="/api/config":
                return self.respond(dict(people=PEOPLE,menu=MENU,places=PLACES,tags=TAGS,near=NEAR,
                                         demoVersion=DEMO_VERSION))
            if route=="/api/campus":
                return self.respond(dict(nodes=NODES,edges=EDGES))
            if route=="/api/trips":
                query=parse_qs(urlsplit(self.path).query)
                uid=query.get("uid",[""])[0]
                ref=urlsplit(self.headers.get("Referer",""))
                if uid=="admin":
                    need(ref.path in ("/admin","/ops.html") and ref.netloc==host,"请从企业端查看。",403)
                else:
                    need(any(p["id"]==uid for p in PEOPLE),"请选择虚构同学。",403)
                    if ref.path=="/student":
                        need(uid==parse_qs(ref.query).get("uid",["s01"])[0],"请切换至对应同学。",403)
                view=self.server.trips.state(uid)
                return self.respond(dict(rev=view["rev"]) if query.get("rev")==[str(view["rev"])] else view)
            if route=="/api/templates":
                return self.respond(dict(items=templates()))
            if route=="/api/history":
                uid=parse_qs(urlsplit(self.path).query).get("uid",[""])[0]
                return self.respond(dict(orders=core.history(uid)))
            if route=="/api/ai/status":
                return self.respond(self.server.ai.status())
            if route in ("/api/records","/api/kb"):
                ref=urlsplit(self.headers.get("Referer",""))
                need(not ref.path or ref.path in ("/admin","/ops.html"),"请从企业端查看。",403)
                if route=="/api/kb":
                    return self.respond(dict(items=self.server.kb.list()))
                return self.respond(dict(orders=core.history(),risks=core.risks()))
            filename=PAGES.get(route,route[1:])
            if filename in ASSETS:
                path=ROOT/{"protocol":"协议.md","trips-protocol":"多单协议.md"}.get(filename,filename)
                if path.is_file():
                    return self.respond(path.read_bytes(),ctype=ASSETS[filename])
            raise Problem("路径不存在。",404)
        origin=self.headers.get("Origin")
        need(not origin or origin=="http://"+host,"请在本机演示页面提交。",403)
        source=None
        ref=self.headers.get("Referer")
        if ref:
            parsed=urlsplit(ref)
            need(parsed.scheme=="http" and parsed.netloc==host,"请在本机演示页面提交。",403)
            source=parsed.path
        need(self.headers.get_content_type()=="application/json","请使用 application/json。")
        n=int(self.headers.get("Content-Length","0"))
        need(0<n<=(131072 if route.startswith("/api/kb/") else 16384),"JSON 数据长度无效。")
        command=json.loads(self.rfile.read(n).decode("utf-8"),
                           object_pairs_hook=unique_fields, parse_constant=reject_constant)
        if route in ("/api/trips/parse","/api/trips/plan","/api/trips/act","/api/trips/ask"):
            need(isinstance(command,dict),"请提交 JSON 对象。")
            need(source in (None,"/student","/rider","/customer"),"多单操作只在学生端进行。",403)
            uid=command.get("uid")
            need(any(p["id"]==uid for p in PEOPLE),"请选择虚构同学。",403)
            if source=="/student":
                account=parse_qs(parsed.query)
                need(uid==account.get("uid",["s01"])[0],"请切换至对应同学。",403)
                if route.endswith("/act"):
                    role=account.get("view",["customer"])[0]
                    action=command.get("action")
                    if action=="rate":command["role"]=role
                    need(action in (("propose","start","cancel","step","rate","notify","reset") if role=="rider"
                                    else ("create","withdraw","accept","decline","receive","settle","rate")),
                         "请在对应身份下确认。",403)
            elif source:
                need(route.endswith("/ask") and source=="/rider","请在独立学生端操作。",403)
            trips=self.server.trips
            try:
                if route.endswith("/parse"):
                    from language import parse
                    from smart import private
                    text=command.get("text")
                    need(isinstance(text,str) and 1<=len(text)<=200 and not private(text),"只填写虚构需求，最多 200 字。")
                    core.check_text(text,uid,action="parse",allow_order=False)
                    return self.respond(parse(text))
                if route.endswith("/ask"):
                    return self.respond(advise(self.server,command))
                return self.respond(trips.act(command) if route.endswith("/act") else trips.plan(command))
            except RemoteError as e:
                raise Problem(str(e),502) from None
            except ValueError as e:
                raise Problem(str(e)) from None
        if route in ("/api/chat","/api/import","/api/kb/save","/api/kb/delete","/api/kb/organize","/api/ai/key","/api/ai/test"):
            need(isinstance(command,dict),"请求须为 JSON 对象。")
            ai,kb=self.server.ai,self.server.kb
            try:
                if route in ("/api/chat","/api/import"):
                    need(source is None or source in ("/student","/customer","/rider"),"请从学生端打开。",403)
                    if route=="/api/import":
                        return self.respond(receipt(core,command))
                    uid=command.get("uid")
                    need(isinstance(uid,str) and any(p["id"]==uid for p in PEOPLE),"请选择虚构同学。")
                    if getattr(ai,"shared",False):
                        return self.respond(ai.meal(core,kb,command))
                    return self.respond(reply(ai,core,kb,uid,command.get("message"),command.get("history",[])))
                need(source in ("/admin","/ops.html"),"只有本机企业端可以管理知识和配置。",403)
                if route=="/api/ai/key":
                    return self.respond(ai.configure(command.get('key')))
                if route=="/api/ai/test":
                    return self.respond(ai.test())
                if route=="/api/kb/organize":
                    if getattr(ai,"shared",False):
                        return self.respond(ai.organize(kb,command))
                    items=kb.organize(command.get("text"),command.get("source"),ai.ask)
                    return self.respond(dict(items=items,mode=items.mode))
                items=kb.save(command.get("items")) if route.endswith("/save") else kb.delete(command.get("id"))
                return self.respond(dict(items=items))
            except RemoteError as e:
                raise Problem(str(e),502) from None
            except ValueError as e:
                raise Problem(str(e)) from None
        with core.lock:
            check_role(route,command,source,core)
            if route=="/api/act" or route in ALLOWED:
                snapshot=core.action(command)
                return self.respond(snapshot)
        if route=="/api/a2a":
            with core.lock:
                result=core.probe(command)
            return self.respond(result)
        raise Problem("接口不存在。",404)

    def dispatch(self,method):
        try:
            self.handle_api(method)
        except Problem as err:
            self.respond(dict(error=str(err)),err.code)
        except sqlite3.Error:
            self.respond(dict(error="本地数据暂时未就绪，请稍后刷新。"),503)
        except (ValueError,UnicodeError,TypeError,RecursionError):
            self.respond(dict(error="无效的 JSON 或参数。"),400)
        except (TimeoutError, FutureTimeoutError):
            self.respond(dict(error="豚豚暂时没有回应，请同步本单后再操作。"),503)
        except (ConnectionResetError,BrokenPipeError,ConnectionAbortedError):
            pass

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")


class CampusServer(ThreadingHTTPServer):
    # On Windows SO_REUSEADDR can bind a second live listener on the same port.
    # That would create two different orders behind one URL instead of reusing V3.
    allow_reuse_address = os.name != "nt"
    # Accommodate a few simultaneous tabs and their static assets during a demo.
    request_queue_size=32

    def server_close(self):
        super().server_close()
        if hasattr(self,"kb"):
            self.kb.close()
        if hasattr(self,"engine"):
            self.engine.close()


def data_dir():
    folder=Path(os.environ.get('LOCALAPPDATA',Path.home()))/'TuntunA2ADemo'/'V50'
    folder.mkdir(parents=True,exist_ok=True)
    return folder


def make_server(port=DEFAULT_PORT,folder=None):
    server=CampusServer(("127.0.0.1",port),Handler)
    try:
        server.engine=Engine(folder/"orders.sqlite" if folder else ":memory:")
        server.kb=Knowledge(folder/"knowledge.sqlite" if folder else ":memory:")
        server.trips=Trips(server.engine)
        server.ai=DeepSeek()
        if folder and os.environ.get("DEEPSEEK_API_KEY"):
            try:
                server.ai.configure(os.environ["DEEPSEEK_API_KEY"])
            except ValueError:
                print("Invalid DEEPSEEK_API_KEY; AI disabled until configured",flush=True)
    except Exception:
        server.server_close()
        raise
    return server


def running_here(port):
    """Reuse only this version. Do not use proxies or follow redirects."""
    client=HTTPConnection("127.0.0.1",port,timeout=0.8)
    try:
        client.request("GET","/api/config")
        response=client.getresponse()
        if response.status!=200:
            return False
        config=json.loads(response.read(64000))
        return (isinstance(config,dict) and config.get("people")==PEOPLE
                and config.get("demoVersion")==DEMO_VERSION)
    except (HTTPException,OSError,ValueError,RecursionError):
        return False
    finally:
        client.close()


def start_or_reuse(port):
    """Return (server or None if reused, port); launch both entrypoints on the same order."""
    for candidate in range(port,min(port+6,65536)):
        try:
            server=make_server(candidate,data_dir())
        except OSError:
            if running_here(candidate):
                return None,candidate
        else:
            return server,server.server_port
    server=make_server(0,data_dir())
    return server,server.server_port


def main():
    from demo_windows import display
    args=argparse.ArgumentParser()
    args.add_argument("--port",type=int,default=DEFAULT_PORT)
    args.add_argument("--open",action="store_true")
    args.add_argument("--key-prompt",action="store_true",help="Read a DeepSeek credential from the terminal without echo.")
    args.add_argument("--cloud-session",action="store_true",help="Use the already configured local V4.1 chat service on 8714. No key transfer.")
    args.add_argument("--student",action="store_true")
    args.add_argument("--rider",action="store_true")
    args.add_argument("--multi",action="store_true")
    args.add_argument("--windows",action="store_true")
    options=args.parse_args()
    if not 0<=options.port<=65535:
        args.error("port must be between 0 and 65535")
    target="multi" if options.multi else "student?uid=s02&view=rider&hub=1" if options.rider else "student" if options.student else ""
    auto=options.open or options.windows or bool(target)
    if auto:
        service,port=start_or_reuse(options.port)
    else:
        service=make_server(options.port,data_dir() if options.port else None)
        port=service.server_port
    base="http://127.0.0.1:%d/" % port
    if not service:
        print("Reusing Tuntun V5.0:",base,flush=True)
        display(base+("" if options.windows else target),options.windows)
        return
    with service as httpd:
        if options.cloud_session and not options.key_prompt and not httpd.ai.status()["configured"]:
            from cloud_session import SharedSession
            httpd.ai=SharedSession()
        if options.key_prompt:
            import getpass
            import sys
            if not sys.stdin.isatty():
                args.error('Use a private terminal for --key-prompt.')
            httpd.ai.configure(getpass.getpass("DeepSeek API key (hidden): "))
        print("TUNTUN 1.0 / Demo V5.0 | 24 local agents | "+base+" | Ctrl+C to stop",flush=True)
        if auto:
            Timer(0.4,display,args=(base+("" if options.windows else target),options.windows)).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__=="__main__":
    main()
