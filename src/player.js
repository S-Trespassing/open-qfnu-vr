'use strict';
(() => {
const $ = id=>document.getElementById(id);
const {scenes,categories}=window.TOUR;
const {Cube,camera}=window.Panorama;
const byId=new Map(scenes.map(s=>[s.id,s]));
const stage=$('stage'), strip=$('strip');
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const storage={
 get(key,def){try{return JSON.parse(localStorage.getItem('qfnu.'+key))??def}catch{return def}},
 set(key,value){try{localStorage.setItem('qfnu.'+key,JSON.stringify(value))}catch{}}
};
const seen=new Set(storage.get('visited',[]));
let playing=!matchMedia('(prefers-reduced-motion: reduce)').matches;
let active=null, cube=null, pending=null, cameraState, projection, pins=[];
let selectedGroup=categories[0],selectedCategory,hiddenUI=false;
let toastTimer, lastInput=0, traveled=0, frameTime=0, frame=0;
let vx=0,vy=0,fovGoal=95;
const pointers=new Map();
function message(text){
  clearTimeout(toastTimer);
  $('toast').textContent=text;$('toast').classList.add('show');
  toastTimer=setTimeout(()=>$('toast').classList.remove('show'),1800);
}
function panel(name,info,value='',label='复制',picture=false){
  $('inscription').hidden=!picture;
  $('article').hidden=!picture;
  $('article').replaceChildren();
  $('panelName').textContent=name;
  $('panelInfo').textContent=info;
  $('panelValue').value=value;
  $('panelValue').hidden=$('copy').hidden=!value;
  $('copy').textContent=label;
  $('panel').showModal();
  $('panel').scrollTop=0;
}
$('dismiss').onclick=()=>$('panel').close();
$('panel').onclick=e=>{
  const bounds=$('panel').getBoundingClientRect();
  if(e.target===$('panel')&&(e.clientX<bounds.left||e.clientX>bounds.right||e.clientY<bounds.top||e.clientY>bounds.bottom))$('panel').close();
};
$('copy').onclick=async()=>{
  const input=$('panelValue');input.select();
  try{
    if(navigator.clipboard)await navigator.clipboard.writeText(input.value);
    else if(!document.execCommand('copy'))throw Error();
    $('copy').textContent='已复制';
  }catch{$('copy').textContent='请手动复制已选内容'}
};
$('share').onclick=()=>{
  if(!active)return;
  const local=location.protocol==='file:';
  const link=local?'index.html#'+active.id:location.href.split('#')[0]+'#'+active.id;
  panel(active.name,local?'在同一份离线校园目录下，用此相对地址打开当前场景。':'复制当前场景地址。',link,'复制地址');
};
function setLike(on){
  $('like').setAttribute('aria-pressed',on);
  $('like').querySelector('span').textContent=on?'已赞':'点赞';
}
setLike(!!storage.get('liked',false));
$('like').onclick=()=>{
  const on=$('like').getAttribute('aria-pressed')!=='true';
  setLike(on);storage.set('liked',on);
};
$('fullscreen').onclick=async()=>{
  const root=document.documentElement;
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else if(root.requestFullscreen)await root.requestFullscreen();
    else if(root.webkitRequestFullscreen)root.webkitRequestFullscreen();
    else switchUI();
  }catch{message('当前浏览器不支持全屏，可轻触画面隐藏控件')}
};
document.addEventListener('fullscreenchange',()=>{
  const label=document.fullscreenElement?'退出全屏':'全屏';
  $('fullscreen').title=label;$('fullscreen').setAttribute('aria-label',label);
  $('fullscreen').querySelector('path').setAttribute('d',document.fullscreenElement?'M19 10h-5V5M14 10l6-6M5 14h5v5M10 14l-6 6':'M14 5h5v5M19 5l-6 6M10 19H5v-5M5 19l6-6');
});
function switchUI(){
  hiddenUI=!hiddenUI;
  document.body.classList.toggle('minimal',hiddenUI);
  $('ui').inert=hiddenUI;
  if(projection)drawPins();
}
function showMenu(on){
  $('menu').classList.toggle('folded',!on);
  $('menu').inert=!on;
  $('choose').setAttribute('aria-expanded',on);
  if(on)alignStrip();
  if(projection)drawPins();
}
$('choose').onclick=()=>showMenu($('menu').classList.contains('folded'));
function tabs(node,items,id,select){
  node.replaceChildren();
  for(const item of items){
    const button=document.createElement('button');
    button.textContent=item.name;
    button.classList.toggle('active',item.id===id);
    button.setAttribute('aria-pressed',item.id===id);
    button.onclick=()=>select(item.id);
    node.append(button);
  }
}
function categoryFor(id){
  return categories.find(g=>g.id===id||g.children?.some(k=>k.id===id));
}
function selectSection(groupId){
  const group=categories.find(g=>g.id===groupId);
  const selected=group===categoryFor(active.category)?active.category:group.children?.[0]?.id||group.id;
  selectCategory(selected);
}
function selectCategory(id){
  selectedCategory=id;selectedGroup=categoryFor(id);
  tabs($('sections'),categories,selectedGroup.id,selectSection);
  $('groups').hidden=!selectedGroup.children;
  tabs($('groups'),selectedGroup.children||[],id,selectCategory);
  strip.replaceChildren();
  for(const s of scenes.filter(s=>s.category===id)){
    const b=document.createElement('button'),img=new Image(),txt=document.createElement('span');
    b.className='thumb';
    b.classList.toggle('current',s===active);
    b.classList.toggle('seen',seen.has(s.id)&&s!==active);
    b.setAttribute('aria-current',s===active?'true':'false');
    b.dataset.id=s.id;b.title=s.name;
    img.alt='';img.draggable=false;
    img.onerror=()=>{img.onerror=null;img.src='assets/thumbs/'+s.id+'.jpg'};
    img.src='assets/previews/'+s.thumbnail;
    txt.textContent=s.name;
    b.append(img,txt);
    b.onclick=()=>{if(s!==active)go(s.id)};
    strip.append(b);
  }
  strip.scrollLeft=0;
  alignStrip();
}
function arrows(){
  $('before').hidden=strip.scrollLeft<2;
  $('after').hidden=strip.scrollLeft>=strip.scrollWidth-strip.clientWidth-2;
}
function alignStrip(){
  const cur=strip.querySelector('.current');
  if(cur)strip.scrollLeft=cur.offsetLeft-(strip.clientWidth-cur.offsetWidth)/2;
  arrows();
}
strip.addEventListener('scroll',arrows,{passive:true});
for(const [el,direction] of [[$('before'),-1],[$('after'),1]])el.onclick=()=>{
  strip.scrollBy({left:direction*strip.clientWidth*.72,behavior:'smooth'});
};
strip.addEventListener('wheel',e=>{
  strip.scrollLeft+=e.deltaY||e.deltaX;e.preventDefault();
},{passive:false});
let stripDrag=null,cancelThumb=false;
strip.onpointerdown=e=>{
  if(e.button!==0)return;
  stripDrag={x:e.clientX,start:strip.scrollLeft};cancelThumb=false;
};
strip.onpointermove=e=>{
  if(!stripDrag||!e.buttons)return;
  const dx=e.clientX-stripDrag.x;
  if(!cancelThumb&&Math.abs(dx)>5){
    strip.setPointerCapture(e.pointerId);cancelThumb=true;strip.classList.add('drag');
  }
  if(cancelThumb)strip.scrollLeft=stripDrag.start-dx;
};
window.addEventListener('pointerup',()=>{stripDrag=null;strip.classList.remove('drag')});
window.addEventListener('pointercancel',()=>{stripDrag=null;strip.classList.remove('drag')});
strip.addEventListener('click',e=>{if(cancelThumb&&e.detail){e.preventDefault();e.stopImmediatePropagation()}cancelThumb=false},true);

// The 24-frame PNGs contain a vertical strip of 86 px square frames.
function addIcon(target,h){
  const slot=document.createElement('span');
  const img=new Image();
  img.alt='';img.draggable=false;
  img.src='assets/icons/'+h.design+'.png';
  slot.className='sprite';
  slot.append(img);target.append(slot);
}

const cinema=$('cinema'),movie=$('movie');
let sign=null;
const signAngles=TOUR.film.corners.map(([x,y,z])=>[
  Math.atan2(x,-z)*180/Math.PI,
  Math.atan2(-y,Math.hypot(x,z))*180/Math.PI
]);
// Some compositors paint a transformed video without exposing its DOM hit area.
function hitSign(x,y){
  if(!sign)return;
  const corners=signAngles.map(pair=>projection.project(...pair));
  if(corners.every(Boolean)&&corners.every(([a,b],i)=>{
    const [c,d]=corners[(i+1)%4];
    return (c-a)*(y-b)>=(d-b)*(x-a);
  }))return sign.parentElement.hotspot;
}
function mountFilm(){
  if(sign){
    sign.pause();
    sign.parentElement?.remove();
    sign.removeAttribute('src');sign.load();
    sign=null;
  }
  const {film}=TOUR;
  if(active.id!==film.id)return;
  const hotspot=active.hotspots.find(h=>h.design==='type4');
  const button=document.createElement('button');
  button.className='billboard';
  button.setAttribute('aria-label','播放'+hotspot.title);
  button.hotspot=hotspot;
  button.onclick=e=>{if(!e.detail)openFilm()};
  const [a,b,,d]=film.corners;
  const edge=(point,length)=>point.map((v,i)=>(v-a[i])/length);
  // The panel lives in the same 3D space as the cube, so its perspective follows the viewer.
  const transform=[...edge(b,960),0,...edge(d,480),0,0,0,1,0,...a,1];
  button.style.transform='matrix3d('+transform.join(',')+')';
  sign=document.createElement('video');
  sign.muted=true;sign.loop=true;sign.playsInline=true;
  sign.poster=film.poster;sign.src=film.src;
  button.append(sign);
  cube.el.querySelector('.pivot').append(button);
  sign.play().catch(()=>{}); // The local poster remains if muted autoplay is disabled.
}
function openFilm(){
  if(!sign||cinema.open)return;
  sign.pause();
  movie.src=TOUR.film.src;
  cinema.showModal();
  movie.play().catch(()=>{});
}
$('closeFilm').onclick=()=>cinema.close();
cinema.addEventListener('click',e=>{if(e.target===cinema)cinema.close()});
cinema.addEventListener('close',()=>{
  movie.pause();movie.removeAttribute('src');movie.load();
  if(sign)sign.play().catch(()=>{});
  lastInput=performance.now();wake();
});
function activate(h){
  if(h.design==='type4')return openFilm();
  if(h.kind==='scene')return go(h.targetMaterialId);
  if(h.kind==='navigation'){
    panel(h.title.split('\n')[0],'离线导航点 · 原作经纬度',h.location.lng+', '+h.location.lat,'复制坐标');
  }else if(h.kind==='article'){
    const [title,...text]=TOUR.articles[h.articles[0]];
    panel(h.title+' · 孔子广场',title,'','',true);
    for(const line of text){
      const p=document.createElement('p');
      p.textContent=line;$('article').append(p);
    }
  }
}
function buildPins(){
  $('marks').replaceChildren();
  pins=active.hotspots.map(h=>{
    const el=document.createElement('div'),caption=document.createElement('span');
    const line=h.design==='type1',clickable=h.kind!=='label'||h.design==='type4';
    el.className='pin';
    if(line)el.classList.add('line');
    if(h.lineType===1)el.classList.add('below');
    if(h.border)el.classList.add('outlined');
    if(h.style)el.classList.add('special');
    if(h.frame>1)el.classList.add('motion');
    if(clickable)el.classList.add('action');
    el.style.setProperty('--size',Math.round((h.scaleX||.5)*86)+'px');
    caption.className='caption';caption.textContent=h.title;
    el.append(caption);
    if(!line&&h.design!=='type4'){
      const target=document.createElement(clickable?'button':'span');
      target.className='target';addIcon(target,h);
      target.setAttribute('aria-label',h.title);
      if(clickable)target.onclick=e=>{if(!e.detail)activate(h)};
      el.append(target);
    }
    if(clickable)el.hotspot=h;
    $('marks').append(el);
    return {el,h,caption,line,clickable};
  }).sort((a,b)=>Number(b.clickable)-Number(a.clickable));
  for(const item of pins){
    item.width=item.caption.offsetWidth;item.height=item.caption.offsetHeight;
  }
}
function drawPins(){
  const {width:w,height:h}=projection,boxes=[];
  const menuTop=!hiddenUI&&!$('menu').classList.contains('folded')?$('menu').offsetTop:h;
  for(const item of pins){
    const {el,h:point,line,width,height,clickable}=item;
    const coords=projection.project(point.yaw,point.design==='type4'?point.pitch+7.6:point.pitch);
    if(!coords||coords[0]<1||coords[0]>w-1||coords[1]<-15||coords[1]>menuTop+10){
      el.hidden=true;continue;
    }
    let [x,y]=coords;
    el.hidden=false;
    const below=point.lineType===1;
    const labelX=clamp(x,width/2+4,w-width/2-4);
    const shift=Math.round(labelX-x);
    if(item.shift!==shift){item.shift=shift;el.style.setProperty('--shift',shift+'px')}
    let lift=point.design==='type4'?10:point.length||30;
    // Stagger dense text callouts while leaving the anchor exactly at the stored angles.
    let center;
    const overlap=()=>boxes.some(b=>Math.abs(labelX-b.x)<(b.w+width)/2+3&&Math.abs(center-b.y)<(b.h+height)/2+3);
    for(let n=0;n<=4;n++){
      center=y+(below?1:-1)*(lift+height/2);
      if(!overlap()||n===4)break;
      lift+=height+4;
    }
    if(!clickable&&(overlap()||center+height/2>menuTop||center-height/2<0)){el.hidden=true;continue}
    boxes.push({x:labelX,y:center,w:width,h:height});
    if(clickable)boxes.push({x,y,w:35,h:35});
    if(item.lift!==lift){el.style.setProperty('--lift',lift+'px');item.lift=lift}
    el.style.transform='translate3d('+x.toFixed(2)+'px,'+y.toFixed(2)+'px,0)';
  }
}
function render(){
  if(!cube)return;
  projection=camera(stage.clientWidth,stage.clientHeight,cameraState);
  cube.draw(projection);
  drawPins();
  $('compass').style.transform='rotate('+(active.north-cameraState.yaw)+'deg)';
}
function autoButton(){
  const label=playing?'暂停自动旋转':'播放自动旋转';
  $('pause').classList.toggle('paused',!playing);
  $('pause').setAttribute('aria-label',label);$('pause').title=label;
}
function setPlaying(value){
  playing=value;autoButton();lastInput=0;
  if(playing)wake();
}
$('pause').onclick=()=>setPlaying(!playing);
function wake(){
  if(!frame){frameTime=performance.now();frame=requestAnimationFrame(tick)}
}
function tick(t){
  frame=0;
  if(!cube||document.hidden)return;
  const dt=clamp(t-frameTime,0,60);frameTime=t;
  let changed=false;
  if(!pointers.size&&!pending&&!$('panel').open&&!cinema.open){
    if(Math.abs(vx)+Math.abs(vy)>.0006){
      cameraState.yaw+=vx*dt;cameraState.pitch=clamp(cameraState.pitch+vy*dt,-90,90);
      const drag=Math.pow(.82,dt/16.67);vx*=drag;vy*=drag;changed=true;
    }else if(playing&&t-lastInput>2300){
      const d=360*dt/((active.auto.duration||TOUR.auto.duration)*1000);
      cameraState.yaw+=d;traveled+=d;changed=true;
      if(traveled>=360){
        traveled=0;
        if(active.next)go(active.next);
        else if(active.auto.endOperation===2)setPlaying(false);
        else if(TOUR.auto.autoEnterNext)go(scenes[(scenes.indexOf(active)+1)%scenes.length].id);
      }
    }
    if(Math.abs(fovGoal-cameraState.fov)>.01){
      cameraState.fov+=(fovGoal-cameraState.fov)*(1-Math.exp(-dt/85));changed=true;
    }
  }
  if(changed)render();
  if((playing||changed)&&!cinema.open&&!$('panel').open)frame=requestAnimationFrame(tick);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)wake()});
