// Compare one pair of user-selected shots. All checks use original landmarks
// for availability. A visible point on the other arm never fills a gap.
(function(root){
'use strict';
const {known}=typeof module!=='undefined'&&module.exports?require('./analysis.js'):root.Motion;
const finite=Number.isFinite;
const fields=[
 {key:'elbow',label:'出手肘角',phase:'release',ids:[11,13,15],limit:8,
  less:['出手时肘部更弯','举球后顺势多伸一点肘，保持自然随挥。'],
  more:['出手时肘部更直','试着在肘部稍微多保留一点弯曲时出手，随后自然伸展。']},
 {key:'knee',label:'蓄力膝角',phase:'load',ids:[23,25,27],limit:8,
  less:['蓄力时屈膝更深','站距不变，试着稍早结束下蹲，平顺起身。'],
  more:['蓄力时屈膝更浅','站距不变，试着在舒适范围内多屈一点膝，再顺势起身。']},
 {key:'hip',label:'蓄力髋角',phase:'load',ids:[11,23,25],limit:8,
  less:['蓄力时屈髋更多','试着在蓄力时少折一点髋，保持躯干平稳。'],
  more:['蓄力时屈髋更少','试着在蓄力时让髋部稍向后坐，观察肩、髋、膝的夹角。']},
 {key:'lean',label:'出手躯干倾角',phase:'release',ids:[11,23],limit:6,
  less:['出手时躯干更接近竖直','先看参考画面的倾斜方向，再试着让肩髋连线略向该方向倾斜。'],
  more:['出手时躯干倾斜更明显','起身时保持平衡，试着让肩部更接近髋部正上方。']},
 {key:'tempo',label:'蓄力至出手',phase:'load',ids:[23,25,27],limit:100,
  less:['从蓄力到出手更快','把起身到举球的节拍稍微放慢，保持动作连续。'],
  more:['从蓄力到出手更慢','试着将起身至出手的节奏稍微加快，保留自然分段。']}
];
function indexFor(src,t){return Math.round(src.hz*t)}
function visible(lm,id){
 const p=lm?.[id];
 return known(lm,id)&&p.visibility>=.60&&(p.presence??1)>=.60;
}
// Two or more distinct frames, including the measured frame, must support
// each joint. Use a small time range within the same shot segment.
function supported(src,s,phase,ids){
 if(!finite(s[phase]))return false;
 const i=indexFor(src,s[phase]),offset=src.side==='right'?1:0;
 const ok=f=>f&&!f.repeat&&!f.small&&f.t>=s.segment[0]&&f.t<=s.segment[1]&&
   ids.every(k=>visible(f.lm,k+offset));
 return ok(src.raw[i])&&(ok(src.raw[i-1])||ok(src.raw[i+1]));
}
function continuousLeg(src,s){
 const offset=src.side==='right'?1:0;
 let last=null,n=0;
 for(let i=indexFor(src,s.load);i<=indexFor(src,s.release);i++){
   const f=src.raw[i];
   if(!f||f.moving||f.cut||f.breakTrack||f.small||![23,25,27].every(k=>known(f.lm,k+offset)))return false;
   if(f.repeat)continue;
   if(last!==null&&f.t-last>.105)return false;
   n++;last=f.t;
 }
 return n>=3;
}
function median(ns){
 const a=[...ns].sort((a,b)=>a-b);
 return (a[(a.length-1)>>1]+a[a.length>>1])/2;
}
// Apparent widths are only a conservative screen for incompatible views.
// They cannot establish a camera angle or replace manual verification.
function view(src,s){
 const from=Math.max(s.segment[0],s.load??s.release-.4),to=Math.min(s.release+.10,s.segment[1]);
 const shoulders=[],hips=[];
 for(let i=indexFor(src,from);i<=indexFor(src,to);i++){
  const f=src.raw[i],p=f?.lm;
  if(!f||f.repeat||f.small||![11,12,23,24].every(k=>known(p,k)&&p[k].visibility>=.60&&(p[k].presence??1)>=.60))continue;
  const length=(a,b)=>Math.hypot((p[a].x-p[b].x)*src.w,(p[a].y-p[b].y)*src.h);
  const torso=(length(11,23)+length(12,24))/2;
  if(torso<Math.min(src.w,src.h)*.06)continue;
  shoulders.push(length(11,12)/torso);hips.push(length(23,24)/torso);
 }
 if(hips.length<Math.max(3,Math.ceil((to-from)*src.hz*.4)))return null;
 return [median(shoulders),median(hips)];
}
function compatibleViews(x,y){
 return !!x&&!!y&&[x,y].every(([shoulders,hips])=>shoulders<=.62&&hips<=.50)&&
   Math.abs(x[0]-y[0])<=.22&&Math.abs(x[1]-y[1])<=.18;
}
function issue(src,s){
 if(!s)return '没有可定位的出手，请补标或换一段完整视频';
 const errors=[];
 if(s.manual&&s.window&&(s.release<s.window[0]||s.release>s.window[1]))errors.push('手动标记超出姿态回看区间，请复核');
 if(s.moving)errors.push('镜头有移动');
 if(s.small)errors.push('人物太小');
 if(s.nearEnd)errors.push('随挥不完整');
 if(s.candidate)errors.push('只有待核对的出手候选');
 const dir=src.side==='left'?'左':'右';
 if(s.missing?.length)errors.push(s.missing.map(x=>dir+x).join('、')+'看不清');
 else if(!finite(s.elbow)||!supported(src,s,'release',[11,13,15]))errors.push('出手侧肩、肘或腕的连续可见性不足');
 if(!(s.quality>=.6)||s.review&&!errors.length)errors.push('关键点不足');
 if(!errors.length&&(!finite(s.height)||s.height<.18))errors.push('手腕位置无法支持出手标记，请重新核对');
 return errors.join('，');
}
function compare(own,a,ref,b,confirmed=false){
 const blocked=(reason,state='blocked')=>({state,reason,rows:[],cue:null});
 const problems=[[own,a,'我的视频'],[ref,b,'参考视频']].map(([src,s,name])=>{
   const why=issue(src,s);return why?name+'中'+why+'。':'';
 }).join('');
 if(problems)return blocked(problems);
 const x=view(own,a),y=view(ref,b);
 if(!x||!y)return blocked((!x&&!y?'两段视频':!x?'我的视频':'参考视频')+'中双肩或双髋不够清晰，无法核对视角。');
 if(!compatibleViews(x,y))
   return blocked('肩、髋的投影提示视角或身体朝向可能不同。请改用各自投篮手一侧的固定侧面视频。');
 if(!confirmed)return blocked('先核对两段视频的机位和动作类型。视角不同或拿不准时，请只看画面。','unconfirmed');
 const rows=[],candidates=[];
 for(const f of fields){
  const {key,label,phase,ids}=f;
  const row={key,label,phase,unit:key==='tempo'?'毫秒':'°'};
  const enough=(src,s)=>finite(s[key])&&supported(src,s,phase,ids)&&(key!=='tempo'||continuousLeg(src,s))&&
   (phase!=='load'||(finite(s.knee)&&supported(src,s,'load',[23,25,27])));
  const ownOK=enough(own,a),refOK=enough(ref,b);
  if(!ownOK||!refOK){
   rows.push({...row,own:ownOK?a[key]:null,reference:refOK?b[key]:null,
     unknown:key==='tempo'?'起身过程缺少连续证据':'蓄力帧或相关关节不清晰'});continue;
  }
  const delta=a[key]-b[key],limit=key==='tempo'?Math.max(f.limit,1000/own.hz+1000/ref.hz):f.limit;
  const [text,drill]=delta<0?f.less:f.more;
  rows.push({...row,own:a[key],reference:b[key],delta,limit,description:Math.abs(delta)>=limit?text:'差异较小'});
  if(Math.abs(delta)>=limit)candidates.push({key,phase,text,drill,rank:Math.abs(delta)/limit});
 }
 candidates.sort((a,b)=>b.rank-a.rank);
 const usable=rows.filter(r=>!r.unknown).length;
 if(!usable)return blocked('两投没有共同可见的指标，无法比较。');
 const top=candidates[0];
 return {state:top?'different':'close',rows,usable,
    reason:top?'与参考相比，你'+top.text+'。':'这两投的 '+usable+' 项可比指标差异较小。',
    cue:top?{key:top.key,phase:top.phase,drill:top.drill+'同条件下先照常投，再只试这一点，最后恢复自然动作。复拍对照这项差异、舒适度和逐球进失。'}:null};
}
root.ShotCompare={compare,view,compatibleViews};
if(typeof module!=='undefined'&&module.exports)module.exports=root.ShotCompare;
})(globalThis);
