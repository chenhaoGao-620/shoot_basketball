// Offline chart integration. Set REAL=1 to run the existing detector on the full 18 s local clip.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const src=require('node:url').pathToFileURL(path.resolve(__dirname,'../index.html')).href;
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try{
  const p=await b.newPage({viewport:{width:1320,height:900}});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',req=>{if(/^https?:/.test(req.url()))errors.push(req.url())});
  await p.context().setOffline(true);await p.goto(src);
  const real=!!process.env.REAL,count=real?5:6;
  if(real){
   await p.click('#upload');await p.setInputFiles('#file',path.resolve(__dirname,'../字母哥投篮-多次动作片段.mp4'));
   await p.selectOption('#hz','15');await require('./choose-target.cjs')(p,'right');
   await p.waitForFunction(()=>!document.querySelector('dialog').open||document.querySelector('#error')?.textContent,null,{timeout:300000});
   if(await p.isVisible('#error'))throw Error(await p.innerText('#error'));
   assert.ok(await p.isHidden('#curvePlot'));
   console.log(await p.innerText('#meta'));
  }
  assert.ok(await p.isVisible('#shotChart'));
  assert.equal(await p.getAttribute('#shotChart [data-quantity="speed"]','aria-pressed'),'true');
  assert.ok(await p.isHidden('#singleSpeedDetails'));
  if(real){
    console.log('angular samples',await p.locator('#shotChart [data-panel="2"] [data-line]').evaluateAll(groups=>groups.map(g=>g.querySelectorAll('circle').length)));
    if(process.env.PREVIEW)await p.locator('#shotChart').screenshot({path:'tools/single-real-velocity.png'});
    await p.fill('#singleHeight','180');await p.press('#singleHeight','Tab');
    await p.click('#singleScale .calibrate');await p.waitForSelector('#calPlay:enabled');
    console.log('Calibration preview',await p.innerText('#calNote'),await p.innerText('#calTime'));
    if(process.env.PREVIEW)await p.locator('#calCanvas').screenshot({path:'tools/single-cal.jpg'});
    await p.click('#calCancel');
    await p.click('#shotChart [data-quantity="linear"]');
    assert.ok(await p.locator('#shotChart .sc-plot [data-line] circle').count()===0);
    assert.match(await p.innerText('#shotChart .sc-stat'),/未标定/);
  }
  await p.click('#shotChart [data-quantity="angle"]');
  assert.equal(await p.locator('.sc-plot svg').count(),1);
  assert.equal(await p.locator('.sc-plot [data-line]').count(),count*14);
  assert.equal(await p.locator('.sc-plot [data-line]:not(:has(circle))').count(),0);
  if(!real){
    assert.equal(await p.locator('#shotChart [data-phase-row]').count(),count);
    assert.equal(await p.locator('#shotChart [data-row]').count(),0);
    const rise=p.locator('#shotChart [data-phase-row="0"] [data-source="19"]');
    await rise.click();
    assert.ok(Math.abs(Number(await p.inputValue('#seek'))-19/30)<.001);
  }
  assert.ok(await p.evaluate(()=>document.getElementById('shotChart').getBoundingClientRect().top<document.getElementById('player').getBoundingClientRect().top));
  if(process.env.PREVIEW)await p.locator('#shotChart').screenshot({path:'tools/giannis-app-chart.png'});
  await p.click('[data-shot="2"]');
  assert.equal(await p.getAttribute('[data-panel="0"] [data-line="2"]','opacity'),'1');
  await p.click('[data-mode="split"]');
  if(!real)assert.equal(await p.locator('#shotChart [data-stage-marker]').count(),count*14*3);
  assert.equal(await p.locator('[data-panel]').count(),count*14);
  await p.selectOption('.sc-side','left');
  assert.equal(await p.locator('[data-panel]').count(),count*7);
  await p.click('[data-mode="overlay"]');
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('.sc-save')]);
  assert.match(dl.suggestedFilename(),/\.png$/);
  assert.ok(fs.statSync(await dl.path()).size>40000);
  // Trigger the default readout at 0 seconds even after a mouse move.
  await p.locator('[data-replay="2"]').evaluate(b=>b.click());
  const t=+await p.inputValue('#seek');
  assert.match(await p.innerText('#position'),/3 \//);
  if(real)assert.ok(t>8&&t<9.1);
  await p.setViewportSize({width:390,height:834});await p.selectOption('.sc-side','both');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await p.click('#reportToggle');await p.click('#export');
  const [json]=await Promise.all([p.waitForEvent('download'),p.click('#json')]);
  const data=JSON.parse(fs.readFileSync(await json.path(),'utf8'));
  assert.equal(data.shotChart.lines.length,count);
  assert.equal(data.angularVelocity.lines.length,count);
  if(real)assert.ok(data.relativeSpeed.lines.every(l=>l.points.every(p=>p===null)));
  // The time slider is quantized to 0.001 s, the exported frame is not.
  assert.ok(Math.abs(data.shotChart.lines[2].anchor-t)<=.00051);
  if(real){assert.equal(data.alignedCurves.confirmed,false);assert.ok(data.shotChart.lines[1].points.some(p=>p===null))}
  assert.deepEqual(errors,[]);console.log('Graph OK',count,'shots in one SVG',count*14,'tracks',t,'s');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
