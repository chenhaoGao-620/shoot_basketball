// Run offline against the local free_throw_01.mp4, with the hand-drawn ROI
// from the original report. Playwright keeps its exports in the test context.
'use strict';
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const Motion=require('../analysis'),Group=require('../group-analysis'),Velocity=require('../velocity');
const Linear=require('../linear');
const video=process.argv[2]||path.join(require('node:os').homedir(),'Downloads','free_throw_01.mp4');
const count=(line,key='elbow')=>line.points.filter(p=>Number.isFinite(p?.right[key])).length;
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-7,a+' != '+b);
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
  const p=await browser.newPage({viewport:{width:1360,height:890}}),errors=[];
  await p.context().setOffline(true);
  // Observe the actual picture drawn on replay, independently of its clock label.
  await p.addInitScript(()=>{
    const base=CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage=function(image,...args){
      if(this.canvas.id==='stage'&&image instanceof HTMLVideoElement){
        const frame=new VideoFrame(image);window.drawnTime=frame.timestamp/1e6;frame.close();
      }
      return base.call(this,image,...args);
    };
  });
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await p.goto(require('node:url').pathToFileURL(path.join(root,'index.html')).href);
  await p.click('#upload');await p.setInputFiles('#file',video);await p.waitForSelector('#regionSeek:enabled');
  await p.selectOption('#hz','30');await p.selectOption('#side','right');
  // Verify every actual decoded timestamp, including positions after tracking stops.
  const audit=await p.evaluate(async()=>{
    const src=URL.createObjectURL(document.querySelector('#file').files[0]);
    const v=await Pose.open(src),issues=[],pts=new Set(),images=new Set();
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
    canvas.width=160;canvas.height=90;
    for(const hz of [30,15]){
      for(let i=0;i<Math.round(v.duration*hz);i++){
        const f=await Pose.frameAt(v,i/hz,hz);
        const image=new VideoFrame(v);
        if(f.timingIssue||f.mediaTime!==image.timestamp/1e6||Math.abs(f.mediaTime-i/hz)>1e-5)issues.push([hz,i,f.mediaTime]);
        image.close();if(hz===30){
          pts.add(f.mediaTime);ctx.drawImage(v,0,0,160,90);
          images.add(canvas.toDataURL());
        }
      }
    }
    v.removeAttribute('src');v.load();URL.revokeObjectURL(src);return [pts.size,images.size,issues];
  });
  console.log('Decoded times and unique images',audit);assert.deepEqual(audit,[144,144,[]]);
  const r=await p.locator('#roiCanvas').boundingBox();
  const move=(x,y)=>p.mouse.move(r.x+x*r.width,r.y+y*r.height,{steps:6});
  await move(.7812662331,.5456444141);await p.mouse.down();await move(.9315353128,.9928229665);await p.mouse.up();
  await p.click('#identify');await p.waitForSelector('#start:enabled');await p.click('#start');
  await p.waitForSelector('dialog[open]',{state:'hidden',timeout:100000});
  const host=p.locator('#shotChart'),clock=host.locator('.sc-clock');
  // This regression check intentionally uses the original 37-position view.
  await host.locator('.sc-scope').selectOption('window');
  assert.equal(await clock.inputValue(),'frame');
  assert.match(await host.locator('.sc-intro').innerText(),/°\/帧/);
  assert.match(await host.locator('.sc-plot').innerText(),/0 帧/);
  await p.locator('#seek').evaluate(el=>{el.value='1.59';el.dispatchEvent(new Event('input'))});
  for(const index of [48,49,50,51,52,51]){
    if(index!==48)await p.click(index===51&&await p.inputValue('#seek')>1.72?'#stepBack':'#stepNext');
    await p.waitForFunction(i=>Math.abs(window.drawnTime-i/30)<.00001,index,{timeout:4000});
    assert.ok(Math.abs(+await p.inputValue('#seek')-index/30)<.001);
  }
  console.log('Verified paused seek, forward and backward actual frames 48–52');
  const number=()=>host.locator('[data-panel="2"] [data-line="0"] circle').count();
  const angularCount=await number();
  console.log('Screen',await p.innerText('#meta'),await p.innerText('#trackingWarning'),angularCount);
  if(process.env.SNAP)await host.screenshot({path:path.join(root,'verification','罚球逐帧角度变化.png'),animations:'disabled'});
  await host.locator('[data-quantity=linear]').click();
  assert.match(await host.locator('.sc-read').innerText(),/躯干长\/帧/);
  const moveCount=await number();
  assert.equal(await p.locator('#singleSpeedDetails .speed-type').inputValue(),'linear');
  assert.ok(moveCount>5);
  if(process.env.SNAP)await host.screenshot({path:path.join(root,'verification','罚球逐帧相对移动.png'),animations:'disabled'});
  await clock.selectOption('second');
  assert.match(await host.locator('.sc-intro').innerText(),/m\/s/);
  assert.equal(await number(),0);
  await host.locator('[data-quantity=speed]').click();
  assert.match(await host.locator('.sc-intro').innerText(),/°\/s/);
  await clock.selectOption('frame');
  await p.click('#reportToggle');
  const csv=p.locator('#singleSpeedDetails .speed-csv');
  assert.equal(await p.locator('#singleSpeedDetails .speed-type').inputValue(),'angular');
  const [out]=await Promise.all([p.waitForEvent('download'),csv.click()]);
  const lines=fs.readFileSync(await out.path(),'utf8').split(/\r?\n/);
  await p.selectOption('#singleSpeedDetails .speed-type','linear');
  const [out2]=await Promise.all([p.waitForEvent('download'),csv.click()]);
  const motionRows=fs.readFileSync(await out2.path(),'utf8').split(/\r?\n/);
  assert.ok(motionRows[0].includes('躯干长/帧'));
  console.log('CSV',lines[0]);
  assert.match(lines[0],/°\/帧/);assert.match(lines[0],/相对帧/);
  await p.click('#export');
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#json')]);
  const d=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
  const {shots,raw,shotChart:g,frameAngularVelocity:a,frameRelativeSpeed:m,angularVelocity:v}=d;
  assert.equal(shots.length,1);const mark=Math.round(shots[0].release*d.hz),first=mark+g.steps[0];
  assert.equal(mark,51);
  const win=raw.slice(28,65),chart=a.lines[0],rel=m.lines[0],seconds=v.lines[0];
  console.log('ROI',d.roi,'shot',mark,shots[0].release,'run',shots[0].segment,'repeat',win.filter(f=>f.repeat).length,
   'angles',count(g.lines[0]),'angular/frame',count(chart),'elbow motion/frame',count(rel),'scale',rel.torsoPixels,'speed/s',count(seconds));
  console.log('Tracking',d.trackHistory.events);
  assert.ok(win.every(f=>!f.repeat&&!f.timingIssue&&Number.isFinite(f.mediaTime)&&Math.abs(f.t-f.mediaTime)<1e-5));
  assert.equal(angularCount,count(chart));assert.equal(angularCount,28);
  assert.equal(count(g.lines[0]),30);assert.equal(moveCount,28);
  assert.equal(moveCount,count(rel));assert.equal(d.heightCm,null);
  assert.equal(a.units.value,'°/帧');assert.equal(m.units.value,'躯干长/帧');assert.equal(v.units.value,'°/s');
  assert.ok(a.statistics.right.elbow.every(x=>x.mean===null&&x.variance===null));
  assert.ok(m.statistics.right.elbow.every(x=>x.mean===null&&x.variance===null));
  // Compare with the old export on the very same 37 positions. No manual
  // change to the mark in the browser or in the user's saved files.
  const oldTime=52/30;
  const session={raw,w:d.w,h:d.h,hz:d.hz,video:true,side:d.side};
  const fixed=Group.build([{id:1,session,result:Motion.analyze(raw,d.w,d.h,d.side,[oldTime])}],false,[],{legacy:true});
  const sameWindow=Velocity.build(fixed,true).lines[0];
  console.log('Same old window 28…64, valid angle and rate',count(fixed.chart.lines[0]),count(sameWindow));
  assert.equal(sameWindow.anchor,oldTime);assert.equal(count(sameWindow),29);
  // Negative controls use copies of this one shot. A missing or repeated
  // centre invalidates its own derivative and both neighbouring derivatives.
  for(const patch of [{repeat:true},{timingIssue:'off-grid'},{mediaTime:null},{lm:null}]){
    const changed=raw.slice();changed[45]={...changed[45],...patch};
    const clip={id:1,session:{...session,raw:changed},result:{shots}};
    // Group analysis needs complete stage evidence. Reuse the original
    // computed stages and change only the samples passed to the chart.
    clip.result=Motion.analyze(raw,d.w,d.h,d.side);
    const data=Group.build([clip],false,[],{legacy:true});
    for(const v of [Velocity.build(data,true),Linear.build(data,[clip],null,true)]){
      for(const j of [44,45,46])assert.ok(!Number.isFinite(v.lines[0].points[j-first]?.right.elbow));
    }
  }
  const baseline=path.join(path.dirname(video),'投篮分析-报告 (2).json');
  if(fs.existsSync(baseline)){
    const old=JSON.parse(fs.readFileSync(baseline,'utf8'));
    if(old.hz===30&&old.shots?.[0]?.release===oldTime&&old.raw.length===144){
      assert.equal(old.raw.slice(28,65).filter(f=>f.repeat).length,11);
      assert.equal(count(old.angularVelocity.lines[0]),1);
      console.log('Original 28…64, valid angle and rate',count(old.shotChart.lines[0]),count(old.angularVelocity.lines[0]));
    }
  }
  assert.equal(lines.length,38);
  const xy=(f,id)=>['x','y'].map((k,i)=>(f.lm[id][k]-(f.lm[23][k]+f.lm[24][k])/2)*(i?d.h:d.w));
  for(let j=0;j<chart.points.length;j++){
    const index=first+j,x=chart.points[j]?.right.elbow,y=rel.points[j]?.right.elbow;
    const csvRow=lines[j+1].split(',');
    assert.equal(+csvRow[14],j-24);
    assert.equal(+csvRow[17],index);close(+csvRow[6],raw[index].t);close(+csvRow[16],raw[index].mediaTime);
    if(!Number.isFinite(x))assert.equal(csvRow[7],'');
    else{
      const before=g.lines[0].points[j-1],after=g.lines[0].points[j+1];
      const delta=after.right.elbow-before.right.elbow;
      close(x,delta/2);close(+csvRow[7],x);close(seconds.points[j].right.elbow,delta/(after.mediaTime-before.mediaTime));
    }
    if(Number.isFinite(y)){
      const b=xy(raw[index-1],14),c=xy(raw[index+1],14);
      close(y,Math.hypot(b[0]-c[0],b[1]-c[1])/2/rel.torsoPixels);
      close(+motionRows[j+1].split(',')[7],y);
    }else assert.equal(motionRows[j+1].split(',')[7],'');
    if(index<=30){assert.ok(!Number.isFinite(x));assert.ok(!Number.isFinite(y))}
  }
  for(const l of [chart,rel]){
    const indices=l.points.flatMap((f,j)=>Number.isFinite(f?.right.elbow)?[first+j]:[]);
    assert.deepEqual(indices,Array.from({length:28},(_,i)=>35+i));
    console.log('Right elbow indices',indices,'0.70 to first separated image, interior only',indices.filter(i=>i>21&&i<49).length);
  }
  console.log('Load/mark/follow',shots[0].load,shots[0].release,shots[0].follow);
  const auditRows=raw.slice(21,first+chart.points.length).map((f,i)=>{
    const index=i+21,j=index-first;
    const state=f.track!=='tracked'?'球员未确认':f.small?'远景':f.repeat?'重复画面':f.moving?'运镜':j<0?'窗口外':
      !Number.isFinite(g.lines[0].points[j]?.right.elbow)?'关节证据不足':
      !Number.isFinite(chart.points[j]?.right.elbow)?'缺少连续三帧':'有效';
    return [index,f.t,f.mediaTime,index-mark,state,...[12,14,16].map(id=>f.lm?.[id]?.visibility),
      g.lines[0].points[j]?.right.elbow,chart.points[j]?.right.elbow,rel.points[j]?.right.elbow];
  });
  console.log('States',Object.fromEntries([...new Set(auditRows.map(row=>row[4]))].map(k=>[k,auditRows.filter(row=>row[4]===k).map(row=>row[0]).join(' ')])));
  if(process.env.SNAP){
    const title=['采样帧（从0起）','采样秒','解码帧秒','相对自动标记帧','右肘角速度状态','右肩可见度','右肘可见度','右腕可见度','右肘角 °','右肘角速度 °/帧','右肘相对髋中心速率 躯干长/帧'];
    fs.writeFileSync(path.join(root,'verification','罚球逐帧读数.csv'),'\uFEFF'+[title,...auditRows].map(row=>row.map(x=>x??'').join(',')).join('\r\n'));
  }
  console.log('Timing and per-frame UI passed');assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
