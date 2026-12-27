// Regressions from the Hiyori report: vowels distorted the mouth and moved hair.
// Cause: "FlippedStrand" matched /lip/, so hair strands became mouth parts and the
// mouth warp grew to cover them; vowel/open keys were also unbounded below the mouth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RigCore as C, RigAuto as A } from '../src/engine.mjs';
import { sample } from './helpers/sample.mjs';
import '../web/motion.js';

const byName = (m, re) => m.layers.find(l => re.test(l.name));

test('layer names are matched by word, not by substring', () => {
  const cases = {
    Hair_ViewRight_FlippedStrand: 'hairSide', Mouth_UpperLip: 'upperLip', Mouth_LowerLip: 'lowerLip', UpperLip: 'upperLip', Lips: 'upperLip',
    EyeLash: 'upperLash', Eyelid_Upper: 'upperLid', Splash: 'other', Charm: 'accessory', Forearm_R: 'arm', Hairpin: 'accessory',
    Hair_Clip: 'accessory', Elegant_Bow: 'accessory', Clip_Bow: 'accessory', FaceFrameHair: 'hairSide', Mouth_Interior: 'mouthInterior',
  };
  for (const [name, part] of Object.entries(cases)) assert.equal(A.classifyName(name), part, name);
});

test('a misnamed large layer does not inflate the mouth warp', async () => {
  const { model: m, alphaOf } = await sample();
  const hair = m.layers.filter(l => /hair/i.test(l.name)).sort((a, b) => b.h - a.h)[0];
  hair.name = 'Hair_Big_Lip';
  const r = A.autoRig(m, { alphaOf, mode: 'replace-all' });
  const face = byName(m, /^Face_Base/), grid = m.deformers.find(d => d.id === 'auto-mouth').grid;
  assert.ok(grid.h < face.h * .6 && grid.w < face.w, 'mouth warp stays mouth-sized: ' + JSON.stringify(grid));
  assert.ok(r.issues.some(i => i.text.includes('Hair_Big_Lip')), 'the user is told');
  assert.ok(!hair.bindings.some(b => C.bindingParams(b).includes('mouth')));
});

test('refresh removes stale generated mouth bindings from hair but keeps manual ones', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all' });
  const [h1, h2] = m.layers.filter(l => A.classifyName(l.name).startsWith('hair'));
  const key = (v, ty) => ({ value: v, pose: { ...C.neutral(), ty } });
  h1.bindings.push({ parameterId: 'mouth', keys: [key(0, 0), key(1, 9)], generated: true });
  h2.bindings.push({ parameterId: 'mouth', keys: [key(0, 0), key(1, 9)] });
  A.autoRig(m, { alphaOf, mode: 'refresh' });
  assert.ok(!h1.bindings.some(b => C.bindingParams(b).includes('mouth')), 'stale generated binding removed');
  assert.ok(h2.bindings.some(b => C.bindingParams(b).includes('mouth')), 'manual binding kept');
});

test('vowels and wide-open mouth never push the lips below the chin', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all' });
  const face = byName(m, /^Face_Base/), chin = face.y + face.h;
  const lower = m.layers.filter(l => A.classifyName(l.name) === 'lowerLip' && l.mesh);
  assert.ok(lower.length);
  for (const v of ['vowelA', 'vowelI', 'vowelU', 'vowelE', 'vowelO']) {
    const e = C.evaluate(m, { mouth: 1, [v]: 1 });
    for (const l of lower) {
      const p = e.get(l.id).positions; let maxY = -Infinity;
      for (let i = 1; i < p.length; i += 2) maxY = Math.max(maxY, p[i]);
      assert.ok(maxY < chin, v + ': ' + l.name + ' bottom ' + maxY.toFixed(1) + ' vs chin ' + chin);
    }
  }
});

test('springs accept combined inputs, and head tilt alone moves hair', () => {
  const g = { ...Motion.defaults().groups[0] };
  assert.equal(g.input, 'headX,headZ');
  const st = { y: 0, v: 0 };
  let peak = 0;
  for (let i = 0; i < 120; i++) { const tilt = Math.min(1, i / 10); peak = Math.max(peak, Math.abs(Motion.spring(st, tilt, g, 1 / 60, i / 60))); }
  assert.ok(peak > .05, 'hair lags behind a tilt: ' + peak);
  assert.ok(Math.abs(st.y) < .02, 'and settles: ' + st.y);
});

// Hiyori report 2: expressions looked broken. Her artwork has an open mouth, so the
// mouth parameter rests at 0.5 and every preset sat on a half-open mouth.
test('expressions set the mouth on an open-mouth character, and speech still opens it', async () => {
  const { model } = await sample();
  model.parameters.find(p => p.id === 'mouth').defaultValue = 0.5;
  const c = Motion.defaults(), angry = c.poses.find(p => p.name === 'Angry');
  const run = (face, audio) => {
    const s = { springs: new Map(), active: new Map([[angry, { weight: 1, until: Infinity }]]), smooth: {} };
    return Motion.evaluate(model, {}, c, s, 1, 0.05, face, audio).values;
  };
  assert.equal(run(null, null).mouth, 0, 'Angry closes the resting open mouth');
  assert.ok(run(null, null).mouthForm < -0.9);
  c.audio.mode = 'Microphone';
  assert.ok(run(null, { mouth: 0.6 }).mouth > 0.5, 'talking still opens the mouth during Angry');
});

test('unedited 0.7.2 presets are upgraded, edited ones are kept', () => {
  const c = Motion.defaults();
  const happy = c.poses.find(p => p.name === 'Happy'), sad = c.poses.find(p => p.name === 'Sad');
  happy.params = { mouthForm: 1, blinkL: 0.15, blinkR: 0.15, browLY: 0.35, browRY: 0.35, browLForm: -0.3, browRForm: -0.3 };
  sad.params = { mouthForm: -0.5 };
  assert.ok(Motion.upgradePoses(c) >= 1);
  assert.equal(happy.params.mouth, 0.2);
  assert.deepEqual(sad.params, { mouthForm: -0.5 });
});

test('stale generated mouth keys on hair are detected so the app can offer a fix', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all' });
  assert.deepEqual(A.staleBindings(m), []);
  const hair = m.layers.find(l => A.classifyName(l.name).startsWith('hair'));
  hair.bindings.push({ parameterId: 'vowelA', keys: [{ value: 0, pose: C.neutral() }, { value: 1, pose: { ...C.neutral(), ty: 9 } }], generated: true });
  assert.deepEqual(A.staleBindings(m), [hair.name]);
  A.autoRig(m, { alphaOf, mode: 'refresh' });
  assert.deepEqual(A.staleBindings(m), []);
});
