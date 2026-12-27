// Browser rendering checks with the six known example shots.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const home=require('url').pathToFileURL(path.resolve(__dirname,'../index.html')).href;
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
   const p=await browser.newPage({viewport:{width:1280,height:850}});
   const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.context().setOffline(true);
   await p.goto(home);
   assert.ok(await p.isHidden('#graph'));
   assert.ok(await p.isHidden('#curvePanel'));
   await p.click('#reportToggle');
   assert.equal(await p.locator('.trialLine').count(),6);
   assert.equal(await p.locator('.averageLine').count(),1);
   assert.match(await p.innerText('#curveRead'),/6 \/ 6 投/);
   assert.match(await p.innerText('#curveRead'),/方差.*°²/);
   await p.selectOption('#curvePhase','finish');
   await p.selectOption('#curveSide','left');
   await p.click('[data-curve="hip"]');
   await p.locator('#curveCursor').press('End');
   assert.match(await p.innerText('#curveRead'),/100%/);
   await p.click('[data-visit="3"]');
   assert.match(await p.innerText('#position'),/4 \/ 6/);
   assert.ok(Math.abs(+await p.inputValue('#seek')-8.8333)<.002);
   for(const i of [1,2,3,4])await p.uncheck('[data-trial="'+i+'"]');
   assert.equal(await p.isVisible('#curvePlot'),false);
   assert.match(await p.innerText('#curveStatus'),/不足 3/);
   await p.check('[data-trial="3"]');
   assert.equal(await p.locator('.trialLine').count(),3);
   await p.setViewportSize({width:390,height:850});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await p.click('#export');
   const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#json')]);
   const data=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
   assert.ok(data.raw.length===450&&data.frames.length===450);
   assert.equal(data.alignedCurves.phase,'finish');
   assert.deepEqual(data.alignedCurves.indices,[0,3,5]);
   assert.equal(data.alignedCurves.side,'left');
   await p.setViewportSize({width:1280,height:850});
   await p.reload();
   // Deliberately hide a wrist in the demo; no image/model data is changed.
   await p.evaluate(()=>{for(let i=24;i<=26;i++)Demo.raw[i].lm[16].visibility=.2});
   await p.click('#example');
   await p.click('#reportToggle');
   await p.waitForSelector('#curveGaps:not(:empty)');
   assert.match(await p.innerText('#curveGaps'),/没捕捉到/);
   const pathD=await p.getAttribute('.averageLine','d');
   assert.equal((pathD.match(/M/g)||[]).length,2);
   await p.locator('#curveCursor').evaluate(el=>{el.value=6;el.dispatchEvent(new Event('input'))});
   assert.match(await p.innerText('#curveRead'),/没捕捉到/);
   if(process.env.PREVIEW)await p.locator('#curvePanel').screenshot({path:'tools/curve-gap.png'});
   assert.deepEqual(errors,[]);console.log('Offline overlay, missing interval, replay, small samples, mobile and export passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
