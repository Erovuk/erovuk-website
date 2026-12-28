(()=>{
'use strict';
const monitor=document.querySelector('#wx-monitor'),cat=document.querySelector('.wx-cat'),eyes=document.querySelector('.wx-cat-eyes'),pet=document.querySelector('#wx-pet'),doc=document.documentElement;
if(!monitor||!cat||!eyes||!pet)return;
const sys=window.matchMedia('(prefers-reduced-motion: reduce)');
let blinkTimer=null,releaseTimer=null,doubleTimer=null,affectionTimer=null,lookRAF=0,last=null,eyeTimer=null,pressPointer=null;
const reduced=()=>sys.matches||doc.dataset.wxMotion==='off';
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
function blink(){
 if(reduced()||document.hidden||affectionTimer!==null||monitor.classList.contains('wx-petted')||monitor.classList.contains('wx-cat-eyes-closed'))return;
 eyes.classList.remove('wx-cat-blink');
 void eyes.getBoundingClientRect();
 eyes.classList.add('wx-cat-blink');
 clearTimeout(releaseTimer);releaseTimer=setTimeout(()=>{eyes.classList.remove('wx-cat-blink');releaseTimer=null},225);
}
function cancelBlink(){
 clearTimeout(blinkTimer);clearTimeout(releaseTimer);clearTimeout(doubleTimer);
 blinkTimer=releaseTimer=doubleTimer=null;eyes.classList.remove('wx-cat-blink');
}
function planBlink(initial){
 clearTimeout(blinkTimer);if(reduced()||document.hidden||affectionTimer!==null||monitor.classList.contains('wx-petted')||monitor.classList.contains('wx-cat-eyes-closed'))return;
 // Independent, varied dwell intervals: brief blinks, occasionally a second blink.
 const wait=initial?1900+Math.random()*1800:3100+Math.random()*4050;
 blinkTimer=setTimeout(()=>{
  blink();if(Math.random()<.17){clearTimeout(doubleTimer);doubleTimer=setTimeout(()=>{doubleTimer=null;blink()},355)}
  planBlink(false);
 },wait);
}
function clearLook(){
 if(lookRAF){cancelAnimationFrame(lookRAF);lookRAF=0}
 last=null;cat.style.setProperty('--wx-cat-look-x','0px');cat.style.setProperty('--wx-cat-look-y','0px');cat.style.setProperty('--wx-cat-head-a','0deg');cat.style.setProperty('--wx-cat-head-y','0px')
}
function updateLook(){
 lookRAF=0;if(!last||reduced())return;
 const r=pet.getBoundingClientRect(),cx=r.left+r.width*.43,cy=r.top+r.height*.30;
 const x=clamp((last.x-cx)/Math.max(28,r.width*.73),-1,1),y=clamp((last.y-cy)/Math.max(24,r.height*.65),-1,1);
 cat.style.setProperty('--wx-cat-look-x',(x*1.35).toFixed(2)+'px');cat.style.setProperty('--wx-cat-look-y',(y*.88).toFixed(2)+'px');
 cat.style.setProperty('--wx-cat-head-a',(x*1.55).toFixed(2)+'deg');cat.style.setProperty('--wx-cat-head-y',(y*.55).toFixed(2)+'px');
}
monitor.addEventListener('pointermove',e=>{
 if(reduced()||e.pointerType==='touch')return;
 last={x:e.clientX,y:e.clientY};if(!lookRAF)lookRAF=requestAnimationFrame(updateLook)
});
monitor.addEventListener('pointerleave',clearLook);
monitor.addEventListener('pointercancel',clearLook);
function stopAffectionWait(){clearTimeout(affectionTimer);affectionTimer=null}
function waitForAffectionReturn(){
 stopAffectionWait();
 affectionTimer=setTimeout(()=>{affectionTimer=null;if(!reduced()&&!document.hidden)planBlink(true)},2740)
}
function closePetEyes(){
 clearTimeout(eyeTimer);eyeTimer=null;cancelBlink();monitor.classList.add('wx-cat-eyes-closed');
}
function releasePetEyes(){
 clearTimeout(eyeTimer);eyeTimer=setTimeout(()=>{eyeTimer=null;if(pressPointer===null){monitor.classList.remove('wx-cat-eyes-closed');if(affectionTimer===null)planBlink(true)}},850);
}
pet.addEventListener('pointerdown',e=>{if(e.button!==0||pressPointer!==null)return;pressPointer=e.pointerId;closePetEyes()});
function endPetPress(e){if(e.pointerId!==pressPointer)return;pressPointer=null;releasePetEyes()}
window.addEventListener('pointerup',endPetPress);window.addEventListener('pointercancel',endPetPress);
window.addEventListener('blur',()=>{if(pressPointer!==null){pressPointer=null;releasePetEyes()}});
function reactToPet(e){
 closePetEyes();if(pressPointer===null)releasePetEyes();
 // The counter handler has already applied wx-petted. It is idempotent and extends its
 // timer, so these variables retarget smoothly rather than restarting an animation.
 if(affectionTimer===null)cancelBlink();
 const r=pet.getBoundingClientRect();
 const point=e.type==='erovuk:pet-stroke'?e.detail:e;
 const usePoint=(e.type==='erovuk:pet-stroke'||e.detail!==0)&&Number.isFinite(point.clientX)&&Number.isFinite(point.clientY);
 const x=usePoint?clamp((point.clientX-r.left-r.width*.43)/Math.max(14,r.width*.50),-1,1):.55;
 const y=usePoint?clamp((point.clientY-r.top-r.height*.27)/Math.max(14,r.height*.55),-1,1):.25;
 cat.style.setProperty('--wx-cat-pet-x',(x*2.35).toFixed(2)+'px');
 cat.style.setProperty('--wx-cat-pet-y',(.72+y*.68).toFixed(2)+'px');
 cat.style.setProperty('--wx-cat-pet-angle',(x*2.65).toFixed(2)+'deg');
 if(!reduced()&&!document.hidden)waitForAffectionReturn();
}
pet.addEventListener('click',reactToPet);pet.addEventListener('erovuk:pet-stroke',reactToPet);
// A stroke is deliberate travel inside Masya's actual SVG head, not time spent hovering.
// Coordinates are measured in the stationary cat's local space, so animation/resize cannot farm currency.
let strokeLast=null,strokeDistance=0,strokeAwardAt=-Infinity;
function resetStroke(){strokeLast=null;strokeDistance=0}
function headLocal(clientX,clientY){
 const m=cat.getScreenCTM?.();if(m){const det=m.a*m.d-m.b*m.c;if(Math.abs(det)>1e-8){const x=clientX-m.e,y=clientY-m.f;return {x:(m.d*x-m.c*y)/det,y:(m.a*y-m.b*x)/det}}}
 const r=pet.getBoundingClientRect();return {x:(clientX-r.left)/Math.max(1,r.width)*134-3,y:(clientY-r.top)/Math.max(1,r.height)*117-3};
}
function onHead(p){const face=((p.x-51)/43)**2+((p.y-43)/32)**2<=1.08;const earL=p.y>=-3&&p.y<=35&&p.x>=9&&p.x<=38&&p.x<=20+p.y*.63;const earR=p.y>=-3&&p.y<=35&&p.x>=64&&p.x<=94&&p.x>=82-p.y*.65;return face||earL||earR}
function strokeMove(e){
 if(document.hidden||e.pointerType==='touch'||!Number.isFinite(e.clientX)||!Number.isFinite(e.clientY)){resetStroke();return}
 const point=headLocal(e.clientX,e.clientY),now=Date.now();if(!onHead(point)){resetStroke();return}
 if(!strokeLast||now-strokeLast.time>450||strokeLast.id!==e.pointerId){strokeLast={...point,time:now,id:e.pointerId,clientX:e.clientX,clientY:e.clientY};strokeDistance=0;return}
 // Only real movement counts. The minimum step suppresses stationary mouse jitter.
 const d=Math.hypot(point.x-strokeLast.x,point.y-strokeLast.y),physical=Math.hypot(e.clientX-strokeLast.clientX,e.clientY-strokeLast.clientY);
 if(d<2.8||physical<1.6)return;
 strokeLast={...point,time:now,id:e.pointerId,clientX:e.clientX,clientY:e.clientY};
 if(d>56){strokeDistance=0;return} // entry jumps do not award a stroke
 strokeDistance=Math.min(44,strokeDistance+Math.min(d,24));
 if(strokeDistance>=32&&now-strokeAwardAt>=180){strokeDistance=0;strokeAwardAt=now;pet.dispatchEvent(new CustomEvent('erovuk:pet-stroke',{detail:{clientX:e.clientX,clientY:e.clientY}}))}
}
pet.addEventListener('pointermove',strokeMove);pet.addEventListener('pointerleave',resetStroke);pet.addEventListener('pointercancel',resetStroke);window.addEventListener('blur',resetStroke);window.addEventListener('resize',resetStroke);document.addEventListener('visibilitychange',resetStroke);
function updateMode(){cancelBlink();stopAffectionWait();clearLook();if(!reduced()&&!document.hidden){if(monitor.classList.contains('wx-petted'))waitForAffectionReturn();else planBlink(true)}}
window.addEventListener('erovuk:motion',updateMode);
if(sys.addEventListener)sys.addEventListener('change',updateMode);
document.addEventListener('visibilitychange',updateMode);
window.addEventListener('pagehide',()=>{cancelBlink();stopAffectionWait();clearLook();clearTimeout(eyeTimer);eyeTimer=null;pressPointer=null;monitor.classList.remove('wx-cat-eyes-closed')});
window.addEventListener('pageshow',updateMode);
updateMode();
})();
