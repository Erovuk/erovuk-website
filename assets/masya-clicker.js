(()=>{
'use strict';
const q=s=>document.querySelector(s),pet=q('#wx-pet'),monitor=q('#wx-monitor'),toggle=q('#wx-shop-toggle'),panel=q('#wx-shop-panel');if(!pet||!monitor||!toggle||!panel)return;
const KEY='erovuk.cat.clicker.v2',LEGACY_KEY='erovuk.cat.clicker.v1';
const {cap:CAP,maxLevel:MAX_LVL,offlineMs:OFFLINE_CAP,bonusMs,price:shopPrice,goods:economyGoods}=MasyaEconomy;
const descriptions=[
  ['Почесать за ушком','Ещё одно мурчание за клик.'],
  ['Тёплая лежанка','Мася мурчит даже без тебя.'],
  ['Мягкая щётка','Поглаживания становятся приятнее.'],
  ['Заводная мышка','Развлекает Масю в твоё отсутствие.'],
  ['Запас лакомств','Настоящее кошачье счастье.'],
  ['Автокормушка','Еда по расписанию, мурчание постоянно.'],
  ['Кошачий трон','Мася официально владеет радиостанцией.'],
  ['Кошачий эфир','Каждое поглаживание слышит весь лес.']
];
const goods=economyGoods.map(([id,cost,click,passive],i)=>{
  const [name,desc]=descriptions[i];
  return {id,cost,click,passive,name,desc};
});
const clamp=(v,min,max)=>Math.max(min,Math.min(max,Number.isFinite(v)?v:min));
function readSave(){
  try{
    const saved=localStorage.getItem(KEY);
    if(saved!==null)return JSON.parse(saved);
    const legacy=JSON.parse(localStorage.getItem(LEGACY_KEY)||'null');
    const ranking=readRanking(legacy);
    return {ranking:ranking?{...ranking,events:[],prejoinThrough:0,overflow:false}:null,guestNickname:readGuestNickname(legacy)};
  }catch(_){return null}
}
function load(){const raw=readSave();const levels={};for(const g of goods)levels[g.id]=Math.floor(clamp(Number(raw?.levels?.[g.id]),0,MAX_LVL));const coins=clamp(Number(raw?.coins),0,CAP);return {coins,earned:Math.max(coins,clamp(Number(raw?.earned),0,CAP)),levels,last:raw&&Number.isFinite(raw.last)?raw.last:Date.now(),clicks:Math.floor(clamp(Number(raw?.clicks),0,CAP)),bonusUntil:clamp(Number(raw?.bonusUntil),0,Date.now()+bonusMs),ranking:readRanking(raw),rankingDraft:MasyaRanking.readDraft(raw),guestNickname:readGuestNickname(raw)}}
function readGuestNickname(raw){return typeof raw?.guestNickname==='string'?raw.guestNickname:null}
function readRanking(raw){
  const value=raw?.ranking;
  return value&&typeof value.token==='string'&&Array.isArray(value.events)&&Number.isSafeInteger(value.version)?value:null;
}
let state=load(),storageBroken=false;
function save(){
  try{localStorage.setItem(KEY,JSON.stringify(state));storageBroken=false}
  catch(_){storageBroken=true}
}
function transaction(change,{background=false}={}){
  const run=()=>{
    if(navigator.locks&&!storageBroken)state=load();
    const result=change(state,settle,Date.now());
    if(!background)render();
    save();
    return result;
  };
  return navigator.locks?navigator.locks.request(KEY,run):Promise.resolve(run());
}
function update(change){
  transaction(change).catch(console.error);
}
function checkpoint(now,force=false){
  const history=state.ranking||state.rankingDraft;
  if(baseRate()>0&&history&&(force||now-history.lastLocal>=600000))MasyaRanking.record(history,now,'p');
}
function baseRate(){return goods.reduce((v,g)=>v+state.levels[g.id]*g.passive,0)}
function bonusMultiplier(now=Date.now()){return now<state.bonusUntil?2:1}
function rate(){return baseRate()*bonusMultiplier()}
function clickGain(now=Date.now()){return (1+goods.reduce((v,g)=>v+state.levels[g.id]*g.click,0))*bonusMultiplier(now)}
function price(g){return shopPrice(g.cost,state.levels[g.id])}
function add(n){n=clamp(n,0,CAP);state.coins=Math.min(CAP,state.coins+n);state.earned=Math.min(CAP,state.earned+n)}
let passivePending=0;
function settle(now=Date.now(),show=true){let elapsed=clamp(now-state.last,0,OFFLINE_CAP),start=now-elapsed,boosted=Math.max(0,Math.min(now,state.bonusUntil)-start);state.last=now;let gain=(elapsed+boosted)/1000*baseRate(),before=Math.floor(state.coins);add(gain);if(show&&!document.hidden)passivePending+=Math.max(0,Math.floor(state.coins)-before);return gain}
const fmt=n=>{let v=Math.floor(n);return v.toLocaleString('ru-RU')};
function tier(){let level=1+Math.floor(Math.log2(1+state.earned/50));return Math.min(20,level)}
const titles=['Знакомый кота','Друг Маси','Профессиональный гладильщик','Котопоклонник','Хранитель подоконника','Легенда кошачьего эфира'];
const list=q('#wx-shop-items');const elements=new Map();
for(let g of goods){let li=document.createElement('li');li.className='wx-shop-item';let info=document.createElement('div'),name=document.createElement('b'),desc=document.createElement('small'),level=document.createElement('span'),buy=document.createElement('button');name.textContent=g.name;desc.textContent=g.desc;level.className='wx-shop-level';info.append(name,desc,level);buy.type='button';buy.className='wx-shop-buy';buy.setAttribute('aria-label','Купить улучшение: '+g.name);li.append(info,buy);list.append(li);buy.addEventListener('click',()=>purchase(g));elements.set(g.id,{level,buy,li})}
const purchaseFx=new Map();const bursts=new Set();
const shopReduced=()=>document.documentElement.dataset.wxMotion==='off'||window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const roomStage=new Map();const visualTier=n=>n<=0?0:n>=24?5:n>=18?4:n>=12?3:n>=6?2:1;
function renderRoom(){for(const g of goods){if(g.id==='ear')continue;const next=visualTier(state.levels[g.id]),prev=roomStage.get(g.id);if(next===prev)continue;roomStage.set(g.id,next);for(let t=1;t<=5;t++){const prop=q('#wx-room-'+g.id+'-'+t);if(!prop)continue;prop.setAttribute('display',t===next?'inline':'none');prop.classList.remove('wx-room-arrive');if(t===next&&prev!==undefined&&next>prev&&!shopReduced()){void prop.getBoundingClientRect();prop.classList.add('wx-room-arrive');setTimeout(()=>prop.classList.remove('wx-room-arrive'),500)}}}}
function balanceText(n){const text=fmt(n);q('#wx-shop-minicoins').textContent=text;q('#wx-shop-balance').textContent=text}
function purchaseFeedback(g){if(shopReduced())return;const el=elements.get(g.id),li=el.li,prior=purchaseFx.get(g.id);clearTimeout(prior);li.classList.remove('wx-shop-bought');void li.offsetWidth;li.classList.add('wx-shop-bought');purchaseFx.set(g.id,setTimeout(()=>{li.classList.remove('wx-shop-bought');purchaseFx.delete(g.id)},500));
 const burst=document.createElement('span'),r=el.buy.getBoundingClientRect(),card=li.getBoundingClientRect();burst.className='wx-shop-heart-burst';burst.setAttribute('aria-hidden','true');burst.style.setProperty('left',((r.left-card.left+r.width/2)/window.wxPageScale())+'px');burst.style.setProperty('top',((r.top-card.top+r.height/2)/window.wxPageScale())+'px');
 // The same outlined mur-chik currency glyph falls on both button edges.
 for(let i=0;i<8;i++){const n=document.createElement('span'),side=i<4?-1:1,k=i%4;const start=side*(r.width/window.wxPageScale()/2-6-k%2*4),startY=-r.height/window.wxPageScale()*.34+k*3,end=side*(r.width/window.wxPageScale()/2+5+(k%2)*4),fall=56+k*10;const x=f=>start+(end-start)*f,y=f=>startY+fall*f*f;n.className='wx-shop-heart';n.textContent='♡';const v=(key,val)=>n.style.setProperty(key,val);v('--heart-start-x',start+'px');v('--heart-start-y',startY+'px');v('--heart-kick-x',x(.73)+'px');v('--heart-kick-y',y(.14)+'px');v('--heart-mid-x',x(.94)+'px');v('--heart-mid-y',y(.42)+'px');v('--heart-x',end+'px');v('--heart-late-y',y(.70)+'px');v('--heart-y',y(1)+'px');v('--heart-spin',(side*(8+k*7))+'deg');v('--heart-size',(14+(k%3)*2)+'px');v('--heart-duration',(.43+k*.034)+'s');burst.append(n)}
 li.append(burst);bursts.add(burst);if(bursts.size>18){const first=bursts.values().next().value;first.remove();bursts.delete(first)}setTimeout(()=>{burst.remove();bursts.delete(burst)},640);
}
function renderBonus(){const badge=q('#wx-masya-bonus'),time=q('#wx-masya-bonus-time'),left=Math.max(0,Math.ceil((state.bonusUntil-Date.now())/1000));if(badge)badge.hidden=left===0;if(time&&left>0)time.textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0')}
function render(){renderBonus();renderRoom();balanceText(state.coins);q('#wx-shop-clickrate').textContent='+'+fmt(clickGain())+' за клик';q('#wx-shop-passive').textContent='+'+fmt(rate())+' / сек';q('#wx-shop-level').textContent='УРОВЕНЬ '+tier();q('#wx-shop-title').textContent=titles[Math.min(titles.length-1,Math.floor((tier()-1)/2))];q('#wx-shop-gained').textContent='Заработано: '+fmt(state.earned);const level=tier(),lo=50*(Math.pow(2,level-1)-1),hi=50*(Math.pow(2,level)-1);q('#wx-shop-xp').max=level===20?1:Math.max(1,hi-lo);q('#wx-shop-xp').value=level===20?1:Math.min(hi-lo,Math.max(0,state.earned-lo));for(const g of goods){let el=elements.get(g.id),n=state.levels[g.id],cost=price(g);el.level.textContent='Lv '+n+'/'+MAX_LVL+' · '+(g.click?'+'+g.click+' / клик':'+'+g.passive+' / сек');el.buy.disabled=n>=MAX_LVL||state.coins<cost;el.buy.textContent=n>=MAX_LVL?'MAX':fmt(cost)+' ♡';el.buy.title=n>=MAX_LVL?'Максимальный уровень':'Купить за '+fmt(cost)+' мурчиков'}}
function purchase(g){
  transaction((_,settle,now)=>{
    settle(now);
    const cost=price(g),level=state.levels[g.id];
    if(level>=MAX_LVL||state.coins<cost)return false;
    state.coins-=cost;
    state.levels[g.id]++;
    MasyaRanking.record(state.ranking||state.rankingDraft,now,'b',goods.indexOf(g),level);
    q('#wx-shop-notice').textContent='Мася доволен! ♡';
    window.dispatchEvent(new CustomEvent('erovuk:shop-purchase'));
    purchaseFeedback(g);
    return true;
  }).then(bought=>{if(bought)ranking.purchase()}).catch(console.error);
}
function pop(gain,passive=false){if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches||document.documentElement.dataset.wxMotion==='off')return;let n=document.createElement('span');n.className=passive?'wx-shop-float wx-shop-float-passive':'wx-shop-float';n.textContent='+'+fmt(gain)+' ♡';n.setAttribute('aria-hidden','true');const anchor=q('#wx-shop-minicoins')?.parentElement;if(!anchor)return;anchor.append(n);setTimeout(()=>n.remove(),850)}
function flushPassive(){const amount=passivePending;passivePending=0;if(amount>0&&!document.hidden)pop(amount,true)}
function rewardPet(){
  transaction((_,settle,now)=>{
    settle(now);
    const gain=clickGain(now);
    state.clicks++;
    add(gain);
    if(!state.ranking){
      state.guestNickname??=MasyaRanking.randomNickname();
      state.rankingDraft??=MasyaRanking.newDraft(now);
    }
    MasyaRanking.record(state.ranking||state.rankingDraft,now,'c',1);
    pop(gain);
    return !state.ranking;
  }).then(guest=>{if(guest)ranking.afterPet()}).catch(console.error);
}
pet.addEventListener('click',rewardPet);pet.addEventListener('erovuk:pet-stroke',rewardPet);
const group=q('#wx-window-group'),stage=q('#wx-window-stage'),heroGrid=group.closest('.wx-hero-grid'),shell=q('#wx-shop-shell');
let shopOpen=false,closeTimer=null,openRAF=0,lockedHeight=null;
const noMotion=()=>document.documentElement.dataset.wxMotion==='off'||window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function measureShop(){const z=window.wxPageScale(),width=(document.documentElement.clientWidth||window.innerWidth)/z,rect=group.getBoundingClientRect();const gap=parseFloat(getComputedStyle(heroGrid).columnGap)||24;const pane=Math.min(310,Math.max(235,width*.21));const shift=width>=1000?Math.max(0,Math.min(48,gap-6)):0;const room=Math.max(0,width-rect.right/z-39);const extra=width>=1000?Math.min(pane,room+shift):0;stage.style.setProperty('--shop-pane',pane+'px');stage.style.setProperty('--shop-shift',shift+'px');stage.style.setProperty('--shop-extra',extra+'px')}
function lockHeight(){if(lockedHeight===null){lockedHeight=Math.ceil(group.getBoundingClientRect().height/window.wxPageScale());group.style.height=lockedHeight+'px'}}
function releaseHeight(){lockedHeight=null;group.style.removeProperty('height')}
function applyOpen(v){group.classList.toggle('wx-shop-open',v)}
function open(v){shopOpen=v;clearTimeout(closeTimer);if(openRAF){cancelAnimationFrame(openRAF);openRAF=0}toggle.setAttribute('aria-expanded',String(v));if(v){lockHeight();measureShop();panel.hidden=false;panel.inert=false;panel.removeAttribute('aria-hidden');update((_,settle,now)=>settle(now));if(noMotion())applyOpen(true);else{void stage.offsetWidth;openRAF=requestAnimationFrame(()=>{openRAF=0;if(shopOpen)applyOpen(true)})}}else{applyOpen(false);panel.inert=true;panel.setAttribute('aria-hidden','true');if(noMotion()){panel.hidden=true;releaseHeight()}else closeTimer=setTimeout(()=>{if(!shopOpen){panel.hidden=true;releaseHeight()}},570)}}
// Resize the viewport while open without changing the text column. Predict the closed monitor height from the fixed SVG aspect ratio plus its header/caption.
let resizeRAF=0;window.addEventListener('resize',()=>{if(resizeRAF)cancelAnimationFrame(resizeRAF);resizeRAF=requestAnimationFrame(()=>{resizeRAF=0;if(shopOpen){const r=group.getBoundingClientRect(),glass=q('#wx-monitor .wx-glass');let chrome=monitor.offsetHeight-(glass?.offsetHeight||0);lockedHeight=Math.ceil(Math.max(100,r.width/window.wxPageScale()*355/600+chrome));group.style.height=lockedHeight+'px';measureShop()}})});
toggle.addEventListener('click',()=>open(!shopOpen));q('#wx-shop-close').addEventListener('click',()=>{open(false);toggle.focus()});panel.addEventListener('keydown',e=>{if(e.key==='Escape'){open(false);toggle.focus()}});
let fireTimer=null;
window.addEventListener('erovuk:garland',e=>{
  if(!e.detail?.solved||e.detail.initial)return;
  update((_,settle,now)=>{
    settle(now);
    state.bonusUntil=now+bonusMs;
    if(e.detail.proof)MasyaRanking.record(state.ranking||state.rankingDraft,now,'g',e.detail.scheme,e.detail.proof);
    clearTimeout(fireTimer);
    monitor.classList.remove('wx-celebrate');
    void monitor.getBoundingClientRect();
    monitor.classList.add('wx-celebrate');
    fireTimer=setTimeout(()=>monitor.classList.remove('wx-celebrate'),15500);
    const status=q('#winter-play [data-wr="lightstatus"]');
    if(status)status.textContent='Гирлянда горит! ×2 мурчики на 1 минуту.';
    q('#wx-shop-notice').textContent='Новогоднее настроение Маси: доход ×2!';
  });
});
const ranking=MasyaRanking.mount({
  transaction,
  readRanking:()=>storageBroken?state.ranking:readRanking(readSave()),
  readPending:()=>storageBroken?state.rankingDraft:MasyaRanking.readDraft(readSave()),
  readGuestNickname:()=>storageBroken?state.guestNickname:readGuestNickname(readSave()),
  resetLocal:(state,now)=>{
    Object.assign(state,{coins:0,earned:0,clicks:0,last:now,bonusUntil:0,rankingDraft:null,guestNickname:null});
    for(const g of goods)state.levels[g.id]=0;
    passivePending=0;
    try{localStorage.removeItem('erovuk.wx.2026.pets.v2')}catch(_){}
    window.dispatchEvent(new Event('erovuk:clicker-reset'));
    q('#wx-shop-notice').textContent='Прогресс сброшен.';
  },
  canSave:()=>!storageBroken,
});
update((_,settle,now)=>{
  const offline=settle(now,false);
  if(offline>=1)q('#wx-shop-notice').textContent='Пока тебя не было: +'+fmt(offline)+' ♡.';
  checkpoint(now,true);
});
setInterval(()=>{
  transaction((_,settle,now)=>{settle(now);checkpoint(now)}).then(flushPassive).catch(console.error);
},1000);
function settleDeparture(){
  update((_,settle,now)=>{
    settle(now,false);
    passivePending=0;
    checkpoint(now,true);
  });
}
document.addEventListener('visibilitychange',settleDeparture);
window.addEventListener('pagehide',settleDeparture);
window.addEventListener('storage',e=>{
  if(e.key!==KEY||storageBroken||document.hidden)return;
  state=load();
  render();
});
})();
