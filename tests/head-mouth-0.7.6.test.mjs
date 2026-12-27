// Regressions from the Harlequin rig report (0.7.6): teeth, throat, hat, lower lids,
// eye shading and mouth-corner makeup were misread, so the hat stayed on the body,
// upper teeth floated outside the mouth and the lower lids closed the wrong way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RigCore as C, RigAuto as A } from '../src/engine.mjs';
import { sample } from './helpers/sample.mjs';
import '../web/motion.js';

test('teeth, throat, hat, lids, eye shading and mouth makeup are recognised', () => {
  const cases = {
    top_incisor: 'upperTeeth', Top_Molar_L: 'upperTeeth', top_fangL: 'upperTeeth', Top_Fang_R: 'upperTeeth',
    bottom_incisor: 'lowerTeeth', bottom_back_molar_L: 'lowerTeeth', bottom_fang_L: 'lowerTeeth', Lower_Teeth: 'lowerTeeth',
    throat: 'mouthInterior', mouth_Back: 'mouthInterior',
    hat: 'headwear', Top_Hat: 'headwear', hair_cap: 'hairTop', Hairpin: 'accessory', chat_bubble: 'other',
    lower_eyelid_L: 'lowerLid', lower_eyelid_color_R: 'lowerLid', uppereyelidcolor_L: 'upperLid', eyelid_shade_L: 'upperLid',
    eyeShade_L: 'eyeShade', eyeWhite_L: 'eyeWhite', clown_makeup_lips_outer_circle_L: 'mouthMark',
    top_Lip_Base: 'upperLip', bottom_Lip_Line: 'lowerLip', facebase_Lineart: 'faceBase',
  };
  for (const [name, part] of Object.entries(cases)) assert.equal(A.classifyName(name), part, name);
});

test('a hat rests on the head: own deformer under the head turn warp, follows tilt', async () => {
  const { model: m, alphaOf } = await sample();
  const nose = m.layers.find(l => A.classifyName(l.name) === 'nose');
  const hat = { ...structuredClone(nose), id: 'layer-hat', name: 'Top_Hat', y: 40, bindings: [], clip: [], parentId: 'root' };
  m.layers.push(hat);
  A.autoRig(m, { alphaOf: l => (l === hat ? alphaOf(nose) : alphaOf(l)), mode: 'replace-all' });
  assert.equal(hat.parentId, 'auto-headwear');
  const chain = []; for (let d = m.deformers.find(d => d.id === hat.parentId); d; d = m.deformers.find(x => x.id === d.parentId)) chain.push(d.id);
  assert.ok(chain.includes('auto-head-warp') && chain.includes('group-head'), chain.join(' > '));
  const rest = C.evaluate(m, {}).get(hat.id).positions, tilt = C.evaluate(m, { headZ: 30 }).get(hat.id).positions;
  assert.ok(Math.abs(rest[0] - tilt[0]) + Math.abs(rest[1] - tilt[1]) > 5, 'the hat moves with the head tilt');
});

test('hair shading bends exactly like its hair lock', async () => {
  const { model: m, alphaOf } = await sample();
  const lock = m.layers.filter(l => A.classifyName(l.name) === 'hairSide' && l.mesh).sort((a, b) => b.w * b.h - a.w * a.h)[0];
  const shade = { ...structuredClone(lock), id: 'layer-shade', name: lock.name + '_shade', w: lock.w - 4, h: lock.h - 4, bindings: [] };
  m.layers.splice(m.layers.indexOf(lock) + 1, 0, shade);
  A.autoRig(m, { alphaOf: l => (l === shade ? null : alphaOf(l)), mode: 'replace-all', remesh: false });
  const param = 'hairSideSway', b = C.findBinding(shade, [param]);
  assert.ok(b && C.findBinding(lock, [param]), 'both use the side-hair sway');
  const rest = C.evaluate(m, {}), sway = C.evaluate(m, { [param]: 1 });
  const d = (id, i) => [sway.get(id).positions[i * 2] - rest.get(id).positions[i * 2], sway.get(id).positions[i * 2 + 1] - rest.get(id).positions[i * 2 + 1]];
  for (const i of [0, Math.floor(lock.mesh.vertices.length / 4), lock.mesh.vertices.length / 2 - 1]) {
    const a = d(lock.id, i), s = d(shade.id, i);
    assert.ok(Math.abs(a[0] - s[0]) < .01 && Math.abs(a[1] - s[1]) < .01, 'vertex ' + i + ': lock ' + a + ' shade ' + s);
  }
  assert.ok(!lock.bindings.some(b => b.parameterId === 'hairSway'), 'no double sway from the old shared parameter');
});

