// Offline regression on the user-provided clip. No network or persistent frame export.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const file=path.resolve(__dirname,'../王师傅运球急停跳投-片段.mp4');
const home=require('node:url').pathToFileURL(path.resolve(__dirname,'../index.html')).href;
const hz=Number(process.env.HZ||30);
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try{
  const p=await b.newPage({viewport:{width:1360,height:950}});
  await p.context().setOffline(true);
  const errors=[],external=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())});
  const preview=async name=>{if(process.env.PREVIEW)await p.screenshot({path:'tools/'+name+'.png'})};
  const report=async()=>{
    await p.click('#export');
    const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#json')]);
    const result=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
    await p.click('#close');return result;
  };
  await p.goto(home);await p.click('#upload');await p.setInputFiles('#file',file);await p.selectOption('#hz',String(hz));
  await require('./choose-target.cjs')(p,'full',1/3);await p.waitForFunction(()=>!document.querySelector('dialog').open||document.getElementById('error')?.textContent,null,{timeout:160000});
  if(await p.locator('#error').count())throw Error(await p.innerText('#error'));
  await p.waitForTimeout(400);await preview('real');
  assert.equal(await p.isVisible('#report'),false);
  assert.equal(await p.innerText('#verdict'),'暂时无法判断');
  assert.match(await p.innerText('#why'),/右肘、右腕/);
  await p.click('#quickReview');await p.click('#unchanged');
  await p.click('#reportToggle');
  console.log(await p.innerText('#meta'),await p.innerText('#notice'),await p.innerText('#metrics'),await p.innerText('#tipCopy'));
  const data=await report(),s=data.shots[0];
  console.log('pose samples',data.raw.filter(r=>r.lm).length,'/',data.raw.length,'recovered via crop',data.raw.filter(r=>r.source==='crop').length);
  console.log('cuts',data.segments.filter(x=>x.cut).map(x=>x.start),'marks',data.shots.map(x=>x.release));
  assert.equal(data.shots.length,1);
  assert.equal(data.overview.state,'unknown');
  assert.equal(data.stages.total,0);
  assert.equal(data.stages.phases.length,6);
  assert.match(data.stages.phases[3].observation,/右肘 没捕捉到，左肘 \d+/);
  assert.match(data.stages.phases[2].observation,/机位移动/);
  assert.ok(data.stages.metrics.every(m=>m.valid===0&&m.median===null));
  assert.equal(await p.locator('#stageList article').count(),6);
  assert.equal(await p.locator('#sampleCounts tr').count(),9);
  assert.equal(await p.isVisible('#sameConditions'),false);
  await p.click('[data-stage="1"]');
  assert.ok(Math.abs(Number(await p.inputValue('#seek'))-s.load)<.01);
  await p.click('[data-stage="4"]');
  assert.equal(data.hz,hz);
  // User selected the continuous middle segment after the title cut.
  assert.ok(data.raw.filter(f=>f.t<1/3).every(f=>!f.lm));
  assert.ok(data.trackingWarning?.stopped);
  assert.equal(s.candidate,true);assert.equal(s.assist,true);assert.equal(s.review,true);
  assert.ok(s.release>=1.70&&s.release<=1.77);
  assert.equal(s.elbow,null);assert.equal(s.peaks.elbow,null);
  assert.ok(data.tips.some(t=>t.key==='knee'));
  assert.ok(data.raw.filter(r=>r.t>=3.6).every(r=>!r.lm));
  assert.ok(data.raw.filter(r=>r.small).every(f=>f.lm[17].x===null&&f.lm[32].y===null));
  assert.ok(data.raw.some(r=>r.moving));
  const motion=require('../analysis.js');
  // These are windows from the same tracked sequence, not independent trials.
  for(const [a,b,count] of [[0,1.30,0],[1.1,2.3,1],[1.92,3.55,0],[2.5,4.3,0],[3.57,5.27,0]]){
    const rows=data.raw.filter(f=>f.t>=a&&f.t<=b);
    const part=motion.analyze(rows,data.w,data.h);
    console.log('window',a,b,part.shots.map(s=>s.release));
    assert.equal(part.shots.length,count);
  }
  assert.equal(data.jointCoverage.length,22);
  console.log('coverage',data.jointCoverage.map(p=>p.id+'='+p.tracked).join(' '));
  assert.equal(await p.locator('#bodyMatrix .cell').count(),22);
  await p.locator('.fullBody').scrollIntoViewIfNeeded();
  await preview('body');
  console.log('current',await p.innerText('#bodyStatus'),await p.innerText('#bodyMatrix'));
  for(const k of [14,16]){
    assert.equal(await p.innerText('[data-point="'+k+'"] strong'),'没捕捉到');
    assert.equal(data.raw[Math.round(s.release*hz)].lm[k].x,null);
  }
  assert.ok(data.otherFrames[Math.round(s.release*hz)].elbow>100);
  await p.click('[data-whole="1"]');
  assert.match(await p.innerText('#bodyMatrix'),/%/);
  await p.click('[data-whole="0"]');
  await p.click('#scope');assert.equal(await p.innerText('#scope'),'投篮侧');
  await p.click('#scope');assert.equal(await p.innerText('#scope'),'全身');
  await p.click('#switch');
  const left=await report();assert.equal(left.side,'left');
  assert.equal(left.shots.length,1);assert.ok(left.shots[0].candidate);
  assert.ok(left.shots[0].elbow>100&&left.otherFrames[Math.round(s.release*hz)].elbow===null);
  assert.equal(await p.innerText('[data-point="14"] strong'),'没捕捉到');
  await p.click('#switch');
  await p.click('#export');
  const [dc]=await Promise.all([p.waitForEvent('download'),p.click('#bodyCsv')]);
  const csv=fs.readFileSync(await dc.path(),'utf8').split(/\r?\n/);
  const col=csv[0].split(',').indexOf('右肘横坐标像素');
  assert.ok(col>0);assert.equal(csv[1+Math.round(s.release*hz)].split(',')[col],'');
  await p.click('#close');
  await p.click('#sequence');await p.waitForSelector('#strip button:nth-child(9)');
  await preview('sequence');
  await p.locator('#strip button[data-i="'+Math.round(1.87*hz)+'"]').click();await p.click('#applyFrame');
  await p.waitForTimeout(200);await preview('manual');
  const manual=await report();const m=manual.shots[0];
  console.log('manual',m.release,m.elbow,m.visibility,manual.tips);
  // At 15 Hz this mark is on the upper edge of the wider two-sample review window.
  assert.equal(manual.stages.evidence[0].conflict,hz===30);
  if(hz===30)assert.match(manual.stages.phases[4].detail,/区间外/);
  assert.match(manual.overview.reason,/随挥/);
  assert.equal(m.release,56/30);assert.equal(m.elbow,null);assert.equal(m.review,true);assert.equal(m.manual,true);
  assert.match(await p.innerText('#tipCopy'),/无法判断伸肘幅度/);
  await p.click('#tipNext');assert.match(await p.innerText('#tipCopy'),/膝/);
  await p.click('#reset');await p.click('#yes');assert.match(await p.innerText('#position'),/候选/);
  await p.click('#correct');await p.click('#remove');assert.equal(await p.locator('#table tbody tr').count(),0);
  await p.evaluate(()=>{const el=document.getElementById('seek');el.value=1.87;el.dispatchEvent(new Event('input'))});
  await p.click('#correct');await p.click('#insert');
  const restored=await report();assert.equal(restored.shots[0].elbow,null);
  assert.equal(restored.shots[0].release,56/30);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Offline clip regression passed',hz,'Hz');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
