(()=>{
'use strict';const dialog=document.querySelector('#wx-cover-dialog'),pane=document.querySelector('#wx-cover-pane'),currentLayer=document.querySelector('#wx-cover-current'),image=document.querySelector('#wx-cover-image'),fallback=document.querySelector('#wx-cover-fallback'),close=document.querySelector('#wx-cover-close'),prev=document.querySelector('#wx-cover-prev'),next=document.querySelector('#wx-cover-next'),tiles=[...document.querySelectorAll('.wx-grid .wx-cover-open')];if(!dialog||!pane||!currentLayer||!image||!fallback||!close||!prev||!next)return;
let sourceButton=null,sourceRect=null,closing=false,closeTimer=null,visibleTiles=[],galleryIndex=0,pageTimer=null,outgoing=null,queuedDirection=0,fadingSources=[];const reduced=()=>document.documentElement.dataset.wxMotion==='off'||window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function artRect(button){return (button?.querySelector('.art')||button)?.getBoundingClientRect()}
let coverZoom=1;
function fitCover(){
 if(!dialog.open)return;
 // A dialog can be in the browser's top layer or the fixed-position fallback.
 // Determine its actual effective scale, rather than assuming the body zoom.
 const before=dialog.getBoundingClientRect(), localW=dialog.offsetWidth;
 const measured=localW>0?before.width/localW:1;
 coverZoom=Number.isFinite(measured)&&measured>0?measured:1;
 const vw=window.innerWidth||document.documentElement.clientWidth,vh=window.innerHeight||document.documentElement.clientHeight;
 const mobile=window.matchMedia('(max-width:570px)').matches,padding=mobile?10:20;
 const side=Math.max(1,Math.min(vw*(mobile?.96:.92),vh*(mobile?.82:.88),vw-2*padding,vh-2*(padding+40)));
 dialog.style.width=(vw/coverZoom)+'px';
 dialog.style.height=(vh/coverZoom)+'px';
 dialog.style.padding=(padding/coverZoom)+'px';
 pane.style.width=(side/coverZoom)+'px';
 pane.style.maxWidth='100%';
 pane.style.maxHeight=(side/coverZoom)+'px';
}
function coverTransform(rect){
 if(!rect||rect.width<=0||rect.height<=0)return 'scale(.96)';
 const frame=dialog.getBoundingClientRect(),w=Math.max(1,pane.offsetWidth),h=Math.max(1,pane.offsetHeight);
 const z=coverZoom,dx=(rect.left+rect.width/2-(frame.left+frame.width/2))/z,dy=(rect.top+rect.height/2-(frame.top+frame.height/2))/z;
 return `translate(${dx}px,${dy}px) scale(${rect.width/(w*z)},${rect.height/(h*z)})`
}
window.addEventListener('resize',fitCover);
function setCover(button){const card=button.closest('.release'),title=card.querySelector('h3').textContent.trim(),art=button.querySelector('.art img');const creditLink=document.querySelector('#wx-cover-credit-link');creditLink.textContent=card.dataset.coverArtist||'синабон';creditLink.href=card.dataset.coverLink||'https://t.me/sawouukkcinn';fallback.textContent=title;pane.style.backgroundColor=card.style.getPropertyValue('--sleeve')||'#243b49';currentLayer.style.backgroundColor=pane.style.backgroundColor;image.alt='Обложка «'+title+'»';dialog.setAttribute('aria-label','Обложка «'+title+'»');image.hidden=true;image.removeAttribute('src');if(art){const url=art.currentSrc||art.getAttribute('src');if(url){image.src=url;image.hidden=false}}}
function openCover(button){if(dialog.open||closing)return;sourceButton=button;sourceRect=artRect(button);visibleTiles=tiles.filter(b=>!b.closest('.release').hidden);galleryIndex=Math.max(0,visibleTiles.indexOf(button));prev.hidden=next.hidden=visibleTiles.length<2;setCover(button);pane.classList.remove('wx-cover-page-in');
 if(typeof dialog.showModal==='function')dialog.showModal();else{dialog.setAttribute('open','');dialog.classList.add('is-fallback')}
 fitCover();
 const animated=!reduced();pane.style.transition='none';pane.style.transform=animated?coverTransform(sourceRect):'none';button.classList.add('wx-cover-source-hidden');void pane.offsetWidth;pane.style.removeProperty('transition');dialog.classList.add('is-open');pane.style.transform='none';close.focus({preventScroll:true});}
function finish(){clearGallerySlide();queuedDirection=0;clearTimeout(closeTimer);closeTimer=null;if(typeof dialog.close==='function'&&dialog.open)dialog.close();else dialog.removeAttribute('open');dialog.classList.remove('is-fallback','is-open');for(const prop of ['width','height','padding'])dialog.style.removeProperty(prop);for(const prop of ['width','max-width','max-height'])pane.style.removeProperty(prop);pane.style.removeProperty('transform');pane.style.removeProperty('transition');image.hidden=true;image.removeAttribute('src');closing=false;if(sourceButton){sourceButton.classList.remove('wx-cover-source-hidden');sourceButton.focus({preventScroll:true});sourceButton=null}sourceRect=null;visibleTiles=[];pane.classList.remove('wx-cover-page-in')}
function clearGallerySlide(){clearTimeout(pageTimer);pageTimer=null;outgoing?.remove();outgoing=null;pane.classList.remove('wx-cover-page-in');for(const b of fadingSources)b.classList.remove('wx-cover-source-fading');fadingSources=[]}
function dismiss(){if(!dialog.open||closing)return;closing=true;queuedDirection=0;clearGallerySlide();if(reduced()){finish();return}let current=artRect(sourceButton);const frame=dialog.getBoundingClientRect();if(current&&(current.top<frame.top||current.bottom>frame.top+frame.height||current.left<frame.left||current.right>frame.left+frame.width)){sourceButton?.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});current=artRect(sourceButton)}dialog.classList.remove('is-open');pane.style.transform=coverTransform(current&&current.width>0?current:sourceRect);closeTimer=setTimeout(finish,355)}
function stepCover(direction){if(!dialog.open||closing||visibleTiles.length<2)return;if(pageTimer!==null){queuedDirection=direction;return}const animate=!reduced();if(animate){outgoing=currentLayer.cloneNode(true);outgoing.removeAttribute('id');for(const child of outgoing.querySelectorAll('[id]'))child.removeAttribute('id');outgoing.className='wx-cover-outgoing';outgoing.setAttribute('aria-hidden','true');pane.append(outgoing)}
 const oldSource=sourceButton;galleryIndex=(galleryIndex+direction+visibleTiles.length)%visibleTiles.length;const newSource=visibleTiles[galleryIndex];if(animate){fadingSources=[oldSource,newSource].filter(Boolean);for(const b of fadingSources){b.classList.add('wx-cover-source-fading');void b.offsetWidth}}oldSource?.classList.remove('wx-cover-source-hidden');sourceButton=newSource;sourceRect=artRect(sourceButton);sourceButton.classList.add('wx-cover-source-hidden');setCover(sourceButton);if(animate){pane.style.setProperty('--wx-cover-slide',direction>0?'34%':'-34%');void pane.offsetWidth;pane.classList.add('wx-cover-page-in');pageTimer=setTimeout(()=>{clearGallerySlide();const queued=queuedDirection;queuedDirection=0;if(queued)stepCover(queued)},720)}}
