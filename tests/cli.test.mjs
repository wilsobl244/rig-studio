import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, cp, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { RigOps as O, RigCore as C } from '../src/engine.mjs';
import { readProject, writeProject } from '../src/project.mjs';
import { ROOT, SAMPLE, sample } from './helpers/sample.mjs';
import { writePSD, ellipse } from './helpers/psd-writer.mjs';

const CLI = path.join(ROOT, 'src', 'cli.mjs');
const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
async function scratch() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rigstudio-test-'));
  await cp(SAMPLE, dir, { recursive: true, filter: s => !/model\.v0\.3-original/.test(s) });
  return dir;
}

test('batch operations are atomic and report the failing step', async () => {
  const { model } = await sample();
  const before = JSON.stringify(model);
  assert.throws(() => O.apply(model, [
    { op: 'addParameter', id: 'wave', name: 'Wave', min: 0, max: 1, defaultValue: 0 },
    { op: 'setKey', object: 'no-such-object', parameter: 'wave', value: 1, pose: { ty: 3 } },
  ]), e => e instanceof O.OpError && /#?2|operation 2|step 2/i.test(e.message) && /no-such-object/.test(e.message));
  assert.equal(JSON.stringify(model), before, 'input untouched');
  const { model: m } = O.apply(model, [
    { op: 'addParameter', id: 'wave', name: 'Wave', min: 0, max: 1, defaultValue: 0 },
    { op: 'addDeformer', id: 'arm-wave', name: 'Arm wave', type: 'rotation', parentId: 'root', pivot: { x: 600, y: 700 } },
    { op: 'setKey', object: 'arm-wave', parameter: 'wave', value: 1, pose: { rotation: 25 } },
    { op: 'setInterpolation', object: 'arm-wave', parameter: 'wave', interpolation: 'smooth' },
  ]);
  const d = m.deformers.find(d => d.id === 'arm-wave');
  assert.equal(C.sampleBinding(d.bindings[0], { wave: 1 }).rotation, 25);
  assert.throws(() => O.apply(m, [{ op: 'reparent', object: 'root', parentId: 'arm-wave' }]));
});

test('project save keeps backups and reloads identically', async () => {
  const dir = await scratch();
  try {
    const p = await readProject(dir);
    p.model.layers[0].name = 'Renamed';
    await writeProject(p.file, p.model);
    await writeProject(p.file, p.model);
    const again = await readProject(dir);
    assert.equal(again.model.layers[0].name, 'Renamed');
    assert.deepEqual(again.model, p.model);
    assert.ok((await readdir(dir)).includes('model.json.bak'));
    assert.ok((await readdir(path.join(dir, 'backups'))).length >= 1);
    // Corruption is detected with an actionable message.
    await writeFile(p.file, '{"format":"rigstudio-project", broken');
    await assert.rejects(readProject(dir), e => e.code === 'CORRUPT' && /bak/.test(e.message));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('CLI exit codes, dry runs and --write', async () => {
  const dir = await scratch();
  try {
    assert.equal(run('nonsense').status, 1);
    assert.equal(run('info', path.join(dir, 'missing')).status, 3);
    const v = run('validate', dir, '--json'); assert.equal(v.status, 0, v.stderr); assert.deepEqual(JSON.parse(v.stdout).errors, []);
    const original = await readFile(path.join(dir, 'model.json'), 'utf8');
    const dry = run('op', dir, 'setKey', JSON.stringify({ object: 'group-head', parameter: 'headZ', value: 30, pose: { rotation: 5 } }));
    assert.equal(dry.status, 0, dry.stderr);
    assert.equal(await readFile(path.join(dir, 'model.json'), 'utf8'), original, 'dry run changes nothing');
    assert.equal(run('op', dir, 'setKey', JSON.stringify({ object: 'ghost', parameter: 'headZ', value: 30 }), '--write').status, 4);
    const ops = path.join(dir, 'ops.json');
    await writeFile(ops, JSON.stringify([{ op: 'addParameter', id: 'wave', name: 'Wave', min: 0, max: 1, defaultValue: 0 }, { op: 'setKey', object: 'group-head', parameter: 'wave', value: 1, pose: { ty: -4 } }]));
    const w = run('edit', dir, ops, '--write'); assert.equal(w.status, 0, w.stderr);
    const p = await readProject(dir);
    assert.ok(p.model.parameters.some(q => q.id === 'wave'));
    assert.ok((await readdir(dir)).includes('model.json.bak'));
    const r = run('render', dir, '--out', path.join(dir, 'pose.png'), '--set', 'headX=30,blinkL=1', '--scale', '0.1'); assert.equal(r.status, 0, r.stderr);
    assert.equal(run('autorig', dir, '--mode', 'fill', '--write').status, 0);
    assert.equal(run('autorig', dir, '--mode', 'replace-all', '--write').status, 1, 'replace-all over manual edits needs --yes');
    assert.equal(run('autorig', dir, '--mode', 'replace-all', '--write', '--yes').status, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('CLI imports a PSD into a working rig', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rigstudio-psd-'));
  try {
    const psd = path.join(dir, 'char.psd');
    await writeFile(psd, writePSD({ width: 200, height: 260, layers: [
      { name: 'Eye_ViewRight_UpperLash', x: 112, y: 92, w: 30, h: 8, color: [20, 20, 20, 255] },
      { name: 'Eye_ViewRight_Iris', x: 120, y: 98, w: 14, h: 14, rgba: ellipse(14, 14, [60, 90, 200]) },
      { name: 'Eye_ViewRight_White', x: 112, y: 96, w: 30, h: 18, rgba: ellipse(30, 18, [255, 255, 255]) },
      { name: 'Eye_ViewLeft_UpperLash', x: 58, y: 92, w: 30, h: 8, color: [20, 20, 20, 255] },
      { name: 'Eye_ViewLeft_Iris', x: 66, y: 98, w: 14, h: 14, rgba: ellipse(14, 14, [60, 90, 200]) },
      { name: 'Eye_ViewLeft_White', x: 58, y: 96, w: 30, h: 18, rgba: ellipse(30, 18, [255, 255, 255]) },
      { name: 'Mouth_Interior', x: 88, y: 150, w: 24, h: 12, rgba: ellipse(24, 12, [120, 30, 40]) },
      { name: 'Face_Base', x: 40, y: 40, w: 120, h: 150, rgba: ellipse(120, 150, [250, 220, 200]) },
      { name: 'Body', x: 60, y: 180, w: 80, h: 80, color: [90, 90, 120, 255] },
    ] }));
    const out = path.join(dir, 'proj');
    const r = run('import', psd, '--out', out, '--json'); assert.equal(r.status, 0, r.stderr + r.stdout);
    const p = await readProject(out);
    assert.equal(p.missingTextures.length, 0);
    for (const id of ['blinkL', 'blinkR', 'headX', 'gazeX', 'mouth']) assert.ok([...p.model.layers, ...p.model.deformers].some(o => o.bindings.some(b => C.bindingParams(b).includes(id))), id);
    assert.equal(run('import', psd, '--out', out).status !== 0, true, 'refuses to overwrite an existing project');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('moveVertex accepts absolute positions and relative offsets', async () => {
  const { model } = await sample();
  const face = model.layers.find(l => /^Face_Base/.test(l.name)), rx = face.mesh.vertices[24], ry = face.mesh.vertices[25];
  const { model: m } = O.apply(model, [
    { op: 'moveVertex', object: 'Face_Base', index: 12, parameter: 'mouth', value: 1, offset: [0, 4] },
    { op: 'moveVertex', object: 'Face_Base', index: 12, parameter: 'mouth', value: 1, offset: [1, 0] },
    { op: 'moveVertex', object: 'Face_Base', index: 12, offset: [2, 3] },
  ]);
  const f = m.layers.find(l => l.id === face.id);
  assert.deepEqual(C.findBinding(f, 'mouth').keys.find(k => k.value === 1).pose.vertices[12], [1, 4]);
  assert.deepEqual([f.mesh.vertices[24], f.mesh.vertices[25]], [rx + 2, ry + 3]);
  assert.throws(() => O.apply(model, [{ op: 'moveVertex', object: 'Face_Base', index: 12, offset: [1] }]), /offset/);
});
