// Personal comparisons for a single set of shots from a fixed camera.
(function (root) {
  'use strict';

  const MIN_QUALITY = 0.60;
  // Sorting and notification scales only. These are not ideal shooting angles,
  // injury thresholds, population norms, or validated measurement errors.
  const fields = [
    ['elbow', '出手肘角', '°', 8, '回看球刚离手的一帧。下组保持相同举球路线，观察伸肘幅度能否重复。'],
    ['knee', '蓄力膝角', '°', 8, '对比下蹲最低点。固定站距，用同一节奏连投 5 次，观察下蹲深度。'],
    ['hip', '蓄力髋角', '°', 8, '慢放蓄力阶段，比较肩、髋、膝的位置。下组留意每次屈髋幅度。'],
    ['lean', '出手躯干倾角', '°', 6, '对齐出手画面，比较肩和髋的连线。下组固定脚位，观察躯干倾斜是否重复。'],
    ['height', '出手腕高', ' 倍躯干长', 0.12, '先检查手腕是否被球挡住，再对比手腕高出肩的距离。下组保持相同举球路线。'],
    ['tempo', '蓄力到出手用时', ' 毫秒', 100, '从最深屈膝处慢放到出手，核对出现差异的阶段。保留自然分段，只试一条节奏提示后再复拍。'],
    ['timing', '峰值时差（肘减膝）', ' 毫秒', 100, '对齐两次出手，慢放看伸膝和伸肘怎样衔接。时差只能描述动作先后，无法测出传力大小。'],
  ];
  const descriptions = {
    elbow: ['这次出手时肘部更弯', '这次出手时肘部更直'],
    knee: ['这次蓄力时屈膝更深', '这次蓄力时屈膝更浅'],
    hip: ['这次蓄力时屈髋更多', '这次蓄力时屈髋更少'],
    lean: ['这次出手时躯干更直', '这次出手时躯干更倾斜'],
    height: ['这次出手时手腕较低', '这次出手时手腕较高'],
    tempo: ['这次从蓄力到出手较快', '这次从蓄力到出手较慢'],
    timing: ['相对伸膝，伸肘峰值较早', '相对伸膝，伸肘峰值较晚'],
  };

  function read(shot, key) {
    if (key === 'timing') {
      const peaks = shot.peaks || {};
      // Signed delay. Both events must belong to the same shot.
      return Number.isFinite(peaks.elbow) && Number.isFinite(peaks.knee)
        ? peaks.elbow - peaks.knee : null;
    }
    return shot[key];
  }

  function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function message(title, evidence, drill, index = null, key = 'quality') {
    return { key, title, evidence, drill, index };
  }

  function review(shots) {
    if (!Array.isArray(shots) || !shots.length) {
      return [message('还没有出手标记', '缺少出手时间，暂时无法比较投篮动作。',
        '检查投篮手设置。在球刚离手的画面手动标记出手，或重新拍一组侧面视频。')];
    }

    const valid = [], skipped = [];
    shots.forEach((shot, index) => {
      if (shot && !shot.review && !shot.candidate && Number.isFinite(shot.quality) && shot.quality >= MIN_QUALITY &&
          fields.some(([key]) => Number.isFinite(read(shot, key)))) {
        valid.push({ shot, index });
      } else {
        skipped.push(index);
      }
    });

    const tips = [];
    if (skipped.length) {
      const index=skipped[0],s=shots[index];
      if(s?.review){
        const arm=s.side==='right'?'右':'左';
        const labels=s.missing.map(x=>arm+x).join('、');
        const uncertainty=labels?labels+'定位不可靠，无法判断伸肘幅度。':
          s.small?'远景人物较小，角度仅供复核。':s.nearEnd?'随挥画面不足。':'动作证据有限，需核对离手时刻。';
        const after=s.manual&&s.window&&s.release-s.estimate>.105;
        const timing=after?'手动标记比候选时刻晚约 '+Math.round((s.release-s.estimate)*1000)+' 毫秒，可能已在随挥。':'';
        tips.push(message(after?'先对齐球离手的画面':'先核对出手动作',
          timing+uncertainty+(s.assist?'另一侧手臂只用于辅助定位。':''),
          '慢放观察球与指尖分离的瞬间。重拍时从'+arm+'侧固定机位，尽量让肘、腕和球分开可见。',index));
        if(!valid.length&&Number.isFinite(s.kneeRise)&&s.kneeRise>=12&&s.tempo>0&&!s.small){
          tips.push(message('回看起身与伸膝的衔接',
            '从 '+s.load.toFixed(2)+' 秒到标记帧，'+arm+'膝投影角增大约 '+Math.round(s.kneeRise)+'°，能看到膝部伸展。'+
            (s.moving?'镜头有移动，角度只作参考。':''),
            '从蓄力帧开始慢放，看起身和举腕如何衔接。下组同一位置拍 5 次，再比较节奏。',index,'knee'));
        }
      }else{
        tips.push(message('先复核关节跟踪',
          `共 ${shots.length} 投，其中 ${skipped.length} 投关键点不足，未用于生成动作建议。`,
          '先看投篮侧的腕、肘、膝有没有被遮挡或跟错人。重拍时保持全身入镜。', index));
      }
    }
    if (!valid.length) return tips;

    if (valid.length < 3) {
      const { shot, index } = valid[0];
      const [key, label, unit] = fields.find(([key]) => Number.isFinite(read(shot, key)));
      const value = +read(shot, key).toFixed(key === 'height' ? 2 : 0);
      tips.push(message('先看单次动作',
        `第 ${index + 1} 投${label} ${value}${unit}。只有 ${valid.length} 投可用，暂不判断稳定性。`,
        '慢放核对出手标记，观察屈膝、起身和伸肘如何衔接。再从同一位置连续拍 5 投。',
        index, key));
      return tips;
    }

    const findings = [];
    let comparable = 0;
    for (const [key, label, unit, scale, drill] of fields) {
      const samples = valid.map(({ shot, index }) => ({ index, value: read(shot, key) }))
        .filter(sample => Number.isFinite(sample.value));
      if (samples.length < 3) continue;
      comparable++;
      const center = median(samples.map(s => s.value));
      const extreme = samples.reduce((a, b) =>
        Math.abs(b.value - center) > Math.abs(a.value - center) ? b : a);
      const priority = Math.abs(extreme.value - center) / scale;
      if (priority < 1 - 1e-9) continue;
      const format = v => +v.toFixed(key === 'height' ? 2 : 0) + unit;
      const title = descriptions[key][extreme.value < center ? 0 : 1];
      const evidence = `第 ${extreme.index + 1} 投${label}为 ${format(extreme.value)}，${samples.length} 投中位数为 ${format(center)}。`;
      findings.push({ priority, tip: message(title, evidence, drill, extreme.index, key) });
    }

    if (!comparable) {
      tips.push(message('同一指标样本不足', '各投可见的关节不同，暂时没有一项指标能比较至少 3 投。',
        '从投篮手一侧固定拍摄，保留从蓄力前到随挥结束的画面。'));
    } else if (!findings.length) {
      tips.push(message('继续观察动作重复性',
        `有 ${comparable} 项指标可比较，暂未发现特别偏离本组中位数的单次动作。`,
        '再拍同距离的 5 投，同时记下命中情况。对照相似动作的不同结果，别只看角度。'));
    } else {
      findings.sort((a, b) => b.priority - a.priority);
      tips.push(...findings.slice(0, 3 - tips.length).map(f => f.tip));
    }
    // Surface quality first when at least half the set had insufficient tracking.
    if (skipped.length && skipped.length < valid.length) tips.push(tips.shift());
    return tips.slice(0, 3);
  }

  // The short view compares repeatable observations from a single camera
  // segment. Use the same personal medians and review scales as the report.
  const practice = {
    elbow:['保持伸肘节奏','出手后自然保持随挥一拍，留意每次伸肘的幅度。'],
    knee:['固定蓄力深度','保持相同站距，试着每次从相近的下蹲深度起身。'],
    hip:['重复起身动作','固定站位，试着每次从相近的屈髋位置起身。'],
    lean:['保持躯干姿势','固定脚位，留意起身时肩膀与髋部的相对位置。'],
    height:['固定举球路线','用相同的举球路线，留意出手时手腕相对肩膀的高度。'],
    tempo:['保持出手节奏','留意下蹲至出手的节拍，保留自己习惯的分段。'],
    timing:['衔接伸膝与伸肘','用同一节拍起身、举球和伸肘，留意前后动作的衔接。']
  };
  function overview(shots=[],hasPose=true,side='right'){
    const ok=s=>s&&!s.review&&!s.candidate&&!s.nearEnd&&!s.small&&s.quality>=MIN_QUALITY;
    const valid=shots.filter(ok);
    const comparable=valid.filter(s=>!s.moving&&['elbow','knee','tempo'].every(k=>Number.isFinite(s[k])));
    const camera=side==='left'?'左侧':'右侧';
    const uncertain=(reason,action=null,index=null)=>({
      state:'unknown',title:'暂时无法判断',reason,focus:'下一步怎么拍',
      drill:'从身体'+camera+'固定拍全身，保留脚下地面和举手空间。同一点用相同脚步连投 5 次，拍到落地站稳，逐球记录进失。',
      count:comparable.length,action,index
    });
    if(!hasPose)return uncertain('没有看清投篮侧的关节，无法比较动作。');
    if(!shots.length)return uncertain('没有识别到出手。多人画面可先切换跟踪范围，也可暂停后手动标记。');
    const idx=shots.findIndex(s=>s?.review||s?.candidate);
    if(valid.length<3&&idx>=0){
      const s=shots[idx],dir=s.side==='left'?'左':'右';
      const issue=s.missing?.length?s.missing.map(x=>dir+x).join('、')+'看不清':s.small?'人物距离镜头太远':s.nearEnd?'随挥画面不完整':'出手时刻需要核对';
      const late=s.manual&&s.window&&s.release-s.estimate>.105;
      const preview=s.window?'先看约 '+s.window[0].toFixed(2)+'–'+s.window[1].toFixed(2)+' 秒。':'';
      return uncertain(preview+(late?'标记可能已在随挥阶段。':'')+issue+'，可比较的出手不足 3 次。','check',idx);
    }
    if(valid.length<3)return uncertain('只有 '+valid.length+' 次有效出手，至少需要 3 次才能比较动作。');
    if(comparable.length<3)return uncertain(valid.some(s=>s.moving)?
      '镜头有移动，固定视角下的有效出手不足 3 次。':'能同时看清伸肘、屈膝和出手节奏的投篮不足 3 次。');
    const segments=new Set(comparable.map(s=>s.segment?.[0]??0));
    if(segments.size>1)return uncertain('投篮分布在不同镜头中，视角变化可能影响比较。请用同一机位连续拍摄。');
    const ranked=review(comparable).filter(t=>practice[t.key]);
    const count=comparable.length;
    if(!ranked.length)return {
      state:'steady',title:'本组动作较稳定',reason:'这 '+count+' 投的伸肘、屈膝和出手节奏接近，没有明显偏离本组的动作。',
      focus:'检验动作能否重复',drill:'保持相同距离和节奏，再投两组，每组 5 球。分别记下命中数，看看动作和结果能否一起保持。',count
    };
    const top=ranked[0],index=shots.indexOf(comparable[top.index]);
    const second=ranked.find(x=>x!==top&&x.index===top.index);
    const reason='和本组其他投篮相比，第 '+(index+1)+' 投'+top.title.replace(/^这次/,'')+
      (second?'，'+second.title.replace(/^这次/,''):'')+'。';
    const [focus,cue]=practice[top.key];
    return {state:'varying',title:'本组动作有波动',reason,focus,count,index,action:'replay',
      phase:['hip','knee','tempo'].includes(top.key)?'load':'release',key:top.key,
      drill:cue+'在同一位置先照常投一组，再只试这项调整，最后恢复自然动作。复拍比较命中数、动作和舒适度，差异不清就保留原动作。'};
  }
  root.Coach = { review, overview };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Coach;
})(globalThis);
