// 顺路池与单单演示各自有独立版本号、虚拟积分与消息。调度看板只发 GET。
import {icon} from './icons.js';

const stages = {
  open:'待接单', offered:'待本人同意', accepted:'已同意', agreed:'待取餐', picked:'配送中',
  arrived:'待交接', received:'待结算', settled:'待互评', done:'已完成', withdrawn:'已撤回'
};
const modes = {smooth:'最顺路', points:'积分优先', fast:'最快送达'};
const kind = {pickup:'取餐', drop:'交接', end:'终点'};
const actions = {
  create:'核对发单', propose:'提交整趟提议', accept:'同意交接安排', decline:'婉拒行程',
  start:'确认出发', cancel:'撤回整趟提议', step:'确认到站', notify:'发送提醒',
  receive:'当面收餐', settle:'授权转积分', rate:'提交评价', withdraw:'撤回发单'
};
const packets = {
  'batch.propose':'提议拼单', 'batch.accept':'同意交接', 'batch.decline':'婉拒提议',
  'batch.release':'释放订单', 'route.confirm':'确认出发', 'delivery.update':'更新进度',
  'weather.alert':'天气提醒', 'delay.predict':'时效提醒', 'delivery.receive':'确认收餐',
  'points.settle':'积分结算', 'review.submit':'提交评价'
};
const stamp = at => new Date(at).toLocaleTimeString('zh-CN',{hour12:false});
const paid = o => o.stage==='settled' || o.stage==='done';
const sum = list => list.filter(paid).reduce((n,o)=>n+o.points,0);
const $ = id => document.getElementById(id);
const blank = message => '<p class="d-blank">'+message+'</p>';
const row = (key,value) => '<div class="row"><dt>'+key+'</dt><dd>'+value+'</dd></div>';

