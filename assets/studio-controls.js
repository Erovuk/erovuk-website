(()=>{
'use strict';
const q=s=>document.querySelector(s), qa=s=>Array.from(document.querySelectorAll(s));
const get=k=>{try{return localStorage.getItem('erovuk.wx.2026.'+k)}catch(_){return null}}, put=(k,v)=>{try{localStorage.setItem('erovuk.wx.2026.'+k,String(v))}catch(_){}};
const count=q('#wx-count'),search=q('#search'),cards=qa('.release'),filterBtns=qa('[data-filter]');let mode='all';
const norm=v=>v.trim().toLocaleLowerCase('ru').replace(/ё/g,'е');
function filter(){let n=0,value=norm(search.value);cards.forEach(card=>{let ok=(mode==='all'||mode===card.dataset.year||mode===card.dataset.type||mode===card.dataset.series)&&norm(card.querySelector('h3').textContent+' '+card.querySelector('.artist').textContent).includes(value);card.hidden=!ok;if(ok)n++});count.textContent='Релизов: '+n;q('#empty').hidden=!!n;}
filterBtns.forEach(btn=>btn.addEventListener('click',()=>{mode=btn.dataset.filter;filterBtns.forEach(o=>{o.setAttribute('aria-pressed',String(o===btn));o.classList.toggle('active',o===btn)});filter()}));search.addEventListener('input',filter);filter();
const clock=q('#wx-clock'),end=Date.UTC(2026,11,31,21,0,0),stamp=clock.querySelector('.wx-time');
function countdown(){const left=Math.max(0,Math.floor((end-Date.now())/1000));if(!left){clock.classList.add('done');clock.querySelector(':scope > span').textContent='01.01.2027 / МСК';stamp.textContent='С Новым 2027 годом!';stamp.style.fontWeight='bold';return false}
let vals=[Math.floor(left/86400),Math.floor(left/3600)%24,Math.floor(left/60)%60,left%60];clock.querySelectorAll('[data-unit]').forEach((el,i)=>el.textContent=String(vals[i]).padStart(2,'0'));return true}
if(countdown()){const ti=setInterval(()=>{if(!countdown())clearInterval(ti)},1000)}
const pet=q('#wx-pet'),petText=q('#wx-pet-status'),monitor=q('#wx-monitor'),remarks=['Мася тихонько мурчит.','Повернул ухо к приёмнику.','Подвинулся поближе.','Требует вторую смену поглаживаний.','Теперь это его эфир.'];let pats=Math.max(0,Math.min(99999,parseInt(get('pets.v2')||'0',10)||0));let pt=null;function petNote(){petText.textContent=remarks[(pats-1+remarks.length)%remarks.length]+' ♡ '+pats}
if(pats)petNote();
function countPat(){pats=Math.min(99999,pats+1);put('pets.v2',pats);petNote();monitor.classList.add('wx-petted');clearTimeout(pt);pt=setTimeout(()=>monitor.classList.remove('wx-petted'),2150)}
pet.addEventListener('click',countPat);pet.addEventListener('erovuk:pet-stroke',countPat);
function refreshPetCount(){pats=Math.max(0,Math.min(99999,parseInt(get('pets.v2')||'0',10)||0));if(pats)petNote();else petText.textContent='Погладь Масю.'}
window.addEventListener('erovuk:clicker-reset',refreshPetCount);
window.addEventListener('storage',e=>{if(e.key==='erovuk.wx.2026.pets.v2')refreshPetCount()});
function syncGarland(d){monitor.classList.toggle('wx-lights-on',!!d.solved||d.count>=3);monitor.classList.toggle('wx-lights-low',!d.solved&&d.count<3)}window.addEventListener('erovuk:garland',e=>syncGarland(e.detail||{}));const initialLights=qa('#winter-play [data-contact][aria-pressed="true"]').length;syncGarland({count:initialLights,solved:initialLights===5});
const motion=q('#wx-motion'),sys=window.matchMedia('(prefers-reduced-motion: reduce)');let preference=get('motion');function showMotion(){const active=preference==='off'?false:!sys.matches;document.documentElement.dataset.wxMotion=active?'on':'off';motion.setAttribute('aria-pressed',String(active));motion.textContent=active?'Анимация: вкл.':'Анимация: выкл.';motion.disabled=sys.matches;motion.title=sys.matches?'Уменьшение движения включено в системе':'';window.dispatchEvent(new CustomEvent('erovuk:motion',{detail:{enabled:active}}))}motion.addEventListener('click',()=>{preference=document.documentElement.dataset.wxMotion==='on'?'off':'on';put('motion',preference);showMotion()});if(sys.addEventListener)sys.addEventListener('change',showMotion);showMotion();
})();
