// 0.8.9: in a turn the whole head slid sideways off the neck (the skull was
// sized to the whole hair outline, so all the hair moved like the face) and
// the body stayed frozen. Now the head's outer outline stays near its place
// while the face turns, and the upper body follows the turn a little.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RigCore as C, RigAuto as A } from '../src/engine.mjs';
import { sample } from './helpers/sample.mjs';

const xs = (e, l) => { const p = e.get(l.id).positions; let a = Infinity, b = -Infinity, s = 0; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); s += p[i]; } return [a, b, s / (p.length / 2)]; };

test('the head outline stays put while the face turns', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all', remesh: false });
  const nose = m.layers.find(l => l.name === 'Nose');
  const hair = m.layers.filter(l => !l.hidden && l.mesh && /hair/.test(A.classifyName(l.name)));
  for (const headX of [-30, 30]) {
    const r = C.evaluate(m, {}), e = C.evaluate(m, { headX }), n = xs(e, nose)[2] - xs(r, nose)[2];
    // Outermost hair edge on each side.
    let L0 = Infinity, R0 = -Infinity, L1 = Infinity, R1 = -Infinity;
    for (const l of hair) { const a = xs(r, l), b = xs(e, l); L0 = Math.min(L0, a[0]); R0 = Math.max(R0, a[1]); L1 = Math.min(L1, b[0]); R1 = Math.max(R1, b[1]); }
    const edge = Math.max(Math.abs(L1 - L0), Math.abs(R1 - R0));
    assert.ok(Math.abs(n) > 20, 'nose turns ' + n.toFixed(1));
    assert.ok(edge < Math.abs(n) * .35, 'outline moves ' + edge.toFixed(1) + ' vs nose ' + n.toFixed(1) + ' at headX ' + headX);
  }
});

test('very wide, messy hair (as on Harlequin) does not make the head slide', async () => {
  const { model: m, alphaOf } = await sample();
  const face = m.layers.find(l => l.name === 'Face_Base'), cap = m.layers.find(l => l.name === 'Hair_Cap');
  // Hair spreading 1.4 face widths to each side of the face.
  const W = Math.round(face.w * 3.8), H = Math.round(face.h * .5), N = 8, verts = [], uvs = [], idx = [];
  for (let j = 0; j <= 2; j++) for (let i = 0; i <= N; i++) { verts.push(W * i / N, H * j / 2); uvs.push(i / N, j / 2); }
  for (let j = 0; j < 2; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; idx.push(a, a + 1, a + N + 2, a, a + N + 2, a + N + 1); }
  const wide = { ...structuredClone(cap), id: 'layer-wide-hair', name: 'Hair_Side_Wide', x: Math.round(face.x + face.w / 2 - W / 2), y: Math.round(face.y + face.h * .1), w: W, h: H, bindings: [], clip: [], mesh: { vertices: verts, indices: idx, uvs, pinned: [] } };
  m.layers.splice(m.layers.indexOf(cap), 0, wide);
  const rgba = new Uint8Array(W * H * 4).fill(255);
  const al = l => (l.id === wide.id ? { w: W, h: H, rgba } : alphaOf(l));
  A.autoRig(m, { alphaOf: al, mode: 'replace-all', remesh: false });
  const nose = m.layers.find(l => l.name === 'Nose'), r = C.evaluate(m, {}), e = C.evaluate(m, { headX: 30 });
  const n = xs(e, nose)[2] - xs(r, nose)[2], a = xs(r, wide), b = xs(e, wide), edge = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
  assert.ok(edge < Math.abs(n) * .3, 'outer hair edge moves ' + edge.toFixed(1) + ' vs nose ' + n.toFixed(1));
});

test('the upper body follows a head turn without separating from the neck', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all', remesh: false });
  const torso = m.layers.find(l => !l.hidden && l.mesh && A.classifyName(l.name) === 'torso');
  if (!torso) return;
  const r = C.evaluate(m, {}), e = C.evaluate(m, { headX: 30 });
  const p0 = r.get(torso.id).positions, p1 = e.get(torso.id).positions;
  let top = 0, topY = Infinity, bot = 0, botY = -Infinity;
  for (let i = 0; i < p0.length; i += 2) { if (p0[i + 1] < topY) { topY = p0[i + 1]; top = p1[i] - p0[i]; } if (p0[i + 1] > botY) { botY = p0[i + 1]; bot = p1[i] - p0[i]; } }
  assert.ok(top > 3, 'shoulders follow the turn: ' + top.toFixed(1));
  assert.ok(Math.abs(bot) < 1, 'hips stay: ' + bot.toFixed(1));
  const neck = m.layers.find(l => !l.hidden && l.mesh && A.classifyName(l.name) === 'neck');
  if (neck) { const q0 = r.get(neck.id).positions, q1 = e.get(neck.id).positions; let by = -Infinity, bd = 0; for (let i = 0; i < q0.length; i += 2) if (q0[i + 1] > by) { by = q0[i + 1]; bd = q1[i] - q0[i]; } assert.ok(Math.abs(bd - top) < Math.max(3, top * .5), 'neck base ' + bd.toFixed(1) + ' moves with the shoulders ' + top.toFixed(1)); }
});
