import {icon} from './icons.js';

// Only this view owns the conversation. Ordering always goes back to the role's draft editor.
const views = {chat:'AI 对话', templates:'场景模板', import:'外卖导入', history:'历史订单'};
const platforms = ['美团','饿了么','京东外卖','其他外卖'];
const example = '美团外卖\n订单号：MT202612180087\n商品：照烧鸡腿饭 × 1\n送达地点：3号楼大堂\n期望送达：12:25\n跑腿费：6积分';
const ridePrompts=[
 ['route','回宿舍顺路吗？','20 分钟内到 3 号楼','我在二食堂，准备回3号楼，还有20分钟，推荐最顺路的方案。'],
 ['rain','下雨了怎么办？','试算雨天路线','如果下雨，帮我看走哪条路线合适，有没有超时风险？'],
 ['timer','上课别迟到','12:20 前回去','我12:20上课，推荐最快送达的方案，避开坡路。'],
 ['coin','多带一单呢？','比较积分与余量','再加一单会不会迟到？比较积分优先和最顺路。']
];
const mealPrompts = [
  ['spark','今天吃什么？','帮我挑一份午餐','今天吃什么？帮我推荐一份午餐。'],
  ['bowl','想吃清淡点','少油少盐怎么选','今天想吃清淡一点，少油少盐，推荐什么？'],
  ['timer','运动后吃什么？','按场景搭配午餐','刚运动完，午餐怎么搭配？'],
  ['book','积分怎么转？','了解互助规则','帮我带饭的同学什么时候能收到积分？']
];
const pictures = new Map([
  ['照烧鸡腿饭','bento'],['鸡腿饭','bento'],['热干面','noodle'],['牛肉面','beef'],
  ['番茄炒蛋饭','tomato'],['番茄炒蛋','tomato'],['番茄炒蛋盖饭','tomato'],
  ['黄焖鸡米饭','chicken'],['黄焖鸡饭','chicken'],['黄焖鸡','chicken'],
  ['蛋炒饭','rice'],['鸡蛋炒饭','rice'],['宫保鸡丁饭','spicy']
]);
function picture(item){
  const type=pictures.get(String(item).split(' × ')[0]);
  return type ? `<span class="ai-food ai-${type}" aria-hidden="true"></span>` :
    `<span class="ai-food">${icon('bowl',24)}</span>`;
}
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(action,label,attrs='')=>`<button type="button" data-ai="${action}" ${attrs}>${label}</button>`;
const title=(name,info)=>`<div class="ai-caption"><h3>${esc(name)}</h3><p>${esc(info)}</p></div>`;
const wait=`<div class="ai-wait" role="status"><span></span><span></span><span></span>正在等待 DeepSeek V4.1 Flash 回复…</div>`;
const privateHint='请只用虚构信息，去掉姓名、电话、地址或取餐码后再试。';
function sensitive(value){
  const raw=String(value??'').normalize('NFKC');
  const s=raw.replace(/[\s\u200b-\u200f()._-]/g,'');
  return /@|https?:\/\/|sk-[a-z0-9_-]{6,}|bearer\s+[a-z0-9]+|api[ _-]?key|密钥|密码/i.test(raw)||
    /(?<!\d)(?:(?:86)?1[3-9]\d{9}|0\d{9,11}|\d{17}[\dXx])(?!\d)|[一二三四五六七八九零〇幺]{8}/.test(s)||
    /(?:手机号?|电话|身份证|QQ|微信|学号|取餐码|验证码|门牌号)[:是]?[a-z\d]{3,}/i.test(s)||
    /(?:姓名|我叫|收货人|收件人|联系人|详细地址|宿舍号|住址)[:是]?[\u4e00-\u9fa5a-z\d]{2,}|(?:路|街|巷)\d+号|\d{2,4}(室|寝|宿舍)|(?:宿舍|寝室|房间)\d{2,}/i.test(s);
}
const privateChat=value=>sensitive(value)||/(?:\d[.\s-]?){7}|订单号[\s:：#]*[a-zA-Z0-9]|取餐码|手机号|学号|身份证|我的名字|联系我|加微信|加QQ/i.test(value.normalize('NFKC'));
const externalNumber=value=>typeof value==='string'&&/^(?=.*\d)[A-Za-z0-9]{6,40}$/.test(value)&&!sensitive(value);
const chatModel='DeepSeek V4.1 Flash';
const configureHint='请到「企业端 → AI 配置」保存密钥并测试连接。';
function chatError(err){
  const message=String(err?.message||'').slice(0,160);
  if(/密钥|未启用|未配置|认证失败|鉴权|api[ _-]?key|401/i.test(message)){
    const reason=sensitive(message.replace(/密钥|api[ _-]?key/ig,''))?'DeepSeek 配置异常。':message;
    return reason+(/企业端/.test(reason)?'':' '+configureHint);
  }
  return displayError(err);
}
const displayError=err=>err?.message&&!sensitive(err.message)?String(err.message).slice(0,150):'操作未完成，请核对虚拟资料后重试。';

async function api(route,body,signal){
  const controller=new AbortController();
  const abort=()=>controller.abort();
  if(signal.aborted)abort();
  else signal.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,route.endsWith('ask')||route==='chat'?45000:10000);
  try{
    const res=await fetch('/api/'+route,{cache:'no-store',signal:controller.signal,redirect:'error',
      ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
    });
    const data=await res.json();
    if(!res.ok||data.error)throw new Error(data.error||'操作未完成，请重试。');
    return data;
  }catch(err){
    if(controller.signal.aborted)throw new Error(route.endsWith('ask')||route==='chat'?'DeepSeek 回复超时，请重试。':'操作超时，请重试。');
    if(err.name==='TypeError')throw new Error('连接中断，请检查演示服务后重试。');
    if(err.name==='SyntaxError')throw new Error('服务返回异常，请稍后再试。');
    throw err;
  }finally{
    clearTimeout(timer);
    signal.removeEventListener('abort',abort);
  }
}