test('closing the mouth (M/B/P) meets below the upper lip, never above it', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all' });
  const upper = m.layers.filter(l => A.classifyName(l.name) === 'upperLip' && l.mesh && !l.hidden);
  const lower = m.layers.filter(l => A.classifyName(l.name) === 'lowerLip' && l.mesh && !l.hidden);
  assert.ok(upper.length && lower.length);
  const e = C.evaluate(m, { mouth: 0 });
  const minY = l => { const p = e.get(l.id).positions; let y = Infinity; for (let i = 1; i < p.length; i += 2) y = Math.min(y, p[i]); return y; };
  const upperTop = Math.min(...upper.map(minY)), lowerTop = Math.min(...lower.map(minY));
  assert.ok(lowerTop > upperTop, 'lower lip top ' + lowerTop.toFixed(1) + ' stays below upper lip top ' + upperTop.toFixed(1));
});

test('old single hair spring becomes per-group springs; customised springs drive all hair', () => {
  const old = { enabled: true, input: 'headX,headZ', gravity: 0, inertia: 1, travel: 1, rotation: 30, gain: 1, wind: 0, returnSpeed: 1, intensity: 1, name: 'Hair', outputs: 'hairSway', stiffness: 65, damping: 8, mass: 1 };
  const groups = [structuredClone(old), { ...structuredClone(old), name: 'Mine', stiffness: 20 }];
  assert.equal(Motion.upgradeGroups(groups), 2);
  assert.deepEqual(groups.slice(0, 4).map(g => g.name), ['Hair front', 'Hair sides', 'Hair back', 'Ahoge']);
  assert.match(groups[4].outputs, /hairFrontSway/);
  assert.equal(groups[4].stiffness, 20);
  const untouched = [structuredClone(old)];
  assert.equal(Motion.effectiveGroups(untouched).length, 4, 'editor preview sees the upgraded springs');
  assert.equal(untouched.length, 1, 'without changing the saved project');
});

test('new mouth, tongue and pupil parameters exist and are rigged', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all' });
  for (const id of ['mouthCornerL', 'mouthCornerR', 'tongueOut', 'tongueX', 'tongueY', 'pupilSize', 'hairFrontSway', 'ahogeSway'])
    assert.ok(m.parameters.some(p => p.id === id), id);
  const mouthWarp = m.deformers.find(d => d.id === 'auto-mouth');
  assert.ok(C.findBinding(mouthWarp, ['mouthCornerL']) && C.findBinding(mouthWarp, ['mouthCornerR']));
  assert.ok(m.layers.some(l => A.classifyName(l.name) === 'pupil' && C.findBinding(l, ['pupilSize'])));
});

// 0.7.7: running Auto Rig with the default "Add missing rigging only" kept an old
// generated lower-lip key (a 116 px drop) next to new teeth/interior keys, so the
// mouth tore open in Live.
test('old generated keys are found and replaced even in "fill" mode; manual keys stay', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all' });
  const lip = m.layers.find(l => A.classifyName(l.name) === 'lowerLip' && C.findBinding(l, ['mouth']));
  const old = C.findBinding(lip, ['mouth']);
  lip.bindings.splice(lip.bindings.indexOf(old), 1, { parameterId: 'mouth', generated: true, keys: [{ value: 0, pose: C.neutral() }, { value: 1, pose: { ...C.neutral(), ty: 116.5 } }] });
  const manualLayer = m.layers.find(l => l !== lip && A.classifyName(l.name) === 'lowerLip') || m.layers.find(l => A.classifyName(l.name) === 'upperLip');
  const manual = { parameterId: 'mouthWidth', keys: [{ value: 0, pose: C.neutral() }, { value: 1, pose: { ...C.neutral(), tx: 3 } }] };
  manualLayer.bindings = manualLayer.bindings.filter(b => b.parameterId !== 'mouthWidth').concat(manual);
  assert.ok(A.outdatedBindings(m).includes(lip.name), 'the mixed rig is detected (the app offers to fix it on open)');
  A.autoRig(m, { alphaOf, mode: 'fill' });
  const now = C.findBinding(lip, ['mouth']);
  assert.equal(now.gen, A.GENERATOR, 'fill replaced the old generated key');
  assert.ok(!now.keys.some(k => k.pose.ty > 50), 'no 116 px drop left');
  assert.ok(manualLayer.bindings.includes(manual), 'manual binding untouched');
  assert.deepEqual(A.outdatedBindings(m), []);
});

