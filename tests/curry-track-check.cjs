// Offline diagnostic: keep the same first-frame crop for all three clips.
// Run with HZ=15 or HZ=30. No visual frames or keypoints are written to disk.
const path=require('node:path'),{chromium}=require('playwright'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const href=require('node:url').pathToFileURL(path.join(root,'index.html')).href;
const hz=+(process.env.HZ||30);
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
  const page=await browser.newPage();await page.context().setOffline(true);await page.goto(href);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  // Use an unattached local input, independent of any UI queue management.
  const picker=await page.evaluateHandle(()=>{const input=document.createElement('input');input.type='file';input.multiple=true;return input});
  await picker.setInputFiles(['一','二','三'].map(n=>path.resolve(root,'库里投篮'+n+'.mp4')));
  for(let i=0;i<3;i++){
   const report=await page.evaluate(async({i,hz,picker})=>{
     const file=picker.files[i],url=URL.createObjectURL(file);
     const v=await Pose.open(url),w=v.videoWidth,h=v.videoHeight;
     try{
       const roi={x:.32,y:.12,width:.34,height:.878,follow:true};
       const seed=await Pose.identify(v,roi);
       if(!seed)throw Error(file.name+' No torso visible at start');
       const raw=await Pose.scan(v,hz,new AbortController().signal,()=>{},roi,seed);
       const result=Motion.analyze(raw,w,h,'right');
       const stopped=raw.findIndex(f=>['switch','cut','lost','ambiguous'].includes(f.track));
       return {name:file.name,startX:seed.x/w,
         history:TargetPicker.audit(raw),
         invalid:raw.filter(f=>f.track==='tracked'?!f.lm||f.trackId!==seed.trackId:f.lm||f.trackId!==null).length,
         segments:result.segments.map(s=>s.start),
         pans:raw.filter(f=>f.pan&&f.moving).map(f=>f.t),
         stop:stopped<0?null:{t:raw[stopped].t,reason:raw[stopped].track},
         leaked:stopped>=0&&raw.slice(stopped).some(f=>f.lm),
         marks:result.shots.map(({release,moving,review})=>({release,moving,review}))};
     }finally{v.removeAttribute('src');v.load();URL.revokeObjectURL(url)}
   },{i,hz,picker});
   console.log(report);
   assert.ok(report.startX>.39&&report.startX<.62);
   assert.equal(report.leaked,false);
   assert.equal(report.invalid,0);
   assert.equal(report.history.ids.length,1);
   assert.ok(report.marks.length<=1);
   if(i<2){
     const time=[.8,22/15][i];
     assert.ok(report.pans.some(t=>Math.abs(t-time)<.04));
     assert.ok(!report.stop||report.stop.t>time);
     if(hz===30){
       assert.ok(report.segments.every(start=>start===0||start>time+.075));
       assert.equal(report.marks.length,1);
       assert.ok(Math.abs(report.marks[0].release-time)<.11);
     }
   }
   for(const shot of report.marks)assert.ok(shot.moving||shot.review,'a moving shot must not be treated as stable evidence');
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
