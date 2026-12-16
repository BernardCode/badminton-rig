const $ = id => document.getElementById(id);
const stage = $('stage'), picture = $('picture'), target = $('target'), canvas = $('preview');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const defaults = sample => ({ x: .5, y: sample ? .38 : .45, size: 39, strength: 55, length: 1.6, angle: 0, preset: 'nod', scope: 'spot' });
const note = '30 fps · Images stay on this device.';
let settings = defaults(true), photo, photoName = '', sampleActive = true, loadId = 0;
let paused = reduceMotion.matches, showOriginal = false, guide = true, phase = 0, lastTime = 0, dirty = true;
let exportURL, exporting = false, activePointer = null;
const clamp = (v,min,max) => Math.min(max, Math.max(min,v));
const tau = Math.PI*2;

function makeRenderer(out, image, maxSize) {
  const factor = Math.min(1, maxSize / Math.max(image.naturalWidth,image.naturalHeight));
  const w = out.width = Math.max(1,Math.round(image.naturalWidth*factor));
  const h = out.height = Math.max(1,Math.round(image.naturalHeight*factor));
  const ctx = out.getContext('2d',{alpha:false});
  ctx.imageSmoothingQuality = 'high';
  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = w; sourceCanvas.height = h;
  const src = sourceCanvas.getContext('2d',{alpha:false,willReadFrequently:true});
  src.fillStyle = '#201d2e'; src.fillRect(0,0,w,h); src.drawImage(image,0,0,w,h);
  const pixels = src.getImageData(0,0,w,h).data, frame = ctx.createImageData(w,h);
  let key = '', weights, box;

  function prepare(o) {
    const cx = o.x*(w-1), cy = o.y*(h-1), rad = Math.max(2,Math.min(w,h)*o.size/100);
    const k = [cx,cy,rad].join(' ');
    if (key === k) return box;
    key = k;
    const left = Math.max(0,Math.floor(cx-rad)), top = Math.max(0,Math.floor(cy-rad));
    const right = Math.min(w-1,Math.ceil(cx+rad)), bottom = Math.min(h-1,Math.ceil(cy+rad));
    weights = new Float32Array((right-left+1)*(bottom-top+1));
    let i=0;
    for(let y=top;y<=bottom;y++) for(let x=left;x<=right;x++){
      const t = clamp((1-Math.hypot(x-cx,y-cy)/rad)/.56,0,1);
      weights[i++] = t*t*(3-2*t);
    }
    return box = {left,top,right,bottom,cx,cy,rad};
  }

  function pose(o,t) {
    const a = t*tau, strength = o.strength/100, orientation = o.angle * Math.PI/180;
    const unit = o.scope==='all' ? Math.min(w,h)*.39 : Math.min(w,h)*o.size/100;
    let turn=0, side=0, rise=0, squash=0;
    if(o.preset==='nod'){
      turn = .105*Math.sin(a)*strength;
      rise = .065*Math.sin(a-.6)*unit*strength;
    } else if(o.preset==='sway'){
      turn = .12*Math.sin(a-.35)*strength;
      side = .14*Math.sin(a)*unit*strength;
    } else {
      rise = -.16*(1-Math.cos(a))*.5*unit*strength;
      squash = .068*Math.sin(a-.7)*strength;
    }
    const c = Math.cos(orientation), s = Math.sin(orientation);
    return {turn,dx:side*c-rise*s,dy:side*s+rise*c,squash,c,s};
  }

  function draw(o,t,still=false) {
    if(still||!o.strength){ctx.drawImage(sourceCanvas,0,0);return;}
    const {turn,dx,dy,squash,c,s}=pose(o,t);
    if(o.scope==='all'){
      const ratio = Math.max(w/h,h/w);
      const cover = 1 + Math.abs(turn)*ratio + Math.abs(squash)*1.5 + Math.max(Math.abs(dx)*2/w,Math.abs(dy)*2/h)*1.5;
      ctx.save();ctx.translate(w/2+dx,h/2+dy);ctx.scale(cover,cover);
      ctx.rotate(turn);ctx.rotate(o.angle*Math.PI/180);ctx.scale(1,1-squash);ctx.rotate(-o.angle*Math.PI/180);
      ctx.drawImage(sourceCanvas,-w/2,-h/2);ctx.restore();return;
    }
    const {left,top,right,bottom,cx,cy}=prepare(o);
    const ct=Math.cos(turn), st=Math.sin(turn);
    const dst=frame.data; dst.set(pixels);
    let i=0;
    for(let y=top;y<=bottom;y++) for(let x=left;x<=right;x++){
      const weight=weights[i++]; if(weight<=0)continue;
      const px=x-cx-dx, py=y-cy-dy;
      const rx=ct*px+st*py, ry=-st*px+ct*py;
      const vertical=(-rx*s+ry*c)*squash;
      const sx=clamp(x+(cx+rx-vertical*s-x)*weight,0,w-1);
      const sy=clamp(y+(cy+ry+vertical*c-y)*weight,0,h-1);
      const ix=sx|0, iy=sy|0, fx=sx-ix, fy=sy-iy;
      const a=(iy*w+ix)*4, b=a+(ix<w-1?4:0);
      const c0=a+(iy<h-1?w*4:0), d=c0+(ix<w-1?4:0);
      const at=(y*w+x)*4;
      for(let k=0;k<3;k++)dst[at+k]=(pixels[a+k]*(1-fx)+pixels[b+k]*fx)*(1-fy)+(pixels[c0+k]*(1-fx)+pixels[d+k]*fx)*fy;
    }
    ctx.putImageData(frame,0,0);
  }
  return {draw,w,h};
}

