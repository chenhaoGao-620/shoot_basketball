// One real video, offline, separate browser. Do not touch prior exports.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'..');
const file=process.argv[2]||path.join(require('node:os').homedir(),'Downloads','free_throw_01.mp4');
const out=path.join(root,'verification','free-throw-follow');
const snap=!!process.env.FLOW_SNAP;
const save=(file,content)=>{if(snap){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,file),content)}};
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
   const p=await browser.newPage({viewport:{width:1360,height:920}}),errors=[];
   await p.context().setOffline(true);
   p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
   await p.goto(require('node:url').pathToFileURL(path.join(root,'index.html')).href);
   await p.click('#upload');await p.setInputFiles('#file',file);await p.waitForSelector('#regionSeek:enabled');
   await p.selectOption('#hz','30');await p.selectOption('#side','right');
   const r=await p.locator('#roiCanvas').boundingBox();
   const move=(x,y)=>p.mouse.move(r.x+x*r.width,r.y+y*r.height,{steps:6});
   await move(.7812662331,.5456444141);await p.mouse.down();await move(.9315353128,.9928229665);await p.mouse.up();
   await p.click('#identify');await p.waitForSelector('#start:enabled');await p.click('#start');
   await p.waitForSelector('dialog[open]',{state:'hidden',timeout:90000});
   const host=p.locator('#shotChart'),scope=host.locator('.sc-scope');
   const set=async q=>{await host.locator('[data-quantity='+q+']').click();await p.mouse.move(1,1)};
   const screen=async name=>{if(snap)save(name,await host.screenshot({animations:'disabled'}))};
   const panel=i=>host.locator('[data-panel="'+i+'"] [data-line="0"]');
   const count=i=>panel(i).locator('circle').count();
   assert.equal(await scope.inputValue(),'flow');
   await host.locator('.sc-clock').selectOption('second');
   assert.match(await host.innerText(),/1.5/);assert.equal(await count(10),67);
   await host.locator('.sc-clock').selectOption('frame');
   console.log('Flow',await host.locator('.flow-ribbon').innerText());
   assert.match(await host.innerText(),/起跳离地时刻无法确认/);
   assert.equal(await count(10),67);assert.equal(await count(2),41);
   assert.equal(await panel(2).locator('[data-caution]').count(),4);
   assert.equal(((await panel(10).locator('path').first().getAttribute('d')).match(/M/g)||[]).length,1);
   await screen('angular.png');
   await set('angle');assert.equal(await count(10),71);assert.equal(await count(2),45);await screen('angles.png');
   await set('linear');assert.equal(await count(8),67);assert.equal(await count(2),41);assert.match(await host.innerText(),/躯干长\/帧/);
   await screen('movement.png');
   await set('speed');await host.locator('.flow-proof summary').click();
   await p.waitForFunction(()=>document.querySelectorAll('.flow-card').length&&
     !document.querySelector('.flow-card canvas:not([data-decoded])'),null,{timeout:9000});
   const cards=await host.locator('.flow-card').evaluateAll(els=>els.map(e=>[+e.dataset.sample,+e.querySelector('canvas').dataset.decoded]));
   console.log('Frame times',cards);for(const [i,t] of cards)assert.ok(Math.abs(i/30-t)<.00001);
   if(snap)for(const i of new Set(cards.map(v=>v[0]))){
     const b64=await host.locator('.flow-card[data-sample="'+i+'"] canvas').first().evaluate(cv=>cv.toDataURL('image/jpeg',.96).split(',')[1]);
     save('frame-'+i+'.jpg',Buffer.from(b64,'base64'));
   }
   if(snap)save('issues.png',await host.locator('.flow-proof').screenshot({animations:'disabled'}));
   for(const i of [22,24,27,28,33,34,35,36,48,49,51,66,81,91,94,95,96]){
     await host.locator('.flow-card[data-sample="'+i+'"]').first().click();
     assert.ok(Math.abs(+await p.inputValue('#seek')-i/30)<.001);
   }
   await host.locator('.flow-proof summary').click();
   await p.click('#reportToggle');
   const details=p.locator('#singleSpeedDetails');
   await details.locator('.speed-joint').selectOption('knee');
   async function download(b){
     const [d]=await Promise.all([p.waitForEvent('download'),b.click()]);
     return fs.readFileSync(await d.path(),'utf8');
   }
   const csv=await download(details.locator('.speed-csv'));
   save('right-knee.csv',csv);
   const rows=csv.split(/\r?\n/);assert.equal(rows.length,76);assert.match(rows[0],/°\/帧/);
   assert.match(await details.locator('.speed-summary').innerText(),/67 \/ 73/);
   await details.locator('.speed-joint').selectOption('elbow');
   const elbowCSV=await download(details.locator('.speed-csv'));
   save('right-elbow.csv',elbowCSV);
   const elbowRows=elbowCSV.split(/\r?\n/).slice(1).map(row=>row.split(','));
   assert.deepEqual(elbowRows.filter(r=>r[18]).map(r=>+r[17]),[35,36,77,78]);
   for(const id of ['#table','#metrics','#stageList'])assert.match(await p.innerText(id),/900–967/);
   assert.match(await p.innerText('#table'),/41 \/ 75/);
   assert.match(await p.innerText('#stageList'),/1.267 秒可见持续伸膝/);
   assert.doesNotMatch(await p.innerText('#stageList'),/膝伸展起势没捕捉到/);
   await p.click('#stageList [data-stage="2"]');
   assert.ok(Math.abs(+await p.inputValue('#seek')-38/30)<.001);
   await p.click('#export');
   const trialAngles=await download(p.locator('#frameCsv'));
   save('joint-angles.csv',trialAngles);
   const angleRows=trialAngles.split(/\r?\n/).slice(1).map(x=>x.split(','));
   assert.equal(angleRows.length,75);assert.equal(angleRows[11][2],'');assert.equal(+angleRows[12][2],59.4084);
   const allAngles=await download(p.locator('#rawFrameCsv'));assert.equal(allAngles.split(/\r?\n/).length,145);
   const trials=await download(p.locator('#shotsCsv'));
   save('action.csv',trials);assert.match(trials,/,900,967,41,75,67,41,73,/);
   const d=JSON.parse(await download(p.locator('#json')));await p.click('#close');
   const quality=d.curveQuality.trials[0];
   assert.equal(quality.values.right.elbow.angles,45);
   assert.equal(quality.values.right.elbow.angular,41);
   assert.equal(quality.values.right.knee.angular,67);
   assert.deepEqual(quality.values.right.knee.gaps,[[91,94,'lost']]);
   if(process.env.QUALITY_SUMMARY)console.log('QUALITY',JSON.stringify(d.curveQuality));
   assert.deepEqual(d.shots[0].tempoRangeMs,[900,967]);
   assert.deepEqual(d.stages.evidence[0].values.tempo,[900,967]);
   assert.equal(d.shots[0].quality,41/75);
   assert.equal(d.shots[0].peaks.elbow,-67);
   assert.equal(d.stages.evidence[0].values.timing,null);
   await p.click('#peaks button[data-j="elbow"]');
   assert.ok(Math.abs(+await p.inputValue('#seek')-49/30)<.001);
   assert.equal(d.activeWindow,'flow');assert.equal(d.frameAngularVelocity.steps.length,75);
   const base=d.frameAngularVelocity.lines[0].points.filter(p=>Number.isFinite(p?.right.knee)).length;
   assert.equal(base,67);
   const build=require('../shot-flow').build;
   for(const alter of [
     raw=>{raw[30].reassociated=false;raw[30].breakTrack=true},raw=>raw[30].cut=true,raw=>raw[26].trackId='other',
     raw=>raw[28].track='ambiguous',raw=>raw[25].moving=true,
     raw=>{for(let i=0;i<27;i++)raw[i].lm[27].visibility=.2},
     raw=>{for(let i=15;i<37;i++)for(const k of [23,24])raw[i].lm[k].y=raw[20].lm[k].y}
   ]){
     const raw=structuredClone(d.raw);alter(raw);
     const q=build({id:1,session:{raw,w:d.w,h:d.h,hz:30,side:'right',video:true},result:d});
     assert.equal(q?.flow.events.onset??null,null,'insufficient evidence must not yield squat onset: '+alter);
   }
   const {flow,angular,movement,chart}=d.shotFlow;
   assert.deepEqual([flow.first,flow.last],[22,96]);
   for(const series of [angular,movement]){
     const points=series.lines[0].points;
     assert.equal(points[0],null);assert.equal(points.at(-1),null);
   }
   console.log('Events',flow);
   assert.deepEqual(flow.events,{onset:[22,24],bottom:36,rise:38,takeoff:null,release:51});
   assert.equal(flow.gap,null);assert.equal(flow.partial,true);
   const tail=flow.action.follow;
   assert.equal(tail.planned,45);assert.equal(tail.observed,41);
   assert.deepEqual(tail.gaps,[{start:91,end:94,reason:'球员未确认'}]);
   assert.deepEqual(tail.resumed,[95]);
   assert.equal(tail.angular.elbow,24);assert.equal(tail.angular.knee,38);
   assert.ok(Number.isFinite(chart.lines[0].points[95-22].right.knee));
   for(let i=90;i<=96;i++){
     if(i>=91&&i<=94)assert.equal(chart.lines[0].points[i-22],null);
     assert.equal(angular.lines[0].points[i-22],null);
     assert.equal(movement.lines[0].points[i-22],null);
   }
   assert.ok(Number.isFinite(angular.lines[0].points[51-22].right.knee));
   console.log('Arm readings', [66,75,78,79,80,81,90].map(i=>[i,d.raw[i].small,...[12,14,16].map(k=>d.raw[i].lm[k]?.visibility?.toFixed(3))]));
   // Truncate an in-memory copy of the measured samples at #70. Neither the
   // metadata nor a second, longer clip may supply the missing #71–96.
   const realClip=(id,raw)=>({id,session:{raw,w:d.w,h:d.h,side:d.side,video:true,hz:30,duration:raw.length/30},
     result:require('../analysis').analyze(raw,d.w,d.h,d.side,[51/30])});
   const short=realClip(1,d.raw.slice(0,71)),full=realClip(2,d.raw);
   const limited=build(short);
   assert.equal(limited.flow.post.observed,19);
   assert.deepEqual(limited.flow.post.gaps,[{start:71,end:96,reason:'视频不足'}]);
   assert.deepEqual(limited.flow.action.durationMs,[900,967]);
   const grouped=require('../group-analysis').build([short,full]);
   for(const [data,index] of [[limited,0],[{chart:grouped.chart,angular:require('../velocity').build(grouped,true),
       movement:require('../linear').build(grouped,[short,full],null,true)},0]]){
     const at70=data.chart.steps.indexOf(19);
     assert.ok(Number.isFinite(data.chart.lines[index].points[at70].right.knee));
     assert.equal(data.chart.lines[index].points.slice(at70+1).length,26);
     assert.ok(data.chart.lines[index].points.slice(at70+1).every(x=>x===null));
     for(const series of [data.angular,data.movement])assert.ok(series.lines[index].points.slice(at70).every(x=>x===null));
   }
   assert.ok(Number.isFinite(grouped.chart.lines[1].points[grouped.chart.steps.indexOf(30)].right.knee));
   console.log('Short single and group padding OK');
   // A real absence still splits both traces. Restore the old missing samples
   // in a test copy and check that no values are interpolated or re-used.
   const untracked=structuredClone(d.raw);
   for(let i=27;i<=29;i++)untracked[i]={t:i/30,track:'occluded',lm:null,trackId:null,breakTrack:i===27};
   Object.assign(untracked[30],{breakTrack:true,reassociated:true});
   const split=build({id:1,session:{raw:untracked,w:d.w,h:d.h,hz:30,side:'right',video:true},
     result:require('../analysis').analyze(untracked,d.w,d.h,d.side)});
   assert.deepEqual(split.flow.gap,[27,29]);assert.equal(split.flow.partial,true);
   assert.equal(split.flow.action.durationMs,null);
   for(let i=26;i<=30;i++)for(const k of ['angular','movement'])assert.equal(split[k].lines[0].points[i-split.flow.first],null);
   assert.ok(angular.statistics.right.knee.every(v=>v.mean===null&&v.variance===null));
   const ref=movement.lines[0].torsoPixels;
   const pos=(i,id)=>['x','y'].map((k,j)=>{
     const l=d.raw[i].lm;return (l[id][k]-(l[23][k]+l[24][k])/2)*(j?d.h:d.w);
   });
   const all=[['采样帧（从0起）','解码秒','相对标记帧','球员跟踪','右膝角 °','右膝角速度 °/帧','右膝相对移动 躯干长/帧','左膝角 °','左膝角速度 °/帧','左膝相对移动 躯干长/帧','右肘角速度 °/帧']];
   for(let j=0;j<chart.steps.length;j++){
     const i=j+flow.first,raw=d.raw[i],row=rows[j+1].split(','),a=angular.lines[0].points[j],m=movement.lines[0].points[j];
     const angles=chart.lines[0].points;
     assert.equal(+row[17],i);assert.equal(+row[14],i-51);
     if(i>=26&&i<=30){
       assert.equal(raw.trackId,'P001');assert.ok(raw.lm&&!raw.reassociated&&!raw.repeat&&!raw.breakTrack);
       assert.ok(Number.isFinite(a.right.knee)&&Number.isFinite(m.right.knee)&&row[7]!=='');
       assert.ok(Math.abs(raw.mediaTime-i/30)<1e-5);
     }
     if(i===27||i===28)assert.deepEqual(raw.shirtCheck,{patches:10,verified:10,total:15,referenceFrames:3});
     if(i<35)assert.ok(!Number.isFinite(a?.right.elbow)&&!Number.isFinite(m?.right.elbow));
     if(i===33){assert.equal(angles[j].right.elbow,null);assert.ok(raw.small&&raw.lm[16].visibility<.6)}
     if(i===34||i===35){
       assert.ok(raw.lm[14].visibility>=.5&&raw.lm[14].visibility<.6);
       assert.equal(angles[j].rightElbowCaution,true);
       assert.ok(Math.abs(angles[j].right.elbow-(i===34?59.408:60.447))<.01);
       assert.equal(angles[j].right.shoulder,null);assert.equal(angles[j].right.wrist,null);
     }
     if(i===35||i===36){
       assert.ok(a.rightElbowCaution&&m.rightElbowCaution);
       assert.ok(Math.abs(a.right.elbow-(angles[j+1].right.elbow-angles[j-1].right.elbow)/2)<1e-8);
       assert.equal(+elbowRows[j][7],a.right.elbow);
     }
     if(Number.isFinite(a?.right.knee))assert.equal(+row[7],a.right.knee);else assert.equal(row[7],'');
     const record=[i,raw.mediaTime,i-51,raw.trackId||'没捕捉到'];
     for(const side of ['right','left']){
       const k=a?.[side].knee,speed=m?.[side].knee;
       if(Number.isFinite(k))assert.ok(Math.abs(k-(angles[j+1][side].knee-angles[j-1][side].knee)/2)<1e-8);
       if(Number.isFinite(speed)){
         const id=side==='right'?26:25,x=pos(i-1,id),y=pos(i+1,id);
         assert.ok(Math.abs(speed-Math.hypot(x[0]-y[0],x[1]-y[1])/2/ref)<1e-8);
       }
       record.push(angles[j]?.[side].knee,k,speed);
     }
     all.push([...record,a?.right.elbow]);
   }
   save('record.csv','\uFEFF'+all.map(r=>r.map(x=>x??'').join(',')).join('\r\n'));
   await scope.selectOption('window');assert.equal(await count(2),28);
   assert.ok(await host.locator('.flow-proof').isHidden());
   await scope.selectOption('flow');assert.equal(await count(10),67);
   await p.setViewportSize({width:390,height:850});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.deepEqual(errors,[]);console.log('Flow UI and CSV OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