test('unstamped rigs from 0.7.6: mouth parts keyed only at 0 and 1 next to "as drawn" keys are outdated', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all' });
  for (const o of [...m.layers, ...m.deformers]) for (const b of o.bindings) delete b.gen;
  const mp = m.parameters.find(p => p.id === 'mouth');
  assert.ok(mp);
  if (!m.layers.some(l => C.findBinding(l, ['mouth'])?.keys.some(k => k.value === .5))) return; // sample drawn closed: the stamp rule above covers it
  const lip = m.layers.find(l => A.classifyName(l.name) === 'lowerLip' && C.findBinding(l, ['mouth']));
  C.findBinding(lip, ['mouth']).keys = [{ value: 0, pose: C.neutral() }, { value: 1, pose: { ...C.neutral(), ty: 116.5 } }];
  assert.deepEqual(A.outdatedBindings(m), [lip.name]);
});

test('gaze keys left on eye-white shading are removed by Regenerate', async () => {
  const { model: m, alphaOf } = await sample();
  const white = m.layers.find(l => A.classifyName(l.name) === 'eyeWhite');
  const shade = { ...structuredClone(white), id: 'layer-eyeshade', name: 'eyeShade_X', bindings: [{ parameterId: 'gazeX', generated: true, keys: [{ value: -1, pose: { ...C.neutral(), tx: -5 } }, { value: 0, pose: C.neutral() }, { value: 1, pose: { ...C.neutral(), tx: 5 } }] }], clip: [] };
  m.layers.splice(m.layers.indexOf(white) + 1, 0, shade);
  A.autoRig(m, { alphaOf: l => (l === shade ? alphaOf(white) : alphaOf(l)), mode: 'refresh' });
  assert.ok(!C.findBinding(shade, ['gazeX']), 'shading no longer follows the gaze');
  assert.ok(shade.clip.length, 'and is clipped to the eye white');
});

// 0.7.8: each lower-lip layer used its own bottom edge for the closing falloff, so a
// thin lip line was squashed into a dark smear while the colour layer stretched.
test('closing the mouth moves every lower-lip layer the same at the same point', async () => {
  const { model: m, alphaOf } = await sample();
  // A thin lip line over the lip, ending well above the lip's bottom edge (as in
  // the Harlequin PSD: bottom_Lip_Line is 101 px tall, bottom_Lip_Base 162 px).
  const base = m.layers.find(l => A.classifyName(l.name) === 'lowerLip' && l.mesh && !l.hidden);
  const line = { ...structuredClone(base), id: 'layer-lipline', name: 'Lower_Lip_Line', h: Math.round(base.h * .4), hidden: true, bindings: [] };
  m.layers.splice(m.layers.indexOf(base) + 1, 0, line);
  A.autoRig(m, { alphaOf: l => (l === line ? null : alphaOf(l)), mode: 'replace-all', remesh: false });
  const lips = [base, line];
  assert.ok(C.findBinding(line, ['mouth']), 'the line is rigged with the mouth');
  const rest = C.evaluate(m, { mouth: .5 }), shut = C.evaluate(m, { mouth: 0 });
  const pts = lips.flatMap(l => { const r = rest.get(l.id).positions, s = shut.get(l.id).positions, out = []; for (let i = 0; i < r.length; i += 2) out.push({ l, x: r[i], y: r[i + 1], dy: s[i + 1] - r[i + 1] }); return out; });
  let pairs = 0;
  for (const a of pts) for (const b of pts) if (a.l !== b.l && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1) { pairs++; assert.ok(Math.abs(a.dy - b.dy) < 1.5, a.l.name + ' vs ' + b.l.name + ' at ' + a.x.toFixed(0) + ',' + a.y.toFixed(0) + ': ' + a.dy.toFixed(2) + ' / ' + b.dy.toFixed(2)); }
  assert.ok(pairs > 0, 'found overlapping lower-lip vertices to compare');
});