let renderer;
function observeSize(){
  if(!renderer)return;
  const css = getComputedStyle(stage);
  const maxW=stage.clientWidth-2*parseFloat(css.paddingLeft),maxH=stage.clientHeight-2*parseFloat(css.paddingTop);
  const scale=Math.max(0,Math.min(maxW/renderer.w,maxH/renderer.h,1.5));
  picture.style.width=renderer.w*scale+'px'; picture.style.height=renderer.h*scale+'px';
  moveGuide();
}
new ResizeObserver(observeSize).observe(stage);

function moveGuide(){
  if(!renderer)return;
  const diameter=Math.min(picture.clientWidth,picture.clientHeight)*settings.size/50;
  target.style.left=settings.x*100+'%';target.style.top=settings.y*100+'%';
  target.style.width=target.style.height=diameter+'px';
  target.style.setProperty('--angle',settings.angle+'deg');
  target.hidden=!guide||showOriginal||settings.scope!=='spot';
}
function message(value){$('export-status').textContent=value;}
function sync(){
  for(const id of ['strength','length','size','angle']){
    $(id).value=settings[id];
    $(id+'-value').textContent=id==='angle'?settings[id]+'°':id==='length'?settings[id].toFixed(1)+' s':settings[id]+'%';
  }
  for(const btn of $('presets').querySelectorAll('button'))btn.setAttribute('aria-pressed',btn.dataset.preset===settings.preset);
  for(const btn of $('scope').querySelectorAll('button'))btn.setAttribute('aria-pressed',btn.dataset.scope===settings.scope);
  $('target-help').textContent = settings.scope==='spot' ? 'Click or drag anywhere on the image to place the target.' : 'Move the entire frame. Direction rotates the path of the motion.';
  $('size-field').hidden=settings.scope!=='spot';
  $('play').setAttribute('aria-pressed',paused);
  $('play').textContent=paused?'▶ Play':'Ⅱ Pause';
  $('guides').setAttribute('aria-pressed',guide);
  $('guides').textContent=guide?'Hide guide':'Show guide';
  $('original').setAttribute('aria-pressed',showOriginal);
  $('original').textContent=showOriginal?'Show motion':'Show original';
  moveGuide();dirty=true;
}

async function loadPhoto(source,name,isSample=false){
  const id=++loadId;
  let url=typeof source==='string'?source:URL.createObjectURL(source);
  try{
    const im=new Image();im.src=url;await im.decode();
    if(id!==loadId)return;
    if(!im.naturalWidth||!im.naturalHeight)throw Error('Empty image');
    const next=makeRenderer(canvas,im,760);
    photo=im;photoName=name;renderer=next;sampleActive=isSample;
    settings=defaults(isSample);showOriginal=false;guide=true;phase=0;
    $('filename').textContent=name;
    $('dimensions').textContent=im.naturalWidth+' × '+im.naturalHeight;
    $('download').disabled=exporting;
    if(!exporting)message(note);
    observeSize();sync();
  }catch(error){if(id===loadId)message('Could not open that image. Try a JPEG, PNG, WebP, or GIF.');}
  finally{if(typeof source!=='string')URL.revokeObjectURL(url);}
}
const useSample=()=>loadPhoto('./sample.svg','Sample portrait',true);

