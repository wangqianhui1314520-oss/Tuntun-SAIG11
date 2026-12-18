import {icon,mount} from './icons.js';
import {tourDraw,tourAction,advanceGuide} from './tutorial.js';
'use strict';
const $=id=>document.getElementById(id);
const el=(sel)=>document.querySelector(sel);
const safe=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const avatar=(n=0)=>'<i class="porpoise p'+n+'" aria-hidden="true"></i>';
const badge=(v,cls='')=>'<span class="tag '+cls+'">'+v+'</span>';
const btn=(a,label,cls='primary')=>'<button type="button" data-do="'+a+'" class="'+cls+'">'+label+'</button>';
const sample='帮我带一份照烧鸡腿饭，12:25 前送到 3 号楼大堂，跑腿费 6 积分。';
const foods=[
 {name:'照烧鸡腿饭',desc:'照烧鸡腿 · 溏心蛋',type:'饭类',img:'bento',tag:'招牌'},
 {name:'热干面',desc:'醇香芝麻酱 · 萝卜丁',type:'面食',img:'noodle',tag:'武汉风味'},
 {name:'番茄炒蛋饭',desc:'新鲜番茄 · 滑嫩鸡蛋',type:'饭类',img:'tomato'},
 {name:'牛肉面',desc:'大片牛肉 · 鲜香汤底',type:'面食',img:'beef'},
 {name:'黄焖鸡米饭',desc:'黄焖鸡块 · 软糯土豆',type:'饭类',img:'chicken'},
 {name:'蛋炒饭',desc:'鸡蛋 · 青豆 · 胡萝卜',type:'饭类',img:'rice'},
 {name:'宫保鸡丁',desc:'鸡丁 · 花生 · 干辣椒',type:'饭类',img:'spicy'}];
let filter='全部',offset=0,selected='';
const available=()=>foods.filter(f=>filter==='全部'||filter===f.type);
function menuList(){
 const list=available(), items=[...list.slice(offset),...list.slice(0,offset)].slice(0,4);
 return '<div class="row menuhead"><h2>午餐推荐</h2><div class="filters" aria-label="筛选餐品">'+['全部','饭类','面食'].map(f=>'<button data-do="filter:'+f+'" aria-pressed="'+(f===filter)+'">'+f+'</button>').join('')+'</div>'+(list.length>4?btn('rotate',icon('reset',15)+'换一批','swap'):'')+'</div><div class="tiles">'+items.map(f=>'<button class="dish" aria-label="选择'+f.name+'" aria-pressed="'+(f.name===selected)+'" data-do="dishpick:'+f.name+'"><div class="pic"><span class="photo '+f.img+'"></span>'+(f.tag?'<em>'+f.tag+'</em>':'')+'</div><div class="dishdesc"><b>'+f.name+'</b><small>'+f.desc+'</small><span class="add">'+icon(f.name===selected?'done':'plus',19)+'</span></div></button>').join('')+'</div><div class="caution">'+icon('shield',15)+' 仅填入餐品，发单前可修改。餐品与地点均为虚构。</div>'
}
function picture(item){
 const name=(item||'').split(' × ')[0], f=foods.find(f=>f.name===name);
 return f?'<span class="thumb"><span class="photo '+f.img+'" role="img" aria-label="'+safe(f.name)+'示意图"></span></span>':avatar(1)
}
function hero(){
 return `<section class="lunchHero">
 <div class="cuisine"><div class="tiny"><span>${icon('spark',17)} AI 带饭助手</span> 小满，中午好！</div>
 <h1>今天想吃点什么？</h1>
 <div class="composer">${icon('bowl',25)}
 <textarea id="say" spellcheck="false" maxlength="200" rows="1" aria-label="一句话说明带饭需求" placeholder="想吃什么？几点前送到哪里？愿意给多少积分？">${safe(phrases[0])}</textarea>
 <button data-do="parse">生成任务卡 ${icon('arrow',19)}</button></div>
 <div class="examples"><b>试一试</b>${btn('example:0','鸡腿饭到宿舍','chip')}${btn('example:1','只说一句带份饭','chip')}${btn('example:2','图书馆热干面','chip')}</div></div>
 <div class="skyArt" aria-hidden="true">
 <svg viewBox="0 0 520 250" preserveAspectRatio="xMidYMax slice">
 <circle cx="305" cy="195" r="195" fill="#fff2a0" opacity=".55"/>
 <g fill="#fff9cb"><path d="M26 86q3-16 24-16 12-32 39-17 11 4 15 19 17-2 21 14Z"/><path d="M382 72q4-11 19-10 12-24 30-12 6 2 11 11 15-3 19 11Z"/></g>
 <path d="M70 173q-52-73 53-60 63 10 88-40 31-67 94-39 44 20 88 4" stroke="#9c6908" opacity=".58" stroke-width="2.8" stroke-dasharray="5 8" stroke-linecap="round" fill="none"/>
 <path d="M381 27c0-24 34-24 34 0q0 10-17 25-17-15-17-25" fill="#ff7533"/><circle cx="398" cy="26" r="7" fill="#fff6c6"/>
 <g fill="#efae17" opacity=".44"><path d="M0 212h25v-70h43v30h25v-49h45v96h283v-95h42v40h17v-64h28v56h30v98H0Z"/><path d="M460 104h55l-29-16zM441 126l-5-26-6 26z"/></g>
 <path d="M0 222q86-51 197-17t168-1q89-22 155 13v45H0" fill="#ffe575"/>
 <path d="M-10 244q65-42 147-13t207 1q100-35 180-5" stroke="#fff6c3" stroke-width="16" fill="none"/>
 <g stroke="#603c08" stroke-width="4" fill="none" stroke-linecap="round"><path d="M296 68l5-13m7 18 13-9M101 46l-5-11m-5 18-10-4"/></g></svg>
 ${avatar(0)}${avatar(1)}</div></section>`;
}
function landing(){
 const how=[['bowl','说出需求','核对任务卡'],['friends','匹配同学','先筛选，再询问'],['shield','双方确认','时间、地点、积分'],['coin','收餐互评','单独授权转分']];
 return '<section class="mid homefeed"><section class="card menu" id="menuBox">'+menuList()+'</section><section class="card journey"><div class="row"><h3>带饭怎么约？</h3>'+btn('tutorial','查看教程 '+icon('right',14),'textact')+'</div><div class="how">'+how.map((step,i)=>'<div><span>'+icon(step[0],21)+'</span><div><b>'+step[1]+'</b><small>'+step[2]+'</small></div></div>').join('')+'</div></section></section>'
}
function chooseDish(name){
 const input=$('say'),prev=input.value.trim();
 const old=C.menu.slice().sort((a,b)=>b.length-a.length).find(n=>prev.includes(n));
 if(!prev||prev===phrases[1])input.value='请帮我带一份'+name+'。';
 else if(old)input.value=prev.replace(old,name);
 else if(prev.length+name.length+1>200)return notice('输入已接近 200 字，请先精简需求。');else input.value=name+'，'+prev;
 selected=name;$('menuBox').innerHTML=menuList();
 input.focus({preventScroll:true});
 if(input.getBoundingClientRect().top<10)input.scrollIntoView({block:'center'});
}

