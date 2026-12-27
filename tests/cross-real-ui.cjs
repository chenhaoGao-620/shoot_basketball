// Real frames, offline model. A deliberate second selection tests a new run,
// not a claim that there is an actual camera cut at 8 seconds in this clip.
'use strict';
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),url=require('node:url').pathToFileURL(path.join(root,'index.html')).href;
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try{
  const p=await b.newPage({viewport:{width:1320,height:910}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await p.context().setOffline(true);await p.goto(url);
  await p.click('#upload');await p.setInputFiles('#file',path.join(root,'字母哥投篮-多次动作片段.mp4'));
  await p.waitForSelector('#regionSeek:enabled');await p.selectOption('#hz','15');
  const done=()=>p.waitForSelector('dialog[open]',{state:'hidden',timeout:220000});
  await require('./choose-target.cjs')(p,'right');await done();
  console.log('Original',await p.innerText('#meta'));
  await p.click('#changeRegion');await p.waitForSelector('#regionSeek:enabled');
  await p.locator('#regionSeek').evaluate(el=>{el.value=8;el.dispatchEvent(new Event('input'))});
  await p.waitForFunction(()=>document.querySelector('#regionTime').textContent.startsWith('8.00'));
  await p.click('#identify');await p.waitForSelector('[data-decision=same]:enabled');
  console.log('Reselect',await p.locator('.id-frames strong').allTextContents());
  if(process.env.SNAP)await p.locator('.id-frames').screenshot({path:path.join(root,'verification','实拍分段复核.png')});
  await p.click('[data-decision=same]');await p.click('#start');await done();
  console.log('After',await p.innerText('#meta'),await p.innerText('#identitySummary'));
  if(await p.isHidden('#singleAcross')){
    await p.locator('#seek').evaluate(el=>{el.value=5.2;el.dispatchEvent(new Event('input'))});
  }
  assert.ok(await p.isVisible('#singleAcross'));
  await p.check('#acrossConfirm');await p.click('#crossDetails summary');
  console.log(await p.innerText('#crossNote'),await p.innerText('#crossTrials'));
  if(process.env.SNAP)await p.locator('#singleAcross').screenshot({path:path.join(root,'verification','实拍分段入选.png')});
  await p.click('#reportToggle');await p.click('#export');
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#json')]);
  const d=JSON.parse(fs.readFileSync(await dl.path(),'utf8')),q=d.crossComparison,a=d.angularVelocity;
  console.log('Tracking',d.trackingWarning,d.trackHistory.events.map(e=>[e.kind,e.t]));
  assert.ok(d.raw[120].breakTrack&&d.raw[120].identityReview?.linked);
  console.log('Pool',q.indices,'joined',q.joined,'reason',q.reason);
  console.log('Trial at release',d.shots.map((s,i)=>[s.release,s.trackId,s.segment,s.load,s.follow,s.moving,a.lines[i].trackStart]));
  for(const l of a.lines){
    const start=l.trackStart;
    assert.ok(l.points.every(f=>!f||(start<120?f.t<8:f.t>=8)));
  }
  if(q.indices.length<3||!q.joined||q.reason){
    assert.ok(!a.allowed&&a.statistics.right.elbow.every(v=>v.mean===null&&v.variance===null));
  }else console.log('Elbow',a.summary.right.elbow);
  let current=d;
  for(const t of [10.8,14.6]){
    const stop=current.trackingWarning;
    if(!stop?.stopped||stop.time>t)continue;
    await p.click('#close');await p.click('#reportClose');
    await p.click('#reselect');await p.waitForSelector('#regionSeek:enabled');
    await p.locator('#regionSeek').evaluate((el,t)=>{el.value=t;el.dispatchEvent(new Event('input'))},t);
    await p.waitForFunction(t=>document.querySelector('#regionTime').textContent.startsWith(t.toFixed(2)),t);
    await p.click('#identify');await p.waitForSelector('[data-decision=same]:enabled');
    console.log('New run',await p.locator('.id-frames strong').allTextContents());
    if(process.env.SNAP)await p.locator('.id-frames').screenshot({path:path.join(root,'verification','实拍分段复核'+t+'.png')});
    await p.click('[data-decision=same]');await p.click('#start');await done();
    assert.ok(!await p.isChecked('#acrossConfirm'));
    await p.check('#acrossConfirm');await p.click('#crossDetails summary');
    console.log(await p.innerText('#crossNote'),await p.innerText('#crossTrials'));
    if(process.env.SNAP)await p.locator('#singleAcross').screenshot({path:path.join(root,'verification','实拍分段入选'+t+'.png')});
    await p.click('#reportToggle');await p.click('#export');
    const [out]=await Promise.all([p.waitForEvent('download'),p.click('#json')]);
    current=JSON.parse(fs.readFileSync(await out.path(),'utf8'));
    const stats=current.angularVelocity,pool=current.crossComparison;
    console.log(current.trackingWarning,pool.indices,'elbow',stats.summary.right.elbow);
    assert.ok(current.raw[Math.round(15*t)].identityReview.linked);
    assert.ok(current.raw.slice(Math.round(15*stop.time),Math.round(15*t)).every(f=>!f.lm&&!f.trackId));
    if(pool.reason)assert.ok(!stats.allowed&&stats.statistics.right.elbow.every(v=>v.mean===null&&v.variance===null));
  }
  const stats=current.angularVelocity,indices=current.crossComparison.indices;
  if(stats.allowed){
    console.log('Markers, load to follow',current.shots.map(s=>[s.trackId,s.load,s.release,s.follow]));
    console.log('Valid right-elbow times',stats.statistics.right.elbow.filter(p=>p.mean!==null).map(p=>[p.seconds,p.n,p.mean,p.variance]));
    for(const [j,stat] of stats.statistics.right.elbow.entries()){
      if(stat.n!==indices.length||stat.n<3){assert.equal(stat.mean,null);assert.equal(stat.variance,null)}
      if(stat.mean===null)continue;
      const xs=indices.map(i=>{
        const l=stats.lines[i],f=l.points[j],k=Math.round(f.t*current.hz);
        assert.ok([k-1,k,k+1].every(ix=>current.raw[ix].trackId===l.trackId));
        return f.right.elbow;
      });
      const mean=xs.reduce((t,x)=>t+x,0)/xs.length;
      assert.equal(stat.mean,mean);
      assert.equal(stat.variance,xs.reduce((t,x)=>t+(x-mean)**2,0)/(xs.length-1));
    }
    await p.click('#close');await p.click('#reportClose');
    assert.equal(await p.locator('#shotChart [data-line]').count(),14*indices.length);
    if(process.env.SNAP){
      await p.mouse.move(5,5);
      await p.locator('#shotChart').screenshot({path:path.join(root,'verification','实拍分段角速度.png'),animations:'disabled'});
      fs.writeFileSync(path.join(root,'verification','实拍分段右肘.json'),JSON.stringify({
        source:'字母哥投篮-多次动作片段.mp4',test:'右半边，人工重新框选和条件确认流程测试。不能据此确认拍摄条件或真实离手。',hz:current.hz,
        comparison:current.crossComparison,units:stats.units,
        rightElbow:stats.statistics.right.elbow.map((s,j)=>({...s,values:indices.map(i=>stats.lines[i].points[j]?.right.elbow??null)}))
      },null,2));
    }
  }
  assert.deepEqual(errors,[]);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
