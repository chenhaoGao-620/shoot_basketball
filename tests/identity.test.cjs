'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Identity=require('../identity'),Demo=require('../demo'),Motion=require('../analysis');
const Chart=require('../shot-chart'),Group=require('../group-analysis'),Velocity=require('../velocity'),Linear=require('../linear');
function session(){
 const raw=structuredClone(Demo.raw);
 raw.forEach(f=>Object.assign(f,{trackId:'A',track:'tracked'}));
 return {w:960,h:540,raw,hz:30,side:'right',video:true};
}
function split(s,at,choice,next='B',ready=true,stop=at,tracked=true){
 const old=structuredClone(s);
 for(let i=stop;i<old.raw.length;i++)
   old.raw[i]={t:i/30,lm:null,trackId:null,track:i===stop?'cut':'stopped'};
 const seed={lm:s.raw[at].lm,trackId:next,t:at/30};
 const {prefix,review}=Identity.prepare(old,seed,30,'right');
 const record=Identity.decide(review,choice,ready);
 const updated=prefix.slice(0,at).concat(s.raw.slice(at).map(f=>({...f,trackId:next})));
 updated[at].selectionId=next;
 if(!tracked)Object.assign(updated[at],{trackId:null,track:'lost',lm:null});
 Identity.commit(updated,30,record);
 assert.equal(old.raw[at].identityReview,undefined);
 assert.equal(old.raw[stop].track,'cut');
 return {...s,raw:updated};
}
function clip(s,id=1){
 return {id,session:s,result:Motion.analyze(s.raw,960,540),calibration:{trackId:'A',t:0,top:{x:425,y:155},foot:{x:410,y:470}}};
}
test('only an explicit same-person judgment links IDs; no association mutates the independent track runs',()=>{
 for(const choice of ['same','unknown','different',undefined,'other']){
   const s=split(session(),75,choice),h=Identity.history(s.raw),r=h.identityReviews[0];
   assert.equal(r.from.id,'A');assert.equal(r.to.id,'B');assert.equal(r.from.t,74/30);
   assert.equal(r.decision,['same','unknown','different'].includes(choice)?choice:'unconfirmed');
   assert.equal(r.source,r.decision==='unconfirmed'?'unconfirmed':'manual');
   assert.deepEqual(h.identityGroups,choice==='same'?[['A','B']]:[['A'],['B']]);
   assert.ok(s.raw[75].cut&&s.raw[75].breakTrack);
   assert.equal(Chart.trackRuns(s)[75],75);
   const c=clip(s),d=Group.build([c],true);
   assert.equal(c.result.shots.length,6);assert.match(d.reason,/连续片段/);
   assert.ok(!Velocity.build(d).allowed);
   const v=Linear.build(d,[c],189);
   assert.ok(v.lines[0].points.some(Boolean));
   assert.ok(v.lines.slice(1).every(l=>l.points.every(p=>!p)));
 }
});
test('manual association never bridges measured positions, angles, velocities or gaps',()=>{
 for(const stop of [35,32]){
   const s=split(session(),35,'same','B',true,stop);
   const c=clip(s);c.result=Motion.analyze(s.raw,960,540,'right',[30/30,39/30]);
   const d=Group.build([c],true),v=Velocity.build(d),m=Linear.build(d,[c],189);
   for(let j=0;j<d.chart.steps.length;j++){
     const a=30+d.chart.steps[j],b=39+d.chart.steps[j];
     if(a>=stop)assert.equal(d.chart.lines[0].points[j],null);
     if(b<35)assert.equal(d.chart.lines[1].points[j],null);
     if(a>=stop-1){assert.equal(v.lines[0].points[j],null);assert.equal(m.lines[0].points[j],null)}
     if(b<=35){assert.equal(v.lines[1].points[j],null);assert.equal(m.lines[1].points[j],null)}
   }
   assert.ok(s.raw.slice(stop,35).every(f=>!f.lm&&!f.trackId));
 }
});
test('review uses latest reliable observation, refuses unavailable evidence and never substitutes an earlier ID',()=>{
 const s=session();
 s.raw[74].repeat=true;s.raw[73].lm[12].visibility=.2;
 const d=split(s,75,'same');assert.equal(d.raw[75].identityReview.from.t,72/30);
 s.raw[74].trackId='different';
 const r=split(s,75,'same').raw[75].identityReview;
 assert.equal(r.from,null);assert.equal(r.linked,false);assert.equal(r.decision,'unconfirmed');
 assert.equal(split(session(),75,'same','B',false).raw[75].identityReview.linked,false);
 const failed=split(session(),75,'same','B',true,75,false);
 assert.equal(failed.raw[75].identityReview.linked,false);
 assert.equal(Identity.prepare(s,{t:1},15,'right').prefix.length,0);
 assert.equal(Identity.prepare(s,{t:1},30,'left').prefix.length,0);
});
test('identities retain manual origin through several cuts; independent people are excluded from matched files',()=>{
 const s=split(split(split(session(),75,'same'),150,'different','C'),225,'same','D');
 const log=Identity.history(s.raw);
 assert.deepEqual(log.identityGroups,[['A','B'],['C','D']]);
 assert.equal(log.identityReviews.length,3);
 const d=Group.build([clip(s),clip(session(),2)],true);
 assert.ok(d.rows[0].eligible&&d.rows[1].eligible);
 assert.ok(d.rows.slice(2,6).every(r=>!r.eligible&&r.reason.includes('未关联')));
});
test('explicit cross-shot selection pools complete throws only after both confirmations',()=>{
 const s=split(session(),225,'same'),c=clip(s);
 const d=Group.build([c],true,[],{across:true});
 assert.equal(d.reason,'',JSON.stringify(d.rows.map(r=>[r.link,r.reason,r.view])));
 assert.deepEqual(d.indices,[0,1,2,3,4,5]);
 assert.ok(d.joined);
 const v=Velocity.build(d),j=v.steps.indexOf(0),p=v.statistics.right.elbow[j];
 const xs=v.lines.map(l=>l.points[j].right.elbow);
 const mean=xs.reduce((t,x)=>t+x,0)/6;
 assert.equal(p.n,6);assert.equal(p.mean,mean);
 assert.equal(p.variance,xs.reduce((t,x)=>t+(x-mean)**2,0)/5);
 for(const no of [Group.build([c],false,[],{across:true}),Group.build([c],true),
   Group.build([c],true,[0,1,2],{across:true}),Group.build([c],true,[1,2,3,4],{across:true})]){
   assert.ok(no.reason);
   assert.equal(Velocity.build(no).statistics.right.elbow[j].mean,null);
 }
});
function pooled(c){return Group.build([c],true,[],{across:true})}
function calibrated(s){
 const c=clip(s);
 c.scales={225:{...c.calibration,t:226/30,trackId:'B',trackStart:225}};
 return c;
}
test('cross-cut speed needs separate scales and never silently borrows a scale',()=>{
 const s=split(session(),225,'same'),c=clip(s),d=pooled(c);
 const j=d.chart.steps.indexOf(0);
 const partial=Linear.build(d,[c],189);
 assert.deepEqual(partial.calibrations.map(r=>r.valid),[true,false]);
 assert.ok(partial.lines.slice(3).every(l=>l.points.every(p=>!p)));
 assert.equal(partial.statistics.right.wrist[j].n,3);
 assert.equal(partial.statistics.right.wrist[j].mean,null);
 c.scales=calibrated(s).scales;
 const full=Linear.build(d,[c],189);
 assert.deepEqual(full.calibrations.map(r=>[r.valid,r.trackStart]),[[true,0],[true,225]]);
 assert.ok(full.allowed);
 const p=full.statistics.right.wrist[j],xs=full.lines.map(l=>l.points[j].right.wrist);
 const mean=xs.reduce((t,x)=>t+x,0)/6;
 assert.equal(p.n,6);assert.equal(p.mean,mean);
 assert.equal(p.variance,xs.reduce((t,x)=>t+(x-mean)**2,0)/5);
 c.scales[225]={...c.calibration};
 const wrong=Linear.build(d,[c],189);
 assert.ok(!wrong.allowed&&wrong.lines.slice(3).every(l=>l.points.every(p=>!p)));
});
test('cross-cut statistics require every selected shot at the same phase for that joint',()=>{
 const s=split(session(),225,'same'),c=calibrated(s);
 const release=Math.round(c.result.shots[0].release*30);
 s.raw[release+1].lm[16].visibility=.05;
 const d=pooled(c),j=d.chart.steps.indexOf(0);
 assert.equal(d.reason,'');assert.equal(d.indices.length,6);
 for(const v of [Velocity.build(d),Linear.build(d,[c],189)]){
   const w=v.statistics.right.wrist;
   assert.equal(v.lines[0].points[j].right.wrist,null);
   assert.equal(w[j].n,5);assert.equal(w[j].mean,null);assert.equal(w[j].variance,null);
   assert.equal(v.statistics.right.knee[j].n,6);assert.ok(Number.isFinite(v.statistics.right.knee[j].variance));
   assert.ok(Number.isFinite(w[j-1].mean));
   assert.equal(w.at(-1).seconds,1.5);
   assert.ok(w.some(p=>p.seconds>.25&&Number.isFinite(p.variance)));
   assert.ok(w.filter(p=>p.n<6||p.seconds===1.5).every(p=>p.mean===null&&p.variance===null));
 }
});
test('cross-cut screening excludes incomplete or moving throws and rejects mismatched views',()=>{
 const s=split(session(),225,'same'),c=clip(s);
 c.result.shots[0].load=null;c.result.shots[1].follow=null;
 s.raw[Math.round(30*c.result.shots[3].release)].pan={x:2,y:3};
 const d=pooled(c);
 assert.deepEqual(d.indices,[2,4,5]);assert.ok(d.rows[0].reason&&d.rows[1].reason&&d.rows[3].reason);
 assert.ok(Velocity.build(d).allowed);
 const other=split(session(),225,'same');
 for(const f of other.raw.slice(225))f.lm[23].x+=.034;
 const mismatch=pooled(clip(other));
 assert.match(mismatch.reason,/肩髋投影差异/);assert.ok(!Velocity.build(mismatch).allowed);
 assert.ok(Velocity.build(mismatch).statistics.right.elbow.every(p=>p.mean===null&&p.variance===null));
});
test('an ID, automatic return, unconfirmed review or a different player cannot enroll a run',()=>{
 for(const choice of ['unknown','different','unconfirmed','same']){
   const s=split(session(),225,choice);
   if(choice==='same')s.raw[225].identityReview.source='automatic';
   const c=clip(s);
   assert.equal(Identity.connections(s,c.result).size,0);
   assert.ok(!Velocity.build(pooled(c)).allowed);
 }
 const s=split(session(),225,'same');s.raw[300].breakTrack=true;s.raw[300].reassociated=true;
 const d=pooled(clip(s));
 assert.deepEqual(d.indices,[0,1,2,3]);
 const chain=split(split(session(),150,'same'),300,'same','C');
 assert.equal(pooled(clip(chain)).indices.length,6);
 const a=clip(split(split(session(),150,'same'),300,'different','C')),b=clip(session(),2);
 const mixed=Group.build([a,b],true,[],{across:true});
 assert.equal(mixed.reason,'');assert.equal(mixed.joined,true);
 assert.deepEqual(mixed.indices,[0,1,2,3,6,7,8,9,10,11]);
 assert.ok(Velocity.build(mixed).allowed);
});
