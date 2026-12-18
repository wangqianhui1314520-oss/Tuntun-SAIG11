import {icon, mount} from './icons.js';
import {createDispatch} from './dispatch.js';


const $ = id => document.getElementById(id);
const safe = v => String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const body = document.body;
const panel = $('panel');
const filter = kind => state.events.filter(m=>m.type===kind);
const user = id => safe(people.get(id)?.name ?? id);
const label = (text,tone='') => `<em class="${tone}">${safe(text)}</em>`;
let config, people=new Map(), state, verdicts, payment, near, requester;
let tab='events', view='', backToList=false, recordIndex=0, page='monitor';
body.classList.toggle('wall',new URLSearchParams(location.search).get('wall')==='1');
mount();

const messages={
  'task.invite':['发出邀请','send'],
  'rule.pass':['规则通过','done','ok'],
  'rule.reject':['规则未通过','close','bad'],
  'offer.decline':['本人婉拒','close','bad'],
  'offer.propose':['提出交接方案','receipt'],
  'offer.accept':['同意交接方案','shield','ok'],
  'deal.confirm':['确认见面与积分','shield','ok'],
  'task.cancel':['取消邀请','close','bad'],
  'meal.picked':['已取到餐','bowl'],
  'meal.arrived':['已到交接点','pin'],
  'points.settle':['已转虚拟积分','coin','ok'],
  'review.submit':['提交评价','spark','ok']
};
const approvals={
  publish:'确认任务并发单', decline:'婉拒本次邀请', propose:'愿意帮带，提交方案',
  accept:'同意交接方案', confirm:'复核地点、时间和积分', pickup:'确认已取餐',
  arrive:'确认已到达', receive:'确认当面收到餐', settle:'授权转出积分',
  rate:'提交评价', cancel:'撤回本单'
};
const stages={
  start:'等待发单',draft:'核对任务卡',matching:'等待同学接单',offered:'待发单人同意',
  accepted:'待接单人复核',agreed:'双方已确认',picked:'已取餐，配送中',
  arrived:'已到达，待交接',received:'已收餐，待转分',settled:'待双方互评',
  done:'互助已完成',empty:'暂无人接单',cancelled:'本单已撤回'
};
const sourceText=s=>s.source ? s.source+(s.orderRef?' · 尾号 '+String(s.orderRef).slice(-4):'') : '校园互助';
const scopeText=s=>s.scope==='campus'?'全校':'附近';
const row=(key,val)=>`<div class="row"><dt>${key}</dt><dd>${val}</dd></div>`;

function heading() {
  const {stage,helper,card,terms,events,reviews}=state;
  const who = helper ? `${user(requester)}与${user(helper)}` : user(requester);
  const when = terms.eta ? safe(terms.eta) : `${safe(card.deadline)} 前`;
  const info={
    start:`${who} · 发单后实时同步筛选与协商进度`,
    draft:`${who}正在核对任务，尚未发出邀请`,
    empty:`等待${who}调整任务，未转出积分`,
    cancelled:`${who} · 虚拟积分保持不变`
  };
  $('status').textContent=(stages[stage]||'同步中')+(stage==='settled'? ` · ${Object.keys(reviews).length}/2`:'');
  $('origin').hidden=!state.source;
  $('origin').textContent=sourceText(state);
  $('number').innerHTML=events.length ? `本单进度<span>${safe(state.taskId)}</span>` : '校园互助 · 实时看板';
  $('summary').innerHTML=info[stage] || `${who} · ${safe(card.item)}<br>${when} · ${safe(card.place)}`;
}

