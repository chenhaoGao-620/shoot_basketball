// End-to-end use of actual local clips. The optional snapshot file is for diagnostics.
const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
 const p=await browser.newPage({viewport:{width:1350,height:900}});
 const err=[];p.on('pageerror',e=>{err.push(e.message);console.log('Page error',e.message)});p.on('request',r=>{if(/^https?:/.test(r.url()))err.push(r.url())});
 await p.context().setOffline(true);await p.goto(require('url').pathToFileURL(path.join(root,'index.html')).href);
 const names=[...'一二三'].map(n=>path.join(root,'库里投篮'+n+'.mp4'));
 await p.click('#groupOpen');await p.setInputFiles('#groupFiles',names.slice(0,2));
 await p.waitForSelector('.g-item:nth-child(2)');
 await p.setInputFiles('#groupFiles',[names[1],names[2]]);
 await p.waitForSelector('.g-item:nth-child(3)');
 assert.match(await p.innerText('#groupMessage'),/重复/);
 await p.selectOption('#groupHz',process.env.HZ||'30');
 await p.click('#groupPrepare');
 for(let i=0;i<3;i++){
   console.log('Preview',i,await p.innerText('#title'),await p.innerText('#targetNote'));
   await p.waitForSelector('#regionSeek:enabled',{timeout:6000});
   assert.match(await p.innerText('#filename'),new RegExp('库里投篮'+'一二三'[i]));
   if(process.env.CENTER)await p.selectOption('#region','center');
   else{
     const r=await p.locator('#roiCanvas').boundingBox();
     const move=(x,y)=>p.mouse.move(r.x+r.width*x,r.y+r.height*y,{steps:6});
     await move(.32,.12);await p.mouse.down();await move(.66,.998);await p.mouse.up();
   }
   await p.click('#identify');
   await p.waitForFunction(()=>!document.querySelector('#start').disabled||document.querySelector('#targetNote').dataset.kind==='warn',null,{timeout:19000});
   if(await p.isDisabled('#start'))throw Error(await p.innerText('#targetNote'));
   if(process.env.SNAP)await p.locator('#roiCanvas').screenshot({path:'tools/'+process.env.SNAP+'-seed'+i+'.jpg'});
   await p.click('#start');
 }
 await p.click('#groupStart');
 await p.waitForSelector('#groupOutput:not([hidden])',{timeout:150000});
 console.log(await p.innerText('#groupList'),await p.innerText('#groupVerdict'));
 const dump=async()=>{
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#groupJson')]);
  return JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
 };
 const d=await dump();
 assert.equal(d.curveQuality.trials.length,d.rows.length);
 for(const [i,t] of d.curveQuality.trials.entries()){
   const count=series=>series.lines[i].points.filter(p=>Number.isFinite(p?.right.elbow)).length;
   assert.equal(t.values.right.elbow.angles,count(d.chart));
   assert.equal(t.values.right.elbow.angular,count(d.frameAngularVelocity));
   assert.equal(t.values.right.elbow.movement,count(d.frameRelativeSpeed));
 }
 if(process.env.QUALITY_SUMMARY)console.log('QUALITY',JSON.stringify(d.curveQuality));
 assert.ok(!await p.locator('#groupDetails').evaluate(el=>el.open));
 assert.equal(d.angularVelocity.lines.length,d.rows.length);
 assert.ok(d.relativeSpeed.lines.every(l=>l.points.every(t=>t===null)));
 console.log('rows',d.rows.map(r=>[r.clipId,r.localIndex,r.shot.release,r.shot.quality,r.shot.moving,r.shot.review,r.reason]));
 assert.equal(d.sources.length,3);
 assert.ok(d.sources.every(c=>c.trackHistory.ids.length===1));
 assert.equal(new Set(d.sources.map(c=>c.trackHistory.ids[0])).size,3);
 assert.ok(d.rows.every(row=>row.shot.trackId===d.sources[row.clipId-1].trackHistory.ids[0]));
 assert.ok(d.sources.every(c=>c.duration>0),'all three videos decoded');
 assert.equal(d.chart.lines.length,d.rows.length);
 for(const [i,c] of d.sources.entries()){
   if(!c.tracking?.stopped)continue;
   await p.click('.g-item:nth-child('+(i+1)+') [data-act="interrupt"]');
   await p.waitForFunction(t=>Math.abs(document.querySelector('#groupVideo').currentTime-t)<.0121&&!document.querySelector('#groupVideo').seeking,c.tracking.time);
   assert.match(await p.innerText('#groupTime'),/没捕捉到/);
   assert.ok(await p.isDisabled('#groupSave'));
 }
 assert.ok(d.metrics.every(m=>m.mean===null&&m.variance===null));
 if(process.env.SNAP){
   fs.writeFileSync('tools/'+process.env.SNAP+'.json',JSON.stringify(d));
   await p.locator('#groupQueue').screenshot({path:'tools/'+process.env.SNAP+'-list.jpg'});
   if(d.rows.length)await p.locator('#groupChart').screenshot({path:'tools/'+process.env.SNAP+'-chart.jpg'});
 }
 if(d.rows.length){
   await p.fill('#groupHeight','180');await p.press('#groupHeight','Tab');
   for(let j=0;j<3;j++){
     await p.selectOption('#groupScale .scale-clip',String(j+1));
     await p.click('#groupScale .calibrate');await p.waitForSelector('#calPlay:enabled');
     console.log('Calibration preview',j,await p.innerText('#calNote'),await p.innerText('#calTime'));
     if(process.env.SNAP)await p.locator('#calCanvas').screenshot({path:'tools/'+process.env.SNAP+'-cal'+j+'.jpg'});
     await p.click('#calCancel');
   }
   await p.click('#groupChart [data-quantity="linear"]');
   assert.equal(await p.locator('#groupChart [data-line] circle').count(),0);
   await p.click('#groupChart [data-quantity="speed"]');
   await p.click('#groupDetails summary');assert.ok(await p.isVisible('#groupSpeedDetails .speed-data'));
   await p.click('#groupDetails summary');
   assert.equal(await p.locator('#groupChart [data-line]').count(),14*d.rows.length);
   await p.check('#groupConfirm');const judged=await dump();
   if(judged.indices.length<3)assert.ok(judged.metrics.every(m=>m.mean===null&&m.variance===null));
   for(const r of d.rows){
     const button=p.locator('#groupTable [data-row="'+r.index+'"]');
     await button.scrollIntoViewIfNeeded();
     await button.click();
     await p.waitForFunction(t=>Math.abs(document.querySelector('#groupVideo').currentTime-t)<.002&&!document.querySelector('#groupVideo').seeking,r.shot.release,{timeout:5000}).catch(async e=>{
       console.error('Playback seek',r.clipId,r.shot.release,await p.locator('#groupVideo').evaluate(v=>[v.currentTime,v.seeking,v.readyState]),await p.innerText('#groupTime'));
       throw e;
     });
     assert.ok((await p.innerText('#groupPlaybackTitle')).includes(path.basename(names[r.clipId-1])));
     if(process.env.SNAP)await p.locator('.g-video').screenshot({path:'tools/'+process.env.SNAP+'-mark'+r.index+'.jpg'});
   }
   await p.click('#groupRemoveMark');assert.equal((await dump()).rows.length,d.rows.length-1);
   await p.click('#groupAuto');assert.equal((await dump()).rows.length,d.rows.length);
 }
 if(!process.env.CENTER&&(!process.env.HZ||process.env.HZ==='30')){
   const two='.g-item:nth-child(2) ';
   await p.click(two+'[data-act=prepare]');
   await p.waitForFunction(()=>document.querySelector('#regionTime').textContent.startsWith('1.63'));
   // A partial torso in the correct final frame can fail a fresh detection.
   // Never turn a failed reselection into an identity decision.
   await p.click('#identify');
   await p.waitForFunction(()=>!document.querySelector('#start').disabled||document.querySelector('#targetNote').dataset.kind==='warn');
   const found=await p.isEnabled('#start');
   console.log('Review of final decoded sample',found,await p.innerText('#targetNote'));
   if(found){
     assert.ok(await p.isVisible('#identityReview'));
     await p.click('[data-decision=unknown]');await p.click('#start');await p.click('#groupStart');
     await p.waitForSelector('#groupOutput:not([hidden])',{timeout:60000});
   }else{
     assert.ok(await p.isHidden('#identityReview'));
     await p.click('#close');
   }
   const after=await dump(),history=after.sources[1].trackHistory;
   if(found){
     assert.equal(history.identityReviews[0].decision,'unknown');
     // A single-frame detection does not establish a second tracked segment.
     const review=history.identityReviews[0];
     assert.equal(history.identityGroups.length,review.active?2:1);
     assert.ok(!history.identityGroups.some(group=>group.includes(review.from.id)&&group.includes(review.to.id)));
     assert.equal(history.identityGroups.some(group=>group.includes(review.to.id)),review.active);
     assert.equal(history.identityReviews[0].linked,false);
     await p.click(two+'[data-act=identity]');
     await p.waitForSelector('#identityLog canvas');await p.click('#close');
   }else{
     assert.equal(history.identityReviews.length,0);
     assert.equal(history.identityGroups.length,1);
   }
   assert.deepEqual(after.rows.map(r=>r.shot.release),d.rows.map(r=>r.shot.release));
 }
 await p.setViewportSize({width:390,height:854});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow');
 await p.click('#groupBack');assert.ok(await p.isVisible('#single'));
 await p.click('#groupOpen');assert.equal(await p.locator('.g-item').count(),3);
 assert.deepEqual(err,[]);console.log('Group integration OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
