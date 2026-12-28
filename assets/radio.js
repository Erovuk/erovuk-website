(()=>{'use strict';const s=document.getElementById('winter-play');if(!s||s.dataset.wrMounted)return;s.dataset.wrMounted='1';
const q=k=>s.querySelector('[data-wr="'+k+'"]'),contacts=[...s.querySelectorAll('[data-contact]')],R=[
['Млечные пути','Erovuk','themilkyways','Если на стекле поставить семь точек, а после соединить их, то и у тебя будет собственное созвездие.'],
['Тракт','Erovuk','erovuk_tract','В конверте кусочек карты. На ней всего одна дорога.'],
['Последний сеанс','Erovuk','erovuklastsession','Киномеханик оставил свет над последним рядом. Кажется, одно место ещё свободно.'],
['Эскапизм','PIKO_21, Erovuk','itpiko_21','В кармане пальто нашёлся билет туда, где утро можно отложить ещё на один трек.'],
['в мире видений','velcor, Erovuk','intheworldofvisions','На обратной стороне открытки город, которого нет на карте. Но ты уже где-то его видел.'],
['Подоль к судьбе','Erovuk · PANOPTICON I','erovuk_close_to_fate','Снег на этой открытке не тает. Видимо, письмо добралось из самого PANOPTICON.'],
['насквозь','cxma, Erovuk, owl1e','cxoskolkami','Пусть в новом году рядом с тобой будут те, с кем можно делиться самым сокровенным и не бояться быть собой.']
], F=['88.1','90.4','93.7','97.2','100.6','103.9','107.3'],N=R.length;
const valid=i=>Number.isInteger(i)&&i>=0&&i<N;
const pair=k=>'erovuk.winter.radio.2026.v1.'+k;
function read(k,d){try{let v=localStorage.getItem(pair(k));return v===null?d:JSON.parse(v)}catch(_){return d}}
function save(k,v){try{localStorage.setItem(pair(k),JSON.stringify(v))}catch(_){}}
let index=read('station',0);if(!valid(index))index=0;
const link=i=>'https://band.link/'+R[i][2], len=n=>String(n).padStart(2,'0');
const a=q('audio'),builtin=window.EROVUK_AUDIO||{};
const allowedFolder=/^demo\/audio\/(music-milky-ways|music-trakt|music-posledniy-seans|music-escapism|music-v-mire-videniy|music-podol-k-sudbe|music-naskvoz)\.mp3$/;
let source=null,seq=0,playingRequested=false,phase='ready',radioOn=false,graph=null;
const clamp=(v,d=65)=>typeof v==='number'&&Number.isFinite(v)?Math.max(0,Math.min(100,v)):d;
let volume=clamp(read('volume',65)),last=clamp(read('lastVolume',65)),muted=read('muted',false)===true,quality=clamp(read('quality',0),0)>=50?100:0;if(last===0)last=65;if(volume>0)last=volume;
const volumeSlider=q('volume');
let muteAnimation=null,volumeHeld=false;
const reduceMotion=()=>typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const canAnimateVolume=typeof window.requestAnimationFrame==='function'&&typeof window.cancelAnimationFrame==='function';
const targetVolume=()=>muted||volume===0?0:Math.round(volume);
function cancelMuteAnimation(){if(muteAnimation!==null&&canAnimateVolume)window.cancelAnimationFrame(muteAnimation);muteAnimation=null}
function syncVolumeSlider(animate=false,force=false){
 const target=targetVolume();
 if(!animate){if(force||muteAnimation===null&&!volumeHeld){cancelMuteAnimation();volumeSlider.value=String(target)}return}
 cancelMuteAnimation();const from=clamp(Number(volumeSlider.value),target);
 if(!canAnimateVolume||reduceMotion()||Math.abs(from-target)<1){volumeSlider.value=String(target);return}
 let t0=null;
 const frame=t=>{if(t0===null)t0=t;const u=Math.max(0,Math.min(1,(t-t0)/240)),ease=u<.5?4*u*u*u:1-Math.pow(-2*u+2,3)/2;volumeSlider.value=String(Math.round(from+(target-from)*ease));if(u<1)muteAnimation=window.requestAnimationFrame(frame);else{volumeSlider.value=String(target);muteAnimation=null}};
 muteAnimation=window.requestAnimationFrame(frame);
}
function interruptVolume(){if(muteAnimation!==null){cancelMuteAnimation();volumeHeld=true}}
function finishVolume(){if(volumeHeld){volumeHeld=false;syncVolumeSlider(false,true)}}
volumeSlider.addEventListener('pointerdown',interruptVolume);
volumeSlider.addEventListener('pointerup',finishVolume);volumeSlider.addEventListener('pointercancel',finishVolume);
volumeSlider.addEventListener('lostpointercapture',finishVolume);volumeSlider.addEventListener('blur',finishVolume);
volumeSlider.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key))interruptVolume()});
volumeSlider.addEventListener('keyup',finishVolume);volumeSlider.addEventListener('change',finishVolume);if(typeof window.addEventListener==='function')window.addEventListener('pointerup',finishVolume);
function updateVolume(animateSlider=false,forceSlider=false){const off=muted||volume===0;syncVolumeSlider(animateSlider,forceSlider);volumeSlider.classList.toggle('is-muted',off);volumeSlider.setAttribute('aria-valuetext',off?'Звук выключен':Math.round(volume)+'%');q('mute').setAttribute('aria-pressed',String(off));q('mute').setAttribute('aria-label',off?'Включить звук':'Выключить звук');q('muteicon').setAttribute('d',off?'M2 7h4l5-4v14l-5-4H2zm12-2 5 5-5 5-1-1 4-4-4-4z':'M2 7h4l5-4v14l-5-4H2zm11-2 2 2v6l-2 2zm4-3 2 3v10l-2 3z');if(graph){a.volume=1;a.muted=false;graph.master.gain.setTargetAtTime(off?0:(volume/100)*.70,graph.ctx.currentTime,.012)}else{a.volume=(volume/100)*.70;a.muted=muted}save('volume',volume);save('lastVolume',last);save('muted',muted)}
updateVolume();
const AudioCtor=window.AudioContext||window.webkitAudioContext;
let fxSupported=!!AudioCtor&&location.protocol!=='file:';
// A post-master real signal meter. The lights are off until we can read actual decoded samples.
const vu=q('vu'),vuCaption=q('vuCaption'),vuLEDs=vu?[...vu.querySelectorAll('[data-vu-led]')]:[];
let vuFrame=null,vuLevel=0,vuPreviousTime=null,vuLit=-1,vuFailed=false;
function setVuAvailable(available){
 if(!vu)return;
 vu.dataset.vuState=available?'available':'unavailable';
 vuCaption.textContent=available?'VU / dBFS':'VU / Н/Д';
 const desc=available?'Уровень реального звукового сигнала после громкости и фильтров':'Индикатор недоступен. Открой сайт через START_RADIO.bat или на erovuk.ru.';
 vu.setAttribute('aria-label',desc);vu.title=desc;if(!available){vuLevel=0;paintVU(0)}
}
function paintVU(amplitude){
 if(!vuLEDs.length)return;
 const db=amplitude>0?20*Math.log10(amplitude):-Infinity;
 const count=Math.max(0,Math.min(vuLEDs.length,Math.ceil((db+48)/48*vuLEDs.length)));
 if(count===vuLit)return;vuLit=count;vuLEDs.forEach((led,i)=>led.dataset.lit=i<count?'1':'0');
}
function vuActive(){return !!(graph&&graph.analyser&&!vuFailed&&graph.ctx.state==='running'&&source&&radioOn&&!a.paused&&(phase==='playing'||phase==='loading'))}
function measureVU(t){
 vuFrame=null;
 if(!graph||!graph.analyser||vuFailed||graph.ctx.state==='closed'){vuLevel=0;paintVU(0);vuPreviousTime=null;return}
 const dt=vuPreviousTime===null?16:Math.max(1,Math.min(120,t-vuPreviousTime));vuPreviousTime=t;
 let envelope=0;
 if(vuActive()){
  try{
   graph.analyser.getFloatTimeDomainData(graph.samples);
   let peak=0,energy=0;
   for(let i=0;i<graph.samples.length;i++){const value=graph.samples[i];if(!Number.isFinite(value))continue;peak=Math.max(peak,Math.abs(value));energy+=value*value}
   // RMS describes the body of the signal; the peak contribution preserves transients.
   envelope=Math.min(1,Math.max(Math.sqrt(energy/graph.samples.length),peak*.82));
  }catch(_){vuFailed=true;setVuAvailable(false);vuPreviousTime=null;return}
 }
 const tau=envelope>vuLevel?30:235;
 vuLevel+=(envelope-vuLevel)*(1-Math.exp(-dt/tau));
 if(vuLevel<.002&&envelope===0)vuLevel=0;
 paintVU(vuLevel);
 if(vuActive()||vuLevel>0)kickVU();else vuPreviousTime=null;
}
function kickVU(){if(vuFrame===null&&graph&&graph.analyser&&!vuFailed&&typeof window.requestAnimationFrame==='function'){if(vuActive()||vuLevel>0)vuFrame=window.requestAnimationFrame(measureVU)}}
setVuAvailable(fxSupported&&typeof window.requestAnimationFrame==='function');
paintVU(0);