$('panel').addEventListener('close',wake);

function fromLocation(){
  const n=Number(location.hash.slice(1));
  return byId.get(n)||scenes.find(s=>s.sceneId===n)||scenes[0];
}
async function go(id,push=true){
  const scene=byId.get(Number(id));
  if(!scene||pending?.id===scene.id)return;
  if(pending){pending.dispose();pending=null}
  if(scene===active){$('marks').classList.remove('pending');$('loading').hidden=true;return}
  const fresh=pending=new Cube(scene.id);
  $('marks').classList.add('pending');
  const wait=setTimeout(()=>{if(pending===fresh)$('loading').hidden=false},250);
  try{await fresh.prepare()}
  catch(e){
    if(pending===fresh){
      pending=null;fresh.dispose();$('marks').classList.remove('pending');$('loading').hidden=true;
      panel('无法加载全景','请保持 resource 瓦片目录和 index.html 在同一目录下。');
      console.error(e);
    }
    return;
  }finally{clearTimeout(wait)}
  if(fresh!==pending||fresh.disposed)return;
  const previous=cube;
  if(cinema.open)cinema.close();
  cube=fresh;pending=null;active=scene;
  pointers.clear();stage.classList.remove('dragging');
  seen.add(active.id);storage.set('visited',[...seen]);
  document.title=active.name+' · 曲阜师范大学全景校园';
  if(push&&location.hash!=='#'+active.id)location.hash=String(active.id);
  cameraState={...active.view};fovGoal=cameraState.fov;
  vx=vy=traveled=0;lastInput=-3000;
  $('compass').hidden=!active.compass;
  buildPins();selectCategory(active.category);
  fresh.mount($('panorama'));mountFilm();
  render();
  if(previous){
    $('panorama').append(previous.el);
    previous.el.classList.add('old');
    setTimeout(()=>previous.dispose(),490);
  }
  $('loading').hidden=true;
  $('marks').classList.remove('pending');
  wake();
}
window.addEventListener('hashchange',()=>go(fromLocation().id,false));
function zoom(fov){
  if(!active)return;
  lastInput=performance.now();
  fovGoal=clamp(fov,active.view.min,active.view.max);wake();
}
stage.addEventListener('wheel',e=>{
  e.preventDefault();zoom(fovGoal+clamp(e.deltaY*(e.deltaMode?1:.045),-10,10));
},{passive:false});
let gesture=null;
function pinchDist(){
  const [a,b]=[...pointers.values()];
  return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
}
stage.onpointerdown=e=>{
  if(!cube||pending||e.button!==0)return;
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  vx=vy=0;lastInput=performance.now();
  if(pointers.size===1){
    gesture={x:e.clientX,y:e.clientY,stamp:lastInput,moved:false,
      hotspot:e.target.closest('.pin,.billboard')?.hotspot||hitSign(e.clientX,e.clientY)};
  }else{
    gesture.moved=true;
    gesture.dist=pinchDist();gesture.fov=cameraState.fov;
  }
};
stage.onpointermove=e=>{
  const p=pointers.get(e.pointerId);
  if(!p||!gesture||!projection)return;
  const now=performance.now();lastInput=now;
  if(!gesture.moved&&Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<4)return;
  gesture.moved=true;stage.classList.add('dragging');
  const dx=e.clientX-p.x,dy=e.clientY-p.y;
  p.x=e.clientX;p.y=e.clientY;
  if(pointers.size>1){
    zoom(2*Math.atan(Math.tan(gesture.fov*Math.PI/360)*gesture.dist/pinchDist())*180/Math.PI);
    cameraState.fov=fovGoal;vx=vy=0;
  }else{
    const step=180/(Math.PI*projection.p);
    const dt=Math.max(10,now-gesture.stamp);
    const ax=-dx*step,ay=dy*step;
    cameraState.yaw+=ax;cameraState.pitch=clamp(cameraState.pitch+ay,-90,90);
    vx=clamp(vx*.45+ax*.55/dt,-.34,.34);vy=clamp(vy*.45+ay*.55/dt,-.34,.34);
  }
  gesture.stamp=now;render();
};
function endDrag(e){
  if(!pointers.delete(e.pointerId)||!gesture||pointers.size)return;
  stage.classList.remove('dragging');
  lastInput=performance.now();
  if(lastInput-gesture.stamp>90||e.type!=='pointerup')vx=vy=0;
  if(!gesture.moved&&e.type==='pointerup'){
    if(gesture.hotspot)activate(gesture.hotspot);else switchUI();
  }
  gesture=null;wake();
}
stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=endDrag;
window.addEventListener('keydown',e=>{
  if(!active||$('panel').open||cinema.open||e.target.matches('input'))return;
  const moves={ArrowLeft:[-4,0],ArrowRight:[4,0],ArrowUp:[0,4],ArrowDown:[0,-4]};
  if(moves[e.key]){
    e.preventDefault();lastInput=performance.now();
    const [dx,dy]=moves[e.key];cameraState.yaw+=dx;cameraState.pitch=clamp(cameraState.pitch+dy,-90,90);render();
  }else if(['+','='].includes(e.key))zoom(fovGoal-5);
  else if(e.key==='-')zoom(fovGoal+5);
  else if(e.key==='Escape'){
    if(hiddenUI)switchUI();else showMenu(false);
  }else if(e.key===' '&&!e.target.closest('button')){
    e.preventDefault();setPlaying(!playing);
  }
});
new ResizeObserver(()=>{render();alignStrip()}).observe(stage);
autoButton();go(fromLocation().id,false);
})();
