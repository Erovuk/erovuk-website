(()=>{
'use strict';
const q=s=>document.querySelector(s), sleeve=q('#wx-interactive-sleeve'),slot=q('#wx-sleeve-slot'),vacancy=q('#wx-tape-vacancy'),assembly=q('#wx-tape-assembly'),tab=q('#wx-tape-grab'),dock=q('#wx-tape-dock'),layer=q('#wx-card-layer'),live=q('#wx-global-card-status'),doc=document.documentElement;
if(!sleeve||!slot||!vacancy||!assembly||!tab||!dock||!layer)return;
const flat=q('#wx-tape-flat-path'),texture=q('#wx-tape-texture'),fold=q('#wx-tape-fold'),flex=q('#wx-tape-flex'),shadow=q('#wx-tape-shadow'),crease=q('#wx-tape-crease'),edge=q('#wx-tape-edge'),lift=q('#wx-tape-lift');
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(Math.max(lo,hi),v));
const lerp=(a,b,t)=>a+(b-a)*t;
const reduced=()=>doc.dataset.wxMotion==='off'||window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const say=t=>{live.textContent=t};
let state='attached',p=0,peel=null,peelRAF=0,physicsRAF=0,lastTime=null,hold=null,body=null,recordW=200,ratio=1;
const impactTimes=new Map(),debris=new Set();
function setState(v){
 state=v;sleeve.dataset.wxRecord=v;
 sleeve.classList.toggle('wx-falling',v==='falling');sleeve.classList.toggle('wx-card-dragging',v==='held');
 if(v!=='attached')sleeve.setAttribute('aria-pressed',String(v==='held'));
}
const pageScale=()=>window.wxPageScale();
const scrollLeft=()=> (window.scrollX||0)/pageScale(),scrollTop=()=> (window.scrollY||0)/pageScale(),viewHeight=()=>window.innerHeight/pageScale();
function dimensions(){
 const width=(doc.clientWidth||window.innerWidth)/pageScale();
 const height=Math.max(doc.scrollHeight/pageScale(),document.body.scrollHeight);
 return {width,height,left:4,top:2,right:width-4,bottom:height-4,maxScroll:Math.max(0,height-viewHeight())}
}
function sizeRecord(){
 const m=dimensions(),maxW=Math.max(24,(m.width-12)/Math.hypot(1,Math.max(1,1/Math.max(.4,ratio))+.13));
 const w=Math.round(clamp(recordW,Math.min(70,maxW),maxW));
 sleeve.style.width=w+'px';
 const art=sleeve.querySelector('.art');
 if(art)art.style.aspectRatio=String(ratio);
 dock.style.setProperty('--wx-free-height',sleeve.offsetHeight+'px');
 if(body){const oldW=body.width||w,oldH=body.height||sleeve.offsetHeight;body.width=sleeve.offsetWidth||w;body.height=sleeve.offsetHeight||w;if(hold){hold.lx*=body.width/oldW;hold.ly*=body.height/oldH}}
}
function scrollOnlyWhileHeld(y){
 // Camera remains completely still on release / first drop. This is the single scroll path.
 if(state!=='held'||!hold)return;
 const goal=clamp(y,0,dimensions().maxScroll);
 try{window.scrollTo({top:goal*pageScale(),left:0,behavior:'instant'})}catch(_){window.scrollTo(0,goal*pageScale())}
}

// A real strip has one uninterrupted outline. At the peel point its tangent is horizontal,
// and its two edges meet the adhered tape at exactly the same width, with no slanted join.
function tapeRibbon(seam,length,ux,uy){
 const R=14,target=Math.atan2(-.58+uy*.46,ux*.92+.10),sign=Math.sign(target)||-1;
 const turn=Math.min(Math.abs(target),length/R),arc=R*turn;
 const count=Math.max(16,Math.ceil(length/2.5)),top=[],bottom=[];let tip={x:seam,y:16};
 for(let i=0;i<=count;i++){
  const dist=length*i/count,theta=Math.min(turn,dist/R),ang=theta*sign,tail=Math.max(0,dist-arc);
  const x=seam+R*Math.sin(theta)+tail*Math.cos(ang),y=16+sign*R*(1-Math.cos(theta))+tail*Math.sin(ang);
  const w=9-.35*(i/count);top.push([x+Math.sin(ang)*w,y-Math.cos(ang)*w]);bottom.push([x-Math.sin(ang)*w,y+Math.cos(ang)*w]);tip={x,y};
 }
 // Make the shared seam exact, even below one SVG pixel of peel progress.
 top[0]=[seam,7];bottom[0]=[seam,25];return{top,bottom,tip};
}
// Cursor-bound ribbon: the free tip is measured in the rotated SVG's coordinate
// system. A length constraint moves the adhesion front under tension, and a
// smooth, length-limited flexible centreline joins the stationary edge to the tip.
// Principles: Peel.js pointer-controlled fold and position-based rope constraints.
const TAPE_LEN=118,TAPE_END={x:120,y:16},TAPE_STRETCH=1.36;
let tapeTip={...TAPE_END},tapeDragPose=null;
function svgPoint(clientX,clientY){
 const svg=assembly.querySelector('svg'),m=svg?.getScreenCTM?.();
 if(m){const det=m.a*m.d-m.b*m.c;if(Math.abs(det)>1e-10){const x=clientX-m.e,y=clientY-m.f;return{x:(m.d*x-m.c*y)/det,y:(m.a*y-m.b*x)/det}}}
 const r=svg?.getBoundingClientRect?.()||assembly.getBoundingClientRect();return{x:(clientX-r.left)*124/Math.max(1,r.width),y:(clientY-r.top)*34/Math.max(1,r.height)};
}
function peelRequired(tip,previous=0){
 const dx=tip.x-TAPE_END.x,dy=tip.y-TAPE_END.y,k=TAPE_STRETCH*TAPE_STRETCH-1;
 // Shortest available free length that permits the grabbed point even at
 // the maximum elastic stretch. A backward pull also advances the peel by
 // leverage, which prevents a long loose strip from behaving like a spring.
 const required=(dx+Math.sqrt(Math.max(0,dx*dx+k*(dx*dx+dy*dy))))/k;
 const leverage=Math.max(0,-dx)*.80+Math.abs(dy)*.30;
 const bendReserve=Math.min(7,Math.hypot(dx,dy)*.20);
 return clamp(Math.max(previous,(required*1.07+bendReserve)/TAPE_LEN,(leverage+bendReserve)/TAPE_LEN),0,1);
}
function cubicSample(a,b,c,d,t){
 const u=1-t;return{x:u*u*u*a.x+3*u*u*t*b.x+3*u*t*t*c.x+t*t*t*d.x,y:u*u*u*a.y+3*u*u*t*b.y+3*u*t*t*c.y+t*t*t*d.y};
}
function curveLength(a,b,c,d){let prev=a,total=0;for(let i=1;i<=36;i++){const v=cubicSample(a,b,c,d,i/36);total+=Math.hypot(v.x-prev.x,v.y-prev.y);prev=v}return total}
function cursorRibbon(seam,freeLen,tip,side=-1){
 const a={x:seam,y:16},d={x:tip.x,y:tip.y},dx=d.x-a.x,dy=d.y-a.y,dist=Math.hypot(dx,dy),ux=dist>1e-5?dx/dist:1,uy=dist>1e-5?dy/dist:0;
 // An upward or downward fold stays on the selected face as the user
 // changes direction. The initial tangent is horizontal, sharing the
 // exact 18-unit adhered seam. Intermediate points bend, not the tip.
 const ns=ux*side<0?-1:1,nx=-uy*ns,ny=ux*ns;
 let head=Math.min(23,freeLen*.25,Math.max(1,dist*.32+freeLen*.08));
 const tail=Math.min(21,Math.max(.5,dist*.25));
 const make=(bulge,scale=1)=>[{x:a.x+head*scale,y:a.y},{x:d.x-ux*tail*scale+nx*bulge,y:d.y-uy*tail*scale+ny*bulge}];
 const maxLength=Math.max(dist+.05,freeLen*TAPE_STRETCH),desired=Math.min(maxLength,Math.max(dist+.02,freeLen*.89));
 let [b,c]=make(0),len=curveLength(a,b,c,d);
 if(len>maxLength){let lo=0,hi=1;for(let i=0;i<16;i++){const k=(lo+hi)/2,[bb,cc]=make(0,k);if(curveLength(a,bb,cc,d)<=maxLength)lo=k;else hi=k}[b,c]=make(0,Math.max(.0001,lo))}
 else if(len<desired){let lo=0,hi=Math.max(1,freeLen*2);for(let i=0;i<16;i++){const mid=(lo+hi)/2,[bb,cc]=make(mid);if(curveLength(a,bb,cc,d)<desired)lo=mid;else hi=mid}[b,c]=make((lo+hi)/2)}
 const count=Math.max(18,Math.ceil(Math.max(dist,freeLen)/2.8)),top=[],bottom=[];let last={x:1,y:0};
 for(let i=0;i<=count;i++){
  const t=i/count,v=cubicSample(a,b,c,d,t),u=1-t;
  let tx=3*u*u*(b.x-a.x)+6*u*t*(c.x-b.x)+3*t*t*(d.x-c.x),ty=3*u*u*(b.y-a.y)+6*u*t*(c.y-b.y)+3*t*t*(d.y-c.y),mag=Math.hypot(tx,ty);
  if(mag>1e-6)last={x:tx/mag,y:ty/mag};
  // Narrow the projected ribbon on the bend, gently restoring its full
  // width at the grabbed edge; this represents the folded tape in 2.5D.
  const taper=1-.33*Math.sin(Math.PI*t)*Math.min(1,Math.abs(1-ux)/1.4),w=(9-.35*t)*taper;
  top.push([v.x+last.y*w,v.y-last.x*w]);bottom.push([v.x-last.y*w,v.y+last.x*w]);
 }
 top[0]=[seam,7];bottom[0]=[seam,25];
 return{top,bottom,tip:d,length:curveLength(a,b,c,d),freeLen};
}
const tapeXY=v=>v.map(n=>n.toFixed(3)).join(' ');
function renderTape(progress,ux=1,uy=-.15,drag=null){
 p=clamp(progress,0,1);const seam=2+118*(1-p),peelLen=118*p;
 if(p<.002){
  tapeTip={...TAPE_END};tapeDragPose=null;
  const base='M2 7L114 7L120 12L120 23L115 25L2 25Z';flat.setAttribute('d',base);texture.setAttribute('d',base);
  fold.setAttribute('d','M114 7L121 12L116 14Z');flex.setAttribute('d','');shadow.setAttribute('d','');crease.setAttribute('d','');edge.setAttribute('d','M3 8L113 8');
 }else{
  const {top,bottom,tip}=drag?cursorRibbon(seam,peelLen,drag.tip,drag.side):tapeRibbon(seam,peelLen,ux,uy),back=bottom.slice().reverse();
  tapeTip={...tip};tapeDragPose=drag?{tip:{...drag.tip},side:drag.side}:null;
  const free='M'+top.concat(back).map(tapeXY).join('L')+'Z';
  // The base and matte grain cover the whole physical ribbon, so no transparent crack can appear.
  const glued='M2 7L'+seam.toFixed(3)+' 7L'+seam.toFixed(3)+' 25L2 25Z';
  const full=drag?glued+free:'M2 7L'+top.concat(back).map(tapeXY).join('L')+'L2 25Z';
  flat.setAttribute('d',full);texture.setAttribute('d',full);fold.setAttribute('d','');
  flex.setAttribute('d',free);shadow.setAttribute('d',free);crease.setAttribute('d','');
  edge.setAttribute('d','M2 7L'+top.map(tapeXY).join('L'));
  if(lift){lift.setAttribute('x1',seam.toFixed(3));lift.setAttribute('y1','16');lift.setAttribute('x2',tip.x.toFixed(3));lift.setAttribute('y2',tip.y.toFixed(3))}
  shadow.setAttribute('transform','translate(2 '+Math.round(1+p*7)+')');shadow.setAttribute('opacity',(0.10+p*.16).toFixed(2));
 }
}
function stopPeelRAF(){if(peelRAF){cancelAnimationFrame(peelRAF);peelRAF=0}}
function tweenTape(goal,duration,ux,uy,done){
 stopPeelRAF();const from=p;
 if(reduced()||duration===0){renderTape(goal,ux,uy);if(done)done();return}
 let t0=null;
 function frame(now){
  if(t0===null)t0=now;let t=clamp((now-t0)/duration,0,1);
  renderTape(lerp(from,goal,1-Math.pow(1-t,3)),ux,uy);
  if(t<1)peelRAF=requestAnimationFrame(frame);else{peelRAF=0;if(done)done()}
 }
 peelRAF=requestAnimationFrame(frame)
}
function releaseTab(){
 if(!peel)return null;
 const old=peel;peel=null;slot.classList.remove('wx-peeling');
 try{if(tab.hasPointerCapture(old.id))tab.releasePointerCapture(old.id)}catch(_){}
 return old
}
function resetTab(){
 const old=releaseTab();if(!old)return;
 const start=p,pose=tapeDragPose||{tip:{...tapeTip},side:old.side||-1};
 if(reduced()||start<.002){renderTape(0);return}
 stopPeelRAF();let first=null;
 function frame(now){
  if(first===null)first=now;
  const t=clamp((now-first)/280,0,1),e=1-Math.pow(1-t,3),tip={x:lerp(pose.tip.x,TAPE_END.x,e),y:lerp(pose.tip.y,TAPE_END.y,e)};
  renderTape(start*(1-e),old.ux,old.uy,{tip,side:pose.side});
  if(t<1)peelRAF=requestAnimationFrame(frame);else{peelRAF=0;renderTape(0)}
 }
 peelRAF=requestAnimationFrame(frame)
}


// Rigid photograph: an anchored, damped point joint + normal/tangent contact impulses.
// Inspired by the documented Box2D mouse joint and contact model; no external runtime.
const G=1650,SUBSTEP=1/120,QTURN=Math.PI/2;
function rotation(x,y,a){let c=Math.cos(a),s=Math.sin(a);return{x:x*c-y*s,y:x*s+y*c}}
function extents(b){const c=Math.abs(Math.cos(b.a)),s=Math.abs(Math.sin(b.a));return{x:(c*b.width+s*b.height)/2,y:(s*b.width+c*b.height)/2}}
function inertia(b){return Math.max(1,(b.width*b.width+b.height*b.height)/12)}
function constrain(b,m){const ex=extents(b);b.cx=clamp(b.cx,m.left+ex.x,m.right-ex.x);b.cy=clamp(b.cy,m.top+ex.y,m.bottom-ex.y)}
function vertices(b){return [[-b.width/2,-b.height/2],[b.width/2,-b.height/2],[b.width/2,b.height/2],[-b.width/2,b.height/2]].map(([x,y])=>rotation(x,y,b.a))}
const cross=(ax,ay,bx,by)=>ax*by-ay*bx;
function impulse(b,r,jx,jy){b.vx+=jx;b.vy+=jy;b.w+=cross(r.x,r.y,jx,jy)/inertia(b)}
function pointVelocity(b,r){return{x:b.vx-b.w*r.y,y:b.vy+b.w*r.x}}
function clampVector(x,y,max){const l=Math.hypot(x,y);return l>max?{x:x*max/l,y:y*max/l}:{x,y}}
function resolveContacts(b,m,dt){
 // Correct only overlap; collisions are solved at actual rotated corners, not the centre/bounding-box velocity.
 constrain(b,m);const pts=vertices(b),I=inertia(b),contacts=[];
 for(const r of pts){const x=b.cx+r.x,y=b.cy+r.y;if(x-m.left<.65)contacts.push({r,nx:1,ny:0,floor:false});if(m.right-x<.65)contacts.push({r,nx:-1,ny:0,floor:false});if(y-m.top<.65)contacts.push({r,nx:0,ny:1,floor:false});if(m.bottom-y<.65)contacts.push({r,nx:0,ny:-1,floor:true})}
 // Accumulate contact impulses across iterations: no artificial extra bounce on repeated passes.
 for(const c of contacts){const v=pointVelocity(b,c.r),vn=v.x*c.nx+v.y*c.ny;c.speed=Math.max(0,-vn);c.rebound=vn< -115?-vn*(c.floor?.19:.25):0;c.jn=0;c.jt=0}
 for(let pass=0;pass<6;pass++)for(const c of contacts){const r=c.r,nx=c.nx,ny=c.ny,tx=-ny,ty=nx,kn=1+cross(r.x,r.y,nx,ny)**2/I,kt=1+cross(r.x,r.y,tx,ty)**2/I;let v=pointVelocity(b,r),vn=v.x*nx+v.y*ny;const jn=Math.max(0,c.jn+(c.rebound-vn)/kn),djn=jn-c.jn;c.jn=jn;impulse(b,r,nx*djn,ny*djn);v=pointVelocity(b,r);const vt=v.x*tx+v.y*ty,mu=c.floor?.55:.35,cap=mu*c.jn,jt=clamp(c.jt-vt/kt,-cap,cap),djt=jt-c.jt;c.jt=jt;impulse(b,r,tx*djt,ty*djt)}
 // Report only genuine incoming impacts, not forces pressing against a wall.
 if(b.onImpact){const hits=new Map();for(const c of contacts){if(c.speed<185||c.jn<65)continue;const key=c.nx+','+c.ny,prior=hits.get(key);if(!prior||c.jn>prior.jn)hits.set(key,c)}
 for(const c of hits.values())b.onImpact({x:b.cx+c.r.x,y:b.cy+c.r.y,nx:c.nx,ny:c.ny,speed:c.speed,impulse:c.jn});}
 return contacts.some(c=>c.floor);
}
function limitVelocity(b){const v=clampVector(b.vx,b.vy,2800);b.vx=v.x;b.vy=v.y;b.w=clamp(b.w,-12,12)}
function stepPosition(b,dt){limitVelocity(b);b.cx+=b.vx*dt;b.cy+=b.vy*dt;b.a+=b.w*dt;if(Math.abs(b.a)>Math.PI*24)b.a=Math.atan2(Math.sin(b.a),Math.cos(b.a))}
function updateHeldRigid(b,h,dt,m,quiet){
 const r=rotation(h.lx,h.ly,b.a),x=h.sampleX??h.x,y=h.sampleY??h.y;
 if(quiet){b.w=0;b.vx=0;b.vy=0;b.cx=x-r.x;b.cy=y-r.y;constrain(b,m);return}
 b.vy+=G*dt;b.vx*=Math.exp(-.32*dt);b.vy*=Math.exp(-.20*dt);b.w*=Math.exp(-.88*dt);
 // The grip is a real off-centre spring, not a position teleport. Effective 2×2 mass accounts for angular inertia.
 const I=inertia(b),omega=32,zeta=.85,k=omega*omega,d=2*zeta*omega,gamma=1/(dt*(d+dt*k)),beta=k/(d+dt*k),v=pointVelocity(b,r),ex=x-(b.cx+r.x),ey=y-(b.cy+r.y);
 const a=1+r.y*r.y/I+gamma,mix=-r.x*r.y/I,c=1+r.x*r.x/I+gamma,det=a*c-mix*mix;
 const ux=(h.sampleVX??h.vx)-v.x+beta*ex,uy=(h.sampleVY??h.vy)-v.y+beta*ey;
 const j=clampVector((c*ux-mix*uy)/det,(a*uy-mix*ux)/det,52000*dt);impulse(b,r,j.x,j.y);
 stepPosition(b,dt);resolveContacts(b,m,dt);b.rest=0;b.age=-1;b.target=null;
}
function sleepRigid(b,m){b.a=Math.round(b.a/QTURN)*QTURN;b.vx=0;b.vy=0;b.w=0;b.target=b.a;b.rest=0;const ex=extents(b);b.cy=m.bottom-ex.y;constrain(b,m)}
function updateFreeRigid(b,dt,m){
 b.target=null;b.vy+=G*dt;b.vx*=Math.exp(-.25*dt);b.vy*=Math.exp(-.20*dt);b.w*=Math.exp(-.42*dt);
 stepPosition(b,dt);const floor=resolveContacts(b,m,dt),nearest=Math.round(b.a/QTURN)*QTURN,angle=nearest-b.a;
 if(floor){b.age=Math.max(0,b.age)+dt;b.vx*=Math.exp(-.24*dt);b.w*=Math.exp(-.8*dt);
  // Small stability bias only for a nearly stationary card balancing on a corner.
  if(b.age>1.6&&Math.abs(b.w)<.38&&Math.abs(angle)>.018&&Math.abs(b.vx)<40)b.w+=clamp(angle*13,-4,4)*dt;
  if(Math.abs(angle)<.023&&Math.abs(b.vx)<5&&Math.abs(b.vy)<8&&Math.abs(b.w)<.09)b.rest=(b.rest||0)+dt;else b.rest=0;
  if(b.rest>.24){sleepRigid(b,m);return true}
 }else{b.age=-1;b.rest=0}
 return false;
}
// Sample the surface under the contact once per burst, not the photograph or its effects.
function parseWallColor(str){
 if(!str||str==='transparent')return null;
 const n=String(str).match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
 if(n)return [+n[1],+n[2],+n[3],n[4]===undefined?1:+n[4]];
 const h=String(str).match(/^#([0-9a-f]{3,8})$/i);
 if(h){let v=h[1];if(v.length===3||v.length===4)v=v.split('').map(c=>c+c).join('');if(v.length===6||v.length===8)return [parseInt(v.slice(0,2),16),parseInt(v.slice(2,4),16),parseInt(v.slice(4,6),16),v.length===8?parseInt(v.slice(6,8),16)/255:1]}
 return null;
}
function blendWall(base,over){if(!over||over[3]<=0)return base;const a=clamp(over[3],0,1);return base.map((v,i)=>lerp(v,over[i],a))}
function surfaceColor(hit){
 const x=(hit.x+hit.nx*3-scrollLeft())*pageScale(),y=(hit.y+hit.ny*3-scrollTop())*pageScale();
 let target=null,base=[14,27,38];
 const contains=(el)=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&x>=r.left-1&&x<=r.right+1&&y>=r.top-1&&y<=r.bottom+1};
 // elementsFromPoint works for visible collisions. Falling off-screen still uses
 // the full-width section rectangles, whose client coordinates may be off-screen.
 if(document.elementsFromPoint&&x>=0&&x<window.innerWidth&&y>=0&&y<window.innerHeight){
  target=document.elementsFromPoint(x,y).find(el=>el!==layer&&!layer.contains(el)&&el!==dock);
 }
 if(!target||target===doc||target===document.body||target.matches?.('main')){
  for(const el of document.querySelectorAll?.('header,main>section,main>.wx-strip,footer,#wx-tape-dock')||[]){if(!el.hidden&&contains(el))target=el}
 }
 if(!target)target=document.body;
 const ancestors=[];for(let el=target;el;el=el.parentElement)ancestors.unshift(el);
 for(const el of ancestors){
  const style=window.getComputedStyle?.(el);if(!style)continue;
  base=blendWall(base,parseWallColor(style.backgroundColor));
  const bg=style.backgroundImage||'';
  if(bg.includes('linear-gradient')&&!bg.includes('repeating-')){
   const stops=(bg.match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}\b|\btransparent\b/gi)||[]).map(c=>parseWallColor(c)||[0,0,0,0]);
   if(stops.length>=2){const r=el.getBoundingClientRect(),t=clamp((y-r.top)/Math.max(1,r.height),0,1)*(stops.length-1),i=Math.min(stops.length-2,Math.floor(t)),f=t-i;const a=stops[i],b=stops[i+1];base=blendWall(base,a.map((v,k)=>lerp(v,b[k],f)))}
  }else if(bg.includes('radial-gradient')){
   // The hero's transparent radial glow is layered over its base colour.
   const glow=(bg.match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}\b/gi)||[])[0],c=parseWallColor(glow);
   if(c){const r=el.getBoundingClientRect(),d=Math.hypot((x-r.left-r.width*.86)/Math.max(1,r.width),(y-r.top-r.height*.20)/Math.max(1,r.height));c[3]*=clamp(1-d/.56,0,1);base=blendWall(base,c)}
  }
 }
 return base;
}
function chipColor(base,dust,i){
 // Keep the hue of the material, with a brighter broken face and darker edges.
 const l=(base[0]*.2126+base[1]*.7152+base[2]*.0722)/255;
 const strength=dust?.32:[.18,.05,.27,-.11][i%4];
 const tone=l<.42?base.map(v=>v*(1.18+strength*2)+8):base.map(v=>strength>=0?lerp(v,255,strength):v*(1+strength));
 return 'rgb('+tone.map(v=>Math.round(clamp(v,0,255))).join(',')+')';
}
// Plaster chips originate at the contact corner and scatter back into the page.
function clearDebris(){for(const n of debris)n.remove();debris.clear();impactTimes.clear()}
function wallImpact(hit){
 if(reduced()||state==='snapping'||state==='attached')return;
 const key=hit.nx+','+hit.ny,now=performance.now();
 if(now-(impactTimes.get(key)??-Infinity)<145)return;
 impactTimes.set(key,now);
 const count=Math.round(clamp(4+hit.impulse/64,6,23)),power=clamp(hit.speed/650,.38,1.8);
 const m=dimensions(),x=clamp(hit.x,m.left,m.right),y=clamp(hit.y,m.top,m.bottom),material=surfaceColor(hit);
 for(let i=0;i<count;i++){
  const n=document.createElement('i');n.className='wx-wall-chip';n.setAttribute('aria-hidden','true');
  const dust=i%4===0,size=dust?3+Math.random()*5:4+Math.random()*9,normal=(55+Math.random()*210)*power,tangent=(Math.random()-.5)*310*power;
  const vx=hit.nx*normal-hit.ny*tangent,vy=hit.ny*normal+hit.nx*tangent-25,spin=(Math.random()-.5)*650,life=.52+Math.random()*.42;
  n.style.cssText='left:'+x+'px;top:'+y+'px;width:'+size+'px;height:'+(size*(.6+Math.random()*.65))+'px;background:'+ chipColor(material,dust,i)+';'+(dust?'border-radius:50%;filter:blur(.7px);':'');
  if(!dust)n.style.clipPath=['polygon(8% 12%,85% 0,100% 72%,38% 100%,0 54%)','polygon(0 10%,75% 4%,100% 51%,65% 100%,20% 78%)','polygon(12% 0,95% 22%,70% 100%,0 66%)'][i%3];
  layer.append(n);debris.add(n);
  const frames=[];for(let k=0;k<=8;k++){const a=k/8,t=a*life;let dx=vx*t,dy=vy*t+.5*650*t*t;
   dx=clamp(dx,m.left-x,m.right-x);dy=clamp(dy,m.top-y,m.bottom-y);
   frames.push({offset:a,transform:'translate('+dx+'px,'+dy+'px) rotate('+(spin*t)+'deg)',opacity:a<.52?1:Math.pow((1-a)/.48,1.4)});
  }
  if(n.animate)n.animate(frames,{duration:life*1000,easing:'linear',fill:'forwards'});
  else {n.style.transform=frames[3].transform;n.style.opacity='.7'}
  setTimeout(()=>{n.remove();debris.delete(n)},life*1000+45);
  if(debris.size>105){const oldest=debris.values().next().value;oldest.remove();debris.delete(oldest)}
 }
}
function homePose(){
 const r=vacancy.getBoundingClientRect();return {x:(r.left+r.width/2)/pageScale()+scrollLeft(),y:(r.top+r.height/2)/pageScale()+scrollTop(),width:vacancy.offsetWidth||slot.clientWidth,height:vacancy.offsetHeight||body?.height||recordW};
}
function closeToHome(b,h,home){
 const dx=(b.cx-home.x)/Math.max(1,home.width),dy=(b.cy-home.y)/Math.max(1,home.height);
 return Math.hypot(dx,dy)<.34 || (Math.abs(dx)<.65&&Math.abs(dy)<.65&&Math.abs(h.x-home.x)<home.width*.34&&Math.abs(h.y-home.y)<home.height*.34);
}
function releaseGrip(){
 const old=hold;hold=null;slot.classList.remove('wx-home-ready');
 if(old?.kind==='pointer'){try{if(sleeve.hasPointerCapture(old.id))sleeve.releasePointerCapture(old.id)}catch(_){}}
 doc.classList.remove('wx-direct-scroll');
}
function finishRetaping(){
 stopPeelRAF();assembly.style.removeProperty('opacity');slot.classList.remove('wx-retaping');
 renderTape(0);setState('attached');sleeve.removeAttribute('aria-pressed');tab.hidden=false;
 say('Обложка снова прикреплена скотчем.');
}
function retapeHome(){
 setState('reattaching');slot.classList.add('wx-retaping');tab.hidden=true;
 if(reduced()){finishRetaping();return}
 // First the loose end lifts over the returned print, then the adhesive
 // contact line advances left to right. The original continuous ribbon
 // solver keeps the attached and lifted edges joined at every frame.
 let first=null;renderTape(1,.18,-.9);assembly.style.opacity='0';
 function frame(now){
  if(first===null)first=now;
  const t=clamp((now-first)/520,0,1),e=t*t*(3-2*t);
  renderTape(1-e,lerp(.18,1,e),lerp(-.9,-.15,e));
  assembly.style.opacity=String(Math.min(1,t/.16));
  if(t<1)peelRAF=requestAnimationFrame(frame);else finishRetaping();
 }
 peelRAF=requestAnimationFrame(frame);
}
function restoreHome(){
 stopPhysics();clearDebris();releaseGrip();body=null;
 sleeve.classList.remove('wx-sleeve-free','wx-home-snapping');
 for(const k of ['left','top','width','transform'])sleeve.style.removeProperty(k);
 sleeve.querySelector('.art')?.style.removeProperty('aspect-ratio');
 for(const k of ['role','tabindex','aria-label','aria-pressed'])sleeve.removeAttribute(k);
 slot.insertBefore(sleeve,slot.firstChild);vacancy.hidden=true;vacancy.style.removeProperty('min-height');
 assembly.hidden=false;tab.hidden=true;dock.hidden=true;layer.hidden=true;dock.style.removeProperty('--wx-free-height');
 slot.classList.remove('wx-home-ready');retapeHome();
}
function attachHome(){
 if(!body||state!=='held')return;
 releaseGrip();stopPhysics();setState('snapping');sleeve.classList.add('wx-home-snapping');
 const start={x:body.cx,y:body.cy,a:body.a,width:body.width,height:body.height},angle=-.05235987756;
 const endA=angle+Math.round((start.a-angle)/(Math.PI*2))*Math.PI*2;let first=null;
 if(reduced()){restoreHome();return}
 function frame(now){
  if(first===null)first=now;
  const t=clamp((now-first)/230,0,1),e=1-Math.pow(1-t,3),home=homePose();
  body.cx=lerp(start.x,home.x,e);body.cy=lerp(start.y,home.y,e);body.a=lerp(start.a,endA,e);
  body.width=lerp(start.width,home.width,e);body.height=lerp(start.height,home.height,e);sleeve.style.width=body.width+'px';
  syncBody();if(t<1)physicsRAF=requestAnimationFrame(frame);else restoreHome();
 }
 physicsRAF=requestAnimationFrame(frame);
}
// Render physical body from its centre, keeping rotated corners inside the document.
function syncBody(){
 if(!body)return;constrain(body,dimensions());
 sleeve.style.left=(body.cx-body.width/2).toFixed(3)+'px';
 sleeve.style.top=(body.cy-body.height/2).toFixed(3)+'px';
 sleeve.style.transform='rotate('+body.a.toFixed(5)+'rad)';
}
function stopPhysics(){if(physicsRAF)cancelAnimationFrame(physicsRAF);physicsRAF=0;lastTime=null}
function settleAtBottom(){
 if(!body)return;sleepRigid(body,dimensions());syncBody();stopPhysics();setState('free');
 say('Обложка лежит внизу страницы.')
}
function edgeScroll(dt){
 if(!hold||hold.kind!=='pointer'||state!=='held')return;
 const y=hold.clientY/pageScale(),zone=clamp(viewHeight()*.15,42,86);
 let top=clamp((zone-y)/zone,0,1),bottom=clamp((y-(viewHeight()-zone))/zone,0,1);
 let speed=(Math.pow(bottom,1.55)-Math.pow(top,1.55))*dt*1300;
 if(Math.abs(speed)>.2)scrollOnlyWhileHeld(scrollTop()+speed)
}
function pointerAnchor(){
 if(hold.kind==='pointer'){hold.x=hold.clientX/pageScale()+scrollLeft();hold.y=hold.clientY/pageScale()+scrollTop()}
}
function advanceHeld(dt){
 if(!hold||!body)return;
 const oldX=hold.prevX,oldY=hold.prevY;pointerAnchor();const dx=hold.x-oldX,dy=hold.y-oldY,blend=1-Math.exp(-22*dt);
 hold.vx=lerp(hold.vx,clamp(dx/dt,-3600,3600),blend);hold.vy=lerp(hold.vy,clamp(dy/dt,-3600,3600),blend);
 const quiet=reduced(),m=dimensions();let passed=0;
 for(let left=dt;left>1e-6;){const step=Math.min(left,SUBSTEP);passed+=step;hold.sampleX=lerp(oldX,hold.x,Math.min(1,passed/dt));hold.sampleY=lerp(oldY,hold.y,Math.min(1,passed/dt));hold.sampleVX=hold.vx;hold.sampleVY=hold.vy;updateHeldRigid(body,hold,step,m,quiet);left-=step}
 hold.prevX=hold.x;hold.prevY=hold.y;hold.sampleX=hold.x;hold.sampleY=hold.y;syncBody()
}
function runPhysics(now){
 physicsRAF=0;if(!body||(state!=='falling'&&state!=='held')){lastTime=null;return}
 const dt=lastTime===null?1/60:clamp((now-lastTime)/1000,1/240,.05);lastTime=now;
 if(state==='held'){
  edgeScroll(dt);advanceHeld(dt);
  const near=closeToHome(body,hold,homePose());slot.classList.toggle('wx-home-ready',near);
  // The target may glow while held, but reattachment is exclusive to releaseHold().
 }
 else if(reduced()){settleAtBottom();return}
 else{
  const m=dimensions();let sleeping=false;
  for(let left=dt;left>1e-6;){let step=Math.min(left,SUBSTEP);sleeping=updateFreeRigid(body,step,m);if(sleeping)break;left-=step}
  syncBody();
  if(sleeping){setState('free');lastTime=null;say('Обложка лежит внизу страницы.');return}
 }
 physicsRAF=requestAnimationFrame(runPhysics)
}
function ensurePhysics(){if(!physicsRAF){lastTime=null;physicsRAF=requestAnimationFrame(runPhysics)}}
function detach(){
 if(state!=='attached')return;
 stopPeelRAF();const tug=releaseTab();renderTape(1);
 const r=sleeve.getBoundingClientRect(),w=sleeve.offsetWidth||r.width,h=sleeve.offsetHeight||r.height;
 const art=sleeve.querySelector('.art');if(art&&art.offsetHeight)ratio=art.offsetWidth/art.offsetHeight;
 recordW=w;vacancy.style.minHeight=h+'px';vacancy.hidden=false;assembly.hidden=true;tab.hidden=true;
 dock.hidden=false;layer.hidden=false;
 layer.appendChild(sleeve);sleeve.classList.add('wx-sleeve-free');
 sleeve.setAttribute('role','button');sleeve.setAttribute('tabindex','0');sleeve.setAttribute('aria-label','Обложка «Подоль к судьбе». Enter или пробел: захватить или отпустить. Стрелки: движение.');
 impactTimes.clear();body={onImpact:wallImpact,cx:(r.left+r.width/2)/pageScale()+scrollLeft(),cy:(r.top+r.height/2)/pageScale()+scrollTop(),width:w,height:h,a:-.05236,vx:tug?36*tug.ux:18,vy:tug?14*(1+tug.uy):0,w:tug ? .5*tug.ux : .34,target:null,age:-1,rest:0};
 sizeRecord();setState('falling');syncBody();say('Скотч отклеился. Обложка падает вниз.');
 // No scroll, no focus change to the dropped card.
 if(reduced())settleAtBottom();else ensurePhysics()
}
tab.addEventListener('pointerdown',e=>{
 if(state!=='attached'||peel||(e.button!==undefined&&e.button!==0))return;
 e.preventDefault();stopPeelRAF();
 const origin=svgPoint(e.clientX,e.clientY);
 peel={id:e.pointerId,x:e.clientX,y:e.clientY,origin,initialTip:{...tapeTip},ux:1,uy:-.2,base:p,side:tapeDragPose?.side||0};
 slot.classList.add('wx-peeling');
 try{tab.setPointerCapture(e.pointerId)}catch(_){}
});
tab.addEventListener('pointermove',e=>{
 if(!peel||peel.id!==e.pointerId||state!=='attached')return;
 const local=svgPoint(e.clientX,e.clientY),dx=local.x-peel.origin.x,dy=local.y-peel.origin.y,dist=Math.hypot(dx,dy),n=Math.max(1,dist);
 if(dist<.35&&p===0)return;
 peel.ux=dx/n;peel.uy=dy/n;
 const tip={x:peel.initialTip.x+dx,y:peel.initialTip.y+dy};
 if(!peel.side)peel.side=dy>2?1:-1;
 const next=peelRequired(tip,Math.max(peel.base,p));
 renderTape(next,peel.ux,peel.uy,{tip,side:peel.side});
 if(next>=1)detach()
});
for(const evt of ['pointerup','pointercancel','lostpointercapture'])tab.addEventListener(evt,e=>{if(peel&&e.pointerId===peel.id)resetTab()});
tab.addEventListener('click',e=>{if(e.detail!==0||state!=='attached'||peel)return;tweenTape(1,470,1,-.38,detach)});
tab.addEventListener('keydown',e=>{if(e.key==='Escape'){if(peel){resetTab();e.preventDefault()}else if(peelRAF){tweenTape(0,200,1,-.2);e.preventDefault()}}});

