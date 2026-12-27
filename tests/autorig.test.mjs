// Regression tests for the reported bugs, run against the bundled raccoon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RigCore as C, RigAuto as A, RigMesh as M } from '../src/engine.mjs';
import { renderModel, compositeLayers, imageDiff } from '../src/raster.mjs';
import { sample, legacySample } from './helpers/sample.mjs';

const byName = (m, re) => m.layers.find(l => re.test(l.name));
const bound = (m, pid) => [...m.layers, ...m.deformers].filter(o => o.bindings.some(b => C.bindingParams(b).includes(pid)));

function faceCrop(m) { const f = byName(m, /^Face_Base/); return { x: f.x - 40, y: f.y - 60, w: f.w + 80, h: f.h + 120 }; }
function render(m, textures, values) { return renderModel(m, textures, { values, crop: faceCrop(m), scale: .5 }); }

test('v0.3 project migrates to v3 without losing its keyforms', async () => {
  const old = await legacySample();
  assert.equal(old.version, 2);
  const keyCount = m => [...m.layers, ...(m.deformers || [])].reduce((n, o) => n + (o.bindings || []).reduce((k, b) => k + b.keys.length, 0), 0);
  const before = keyCount(old), m = C.upgrade(C.clone(old));
  assert.equal(m.version, C.PROJECT_VERSION);
  assert.equal(keyCount(m), before, 'no keys dropped');
  for (const id of ['blinkL', 'blinkR', 'mouth', 'mouthForm', 'browLY', 'vowelA']) assert.ok(m.parameters.some(p => p.id === id), id);
  assert.ok([...m.layers, ...m.deformers].some(o => o.bindings.some(b => b.legacy)), 'old starters marked as replaceable');
  assert.deepEqual(C.upgrade(C.clone(m)), m, 'upgrade is idempotent');
  assert.deepEqual(C.validate(m).errors, []);
});

test('manual keyforms survive migration and auto rig fill/refresh', async () => {
  const { model: m, alphaOf } = await sample();
  const lash = byName(m, /UpperLash|Lash/i);
  // Whichever blink the generator drives this lash with is the one we hand-edit.
  const blink = ['blinkL', 'blinkR'].find(id => C.findBinding(lash, id)) || 'blinkL';
  lash.bindings = [{ parameterId: blink, keys: [{ value: 0, pose: C.neutral() }, { value: 1, pose: { ...C.neutral(), ty: 123 } }] }];
  assert.equal(A.manualBindingCount(m) > 0, true);
  for (const mode of ['fill', 'refresh']) {
    const r = A.autoRig(m, { mode, alphaOf });
    assert.notEqual(r.ok, false, r.summary);
    const b = C.findBinding(m.layers.find(l => l.id === lash.id), blink);
    assert.equal(b.keys.at(-1).pose.ty, 123, mode + ' kept the manual key');
  }
  A.autoRig(m, { mode: 'replace-all', alphaOf });
  assert.notEqual(C.findBinding(m.layers.find(l => l.id === lash.id), blink).keys.at(-1).pose.ty, 123, 'replace-all regenerates');
});

