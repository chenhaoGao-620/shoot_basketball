const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dir=path.resolve('字母哥投篮复测');
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
 const p=await browser.newPage({viewport:{width:1320,height:906}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.context().setOffline(true);
 await p.setContent(fs.readFileSync(path.join(dir,'字母哥五投复盘.html'),'utf8'),{waitUntil:'load'});
 await p.waitForFunction(()=>v.readyState>=2&&!v.seeking&&Math.abs(v.currentTime-259/30)<.004);
 await p.waitForSelector('.sc-plot svg',{timeout:4000});
 const png=async name=>{
   const [dl]=await Promise.all([p.waitForEvent('download'),p.click('.sc-save')]);
   assert.ok(dl.suggestedFilename().endsWith('png'));await dl.saveAs(path.join(dir,name+'.png'));
 };
 const traces=await p.locator('[data-line]').count();assert.equal(traces,70);
 assert.equal(await p.locator('[data-line]:not(:has(circle))').count(),0);
 await png('字母哥五投关节曲线');
 await p.click('[data-mode="split"]');
 assert.equal(await p.locator('[data-panel]').count(),70);
 await png('字母哥五投分列曲线');
 await p.click('[data-mode="overlay"]');
 await p.selectOption('.sc-side','right');assert.equal(await p.locator('[data-panel]').count(),7);
 await p.selectOption('.sc-side','both');
 await p.locator('[data-replay="1"]').evaluate(b=>b.click());
 await p.waitForFunction(()=>shot===1&&run===0&&Math.abs(v.currentTime-5.2)<.001);
 for(let i=0;i<5;i++){
  await p.locator('[data-shot="'+i+'"]').click();
  assert.equal(await p.getAttribute('[data-panel="0"] [data-line="'+i+'"]','opacity'),'1');
  const dot=p.locator('[data-panel="2"] [data-line="'+i+'"] circle').last();
  await dot.click({force:true});await p.waitForFunction(k=>shot===k&&run===0&&!v.seeking,i,{timeout:2000});
 }
 await p.locator('#rows tr').nth(3).locator('button').nth(4).click();await p.waitForFunction(()=>shot===3&&run===3);
 await p.click('#slow');await p.waitForFunction(()=>!v.paused&&v.playbackRate===.5,null,{timeout:2000});
 await p.waitForFunction(()=>v.paused&&v.playbackRate===1&&v.currentTime>12.14&&v.currentTime<12.5,null,{timeout:4800});
 await p.setViewportSize({width:390,height:844});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 assert.deepEqual(errors,[]);
 console.log('Report and PNG OK: 70 traces per layout, 5 frame jumps, slow motion, mobile.');
 }finally{await browser.close()}
})().catch(e=>{console.error(String(e).slice(0,600));process.exitCode=1})
