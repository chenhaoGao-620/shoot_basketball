// End-to-end offline test. Use only the visible single-file controls and exported report.
'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),home=require('node:url').pathToFileURL(path.join(root,'index.html')).href;
const file=path.join(root,'库里投篮二.mp4');
const n=v=>v==null?'–':+v.toFixed(2);
const boxes={tight:[.44,.16,.62,.99],wide:[.32,.12,.66,.998],offset:[.438,.164,.623,.988],medium:[.39,.12,.65,.99]};
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try{
  const page=await b.newPage({viewport:{width:+process.env.WIDTH||1350,height:+process.env.HEIGHT||900}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await page.context().setOffline(true);
  for(const name of (process.env.BOXES||'tight,wide').split(',')){
    const [x,y,x1,y1]=boxes[name];
    await page.goto(home+'?case='+name+Date.now());
    await page.click('#upload');await page.setInputFiles('#file',file);
    await page.waitForSelector('#regionSeek:enabled');
    await page.selectOption('#side','right');await page.selectOption('#hz','30');
    assert.equal(+await page.inputValue('#regionSeek'),0);
    const rect=await page.locator('#roiCanvas').boundingBox();
    const move=(u,v)=>page.mouse.move(rect.x+rect.width*u,rect.y+rect.height*v,{steps:5});
    await move(x,y);await page.mouse.down();await move(x1,y1);await page.mouse.up();
    await page.click('#identify');await page.waitForSelector('#start:enabled');
    const selected=await page.innerText('#targetNote');assert.match(selected,/P001/);
    const snap=async(sel,label)=>{
      if(process.env.SNAP&&name==='tight')await page.locator(sel).screenshot({path:path.join(root,'verification','库里二紧框'+label+'.png')});
    };
    await snap('#roiCanvas','选择');
    await page.click('#start');await page.waitForSelector('dialog[open]',{state:'hidden',timeout:120000});
    const meta=await page.innerText('#meta'),alert=await page.innerText('#trackingWarning span');
    console.log(name,meta.replace(/\n/g,' '),alert);
    assert.match(meta,/1 次自动估计/);
    assert.match(alert,/1\.63 秒.*片尾未能重新确认球员/);
    assert.equal(+await page.inputValue('#seek'),1.5);
    await snap('.headline','计数');
    await snap('#player','出手');
    await page.click('#reportToggle');
    assert.match(await page.innerText('#metrics'),/1\.50 秒/);
    await snap('#metrics','复核');
    await page.click('#sequence');
    await page.waitForSelector('#strip button:nth-child(9)');
    assert.equal(await page.locator('#strip button[data-i="49"]').count(),0);
    await snap('#dialog','逐帧');
    await page.click('#unchanged');
    await page.click('#export');
    const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#json')]);
    const r=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
    await page.click('#close');await page.click('#reportClose');
    console.log('ROI',Object.values(r.roi).slice(0,4).map(n),'initial track box px',Object.entries(r.raw[0].box||{}).map(([k,v])=>Math.round(v*(['x','width'].includes(k)?r.w:r.h))),
      'segments',r.segments.map(s=>[n(s.start),n(s.end)]),'marks',r.shots.map(s=>[s.release,s.method,s.moving,s.review]));
    if(process.env.TRACE){
      console.log('time track panY repeat elbow shoulder height knee rawElbow rawHeight elVis wrVis boxLeft boxTop');
      for(const [i,f] of r.raw.entries())if(f.t>=1.35){
        const a=r.frames[i];
        const o=require('../analysis').frameMetrics(f,r.w,r.h,1);
        console.log([n(f.t),f.track,n(f.pan?.y),+!!f.repeat,n(a.elbow),n(a.shoulder),n(a.height),n(a.knee),n(o.elbow),n(o.height),n(f.lm?.[14]?.visibility),n(f.lm?.[16]?.visibility),n(f.box?.x),n(f.box?.y)].join(' '));
      }
    }
    assert.ok(r.trackingWarning?.stopped);
    await page.click('#trackJump');
    assert.ok(Math.abs(+await page.inputValue('#seek')-r.trackingWarning.time)<.002);
    assert.match(await page.innerText('#trackBadge'),/遮挡或待核对/);
    assert.ok(Math.abs(r.raw[49].mediaTime-1.607)<.00001);
    assert.ok(!r.raw[49].cut&&!r.raw[49].timingIssue);
    await snap('#trackingWarning','提示');
    await snap('#player','中断');
    assert.equal(r.trackingWarning.time,49/30);
    assert.ok(r.raw.slice(49).every(f=>!f.lm&&!f.trackId));
    assert.equal(r.frames[49].elbow,null);
    assert.equal(r.hz,30);assert.equal(r.side,'right');assert.equal(r.region,'custom');
    assert.ok(Math.abs(r.roi.x-x)<.002&&Math.abs(r.roi.y-y)<.002&&Math.abs(r.roi.width-(x1-x))<.002&&Math.abs(r.roi.height-(y1-y))<.002);
    assert.equal(r.trackHistory.ids[0],'P001');
    assert.equal(r.overview.state,'unknown');
    assert.equal(r.shots.length,1);
    const [shot]=r.shots;
    assert.equal(shot.release,1.5);
    assert.ok(shot.moving&&!shot.manual&&shot.trackId==='P001');
    const q=r.curveQuality.trials[0],e=q.values.right.elbow;
    assert.equal(q.zero,45);
    assert.equal(q.onset,null);
    assert.equal(q.first,0);
    assert.equal(q.last,90);
    assert.ok(e.angles>0&&e.angular>0&&e.movement>0);
    assert.deepEqual(r.raw.flatMap((f,i)=>f.repeat?[i]:[]),[4,10,16,22,24,28,34,40,46]);
    if(name==='tight'){
      assert.deepEqual(e.reviewed,[8,9,37]);
      assert.deepEqual(e.reviewedRates,[8,36,37]);
      assert.deepEqual(q.removed,[4,16,22,28,34]);
      assert.equal(e.angles,31);assert.equal(e.angular,23);assert.equal(e.movement,20);
      const rates=r.frameAngularVelocity.lines[0];
      assert.equal(rates.points[rates.sourceFrames.indexOf(7)].right.elbow,null);
      const strict=r.angularVelocity.lines[0];
      assert.equal(strict.points.filter(p=>Number.isFinite(p?.right.elbow)).length,14);
    }
    assert.equal(r.shotFlow.flow.action.mark,null);
    assert.equal(shot.elbow,null);
    assert.equal(r.shotChart.steps[0],-45+q.removed.length);
    assert.equal(r.shotChart.lines[0].points[r.shotChart.steps.indexOf(0)],null);
    assert.equal(r.curveQuality.group.values.right.elbow.angular,0);
    assert.match(await page.innerText('#shotChart .sc-note'),/下蹲起点没捕捉到/);
    const panel=page.locator('#shotChart [data-panel="2"] [data-line="0"] circle');
    assert.equal(await panel.count(),e.angular);
    await page.click('#shotChart [data-quantity=angle]');
    assert.equal(await panel.count(),e.angles);
    await page.click('#shotChart [data-quantity=speed]');
    if(process.env.QUALITY_SUMMARY)console.log('QUALITY',JSON.stringify(r.curveQuality));
    assert.equal(r.raw[46].repeat,true);
    for(const i of [45,47,48])assert.ok(!r.raw[i].repeat&&r.raw[i].trackId==='P001'&&r.frames[i].elbow>120);
    for(const [j,k] of r.shotChart.steps.entries()){
      if(k>=4||k===1)assert.equal(r.shotChart.lines[0].points[j],null);
      if(k>=0)assert.equal(r.frameAngularVelocity.lines[0].points[j],null);
      if(k>=0)assert.equal(r.frameRelativeSpeed.lines[0].points[j],null);
    }
    assert.deepEqual(errors,[]);
  }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
