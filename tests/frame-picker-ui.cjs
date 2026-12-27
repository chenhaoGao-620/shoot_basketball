'use strict';
// Same source in two containers to exercise independent UI state only.
// No second real trial, no condition confirmation, no pooling.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'..');
const file=path.join(require('os').homedir(),'Downloads','free_throw_01.mp4');
const dir=path.join(root,'verification','free-throw-follow');
if(process.env.FLOW_SNAP)fs.mkdirSync(dir,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
   const p=await browser.newPage({viewport:{width:1360,height:940}}),errors=[];
   p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
   p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
   await p.context().setOffline(true);
   await p.goto(require('url').pathToFileURL(path.join(root,'index.html')).href);
   const click=s=>p.click(s,{timeout:9000});
   const snap=async(s,name)=>{if(process.env.FLOW_SNAP)await p.locator(s).screenshot({path:path.join(dir,name+'.png'),animations:'disabled'})};
   async function prepare(){
     await p.waitForSelector('#regionSeek:enabled');
     if(await p.isEnabled('#hz'))await p.selectOption('#hz','30');
     if(await p.isEnabled('#side'))await p.selectOption('#side','right');
     assert.equal(await p.inputValue('#hz'),'30');assert.equal(await p.inputValue('#side'),'right');
     const r=await p.locator('#roiCanvas').boundingBox();
     const move=(x,y)=>p.mouse.move(r.x+x*r.width,r.y+y*r.height,{steps:6});
     await move(.7812662331,.5456444141);await p.mouse.down();await move(.9315353128,.9928229665);await p.mouse.up();
     await click('#identify');await p.waitForSelector('#start:enabled');await click('#start');
   }
   const tile=i=>'#strip button[data-i="'+i+'"]';
   async function open(group,current){
     await click(group?'#groupPickRelease':'#pickRelease');
     await p.waitForSelector('#strip[data-ready=true]',{timeout:15000});
     const tiles=await p.locator('#strip button').evaluateAll(bs=>bs.map(b=>[+b.dataset.i,+b.querySelector('canvas')?.dataset.decoded,b.disabled]));
     console.log('21 samples',await p.innerText('.pick-meta'),tiles.filter(([i,t,x])=>!i||!t||x));
     assert.equal(tiles.length,21);
     tiles.forEach(([i,t,disabled],j)=>{assert.equal(i,41+j);assert.ok(Math.abs(i/30-t)<1e-5);assert.ok(!disabled)});
     assert.ok(await p.locator(tile(51)).evaluate(b=>b.classList.contains('origin')));
     assert.ok(await p.locator(tile(current)).evaluate(b=>b.classList.contains('current')));
     assert.equal(await p.isDisabled('#applyFrame'),true);
   }
   async function dump(group){
     if(!group){
       if(!(await p.isVisible('#export')))await click('#reportToggle');
       await click('#export');
     }
     const [d]=await Promise.all([p.waitForEvent('download'),click(group?'#groupJson':'#json')]);
     const json=JSON.parse(fs.readFileSync(await d.path(),'utf8'));
     if(!group)await click('#close');
     return json;
   }
   async function choose(i){await click(tile(i));await click('#applyFrame');await p.waitForSelector('#dialog',{state:'hidden'})}
   const check=(s,i,manual)=>{
     assert.equal(s.manual,manual);assert.equal(Math.round(s.estimate*30),51);
     assert.equal(Math.round(s.release*30),i);
   };
   if(process.argv[2]!=='group'){
     await click('#upload');await p.setInputFiles('#file',file);await prepare();
     await p.waitForSelector('#pickRelease:visible',{timeout:90000});
     await open(false,51);await click(tile(49));assert.doesNotMatch(await p.innerText('#frameHint'),/超出/);await snap('#dialog','choose');
     await click('#unchanged');check((await dump(false)).shots[0],51,false);
     await open(false,51);await choose(49);
     let d=await dump(false);check(d.shots[0],49,true);
     console.log('Recomputed',d.shots[0].action);
     assert.deepEqual(d.shots[0].action.durationMs,[833,900]);
     assert.equal(d.stages.evidence[0].conflict,false);
     assert.deepEqual(d.shotFlow.chart.steps.slice(-2),[44,45]);
     assert.equal(d.shotFlow.flow.last,94);
     assert.equal(d.shotFlow.flow.post.gaps[0].start,91);
     assert.equal(d.shotFlow.flow.post.gaps[0].end,94);
     assert.deepEqual(d.shotFlow.flow.post.resumed,[]);
     assert.equal(d.shotFlow.flow.action.follow.requestedEndSeconds,49/30+1.5);
     assert.equal(d.shotFlow.angular.lines[0].points.at(-1),null);
     await snap('#shotChart','manual-49');
     assert.equal(d.shotFlow.flow.events.release,49);assert.equal(d.shotFlow.chart.lines[0].anchor,49/30);
     assert.equal(d.frameAngularVelocity.lines[0].anchor,49/30);
     assert.match(await p.innerText('#table'),/833–900/);
     await open(false,49);await choose(61);
     d=await dump(false);check(d.shots[0],61,true);await open(false,61);
     await click('#restoreFrame');check((await dump(false)).shots[0],51,false);
     await p.setViewportSize({width:390,height:850});await open(false,51);
     await click(tile(49));await snap('#dialog','mobile');
     assert.ok(await p.locator('#dialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
     await p.keyboard.press('Escape');await p.waitForSelector('#dialog',{state:'hidden'});
     await p.setViewportSize({width:1360,height:940});
     console.log('Single OK');
   }
   if(process.argv[2]!=='single'){
     const buffer=fs.readFileSync(file);
     await click('#groupOpen');
     await p.setInputFiles('#groupFiles',[{name:'free_throw_01.mp4',mimeType:'video/mp4',buffer},
       {name:'free_throw_01-copy.mp4',mimeType:'video/mp4',buffer:Buffer.concat([buffer,Buffer.from([0,0,0,8,102,114,101,101])])}]);
     await p.waitForSelector('.g-item:nth-child(2)');await p.selectOption('#groupHz','30');
     await click('#groupPrepare');await prepare();await prepare();
     await click('#groupStart');await p.waitForSelector('#groupOutput:not([hidden])',{timeout:130000});
     const checkGroup=async (i,j)=>{
       const d=await dump(true);console.log('Group',d.rows.map(r=>[r.clipId,r.shot.estimate,r.shot.release,r.shot.manual]),d.chart.lines.map(l=>l.anchor));
       assert.equal(d.rows.length,2);assert.equal(d.confirmed,false);
       [i,j].forEach((k,n)=>{check(d.rows[n].shot,k,k!==51);assert.equal(d.chart.lines[n].anchor,k/30);
         const obs=d.rows[n].observation;
         assert.equal(obs.first,22);assert.equal(obs.last,k+45);
         assert.equal(d.chart.steps.at(-1),45);assert.equal(d.frameAngularVelocity.steps.at(-1),45);
         assert.ok(Math.abs(obs.post.requestedEndSeconds-(k/30+1.5))<1e-6);
         assert.equal(obs.post.gaps[0].start,91);assert.equal(obs.post.gaps[0].end,Math.min(k+45,94));
         const line=d.chart.lines[n],v=d.frameAngularVelocity.lines[n];
         assert.ok(Number.isFinite(line.points[d.chart.steps.indexOf(15)].right.elbow));
         for(const [ix,step] of d.chart.steps.entries()){
           if(step+k<22||step+k>=91&&step+k<=94)assert.equal(line.points[ix],null);
           if(step+k>=90)assert.equal(v.points[ix],null);
         }
         assert.equal(d.frameAngularVelocity.lines[n].anchor,k/30)});
       assert.ok(d.frameAngularVelocity.statistics.right.knee.every(s=>s.mean===null&&s.variance===null));
     };
     await checkGroup(51,51);await click('#groupTable [data-row="1"]');
     await open(true,51);await click(tile(49));await snap('#dialog','choose-group');await click('#unchanged');
     await checkGroup(51,51);await open(true,51);await choose(49);await checkGroup(51,49);
     await click('#groupTable [data-row="0"]');await open(true,51);await choose(48);
     await checkGroup(48,49);await snap('#groupChart','group');await snap('#groupTrials','group-trials');await click('#groupTable [data-row="1"]');await open(true,49);
     await click('#restoreFrame');await checkGroup(48,51);
     console.log('Group OK');
   }
   assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
