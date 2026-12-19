/* Global entry: window.Credit.render(root, state, subroute). No local review storage. */
(() => {
  'use strict';
  const e = v => TT.esc(String(v ?? ''));
  const icon = (name, size = 17) => TT.icon(name, size);
  const stamp = n => {
    const t = new Date(n*1000), pad = i => String(i).padStart(2,'0');
    return `${t.getFullYear()}.${pad(t.getMonth()+1)}.${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
  };
  const peerRole = role => role === 'helper' ? 'owner' : 'helper';
  const roleName = role => role === 'helper' ? '接单人' : '发单人';
  const link = (path, label, cls='cr-link') => `<a class="${cls}" href="#${e(path)}">${label}</a>`;
  const order = id => link('escrow/'+id, `${e(id)} ${icon('arrow-up-right',13)}`, 'cr-ref');
  const note = s => `<p class="cr-note">${s}</p>`;
  const empty = (title,txt,action='') => `<div class="cr-empty"><span class="tt-pet pet3"></span>
      <h3>${title}</h3><p>${txt}</p>${action}</div>`;
  const fields = (name,placeholder,required=true) => `<textarea name="${name}" class="cr-area" rows="3" maxlength="180"
     aria-label="${placeholder}" placeholder="${placeholder}" ${required?'required minlength="4"':''}></textarea>`;
  const points = (delta, row, extra='') => `<b class="cr-delta ${delta<0?'cr-red':delta>0?'cr-green':''}">${delta>0?'+':''}${delta}</b>
    <div><strong>${e(row.reason)}</strong><p>${stamp(row.created)} · ${e(row.title)} · ${order(row.id)}</p>${extra}</div>
    <span>信用分 <b>${row.score}</b></span>`;
  // #14 规则溯源：每笔分数变动都能跳到公开规则里对应的那一条。
  const RULE_OF = [[/重复互助|不重复计分/,'重复互助'],[/完成互助|按时送达|满星/,'履约加分'],[/仲裁|刷分|撤销|冲回/,'申诉与裁决'],[/边界/,'等级区间']];
  const ruleOf = reason => (RULE_OF.find(([re])=>re.test(String(reason)))||[,'计分起点'])[1];
  const ruleRef = reason => {const name=ruleOf(reason);
    return `<a class="cr-rule-ref" href="#credit/rules/${encodeURIComponent(name)}">${icon('book-open',13)} 依据规则：${e(name)}</a>`;};
  // #14 刷分关系图谱：把本页命中样本画成“评价人 → 被评价人”的关系网。
  const KIND_COLOR = {pair:'#e07b39', burst:'#3b82c4', ring:'#d6455d'};
  function graph(items, info){
    const flagged = items.filter(r=>r.flags.length);
    if(!flagged.length) return '';
    const ids=[...new Set(flagged.flatMap(r=>r.participants.map(p=>p.person)))];
    const n=ids.length, W=640, H=Math.max(240,120+n*16), cx=W/2, cy=H/2, R=Math.min(W/2,H/2)-52;
    const pos={}; ids.forEach((id,i)=>{const a=-Math.PI/2+2*Math.PI*i/n; pos[id]=[cx+R*Math.cos(a),cy+R*Math.sin(a)];});
    const edges=flagged.map(r=>{
      const f=r.flags[0], target=f.target, author=r.participants.map(p=>p.person).find(p=>p!==target);
      if(!pos[author]||!pos[target]) return '';
      const [x1,y1]=pos[author],[x2,y2]=pos[target], color=KIND_COLOR[f.kind]||'#888';
      const dx=x2-x1, dy=y2-y1, len=Math.hypot(dx,dy)||1, ux=dx/len, uy=dy/len, pad=21;
      return `<line x1="${(x1+ux*pad).toFixed(1)}" y1="${(y1+uy*pad).toFixed(1)}" x2="${(x2-ux*pad).toFixed(1)}" y2="${(y2-uy*pad).toFixed(1)}" stroke="${color}" stroke-width="2.4" marker-end="url(#cr-arrow-${f.kind})" opacity=".85"><title>${e(r.id)} · ${e(info.labels[f.kind])}：${e(f.reason)}</title></line>`;
    }).join('');
    const defs=Object.entries(KIND_COLOR).map(([k,c])=>`<marker id="cr-arrow-${k}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="${c}"/></marker>`).join('');
    const nodes=ids.map(id=>{const [x,y]=pos[id];
      const hit=flagged.some(r=>r.flags.some(f=>f.target===id));
      return `<g class="cr-node ${hit?'cr-node-hit':''}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="18"/><text x="${x.toFixed(1)}" y="${(y+4).toFixed(1)}" text-anchor="middle">${e(id)}</text></g>`;}).join('');
    const legend=Object.entries(KIND_COLOR).map(([k,c])=>`<span><i style="background:${c}"></i>${e(info.labels[k])}</span>`).join('');
    return `<section class="cr-graph"><h3>${icon('users',16)} 刷分关系图谱 · 本页 ${flagged.length} 单命中</h3>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="本页命中样本的评价关系图">${defs}${edges}${nodes}</svg>
      <div class="cr-graph-legend">${legend}<span>箭头 = 评价方向（评价人 → 被评价人）</span></div>
      <p class="cr-note">仅本页样本；命中只提示复核，不自动扣分。同一对高频互助、三人集中好评、三方闭环会呈现不同形状。</p></section>`;
  }
  const stats = (c, role) => c.labels[role].map((label,i)=>{
    const v = c.stats[role][i];
    return `<div class="cr-row"><span>${label}</span><span class="cr-track">
      <i style="width:${(v||0)*20}%"></i></span><b>${v==null?'—':v.toFixed(2)}</b></div>`;
  }).join('');
  function profile(c) {
    const role = c.stats.helper[0] == null && c.stats.owner[0]!=null ? 'owner':'helper';
    const line = (n,k) => `<div><b>${n}</b><span>${k}</span></div>`;
    const pct = n => n==null?'—':n+'%';
    return `<div class="cr-profile">
      <section class="cr-score"><div class="cr-scoretop">
        <div class="cr-gauge" style="--score:${Number(c.score)}">
          <div><strong>${c.score}</strong><small>信用分 / 100</small></div>
        </div>
        <div class="cr-standing">
          <span>${icon('shield-check',17)} 仅用于校园互助</span>
          <h2>${e(c.level)}</h2>
          ${link('credit/log','查看分数变化 '+icon('chevron-right',15))}
        </div>
      </div><div class="cr-facts">${line(c.count,'完成互助')}${line(c.rated,'有效评价')}
        ${line(pct(c.fulfillment),'履约率')}${line(pct(c.onTime),'准时率')}</div></section>
      <section class="cr-card cr-metrics"><div class="cr-between"><h3>我的信用画像</h3>
        <div class="cr-toggle">${['helper','owner'].map(r=>`<button data-cr-role="${r}" aria-pressed="${role===r}">${roleName(r)}</button>`).join('')}</div></div>
        <div class="cr-bars">${stats(c,role)}</div>
        <div class="cr-between cr-bottom"><p>有效均分 ${c.stars==null?'—':c.stars.toFixed(2)} / 5</p>
        ${link('credit/rules','计分规则 '+icon('chevron-right',14))}</div>
      </section></div>`;
  }
  function heading(o) {
    return `<div class="cr-context"><h3>${e(o.title)}</h3><p>${roleName(peerRole(o.role))} · ${e(o.peer)}　
       ${order(o.id)}</p></div>`;
  }
  function message(vote, role, c, prefix='') {
    if(!vote) return `<div class="cr-vote"><b>${prefix}</b><p>未提交评价</p></div>`;
    return `<div class="cr-vote"><b>${prefix} <span>★ ${vote.avg.toFixed(2)}</span></b>
       <p class="cr-labels">${c.labels[role].map((k,i)=>`<span>${k} ${vote.stars[i]}</span>`).join('')}</p>
       ${vote.text?`<div>${e(vote.text)}</div>`:''}</div>`;
  }
  function pending(c) {
    if(!c.pending.length&&!c.wait.length) return empty("没有待评价的互助单","实际放款后，你和对方就能各自评价。",link('escrow','去互助大厅','cr-main'));
    return `<div class="cr-inline">${icon('lock-keyhole')}<span>双方都提交，或结算满 7 天后，才能看到彼此的评价。</span></div>
       ${c.pending.map(o=>`<article class="cr-item"><div class="cr-between">${heading(o)}
        ${link('credit/rate/'+o.id,'去评价 '+icon('arrow-right',15),'cr-main')}</div>
        <p>请在 ${stamp(o.due)} 前提交</p></article>`).join('')}
       ${c.wait.map(o=>`<article class="cr-item"><div class="cr-between">${heading(o)}
        <span class="cr-chip">已封存</span></div><p>最迟 ${stamp(o.due)} 揭晓</p>
        <details><summary>查看我的评价</summary>${message(o.mine,peerRole(o.role),c,'我给对方')}</details></article>`).join('')}`;
  }
  function form(c, id) {
    const o = c.pending.find(o=>o.id===id);
    const back = link('credit',icon('arrow-left',16)+' 返回互评');
    if (!o) {
      const known = c.history.find(row=>row.id===id);
      return back+(known ? history(c,[known]) : empty('这笔订单暂时无需评价','请确认订单已经结算，且仍在评价期内。'));
    }
    const scores = c.labels[peerRole(o.role)].map((label,i)=>
      `<fieldset class="cr-rating"><legend>${label}</legend><div>${[1,2,3,4,5].map(n=>
        `<label><input type="radio" name="star${i}" required value="${n}" aria-label="${label} ${n} 星">
        <span aria-hidden="true">★</span></label>`).join('')}</div><output>未评</output></fieldset>`).join('');
    return `<div class="cr-rating-head">${back}</div><form data-cr="rate" data-oid="${e(id)}" class="cr-form">
      ${heading(o)}${note("提交后不可修改。你和对方都提交或结算满 7 天后，双方才能看到结果。")}
      <div class="cr-stars">${scores}</div>
      <label>给对方的留言<span>（选填，最多 180 字）</span>${fields('text','写下这次互助体验，避免填写联系方式或取件码。',false)}</label>
      <div class="cr-actions"><button type="submit" class="cr-main">${icon('lock-keyhole',16)} 提交盲评</button></div></form>`;
  }
  function history(c, rows=c.history) {
    if (!rows.length) return empty("暂无已揭晓的互评","双方提交或到期后，评价和相关信用记录会在这里显示。");
    return rows.map(o=>`<article class="cr-item"><div class="cr-between">${heading(o)}
      <p>${stamp(o.published)} 揭晓</p></div>
      <div class="cr-votes">${message(o.mine,peerRole(o.role),c,'我给对方')}
      ${o.reason==='评价已撤销'?note("收到的评价已撤销。"):message(o.received,o.role,c,'对方给我')}</div>
      ${o.reason?note(e(o.reason)):''}
      ${o.appeal?`<p class="cr-outcome">申诉：${e(o.appeal.reason)}<br>${o.appeal.result ?
        '处理结果：'+e(c.results[o.appeal.result])+' · '+e(o.appeal.note) : '待管理员复核'}</p>`:''}
      ${o.canAppeal?`<details><summary>对收到的评价有异议？发起申诉</summary>
        <form data-cr="appeal" data-oid="${e(o.id)}">${fields('text','说明与履约事实不符之处（4–180 字），每条仅可申诉一次。')}
        <button type="submit" class="cr-main">提交申诉</button></form></details>`:''}</article>`).join('');
  }
  function log(c) {
    const plus=c.changes.reduce((v,r)=>v+Math.max(0,r.delta),0);
    const minus=c.changes.reduce((v,r)=>v-Math.min(0,r.delta),0);
    return `<div class="cr-inline">${icon('info')} 初始 80 + 实际加分 ${plus} − 实际扣分 ${minus} = ${c.score} 分。仅用于互助，不可消费。</div>`+
      (c.changes.length?c.changes.map(v=>`<div class="cr-log">${points(v.delta,v,ruleRef(v.reason))}</div>`).join(''):empty('暂无分数变动','互评揭晓或订单仲裁后可在这里查看。'));
  }
  function rules(c){
    const rows = [
      ['计分起点','信用分初始 80，仅在校园互助场景使用。不用于支付、不对外提供。每笔增减都能在分数明细里查到。'],
      ['履约率',`履约成功 ÷（成功 + 本人失约）。本人的记录：${c.fulfilled} / ${c.committed}${c.fulfillment==null?'，暂无样本':'，约 '+c.fulfillment+'%'}。实际放款、本人无责且非重复算成功；本人仲裁有责、确认后主动退出，或作为接单人确认后超时未取件算失约。其余不计。`],
      ['准时率',`按时送达 ÷ 有送达记录的有效履约接单。本人：${c.timely} / ${c.deliveries}${c.onTime==null?'，暂无样本':'，约 '+c.onTime+'%'}。送达不晚于截止时间即准时；迟到完成也计履约成功。两项比率均按人次四舍五入至整数。`],
      ['评价资格','担保单实际放款后，双方各能评价一次。双方提交或结算满 7 天才揭晓，未评价不补星。四项各评 1 到 5 星，取有效评价全部分项的平均值。'],
      ['履约加分','互评揭晓后，双方各 +1 分；接单人按时送达再 +1 分。收到四项满星的有效评价 +1 分。低星只影响画像，不直接扣分。'],
      ['重复互助','同一对账号在前 7 天有完成记录，即使调换角色，本次也不再加分，不计入星级、成功履约与准时率。失约照记。订单照常结算，评价保留。'],
      ['异常关联','7 天内同一对账号第 3 单起、24 小时内来自至少 3 人的高星评价、7 天内三方循环好评，触发复核。高星指均分 ≥ 4.75。可疑评价暂缓计权，正常履约仍按规则记录。'],
      ['申诉与裁决','收到的评价可申诉一次。管理员撤销评价后，冲回实际取得的满星奖励。订单仲裁有责者扣 5 分且该单不加分；复核确认本人参与刷分扣 15 分。'],
      ['等级区间','95–100 金牌互助达人；85–94 靠谱伙伴；75–84 普通伙伴；60–74 待提升；0–59 需要关注。每笔变动最多升至 100，最低降至 0。']
    ];
    return rows.map(([label,body])=>`<div class="cr-rule" data-rule="${e(label)}"><b>${label}</b><p>${body}</p></div>`).join('');
  }
  function lab(info, kind='all') {
    const {total, users, votes, counts, labels}=info;
    const badge=k=>kind===k?'aria-current="true"':'';
    const filters=['all','normal','late','cancel','refund'].map(k=>
      `<a href="#credit/lab/${k}" ${badge(k)}>${e(labels[k]||'全部')} <b>${counts[k]||total}</b></a>`).join('');
    const methods=[
      ['pair','7 天内，同两人第 3 单起','arrow-left-right'],
      ['burst','24 小时内，至少 3 人给高星','star'],
      ['ring','7 天内，三人循环给高星','users']
    ].map(([k,desc,ic])=>`<a href="#credit/lab/${k}" ${badge(k)}>
       <div class="cr-between"><b>${icon(ic)} ${e(labels[k])}</b>${icon('chevron-right')}</div>
       <strong>${counts[k]}<small> 单命中</small></strong><span>${desc}</span></a>`).join('');
    return `<div class="cr-lab" data-hold>
      <div class="cr-lab-head"><div><h3>${total} 笔模拟互助</h3>
        <p>${users} 位虚拟同学 · ${votes} 条评价<br>同一套计分规则，独立样本库</p></div>
        <div><b>${info.fulfillment}%</b><p>履约率 · ${info.fulfilled} / ${info.committed} 人次</p></div>
        <div><b>${info.onTime}%</b><p>准时率 · ${info.timely} / ${info.deliveries} 次</p></div>
      </div>
      <div class="cr-between"><h3>三类异常线索</h3>${link('credit/rules','查看规则 '+icon('arrow-up-right',14))}</div>
      <div class="cr-detections">${methods}</div>
      <p>共 ${info.flags} 条复核线索，一单可涉及双方。高星指四项均分 ≥ 4.75。命中仅提示复核，不自动扣分。</p>
      <nav class="cr-filters" aria-label="按履约结果筛选">${filters}</nav>
      <div data-cr-results aria-live="polite"><p>正在读取模拟订单…</p></div></div>`;
  }
  function example(info, r, open) {
    const ref=id=>link(`credit/lab/all/${Math.ceil(Number(id.slice(1))/info.pageSize)}/${id}`,e(id)+' '+icon('arrow-up-right',12));
    const logs=r.participants.map((p,i)=>{
      const delta=p.changes.map(a=>e(a.reason)+' '+(a.delta>0?'+':'')+a.delta).join('，');
      return `<div class="cr-vote"><b>${i?'接单':'发单'}人 ${e(p.person)}
        <span>${p.received?'收到 '+p.received+' 星':'无评价'}</span></b>
        <strong>信用分 ${p.before} → ${p.after}</strong><p>${delta||'本单无分数变动'}</p></div>`;
    }).join('');
    const cues=r.flags.map(f=>note(`${e(f.target)} · ${e(f.reason)} 关联单：${f.related.map(ref).join('　')}`)).join('');
    return `<details class="cr-example" ${open?'open':''}><summary>
        <span>${e(r.id)}　${e(r.title)} <small>${stamp(r.at)}</small></span>
        <span>${r.flags.length?'<em>'+e(info.labels[r.flags[0].kind])+'</em>':''}${e(r.outcome)} ${icon('chevron-down',15)}</span>
      </summary><div class="cr-votes">${logs}</div>${cues}</details>`;
  }
  async function loadExamples(root,info,kind='all',page='1',focus='') {
    const dst=root.querySelector('[data-cr-results]');
    // 页码超出范围时钳制到合法页，不再向服务端请求越界页。
    const count=info.counts[kind] ?? info.total;
    const pages=Math.max(1,Math.ceil(count/info.pageSize));
    const want=Number(page)||1, safe=Math.min(Math.max(1,want),pages);
    if(!count){dst.innerHTML=note('该分类暂无样本。');return;}
    try {
      const res=await TT.act('credit/sample',{kind,page:safe});
      if(!dst.isConnected)return;
      const to=(n,txt)=>n>=1&&n<=res.pages?link('credit/lab/'+kind+'/'+n,txt):'';
      const pager=`<div class="cr-between cr-pager">
        <b>${e(info.labels[kind]||'全部记录')} · ${res.count} 单</b>
        <span>${to(res.page-1,'上一页')}　${res.page} / ${res.pages}　${to(res.page+1,'下一页')}</span></div>`;
      const selected=res.items.find(r=>r.id===focus)||res.items[0];
      dst.innerHTML=(want!==safe?note(`页码 ${want} 超出范围，已显示第 ${safe} 页。`):'')+graph(res.items,info)+pager+res.items.map(r=>example(info,r,r===selected)).join('')+(res.pages>1?pager:'');
      if(focus)dst.querySelector('details[open]')?.scrollIntoView({block:'center'});
    } catch(err) {
      if(dst.isConnected)dst.innerHTML=note(e(err.message)) + link('credit/lab','返回样本首页');
    }
  }
  function admin(c) {
    if(!c.queue.length) return empty('没有复核工单','异常关联与申诉工单会在这里汇总。');
    const list = c.queue.map(k=>`<article class="cr-item"><div class="cr-between">
      <h3>${e(k.label)} · ${e(k.title)}</h3><span class="cr-chip">${k.result?'已处理':'待复核'}</span></div>
      <p>${order(k.id)}　${stamp(k.created)} · ${e(k.author)} 评价 ${e(k.target)}（${roleName(k.role)}）</p>
      ${note(e(k.reason))}${k.related.length?`<p>关联单据　${k.related.map(order).join('　')}</p>`:''}
      ${message(k.vote,k.role,c,'原始评价')}
      ${k.result ? `<p class="cr-outcome">${e(k.staff)} · ${stamp(k.decided)} · ${e(c.results[k.result])}：${e(k.note)}</p>` :
        `<form data-cr="resolve" data-oid="${k.seq}"><label>处理结论 <select name="result" required class="cr-select">
         <option value="">请选择</option><option value="clear">保留评价</option><option value="void">撤销评价</option>
         ${k.kind!=='appeal'?`<option value="abuse">核实 ${e(k.target)} 参与刷分，扣 15 分</option>`:''}</select></label>
        ${fields('note','记录处理依据（4–180 字）。异常检测不等同于刷分，应先核对订单。')}
        <button type="submit" class="cr-main">确认处理</button></form>`}</article>`);
    return `<div class="cr-inline">${icon('shield-check')} 仅展示已揭晓的关联评价。订单当事人应回避复核。</div>`+list.join('');
  }
  function render(root, s, sub='') {
    const c=s.credit, isRating=sub.startsWith('rate/');
    const tabs=[['','待互评',c.pending.length],['history','已揭晓',c.history.length],['log','分数明细'],['rules','信用规则']];
    if(s.admin) tabs.push(['admin','复核中心',c.queue.filter(k=>!k.result).length]);
    if(c.lab)tabs.push(['lab','模拟复盘',c.lab.total]);
    const [tab,kind,page,focus]=sub.split('/');
    const active=tabs.some(t=>t[0]===tab)?tab:'';
    const nav=tabs.map(([route,label,n])=>`<a href="#credit${route?'/'+route:''}" ${active===route?'aria-current="page"':''}>
        ${label}${n?`<span>${n}</span>`:''}</a>`).join('');
    root.innerHTML=`<div class="cr-page">${isRating||active==='lab'?'':profile(c)}<section class="cr-card cr-list">
      ${isRating?form(c,sub.slice(5)):`<nav class="cr-tabs" aria-label="互助信用">${nav}</nav>`+({history,log,rules,admin,lab:()=>lab(c.lab,kind)}[active]||pending)(c)}
      </section></div>`;
    if(active==='lab')loadExamples(root,c.lab,kind,page,focus);
    if(active==='rules'&&kind){
      let name=kind;try{name=decodeURIComponent(kind)}catch{}
      const row=[...root.querySelectorAll('.cr-rule')].find(el=>el.dataset.rule===name);
      if(row){row.classList.add('cr-rule-focus');row.scrollIntoView({block:'center'});}
    }
    root.onchange=ev=>{
      const row=ev.target.closest('.cr-rating');
      if(!row)return;
      const n=Number(ev.target.value);
      row.querySelectorAll('label').forEach((label,i)=>label.classList.toggle('cr-on',i<n));
      row.querySelector('output').textContent=['','很差','较差','一般','满意','很满意'][n];
    };
    root.onclick=ev=>{
      const btn=ev.target.closest('button');
      if(!btn)return;
      if(btn.dataset.crRole) {
        root.querySelectorAll('[data-cr-role]').forEach(b=>b.setAttribute('aria-pressed',b===btn?'true':'false'));
        root.querySelector('.cr-bars').innerHTML=stats(c,btn.dataset.crRole);
      }
    };
    root.onsubmit=async ev=>{
      const f=ev.target;
      if(!f.dataset.cr)return;
      ev.preventDefault();
      const type=f.dataset.cr, id=f.dataset.oid, data=Object.fromEntries(new FormData(f));
      const body=type==='resolve'?{seq:Number(id),...data}:{id,text:data.text};
      if(type==='rate')body.stars=[0,1,2,3].map(i=>Number(data['star'+i]));
      if(type==='resolve'&&!confirm('结论将立即生效且不可重复处理。确认已核对相关记录？'))return;
      const btn=f.querySelector('button[type=submit]');
      if(btn.disabled)return;
      btn.disabled=true;
      try{
        const result=await TT.act('credit/'+type,body);
        if(!f.isConnected)return;
        if(type==='rate') {
          TT.go(result.published?'credit/history':'credit');
          TT.toast(result.published?'双方均已提交，互评已揭晓':'评价已封存，等待揭晓');
        } else {
          TT.render();TT.toast(type==='appeal'?'申诉已提交':'复核结论已生效');
        }
      } catch(err){TT.toast(err.message);}
      finally{btn.disabled=false;}
    };
  }
  window.Credit={render};
})();
