// Run with an existing local Playwright and Edge. No network or fixture needed.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),url=require('node:url');
const home=url.pathToFileURL(path.resolve(__dirname,'../index.html')).href;
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
  const p=await browser.newPage({viewport:{width:1290,height:820}});
  const errors=[],outside=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  p.on('request',r=>{if(/^https?:/.test(r.url()))outside.push(r.url())});
  p.on('console',e=>{if(['error','warning'].includes(e.type()))console.log(e.text().slice(0,420))});
  await p.context().setOffline(true);
  await p.goto(home);
  assert.equal(await p.locator('#table tbody tr').count(),6);
  assert.equal(await p.isVisible('#report'),false);
  assert.equal(await p.innerText('#verdict'),'本组动作有波动');
  assert.match(await p.innerText('#why'),/第 4 投/);
  await p.click('#quickReview');assert.match(await p.innerText('#position'),/4 \/ 6/);
  const time=await p.inputValue('#seek');
  await p.click('#reportToggle');assert.ok(await p.isVisible('#metrics'));
  await p.click('#reportClose');assert.equal(await p.isVisible('#graph'),false);
  assert.equal(await p.inputValue('#seek'),time);
  await p.click('#reportToggle');
  await p.click('#replay');assert.match(await p.innerText('#position'),/4 \/ 6/);
  await p.click('#phases [data-phase=load]');await p.click('#stepNext');
  await p.click('#bones');assert.equal(await p.getAttribute('#bones','aria-pressed'),'false');await p.click('#bones');
  await p.click('#correct');await p.click('#remove');assert.equal(await p.locator('#table tbody tr').count(),5);
  await p.click('#reset');await p.click('#yes');assert.equal(await p.locator('#table tbody tr').count(),6);
  await p.click('#peaks [data-j=knee]');assert.match(await p.innerText('#jointRead'),/°/);
  await p.click('#guide');await p.click('#goUpload');await p.click('#close');
  await p.click('#export');
  for (const item of ['shotsCsv','json','frameCsv']){
   const [download]=await Promise.all([p.waitForEvent('download'),p.click('#'+item)]);
   assert.ok((await download.createReadStream()).readable);console.log(download.suggestedFilename())
  }
  await p.click('#close');
  console.log('UI controls OK. Recording the rendered court to a WebM…');
  const data=await p.evaluate(async({portrait,secondsToRecord})=>{
    const c=document.createElement('canvas');c.width=960;c.height=540;
    if(portrait)c.width=304;
    const ctx=c.getContext('2d');const stream=c.captureStream(30);
    if(portrait)ctx.translate(-265,0);
    const rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:3500000});
    const chunks=[];rec.ondataavailable=e=>chunks.push(e.data);
    const end=new Promise(resolve=>rec.onstop=resolve);
    rec.start();
    const start=performance.now();let seconds=0;
    while(seconds<secondsToRecord){seconds=(performance.now()-start)/1000;Demo.draw(ctx,seconds);await new Promise(r=>setTimeout(r,24))}
    rec.stop();await end;stream.getTracks().forEach(t=>t.stop());
    return await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(new Blob(chunks))})
  },{portrait:!!process.env.PORTRAIT,secondsToRecord:process.env.LONG?7.4:2.4});
  const file={name:'模拟回放.webm',mimeType:'video/webm',buffer:Buffer.from(data,'base64')};
  console.log('Test video bytes',file.buffer.length);
  await p.click('#upload');await p.setInputFiles('#file',file);await p.selectOption('#hz','15');await require('./choose-target.cjs')(p);
  await p.waitForFunction(()=>!document.querySelector('dialog').open||document.getElementById('error')?.innerText,null,{timeout:80000});
  if(await p.locator('#error').count())throw Error(await p.innerText('#error'));
  console.log(await p.innerText('#meta'),await p.innerText('#table'),await p.innerText('#notice'));
  assert.match(await p.innerText('#source'),/本地视频/);
  await p.waitForTimeout(400);
  if(process.env.PREVIEW)await p.screenshot({path:'tools/import.png'});
  assert.equal(await p.isVisible('#report'),false);
  await p.click('#reportToggle');
  await p.click('#export');const [json]=await Promise.all([p.waitForEvent('download'),p.click('#json')]);
  const decoded=JSON.parse(require('fs').readFileSync(await json.path(),'utf8'));
  console.log('Valid poses / frames / detected attempts:',decoded.raw.filter(f=>f.lm).length,decoded.raw.length,decoded.shots.length);
  assert.ok(decoded.raw.length>15);
  assert.ok(decoded.raw.some(f=>f.lm?.length===33),'Model did not recognize synthetic person');
  assert.ok(decoded.shots.length>0,'Motion detector missed the shot in the test video');
  await p.click('#close');await p.click('#switch');assert.match(await p.innerText('#meta'),/左手/);
  await p.click('#switch');await p.click('#correct');
  if(await p.locator('#replace').count())await p.click('#replace');else await p.click('#insert');
  assert.ok(await p.locator('#table tbody tr').count());
  await p.click('#upload');await p.setInputFiles('#file',file);await require('./choose-target.cjs')(p);await p.click('#cancel');await p.waitForSelector('#dialog',{state:'hidden'});
  await p.click('#upload');await p.setInputFiles('#file',{...file,buffer:Buffer.from('not video')});
  await p.waitForSelector('#error:not(:empty)');await p.click('#close');
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
  console.log('Offline test passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
