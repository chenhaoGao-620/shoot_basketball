// Rebuild the embedded offline plot from the existing, single 15 Hz run.
// The five hand/ball separation windows come from the frame review in the report.
const fs=require('node:fs'),path=require('node:path');
const Chart=require('../shot-chart');
const home=path.join(__dirname,'..'),dir=path.join(home,'字母哥投篮复测');
const read=file=>fs.readFileSync(path.join(home,file),'utf8');
const file=path.join(dir,'字母哥五投复盘.html');
const doc=JSON.parse(fs.readFileSync(path.join(dir,'fixed15.json'),'utf8'));
const html=fs.readFileSync(file,'utf8').replace(/<!--chart-begin-->[\s\S]*?<!--chart-end-->/g,'');
const matches=html.match(/const \{runs,windows\}=(\{[^\n]+\});/);
if(!matches)throw Error('找不到逐投复核数据');
const source=JSON.parse(matches[1]);
if(source.runs[0].id!=='fixed15'||source.windows.length!==doc.shots.length||
 doc.shots.some((s,i)=>Math.abs(s.release-source.runs[0].shots[i].release)>.001))throw Error('视频和分析标记不匹配');
const chart=Chart.build(doc,{...doc,video:true},source.windows.map(w=>w[1]));
const wrap=s=>'<!--chart-begin-->'+s+'<!--chart-end-->';
const css=wrap('<style>'+read('shot-chart.css')+'#shotChart{margin:0 0 18px;padding:18px} .sc-info{padding:0;border:none;border-radius:0} @media(max-width:650px){#shotChart{padding:13px}}</style>');
const htmlChart=wrap('<section id="shotChart" class="panel" aria-label="五投关节运动曲线"></section>');
const js=wrap('<script>'+read('shot-chart-view.js').replace('const {names}=root.ShotChart;','const names='+JSON.stringify(Chart.names)+';')+
  'const chart=ShotChartView.create($("shotChart"),(i,t)=>{choose(i,0,t);document.querySelector(".grid").scrollIntoView({block:"center"})},{title:"字母哥 · 五投关节运动曲线"});chart.update('+JSON.stringify(chart)+');'+
  'document.querySelector(".sc-intro").textContent="固定使用右半区 15 Hz 这一轮的 5 投　·　横轴为相对时间（秒），纵轴为角度（°）";'+
  'document.querySelector(".sc-info p:last-child").textContent="点对应实测采样，断线处没捕捉到。过滤远景、重复帧、运镜、低可见度和可疑尖峰，没有跨缺口补值。第 1 投有运镜提示。五投的拍摄条件和动作阶段无法可靠对齐，不计算整组均值和方差。";'+
  '</script>');
const out=html.replace('<main>',()=>css+'<main>').replace('<div class="grid">',()=>htmlChart+'<div class="grid">').replace('</html>',()=>js+'</html>');
fs.writeFileSync(file,out);
const columns=Object.keys(Chart.names),sides=['right','left'];
const csv=[['投次','出手标记(秒)','复核参考帧(秒)','相对时间(秒)','有效帧视频时间(秒)',...['右','左'].flatMap(side=>columns.map(k=>side+Chart.names[k]+'(°)'))]];
const fmt=x=>Number.isFinite(x)?x.toFixed(4):'没捕捉到';
for(const l of chart.lines)l.points.forEach((p,i)=>csv.push([l.index+1,fmt(l.mark),fmt(l.anchor),fmt(chart.steps[i]/chart.hz),fmt(p?.t),...sides.flatMap(s=>columns.map(k=>fmt(p?.[s][k]))) ]));
fs.writeFileSync(path.join(dir,'五投曲线采样.csv'),'\ufeff'+csv.map(row=>row.join(',')).join('\r\n'));