// Every satellite corresponds to a nearby peer; only real rule.pass packets turn it mint.
function radar() {
  const spokes=near.map((id,i)=>{
    const rad=(360*i/near.length-30)*Math.PI/180;
    const x=(64+42*Math.cos(rad)).toFixed(2), y=(64+42*Math.sin(rad)).toFixed(2);
    const verdict=verdicts.get(id)?.type;
    return `<path d="M64 64L${x} ${y}" stroke="#fff" opacity=".27" stroke-dasharray="3 3"/>
      <circle cx="${x}" cy="${y}" r="7.5" fill="white" opacity=".17"/>
      <circle cx="${x}" cy="${y}" r="4" fill="${verdict==='rule.pass'?'#65ffd1':'#fff'}" opacity="${!verdict?'.8':verdict==='rule.pass'?1:'.4'}"/>`;
  }).join('');
  $('radar').innerHTML=`<svg viewBox="0 0 128 128" fill="none">
    <circle cx="64" cy="64" r="80" fill="white" opacity=".048"/>
    <circle cx="64" cy="64" r="61" fill="white" opacity=".065"/>
    <circle cx="64" cy="64" r="42" stroke="white" stroke-opacity=".32" fill="white" fill-opacity=".055"/>
    ${spokes}<circle cx="64" cy="64" r="23" fill="white" opacity=".19"/>
    <circle cx="64" cy="64" r="18" fill="white"/>
    <path d="M54 65h5l3-7 4 12 3-7 1 2h4" stroke="#6860d7" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.3"/>
  </svg>`;
}
function peerStatus(id) {
  const verdict=verdicts.get(id);
  if(!verdict) return label('未邀请');
  if(verdict.type==='rule.reject')return label('已筛除');
  if(!state.results[id]?.ok)return label('已婉拒');
  if(state.stage==='cancelled')return label('已撤回');
  if(state.helper && state.helper!==id)return label('已释放');
  if(state.helper===id) return label(state.stage==='done'?'已完成':['offered','accepted'].includes(state.stage)?'已提议':'已接单','green');
  return label('待本人','blue');
}
function peers() {
  return near.map(id=>{
    const person=people.get(id),verdict=verdicts.get(id);
    const reason=state.results[id]?.reason || `${person.building} · 最少 ${person.minPoints} 积分 · 可带 ${person.capacity} 份`;
    const tint=verdict?verdict.type==='rule.pass':person.capacity>1;
    return `<div class="peer"><span class="mascot ${tint?'mint':''}" aria-hidden="true"></span>
      <div><b>${user(id)}</b><small>${safe(person.distance)} m</small><p>${safe(reason)}</p></div>${peerStatus(id)}</div>`;
  }).join('');
}
function transfer() {
  if(payment)return label(`已转 ${payment.body.points} 积分`,'green');
  if(state.stage==='received')return label(`待转 ${state.terms.points} 积分`,'orange');
  if(['cancelled','empty'].includes(state.stage))return label('未转出');
  if(state.helper)return `方案 ${safe(state.terms.points)} 分 ${label('未转出')}`;
  if(state.events.length)return `上限 ${safe(state.card.points)} 分 ${label('未转出')}`;
  return label('未转出');
}
function ledger() {
  const {terms,helper,balances,card}=state;
  return `<p class="intro">仅使用虚拟积分。收餐与转积分分别由发单人确认。</p><dl>
    ${row('转分状态',transfer())}
    ${state.events.length?row('任务上限',`${safe(card.points)} 积分`):''}
    ${helper ? row('交接方案',`${safe(terms.eta)} · ${safe(terms.place)}`):''}
    ${helper ? row('方案积分',`${safe(terms.points)} 积分`):''}
    ${row('发单人 · '+user(requester),`${balances[requester]} 分`)}
    ${helper ? row('接单人 · '+user(helper),`${balances[helper]} 分`):''}
    ${helper ? row('双方合计',`${balances[helper]+balances[requester]} 分`):''}
    ${row('全体合计',`${Object.values(balances).reduce((sum,n)=>sum+n,0)} 分`)}
    </dl><p class="note">${payment ? `已由${user(requester)}授权，向${user(helper)}转出 ${safe(payment.body.points)} 虚拟积分。`:'尚未产生转分流水。'}</p>`;
}