// Touch navigation uses the same gallery transition as the arrow buttons.
let coverSwipe=null,coverSwipeSuppressUntil=0;
function coverSwipeDirection(dx,dy,width){
 const threshold=Math.max(32,Math.min(68,width*.09));
 return Math.abs(dx)>=threshold&&Math.abs(dx)>Math.abs(dy)*1.25?(dx<0?1:-1):0;
}
dialog.addEventListener('pointerdown',e=>{
 if(e.pointerType!=='touch'||!dialog.open||closing)return;
 if(e.isPrimary===false){coverSwipe=null;return}
 coverSwipe=null;
 if(e.target.closest?.('button'))return;
 coverSwipe={id:e.pointerId,x:e.clientX,y:e.clientY};
});
dialog.addEventListener('pointerup',e=>{
 if(!coverSwipe||e.pointerId!==coverSwipe.id)return;
 const start=coverSwipe;coverSwipe=null;
 const dx=e.clientX-start.x,dy=e.clientY-start.y;
 if(Math.hypot(dx,dy)>10)coverSwipeSuppressUntil=performance.now()+450;
 const direction=coverSwipeDirection(dx,dy,pane.getBoundingClientRect().width);
 if(direction){e.preventDefault();stepCover(direction)}
});
dialog.addEventListener('pointercancel',e=>{if(coverSwipe?.id===e.pointerId)coverSwipe=null});
dialog.addEventListener('close',()=>{coverSwipe=null;coverSwipeSuppressUntil=0});
dialog.addEventListener('click',e=>{
 // Swiping on the backdrop must never close the viewer as a synthetic tap.
 if(e.target===dialog&&performance.now()<coverSwipeSuppressUntil){e.preventDefault();e.stopImmediatePropagation()}
},true);
image.addEventListener('error',()=>{image.hidden=true});tiles.forEach(b=>b.addEventListener('click',()=>openCover(b)));close.addEventListener('click',dismiss);prev.addEventListener('click',()=>stepCover(-1));next.addEventListener('click',()=>stepCover(1));dialog.addEventListener('click',e=>{if(e.target===dialog)dismiss()});dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss()});dialog.addEventListener('wheel',e=>e.preventDefault(),{passive:false});dialog.addEventListener('touchmove',e=>e.preventDefault(),{passive:false});dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();dismiss()}else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();stepCover(e.key==='ArrowLeft'?-1:1)}else if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))e.preventDefault()});

})();