function beginHold(x,y,kind,id,clientX,clientY){
 if(state==='attached'||state==='snapping'||!body||hold)return;
 const local=rotation(x-body.cx,y-body.cy,-body.a);
 hold={kind,id,x,y,clientX,clientY,lx:clamp(local.x,-body.width/2,body.width/2),ly:clamp(local.y,-body.height/2,body.height/2),prevX:x,prevY:y,vx:0,vy:0,ax:0,ay:0};
 body.target=null;body.age=-1;body.rest=0;
 setState('held');doc.classList.add('wx-direct-scroll');ensurePhysics();
 say('Обложка захвачена.');
}
function releaseHold(allowSnap=true){
 if(!hold||!body)return;
 if(allowSnap&&closeToHome(body,hold,homePose())){attachHome();return}
 releaseGrip();
 body.target=null;body.age=-1;body.rest=0;limitVelocity(body);setState('falling');say('Обложка отпущена.');
 // Gravity and momentum continue from the same pose without moving the viewport.
 if(reduced())settleAtBottom();else ensurePhysics()
}
sleeve.addEventListener('pointerdown',e=>{
 if(state==='attached'||state==='snapping'||state==='reattaching'||hold||(e.button!==undefined&&e.button!==0))return;
 e.preventDefault();
 beginHold(e.clientX/pageScale()+scrollLeft(),e.clientY/pageScale()+scrollTop(),'pointer',e.pointerId,e.clientX,e.clientY);
 try{sleeve.setPointerCapture(e.pointerId)}catch(_){}
 // Focusing is not required for pointer input; avoid any focus-triggered scroll.
});
sleeve.addEventListener('pointermove',e=>{if(hold&&hold.kind==='pointer'&&hold.id===e.pointerId){hold.clientX=e.clientX;hold.clientY=e.clientY}});
sleeve.addEventListener('pointerup',e=>{
 if(!hold||hold.kind!=='pointer'||hold.id!==e.pointerId)return;
 hold.clientX=e.clientX;hold.clientY=e.clientY;advanceHeld(1/60);releaseHold()
});
for(const evt of ['pointercancel','lostpointercapture'])sleeve.addEventListener(evt,e=>{if(hold&&hold.kind==='pointer'&&hold.id===e.pointerId)releaseHold(false)});
sleeve.addEventListener('dragstart',e=>{if(state!=='attached')e.preventDefault()});
sleeve.addEventListener('keydown',e=>{
 if(state==='attached'||!body||e.target!==sleeve)return;
 if(e.key==='Enter'||e.key===' '||e.key==='Spacebar'){
  e.preventDefault();if(e.repeat)return;
  if(hold){releaseHold();return}
  let local=rotation(0,-body.height*.40,body.a);
  beginHold(body.cx+local.x,body.cy+local.y,'key',null,0,0);return
 }
 if(e.key==='Escape'&&hold){e.preventDefault();releaseHold(false);return}
 if(!hold||hold.kind!=='key')return;
 const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!d)return;
 e.preventDefault();let step=e.shiftKey?92:27,m=dimensions();
 hold.x=clamp(hold.x+d[0]*step,m.left,m.right);hold.y=clamp(hold.y+d[1]*step,m.top,m.bottom);advanceHeld(1/60);
 let ex=extents(body),viewTop=scrollTop(),viewBottom=viewTop+viewHeight();
 if(body.cy-ex.y<viewTop+25)scrollOnlyWhileHeld(body.cy-ex.y-30);
 else if(body.cy+ex.y>viewBottom-25)scrollOnlyWhileHeld(body.cy+ex.y-viewHeight()+30)
});
sleeve.addEventListener('blur',()=>{if(hold&&hold.kind==='key')releaseHold(false)});
window.addEventListener('resize',()=>{if(body){const sw=slot.clientWidth||recordW;vacancy.style.minHeight=(Math.max(12,sw-18)/ratio+18)+'px';sizeRecord();if(state==='free')sleepRigid(body,dimensions());syncBody()}});
window.addEventListener('erovuk:motion',()=>{if(state==='reattaching'&&reduced())finishRetaping();else if(state==='snapping'&&reduced())restoreHome();else if(state==='falling'&&reduced())settleAtBottom();else if(state==='attached'&&peelRAF&&reduced()&&!peel){stopPeelRAF();renderTape(0)}});
if(typeof ResizeObserver==='function'){const obs=new ResizeObserver(()=>{if(body&&state==='free'){sleepRigid(body,dimensions());syncBody()}});obs.observe(document.body)}
renderTape(0);setState('attached');
})();
