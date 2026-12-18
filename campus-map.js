/* 豚豚带饭 · 虚构校园手绘底图。只有装饰建筑固定，步道、路线、停靠点均读取规划结果。 */
(() => {
  'use strict';
  const W = 420, H = 260;
  let sheet = 0;
  const esc = text => String(text ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const row = (n, fn) => Array.from({length: n}, (_, i) => fn(i)).join('');
  const at = (x, y, art) => '<g transform="translate('+x+' '+y+')">'+art+'</g>';

  // 建筑使用统一的低角度俯视投影。屋檐、窗台、地砖都跟随底图缩放。
  function block(x, y, w, h, roof, shade, floors = 1) {
    const count = Math.floor(w / 8), pitch = (w-4)/count;
    return at(x,y,
      `<rect x="1" y="-4" width="${w+3}" height="${h+9}" rx="4" fill="#739b84" opacity=".19"/>
       <rect width="${w}" height="${h}" rx="1" fill="#fff9e7"/>
       <rect width="${w}" height="3" fill="#eadbc8"/>
       <path d="M0 ${h}h${w}" stroke="#c4bfae" stroke-width="1.5"/>
       <path d="M-2 1L4 -9H${w-4}L${w+2} 1Z" fill="${shade}"/>
       <path d="M-2 -1L4 -12H${w-4}L${w+2} -1Z" fill="${roof}"/>
       <path d="M4 -11H${w-4}" stroke="#fff" stroke-opacity=".74"/>
       <path d="M-1 -1L6 -8H${w-6}L${w+1} -1M6 -8V-12M${w-6} -8V-12" fill="none" stroke="${shade}" stroke-opacity=".8"/>
      ` + row(floors, f => row(count, i =>
        at(2 + pitch*(i+.5)-2, 3 + f*(h-4)/floors,
          '<path d="M0 0h4v4H0Z" fill="#85aeb8"/><path d="M0 0h4" stroke="#557e8b" stroke-width=".8"/>'))));
  }

  function buildings() {
    const dorm = (x,y) => block(x,y,43,17,'#96b9dc','#759ab9',2) +
      at(x+18,y+6, '<path d="M-1 0h9v11h-9Z" fill="#f4d2ac"/><path d="M1 5h5v6H1Z" fill="#648897"/><path d="M-3 2L3 -3L10 2Z" fill="#ffae64"/>');
    return [
      // 食堂红瓦与遮阳棚
      block(10,126,46,17,'#ff9a71','#d46c50'),
      at(14,132, '<path d="M0 2h38v9H0Z" fill="#7997a2"/><path d="M9 3v8m10-9v9m10-9v9" stroke="#fff7dc" stroke-width="1.6"/>' +
        row(9, i => at(i*4.5-1,0,'<path d="M1 -2h3l1 5q-2.5 3-5 0Z" fill="'+(i%2 ? '#fff9d9' : '#ed7750')+'"/>'))),
      // 茶饮小屋
      block(63,39,31,11,'#ffc35e','#d89a47'),
      at(76,36, '<path d="M2 1L0 -11h12L10 1Z" fill="#9edcc4" stroke="#fff" stroke-width="1.6"/><path d="M6 -9l1 -6h4M0 -10h12M4 -2h.4m3.4-1h.4" fill="none" stroke="#398e7c" stroke-width="2" stroke-linecap="round"/>'),
      // 主图书馆
      block(112,136,45,15,'#e6ba7b','#cda573'),
      at(124,138, '<path d="M-2 14h25m-27 2h29" stroke="#cfbca2" stroke-width="1.5"/><path d="M0 0h21v13H0Z" fill="#97acaf"/>' +
        row(4, i => `<rect x="${i*6}" width="3" height="13" fill="#fff9e5"/>`) +
        '<path d="M-3 1L10 -9L24 1Z" fill="#fff7db" stroke="#ce9e60" stroke-width="1.3"/><circle cx="10.5" cy="-2.5" r="2" fill="#deb679"/>'),
      // 体育馆与操场
      at(212,6, '<rect x="1" y="3" width="47" height="23" rx="7" fill="#7c9d96" opacity=".23"/><rect width="46" height="23" rx="6" fill="#8ab9c7"/><rect y="-3" width="46" height="19" rx="6" fill="#b9e2eb" stroke="#fff" stroke-width="1.6"/>' +
        row(6, i => `<path d="M${5+7*i} 1v12" stroke="#99cad9" stroke-width="2"/>`) +
        '<path d="M6 20h34" stroke="#effbff" stroke-width="1.5"/>'),
      at(118,64, `<rect width="74" height="40" rx="20" fill="#f4a88b" stroke="#fff" stroke-width="2"/>
        <rect x="4" y="4" width="66" height="32" rx="16" stroke="#ffe5d7" fill="none"/>
        <rect x="8" y="8" width="58" height="24" rx="12" fill="#8fd3a2" stroke="#fff"/>
        <path d="M19 10h36v20H19Z M37 10v20 M19 15h6v10h-6 M55 15h-6v10h6" fill="none" stroke="#e9ffe9"/>
        <circle cx="37" cy="20" r="5.5" fill="none" stroke="#e9ffe9"/>`),
      dorm(329,33), dorm(291,146),
      block(219,183,46,17,'#84cabf','#5baca4',2),
      at(235,177, '<path d="M0 0h10v4H0Z M13 0h10v4H13Z" fill="#e9fff9"/>'),
      block(371,115,34,15,'#bdc9d1','#91b2b5',2),
      block(129,18,47,13,'#ccddd3','#a9c3bd'),
      block(276,241,46,15,'#a3c7da','#82adbe',2),
      block(7,67,34,12,'#b1cbb9','#83b298')
    ].join('');
  }

  const below = `
    <rect width="420" height="260" fill="#e5f1df"/>
    <path fill="#d3ebd0" d="M0 92Q0 106 14 106H43Q63 105 66 86L70 71Z M0 182L110 173Q182 135 179 236L166 260H0Z M174 0H420V90Q410 97 377 100Q367 100 373 71L393 0L313 37L236 25L181 34Z M360 146Q380 106 420 178V260H311Q357 223 360 146Z"/>
    <path fill="#d4edd0" d="M92 64L228 36L207 107H115Z M267 23L353 68L280 110H217Z M150 154Q175 139 195 154V126Q156 133 150 154Z M214 169H273L299 202H214Z"/>
    <path fill="#c7e6c2" d="M0 17L50 25L0 86ZM12 155L78 176Q198 128 171 259H0Z M250 61L335 68L284 99ZM296 116H335V176L291 155Z"/>
    <path d="M-2 23L120 18L154 -7 M-8 91L23 86L85 64 M85 64L103 -9 M211 -2L204 46 M291 -6L270 49L280 115L423 113 M406 -12L358 70L421 57 M391 69L398 163L339 207L353 262 M0 154L59 158 M-5 173L65 172Q92 175 117 169Q176 152 168 204L151 263 M205 209L205 243L163 257 M416 234L379 255L324 222L234 223L210 243 M114 115L83 158 M36 141L36 161 M89 115L63 83 M144 40L151 57 M280 160V207 M315 160L319 201" stroke="#fffdf1" stroke-width="6" stroke-linejoin="round" fill="none"/>
    <path d="M0 182C63 219 104 172 132 180C167 190 143 231 125 241Q107 251 110 262H0Z" fill="#9fdce7" stroke="#f5fcf3" stroke-width="4"/>
    <path d="M0 196C60 226 112 181 130 192Q135 219 112 235T93 263H0Z" fill="#aedfeb"/>
    <g fill="none" stroke="#e8fcff" stroke-width="1.8" stroke-linecap="round">
      <path d="M22 209h10 M26 214h5 M97 218h18 M102 222h6 M115 198h8 M44 229h9"/>
    </g>
    <path d="M65 209h19l-5 5h-10Z" fill="#51b4c8" opacity=".7"/>
    <path d="M62 207h19l-5 5h-10Z" fill="#fff"/><path d="M71 206v-13l-8 13Z" fill="#ffcc62"/>
    <path d="M73 206v-10l6 10Z" fill="#fff"/>
  `;

  function terrain(id, streets) {
    // 树阵使用固定点位，缩放、切换路线时不会重排。
    const copses = [
      [4,9],[42,7],[54,13],[58,38],[49,45],[56,53],[87,11],[109,29],[117,27],
      [177,36],[192,28],[185,9],[280,10],[289,17],[300,10],[316,36],[307,38],[321,49],
      [351,8],[373,10],[409,29],[388,42],[405,71],[381,88],[369,95],[413,89],
      [9,98],[22,96],[48,91],[55,98],[55,79],[92,93],[102,108],[116,60],[195,92],
      [207,61],[197,67],[113,82],[126,103],[234,78],[244,73],[260,80],[252,88],
      [293,51],[304,57],[299,80],[336,105],[324,100],[313,106],[348,94],
      [5,140],[19,145],[18,166],[55,178],[72,186],[90,178],[131,172],[164,186],
      [9,173],[109,129],[102,144],[166,129],[183,147],
      [229,128],[245,143],[259,142],[263,128],[219,147],[310,125],[298,121],
      [361,131],[362,145],[387,167],[380,159],[404,176],[396,154],[412,145],
      [169,229],[156,234],[139,249],[172,219],[184,197],[181,190],[193,176],[180,175],
      [214,251],[234,245],[244,250],[278,174],[285,185],[272,193],[301,195],
      [317,228],[329,243],[327,251],[352,234],[368,228],[367,214],[393,220],
      [398,242],[407,233],[379,196],[386,204],[410,198],[374,252]
    ];
    const leaves = [['#59b787','#8fd39a'],['#65bb91','#a3dc92'],['#70bc75','#b5dc84']];
    const defs = leaves.map(([leaf, bloom], i) =>
      `<g id="${id}-tree${i}">
        <ellipse cx="1.7" cy="3" rx="5.2" ry="4" fill="#468d65" opacity=".2"/>
        <circle r="5" fill="${leaf}"/><circle cx="-1" cy="-1.1" r="3.8" fill="${bloom}"/>
        <circle cx="-.4" cy="-3" r="1.3" fill="#efffd7" opacity=".39"/>
      </g>`).join('');
    const trees = copses.filter(([x,y]) => !streets.some(([a,b]) => {
      const dx=b.x-a.x, dy=b.y-a.y;
      const t=clamp(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy || 1),0,1);
      return Math.hypot(x-a.x-t*dx,y-a.y-t*dy)<10;
    })).map(([x,y],i) =>
      `<use href="#${id}-tree${i%3}" transform="translate(${x} ${y}) scale(${.68 + i%5*.095})"/>`
    ).join('');
    const road = edges => edges.map(([a,b]) => `M${a.x} ${a.y}L${b.x} ${b.y}`).join(' ');
    const path = road(streets), cover = road(streets.filter(e => e[2]));
    return `<defs>${defs}</defs>${below}
      <g fill="none" stroke-linecap="round">
        <path d="${path}" stroke="#d2dfcd" stroke-width="14"/>
        <path d="${path}" stroke="#fffdf5" stroke-width="12"/>
        <path d="${cover}" stroke="#b6d7cf" stroke-width="11" stroke-dasharray="1 7"/>
        <path d="${cover}" stroke="#f7fff7" stroke-width="8"/>
      </g>${buildings()}${trees}`;
  }

  // 按已到站的最远路径下标裁出完成段；同站取多单时无需重复前进。
  function progress(path, steps, completed) {
    let cursor = 0;
    for (const s of steps.slice(0, completed)) {
      const next = path.indexOf(s.node, cursor);
      if (next !== -1) cursor = next;
    }
    return cursor;
  }
  function trail(nodes, path, cursor) {
    const segment = (list, past) => {
      if (list.length < 2) return '';
      const line = list.map(key => nodes[key].x+','+nodes[key].y).join(' ');
      return `<g fill="none" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="${line}" stroke="#315d51" stroke-opacity=".12" stroke-width="13"/>
        <polyline points="${line}" stroke="#fff" stroke-width="11"/>
        <polyline points="${line}" stroke="${past?'#8ba9a5':'#00816c'}" stroke-width="7.6"/>
        <polyline points="${line}" stroke="${past?'#a9bfbb':'#06ac86'}" stroke-width="5.5"/>
        <polyline class="${past?'':'cm-flow'}" points="${line}" stroke="#d0ffdc" stroke-width="2.5" stroke-dasharray="3 10"/>
      </g>`;
    };
    return segment(path.slice(0,cursor+1),true) + segment(path.slice(cursor),false);
  }

  const verbs = {pickup:'取餐', drop:'送达', end:'终点'};
  const labels = {canteen:'二食堂',tea:'茶饮站',gym:'体育馆',lib:'图书馆',lab:'实验楼',d3:'3号楼',d5:'5号楼'};
  function navIcon(a, b) {
    if (!a || !b) return '<circle r="3" fill="white"/>';
    const degrees = Math.round(Math.atan2(b.x-a.x, a.y-b.y)*180/Math.PI);
    return '<path d="M0 -6L5 5L0 3L-5 5Z" fill="white" transform="rotate('+degrees+')"/>';
  }
  const flag = '<path d="M-4 6V-6h9l-2.5 3L5 0h-9" stroke="white" stroke-width="1.5" fill="white"/>';
  function stateOf(route, done, key) {
    const stops = route.filter(s => s.node === key);
    const visits = stops.filter(s => s.kind !== 'end');
    const stop = visits.find(s => s.number > done) || visits.at(-1) || stops[0];
    const summary = stops.map(s => (s.kind==='end' ? '' : '第'+s.number+'站 ')+
      (verbs[s.kind] || '')+' '+s.eta).join('，');
    return {stops, stop, summary};
  }

  function marker(key, node, state, here, done, arrow) {
    const {stop, summary} = state;
    const pickup = stop?.kind==='pickup', end = stop?.kind==='end';
    const past = stop && stop.number <= done;
    const short = labels[key] || node.name;
    const title = esc([node.name,here?'当前位置':'',summary].filter(Boolean).join('，'));
    const dark = pickup ? '#543000' : '#fff';
    const color = past ? '#698e84' : pickup ? '#ffca23' : end ? '#294f52' : '#007959';
    const fill = past ? '#fff' : dark;
    const art = stop ? `
        <circle cy="1.3" r="12.5" fill="#25543b" opacity=".2"/>
        <circle r="11.5" fill="${color}" stroke="#fff" stroke-width="2.5"/>
        ${end ? flag : '<text y="4.65" font-size="14" font-weight="800" fill="'+fill+'">'+stop.number+'</text>'}
      ` : here ? '<circle r="10" fill="#277dff" stroke="#fff" stroke-width="2.5"/>'+arrow :
        '<circle r="4.5" fill="#879b91" stroke="#fff" stroke-width="2"/>';
    const halo = here ? `
      <circle class="cm-pulse" r="17" fill="#147bfc" opacity=".16"/>
      <circle r="14.5" fill="none" stroke="#2576f3" stroke-width="1.6"/>` : '';
    const herePin = (here && stop) ? at(-11,-10,
      '<circle r="8" fill="#2576f3" stroke="white" stroke-width="1.7"/>'+arrow) : '';
    // 避开图书馆正南的连廊与二食堂北侧的连线；简写的地标点击后展示完整门牌。
    const dx = key==='lib' ? -25 : key==='lab' ? 44 : 0;
    const dy = key==='lab' ? 18 : (stop || here) ? 24 : 15;
    const name = `<text x="${dx}" y="${dy+4}" class="cm-label" fill="${here||stop?'#143e33':'#48625d'}">${esc(short)}</text>`;
    return `<g class="cm-point" tabindex="0" role="button" aria-label="${title}" data-node="${esc(key)}" transform="translate(${node.x} ${node.y})">
      <title>${title}</title>
      <rect x="-23" y="-17" width="46" height="50" rx="14" fill="transparent"/>
      <circle class="cm-focus" r="16.5" stroke-width="2" fill="none"/>
      ${name}${halo}${art}${herePin}</g>`;
  }

  const btn = (action, name, d) =>
    `<button type="button" title="${name}" aria-label="${name}" data-map="${action}"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" stroke="currentColor" stroke-linecap="round" stroke-width="1.9" fill="none"><path d="${d}"/></svg></button>`;

  // 接收规范化校园节点坐标、规划路径与已完成步数；无 plan 时可作为校园浏览图。
  window.drawCampus = function drawCampus(container, graph, plan, index = -1) {
    const host = typeof container==='string' ? document.querySelector(container) : container;
    if (!host || !graph?.nodes) return;
    const signature = JSON.stringify([graph,plan?.steps,plan?.path,index]);
    if (host.firstElementChild?.campusSignature === signature) return;
    const nodes = Object.fromEntries(Object.entries(graph.nodes).filter(([,p]) =>
      Number.isFinite(p?.x) && Number.isFinite(p?.y)));
    const streets = (graph.edges || []).filter(([a,b])=>Object.hasOwn(nodes,a) && Object.hasOwn(nodes,b))
      .map(([a,b,,covered])=>[nodes[a],nodes[b],covered]);
    const path = (plan?.path || []).filter(key=>Object.hasOwn(nodes,key));
    const steps = (plan?.steps || []).map((s,i)=>({...s,number:i+1}));
    const done = clamp(index,0,steps.length);
    const cursor = progress(path,steps,done);
    const here = done ? steps[done-1]?.node : path[0];
    const arrow = navIcon(nodes[here],nodes[path[cursor+1]]);
    const points = Object.keys(nodes).filter(key => Object.hasOwn(labels,key));
    const state = Object.fromEntries(points.map(key => [key,stateOf(steps,done,key)]));
    const marks = points.map(key => marker(key,nodes[key],state[key],key===here,done,arrow)).join('');
    const root = document.createElement('div');
    root.className = 'cm-campus';
    root.campusSignature = signature;
    root.setAttribute('role','group');
    root.setAttribute('aria-label', '虚拟校园路线图，点击地标查看站点详情');
    root.innerHTML = `
      <svg class="cm-view" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" text-anchor="middle">
        <g aria-hidden="true">${terrain('tt-cm-'+(++sheet), streets)}${trail(nodes,path,cursor)}</g>
        ${marks}
      </svg>
      <div class="cm-zoom">${btn('plus','放大地图','M4 10h12M10 4v12')}${btn('minus','缩小地图','M4 10h12')}</div>
      <div class="cm-key">
        <span>虚拟校园</span>${path.length ? '<span>当前<i>位置</i></span><span>取餐</span><span>送达</span>':''}
      </div>
      <div class="cm-pop" hidden role="status">
        <div></div>${btn('close','关闭站点详情','M5 5l10 10M15 5L5 15')}
      </div>`;
    host.replaceChildren(root);

    const $ = sel => root.querySelector(sel);
    const view = $('.cm-view'), pop = $('.cm-pop');
    let zoom = 1, x = 0, y = 0, selected = '', drag, suppress = false;
    function drawCamera() {
      x = clamp(x,0,W-W/zoom);
      y = clamp(y,0,H-H/zoom);
      view.setAttribute('viewBox', [x,y,W/zoom,H/zoom].join(' '));
      root.classList.toggle('cm-pannable', zoom > 1);
      $('[data-map="plus"]').disabled = zoom >= 2.5;
      $('[data-map="minus"]').disabled = zoom <= 1;
      if (selected) pop.classList.toggle('cm-top', (nodes[selected].y-y)*zoom > H*.55);
    }
    function zoomTo(change) {
      const next = clamp(zoom+change,1,2.5);
      const center = selected ? nodes[selected] : null;
      x = (center?.x ?? x+W/(2*zoom)) - W/(2*next);
      y = (center?.y ?? y+H/(2*zoom)) - H/(2*next);
      zoom = next;
      drawCamera();
    }
    function select(key) {
      selected = key===selected ? '' : key;
      pop.hidden = !selected;
      if (!selected) return;
      const {stops} = state[key];
      const details = stops.map(s => {
        const count = s.ids?.length > 1 ? ' ×'+s.ids.length : '';
        const label = s.kind==='end' ? '终点' : s.number+' · '+verbs[s.kind]+count;
        const when = s.number<=done ? '已完成' : '计划 '+s.eta;
        return `<span>${esc(label)}　${esc(when)}</span>`;
      }).join('');
      const title = nodes[key].name || labels[key];
      pop.firstElementChild.innerHTML = '<strong>'+esc(title)+(key===here?' · 当前位置':'')+'</strong>'+
        (details || (key===here ? '本趟出发点' : path.length ? '本趟无需停靠' : '校园公共站点'));
      drawCamera();
    }
    drawCamera();
    root.addEventListener('click', e=>{
      e.stopPropagation();
      if (suppress && e.detail) { suppress=false; return; }
      const key = e.target.closest('[data-node]')?.dataset.node;
      const action = e.target.closest('[data-map]')?.dataset.map;
      if (action==='plus' || action==='minus') {
        zoomTo(action==='plus' ? .5 : -.5);
        // 缩至边界时焦点留在地图内，Esc 仍可关闭站点弹层。
        if (e.target.closest('button').disabled) $('.cm-zoom button:not(:disabled)').focus({preventScroll:true});
      } else if (!pop.contains(e.target) || action==='close') select(key || '');
    });
    root.addEventListener('keydown', e=>{
      const key = e.target.closest('[data-node]')?.dataset.node;
      if (key && ['Enter',' '].includes(e.key)) select(key);
      else if (e.key==='Escape' && selected) select('');
      else if (['=','+','-'].includes(e.key)) zoomTo(e.key==='-' ? -.5 : .5);
      else if (zoom>1 && e.key.startsWith('Arrow')) {
        x+=({ArrowLeft:-20,ArrowRight:20}[e.key]||0);
        y+=({ArrowUp:-20,ArrowDown:20}[e.key]||0);
        select('');
        drawCamera();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    });
    view.addEventListener('focusin', e=>{
      const point = nodes[e.target.closest('[data-node]')?.dataset.node];
      if (point && zoom>1 && e.target.matches(':focus-visible')) {
        x=point.x-W/(2*zoom); y=point.y-H/(2*zoom);
        drawCamera();
      }
    });
    root.addEventListener('pointerdown', e=>{
      suppress = false;
      if (zoom<=1 || e.button!==0 || !e.isPrimary || !view.contains(e.target)) return;
      drag = {id:e.pointerId, a:e.clientX, b:e.clientY, x,y, scale:W/(view.clientWidth*zoom)};
    });
    view.addEventListener('pointermove', e=>{
      if (e.pointerId!==drag?.id) return;
      const dx=e.clientX-drag.a, dy=e.clientY-drag.b;
      if (!suppress && Math.hypot(dx,dy)<5) return;
      if (!suppress) { view.setPointerCapture(e.pointerId); select(''); suppress=true; }
      x=drag.x-dx*drag.scale; y=drag.y-dy*drag.scale;
      drawCamera();
    });
    ['pointerup','pointercancel','lostpointercapture','pointerleave'].forEach(event =>
      view.addEventListener(event,e=>{ if (e.pointerId===drag?.id) drag=null; }));
    return root;
  };
})();
