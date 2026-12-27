// Both input modes use exactly the same clock, reliability rules and report.
function createMotionView({mode,host,visit,modal,close,stop}){
 const multi=mode==='group';
 const scale=document.getElementById(mode+'Scale'),report=document.getElementById(mode+'SpeedDetails');
 const view=ShotChartView.create(host,visit,{title:multi?'多视频合组 · 关节运动曲线':'投篮关节运动曲线'});
 const finite=Number.isFinite;
 let clips=[],data,angular,relative,frameAngular,frameMotion,slots=[];
 const basis=document.createElement('select');
 basis.className='sc-clock';basis.setAttribute('aria-label','曲线计量方式');
 basis.add(new Option('按帧','frame'));basis.add(new Option('按秒','second'));
 host.querySelector('.sc-options').prepend(basis);
 const byFrame=()=>basis.value==='frame';
 let flow=null,fullData=null,clockData=null;
 const scope=document.createElement('select');
 scope.className='sc-scope sc-side-select';scope.setAttribute('aria-label','观察区间');
 scope.add(new Option('下蹲至出手后 1.5 秒','flow'));scope.add(new Option('原出手窗口','window'));
 scope.hidden=true;basis.before(scope);
 const useFlow=()=>!!flow&&scope.value==='flow';
 const review=multi?null:FlowReview.create(host,visit);
 scale.className='panel scale-bar';
 scale.innerHTML='<div class="g-head"><div class="g-actions"><label>大致身高 <input id="'+mode+'Height" type="number" min="50" max="280" step="any" inputmode="decimal" placeholder="厘米"> cm</label>'+
  '<select aria-label="选取标定视频或连续片段" class="scale-clip"></select><button class="calibrate">标定身高</button></div><span class="scale-state"></span></div>'+
  '<p>按帧对比无需身高。仅在需要 m/s 时输入身高并逐段标定，同一位置站直，手动点头顶与脚底。</p>';
 scale.hidden=true;
 const input=scale.querySelector('input'),pick=scale.querySelector('select'),mark=scale.querySelector('button'),note=scale.querySelector('.scale-state');
 const height=()=>input.valueAsNumber>=50&&input.valueAsNumber<=280?input.valueAsNumber:null;
 report.innerHTML='<div class="g-head"><h2>速度差异与一致性</h2><div class="g-actions"><select class="speed-type" aria-label="速度种类"><option value="angular">角速度</option><option value="linear">相对移动速度</option></select>'+
  '<select class="speed-side" aria-label="速度侧别"><option value="right">右侧</option><option value="left">左侧</option></select>'+
  '<select class="speed-joint" aria-label="速度关节"></select><button class="speed-csv">导出当前曲线 CSV</button></div></div>'+
  '<p class="speed-summary"></p><div class="dataScroll speed-data"></div>'+
  '<div class="speed-method"><b>怎样计算</b><p>按帧以出手标记为第 0 帧。取连续三张可靠采样画面，用前后角度之差除以 2，得到 °/帧。相对移动取关节相对双髋中点的前后位移长度，除以 2 和本投固定的躯干长。左右肩髋距离各取中位数后平均，至少需 5 帧双侧可见。同一采样率、相近机位、相同播放速度才适合比较。帧指分析采样帧，可能与相机原帧不同。</p>'+
  '<p>按帧主图逐投移除已核实的短重复画面，每帧指去重后的一个采样间隔。缺失、遮挡、长时间定格和切镜保留空位。各投相同帧序可能对应不同秒数，请核对拍摄与转码条件。按秒图和单投的原出手窗口仍使用原采样时间。点击任一读数可回到原画面。</p>'+
  '<p>主图从估计下蹲起点观察至标记后 1.5 秒，以原视频时间限定范围。起点不清时仅回看可见时段。末端取不晚于 1.5 秒的最后一个采样位置，视频不足保持空白。零点是姿态估计或人工标记，不能保证与真正离手完全重合。</p>'+
  '<p>按秒时用前后两幅画面的实际时间差，角速度单位为 °/s。相对移动速度先从各关节的画面像素坐标减去同帧两髋中心，再用标定身高（米）除以站立高度（像素）换算，取二维速度大小，单位为 m/s。每段仅在标定所在连续镜头使用固定比例。相对坐标能抵消共同平移，无法消除镜头转动、透视、景深变化或变焦，也不表示人在场地上的绝对速度。慢放视频的秒数是播放时间。</p>'+
  '<p>只汇总已确认同人、同条件、同阶段的投篮。每个位置须至少 3 投，且勾选投次全部可靠。偏差为本投减同一时点均值，极差为最大值减最小值，样本方差分母为 n − 1。没有共同有效位置就不统计，不根据波动判断动作对错。</p></div>';
 const type=report.querySelector('.speed-type'),side=report.querySelector('.speed-side'),joint=report.querySelector('.speed-joint');
 function refreshDetails(){
   report.hidden=!angular?.lines.length;if(report.hidden)return;
   const a=useFlow()&&byFrame()?(type.value==='linear'?flow.movement:flow.angular):
     visible(type.value==='linear'?(byFrame()?frameMotion:relative):(byFrame()?frameAngular:angular));
   report.hidden=!a.lines.length;if(report.hidden)return;
   const prev=joint.value,names=a.names||ShotChart.names;
   joint.replaceChildren(...Object.entries(names).map(([k,v])=>new Option(v,k)));
   joint.value=Object.hasOwn(names,prev)?prev:'elbow';
   const col=side.value,k=joint.value,unit=a.units.value,varUnit=a.units.variance;
   const digits=a.linear?(a.perFrame?4:3):(a.perFrame?2:1),varianceDigits=a.linear?(a.perFrame?7:5):(a.perFrame?3:1);
   const stats=a.statistics[col][k],summary=a.summary[col][k],fmt=(v,d=digits)=>finite(v)?v.toFixed(d):'没捕捉到';
   const info=report.querySelector('.speed-summary');
   info.textContent='共同有效位置 '+summary.valid+' / '+summary.total+'　'+(summary.valid?
      '最大极差 '+fmt(summary.peakRange)+' '+unit+'，在 '+(a.perFrame?summary.peakStep+' 帧':summary.peakSeconds.toFixed(2)+' 秒')+'。各有效位置的平均样本方差 '+fmt(summary.averageVariance,varianceDigits)+' '+varUnit+'。':
      a.reason||'缺少同一阶段的共同有效数据，暂不统计。');
   const labels=[a.perFrame?'相对帧':'相对秒','统计有效投数','均值','样本方差 '+varUnit,'极差',...a.lines.map(l=>'第 '+(l.index+1)+' 投（偏差）')];
   const table=stats.map((p,j)=>{
     const row=[a.perFrame?p.step:p.seconds.toFixed(2),p.n+' / '+a.selectedCount,...[p.mean,p.variance,p.range].map((x,i)=>finite(x)?fmt(x,i===1?varianceDigits:digits):'未统计')];
     return '<tr'+(p.step===0?' class="speed-zero"':'')+'>'+row.map(x=>'<td>'+x+'</td>').join('')+
       a.lines.map(l=>{
         const v=l.points[j]?.[col][k],delta=p.deviations[l.index];
         return '<td>'+(finite(v)?'<button class="plain" data-i="'+l.index+'" data-j="'+j+'">'+fmt(v)+(finite(delta)?'（'+(delta>0?'+':'')+fmt(delta)+'）':'')+'</button>':'没捕捉到')+'</td>';
       }).join('')+'</tr>';
   }).join('');
   report.querySelector('.speed-data').innerHTML='<table><caption>速度和偏差单位均为 '+unit+'，点击实测值回看</caption><thead><tr>'+labels.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+table+'</tbody></table>';
   if(a.linear&&a.issues.length)info.textContent+=' '+a.issues.join(' ');
   if(useFlow())info.textContent=(flow.flow.events.onset?'下蹲至出手后 1.5 秒':'起点未知，仅供回看')+' · '+(col==='right'?'右':'左')+names[k]+'速度有效位置 '+a.lines[0].points.filter(p=>finite(p?.[col][k])).length+' / '+(a.steps.length-2)+'。两端没有段内三帧，单投不做组内统计。'+(a.issues||[]).join(' ');
   report.querySelector('.speed-data').onclick=e=>{
     const b=e.target.closest('button[data-i]');if(b)visit(+b.dataset.i,a.lines.find(l=>l.index===+b.dataset.i).points[+b.dataset.j].t);
   };
   report.querySelector('.speed-csv').onclick=()=>{
     const title=['视频序号','片内投次','全局投次','侧别','关节','相对秒','本片采样秒','速度 '+unit,'统计有效次数','入选次数','均值 '+unit,'样本方差 '+varUnit,'极差 '+unit,'偏差 '+unit,'相对帧','采样率 Hz','解码帧秒','本片采样帧序号（从0起）','可见度提示'];
     const rows=a.lines.flatMap(l=>{
       const raw=clips.find(c=>c.id===l.clipId)?.session.raw;
       return stats.map((p,j)=>{
         const index=l.sourceFrames?l.sourceFrames[j]:finite(l.anchor)?Math.round(l.anchor*a.hz)+p.step:null;
         const f=raw?.[index];
         const hint=col==='right'&&k==='elbow'&&l.points[j]?.rightElbowCaution?'计算所用右肘可见度偏低':'';
         const seconds=a.compacted?(f&&finite(l.anchor)?+(f.t-l.anchor).toFixed(6):null):p.seconds;
         return [l.clipId,l.localIndex+1,l.index+1,col,names[k],seconds,f?.t,l.points[j]?.[col][k],p.n,a.selectedCount,p.mean,p.variance,p.range,p.deviations[l.index],p.step,a.hz,f?.mediaTime,f?index:null,hint,a.compacted?'去重后相对帧':'原采样帧'];
       });
     });
     title.push('对齐帧口径');
     const link=document.createElement('a');link.href=URL.createObjectURL(new Blob(['\uFEFF'+[title,...rows].map(row=>row.map(v=>v??'').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
     link.download=(a.extended?'至出手后1.5秒-':'')+(a.perFrame?'按帧-':'按秒-')+(a.linear?'相对移动速度':'角速度')+'-'+(col==='right'?'右':'左')+names[k]+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
   };
 }
 type.onchange=side.onchange=joint.onchange=refreshDetails;
 host.addEventListener('click',e=>{
   const which=e.target.closest('[data-quantity]')?.dataset.quantity;
   if(which==='speed'||which==='linear'){
     type.value=which==='speed'?'angular':'linear';refreshDetails();
   }
 });
 host.querySelector('.sc-side').addEventListener('change',e=>{
   if(e.target.value!=='both'){side.value=e.target.value;refreshDetails()}
 });
 function visible(series){
   if(!series||!data.across)return series;
   return {...series,lines:data.indices.map(i=>series.lines[i])};
 }
 const chosen=()=>slots.find(s=>s.key===pick.value);
 function status(){
   const c=chosen();
   const short=c?.range&&c.range.end-c.range.start<2;
   mark.disabled=!c||!height()||!!short;mark.textContent=c?.calibration?'重新标定':'标定身高';
   const valid=relative?.calibrations?.filter(x=>x.valid).length||0;
   note.textContent=short?'此段不足 3 帧，无法计算速度。':!height()?(input.value?'请检查身高，单位为厘米。':'仅 m/s 需要标定。'):'已标定 '+valid+' / '+slots.length+' 段'+(c?.calibration?'　当前标定帧 '+c.calibration.t.toFixed(2)+' 秒':'');
 }
 function display(preferred,keep=false){
   if(!data)return;
   relative=clips.some(c=>c.file)?Linear.build(clockData,clips,height()):null;
   status();
   const frames=byFrame(),motion=frames?frameMotion:relative;
   type.options[1].disabled=!motion;
   if(!motion)type.value='angular';
   if(preferred)type.value=preferred==='linear'?'linear':'angular';
   scope.hidden=!flow;
   if(useFlow()&&frames)view.update(flow.chart,flow.angular,flow.movement,preferred,keep);
   else {
     const displayed=frames?data:clockData;
     view.update(visible({...displayed.chart,perFrame:frames,statistics:displayed.statistics,selectedCount:data.indices.length,allowed:!data.reason,reason:data.reason}),visible(frames?frameAngular:angular),visible(motion),preferred,keep);
   }
   review?.update(useFlow()?flow:null,clips[0]?.session);
   refreshDetails();
 }
 input.oninput=()=>{status();if(input.value==='')display('speed')};
 basis.onchange=()=>display(null,true);
 scope.onchange=()=>update(fullData,clips);
 input.onchange=()=>{if(height())basis.value='second';display(height()&&slots.some(c=>c.calibration)?'linear':'speed')};
 pick.onchange=status;
 mark.onclick=()=>{
   const slot=chosen();if(!slot||!height())return;
   const {clip:c,range,calibration}=slot;
   stop();
   Calibration.pick({file:c.file,session:c.session,calibration,range,modal,close,onSave:cal=>{
     if(range){
       c.scales??={};c.scales[range.start]=cal;
       if(c.calibration===calibration)c.calibration=null;
     }else c.calibration=cal;
     slot.calibration=cal;if(cal)basis.value='second';display(cal?'linear':'speed');
   }});
 };
 function update(next,src,reset=false){
   fullData=next;data=next;clips=src;scale.hidden=!src.some(c=>c.file);
   if(!next){review?.update(null);flow=null;view.update({lines:[]});report.hidden=true;angular=relative=frameAngular=frameMotion=null;input.value='';basis.value='frame';return}
   if(reset){input.value='';basis.value='frame'}
   const old=pick.value;
   slots=src.flatMap(Linear.slots);
   pick.replaceChildren(...slots.map(({clip:c,key,range:r})=>new Option(r?
     (multi?c.name+' · ':'')+r.id+' · '+c.session.raw[r.start].t.toFixed(2)+'–'+c.session.raw[r.end].t.toFixed(2)+' 秒':c.name,key)));
   pick.hidden=!multi&&slots.length<=1;
   if(slots.some(s=>s.key===old))pick.value=old;
   if(reset)side.value=data.chart.side;
   const hadFlow=!!flow;
   flow=!multi&&!data.across&&src.length===1&&src[0].file?src[0].singleFlow??ShotFlow.build(src[0]):null;
   if(reset||!hadFlow)scope.value=flow?'flow':'window';
   if(flow&&!useFlow()){
     data=GroupAnalysis.build(src,false,[],{legacy:true});data.chart.isGroup=false;
   }else if(flow)data.chart.flow=flow.flow;
   clockData=GroupAnalysis.onClock(data);
   angular=Velocity.build(clockData);
   frameAngular=Velocity.build(data,true);
   frameMotion=Linear.build(data,clips,null,true);
   display(reset?'speed':null);
 }
 function quality(){
   if(!fullData||!clips.some(c=>c.file))return null;
   const current=data===fullData;
   return CurveQuality.build(fullData,current?frameAngular:Velocity.build(fullData,true),
     current?frameMotion:Linear.build(fullData,clips,null,true),clips);
 }
 return {update,report:()=>({heightCm:height(),angularVelocity:angular,relativeSpeed:relative,curveQuality:quality(),
   speedBasis:basis.value,frameAngularVelocity:frameAngular,frameRelativeSpeed:frameMotion,
   ...(flow?{activeWindow:useFlow()?'flow':'window',shotChart:data.chart,shotFlow:flow}:{}),
   crossComparison:data?.across?{confirmed:data.confirmed,joined:data.joined,indices:data.indices,reason:data.reason,
    trials:data.rows.map(r=>({index:r.index,clipId:r.clipId,trackId:r.shot.trackId,segment:r.shot.segment,eligible:r.eligible,excluded:r.excluded,reason:r.reason}))}:null,
   calibrations:slots.map(s=>({clipId:s.clip.id,run:s.range,points:s.calibration||null}))})};
}