// 0.7.9: the mouth rested "as drawn" (half open, teeth showing), and when shut the
// teeth and the lower lip outline still showed as a white sliver and a doubled line.
test('a mouth drawn open rests closed; teeth, tongue and the lower lip line vanish when shut', async () => {
  const { model: m, alphaOf } = await sample();
  const base = m.layers.find(l => A.classifyName(l.name) === 'lowerLip' && l.mesh && !l.hidden);
  const line = { ...structuredClone(base), id: 'layer-lipline2', name: 'Lower_Lip_Line', bindings: [] };
  m.layers.splice(m.layers.indexOf(base) + 1, 0, line);
  A.autoRig(m, { alphaOf: l => (l === line ? alphaOf(base) : alphaOf(l)), mode: 'replace-all', remesh: false });
  const mp = m.parameters.find(p => p.id === 'mouth');
  const teeth = m.layers.filter(l => /^(upperTeeth|lowerTeeth|tongue)$/.test(A.classifyName(l.name)) && C.findBinding(l, ['mouth']));
  if (!teeth.length) return; // sample drawn closed
  assert.equal(mp.defaultValue, 0, 'rests closed');
  const shut = C.evaluate(m, { mouth: 0 }), drawn = C.evaluate(m, { mouth: .5 });
  for (const l of [...teeth, line]) {
    assert.ok(shut.get(l.id).opacity < .01, l.name + ' hidden when shut: ' + shut.get(l.id).opacity);
    assert.ok(drawn.get(l.id).opacity > .99, l.name + ' shown as drawn');
  }
  assert.ok(shut.get(base.id).opacity > .99, 'the lip itself stays');
});

test('untouched 0.7.6 hair springs become bouncier; customised ones are kept', () => {
  const v076 = (name, outputs, stiffness, damping, mass) => ({ enabled: true, input: 'headX,headZ', gravity: 0, inertia: 1, travel: 1, rotation: 30, gain: 1, wind: 0, returnSpeed: 1, intensity: 1, name, outputs, stiffness, damping, mass, chain: 0 });
  const groups = [v076('Hair front', 'hairFrontSway', 80, 9, 1), v076('Hair back', 'hairBackSway', 38, 3, 1.4)];
  const eff = Motion.effectiveGroups(groups);
  assert.ok(eff[0].damping < 9 && eff[0].inertia > 1, 'front upgraded');
  assert.equal(eff[1].damping, 3, 'customised back kept');
  assert.equal(groups[0].damping, 9, 'project not changed by the preview');
  // Bounce: after a quick head turn the default front spring overshoots rest
  // at least twice before settling, and still settles within 3 s.
  const g = Motion.defaults().groups.find(x => x.name === 'Hair front'), st = { y: 0, v: 0 };
  let crossings = 0, prev = 0, t = 0;
  for (let i = 0; i < 240; i++) { t += 1 / 60; const input = i < 6 ? i * 5 : 30; const y = Motion.spring(st, input, g, 1 / 60, t); if (i > 6 && Math.sign(y) !== Math.sign(prev) && prev !== 0) crossings++; prev = y; }
  assert.ok(crossings >= 2, 'bounces: ' + crossings + ' crossings');
  assert.ok(Math.abs(prev) < .02, 'settles: ' + prev);
});

