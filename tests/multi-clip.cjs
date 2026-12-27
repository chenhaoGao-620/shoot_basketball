// Optional offline integration for the additional local recording, not a ground truth dataset.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..');
const file=path.join(root,'字母哥投篮-多次动作片段.mp4');
const original=path.join(root,'字母哥投篮-录屏原始.mp4');
const hz=Number(process.env.HZ||15);
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try{
  const p=await b.newPage({viewport:{width:1330,height:880}});
  await p.context().setOffline(true);
  const errors=[],external=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())});
  await p.goto(require('node:url').pathToFileURL(path.join(root,'index.html')).href);
  if(fs.existsSync(original)){
   await p.evaluate(()=>document.querySelector('#file').multiple=true);
   await p.setInputFiles('#file',[file,original]);
   const check=await p.evaluate(async()=>{
    const files=[...document.querySelector('#file').files].map(f=>URL.createObjectURL(f));
    // Compare low-resolution color samples to check if the clips overlap.
    const c=document.createElement('canvas');c.width=32;c.height=18;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    const scans=[];
    for(const file of files){
     const v=await Pose.open(file),samples=[];
     for(let i=0;i<v.duration-.2;i+=.2){
      if(i>0){const ready=Pose.waitFor(v,'seeked');v.currentTime=i;await ready}
      ctx.drawImage(v,0,0,32,18);samples.push(ctx.getImageData(0,0,32,18).data);
     }
     scans.push(samples);
    }
    const [a,b]=scans;
    const dif=(x,y)=>x.reduce((s,t,i)=>s+Math.abs(t-y[i]),0)/(x.length*.75);
    const scores=b.slice(0,b.length-a.length+1).map((_,i)=>a.reduce((s,t,k)=>s+dif(t,b[k+i]),0)/a.length);
    return {offset:scores.indexOf(Math.min(...scores))*.2,meanPixelError:Math.min(...scores),worstAlignment:Math.max(...scores)};
   });
   await p.reload();
   console.log('Recording overlap check',check);
  }
  async function upload(button,src){
   await p.click(button);await p.setInputFiles('#file',src);await p.selectOption('#hz',String(hz));
   await require('./choose-target.cjs')(p,src===file?'right':'full',src===file?0:.4);
   await p.waitForFunction(()=>!document.querySelector('dialog').open||document.getElementById('error')?.textContent,null,{timeout:360000});
   if(await p.locator('#error').count())throw Error(await p.innerText('#error'));
  }
  await upload('#upload',file);
  console.log(await p.innerText('#meta'),await p.innerText('#notice'),await p.innerText('#overview'));
  if(await p.isVisible('#sameConditions')){
    assert.match(await p.innerText('#verdict'),/无法判断/);
    await p.check('#sameConditions');
    await p.click('#reportToggle');
    console.log('Assuming comparable conditions solely to test gate',await p.innerText('#overview'));
    for(const phase of ['rise','finish']){
      await p.selectOption('#curvePhase',phase);
      console.log('Phase',phase,await p.innerText('#curveStatus'),await p.innerText('#curveRead'),await p.innerText('#curveGaps'));
      if(await p.isVisible('#curvePlot')){
        assert.ok(await p.locator('.trialLine').count()>=3);
        if(process.env.PREVIEW)await p.locator('#curvePanel').screenshot({path:'tools/multi-'+phase+'.png'});
      }
    }
    await p.uncheck('#sameConditions');assert.ok(await p.isHidden('#curvePlot'));assert.match(await p.innerText('#verdict'),/无法判断/);
  }
  if(process.env.PREVIEW)await p.screenshot({path:'tools/multi.png'});
  if(await p.isHidden('#report'))await p.click('#reportToggle');await p.click('#export');
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#json')]);
  const data=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));await p.click('#close');
  console.log('Segments',data.segments.map(s=>[s.start.toFixed(2),s.end.toFixed(2),s.moving]));
  console.table(data.shots.map(({release,method,moving,small,quality,candidate,review,elbow,knee})=>({release,method,moving,small,quality,candidate,review,elbow,knee})));
  console.log('Verdict',data.overview,'counts',data.stages?.metrics.map(m=>[m.key,m.valid,m.total]));
  assert.equal(data.region,'right');
  assert.equal(data.shots.length,5);
  for(const [i,s] of data.shots.entries()){
    const sample=data.raw[Math.round(s.release*hz)];
    assert.ok(sample.lm[12].x>=.5&&sample.lm[12].x<=1);
    const [lo,hi]=[[1.8,2.65],[4.7,5.6],[8,9.1],[11.1,12.1],[14.6,15.8]][i];
    assert.ok(s.release>lo&&s.release<hi,'each visual action should match at most once');
  }
  assert.ok(data.stages.metrics.every(m=>m.median===null&&m.valid<=m.total));
  assert.ok(data.stages.metrics.some(m=>m.valid<m.total&&m.reason));
  assert.equal(data.overview.state,'unknown');
  if(data.shots.filter(s=>!s.review&&!s.moving).length<3)assert.equal(data.overview.state,'unknown');
  if(process.env.SELF){
   // Same-source control to exercise rendering with real pixels, not independent validation.
   await upload('#addRef',file);
   const pick=String(data.selected);
   await p.selectOption('#refPick',pick);
   console.log('Self-control',await p.innerText('#pairReason'));
   if(await p.isVisible('#sameView')){
    await p.check('#sameView');
    assert.equal(await p.getAttribute('#pairSummary','data-state'),'close');
    await p.click('#pairDetails summary');
    assert.ok(await p.locator('.diffRow').count()>0);
    console.log('Self-control rows',await p.innerText('#compareData'));
    await p.selectOption('#refPick','4');
    assert.equal(await p.isChecked('#sameView'),false);
    if(await p.isVisible('#sameView'))await p.check('#sameView');
    console.log('Two actions from the same source',await p.innerText('#pairReason'),await p.innerText('#pairCue'));
   }
  }
  if(process.env.PAIR){
   await upload('#addRef',path.join(root,'王师傅运球急停跳投-片段.mp4'));
   assert.equal(await p.getAttribute('#pairSummary','data-state'),'blocked');
   await p.waitForTimeout(800);console.log('Comparison',await p.innerText('#pairReason'));
   if(process.env.PREVIEW)await p.screenshot({path:'tools/pair-real.png'});
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Multi-clip test passed at',hz);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
