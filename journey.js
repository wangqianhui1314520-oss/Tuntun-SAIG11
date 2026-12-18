import {icon} from './icons.js';
const $=id=>document.getElementById(id);
const escape=value=>String(value??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const btn=(action,label,c='',extra='')=>`<button type="button" data-j="${action}" class="${c}" ${extra}>${label}</button>`;
const modeNames={smooth:'最顺路',fast:'最快送达',points:'积分优先'};
const skies={sun:'晴天',rain:'小雨',heavy:'大雨',storm:'雷暴',wind:'大风',hot:'高温',live:'武汉实况'};
const locations=['canteen','tea','lib','d3','d5','gym','lab'];
const progress={open:'等待顺路同学',offered:'待你确认',accepted:'已同意',agreed:'已出发',picked:'已取餐',arrived:'已到达',received:'待转分',settled:'待互评',done:'已完成',withdrawn:'已撤回'};
const tripStages={waiting:'等待发单人确认',ready:'已全部同意',active:'帮带进行中',finished:'等待结算与评价',done:'本趟已完成'};
const verbs={pickup:'取餐',drop:'交接',end:'返程'};
const reasons={rain:'下雨了',wait:'出餐慢',delay:'预计晚到',wind:'风力较大',hot:'天气炎热'};
const opt=(map,choice)=>Object.entries(map).map(([k,v])=>`<option value="${escape(k)}" ${k===choice?'selected':''}>${escape(v)}</option>`).join('');
const line=(label,text)=>`<div class="line kv"><span>${label}</span><strong>${text}</strong></div>`;
const query=new URLSearchParams(location.search);
const url=(uid,view='customer',hub=1)=>`/student?uid=${uid}&view=${view}&hub=${hub}`;
const row=(content,other='')=>`<div class="line">${content}${other}</div>`;
async function api(endpoint,body){
 const response=await fetch('/api/'+endpoint,{cache:'no-store',signal:AbortSignal.timeout(13000),
   ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const result=await response.json();
 if(!response.ok)throw new Error(result.error||'请求未完成');
 return result
}
export function setupJourney(h){
 const {getUser,config,rider,single,embedded,modal,closeDialog,tell,imageFor}=h;
 const root=$('journey'),dock=$('dock');
 let state,graph,prefs,weather='sun',result,mode='smooth',busy=false,refreshing=false,ready=false,visible=false,uid,confirm,session,draftRev,fail='',replan=null;
 const person=id=>config()?.people.find(p=>p.id===id);
 const name=id=>person(id)?.name||'同学';
 const node=id=>graph?.nodes[id]?.name||'校园';
 const order=id=>state.orders.find(o=>o.id===id);
 const key=()=> 'tuntun.route.v5.'+uid;
 const trip=()=>state?.trip;
 const myOrders=()=>state.orders.filter(o=>o.owner===uid);
 const ownActive=()=>myOrders().filter(o=>!['open','withdrawn','done'].includes(o.stage));
 const currentPlan=()=>result?.plans.find(p=>p.mode===mode)||result?.plans[0];
 const open=()=>state.orders.filter(o=>o.stage==='open');
 const action=(a,label,id,c='primary')=>btn(a,label,c,`data-id="${id}"`);
 const other=(id,view,label)=>`<a class="jump5" href="${url(id,view)}">${label}${icon('right',14)}</a>`;
 const settings=()=>btn('settings',icon('tune',16)+'路线设置','quiet');
 const inRide=()=>state?.busy&&trip()?.stage==='active';
 function setDefaults(){
   const p=person(uid);
   prefs={start:'canteen',end:p.building==='5号楼'?'d5':'d3',now:'12:00',until:'12:30',minPoints:p.minPoints,capacity:p.capacity,avoidSlope:false,required:[]};
   try{
     const s=JSON.parse(localStorage.getItem(key()));
     const p=s?.prefs;
     if(p&&locations.includes(p.start)&&locations.includes(p.end)&&[p.now,p.until].every(v=>typeof v==='string'&&/^1[123]:[0-5][0-9]$/.test(v))
       &&typeof p.avoidSlope==='boolean'&&[1,2,3].includes(p.capacity)&&Number.isInteger(p.minPoints)&&p.minPoints>=1&&p.minPoints<=30)
        prefs={start:p.start,end:p.end,now:p.now,until:p.until,avoidSlope:p.avoidSlope,capacity:p.capacity,minPoints:p.minPoints,required:[]};
     if(Object.hasOwn(skies,s?.weather)&&s.weather!=='live')weather=s.weather;
   }catch{}
 }
 function remember(){
   try{localStorage.setItem(key(),JSON.stringify({prefs:{...prefs,required:[]},weather}))}catch{}
 }
 function launch(){
   return `<a class="launch5" href="${url(getUser(),'rider')}"><i>${icon('route',21)}</i><div><strong>多单路线规划</strong><small>选顺路单 · 看天气 · 问骑士助手</small></div>${icon('right',18)}</a>`;
 }
 function mount(){
   if(!single)return;
   visible=query.get('hub')==='1'||(rider&&query.get('hub')!=='0'&&['start','draft','done','cancelled','empty'].includes(h.main().stage));
   document.body.classList.add('user5');document.body.classList.toggle('route5',visible);
   $('content').hidden=visible;root.hidden=!visible;
   dock.hidden=false;
   dock.innerHTML=[['customer','bowl','我要发单'],['rider','route','顺路接单'],['assist','spark','豚豚助手'],['notice','chat','消息中心'],['me','user','我的']].map(([k,g,label],i)=>{
     const selected=i===(rider?1:0);
     return `<button type="button" class="${i===2?'ai5':''} ${selected?'picked5':''}" ${i<2?'data-act="mode" data-val="'+k+'"':'data-j="'+k+'"'} ${selected?'aria-current="page"':''}><i>${icon(g,i===2?24:21)}</i><span>${label}</span></button>`;
   }).join('');
   for(const b of dock.querySelectorAll('.picked5'))b.onclick=()=>{if(visible&&!rider)location.assign(url(uid,'customer',0));else scrollTo(0,0)};
   if(visible){
     $('foot').innerHTML=`<div>${btn('help',icon('book',15)+'教程','quiet')}${btn('notice',icon('chat',15)+'协同记录','quiet')}${rider?btn('reset','重置多单','quiet'):''}</div><small>模拟午间 · 多单独立积分 · 不采集真实定位</small>`;
     if(!$('intro').hidden)$('intro').querySelector('div').innerHTML=rider?'首次使用？先试试多单规划。':'发单人逐笔确认，积分另行授权。';
     document.title=(rider?'骑士工作台':'多单互助')+' · 豚豚带饭';
     $('head').querySelector('h2').textContent=rider?'骑士工作台':'多单互助';
   }
   if(!ready){
     uid=getUser();setDefaults();ready=true;
     root.innerHTML='<p class="journeyHint">正在同步校园顺路单…</p>';
     sync();setInterval(sync,1050)
   }else if(state)draw()
 }
 function context(){
   if(!state||!single)return {};
   if(state.busy&&!inRide())return {rev:state.rev};
   if(inRide()){
     const wx=trip().weather;
     const {until,avoidSlope,now}=replan||{};
     return {rev:state.rev,prefs:{until,avoidSlope,now},weather:replan?.weather||(wx.live?'live':wx.code)}
   }
   return {rev:state.rev,prefs,weather}
 }
 function apply(r){
   if(!state||busy||!r.route||state.rev!==r.route.rev)return false;
   result=r.route;mode=r.choice;weather=result.weather.live?'live':result.weather.code;
   if(result.advisory){replan={now:result.prefs.now,until:result.prefs.until,avoidSlope:result.prefs.avoidSlope,weather}}
   if(!result.advisory){prefs={...result.prefs};delete prefs.uid}
   fail='';draw();goRoute();return true
 }
 function changed(next){
   const first=!state;
   if(!first&&state.rev===next.rev)return;
   if(state?.busy&&next.trip?.stage==='done')session='done';
   if(next.trip?.stage!=='done')session='';
   state=next;result=null;fail='';replan=null;
   prefs.required=prefs.required.filter(id=>order(id)?.stage==='open');
   if(confirm){confirm=null;closeDialog();tell('订单已更新，请重新核对。')}
   if(!first&&visible&&rider&&state.busy&&trip())mode=trip().plan.mode;
   draw();
 }
 async function sync(){
   if(!single||busy||refreshing||document.hidden)return;
   refreshing=true;
   try{
     if(!graph)graph=await api('campus');
     const old=state;
     const fresh=await api('trips?uid='+uid+(old?'&rev='+old.rev:''));
     if(!busy&&state===old&&fresh.orders){
       changed(fresh);
       if(visible&&rider&&!state.busy&&session!=='done')await plan(false)
     }
     if($('journeyOffline'))$('journeyOffline').remove()
   }catch{
     if(visible&&!$('journeyOffline'))root.insertAdjacentHTML('afterbegin','<div id="journeyOffline" role="alert">顺路池连接中断，恢复后请核对最新进度。</div>')
   }finally{refreshing=false}
 }
 function goRoute(){requestAnimationFrame(()=>{if(innerWidth<840)$('mainRoute')?.scrollIntoView({block:'start',behavior:'smooth'})})}
 function lock(v){
   busy=v;
   root.toggleAttribute('aria-busy',v);
   root.querySelectorAll('button,select').forEach(el=>{
     if(v&&!el.disabled){el.dataset.locked='1';el.disabled=true}
     else if(!v&&el.dataset.locked){el.disabled=false;delete el.dataset.locked}
   })
 }
 async function plan(scroll=true){
   if(!state||busy)return;
   lock(true);
   if($('plan5'))$('plan5').textContent='正在计算…';
   try{
     const fresh=await api('trips/plan',{uid,...context()});
     result=fresh;fail='';
     if(!currentPlan())mode='smooth'
   }catch(e){result=null;fail=e.message||'未能取得当前路线，请重试。'}
   finally{lock(false);draw();if(scroll)goRoute()}
 }
 async function post(action,more,rev){
   if(busy||!state||rev!==state.rev)return tell('进度已变化，请重新确认。');
   lock(true);
   try{
     const next=await api('trips/act',{action,uid,rev,...more});
     changed(next);tell(({propose:'提议已发出，等待各位同学确认。',settle:'已按本人授权转出虚拟积分。',notify:'提醒已发送，原约定不变。',create:'已发布到顺路池。',reset:'已重置多单演示。'})[action]||'已更新，其他窗口将同步。');
     if(action!=='notify'&&action!=='rate')window.scrollTo(0,0)
   }catch(e){tell(e.name==='TimeoutError'?'请求超时，请核对最新进度。不会自动重试。':e.message)}
   finally{lock(false);if(visible&&rider&&!state.busy&&session!=='done'&&!result)await plan(false);sync()}
 }
 function approve(title,html,a,more,yes='本人确认'){
   confirm={action:a,more,rev:state.rev};
   modal(title,html+`<div class="actions">${btn('back','返回','secondary')}${btn('yes',yes,'primary')}</div>`)
 }
 function terms(o,eta=o.eta){
   return `<article class="terms5"><b>${o.id} · ${o.item} × ${o.qty}</b>${line('发单人',name(o.owner))}${line('取餐',node(o.pickup)+' · '+o.ready)}${line('交接',node(o.drop)+' · '+(eta||o.deadline+' 前'))}${line('跑腿费',o.points+' 虚拟积分')}</article>`
 }
 function settingsPanel(mid=false){
   const t=trip(),base=mid?t.prefs:prefs;
   const prev=mid&&t.index?t.plan.steps[t.index-1]:null;
   const wx=mid?(t.weather.live?'live':t.weather.code):weather;
   const fields=Object.fromEntries(locations.map(k=>[k,node(k)]));
   modal(mid?'途中重算 · 只读建议':'这趟怎么走？',`<div class="form jform">
     <div class="fields"><label>所在位置<select id="jstart" ${mid?'disabled':''}>${opt(fields,prev?.node||base.start)}</select></label><label>最终目的地<select id="jend" ${mid?'disabled':''}>${opt(fields,base.end)}</select></label></div>
     <div class="fields"><label>模拟当前时间<input id="jnow" type="time" value="${prev?.eta||base.now}"></label><label>最晚抵达<input id="juntil" type="time" value="${base.until}"></label></div>
     ${mid?'':`<div class="fields"><label>同时携带<select id="jcap">${opt({1:'1 份',2:'2 份',3:'3 份'},String(base.capacity))}</select></label><label>每单最低积分<input id="jmin" type="number" value="${base.minPoints}" min="1" max="30"></label></div>`}
     <label>天气情景<select id="jsky">${opt(skies,wx)}</select></label>
     <label class="check5"><input type="checkbox" id="jslope" ${base.avoidSlope?'checked':''}>避开坡路</label>
     <small>${mid?'保留已取及待送单，起点为当前站。原见面约定不变。':'使用虚拟校园地点。时间范围 11:30–13:30；偏好按同学保存在此设备，不影响单笔邀请。'}</small>
     <div id="jerr" role="alert"></div>
     ${btn(mid?'mid':'save','重新规划 '+icon('route'),'primary')}</div>`)
 }
 function saveSettings(mid){
   const val=id=>$('j'+id).value;
   const times={now:val('now'),until:val('until'),avoidSlope:$('jslope').checked};
   if(!times.now||!times.until||times.now<'11:30'||times.until>'13:30'||times.now>=times.until)return $('jerr').textContent='请选择 11:30 至 13:30 之内的有效时段。';
   if(mid)replan={...times,weather:val('sky')};
   else{
     const min=Number(val('min'));
     if(min<1||min>30||!Number.isInteger(min))return $('jerr').textContent='最低积分请填 1–30 的整数。';
     prefs={...prefs,...times,start:val('start'),end:val('end'),capacity:+val('cap'),minPoints:min};
     weather=val('sky');remember()
   }
   closeDialog();plan()
 }

 function weatherBox(wx,pick=false){
   if(!wx)return '';
   const kind=['sun','hot'].includes(wx.code)?'sun':wx.code==='wind'?'wind':'rain';
   const label=wx.live?`<a href="https://open-meteo.com/" rel="noopener" target="_blank">Open-Meteo</a> · 武汉市级估计 ${escape(wx.at)}`:'天气模拟';
   return `<div class="sky5 ${wx.code}"><i>${icon(kind,23)}</i><div><b>${escape(wx.label)} ${wx.temp}°</b><small>${label}</small>
     <p>${escape(wx.tips.join(' '))}</p></div>${pick?skySelect():''}</div>`
 }
 function skySelect(){
   return `<select aria-label="切换天气" id="weather5">${opt(skies,weather)}</select>`
 }
 function hero(title,text,local=false){
   return `<section class="jHero"><div><b>${icon('pin',14)} 武汉 · 虚拟校园</b><h1>${title}</h1><p>${text}</p></div><i aria-hidden="true"></i>
   ${local?'':`<div class="jHeroActions">${btn('assist',icon('spark',15)+'问骑士助手')+btn('voice',icon('mic',16)+'语音')}</div>`}</section>`
 }
 function orderThumb(o){
   return `<div class="thumb5">${imageFor(o.item)}<div><b>${o.item} × ${o.qty}</b><small>${o.id} · ${name(o.owner)} · ${o.deadline} 前</small></div><strong>+${o.points} <small>分</small></strong></div>`
 }
 function pool(){
   const ids=currentPlan()?.ids||[],list=open().sort((a,b)=>Number(ids.includes(b.id))-Number(ids.includes(a.id)));
   return `<section class="card queue5">${row('<h2>校园顺路池 <em>'+list.length+'</em></h2>',prefs.required.length?btn('clear','清除必带','quiet'):'<small>点选想带的订单</small>')}
     ${list.map(o=>{
       const self=o.owner===uid,inc=ids.includes(o.id),must=prefs.required.includes(o.id);
       const why=result?.excluded.find(x=>x.id===o.id)?.reason;
       return `<article class="job5 ${inc?'inc':''}">${orderThumb(o)}
       ${row('<span>'+node(o.pickup)+' → '+node(o.drop)+'</span>',self?'<small>自己的单</small>':action('toggle',must?icon('done',13)+'必带':icon('plus',13)+'必带',o.id,'mark5 '+(must?'on':'')))}
       <small>${o.ready} 出餐 · ${inc?'本方案已选':escape(why||'待选')}</small></article>`
     }).join('')||'<p>现在没有可接订单。</p>'}</section>`
 }
 function profileCard(){
   return `<section class="card profile5">
   ${row('<h2>这趟怎么走？</h2>',settings())}
   ${btn('settings',`<span><small>从这里出发</small><b>${node(prefs.start)}</b></span>${icon('arrow',21)}<span><small>最后到达</small><b>${node(prefs.end)}</b></span>`,'from5')}
   <div class="caps5"><span>${icon('timer',14)}${prefs.now}–${prefs.until}</span><span>最多 ${prefs.capacity} 份</span><span>≥ ${prefs.minPoints} 分</span>${prefs.avoidSlope?'<span>避坡</span>':''}</div>
   ${result?weatherBox(result.weather,true):row('<small>选择天气情景</small>',skySelect())}
   ${btn('plan',icon('route',19)+' 一键规划多单路线','primary','id="plan5"')}
   </section>`
 }
 function metrics(p){
   return `<div class="stats5">${[[p.minutes,'分钟','全程用时'],[p.meters,'m','步行距离'],[p.slack,'分钟','最少余量'],['+'+p.points,'分','虚拟积分']].map(([v,u,k])=>`<div><strong>${v}</strong> ${u}<small>${k}</small></div>`).join('')}</div>`
 }
 function stops(p,index=-1){
   return `<ol class="stops5">${p.steps.map((s,i)=>{
     const items=s.ids.map(id=>order(id)).filter(Boolean);
     const text=items.map(o=>o.id+' '+o.item+' × '+o.qty).join('、')||'抵达最终目的地';
     return `<li class="${i<index?'past':i===index?'current':''}"><i>${i<index?icon('done',13):i+1}</i><div><b>${verbs[s.kind]} · ${node(s.node)}</b><small>${text}${s.wait?' · 等餐 '+s.wait+' 分钟':''}</small></div><strong>${s.eta}</strong></li>`
   }).join('')}</ol>`
 }
 function mapBox(p){
   return `<div class="jmap5" id="jmap"></div>${p?`<div class="distance5"><b>${p.ids.length} 单</b> · ${p.detour?'绕行 '+p.detour+' m':'不绕路'}${p.covered?' · 连廊 '+p.covered+' m':''}${p.slope?' · 坡路 '+p.slope+' m':''}<span>峰值 ${p.peak} 份</span></div>`:''}`
 }
 function advice(p){
   return `<div class="advice5 ${p.slack<4?'tight':''}"><div>${icon('spark',16)}<span>${escape(p.tips.join(' '))}</span></div>${btn('explain','AI 解读'+icon('right',13))}</div>`
 }
 function planCard(){
   const p=currentPlan();
   if(!p){
     const reasons=[...new Set(result?.excluded?.map(o=>o.reason)||[])].slice(0,4);
     return `<section id="mainRoute" class="card">${mapBox(null)}<h2>${fail?'规划未完成':result?'暂无可行方案':'正在比对顺路单…'}</h2>
     <p>${escape(fail||reasons.join(' ')||(result?'试试调整时间、必带单或携带量。':'正在核对出餐时间、步行路程和交接时间。'))}</p>${settings()}${prefs.required.length?btn('clear','清空必带','secondary'):''}</section>`
   }
   return `<section class="card result5" id="mainRoute">
     ${row('<h2>推荐路线</h2>',btn('score','匹配度 '+p.score+' '+icon('help',14),'score5'))}
     <div class="tabs5">${result.plans.map(x=>btn('pick',modeNames[x.mode],x.mode===p.mode?'on':'',`data-mode="${x.mode}" aria-pressed="${x.mode===p.mode}"`)).join('')}</div>
     ${mapBox(p)}${metrics(p)}${advice(p)}
     ${row('<h2>取送顺序</h2>',btn('read',icon('speaker',15)+'播报行程','quiet'))}
     ${stops(p)}
     ${btn('propose','核对 '+p.ids.length+' 单，发送提议 '+icon('arrow',18),'primary')}
     <small class="jfine">路线只作建议。双方确认见面和积分后才出发。</small>
    </section>`
 }
 function rate(o){
   if(o.stage==='done')return `<div class="stars5">发单人 ${o.reviews[o.owner]} 星　·　骑士 ${o.reviews[o.rider]} 星</div>`;
   if(o.stage!=='settled')return '';
   if(o.reviews[uid])return '<div class="wait">已评价，等待对方</div>';
   return action('rate','评价'+name(uid===o.rider?o.owner:o.rider),o.id,'small')
 }
 function liveCard(){
   const t=trip(),p=t.plan,step=p.steps[t.index],list=p.ids.map(order);
   const waiting=list.filter(o=>o.stage==='arrived');
   const r=currentPlan();
   let cta='';
   if(t.stage==='ready')cta=btn('start','复核见面与积分，确认出发','primary');
   if(t.stage==='active')cta=waiting.length?`<div class="wait">等待 ${waiting.map(o=>name(o.owner)).join('、')} 当面收餐</div>`:
      btn('step',step.kind==='pickup'?'核对并取齐 '+step.ids.length+' 单':step.kind==='drop'?'已到 '+node(step.node)+'，通知交接':'确认抵达终点','primary');
   if(t.stage==='done')cta=btn('again','再规划一趟','primary');
   return `<div class="jleft">${hero(tripStages[t.stage],p.ids.length+' 单 · '+name(uid)+'的帮带行程')}
     <section class="card live5">${row('<h2>本趟订单</h2>','<small>按发单人分别确认</small>')}
     ${list.map(o=>`<div class="job5">${orderThumb(o)}
     ${row('<span>'+node(o.drop)+' · '+o.eta+'</span>','<b>'+(o.stage==='offered'?'等对方确认':progress[o.stage])+'</b>')}
     ${row(other(o.owner,'customer','演示：切换到'+name(o.owner)),['agreed','picked'].includes(o.stage)?action('notify','发提醒',o.id,'mark5'):rate(o))}
     </div>`).join('')}
     ${['waiting','ready'].includes(t.stage)?btn('cancel','撤回整趟提议','quiet'):''}</section>
     <section class="card">${weatherBox(t.weather)}${t.stage==='active'?btn('replan',icon('reset',16)+'天气或时间变了？重算余下路线','secondary'):''}
     ${fail?'<p>'+escape(fail)+'</p>':''}
     ${result?.advisory?`<div class="preview5"><h2>重算建议 · 原约定不变</h2>${weatherBox(result.weather)}
     ${r?metrics(r)+stops(r)+r.changes.map(c=>line(c.id+' 约定 '+c.agreed,'现预计 '+c.predicted)).join(''):'暂无可行路线，请先和对方沟通。'}
     <small>需改约时请逐人协商，不自动改时或改地点。</small></div>`:''}</section>
   </div><div class="jright"><section class="card result5" id="mainRoute">
      ${row('<h2>约定路线 · '+modeNames[p.mode]+'</h2>',btn('read',icon('speaker',15)+'播报','quiet'))}
      ${mapBox(p)}${metrics(p)}${cta}${stops(p,t.index)}
   </section></div>`
 }
 function deliveryTrack(o){
   const at=['agreed','picked','arrived','received','settled','done'].indexOf(o.stage);
   if(at<0||at>2)return '';
   const labels=[node(o.pickup),'途中',node(o.drop)];
   return '<div class="myroute5" aria-label="只展示本单取送节点">'+labels.map((label,i)=>'<span class="'+(i<=at?'hit':'')+'"><i>'+icon(['bowl','route','pin'][i],15)+'</i>'+label+'</span>').join('')+'</div>'
 }
 function owner(){
   const orders=myOrders().reverse().sort((a,b)=>Number(['open','done','withdrawn'].includes(a.stage))-Number(['open','done','withdrawn'].includes(b.stage)));
   const helper=state.rider|| (uid==='s02'?'s07':'s02');
   return `<div class="jleft">${hero('多单互助','让顺路同学一起带，逐单确认。',true)}
   <section class="card"><h2>发布到校园顺路池</h2><textarea id="wish" rows="3" maxlength="200" aria-label="一句话发布多单">帮我带一份热干面，12:25 前到 3 号楼大堂，6 积分。</textarea>
   ${btn('draft','生成多单任务卡 '+icon('arrow',16),'primary')}<small class="jfine">仅虚拟菜单。外卖识别和单笔邀请请返回普通发单。</small></section>
   <div class="places5">${other(uid,'rider','我也要顺路接单')}${other(helper,'rider','演示：切换到'+name(helper)+'接单')}</div></div>
   <div class="jright"><section class="card live5">${row('<h2>我的顺路单</h2>','<small>仅展示自己的交接信息</small>')}
   ${orders.map(o=>{
     const id=o.id;
     return `<article class="job5">
       ${orderThumb(o)}
       ${line(node(o.pickup)+' → '+node(o.drop),progress[o.stage])}
       ${o.rider?line('骑士 · '+name(o.rider),'约 '+o.eta+' 见面'):''}
       ${deliveryTrack(o)}${o.notice?'<div class="wait">'+escape(o.notice)+'</div>':''}
       ${['agreed','picked'].includes(o.stage)?`<div class="track5">${icon('route',21)}${o.stage==='agreed'?'骑士去取餐了':o.ahead?'前面还有 '+o.ahead+' 个交接点':'下一站送给你'}<span>预计 ${o.eta}</span></div>`:''}
       ${o.stage==='open'?action('withdraw','撤回需求',id,'quiet'):''}
       ${o.stage==='offered'?action('accept','核对见面时间与积分',id):''}
       ${['accepted','offered'].includes(o.stage)?action('decline','不同意本趟方案',id,'quiet'):''}
       ${o.stage==='arrived'?action('receive','我已当面收到餐',id):''}
       ${o.stage==='received'?action('settle','核对并转出 '+o.points+' 虚拟积分',id):''}
       ${rate(o)}
       ${o.rider?other(o.rider,'rider','演示：回到'+name(o.rider)+'的行程'):''}
     </article>`
   }).join('')||'<p>还没有参与顺路单，先试试发一单吧。</p>'}</section></div>`
 }

 function draw(){
   if(!state)return;
   const count=ownActive().filter(o=>['offered','arrived','received','settled'].includes(o.stage)).length;
   dock.querySelector('[data-j="notice"]')?.classList.toggle('unread5',!!count||!!trip()&&state.busy);
   if(!visible){
     const target=$('content');
     let entry=$('entry5');
     if(!entry){entry=document.createElement('div');entry.id='entry5';target.prepend(entry)}
     entry.innerHTML=`<a href="${url(uid,rider?'rider':'customer')}">${icon('route',17)}<strong>${rider?'多单骑士工作台':'多单互助'}</strong><span>${count?count+' 条待确认':rider?'天气 · 顺路规划':'一起带，更顺路'}</span>${icon('right',15)}</a>`;
     return
   }
   $('head').querySelector('.balance').innerHTML=icon('coin',16)+state.balance+' 虚拟积分';
   const pinned=trip()&&(state.busy||session==='done');
   const blocked=state.busy&&!trip();
   const active=rider&&pinned;
   const busyOther=blocked?`<div class="jleft">${hero('有行程进行中','本轮一次演示一趟，支持同时带多单。')}
   <section class="card">${other(state.rider,'rider','演示：查看'+name(state.rider)+'的行程')}${other(uid,'customer','查看我发的单')}</section></div>`:'';
   const classic=!['start','done','empty','cancelled'].includes(h.main().stage);
   const back=`<div class="journeyTop"><span>${icon('friends',16)} 多单互助 · 虚拟积分独立核算</span><a href="${url(uid,rider?'rider':'customer',0)}">${rider?(classic?'单笔邀请有进展':'单笔邀请'):'普通发单'}${icon('right',13)}</a></div>`;
   const oldY=window.scrollY,unsent=$('wish')?.value;
   root.innerHTML=back+`<div class="jlayout">${!rider?owner():active?liveCard():blocked?busyOther:
   `<div class="jleft">${hero(name(uid)+'，今天顺路吗？','帮你比时间、看天气、挑顺路单。')}${profileCard()}</div>
   <div class="jright">${planCard()}</div><div class="jqueue">${pool()}</div>`}</div>`;
   if(unsent!==undefined&&$('wish'))$('wish').value=unsent;
   const map=$('jmap');
   if(map)window.drawCampus(map,graph,active?trip().plan:currentPlan()||null,active?trip().index:-1);
   root.dataset.priority=!rider&&ownActive().length?'customer':active&&['ready','active'].includes(trip().stage)?'rider':'';
   root.dataset.rev=String(state.rev);root.dataset.phase=state.busy?(trip()?.stage||'other'):'open';
   if(oldY&&!busy)window.scrollTo(0,oldY)
 }
 function messages(){
   const events=state?.events||[];
   modal('消息中心',`<div class="msg5">
    ${state&&ownActive().length?other(uid,'customer','查看我的多单进度'):''}
    ${state?.trip?other(uid,'rider','查看骑士行程'):''}
    <h3>多单互助 · ${events.length}</h3>
    ${events.slice().reverse().map(m=>`<p><b>${name(m.from)} → ${name(m.to)} · ${m.body.id}</b><br>${escape(m.body.text)}<small>${new Date(m.at).toLocaleTimeString('zh-CN')}</small></p>`).join('')||'<p>暂时没有新消息。</p>'}
    <h3>单笔互助</h3>
    ${h.main().events.filter(e=>[e.from,e.to].includes(uid)).slice().reverse().map(m=>`<p>${name(m.from)} → ${name(m.to)} · ${escape(m.body.text||m.type)}</p>`).join('')||'<p>暂无单笔消息。</p>'}
    </div>`)
 }
 function me(){
   const p=person(uid),mine=state?.orders||[];
   const finished=mine.filter(o=>o.rider===uid&&o.stage==='done');
   modal(name(uid)+' · 我的',`<div class="msg5"><b>${p.building} · ${p.trait}</b>
    ${line('单笔余额',h.main().balances[uid]+' 虚拟积分')}
    ${line('顺路池余额',(state?.balance??'—')+' 虚拟积分')}
    ${line('本轮完成帮带',finished.length+' 单 · 收到 '+finished.reduce((sum,o)=>sum+o.points,0)+' 分')}
    ${line('单笔空闲时间',p.free)}
    ${other(uid,'customer','我的多单需求')}${other(uid,'rider','骑士工作台')}
    ${btn('profiles','切换虚构同学','primary')}${btn('help','新手教程','quiet')}　${btn('audit','单笔确认记录','quiet')}
    <p>武汉市青年卡 #11 · 豚豚带饭 V5.0<br>本地虚构校园，无真实支付。</p></div>`)
 }
 async function draft(){
   const text=$('wish').value;
   if(!text.trim())return tell('先说说你的需求。');
   lock(true);
   try{
     const card=await api('trips/parse',{uid,text});
     const parts=card.item?.match(/^(.+) × (\d+)/);
     const drop=locations.find(k=>node(k)===card.place);
     modal('顺路池 · 核对任务卡',`<div class="form jform">
       <div class="fields"><label>虚拟菜单<select id="jitem"><option value="">选餐品</option>${opt(Object.fromEntries(config().menu.map(d=>[d,d])),parts?.[1])}</select></label>
       <label class="short">份数<input type="number" min="1" max="3" id="jqty" value="${parts?.[2]||1}"></label></div>
       <div class="fields"><label>取餐点<select id="jp">${opt({canteen:'二食堂',tea:'茶饮站'},'canteen')}</select></label>
       <label>公共交接点<select id="jd"><option value="">选择地点</option>${opt(Object.fromEntries(locations.slice(2).map(k=>[k,node(k)])),drop)}</select></label></div>
       <div class="fields"><label>出餐<input id="jready" type="time" value="12:00"></label><label>最晚送达<input id="jdue" type="time" value="${escape(card.deadline)}"></label></div>
       <label>跑腿费 · 虚拟积分<input type="number" id="jpoints" min="1" max="30" value="${card.points||''}"></label>
       <small>只按上面字段发布，未包含额外口味备注。此时不扣分。</small><div id="jerr" role="alert"></div>${btn('create','确认发布到顺路池','primary')}</div>`)
     draftRev=state.rev
   }catch(e){tell(e.message)}finally{lock(false)}
 }
 function create(){
   const item=$('jitem').value,qty=+$('jqty').value,points=+$('jpoints').value,drop=$('jd').value,pickup=$('jp').value,ready=$('jready').value,deadline=$('jdue').value;
   if(!item||!drop||!Number.isInteger(points)||points<1||points>30||!Number.isInteger(qty)||qty<1||qty>3||!ready||!deadline||ready<'11:30'||deadline>'13:30'||ready>=deadline)return $('jerr').textContent='请补全选项：1–3 份、1–30 分，11:30–13:30 内先出餐再交接。';
   closeDialog();post('create',{item,qty,points,pickup,drop,ready,deadline},draftRev)
 }
 function speak(){
   if(!window.speechSynthesis)return tell('此浏览器不支持语音播报，请查看路线文字。');
   const p=state.busy?trip()?.plan:currentPlan();if(!p)return;
   const wx=(state.busy?trip():result).weather;
   const text=wx.tips.join(' ')+p.steps.slice(state.busy?trip().index:0).map(s=>s.eta+' '+node(s.node)+' '+verbs[s.kind]+s.ids.map(id=>order(id).item).join('、')).join('。');
   const u=new SpeechSynthesisUtterance(text);u.lang='zh-CN';u.onerror=e=>{if(e.error!=='canceled'&&e.error!=='interrupted')tell('未能播报，可查看站点文字。')};
   speechSynthesis.cancel();speechSynthesis.speak(u)
 }
 function handle(el){
   const {j:a,id}=el.dataset;
   if(a==='assist'||a==='voice'){window.speechSynthesis?.cancel();h.ask(a==='voice'?'voice':'chat');return}
   if(a==='back'){confirm=null;closeDialog();return}
   if(a==='profiles'||a==='help'||a==='audit'){closeDialog();({profiles:h.profile,help:h.guide,audit:h.history})[a]();return}
   if(a==='notice')return messages();
   if(a==='me')return me();
   if(!state||busy)return;
   const o=order(id),t=trip(),p=currentPlan();
   const question=()=>h.ask('chat','请解读'+modeNames[mode]+'方案，说明取送顺序、天气和时间余量。');
   switch(a){
    case 'yes':{
     const c=confirm;confirm=null;closeDialog();if(c)post(c.action,c.more,c.rev);break
    }
    case 'plan':plan();break;
    case 'save':case 'mid':saveSettings(a==='mid');break;
    case 'settings':case 'replan':settingsPanel(a==='replan');break;
    case 'pick':mode=el.dataset.mode;draw();break;
    case 'explain':question();break;
    case 'read':speak();break;
    case 'score':modal('匹配度怎么算？','<p>先排除自接、超时、超载、积分不足等不可行订单，再按顺路程度 30、准时余量 25、绕行 15、积分 15、天气 10、合单 5 综合打分。匹配度不是准时概率。</p><p>最快送达优先缩短全程，积分优先看本趟总积分；不同目标可能给出相同方案。</p>');break;
    case 'toggle':{
     const req=prefs.required;
     if(!req.includes(id)&&req.length>=3)return tell('每趟最多合并 3 单。');
     prefs.required=req.includes(id)?req.filter(k=>k!==id):[...req,id];plan(false);break
    }
    case 'clear':prefs.required=[];plan(false);break;
    case 'draft':draft();break;
    case 'create':create();break;
    case 'propose':{
     const cards=p.ids.map(k=>terms(order(k),p.steps.find(s=>s.kind==='drop'&&s.ids.includes(k)).eta)).join('');
     approve('发送 '+p.ids.length+' 单提议？',cards+'<p>只向这些同学提出方案，还需逐人同意和你最后复核。</p>',a,{mode:p.mode,token:result.token},'本人愿意，发送提议');break
    }
    case 'accept':approve('同意这次见面吗？',terms(o)+line('骑士',name(o.rider))+'<p>骑士复核后生效，收餐与转分另行确认。</p>',a,{id},'本人同意约定');break;
    case 'start':approve('复核全部约定',t.plan.ids.map(k=>terms(order(k))).join(''),a,{},'确认约定并出发');break;
    case 'step':{
     const s=t.plan.steps[t.index];
     approve(verbs[s.kind]+' · '+node(s.node),s.ids.map(k=>terms(order(k))).join('')+'<p>'+({pickup:'请逐份核对餐品和单号，分袋取齐后再确认。',drop:'确认已抵达约定地点，由对方当面核对后收餐。',end:'确认抵达自己的目的地。'})[s.kind]+'</p>',a,{index:t.index},'确认'+verbs[s.kind]);break
    }
    case 'receive':approve('当面收餐',terms(o)+'<p>确认本人已当面拿到餐品。此步骤不转积分。</p>',a,{id},'本人已收到');break;
    case 'settle':approve('单独授权转分',terms(o)+line('转给',name(o.rider))+line('我的虚拟积分',state.balance+' → '+(state.balance-o.points)),a,{id},'确认转出 '+o.points+' 积分');break;
    case 'notify':{
     const choices=Object.entries(reasons).filter(([k])=>o.stage==='agreed'||k!=='wait');
     modal('给'+name(o.owner)+'发提醒',choices.map(([k,v])=>btn('preview',`<b>${v}</b><p>${state.notices[k]}</p>`,'notify5',`data-reason="${k}" data-id="${id}"`)).join(''));break
    }
    case 'preview':approve('发送给'+name(o.owner)+'？','<p>'+state.notices[el.dataset.reason]+'</p><small>只通知本单，不更改约定。</small>','notify',{id,reason:el.dataset.reason},'确认发送');break;
    case 'rate':modal('评价这次互助',`<p>${name(o.owner===uid?o.rider:o.owner)} · ${o.item}</p><div class="rank5">${[1,2,3,4,5].map(n=>btn('stars',n+' ★','','data-id="'+id+'" data-stars="'+n+'"')).join('')}</div>`);break;
    case 'stars':approve('提交评价？',line(o.item,el.dataset.stars+' 星'),'rate',{id,stars:+el.dataset.stars},'确认评价');break;
    case 'decline':case 'cancel':approve('撤回整趟提议？','<p>本趟所有订单回到顺路池，积分不变。</p>',a,id?{id}:{},'确认撤回');break;
    case 'withdraw':approve('撤回我的需求？',terms(o),a,{id},'确认撤回');break;
    case 'reset':approve('重置多单演示？','<p>将清空多单记录，恢复示例单和虚拟积分。不会影响单笔订单。活动行程请先完成或撤回。</p>',a,{},'确认重置');break;
    case 'again':session='';draw();plan(false);scrollTo(0,0);break
   }
 }
 document.addEventListener('click',e=>{
   const el=e.target.closest('button[data-j]');if(!el||el.disabled||e.detail>1)return;
   handle(el)
 });
 root.addEventListener('change',e=>{if(e.target.id==='weather5'){weather=e.target.value;remember();plan(false)}});
 $('dialog').addEventListener('cancel',()=>confirm=null);
 window.addEventListener('pagehide',()=>window.speechSynthesis?.cancel());
 document.addEventListener('visibilitychange',()=>{if(document.hidden)window.speechSynthesis?.cancel();else sync()});
 function fill(text){if(!$('wish'))return false;$('wish').value=text;$('wish').scrollIntoView({block:'center'});tell('已填入顺路池草稿，请核对再发布。');return true}
 return {mount,launch,context,apply,fill,get visible(){return visible}}
}