// 0.8.0: the face's colour, shading and lineart layers share one "Face" warp with
// 9 head-angle keys (jaw, cheeks, chin); features ride on it; children can add
// their own corrective keys at a head angle without touching the neutral artwork.
test('face colour, shading and lineart share one Face warp and move as one', async () => {
  const { model: m, alphaOf } = await sample();
  const base = m.layers.find(l => A.classifyName(l.name) === 'faceBase' && l.mesh);
  const shade = { ...structuredClone(base), id: 'layer-faceshade', name: 'facebase_shade', bindings: [] };
  const line = { ...structuredClone(base), id: 'layer-faceline', name: 'facebase_Lineart', bindings: [] };
  m.layers.splice(m.layers.indexOf(base) + 1, 0, shade, line);
  A.autoRig(m, { alphaOf: l => (l === shade || l === line ? alphaOf(base) : alphaOf(l)), mode: 'replace-all', remesh: false });
  const fw = m.deformers.find(d => d.id === 'auto-face-warp');
  assert.ok(fw && fw.type === 'warp' && fw.parentId === 'auto-head-warp', 'Face warp under the head turn warp');
  for (const l of [base, shade, line]) assert.equal(l.parentId, fw.id, l.name + ' on the Face warp');
  for (const id of ['auto-eye-L', 'auto-eye-R', 'auto-mouth']) { const d = m.deformers.find(x => x.id === id); if (d) assert.equal(d.parentId, fw.id, id + ' rides on the face'); }
  const b = C.findBinding(fw, ['headX', 'headY']);
  assert.equal(b.keys.length, 9, 'nine X/Y keyforms');
  // Same vertices move identically at a three-quarter turn (no lineart drift, no gaps).
  const e = C.evaluate(m, { headX: 30, headY: 15 });
  const pb = e.get(base.id).positions, pl = e.get(line.id).positions, ps = e.get(shade.id).positions;
  for (let i = 0; i < pb.length; i++) { assert.ok(Math.abs(pb[i] - pl[i]) < 1e-6 && Math.abs(pb[i] - ps[i]) < 1e-6, 'vertex ' + i); }
  // 0.8.4: the face turn is the Face warp's keys (editable), not a hidden
  // projection: changing a key changes the result.
  const rest = C.evaluate(m, {}).get(base.id).positions;
  let chin = 0; for (let i = 1; i < rest.length; i += 2) if (rest[i] > rest[chin + 1]) chin = i - 1;
  const k30 = b.keys.find(k => k.values[0] === 30 && k.values[1] === 0);
  const before = C.evaluate(m, { headX: 30 }).get(base.id).positions[chin];
  const saved = structuredClone(k30.pose.vertices);
  for (const id in k30.pose.vertices) k30.pose.vertices[id] = [k30.pose.vertices[id][0] + 10, k30.pose.vertices[id][1]];
  assert.ok(Math.abs(C.evaluate(m, { headX: 30 }).get(base.id).positions[chin] - before - 10) < 1, 'editing the Face warp key moves the chin by the edit');
  k30.pose.vertices = saved;
  // Three-quarter look: the chin swings toward the turn further than the face outline.
  let left = 0, right = 0; for (let i = 0; i < rest.length; i += 2) { if (rest[i] < rest[left]) left = i; if (rest[i] > rest[right]) right = i; }
  const t = C.evaluate(m, { headX: 30 }).get(base.id).positions;
  const chinDx = t[chin] - rest[chin], edgeDx = ((t[left] - rest[left]) + (t[right] - rest[right])) / 2;
  assert.ok(chinDx > 0 && chinDx > edgeDx, 'chin ' + chinDx.toFixed(1) + ' vs outline centre ' + edgeDx.toFixed(1));
  // Neutral pose untouched.
  const n = C.evaluate(m, {}).get(line.id).positions; for (let i = 0; i < n.length; i++) assert.ok(Math.abs(n[i] - rest[i]) < 1e-6);
});

test('a corrective key on one face layer at a head angle leaves neutral and the other layers alone; Regenerate keeps it', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all', remesh: false });
  const base = m.layers.find(l => A.classifyName(l.name) === 'faceBase' && l.mesh);
  const hx = m.parameters.find(p => p.id === 'headX'), hy = m.parameters.find(p => p.id === 'headY');
  const k = C.addKey2D(base, [hx, hy], [30, 0]);
  k.pose.vertices = { 0: [12, 0] };
  const before = C.evaluate(m, {}).get(base.id).positions[0];
  A.autoRig(m, { alphaOf, mode: 'refresh', remesh: false });
  const kept = C.findBinding(base, ['headX', 'headY']);
  assert.ok(kept && !kept.generated && kept.keys.some(k => k.pose.vertices?.[0]?.[0] === 12), 'manual corrective key kept');
  assert.equal(C.evaluate(m, {}).get(base.id).positions[0], before, 'neutral unchanged');
});