function updateQuality(){quality=quality>=50?100:0;const hi=quality===100,button=q('quality');button.value=String(quality);button.setAttribute('aria-checked',String(hi));button.setAttribute('aria-label',hi?'Режим HI-FI: оригинальный звук':'Режим FM: эффект старого радио');q('qualityValue').textContent=hi?'HI-FI':'FM';if(graph){const mix=quality/100,t=graph.ctx.currentTime;graph.dry.gain.setTargetAtTime(mix,t,.035);graph.wet.gain.setTargetAtTime(1-mix,t,.035);graph.hp.frequency.setTargetAtTime(300+100*(1-mix),t,.035);graph.lp.frequency.setTargetAtTime(2800+800*mix,t,.035)}save('quality',quality)}
function disableQuality(){fxSupported=false;q('quality').disabled=true;q('qualityHint').hidden=false;setVuAvailable(false)}
if(!fxSupported)disableQuality();updateQuality();
async function ensureGraph(){if(!fxSupported)return;if(!graph){let ctx;try{ctx=new AudioCtor();const hp=ctx.createBiquadFilter(),lp=ctx.createBiquadFilter(),dry=ctx.createGain(),wet=ctx.createGain(),master=ctx.createGain();hp.type='highpass';hp.frequency.value=350;hp.Q.value=.707;lp.type='lowpass';lp.frequency.value=3000;lp.Q.value=.707;dry.gain.value=quality/100;wet.gain.value=1-quality/100;const node=ctx.createMediaElementSource(a);master.gain.value=(muted?0:(volume/100)*.70);node.connect(dry);dry.connect(master);node.connect(hp);hp.connect(lp);lp.connect(wet);wet.connect(master);let analyser=null,samples=null;try{const candidate=ctx.createAnalyser();candidate.fftSize=2048;if(typeof candidate.getFloatTimeDomainData==='function'){samples=new Float32Array(candidate.fftSize);candidate.connect(ctx.destination);master.connect(candidate);analyser=candidate}}catch(_){analyser=null;samples=null}if(!analyser)master.connect(ctx.destination);graph={ctx,node,dry,wet,hp,lp,master,analyser,samples};setVuAvailable(!!analyser&&typeof window.requestAnimationFrame==='function');updateQuality();updateVolume();kickVU()}catch(_){if(ctx)ctx.close().catch(()=>{});disableQuality();return}}if(graph.ctx.state==='suspended')await graph.ctx.resume();kickVU()}
const qualityControl=q('quality');let qualityDrag=null;
const qualityClamp=v=>Math.max(0,Math.min(100,v));
function qualityPointerDown(e){if(qualityControl.disabled||qualityDrag||e.button!==0)return;const r=qualityControl.getBoundingClientRect(),width=Math.max(1,r.width),x=e.clientX-r.left;qualityDrag={id:e.pointerId,x:e.clientX,left:r.left,width,start:quality,pos:quality,moved:false,onKnob:(quality===0?x<=width/2:x>=width/2)};try{qualityControl.setPointerCapture(e.pointerId)}catch(_){}}
function qualityPointerMove(e){const d=qualityDrag;if(!d||e.pointerId!==d.id)return;const dx=e.clientX-d.x;if(!d.moved&&Math.abs(dx)<3)return;if(!d.moved){d.moved=true;qualityControl.classList.add('is-quality-dragging')}d.pos=qualityClamp(d.onKnob?d.start+dx*200/d.width:(e.clientX-d.left-d.width/4)*200/d.width);qualityControl.style.setProperty('--wr-quality-pos',d.pos+'%')}
function finishQualityDrag(e,commit){const d=qualityDrag;if(!d||(e&&e.pointerId!==d.id))return;if(commit&&e)qualityPointerMove(e);qualityDrag=null;if(commit){quality=d.moved?(d.pos>=50?100:0):((e.clientX-d.left)>=d.width/2?100:0);updateQuality();window.dispatchEvent(new CustomEvent('erovuk:radio-button'))}
 // While dragging the position is inline. Re-enable transition before removing it to snap smoothly.
 qualityControl.classList.remove('is-quality-dragging');void qualityControl.offsetWidth;qualityControl.style.removeProperty('--wr-quality-pos');try{if(qualityControl.hasPointerCapture(d.id))qualityControl.releasePointerCapture(d.id)}catch(_){}
}
qualityControl.addEventListener('pointerdown',qualityPointerDown);qualityControl.addEventListener('pointermove',qualityPointerMove);qualityControl.addEventListener('pointerup',e=>finishQualityDrag(e,true));qualityControl.addEventListener('pointercancel',e=>finishQualityDrag(e,false));qualityControl.addEventListener('lostpointercapture',e=>finishQualityDrag(e,false));window.addEventListener('blur',()=>finishQualityDrag(null,false));
qualityControl.addEventListener('click',e=>{if(qualityControl.disabled||qualityDrag)return;if(window.PointerEvent&&e.detail!==0)return;const choice=e.target?.closest?.('[data-quality-target]')?.dataset.qualityTarget;quality=choice==='0'?0:choice==='100'?100:100-quality;updateQuality();window.dispatchEvent(new CustomEvent('erovuk:radio-button'))});
qualityControl.addEventListener('keydown',e=>{if(qualityControl.disabled)return;if(['ArrowLeft','ArrowDown','Home','ArrowRight','ArrowUp','End'].includes(e.key)){e.preventDefault();finishQualityDrag(null,false);quality=['ArrowLeft','ArrowDown','Home'].includes(e.key)?0:100;updateQuality();window.dispatchEvent(new CustomEvent('erovuk:radio-button'))}});

