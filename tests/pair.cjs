// Offline browser regression. All simulated media is generated in memory.
// The user-provided MP4 exercises rejection of an unreliable comparison.
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const home=pathToFileURL(path.resolve(__dirname,'../index.html')).href;
const realFile=path.resolve(__dirname,'../王师傅运球急停跳投-片段.mp4');

async function recordSimulation(page){
  const data=await page.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=960;c.height=540;
    const ctx=c.getContext('2d'),stream=c.captureStream(30);
    const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:3500000});
    const chunks=[];recorder.ondataavailable=e=>chunks.push(e.data);
    const done=new Promise(resolve=>recorder.onstop=resolve);
    recorder.start();
    const start=performance.now();let elapsed=0;
    while(elapsed<2.4){
      elapsed=(performance.now()-start)/1000;
      Demo.draw(ctx,elapsed);
      await new Promise(resolve=>setTimeout(resolve,24));
    }
    recorder.stop();await done;stream.getTracks().forEach(track=>track.stop());
    const reader=new FileReader();
    return await new Promise(resolve=>{
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.readAsDataURL(new Blob(chunks));
    });
  });
  return {name:'模拟参考.webm',mimeType:'video/webm',buffer:Buffer.from(data,'base64')};
}
async function main(){
  const browser=await chromium.launch({channel:'msedge'});
  try{
    const p=await browser.newPage({viewport:{width:1280,height:900}});
    const errors=[],external=[];
    p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    p.on('request',request=>{if(/^https?:/.test(request.url()))external.push(request.url())});
    await p.context().setOffline(true);
    await p.goto(home);
    async function upload(trigger,file){
      await p.click('#'+trigger);
      await p.setInputFiles('#file',file);
      await p.selectOption('#hz','15');
      await require('./choose-target.cjs')(p,file===realFile?'full':'center',file===realFile ? 1/3 : 0);
      await p.waitForFunction(()=>!document.querySelector('dialog').open||document.querySelector('#error')?.textContent,null,{timeout:160000});
      if(await p.isVisible('#error'))throw Error(await p.innerText('#error'));
      assert.ok(await p.isVisible('#pair'));
      console.log(trigger,await p.innerText('#pairTitle'),await p.innerText('#pairReason'));
      if(await p.isVisible('#pairWarning'))console.log('Tracking',await p.innerText('#pairWarning'));
    }
    const state=()=>p.getAttribute('#pairSummary','data-state');
    async function report(){
      await p.click('#export');
      const [download]=await Promise.all([p.waitForEvent('download'),p.click('#json')]);
      const result=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
      await p.click('#close');
      return result;
    }
    async function phase(name){
      await p.click('#pairPhases [data-phase="'+name+'"]');
      // The two frame previews must actually draw content, not just labels.
      await p.waitForFunction(()=>['ownCanvas','refCanvas'].every(id=>{
        const c=document.getElementById(id);
        if(c.hidden||c.width<10||c.height<10)return false;
        const strip=c.getContext('2d').getImageData(0,Math.floor(c.height/2),c.width,1).data;
        return strip.some((n,i)=>i%4===0&&n>100);
      }),null,{timeout:15000});
      const own=await p.innerText('#ownTime'),ref=await p.innerText('#refTime');
      assert.match(own,/秒 P\d+/);assert.match(ref,/秒 P\d+/);
      assert.equal(own.split(' 秒')[0],ref.split(' 秒')[0]);
      assert.notEqual(own.split(' 秒')[1],ref.split(' 秒')[1]);
      return own.split(' 秒')[0];
    }
    const synthetic=await recordSimulation(p);
    await upload('addRef',synthetic);
    assert.equal(await state(),'waiting');
    assert.ok(await p.isVisible('#pairUpload'));
    assert.equal(await p.isVisible('#pairDetails'),false);
    assert.match(await p.innerText('#refName'),/模拟参考/);
    await upload('upload',{...synthetic,name:'模拟我的.webm'});
    assert.equal(await state(),'unconfirmed');
    assert.equal(await p.isChecked('#sameView'),false);
    assert.equal(await p.isVisible('#pairDetails'),false);
    assert.match(await p.innerText('#ownName'),/模拟我的/);
    assert.match(await p.innerText('#refName'),/模拟参考/);
    const times=[];
    for(const name of ['load','follow','release'])times.push(await phase(name));
    assert.equal(new Set(times).size,3);
    console.log('Synchronized frame previews:',times);
    await p.check('#sameView');
    assert.equal(await state(),'close');
    assert.equal(await p.isVisible('#compareData'),false);
    await p.click('#pairDetails summary');
    assert.ok(await p.locator('#compareData .diffRow').count()>=5);
    assert.match(await p.innerText('#compareData'),/出手肘角/);
    assert.equal(await p.isVisible('#pairJump'),false);
    await p.click('#refEdit');
    await p.click('#later');
    await p.click('#saveRef');
    assert.equal(await p.isChecked('#sameView'),false);
    assert.match(await p.locator('#refPick option:checked').textContent(),/手动/);
    assert.doesNotMatch(await p.locator('#ownPick option:checked').textContent(),/手动/);
    await p.click('#refEdit');
    await p.click('#resetRef');
    assert.equal(await state(),'unconfirmed');
    assert.equal(await phase('release'),times[2]);
    await p.check('#sameView');
    await p.uncheck('#sameView');
    assert.equal(await state(),'unconfirmed');
    assert.equal(await p.isVisible('#compareData'),false);
    await p.check('#sameView');
    await p.click('#solo');
    assert.equal(await p.isVisible('#pair'),false);
    assert.match(await p.innerText('#verdict'),/无法判断/);
    assert.equal(await p.isVisible('#report'),false);
    await p.click('#reportToggle');
    const single=await report();
    assert.equal(single.comparison.state,'close');
    assert.equal(single.comparison.confirmed,true);
    assert.equal(single.comparison.ownTime,single.shots[0].release);
    assert.equal(single.comparison.reference,'模拟参考.webm');
    await p.click('#switch');
    assert.equal((await report()).comparison,null,'changing shooting hand must invalidate a prior comparison');
    await p.click('#switch');
    await p.click('#reportClose');
    await p.click('#pairMode');
    assert.equal(await p.isVisible('#pair'),true);
    // A failed replacement cannot discard the previously usable reference.
    await p.click('#addRef');
    await p.setInputFiles('#file',{...synthetic,name:'损坏.webm',buffer:Buffer.from('invalid video')});
    await p.waitForSelector('#error:not(:empty)');await p.click('#close');
    assert.match(await p.innerText('#refName'),/模拟参考/);
    assert.match(await p.innerText('#ownName'),/模拟我的/);
    await upload('upload',realFile);
    assert.equal(await state(),'blocked');
    assert.match(await p.innerText('#pairReason'),/候选|移动|看不清/);
    assert.equal(await p.isVisible('#sameView'),false);
    assert.equal(await p.isVisible('#pairDetails'),false);
    assert.equal(await p.isVisible('#pairJump'),false);
    assert.equal(await p.textContent('#pairCue'),'');
    assert.match(await p.innerText('#refName'),/模拟参考/);
    await p.setViewportSize({width:390,height:844});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
    await p.click('#removeRef');
    assert.equal(await p.isVisible('#pair'),false);
    assert.match(await p.innerText('#meta'),/王师傅/);
    assert.match(await p.innerText('#verdict'),/无法判断/);
    // Isolate directional cue rendering with known synthetic pose sequences.
    // This final portion tests UI behavior only, not model accuracy.
    await p.reload();
    await p.evaluate(()=>{
      let take=0;
      Pose.scan=async()=>{
        const start=take++===0?0:225;
        return Demo.raw.slice(start,start+72).map((f,i)=>({...f,t:i/30})).filter((_,i)=>i%2===0);
      };
    });
    await upload('addRef',synthetic);
    await upload('upload',{...synthetic,name:'动作差异模拟.webm'});
    await p.check('#sameView');
    assert.equal(await state(),'different');
    assert.match(await p.innerText('#pairCue'),/恢复自然动作/);
    await p.click('#pairJump');
    assert.equal(await p.locator('#pairPhases .selected').count(),1);
    await p.click('#pairDetails summary');
    assert.ok(await p.locator('.diffRow').count()>=5);
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    console.log('Offline reference workflow passed.');
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
