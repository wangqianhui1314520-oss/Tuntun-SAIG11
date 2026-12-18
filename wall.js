import {icon,mount} from './icons.js';
mount();
const $=id=>document.getElementById(id);
const frames=[...document.querySelectorAll('iframe')];
const tabs=[...document.querySelectorAll('[data-pane]')];
const dialog=$('dialog'), steps=['任务卡','规则筛选','双方确认','取餐交接','转积分','互评'];
let S,tab=0,working=false,request=0,timer=null,remaining=300,end,connected=false;
function select(n){
 tab=n;frames.forEach((f,i)=>f.classList.toggle('sel',i===n));
 tabs.forEach((b,i)=>{b.classList.toggle('sel',i===n);b.setAttribute('aria-pressed',String(i===n))})
}
tabs.forEach((b,i)=>b.onclick=()=>select(i));
const roles=['发单端','接单端','双方','已结束'];
function update(s){
 const stage=s.stage;
 const rating=!s.reviews[s.requester]&&!s.reviews[s.helper]?2:s.reviews[s.requester]?1:0;
 const [index,role,copy]={
   start:[0,0,'用一句话生成任务卡'],draft:[0,0,'核对时间、地点和积分，再发单'],
   matching:[1,1,'由顺路的同学决定是否帮带'],offered:[2,0,'收到提议，确认是否同意'],
   accepted:[2,1,'最后核对见面地点、时间和积分'],agreed:[3,1,'确认已经取到餐品'],
   picked:[3,1,'抵达约定地点后通知对方'],arrived:[3,0,'见面并拿到餐品后确认'],
   received:[4,0,'核对余额，单独授权转积分'],settled:[5,rating,rating===2?'分别提交自己的评价':'请另一位主人提交评价'],
   done:[6,3,'互评完成，可从企业端导出记录'],empty:[1,0,'暂无人接单，可修改后再发'],cancelled:[0,0,'这单已撤回，可重新填写']
 }[stage];
 $('next').className=role===1?'r':role===3?'end':'';
 $('next').innerHTML='<b>'+roles[role]+'</b>'+copy;
 $('flow').innerHTML=steps.map((label,i)=>'<span class="item '+(index>i?'past':index===i?'active':'')+'"><i>'+(i<index?icon('done',14):i+1)+'</i>'+label+'</span>').join('<hr>');
 frames.forEach((frame,i)=>frame.classList.toggle('active',role===2?i<2:role===3?i===2:i===role));
 if(tab!==2&&role<2&&(!S||S.stage!==stage||S.rev!==s.rev))select(role);
 $('code').textContent=s.taskId+' · v'+s.rev;
 document.body.dataset.stage=s.stage;document.body.dataset.rev=s.rev;document.body.dataset.taskId=s.taskId
}
function signal(ok){
 connected=ok;
 $('status').textContent=ok?S.online+' 个豚豚在线 · 三端同步':'服务断开，正在重连';
 $('status').classList.toggle('bad',!ok);
 $('reset').disabled=!ok;
}
async function sync(){
 if(working)return;working=true;
 const id=request;
 try{
  const res=await fetch('/api/state'+(S?'?taskId='+S.taskId+'&rev='+S.rev:''),{signal:AbortSignal.timeout(4500)});
  if(!res.ok)throw Error('连接中断');
  const s=await res.json();
  if(id!==request)return;
  if(s.stage){update(s);S=s}
  signal(true)
 }catch(e){signal(false)}
 finally{working=false}
}
function broadcast(){
 sync();
 for(const frame of frames)frame.contentWindow?.postMessage('tuntun:refresh',location.origin)
}
window.addEventListener('message',e=>{if(e.origin===location.origin&&e.data==='tuntun:changed'&&frames.some(f=>f.contentWindow===e.source))broadcast()});
function modal(heading,body){$('heading').textContent=heading;$('info').innerHTML=body;dialog.showModal()}
$('close').onclick=()=>dialog.close();
$('help').onclick=()=>{
 modal('三端演示指南','<p>同一笔互助单，三个实时视角。顶栏「学生端」可用同一账号发单或接单。上方提示和高亮边框指向下一位需要操作的主人。窄屏可点标签切换。</p><ol>'+
 '<li><b>发单端 · 学生</b>　可选语音、AI 建议、场景模板或外卖导入，也可用默认句生成任务卡，核对后确认发单。默认场景可在企业端看到 6 条邀请和 6 条筛选答复。</li>'+
 '<li><b>接单端 · 阿禾</b>　选择愿意帮带，发出提议。也可以婉拒，让另一位同学决定。</li>'+
 '<li><b>先发单端，再接单端</b>　小满同意提议，阿禾复核时间、地点和积分，再点取餐、到达。</li>'+
 '<li><b>发单端</b>　见面收餐后仍是 30 分。单独授权转分，再从两端分别评价。</li>'+
 '<li><b>企业端 · 订单只读</b>　查看每条 A2A 消息、主人确认和积分流水，导出整单 JSON。</li></ol>'+
 '<small>仅限虚构校园与虚拟积分。计时结束不会替任何人操作。</small><button class="cta" id="understand">开始体验</button>');
 $('understand').onclick=()=>dialog.close()
};
$('split').onclick=()=>{
 modal('打开独立窗口','<p>分别点击下面的入口打开新页面，三个页面与同屏版使用同一笔订单。</p>'+
 [['student','学生端 · 发单与接单一体'],['customer','发单端 · 学生'],['rider','接单端 · 顺路同学'],['admin','企业端 · 订单只读后台']].map(([path,label])=>'<a href="/'+path+'" target="_blank" rel="noopener">'+label+'<b>↗</b></a>').join('')+
 '<small>希望自动平铺三个窗口？在项目文件夹双击「一键打开三个窗口.bat」。请保持本机演示服务开启。</small>'+
 '<a href="/classic" target="_blank" rel="noopener">原版单人演示（同一订单）<b>↗</b></a>')
};
function drawClock(){
 $('clock').querySelector('b').textContent=String(Math.floor(remaining/60)).padStart(2,'0')+':'+String(remaining%60).padStart(2,'0');
 $('clock').classList.toggle('running',timer!==null);$('clock').classList.toggle('expired',!remaining)
}
function stop(){clearInterval(timer);timer=null;drawClock()}
$('clock').onclick=()=>{
 if(timer!==null){stop();return}
 if(!remaining)remaining=300;
 end=Date.now()+remaining*1000;
 timer=setInterval(()=>{remaining=Math.max(0,Math.ceil((end-Date.now())/1000));if(!remaining)stop();else drawClock()},250);drawClock()
};
$('reset').onclick=()=>{
 if(!connected||!S)return;
 const old=S;
 modal('重置三个页面？','<p>三端将开始新一轮，积分恢复初始值。历史摘要与单号查重保留；完整记录请先在企业端导出。</p><button class="cta" id="yes">确认重置</button>');
 $('yes').onclick=async()=>{
  if($('yes').disabled)return;
  $('yes').disabled=true;
  try{
   const res=await fetch('/api/customer/act',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reset',owner:old.requester||'s01',taskId:old.taskId,rev:old.rev}),signal:AbortSignal.timeout(5000)});
   const t=await res.json();if(!res.ok)throw Error(t.error);
   request++;remaining=300;stop();dialog.close();select(0);update(t);S=t;broadcast()
  }catch(e){$('info').textContent='未能确认重置结果，请核对最新订单后再试。';sync()}
 }
};
$('screen').onclick=async()=>{
 try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
 catch(e){modal('切换全屏','<p>可用浏览器的 F11 切换全屏。</p>')}
};
select(0);sync();setInterval(sync,550);
