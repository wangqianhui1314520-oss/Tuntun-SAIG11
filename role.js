import {setupJourney} from './journey.js';
import {icon} from './icons.js';
import {setupAssistant} from './assistant.js';
const params=new URLSearchParams(location.search);
const embedded=window.self!==window.top;
const single=location.pathname==='/student';
const role=location.pathname==='/rider'||(single&&params.get('view')==='rider')?'rider':'customer';
const rider=role==='rider',title=rider?'接单端':'发单端';
let fixed=single?(params.get('uid')||'s01'):'',identity='s01';
let scope=params.get('scope')==='campus'?'campus':'near';
document.title=title+' · 豚豚带饭';
document.body.className=role+(embedded?' wall':'');
const $=id=>document.getElementById(id);
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(a,t,c='',args='')=>'<button type="button" class="'+c+'" data-act="'+a+'" '+args+'>'+t+'</button>';
const act=(a,t,cls='primary')=>button(a,t,cls,'data-write');
const row=(k,v)=>'<div class="line kv"><span>'+k+'</span><strong>'+v+'</strong></div>';
const options=(values,value)=>values.map(x=>'<option '+(value===x?'selected':'')+'>'+safe(x)+'</option>').join('');
const examples=['帮我带一份照烧鸡腿饭，12:25 前送到 3 号楼大堂，跑腿费 6 积分。','谁能帮我带份饭？','帮我带份热干面，不要葱，十二点半前到图书馆东门，给六个积分。'];
const meals=['照烧鸡腿饭','热干面','番茄炒蛋饭','牛肉面','黄焖鸡米饭','蛋炒饭','宫保鸡丁饭'];
const modes=['bento','noodle','tomato','beef','chicken','rice','spicy'];
const approval={publish:'核对并发单',decline:'婉拒邀请',propose:'发送提议',accept:'同意提议',confirm:'确认见面与积分',pickup:'确认取餐',arrive:'确认到达',receive:'当面收餐',settle:'转出积分',rate:'提交评价',cancel:'撤回约定'};
let C,S,P,busy=false,polling=false,online=false,choice='',stars=5,tag='',offset=0,toastID,focusMeal='',original=examples[0];
const offers=new Map();
const nm=k=>P[k]?.name||'同学';
const requester=()=>S?.requester||'s01';
const candidatesForOrder=()=>S?.near||C.near;
const available=()=>candidatesForOrder().filter(k=>S.results[k]?.ok);
const who=()=>nm(requester());
const current=()=>fixed&&P?.[fixed]?fixed:!rider?(S.stage==='start'?identity:requester()):S.helper||(available().includes(choice)?choice:available()[0])||candidatesForOrder()[0]||'s02';
function switchUser(uid,view){
 if(!P[uid])return;
 const dest=new URL('/student',location.origin);
 dest.searchParams.set('uid',uid);
 dest.searchParams.set('view',view);
 dest.searchParams.set('scope',scope);
 if(params.get('hub')==='1' && role===view)dest.searchParams.set('hub','1');
 location.assign(dest)
}
function profiles(){
 const ids=C.people.map(p=>{
  const match=available().includes(p.id),author=S.stage!=='start'&&p.id===requester();
  const note=author?'本单发单人':S.helper===p.id?'本单帮带人':match&&S.stage==='matching'?'可答复':p.building;
  return button('as','<b>'+p.name+'</b><small>'+note+'</small>','person4 '+(current()===p.id?'me4':''),'data-uid="'+p.id+'"')
 }).join('');
 modal('切换虚构同学','<p>同一个同学既能发单，也能帮带，不能接自己的订单。切换不会代替任何人确认。</p><div class="ids">'+ids+'</div>')
}
function chooseUser(id){
 if(!P[id])return;
 if(single&&hub.visible){switchUser(id,role);return}
 if(!embedded){
   const view=S.stage!=='start'?(id===requester()?'customer':'rider'):role;
   switchUser(id,view);return
 }
 if(!rider&&S.stage==='start'){identity=id;choice='';original=examples[0]}
 else if(rider&&S.stage==='matching'&&available().includes(id)){choice=id}
 else return tell('发单前可换发单人；邀请发出后可切换符合条件的接单人。');
 closeDialog();render()
}
const canDraft=()=>!!S&&online&&!busy&&!rider&&(hub.visible||S.stage==='start');
const hub=setupJourney({
 getUser:current,config:()=>C,main:()=>S,rider,single,embedded,modal,tell,closeDialog,imageFor,
 ask:(mode,question)=>openAssistant(mode,question),profile:profiles,guide,history:showHistory
});
const openAssistant=setupAssistant({
 ride:rider?hub:null,
 getUser:()=>current(),getConfig:()=>C,canDraft,
 importDraft:async fields=>{
  if(!canDraft())throw Error('请切到空闲的发单页面，再导入草稿。');
  if(hub.visible){
    if(fields.orderNo)throw Error('模拟外卖只在普通发单中导入，以便跨平台查重。');
    return hub.fill(fields.text)
  }
  return submit('parse',{scope,...fields},true)
 }
});
function shortcuts(){
 return '<div class="tools4">'+[['chat','spark','AI 助手'],['voice','mic','语音聊'],['templates','book','场景模板'],['import','receipt','外卖导入'],['history','timer','历史订单']].map(([mode,ic,text])=>button('assist','<i>'+icon(ic,20)+'</i>'+text,'go4','data-mode="'+mode+'"')).join('')+'</div>'
}
function modesBar(){
 return '<div class="switch4"><div class="tog4">'+button('mode','我要发单',rider?'':'on','data-val="customer"')+button('mode','顺路接单',rider?'on':'','data-val="rider"')+'</div>'+
 button('assist',icon('spark',15)+'豚豚助手','helper4','data-mode="chat"')+'</div>'
}
function outsideTask(){
 const own=current()===requester();
 const why=own?'本单由你发起，不能自己接。':S.results[current()]?.reason||'目前没有给你的有效邀请。';
 return banner('当前同学 · '+nm(current()),own?'这是你发的单':'有人正在互助',!rider?'本轮已有其他同学发单。':S.helper&&S.helper!==current()&&!own?'本单已经有人帮带了。':safe(why),true)+
 '<section class="card"><h2>同一轮只演示一单</h2><p>可以换到本单对应的身份继续。新一轮需由发单人重置。</p>'+
 button('as','查看'+who()+'的发单端','primary','data-uid="'+requester()+'"')+
 (S.helper||available()[0]?button('as','切换至'+nm(S.helper||available()[0])+'接单','primary','data-uid="'+(S.helper||available()[0])+'"'):'')+'</section>'
}
function allowed(){
 if(!fixed||S.stage==='start')return true;
 if(!rider)return current()===requester();
 if(current()===requester())return false;
 return S.stage==='draft'||(S.helper?current()===S.helper:available().includes(current()))
}
function tell(message){
  clearTimeout(toastID);$('toast').textContent=message;$('toast').hidden=false;
  toastID=setTimeout(()=>$('toast').hidden=true,3600)
}
function modal(name,content){
  $('dtitle').textContent=name;$('dbody').innerHTML=content;
  $('dialog').showModal()
}
function closeDialog(){$('dialog').close()}
function banner(label,headline,copy,small=false){
 return '<section class="hero'+(small?' slim':'')+'"><div class="art"></div><div class="porpoise"></div><div class="heroText"><span class="label">'+icon(rider?'route':'spark',15)+label+'</span><h1>'+headline+'</h1><p>'+copy+'</p></div></section>'
}
function imageFor(name){
 const n=meals.indexOf(name.split(' × ')[0]);
 return n<0?'<i class="fallback">'+icon('bowl',25)+'</i>':'<span class="pic"><i class="meal '+modes[n]+'"></i></span>'
}
function lunch(){
 const selected=Array.from({length:3},(_,i)=>meals[(i+offset)%meals.length]);
 return '<div class="line"><h2>午餐推荐</h2>'+button('swap',icon('reset',14)+'换一批','quiet')+'</div><div class="grid">'+
 selected.map(d=>button('food',imageFor(d)+'<b>'+d+'</b>',focusMeal===d?'chosen':'','data-name="'+d+'" aria-pressed="'+(focusMeal===d)+'"')).join('')+'</div>'
}
function home(){
 return banner(nm(current())+'的豚豚','今天想吃点什么？','说一句，我帮你找顺路的同学。')+
 shortcuts()+'<section class="card compose"><div class="line"><label for="say" class="sectionTitle">'+icon('bowl',20)+'一句话发单</label><select aria-label="匹配范围" id="scope"><option value="near">附近 600 m</option><option value="campus" '+(scope==='campus'?'selected':'')+'>全校顺路</option></select></div><textarea id="say" rows="3" maxlength="200" placeholder="餐品、地点、最晚时间、虚拟积分">'+safe(original)+'</textarea>'+
 '<div class="choices">'+['鸡腿饭','只说带饭','图书馆'].map((s,i)=>button('example',s,'chip','data-n="'+i+'"')).join('')+'</div>'+
 act('parse','生成任务卡 '+icon('arrow'))+'</section><section class="card" id="meals">'+lunch()+'</section>'+
 '<div class="note">'+icon('shield',15)+'选餐只改草稿，确认前不会联系同学。</div>'
}
function mapRoute(p){
 // Illustrative route only. Positions do not encode real campus coordinates.
 return '<div class="map" aria-label="虚构校园路线：二食堂到'+p.building+'"><svg viewBox="0 0 336 116" preserveAspectRatio="none" aria-hidden="true">'+
 '<rect width="336" height="116" fill="#e7f1e7"/><path fill="#c8e7d7" d="M0 34 80 4l9 38-89 23zm226 57 110-39v70H231zM173 0h53l-30 35-34-8Z"/>'+
 '<path stroke="#fff" stroke-width="10" fill="none" d="M-3 24 83 0m32-7 30 129m38 0 38-55-17-75m-5 58 146-32M0 87l226-36 116 41M49-8l29 132M273-5l-11 45 27 88"/>'+
 '<path stroke="#d9dfd4" stroke-width="13" fill="none" d="m7 54 39-9m41-13 23-6m-9 79 23-3m27-64 37-7m52 61 18 6m52-44 22 7m-164 38 25-7"/>'+
 '<path stroke="#c6e6f4" fill="none" stroke-width="14" d="M289-3 Q322 20 348 6"/>'+
 '<g fill="#9fceae">'+[[15,12],[29,16],[260,89],[296,102],[311,78],[173,10],[162,15],[235,23],[34,108],[217,105],[105,51]].map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="5"/>').join('')+'</g>'+
 '<path stroke="#008d70" stroke-linecap="round" stroke-width="4" stroke-dasharray="5 7" fill="none" d="M69 76 153 62Q188 56 214 74T267 39"/><circle cx="69" cy="76" r="7" fill="#008d70" stroke="white" stroke-width="3"/><circle cx="267" cy="39" r="7" fill="#ff8b18" stroke="white" stroke-width="3"/></svg>'+
 '<b class="from">二食堂</b><b class="to">'+p.building+'</b></div>'
}
function preset(p){
 return '<section class="card"><div class="line"><h2>我的接单规则</h2>'+button('rules','查看规则 '+icon('right',14),'quiet')+'</div>'+
 '<div class="limits"><div><strong>'+p.free+'</strong>空闲时间</div><div><strong>'+p.minPoints+' 分</strong>最低跑腿费</div><div><strong>'+p.capacity+' 份</strong>最多可带</div></div></section>'
}
function idle(){
 const p=P[current()];
 return banner('顺路帮带','正在等顺路单','有符合你规则的邀请，我会提醒你。')+hub.launch()+
 '<section class="card"><div class="line"><h2>今天的路线</h2><span class="light">'+icon('pin',14)+'距二食堂 '+p.distance+' m</span></div>'+mapRoute(p)+
 '<div class="travel"><i></i>二食堂<span></span>'+icon('arrow',18)+p.building+'</div></section>'+preset(p)+
 '<div class="note">'+icon('shield',15)+'只接收通过筛选的邀请，由你本人决定。</div>'
}
function draft(){
 const {item,place,points,deadline}=S.card;
 const parts=item.match(/^(.+) × (\d+)(.*)$/);
 const missing=[!item&&'餐品',!place&&'地点',!deadline&&'时间',!points&&'积分'].filter(Boolean);
 return banner(S.source?safe(S.source)+' · 尾号 '+safe(S.orderRef):'任务卡 · 未发送',missing.length?'再补充一点信息':'核对一下任务卡','核对后将询问'+(S.scope==='campus'?'全校':'附近')+' '+candidatesForOrder().length+' 位同学。',true)+
 '<section class="card form">'+(S.source?'<div class="external">模拟外卖 · '+safe(S.source)+' · 尾号 '+safe(S.orderRef)+'，已绑定单号</div>':'')+(missing.length?'<div class="patch">还差'+missing.join('、')+'<div class="line"><input id="more" maxlength="200" aria-label="补充一句" placeholder="例：热干面，三号楼，12:25，6 积分">'+act('supplement','补充','small')+'</div></div>':'')+
 '<div class="fields"><label>餐品<span id="taste">'+safe(parts?.[3])+'</span><select id="dish"><option value="">请选择虚拟餐品</option>'+options(C.menu,parts?.[1])+'</select></label><label class="short">份数<input id="qty" min="1" max="99" type="number" value="'+(parts?.[2]||1)+'"></label></div>'+
 '<label>见面地点<select id="place"><option value="">请选择公共交接点</option>'+options(C.places,place)+'</select></label>'+
 '<div class="fields"><label>最晚送达<input type="time" id="due" value="'+deadline+'"></label><label>跑腿费上限 · 积分<input type="number" min="1" max="30" id="fee" placeholder="1–30" value="'+(points??'')+'"></label></div>'+
 '<div class="muted">只使用虚拟积分，发单不扣分。</div><div class="actions">'+act('rewrite','重说','secondary')+act('publish','确认并发单 '+icon('send',17))+'</div></section>'
}
function formCard(){
 const name=$('dish').value,amt=+$('qty').value,orig=S.card.item.match(/^(.+) × (\d+)(.*)$/);
 const item=amt>=1&&amt<=99&&Number.isInteger(amt)&&name?name+' × '+amt+(orig?.[1]===name?orig[3]:''):'';
 return {item,place:$('place').value,deadline:$('due').value,points:+$('fee').value}
}
function order(){
 const c=S.card,t=S.terms,has=!!t.eta;
 return '<div class="food">'+imageFor(c.item)+'<div><strong>'+safe(c.item)+'</strong><small>'+(S.source?safe(S.source)+' · 模拟取餐 · 尾号 '+safe(S.orderRef):'二食堂 · '+(S.scope==='campus'?'11:50':'12:00')+' 出餐')+'</small></div></div>'+
 row('见面地点',c.place)+row(has?'约定时间':'最晚送达',has?t.eta+' <em>（'+c.deadline+' 前）</em>':c.deadline+' 前')+row(has?'约定跑腿费':'跑腿费上限',(t.points??c.points)+' 虚拟积分')
}
function candidates(){
 return '<section class="card"><div class="line"><h2>匹配结果</h2><small>'+available().length+' 位可询问 / '+candidatesForOrder().length+' 位</small></div>'+
 candidatesForOrder().map(k=>'<div class="line result"><strong>'+nm(k)+'</strong><span>'+safe(S.results[k].reason)+'</span></div>').join('')+'</section>'
}
function matching(){
 if(!rider)return banner('已发单','等同学答复','有 '+available().length+' 位同学顺路，还得等本人点头。',true)+
 '<section class="card">'+order()+'<div class="wait">'+icon('timer')+'等待接单端发来提议</div></section>'+candidates()+cancelBtn();
 const k=current(),p=P[k],res=S.results[k],c=S.card,v=offers.get(k)||{eta:res.eta,points:c.points};
 const late=[c.deadline,p.free.slice(-5)].sort()[0];
 return banner('规则通过 · 等你决定',who()+'想请你带份饭','去'+c.place+'顺路，愿意帮个忙吗？',true)+
 '<section class="card form"><div class="choices who"><span>当前主人</span>'+(fixed?[current()]:available()).map(x=>button('pick',nm(x),'chip '+(x===k?'chosen':''),'data-id="'+x+'"')).join('')+button('rules',icon('help',16),'quiet','aria-label="接单规则"')+'</div>'+
 order()+'<div class="fields"><label>提议交接时间<input id="eta" type="time" min="'+res.eta+'" max="'+late+'" value="'+safe(v.eta)+'"></label><label>提议积分<input id="ask" type="number" min="'+p.minPoints+'" max="'+c.points+'" value="'+safe(v.points)+'"></label></div>'+
 '<small>可约 '+res.eta+'–'+late+' · 跑腿费 '+p.minPoints+'–'+c.points+' 积分</small><div class="actions">'+act('decline','婉拒','secondary')+act('propose',p.name+'愿意，发送提议')+'</div></section>'
}
function cancelBtn(){return '<div class="center">'+act('cancel','撤回本单','quiet')+'</div>'}
function rating(){
 const owner=current(),target=rider?who():nm(S.helper);
 if(S.reviews[owner])return '<div class="wait">'+icon('done')+'评价已提交，等'+target+'评价</div>';
 return '<h2 class="subtitle">给'+target+'的评价</h2><div class="rating">'+[1,2,3,4,5].map(n=>button('star','★',stars>=n?'lit':'','data-n="'+n+'" aria-label="'+n+'星" aria-pressed="'+(stars>=n)+'"')).join('')+
 '<select id="tag" aria-label="评价内容">'+options(C.tags,tag||(rider?C.tags[1]:C.tags[0]))+'</select></div>'+act('rate','提交我的评价')
}
function detail(){
 const st=S.stage,H=nm(S.helper),t=S.terms,x=t.points;
 if(['empty','cancelled'].includes(st)){
  const stopped=st==='cancelled';
  return banner('本轮已结束',stopped?'这单已撤回':'暂无人接单',rider?'本轮无需帮带，积分没有变化。':'原任务可以再改，不会自动加价。',true)+
  (rider?preset(P[current()]):'<section class="card">'+(S.card.item&&S.card.place&&S.card.deadline&&S.card.points?order():'')+(S.source&&S.events.length?act('reset','重置后导入新单'):act('retry','重新填写任务'))+'</section>'+(!stopped?candidates():''))
 }
 const text={
  offered:rider?['已发送提议','等小满确认','小满同意后，你还要再核对一次。','','等待发单端同意']:['收到新提议',H+'愿意帮忙','时间和积分合适吗？同意后等对方复核。','accept','同意这份约定'],
  accepted:rider?['对方已同意','最后核对一次','请核对积分、时间和见面地点。','confirm','确认见面与积分']:['已同意提议','等'+H+'复核','对方最后确认后，才算约好。','','等待接单端确认'],
  agreed:rider?['双方已确认','可以去取餐了','请核对餐品，取到后再告诉小满。','pickup','已取到餐']:['双方已确认','已经约好了',H+'取到餐后，我会告诉你。','','等待接单端取餐'],
  picked:rider?['取餐完成','正在送往交接点','到达'+t.place+'后，请告诉小满。','arrive','已到达见面地点']:['已取餐',H+'在路上','请留意约定的时间和见面地点。','','等待接单端抵达'],
  arrived:rider?['已通知对方','等待当面交接','请把餐品当面交给小满。','','等待发单端确认收餐']:['到达交接点',H+'到了','当面见到对方、收到餐再确认，不会扣分。','receive','我已见面并收到餐'],
  received:rider?['已当面交接','小满收到餐了','还未收到积分，请等小满本人确认。','','等待发单端授权转分']:['已确认收餐','单独确认转积分','请核对收取人，点击后才会转分。','settle','确认转给'+H+' '+x+' 积分'],
  settled:['积分已到账',rider?'收到 '+x+' 积分':'已转出 '+x+' 积分','趁还记得，给对方留个评价吧！'],
  done:['双方互评完成','这单完成啦！',rider?'谢谢你帮小满捎了这顿午饭。':'午饭到了，趁热吃吧！']
 }[st];
 const [label,h,copy,a,cta]=text.map(v=>v.replaceAll('小满',who()));
 let extra='';
 if(st==='received')extra='<div class="preview">'+icon('coin')+(rider?'预计到账后：30 → '+(30+x):'转出后余额：30 → '+(30-x))+' 积分</div>';
 if(a)extra+=act(a,cta);
 else if(cta)extra+='<div class="wait">'+icon('timer',16)+cta+'</div>';
 if(st==='settled')extra+=rating();
 if(st==='done')extra+=Object.entries(S.reviews).map(([k,r])=>'<div class="line review"><span>'+nm(k)+' 的评价</span><strong>'+'★'.repeat(r.stars)+'</strong>'+r.tag+'</div>').join('')+(!rider?act('reset','再演示一单'):'');
 return banner(label,h,copy,true)+'<section class="card">'+order()+extra+'</section>'+
 (['offered','accepted','agreed'].includes(st)?cancelBtn():'')
}
let coach=!embedded;
try{if(localStorage.getItem('tuntun.intro.'+role))coach=false}catch{}
function introduction(){
  const panel=$('intro');
  panel.hidden=!(coach&&S.stage==='start');
  if(!panel.hidden)panel.innerHTML='<div><b>第一次使用？</b> '+(rider?'先看规则，有邀请再接单。':'先用示例生成任务卡。')+'</div>'+button('guide','看教程')+button('hide','×','','aria-label="跳过新手引导"');
}
function render(){
 const st=S.stage,me=nm(current());introduction();
 document.body.dataset.uid=current();document.body.dataset.stage=st;document.body.dataset.taskId=S.taskId;document.body.dataset.rev=S.rev;
 $('head').innerHTML='<div class="identity"><i>'+icon(rider?'route':'bowl',21)+'</i><h2>'+title+'</h2>'+button('profile',me+icon('right',12),'profile4','aria-label="切换同学：'+me+'"')+'</div><b class="balance">'+icon('coin',16)+S.balances[current()]+' 虚拟积分</b>';
 $('modes').innerHTML=embedded||single?'':modesBar();
 $('content').innerHTML=!allowed()?outsideTask():rider&&['start','draft'].includes(st)?idle():st==='start'?home():st==='draft'?draft():st==='matching'?matching():detail();
 $('foot').innerHTML='<div>'+button('assist',icon('spark',15)+'助手','quiet','data-mode="chat"')+button('guide',icon('book',15)+'教程','quiet')+button('audit',icon('receipt',15)+'确认记录','quiet')+
 (!rider&&!embedded&&current()===requester()?act('reset',icon('reset',15)+'重置','quiet'):'')+'</div><small>虚构校园 · '+(rider&&st==='draft'?'等待发单':safe(S.taskId))+'</small>';
 hub.mount();
 window.scrollTo(0,0)
}
function guide(){
 const lines=rider?['多单模式：先设起终点、能带几份和返程时间，再选天气。最顺路、最快送达、积分优先可以对比，也可点选必带订单。','点击骑士助手或语音问路，AI 只做建议。发送方案后，每位发单人分别确认，骑士复核才出发。按站核对、交接；若下雨可重算并单独发送提醒。','在独立学生端点「我要发单」即可切回发单；点姓名可切换虚构同学，不可自接。','只会收到符合主人预设规则的邀请。多个候选可切换，由当前主人本人提出积分和时间，或婉拒。','发单端同意后，再核对地点、时间与虚拟积分。','按实际进度分别确认取餐、到达，再等小满确认收餐、授权转分。','最后给小满评价。']:['点「多单互助」可向顺路池发布虚拟菜单需求；从里面查看自己的交接进度，确认见面、收餐和转分。','独立学生端可随时切换发单、接单；点姓名可换虚构同学。','可以语音提问、选场景模板，或粘贴模拟外卖文字。导入只会生成可编辑的草稿，重复的外卖单号会被拦截。','说清想吃什么、送到哪里、最晚几点和愿意给多少虚拟积分。','核对任务卡再发单。其他豚豚会分别检查自己主人的规则。','收到提议后确认见面地点、时间、积分。等对方复核后才生效。','当面收餐再确认，另一步授权转积分，最后给对方评价。'];
 modal(title+' · 新手教程','<ol>'+lines.map(l=>'<li>'+l.replaceAll('小满',who())+'</li>').join('')+'</ol>'+button('close','知道了','primary'))
}
function showRules(){
 const p=P[current()];
 modal(p.name+' · 主人预设',row('性格',p.trait)+row('楼栋',p.building)+row('可接时段',p.free)+row('最多可带',p.capacity+' 份')+row('最低跑腿费',p.minPoints+' 积分')+row('可送到',p.places.join('、'))+
 '<p>豚豚先按你的规则筛选，只有你可以决定是否接下邀请。新一单会切换到符合条件的虚拟同学。</p>')
}
function showHistory(){
 modal('本单确认记录',S.approvals.length?S.approvals.map((m,i)=>row((i+1)+' · '+nm(m.owner),approval[m.action])).join(''):'<p>还没有任何确认，豚豚不会替主人作决定。</p>')
}
function check(a){
 const [heading,copy]={
   reset:['重置演示','三端将开始新一轮，虚拟积分恢复初始值。历史摘要与单号查重保留；完整消息请先在企业端导出。'],
   cancel:['撤回本单','通知对方本单作废。不安排见面，也不转积分。'],
   retry:['重新填写任务','沿用原任务卡，开始新一单。旧记录将清空，确认前不会重新发送。']
 }[a];
 modal(heading,'<p>'+copy+'</p><div class="actions">'+button('close','返回','secondary')+act('approve','确定'+heading)+'</div>');
 const before=S;
 document.querySelector('[data-act="approve"]').onclick=()=>{closeDialog();if(S===before)submit(a);else tell('状态已变化，请重新核对。')}
}
function connection(ok){
 online=!!ok;$('offline').hidden=online;
 document.querySelectorAll('[data-write]').forEach(el=>el.disabled=!online||busy)
}
function adopt(next){
 if(S?.taskId!==next.taskId){
   if(S&&$('aiDialog')?.open)$('aiDialog').close();
   choice='';offers.clear();offset=0;focusMeal='';stars=5;tag='';original=examples[0]
 }
 S=next;if($('dialog').open)closeDialog();render()
}
async function get(url,body){
 const res=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(8000),...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const data=await res.json();
 if(!res.ok){const err=new Error(data.error||'操作未完成');err.status=res.status;throw err}
 return data
}
async function sync(){
 if(polling||busy)return;
 polling=true;
 try{
   if(!C){C=await get('/api/config');P=Object.fromEntries(C.people.map(p=>[p.id,p]))}
   const old=S;
   const next=await get('/api/state'+(S?'?taskId='+S.taskId+'&rev='+S.rev:''));
   if(old!==S||busy)return;
   if(next.stage)adopt(next);
   connection(next.online)
 }catch(e){if(!busy)connection(false)}
 finally{polling=false}
}
async function submit(action,rest={},bubble=false){
 if(busy||!online||!S)return;
 const before=S.card,values=action==='supplement'?Object.fromEntries(['dish','qty','place','due','fee'].map(k=>[k,$(k).value])):null;
 busy=true;connection(true);
 try{
   const path='/api/'+role+'/act',cmd={action,owner:current(),taskId:S.taskId,rev:S.rev,...rest};
   let next;
   try{next=await get(path,cmd)}
   catch(err){
     // 同时互评：只在另一人刚提交了唯一一条评价时，保留本人刚点击的内容补交一次。
     // 不重试超时、积分、见面、抢单、重置或任何其他操作。
     if(err.status!==409||action!=='rate'||S.stage!=='settled'||Object.keys(S.reviews).length)throw err;
     const live=await get('/api/state');
     const other=cmd.owner===S.requester?S.helper:S.requester;
     if(live.taskId!==cmd.taskId||live.rev!==cmd.rev+1||live.stage!=='settled'||
       live.helper!==S.helper||live.requester!==S.requester||!live.reviews[other]||
       live.reviews[cmd.owner]||Object.keys(live.reviews).length!==1)throw err;
     next=await get(path,{...cmd,rev:live.rev});
   }
   adopt(next);
   if(values&&S.stage==='draft'){
     for(const [k,id] of [['item','dish'],['item','qty'],['deadline','due'],['points','fee'],['place','place']])
       if(before[k]===S.card[k])$(id).value=values[id]
     adjustTaste()
   }
   if(embedded)parent.postMessage('tuntun:changed',location.origin);return true
 }catch(e){
   if(!e.status)connection(false);if(bubble)throw Error(e.status?e.message:'连接中断，请先核实订单。');
   tell(e.status?e.message:'连接中断，请恢复后核实操作结果。不会自动提交。')
 }finally{busy=false;connection(online)}
}
function adjustTaste(){
 const name=S.card.item.match(/^(.+) × (\d+)(.*)$/);
 if($('taste'))$('taste').textContent=name?.[1]===$('dish').value?name[3]:''
}
function run(a,el){
 if(a==='close'){closeDialog();return}
 if(!S||busy)return;
 const data=el.dataset;
 if(a==='assist'){openAssistant(data.mode);return}
 if(a==='mode'){if(data.val!==role)switchUser(current(),data.val);return}
 if(a==='profile'){profiles();return}
 if(a==='as'){chooseUser(data.uid);return}
 if(a==='hide'||a==='guide'||a==='parse'){
   coach=false;$('intro').hidden=true;
   try{localStorage.setItem('tuntun.intro.'+role,'seen')}catch{}
   if(a==='guide')guide()
 }
 if(a==='rules')showRules();
 if(a==='audit')showHistory();
 if(a==='example'){
   $('say').value=examples[data.n];focusMeal='';$('meals').innerHTML=lunch();$('say').focus()
 }
 if(a==='swap'){offset=(offset+3)%meals.length;$('meals').innerHTML=lunch()}
 if(a==='food'){
   const s=$('say'),was=s.value.trim(),d=data.name;
   const old=C.menu.slice().sort((a,b)=>b.length-a.length).find(v=>was.includes(v));
   const next=!was||was===examples[1]?'帮我带一份'+d+'。':old?was.replace(old,d):d+'，'+was;
   if(next.length>200)return tell('请先精简至 200 字以内。');
   s.value=next;focusMeal=d;$('meals').innerHTML=lunch();s.focus()
 }
 if(a==='parse'){original=$('say').value;submit('parse',{text:original,scope})}
 if(a==='supplement')submit(a,{text:$('more').value});
 if(a==='rewrite'){
   const prev=original;
   submit('reset').then(()=>{if($('say'))$('say').value=prev})
 }
 if(a==='publish'){
   const card=formCard();
   if(!card.item||!card.place||!card.deadline||!card.points)return tell('请补全任务卡，份数为 1–99 的整数。');
   submit(a,{card})
 }
 if(a==='pick'){
   offers.set(current(),{eta:$('eta').value,points:$('ask').value});
   choice=data.id;render();connection(online)
 }
 if(a==='propose')submit(a,{points:Number($('ask').value),eta:$('eta').value});
 if(['decline','accept','confirm','pickup','arrive','receive','settle'].includes(a))submit(a);
 if(a==='star'){
   stars=Number(data.n);
   document.querySelectorAll('[data-act="star"]').forEach((star,i)=>{star.classList.toggle('lit',i<stars);star.setAttribute('aria-pressed',String(i<stars))})
 }
 if(a==='rate')submit(a,{stars,tag:$('tag').value});
 if(['reset','cancel','retry'].includes(a))check(a)
}
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-act]');if(!el||el.disabled||(e.detail>1&&el.hasAttribute('data-write')))return;
 run(el.dataset.act,el)
});
document.addEventListener('input',e=>{
 if(e.target.id==='say'&&focusMeal){focusMeal='';$('meals').innerHTML=lunch()}
 if(e.target.id==='scope')scope=e.target.value;
 if(e.target.id==='tag')tag=e.target.value;
 if(e.target.id==='dish')adjustTaste()
});
document.addEventListener('keydown',e=>{
 if(e.repeat||e.isComposing||e.key!=='Enter'||$('dialog').open)return;
 if(e.target.id==='more')submit('supplement',{text:e.target.value});
 if(e.target.id==='say'&&e.ctrlKey)run('parse',e.target)
});
window.addEventListener('online',sync);
window.addEventListener('focus',sync);
window.addEventListener('message',e=>{if(e.origin===location.origin&&e.data==='tuntun:refresh')sync()});
sync();setInterval(sync,500);