function empty() {
  const isMsg=tab==='events';
  return `<div class="empty">
    <svg aria-hidden="true" viewBox="0 0 110 62" fill="none">
      <ellipse cx="55" cy="53" rx="43" ry="6" fill="#eef0fa"/>
      <circle cx="56" cy="32" r="30" fill="#f3f2ff"/>
      <rect x="28" y="8" width="49" height="36" rx="6" fill="#dcdafb" transform="rotate(-9 53 26)"/>
      <path d="M35 18q0-5 5-5h36q5 0 5 5v22q0 5-5 5H61l-8 7v-7H40q-5 0-5-5Z" fill="white" stroke="#9f9aed" stroke-width="2" stroke-linejoin="round"/>
      <path d="M45 25h25M45 33h15" stroke="#a5a0ec" stroke-width="3" stroke-linecap="round"/>
      <circle cx="81" cy="42" r="10" fill="#7c79e6"/>
      <path d="M76 43h3l1.5-5 2 7 2-4H86" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M18 22h8m-4-4v8m63-16h7m-3.5-3.5v7" stroke="#a7a2ee" stroke-width="2.4" stroke-linecap="round"/>
    </svg>
    <strong>${isMsg?'暂无协同消息':'暂无主人确认'}</strong>
    <p>${isMsg?'发单后，点击消息可查看原始 JSON':'主人亲自确认的操作会按顺序留档'}</p>
  </div>`;
}
function entries(full=false) {
  const list=state[tab], msg=tab==='events';
  if(!list.length)return empty();
  return list.slice(full?0:-10).reverse().map((r,i)=>{
    const idx=list.length-1-i;
    const [title,glyph,tone='']=msg?(messages[r.type]||[r.type,'send']):[approvals[r.action],'shield','ok'];
    const who=msg?`${user(r.from)} ${icon('arrow',13)} ${user(r.to)}`:`${user(r.owner)} · ${r.owner===requester?'发单方':'帮带方'}`;
    const stamp=msg?new Date(r.at).toLocaleTimeString('zh-CN',{hour12:false}):`第 ${idx+1} 次`;
    return `<button class="entry" data-index="${idx}">
      <span class="badge ${tone}">${icon(glyph,17)}</span>
      <span><b>${safe(title)}</b><span class="who">${who}</span></span>
      <span class="stamp">${stamp}<small>${msg?safe(r.type):'v'+safe(r.rev)}</small></span>
      ${icon('right',15)}
    </button>`;
  }).join('');
}
function drawLog() {
  document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tab===tab));
  $('all').disabled=!state?.[tab]?.length;
  $('log').innerHTML=state?entries():empty();
}
function openPanel(next, index, inPanel=false) {
  view=next; recordIndex=index; backToList=inPanel;
  drawPanel();
  if(!panel.open)panel.showModal();
  $('detail').scrollTop=0;
}
function drawPanel(){
  let title,content;
  if(view==='rules'){
    title='规则筛选';
    content=`<p class="intro">${scopeText(state)} ${near.length} 位 · ${state.events.length?'通过规则只代表可询问本人，不等于已接单。':'当前展示同学的预设规则，尚未发送邀请。'}</p>${peers()}`;
  } else if(view==='ledger'){
    title='虚拟积分明细';
    content=ledger();
  } else if(view==='log'){
    title=(tab==='events'?'A2A 消息':'主人确认记录')+' · '+state[tab].length;
    content='<p class="intro">最新在前 · 点击记录查看原始 JSON</p>'+entries(true);
  } else if(view==='record'){
    const row=state[tab][recordIndex], msg=tab==='events';
    title=msg?'协议消息 · JSON':'主人确认 · JSON';
    const detail=msg?`${user(row.from)} → ${user(row.to)} · ${safe(messages[row.type]?.[0]||row.type)}`:`${user(row.owner)} · ${safe(approvals[row.action])}`;
    content=`<p class="intro">${detail}</p><pre>${safe(JSON.stringify(row,null,2))}</pre>`;
  } else return;
  panel.querySelector('[data-back]').hidden=!backToList;
  $('dialogTitle').textContent=title;
  $('detail').innerHTML=content;
}
function render(s) {
  if(state && state.taskId!==s.taskId){
    if(page==='monitor')panel.close();
    tab='events';
  }
  state=s;
  requester=s.requester||'s01';
  near=s.near||config.near;
  verdicts=new Map(s.events.filter(m=>m.type==='rule.pass'||m.type==='rule.reject').map(m=>[m.from,m]));
  payment=filter('points.settle')[0];
  const invited=filter('task.invite').length, passed=filter('rule.pass').length;
  const segments=near.length>8?'':near.map(id=>`<i class="${verdicts.get(id)?.type.split('.')[1]||''}"></i>`).join('');
  $('online').textContent=s.online;
  $('invites').textContent=invited;
  $('passes').textContent=passed;
  $('actions').textContent=s.approvals.length;
  $('approveCount').textContent=s.approvals.length;
  $('msgCount').textContent=s.events.length;
  $('rules').innerHTML=`<span class="segments" aria-hidden="true">${segments}</span>`+
    (invited?`${scopeText(s)} · ${passed} 通过 · ${filter('rule.reject').length} 筛除`:`${scopeText(s)} ${near.length} 位 · 未邀请`);
  $('transfer').innerHTML=transfer();
  $('people').innerHTML=peers();
  document.querySelectorAll('.check').forEach(b=>b.disabled=false);
  heading(); radar(); drawLog();
  if(panel.open && view!=='record')drawPanel();
  Object.assign(body.dataset,{stage:s.stage,taskId:s.taskId,rev:s.rev});
}

