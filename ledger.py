"""仅用于虚构校园。持久化已发布任务的结构化快照、单号摘要和脱敏拦截原因。"""
from datetime import datetime, timezone
from hashlib import pbkdf2_hmac
import json
import re
import sqlite3
import unicodedata
from uuid import uuid4


SOURCES = ("美团", "饿了么", "京东外卖", "其他外卖")


class Rejected(Exception):
    """仅携带固定文案。不得将输入原句、号码或任意请求字段写入审计。"""
    def __init__(self, kind, reason, code=400):
        super().__init__(reason)
        self.kind, self.code = kind, code


def normalize_order(raw):
    if isinstance(raw, str) and 0 < len(raw) <= 128:
        clean = unicodedata.normalize("NFKC", raw)
        clean = "".join(ch for ch in clean if unicodedata.category(ch) not in ("Cf", "Pd"))
        clean = re.sub(r"[\s_−]", "", clean)
        if (re.fullmatch("[a-zA-Z0-9]{6,40}", clean) and re.search("[0-9]", clean)
                and not re.fullmatch("(?:86)?1[3-9][0-9]{9}", clean)):
            return clean.upper()
    raise ValueError("请填写 6–40 位含数字的模拟外卖单号，不要填写手机号。")


# 分隔符、全角、零宽字符不能把一条敏感短语变成多段。普通“帮我带饭”
# “帮我取自己的外卖”不是转包；这里仅筛查明显的模拟场景，不推断真实身份。
_TRANSFER = re.compile(
    r"转包|外包(?!装)|代接|代抢单|转单|倒单|(?<!外)卖单|刷单|套单|甩单|分包|二次派单|"
    r"(?:转让|转卖|转派)(?:订单|外卖单|跑腿单)|(?:替|帮)(?:我|人|别人|骑手|他人)接(?:个|下|这)?(?:订单|单)|"
    r"(?:骑手|配送员|跑腿员).{0,16}(?:代送|替我|替他|帮我送|帮忙送|接了单|找人送)|"
    r"(?:(?:接了|接到|接的|抢了|抢到|抢的|已接).{0,10}|接|抢)单.{0,24}"
    r"(?:找人|替我|帮我|帮忙|代送|代跑|替送|替跑|转给|转出去|改派|你送|你跑|谁来送|谁来跑)|"
    r"(?:订单|这单|接单).{0,10}(?:转给|交给|转让给)(?:别人|其他人|第三方|他人)|"
    r"(?:别人|他人|骑手|平台)(?:的)?(?:外卖单|订单).{0,12}(?:代送|帮送|转给|替送)|"
    r"赚差价|赚取差价|抽成|抽佣|雇人配送"
)
_DIVERSION = re.compile(
    r"引流|拉群|加群|进群|扫码|二维码|私聊|私信|站外|私下(?:交易|支付|结算|联系)|"
    r"微信|微讯|威信|薇信|v信|加(?:个|下|一下|我|我的)?(?:v|微(?!辣)|薇|好友|qq)|"
    r"vx|wxid|wechat|qq群|qq号|qq[0-9]|联系(?:我)?qq|加联系方式|转账|支付宝|返佣|https?www|www[a-z0-9]"
)
_ORDER_MARK = re.compile(r"订单号|单号|订单编号|外卖编号|交易号|外卖订单|美团|饿了么|京东外卖|orderno|orderid")
_TRADITIONAL = str.maketrans("轉單賣搶騎幫聯絡群碼掃號費餓麼團東", "转单卖抢骑帮联络群码扫号费饿么团东")


