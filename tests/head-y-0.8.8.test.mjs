// 0.8.8: looking up lengthened the jaw (the chin was held back on the neck
// while the eyes and nose rose); following standard Angle Y rigging the face
// is now foreshortened from below: the chin rises with it and the jaw widens
// a little. Art drawn at a three-quarter angle turns less toward the front.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RigCore as C, RigAuto as A } from '../src/engine.mjs';
import { sample } from './helpers/sample.mjs';

const centroid = (e, l) => { const p = e.get(l.id).positions; let x = 0, y = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; } return [x / (p.length / 2), y / (p.length / 2)]; };
const bottom = (e, l) => { const p = e.get(l.id).positions; let y = -Infinity; for (let i = 1; i < p.length; i += 2) y = Math.max(y, p[i]); return y; };

test('looking up shortens the jaw instead of stretching it', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all', remesh: false });
  const face = m.layers.find(l => l.name === 'Face_Base'), nose = m.layers.find(l => l.name === 'Nose');
  const jaw = v => { const e = C.evaluate(m, v); return bottom(e, face) - centroid(e, nose)[1]; };
  const rest = jaw({});
  for (const headX of [-30, 0, 30]) {
    const up = jaw({ headX, headY: 30 });
    assert.ok(up <= rest * 1.08, 'jaw length looking up ' + up.toFixed(1) + ' vs rest ' + rest.toFixed(1) + ' at headX ' + headX);
  }
  // The chin itself rises when looking up.
  const e = C.evaluate(m, { headY: 30 });
  const r0 = C.evaluate(m, {}), rise = bottom(r0, face) - bottom(e, face);
  assert.ok(rise > 1, 'chin rises');
  // The neck right under the chin rises with it, so no gap opens behind the chin.
  const neck = m.layers.find(l => /neck/i.test(l.name));
  if (neck?.mesh) {
    const p0 = r0.get(neck.id).positions, p1 = e.get(neck.id).positions, chin = bottom(r0, face);
    let best = -1, bd = Infinity; for (let i = 0; i < p0.length; i += 2) { const dd = Math.abs(p0[i + 1] - chin) + Math.abs(p0[i] - (face.x + face.w / 2)) * .2; if (dd < bd) { bd = dd; best = i; } }
    assert.ok(p0[best + 1] - p1[best + 1] > rise * .7, 'neck under the chin rises ' + (p0[best + 1] - p1[best + 1]).toFixed(1) + ' with the chin ' + rise.toFixed(1));
  }
});

test('three-quarter art turns further toward profile than back toward the front', async () => {
  const { model: m, alphaOf } = await sample();
  const face = m.layers.find(l => l.name === 'Face_Base');
  // Front-facing sample: symmetric, and no three-quarter note.
  let r = A.autoRig(structuredClone(m), { alphaOf, mode: 'replace-all', remesh: false });
  assert.ok(!r.info.some(t => /three-quarter angle/.test(t)), 'front art is not treated as three-quarter');
  // Move the nose well toward screen right: the face now "points" right.
  const m2 = structuredClone(m), nose = m2.layers.find(l => l.name === 'Nose');
  nose.x += face.w * .2;
  const al = l => alphaOf(m.layers.find(x => x.id === l.id) || l);
  r = A.autoRig(m2, { alphaOf: al, mode: 'replace-all', remesh: false });
  assert.ok(r.info.some(t => /three-quarter angle, facing screen right/.test(t)), 'detected: ' + r.info.join(' | '));
  const rest = centroid(C.evaluate(m2, {}), nose)[0];
  const toProfile = centroid(C.evaluate(m2, { headX: 30 }), nose)[0] - rest, toFront = rest - centroid(C.evaluate(m2, { headX: -30 }), nose)[0];
  assert.ok(toProfile > 0 && toFront > 0, 'both directions turn');
  assert.ok(toFront < toProfile * .8, 'toward front ' + toFront.toFixed(1) + ' vs toward profile ' + toProfile.toFixed(1));
});
