// Single SVG for all observations, with common-phase statistics supplied by the analysis modules.
(function(root){
 'use strict';
 const {names}=root.ShotChart;
 const palette=['#1165d6','#dd4a19','#008368','#8649cb','#c02b78','#937112','#15819c','#594e93'];
 const color=i=>palette[i]||'hsl('+Math.round(i*137.508%360)+',65%,39%)';
 const body=side=>side==='right'?'右':'左';
 const n=x=>+x.toFixed(2),num=Number.isFinite;
 const timeLabel=x=>(x>0?'+':'')+n(x);
 const caution=(p,side,key)=>side==='right'&&key==='elbow'&&p?.rightElbowCaution&&num(p.right.elbow);
 const axisLabel=data=>data.compacted?'去重后相对帧':data.perFrame?'相对采样帧':'相对时间（秒）';
 const quantityLabel=data=>data.linear?'相对髋中心速率（'+data.units.value+'）':data.velocity?'角速度（'+data.units.value+'）':'二维角度（°）';
 const viewName=line=>'第 '+(line.index+1)+' 投'+(line.trackId?' · '+line.trackId:'')+(line.check?' *':'');
 const text=(x,y,str,size=12,fill='#53626a',anchor='start',weight=400)=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" fill="'+fill+'" font-size="'+size+'" font-weight="'+weight+'">'+str+'</text>';
 const rule=(x,y,x2,y2,stroke,dash='')=>'<path d="M'+x+' '+y+'L'+x2+' '+y2+'" fill="none" stroke="'+stroke+'" stroke-dasharray="'+dash+'"/>';
 function markup(){
   return '<div class="sc-head"><div><h2>多投关节运动曲线</h2><p class="sc-intro"></p></div>'+
     '<div class="sc-options"><div class="sc-switch sc-measure" hidden><button data-quantity="speed">角速度</button><button data-quantity="linear">相对移动速度</button><button data-quantity="angle">角度</button></div><div class="sc-switch"><button data-mode="overlay" aria-pressed="true">同图叠加</button><button data-mode="split" aria-pressed="false">逐投分列</button></div>'+
     '<select aria-label="曲线显示侧别" class="sc-side"><option value="both">身体两侧</option><option value="right">右侧</option><option value="left">左侧</option></select>'+
     '<button class="sc-save">保存整图</button></div></div>'+
     '<div class="sc-legend"></div><div class="sc-phases" hidden></div><div class="sc-note"></div><div class="sc-stat"></div>'+
     '<div class="sc-pool" hidden></div><div class="sc-scroll"><div class="sc-plot"></div></div>'+
     '<div class="sc-hover" hidden></div><div class="sc-read"></div><div class="sc-help"></div>'+
     '<details class="sc-info"><summary>怎样看速度、角度和缺失区间</summary><p>按帧比较时，取中间帧前后各一帧的变化量除以 2。关节相对双髋中心移动的距离用本投固定的肩髋长度换算。1 躯干长/帧表示每个采样间隔移动一个投影躯干长度。请用相同采样率、播放速度和近似机位比较。按秒可查看 °/s，另行标定身高后可换算 m/s。所有速度都需要连续三帧可靠采样，首尾和缺口旁会留空。</p><p>躯干倾角取同侧肩髋连线与向上竖直方向的夹角。腕部角用肘、腕、食指三点，踝部角用膝、踝、脚尖三点。两项都是画面投影，手指弯曲和视角都会影响读数。</p>'+
     '<p>图中只连接相邻有效点。遮挡、远景、跟踪不可靠、片段外和可疑尖峰都留空。小幅平移时只保留经两次裁剪复核的投影角，角速度还需方向一致且无异常跳变，大小仍有误差，仅供单投复核。按投次着色，星号提示该投需复核。逐点统计要求至少 3 投，入选投篮在这一时点都处于可比阶段且该关节有可靠读数。样本方差的分母为 n − 1。离散度不能判断动作对错或是否命中。</p></details>';
 }
 function create(el,visit,options={}){
   el.classList.add('shot-chart');
   el.innerHTML=markup();
   const $=s=>el.querySelector(s),plot=$('.sc-plot'),legend=$('.sc-legend'),read=$('.sc-read');
   let data,angles,speed,linear,quantity='speed',focus=-1,mode='overlay',which='both',panels=[],lastWidth=0;
   let cursor;
   const hover=$('.sc-hover');
   const get=(p,side,k)=>p?.[side]?.[k];
   const phases=$('.sc-phases');
   function phaseTable(){
     phases.hidden=!data.extended||!!data.flow;
     if(phases.hidden){phases.replaceChildren();return}
     const columns=['投次','下蹲起点估计','屈膝低点','持续伸膝','出手标记','去重帧数'];
     const rows=data.lines.map(l=>{
       const f=l.observation,e=f?.events;
       const stamp=(i,j=i)=>{
         if(!num(i))return '<td>没捕捉到</td>';
         const label='#'+i+(j===i?'':'–'+j);
         const time=(i/data.hz).toFixed(3)+(i===j?'':'–'+(j/data.hz).toFixed(3))+' 秒';
         return '<td><button type="button" data-source="'+j+'" data-trial="'+l.index+'">'+label+' <small>'+time+'</small></button></td>';
       };
       return '<tr data-phase-row="'+l.index+'"><th style="color:'+color(l.index)+'">第 '+(l.index+1)+' 投</th>'+
         stamp(e?.onset?.[0],e?.onset?.[1])+stamp(e?.bottom)+stamp(e?.rise)+
         stamp(e?.release??(num(l.anchor)?Math.round(l.anchor*data.hz):null))+
         '<td>'+(f?.removed.length??'—')+'</td></tr>';
     });
     phases.innerHTML='<table><caption>逐投阶段 · 点击原采样帧回看。点上方投次或切换分列，查看各投阶段色带。</caption><thead><tr>'+
       columns.map(v=>'<th>'+v+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>';
   }
   phases.onclick=e=>{
     const b=e.target.closest('[data-source]');
     if(b)visit(+b.dataset.trial,+b.dataset.source/data.hz);
   };
   function update(next,velocity=null,relative=null,preferred=null,keep=false){
     angles=next;speed=velocity;linear=relative;
     if(preferred)quantity=preferred;
     if(!linear&&quantity==='linear')quantity='speed';
     data=quantity==='linear'?linear:quantity==='speed'&&speed?speed:angles;
     $('.sc-measure').hidden=!speed;
     $('[data-quantity="linear"]').hidden=!linear;
     for(const b of el.querySelectorAll('[data-quantity]'))b.setAttribute('aria-pressed',b.dataset.quantity===quantity);
     const {lines,hz,manualWindow}=data;
     const total=lines.length;
     el.hidden=!total;if(!total){plot.replaceChildren();legend.replaceChildren();read.replaceChildren();return}
     const splitTracks=!data.across&&!data.isGroup&&new Set(lines.map(l=>l.group)).size>1;
     if(!keep){mode=splitTracks||data.across&&data.incompatible?'split':'overlay';which=$('.sc-side').value='both';focus=-1}
     $('.sc-head h2').textContent=data.linear?'相对髋中心的移动速度':(total===1?'单投':'多投')+(data.velocity?'关节角速度':'关节角度');
     const unknown=lines.filter(l=>data.extended&&!(data.flow||l.observation)?.events.onset);
     if(data.extended)$('.sc-head h2').textContent=(unknown.length?'投篮过程':'下蹲')+'至出手后 1.5 秒 · '+(data.linear?'关节相对移动':data.velocity?'关节角速度':'关节角度');
     $('.sc-intro').textContent=(data.across?'跨镜对比 · ':'')+total+' 个标记　·　'+hz+' Hz　·　横轴为'+axisLabel(data)+'，纵轴为'+quantityLabel(data);
     const warning=unknown.length? (total>1?'第 '+unknown.map(l=>l.index+1).join('、')+' 投':'')+
       '下蹲起点没捕捉到。仅展示同一跟踪片段内的可靠读数，曲线起点不代表开始下蹲。':'';
     const markMissing=data.extended&&total===1&&!angles.lines[0].points[data.steps.indexOf(0)];
     $('.sc-note').textContent=warning+(data.perFrame?'第 0 帧': '0 秒')+(manualWindow?'取人工观察区间终点最近的采样帧。':'取各投出手标记最近的采样帧。')+
       (markMissing?'标记帧只用于时间对齐，本帧关节测量留空。':'')+
       (data.compacted?'已移除可核实的短重复画面，速度按去重后的帧间隔计算。原帧号和视频时间保留。':
         data.perFrame?'帧指分析采样帧，比较时请保持采样率和播放速度一致。':'按秒使用原视频时间，重复位置留空。')+
       (data.extended?'浅蓝为出手后观察区，最远到 +1.5 秒。视频不足留空。':'')+'断线处没捕捉到可靠数据。'+(lines.some(l=>l.timingGaps)?'部分画面时间无法核实，相关速度留空。':'')+(lines.some(l=>l.check)?' * 待复核。':'')+
       (splitTracks?'多个片段只统计当前连续片段。':'')+(data.velocity?'正值表示角度增大，负值表示角度减小。':'')+
       (lines.some(l=>l.points.some(p=>caution(p,'right','elbow')))?' 橙圈表示读数用到了可见度在 0.50 至不足 0.60 的右肘，请复核。':'');
     const any=data.allowed&&Object.values(data.statistics||{}).some(s=>Object.values(s).some(list=>list.some(v=>num(v.mean))));
     $('.sc-stat').textContent=(data.linear&&data.issues?.length?data.issues.slice(0,3).join(' ')+(data.issues.length>3?' 其余限制见详报。':' '):'')+(any?(data.velocity||data.linear?'叠加图黑线为同阶段均值。移到图上查看各投偏差、极差和样本方差。':'叠加图黑线为同阶段均值。移到图上查看均值和样本方差。'):
       (total===1&&!data.across?'仅 1 投，可查看单投读数。均值和方差至少需要 3 投可比数据。':data.reason||'共同有效采样不足，未计算均值和方差。'));
     $('.sc-help').textContent='点投次突出一条线，再点恢复全部。移动到图上可读数，点曲线或下方读数可回看。';
     legend.innerHTML=lines.map(l=>'<button data-shot="'+l.index+'" style="--trace:'+color(l.index)+'" aria-pressed="false"><i></i>'+viewName(l)+'<span>'+l.anchor?.toFixed(2)+' s</span></button>').join('');
     phaseTable();draw();
   }
   for(const b of el.querySelectorAll('[data-quantity]'))b.onclick=()=>{quantity=b.dataset.quantity;update(angles,speed,linear,null,true)};
   function draw(){
     if(!data?.lines.length)return;
     const {lines,steps,hz,side:hand}=data;
     const sideList=which==='both'?[hand,hand==='right'?'left':'right']:[which];
     const split=mode==='split',keys=Object.keys(data.names||names);
     for(const btn of el.querySelectorAll('[data-mode]'))btn.setAttribute('aria-pressed',btn.dataset.mode===mode);
     const cols=split?lines.length:sideList.length;
     lastWidth=$('.sc-scroll').clientWidth;
     const W=Math.max(lastWidth||1070,split?105+cols*170:sideList.length===1?390:700);
     const gap=split?22:38,left=data.velocity?124:116,cell=(W-left-22-gap*(cols-1))/cols;
     const head=62,rh=split?92:111,top=12,bottom=rh-12;
     const rows=keys.length*(split?sideList.length:1);
     const H=head+rows*rh+34;
     const X=(col,i)=>n(left+col*(cell+gap)+i*cell/(steps.length-1));
     let svg='<rect width="100%" height="100%" fill="#ffffff"/>';
     const axes=(col,y)=>{
       let html='';
       const stride=cell<240?1:.5;
       const ticks=data.extended?[...new Set([steps[0],...[-2,-1.5,-1,-.5,0,.5,1].filter(t=>t%stride===0)
         .map(t=>Math.round(t*hz)).filter(k=>k>steps[0]+hz*.24&&k<steps.at(-1)-hz*.24),0,steps.at(-1)])]:[-.8,-.4,0,.4].map(t=>t*hz);
       for(const step of ticks){
         const t=step/hz,i=step-steps[0];
         if(i<-.05||i>steps.length-1+.05)continue;
         const anchor=i===0?'start':i===steps.length-1?'end':'middle';
         const label=data.perFrame?(t===0?'0 帧':timeLabel(t*hz)):(t===0?'0 s':timeLabel(t));
         html+=text(X(col,i),y,label,12,t?'#596771':'#172f39',anchor,t?400:700);
       }
       return html;
     };
     svg+=text(10,25,'关节 · '+(data.linear||data.velocity?data.units.value:'°'),12,'#485966','start',650);
     for(let col=0;col<cols;col++){
       const label=split?viewName(lines[col]):body(sideList[col])+'侧'+(sideList[col]===hand?' · 投篮侧':'');
       svg+=text(X(col,(steps.length-1)/2),25,label,15,split?color(lines[col].index):'#1a3541','middle',700);
       svg+=axes(col,49)+axes(col,H-10);
     }
     panels=[];
     for(let row=0;row<rows;row++){
       const k=keys[split?Math.floor(row/sideList.length):row];
       const sides=split?[sideList[row%sideList.length]]:sideList;
       const values=lines.flatMap(l=>l.points.flatMap(p=>sides.map(side=>get(p,side,k)))).filter(num);
       let lo=data.velocity?0:180,hi=0;
       for(const v of values){lo=Math.min(lo,v);hi=Math.max(hi,v)}
       const u=k==='lean'?5:10;
       if(data.linear){
         const scale=data.perFrame?50:5;
         lo=0;hi=Math.max(1/scale,Math.ceil(hi*1.06*scale)/scale);
       }
       else if(data.velocity){
         const span=Math.max(data.perFrame?1:25,hi-lo),tick=[.2,.5,1,2,5,10,25,50,100,200,500,1000,2000].find(t=>t>=span/9)||2000;
         lo=Math.floor((lo-span*.04)/tick)*tick;hi=Math.ceil((hi+span*.04)/tick)*tick;
       }
       else if(!values.length){lo=0;hi=180}
       else{lo=Math.max(0,Math.floor((lo-u*.35)/u)*u);hi=Math.min(180,Math.ceil((hi+u*.35)/u)*u)}
       if(!data.linear&&!data.velocity&&hi-lo<2*u){lo=Math.max(0,hi-2*u);hi=lo+2*u}
       const start=head+row*rh,T=start+top,B=start+bottom;
       const Y=v=>n(T+(hi-v)/(hi-lo)*(B-T));
       svg+='<rect x="0" y="'+start+'" width="'+W+'" height="'+rh+'" rx="7" fill="'+(row%2?'#f5f8fa':'#fbfcfc')+'"/>';
       svg+=text(10,(T+B)/2+(split?-5:4),(data.names||names)[k],13,'#1d3642','start',700);
       if(split)svg+=text(10,(T+B)/2+13,body(sides[0])+'侧',12);
       const ticks=[lo,data.velocity?0:(lo+hi)/2,hi];
       for(const v of ticks)svg+=text(left-9,Y(v)+4,n(v)+(data.velocity||data.linear?'':'°'),11,'#61747d','end');
       for(let col=0;col<cols;col++){
         const side=split?sides[0]:sides[col],x0=X(col,0),x1=X(col,steps.length-1);
         const series=split?[lines[col]]:lines;
         const p={side,k,series,T,B,x0,x1,col,Y};
         const panel=panels.push(p)-1;
         if(data.extended){
           const following=X(col,steps.indexOf(0));
           svg+='<rect x="'+following+'" y="'+T+'" width="'+n(x1-following)+'" height="'+n(B-T)+'" fill="#eaf2fc"/>';
         }
         const chosen=split||lines.length===1?series[0]:lines.find(l=>l.index===focus);
         const stage=data.flow||chosen?.observation;
         if(stage){
           const {events:e,gap,post}=stage;
           const line=chosen||series[0];
           const slot=i=>line.sourceFrames?line.sourceFrames.indexOf(i):i-stage.first;
           const shade=(a,b,color)=>{
             if(!num(a)||!num(b)||a>=b||a<0||b<0)return;
             const x=X(col,Math.max(0,a)),end=X(col,Math.min(steps.length-1,b));
             if(end>x)svg+='<rect x="'+x+'" y="'+T+'" width="'+n(end-x)+'" height="'+n(B-T)+'" fill="'+color+'"/>';
           };
           if(e.onset&&num(e.bottom))shade(slot(e.onset[0]),slot(e.bottom),'#fff0d8');
           if(num(e.bottom)&&num(e.rise))shade(slot(e.bottom),slot(e.release),'#dff4ee');
           for(const g of post.gaps)shade(slot(g.start)-.5,slot(g.end)+.5,'#f6e4e5');
           if(gap)shade(slot(gap[0])-.5,slot(gap[1])+.5,'#eedde1');
           for(const [idx,ink,name] of [[e.onset?.[1],'#b37928','下蹲起点'],[e.bottom,'#1a786e','屈膝低点'],[e.rise,'#487598','持续伸膝']]){
             if(num(idx)&&slot(idx)>=0){
               const x=X(col,slot(idx));
               svg+='<g data-stage-marker="'+name+'"><title>'+name+' #'+idx+'</title>'+rule(x,T,x,B,ink,'3 3')+'</g>';
             }
           }
         }
         for(const v of ticks)svg+=rule(x0,Y(v),x1,Y(v),data.velocity&&v===0?'#a3b3bc':'#e0e7ea');
         for(const t of data.extended?[0]:[-.4,0]){
           const x=X(col,t*hz-steps[0]);
           svg+=rule(x,T-3,x,B+3,t?'#dde5e9':'#748996',t?'3 5':'4 4');
         }
         let count=0;
         svg+='<g data-panel="'+panel+'">';
         for(const line of series){
           let d='',dots='',on=false;
           line.points.forEach((point,i)=>{
             const v=get(point,side,k);
             if(!num(v)){on=false;return}
             const x=X(col,i),y=Y(v);
             d+=(on?'L':'M')+x+' '+y;
             const single=!on&&!num(get(line.points[i+1],side,k));
             const weak=caution(point,side,k);
             dots+='<circle cx="'+x+'" cy="'+y+'" r="'+(weak?3.3:single?2.8:1.65)+'"'+(weak?' data-caution="elbow" stroke="#e57919" stroke-width="2"':'')+'/>';
             on=true;count++;
           });
           const ink=color(line.index);
           svg+='<g data-line="'+line.index+'" fill="'+ink+'"><path d="'+d+'" stroke="'+ink+'" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'+dots+'</g>';
         }
         if(!split&&data.allowed&&data.statistics){
           let d='',dots='',on=false;
           data.statistics[side][k].forEach(({mean},i)=>{
             if(!num(mean)){on=false;return}
             const x=X(col,i),y=Y(mean);
             d+=(on?'L':'M')+x+' '+y;on=true;
             dots+='<circle cx="'+x+'" cy="'+y+'" r="2.1" fill="#172934"/>';
           });
           if(d)svg+='<g class="groupMean"><path d="'+d+'" stroke="#172934" stroke-width="2.7" fill="none"/>'+dots+'</g>';
         }
         if(!count)svg+=text((x0+x1)/2,(T+B)/2+4,'没捕捉到',13,'#6f7b82','middle');
         svg+='</g>';
       }
     }
     svg+='<g data-guide="" pointer-events="none"></g>';
     plot.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="多次投篮双侧各关节'+(data.linear?'相对速率':data.velocity?'角速度':'角度')+'随时间变化" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" font-family="Microsoft YaHei UI, Microsoft YaHei, sans-serif">'+svg+'</svg>';
     const initial=steps.indexOf(0);
     highlight();hover.hidden=true;cursor=null;inspect(panels.find(p=>p.k===(data.flow?'knee':'elbow'))||panels[0],initial,false);
   }
   function highlight(){
     for(const row of phases.querySelectorAll('[data-phase-row]'))row.classList.toggle('is-focused',+row.dataset.phaseRow===focus);
     for(const b of legend.children)b.setAttribute('aria-pressed',+b.dataset.shot===focus);
     for(const g of plot.querySelectorAll('[data-line]')){
       const i=+g.dataset.line;
       g.setAttribute('opacity',focus<0?.92:focus===i?1:.14);
       g.firstChild.setAttribute('stroke-width',i===focus?3:2);
       if(i===focus)g.parentNode.append(g);
     }
   }
   function inspect(p,i,guide){
     if(cursor?.p===p&&cursor.i===i&&cursor.guide===guide)return;
     cursor={p,i,guide};
     const {lines,steps,hz}=data;
     const valid=lines.filter(l=>num(get(l.points[i],p.side,p.k))).length;
     const title=body(p.side)+(data.names||names)[p.k]+'　'+(data.perFrame?timeLabel(steps[i])+' 帧':timeLabel(steps[i]/hz)+' 秒')+
       (data.flow?' · #'+lines[0].sourceFrames[i]+' · '+(lines[0].sourceFrames[i]/hz).toFixed(3)+' 秒':'');
     const stat=data.statistics?.[p.side]?.[p.k]?.[i];
     const unit=data.linear?' '+data.units.value:data.velocity?data.units.value:'°',square=data.linear||data.velocity?' '+data.units.variance:'°²';
     const digits=data.linear?(data.perFrame?4:3):(data.perFrame&&data.velocity?2:1);
     const varianceDigits=data.linear?(data.perFrame?7:5):(data.perFrame&&data.velocity?3:1);
     const pool=$('.sc-pool');
     pool.hidden=!data.across||!stat;
     if(!pool.hidden){
       const series=data.statistics[p.side][p.k];
       const coverage=series.filter(s=>num(s.mean)).length;
       pool.textContent=title+'　·　统计有效 '+stat.n+' / '+data.selectedCount+' 投　'+
         (num(stat.mean)?'均值 '+stat.mean.toFixed(digits)+unit+'　样本方差 '+stat.variance.toFixed(varianceDigits)+square:
           '均值和方差未统计')+'　·　该关节全图可统计 '+coverage+' / '+series.length+' 个时点';
     }
     const reading=l=>{
       const v=get(l.points[i],p.side,p.k),d=stat?.deviations?.[l.index];
       return num(v)?v.toFixed(digits)+unit+(num(d)?'（'+(d>0?'+':'')+d.toFixed(digits)+'）':'')+
         (data.compacted&&lines.length>1?' · #'+l.sourceFrames[i]:'')+
         (caution(l.points[i],p.side,p.k)?' · 可见度偏低':''):'没捕捉到';
     };
     const possible=steps.length-(data.flow&&(data.velocity||data.linear)?2:0);
     const detail=lines.length===1?'<span>有效位置 '+lines[0].points.filter(q=>num(get(q,p.side,p.k))).length+' / '+possible+'</span>':
       !stat?'':'<span>统计有效 '+stat.n+' / '+data.selectedCount+' 投　'+
       (num(stat.mean)?'均值 '+stat.mean.toFixed(digits)+unit+'　样本方差 '+stat.variance.toFixed(varianceDigits)+square+
         (num(stat.range)?'　极差 '+stat.range.toFixed(digits)+unit+'　括号内为与均值之差':''):'不足或未确认，暂不统计')+'</span>';
     const shown=lines.length<=9?lines:focus>=0?lines.filter(l=>l.index===focus):p.series.length===1?p.series:[];
     hover.innerHTML='<b>'+title+'</b><div>有读数 '+valid+' / '+lines.length+' 投</div>'+detail+shown.map(l=>{
       return '<div style="color:'+color(l.index)+'"><span>第 '+(l.index+1)+' 投</span><b>'+reading(l)+'</b></div>';
     }).join('');
     read.innerHTML='<strong>'+title+'　·　有读数 '+valid+' / '+lines.length+' 投</strong>'+detail+
       lines.map(l=>{
         const value=get(l.points[i],p.side,p.k);
         return '<button style="--trace:'+color(l.index)+'" data-replay="'+l.index+'" '+(num(value)?'':'disabled')+'>第 '+(l.index+1)+' 投　'+reading(l)+(num(value)?' ↗':'')+'</button>';
       }).join('');
     const x=n(p.x0+i*(p.x1-p.x0)/(steps.length-1));
     plot.querySelector('[data-guide]').innerHTML=guide?rule(x,p.T,x,p.B,'#172f39'):'';
   }
   function hit(e,jump){
     if(!plot.firstChild)return;
     const r=plot.firstChild.getBoundingClientRect();
     const x=e.clientX-r.left,y=e.clientY-r.top;
     const p=panels.find(a=>x>=a.x0-3&&x<=a.x1+3&&y>=a.T-6&&y<=a.B+6);
     if(!p){hover.hidden=true;return}
     const end=data.steps.length-1,i=Math.max(0,Math.min(end,Math.round((x-p.x0)*end/(p.x1-p.x0))));
     inspect(p,i,true);
     hover.hidden=jump||e.pointerType==='touch';
     if(!hover.hidden){
       const w=hover.offsetWidth,h=hover.offsetHeight;
       hover.style.left=Math.max(4,e.clientX+w+20<innerWidth?e.clientX+16:e.clientX-w-16)+'px';
       hover.style.top=Math.max(5,Math.min(innerHeight-h-6,e.clientY-30))+'px';
     }
     if(jump){
       let best=null,distance=14;
       for(const line of p.series){
         if(focus!==-1&&line.index!==focus&&mode==='overlay')continue;
         const val=get(line.points[i],p.side,p.k);
         if(!num(val))continue;
         const d=Math.abs(p.Y(val)-y);
         if(d<=distance){distance=d;best=line}
       }
       if(best)visit(best.index,best.points[i].t);
     }
   }
   plot.addEventListener('pointermove',e=>hit(e,false));
   plot.addEventListener('pointerleave',()=>{hover.hidden=true;plot.querySelector('[data-guide]')?.replaceChildren();cursor={...cursor,guide:false}});
   plot.onclick=e=>hit(e,true);
   read.onclick=e=>{const b=e.target.closest('button[data-replay]');if(!b||b.disabled)return;const i=+b.dataset.replay;visit(i,data.lines.find(l=>l.index===i).points[cursor.i].t)};
   legend.onclick=e=>{
     const b=e.target.closest('[data-shot]');if(!b)return;
     focus=focus===+b.dataset.shot?-1:+b.dataset.shot;
     if(data.extended&&mode==='overlay'&&!data.flow)draw();else highlight();
   };
   for(const b of el.querySelectorAll('[data-mode]'))b.onclick=()=>{mode=b.dataset.mode;focus=-1;draw()};
   $('.sc-side').onchange=e=>{which=e.target.value;focus=-1;draw()};
   // The exported chart includes every shot, even if a trace is currently highlighted.
   function picture(){
     const svg=plot.firstChild.cloneNode(true),w=+svg.getAttribute('width'),h=+svg.getAttribute('height');
     svg.firstChild.setAttribute('height',h);
     svg.firstChild.setAttribute('width',w);
     svg.querySelector('[data-guide]').replaceChildren();
     for(const g of svg.querySelectorAll('[data-line]')){g.setAttribute('opacity',.93);g.firstChild.setAttribute('stroke-width',2)}
     const cols=Math.max(1,Math.floor((w-10)/195)),top=88+Math.ceil(data.lines.length/cols)*29;
     const H=h+top+80,W=w+40;
     let ink=text(22,42,(data.extended?$('.sc-head h2').textContent:options.title||'多投关节运动曲线')+(mode==='split'?' · 逐投分列':focus>=0?' · 第 '+(focus+1)+' 投阶段':''),w<530?19:24,'#15313f','start',700);
     ink+=text(22,68,data.hz+' Hz · '+data.lines.length+' 投 · '+axisLabel(data)+' · '+quantityLabel(data)+(svg.querySelector('.groupMean')?' · 黑线为均值':''),w<530?11:13);
     data.lines.forEach((line,i)=>{
       const x=22+(i%cols)*195,y=97+Math.floor(i/cols)*29;
       ink+='<rect x="'+x+'" y="'+(y-7)+'" width="19" height="4" rx="2" fill="'+color(line.index)+'"/>'+
         text(x+25,y,viewName(line)+'  '+line.anchor?.toFixed(2)+' s',12,color(line.index),'start',700);
     });
     const note=(data.perFrame?'第 0 帧':'0 秒')+(data.manualWindow?'为人工观察区间终点附近的采样帧。':'为出手标记附近的采样帧。');
     ink+=text(22,top+h+29,note+'断线处没捕捉到可靠数据。'+(data.lines.some(l=>l.points.some(p=>caution(p,'right','elbow')))?'橙圈为低可见度右肘。':''),12);
     ink+=text(22,top+h+51,data.extended?'浅蓝为随挥观察段。跟踪中断与片尾不足留空，不能确定触地或命中。':(data.lines.some(l=>l.check)?'* 待复核。':'')+'仅供逐投回看，不能据此判定稳定性、动作对错或命中。',12);
     return '<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" font-family="Microsoft YaHei UI, Microsoft YaHei, sans-serif"><rect width="100%" height="100%" fill="white"/>'+ink+'<g transform="translate(20 '+top+')">'+svg.innerHTML+'</g></svg>';
   }
   $('.sc-save').onclick=async()=>{
     const link=document.createElement('a'),blob=new Blob([picture()],{type:'image/svg+xml;charset=utf-8'});
     const url=URL.createObjectURL(blob);
     try{
       const img=new Image();img.src=url;await img.decode();
       const scale=Math.min(2,8000/Math.max(img.width,img.height));
       const c=document.createElement('canvas');c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);
       c.getContext('2d').drawImage(img,0,0,c.width,c.height);
       const png=await new Promise(resolve=>c.toBlob(resolve,'image/png'));
       if(!png)throw Error('PNG');
       link.href=URL.createObjectURL(png);link.download=data.linear?'多投关节相对速度.png':data.velocity?'多投关节角速度.png':'多投关节运动曲线.png';
     }catch{link.href=url;link.download='多投关节运动曲线.svg'}
     link.click();setTimeout(()=>{URL.revokeObjectURL(url);URL.revokeObjectURL(link.href)},30000);
   };
   const observer=new ResizeObserver(()=>{const w=$('.sc-scroll').clientWidth;if(w&&w!==lastWidth)draw()});
   observer.observe($('.sc-scroll'));
   return {update,picture};
 }
 root.ShotChartView={create};
})(globalThis);
