// Multi-file sessions live independently of the single player and the reference player.
'use strict';
function createGroupView({upload,stop,modal,close,drawPose}){
 const $=id=>document.getElementById(id),on=(id,fn)=>$(id).onclick=fn;
 const esc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const val=(x,unit='°')=>Number.isFinite(x)?x.toFixed(1)+unit:'没捕捉到';
 const label=(c)=>String(clips.indexOf(c)+1).padStart(2,'0')+'　'+c.name;
 let clips=[],seq=0,data,active,media,controller,busy=false,adding=false,excluded=new Set();
 const get=id=>clips.find(c=>c.id===+id);
 const player=$('groupVideo'),overlay=$('groupBones');
 let chart;
 function createChart(){return createMotionView({host:$('groupChart'),mode:'group',modal,close,stop:()=>player.pause(),visit:(index,t)=>{
   const row=data.rows[index];review(get(row.clipId),row.localIndex,t);
 }})}
 function clearSelection(){
   $('groupConfirm').checked=false;
   excluded.clear();
 }
 function open(files=[]){
   if(busy||adding)return;
   stop();document.body.classList.add('inGroup');$('groupWorkspace').hidden=false;
   if(files.length)add(files);else render();
   window.scrollTo(0,0);
 }
 on('groupBack',()=>{
   if(busy||adding)return;
   release();$('groupWorkspace').hidden=true;document.body.classList.remove('inGroup');
   window.scrollTo(0,0);window.dispatchEvent(new Event('resize'));
 });
 function ask(title,prompt,fn){
   modal(title,'<p>'+esc(prompt)+'</p><div class="g-actions"><button id="gNo">取消</button><button class="primary" id="gYes">确定</button></div>');
   on('gNo',close);on('gYes',()=>{close();fn()});
 }
 function release(){
   player.onloadedmetadata=player.onseeked=player.ontimeupdate=player.onerror=null;
   player.pause();player.removeAttribute('src');player.load();
   if(media)URL.revokeObjectURL(media);
   media=null;active=null;$('groupPlayer').hidden=true;
 }
 // Compare local bytes only if lengths match. File names alone are not unique.
 async function sameFile(a,b){
   if(a.size!==b.size)return false;
   const step=1024*1024;
   for(let i=0;i<a.size;i+=step){
     const [u,v]=await Promise.all([a,b].map(async f=>new Uint8Array(await f.slice(i,i+step).arrayBuffer())));
     for(let j=0;j<u.length;j++)if(u[j]!==v[j])return false;
   }
   return true;
 }
 async function add(files){
   if(busy||adding)return;
   adding=true;const notes=[];let added=0;
   try{
     renderQueue();
     for(const file of files){
       if(!file.type.startsWith('video/')&&!/\.(mp4|mov|m4v|webm)$/i.test(file.name)){notes.push(file.name+' 不是可识别的视频');continue}
       let duplicate=false;
       for(const c of clips)if(await sameFile(c.file,file)){duplicate=true;break}
       if(duplicate){notes.push(file.name+' 内容重复，未再添加');continue}
       clips.push({file,id:++seq,name:file.name,edits:new Set()});added++;
     }
   }catch{notes.push('读取文件失败，请检查原文件是否可用。')}
   finally{
     adding=false;if(added)clearSelection();
     $('groupMessage').textContent=notes.join('。');render();
   }
 }
 on('groupAdd',()=>{$('groupFiles').value='';$('groupFiles').click()});
 on('groupEmpty',()=>$('groupAdd').click());
 $('groupFiles').onchange=e=>add([...e.target.files]);
 on('groupClear',()=>ask('清空本组','本组的分析和手动标记将清空，保留原视频和单视频分析。',()=>{
   release();clips=[];clearSelection();$('groupMessage').textContent='';render();
 }));
 function prepare(c,chain){
   if(busy||!c)return;
   player.pause();
   const next=()=>clips.find(a=>a!==c&&!a.plan&&!a.result);
   const config=c.plan||c.session;
   const prev={group:true,source:c.session,side:$('groupSide').value,hz:+$('groupHz').value,region:config?.region||'custom',
      roi:config?.roi||null,time:c.session?.alert?.stopped?c.session.alert.time:config?.seed?.t||0};
   upload(c.file,false,prev,{title:'确认本组球员　'+(clips.indexOf(c)+1)+' / '+clips.length,
     caption:chain&&next()?'确认此人，继续下一段':'确认此人，加入待分析列表',
     submit:(_file,side,hz,_ref,region,roi,seed,_prev,{prefix,record})=>{
       c.plan={side,hz,region,roi,seed,prefix,record};c.error=null;
       // Keep the existing result until a replacement scan has actually succeeded.
       clearSelection();render();
       // Reuse the same open dialog. A queued close event would dispose the next preview.
       if(chain&&next())prepare(next(),true);else close();
     }
   });
 }
 on('groupPrepare',()=>prepare(clips.find(c=>!c.plan&&!c.result),true));
 function outcome(c){
   if(c.error)return c.error;
   if(c.plan)return c.plan.seed.trackId+(c.plan.prefix.length?' · 已确认续跟位置，等待分析':' · 已确认球员，等待分析');
   if(!c.result)return '待框选球员';
   const {raw,alert,hz}=c.session,s=c.result.shots;
   const missing=s.filter(a=>a.review||a.candidate||a.moving).length;
   let note=s.length?s.length+' 个标记'+(missing?' · '+missing+' 个待复核':''):'没捕捉到可靠出手。';
   if(s.some(a=>a.moving))note+=' · 有运镜，相关投次不计入一致性统计。';
   if(!s.length){
     if(c.manual)note+='手动标记已清空，可恢复自动标记。';
     else if(!raw.some(f=>f.track==='tracked'))note+='未能持续定位所选球员。';
     else if(alert?.stopped&&c.result.segments.some(seg=>seg.partial))note+='中断前可见抬臂，没捕捉到足够的后续动作。';
     else if(!alert?.stopped){
       const off=c.session.side==='right'?1:0;
       const arm=raw.filter(f=>f.track==='tracked'&&!f.repeat&&[11,13,15].every(k=>Motion.known(f.lm,k+off)));
       if(arm.length<Math.max(3,hz*.15))note+='投篮侧肩肘腕共同可见的独立帧太少。';
       else if(c.result.segments.at(-1)?.partial)note+='片尾可见抬臂，但伸展或随挥证据不足。';
       else note+='连续画面中没有足够的抬臂、伸展与随挥证据。';
     }
   }
   if(alert)note+=' '+alert.message;
   const {ids,identityReviews}=TargetPicker.audit(raw);
   if(identityReviews.length)note+=' '+TrackIdentity.caption(identityReviews.at(-1));
   return (ids.length?ids.join(' / ')+' · ':'')+note;
 }
 function renderQueue(){
   const lock=busy||adding,ready=clips.filter(c=>c.plan).length,pending=clips.filter(c=>!c.plan&&!c.result).length;
   const done=clips.filter(c=>c.result).length;
   $('groupCount').textContent=clips.length?'· '+clips.length+' 段':'';
   $('groupMeta').textContent=clips.length?done+' / '+clips.length+' 段已分析　·　'+clips.reduce((a,c)=>a+(c.result?.shots.length||0),0)+' 个出手标记　·　每段独立追踪与计时':'分别选择同一人的视频，逐段确认球员，再合并投篮结果。';
   $('groupEmpty').hidden=!!clips.length;
   $('groupClear').hidden=!clips.length;
   for(const id of ['groupAdd','groupBack','groupClear','groupEmpty'])$(id).disabled=lock;
   $('groupSide').disabled=$('groupHz').disabled=lock||!!(ready+done);
   $('groupStep').hidden=lock||!clips.length||(!ready&&!pending);
   $('groupWorking').hidden=!busy;
   $('groupPrepare').hidden=!pending;
   $('groupStart').disabled=!ready;
   $('groupStart').textContent=pending&&ready?'分析已确认的 '+ready+' 段':'开始合组分析';
   $('groupHint').textContent=pending?'还有 '+pending+' 段待确认。未确认的片段不会参与分析。':'已准备 '+ready+' 段。逐段分析，失败的片段会单独说明。';
   $('groupList').innerHTML=clips.map(c=>{
     const btn=(a,s)=>'<button data-act="'+a+'" '+(lock?'disabled':'')+'>'+s+'</button>';
     const warn=c.error||c.result&&(!c.result.shots.length||c.session.alert||c.result.shots.some(s=>s.moving||s.review));
     return '<div class="g-item" data-id="'+c.id+'"><div><b>'+esc(label(c))+'</b><p class="'+(warn?'g-warn':'')+'">'+esc(outcome(c))+'</p></div><div class="g-actions">'+
       (c.result?btn('review','回看与校正'):'')+(c.session?.alert?btn('interrupt','回看中断处'):'')+
       (c.session?.raw.some(f=>f.identityReview)?btn('identity','身份核对记录'):'')+
       btn('prepare',c.result||c.plan?'重新框选':'框选球员')+btn('delete','移除')+'</div></div>';
   }).join('');
 }
 on('groupList',e=>{
   const b=e.target.closest('button');if(!b||busy||adding)return;
   const c=get(b.closest('[data-id]').dataset.id);
   if(b.dataset.act==='prepare')prepare(c,false);
   if(b.dataset.act==='review')review(c);
   if(b.dataset.act==='interrupt')review(c,-1,c.session.alert.time);
   if(b.dataset.act==='identity')TrackIdentity.inspect(modal,c.file,TrackIdentity.history(c.session.raw).identityReviews);
   if(b.dataset.act==='delete'){
     const remove=()=>{if(c===active)release();clips=clips.filter(a=>a!==c);clearSelection();render()};
     if(c.result)ask('移除此段','移除 '+c.name+' 的本组结果和标记？原视频不受影响。',remove);else remove();
   }
 });
 async function analyze(c,progress,signal){
   const {side,hz,region,roi,seed,prefix}=c.plan,url=URL.createObjectURL(c.file);
   let video;
   try{
     video=await Pose.open(url,signal);
     const {videoWidth:w,videoHeight:h,duration}=video;
     const raw=await Pose.scan(video,hz,signal,progress,roi,seed,prefix);
     signal.throwIfAborted();
     if(!raw.length)throw Error('没有可读帧');
     TrackIdentity.commit(raw,hz,c.plan.record);
     const result=Motion.analyze(raw,w,h,side);
     c.session={w,h,duration,raw,side,hz,video:true,region,roi,seedTime:seed.t,alert:TargetPicker.summary(raw)};
     c.result=result;c.plan=null;c.error=null;c.manual=false;c.calibration=null;c.scales=null;c.edits.clear();
   }finally{
     if(video){video.removeAttribute('src');video.load()}
     URL.revokeObjectURL(url);
   }
 }
 async function run(){
   if(busy||adding)return;
   const queue=clips.filter(c=>c.plan);if(!queue.length)return;
   busy=true;controller=new AbortController();release();clearSelection();$('groupDetails').open=false;
   $('groupMessage').textContent='';$('groupOutput').hidden=true;renderQueue();
   $('groupProgress').value=0;
   try{
     for(const [j,c] of queue.entries()){
       if(controller.signal.aborted)break;
       const progress=(i,n)=>{$('groupProgress').value=(j+i/n)/queue.length;
         $('groupProgressNote').textContent=(j+1)+' / '+queue.length+'　'+c.name+'　'+Math.round(100*i/n)+'%'};
       progress(0,1);
       try{await analyze(c,progress,controller.signal)}
       catch(e){if(controller.signal.aborted)break;c.error='本段处理失败。'+e.message+(c.result?' 保留上次结果。':'')}
       renderQueue();
     }
   }finally{
     if(controller.signal.aborted)$('groupMessage').textContent='已停止。已完成的片段保留，其余可以继续分析。';
     busy=false;controller=null;render();
     if(data?.rows.length)$('groupScale').scrollIntoView({block:'start'});
   }
 }
 on('groupStart',()=>{
   if(clips.some(c=>c.manual&&c.plan))ask('重新分析已标记的视频','重新分析成功后，这些视频的手动标记将由新结果替换。',run);
   else run();
 });
 on('groupCancel',()=>controller?.abort());
 function render(){
   renderQueue();
   const results=clips.filter(c=>c.result);
   $('groupOutput').hidden=!results.length||busy;
   if(!results.length){data=null;chart?.update(null,[]);return}
   chart??=createChart();
   const confirmed=$('groupConfirm').checked;
   const linked=results.some(c=>TrackIdentity.connections(c.session,c.result).size>0);
   data=GroupAnalysis.build(results,confirmed,[...excluded],{across:linked&&confirmed});
   $('groupAcross').hidden=!linked;
   if(linked)$('groupAcross').querySelector('span').textContent=confirmed?
     data.indices.length+' 投入选。'+(data.reason||'各投独立计算，按出手标记同图叠加。'):
     '已保留人工身份关联。确认拍摄条件后，完整投篮可按出手标记合组。';
   const {rows,indices,metrics,reason,overview}=data;
   chart.update(data,results);
   $('groupConfirm').disabled=!rows.length;
   $('groupVerdict').innerHTML='<b>'+esc(overview.title)+'</b><span>'+indices.length+' / '+rows.length+' 投通过初筛并勾选</span><p>'+esc(reason||overview.reason)+'</p>'+
     (!reason?'<p>请结合各项有效投数和原画面，复核同一动作阶段的差异。</p>':'');
   $('groupMetrics').hidden=!rows.length;
   $('groupMetrics').innerHTML='<table><thead><tr><th>观察项</th><th>有效投次</th><th>均值</th><th>样本方差</th><th>说明</th></tr></thead><tbody>'+
     metrics.map(m=>{
       const empty=m.n?'未统计':'没捕捉到';
       return '<tr><td>'+esc(m.label)+'</td><td>'+m.n+' / '+m.total+'</td><td>'+(m.mean==null?empty:val(m.mean,m.unit))+'</td><td>'+(m.variance==null?empty:val(m.variance,m.unit+'²'))+'</td><td>'+esc(!m.n?'没捕捉到':reason?'见上方条件':m.reason||'按有效投次')+'</td></tr>';
     }).join('')+'</tbody></table>';
   const windowCell=flow=>{
     if(!flow)return '没捕捉到';
     const a=flow.action,f=a.follow;
     return (a.startSeconds?a.startSeconds[0].toFixed(3):'起点未知')+' 至 '+f.requestedEndSeconds.toFixed(3)+' 秒'+
       '<br>出手后肘角 '+f.angles.elbow+'/'+f.retained+'，膝角 '+f.angles.knee+'/'+f.retained+
       (f.gaps.length?'<br>'+[...new Set(f.gaps.map(g=>g.reason))].join('、')+'，留空':'');
   };
   $('groupTable').innerHTML=rows.length?'<table><thead><tr><th>纳入</th><th>投次</th><th>视频 / 片内投次</th><th>标记秒</th><th>来源</th><th>肘角</th><th>蓄力膝角</th><th>蓄力髋角</th><th>躯干倾角</th><th>低点至标记</th><th>下蹲至出手后 1.5 秒</th><th>复核</th></tr></thead><tbody>'+
     rows.map(({index:i,clipId,localIndex,shot:s,values:v,eligible,excluded:skip,reason:why,observation})=>
       '<tr><td><input type="checkbox" data-include="'+i+'" aria-label="纳入第 '+(i+1)+' 投" '+(eligible?skip?'':'checked':'disabled')+'></td>'+
       '<td><button data-row="'+i+'" class="plain">第 '+(i+1)+' 投 ↗</button></td><td>'+esc(get(clipId).name)+' / '+(localIndex+1)+'</td><td>'+s.release.toFixed(2)+'</td><td>'+(s.manual?'手动':s.candidate?'候选':'自动估计')+'</td>'+
       [v.elbow,v.knee,v.hip,v.lean].map(x=>'<td>'+val(x)+'</td>').join('')+'<td>'+val(v.tempo,' ms')+'</td><td>'+windowCell(observation)+'</td><td>'+esc(why||(skip?'已取消':'通过初筛'))+'</td></tr>').join('')+'</tbody></table>':
       '没捕捉到出手。请在上方逐段回看，确认球员和出手帧。';
   $('groupCsv').disabled=!rows.length;
 }
 $('groupConfirm').onchange=render;
 on('poolSettings',()=>$('groupReport').scrollIntoView({block:'center'}));
 $('groupTable').onchange=e=>{
   const i=+e.target.dataset.include;if(!Number.isInteger(i))return;
   if(e.target.checked)excluded.delete(i);else excluded.add(i);render();
 };
 on('groupTable',e=>{const b=e.target.closest('[data-row]');if(!b)return;const r=data.rows[+b.dataset.row];review(get(r.clipId),r.localIndex)});
 function frame(){
   if(!active)return;
   const {raw,hz,w,h,side}=active.session;
   const i=Math.min(raw.length-1,Math.round(player.currentTime*hz)),f=raw[i];
   const ctx=overlay.getContext('2d');ctx.clearRect(0,0,w,h);
   if(f.lm)drawPose(ctx,f.lm,w,h,side,null,Math.min(h/540,w/520));
   $('groupSeek').value=i;
   $('groupTime').textContent=f.t.toFixed(2)+' 秒 · '+TargetPicker.badge(f)+(!f.lm?' · 没捕捉到':f.repeat?' · 重复帧':'');
   $('groupPrev').disabled=i===0;$('groupNext').disabled=i===raw.length-1;
   $('groupSave').disabled=!f.lm||f.track!=='tracked'||!!f.repeat||player.seeking||!player.paused;
 }
 function drawLoop(){if(active&&!player.paused){frame();requestAnimationFrame(drawLoop)}}
 player.onplay=drawLoop;player.onpause=frame;
 function seek(i){
   if(!active)return;
   const raw=active.session.raw,f=raw[Math.max(0,Math.min(raw.length-1,i))];
   player.pause();player.currentTime=Pose.seekTime(player,f.t,f);
   frame();
 }
 function choices(idx){
   const pick=$('groupPick'),shots=active.result.shots;
   pick.replaceChildren(...shots.map((s,i)=>new Option('调整片内第 '+(i+1)+' 投　'+s.release.toFixed(2)+' 秒',i)),new Option('新增一投','new'));
   pick.value=shots[idx]?idx:'new';
   $('groupPickRelease').hidden=pick.value==='new';
   $('groupRemoveMark').disabled=pick.value==='new';
   $('groupAuto').hidden=!active.manual;
   $('groupReviewHint').textContent=outcome(active)+' 暂停后可逐帧核对。跟踪中断时，请先重新框选。';
 }
 function review(c,idx=0,time){
   if(busy||!c?.result)return;
   release();active=c;const {raw,hz,w,h}=c.session;
   $('groupPlayer').hidden=false;$('groupPlaybackTitle').textContent=label(c);
   overlay.width=w;overlay.height=h;
   $('groupSeek').max=raw.length-1;
   $('groupEditNote').textContent='';$('groupSave').disabled=true;
   choices(idx);
   const t=time??c.result.shots[idx]?.release??c.session.alert?.time??c.session.seedTime;
   player.onloadedmetadata=()=>seek(Math.round(t*hz));
   player.onseeked=player.ontimeupdate=frame;
   player.onerror=()=>{$('groupEditNote').textContent='此片段无法回放。'};
   media=URL.createObjectURL(c.file);player.src=media;player.load();
   $('groupPlayer').scrollIntoView({block:'center'});
 }
 $('groupSeek').oninput=e=>seek(+e.target.value);
 on('groupPrev',()=>seek(+$('groupSeek').value-1));on('groupNext',()=>seek(+$('groupSeek').value+1));
 on('groupReturn',()=>{player.pause();$(data.rows.length?'groupChart':'groupQueue').scrollIntoView()});
 $('groupPick').onchange=e=>{
   const s=active.result.shots[+e.target.value];
   $('groupPickRelease').hidden=!s;
   $('groupRemoveMark').disabled=!s;if(s)seek(Math.round(s.release*active.session.hz));
 };
 on('groupPickRelease',()=>{
   if(!active||busy)return;
   const c=active,index=+$('groupPick').value;
   player.pause();
   ShotPicker.open({session:c.session,file:c.file,shots:c.result.shots,index,modal,close,
     label:label(c)+' · 第 '+(index+1)+' 投',onApply:(t,restore)=>{
       if(active!==c)return;
       edit('save',t,restore);seek(Math.round(t*c.session.hz));
     }});
 });
 function edit(kind,time,restore=false){
   const c=active;if(!c)return;
   const {raw,w,h,hz,side}=c.session,i=+$('groupPick').value;
   const t=time??raw[+$('groupSeek').value].t,old=c.result.shots[i];
   const times=c.result.shots.filter(s=>s!==old).map(s=>s.release);
   if(kind==='save'){
     if(times.some(a=>Math.abs(a-t)<.35)){$('groupEditNote').textContent='已有相邻标记，请选中这次投篮直接调整。';return}
     times.push(t);times.sort((a,b)=>a-b);
   }
   if(old)c.edits.delete(old.release);
   if(kind==='save'&&!restore)c.edits.add(t);
   if(kind==='reset')c.edits.clear();
   c.manual=kind!=='reset';
   const origins=ShotPicker.origins(c.result.shots,kind==='save'?i:-1,t);
   c.result=Motion.analyze(raw,w,h,side,c.manual?times:null,c.edits,origins);
   clearSelection();render();choices(kind==='save'?times.indexOf(t):0);frame();
   $('groupEditNote').textContent='已重算总图与统计。请重新核对本组条件和纳入的投次。';
 }
 on('groupSave',()=>edit('save'));on('groupRemoveMark',()=>edit('remove'));on('groupAuto',()=>edit('reset'));
 function save(content,name,type){
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type}));a.download='投篮合组-'+name;a.click();
   setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 }
 on('groupJson',()=>{
   const sources=clips.map(c=>({id:c.id,name:c.name,status:outcome(c),duration:c.session?.duration,side:c.session?.side,
      hz:c.session?.hz,roi:c.session?.roi,seedTime:c.session?.seedTime,tracking:c.session?.alert,trackHistory:c.session?TargetPicker.audit(c.session.raw):null,segments:c.result?.segments}));
   save(JSON.stringify({sources,...data,...chart.report()}),'分析.json','application/json');
 });
 on('groupCsv',()=>{
   const head=['全组投次','文件','片内投次','标记秒','标记来源','肘角度','膝角度','髋角度','躯干倾角度','低点至标记毫秒','纳入初筛','备注','下蹲最早秒','下蹲最晚秒','随挥观察至秒','出手后采样数','出手后肘角有效数','出手后膝角有效数','随挥缺失区间','屈膝低点秒（双膝）','持续伸膝秒','去重原帧号','出手后保留位置数'];
   const rows=data.rows.map(r=>[r.index+1,get(r.clipId).name,r.localIndex+1,r.shot.release,r.shot.manual?'手动':r.shot.candidate?'候选':'自动估计',
      ...['elbow','knee','hip','lean','tempo'].map(k=>r.values[k]??'没捕捉到'),data.indices.includes(r.index)?'是':'否',r.reason||data.reason,
      ...(r.observation?.action.startSeconds||['','']),r.observation?.post.requestedEndSeconds??'',
      r.observation?.post.planned??'',r.observation?.action.follow.angles.elbow??'',r.observation?.action.follow.angles.knee??'',
      r.observation?.post.gaps.map(g=>g.start+'–'+g.end+' '+g.reason).join('、')??'',r.observation?.action.bottom??'',r.observation?.action.rise??'',
      r.observation?.removed.join('、')??'',r.observation?.post.retained??'']);
   const quote=x=>'"'+String(x).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';
   save('\uFEFF'+[head,...rows].map(row=>row.map(quote).join(',')).join('\r\n'),'逐投.csv','text/csv;charset=utf-8');
 });
 return {open};
}
