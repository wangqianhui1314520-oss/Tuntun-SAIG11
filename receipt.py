"""Parse synthetic pasted takeout text locally. Never send a receipt to the chat model."""
import re
import unicodedata
from engine import need, Problem
from ledger import normalize_order, SOURCES
from language import parse

ORDER = re.compile(r"(?i)(?:平台订单编号|外卖订单号|订单号码?|订单编号|单号|交易号|order\s*(?:no\.?|id))[\t :#：]*(?:\n[ \t]*)?([A-Za-z0-9_\-]+(?:[ \t]+[A-Za-z0-9_\-]+)*)")
PRIVATE = re.compile(r"(?:[a-zA-Z0-9._-]+@|手机|联系电话|收件人|收货人|学号|姓名|身份证|联系电话|收货地址.{0,15}室|取餐码|房间号|收货电话|微信号|电话|密钥|sk-|[\ud800-\udfff])|(?:\d[\s\-]*){7}",re.I)
PRICE = re.compile(r"(?:(?:实付|优惠|总价|小计|单价|配送费|餐费|支付金额|合计)[:： ]*)?[¥￥]?\s*\d+(?:\.\d+)?\s*元(?:\d+角)?|(?:实付|优惠|总价|小计|单价|配送费|餐费|支付金额|合计)[:： ]*[¥￥]?\s*\d+(?:\.\d+)?|[¥￥]\s*\d+(?:\.\d+)?")


def receipt(core, params):
    uid=params.get('uid')
    raw=params.get('text')
    need(isinstance(raw,str) and 0<len(raw.strip())<=4000,'请粘贴 1–4000 字的虚构外卖信息。')
    raw=unicodedata.normalize('NFKC',raw)
    raw=''.join(('-' if unicodedata.category(ch)=='Pd' or ch=='−' else ch) for ch in raw if unicodedata.category(ch)!='Cf')
    core.check_text(raw,uid)
    for match in ORDER.finditer(raw):
        following=raw[match.end():].lstrip(' \t')
        if following and not re.match(r'[\r\n,;。|，、\u4e00-\u9fa5]',following):
            raise Problem('请核对订单号完整性，只使用字母、数字和常用分隔符。')
    matches=ORDER.findall(raw)
    manual=params.get('orderNo','')
    need(isinstance(manual,str) and len(manual)<=128,'请核对模拟外卖单号。')
    if manual:matches.append(manual)
    need(matches,'没有检测到订单号，请补充完整的模拟订单号。')
    try:
        found={normalize_order(n) for n in matches}
    except ValueError as err:
        raise Problem(str(err)) from None
    need(len(found)==1,'检测到多个不同外卖单号，请一次只导入一张。')
    number=found.pop()
    labels=[p for p in SOURCES if p in raw]
    if '京东秒送' in raw and '京东外卖' not in labels:labels.append('京东外卖')
    source=params.get('source') or (labels[0] if labels else '')
    need(source in SOURCES and all(p==source for p in labels),'外卖平台不明确，请核对来源。')
    clean=ORDER.sub(' ',raw)
    need(not PRIVATE.search(clean),'请先去掉个人信息和取餐码，只用虚构餐品及校园公共点位。')
    core.check_order(source,number,uid)
    clean=re.sub(r"(?:下单时间|付款时间|创建时间|订单时间|支付时间)[: ]*[\d/ .:\-]+"," ",clean)
    clean=PRICE.sub(" ", clean)
    lines=[s.strip() for s in clean.splitlines() if s.strip()]
    card=parse("，".join(lines))
    preferred=[s for s in lines if re.search(r"送达时间|期望送达|最晚|送到|截止|希望送达",s)]
    if preferred:card['deadline']=parse("，".join(preferred))['deadline']
    # Only explicit credits count. CNY and merchant delivery fees do not become tips.
    if not re.search('积分',clean):card['points']=None
    fields=[card['item'],card['place'] and '送到'+card['place'],card['deadline'] and card['deadline']+'前',
            card['points'] and f"跑腿费{card['points']}积分"]
    # Unknowns stay open so the owner must fill them in.
    text='，'.join(str(f) for f in fields if f) or '谁能帮我带份饭？'
    return dict(source=source,orderNo=number,card=card,text=text)
