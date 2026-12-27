/* Side-view kinematics from MediaPipe normalized landmarks.
 * All times are video seconds except tempo and peak offsets, in milliseconds.
 * No ball model, force estimates, or assumptions about an ideal body type.
 */
(function (root) {
  'use strict';

  const metrics = ['elbow', 'shoulder', 'knee', 'hip', 'lean', 'height'];
  const joints = ['knee', 'hip', 'shoulder', 'elbow'];
  const deg = 180 / Math.PI;
  const finite = Number.isFinite;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
  const valid = (f) => f.elbow !== null && f.height !== null && f.shoulder !== null;
  const full = (f) => valid(f) && f.knee !== null && f.hip !== null;

  // One validity rule for analysis, display and export. The landmark model
  // returns coordinates even for occluded points, so a position alone is
  // never evidence of a tracked joint.
  function pointOK(lm,id){
    const p=lm?.[id];
    return !!p&&finite(p.x)&&finite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1&&
      finite(p.visibility)&&p.visibility>=.5&&(p.presence??1)>=.5&&!p.unreliable;
  }
  function known(lm,id){
    if(!pointOK(lm,id))return false;
    if(id>=17&&id<=22)return pointOK(lm,id%2?15:16);
    if(id>=29&&id<=32)return pointOK(lm,id%2?27:28);
    return true;
  }
  function frameMetrics({ t, lm }, width, height, offset) {
    // MediaPipe x and y use different normalization factors. Convert first.
    function point(id) {
      const p = lm?.[id + offset];
      if(!known(lm,id+offset))return null;
      return {x: p.x * width, y: p.y * height};
    }
    const minDim = Math.min(width, height);
    const shoulder = point(11), elbow = point(13), wrist = point(15);
    const hip = point(23), knee = point(25), ankle = point(27);
    const trunk = shoulder && hip && Math.hypot(hip.x - shoulder.x, hip.y - shoulder.y);
    const goodTrunk = trunk > minDim * 0.035;
    function angle(a, b, c) {
      if (!a || !b || !c) return null;
      const ux = a.x - b.x, uy = a.y - b.y, vx = c.x - b.x, vy = c.y - b.y;
      const minBone = Math.max(minDim * 0.005, (trunk || 0) * 0.05);
      if (Math.min(Math.hypot(ux, uy), Math.hypot(vx, vy)) < minBone) return null;
      return deg * Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy);
    }
    const h = goodTrunk && wrist ? (shoulder.y - wrist.y) / trunk : null;
    return {
      t,
      elbow: angle(shoulder, elbow, wrist),
      shoulder: goodTrunk ? angle(hip, shoulder, elbow) : null,
      knee: angle(hip, knee, ankle),
      hip: goodTrunk ? angle(shoulder, hip, knee) : null,
      lean: goodTrunk ? deg * Math.atan2(Math.abs(hip.x - shoulder.x), hip.y - shoulder.y) : null,
      height: h !== null && Math.abs(h) <= 2.5 ? h : null
    };
  }

  // Reject isolated jumps, then apply a symmetric Gaussian in *time*. Each
  // missing observation remains null. A black frame must never become a pose.
  function smooth(frames, dt) {
    const out = frames.map(f => ({...f}));
    const sigma = clamp(dt * 0.85, 0.027, 0.042);
    for (const key of metrics) {
      const clean = frames.map((f, i) => {
        const a = frames[i - 1], b = frames[i + 1];
        if (f[key] === null || a?.[key] == null || b?.[key] == null ||
            b.t - a.t > Math.max(dt * 3, 0.17)) return f[key];
        const [lo, hi] = a[key] < b[key] ? [a[key], b[key]] : [b[key], a[key]];
        const margin = key === 'height' ? 0.22 : 17;
        return f[key] < lo - margin || f[key] > hi + margin ? (lo + hi) / 2 : f[key];
      });
      for (let i = 0; i < frames.length; i++) {
        if (clean[i] === null) continue;
        let sum = clean[i], weight = 1;
        for (const direction of [-1, 1]) {
          for (let j = i + direction; j >= 0 && j < frames.length; j += direction) {
            const d = Math.abs(frames[j].t - frames[i].t);
            if (clean[j] === null || d > 2.5 * sigma) break;
            const w = Math.exp(-0.5 * (d / sigma) ** 2);
            sum += w * clean[j];
            weight += w;
          }
        }
        out[i][key] = sum / weight;
      }
    }
    return out;
  }

  function nearest(frames, t) {
    let a = 0, b = frames.length - 1;
    while (a < b) {
      const mid = Math.floor((a + b) / 2);
      if (frames[mid].t < t) a = mid + 1;
      else b = mid;
    }
    return a && t - frames[a - 1].t < frames[a].t - t ? a - 1 : a;
  }

  // A hard cut from a low set-up to a high hold resembles an extremely fast
  // shot once smoothed. Split large simultaneous changes before filtering.
  function cutBetween(a, b) {
    const dt = b.t - a.t;
    if (dt > 0.25) return true;
    if (!valid(a) || !valid(b)) return false;
    const scale = Math.max(1, dt / 0.055);
    const jump = (key, limit) => a[key] !== null && b[key] !== null &&
      Math.abs(b[key] - a[key]) > scale * limit;
    return jump('elbow', 38) && (jump('height', 0.66) || jump('shoulder', 48) ||
      jump('knee', 32) || jump('hip', 36));
  }

  // A short encoded hold contains no new pose. Test the angular jump over
  // the two actual observations, never across a lost ID, a seek error or
  // a scene boundary. This affects only the pose jump check, not the
  // hard cut gates, the sampling grid or the three-frame speed stencil.
  function previousObservation(raw,start,end){
    const a=raw[end-2],hold=raw[end-1],b=raw[end];
    if(end-2<start||!hold.repeat||a.repeat||b.repeat||!a.trackId||
       b.t-a.t>.10||[a,hold,b].some(f=>f.track!=='tracked'||f.trackId!==a.trackId||
         !f.lm||f.cut||f.breakTrack||f.reassociated||f.timingIssue||
         !finite(f.mediaTime)||Math.abs(f.t-f.mediaTime)>.001)||
       !(a.mediaTime<hold.mediaTime&&hold.mediaTime<b.mediaTime))return end-1;
    return end-2;
  }

  // A quick camera pan with a foreshortened forearm can trip the pose-only
  // jump heuristic. Accept continuity only if the independent full-frame
  // pan estimate and the locked player's four torso landmarks agree.
  // This never overrides a real cut, a track boundary or a missing subject.
  function followsPan(a,b,w,h){
    if(!b.pan||!b.moving||b.repeat||a.small||b.small||a.track!=='tracked'||b.track!=='tracked'||
       b.cut||b.breakTrack||b.t-a.t>.10)return false;
    const {x,y}=b.pan;
    if(!finite(x)||!finite(y)||Math.max(Math.abs(x),Math.abs(y))>.25||
       Math.hypot(x,y)<.025)return false;
    const torso=[11,12,23,24];
    if(![a,b].every(f=>torso.every(i=>known(f.lm,i)&&f.lm[i].visibility>=.65&&
          (f.lm[i].presence??1)>=.65)))return false;
    const size=({lm})=>Math.hypot((lm[23].x+lm[24].x-lm[11].x-lm[12].x)*w,
                                  (lm[23].y+lm[24].y-lm[11].y-lm[12].y)*h)/2;
    const first=size(a),second=size(b),shorter=Math.min(first,second);
    if(shorter<.08*Math.min(w,h)||shorter<.8*Math.max(first,second))return false;
    return torso.every(i=>Math.hypot((b.lm[i].x-a.lm[i].x-x)*w,
                                     (b.lm[i].y-a.lm[i].y-y)*h)<.23*shorter);
  }

  // These are broad *event detection* thresholds, not coaching targets.
  // A static arm held high or a raised straight arm lacks the flex-to-extend
  // transition. Missing observations can only bridge a short wrist occlusion.
  function releases(frames, dt, raw) {
    const times = [];
    const gap = Math.max(0.135, dt * 1.6);
    let armed = true, last = -Infinity;
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      if (raw[i].repeat || !valid(f)) continue;
      if (f.height < 0.41 || f.shoulder < 76 || f.elbow < 112) armed = true;
      if (!armed || f.t - last < 0.8 || f.height < 0.48 ||
          f.shoulder < 82 || f.elbow < 121) continue;
      let prior = null, previousTime = f.t, goodSamples = 0;
      for (let j = i - 1; j >= 0; j--) {
        const p = frames[j];
        if (f.t - p.t > 0.82 || p.t <= last || previousTime - p.t > gap) break;
        if (raw[j].repeat || !valid(p)) continue;
        previousTime = p.t;
        goodSamples++;
        if (f.t - p.t >= 0.1 && p.elbow <= 146 && f.elbow - p.elbow >= 18 &&
            f.height - p.height >= 0.26 && f.shoulder - p.shoulder >= -10 &&
            (!prior || p.elbow < prior.elbow)) prior = p;
      }
      if (!prior || goodSamples < 2) continue;

      // Choose the first near-extension frame on the upswing. A hold at the
      // top must not delay the estimated release until the end of that hold.
      let best = i, end = i, seen = f.t, high = f.height;
      for (let j = i + 1; j < frames.length; j++) {
        const p = frames[j];
        if (p.t - f.t > 0.32 || p.t - seen > gap) break;
        if (raw[j].repeat || !valid(p)) continue;
        if (p.height < f.height - 0.2 || p.elbow < f.elbow - 18 || p.shoulder < 76) break;
        seen = p.t;
        // Elbow extension can continue while the wrist is already falling.
        // A late elbow peak outside the high-wrist band is follow-through
        // evidence only. Use the same height tolerance as the onset below.
        high = Math.max(high, p.height);
        if (p.elbow > frames[best].elbow && p.height >= high - 0.10) best = j;
        end = j;
      }
      const top = frames[best];
      if (end === i || top.elbow < 126 || top.height < 0.52 ||
          top.elbow - prior.elbow < 20) continue;
      let chosen = best;
      for (let j = i; j <= best; j++) {
        const p = frames[j];
        if (!raw[j].repeat && valid(p) && p.elbow >= top.elbow - 6 && p.height >= top.height - 0.10 &&
            p.elbow >= 121 && p.height >= 0.48) {
          chosen = j;
          break;
        }
      }
      last = frames[chosen].t;
      times.push(last);
      i = chosen;
      armed = false;
    }
    return times;
  }

  function findLoad(frames, release, previous, dt) {
    // Require a supported minimum, then some observed knee extension. Do not
    // manufacture a tempo when the clip only shows the end of a movement.
    const from = Math.max(release - 0.9, previous + 0.15);
    const start = nearest(frames, from);
    const stop = nearest(frames, release + 0.04);
    const gap = Math.max(0.16, dt * 1.6);
    let min = null, laterMax = -Infinity, seen = release + 0.04;
    let n = 0;
    for (let i = stop; i >= start; i--) {
      const f = frames[i];
      if (f.t < from || seen - f.t > gap) break;
      if (f.knee === null) continue;
      n++;
      seen = f.t;
      if (f.t <= release - 0.085 && (!min || f.knee < min.knee - 0.5) &&
          laterMax - f.knee >= 5) min = f;
      laterMax = Math.max(laterMax, f.knee);
    }
    return min && n >= 4 && min.t - seen >= Math.min(dt * 0.8, 0.05) ? min : null;
  }

  function peakOffset(frames, key, start, release, dt) {
    // A centred derivative has no built-in one-sample delay. Only compare
    // observed, contiguous angles and reject motion too small to time.
    if (dt > 0.125) return null;
    const radius = Math.max(1, Math.round(0.04 / dt));
    const left = Math.max(nearest(frames, start), radius);
    const right = Math.min(nearest(frames, release + 0.08), frames.length - 1 - radius);
    let maxSpeed = 35, when = null, min = Infinity, rise = 0, n = 0;
    for (let i = left; i <= right; i++) {
      const a = frames[i - radius], b = frames[i + radius], f = frames[i];
      if (f.t < start || f.t > release + 0.08 || b.t - a.t > 3 * radius * dt) continue;
      let ok = true;
      for (let j = i - radius; j <= i + radius; j++) {
        if (frames[j][key] === null) { ok = false; break; }
      }
      if (!ok) continue;
      n++;
      min = Math.min(min, a[key]);
      rise = Math.max(rise, b[key] - min);
      const speed = (b[key] - a[key]) / (b.t - a.t);
      if (speed > maxSpeed) {
        maxSpeed = speed;
        when = f.t;
      }
    }
    if (when === null || rise < 6 || n < 3 || n < (right - left + 1) * 0.65) return null;
    return Math.round((when - release) * 1000);
  }

  function measure(frames, release, previous, dt) {
    const event = frames[nearest(frames, release)];
    const load = findLoad(frames, release, previous, dt);
    const follow = Math.max(release, frames[nearest(frames, release + 0.23)].t);
    const from = Math.max(load?.t ?? release - 0.52, previous + 0.12);
    const peaks = {};
    for (const key of joints) {
      peaks[key] = peakOffset(frames, key, from, release, dt);
    }
    const first = nearest(frames, from), last = nearest(frames, release + 0.18);
    let visible = 0;
    for (let i = first; i <= last; i++) {
      for (const metric of metrics) if (frames[i][metric] !== null) visible++;
    }
    const expected = Math.max(last - first + 1, Math.round((release + 0.18 - from) / dt), 1);
    const completeness = [event.elbow, event.lean, event.height, load?.knee, load?.hip].filter(finite).length / 5;
    const quality = completeness * visible / (expected * metrics.length);
    return {
      load: load?.t ?? null,
      release, follow,
      elbow: event.elbow, knee: load?.knee ?? null, hip: load?.hip ?? null,
      lean: event.lean, height: event.height,
      tempo: load ? Math.round((release - load.t) * 1000) : null,
      peaks, quality
    };
  }

  // The other arm can locate a motion in time. It must never supply an
  // angle for the selected side. This path requires independent evidence
  // of a dip and rise, a lifted arm, extension and a sustained follow-through.
  // Only distinct decoded images within this clip can provide support.
  function coordinated(arm, leg, raw, dt) {
    const found=[];
    if(dt>.10)return found;
    for(let i=1;i<arm.length;i++){
      const event=arm[i], t=event.t;
      if(raw[i].repeat||!valid(event)||event.shoulder<105||event.elbow<132||event.height<.47||
         t-(found.at(-1)??-Infinity)<.9)continue;
      const load=findLoad(leg,t,-Infinity,dt);
      if(!load||!finite(leg[i].knee)||leg[i].knee<142||leg[i].knee-load.knee<15||
         t-load.t<.14||t-load.t>.82)continue;
      let lift=false,flex=false,seen=t;
      for(let j=i-1;j>=0&&t-arm[j].t<=.75;j--){
        const a=arm[j];
        if(raw[j].repeat)continue;
        if(seen-a.t>Math.max(.145,2.1*dt))break;
        if(finite(a.shoulder)){
          seen=a.t;
          if(a.t>=load.t-.18&&a.shoulder<97&&event.shoulder-a.shoulder>=33)lift=true;
        }
        const elapsed=t-a.t;
        if(elapsed>.045&&elapsed<=.34&&valid(a)&&a.elbow<=130&&
           event.elbow-a.elbow>=14&&event.shoulder-a.shoulder>=-20)flex=true;
      }
      if(!lift||!flex)continue;
      let support=0,until=t;
      for(let j=i+1;j<arm.length&&arm[j].t-t<.26;j++){
        if(raw[j].repeat)continue;
        const a=arm[j];
        if(a.t-until>Math.max(.12,1.6*dt))break;
        if(!valid(a)||a.elbow<122||a.height<.43||a.shoulder<96)break;
        support++;until=a.t;
      }
      if(support>=2&&until-t>=.095)found.push(t);
    }
    return found;
  }

  function detectClip(clip, other, raw, dt){
    const auto=[],add=(t,method)=>{
      if(auto.some(a=>Math.abs(a.t-t)<.8))return;
      const i=nearest(clip,t);
      // A clip ending during the rise cannot validate a release. Missing
      // frames or near-identical duplicates are not corroboration.
      let count=0,until=t;
      const arm=method==='otherArm'?other:clip;
      for(let j=i+1;j<clip.length&&clip[j].t-t<.24;j++){
        if(raw[j].repeat)continue;
        if(arm[j].t-until>Math.max(.14,dt*1.7))break;
        if(valid(arm[j])&&arm[j].height>.32&&arm[j].shoulder>78){
          count++;until=arm[j].t;
        }
      }
      if(count<2||until-t<.075)return;
      auto.push({t,method});
    };
    for(const t of releases(clip,dt,raw))add(t,'extension');
    for(const t of coordinated(clip,clip,raw,dt))add(t,'coordination');
    for(const t of coordinated(other,clip,raw,dt)){
      const i=nearest(clip,t);
      // Do not override evidence that the selected arm stayed down, and
      // do not recruit a one-arm gesture when the selected side is absent.
      if(finite(clip[i].height)&&clip[i].height<.18)continue;
      const nearby=clip.slice(nearest(clip,t-.50),nearest(clip,t+.10)+1);
      if(!nearby.some(a=>finite(a.shoulder)&&a.shoulder>34||finite(a.height)&&a.height>.24))continue;
      const down=nearby.filter(a=>Math.abs(a.t-t)<.1&&finite(a.shoulder)&&a.shoulder<65);
      if(down.length>1)continue;
      add(t,'otherArm');
    }
    return auto.sort((a,b)=>a.t-b.t);
  }

  // The detector can use context to propose a time even when the image at
  // that time is unusable. Keep detection frames intact for review.
  function measurementIssue(f){
    if(!f)return 'short';
    if(f.cut||f.track==='cut')return 'cut';
    if(f.track&&f.track!=='tracked')return 'lost';
    if(f.timingIssue||'mediaTime' in f&&!finite(f.mediaTime))return 'clock';
    if(f.repeat)return 'repeat';
    if(f.moving||f.pan)return 'moving';
    return f.lm?'':'joints';
  }
  const unavailable=f=>!!measurementIssue(f);
  function describe(shot,clip,samples,detected,side,dt,isManual){
    const t=shot.release,i=nearest(clip,t);
    const start=nearest(clip,shot.load??t-.55),end=nearest(clip,t+.18);
    const local=samples.slice(start,end+1);
    const event=samples[i],offset=side==='right'?1:0;
    const visibility={};
    const missing=[];
    for(const [name,k,label] of [['shoulder',11,'肩'],['elbow',13,'肘'],['wrist',15,'腕']]){
      const p=event.lm?.[k+offset],v=p?Math.min(p.visibility??1,p.presence??1):null;
      visibility[name]=finite(v)?+v.toFixed(3):null;
      if(!known(event.lm,k+offset))missing.push(label);
    }
    const invalid=unavailable(event),badLoad=finite(shot.load)&&unavailable(samples[start]);
    const interrupted=local.slice(0,i-start+1).some(unavailable);
    const kneeRise=!interrupted&&finite(shot.knee)&&finite(clip[i].knee)?clip[i].knee-shot.knee:null;
    const assist=detected?.method==='otherArm';
    const small=!!event.small||local.filter(x=>x.small).length>local.length*.4;
    // A lone scene warning away from the mark invalidates its own sample.
    // Keep the cohort veto for an actual pan, an affected mark or repeated
    // warnings. Cross-cut comparisons have a stricter independent gate.
    const moving=!!event.moving||local.some(x=>x.pan)||local.filter(x=>x.moving).length>1;
    const nearEnd=clip.at(-1).t-t<.09;
    const incomplete=shot.elbow===null||shot.quality<.60;
    const candidate=!isManual&&(detected?.method!=='extension'||small||incomplete);
    const review=candidate||small||incomplete||nearEnd||invalid;
    // Snap only floating point noise at the inclusive edge of a review range.
    const pad=Math.max(2*dt,.065);
    const edge=x=>{
      const sample=clip[nearest(clip,x)].t;
      return Math.abs(sample-x)<1e-7?sample:x;
    };
    // The window is for replay, not a statistical confidence interval.
    const window=detected?[
      edge(Math.max(clip[0].t,detected.t-pad)),edge(Math.min(clip.at(-1).t,detected.t+pad))
    ]:null;
    return {...shot,...(invalid?{elbow:null,lean:null,height:null}:{}),
      ...(badLoad?{knee:null,hip:null}:{}),...(interrupted?{tempo:null}:{}),
      ...(local.some(unavailable)?{peaks:{}}:{}),
      side,manual:isManual,candidate,review,method:detected?.method??'manual',
      estimate:detected?.t??null,window,assist,visibility,missing,moving,small,nearEnd,kneeRise,
      segment:[clip[0].t,clip.at(-1).t]};
  }

  function analyze(raw, width, height, side = 'right', manual = null, edited = null, originalMarks = null) {
    if (!Array.isArray(raw) || !raw.length) return {frames: [], shots: [], coverage: 0};
    if (![width, height].every(x => finite(x) && x > 0)) throw new RangeError('视频尺寸无效');
    if (!['left', 'right'].includes(side)) throw new RangeError('请指定投篮手');
    const diffs = [];
    for (let i = 0; i < raw.length; i++) {
      if (!finite(raw[i].t) || (i && raw[i].t <= raw[i - 1].t)) throw new RangeError('采样时间须严格递增');
      if (i) diffs.push(raw[i].t - raw[i - 1].t);
    }
    diffs.sort((a, b) => a - b);
    const dt = diffs[Math.floor(diffs.length / 2)] || 1 / 30;
    const offset = side === 'left' ? 0 : 1;
    const observed = raw.map(f => frameMetrics(f, width, height, offset));
    const marks = manual === null ? null :
      [...new Set(manual.filter(finite).map(t => clamp(t, raw[0].t, raw.at(-1).t)))].sort((a, b) => a - b);
    const frames = [], shots = [], segments=[],otherFrames=[];
    let start = 0, nextMark = 0;
    for (let end = 1; end <= raw.length; end++) {
      if (end < raw.length && !raw[end].cut && !raw[end].breakTrack && !raw[end].reassociated &&
          raw[end-1].trackId===raw[end].trackId &&
          (!cutBetween(observed[previousObservation(raw,start,end)], observed[end])||
           followsPan(raw[end-1],raw[end],width,height))) continue;
      const samples=raw.slice(start,end);
      const clip = smooth(observed.slice(start, end), dt);
      const opposite=smooth(samples.map(f=>frameMetrics(f,width,height,1-offset)),dt);
      for(const frame of opposite)otherFrames.push(frame);
      for (const frame of clip) frames.push(frame);
      const times = [];
      if (marks) {
        const boundary = end < raw.length ? (raw[end - 1].t + raw[end].t) / 2 : Infinity;
        while (nextMark < marks.length && marks[nextMark] < boundary) times.push(marks[nextMark++]);
      }
      const detections=detectClip(clip,opposite,samples,dt);
      const events=marks?times:detections.map(e=>e.t);
      events.forEach((t,i)=>{
        const shot=measure(clip,t,events[i-1]??-Infinity,dt);
        const match=marks&&originalMarks?.has(t)?
          detections.find(e=>e.t===originalMarks.get(t)):detections.find(e=>Math.abs(e.t-t)<.30);
        const item=describe(shot,clip,samples,match,side,dt,!!marks&&(!edited||edited.has(t)));
        if('trackId' in samples[0])item.trackId=samples[nearest(clip,t)].trackId;
        shots.push(item);
      });
      const tail=clip.slice(nearest(clip,clip.at(-1).t-.32));
      const partial=tail.some(f=>finite(f.height)&&f.height>.22&&f.shoulder>75)&&
        tail.some(f=>finite(f.height)&&f.height<.14)&&!detections.some(e=>clip.at(-1).t-e.t<.48);
      segments.push({start:clip[0].t,end:clip.at(-1).t,cut:!!samples[0].cut,
        moving:samples.some(f=>f.moving),small:samples.filter(f=>f.small).length>samples.length*.5,
        partial,tracked:samples.filter(f=>f.lm).length,samples:samples.length});
      start = end;
    }
    const coverage = frames.filter(full).length / frames.length;
    const jointCoverage=Array.from({length:22},(_,k)=>{
      const id=k+11,tracked=raw.filter(a=>known(a.lm,id)).length;
      return {id,tracked,total:raw.length,ratio:tracked/raw.length};
    });
    return {frames, shots, coverage,segments,otherFrames,jointCoverage};
  }

  const api = {analyze,known,frameMetrics,unavailable,measurementIssue};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Motion = api;
})(globalThis);