export function createDispatch({read,download,safe}) {
  let snapshot, graph, names, alerts=[], active=false, request=0, timer, pool='all', feed='events';
  const user = uid => safe(names[uid] || uid);
  const place = key => safe(graph.nodes[key]?.name || key);
  const current = () => snapshot.orders.filter(o=>snapshot.trip?.plan.ids.includes(o.id));
  const panel = $('dispatchDetail');
  $('dPlan').open=matchMedia('(min-width:900px)').matches;
  const turns = () => feed==='alerts'?alerts:snapshot[feed];
  const stage = o => {
    const tone=paid(o)?'green':o.stage==='open'||o.stage==='withdrawn'?'':o.stage==='offered'?'orange':'blue';
    return `<em class="${tone}">${safe(stages[o.stage]||o.stage)}</em>`;
  };
  const mark = (attr,val) => $('dispatch').querySelectorAll('['+attr+']')
    .forEach(b=>b.setAttribute('aria-pressed',b.getAttribute(attr)===val));

  function overview() {
    const {trip:t, orders, balances}=snapshot;
    const batch=current();
    const accepted=batch.filter(o=>o.stage!=='offered').length;
    const waiting=batch.find(o=>o.stage==='arrived');
    const count = orders.filter(o=>o.stage==='open').length;
    const status = {
      waiting:'待同意 '+accepted+'/'+batch.length, ready:'待确认出发',
      active:waiting?'等待交接':'配送中', finished:'待完成结算与互评', done:'本趟已完成'
    };
    const total = Object.values(balances).reduce((a,b)=>a+b,0);
    $('dStage').innerHTML = t ? user(t.rider)+' · '+safe(status[t.stage]) : '等待骑士提议';
    $('dMetrics').innerHTML = [
      [count,'池内待接'],[batch.length,'本趟订单'],[orders.filter(o=>o.stage==='done').length,'本轮完成'],[sum(orders),'已转积分']
    ].map(([n,label])=>'<div><strong>'+n+'</strong>'+label+'</div>').join('');
    window.drawCampus($('dispatchMap'),graph,t?.plan,t?.index);
    $('dPlan').hidden=!t;
    if (!t) {
      $('dProgress').innerHTML = `
        <div class="d-brief">${icon('route')}<div><b>当前没有在途行程</b>
        <p>骑士提交方案后，同步路线、天气与到站进度。</p></div></div>
        <p class="d-funds">共 ${total} 虚拟积分 · 与单笔互助独立计分</p>`;
      return;
    }
    const {plan,weather:wx,index}=t;
    const last=plan.steps[index-1], next=plan.steps[index];
    const where=place(last?.node || t.prefs.start);
    const message=waiting ? '等待当面收餐 · '+place(waiting.drop) :
      next ? '下一站 · '+place(next.node)+' '+kind[next.kind]+' '+safe(next.eta) :
      '已抵达终点 · '+where;
    const latest=alerts.findLast(a=>a.taskId.startsWith(t.id+'-'));
    $('dProgress').innerHTML = `
      <div class="d-brief">${icon('pin',19)}<div>
        <b>${message}</b>
        <p>${next?'当前 '+where+'　':''}${safe(modes[plan.mode])} · ${plan.meters} m · 预计 ${plan.minutes} 分钟</p>
      </div></div>
      <div class="d-weather">
        <b>${safe(wx.label)}　${safe(wx.temp)}°C</b>
        ${wx.live ? '<a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · 武汉市估计 '+safe(wx.at) : '模拟天气'} · 规划时
        <p>${safe(wx.tips.join(' '))}</p>
      </div>
      ${latest?`<button class="d-latest" data-latest>
        <b>最新提醒 · ${safe(latest.body.id)}</b> ${safe(latest.body.text)}${icon('right',15)}</button>`:''}
      <p class="d-funds">本趟已转 ${sum(batch)} / ${plan.points} 分 · 本轮共 ${total} 虚拟积分</p>`;
    $('dVisited').textContent=`已到 ${index} / ${plan.steps.length} 站`;
    $('dSteps').innerHTML=plan.steps.map((s,i)=>`<li class="${i<index?'d-done':i===index?'d-next':''}">
        <span>${i<index?icon('done',14):i+1}</span>
        <div><b>${kind[s.kind]} · ${place(s.node)}</b><small>${safe(s.ids.join('、'))}</small></div>
        <time>计划 ${safe(s.eta)}</time></li>`).join('');
  }

  function orders() {
    mark('data-pool',pool);
    const ids = new Set(snapshot.trip?.plan.ids);
    const list = pool==='route'?current():snapshot.orders.filter(o=>pool==='all'||o.stage==='open');
    list.sort((a,b)=>Number(ids.has(b.id))-Number(ids.has(a.id)));
    $('dOrders').innerHTML=list.map(o=>`
      <button class="d-order" data-packet-order="${safe(o.id)}">
        <span class="d-code ${ids.has(o.id)?'d-highlight':''}">${safe(o.id)}</span>
        <span class="d-summary"><b>${safe(o.item)}${o.qty>1?' ×'+o.qty:''}</b> · ${user(o.owner)}
          <small>${place(o.pickup)}→${place(o.drop)} <time>${safe(o.eta||o.deadline)}${o.eta?'到':'前'}</time></small>
        </span>
        <span class="d-money">${stage(o)}<small>${paid(o)?'已转 ':''}${o.points} 分</small></span>${icon('right',14)}
      </button>`).join('') || blank(pool==='route'?'尚无已提交的行程':'暂无符合条件的订单');
  }

  function audit() {
    const events=feed!=='approvals', list=turns();
    mark('data-feed',feed);
    $('dEventCount').textContent=snapshot.events.length;
    $('dApproveCount').textContent=snapshot.approvals.length;
    $('dAlertCount').textContent=alerts.length;
    $('dLog').innerHTML=list.slice().reverse().map((m,i)=>{
      const who=events?user(m.from)+' → '+user(m.to):user(m.uid);
      const id=events?m.body.id:m.id||m.ids?.join('、')||'整趟';
      const title=events?packets[m.type]||m.type:actions[m.action]||m.action;
      return `<button class="d-entry" data-packet="${list.length-1-i}">
        <span class="badge ${events?'':'ok'}">${icon(events?'send':'shield',16)}</span>
        <span class="d-summary"><b>${safe(title)}</b> · ${safe(id)}<small>${who}　${safe(stamp(m.at))}</small>
          ${feed==='alerts'?'<small>'+safe(m.body.text)+'</small>':''}</span>
        <span class="d-wire">${safe(events?m.type:m.action)}</span>${icon('right',14)}
      </button>`;
    }).join('') || blank(feed==='alerts'?'暂无天气或时效提醒':events?'提议后显示 A2A 消息':'暂无主人确认记录');
  }
  function detail(title,html) {
    $('dTitle').textContent=title;
    $('dDetail').innerHTML=html;
    panel.showModal();
    $('dDetail').scrollTop=0;
  }
  function showOrder(o) {
    const {balances}=snapshot;
    const amount=o.points+' 虚拟积分';
    const reviews=Object.entries(o.reviews).map(([id,stars])=>row(user(id)+' 的评价',stars+' 星')).join('');
    detail(o.id+' · '+o.item,`
      <dl>
      ${row('状态',stage(o))}
      ${row('发单人',user(o.owner)+' · 余额 '+balances[o.owner]+' 分')}
      ${row('骑士',o.rider?user(o.rider)+' · 余额 '+balances[o.rider]+' 分':'未分配')}
      ${row('备餐',place(o.pickup)+' · '+safe(o.ready)+' · '+o.qty+' 份')}
      ${row('交接',place(o.drop)+' · '+safe(o.deadline)+' 前')}
      ${row('方案时间',safe(o.eta)||'暂无')}
      ${row(paid(o)?'已结算':'未转出',amount)}
      ${reviews}</dl>
      ${o.notice?'<p class="note">最近提醒 · '+safe(o.notice)+'</p>':''}
      <p class="d-asof">打开时的订单快照 · 仅收餐后经发单人授权结算</p>`);
  }
  function showRecord(m) {
    const title=m.type?packets[m.type]||m.type:actions[m.action]||m.action;
    detail(title+' · JSON',(m.body?.text?'<p class="d-message">'+safe(m.body.text)+'</p>':'')+
      '<pre>'+safe(JSON.stringify(m,null,2))+'</pre>');
  }
  $('dClose').onclick=()=>panel.close();
  $('dispatch').addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(!b||!snapshot)return;
    const a=b.dataset;
    if(a.pool){ pool=a.pool; orders(); $('dOrders').scrollTop=0; }
    if(a.feed){ feed=a.feed; audit(); $('dLog').scrollTop=0; }
    if(a.packetOrder)showOrder(snapshot.orders.find(o=>o.id===a.packetOrder));
    if('packet' in a)showRecord(turns()[Number(a.packet)]);
    if('latest' in a)showRecord(alerts.findLast(m=>m.taskId.startsWith(snapshot.trip.id+'-')));
  });
  $('dispatchExport').onclick=()=>{
    if(snapshot && !$('dispatchExport').disabled)
      download(snapshot,`豚豚多单调度-v${snapshot.rev}.json`);
  };
  async function refresh(n) {
    try {
      const rev=snapshot?'&rev='+snapshot.rev:'';
      const [topology,profile,data]=await Promise.all([
        graph || read('/api/campus'),
        names || read('/api/config').then(c=>Object.fromEntries(c.people.map(p=>[p.id,p.name]))),
        read('/api/trips?uid=admin'+rev)
      ]);
      if(n!==request||!active)return;
      if(data.orders){
        graph=topology; names=profile; snapshot=data;
        alerts=data.events.filter(m=>m.type==='weather.alert'||m.type==='delay.predict');
        $('dispatch').dataset.rev=String(data.rev);
        overview(); orders(); audit();
      }
      $('dispatchAlert').hidden=true;
      $('dispatchExport').disabled=false;
    } catch {
      if(n!==request||!active)return;
      $('dispatchExport').disabled=true;
      $('dispatchAlert').textContent=snapshot?'多单数据已断开，下方为上次同步的快照，正在重试…':'多单数据暂未同步，正在重试…';
      $('dispatchAlert').hidden=false;
    } finally {
      if(n===request&&active)timer=setTimeout(()=>refresh(n),700);
    }
  }
  return visible=>{
    active=visible;
    clearTimeout(timer);
    request++;
    $('dispatchExport').disabled=true;
    if (visible) refresh(request);
  };
}
