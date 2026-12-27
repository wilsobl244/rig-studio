import test from 'node:test';
import assert from 'node:assert/strict';
import { RigCore as C, RigMesh as M } from '../src/engine.mjs';
import { ellipse } from './helpers/psd-writer.mjs';
import { sample } from './helpers/sample.mjs';

function blob(w = 120, h = 90) {
  // An L-shaped blob with a hole: concave contour + interior transparency.
  const rgba = ellipse(w, h, [200, 100, 50]);
  for (let y = 0; y < h / 2; y++) for (let x = w / 2; x < w; x++) rgba[(y * w + x) * 4 + 3] = 0;
  return rgba;
}
const layerOf = (w, h, rgba, spacing) => ({ id: 'L', name: 'L', x: 0, y: 0, w, h, mesh: M.meshFromAlpha(w, h, rgba, spacing), bindings: [], transform: C.identity(), pivot: { x: 0, y: 0 }, clip: [] });

test('contour mesh covers every opaque pixel and follows the silhouette', () => {
  const w = 120, h = 90, rgba = blob(w, h);
  for (const spacing of [8, 16, 32]) {
    const m = M.meshFromAlpha(w, h, rgba, spacing);
    assert.equal(m.method, 'contour');
    assert.equal(M.uncoveredPixels(m, w, h, rgba), 0, 'spacing ' + spacing);
    // Contour-following: far fewer triangles land in the empty quadrant than a full grid would.
    const v = m.vertices; let inEmpty = 0;
    for (let k = 0; k < m.indices.length; k += 3) { const cx = (v[m.indices[k] * 2] + v[m.indices[k + 1] * 2] + v[m.indices[k + 2] * 2]) / 3, cy = (v[m.indices[k] * 2 + 1] + v[m.indices[k + 1] * 2 + 1] + v[m.indices[k + 2] * 2 + 1]) / 3; if (cx > w / 2 + spacing && cy < h / 2 - spacing) inEmpty++; }
    assert.equal(inEmpty, 0, 'no triangles deep inside the transparent area');
    assert.deepEqual(M.meshIssues({ mesh: m, bindings: [] }).filter(i => i.level === 'error'), []);
  }
});

test('the whole raccoon meshes without gaps', async () => {
  const { model, textures } = await sample();
  for (const l of model.layers) {
    const t = textures.get(l.id);
    assert.equal(M.uncoveredPixels(l.mesh, l.w, l.h, t.rgba), 0, l.name);
  }
});

test('topology edits keep UVs and keyform offsets consistent', () => {
  const w = 120, h = 90, l = layerOf(w, h, blob(w, h), 24);
  l.bindings.push({ parameterId: 'a', keys: [{ value: 0, pose: C.neutral() }, { value: 1, pose: { ...C.neutral(), vertices: Object.fromEntries(Array.from({ length: l.mesh.vertices.length / 2 }, (_, i) => [i, [5, 0]])) } }] });
  const n0 = l.mesh.vertices.length / 2;
  const i = M.splitTriangle(l, 30, 60);
  assert.equal(l.mesh.vertices.length / 2, n0 + 1);
  assert.ok(Math.abs(l.mesh.uvs[i * 2] - 30 / w) < 1e-9 && Math.abs(l.mesh.uvs[i * 2 + 1] - 60 / h) < 1e-9, 'UV follows the texture position');
  assert.deepEqual(l.bindings[0].keys[1].pose.vertices[i].map(v => Math.round(v * 1e6) / 1e6), [5, 0], 'new vertex interpolates keyform offsets');
  const added = M.subdivide(l, [i]);
  assert.ok(added.length >= 3);
  M.removeVertex(l, i);
  assert.equal(l.mesh.vertices.length / 2, n0 + added.length);
  for (const [k] of Object.entries(l.bindings[0].keys[1].pose.vertices)) assert.ok(+k < l.mesh.vertices.length / 2, 'key indices remapped');
  assert.deepEqual(M.meshIssues(l).filter(x => x.level === 'error'), []);
  // Sliding a rest vertex keeps the artwork in place (UV = position / size).
  M.moveRestVertex(l, 0, 3, 4);
  assert.deepEqual([l.mesh.uvs[0], l.mesh.uvs[1]], [3 / w, 4 / h]);
});

test('mesh validation flags inverted keyforms and degenerate triangles', () => {
  const l = { mesh: { vertices: [0, 0, 10, 0, 0, 10, 10, 10], uvs: [0, 0, 1, 0, 0, 1, 1, 1], indices: [0, 1, 2, 1, 3, 2] }, bindings: [{ parameterId: 'a', keys: [{ value: 0, pose: C.neutral() }, { value: 1, pose: { ...C.neutral(), vertices: { 3: [-20, -20] } } }] }] };
  assert.ok(M.meshIssues(l).some(i => /invert|fold/i.test(i.text)));
  l.bindings = []; l.mesh.vertices = [0, 0, 10, 0, 20, 0, 10, 10]; l.mesh.indices = [0, 1, 2, 0, 1, 3];
  assert.ok(M.meshIssues(l).some(i => /degenerate/i.test(i.text)));
});

test('brush weights fall off smoothly and skip pinned vertices', () => {
  const pts = [0, 0, 5, 0, 10, 0, 20, 0], w = M.brushWeights(pts, 0, 0, 12, [1]);
  assert.equal(w.get(0), 1); assert.ok(!w.has(1), 'pinned'); assert.ok(w.get(2) > 0 && w.get(2) < 1); assert.ok(!w.has(3));
});
