'use strict';

// The cube has a 576-unit radius. Pixel coordinates grow right and down on every face.
window.Panorama = (() => {
  const D = Math.PI / 180;
  const faces = {
    f: ['rotateY(0deg)',   (x,y) => [x,-y,1]],
    r: ['rotateY(-90deg)', (x,y) => [1,-y,-x]],
    b: ['rotateY(180deg)', (x,y) => [-x,-y,-1]],
    l: ['rotateY(90deg)',  (x,y) => [-1,-y,x]],
    u: ['rotateX(-90deg)', (x,y) => [x,1,y]],
    d: ['rotateX(90deg)',  (x,y) => [x,-1,-y]]
  };
  const path = (id,face,level,r,c) =>
    `resource/${id}/imgs/${face}/l${level}/${r}/l${level}_${face}_${r}_${c}.jpg`;
  const levels = [0,1152,2304,4608];

  // Geometry is independent of scene. Frustum rejection works even for tiles crossing the near plane.
  const tiles = [];
  for(const level of [2,3]){
    const size = levels[level];
    for(const [face,[,xyz]] of Object.entries(faces)){
      for(let y=0;y<size;y+=512)for(let x=0;x<size;x+=512){
        const w=Math.min(512,size-x), h=Math.min(512,size-y);
        const point=(a,b)=>xyz(2*a/size-1,2*b/size-1);
        tiles.push({key:tiles.length,level,face,x,y,w,h,row:y/512+1,col:x/512+1,
          vertices:[point(x,y),point(x+w,y),point(x+w,y+h),point(x,y+h)],
          center:point(x+w/2,y+h/2)});
      }
    }
  }

  function camera(width,height,{yaw,pitch,fov}){
    const sy=Math.sin(yaw*D),cy=Math.cos(yaw*D),sp=Math.sin(pitch*D),cp=Math.cos(pitch*D);
    // Use the measured diagonal field of view and the same projection for labels and faces.
    const p=Math.hypot(width,height)/(2*Math.tan(fov*D/2));
    const sx=width*.56/p,syMax=height*.58/p;
    function project(azimuth,elevation){
      const a=azimuth*D,b=elevation*D;
      const x=Math.sin(a)*Math.cos(b), y=Math.sin(b), z=Math.cos(a)*Math.cos(b);
      const forward=x*sy+z*cy, depth=forward*cp+y*sp;
      if(depth<=.001)return null;
      return [width/2+p*(x*cy-z*sy)/depth,height/2+p*(forward*sp-y*cp)/depth];
    }
    function visible(tile){
      let mask=31;
      for(const [x,y,z] of tile.vertices){
        const right=x*cy-z*sy,forward=x*sy+z*cy;
        const depth=forward*cp+y*sp,up=y*cp-forward*sp;
        mask &= (depth<=0?1:0)|(right < -sx*depth?2:0)|(right > sx*depth?4:0)|
          (up < -syMax*depth?8:0)|(up > syMax*depth?16:0);
        if(!mask)return true;
      }
      return !mask;
    }
    function priority(tile){
      const [x,y,z]=tile.center;
      return (x*sy*cp+y*sp+z*cy*cp)/Math.hypot(x,y,z);
    }
    return {p,width,height,yaw,pitch,fov,project,visible,priority};
  }

  function readImage(url){
    return new Promise((resolve,reject)=>{
      const img=new Image();
      img.decoding='async';
      img.onload=()=>resolve(img);
      img.onerror=()=>reject(new Error('瓦片读取失败 '+url));
      img.src=url;
    });
  }

  class Cube {
    constructor(id){
      this.id=id;
      this.el=document.createElement('div');
      this.el.className='cube';
      this.planes={};
      this.cache=new Map();
      this.failed=new Set();
      this.queue=[];
      this.active=0;
      this.lastCheck=-Infinity;
      this.disposed=false;
      for(const [name,[rotate]] of Object.entries(faces)){
        const plane=document.createElement('div');
        plane.className='plane';
        plane.style.transform=rotate+' translateZ(-575.86px)';
        this.planes[name]=plane;
        this.el.append(plane);
      }
    }
    async prepare(){
      await Promise.all(Object.entries(this.planes).map(async ([name,plane])=>{
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=1152;
        const ctx=canvas.getContext('2d',{alpha:false});
        plane.append(canvas);
        await Promise.all(Array.from({length:9},async (_,n)=>{
          const row=Math.floor(n/3),col=n%3;
          const img=await readImage(path(this.id,name,1,row+1,col+1));
          if(!this.disposed)ctx.drawImage(img,col*512,row*512);
        }));
      }));
    }
    draw(view,skipDetail=false){
      this.view=view;
      this.el.style.perspective=view.p+'px';
      this.el.firstElementChild.style.transform=
        `translateZ(${view.p}px) rotateX(${view.pitch}deg) rotateY(${view.yaw}deg)`;
      if(skipDetail)return;
      const now=performance.now();
      if(now-this.lastCheck>=125)this.refresh();
      else if(!this.timer)this.timer=setTimeout(()=>{this.timer=null;this.refresh()},130-(now-this.lastCheck));
    }
    mount(parent){
      const pivot=document.createElement('div');
      pivot.className='pivot';
      pivot.append(...Object.values(this.planes));
      this.el.append(pivot);
      parent.append(this.el);
    }
    refresh(){
      if(this.disposed)return;
      this.lastCheck=performance.now();
      const view=this.view;
      const ideal=2*view.p*Math.min(devicePixelRatio||1,2.5);
      const max=ideal>1960||view.fov<=84?3:ideal>930?2:1;
      const wanted=new Set(),queue=[];
      for(const t of tiles){
        if(t.level>max||this.failed.has(t.key)||!view.visible(t))continue;
        wanted.add(t.key);
        if(!this.cache.has(t.key))queue.push({t,score:t.level-view.priority(t)*.8});
      }
      this.wanted=wanted;
      for(const [key,img] of this.cache){
        if(!wanted.has(key)&&img){
          img.remove();
          this.cache.delete(key);
        }
      }
      this.queue=queue.sort((a,b)=>a.score-b.score);
      this.pump();
    }
    pump(){
      while(!this.disposed&&this.active<6&&this.queue.length){
        const {t}=this.queue.shift();
        if(this.cache.has(t.key))continue;
        this.active++;
        this.cache.set(t.key,null);
        readImage(path(this.id,t.face,t.level,t.row,t.col)).then(img=>{
          if(this.disposed||!this.wanted.has(t.key)){this.cache.delete(t.key);return}
          const k=1152/levels[t.level];
          img.className='detail level'+t.level;
          img.alt='';img.draggable=false;
          // Tiny overlaps keep subpixel tile boundaries covered during rotation.
          Object.assign(img.style,{left:(t.x*k-.1)+'px',top:(t.y*k-.1)+'px',
            width:(t.w*k+.2)+'px',height:(t.h*k+.2)+'px'});
          this.planes[t.face].append(img);
          this.cache.set(t.key,img);
        }).catch(error=>{
          this.cache.delete(t.key);this.failed.add(t.key);
          if(!this.disposed)console.warn(error.message);
        }).finally(()=>{this.active--;this.pump()});
      }
    }
    dispose(){
      this.disposed=true;
      clearTimeout(this.timer);
      this.queue=[];this.cache.clear();
      this.el.remove();this.el.replaceChildren();
    }
  }
  return {Cube,camera};
})();
