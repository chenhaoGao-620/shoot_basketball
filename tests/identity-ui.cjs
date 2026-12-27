// No pose injection. Exercise the single-video UI and read back its downloaded JSON in offline Edge.
'use strict';
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),url=require('node:url').pathToFileURL(path.join(root,'index.html')).href;
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try{
  const p=await b.newPage({viewport:{width:1280,height:850}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await p.context().setOffline(true);
  const submit=async()=>{
    await p.click('#start');
    await p.waitForSelector('dialog[open]',{state:'hidden',timeout:90000});
  };
  const detect=async()=>{
    await p.click('#identify');
    await p.waitForFunction(()=>!document.querySelector('#start').disabled||document.querySelector('#targetNote').dataset.kind==='warn');
    if(await p.isDisabled('#start'))throw Error(await p.innerText('#targetNote'));
  };
  const snapshot=async(sel,key)=>{
    if(process.env.SNAP)await p.locator(sel).screenshot({animations:'disabled',path:path.join(root,'verification','跨镜'+key+'.png')});
  };
  const dump=async()=>{
    await p.click('#reportToggle');await p.click('#export');
    const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#json')]);
    const d=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
    await p.click('#close');await p.click('#reportClose');
    return d;
  };
  const reselect=async()=>{
    await p.click('#reselect');await p.waitForSelector('#regionSeek:enabled');
    await p.waitForFunction(()=>document.querySelector('#regionTime').textContent.startsWith('1.63'));
    // The true final frame no longer shows a usable torso. Exercise the
    // review on a deliberate reselection where both images can be checked.
    await p.locator('#regionSeek').evaluate(el=>{el.value=.5;el.dispatchEvent(new Event('input'))});
    await p.waitForFunction(()=>document.querySelector('#regionTime').textContent.startsWith('0.50'));
    await detect();
    await p.waitForSelector('#identityReview:visible');
    assert.equal(await p.locator('.id-choices [aria-pressed=true]').count(),0);
    const labels=await p.locator('.id-frames strong').allTextContents();
    console.log('Images',labels);
    assert.match(labels[0],/P001 · 0\.47/);
    assert.match(labels[1],/P\d+ · 0\.50/);
    assert.equal(await p.locator('.id-frames figure span:visible').count(),0);
    assert.equal(await p.locator('.id-choices button:enabled').count(),3);
    return labels[1].split(' ')[0];
  };
  for(const decision of (process.env.DECISIONS||'same,different,unknown,unconfirmed,cancel').split(',')){
    if(decision==='players')continue;
    await p.goto(url+'?case='+decision);
    await p.click('#upload');await p.setInputFiles('#file',path.join(root,'库里投篮二.mp4'));
    await p.waitForSelector('#regionSeek:enabled');await p.selectOption('#side','right');await p.selectOption('#hz','30');
    const r=await p.locator('#roiCanvas').boundingBox();
    const move=(x,y)=>p.mouse.move(r.x+r.width*x,r.y+r.height*y,{steps:5});
    await move(.44,.16);await p.mouse.down();await move(.62,.99);await p.mouse.up();
    await detect();await submit();
    assert.match(await p.innerText('#meta'),/1 次自动估计/);
    assert.match(await p.innerText('#trackingWarning'),/1\.63 秒/);
    await p.click('#trackJump');
    const to=await reselect();assert.equal(to,'P002');
    if(decision!=='unconfirmed')await p.click('[data-decision="'+(decision==='cancel'?'same':decision)+'"]');
    if(decision==='cancel'){
      await p.click('#identityBack');assert.ok(await p.isHidden('#identityReview'));
      assert.ok(await p.isDisabled('#start'));
      await detect();
      assert.equal(await p.locator('.id-choices [aria-pressed=true]').count(),0);
      await p.click('[data-decision=different]');
      await p.click('#identityCancel');
      assert.ok(await p.isHidden('#identitySummary'));
      const old=await dump();
      assert.deepEqual(old.trackHistory.ids,['P001']);assert.ok(old.trackingWarning.stopped);
      assert.equal(old.raw[49].lm,null);assert.deepEqual(old.trackHistory.identityReviews,[]);
      console.log('Cancel preserved P001 and stop');continue;
    }
    if(decision==='same'){
      await snapshot('#dialog','选择');
      await p.setViewportSize({width:390,height:844});
      assert.ok(await p.locator('#dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await p.setViewportSize({width:1280,height:850});
    }
    await submit();
    console.log(decision,await p.innerText('#identitySummary'));
    const d=await dump(),log=d.trackHistory;
    const [rec]=log.identityReviews;
    console.log('Result',log.identityGroups,rec?.boundary,d.raw[49].track,'shots',d.shots.map(s=>s.release));
    assert.equal(log.identityReviews.length,1);
    assert.equal(rec.decision,decision);
    assert.equal(rec.source,decision==='unconfirmed'?'unconfirmed':'manual');
    assert.equal(rec.linked,decision==='same');assert.ok(rec.active);
    assert.equal(rec.from.id,'P001');assert.equal(rec.to.id,'P002');
    assert.equal(rec.from.t,14/30);assert.equal(rec.to.t,15/30);
    assert.deepEqual(log.identityGroups,decision==='same'?[['P001','P002']]:[['P001'],['P002']]);
    assert.ok(d.raw[15].breakTrack);assert.equal(d.raw[15].trackId,'P002');
    assert.ok(d.segments.some(s=>s.start===15/30));
    assert.equal(log.returns,0);
    assert.deepEqual(d.shots.map(s=>s.release),[1.5]);
    for(const series of [d.shotChart,d.angularVelocity,d.relativeSpeed]){
      const l=series.lines[0];assert.ok(l.points.every(p=>!p||p.t>=.5));
      assert.equal(l.points[series.steps.indexOf(4)],null);
      if(series!==d.shotChart)assert.equal(l.points[series.steps.indexOf(3)],null);
    }
    assert.equal(await p.isVisible('#singleAcross'),decision==='same');
    if(decision==='same'){
      await p.check('#acrossConfirm');
      assert.match(await p.innerText('#crossNote'),/无法跨镜统计/);
      const pooled=await dump();
      assert.deepEqual(pooled.crossComparison.indices,[]);
      assert.equal(pooled.angularVelocity.allowed,false);
      assert.ok(pooled.angularVelocity.statistics.right.elbow.every(v=>v.mean===null&&v.variance===null));
      assert.equal(pooled.relativeSpeed.allowed,false);
      console.log('Cross-cut: blocked on insufficient footage',await p.innerText('#crossNote'));
      await p.uncheck('#acrossConfirm');
    }
    await p.click('#identityInspect');
    await p.waitForSelector('#identityLog canvas');
    await p.waitForSelector('#identityLog .id-frames figure span:visible',{state:'hidden'});
    assert.equal(await p.locator('#identityLog canvas').count(),2);
    assert.match(await p.innerText('#identityLog'),/P001.*P002/);
    if(decision==='same')await snapshot('#dialog','记录');
    await p.click('#close');
  }
  if(!process.env.DECISIONS||process.env.DECISIONS==='players'){
    // Two physically distinct people in a real frame, in addition to the
    // four controlled decisions at the identical cut in the preceding cases.
    await p.goto(url+'?players');
    await p.click('#upload');await p.setInputFiles('#file',path.join(root,'库里投篮一.mp4'));
    const box=async(x,y,x2,y2)=>{
      await p.waitForSelector('#regionSeek:enabled');
      const b=await p.locator('#roiCanvas').boundingBox();
      const move=(u,v)=>p.mouse.move(b.x+b.width*u,b.y+b.height*v,{steps:4});
      await move(x,y);await p.mouse.down();await move(x2,y2);await p.mouse.up();await detect();
    };
    await p.selectOption('#hz','30');
    await box(.32,.12,.66,.998);await submit();
    await p.click('#changeRegion');await p.waitForSelector('#regionSeek:enabled');
    await p.click('#redraw');
    await p.locator('#regionSeek').evaluate(el=>{el.value=.2;el.dispatchEvent(new Event('input'))});
    await p.waitForFunction(()=>document.querySelector('#regionTime').textContent.startsWith('0.20'));
    await box(.77,.09,.999,.82);
    await p.click('[data-decision=different]');
    await snapshot('#dialog','不同目标');
    await submit();
    const data=await dump(),r=data.trackHistory.identityReviews[0];
    assert.equal(r.decision,'different');assert.equal(r.linked,false);
    assert.ok(r.to.box.x+r.to.box.width/2>data.w*.75);
    assert.ok(r.from.box.x+r.from.box.width/2<data.w*.65);
    console.log('Two people',data.trackHistory.identityGroups,'tracked from new selection',r.active);
  }
  assert.deepEqual(errors,[]);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
