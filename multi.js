const $=id=>document.getElementById(id);
const frames=[...document.querySelectorAll('iframe')],tabs=[...document.querySelectorAll('[data-pane]')];
function select(i){frames.forEach((f,k)=>f.classList.toggle('sel',k===i));tabs.forEach((b,k)=>b.classList.toggle('sel',k===i))}
tabs.forEach((b,i)=>b.onclick=()=>select(i));
select(1);
let end,timer,remaining=300,people,fetching=false,owner='s01';
function draw(){
 $('clock').querySelector('b').textContent=[Math.floor(remaining/60),remaining%60].map(n=>String(n).padStart(2,'0')).join(':');
 $('clock').classList.toggle('running',!!timer)
}
function pause(){clearInterval(timer);timer=null;draw()}
$('clock').onclick=()=>{
 if(timer)return pause();
 if(!remaining)remaining=300;
 end=Date.now()+remaining*1000;
 timer=setInterval(()=>{remaining=Math.max(0,Math.ceil((end-Date.now())/1000));if(!remaining)pause();draw()},250);draw()
};
$('help').onclick=()=>$('dialog').showModal();
$('close').onclick=()=>$('dialog').close();
const paths=(uid,view)=>'/student?uid='+uid+'&view='+view+'&hub=1';
function locate(i){
 try{return new URL(frames[i].contentWindow.location.href).searchParams.get('uid')}catch{return ''}
}
function setFrame(i,uid){
 const path=paths(uid,i?'rider':'customer');
 if(locate(i)!==uid||!frames[i].contentWindow.location.href.includes('hub=1'))frames[i].src=path;
 select(i)
}
$('owners').onclick=e=>{const b=e.target.closest('button');if(b)setFrame(+b.dataset.paneIndex,b.dataset.uid)};
function update(s){
 const t=s.trip,who=id=>people.find(p=>p.id===id)?.name||'同学';
 const list=t?t.plan.ids.map(k=>s.orders.find(o=>o.id===k)):[];
 const pending=list.find(o=>['offered','arrived'].includes(o.stage))||list.find(o=>o.stage==='received'||(o.stage==='settled'&&!o.reviews[o.owner]));
 const next=t?.plan.steps[t.index];
 const rider=s.busy?s.rider:(locate(1)||'s02');
 const hint={waiting:'分别确认见面时间和积分',ready:'复核所有约定，确认出发',active:pending?.stage==='arrived'?'当面收餐':next?.kind==='pickup'?'核对餐品，确认取餐':next?.kind==='drop'?'抵达交接地点后通知对方':'确认抵达终点',finished:'分别授权转分，双方互评',done:'完成！可在企业端导出记录'};
 const customer=pending&&['waiting','finished'].includes(t.stage)||pending?.stage==='arrived';
 const i=customer?0:t?.stage==='done'?2:1;
 const text=t?hint[t.stage]:'选择路线，核对多单并发送提议';
 $('next').innerHTML='<b>'+(i===0?who(pending.owner):i===1?who(rider):'企业端')+'</b>'+text;
 $('next').className=i===1?'r':i===2?'end':'';
 frames.forEach((f,k)=>f.classList.toggle('active',i===k));
 owner=locate(0)||owner;
 const owners=list.length?[...new Set(list.map(o=>o.owner))]:['s01','s03'];
 const choices=owners.map(id=>'<button data-pane-index="0" data-uid="'+id+'" class="'+(owner===id?'on':'')+'">'+who(id)+'</button>').join('');
 const controls='发单人 '+choices+'<button data-pane-index="1" data-uid="'+rider+'">骑士 · '+who(rider)+'</button>';
 if($('owners').innerHTML!==controls)$('owners').innerHTML=controls;
 $('status').textContent='三端同步 · '+list.length+' 单协同';
 $('code').textContent='V5.0 / '+s.rev;
 $('status').classList.remove('bad')
}
async function get(path){const res=await fetch(path,{signal:AbortSignal.timeout(4500)});if(!res.ok)throw Error();return res.json()}
async function sync(){
 if(fetching||document.hidden)return;fetching=true;
 try{
  if(!people)people=(await get('/api/config')).people;
  let s=await get('/api/trips?uid='+(locate(1)||'s02'));
  if((s.busy||s.rider)&&!s.trip)s=await get('/api/trips?uid='+s.rider);
  update(s)
 }catch{$('status').textContent='连接中断，正在重试';$('status').classList.add('bad')}
 finally{fetching=false}
}
sync();setInterval(sync,900);
