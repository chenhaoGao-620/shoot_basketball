// Screen-plane speed of a landmark relative to the midpoint of both hips.
// A single standing calibration applies to one continuous track in one file.
// Torso length is used only to flag scale changes, never to rescale each frame.
(function(root){
 'use strict';
 const node=typeof module!=='undefined'&&module.exports;
 const Motion=node?require('./analysis'):root.Motion;
 const {interval,minVisibility,common:shared}=node?require('./shot-chart'):root.ShotChart;
 const names={shoulder:'肩',elbow:'肘',wrist:'腕',hip:'髋',knee:'膝',ankle:'踝'};
 const ids={shoulder:11,elbow:13,wrist:15,hip:23,knee:25,ankle:27};
 const sides=['left','right'],keys=Object.keys(ids),finite=Number.isFinite;

 function pixel(frame,id,s,key){
   const p=frame.lm?.[id];
   if(!Motion.known(frame.lm,id)||p.visibility<minVisibility(id,key)||(p.presence??1)<.6)return null;
   return {x:p.x*s.w,y:p.y*s.h};
 }
 function body(frame,s){
   const l=pixel(frame,23,s),r=pixel(frame,24,s);
   if(!l||!r)return null;
   const trunk=[l,r].map((hip,i)=>{
     const sh=pixel(frame,11+i,s);
     return sh?Math.hypot(sh.x-hip.x,sh.y-hip.y):null;
   });
   return {x:(l.x+r.x)/2,y:(l.y+r.y)/2,trunk};
 }
 function broken(frame,s){
   return !frame||frame.moving||frame.pan||((s.video||frame.track)&&frame.track!=='tracked');
 }
 function reference(clip,heightCm){
   const {session:s,calibration:c}=clip;
   const out={clipId:clip.id,t:c?.t??null,heightPixels:null,metresPerPixel:null,valid:false,reason:''};
   const fail=reason=>({out:{...out,reason}});
   if(!s?.raw?.length)return fail('没有姿态数据。');
   if(!finite(heightCm)||heightCm<=0)return fail('请输入有效的身高（厘米）。');
   if(!c?.top||!c?.foot||!finite(c.t))return fail('未标定站直时的头顶和脚底。');
   const reason=(node?require('./calibration'):root.Calibration).check(s,c);
   if(reason)return fail(reason);
   const px=c.foot.y-c.top.y;
   if(!finite(px)||px<=0)return fail('头顶与脚底的垂直像素差无效。');
   const i=Math.round(c.t*s.hz),frame=s.raw[i];
   const runs=(node?require('./shot-chart'):root.ShotChart).trackRuns(s);
   if((runs&&!(runs[i]>=0))||(c.trackId!=null&&c.trackId!==frame?.trackId)||
      (c.trackStart!=null&&c.trackStart!==runs?.[i]))return fail('标定的跟踪对象已变更或无法确认，请重新标定。');
   if(runs){out.trackId=frame.trackId;out.trackStart=runs[i]}
   if(broken(frame,s)||frame.small||frame.repeat||frame.cut||frame.breakTrack)
     return fail('标定帧不可靠，请另选固定机位站直的一帧。');
   const ref=body(frame,s);
   if(!ref||!ref.trunk.some(d=>d>0))return fail('标定帧没捕捉到双髋或肩。');
   // A re-acquisition or a camera move between the calibration and the shot
   // also invalidates the scale, even if the three measurement frames look good.
   const continuous=k=>{
     const a=s.raw[k-1],b=s.raw[k];
     if(runs&&(runs[k-1]!==runs[i]||runs[k]!==runs[i]))return false;
     return !broken(a,s)&&!broken(b,s)&&!b.cut&&!b.breakTrack&&Math.abs((b.t-a.t)*s.hz-1)<.01;
   };
   let lo=i,hi=i;
   while(lo>0&&continuous(lo))lo--;
   while(hi+1<s.raw.length&&continuous(hi+1))hi++;
   return {out:{...out,t:frame.t,valid:true,heightPixels:px,metresPerPixel:heightCm/100/px},
     ref,lo,hi,s};
 }

 // A single robust scale for this throw, never a height inferred from a box.
 // Use only visible shoulder-to-hip segments inside this trajectory.
 function frameReference(line,s){
   const samples=[];
   for(const p of line.points){
     if(!p)continue;
     const f=s.raw[Math.round(p.t*s.hz)];
     if(!f||broken(f,s)||f.repeat||f.small||f.timingIssue)continue;
     const b=body(f,s);
     if(b?.trunk.every(x=>finite(x)&&x>0))samples.push(b.trunk);
   }
   if(samples.length<5)return null;
   const median=xs=>{
     xs.sort((a,b)=>a-b);
     const mid=Math.floor(xs.length/2);
     return (xs[mid]+xs[Math.floor((xs.length-1)/2)])/2;
   };
   const trunk=[0,1].map(side=>median(samples.map(x=>x[side])));
   const span=(trunk[0]+trunk[1])/2;
   if(!finite(span)||span<Math.max(12,.06*Math.min(s.w,s.h)))return null;
   return {s,ref:{trunk},lo:0,hi:s.raw.length-1,perFrame:true,
     out:{valid:true,torsoPixels:span,samples:samples.length,trackId:line.trackId,trackStart:line.trackStart,t:line.anchor}};
 }
 function relative(p,ref,warn){
   if(!p)return null;
   const {lo,hi,s}=ref;
   const i=Math.round(p.t*s.hz),frame=s.raw[i];
   if(i<lo||i>hi||!frame||Math.abs(frame.t-p.t)>1e-5||frame.small&&!(ref.perFrame&&p.lowerOnly)||frame.repeat||frame.timingIssue||broken(frame,s))return null;
   const center=body(frame,s);
   if(!center){warn('双髋没捕捉到，相关时段留空。');return null}
   const ratios=center.trunk.map((d,i)=>finite(d)&&ref.ref.trunk[i]>0?d/ref.ref.trunk[i]:null);
   const known=ratios.filter(finite);
   if(!known.length){warn('没捕捉到可核对比例的同侧肩髋，相关时段留空。');return null}
   if(known.some(r=>Math.abs(r-1)>.22)){warn('疑似距离或焦距变化，相关时段留空。');return null}
   const point={t:p.t,ratios};
   for(const [offset,side] of sides.entries()){
     const values=point[side]={};
     for(const key of keys){
       if(p.lowerOnly&&(!p.lowerOnly[side]||!['knee','hip','ankle'].includes(key))){
         values[key]=null;continue;
       }
       const v=pixel(frame,ids[key]+offset,s,key);
       values[key]=v?{x:v.x-center.x,y:v.y-center.y}:null;
     }
   }
   return point;
 }
 function differentScale(a,b){
   const differences=a.ratios.map((v,i)=>finite(v)&&finite(b.ratios[i])?Math.abs(v-b.ratios[i]):null)
     .filter(finite);
   return !differences.length||differences.some(d=>d>.15);
 }
 function rate(a,b,c,dt,ref){
   if(!a||!b||!c)return null;
   const span=ref.perFrame?ref.out.torsoPixels:ref.out.heightPixels;
   // Reject discontinuities and isolated position spikes rather than
   // interpreting a jump in the tracked landmark as very fast motion.
   const maxStep=span*(ref.perFrame?Math.min(1.2,21/ref.s.hz):Math.min(.45,7.5/ref.s.hz));
   if(Math.hypot(a.x-b.x,a.y-b.y)>maxStep||Math.hypot(c.x-b.x,c.y-b.y)>maxStep||
     Math.hypot(b.x-(a.x+c.x)/2,b.y-(a.y+c.y)/2)>span*(ref.perFrame?.22:.08))return null;
   const distance=Math.hypot(c.x-a.x,c.y-a.y);
   return distance<span*1e-12?0:distance*(ref.perFrame?1/span:ref.out.metresPerPixel)/dt;
 }
 function measure(line,row,ref,warn){
   const blank=()=>({...line,points:line.points.map(()=>null)});
   if(!ref?.out.valid)return blank();
   const {hz}=ref.s;
   const [start,end]=row.shot.segment;
   const anchor=Math.round(line.anchor*hz);
   if(!finite(line.anchor)||line.trackId!==ref.out.trackId||line.trackStart!==ref.out.trackStart||
      ref.out.t<start||ref.out.t>end||anchor<ref.lo||anchor>ref.hi){
     warn('标定与出手之间有切镜、运镜或跟踪中断，需在同一连续片段重新标定。');
     return blank();
   }
   const positions=line.points.map(p=>relative(p,ref,warn));
   const points=positions.map((b,i)=>{
     const a=positions[i-1],c=positions[i+1];
     if(!a||!b||!c)return null;
     const src=line.points,dt=interval(src[i-1],src[i],src[i+1],hz,ref.perFrame);
     if(!dt)return null;
     if(differentScale(a,b)||differentScale(b,c)){
       warn('相邻帧的投影比例不稳定，相关时段留空。');return null;
     }
     const p={t:b.t,...('mediaTime' in src[i]?{mediaTime:src[i].mediaTime}:{})};
     for(const side of sides){
       p[side]={};
       for(const k of keys)p[side][k]=rate(a[side][k],b[side][k],c[side][k],dt,ref);
     }
     if(finite(p.right.elbow)&&[src[i-1],src[i],src[i+1]].some(q=>q.rightElbowCaution))p.rightElbowCaution=true;
     return p;
   });
   if(!points.some(Boolean))warn('没捕捉到连续三帧可靠的位置。');
   return {...line,points,...(ref.perFrame?{torsoPixels:ref.out.torsoPixels,scaleSamples:ref.out.samples}:{})};
 }

 function stats(samples,seconds,count,allowed){
   const n=samples.length;
   const out={seconds,n,mean:null,variance:null,range:null,deviations:{},minIndex:null,maxIndex:null};
   if(!allowed||n<3||n!==count)return out;
   const mean=out.mean=samples.reduce((sum,p)=>sum+p.value,0)/n;
   let min=samples[0],max=samples[0],squares=0;
   for(const p of samples){
     const d=out.deviations[p.index]=p.value-mean;
     squares+=d*d;
     if(p.value<min.value)min=p;
     if(p.value>max.value)max=p;
   }
   out.variance=squares/(n-1);out.range=max.value-min.value;
   out.minIndex=min.index;out.maxIndex=max.index;
   return out;
 }
 function summarize(series){
   const valid=series.filter(p=>finite(p.variance));
   const peak=valid.reduce((best,p)=>!best||p.range>best.range?p:best,null);
   return {valid:valid.length,total:series.length,
     averageVariance:valid.length?valid.reduce((sum,p)=>sum+p.variance,0)/valid.length:null,
     peakRange:peak?.range??null,peakSeconds:peak?.seconds??null,peakStep:peak?.step??null,
     peakMinIndex:peak?.minIndex??null,peakMaxIndex:peak?.maxIndex??null};
 }
 // Separate calibrations refer to the original local clock and run start.
 // A single clip ID is not a sufficient scale key after a manual reselection.
 function slots(clip){
   const {session:s,id}=clip,one={clip,key:String(id),calibration:clip.calibration};
   if(!s?.raw?.some(f=>f.identityReview))return [one];
   const runs=(node?require('./shot-chart'):root.ShotChart).trackRuns(s);
   if(!runs)return [one];
   const out=[];
   for(let i=0;i<runs.length;i++)if(runs[i]===i){
     let end=i;
     while(end+1<runs.length&&runs[end+1]===i)end++;
     const range={start:i,end,id:s.raw[i].trackId};
     const first=clip.calibration;
     const calibration=clip.scales?.[i]??(first&&runs[Math.round(first.t*s.hz)]===i?first:null);
     out.push({clip,key:id+':'+i,range,calibration});
     i=end;
   }
   return out.length?out:[one];
 }
 function build(data,clips,heightCm,perFrame=false){
   const {rows,indices}=data;
   const chart=perFrame?data.chart:(node?require('./shot-chart'):root.ShotChart).onClock(data.chart);
   const {hz,steps}=chart;
   const issues=new Set(),calibrations=[],refs=new Map();
   const height=perFrame?null:Number(heightCm);
   if(!perFrame&&(!finite(height)||height<=0))issues.add('请输入有效的身高（厘米）。');
   const sources=new Map(clips.map(c=>[String(c.id),c.session]));
   if(!perFrame)for(const [i,c] of clips.entries()){
     for(const {key,range,calibration} of slots(c)){
       const ref=reference({...c,calibration},height);
       if(range){
         ref.out.run=range;
         if(ref.out.valid&&ref.out.trackStart!==range.start){
           ref.out.valid=false;ref.out.reason='标定不在所选连续片段内。';
         }
       }
       ref.label=range?range.id+' · '+c.session.raw[range.start].t.toFixed(2)+' 秒起':'第 '+(i+1)+' 段';
       refs.set(key,ref);calibrations.push(ref.out);
       if(!ref.out.valid&&finite(height)&&height>0&&indices.some(j=>rows[j].clipId===c.id&&
           (!range||chart.lines[j].trackStart===range.start)))issues.add(ref.label+' · '+ref.out.reason);
     }
   }
   const lines=chart.lines.map((line,j)=>{
     const key=String(rows[j].clipId);
     const ref=perFrame?(sources.has(key)&&frameReference(line,sources.get(key))):
       refs.get(key+':'+line.trackStart)||refs.get(key);
     if(!ref)issues.add('第 '+(j+1)+' 投'+(perFrame?'没捕捉到足够的肩髋数据，无法确定固定尺度。':'缺少源视频。'));
     return measure(line,rows[j],ref,msg=>issues.add('第 '+(j+1)+' 投 · '+msg));
   });
   const selectedCount=indices.length;
   const ready=indices.every(i=>lines[i].points.some(Boolean));
   const allowed=data.confirmed===true&&!data.reason&&selectedCount>=3&&ready;
   const statistics={},summary={};
   const common=steps.map((_,j)=>shared(chart,rows,indices,j,1).filter(i=>lines[i].points[j]));
   for(const side of sides){
     statistics[side]={};summary[side]={};
     for(const key of keys){
       const series=statistics[side][key]=steps.map((step,j)=>{
         const samples=[];
         for(const index of common[j]){
           const value=lines[index].points[j][side][key];
           if(finite(value))samples.push({index,value});
         }
         return {step,...stats(samples,chart.compacted?null:step/hz,selectedCount,allowed)};
       });
       summary[side][key]=summarize(series);
     }
   }
   const unit=perFrame?'躯干长/帧':'m/s';
   return {...chart,linear:true,velocity:false,perFrame,names,lines,statistics,summary,selectedCount,allowed,
     indices:[...indices],reason:data.reason||(!ready?(perFrame?'未全部捕捉到可靠的相对移动。':'所选投次未全部完成有效标定或跟踪。'):''),
     heightCm:finite(height)&&height>0?height:null,calibrations,issues:[...issues],
     units:{time:'s',value:unit,mean:unit,range:unit,deviations:unit,variance:'('+unit+')²',
       varianceDenominator:'n-1'}};
 }
 const api={build,slots};
 if(node)module.exports=api;
 root.Linear=api;
})(globalThis);