def screen_text(text, allow_order=False):
    value = unicodedata.normalize("NFKC", text).casefold().translate(_TRADITIONAL)
    compact = "".join(ch for ch in value if ch.isalnum())
    if _TRANSFER.search(compact):
        raise Rejected("transfer", "请只发布自己用餐的需求，不接受代接、转包或外包配送。", 403)
    if _DIVERSION.search(compact) or re.search(r"https?\s*[:：]", value):
        raise Rejected("diversion", "请留在校园互助流程内，不要引流、留站外联系方式或私下交易。", 403)
    if not allow_order:
        # 先消去正常时刻，避免把“12:2510积分”合并成六位单号。
        rest = re.sub(r"(?<!\d)(?:[01]?\d|2[0-3]):[0-5]\d", "时", value)
        tokens = re.findall("[a-z0-9]{6,}", "".join(ch for ch in rest if ch.isalnum()))
        if _ORDER_MARK.search(compact) or any(re.search("[0-9]", x) for x in tokens):
            raise Rejected("order", "疑似含平台单号或联系方式。外卖请走导入入口，普通需求请移除号码。")


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Ledger:
    """连接由 Engine.lock 串行使用；跨进程冲突依靠 SQLite 唯一约束裁决。"""
    def __init__(self, path):
        self.db = sqlite3.connect(path, timeout=3, check_same_thread=False)
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value BLOB NOT NULL);
            INSERT OR IGNORE INTO settings VALUES ('salt', randomblob(32));
            CREATE TABLE IF NOT EXISTS issued (task TEXT PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS orders (
                task TEXT PRIMARY KEY, digest BLOB UNIQUE,
                requester TEXT, helper TEXT, snapshot TEXT
            );
            CREATE TABLE IF NOT EXISTS risks (entry TEXT NOT NULL);
        """)
        self.salt = self.db.execute("SELECT value FROM settings WHERE key='salt'").fetchone()[0]

    def issue(self):
        # 保留 V3 短号格式，重置、重启和并发创建的任务均不能复用已发号。
        for _ in range(8):
            task = "tt-" + uuid4().hex[:10]
            if self.db.execute("INSERT OR IGNORE INTO issued VALUES (?)", (task,)).rowcount:
                return task
        raise sqlite3.IntegrityError("task ID conflict")

    def identify(self, source, number):
        if source not in SOURCES:
            raise Rejected("order", "请选择支持的外卖来源并提供模拟订单号。")
        try:
            normalized = normalize_order(number)
        except ValueError as err:
            raise Rejected("order", str(err)) from None
        # 不把平台或主人混入摘要：换平台、换身份均不能二次发布。
        digest = pbkdf2_hmac("sha256", normalized.encode("ascii"), self.salt, 100_000)
        return digest, normalized[-4:]

    def check_unused(self, digest):
        if digest and self.db.execute("SELECT 1 FROM orders WHERE digest=?", (digest,)).fetchone():
            raise Rejected("duplicate", "该外卖单已发布过，请勿重复发单。新订单请重置后导入。", 409)

    def reserve(self, task, digest):
        # 先占号再投递；与投递应答、业务快照共用事务，异常一并回滚。
        try:
            self.db.execute("INSERT INTO orders(task,digest) VALUES (?,?)", (task, digest))
        except sqlite3.IntegrityError:
            self.check_unused(digest)
            raise Rejected("duplicate", "该任务已发布，请勿重复发单。", 409) from None

    def save(self, data):
        row = {k: data[k] for k in ("taskId", "requester", "helper", "card", "terms", "stage",
                                     "scope", "source", "orderRef", "reviews")}
        row["at"] = data["events"][0]["at"]  # 以首次发出邀请的时刻作为发布时间。
        saved = self.db.execute(
            "UPDATE orders SET requester=?, helper=?, snapshot=? WHERE task=?",
            (row["requester"], row["helper"], json.dumps(row, ensure_ascii=False), row["taskId"])
        )
        if not saved.rowcount:
            raise sqlite3.IntegrityError("missing task")

    def history(self, uid):
        where = "" if uid is None else " WHERE requester=? OR helper=?"
        params = () if uid is None else (uid, uid)
        records = self.db.execute("SELECT snapshot FROM orders" + where + " ORDER BY rowid DESC", params)
        return [json.loads(entry) for entry, in records]

    def audit(self, task, owner, action, failure):
        row = dict(taskId=task, owner=owner, action=action, kind=failure.kind,
                   reason=str(failure), at=_now())
        with self.db:
            self.db.execute("INSERT INTO risks VALUES (?)", (json.dumps(row, ensure_ascii=False),))

    def risks(self):
        return [json.loads(entry) for entry, in self.db.execute("SELECT entry FROM risks ORDER BY rowid DESC")]
