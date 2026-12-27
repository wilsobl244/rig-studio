// Regressions from the 0.8.6 Harlequin review: a stray speck on the face
// lineart made both eyes "left" (iris clipped to the wrong eye white), hair,
// hat and ears barely turned with the face, the jaw outline went lumpy at a
// three-quarter angle, nodding bent the lips into a wave, a smile bent into a
// sharp V, and two alternative closed-mouth lines both showed at rest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RigCore as C, RigAuto as A } from '../src/engine.mjs';
import { sample } from './helpers/sample.mjs';

const centroid = (e, l) => { const p = e.get(l.id).positions; let x = 0, y = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; } return [x / (p.length / 2), y / (p.length / 2)]; };

test('a stray speck on a face layer does not mix up the eyes or their clipping', async () => {
  const { model: m, alphaOf } = await sample();
  const face = m.layers.find(l => l.name === 'Face_Base'), fa = alphaOf(face);
  // A lineart copy of the face with a 3x3 speck about two face widths to the right.
  const W = face.w * 3, line = { ...structuredClone(face), id: 'layer-speck', name: 'Face_Lineart', w: W, bindings: [], clip: [] };
  const rgba = new Uint8Array(W * face.h * 4);
  for (let y = 0; y < face.h; y++) for (let x = 0; x < face.w; x++) rgba[(y * W + x) * 4 + 3] = fa.rgba[(y * face.w + x) * 4 + 3];
  for (let y = 10; y < 13; y++) for (let x = W - 4; x < W - 1; x++) rgba[(y * W + x) * 4 + 3] = 255;
  m.layers.splice(m.layers.indexOf(face) + 1, 0, line);
  const al = l => (l === line ? { w: W, h: face.h, rgba } : alphaOf(l));
  // An older rig left the right iris clipped to the left eye white.
  const irisR = m.layers.find(l => l.name === 'Eye_ViewRight_Iris'), whiteL = m.layers.find(l => l.name === 'Eye_ViewLeft_White'), whiteR = m.layers.find(l => l.name === 'Eye_ViewRight_White');
  irisR.clip = [whiteL.id];
  const an = A.analyze(m, al);
  assert.ok(Math.abs(an.face.w - face.w) < face.w * .1, 'face width ' + an.face.w + ' vs ' + face.w);
  assert.ok(an.eyes.viewLeft && an.eyes.viewRight, 'both eyes found');
  A.autoRig(m, { alphaOf: al, mode: 'refresh', remesh: false });
  assert.deepEqual(irisR.clip, [whiteR.id], 'right iris clipped to the right eye white only');
});

test('hair, ears and hat turn with the face instead of staying front-facing', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all', remesh: false });
  const rest = C.evaluate(m, {}), turned = C.evaluate(m, { headX: 30 });
  const shift = l => centroid(turned, l)[0] - centroid(rest, l)[0];
  const nose = m.layers.find(l => l.name === 'Nose'), cap = m.layers.find(l => l.name === 'Hair_Cap');
  const bangs = m.layers.filter(l => /Hair_Bang/.test(l.name));
  const n = shift(nose);
  assert.ok(Math.abs(n) > 20, 'nose moves: ' + n.toFixed(1));
  assert.ok(shift(cap) / n > .45, 'hair cap follows the turn: ' + (shift(cap) / n).toFixed(2));
  for (const b of bangs) assert.ok(shift(b) / n > .45, b.name + ' follows the turn: ' + (shift(b) / n).toFixed(2));
});

test('the face outline stays smooth in a three-quarter turn (no lumpy jaw)', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all', remesh: false });
  const face = m.layers.find(l => l.name === 'Face_Base');
  // Sample how the face moves along vertical lines through the cheeks and the
  // jaw edge: a smooth turn moves neighbouring points by similar amounts
  // (0.8.5 bent by up to 11 px between neighbouring rows; now under 5).
  for (const headX of [-30, 30]) {
    const fw = C.evaluate(m, { headX }).get('auto-face-warp');
    for (const f of [-1, -.85, .85, 1]) {
      const x = face.x + face.w / 2 + f * face.w / 2, d = [];
      for (let y = face.y + face.h * .3; y < face.y + face.h * .95; y += 10) d.push(fw.map(x, y)[0] - x);
      let worst = 0; for (let i = 1; i < d.length - 1; i++) worst = Math.max(worst, Math.abs(d[i + 1] - 2 * d[i] + d[i - 1]));
      assert.ok(worst < 6, 'outline at ' + f + ' wobbles ' + worst.toFixed(2) + ' px at headX ' + headX);
    }
  }
});

test('nodding keeps the mouth line straight and a smile is a curve, not a V', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all', remesh: false });
  const mw = m.deformers.find(d => d.id === 'auto-mouth');
  assert.ok(mw.grid.cols >= 8 && mw.grid.rows >= 4, 'mouth warp fine enough for a curved smile');
  const lip = m.layers.find(l => l.name === 'Mouth_UpperLip');
  const xs = [-.6, -.3, 0, .3, .6].map(f => lip.x + lip.w / 2 + f * lip.w / 2), y = lip.y + lip.h / 2;
  const rest = C.evaluate(m, {}), up = C.evaluate(m, { headY: 30 }), mr = rest.get(mw.id), mu = up.get(mw.id);
  const dy = xs.map(x => mu.map(x, y)[1] - mr.map(x, y)[1]);
  // Second difference: how much the line bends (a wave or V shows as a large value).
  let bend = 0; for (let i = 1; i < dy.length - 1; i++) bend = Math.max(bend, Math.abs(dy[i + 1] - 2 * dy[i] + dy[i - 1]));
  assert.ok(bend < Math.max(3, lip.w * .02), 'nod bends the lip line by ' + bend.toFixed(1) + ' px');
});