function tick(now){
  const dt=Math.min(.05,(now-lastTime)/1000);
  lastTime=now;
  if(!paused&&activePointer===null&&!showOriginal&&dt>=0)phase=(phase+dt/settings.length)%1;
  if(renderer&&(dirty||(!paused&&activePointer===null&&!showOriginal))){
    renderer.draw(settings,phase,showOriginal||activePointer!==null);
    dirty=false;
  }
  requestAnimationFrame(tick);
}
reduceMotion.addEventListener('change',e=>{if(e.matches){paused=true;phase=0;sync();}});
function setFromPointer(e){
  const r=picture.getBoundingClientRect();
  settings.x=clamp((e.clientX-r.left)/r.width,0,1);
  settings.y=clamp((e.clientY-r.top)/r.height,0,1);
  moveGuide();dirty=true;
}
picture.addEventListener('pointerdown',e=>{
  if(!renderer||settings.scope!=='spot'||showOriginal||!guide||e.button!==0||activePointer!==null)return;
  e.preventDefault();activePointer=e.pointerId;picture.setPointerCapture(e.pointerId);setFromPointer(e);
});
picture.addEventListener('pointermove',e=>{if(e.pointerId===activePointer)setFromPointer(e);});
function endPointer(e){if(e.pointerId===activePointer){activePointer=null;dirty=true;}}
for(const type of ['pointerup','pointercancel','lostpointercapture'])picture.addEventListener(type,endPointer);
target.addEventListener('keydown',e=>{
  const d={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
  if(!d)return;
  e.preventDefault();const step=e.shiftKey ? .04 : .01;
  settings.x=clamp(settings.x+d[0]*step,0,1);
  settings.y=clamp(settings.y+d[1]*step,0,1);moveGuide();dirty=true;
});
for(const id of ['strength','length','angle','size'])$(id).addEventListener('input',()=>{settings[id]=Number($(id).value);sync();});
$('presets').addEventListener('click',e=>{if(e.target.dataset.preset){settings.preset=e.target.dataset.preset;sync();}});
$('scope').addEventListener('click',e=>{if(e.target.dataset.scope){settings.scope=e.target.dataset.scope;sync();}});
$('reset').addEventListener('click',()=>{settings=defaults(sampleActive);phase=0;showOriginal=false;guide=true;sync();});
$('original').addEventListener('click',()=>{showOriginal=!showOriginal;sync();});
$('play').addEventListener('click',()=>{paused=!paused;if(!paused)showOriginal=false;sync();});
$('guides').addEventListener('click',()=>{guide=!guide;sync();});
$('photo').addEventListener('change',e=>{const f=e.target.files[0];if(f)loadPhoto(f,f.name);e.target.value='';});
document.querySelector('[for=photo]').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('photo').click();}});
$('sample').addEventListener('click',useSample);
for(const id of ['dragenter','dragover'])stage.addEventListener(id,e=>{e.preventDefault();stage.classList.add('dragging');});
stage.addEventListener('dragleave',e=>{if(!stage.contains(e.relatedTarget))stage.classList.remove('dragging');});
stage.addEventListener('drop',e=>{e.preventDefault();stage.classList.remove('dragging');const f=e.dataTransfer.files[0];if(f)loadPhoto(f,f.name);});

const yieldToUI=()=>new Promise(resolve=>setTimeout(resolve,0));
$('download').addEventListener('click',async()=>{
  if(!photo||exporting)return;
  const options={...settings}, image=photo, name=photoName;
  const fps=30, count=Math.round(options.length*fps), duration=options.length*1000;
  const button=$('download');button.disabled=true;exporting=true;
  message('Rendering GIF…');
  try{
    const { GIFEncoder,quantize,applyPalette }=await import('../gifenc-1.0.3.js');
    const out=document.createElement('canvas');
    const gifRenderer=makeRenderer(out,image,600);
    const {w,h}=gifRenderer, ctx=out.getContext('2d');
    const gif=GIFEncoder();let palette;
    for(let frame=0;frame<count;frame++){
      if(frame%4===0){message('Rendering GIF… '+Math.round(frame/count*100)+'%');await yieldToUI();}
      gifRenderer.draw(options,frame/count);
      const bytes=ctx.getImageData(0,0,w,h).data;
      if(!palette)palette=quantize(bytes,256);
      const delay=10*(Math.round((frame+1)*duration/count/10)-Math.round(frame*duration/count/10));
      gif.writeFrame(applyPalette(bytes,palette),w,h,frame?{delay}:{delay,palette,repeat:0});
    }
    gif.finish();
    if(exportURL)URL.revokeObjectURL(exportURL);
    exportURL=URL.createObjectURL(new Blob([gif.bytes()],{type:'image/gif'}));
    const link=document.createElement('a');
    link.href=exportURL;link.download=(name.replace(/\.[^.]+$/,'').replace(/[^\p{L}\p{N}-]+/gu,'-').slice(0,80)||'Heabop')+'-heabop.gif';
    link.textContent='Save again';$('export-status').replaceChildren('GIF ready. ',link);link.click();
  }catch(e){message('Could not make the GIF. Try a smaller photo.');console.error(e);}
  finally{exporting=false;button.disabled=!photo;}
});

sync();useSample();requestAnimationFrame(tick);
