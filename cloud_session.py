"""可选：在本机同时演示两版时，共用 8714 已配置的云端对话服务。
不读取旧版密钥、不透传配置接口、不写旧版订单和知识库。可在 V5 设置中切换为直连。
"""
import json
from http.client import HTTPConnection, HTTPException
from smart import DeepSeek, RemoteError, relevant, private
from engine import need

class SharedSession(DeepSeek):
    shared = True

    def __init__(self):
        super().__init__()
        cfg = self._request("config")
        if cfg.get("demoVersion") != "4.1" or not self.status()["configured"]:
            raise RuntimeError("请配置 V5 密钥；未发现已启用云端的 V4.1 演示服务。")

    def _request(self, route, data=None):
        conn = HTTPConnection("127.0.0.1", 8714, timeout=36)
        try:
            ref = "/admin" if route in ("kb/organize","ai/test") else "/student"
            headers = {"Content-Type":"application/json","Referer":"http://127.0.0.1:8714"+ref}
            conn.request("POST" if data is not None else "GET","/api/"+route,
                         None if data is None else json.dumps(data,ensure_ascii=False).encode(),headers)
            resp = conn.getresponse()
            obj = json.loads(resp.read(196608))
            if not isinstance(obj, dict):
                raise ValueError()
            if resp.status != 200:
                raise RemoteError(str(obj.get("error","云端会话不可用。"))[:140])
            return obj
        except (OSError, HTTPException, ValueError, RecursionError):
            raise RemoteError("已断开共享会话，请到企业端为 V5 单独配置 DeepSeek。") from None
        finally:
            conn.close()

    def configure(self, key):
        with self._lock:
            super().configure(key)
            self.shared=False
            return super().status()

    def status(self):
        if not self.shared:
            return super().status()
        try:
            s=self._request("ai/status")
            if s.get("model")==self.model:
                return dict(super().status(),configured=bool(s.get("configured")),verified=bool(s.get("verified")),
                            last=s.get("last"),shared=True)
        except RemoteError:
            pass
        return dict(super().status(),shared=True)

    def test(self):
        return self._request("ai/test",{}) if self.shared else super().test()

    def chat(self, uid, q, history, context):
        # Retain current V5 facts, without sending names, receipt numbers or chat logs to disk.
        turns=relevant(history)[-4:]
        if context:
            turns.append({"role":"user","content":context[:495]})
        return self._request("chat",dict(uid=uid,message=q,history=turns))

    def meal(self, core, kb, cmd):
        uid, q = cmd["uid"],cmd.get("message")
        need(isinstance(q,str) and 1<=len(q.strip())<=500 and not private(q),"请使用虚构信息，输入 1–500 字。")
        core.check_text(q,uid,action="chat",allow_order=False)
        meals=[o['card']['item'].partition(' × ')[0] for o in core.history(uid)
               if o.get('requester')==uid and o.get('stage')=='done'][:7]
        facts=kb.search(q,3)
        context="当前演示轮次已完成菜名："+("、".join(meals) or "暂无")+"。本轮知识库："+ "；".join(i["content"][:120] for i in facts)
        result=self.chat(uid,q,cmd.get("history",[]),context)
        if facts and not result.get("suggestions"):
            result["sources"]=[i["title"]+" · "+i["source"] for i in facts]
        return result

    def organize(self, kb, cmd):
        from kb import _key
        data=self._request("kb/organize",dict(text=cmd.get("text"),source=cmd.get("source")))
        seen={_key(i["content"]) for i in kb.list()}
        return dict(items=[i for i in data["items"] if _key(i["content"]) not in seen],mode=data["mode"])
