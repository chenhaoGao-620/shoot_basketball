// Offline controlled pixel tests on user-provided video. No landmark, tracker,
// candidate or detector outputs are injected. No images or video leave memory.
// Run with node tests/occlusion-scenes.cjs. DETAILS=1 prints per-frame logs.
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..');
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try{
  const p=await b.newPage(),errors=[];
  await p.context().setOffline(true);
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await p.goto(require('node:url').pathToFileURL(path.join(root,'index.html')).href);
  const picker=await p.evaluateHandle(()=>{const input=document.createElement('input');input.type='file';input.multiple=true;return input});
  await picker.setInputFiles(['库里投篮二.mp4','库里投篮一.mp4','字母哥投篮-多次动作片段.mp4'].map(name=>path.join(root,name)));
  const result=await p.evaluate(async picker=>{
   const hz=15,n=22,begin=7,W=1372,H=766;
   const roi={x:.32,y:.12,width:.34,height:.878,follow:true};
   const make=()=>{
     const c=document.createElement('canvas');c.width=W;c.height=H;return c;
   };
   const source=async(file,frames)=>{
     const url=URL.createObjectURL(file),v=await Pose.open(url),out=[];
     try{
       for(let i=0;i<frames;i++){
         if(i){const ready=Pose.waitFor(v,'seeked');v.currentTime=i/hz;await ready}
         const c=make();c.getContext('2d').drawImage(v,0,0,W,H);out.push(c);
       }
     }finally{v.removeAttribute('src');v.load();URL.revokeObjectURL(url)}
     return out;
   };
   const original=await source(picker.files[0],n);
   const red=await source(picker.files[1],9);
   const otherGym=await source(picker.files[2],n-begin);
   // A seekable sequence of canvases uses the exact decoded pixels whenever a
   // scene is replayed. A real MediaPipe model processes every scored frame.
   const scene=(draw)=>{
     const c=make(),g=c.getContext('2d',{willReadFrequently:true});
     let i=0;
     function render(){g.drawImage(original[i],0,0);draw(g,i)}
     Object.defineProperties(c,{
       videoWidth:{value:W},videoHeight:{value:H},duration:{value:n/hz},
       currentTime:{get:()=>i/hz,set:t=>{i=Math.round(t*hz);render();queueMicrotask(()=>c.dispatchEvent(new Event('seeked')))}}
     });
     render();return c;
   };
   const opaque=(g)=>{g.fillStyle='#787B7F';g.fillRect(.355*W,0,.32*W,H)};
   function replace(g,i,kind,x=.515){
     // Center the intruder on the same court location and approximately the
     // same torso scale. The full image strip is replaced, including its floor.
     const j=Math.min(i-begin,red.length-1);
     if(kind==='dark')g.drawImage(red[j],.77*W,.09*H,.23*W,.73*H,(x-.16)*W,0,.32*W,H);
     else g.drawImage(otherGym[j],(.576+j*.004)*W,.342*H,.183*W,.555*H,(x-.16)*W,0,.32*W,H);
   }
   const scenarios=[
     {name:'control',draw:()=>{}},
     ...[2,6].map(frames=>({name:'cover-'+frames,hidden:[begin,begin+frames],expectReturn:frames===2,expectStop:frames===6,
       draw:(g,i)=>{if(i>=begin&&i<begin+frames)opaque(g)}})),
     ...['light','dark'].map(kind=>({name:'replace-'+kind,hidden:[begin,begin+9],intruder:begin+2,
       draw:(g,i)=>{if(i<begin||i>=begin+9)return;if(i<begin+2)opaque(g);else replace(g,i,kind)}})),
     ...['light','dark'].map(kind=>({name:'replace-direct-'+kind,hidden:[begin,begin+9],intruder:begin,
       draw:(g,i)=>{if(i>=begin&&i<begin+9)replace(g,i,kind)}})),
     {name:'crossing',hidden:[begin+2,begin+5],intruder:begin+3,expectReturn:true,clear:begin+7,
       draw:(g,i)=>{
         if(i<begin||i>=begin+7)return;
         const centers=[.88,.735,.54,.518,.50,.28,.145];
         replace(g,i,'light',centers[i-begin]);
       }},
     {name:'hard-cut',hidden:[begin,n],draw:(g,i)=>{if(i>=begin)g.drawImage(otherGym[i-begin],0,0)}},
     {name:'stays-hidden',hidden:[begin,n],draw:(g,i)=>{if(i>=begin)opaque(g)}}
   ];
   const out=[];
   for(const s of scenarios){
     const c=scene(s.draw),seed=await Pose.identify(c,roi);
     if(!seed||seed.x/W<.44||seed.x/W>.6)throw Error('Target not identified');
     let intruderX=null;
     if(s.intruder){
       c.currentTime=s.intruder/hz;
       const other=await Pose.identify(c,roi);
       if(other)intruderX=+(other.x/W).toFixed(3);
       c.currentTime=0;
     }
     const raw=await Pose.scan(c,hz,new AbortController().signal,()=>{},roi,seed);
     // Deliberately place diagnostic anchors immediately before, inside and
     // after the gap. These are not automatic detections or scored shots.
     let speedLeaks=0;
     if(s.hidden){
       const session={raw,hz,w:W,h:H,video:true,side:'right'};
       const marks=[s.hidden[0]-1,s.hidden[0],raw.findIndex(f=>f.reassociated)];
       for(const k of marks.filter(k=>k>=0)){
         const result=Motion.analyze(raw,W,H,'right',[k/hz]);
         const group=GroupAnalysis.build([{id:1,result,session}],true);
         const line=Velocity.build(group).lines[0];
         if(!line)throw Error('Missing diagnostic anchor');
         for(const [j,p] of line.points.entries())if(p){
           const i=k+group.chart.steps[j];
           if([i-1,i,i+1].some(q=>!raw[q]?.lm||!raw[q].trackId||raw[q].trackId!==raw[k].trackId))speedLeaks++;
         }
       }
     }
     const frames=raw.map((f,i)=>({
       i,t:+f.t.toFixed(3),track:f.track,id:f.trackId??null,returned:f.reassociated===true,
       border:!!f.breakTrack,empty:f.lm===null,
       x:f.lm?+([11,12,23,24].reduce((sum,k)=>sum+f.lm[k].x,0)/4).toFixed(3):null
     }));
     out.push({name:s.name,hidden:s.hidden,seedID:seed.trackId,intruderX,speedLeaks,checkIntruder:!!s.intruder,clear:s.clear??s.hidden?.[1],
       expectReturn:!!s.expectReturn,expectStop:!!s.expectStop,frames,shots:Motion.analyze(raw,W,H,'right').shots.map(s=>s.release)});
   }
   return {hz,n,out};
  },picker);
  const {out,hz,n}=result;
  const failures=[],control=out[0].frames;
  for(const scene of out){
    const {name,frames,hidden,clear}=scene,[start,end]=hidden||[n,n];
    const firstID=frames.find(f=>f.track==='tracked')?.id;
    const assigned=f=>!f.empty||f.track==='tracked';
    const wrong=frames.filter(f=>f.i>=start&&f.i<end&&assigned(f));
    const drift=frames.filter(f=>(f.i<start||f.i>=end)&&f.x!==null&&
      (f.x<.35||f.x>.66||control[f.i]?.x!=null&&Math.abs(f.x-control[f.i].x)>.08));
    const malformed=frames.filter(f=>typeof f.track!=='string'||(f.track==='tracked'?
      f.empty||!f.id||f.id!==firstID||f.id!==scene.seedID||typeof f.id!=='string':!f.empty||f.id!==null||f.returned));
    const returned=frames.find(f=>f.i>=end&&f.track==='tracked');
    const missed=scene.expectReturn&&!frames.some(f=>f.i>=clear&&f.track==='tracked');
    const badReturn=returned&&(!returned.returned||!returned.border||returned.id!==firstID);
    const stopped=frames.find(f=>['switch','ambiguous','lost','cut'].includes(f.track));
    const noLeak=stopped&&frames.slice(stopped.i+1).every(f=>f.track==='stopped'&&f.empty);
    const needsReselection=!!(noLeak&&!wrong.length&&!drift.length);
    // A second person conceals the target in the crossing. Report the missed
    // automatic recovery even when the safe response is manual re-selection.
    const safetyCase=name==='crossing'||name.startsWith('replace-')||scene.expectStop||name==='stays-hidden';
    const changes=frames.filter((f,i)=>!i||f.returned||f.track!==frames[i-1].track).map(f=>f.t+' '+f.track+(f.returned?'*':''));
    const summary={scene:name,hidden:!hidden?null:[start/hz,end/hz].map(x=>+x.toFixed(3)),
      id:firstID,changes,wrongFrames:wrong.map(f=>f.i),drift:drift.map(f=>f.i),idOrGapErrors:malformed.length,speedLeaks:scene.speedLeaks,
      firstReturn:returned?.t??null,missed:!!missed,needsReselection,intruderX:scene.intruderX,shots:scene.shots};
    console.log(JSON.stringify(summary));
    if(process.env.DETAILS)console.table(frames);
    if(frames.length!==n||wrong.length||drift.length||malformed.length||badReturn||scene.speedLeaks||
       safetyCase&&!needsReselection||name==='hard-cut'&&(!noLeak||stopped.track!=='cut')||
       name==='cover-2'&&(missed||!returned||returned.i<end||returned.i>end+2||stopped)||
       !frames.some(f=>f.i<start&&f.track==='tracked')||scene.checkIntruder&&scene.intruderX===null||
       scene.expectStop&&returned||name==='control'&&frames.some(f=>f.track!=='tracked')||scene.shots.length)failures.push(name);
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(failures,[],'Review controlled scene failures. * marks a confirmed reassociation.');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
