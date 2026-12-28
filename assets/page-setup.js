window.wxPageScale=()=>parseFloat(getComputedStyle(document.body).zoom)||1;
document.addEventListener('error', event => {
  const image = event.target;
  if (image instanceof HTMLImageElement && image.hasAttribute('data-remove-on-error')) image.remove();
}, true);
