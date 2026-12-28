(()=>{
'use strict';
const monitor=document.querySelector('#wx-monitor'),pet=document.querySelector('#wx-pet'),button=document.querySelector('#wx-sfx-toggle'),slider=document.querySelector('#wx-sfx-volume'),playground=document.querySelector('#winter-play');
if(!monitor||!pet||!button||!slider||!playground||typeof Audio!=='function')return;
const KEY='erovuk.wx.2026.sfxMuted',paths={click:'demo/audio/sfx-button-click.mp3',tune:'demo/audio/sfx-radio-tuning.mp3',fire:'demo/audio/sfx-firework.mp3',cat:'demo/audio/sfx-cat-purr.mp3',purchase:'demo/audio/sfx-purchase.mp3'};
const VOLUME_KEY='erovuk.wx.2026.sfxVolume',DEFAULT_LEVEL=70;
let muted=false,level=DEFAULT_LEVEL;try{muted=localStorage.getItem(KEY)==='1';const saved=localStorage.getItem(VOLUME_KEY);if(saved!==null&&Number.isFinite(Number(saved)))level=Math.max(1,Math.min(100,Number(saved)))}catch(_){}
const volumes={click:.30,tune:.30,fire:.20,cat:.4025,purchase:.115};
let mixLevel=muted?0:level,shownLevel=mixLevel,masterRAF=0;
const effective=name=>Math.min(1,volumes[name]*mixLevel/DEFAULT_LEVEL);
const pools={click:[],tune:[],fire:[],purchase:[]},limits={click:4,tune:3,fire:4,purchase:3},unavailable=new Set();
function make(name){
 const a=new Audio(paths[name]);a.preload='auto';a.volume=name==='tune'?0:effective(name);a.muted=muted;
 a.addEventListener('error',()=>{if(a.error?.code===4||a.error?.code===2)unavailable.add(name)});
 return a;
}
function start(a){try{const p=a.play();if(p&&typeof p.catch==='function')p.catch(()=>{})}catch(_){}}
function quiet(a,rewind=true){try{a.pause();if(rewind)a.currentTime=0}catch(_){}}
// Vary only the explosion timbre: 16 subtly different semitone offsets,
// alternating lower/higher attacks. The playback start remains on its original cue.
const fireTones=[-1.35,.8,-.4,1.15,-.9,.45,-1.15,1.4,-.6,.65,-1.5,.25,-.2,1.0,-.8,1.5];
let fireToneIndex=Math.floor(Math.random()*fireTones.length);
function nextFireRate(){const semitones=fireTones[fireToneIndex++%fireTones.length];return Math.pow(2,semitones/12)}
function one(name){
 if(muted||document.hidden||unavailable.has(name))return;
 const pool=pools[name];let a=pool.find(x=>x.paused||x.ended);
 if(!a&&pool.length<limits[name]){a=make(name);pool.push(a)}
 if(!a){a=pool.shift();pool.push(a);quiet(a)}
 try{a.currentTime=0;a.muted=false;a.volume=effective(name);if(name==='fire'){a.preservesPitch=false;if('webkitPreservesPitch' in a)a.webkitPreservesPitch=false;if('mozPreservesPitch' in a)a.mozPreservesPitch=false;a.playbackRate=nextFireRate()}}catch(_){}start(a)
}
// Preload one instance of each short effect before its first gesture.
for(const name of Object.keys(pools))pools[name].push(make(name));
for(let i=1;i<limits.fire;i++)pools.fire.push(make('fire'));
for(let i=1;i<limits.tune;i++)pools.tune.push(make('tune'));
let cat=make('cat'),catTimer=null,catFrame=0,catTarget=0,catEnvelope=0,held=null;cat.loop=true;cat.volume=0;
const clock=()=>performance.now();
// A station switch is a random two-second excerpt of the supplied recording.
// Audio-time envelopes keep the fade tied to the actual audible excerpt, even
// if metadata or seeking needs time. Every subsequent switch gently retires
// the previous voice instead of stacking forty-second files.
const TUNE_LEN=2,TUNE_IN=.22,TUNE_OUT=.34,TUNE_RETIRE=.10;
const tuneVoices=new Map();let tuneRAF=0,lastTuneStart=null;
const clamp01=v=>Math.max(0,Math.min(1,v));
const ease=v=>{v=clamp01(v);return v*v*(3-2*v)};
function randomTuneStart(duration){
 const limit=Math.max(0,duration-TUNE_LEN);
 let start=Math.random()*limit;
 if(limit>1&&lastTuneStart!==null&&Math.abs(start-lastTuneStart)<.30)start=(start+limit*.47)%limit;
 lastTuneStart=start;return start;
}
function finishTune(v){
 if(tuneVoices.get(v.a)!==v)return;
 tuneVoices.delete(v.a);v.a.removeEventListener('loadedmetadata',v.meta);v.a.removeEventListener('ended',v.ended);v.a.removeEventListener('error',v.ended);
 v.a.volume=0;quiet(v.a);
}
function cancelTuning(){if(tuneRAF){cancelAnimationFrame(tuneRAF);tuneRAF=0}for(const v of [...tuneVoices.values()])finishTune(v)}
function tuneFrame(now){
 tuneRAF=0;
 for(const v of [...tuneVoices.values()]){
  const a=v.a;
  if(document.hidden){finishTune(v);continue}
  if(v.retireAt!==null){const t=clamp01((now-v.retireAt)/(TUNE_RETIRE*1000));v.envelope=v.retireVolume*(1-ease(t));a.volume=effective('tune')*v.envelope;if(t>=1)finishTune(v);continue}
  if(!v.ready||a.seeking||a.paused){v.envelope=0;a.volume=0;continue}
  const elapsed=a.currentTime-v.start;
  if(!Number.isFinite(elapsed)||elapsed<-.03){v.envelope=0;a.volume=0;continue}
  if(elapsed>=v.length||a.ended){finishTune(v);continue}
  const fadeIn=Math.min(TUNE_IN,v.length*.45),fadeOut=Math.min(TUNE_OUT,v.length*.45);
  v.envelope=Math.min(ease(elapsed/Math.max(.001,fadeIn)),ease((v.length-elapsed)/Math.max(.001,fadeOut)));a.volume=effective('tune')*v.envelope;
 }
 if(tuneVoices.size)tuneRAF=requestAnimationFrame(tuneFrame);
}
function kickTuning(){if(!tuneRAF&&tuneVoices.size)tuneRAF=requestAnimationFrame(tuneFrame)}
function playTune(){
 if(muted||document.hidden||unavailable.has('tune'))return;
 const now=clock();
 for(const v of [...tuneVoices.values()]){
  if(v.retireAt!==null)continue;
  if(!v.ready||v.a.paused||v.envelope<=.001){finishTune(v);continue}
  v.retireAt=now;v.retireVolume=v.envelope;
 }
 const pool=pools.tune;let a=pool.find(x=>!tuneVoices.has(x));
 if(!a){const oldest=tuneVoices.values().next().value;finishTune(oldest);a=oldest.a}
 a.muted=false;a.volume=0;
 const v={a,start:0,length:0,ready:false,retireAt:null,retireVolume:0,envelope:0,meta:null,ended:null};
 v.ended=()=>finishTune(v);
 v.meta=()=>{
  if(tuneVoices.get(a)!==v||v.ready||v.retireAt!==null)return;
  if(!Number.isFinite(a.duration)||a.duration<=0)return;
  v.length=Math.min(TUNE_LEN,a.duration);v.start=randomTuneStart(a.duration);
  try{a.currentTime=v.start}catch(_){finishTune(v);return}
  v.ready=true;kickTuning();
 };
 tuneVoices.set(a,v);a.addEventListener('loadedmetadata',v.meta);a.addEventListener('ended',v.ended);a.addEventListener('error',v.ended);
 v.meta();
 if(tuneVoices.get(a)!==v)return;
 // Request playback inside the user gesture even if metadata is not available
 // yet; until the random seek completes this element is completely silent.
 try{const p=a.play();if(p?.catch)p.catch(()=>finishTune(v))}catch(_){finishTune(v)}
 kickTuning();
}
function cancelCatFade(){if(catFrame)cancelAnimationFrame(catFrame);catFrame=0}
function stopCat(){clearTimeout(catTimer);catTimer=null;cancelCatFade();catTarget=0;catEnvelope=0;if(cat){cat.volume=0;quiet(cat)}}
function fadeCat(target,ms){
 if(!cat)return;cancelCatFade();catTarget=target;const from=catEnvelope,t0=clock(),a=cat;
 function frame(now){
  catFrame=0;if(cat!==a)return;
  const t=Math.max(0,Math.min(1,(now-t0)/ms)),e=t*t*(3-2*t);
  catEnvelope=Math.max(0,Math.min(1,from+(target-from)*e));a.volume=effective('cat')*catEnvelope;
  if(t<1)catFrame=requestAnimationFrame(frame);else if(target===0)quiet(a)
 }
 catFrame=requestAnimationFrame(frame);
}
function purr(){
 if(muted||document.hidden||unavailable.has('cat'))return;
 clearTimeout(catTimer);catTimer=null;
 if(!cat){cat=make('cat');cat.loop=true;cat.volume=0}
 cat.muted=false;
 if(cat.paused){catEnvelope=0;cat.volume=0;start(cat)}
 if(catTarget!==1||!catFrame&&catEnvelope!==1)fadeCat(1,160)
}
function releasePurr(){clearTimeout(catTimer);catTimer=null;if(cat&&catTarget!==0)fadeCat(0,600)}
function stroke(){
 purr();
 if(held===null){clearTimeout(catTimer);catTimer=setTimeout(()=>{catTimer=null;releasePurr()},420)}
}
function drawButton(){
 button.setAttribute('aria-pressed',String(muted));
 button.setAttribute('aria-label',muted?'Включить звуковые эффекты':'Выключить звуковые эффекты');
 button.title=muted?'Включить звуковые эффекты':'Выключить звуковые эффекты';
 button.classList.toggle('is-muted',muted);
 slider.classList.toggle('is-muted',muted);drawSfxSlider();
}
function drawSfxSlider(){
 const value=Math.round(shownLevel);slider.value=String(value);slider.style.setProperty('--sfx-level',shownLevel+'%');slider.setAttribute('aria-valuetext',value+'%');
}
function persistSfx(){try{localStorage.setItem(KEY,muted?'1':'0');localStorage.setItem(VOLUME_KEY,String(level))}catch(_){}}
function silenceSfx(){cancelFire();cancelTuning();for(const pool of Object.values(pools))for(const a of pool){a.muted=true;quiet(a)}if(cat)cat.muted=true;stopCat()}
function applySfxLevel(){
 for(const name of ['click','fire','purchase'])for(const a of pools[name])a.volume=effective(name);
 for(const v of tuneVoices.values())v.a.volume=effective('tune')*v.envelope;
 if(cat)cat.volume=effective('cat')*catEnvelope;
 for(const {gain} of fireSources){const value=effective('fire');if(fireCtx&&typeof gain.gain.setTargetAtTime==='function')gain.gain.setTargetAtTime(value,fireCtx.currentTime,.018);else gain.gain.value=value}
}
function stopMasterAnimation(){if(masterRAF){cancelAnimationFrame(masterRAF);masterRAF=0}}
function animateSfx(target){
 stopMasterAnimation();const fromMix=mixLevel,fromShown=shownLevel,t0=clock(),duration=280;
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.dataset.wxMotion==='off';
 function frame(now){
  masterRAF=0;const t=clamp01((now-t0)/duration),e=ease(t);
  mixLevel=fromMix+(target-fromMix)*e;shownLevel=reduced?target:fromShown+(target-fromShown)*e;
  applySfxLevel();drawSfxSlider();
  if(t<1)masterRAF=requestAnimationFrame(frame);else if(muted&&target===0)silenceSfx();
 }
 if(reduced){shownLevel=target;drawSfxSlider()}
 masterRAF=requestAnimationFrame(frame);
}
button.addEventListener('click',()=>{
 muted=!muted;persistSfx();drawButton();animateSfx(muted?0:level);
});
slider.addEventListener('input',()=>{
 stopMasterAnimation();const value=Math.round(Math.max(0,Math.min(100,Number(slider.value)||0)));
 mixLevel=shownLevel=value;
 if(value===0){muted=true;applySfxLevel();silenceSfx()}else{level=value;muted=false;applySfxLevel()}
 persistSfx();drawButton();
});
drawButton();
// Capture real button clicks (keyboard clicks included), not hover or programmatic redraws.
playground.addEventListener('click',e=>{
 const b=e.target.closest?.('button');if(!b||b.disabled||b.getAttribute('aria-disabled')==='true')return;
 if(b.matches('[data-wr="play"],[data-wr="stop"],[data-wr="mute"],[data-contact],[data-wr="reset"]'))one('click');
},true);
window.addEventListener('erovuk:shop-purchase',()=>one('purchase'));
window.addEventListener('erovuk:radio-button',()=>one('click'));
window.addEventListener('erovuk:radio-tune',playTune);
// Use a decoded, attack-aligned audio buffer when the page is served by
// the local launcher or web hosting. All 16 bursts share the visual timeline.
// HTMLAudio remains a preloaded fallback for direct file:// launches.
let fireCtx=null,fireBuffer=null,fireOffset=0,fireScheduled=false,fireGeneration=0;
const fireSources=new Set();
function firstFireAttack(buffer){
 const rate=buffer.sampleRate,n=Math.min(buffer.length,Math.floor(rate*8)),step=Math.max(1,Math.floor(rate*.01)),channels=[];
 for(let c=0;c<buffer.numberOfChannels;c++)channels.push(buffer.getChannelData(c));
 const env=[];for(let i=0;i<n;i+=step){let sum=0,count=0;for(let j=i;j<Math.min(n,i+step);j++)for(const samples of channels){sum+=samples[j]*samples[j];count++}env.push(Math.sqrt(sum/Math.max(1,count)))}
 const peak=Math.max(0,...env);if(peak<.0005)return 0;
 // Find the first significant attack, ignoring encoder padding and quiet lead-in.
 const threshold=Math.max(.0015,peak*.16);
 for(let i=0;i<env.length;i++)if(env[i]>=threshold&&(env[i+1]??env[i])>=threshold*.50)return Math.max(0,i*step/rate-.012);
 return 0;
}
const AudioContextCtor=window.AudioContext||window.webkitAudioContext;
if(AudioContextCtor&&window.location?.protocol!=='file:'&&typeof fetch==='function'){
 try{
  fireCtx=new AudioContextCtor();
  fetch(paths.fire,{cache:'force-cache'}).then(r=>{if(!r.ok)throw Error('audio not found');return r.arrayBuffer()})
   .then(data=>fireCtx.decodeAudioData(data)).then(buffer=>{fireBuffer=buffer;fireOffset=firstFireAttack(buffer)}).catch(()=>{});
 }catch(_){fireCtx=null}
}
function unlockFire(){if(!muted&&fireCtx?.state==='suspended')fireCtx.resume().catch(()=>{})}
playground.addEventListener('pointerdown',unlockFire,true);playground.addEventListener('keydown',unlockFire,true);playground.addEventListener('click',unlockFire,true);
function cancelFire(){
 fireGeneration++;fireScheduled=false;
 for(const {src,gain} of fireSources){try{src.stop();src.disconnect();gain.disconnect()}catch(_){}}
 fireSources.clear();
}
function audioClockAt(targetPerf){
 const stamp=fireCtx.getOutputTimestamp?.();
 if(stamp&&stamp.performanceTime>0&&Number.isFinite(stamp.contextTime))return stamp.contextTime+(targetPerf-stamp.performanceTime)/1000;
 return fireCtx.currentTime+(targetPerf-performance.now())/1000-(fireCtx.outputLatency||0);
}
function playDecodedFire(targetPerf){
 const src=fireCtx.createBufferSource(),gain=fireCtx.createGain(),slot={src,gain};
 src.buffer=fireBuffer;src.playbackRate.value=nextFireRate();gain.gain.value=effective('fire');src.connect(gain);gain.connect(fireCtx.destination);
 fireSources.add(slot);src.onended=()=>{fireSources.delete(slot);try{src.disconnect();gain.disconnect()}catch(_){}};
 try{src.start(Math.max(fireCtx.currentTime+.004,audioClockAt(targetPerf)),Math.min(fireOffset,Math.max(0,fireBuffer.duration-.01)))}catch(_){fireSources.delete(slot);try{src.disconnect();gain.disconnect()}catch(_){}}
}
function scheduleFire(){
 cancelFire();if(muted||document.hidden||!fireBuffer||fireCtx?.state!=='running')return;
 const gen=fireGeneration,started=performance.now();
 fireScheduled=true;
 requestAnimationFrame(()=>{
  if(gen!==fireGeneration||muted||!monitor.classList.contains('wx-celebrate'))return;
  try{
   const cores=[...monitor.querySelectorAll('.wx-fire-core')];
   if(cores.length!==4){fireScheduled=false;return}
   const now=performance.now(),cueTimes=[];
   for(const core of cores){
    const anim=core.getAnimations?.().find(a=>a.animationName==='wxFireCore'),timing=anim?.effect?.getTiming?.();
    const cssDelay=parseFloat(getComputedStyle(core).getPropertyValue('--fx-burst-delay'))*1000;
    const delay=Number.isFinite(timing?.delay)?timing.delay:cssDelay;
    const elapsed=Number.isFinite(anim?.currentTime)?anim.currentTime:now-started;
    const duration=Number.isFinite(timing?.duration)?timing.duration:3800;
    if(!Number.isFinite(delay)){cancelFire();return}
    for(let i=0;i<4;i++){const remaining=delay+i*duration-elapsed;if(remaining>=-35)cueTimes.push(now+remaining)}
   }
   cueTimes.sort((a,b)=>a-b).forEach(playDecodedFire);
  }catch(_){cancelFire()}
 });
}
function burst(e){
 if(!fireScheduled&&e.animationName==='wxFireCore'&&e.target.classList?.contains('wx-fire-core')&&monitor.classList.contains('wx-celebrate'))one('fire');
}
monitor.addEventListener('animationstart',burst);monitor.addEventListener('animationiteration',burst);
window.addEventListener('erovuk:garland',e=>{
 if(!e.detail?.solved||e.detail.initial)return;
 if(document.documentElement.dataset.wxMotion==='off'||window.matchMedia('(prefers-reduced-motion: reduce)').matches){cancelFire();if(!muted&&fireBuffer&&fireCtx?.state==='running')playDecodedFire(performance.now()+20);else one('fire');return}
 scheduleFire();
});
pet.addEventListener('pointerdown',e=>{if(e.button!==0||held!==null)return;held=e.pointerId;purr()});
function endHold(e){if(held!==e.pointerId)return;held=null;releasePurr()}
window.addEventListener('pointerup',endHold);window.addEventListener('pointercancel',endHold);
pet.addEventListener('erovuk:pet-stroke',stroke);
pet.addEventListener('pointerleave',()=>{if(held===null)releasePurr()});
pet.addEventListener('click',e=>{if(e.detail===0)stroke()});
function leave(){held=null;releasePurr()}
window.addEventListener('blur',leave);
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelFire();cancelTuning();held=null;stopCat();for(const pool of Object.values(pools))for(const a of pool)quiet(a)}});
window.addEventListener('pagehide',()=>{cancelFire();cancelTuning();held=null;stopCat();for(const pool of Object.values(pools))for(const a of pool)quiet(a)});
})();