const phrases=[sample,'谁能帮我带份饭？','帮我带份热干面，不要葱，十二点半前到图书馆东门，给六个积分。'];
const gates={publish:'确认积分上限和交接点，发出任务',propose:'愿意帮忙，提出交接方案',accept:'同意积分、时间和地点',confirm:'复核条款，确认见面交接',pickup:'确认已取餐',arrive:'确认到达约定位置',receive:'当面核对，确认收到餐',settle:'授权转出虚拟积分',rate:'提交评价',decline:'婉拒本次邀请',cancel:'撤回委托'};
const typeText={'task.invite':'发送任务','rule.pass':'规则通过，待问主人','rule.reject':'预设规则不符','offer.propose':'帮带主人发出提议','offer.accept':'发单主人同意','deal.confirm':'帮带主人确认约定','offer.decline':'主人婉拒','task.cancel':'关闭邀请','meal.picked':'已取餐','meal.arrived':'已到达','points.settle':'积分已转','review.submit':'主人评价'};
let C,S,P,choice='',busy=false,news='',timerId,remaining=300,deadline=0,starA=5,starB=5;
const nm=id=>P[id]?.name||'同学';
const ids=()=>C.near.filter(k=>S.results[k]?.ok);
const idNow=()=>S.helper||(ids().includes(choice)?choice:ids()[0]);
const idx=()=>({start:0,draft:0,matching:1,empty:1,offered:2,accepted:2,agreed:3,picked:3,arrived:3,received:4,settled:5,done:6,cancelled:0})[S.stage];
const phase=()=>({start:'一句话发起',draft:'核对任务卡',matching:'等主人答复',empty:'暂无人顺路',offered:'等待小满确认',accepted:'等待对方复核',agreed:'双方已约好',picked:'带饭路上',arrived:'等待交接',received:'积分待确认',settled:'邀请双方互评',done:'本单已完成',cancelled:'已撤回'})[S.stage];
const opts=(arr,val)=>arr.map(x=>'<option '+(x===val?'selected':'')+'>'+safe(x)+'</option>').join('');
function top(title,t,clr=''){return '<div class="topline"><h2>'+title+'</h2>'+badge(t,clr)+'</div>'}
function pair(k,v){return '<div class="pair"><span>'+k+'</span><b>'+v+'</b></div>'}
function actions(a,label,note,second='',green=false){return '<div class="push"><span class="hint">'+note+'</span><div class="cta">'+second+btn(a,label,'primary'+(green?' teal':''))+'</div></div>'}
function portrait(id){return avatar(id==='s01'?0:(id==='s02'||id==='s05')?1:2)}
function speak(title,line,txt,person='s01'){
 return '<div class="well '+(person!=='s01'?'green':'')+'"><div class="who">'+portrait(person)+'<div><h3>'+title+'</h3><p>'+line+'</p></div></div>'+(txt?'<p>'+txt+'</p>':'')+'</div>'
}
function left(){
 const {stage,card,terms,balances}=S,name=nm(idNow());
 const text={
 start:'告诉我想吃什么、在哪里见、最晚几点到，还有愿意给多少积分。没说清的地方我会再问一句。',
 draft:(!card.item||!card.deadline||!card.place||card.points==null)?'我还差一点信息，补一句就好。你也可以直接填卡片，没确认前我不会发出去。':'任务卡整理好了。你核对好再发，现在还没有联系其他同学。',
 matching:'我问了附近 '+C.near.length+' 位同学的豚豚。还有 '+ids().length+' 位符合条件，得等他们本人点头才算数。',
 offered:name+' 愿意帮忙！约在 '+terms.eta+' 见面，跑腿费 '+terms.points+' 积分。这个时间你方便吗？',
 accepted:'你的确认已传给'+name+'的豚豚。还差对方最后核对，双方都确认才算约好。',
 agreed:'约好了！'+name+' 会在 '+terms.eta+' 到'+terms.place+'。对方取到餐我就通知你。',
 picked:name+' 已经取到餐，正往'+terms.place+'走。约好 '+terms.eta+' 见，别跑错地方啦。',
 arrived:name+' 到了！请在'+terms.place+'当面核对餐品，拿到餐再点确认。',
 received:'你已经确认收到餐。现在还没有转积分，请核对收取人和数量再决定。',
 settled:'已转给'+name+' '+terms.points+' 积分。趁还记得，给彼此留个评价吧！',
 done:'两份评价都收到了！谢谢你和'+name+'完成这次互助，快趁热吃吧。',
 cancelled:'这单已经撤回。没有转出积分，原来的约定不再生效。',
 empty:'暂时没有人能接。不如看看大家的规则，再改个时间？我不会替你加积分。'
 };
 const q=(card.item?'请帮我带'+safe(card.item)+'。':'谁能帮我带份饭？')+(card.place?'送到'+card.place+'，':'')+(card.deadline?card.deadline+' 前到。':'')+(card.points?'愿付 '+card.points+' 积分。':'');
 const leftChat=stage==='start'?'<div class="speech">小满，中午好！今天想吃点什么？</div>':'<small>小满 · '+(stage==='draft'?'需求摘要':'本单需求')+'</small><div class="speech me">'+q+'</div>';
 return '<section class="card left"><div class="hero"><span class="eyebrow">发单方　/　S01</span><h2>小满的豚豚</h2><span class="pill">●　'+phase()+'</span>'+avatar()+'</div><div class="talk">'+leftChat+'<div class="speech">'+text[stage]+'</div></div><div class="wallet"><div class="stat"><span class="coin">✦</span><b>小满的积分</b><strong>'+balances.s01+'</strong><small>分</small></div><p>'+(balances.s01===30?'还未转出 · 收餐后由你单独授权':'30 − '+terms.points+' = '+balances.s01+'　·　仅本单模拟积分')+'</p></div></section>'
}
function food(item=S.card.item){
 const x=item||'待选择餐品';
 return '<div class="food">'+picture(x)+'<div><b>'+safe(x)+'</b><small>二食堂 · 12:00 出餐 · 图片仅供参考</small></div></div>'
}
function draft(){
 const {item,place,deadline,points}=S.card;
 const parts=(item||'').match(/^(.+) × (\d+)(.*)$/);
 let miss=[!item&&'吃什么',!place&&'在哪见',!deadline&&'最晚几点',points==null&&'给几分'].filter(Boolean);
 return top('我的任务卡',miss.length?'等你补充':'待主人确认',miss.length?'gold':'')+
 '<div class="well" id="draftFood">'+food()+'</div>'+
 (miss.length?'<p class="blue" id="questions">还想问问：'+miss.join('、')+'？</p><div class="cta"><input id="more" maxlength="200" aria-label="补充一句" placeholder="例：鸡腿饭，三号楼，12:25 前，6 积分">'+btn('more','补充','secondary')+'</div>':'')+
 '<div class="formrow"><label>餐品'+safe(parts?.[3])+'<select id="dish"><option value="">选择虚拟餐品</option>'+opts(C.menu,parts?.[1])+'</select></label><label class="short">份数<input id="qty" type="number" min="1" max="99" value="'+(parts?.[2]||1)+'"></label></div>'+
 '<label>见面地点<select id="place"><option value="">选择公共交接点</option>'+opts(C.places,place)+'</select></label>'+
 '<div class="formrow"><label>最晚送达<input id="due" type="time" value="'+deadline+'"></label><label>跑腿费上限 · 虚拟积分<input id="fee" type="number" value="'+(points??'')+'" min="1" max="30" placeholder="1–30"></label></div>'+
 actions('publish','小满确认条款并发单','将询问附近 '+C.near.length+' 位同学的豚豚，仅发出邀请，不转积分。',btn('rewrite','重说一句','secondary'))
}
const offers=new Map();
function choose(){
 const k=idNow(), p=P[k], c=S.card,r=S.results[k];
 const v=offers.get(S.taskId+':'+k)||{points:c.points,eta:r.eta};
 return top('有人顺路吗？','帮带方 · 等本人决定','mint')+
 '<div class="pills">'+ids().map(x=>btn('choose:'+x,nm(x)+' · '+S.results[x].eta,x===k?'selected':'')).join('')+'</div>'+
 speak(nm(k)+'的豚豚','主人预设 · 至少 '+p.minPoints+' 分 · 最多 '+p.capacity+' 份',nm(k)+'，你从二食堂回去正好顺路。小满想请你带'+safe(c.item)+'，去'+c.place+'。愿意帮个忙吗？',k)+
 '<div class="formrow"><label>提出交接时间<input id="eta" type="time" min="'+r.eta+'" max="'+c.deadline+'" value="'+safe(v.eta)+'"></label><label>提出跑腿费 · 积分<input id="ask" type="number" min="'+p.minPoints+'" max="'+c.points+'" value="'+safe(v.points)+'"></label></div>'+
 '<div class="stepnote">最早 '+r.eta+' 可到 · 最晚 '+c.deadline+' 交接。可以在主人规则内协商，不能超过 '+c.points+' 积分。</div>'+
 actions('propose',nm(k)+'愿意，发送提议','通过筛选不等于接单，请由当前同学亲自答复。',btn('decline','这次不便','secondary'),true)
}
function termsBox(){
 let t=S.terms;return '<div class="well">'+food()+pair('交接地点',t.place)+pair('约定时间','<span class="number">'+t.eta+'</span>　'+S.card.deadline+' 前')+pair('跑腿费','<span class="number">'+t.points+'</span> 虚拟积分')+'</div>'
}
function reviewCard(k){
 let r=S.reviews[k];
 return '<div class="review"><div class="row"><b>'+nm(k)+' → '+nm(k==='s01'?S.helper:'s01')+'</b><span class="stars">'+'★'.repeat(r.stars)+'☆'.repeat(5-r.stars)+'</span></div><small>'+r.tag+'</small></div>'
}
function rating(k){
 const stars=k==='s01'?starA:starB;
 return S.reviews[k]?reviewCard(k):'<div class="rate"><b>'+nm(k)+' 给'+nm(k==='s01'?S.helper:'s01')+'的评价</b><div class="stars">'+[1,2,3,4,5].map(i=>'<button aria-label="'+nm(k)+'打'+i+'星" class="'+(i<=stars?'on':'')+'" data-do="star:'+k+':'+i+'">★</button>').join('')+'</div><div class="cta"><select aria-label="评价标签" id="rate'+k+'">'+opts(C.tags,k==='s01'?C.tags[0]:C.tags[1])+'</select>'+btn('rate:'+k,nm(k)+'提交','secondary')+'</div></div>'
}
function center(){
 let {stage,card,terms:t,helper:h,balances:b}=S; const name=nm(h);
 if(stage==='draft')return draft();
 if(stage==='matching')return choose();
 if(stage==='empty'||stage==='cancelled') return top(phase(),'未转积分','gold')+
 speak('这单没有约成','任务已停止','可以重新发起。改时间、换地点或改积分，都需要你再次核对。')+'<div class="stepnote">原任务：'+safe(card.item)+' · '+safe(card.place)+'　'+safe(card.deadline)+'</div>'+actions('retry','重新填写任务','重试会保留原来的任务卡，不会自动发单。');
 if(stage==='offered'||stage==='accepted'){
  const you=stage==='offered';
  return top(you?'小满，愿意这样约吗？':name+'，最后核对一次',you?'发单主人确认':'帮带主人复核',you?'':'mint')+termsBox()+
  '<div class="stepnote">'+(you?name+' 本人已同意帮带。请核对交接时间、地点与积分，同意后发给对方复核。':'小满已经同意上述安排。'+name+'确认后，双方才正式约好。')+'</div>'+
  actions(you?'accept':'confirm',you?'小满同意这份约定':name+'确认见面与积分','仍未转出积分。任一方不方便都可以撤回。',btn('cancel','不约了','secondary'),!you)
 }
 if(['agreed','picked','arrived'].includes(stage)){
  const prompts={
    agreed:['约定已生效','双方均已确认','取到正确的餐后，由'+name+'确认取餐。','pickup',name+'已取到餐'],
    picked:['正在送往交接点','已取餐',name+' 到达约定的公共地点后，再通知小满。','arrive',name+'确认已到达'],
    arrived:['当面核对餐品','发单主人确认','请小满确认已在约定地点见到对方、收到这份餐。','receive','小满已见面并收到餐']
  };
  const [title,tag,note,a,b]=prompts[stage];
  return top(title,tag,'mint')+termsBox()+'<div class="stepnote"><b>✓ 小满同意　　✓ '+name+'确认</b><br>二食堂　→　'+t.place+'　·　'+t.eta+' 交接</div>'+actions(a,b,note,stage==='agreed'?btn('cancel','撤销约定','secondary'):'',stage!=='arrived')
 }
 const tally='<div class="term"><div><small>小满 · 转出 '+t.points+' 分</small><b>30 → '+(30-t.points)+'</b></div><div><small>'+name+' · 收到 '+t.points+' 分</small><b>30 → '+(30+t.points)+'</b></div></div>';
 if(stage==='received')return top('收餐后，核对积分','尚未转出','gold')+speak('已经当面收到餐','小满 → '+name,'你同意把约定好的 '+t.points+' 点虚拟积分转给'+name+'吗？以下是转出后的预计余额。')+tally+pair('交接约定',t.eta+' · '+t.place)+actions('settle','小满确认转出 '+t.points+' 积分','仅操作本地虚拟积分。未确认时，双方余额保持不变。');
 if(stage==='settled')return top('给主人留个评价','积分已确认','mint')+tally+rating('s01')+rating(h)+'<div class="stepnote">两位主人分别选择星级和评价标签，互评后结单。</div>';
 return top('这份午饭，带到了！','互助完成','mint')+'<div class="avatarRow">'+avatar(0)+avatar(1)+avatar(2)+'</div><div class="seal">✓　'+t.eta+' · '+t.place+'</div>'+tally+reviewCard('s01')+reviewCard(h)+actions('audit','查看双方确认记录',S.events.length+' 条协议消息　·　'+S.approvals.length+' 次主人操作　·　积分守恒',btn('restart','再演示一单','secondary'));
}
function right(){
 const near=C.near,ev=S.events;
 let list=near.map(k=>{
  const r=S.results[k],p=P[k];let label='在线',css='mint',ex=p.building+' · 空闲 '+p.free;
  if(r){label=r.ok?'待本人':'已筛除';css=r.ok?'mint':'gray';ex=r.reason;
    if(r.reason.includes('婉拒'))label='已婉拒';
    if(S.helper===k){label=['offered','accepted'].includes(S.stage)?'已提议':S.stage==='done'?'已完成':'已约好';ex='约定 '+S.terms.eta+' · '+S.terms.points+' 积分';css='mint'}
    else if(r.ok&&S.helper){label='已释放';css='gray';ex='已通知本次不需要帮带。'}
    if(r.ok&&S.stage==='cancelled'){label='已撤回';css='gray';ex='本次邀请已取消。'}
  }
  return '<button data-do="person:'+k+'" class="bio">'+portrait(k)+'<div><b>'+p.name+' <small style="display:inline;font-weight:400">· '+p.distance+' m</small></b><small>'+safe(ex)+'</small></div>'+badge(label,css)+icon('right',14)+'</button>'
 }).join('');
 const log=ev.slice(-2).reverse().map(m=>btn('msg:'+m.id,'<span>'+nm(m.from)+' → '+nm(m.to)+'</span><code>'+m.type+' ›</code>','logline')).join('');
 return '<section class="right card">'+top('附近的豚豚',near.length+' 位在线','mint')+'<p class="hint">距二食堂 600 m 内　·　先筛规则，再问主人</p>'+list+
 (ev.length?'<div class="logbox"><div class="row"><h3>A2A 消息　'+ev.length+'</h3>'+btn('log','查看 JSON ›','textact')+'</div>'+log+'</div>':'<div class="allmates">'+btn('peers','查看全部 24 位虚拟同学 '+icon('right',15),'textact')+'</div>')+'</section>'
}
function render(){
 if(S.stage!=='start'&&((S.requester&&S.requester!=='s01')||S.scope==='campus'||S.source)){
   location.replace('/');return
 }
 const n=idx(),isHome=S.stage==='start';
 if(S.stage!=='matching')offers.clear();
 document.body.dataset.stage=S.stage;
 el('nav [data-do=home]').textContent=isHome?'带饭首页':'本单进度';
 $('count').hidden=!S.events.length;$('count').textContent=S.events.length;
 $('funds').textContent='小满 · '+S.balances.s01+' 虚拟积分';
 $('banner').innerHTML=isHome?hero():'';
 $('rail').hidden=isHome;
 $('rail').innerHTML=['任务卡','规则筛选','双方确认','当面交接','转积分','互评'].map((l,i)=>'<div class="step '+(i===n?'live':i<n?'past':'')+'"><i>'+(i<n?icon('done',16):i+1)+'</i>'+l+'</div>').join('');
 $('board').innerHTML=(isHome?landing():left()+'<section class="mid card" aria-live="polite">'+center()+(['matching','accepted'].includes(S.stage)?'<div class="linkbar">'+btn('withdraw','小满撤回本单','textact')+'</div>':'')+'</section>')+right();
 connected(S.online);tourDraw(S.stage)
}
function connected(v){
 document.body.classList.toggle('offline',!v);
 $('online').textContent=v?v+' 个豚豚在线':'连接中断，正在重连';
 document.querySelectorAll('.mid [data-do], .composer button').forEach(b=>{b.disabled=!v});
}
function updateDraft(){
 if(!$('dish'))return;
 const value=readCard(), preview=$('draftFood');
 if(preview)preview.innerHTML=food(value.item);
 const missing=[!value.item&&'吃什么',!value.place&&'在哪见',!value.deadline&&'最晚几点',!value.points&&'给几分'].filter(Boolean);
 const filled=!missing.length;
 if($('questions'))$('questions').textContent=filled?'信息已齐，可以核对后发单。':'还想问问：'+missing.join('、')+'？';
 const chat=el('.left .speech.me');
 if(chat)chat.textContent=(value.item?'请帮我带'+value.item+'。':'谁能帮我带份饭？')+(value.place?'送到'+value.place+'。':'')+(value.deadline?value.deadline+' 前到。':'')+(value.points?'愿付 '+value.points+' 积分。':'');
 if(filled&&el('.talk .speech:last-child'))el('.talk .speech:last-child').textContent='任务卡整理好了。你核对好再发，现在还没有联系其他同学。';
 if(el('.mid .topline .tag')){
    const tag=el('.mid .topline .tag');
    tag.textContent=filled?'待主人确认':'等你补充';
    tag.classList.toggle('gold',!filled);
 }
}
function readCard(){
 const dish=$('dish').value, qty=Number($('qty').value);
 const old=S.card.item.match(/^(.+) × (\d+)(.*)$/);
 const item=dish&&qty>=1&&qty<=99&&Number.isInteger(qty)?dish+' × '+qty+(old?.[1]===dish?old[3]:''):'';
 return {item,place:$('place').value,deadline:$('due').value,points:Number($('fee').value)}
}
function keepDraft(before,values){
 if(!$('dish'))return;
 for(const [k,id] of [['place','place'],['deadline','due'],['points','fee']]){
   if(before[k]===S.card[k])$(id).value=values[id];
 }
 if(before.item===S.card.item){$('dish').value=values.dish;$('qty').value=values.qty}
 updateDraft()
}
function notice(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(news);news=setTimeout(()=>$('toast').hidden=true,3900)}
const dialog=$('modal');
function show(title,html){$('modalTitle').textContent=title;$('content').innerHTML=html;dialog.showModal();dialog.scrollTop=0}
function audit(){
 const txt=S.approvals.map((op,i)=>{
  let v=op.detail;let info=[v.item,v.place,v.eta||v.deadline,v.points&&v.points+' 虚拟积分',v.tag&&v.stars+'星 · '+v.tag].filter(Boolean).join('　');
  return '<div class="dialogLine"><b>'+String(i+1).padStart(2,'0')+'　'+nm(op.owner)+'</b>'+gates[op.action]+'<div class="hint">'+safe(info)+'</div></div>'
 }).join('');
 show('主人确认记录','<p>只有主人点击才产生以下记录。规则筛选不计作本人同意。</p>'+(txt||'现在还没有主人确认。')+'<div class="cta">'+btn('save','导出完整任务与消息','secondary')+'</div>')
}
function trace(id){
 const rows=S.events.slice().reverse().map((m,i)=>'<details '+(id?m.id===id?'open':'':!i?'open':'')+' id="ev'+m.id+'"><summary><b>'+nm(m.from)+' → '+nm(m.to)+'</b>　'+typeText[m.type]+'　<code>'+m.type+'</code></summary><pre>'+safe(JSON.stringify(m,null,2))+'</pre></details>').join('');
 show('协同消息 · TUNTUN/1.0','<p><a href="/protocol" target="_blank">协议说明 ↗</a>　<a href="/message.schema.json" target="_blank">JSON Schema ↗</a>　'+btn('save','导出本单 JSON','textact')+'</p><p class="hint">本地独立收件箱 · '+safe(S.taskId)+' · 共 '+S.events.length+' 条，最新在前。时间戳是实际系统时间；预约时间使用虚构校园时钟。</p>'+(rows||'尚未发单。确认发送后，这里会列出每一条原始消息。'));
 if(id)$('ev'+id)?.scrollIntoView({block:'center'})
}
function profile(k){
 const p=P[k],r=S.results[k];
 let reply=r?safe(r.reason):'等待发单后进行规则筛选';
 if(r?.ok&&S.helper)reply=k===S.helper?('已提议 '+S.terms.eta+'，'+S.terms.points+' 积分'):'本轮已有同学帮带';
 if(S.stage==='cancelled')reply='本轮已撤回';
 show(p.name+'的豚豚',speak(p.name+' · '+p.building,p.trait,'服务路线：二食堂 → '+p.places.join(' / '),k)+pair('离二食堂',p.distance+' 米')+pair('今日空闲',p.free)+pair('主人规则','至少 '+p.minPoints+' 积分，最多 '+p.capacity+' 份')+pair('本单结果',reply)+'<div class="cta">'+btn('close','知道了','secondary')+'</div>')
}
function peers(){
 show('24 位虚构同学','<p>每位同学都有独立在线的豚豚和预设规则。只向二食堂 600 米内的同学询问，未通过的不会打扰主人。所有资料均为虚构。</p><div class="people">'+C.people.map(p=>'<div class="person">'+portrait(p.id)+'<div><b>'+p.name+' · '+p.building+'</b>'+badge(p.id==='s01'?'发单人':C.near.includes(p.id)?'附近':'较远',C.near.includes(p.id)?'mint':'gray')+'<small>'+p.id+'　'+p.trait+'</small><small>空闲 '+p.free+' · '+p.distance+' m</small><small>至少 '+p.minPoints+' 积分 · 最多 '+p.capacity+' 份</small><small>'+p.places.join(' / ')+'</small></div></div>').join('')+'</div>')
}
async function api(url,data){
 const signal=AbortSignal.timeout(9500);
 const res=await fetch(url,{signal,...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
 const result=await res.json();if(!res.ok){const err=new Error(result.error||'操作未完成');err.status=res.status;throw err}return result
}
async function act(action,owner='s01',rest={}){
 if(busy)return;
 const {rev,taskId,card}=S;
 const values=action==='supplement'?Object.fromEntries(['dish','qty','place','due','fee'].map(id=>[id,$(id).value])):null;
 busy=true;
 try{
   const next=await api('/api/act',{action,rev,taskId,owner,...rest});
   S=next;choice='';if(action==='reset'||action==='retry'){starA=starB=5;selected='';filter='全部';offset=0}
   advanceGuide(S.stage);render();
   if(values)keepDraft(card,values);
   if(action==='reset')window.scrollTo({top:0});
   else if(innerWidth<761)($('lesson').hidden?$('rail'):$('lesson')).scrollIntoView({block:'start'});else window.scrollTo({top:0})
 }catch(e){
   if(!e.status){connected(0);notice('网络中断，请先核对进度。不会自动重试或转分。')}
   else notice(e.message)
 }finally{busy=false}
}
function pulse(){
 if(!timerId)return;
 remaining=Math.max(0,Math.ceil((deadline-Date.now())/1000));if(!remaining){clearInterval(timerId);timerId=null;notice('五分钟到。演示进度已保留。')}
 showTimer()
}
function showTimer(){$('timer').textContent=(timerId?'Ⅱ　':'▷　')+String(Math.floor(remaining/60)).padStart(2,'0')+':'+String(remaining%60).padStart(2,'0')}
function timer(){if(timerId){clearInterval(timerId);timerId=null;showTimer();return}if(!remaining)remaining=300;deadline=Date.now()+remaining*1000;timerId=setInterval(pulse,250);pulse()}
function download(){
 const blob=new Blob([JSON.stringify(S,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='TUNTUN-'+S.taskId+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
}
function confirmation(title,desc,action,owner){
 const rev=S.rev;
 show(title,'<p>'+desc+'</p><div class="cta">'+btn('close','先等等','secondary')+btn('yes','确定'+title)+'</div>');
 el('[data-do=yes]').onclick=()=>{dialog.close();if(rev===S.rev){if(title==='重置演示'){clearInterval(timerId);timerId=null;remaining=300;showTimer()}act(action,owner);} else notice('状态已变化，请再次确认。')}
}
document.addEventListener('click',ev=>{
 const raw=ev.target.closest('[data-do]')?.dataset.do;
 if(!raw||!S||busy)return;
 const [a,x,y]=raw.split(':'),h=S.helper;
 if(ev.detail>1&&['publish','accept','confirm','arrive','settle','receive','propose','pickup','decline','rate'].includes(a))return;
 if(a==='home'){dialog.close();window.scrollTo(0,0)}
 if(a==='tutorial'||a.startsWith('tour'))tourAction(a,S.stage);
 if(a==='filter'){filter=x;offset=0;$('menuBox').innerHTML=menuList()}
 if(a==='rotate'){offset=(offset+4)%available().length;$('menuBox').innerHTML=menuList()}
 if(a==='dishpick')chooseDish(x);
 if(a==='person')profile(x);
 if(a==='timer')timer();
 if(a==='peers')peers();
 if(a==='close')dialog.close();
 if(a==='log'||a==='msg')trace(x);
 if(a==='audit')audit();
 if(a==='save')download();
 if(a==='restart')confirmation('重置演示','将清空这一单的协议消息、互评与确认记录，并把所有虚拟积分恢复为 30。需要留档请先导出。','reset','s01');
 if(a==='example'){$('say').value=phrases[x];selected='';$('menuBox').innerHTML=menuList();$('say').focus()}
 if(a==='rewrite')act('reset');
 if(a==='retry')confirmation('重新填写','保留原来的餐品、地点、时间与积分，另起一份草稿。不会自动发单。旧记录如需保留请先导出。','retry','s01');
 if(a==='parse')act('parse','s01',{text:$('say').value});
 if(a==='more')act('supplement','s01',{text:$('more').value});
 if(a==='publish'){
   const card=readCard();
   if(!$('dish').value||!card.place||!card.deadline||!$('fee').value)return notice('还有空白项，请先补齐这张任务卡。');
   if(!card.item)return notice('份数应为 1–99 之间的整数。');
   if(!Number.isInteger(card.points)||card.points<1||card.points>30)return notice('请填写 1–30 之间的整数虚拟积分。');
   act('publish','s01',{card})
 }
 if(a==='choose'&&x!==idNow()){
   offers.set(S.taskId+':'+idNow(),{points:$('ask').value,eta:$('eta').value});
   choice=x;render();
 }
 if(a==='decline')act('decline',idNow());
 if(a==='propose')act('propose',idNow(),{eta:$('eta').value,points:Number($('ask').value)});
 if(a==='cancel'||a==='withdraw')confirmation('撤回约定','将通知对方，不再安排这次见面。双方积分保持不变。','cancel',a==='withdraw'||S.stage==='offered'?'s01':h);
 if(['accept','receive','settle'].includes(a))act(a);
 if(['confirm','pickup','arrive'].includes(a))act(a,h);
 if(a==='star'){
   if(x==='s01')starA=+y;else starB=+y;
   ev.target.parentElement.querySelectorAll('button').forEach((b,i)=>b.classList.toggle('on',i<+y))
 }
 if(a==='rate'){
  const keep=x==='s01'?S.helper:'s01', prev=$('rate'+keep)?.value;
  act('rate',x,{stars:x==='s01'?starA:starB,tag:$('rate'+x).value}).then(()=>{if(prev&&$('rate'+keep))$('rate'+keep).value=prev})
 }
});
document.addEventListener('input',e=>{
 if(e.target.id==='say'&&selected){selected='';$('menuBox').innerHTML=menuList()}
 if(['dish','qty','due','place','fee'].includes(e.target.id))updateDraft()
});
document.addEventListener('keydown',e=>{
 if(e.isComposing||e.repeat||dialog.open||busy||!S||document.body.classList.contains('offline'))return;
 if(e.key==='Enter'&&e.target.id==='more')act('supplement','s01',{text:$('more').value});
 if(e.key==='Enter'&&e.ctrlKey&&e.target.id==='say')act('parse','s01',{text:$('say').value})
});
let syncing=false;
async function sync(){
 if(busy||syncing)return;
 syncing=true;
 try{
  if(!C){C=await api('/api/config');P=Object.fromEntries(C.people.map(p=>[p.id,p]))}
  const old=S?.rev,task=S?.taskId;
  const next=await api('/api/state'+(S?'?rev='+old+'&taskId='+task:''));
  if(busy||old!==S?.rev||task!==S?.taskId)return;
  if(next.stage){
   if(S&&task!==next.taskId){selected='';choice='';starA=starB=5}
   if(S)notice('已同步另一页面的最新操作，请核对进度。');
   S=next;if(dialog.open)dialog.close();render()
  }
  connected(next.online)
 }catch(e){connected(0);if(!S)$('board').textContent='正在重连，请通过「启动演示.bat」或 python server.py --open 进入演示。'}
 finally{syncing=false}
}
mount();sync();setInterval(sync,1000);window.addEventListener('online',sync);