// 0.8.1: the shut mouth was as wide as the drawn opening, with the lip colour
// bunched into a band above and a smudge below the line.
test('resting mouth is narrower with raised corners; lip colour fades when shut', async () => {
  const { model: m, alphaOf } = await sample();
  const base = m.layers.find(l => A.classifyName(l.name) === 'lowerLip' && l.mesh && !l.hidden);
  const color = { ...structuredClone(base), id: 'layer-lipcolor', name: 'bottom_lip_color', bindings: [] };
  m.layers.splice(m.layers.indexOf(base) + 1, 0, color);
  A.autoRig(m, { alphaOf: l => (l === color ? alphaOf(base) : alphaOf(l)), mode: 'replace-all', remesh: false });
  const mw = m.deformers.find(d => d.id === 'auto-mouth');
  if (!m.layers.some(l => C.findBinding(l, ['mouth'])?.keys.some(k => k.value === .5))) return; // sample drawn closed
  assert.ok(C.findBinding(mw, ['mouth']), 'mouth warp narrows when shut');
  const shut = C.evaluate(m, { mouth: 0 }), drawn = C.evaluate(m, { mouth: .5 });
  const span = e => { const p = e.get(base.id).positions; let lo = Infinity, hi = -Infinity; for (let i = 0; i < p.length; i += 2) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return hi - lo; };
  assert.ok(span(shut) < span(drawn) * .97, 'narrower shut: ' + span(shut).toFixed(1) + ' vs ' + span(drawn).toFixed(1));
  assert.ok(shut.get(color.id).opacity < .2 && drawn.get(color.id).opacity > .99, 'lip colour fades when shut');
  assert.ok(shut.get(base.id).opacity > .99, 'lip skin stays');
});

// 0.8.2: the shut mouth sat right under the upper lip, crowding the nose.
test('the resting mouth sits lower than the upper lip of the drawn opening', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all', remesh: false });
  if (!m.layers.some(l => C.findBinding(l, ['mouth'])?.keys.some(k => k.value === .5))) return; // sample drawn closed
  const up = m.layers.filter(l => A.classifyName(l.name) === 'upperLip' && l.mesh && !l.hidden);
  const midY = (e, l) => { const p = e.get(l.id).positions; let s = 0; for (let i = 1; i < p.length; i += 2) s += p[i]; return s / (p.length / 2); };
  const shut = C.evaluate(m, { mouth: 0 }), drawn = C.evaluate(m, { mouth: .5 });
  for (const l of up) assert.ok(midY(shut, l) > midY(drawn, l) + 1, l.name + ' lower when shut: ' + midY(shut, l).toFixed(1) + ' vs ' + midY(drawn, l).toFixed(1));
});

// 0.8.5: the face turn crushed the far eye (0.5x) and blew up the near eye
// (1.35x); an intermediate fix squashed the face into a strip when looking
// straight up or down.
test('three-quarter turn keeps eye proportions; looking up/down keeps the face width', async () => {
  const { model: m, alphaOf } = await sample();
  A.autoRig(m, { alphaOf, mode: 'replace-all', remesh: false });
  const width = (e, l) => { const p = e.get(l.id).positions; let a = Infinity, b = -Infinity; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); } return b - a; };
  const face = m.layers.find(l => A.classifyName(l.name) === 'faceBase' && l.mesh);
  const rest = C.evaluate(m, {});
  for (const headY of [-30, -15, 15, 30]) {
    const r = width(C.evaluate(m, { headY }), face) / width(rest, face);
    assert.ok(r > .9 && r < 1.1, 'face width at headY ' + headY + ': ' + r.toFixed(2));
  }
  const whites = m.layers.filter(l => A.classifyName(l.name) === 'eyeWhite' && l.mesh && !l.hidden);
  assert.equal(whites.length, 2);
  for (const headX of [-30, 30]) {
    const e = C.evaluate(m, { headX }), r = whites.map(l => width(e, l) / width(rest, l)).sort((a, b) => a - b);
    assert.ok(r[0] > .55 && r[0] < .9, 'far eye ' + r[0].toFixed(2));
    assert.ok(r[1] > .95 && r[1] < 1.25, 'near eye ' + r[1].toFixed(2));
  }
});
