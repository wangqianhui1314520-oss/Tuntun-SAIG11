import {icon} from './icons.js';
const storageKey='tuntun.onboard.v2';
function seen(){try{return localStorage.getItem(storageKey)==='done'}catch{return false}}
let active=!seen(),index=0;
const lesson=document.getElementById('lesson');
const pages=[
 ['先说想吃什么','写上餐品、地点、最晚时间和积分。生成任务卡后，还可以修改。'],
 ['看谁刚好顺路','确认任务卡才会发出邀请。附近的豚豚先看主人规则，通过后再问本人。'],
 ['由两位主人拍板','在同一屏幕轮流扮演两位主人。帮带人提议、发单人同意，再由帮带人复核。'],
 ['拿到餐，再转积分','先确认见面收餐，再单独授权转出虚拟积分。双方互评后，可以回看确认记录。']
];
function end(){
 active=false;
 try{localStorage.setItem(storageKey,'done')}catch{}
 lesson.hidden=true;lesson.innerHTML='';
 document.querySelectorAll('.spot').forEach(e=>e.classList.remove('spot'))
}
export function tourDraw(stage){
 document.querySelectorAll('.spot').forEach(e=>e.classList.remove('spot'));
 if(!active)return;
 const [title,copy]=pages[index];
 const steps=['.composer','.right','.journey','footer [data-do="audit"]'];
 if(stage!=='start'){steps[0]='.mid';steps[2]='#rail'}
 const target=document.querySelector(steps[index]);
 if(index!==0||stage!=='start')target?.classList.add('spot');
 lesson.hidden=false;
 lesson.innerHTML='<div class="lesson-icon">'+icon(['spark','friends','shield','coin'][index],23)+'</div><div class="lesson-info"><b><span>新手引导 '+(index+1)+'/4</span>'+title+'</b><p>'+copy+'</p></div><div class="lesson-actions">'+(index?'<button data-do="tourprev">上一步</button>':'')+'<button class="go" data-do="tournext">'+(index===3?'我知道了':'下一步')+icon(index===3?'done':'right',15)+'</button>'+(index<3?'<button data-do="tourskip">跳过</button>':'')+'</div>';
}
export function tourAction(action,stage){
 if(action==='tutorial'){index=0;active=true}
 else if(action==='tourprev'){index=Math.max(0,index-1)}
 else if(action==='tourskip'||(action==='tournext'&&index===3)){
   end();document.querySelector('[data-do=tutorial]').focus({preventScroll:true});window.scrollTo({top:0});return
 }else if(action==='tournext'){index++}
 else return;
 tourDraw(stage);
 const spot=document.querySelector('.spot');
 lesson.classList.toggle('pinned',index>0);
 if(index===0){window.scrollTo({top:0})}
 else if(spot){
  const target=spot.getBoundingClientRect();
  if(innerWidth<=1050||target.top<lesson.offsetHeight+12||target.bottom>innerHeight-6)
   window.scrollTo({top:Math.max(0,window.scrollY+target.top-lesson.offsetHeight-21)});
  else lesson.scrollIntoView({block:'nearest'});
 }
 document.querySelector('[data-do=tournext]')?.focus({preventScroll:true});
}
export function advanceGuide(stage){
 if(!active)return;
 lesson.classList.remove('pinned');
 if(stage==='start'||stage==='draft')index=0;
 if(stage==='matching')index=1;
 if(stage==='offered')index=2;
 if(stage==='agreed')index=3;
 if(stage==='received'||stage==='done')end();
}