export function setupAssistant({getUser,getConfig,importDraft,canDraft,ride}){
  const prompts=ride?ridePrompts:mealPrompts;
  const dialog=document.createElement('dialog');
  dialog.id='aiDialog';
  dialog.setAttribute('aria-labelledby','aiTitle');
  dialog.innerHTML=`
    <div class="ai-bar">
      <i aria-hidden="true" class="ai-avatar"></i>
      <h2 id="aiTitle">${ride?'骑士助手':'豚豚助手'}</h2>
      <span id="aiOwner"></span>
      ${btn('clear',icon('plus',15)+'新对话','id="aiClear" hidden')}
      ${btn('close',icon('close',19),'id="aiClose" aria-label="关闭助手" autofocus')}
    </div>
    <nav aria-label="助手功能">${Object.entries(ride?{chat:'AI 对话',campus:'顺路筛单',sky:'天气提醒',steps:'交接提示'}:views).map(([mode,name])=>btn('tab',name,`data-mode="${mode}"`)).join('')}</nav>
    <div id="aiBody"></div>
    <div id="aiNotice" role="status" hidden></div>
    <div id="aiTip"></div>`;
  document.body.append(dialog);

  const $=id=>dialog.querySelector('#'+id);
  const body=$('aiBody');
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  const tts=window.speechSynthesis;
  let uid,mode,turns=[],templates=[],orders=[],preview=null,session,writing=false;
  let reading=false,handsFree=false,listening=null,speech=null,asking=false,voiceMode=false;
  let retryQuestion='';
  function notify(message='',retry=''){
    retryQuestion=retry;
    $('aiNotice').textContent=message;
    if(retry)$('aiNotice').insertAdjacentHTML('beforeend',btn('retryChat','重试','id="aiRetryChat"'));
    $('aiNotice').hidden=!message;
  }
  function dispose(){
    session?.abort();
    session=null;
    stopAudio();
    asking=false;
    if(turns.length&&!turns.at(-1).reply)turns.pop();
    preview=null;
    orders=[];
    body.replaceChildren();
    notify();
  }
  function clearAccount(){
    turns=[];
    reading=false;
    uid=null;
    $('aiOwner').textContent='';
  }
  function current(){
    if(!dialog.open)return false;
    if(uid===getUser())return true;
    dialog.close();
    dispose();
    clearAccount();
    return false;
  }
  function syncDraft(){
    const editable=canDraft();
    dialog.querySelectorAll('[data-draft]').forEach(el=>{el.disabled=writing||!editable});
    if(ride&&mode==='chat'){$('aiTip').innerHTML=icon('shield',14)+'虚拟路线发给 DeepSeek · 仅建议，不代接';return}
    const tip=mode==='chat'?'DeepSeek 云端对话 · 只用虚构资料':'仅限虚构信息';
    $('aiTip').innerHTML=icon('shield',14)+tip+(editable?' · 草稿不会自动发单':' · 仅浏览');
  }
  new MutationObserver(()=>{
    if(dialog.open){if(current())syncDraft()}
    else if(uid&&uid!==getUser())clearAccount();
  }).observe(document.body,{attributes:true});
  dialog.addEventListener('close',()=>{if(!dialog.open)dispose()});
  dialog.addEventListener('cancel',e=>{if(writing)e.preventDefault()});
  window.addEventListener('pagehide',()=>{if(dialog.open)dialog.close();dispose();clearAccount()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopAudio()});
  // On narrow screens the parent can hide this iframe without hiding the browser tab.
  if(window.top!==window.self&&window.IntersectionObserver){
    new IntersectionObserver(([entry])=>{
      if(!entry.isIntersecting&&dialog.open)stopAudio();
    }).observe(dialog);
  }

  async function draft(payload){
    if(!current()||writing)return;
    if(!canDraft())return notify('请在发单端空闲时生成草稿。');
    if(!payload?.text?.trim())return notify('请先填写餐品。');
    if(sensitive(payload.text))return notify(privateHint);
    stopAudio();
    writing=true;
    syncDraft();
    notify('正在生成可编辑的草稿…');
    const view=session;
    try{
      const ok=await importDraft(payload);
      if(view!==session||!current())return;
      if(ok)dialog.close();
      else notify('草稿未生成，请核对内容和当前订单状态。');
    }catch(err){
      if(view===session&&current())notify(displayError(err));
    }finally{
      writing=false;
      if(dialog.open)syncDraft();
    }
  }

  function show(view='chat',question=''){
    if(writing)return;
    dispose();
    if(uid!==getUser())clearAccount();
    uid=getUser();
    mode=Object.hasOwn(views,view)?view:'chat';
    voiceMode=view==='voice';
    session=new AbortController();
    const name=getConfig()?.people?.find(p=>p.id===uid)?.name;
    $('aiOwner').textContent=name||'';
    $('aiClear').hidden=mode!=='chat'||!turns.length;
    dialog.querySelectorAll('[data-mode]').forEach(el=>el.setAttribute('aria-pressed',String(mode===el.dataset.mode)));
    if(!dialog.open)dialog.showModal();
    if(mode==='chat'){drawChat();if(question)ask(question)}
    else if(mode==='import')drawImport();
    else loadList(session.signal);
    syncDraft();
  }


  function drawChat(){
    body.innerHTML=`
      <div class="ai-scroll" id="aiLog" role="log" aria-label="豚豚对话" tabindex="0"></div>
      <div class="ai-composer">
        <div class="ai-tools">
          ${btn('mic','','id="aiMic"')}
          ${btn('read','','id="aiRead"')}
          ${btn('continuous','','id="aiContinuous"')}
        </div>
        <div id="aiVoice" role="status" hidden></div>
        <div class="ai-input">
          <textarea id="aiChatInput" aria-label="问豚豚" rows="1" maxlength="500" autocomplete="off" placeholder="${ride?'说说你在哪、要去哪，几点前到…':'说说口味，或问我怎么带饭…'}"></textarea>
          ${btn('send',icon('send',20),'id="aiSend" class="ai-main" aria-label="发送" title="发送（Enter）"')}
        </div>
      </div>`;
    drawLog();
    updateVoice();
    const opened=session;
    api('ai/status',null,opened.signal).then(status=>{
      if(opened!==session||!current()||!$('aiModel')||status.configured!==false)return;
      $('aiModel').textContent='AI 尚未配置';
      $('aiIntro').textContent=configureHint;
      const go=document.createElement('a');go.href='/admin?tab=ai';go.target='_blank';go.rel='noopener';
      go.textContent='打开 AI 配置 ↗';go.className='goConfig5';$('aiIntro').append(go);
    }).catch(()=>{}); // 问答请求独立返回具体错误；状态只作为进入时的提示。
    if(voiceMode&&(!Recognition||!window.isSecureContext))notify('当前浏览器不支持语音识别，请用本机新版 Chrome、Edge 或直接打字。');
  }
  function welcome(){
    return `<div class="ai-welcome">
      <div class="ai-hello">
        <div>${icon('spark',15)} <span id="aiModel">${chatModel}</span></div>
        <h3>${ride?'这趟准备去哪儿？':'今天想吃点什么？'}</h3>
        <p id="aiIntro">${ride?'说说时间和位置，帮你比较顺路单、天气和绕行。':'告诉我口味，我来挑餐。<br>带饭流程也可以问我。'}</p>
        <i aria-hidden="true"></i>
      </div>
      <h4>试着问我</h4>
      <div class="ai-prompts">${prompts.map(([glyph,name,copy],i)=>btn('prompt',
        `<i>${icon(glyph,19)}</i><b>${name}</b><span>${copy}</span>`,`data-index="${i}"`)).join('')}</div>
    </div>`;
  }
  function bubble(turn,i){
    const {message,reply}=turn;
    const question=`<div class="ai-question">${esc(message)}</div>`;
    if(!reply)return question+wait;
    const refs=Array.isArray(reply.sources)?reply.sources.filter(source=>typeof source==='string'&&!sensitive(source)):[];
    const route=reply.route?.plans.find(p=>p.mode===reply.choice);
    const link=route&&ride?.visible?btn('useRoute',icon('route',18)+'<b>'+route.ids.length+' 单 · '+route.minutes+' 分钟</b> 查看方案 '+icon('right',15),`data-turn="${i}" class="ai-option routeAI"`):'';
    const cards=(reply.suggestions||[]).map((s,j)=>btn('suggestion',
      `${picture(s.dish)}<span><b>${esc(s.title||s.dish)}</b><small>${esc(s.reason)}</small></span>
        <strong>填入草稿 ${icon('right',14)}</strong>`,
      `data-draft data-turn="${i}" data-index="${j}" class="ai-option" title="${esc(s.text)}"`)).join('');
    return question+`<article class="ai-answer">
      <div class="ai-byline"><i class="ai-avatar"></i>豚豚<span>${esc(reply.mode)}</span>
        ${btn('play',icon('speaker',14)+'朗读',`data-turn="${i}"`)}
      </div>
      <p>${esc(reply.answer)}</p>
      ${refs.length?`<div class="ai-sources">${icon('book',14)}<span>参考 · ${refs.map(esc).join('、')}</span></div>`:''}
      ${link}${cards}
    </article>`;
  }
  function drawLog(){
    const log=$('aiLog');
    log.innerHTML=turns.length?turns.map(bubble).join(''):welcome();
    $('aiClear').hidden=!turns.length;
    if(turns.length){
      const last=[...log.querySelectorAll('.ai-question')].pop();
      if(last)log.scrollTop=last.offsetTop-10;
    }
    syncDraft();
  }
  async function ask(text){
    const field=$('aiChatInput');
    const message=(text??field.value).trim();
    if(asking||writing||!current())return;
    if(!message)return field.focus();
    if(privateChat(message)||message.length>500){
      stopAudio();
      if(privateChat(message))field.value='';
      notify(message.length>500?'请把问题缩短到 500 字以内。':privateHint);
      return;
    }
    notify();
    if(!handsFree)stopAudio();
    const view=session;
    const history=turns.slice(-3).flatMap(t=>[
      {role:'user',content:t.message},{role:'assistant',content:t.reply.answer.slice(0,500)}
    ]);
    const turn={message};
    if(!text||handsFree)field.value='';
    resize(field);
    asking=true;
    turns.push(turn);
    drawLog();
    updateVoice();
    try{
      const context=ride?ride.context():{};
      const previous=turns.at(-2)?.reply?.route;
      if(ride&&previous&&!previous.advisory&&previous.rev===context.rev&&/那|换成|再|如果|假如|刚才|还是|能否|下雨|改成|上课|爬坡|绕路/.test(message)){
        context.prefs=previous.prefs;
        if(!/实况|天气|下雨|雷暴/.test(message))context.weather=previous.weather.live?'live':previous.weather.code
      }
      const reply=await api(ride?'trips/ask':'chat',{uid,message,history,...context},view.signal);
      if(view!==session||!current())return;
      if(reply.mode!==chatModel)throw new Error('未收到指定模型的回复，请检查企业端 AI 配置。');
      if(!reply.answer?.trim()||sensitive(reply.answer)||sensitive(reply.mode))
        throw new Error('请换一种问法，并仅使用虚构信息。');
      reply.suggestions=Array.isArray(reply.suggestions)?reply.suggestions.filter(s=>s?.text&&!sensitive([s.text,s.title,s.reason,s.dish].join('，'))):[];
      turn.reply=reply;
      if(turns.length>16)turns.shift();
      drawLog();
      if((reading||handsFree)&&!document.hidden)speak(turns.length-1);
    }catch(err){
      if(view!==session||!current())return;
      turns.pop();
      if(!field.value){field.value=message;resize(field)}
      stopAudio();
      drawLog();
      notify(chatError(err),message);
    }finally{
      if(view===session){
        asking=false;
        updateVoice();
      }
    }
  }
  function resize(field){
    field.style.height='auto';
    field.style.height=Math.min(field.scrollHeight,105)+'px';
  }

  // A single recognizer or utterance at a time. Late callbacks from cancelled sessions are ignored.
  function updateVoice(){
    if(!$('aiChatInput'))return;
    const active=!!listening;
    const mic=$('aiMic'),read=$('aiRead'),loop=$('aiContinuous');
    mic.innerHTML=active&&!handsFree?icon('stop',15)+'结束听写':icon('mic',16)+'语音输入';
    read.innerHTML=icon('speaker',15)+(reading?'关闭朗读':'自动朗读');
    loop.innerHTML=handsFree?icon('stop',15)+'结束对话':icon('reset',15)+'连续对话';
    mic.disabled=asking||handsFree;
    mic.classList.toggle('ai-voice-ready',voiceMode&&!active&&!speech&&!handsFree);
    read.disabled=handsFree;
    loop.disabled=asking&&!handsFree;
    loop.title='说完自动提问，听完回复继续。浏览器可能联网处理语音。';
    mic.title='中文听写，校对后手动发送。浏览器可能联网处理语音。';
    mic.setAttribute('aria-pressed',String(active&&!handsFree));
    read.setAttribute('aria-pressed',String(reading||handsFree));
    loop.setAttribute('aria-pressed',String(handsFree));
    $('aiChatInput').readOnly=active||handsFree;
    $('aiSend').disabled=asking||handsFree||active;
    dialog.querySelectorAll('[data-ai="prompt"]').forEach(el=>el.disabled=active||handsFree);
    const hint=$('aiVoice');
    hint.classList.toggle('ai-live',active);
    hint.textContent=active?(handsFree?'正在听，说完会自动提问。':'正在听，结束后可编辑再发送。'):
      speech?(handsFree?'豚豚正在回答，读完继续听。':'正在朗读回复。'):
      handsFree?'正在等豚豚回答…':
      voiceMode?'浏览器可能联网处理语音，仅说虚构信息。听写后手动发送，连续对话会自动提问。':'';
    hint.hidden=!hint.textContent;
    dialog.querySelectorAll('[data-ai="play"]').forEach(button=>{
      const playing=speech?.index===Number(button.dataset.turn);
      button.innerHTML=playing?icon('stop',14)+'停止':icon('speaker',14)+'朗读';
      button.disabled=asking||handsFree&&!playing;
    });
  }
  function stopAudio(){
    handsFree=false;
    const rec=listening,utterance=speech;
    listening=null;
    speech=null;
    if(rec)try{rec.abort()}catch{}
    if(utterance)tts.cancel();
    updateVoice();
  }
  function audioError(message){
    stopAudio();
    notify(message);
  }
  function canRead(){
    if(tts&&window.SpeechSynthesisUtterance)return true;
    audioError('当前浏览器不支持朗读，请直接查看文字回复。');
    return false;
  }
  function speak(index){
    if(!canRead()||!current())return;
    notify();
    try{
      const utterance=new SpeechSynthesisUtterance(turns[index].reply.answer);
      speech={utterance,index};
      utterance.lang='zh-CN';
      utterance.onend=()=>{
        if(speech?.utterance!==utterance||!current())return;
        speech=null;
        if(handsFree&&!document.hidden)listen();
        else updateVoice();
      };
      utterance.onerror=()=>{
        if(speech?.utterance!==utterance)return;
        reading=false;
        audioError('朗读失败，请检查系统中文语音包，或直接阅读回复。');
      };
      updateVoice();
      tts.speak(utterance);
    }catch{
      reading=false;
      audioError('朗读暂不可用，请直接阅读回复。');
    }
  }
  function listen(){
    if(!current()||document.hidden||listening)return;
    if(!Recognition||!window.isSecureContext)return audioError('此环境不支持语音识别，请用本机新版 Chrome、Edge 或直接打字。');
    const field=$('aiChatInput'),prefix=field.value.trim();
    const errors={
      'not-allowed':'麦克风未获授权。请在浏览器网站设置中允许麦克风，或直接打字。',
      'service-not-allowed':'浏览器已禁用语音识别服务，请检查权限或直接打字。',
      'audio-capture':'未检测到可用麦克风，请检查设备或直接打字。',
      'no-speech':'没有听清，请重新点击语音输入，或直接打字。',
      'network':'语音识别服务连接失败，请检查网络或直接打字。',
      'language-not-supported':'当前浏览器不支持普通话识别，请直接打字。'
    };
    notify();
    try{
      const rec=new Recognition();
      listening=rec;
      rec.lang='zh-CN';
      rec.continuous=false;
      rec.interimResults=true;
      let final='';
      rec.onresult=e=>{
        if(listening!==rec||!current())return;
        const results=Array.from(e.results);
        const heard=results.map(r=>r[0].transcript).join('').trim();
        if(privateChat(prefix+heard)||prefix.length+heard.length>500){
          field.value=prefix;
          audioError(privateChat(prefix+heard)?privateHint:'听写超过 500 字，请分段提问。');
          return;
        }
        final=results.filter(r=>r.isFinal).map(r=>r[0].transcript).join('').trim();
        field.value=prefix+heard;
        resize(field);
      };
      rec.onerror=e=>{if(listening===rec)audioError(errors[e.error]||'听写已中断，请重试或直接打字。')};
      rec.onend=()=>{
        if(listening!==rec||!current())return;
        listening=null;
        if(!final)return audioError(errors['no-speech']);
        field.value=prefix+final;
        resize(field);
        if(handsFree)ask(field.value);
        else{
          updateVoice();
          field.focus({preventScroll:true});
        }
      };
      updateVoice();
      rec.start();
    }catch{audioError('语音识别启动失败，请检查麦克风权限或直接打字。')}
  }

  async function loadList(signal){
    body.innerHTML=`<div class="ai-scroll">${wait}</div>`;
    try{
      const history=mode==='history';
      const data=await api(history?'history?uid='+encodeURIComponent(uid):'templates',null,signal);
      if(signal.aborted||!current())return;
      if(history){
        orders=data.orders;
        drawHistory();
      }else{
        templates=data.items;
        drawTemplates();
      }
    }catch(err){
      if(signal.aborted||!current())return;
      body.innerHTML=`<div class="ai-empty">${icon('reset',28)}${esc(displayError(err))}${btn('retry','重新加载','class="ai-lite"')}</div>`;
    }
  }
  function drawTemplates(index=0){
    const categories=['全部',...new Set(templates.map(t=>t.category))],category=categories[index];
    body.innerHTML=`<div class="ai-scroll">
      ${title('挑一个适合你的场景','点选模板生成草稿，再调整餐品、时间和地点。')}
      <div class="ai-filter" aria-label="模板分类">${categories.map((c,i)=>btn('filter',esc(c),`data-index="${i}" aria-pressed="${category===c}"`)).join('')}</div>
      <div class="ai-list">${templates.map((t,i)=>category!=='全部'&&category!==t.category?'':btn('template',
        `${picture(t.dish)}<span><b>${esc(t.title)}</b><small>${esc(t.description)}</small>
          <span class="ai-detail">${esc(t.text)}</span></span>${icon('right',16)}`,
        `data-draft class="ai-option" data-index="${i}" title="用此模板生成草稿"`)).join('')}</div>
      ${templates.length?'':'<div class="ai-empty">暂无可用模板</div>'}
    </div>`;
    syncDraft();
  }
  function drawHistory(){
    const names={matching:'等答复',empty:'无人接单',offered:'已提议',accepted:'待复核',agreed:'已约好',picked:'已取餐',
      arrived:'已到达',received:'已收餐',settled:'待互评',done:'已完成',cancelled:'已撤回'};
    const history=orders.map(({card:c,at,source,stage,orderRef,requester,terms},i)=>{
      const date=new Date(at);
      const time=Number.isNaN(date.getTime())?'':date.toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
      const label=names[stage]||'已归档';
      const external=platforms.includes(source)||!!orderRef;
      return `<article class="ai-record">
        <div><time>${esc(time)}</time><span>${requester===uid?'我发单':'我帮带'} · ${esc(label)}</span></div>
        <div>${picture(c.item)}<div><b>${esc(c.item)}</b>
          <small>${esc(c.place)} · ${terms?.eta?esc(terms.eta):esc(c.deadline)+' 前'} · ${esc(terms?.points??c.points)} 积分</small>
          ${external?`<small>${esc(source)} · 尾号 ${esc(String(orderRef).slice(-4))}</small>`:''}</div>
          ${!external&&stage==='done'&&c.item?btn('repeat','再来一份',`class="ai-lite" data-draft data-index="${i}"`):''}
        </div>
      </article>`;
    }).join('');
    body.innerHTML=`<div class="ai-scroll">
      ${title('我的历史订单','完成单可复用餐品、地点、时间和积分，请重新核对。外卖单需另行导入。')}
      <div class="ai-list">${history||`<div class="ai-empty"><i class="ai-avatar"></i><b>还没有历史订单</b>在这里可以回顾已完成的午餐。${btn('toChat','问问今天吃什么','class="ai-lite"')}</div>`}</div>
    </div>`;
    syncDraft();
  }

  function drawImport(){
    preview=null;
    body.innerHTML=`<div class="ai-scroll">
      ${title('导入外卖单','只用自己的模拟订单，不填姓名、电话、私密地址或取餐码。原文不进历史，不连接支付。')}
      <div class="ai-entry">
        <div class="ai-between"><label for="aiImportText">虚构订单</label>
          <div class="ai-sources-input">${btn('example',icon('receipt',15)+'填入示例','id="aiImportExample"')}
            ${btn('paste',icon('down',16)+'粘贴','id="aiPaste" class="ai-lite" aria-label="从剪贴板粘贴"')}</div>
        </div>
        <textarea id="aiImportText" autocomplete="off" maxlength="4000" placeholder="粘贴模拟订单，或手填餐品与交接要求，再补充下方平台和单号。"></textarea>
        <div class="ai-fields">
          <label>外卖平台<select id="aiSource"><option value="">自动识别</option>${platforms.map(p=>`<option>${p}</option>`).join('')}</select></label>
          <label>模拟订单号<input id="aiOrderNo" maxlength="128" autocomplete="off" spellcheck="false" placeholder="自动识别或手填"></label>
        </div>
        <small>单号为 6–40 位字母或数字，至少含一个数字。</small>
        ${btn('preview','识别并预览 '+icon('arrow',17),'id="aiPreview" class="ai-main"')}
      </div>
    </div>`;
  }
  async function paste(){
    const target=$('aiImportText');
    try{
      const value=await navigator.clipboard.readText();
      if(!target.isConnected||target.disabled||!current())return;
      if(!value?.trim())return notify('剪贴板里没有文字，请手动粘贴。');
      if(sensitive(value))return notify(privateHint);
      if(value.length>4000)return notify('请将模拟订单精简至 4000 字内。');
      target.value=value;
      notify();
    }catch{
      if(target.isConnected&&!target.disabled&&current()){
        target.focus();
        notify('未能读取剪贴板，请在输入框内手动粘贴。');
      }
    }
  }
  async function recognize(){
    const view=session;
    const text=(preview?$('aiNormalized'):$('aiImportText')).value.trim();
    const source=preview?.source??$('aiSource').value;
    const orderNo=preview?.orderNo??$('aiOrderNo').value.trim();
    if(sensitive(text)||sensitive(orderNo)){
      if(sensitive(text))(preview?$('aiNormalized'):$('aiImportText')).value='';
      if(sensitive(orderNo)&&!preview)$('aiOrderNo').value='';
      return notify(privateHint);
    }
    if(!text)return notify('请先粘贴虚构订单，或填写餐品和交接要求。');
    const controls=body.querySelectorAll('button,input,textarea,select');
    controls.forEach(el=>el.disabled=true);
    notify('正在识别订单…');
    try{
      const data=await api('import',{uid,text,...(source&&{source}),...(orderNo&&{orderNo})},view.signal);
      if(view!==session||!current())return;
      if(!platforms.includes(data.source)||!externalNumber(data.orderNo))throw new Error('请核对外卖平台和模拟单号后重试。');
      if(!data.text||sensitive(data.text)||sensitive(JSON.stringify(data.card)))throw new Error('请移除个人资料并填写模拟餐品后重试。');
      preview=data;
      notify();
      drawPreview();
    }catch(err){
      if(view===session&&current())notify(displayError(err));
    }finally{
      controls.forEach(el=>el.disabled=false);
      if(view===session&&dialog.open)syncDraft();
    }
  }
  function drawPreview(){
    const {source,orderNo,text,card:c}=preview;
    body.innerHTML=`<div class="ai-scroll">
      ${title('核对识别结果','可直接修改需求。生成任务卡后，还能逐项调整。')}
      <div class="ai-entry">
        <div class="ai-between"><b>${esc(source)} · 尾号 ${esc(orderNo.slice(-4))}</b>${btn('again','重新填写')}</div>
        <div id="aiSummary">
          <div>${picture(c.item)}<b>${esc(c.item||'餐品待补充')}</b></div>
          <div>${icon('pin',15)}${esc(c.place||'地点待补充')}</div>
          <div>${icon('timer',15)}${c.deadline?esc(c.deadline)+' 前':'时间待补充'}</div>
          <div>${icon('coin',15)}${c.points?esc(c.points)+' 虚拟积分':'积分待补充'}</div>
        </div>
        <div class="ai-between"><label for="aiNormalized">带饭需求</label>
          ${btn('preview',icon('reset',14)+'更新预览','id="aiRefresh" hidden')}</div>
        <textarea id="aiNormalized" maxlength="200" autocomplete="off">${esc(text)}</textarea>
        ${btn('importDraft','导入可编辑草稿 '+icon('arrow',17),'id="aiImportDraft" class="ai-main" data-draft')}
      </div>
    </div>`;
    syncDraft();
  }

  function checkInput(field){
    if(field.nodeName!=='TEXTAREA'&&field.nodeName!=='INPUT')return;
    if(sensitive(field.value)&&field.id!=='aiOrderNo'&&field.id!=='aiImportText'){
      field.value='';
      notify(privateHint);
    }else notify();
    if(field.id==='aiChatInput')resize(field);
    if(field.id==='aiNormalized'){
      const changed=field.value.trim()!==preview.text;
      $('aiSummary').hidden=changed;
      $('aiRefresh').hidden=!changed;
    }
  }
  dialog.addEventListener('paste',e=>{
    const text=e.clipboardData?.getData('text');
    if(!text)return;
    const blocked=e.target.id==='aiChatInput'?privateChat(text):sensitive(text);
    if(blocked||text.length>e.target.maxLength){
      e.preventDefault();
      notify(blocked?privateHint:`内容太长，请精简至 ${e.target.maxLength} 字内。`);
    }
  });
  dialog.addEventListener('input',e=>{if(!e.isComposing)checkInput(e.target)});
  dialog.addEventListener('compositionend',e=>checkInput(e.target));
  dialog.addEventListener('keydown',e=>{
    if(e.target.id!=='aiChatInput'||e.isComposing||e.key!=='Enter'||e.shiftKey)return;
    e.preventDefault();
    if(!e.repeat&&!e.target.readOnly)ask();
  });
  dialog.addEventListener('click',e=>{
    const el=e.target.closest('button[data-ai]');
    if(!el||el.disabled||writing||!current())return;
    const i=Number(el.dataset.index),turn=Number(el.dataset.turn);
    switch(el.dataset.ai){
      case 'close':dialog.close();break;
      case 'tab':{
        const key=el.dataset.mode;
        if(ride&&key!=='chat'){
          const next={campus:'根据现在的行程设置，有哪些能按时完成的顺路单？比较三种方案。',sky:'看看现在的天气场景，提醒我路上要注意什么。',steps:'按这次路线帮我列出逐站取送清单，何时要等对方确认？'};
          if(asking||!next[key])break;
          const field=$('aiChatInput');field.value=next[key];resize(field);field.focus();notify('问题已填好，发送后获取本次行程建议。');
        }else if(mode!==key)show(key);
        break;
      }
      case 'retry':show(mode);break;
      case 'retryChat':{
        const q=retryQuestion;
        if(q)ask($('aiChatInput').value.trim()===q?undefined:q);
        break;
      }
      case 'clear':turns=[];show();break;
      case 'toChat':show();break;
      case 'send':ask();break;
      case 'prompt':ask(prompts[i][3]);break;
      case 'useRoute':{
        const r=turns[turn].reply;
        if(!ride.apply(r))notify('订单有新进展，请重新询问。');
        else dialog.close();
        break;
      }
      case 'suggestion':draft({text:turns[turn].reply.suggestions[i].text});break;
      case 'play':{
        const playing=speech?.index===turn;
        stopAudio();
        if(!playing)speak(turn);
        break;
      }
      case 'read':
        if(!reading&&!canRead())break;
        reading=!reading;
        stopAudio();
        notify(reading?'收到新回复时会自动朗读。':'');
        break;
      case 'mic':{
        const active=!!listening;
        voiceMode=true;
        stopAudio();
        if(!active)listen();
        break;
      }
      case 'continuous':{
        const active=handsFree;
        voiceMode=true;
        stopAudio();
        if(active)break;
        if($('aiChatInput').value.trim())return notify('请先发送或清空输入框，再开启连续对话。');
        if(!canRead())break;
        handsFree=true;
        listen();
        break;
      }
      case 'filter':drawTemplates(i);break;
      case 'template':draft({text:templates[i].text});break;
      case 'repeat':{
        const {card,terms}=orders[i];
        draft({text:`${card.item}，${card.deadline}前送到${card.place}，跑腿费${terms?.points??card.points}积分`});
        break;
      }
      case 'example':
        $('aiImportText').value=example;
        $('aiOrderNo').value='';
        $('aiSource').value='';
        notify();
        break;
      case 'paste':paste();break;
      case 'preview':recognize();break;
      case 'again':{
        const text=$('aiNormalized').value,{source,orderNo}=preview;
        drawImport();
        $('aiImportText').value=text;
        $('aiSource').value=source;
        $('aiOrderNo').value=orderNo;
        notify();
        break;
      }
      case 'importDraft':
        draft({text:$('aiNormalized').value.trim(),orderNo:preview.orderNo,source:preview.source});
        break;
    }
  });
  return show;
}
