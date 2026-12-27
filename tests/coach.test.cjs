'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { review } = require('../coach.js');

function shot(elbow = 155, extra = {}) {
  return { quality: 1, elbow, ...extra };
}

test('缺少出手数据或关键点时不生成动作评价', () => {
  for (const shots of [null, [], [null], [shot(null)], [shot(180, { quality: 0.2 })]]) {
    const tips = review(shots);
    assert.equal(tips.length, 1);
    assert.equal(tips[0].key, 'quality');
    assert.doesNotMatch(JSON.stringify(tips), /NaN|undefined|Infinity/);
  }
});

test('一投或两投只描述所见，包含零度和原始序号', () => {
  for (const shots of [[shot(null, { lean: 0 })], [shot(null, { lean: 0 }), shot(180)]]) {
    const [tip] = review([shot(150, { quality: 0.2 }), ...shots]).filter(t => t.key === 'lean');
    assert.equal(tip.index, 1);
    assert.match(tip.evidence, /第 2 投.*0°.*暂不判断稳定性/);
  }
});

test('各指标单独筛选，孤立的缺失值不当作零', () => {
  const [tip] = review([shot(151), shot(152), shot(null, { knee: 86 }), shot(null, { knee: 126 })]);
  assert.match(tip.title, /样本不足/);
  assert.equal(tip.index, null);
  const [stable] = review([shot(142), shot(142), shot(142), shot(null, { hip: 105 })]);
  assert.match(stable.evidence, /暂未发现/);
});

test('剔除低质量数据，按中位数展示差异，保留原始索引且不修改输入', () => {
  const shots = [shot(10, { quality: 0.59 }), shot(158), shot(160, { quality: 0.60 }), shot(140), shot(164)];
  const initial = structuredClone(shots);
  const [tip, quality] = review(shots);
  assert.deepEqual(initial, shots);
  assert.equal(tip.index, 3);
  assert.equal(quality.index, 0);
  assert.match(tip.title, /更弯/);
  assert.match(tip.evidence, /第 4 投.*140°.*4 投中位数为 159°/);
});

test('伸膝和伸肘必须来自同一投，缺失时差不参与比较', () => {
  const shots = [
    { elbow: -100, knee: -300 }, { elbow: 0, knee: -200 },
    { elbow: -200, knee: -100 }, { elbow: null, knee: -500 },
  ].map(peaks => shot(160, { peaks }));
  const [tip] = review(shots);
  assert.equal(tip.key, 'timing');
  assert.equal(tip.index, 2);
  assert.match(tip.evidence, /-100 毫秒.*3 投中位数为 200 毫秒/);
  assert.match(tip.drill, /无法测出传力大小/);
});

test('限制建议数量，保留关键点质量提示，以单位归一化差异排序', () => {
  const sample = shot(160, { knee: 110, hip: 120, tempo: 410, height: 1.03 });
  const tips = review([sample, sample, shot(150, { knee: 122, hip: 136, tempo: 720, height: 1.16 }), null]);
  assert.deepEqual(tips.map(t => t.key), ['tempo', 'hip', 'quality']);
  assert.match(tips[0].title, /较慢/);
});

test('左右方向正确，达到展示尺度时可解释地提示差异', () => {
  const small = shot(155, { height: 0.98 });
  const [tip] = review([small, small, shot(155, { height: 1.10 })]);
  assert.equal(tip.key, 'height');
  assert.match(tip.title, /较高/);
  assert.match(tip.evidence, /倍躯干长/);
  assert.equal(tip.index, 2);
});
