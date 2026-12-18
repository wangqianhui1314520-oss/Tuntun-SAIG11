"""只读核验默认演示快照；不依赖正在运行的服务。"""
import json
from pathlib import Path

def check(ok, label):
    if not ok:
        raise ValueError("FAIL: "+label)

def main():
    root=Path(__file__).resolve().parent
    def read(name):
        return json.loads((root/name).read_text(encoding="utf-8"))
    s=read("完整演示记录.json")
    e=s["events"]
    auth=s["approvals"]
    participants={p["id"] for p in read("classmates.json")}
    check(len(participants)==s["online"]==24 and participants==set(s["agents"]),"在线同学")
    check(s["stage"]=="done" and s["helper"]=="s02","完成状态和帮带人")
    check(len(e)==len({m["id"] for m in e})==21 and {m["taskId"] for m in e}=={s["taskId"]},"消息唯一、同一任务")
    check(all(m["from"] in participants and m["to"] in participants and m["from"]!=m["to"] for m in e),"收发身份")
    check(all(m["from"]=="s01" and m["type"]=="task.invite" and m["body"]==s["card"] for m in e[:6]),"群发任务一致")
    check({m["to"] for m in e[:6]}=={m["from"] for m in e[6:12]}==set(s["results"]),"六个接收者分别回复")
    check([m["type"] for m in e[6:12]]==["rule.pass","rule.reject","rule.reject","rule.pass","rule.reject","rule.reject"],"预筛结果")
    check([m["type"] for m in e[12:]]==["offer.propose","task.cancel","offer.accept","deal.confirm",
          "meal.picked","meal.arrived","points.settle","review.submit","review.submit"],"协议顺序")
    check([a["action"] for a in auth]==["publish","propose","accept","confirm","pickup","arrive","receive","settle","rate","rate"],"主人授权顺序")
    check([a["owner"] for a in auth]==["s01","s02","s01","s02","s02","s02","s01","s01","s01","s02"],"主人授权身份")
    check(all(x["rev"]<y["rev"] for x,y in zip(auth,auth[1:])),"操作版本单调递增")
    check(auth[0]["detail"]==s["card"],"任务卡")
    check(all(e[i]["body"]==s["terms"] for i in (12,14,15)) and
          all(auth[i]["detail"]==s["terms"] for i in (1,2,3,6)),"协商条款与交接一致")
    check(e[18]["body"]==auth[7]["detail"]=={"points":6} and s["terms"]["points"]==6,"单次授权")
    check(s["balances"]=={i:24 if i=="s01" else 36 if i=="s02" else 30 for i in participants},"积分守恒")
    check(s["reviews"]=={m["from"]:m["body"] for m in e[-2:]} and len(s["reviews"])==2,"双方互评")
    print("PASS | 24 agents | 6 peers | 21 messages | 10 owner actions | 2 ratings | 30+30 = 24+36")
    try:
        from jsonschema import Draft202012Validator, FormatChecker
    except ImportError:
        print("Optional JSON Schema check skipped: jsonschema not installed")
        return
    schema=read("message.schema.json")
    Draft202012Validator.check_schema(schema)
    validator=Draft202012Validator(schema,format_checker=FormatChecker())
    for message in e:
        validator.validate(message)
    print("PASS | JSON Schema Draft 2020-12 | 21/21")

if __name__=="__main__":
    main()
