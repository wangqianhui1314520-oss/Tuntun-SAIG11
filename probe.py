"""只读联调。python -B -X utf8 probe.py [本机端口]"""
from urllib.request import Request, build_opener, ProxyHandler
from uuid import uuid4
from datetime import datetime, timezone
import json
import sys

def main():
    port = int(sys.argv[1]) if len(sys.argv)>1 else 8714
    opener = build_opener(ProxyHandler({}))
    task = "probe-" + uuid4().hex[:12]
    for peer in ("s02", "s03", "s04"):
        message = {
            "v": "1.0", "id": task+"-"+peer, "taskId":task, "from":"s01", "to":peer,
            "type":"task.invite", "at":datetime.now(timezone.utc).isoformat(),
            "body":{"item":"照烧鸡腿饭 × 1","place":"3号楼大堂","deadline":"12:25","points":6}
        }
        req = Request(f"http://127.0.0.1:{port}/api/a2a", json.dumps(message).encode("utf-8"),
                      {"Content-Type":"application/json"})
        with opener.open(req, timeout=5) as resp:
            reply = json.load(resp)
        with opener.open(req, timeout=5) as retry:
            if json.load(retry) != reply:
                raise RuntimeError("同一编号的重试结果不一致")
        if reply["taskId"] != task or reply["from"] != peer or reply["to"] != "s01":
            raise RuntimeError("响应的收件人或关联号错误")
        if reply["type"] != ("rule.pass" if peer=="s02" else "rule.reject"):
            raise RuntimeError("与演示规则预期不符")
        print(peer,reply["type"],reply["body"]["reason"])
    print("PASS | 3 peers | 3 idempotent replays")

if __name__=="__main__":
    main()
