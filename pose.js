// Offline runner. Both scripts are local and loaded only after the user starts analysis.
(function(){
'use strict';
let assets;
function script(src) {
  return new Promise((resolve,reject)=>{
    const tag=document.createElement('script');
    tag.src=src; tag.onload=resolve;tag.onerror=()=>reject(new Error('找不到 '+src+'。请把网页与 vendor 文件夹放在一起。'));
    document.body.appendChild(tag);
  });
}
async function unpack(str){
  const compressed=Uint8Array.fromBase64?Uint8Array.fromBase64(str):Uint8Array.from(atob(str),s=>s.charCodeAt(0));
  const body=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(body).arrayBuffer());
}
async function loadAssets(){
  if(!window.DecompressionStream)throw new Error('当前浏览器无法打开离线模型，请用较新版 Edge 或 Chrome。');
  await Promise.all([script('vendor/data.js'),script('vendor/vision_bundle.js')]);
  const {loader,wasm,model}=window.localPoseData; window.localPoseData=null;
  const blob=async(s,type)=>URL.createObjectURL(new Blob([await unpack(s)],{type}));
  const [wasmLoaderPath,wasmBinaryPath,modelAssetBuffer]=await Promise.all([
    blob(loader,'text/javascript'),blob(wasm,'application/wasm'),unpack(model)
  ]);
  return {paths:{wasmLoaderPath,wasmBinaryPath},modelAssetBuffer};
}
async function create(options={}){
  assets??=loadAssets().catch(e=>{assets=null;throw e});
  const {paths,modelAssetBuffer}=await assets;
  return Vision.PoseLandmarker.createFromOptions(paths,{
    baseOptions:{modelAssetBuffer:modelAssetBuffer.slice(),delegate:'CPU'},
    runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.5,
    minPosePresenceConfidence:.5,minTrackingConfidence:.5,
    outputSegmentationMasks:false,...options
  });
}
function waitFor(video,name,signal){
  return new Promise((resolve,reject)=>{
    const onError=()=>finish(new Error('无法解码视频，请尝试 H.264 编码的 MP4 或 WebM。'));
    const cancel=()=>finish(new DOMException('取消分析','AbortError'));
    // A paused video can emit "seeked" before drawImage sees the requested
    // frame. Arm before the seek, otherwise fast decoders may beat us. Limit
    // the extra wait for repeated frames and throttled background windows.
    let ready=false,presented=false,frameID=null,fallback=null,mediaTime=null;
    const success=()=>{
      ready=true;
      if(name!=='seeked'||presented)finish();
      else fallback=setTimeout(()=>finish(),frameID===null?12:50);
    };
    if(name==='seeked'&&video.requestVideoFrameCallback){
      frameID=video.requestVideoFrameCallback((_,metadata)=>{
        mediaTime=metadata?.mediaTime??null;
        presented=true;if(ready)finish();
      });
    }
    const timer=setTimeout(()=>finish(new Error('视频读取超时，请检查文件是否完整。')),15000);
    function finish(e){
      clearTimeout(timer);clearTimeout(fallback);
      if(frameID!==null)video.cancelVideoFrameCallback(frameID);
      video.removeEventListener(name,success);video.removeEventListener('error',onError);
      signal?.removeEventListener('abort',cancel);
      if(e) reject(e);else resolve(mediaTime);
    }
    video.addEventListener(name,success);video.addEventListener('error',onError);
    signal?.addEventListener('abort',cancel,{once:true});
    if(signal?.aborted)cancel();
  });
}
// Browsers quantize seeks and presentation timestamps differently. Request a
// point just inside the boundary without changing the public sampling clock.
function seekTime(video,t,sample){
  if(sample?.t===t&&Number.isFinite(sample.seekTarget))return sample.seekTarget;
  if(t<=0||t>=video.duration)return Math.max(0,Math.min(t,video.duration));
  return t+Math.min(.0005,(video.duration-t)/2);
}
function presentedTime(video,fallback){
  // Read the same image that drawImage will use, including the first frame
  // and paused/background videos where a presentation callback may not fire.
  if(typeof VideoFrame==='function'){
    try{
      const f=new VideoFrame(video);
      const time=f.timestamp/1e6;
      f.close();
      if(Number.isFinite(time))return time;
    }catch{} // Browser without VideoFrame support for this source.
  }
  return Number.isFinite(fallback)?fallback:null;
}
async function frameAt(video,t,hz,signal){
  const seek=async target=>{
    let displayed=null;
    if(video.seeking||Math.abs(video.currentTime-target)>.000001){
      const done=waitFor(video,'seeked',signal);
      video.currentTime=target;
      displayed=await done;
    }
    return presentedTime(video,displayed);
  };
  let mediaTime=await seek(seekTime(video,t));
  // Don't accept a stale image displaced by an entire sampling period.
  // Some recordings have a partial first frame, so their PTS may legitimately
  // trail the grid by a fraction of a step.
  const outside=pts=>Number.isFinite(pts)&&(pts>t+.001||t-pts>=1/hz-.00001);
  if(outside(mediaTime)&&video.duration-t>.001){
    mediaTime=await seek(t+.001);
  }
  // Audio can outlast the last video sample. A seek past the video track
  // may return an unrelated old picture. Retry slightly inside the tail,
  // requiring the decoded timestamp to pass the original grid check.
  if(outside(mediaTime)&&video.duration-t<1/hz&&t>0){
    for(const back of [.002,.006,.012]){
      const seekTarget=t-back;
      if(seekTarget<0||back>=.5/hz)break;
      mediaTime=await seek(seekTarget);
      if(Number.isFinite(mediaTime)&&!outside(mediaTime))return {mediaTime,seekTarget};
    }
  }
  return {mediaTime,...(outside(mediaTime)?{timingIssue:'off-grid'}:{})};
}
async function open(src,signal){
  const video=document.createElement('video');video.playsInline=true;video.muted=true;video.preload='auto';
  const ready=waitFor(video,'loadeddata',signal);
  video.src=src; await ready;
  if(!Number.isFinite(video.duration)){
    const ready=waitFor(video,'durationchange',signal);
    video.currentTime=1e8;await ready;
    if(video.currentTime!==0){const done=waitFor(video,'seeked',signal); video.currentTime=0;await done}
  }
  if(!video.videoWidth||!video.videoHeight||!(video.duration>0&&Number.isFinite(video.duration)))
    throw new Error('无法读取视频长度或尺寸，请换用带完整时长信息的文件。');
  return video;
}
// A fast pan can change the entire histogram even when the camera stays on
// the same court. Only reconsider a putative cut if the *same translation*
// explains detailed structure in at least three separate parts of the image.
// This is a displacement estimate for the identity gate, never a pose sample.
function backgroundShift(before,after,w,h){
  const blur=source=>{
    const out=new Uint8Array(w*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      let sum=0;
      for(let j=Math.max(0,y-1);j<=Math.min(h-1,y+1);j++){
        const i=j*w+x;
        sum+=source[x?i-1:i]+source[i]+source[x<w-1?i+1:i];
      }
      out[y*w+x]=Math.round(sum/(y&&y<h-1?9:6));
    }
    return out;
  };
  const a=blur(before),b=blur(after);
  let best=null;
  // The monitor is only 48 x 64 pixels. Keep at least 75% overlap on each axis.
  for(let dy=-Math.floor(h/4);dy<=h/4;dy++)for(let dx=-Math.floor(w/4);dx<=w/4;dx++){
    const x0=Math.max(0,dx),x1=Math.min(w,w+dx),y0=Math.max(0,dy),y1=Math.min(h,h+dy);
    let cost=0;
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
      const i=y*w+x;cost+=Math.min(50,Math.abs(a[i-dy*w-dx]-b[i]));
    }
    cost/=(x1-x0)*(y1-y0);
    if(!best||cost<best.cost)best={cost,dx,dy,x0,x1,y0,y1};
  }
  const {cost,dx,dy,x0,x1,y0,y1}=best;
  if(cost>23||Math.hypot(dx,dy)<2)return null;
  const parts=Array.from({length:4},()=>({n:0,s:0,t:0,ss:0,tt:0,st:0,base:0,aligned:0}));
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const i=y*w+x,v=a[i-dy*w-dx],u=b[i],p=parts[+(x>=w/2)+2*(y>=(y0+y1)/2)];
    p.n++;p.s+=v;p.t+=u;p.ss+=v*v;p.tt+=u*u;p.st+=v*u;
    p.base+=Math.min(50,Math.abs(a[i]-u));p.aligned+=Math.min(50,Math.abs(v-u));
  }
  let support=0,total=0;
  for(const p of parts){
    const va=p.ss-p.s*p.s/p.n,vb=p.tt-p.t*p.t/p.n;
    total+=p.base;
    if(Math.min(va,vb)<12*12*p.n)continue;
    const correlation=(p.st-p.s*p.t/p.n)/Math.sqrt(va*vb);
    if(correlation>.60&&p.aligned<.80*p.base)support++;
  }
  if(support<3||cost*(x1-x0)*(y1-y0)>.70*total)return null;
  return {x:dx/w,y:dy/h};
}
// Use small luminance maps for scene boundaries and a conservative background
// motion warning. This only isolates tracking state, it does not rectify 3-D pose.
function sceneMonitor(verifyPan=false){
  const c=document.createElement('canvas'),w=c.width=48,h=c.height=64;
  const g=c.getContext('2d',{willReadFrequently:true});
  let last=null;
  return (image,checkLocalCut=false)=>{
    g.drawImage(image,0,0,w,h);
    const data=g.getImageData(0,0,w,h).data, hist=new Uint16Array(512);
    const gray=new Uint8Array(w*h);
    let diff=0,color=0,changed=0;
    for(let i=0,k=0;i<data.length;i+=4,k++){
      const r=data[i],green=data[i+1],b=data[i+2];
      gray[k]=(r+2*green+b)>>2;
      hist[((r>>5)<<6)+((green>>5)<<3)+(b>>5)]++;
      if(last){
        const dr=r-last.data[i],dg=green-last.data[i+1],db=b-last.data[i+2];
        const d=(Math.abs(dr)+Math.abs(dg)+Math.abs(db))/3;
        diff+=d;color+=Math.abs(dr-db);changed+=d>35;
      }
    }
    const old=last;last={data,hist,gray};
    if(!old)return {};
    const area=w*h;
    const distance=hist.reduce((sum,v,i)=>sum+Math.abs(v-old.hist[i]),0)/(2*area);
    const cut=diff/area>27&&changed/area>.30&&(distance>.38||color/area>22);
    if(cut||checkLocalCut){
      const pan=verifyPan&&backgroundShift(old.gray,gray,w,h);
      if(pan)return {pan,moving:true};
      if(cut)return {cut:true};
    }
    if(diff/area<.85&&changed<2)return {repeat:true};
    // A nonzero common translation in several background strips suggests a pan.
    const cost=(dx,dy)=>{
      let sum=0;
      for(let y=5;y<h-5;y+=2)for(let x=4;x<w-4;x++){
        if(x>w*.3&&x<w*.7)continue;
        sum+=Math.min(45,Math.abs(gray[y*w+x]-old.gray[(y+dy)*w+x+dx]));
      }
      return sum;
    };
    const base=cost(0,0);
    if(base>2600){
      for(let dy=-4;dy<=4;dy++)for(let dx=-3;dx<=3;dx++){
        if((dx||dy)&&cost(dx,dy)<base*.78)return {moving:true};
      }
    }
    return {};
  };
}
// A moving crop is not a camera reference. Match independent textured
// patches on BOTH sides of the full image. Only a small, well-supported
// common shift can be considered for a second angle check.
function smallTranslation(a,b,w,h){
  const votes=[],width=Math.floor(.15*w),height=Math.floor(.28*h);
  for(const col of [.02,.18,.65,.81])for(const row of [.04,.35,.66]){
    const x=Math.floor(col*w),y=Math.floor(row*h);
    const cost=(dx,dy)=>{
      let sum=0,n=0;
      for(let j=y;j<y+height;j+=2)if(j+dy>=0&&j+dy<h)
        for(let i=x;i<x+width;i+=2)if(i+dx>=0&&i+dx<w){
          sum+=Math.min(48,Math.abs(a[j*w+i]-b[(j+dy)*w+i+dx]));n++;
        }
      return n>=width*height*.20?sum/n:Infinity;
    };
    const base=cost(0,0);
    if(base<4)continue;
    let best=base,dx=0,dy=0;
    for(let j=-8;j<=8;j++)for(let i=-8;i<=8;i++){
      const d=cost(i,j);
      if(d<best){best=d;dx=i;dy=j}
    }
    if(best<base*.55&&best<12)votes.push({dx,dy,col,row});
  }
  if(votes.length<7)return null;
  const median=key=>votes.map(v=>v[key]).sort((x,y)=>x-y)[votes.length>>1];
  const dx=median('dx'),dy=median('dy');
  if(!dx&&!dy||Math.hypot(dx/w,dy/h)>.025)return null;
  const agree=votes.filter(v=>Math.abs(v.dx-dx)<=1&&Math.abs(v.dy-dy)<=1);
  if(agree.length<7||agree.length<.75*votes.length)return null;
  for(const left of [true,false]){
    const side=agree.filter(v=>(v.col<.5)===left);
    if(side.length<3||!side.some(v=>v.row<.3)||!side.some(v=>v.row>.6))return null;
  }
  return {dx:dx/w,dy:dy/h,support:agree.length,votes:votes.length};
}
function motionMonitor(width,height){
  const c=document.createElement('canvas'),scale=320/Math.max(width,height);
  const w=c.width=Math.max(1,Math.round(width*scale)),h=c.height=Math.max(1,Math.round(height*scale));
  const g=c.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='medium';
  let prev;
  return (image,check)=>{
    g.drawImage(image,0,0,w,h);
    const data=g.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h);
    for(let i=0;i<gray.length;i++)gray[i]=(data[4*i]+2*data[4*i+1]+data[4*i+2])>>2;
    const old=prev;prev=gray;
    return check&&old&&Math.min(w,h)>=120?smallTranslation(old,gray,w,h):null;
  };
}
function body(lm,w,h){
  if(!lm||[11,12,23,24].some(i=>!lm[i]||lm[i].visibility<.50))return null;
  const sx=(lm[11].x+lm[12].x)*w/2,sy=(lm[11].y+lm[12].y)*h/2;
  const hx=(lm[23].x+lm[24].x)*w/2,hy=(lm[23].y+lm[24].y)*h/2;
  const size=Math.hypot(hx-sx,hy-sy);
  // A jump shooter may lean, but an inverted torso or a horizontal figure
  // in the background is not a usable subject for this analysis.
  if(!Number.isFinite(size)||size<.035*Math.min(w,h)||hy-sy<size*.45||
     sx<0||sx>w||sy<0||hy>h*1.12)return null;
  return {x:(sx+hx)/2,y:sy+(hy-sy)*.77,size};
}
function matches(a,b,limit=1){
  if(!a||!b)return false;
  return Math.hypot(a.x-b.x,a.y-b.y)<limit*Math.max(a.size,b.size)&&
         Math.min(a.size,b.size)>.55*Math.max(a.size,b.size);
}
// The still-image passes are independent of the VIDEO track's temporal
// smoothing. They validate a measured angle; they never replace a landmark.
function checkAngles(lm,a,b,w,h){
  const ref=body(lm,w,h);
  if(!ref||!matches(ref,body(a,w,h),.18)||!matches(ref,body(b,w,h),.18))return null;
  const distance=(p,q)=>Math.hypot((p.x-q.x)*w,(p.y-q.y)*h);
  const known=p=>visible(p)&&p.visibility>=.70&&(p.presence??1)>=.7&&!p.unreliable;
  const close=id=>[lm,a,b].every(m=>known(m[id]))&&
    Math.max(distance(lm[id],a[id]),distance(lm[id],b[id]))<.18*ref.size&&distance(a[id],b[id])<.12*ref.size;
  if(![11,12,23,24].every(close))return null;
  const out={right:{},left:{}};
  let count=0;
  for(const [offset,side] of ['left','right'].entries()){
    for(const [k,base] of Object.entries({elbow:[11,13,15],shoulder:[23,11,13],hip:[11,23,25],knee:[23,25,27]})){
      const ids=base.map(i=>i+offset);
      if(!ids.every(close))continue;
      const angles=[lm,a,b].map(m=>{
        const [p,q,r]=ids.map(i=>m[i]);
        if(Math.min(distance(p,q),distance(q,r))<.18*ref.size)return NaN;
        const x=(p.x-q.x)*w,y=(p.y-q.y)*h,u=(r.x-q.x)*w,v=(r.y-q.y)*h;
        return Math.atan2(Math.abs(x*v-y*u),x*u+y*v)*180/Math.PI;
      });
      const [v,x,y]=angles;
      if(Math.abs(x-y)<=8&&Math.max(Math.abs(v-x),Math.abs(v-y))<=12){
        out[side][k]=angles.map(n=>+n.toFixed(3));count++;
      }
    }
  }
  return count?out:null;
}
function makeCropper(w,h){
  const crop=document.createElement('canvas');crop.width=crop.height=512;
  const g=crop.getContext('2d',{willReadFrequently:true});
  return (model,video,center,span)=>{
    const x=center.x-span/2,y=center.y-span/2;
    g.fillStyle='#222';g.fillRect(0,0,512,512);
    g.drawImage(video,x,y,span,span,0,0,512,512);
    const pts=model.detect(crop).landmarks[0];
    return pts?.map(p=>({x:(x+span*p.x)/w,y:(y+span*p.y)/h,visibility:p.visibility}))??null;
  };
}
function visible(p){
  return p&&p.visibility>=.5&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
}
const missingArmPoint=lm=>[13,14,15,16].some(i=>!visible(lm[i]));
const canRecover=(lm,a)=>[13,14,15,16].some(i=>!visible(lm[i])&&visible(a[i])&&a[i].visibility>=.65);
// A second view of the *same frame* may recover the wrist or elbow. Require
// matching shoulders and two crop scales to agree on each recovered joint.
// Never substitute the other arm or interpolate through an occlusion.
function recoverArms(lm,a,b,anchor,w,h){
  const recovered=[];
  const delta=(p,q)=>Math.hypot((p.x-q.x)*w,(p.y-q.y)*h)/anchor.size;
  for(const s of [11,12]){
    if(!visible(lm[s])||!visible(a[s])||!visible(b[s]))continue;
    if(delta(a[s],lm[s])>.16||delta(b[s],lm[s])>.16)continue;
    for(const i of [s+2,s+4])if(!visible(lm[i])){
      if(!visible(a[i])||!visible(b[i])||Math.min(a[i].visibility,b[i].visibility)<.65)continue;
      if(delta(a[i],b[i])>.12||delta(a[i],lm[i])>.28||delta(a[i],lm[s])>1.38)continue;
      const opposite=i%2?i+1:i-1;
      if(visible(lm[opposite])&&delta(a[i],lm[opposite])<.11)continue;
      lm[i]={x:(a[i].x+b[i].x)/2,y:(a[i].y+b[i].y)/2,
             visibility:Math.min(a[i].visibility,b[i].visibility),recovered:true};
      recovered.push(i);
    }
  }
  return recovered;
}
function selection(fullWidth,region,fullHeight=1){
  const {x=0,y=0,width=1,height=1}=region||{};
  if(![x,y,width,height].every(Number.isFinite)||x<0||y<0||width<=0||height<=0||
     x+width>1+1e-9||y+height>1+1e-9)throw new RangeError('请选择画面内的投篮区域。');
  const x0=Math.round(x*fullWidth),y0=Math.round(y*fullHeight);
  const w=Math.round((x+width)*fullWidth)-x0,h=Math.round((y+height)*fullHeight)-y0;
  if(w<1||h<1)throw new RangeError('投篮区域过小。');
  function project(p){
    const point={...p,x:(x0+p.x*w)/fullWidth,y:(y0+p.y*h)/fullHeight};
    if(p.x<0||p.x>1||p.y<0||p.y>1)point.unreliable=true;
    return point;
  }
  return {x0,y0,w,h,project};
}
// Sample the interior of the shirt, away from shoulders and background.
// Appearance is only a veto, never proof of identity or a reason to fill a gap.
function appearance(ctx,lm){
  const {width:w,height:h}=ctx.canvas;
  const at=(i,key)=>(lm[i][key]+lm[i+1][key])/2;
  const values=[[],[],[]];
  for(const p of [.28,.43,.58,.69]){
    const lerp=k=>at(11,k)*(1-p)+at(23,k)*p;
    const x=Math.round(lerp('x')*w),y=Math.round(lerp('y')*h);
    if(x<3||y<3||x>w-4||y>h-4)continue;
    const d=ctx.getImageData(x-3,y-3,7,7).data;
    for(let i=0;i<d.length;i+=4)for(let k=0;k<3;k++)values[k].push(d[i+k]);
  }
  return values[0].length?values.map(a=>a.sort((x,y)=>x-y)[a.length>>1]):null;
}
// IDs belong to a user selection in this tab. They are not biometric identities
// and are never carried automatically into another video or across a camera cut.
let idCounter=0;
const newId=()=>'P'+String(++idCounter).padStart(3,'0');
const colorDelta=(a,b)=>a&&b?Math.max(...a.map((v,i)=>Math.abs(v-b[i]))):Infinity;
function describe(ctx,lm,w,h,dx,dy){
  const b=body(lm,w,h);
  if(!b||![11,12,23,24].every(i=>visible(lm[i])))return null;
  const span=(i)=>Math.hypot((lm[i+1].x-lm[i].x)*w,(lm[i+1].y-lm[i].y)*h)/b.size;
  // A second clothing sample below the hip helps reject similarly coloured shirts.
  // Never use skin or facial features. Keep this temporary signature out of exports.
  const samples=[[],[],[]],lower=[[],[],[]],W=ctx.canvas.width,H=ctx.canvas.height;
  // A forearm or the ball may cover the shirt centre for several frames.
  // Keep separate interior samples on both sides rather than adapting the ID
  // to whichever colour is currently in front of the torso.
  const patches=[];
  for(const r of [.19,.36,.53,.70,.83]){
    const u=(lm[11].x+lm[12].x)*(1-r)/2+(lm[23].x+lm[24].x)*r/2;
    const v=(lm[11].y+lm[12].y)*(1-r)/2+(lm[23].y+lm[24].y)*r/2;
    for(const k of [-1,0,1]){
      const x=Math.round((u+k*.105*b.size/w)*W),y=Math.round(v*H);
      if(x<1||y<1||x>=W-1||y>=H-1)continue;
      const rgba=ctx.getImageData(x-1,y-1,3,3).data;
      const rgb=[0,0,0];
      for(let j=0;j<rgba.length;j+=4)for(let q=0;q<3;q++)rgb[q]+=rgba[j+q]/9;
      patches.push(rgb);
    }
  }
  for(const i of [23,24])if(visible(lm[i+2])){
    for(const r of [.14,.22,.31,.40,.50,.57]){
      const x=Math.round(W*(lm[i].x*(1-r)+lm[i+2].x*r)),y=Math.round(H*(lm[i].y*(1-r)+lm[i+2].y*r));
      if(x<2||y<2||x>W-3||y>H-3)continue;
      const pixels=ctx.getImageData(x-2,y-2,5,5).data;
      const target=r<.35?samples:lower;
      for(let j=0;j<pixels.length;j+=4)for(let k=0;k<3;k++)target[k].push(pixels[j+k]);
    }
  }
  const median=band=>band[0].length>=75?band.map(a=>a.sort((x,y)=>x-y)[a.length>>1]):null;
  return {...b,x:b.x+dx,y:b.y+dy,color:appearance(ctx,lm),patches,kit:median(samples),hem:median(lower),width:span(11),pelvis:span(23),
    confidence:Math.min(...[11,12,23,24].map(i=>lm[i].visibility))};
}
function trackGuard(seed,hz){
  let last=seed,miss=0,stopped=null,vx=0,vy=0,near=0,pending=null;
  // Only recent, unambiguous, unoccluded samples can update this reference.
  const recent=[];
  let partialFrames=0;
  const limitFrames=Math.max(3,Math.ceil(hz*.30));
  const distance=(a,b)=>a&&b?colorDelta(a,b):0;
  const shift=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)/Math.max(a.size,b.size);
  const ratio=(a,b)=>Math.min(a.size,b.size)/Math.max(a.size,b.size);
  const chroma=(a,b)=>a&&b?Math.max(...a.map((v,i)=>Math.abs((v-a[(i+1)%3])-(b[i]-b[(i+1)%3])))):0;
  const differentKit=(a,b)=>distance(a.kit,b.kit)>72&&chroma(a.kit,b.kit)>67||
    chroma(a.hem,b.hem)>60&&distance(a.hem,b.hem)>53;
  const partialShirt=v=>v.patches?.length>=12&&v.confidence>.90&&
    v.patches.filter(rgb=>colorDelta(rgb,seed.color)<35&&colorDelta(rgb,last.color)<39).length>=3&&
    v.patches.some(rgb=>colorDelta(rgb,seed.color)<20&&colorDelta(rgb,last.color)<20)&&
    colorDelta(v.hem,last.hem)<25&&colorDelta(v.kit,last.kit)<25&&
    ratio(v,last)>.82&&distance(v.color,seed.color)<105;
  const absent=()=>++miss>=limitFrames?(stopped='lost'):'occluded';
  const matchesAfterGap=(v,predicted)=>v&&v.color&&last.color&&seed.color&&
    (v.confidence??1)>=.64&&ratio(v,last)>.74&&ratio(v,seed)>.62&&
    shift(v,predicted)<Math.min(.76,.39+miss*.072)&&
    shift(v,last)<Math.min(1,.48+miss*.083)&&
    (distance(v.color,last.color)<58&&distance(v.color,seed.color)<72||partialShirt(v))&&
    !(differentKit(v,last)&&differentKit(v,seed))&&
    !(Math.abs(v.width-last.width)>.49||Math.abs(v.pelvis-last.pelvis)>.33);
  // The raising forearm can traverse several centre swatches at once.
  // Require a majority of the existing 5 x 3 grid, distributed above
  // and below the obstruction. Never average a colour through a gap.
  function gridSupport(v,reference){
    if(v.patches?.length!==15||!(v.confidence>.90)||
       colorDelta(v.kit,last.kit)>=25||colorDelta(v.hem,last.hem)>=25||
       colorDelta(v.kit,seed.kit)>=35||colorDelta(v.hem,seed.hem)>=35||
       ratio(v,last)<.85||ratio(v,seed)<.72||
       !(Math.abs(v.width-last.width)<.22&&Math.abs(v.pelvis-last.pelvis)<.16))return 0;
    let count=0,strong=0,upper=0,lower=0;
    for(const [i,rgb] of v.patches.entries()){
      const diff=Math.max(colorDelta(rgb,seed.color),colorDelta(rgb,reference));
      if(!(diff<=35))continue;
      count++;
      if(diff<=20)strong++;
      if(i<6)upper++;
      if(i>=9)lower++;
    }
    return count>=9&&strong>=6&&upper>=3&&lower>=3?count:0;
  }
  function confirmPartial(v,predicted,proof){
    if(miss||near||proof?.repeat||proof?.unsafe||recent.length!==3||
       partialFrames>=Math.max(1,Math.floor(.12*hz))||proof?.observations?.length!==1||
       shift(v,predicted)>.18||shift(v,last)>.24||colorDelta(v.color,seed.color)>125)return null;
    const other=proof.observations[0];
    if(shift(v,other)>.14||shift(other,predicted)>.22||ratio(v,other)<.88||
       colorDelta(v.color,other.color)>35)return null;
    const reference=[0,1,2].map(k=>recent.map(rgb=>rgb[k]).sort((a,b)=>a-b)[1]);
    const patches=gridSupport(v,reference),verified=gridSupport(other,reference);
    return patches&&verified?{patches,verified,total:15,referenceFrames:recent.length}:null;
  }
  function guard(next,cut=false,pan=null,proof=null){
    guard.reassociated=false;
    guard.shirtCheck=null;
    if(stopped)return stopped;
    if(cut)return stopped='cut';
    const limit=Math.min(.90,.44+3/hz+miss*.08);
    const predicted={...last,x:last.x+vx*Math.min(3,miss+1)+(pan?.x||0),y:last.y+vy*Math.min(3,miss+1)+(pan?.y||0)};
    if(proof?.repeat&&miss)return absent();
    // A second IMAGE pass is independent of the VIDEO model's previous lock.
    // Two overlapping plausible bodies are not enough to choose an identity.
    if(proof?.observations){
      // Multi-pose detection can return duplicate skeletons on one torso.
      // Merge only nearly coincident observations with matching geometry and colour.
      const people=[];
      for(const b of proof.observations){
        if(ratio(b,last)<=.52)continue;
        if(!people.some(a=>shift(a,b)<.18&&ratio(a,b)>.81&&
            colorDelta(a.color,b.color)<32&&Math.abs(a.width-b.width)<.30&&
            Math.abs(a.pelvis-b.pelvis)<.22&&!differentKit(a,b)))people.push(b);
      }
      proof={...proof,observations:people};
      const local=people.filter(b=>shift(b,predicted)<1.12);
      near=people.filter(b=>shift(b,predicted)<2.1).length>1?Math.ceil(hz*.4):Math.max(0,near-1);
      if(local.some((a,i)=>local.slice(i+1).some(b=>shift(a,b)<.94||
          matchesAfterGap(a,predicted)&&matchesAfterGap(b,predicted))))return stopped='ambiguous';
      if(next&&local.some(b=>shift(b,next)>.4&&shift(b,next)<.85&&shift(b,predicted)<.80&&
        (shift(b,predicted)<shift(next,predicted)||distance(b.color,next.color)>60)))return stopped='ambiguous';
      if(miss&&near&&people.length>1)return stopped='ambiguous';
    }
    // Reject a transfer even when the background is consistent. A pan
    // cannot be used to bridge a gap or to adopt a new-looking person.
    if(pan){
      if(miss||!next||!next.color||!last.color||!seed.color)return stopped='lost';
      if(distance(next.color,last.color)>55||distance(next.color,seed.color)>70)return stopped='switch';
    }
    if(next){
      const ratio=next.size/last.size;
      const jump=Math.hypot(next.x-last.x-(pan?.x||0),next.y-last.y-(pan?.y||0))/Math.max(last.size,next.size);
      if(jump>limit||ratio<.65||ratio>1.54||next.size<seed.size*.53||next.size>seed.size*1.80)
        return stopped='switch';
      const delta=distance(next.color,last.color),base=distance(next.color,seed.color);
      if(delta>90 &&base>90 &&jump>.32)return stopped='switch';
      if(differentKit(next,last)&&differentKit(next,seed)&&
        (miss||jump>.20||delta>35))return stopped='switch';
      if(base>95&&delta>65||base>125){
        guard.shirtCheck=!pan&&confirmPartial(next,predicted,proof)||null;
        if(!guard.shirtCheck)next=null;
      }
    }
    if(!next){pending=null;recent.length=partialFrames=0;return absent()}
    if(miss){
      // A hand or ball can temporarily cover the jersey. A weak candidate
      // remains missing; it cannot move the reference or extend the time limit.
      if(!matchesAfterGap(next,predicted)){pending=null;return absent()}
      const matches=(proof?.observations||[]).filter(b=>matchesAfterGap(b,predicted));
      if(matches.length>1)return stopped='ambiguous';
      if(!matches.length||shift(matches[0],next)>.27||ratio(matches[0],next)<.77){
        pending=null;return absent();
      }
      // Only one confirmation sample beyond the gap budget. Do not restart
      // the recovery clock when tentative observations alternate with misses.
      if(!pending){pending=next;miss++;return 'occluded'}
      if(shift(pending,next)>.4||distance(pending.color,next.color)>53)return stopped='switch';
      guard.reassociated=true;pending=null;vx=vy=0;
    }else if(!proof?.repeat){
      vx=.5*vx+.5*(next.x-last.x-(pan?.x||0));
      vy=.5*vy+.5*(next.y-last.y-(pan?.y||0));
    }
    if(guard.shirtCheck){
      // Track the new measured position but do not learn the occluding
      // colour. A second affected frame must pass all checks again.
      partialFrames++;
      last={...next,color:last.color};
    }else{
      partialFrames=0;
      if(!miss&&!near&&!pan&&!proof?.repeat&&!proof?.unsafe&&next.confidence>.9&&
         colorDelta(next.color,seed.color)<=35&&colorDelta(next.color,last.color)<=35){
        recent.push(next.color);
        if(recent.length>3)recent.shift();
      }else recent.length=0;
      last=next;
    }
    miss=0;return 'tracked';
  }
  guard.probe=(candidate,step)=>!!(miss||near||!candidate||step%Math.max(1,Math.round(hz*.12))===0||
    shift(candidate,last)>.24||distance(candidate.color,last.color)>37||differentKit(candidate,last));
  guard.trackId=seed.trackId||newId();
  return guard;
}
async function identify(video,region){
  const W=video.videoWidth,H=video.videoHeight;
  const {x0,y0,w,h,project}=selection(W,region,H);
  const cv=document.createElement('canvas'),scale=Math.min(1,1080/Math.max(w,h));
  cv.width=Math.max(1,Math.round(w*scale));cv.height=Math.max(1,Math.round(h*scale));
  const ctx=cv.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(video,x0,y0,w,h,0,0,cv.width,cv.height);
  const model=await create({runningMode:'IMAGE'});
  try{
    const pts=model.detect(cv).landmarks[0]?.map(p=>({x:p.x,y:p.y,visibility:p.visibility}));
    if(!pts||![11,12,23,24].every(i=>visible(pts[i])))return null;
    const lm=pts.map(project),ref=body(lm,W,H);
    if(!ref)return null;
    return {...describe(ctx,pts,w,h,x0,y0),...ref,trackId:newId(),lm,t:video.currentTime};
  }finally{model.close()}
}
function followBox(region,seed,W,H){
  if(!seed||!region?.follow)return region;
  // A person may enter the jump with the hands well above the initial box.
  const width=Math.min(1,Math.max(region.width,seed.size*3.6/W));
  const height=Math.min(1,Math.max(region.height,seed.size*7/H));
  return {width,height,x:Math.max(0,Math.min(1-width,seed.x/W-width/2)),
    y:Math.max(0,Math.min(1-height,seed.y/H-height*.6))};
}
async function scan(video,hz,signal,progress,region=null,seed=null,prefix=[]){
  signal.throwIfAborted();
  const {videoWidth:fullWidth,videoHeight:fullHeight,duration}=video;
  const {x0,y0,w,h}=selection(fullWidth,followBox(region,seed,fullWidth,fullHeight),fullHeight);
  const input=w===fullWidth&&h===fullHeight?video:document.createElement('canvas');
  const guard=seed&&trackGuard(seed,hz),start=seed?Math.round(seed.t*hz):0;
  let dx=x0,dy=y0,follow=seed,interrupted=false;
  let area=null;
  if(input!==video){
    input.width=w;input.height=h;
    area=input.getContext('2d',{alpha:false,willReadFrequently:true});
  }
  const fullScene=area&&sceneMonitor(!!guard);
  const translation=guard&&motionMonitor(fullWidth,fullHeight);
  const reviewCrop=guard&&makeCropper(fullWidth,fullHeight);
  let model=await create(),single=null,verifier=null;
  try{
    const ratio=Math.min(1,1080/Math.max(w,h));
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    const raw=[],n=Math.ceil(duration*hz-.00001);
    const scene=sceneMonitor(!!guard&&!area),crop=makeCropper(w,h);
    const getStill=async()=>single??(single=await create({runningMode:'IMAGE',minPoseDetectionConfidence:.35}));
    let last=-100,anchor=null,lost=0,prior=null;
    const dim=Math.max(w,h),middle={x:w/2,y:h/2};
    for(let i=0;i<n;i++){
      signal.throwIfAborted();
      const t=i/hz;
      if(i<start){
        raw.push(prefix[i]??{t,lm:null,track:'unselected',trackId:null,source:'none'});continue;
      }
      const timing=await frameAt(video,t,hz,signal);
      let shifted=false;
      // Keep the search window fixed during a gap. Moving the crop can
      // otherwise make a repeated decoder frame look like independent evidence.
      if(area&&region.follow&&follow&&!interrupted){
        const mx=follow.x-(dx+w/2),my=follow.y-(dy+h*.6);
        const move=(v,max)=>Math.sign(v)*Math.min(Math.round(Math.abs(v)),Math.max(1,Math.round(max)));
        const x=Math.min(fullWidth-w,Math.max(0,dx+(Math.abs(mx)>w*.08?move(mx,w*.045):0)));
        const y=Math.min(fullHeight-h,Math.max(0,dy+(Math.abs(my)>h*.085?move(my,h*.04):0)));
        shifted=dx!==x||dy!==y;
        if(anchor)anchor={...anchor,x:anchor.x+dx-x,y:anchor.y+dy-y};
        dx=x;dy=y;
      }
      if(area)area.drawImage(video,dx,dy,w,h,0,0,w,h);
      ctx.drawImage(input,0,0,canvas.width,canvas.height);
      const flags={...scene(canvas),...timing};
      if(fullScene){
        const wide=fullScene(video,flags.cut&&!region.follow);
        if(wide.cut){flags.cut=true;delete flags.repeat}
        if(wide.pan){flags.pan=wide.pan;delete flags.cut;delete flags.repeat}
        if(shifted){delete flags.repeat;delete flags.moving}
        if(region.follow&&!wide.cut)delete flags.cut;
        if(wide.moving)flags.moving=true;
      }
      // Record pixel evidence separately from a stalled decoder clock.
      // A repeat flag by itself is not permission to close a time gap.
      if(i>start&&flags.repeat&&!flags.cut&&!shifted)flags.duplicateOf=i-1;
      if(i>start&&!flags.cut&&Number.isFinite(flags.mediaTime)&&flags.mediaTime===raw[i-1].mediaTime)
        flags.repeat=true;
      const shift=translation?.(video,flags.moving&&!flags.pan&&!flags.cut&&!flags.repeat&&
        !flags.timingIssue&&Number.isFinite(flags.mediaTime)&&raw[i-1]?.track==='tracked'&&
        !raw[i-1].timingIssue&&flags.mediaTime>raw[i-1].mediaTime);
      if(flags.cut&&!guard){
        model.close();model=null;anchor=null;lost=0;
        model=await create();
      }
      let lm=null,source='full',recovered=[];
      if(flags.repeat&&prior?.lm){
        ({lm,source,recovered}=prior);
      }else{
        const pose=model.detectForVideo(canvas,Math.round(t*1000));
        lm=pose.landmarks[0]?.map(({x,y,visibility})=>({x,y,visibility}))??null;
        let ref=body(lm,w,h);
        if(!ref)lm=null;
        if(!ref||ref.size<.085*dim){
          // A wide shot may make the athlete too small in the detector input.
          // Reacquire around the last plausible torso, then near frame center.
          const still=await getStill();
          const focus=anchor||ref||middle;
          const span=focus.size?Math.min(dim,Math.max(.29*dim,7.2*focus.size)):.46*dim;
          const alt=crop(still,input,focus,span);
          const other=body(alt,w,h);
          if(other&&other.size>span*.065&&other.size<span*.32&&
             (!anchor||matches(anchor,other,1.35))&&(!ref||matches(ref,other,1.1))){
            lm=alt;ref=other;source='crop';
          }
        }else if([11,12].some(s=>visible(lm[s+4])&&lm[s+4].y<lm[s].y-.18*ref.size/h)&&
                 missingArmPoint(lm)){
          const still=await getStill(),a=crop(still,input,ref,ref.size*4.7);
          if(matches(ref,body(a,w,h),.25)&&canRecover(lm,a)){
            const b=crop(still,input,ref,ref.size*5.8);
            if(matches(ref,body(b,w,h),.25))recovered=recoverArms(lm,a,b,ref,w,h);
          }
        }
        if(ref){
          if(anchor&&!matches(anchor,ref,1.6))flags.breakTrack=true;
          anchor=ref;lost=0;
        }else if(++lost>=Math.ceil(hz*.23))anchor=null;
      }
      const ref=body(lm,w,h);
      const small=!!ref&&(ref.size<.075*Math.max(fullWidth,fullHeight)||ref.size<32);
      // Zoom helps reacquire the player, but does not add optical detail.
      // Suppress finger and foot-tip estimates on distant subjects.
      if(small)for(const k of [17,18,19,20,21,22,29,30,31,32])lm[k].unreliable=true;
      prior={lm,source,recovered};
      const box={x:dx/fullWidth,y:dy/fullHeight,width:w/fullWidth,height:h/fullHeight};
      if(guard){
        const candidate=describe(ctx,lm,w,h,dx,dy);
        const pan=flags.pan&&{x:flags.pan.x*fullWidth,y:flags.pan.y*fullHeight};
        let observations=null;
        if(!flags.cut&&!flags.repeat&&guard.probe(candidate,i-start)){
          verifier??=await create({runningMode:'IMAGE',numPoses:4,minPoseDetectionConfidence:.38});
          signal.throwIfAborted();
          observations=verifier.detect(canvas).landmarks.map(pts=>describe(ctx,pts,w,h,dx,dy)).filter(Boolean);
        }
        const status=guard(candidate,flags.cut,pan,{observations,repeat:flags.repeat,
          unsafe:!!(flags.moving||flags.breakTrack||flags.timingIssue||!Number.isFinite(flags.mediaTime))});
        if(guard.shirtCheck)flags.shirtCheck=guard.shirtCheck;
        flags.track=status;
        flags.trackId=status==='tracked'?guard.trackId:null;
        if(i===start)flags.selectionId=guard.trackId;
        if(guard.reassociated)flags.reassociated=true;
        if(i===start&&start>0)flags.breakTrack=true;
        if(status!=='tracked'){
          if(!interrupted)flags.breakTrack=true;
          interrupted=true;lm=null;prior=null;recovered=[];anchor=null;
        }else{
          if(interrupted)flags.breakTrack=true;
          interrupted=false;follow=candidate;
        }
        if(status!=='tracked'&&status!=='occluded'){
          raw.push({t,lm:null,...flags,source:'none'});
          for(let j=i+1;j<n;j++)raw.push({t:j/hz,lm:null,track:'stopped',trackId:null,source:'none'});
          progress(i+1,n,video,null,status,box);break;
        }
      }
      if(area&&lm)lm=lm.map(selection(fullWidth,box,fullHeight).project);
      if(shift&&lm&&!small&&flags.track==='tracked'&&!flags.breakTrack&&!flags.reassociated&&
         flags.trackId===raw[i-1].trackId){
        flags.translation=shift;
        const ref=body(lm,fullWidth,fullHeight);
        if(ref){
          const still=await getStill();
          const a=reviewCrop(still,video,ref,ref.size*4.7);
          const b=reviewCrop(still,video,ref,ref.size*5.8);
          const angles=checkAngles(lm,a,b,fullWidth,fullHeight);
          if(angles)flags.angleReview=angles;
        }
      }
      raw.push({t,lm,...flags,source:lm?source:'none',recovered,small,box:guard?box:undefined});
      if(guard)globalThis.TrackIdentity?.capture(raw,video);
      if(performance.now()-last>140||i===n-1){
        progress(i+1,n,area?video:canvas,lm,flags.track,box);last=performance.now();
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    return raw;
  }finally{model?.close();single?.close();verifier?.close()}
}
if(typeof module!=='undefined'&&module.exports)module.exports={selection,trackGuard,followBox,backgroundShift,smallTranslation,checkAngles,seekTime,frameAt};
else window.Pose={open,scan,identify,create,waitFor,seekTime,frameAt,presentedTime};
})();
