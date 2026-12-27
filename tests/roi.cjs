const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const file=path.resolve(__dirname,'../字母哥投篮-多次动作片段.mp4');
const home=require('url').pathToFileURL(path.resolve(__dirname,'../index.html')).href;
const hz=+(process.env.HZ||15);
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try{
  const p=await b.newPage({viewport:{width:1280,height:875}});
  await p.context().setOffline(true);
  const errors=[],external=[];
  p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
  p.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())});
  const pic=async name=>{if(process.env.PREVIEW)await p.locator(name==='roi-preview'?'#dialog':'main').screenshot({path:'tools/'+name+'.png'})};
  async function select(){
    await p.click('#upload');await p.setInputFiles('#file',file);
    await p.waitForSelector('#regionSeek:enabled');await p.selectOption('#hz',String(hz));
    assert.ok(await p.isDisabled('#start'));assert.equal(await p.inputValue('#region'),'custom');
    const rect=await p.locator('#roiCanvas').boundingBox();
    const move=(x,y)=>p.mouse.move(rect.x+x*rect.width,rect.y+y*rect.height,{steps:6});
    await move(.575,.275);await p.mouse.down();await move(.78,.925);await p.mouse.up();
    await p.click('#identify');await p.waitForSelector('#start:enabled',{timeout:20000});
    await pic('roi-preview');
  }
  async function analyze(){
    await p.click('#start');
    await p.waitForFunction(()=>!document.querySelector('dialog').open||document.querySelector('#error')?.textContent,null,{timeout:230000});
    if(await p.isVisible('#error'))throw Error(await p.innerText('#error'));
    await p.waitForTimeout(300);
    await p.click('#reportToggle');await p.click('#export');
    const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#json')]);
    const data=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
    await p.click('#close');await p.click('#reportClose');
    return data;
  }
  await p.goto(home);
  if(!process.env.RIGHT_ONLY&&hz===15){
    // Explicit full-frame control: the unguarded baseline moved off the
    // right subject at the second sample. The UI now requires confirmation.
    await p.click('#upload');await p.setInputFiles('#file',file);
    await p.waitForSelector('#regionSeek:enabled');await p.selectOption('#hz','15');
    await p.selectOption('#region','full');await p.click('#identify');
    await p.waitForSelector('#start:enabled');
    const control=await analyze();
    console.log('Full-frame transfer check',control.trackingWarning);
    assert.ok(control.trackingWarning?.stopped);
    assert.ok(control.raw.every(f=>!f.lm||f.lm[12].x>.55));
    assert.equal(control.shots.length,0);
    await p.reload();
  }
  if(!process.env.LOSS_ONLY){
    await select();const r=await analyze();
    const xs=r.raw.filter(f=>f.lm?.[12]?.x!=null).map(f=>f.lm[12].x);
    console.log('User-drawn',hz,r.roi,'right shoulder positions',xs.length,Math.min(...xs),Math.max(...xs),
      'marks',r.shots.map(s=>s.release),r.trackingWarning);
    await pic('roi-right');
    assert.equal(r.region,'custom');assert.ok(r.roi.y>.25&&r.roi.height<.7);
    assert.ok(xs.length>r.raw.length*.84&&xs.every(x=>x>.55));
    assert.ok(r.shots.length===5);
    assert.equal(r.trackHistory.ids.length,1);
    assert.ok(r.raw.every(f=>f.track==='tracked'?f.trackId===r.trackHistory.ids[0]:!f.lm&&!f.trackId));
    assert.equal(r.raw.filter(f=>f.reassociated).length,r.trackHistory.returns);
    assert.ok(r.raw.every(f=>!f.reassociated||f.breakTrack));
    if(hz===15)assert.ok(r.trackHistory.returns>0);
    console.log('Tracking events',r.trackHistory.events);
    if(r.trackHistory.returns){
      await p.click('#trackJump');
      assert.match(await p.innerText('#trackBadge'),/遮挡|待核对/);
      await p.click('#reportToggle');
      const rec=p.locator('#trackHistory button').filter({hasText:'重新关联'});
      assert.equal(await rec.count(),r.trackHistory.returns);
      await rec.first().click();
      assert.match(await p.innerText('#trackBadge'),/已重新关联/);
      await p.click('#reportClose');
    }
    for(const s of r.shots)assert.ok(r.raw[Math.round(s.release*hz)].lm[12].x>.57);
  }
  if(!process.env.RIGHT_ONLY){
    // Controlled obstruction on decoded real frames, in memory only. Keep the
    // other people visible and use the actual detection and association code.
    await p.reload();await select();
    await p.evaluate(()=>{
      const draw=CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage=function(image,...args){
        const val=draw.call(this,image,...args);
        if(image instanceof HTMLVideoElement&&image.currentTime>=1.5&&image.currentTime<3.8&&args.length===8){
          const [sx,sy,sw,sh,dx,dy,dw,dh]=args;
          const left=Math.max(0,(image.videoWidth*.55-sx)/sw);
          this.fillStyle='#18191d';this.fillRect(dx+left*dw,dy,(1-left)*dw,dh);
        }
        return val;
      };
    });
    const r=await analyze();
    console.log('Loss',r.trackingWarning,r.shots.length,r.raw.filter(f=>f.lm).length);
    assert.equal(r.trackingWarning?.stopped,true);
    assert.ok(r.raw.filter(f=>f.t>=1.5).every(f=>!f.lm));
    assert.equal(r.shots.length,0);assert.equal(r.overview.state,'unknown');
    assert.ok(await p.isVisible('#reselect'));await pic('roi-lost');
    await p.click('#reselect');await p.waitForSelector('#regionSeek:enabled');
    assert.ok(+await p.inputValue('#regionSeek')>=1.5);
    assert.ok(await p.isDisabled('#start'));
    await p.click('#redraw');assert.ok(await p.isDisabled('#identify'));
    await p.locator('#regionSeek').evaluate(el=>{el.value=16;el.dispatchEvent(new Event('input'))});
    await p.waitForFunction(()=>parseFloat(document.getElementById('regionTime').textContent)>=15.95);
    await p.selectOption('#region','right');await p.click('#identify');
    await p.waitForSelector('#start:enabled');
    const resumed=await analyze();
    assert.ok(resumed.raw.filter(f=>f.t>=16&&f.lm?.[12]?.x>.6).length>15);
    assert.ok(resumed.raw.filter(f=>f.t>=1.5&&f.t<16).every(f=>!f.lm));
    assert.ok(resumed.raw.find(f=>f.t===16)?.breakTrack);
    assert.equal(resumed.trackHistory.ids.length,2);
    assert.equal(resumed.trackHistory.ids[0],r.trackHistory.ids[0]);
    assert.notEqual(resumed.raw[0].trackId,resumed.raw.find(f=>f.t===16).trackId);
    assert.equal(resumed.raw.find(f=>f.t===16).selectionId,resumed.trackHistory.ids[1]);
    console.log('Explicit re-selection resumed in a new segment at 16s.');
    await p.click('#changeRegion');await p.waitForSelector('#regionSeek:enabled');
    await p.setViewportSize({width:390,height:844});
    assert.ok(await p.evaluate(()=>document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1));
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('ROI regression passed');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
