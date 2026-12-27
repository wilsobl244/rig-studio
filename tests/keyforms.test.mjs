import test from 'node:test';
import assert from 'node:assert/strict';
import { RigCore as C } from '../src/engine.mjs';

const P = (id, min = -1, max = 1, def = 0) => ({ id, name: id, min, max, defaultValue: def });
function layer() {
  return { id: 'L', name: 'L', x: 0, y: 0, w: 10, h: 10, parentId: 'root', pivot: { x: 5, y: 5 }, transform: C.identity(), bindings: [],
    mesh: { vertices: [0, 0, 10, 0, 0, 10], uvs: [0, 0, 1, 0, 0, 1], indices: [0, 1, 2] }, clip: [], opacity: 1 };
}

test('1D keys interpolate linearly and clamp outside the key range', () => {
  const o = layer(), p = P('a');
  C.addKey(o, p, 1).pose.tx = 10;
  C.addKey(o, p, -1).pose.vertices = { 1: [4, 0] };
  assert.equal(C.sampleBinding(o.bindings[0], { a: .5 }).tx, 5);
  assert.deepEqual(C.sampleBinding(o.bindings[0], { a: -.5 }).vertices[1], [2, 0]);
  assert.equal(C.sampleBinding(o.bindings[0], { a: 0 }).tx, 0);
  assert.equal(o.bindings[0].keys.length, 3, 'neutral key created automatically');
});

test('step and smooth interpolation', () => {
  const o = layer(), p = P('a', 0, 1, 0);
  C.addKey(o, p, 1).pose.tx = 10;
  const b = o.bindings[0];
  b.interpolation = 'step'; assert.equal(C.sampleBinding(b, { a: .6 }).tx, 0);
  b.interpolation = 'smooth'; const s = C.sampleBinding(b, { a: .25 }).tx; assert.ok(s > 0 && s < 2.5, 'ease-in below linear: ' + s);
});

test('2D bindings sample the corner keys bilinearly', () => {
  const o = layer(), x = P('x', -30, 30), y = P('y', -30, 30);
  C.addKey2D(o, [x, y], [30, 0]).pose.tx = 10;
  C.addKey2D(o, [x, y], [0, 30]).pose.ty = 10;
  const ck = C.addKey2D(o, [x, y], [30, 30]); assert.equal(ck.pose.tx, 10, 'new corner starts from the interpolated pose'); ck.pose = { ...C.neutral(), rotation: 8 }; // a real corner pose
  const b = o.bindings[0];
  const corner = C.sampleBinding(b, { x: 30, y: 30 });
  assert.equal(corner.rotation, 8); assert.equal(corner.tx, 0, 'corner key overrides additive mixing');
  const mid = C.sampleBinding(b, { x: 15, y: 15 });
  assert.ok(Math.abs(mid.rotation - 2) < 1e-9 && Math.abs(mid.tx - 2.5) < 1e-9 && Math.abs(mid.ty - 2.5) < 1e-9);
});

test('adding a key starts from the interpolated pose and leaves other keys alone', () => {
  const o = layer(), p = P('a');
  C.addKey(o, p, 1).pose.tx = 10;
  const k = C.addKey(o, p, .5);
  assert.equal(k.pose.tx, 5);
  k.pose.tx = 50;
  assert.equal(o.bindings[0].keys.find(k => k.value === 1).pose.tx, 10);
});

test('mirrorPose flips translation, rotation and vertex offsets', () => {
  const o = layer(), m = C.mirrorPose({ ...C.neutral(), tx: 3, rotation: 10, vertices: { 1: [2, 1] } }, o, o);
  assert.equal(m.tx, -3); assert.equal(m.rotation, -10);
  // vertex 1 (10,0) mirrors to vertex 0 (0,0) about the layer centre
  assert.deepEqual(m.vertices[0], [-2, 1]);
});

test('evaluate composes parents and detects cycles', () => {
  const model = C.upgrade({ format: 'rigstudio-project', version: 1, width: 100, height: 100, layers: [{ ...layer(), parentId: undefined }] });
  const d = { id: 'd1', name: 'd1', type: 'rotation', parentId: 'root', pivot: { x: 0, y: 0 }, transform: { ...C.identity(), tx: 5 }, bindings: [] };
  model.deformers.push(d); model.layers[0].parentId = 'd1';
  const e = C.evaluate(model).get('L');
  assert.equal(e.positions[2], 15);
  d.parentId = 'd1';
  assert.throws(() => C.evaluate(model), /cycle/);
});

test('reparent with keepPlacement keeps the world position', () => {
  const model = C.upgrade({ format: 'rigstudio-project', version: 1, width: 100, height: 100, layers: [layer()] });
  model.deformers.push({ id: 'd1', name: 'd1', type: 'rotation', parentId: 'root', pivot: { x: 50, y: 50 }, transform: { ...C.identity(), rotation: 30, tx: 7 }, bindings: [] });
  const before = Array.from(C.evaluate(model).get('L').positions);
  C.reparent(model, model.layers[0], 'd1', true);
  const after = Array.from(C.evaluate(model).get('L').positions);
  before.forEach((v, i) => assert.ok(Math.abs(v - after[i]) < 1e-6, 'vertex ' + i));
  assert.throws(() => C.reparent(model, model.deformers.find(d => d.id === 'root'), 'd1'));
});

test('warp deformer maps children through its lattice', () => {
  const model = C.upgrade({ format: 'rigstudio-project', version: 1, width: 100, height: 100, layers: [layer()] });
  const w = { id: 'w', name: 'w', type: 'warp', parentId: 'root', pivot: { x: 5, y: 5 }, transform: C.identity(), bindings: [], grid: { x: 0, y: 0, w: 10, h: 10, cols: 1, rows: 1 } };
  model.deformers.push(w); model.layers[0].parentId = 'w';
  C.addKey(w, P('a'), 1).pose.vertices = { 3: [10, 0] }; // move the bottom-right lattice point
  model.parameters.push(P('a'));
  const at = v => Array.from(C.evaluate(model, { a: v }).get('L').positions);
  assert.deepEqual(at(0), [0, 0, 10, 0, 0, 10]);
  const moved = at(1);
  assert.deepEqual(moved.slice(0, 4), [0, 0, 10, 0], 'top edge stays');
  assert.equal(moved[4], 0);
});

test('validate reports broken references', () => {
  const model = C.upgrade({ format: 'rigstudio-project', version: 1, width: 100, height: 100, layers: [layer()] });
  model.layers[0].clip = ['nope'];
  model.layers[0].bindings.push({ parameterId: 'ghost', keys: [{ value: 0, pose: C.neutral() }] });
  const r = C.validate(model);
  assert.ok(r.errors.length + r.warnings.length >= 2, JSON.stringify(r));
});