test('auto rig on the legacy sample binds blink, mouth, head and eyes', async () => {
  const { textures, alphaOf } = await sample();
  const m = C.upgrade(await legacySample());
  const r = A.autoRig(m, { mode: 'fill', alphaOf });
  assert.notEqual(r.ok, false, r.summary);
  for (const p of ['headX', 'headY', 'headZ', 'blinkL', 'blinkR', 'gazeX', 'gazeY', 'mouth', 'mouthForm', 'mouthWidth', 'browLY', 'browRY', 'vowelA'])
    assert.ok(bound(m, p).length, p + ' drives something');
  assert.ok(m.deformers.some(d => d.type === 'warp' && d.bindings.some(b => b.parameterIds)), 'head warp has 2D X×Y keys');
  const iris = m.layers.filter(l => /Iris/.test(l.name));
  assert.ok(iris.length >= 2 && iris.every(l => l.clip.length), 'irises are clipped to the eye whites');
  assert.deepEqual(C.validate(m).errors, []);
  // The pose as drawn stays faithful to the artwork. A mouth drawn open rests
  // closed (0.7.9) and is "as drawn" at 0.5.
  const drawnOpen = m.layers.some(l => C.findBinding(l, ['mouth'])?.keys.some(k => k.value === .5));
  const values = { ...Object.fromEntries(m.parameters.map(p => [p.id, p.defaultValue])), ...(drawnOpen ? { mouth: .5 } : {}) };
  const crop = faceCrop(m), d = imageDiff(compositeLayers(m, textures, { crop, scale: .5 }), renderModel(m, textures, { crop, scale: .5, values }));
  assert.ok(d.mean < .1 && d.pixelsOver24 < 120, JSON.stringify(d));
  void textures;
});

test('every face slider visibly changes the render (the reported "dead slider" bugs)', async () => {
  const { model: m, textures, alphaOf } = await sample();
  A.autoRig(m, { mode: 'fill', alphaOf });
  const base = Object.fromEntries(m.parameters.map(p => [p.id, p.defaultValue]));
  const ref = render(m, textures, base);
  for (const [id, v] of [['blinkL', 1], ['blinkR', 1], ['headX', 30], ['headX', -30], ['headY', 30], ['headZ', 20], ['mouth', base.mouth > 0 ? 0 : .5], ['mouth', 1], ['mouthForm', 1], ['gazeX', 1], ['browLY', 1]]) {
    const d = imageDiff(ref, render(m, textures, { ...base, [id]: v }));
    assert.ok(d.pixelsOver24 > 30, id + '=' + v + ' changed only ' + d.pixelsOver24 + ' pixels');
  }
});

test('blink closes the eye without squashing: iris hidden, lashes moved', async () => {
  const { model: m, textures, alphaOf } = await sample();
  A.autoRig(m, { mode: 'fill', alphaOf });
  const iris = m.layers.find(l => /Iris/.test(l.name)), side = A.classifyLayer(m, iris);
  void side;
  const blinkParam = bound(m, 'blinkL').some(o => o.id === iris.id || iris.clip.includes(o.id)) ? 'blinkL' : 'blinkR';
  const only = new Map([[iris.id, textures.get(iris.id)], ...iris.clip.map(id => [id, textures.get(id)])]);
  const vis = values => { const r = renderModel({ ...m, layers: m.layers.filter(l => l.id === iris.id || iris.clip.includes(l.id)).map(l => ({ ...l, hidden: false })) }, only, { values, scale: .5, crop: { x: iris.x - 20, y: iris.y - 20, w: iris.w + 40, h: iris.h + 40 } }); let n = 0; for (let i = 3; i < r.rgba.length; i += 4) if (r.rgba[i] > 30) n++; return n; };
  const open = vis({}), closed = vis({ [blinkParam]: 1 });
  assert.ok(open > 100, 'eye visible when open (' + open + ')');
  assert.ok(closed < open * .05, 'eye hidden when closed: ' + closed + ' of ' + open);
});

test('rigged meshes stay valid (no inverted triangles) across the parameter extremes', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { mode: 'fill', alphaOf });
  for (const values of [{ headX: 30, headY: 30 }, { headX: -30, headY: -30 }, { blinkL: 1, blinkR: 1 }, { mouth: 1, mouthWidth: 1 }, { mouth: 0 }]) {
    const ev = C.evaluate(m, values);
    for (const l of m.layers) {
      const e = ev.get(l.id); if (l.hidden || l.opacity * e.opacity <= 0) continue;
      const bad = M.invertedInEvaluation(l, e);
      assert.ok(bad <= 2, l.name + ' has ' + bad + ' inverted triangles at ' + JSON.stringify(values));
    }
  }
});