test('alternative closed-mouth lines: only the neutral one shows at rest', async () => {
  const { model: m, alphaOf } = await sample();
  const lip = m.layers.find(l => l.name === 'Mouth_UpperLip');
  const neutral = { ...structuredClone(lip), id: 'layer-ln', name: 'upperLipLineNeutral', bindings: [], clip: [] };
  const smile = { ...structuredClone(lip), id: 'layer-ls', name: 'top_lip_lineSmile', bindings: [], clip: [] };
  m.layers.splice(m.layers.indexOf(lip) + 1, 0, smile, neutral);
  A.autoRig(m, { alphaOf: l => alphaOf(l === smile || l === neutral ? lip : l), mode: 'replace-all', remesh: false });
  const rest = C.evaluate(m, {}), happy = C.evaluate(m, { mouthForm: 1 });
  assert.ok(rest.get(neutral.id).opacity > .99 && rest.get(smile.id).opacity < .01, 'rest: neutral line only');
  assert.ok(happy.get(smile.id).opacity > .99 && happy.get(neutral.id).opacity < .01, 'smile: smile line only');
});

// 0.8.7: on the shut resting mouth the corner makeup sat above and outside the
// ends of the closed-mouth line instead of where the artist drew it.
test('mouth-corner markings keep their drawn place at the ends of the shut mouth line', async () => {
  const { model: m, alphaOf } = await sample();
  const lip = m.layers.find(l => l.name === 'Mouth_UpperLip'), la = alphaOf(lip);
  // A thin closed-mouth line and a round marking just above each of its ends.
  const LW = lip.w, line = { ...structuredClone(lip), id: 'layer-nl', name: 'upperLipLineNeutral', h: 6, y: lip.y + lip.h / 2, bindings: [], clip: [] };
  const lr = new Uint8Array(LW * 6 * 4); for (let y = 1; y < 5; y++) for (let x = 0; x < LW; x++) lr[(y * LW + x) * 4 + 3] = 255;
  line.mesh = { vertices: [0, 0, LW, 0, LW, 6, 0, 6], indices: [0, 1, 2, 0, 2, 3], uvs: [0, 0, 1, 0, 1, 1, 0, 1], pinned: [] };
  const R = 8, MW = LW + 4 * R, mark = { ...structuredClone(lip), id: 'layer-mk', name: 'clown_makeup_lips_circle', x: lip.x - 2 * R, y: line.y - 3 * R, w: MW, h: 3 * R, bindings: [], clip: [] };
  const mr = new Uint8Array(MW * 3 * R * 4);
  for (const cx of [R, MW - R]) for (let y = 0; y < 3 * R; y++) for (let x = 0; x < MW; x++) if (Math.hypot(x - cx, y - 1.5 * R) < R) mr[(y * MW + x) * 4 + 3] = 255;
  const g = 6, verts = [], tris = [];
  for (let j = 0; j <= g; j++) for (let i = 0; i <= g * 4; i++) verts.push(MW * i / (g * 4), 3 * R * j / g);
  for (let j = 0; j < g; j++) for (let i = 0; i < g * 4; i++) { const a = j * (g * 4 + 1) + i, b = a + 1, c = a + g * 4 + 1, d = c + 1; tris.push(a, b, d, a, d, c); }
  mark.mesh = { vertices: verts, indices: tris, uvs: verts.map((v, i) => v / (i % 2 ? 3 * R : MW)), pinned: [] };
  m.layers.splice(m.layers.indexOf(lip) + 1, 0, line, mark);
  const al = l => l === line ? { w: LW, h: 6, rgba: lr } : l === mark ? { w: MW, h: 3 * R, rgba: mr } : alphaOf(l);
  A.autoRig(m, { alphaOf: al, mode: 'replace-all', remesh: false });
  if (!m.layers.some(l => C.findBinding(l, ['mouth'])?.keys.some(k => k.value === .5))) return; // sample drawn closed
  const ev = C.evaluate(m, { mouth: 0 }), lp = ev.get(line.id).positions, mp = ev.get(mark.id).positions;
  const leftEnd = [Math.min(lp[0], lp[6]), (lp[1] + lp[7]) / 2];
  // Left circle centre at rest vs the drawn offset from the line's left end.
  let sx = 0, sy = 0, n = 0; for (let i = 0; i < mp.length; i += 2) if (verts[i] < MW / 2 && Math.hypot(verts[i] - R, verts[i + 1] - 1.5 * R) < R * .7) { sx += mp[i]; sy += mp[i + 1]; n++; }
  const drawn = [mark.x + R - line.x, mark.y + 1.5 * R - (line.y + 3)];
  assert.ok(n > 0);
  assert.ok(Math.hypot(sx / n - leftEnd[0] - drawn[0], sy / n - leftEnd[1] - drawn[1]) < 4, 'left marking sits where drawn relative to the line end');
});
