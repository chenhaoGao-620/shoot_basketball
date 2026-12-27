'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Motion = require('../analysis.js');
const {width, height, raw, releases} = require('../demo.js');
const run = (samples = raw, manual = null, side = 'right') =>
  Motion.analyze(samples, width, height, side, manual);
const near = (a, b, tol = 1e-8) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) <= tol, [a,b,tol].join(' / '));

test('Pixel aspect ratio, angle definitions and normalized wrist height', () => {
  const lm = [];
  const pixel = (x, y) => ({x:x / width, y:y / height, visibility:1});
  lm[12] = pixel(300, 140);
  lm[14] = pixel(345, 95);
  lm[16] = pixel(300, 50);
  lm[24] = pixel(300, 230);
  lm[26] = pixel(345, 275);
  lm[28] = pixel(300, 320);
  const {frames:[f], coverage} = run([{t:0,lm}]);
  near(f.elbow, 90);
  near(f.knee, 90);
  near(f.hip, 135);
  near(f.shoulder, 135);
  near(f.lean, 0);
  near(f.height, 1);
  near(coverage, 1);
  lm[12] = pixel(300, 230);
  const collapsed = run([{t:0,lm}]).frames[0];
  assert.equal(collapsed.height, null);
  assert.equal(collapsed.lean, null);
  assert.equal(collapsed.hip, null);
});

test('Six simulated shots are segmented with sample-scale precision', () => {
  for (const skip of [1, 2, 3]) {
    const samples = raw.filter((_, i) => i % skip === 0);
    const {frames, shots, coverage} = run(samples);
    assert.equal(frames.length, samples.length);
    assert.equal(shots.length, releases.length);
    near(coverage, 1);
    shots.forEach((s, i) => {
      near(s.release, releases[i], skip / 30 + 1e-6);
      assert.ok(s.load < s.release && s.release < s.follow);
      assert.equal(s.tempo, Math.round((s.release - s.load) * 1000));
      assert.ok(s.peaks.knee < s.peaks.elbow && s.peaks.elbow < 0);
      assert.ok(s.peaks.hip < 0 && s.peaks.shoulder < 0);
      near(s.quality, 1);
    });
    assert.ok(shots[3].knee > shots[0].knee + 10);
    assert.ok(shots[3].elbow < shots[0].elbow - 8);
  }
});

test('Mirrored left shooter yields the same projected angles', () => {
  const samples = raw.map(({t,lm}) => {
    const left = [];
    for (const id of [12,14,16,24,26,28]) left[id-1] = {...lm[id], x:1 - lm[id].x};
    return {t, lm:left};
  });
  const a = run().shots, b = run(samples, null, 'left').shots;
  assert.equal(a.length, b.length);
  a.forEach((s, i) => {
    for (const key of ['release','knee','elbow','height','hip','tempo']) near(s[key], b[i][key]);
  });
  assert.equal(run(samples).coverage, 0);
});

test('Black frames, static high hand and one-frame tracking spikes have no shots', () => {
  assert.deepEqual(run([]), {frames:[], shots:[], coverage:0});
  const black = raw.map(({t}) => ({t, lm:null}));
  const held = raw.map(({t}) => ({t, lm:raw[34].lm}));
  const singleSpike = raw.map(({t},i) => ({t,lm:raw[i === 30 ? 34 : 4].lm}));
  assert.equal(run(black).shots.length, 0);
  assert.equal(run(held).shots.length, 0);
  assert.equal(run(singleSpike).shots.length, 0);
  const [s] = run(black, [1.0]).shots;
  for (const key of ['load','tempo','hip','knee','lean','elbow','height']) assert.equal(s[key], null);
  assert.ok(Object.values(s.peaks).every(v => v === null));
  assert.equal(s.quality, 0);
});

test('Visibility, frame boundaries and missing data are preserved', () => {
  const samples = structuredClone(raw.slice(0, 60));
  samples[32].lm[16].x = -0.05;
  samples[33].lm[16].visibility = 0.35;
  samples[34].lm[16].presence = 0.1;
  for (const f of samples) f.lm[28] = null;
  const {frames, shots:[s], coverage} = run(samples, [1.1]);
  for (const i of [32,33,34]) {
    assert.equal(frames[i].elbow, null);
    assert.equal(frames[i].height, null);
  }
  assert.equal(coverage, 0);
  assert.equal(s.knee, null);
  assert.equal(s.elbow, null);
  assert.equal(s.load, null);
  assert.equal(s.tempo, null);
  assert.equal(s.peaks.knee, null);
  assert.ok(s.quality < 0.6);
});

test('Manual marks override detection, keep sub-frame times and can be cleared', () => {
  assert.equal(run(raw, []).shots.length, 0);
  const marks = [3.601, NaN, 1.101, 3.601];
  const {shots} = run(raw, marks);
  assert.deepEqual(shots.map(s => s.release), [1.101, 3.601]);
  assert.equal(marks[0], 3.601);
  const first = run(raw.slice(0,1), [0]).shots[0];
  assert.equal(first.load, null);
  assert.equal(first.follow, 0);
  assert.equal(first.peaks.elbow, null);
  assert.ok(first.quality < 0.6);
  const cropped = run(raw.slice(29,35), [1.1]).shots[0];
  assert.equal(cropped.load, null);
  assert.ok(cropped.follow <= raw[34].t);
});

test('Missing time and invalid dimensions fail explicitly', () => {
  assert.throws(() => run([raw[0],raw[0]]), RangeError);
  assert.throws(() => Motion.analyze(raw, 0, 0, 'right'), RangeError);
});

test('Sparse samples cannot resolve angular-speed peaks', () => {
  const slow = run(raw.filter((_,i) => i % 6 === 0), [1.1]);
  assert.ok(Object.values(slow.shots[0].peaks).every(v => v === null));
});

test('A hard cut from crouch to hold is not a shot, manual marks still work', () => {
  const samples = raw.slice(0, 70).map(({t}, i) => ({t, lm:raw[i < 30 ? 14 : 34].lm}));
  const {frames, shots} = run(samples);
  assert.equal(shots.length, 0);
  assert.equal(frames.length, samples.length);
  const marked = run(samples, [0.984, 1.0, 0.12]).shots;
  assert.deepEqual(marked.map(s => s.release), [0.12, 0.984, 1.0]);
  assert.ok(marked.every(s => s.load === null));
});

test('Small deterministic landmark jitter and a brief wrist occlusion', () => {
  let seed = 45;
  const offset = () => ((seed = seed * 16807 % 2147483647) / 2147483647 - 0.5) * 4;
  const samples = raw.map(({t,lm}) => ({t, lm:lm.map(p => ({
    ...p, x:p.x + offset() / width, y:p.y + offset() / height
  }))}));
  samples[29].lm[16].visibility = 0.1;
  samples[30].lm[16].visibility = 0.1;
  const {frames, shots} = run(samples);
  assert.equal(shots.length, releases.length);
  assert.equal(frames[29].elbow, null);
  assert.ok(shots[0].quality < 1);
  shots.forEach((s,i) => near(s.release, releases[i], 0.1));
});
