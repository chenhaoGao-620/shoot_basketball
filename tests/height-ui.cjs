// A controlled, offline rendering test. All landmarks below are synthetic Demo points,
// with the same observed shots in one timeline vs. three separately calibrated timelines.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try{
  const p=await b.newPage({viewport:{width:1320,height:900}});
  await p.context().setOffline(true);const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(require('url').pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  const outputs=[];
  for(const single of [true,false]){
   await p.evaluate(single=>{
     const id=single?'testOne':'testThree';
     const node=document.createElement('div');node.id='controls';node.className='wrap';
     node.innerHTML='<div id="'+id+'Scale"></div><section class="panel" id="controlled"></section><section class="panel" id="'+id+'SpeedDetails"></section>';
     document.getElementById('controls')?.remove();
     document.querySelector('main').hidden=true;
     document.body.prepend(node);
     const clips=Array.from({length:single?1:3},(_,i)=>{
       const raw=structuredClone(Demo.raw.slice(75*i,75*i+(single?225:75)));
       const trackId='P00'+(i+1);
       raw.forEach((f,t)=>{f.t=t/30;f.track='tracked';f.trackId=trackId});
       const session={raw,hz:30,w:960,h:540,side:'right',video:true};
       return {id:i+1,session,file:true,name:'模拟 '+(i+1),calibration:{top:{x:425,y:155},foot:{x:410,y:470},t:0,trackId},
         result:Motion.analyze(raw,960,540,'right')};
     });
     const d=GroupAnalysis.build(clips,true);
     d.chart.isGroup=!single;
     const viewer=createMotionView({mode:id,host:document.querySelector('#controlled'),visit:()=>{}});
     viewer.update(d,clips);window.testReport=viewer.report;
   },single);
   const test=p.locator('#controls');
   await test.locator('.scale-bar input').fill('189');await test.locator('.scale-bar input').press('Tab');
   await test.locator('[data-quantity=linear]').click();
   assert.equal(await test.locator('[data-panel]').count(),12);
   assert.equal(await test.locator('[data-line]').count(),36);
   assert.ok(await test.locator('.groupMean').count()>0);
   const report=await p.evaluate(()=>{
     const {relativeSpeed:s}=testReport();return [s.calibrations.map(c=>c.valid),s.statistics.right.wrist.map(p=>[p.n,p.mean,p.variance,p.range]),s.summary.right.wrist];
   });
   assert.ok(report[0].every(Boolean));assert.ok(report[2].valid>0);
   console.log(single?'single':'multiple','controlled right wrist',report[2]);
   outputs.push(report[1]);
   await test.locator('.speed-type').selectOption('linear');
   await test.locator('.speed-joint').selectOption('wrist');
   assert.match(await test.locator('.speed-data').innerText(),/m\/s/);
   await test.locator('[data-quantity=speed]').click();assert.match(await test.locator('.sc-intro').innerText(),/°\/s/);
   await test.locator('[data-quantity=angle]').click();assert.match(await test.locator('.sc-intro').innerText(),/角度/);
   await test.locator('.scale-bar input').fill('');await test.locator('[data-quantity=linear]').click();
   assert.equal(await test.locator('[data-line] circle').count(),0);
  }
  for(let i=0;i<outputs[0].length;i++)for(let j=0;j<4;j++){
    const a=outputs[0][i][j],z=outputs[1][i][j];
    assert.ok(a===z||a!==null&&z!==null&&Math.abs(a-z)<1e-8);
  }
  assert.deepEqual(errors,[]);console.log('Controlled output identical under re-clipping');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