function formatTime(n){if(!Number.isFinite(n)||n<0)return '–:–';const t=Math.floor(n);return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')}
function hasDuration(){return !!source&&Number.isFinite(a.duration)&&a.duration>0}
function renderTime(){const duration=hasDuration()?a.duration:0,position=duration&&Number.isFinite(a.currentTime)?Math.max(0,Math.min(duration,a.currentTime)):0;const seek=q('seek');seek.disabled=!duration||phase==='error';seek.max=String(duration);seek.value=String(position);seek.setAttribute('aria-valuetext',formatTime(position)+' из '+(duration?formatTime(duration):'неизвестной длины'));q('elapsed').textContent=formatTime(position);q('duration').textContent=duration?formatTime(duration):'–:–'}
function status(state,text=''){phase=state;s.dataset.wrState=state;q('playerStatus').textContent=text;q('playerStatus').hidden=!text;const on=state!=='error'&&radioOn&&(!a.paused||playingRequested);q('play').disabled=!source;q('stop').disabled=!source;q('playtext').textContent=on?'Пауза':'Слушать';q('play').setAttribute('aria-label',on?'Приостановить':'Воспроизвести');q('playicon').setAttribute('d',on?'M4 3h4v14H4zm8 0h4v14h-4z':'M5 3l12 7-12 7z');renderTime();kickVU()}
function invalidate(){++seq;playingRequested=false}
function stopTrack(){radioOn=false;invalidate();a.pause();try{a.currentTime=0}catch(_){};status('ready')}
async function playTrack(){if(!source)return;if(phase==='error')loadStation(false,true);const token=++seq;radioOn=true;playingRequested=true;status('loading');try{const fx=ensureGraph();const play=a.play();await Promise.all([fx,play]);if(token!==seq)return;playingRequested=false;status(a.paused?'paused':'playing')}catch(e){if(token!==seq)return;playingRequested=false;radioOn=false;status('error',e&&e.name==='NotAllowedError'?'Нажми «Слушать» ещё раз.':'Не удалось воспроизвести запись. Проверь файл audio.')}}
function loadStation(continuePlaying=false,force=false){const next=builtin[R[index][2]];if(!force&&source===next)return;invalidate();a.pause();source=typeof next==='string'&&allowedFolder.test(next)?next:null;if(!source){radioOn=false;status('error','Файл не указан.');return}a.src=source;a.load();status('ready');if(continuePlaying)playTrack()}
function tune(i,forcePlay=false,manual=false){if(!Number.isFinite(i))return;const wasPlaying=forcePlay||radioOn,prior=index;index=(Math.trunc(i)%N+N)%N;if(manual&&index!==prior)window.dispatchEvent(new CustomEvent('erovuk:radio-tune'));const [name,artist]=R[index],freq=F[index]+' FM';q('ch').textContent=len(index+1)+'/'+len(N);q('freq').textContent=freq;q('release').textContent=name;q('artists').textContent=artist;q('link').href=link(index);q('range').value=String(index);q('range').setAttribute('aria-valuetext',freq+', '+name);save('station',index);loadStation(wasPlaying)}
q('play').addEventListener('click',()=>{if(!source)return;if(radioOn){radioOn=false;invalidate();a.pause();status('paused')}else playTrack()});q('stop').addEventListener('click',stopTrack);
q('seek').addEventListener('input',e=>{if(hasDuration())try{a.currentTime=Math.max(0,Math.min(a.duration,Number(e.target.value)||0));renderTime()}catch(_){}});
q('volume').addEventListener('input',e=>{cancelMuteAnimation();volumeHeld=false;volume=clamp(Number(e.target.value));muted=false;if(volume>0)last=volume;updateVolume(false,true)});
q('mute').addEventListener('click',()=>{volumeHeld=false;if(muted||volume===0){muted=false;if(volume===0)volume=last||65}else{last=volume;muted=true}updateVolume(true)});
a.addEventListener('loadedmetadata',renderTime);a.addEventListener('canplay',renderTime);a.addEventListener('playing',()=>{if(source&&!a.paused&&radioOn){playingRequested=false;status('playing')}});a.addEventListener('pause',()=>{if(!radioOn&&phase==='playing')status('paused')});a.addEventListener('waiting',()=>{if(radioOn&&!a.paused)status('loading')});
a.addEventListener('ended',()=>{if(source&&a.ended&&radioOn)tune(index+1,true)});a.addEventListener('error',()=>{if(source&&a.error){radioOn=false;invalidate();status('error','Не удалось открыть '+source+'.')}});for(const event of ['timeupdate','durationchange','seeked'])a.addEventListener(event,renderTime);
q('prev').addEventListener('click',()=>tune(index-1,false,true));q('next').addEventListener('click',()=>tune(index+1,false,true));q('range').addEventListener('input',e=>tune(Number(e.target.value),false,true));tune(index);

function shuffled(){let values=R.map((_,n)=>n);for(let n=N-1;n>0;n--){const j=Math.floor(Math.random()*(n+1));[values[n],values[j]]=[values[j],values[n]]}return values}
let mail=read('mail',{});if(!mail||typeof mail!=='object'||!Array.isArray(mail.bag)||mail.bag.some(i=>!valid(i))||mail.bag.length>N||new Set(mail.bag).size!==mail.bag.length||!valid(mail.last)||mail.bag.includes(mail.last))mail={bag:[],last:null};
function draw(){if(!mail.bag.length){mail.bag=shuffled();if(mail.bag[N-1]===mail.last)[mail.bag[0],mail.bag[N-1]]=[mail.bag[N-1],mail.bag[0]]}mail.last=mail.bag.pop();save('mail',mail);open(mail.last)}
function open(i){q('gifttag').textContent='Открытка · '+R[i][0];q('card').textContent=R[i][3];q('cardlink').href=link(i);q('cardlink').textContent='Слушать «'+R[i][0]+'»';q('cardlink').hidden=false;q('gift').textContent='Ещё конверт'}
if(valid(mail.last))open(mail.last);q('gift').addEventListener('click',draw);
// Ten genuine wiring matrices. All have full rank over XOR, so every board is solvable.
const garlandSchemes=MasyaEconomy.garlands.map(([board,...masks])=>({board,masks})),win=31;
function garlandProof(scheme,target){
  const {board,masks}=garlandSchemes[scheme];
  for(let proof=0;proof<=31;proof++){
    if(masks.reduce((lit,mask,i)=>lit^((proof&(1<<i))?mask:0),board)===target)return proof;
  }
}
function makeGarland(scheme){const index=(scheme+garlandSchemes.length)%garlandSchemes.length;return {scheme:index,board:garlandSchemes[index].board,turns:0,proof:0}}
let game=read('garland',null);if(!game||!Number.isInteger(game.scheme)||game.scheme<0||game.scheme>=garlandSchemes.length||!Number.isInteger(game.board)||game.board<0||game.board>win||!Number.isInteger(game.turns)||game.turns<0)game=makeGarland(0);
game.proof=garlandProof(game.scheme,game.board);
function paint(initial=false){let on=0;contacts.forEach((b,i)=>{const lit=!!(game.board&(1<<i));on+=Number(lit);b.setAttribute('aria-pressed',String(lit));b.setAttribute('aria-label','Лампочка '+(i+1)+(lit?' горит':' не горит'));b.setAttribute('aria-disabled',String(game.board===win))});q('lightstatus').textContent=on===5?'Гирлянда горит! Ходов: '+game.turns+'.':'Горит '+on+' из 5 · ходов: '+game.turns;q('reset').textContent=on===5?'Новая гирлянда':'Перепутать провода';s.classList.toggle('wr-all-lit',on===5);save('garland',game);window.dispatchEvent(new CustomEvent('erovuk:garland',{detail:{count:on,solved:on===5,mask:game.board,initial,scheme:game.scheme,proof:on===5&&!initial?game.proof:null}}))}
contacts.forEach((b,i)=>b.addEventListener('click',()=>{if(game.board===win)return;game.board^=garlandSchemes[game.scheme].masks[i];game.proof^=1<<i;game.turns++;paint()}));q('reset').addEventListener('click',()=>{game=makeGarland(game.scheme+1);paint()});paint(true);

})();