document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(b.hasAttribute('data-close'))panel.close();
  if(b.hasAttribute('data-back'))openPanel('log');
  if(b.dataset.tab){tab=b.dataset.tab; drawLog()}
  if(b.dataset.view)openPanel(b.dataset.view);
  if(b.dataset.index!==undefined)openPanel('record',Number(b.dataset.index),panel.open);
});
$('export').addEventListener('click',()=>{
  if(!state || !body.classList.contains('live'))return;
  download(state,`豚豚运营-${state.taskId}-v${state.rev}.json`);
});
function download(data,filename){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}));
  a.download=filename;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}

async function read(path,payload,wait=3500) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),wait);
  try{
    const options={cache:'no-store',signal:controller.signal,redirect:'error'};
    if(payload!==undefined)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const response=await fetch(path,options);
    const result=await response.json();
    if(!response.ok || result.error)throw new Error(result.error||'同步失败');
    return result;
  } catch(e){
    if(e.name==='AbortError')throw new Error('请求超时，请刷新核对结果。');
    if(e.name==='TypeError'||e.name==='SyntaxError')throw new Error('请确认本机演示服务已启动。');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
function connection(ok) {
  if(body.classList.contains(ok?'live':'offline'))return;
  body.classList.toggle('live',ok);
  body.classList.toggle('offline',!ok);
  $('connection').textContent=ok?'在线 · 订单只读':'离线 · 订单只读';
  $('export').disabled=!ok;
  $('warning').hidden=ok;
  $('warning').textContent=ok?'':(state?'已断开，以下为上次同步的快照，正在重连…':'正在尝试连接本机演示服务…');
}
async function poll() {
  try {
    if(!config){
      config=await read('/api/config');
      people=new Map(config.people.map(p=>[p.id,p]));
    }
    const query=state?'?'+new URLSearchParams({rev:state.rev,taskId:state.taskId}):'';
    const result=await read('/api/state'+query);
    if(result.taskId)render(result);
    else if(result.online!==state.online){
      state.online=result.online; $('online').textContent=result.online;
    }
    connection(true);
  } catch {
    connection(false);
  } finally {
    setTimeout(poll,550);
  }
}
poll();

// 导航只切换显示。订单始终只读，资料和配置的写入与订单通道分离。
function go(next){
  page=next;
  document.querySelectorAll('nav button').forEach(b=>{
    if(b.dataset.page===page)b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('[data-screen]').forEach(s=>s.hidden=s.id!==page);
  $('export').hidden=page!=='monitor';
  showDispatch(page==='dispatch');
  $('apiKey').value='';
  window.scrollTo(0,0);
  if(page==='history'||page==='risk')loadRecords();
  if(page==='library'){loadKnowledge();loadAI()}
  if(page==='ai')loadAI();
}
document.querySelector('nav').addEventListener('click',e=>{
  const b=e.target.closest('[data-page]');
  if(b)go(b.dataset.page);
});
$('openLibrary').onclick=()=>go('library');
function notice(id,message='',bad=false){
  const target=$(id);
  target.textContent=message;
  target.hidden=!message;
  target.classList.toggle('error',bad);
}
function fill(id,choices){
  const select=$(id), current=select.value;
  select.length=1;
  choices.forEach(([val,label])=>select.add(new Option(label,val)));
  if(choices.some(([val])=>val===current))select.value=current;
}
const noData=text=>`<p class="blank">${safe(text)}</p>`;
const dateText=at=>new Date(at).toLocaleString('zh-CN',{hour12:false});
const match=(query,values)=>values.join(' ').toLowerCase().includes(query.trim().toLowerCase());
const nameOf=id=>people.get(id)?.name||id;

// 历史快照与风控事件独立刷新：风控拦截不会改变当前订单版本。
const riskLabels={duplicate:'重复外卖单号',transfer:'代接或转包',diversion:'站外引流',order:'外卖单号异常',self:'自己接单'};
fill('riskKind',Object.entries(riskLabels));
let orders=[], risks=[], filtered=[], syncing=false, recordsReady=false;
const paidPoints=o=>['settled','done'].includes(o.stage)?Number(o.terms?.points||0):0;
function drawHistory(){
  const stage=$('historyStage').value, source=$('historySource').value;
  filtered=orders.filter(o=>(!stage||o.stage===stage)&&(!source||(o.source||'校园互助')===source)
    &&match($('historySearch').value,[o.taskId,sourceText(o),o.card?.place,o.card?.item,nameOf(o.requester),nameOf(o.helper)]));
  $('histTotal').textContent=filtered.length;
  $('histDone').textContent=filtered.filter(o=>o.stage==='done').length;
  $('histExternal').textContent=filtered.filter(o=>o.source).length;
  $('histPoints').textContent=filtered.reduce((n,o)=>n+paidPoints(o),0);
  $('historyExport').disabled=!filtered.length;
  $('historyList').innerHTML=filtered.map((o,i)=>`
    <button class="historyRow" data-order="${i}">
      <span class="badge">${icon(o.source?'receipt':'bowl')}</span>
      <span class="desc"><b>${safe(o.card?.item||'未选餐品')}</b>
        <small>${user(o.requester)} → ${o.helper?user(o.helper):'未接单'} · ${safe(sourceText(o))}</small>
        <small>${safe(dateText(o.at))} · ${safe(o.taskId)}</small></span>
      ${label(stages[o.stage]||o.stage,o.stage==='done'?'green':'')}
      ${icon('right',15)}
    </button>`).join('')||noData(orders.length?'没有符合筛选条件的记录':'暂无历史订单，当前进度可在实时运营中查看。');
}
function drawRisk(){
  const kind=$('riskKind').value;
  $('riskCount').textContent=`累计拦截 ${risks.length} 次`;
  $('riskList').innerHTML=risks.filter(r=>!kind||kind===r.kind).map(r=>`
    <article class="riskRow">
      <div>${label(riskLabels[r.kind]||r.kind,'orange')} <small>${safe(dateText(r.at))}</small></div>
      <p>${safe(r.reason)}</p>
      <small>${user(r.owner)||'匿名'} · ${safe(approvals[r.action]||({parse:'解析需求',supplement:'补充需求'})[r.action]||r.action)} · ${safe(r.taskId)}</small>
    </article>`).join('')||noData(kind?'尚无此类拦截':'暂无拦截记录，规则持续生效中。');
}
async function loadRecords(){
  if(syncing)return;
  syncing=true;
  try{
    const data=await read('/api/records');
    if(!recordsReady||JSON.stringify([data.orders,data.risks])!==JSON.stringify([orders,risks])){
      orders=data.orders; risks=data.risks;
      fill('historyStage',[...new Set(orders.map(o=>o.stage))].map(s=>[s,stages[s]||s]));
      fill('historySource',[...new Set(orders.map(o=>o.source||'校园互助'))].map(s=>[s,s]));
      drawHistory(); drawRisk();
      recordsReady=true;
    }
  }catch(e){
    recordsReady=false;
    $('historyExport').disabled=true;
    $('historyList').innerHTML=$('riskList').innerHTML=noData('记录暂未同步，正在重试…');
  }finally{syncing=false}
}
setInterval(()=>{if(!document.hidden&&(page==='history'||page==='risk'))loadRecords()},3000);
$('historySearch').oninput=drawHistory;
$('historyStage').onchange=$('historySource').onchange=drawHistory;
$('riskKind').onchange=drawRisk;
$('historyExport').onclick=()=>{if(recordsReady&&filtered.length)download(filtered,'豚豚历史订单.json')};
$('historyList').onclick=e=>{
  const btn=e.target.closest('[data-order]');
  if(!btn)return;
  const o=filtered[Number(btn.dataset.order)], card=o.card||{}, terms=o.terms||{};
  view='history';
  panel.querySelector('[data-back]').hidden=true;
  $('dialogTitle').textContent='历史订单 · '+(stages[o.stage]||o.stage);
  $('detail').innerHTML=`<dl>
    ${row('任务号',safe(o.taskId))}
    ${row('记录时间',safe(dateText(o.at)))}
    ${row('订单来源',safe(sourceText(o)))}
    ${row('邀请范围',scopeText(o))}
    ${row('发单人',user(o.requester))}
    ${row('帮带人',user(o.helper)||'—')}
    ${row('餐品',safe(card.item)||'—')}
    ${row('交接点',safe(terms.place||card.place)||'—')}
    ${row('最晚送达',safe(card.deadline)||'—')}
    ${row('协商时间',safe(terms.eta)||'—')}
    ${row('预算上限',safe(card.points)||'—')}
    ${row('已转积分',paidPoints(o)+' 分')}
    ${Object.entries(o.reviews||{}).map(([uid,r])=>row(user(uid)+' 的评价',safe(r.stars)+' 星 · '+safe(r.tag))).join('')}
    </dl>`;
  panel.showModal();
  $('detail').scrollTop=0;
};

// 知识库：原文仅用于本轮整理，确认前的草稿留在本页面。
let published=[], editing=null, writing=false, kbVersion=0;
function drawKB(){
  const topic=$('kbTopic').value, query=$('kbSearch').value;
  const matches=published.filter(i=>(!topic||i.category===topic)
    &&match(query,[i.title,i.content,i.category,i.source,...i.tags]));
  $('kbCount').textContent=`已发布 ${published.length} 条 · 当前显示 ${matches.length} 条`;
  $('kbList').innerHTML=matches.map(i=>`
    <article class="knowledge">
      <div>${label(i.category,'blue')} <b>${safe(i.title)}</b></div>
      <p>${safe(i.content)}</p>
      <div class="tags">${i.tags.map(t=>'<span>#'+safe(t)+'</span>').join('')}</div>
      <div class="inline">
        <small>来源 · ${safe(i.source)}</small>
        <button data-edit="${safe(i.id)}">编辑</button>
        <button data-delete="${safe(i.id)}" class="danger">删除</button>
      </div>
    </article>`).join('')||noData(published.length?'未找到匹配的词条':'还没有已发布的词条。');
}
function updateKB(data,reset=false){
  published=data.items;
  if(reset){$('kbSearch').value=''; $('kbTopic').value=''}
  fill('kbTopic',[...new Set(published.map(i=>i.category))].map(t=>[t,t]));
  drawKB();
}
async function loadKnowledge(){
  if(writing)return;
  const version=++kbVersion;
  notice('kbNote');
  try{
    const result=await read('/api/kb');
    if(version===kbVersion)updateKB(result);
  }catch(e){if(version===kbVersion)notice('kbNote',e.message,true)}
}
$('kbRefresh').onclick=loadKnowledge;
$('kbSearch').oninput=$('kbTopic').onchange=drawKB;
$('raw').oninput=()=>{$('charCount').textContent=$('raw').value.length};
function importText(text,source){
  $('raw').value=text;
  $('raw').oninput();
  $('source').value=source;
  notice('intakeNote');
}
$('example').onclick=()=>importText(
  '午餐窗口：二食堂南侧窗口中午 12:00 开始取餐。\n图书馆交接：雨天请在图书馆东门雨棚下等候。\n午餐窗口：二食堂南侧窗口中午 12:00 开始取餐。',
  '虚构校园 · 午餐服务通知');
$('browse').onclick=()=>$('file').click();
$('file').onchange=async e=>{
  const file=e.target.files[0];
  if(!file)return;
  e.target.value='';
  if(!/\.(txt|md|csv|json)$/i.test(file.name)||file.size>49152)
    return notice('intakeNote','请选择 48 KiB 以内的 TXT、MD、CSV 或 JSON 文件。',true);
  try{
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    if(!text.trim()||text.length>12000)return notice('intakeNote','文件内容须为 1–12000 字。',true);
    importText(text,file.name.slice(-80));
    notice('intakeNote','文件已读取，请核对内容后开始整理。');
  }catch{notice('intakeNote','文件读取失败，请确认文件使用 UTF-8 编码。',true)}
};
function preview(items,mode){
  editing=items[0].id??null;
  $('intake').hidden=$('example').hidden=true;
  $('preview').hidden=false;
  const type=mode==='deepseek'?'DeepSeek V4.1 Flash 分类':'手动编辑';
  $('previewTitle').textContent=editing?'编辑已发布词条':`${type} · 去重后 ${items.length} 条待确认`;
  $('drafts').innerHTML=items.map((item,index)=>`
    <fieldset>
      <legend><label><input class="pick" type="checkbox" checked> 发布第 ${index+1} 条</label></legend>
      <label>标题<input class="title" maxlength="64" value="${safe(item.title)}"></label>
      <label>正文<textarea class="content" rows="3" maxlength="600">${safe(item.content)}</textarea></label>
      <div class="inline">
        <label>分类<input class="category" maxlength="20" value="${safe(item.category)}"></label>
        <label>来源<input class="from" maxlength="80" value="${safe(item.source)}"></label>
      </div>
      <label>标签 · 最多 6 个，用逗号分隔<input class="keywords" maxlength="120" value="${safe(item.tags.join('，'))}"></label>
    </fieldset>`).join('');
  notice('publishNote');
  if(page==='library')window.scrollTo(0,0);
}
function discard(){
  editing=null;
  $('preview').hidden=true;
  $('intake').hidden=$('example').hidden=false;
  $('drafts').replaceChildren();
  notice('intakeNote');
}
$('discard').onclick=discard;
function busyKB(busy){
  writing=busy;
  ++kbVersion;
  document.querySelectorAll('#intake input,#intake button,#raw,#example,#preview button,#kbRefresh,#drafts fieldset')
    .forEach(el=>el.disabled=busy);
}
$('intake').onsubmit=async e=>{
  e.preventDefault();
  if(writing)return;
  busyKB(true);
  notice('intakeNote','正在提取、分类并与已发布内容去重…');
  try{
    const data=await read('/api/kb/organize',{source:$('source').value.trim()||'手动录入',text:$('raw').value},45000);
    if(data.items.length&&data.mode!=='deepseek')throw new Error('未收到 DeepSeek 的分类结果，请检查 AI 配置后重试。');
    if(data.items.length)preview(data.items,data.mode);
    else notice('intakeNote','未发现新内容，请检查资料格式或是否已发布。');
  }catch(e){notice('intakeNote',e.message,true)}
  finally{busyKB(false)}
};
$('preview').onsubmit=async e=>{
  e.preventDefault();
  if(writing)return;
  const items=[];
  for(const field of $('drafts').querySelectorAll('fieldset')){
    if(!field.querySelector('.pick').checked)continue;
    const get=cls=>field.querySelector('.'+cls).value.trim();
    items.push({id:editing,title:get('title'),content:get('content'),category:get('category'),
      source:get('from'),tags:get('keywords').split(/[,，;；、]/).map(t=>t.trim()).filter(Boolean)});
  }
  if(!items.length)return notice('publishNote','请勾选需要发布的词条。',true);
  busyKB(true);
  try{
    const data=await read('/api/kb/save',{items});
    if(!editing)importText('','');
    discard();
    updateKB(data,true);
    notice('intakeNote',`已发布 ${items.length} 条，现可供 AI 检索。`);
    if(page==='library')window.scrollTo(0,0);
  }catch(e){notice('publishNote',e.message,true)}
  finally{busyKB(false)}
};
$('kbList').onclick=async e=>{
  const button=e.target.closest('button');
  if(!button||writing)return;
  const item=published.find(i=>i.id===Number(button.dataset.edit||button.dataset.delete));
  if(!item)return;
  if(button.hasAttribute('data-edit')){
    if(!$('preview').hidden&&!confirm('放弃正在核对的草稿，改为编辑此词条？'))return;
    preview([item]);
    return;
  }
  if(!confirm(`确定删除「${item.title}」？删除后将不再供 AI 检索。`))return;
  busyKB(true);
  try{
    updateKB(await read('/api/kb/delete',{id:item.id}));
    if(item.id===editing)discard();
    notice('kbNote','词条已删除。');
  }catch(e){notice('kbNote',e.message,true)}
  finally{busyKB(false)}
};

// 密钥只用于发给本机同源服务的 POST。状态栏不展示密钥或远端原始响应。
let aiBusy=false, configured=false, shared=false;
function lockAI(busy){
  aiBusy=busy;
  $('saveKey').disabled=$('aiRefresh').disabled=$('apiKey').disabled=busy;
  $('removeKey').disabled=busy||(!configured&&!shared);
  $('testKey').disabled=busy||!configured;
}
function aiStatus(data){
  configured=Boolean(data.configured);
  shared=data.shared===true;
  $('sharedInfo').hidden=!shared;
  $('removeKey').textContent=shared?'断开共享':'移除密钥';
  $('modelName').textContent='DeepSeek V4.1 Flash · '+(data.model||'deepseek-flash');
  $('keyState').innerHTML=!configured?label('未配置 · AI 暂停','orange'):
    data.verified===true?label('已验证 · 云端','green'):label('已配置 · 未验证','blue');
  $('organizerMode').textContent=configured?
    '整理时会向 DeepSeek V4.1 Flash 发送标题和正文，请先核对资料。':
    '请先到「AI 配置」保存密钥并测试连接，再进行云端整理。';
  const last=configured&&data.last;
  const time=new Date(last?.at);
  const parts=last?['最近成功请求',last.model,Number.isInteger(last.tokens)?last.tokens+' tokens':'',
    Number.isNaN(time.getTime())?'':time.toLocaleString('zh-CN',{hour12:false})].filter(Boolean):[];
  $('lastCall').textContent=parts.join(' · ');
  $('lastCall').hidden=!last;
}
async function loadAI(){
  if(aiBusy)return;
  lockAI(true);
  notice('aiNote');
  try{aiStatus(await read('/api/ai/status'))}
  catch{
    $('keyState').textContent='状态未知';
    $('modelName').textContent='DeepSeek V4.1 Flash';
    $('lastCall').hidden=true;
    $('organizerMode').textContent='云端配置状态未知。整理时会向 DeepSeek 发送标题和正文。';
    notice('aiNote','查询失败，请重试。',true);
  }finally{lockAI(false)}
}
async function changeKey(key){
  if(aiBusy)return;
  lockAI(true);
  $('apiKey').value='';
  try{
    const result=await read('/api/ai/key',{key});
    const detached=shared&&!key;
    aiStatus(result);
    notice('aiNote',result.configured?'配置已保存，请测试连接。':
      detached?'本版已断开共享，V4.1 云端会话未受影响。':'已移除。云端对话与整理已暂停。');
  }catch{
    notice('aiNote','配置未确认。请检查密钥格式和服务状态，再查询状态。',true);
  }finally{lockAI(false)}
}
$('aiRefresh').onclick=loadAI;
$('keyForm').onsubmit=e=>{
  e.preventDefault();
  const key=$('apiKey').value.trim();
  if(!/^sk-[a-zA-Z0-9_-]{16,147}$/.test(key))return notice('aiNote','请输入以 sk- 开头、总长 19–150 字符的密钥。',true);
  changeKey(key);
};
$('removeKey').onclick=()=>{
  const text=shared?'断开本版共享？本版云端功能将暂停，V4.1 不受影响。':'移除当前服务的密钥？云端对话与知识整理将暂停。';
  if(confirm(text))changeKey('');
};
$('testKey').onclick=async()=>{
  if(aiBusy)return;
  lockAI(true);
  notice('aiNote','正在向 DeepSeek 测试连接…');
  try{
    const data=await read('/api/ai/test',{},40000);
    if(!data.ok||!data.verified||!data.configured)throw new Error('尚未验证 DeepSeek V4.1 Flash 回复，请查询状态后重试。');
    aiStatus({...data,shared:data.shared??shared});
    notice('aiNote',data.message||'已验证 DeepSeek V4.1 Flash 回复。');
  }catch(e){
    $('keyState').innerHTML=label('验证失败','orange');
    notice('aiNote',e.message||'连接验证失败，请检查网络、密钥或账户额度。',true);
  }finally{lockAI(false)}
};
window.addEventListener('pagehide',()=>{$('apiKey').value=''});
const showDispatch=createDispatch({read,download,safe});
const startTab=new URLSearchParams(location.search).get('tab');
if (Array.from(document.querySelectorAll('nav [data-page]')).some(b=>b.dataset.page===startTab)) go(startTab);
