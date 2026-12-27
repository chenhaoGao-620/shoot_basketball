'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
   const p=await browser.newPage({viewport:{width:1360,height:900}}),errors=[];
   p.on('pageerror',e=>errors.push(e.message));await p.context().setOffline(true);
   await p.goto(pathToFileURL(path.resolve(__dirname,'../投篮曲线质量报告.html')).href);
   const examples=await p.locator('#examples').evaluate(node=>JSON.parse(node.textContent));
   const cards=()=>p.locator('#cards b').allTextContents();
   assert.deepEqual(await cards(),['31 / 86','23 / 84','0']);
   assert.match(await p.innerText('#anchor'),/#8、#9、#37/);
   assert.match(await p.innerText('#bars'),/已去重（不计样本） 5/);
   assert.match(await p.innerText('#bars'),/运镜复核不稳定 1/);
   assert.match(await p.innerText('#bars'),/视频不足 41/);
   await p.click('summary');assert.match(await p.innerText('#why'),/#41–#45/);
   await p.selectOption('#source','1');
   assert.deepEqual(await cards(),['45 / 75','41 / 73','0']);
   await p.selectOption('#joint','knee');
   assert.deepEqual(await cards(),['71 / 75','67 / 73','0']);
   await p.selectOption('#source','2');
   await p.selectOption('#joint','elbow');
   await p.selectOption('#trial','1');
   assert.deepEqual(await cards(),['31 / 86','23 / 84','0']);
   await p.selectOption('#side','left');
   await p.setViewportSize({width:390,height:844});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   const read=d=>p.setInputFiles('#open',{name:'local.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(d))});
   await read({curveQuality:examples[0].quality});
   await p.waitForFunction(()=>document.querySelector('#source').value==='3');
   assert.deepEqual(await cards(),['31 / 86','23 / 84','0']);
   await read({});await p.waitForSelector('#status:not(:empty)');
   assert.deepEqual(await cards(),['31 / 86','23 / 84','0']);
   assert.deepEqual(errors,[]);console.log('Offline report, time ranges, input and mobile layout OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
