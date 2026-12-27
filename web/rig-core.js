// Rig Studio core engine: project schema, migration, parameters, keyforms,
// hierarchical rotation/warp deformers and evaluation.
// Shared by the Electron GUI (as a classic script) and the Node CLI (via src/engine.mjs).
// Mesh tools live in rig-mesh.js and automatic rigging in rig-auto.js.
(() => {
'use strict';

const PROJECT_VERSION = 3;
const FIELDS = ['tx', 'ty', 'rotation', 'sx', 'sy', 'opacity'];
const clone = x => JSON.parse(JSON.stringify(x));
const identity = () => ({ tx: 0, ty: 0, rotation: 0, sx: 1, sy: 1, opacity: 1 });
const neutral = () => ({ tx: 0, ty: 0, rotation: 0, sx: 0, sy: 0, opacity: 0, vertices: {} });
const EPS = 1e-7;

// ---------------------------------------------------------------------------
// Standard parameter catalogue. Existing projects keep their own definitions;
// migration only appends parameters that are missing.
// ---------------------------------------------------------------------------
const STANDARD_PARAMETERS = [
  ['headX', 'Head angle X', -30, 30, 0, 'Head'],
  ['headY', 'Head angle Y', -30, 30, 0, 'Head'],
  ['headZ', 'Head angle Z (tilt)', -30, 30, 0, 'Head'],
  ['gazeX', 'Eye ball X', -1, 1, 0, 'Eyes'],
  ['gazeY', 'Eye ball Y', -1, 1, 0, 'Eyes'],
  ['blinkL', 'Blink L (character left · screen right)', 0, 1, 0, 'Eyes'],
  ['blinkR', 'Blink R (character right · screen left)', 0, 1, 0, 'Eyes'],
  ['browLY', 'Brow L height', -1, 1, 0, 'Brows'],
  ['browRY', 'Brow R height', -1, 1, 0, 'Brows'],
  ['browLAngle', 'Brow L angle', -1, 1, 0, 'Brows'],
  ['browRAngle', 'Brow R angle', -1, 1, 0, 'Brows'],
  ['browLForm', 'Brow L form (worried ↔ angry)', -1, 1, 0, 'Brows'],
  ['browRForm', 'Brow R form (worried ↔ angry)', -1, 1, 0, 'Brows'],
  ['mouth', 'Mouth open', 0, 1, 0, 'Mouth'],
  ['mouthForm', 'Mouth form (frown ↔ smile)', -1, 1, 0, 'Mouth'],
  ['mouthWidth', 'Mouth width', -1, 1, 0, 'Mouth'],
  ['vowelA', 'Vowel A', 0, 1, 0, 'Mouth'],
  ['vowelI', 'Vowel I', 0, 1, 0, 'Mouth'],
  ['vowelU', 'Vowel U', 0, 1, 0, 'Mouth'],
  ['vowelE', 'Vowel E', 0, 1, 0, 'Mouth'],
  ['vowelO', 'Vowel O', 0, 1, 0, 'Mouth'],
  ['mouthCornerL', 'Mouth corner L (character left · screen right)', -1, 1, 0, 'Mouth'],
  ['mouthCornerR', 'Mouth corner R (character right · screen left)', -1, 1, 0, 'Mouth'],
  ['tongueOut', 'Tongue out', 0, 1, 0, 'Mouth'],
  ['tongueX', 'Tongue left/right', -1, 1, 0, 'Mouth'],
  ['tongueY', 'Tongue up/down', -1, 1, 0, 'Mouth'],
  ['pupilSize', 'Pupil size', -1, 1, 0, 'Eyes'],
  ['hairSway', 'Hair sway (all hair, older rigs)', -1, 1, 0, 'Hair'],
  ['hairFrontSway', 'Hair front sway (bangs)', -1, 1, 0, 'Hair'],
  ['hairSideSway', 'Hair side sway', -1, 1, 0, 'Hair'],
  ['hairBackSway', 'Hair back sway', -1, 1, 0, 'Hair'],
  ['ahogeSway', 'Ahoge / top hair sway', -1, 1, 0, 'Hair'],
  ['earL', 'Ear L twitch', -1, 1, 0, 'Head'],
  ['earR', 'Ear R twitch', -1, 1, 0, 'Head'],
  ['armL', 'Arm L swing', -1, 1, 0, 'Body'],
  ['armR', 'Arm R swing', -1, 1, 0, 'Body'],
  ['tail', 'Tail swish', -1, 1, 0, 'Body'],
  ['breath', 'Breathing', 0, 1, 0, 'Body'],
];
const parameterDefaults = () => STANDARD_PARAMETERS.map(([id, name, min, max, defaultValue, group]) => ({ id, name, min, max, defaultValue, group }));

function bounds(ls) {
  if (!ls.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...ls.map(l => l.x)), y = Math.min(...ls.map(l => l.y));
  return { x, y, w: Math.max(...ls.map(l => l.x + l.w)) - x, h: Math.max(...ls.map(l => l.y + l.h)) - y };
}

// ---------------------------------------------------------------------------
// Bindings. Two shapes are stored:
//   1D: { parameterId, keys:[{value, pose}] }
//   2D: { parameterIds:[a,b], keys:[{values:[va,vb], pose}] }
// A pose holds deltas from the rest form (transform fields + per-point offsets;
// points are mesh vertices for layers and lattice points for warp deformers).
// Optional: interpolation 'linear' | 'smooth' | 'step'; generated: true when
// produced by the auto rigger (cleared as soon as the user edits it).
// ---------------------------------------------------------------------------
const bindingParams = b => b.parameterIds || [b.parameterId];
const keyValues = (b, k) => b.parameterIds ? k.values : [k.value];
const isEmptyPose = p => !p || (FIELDS.every(f => !p[f]) && !Object.values(p.vertices || {}).some(v => Math.abs(v[0]) > EPS || Math.abs(v[1]) > EPS));
const bindingIsEmpty = b => !b.keys?.length || b.keys.every(k => isEmptyPose(k.pose));
const ease = (t, mode) => mode === 'smooth' ? t * t * (3 - 2 * t) : mode === 'step' ? (t < 1 ? 0 : 1) : t;

function addPose(out, p, w = 1) {
  if (!p || !w) return out;
  for (const f of FIELDS) out[f] += (p[f] || 0) * w;
  for (const k in p.vertices) {
    if(!Object.hasOwn(p.vertices,k))continue;
    const d=p.vertices[k];
    const a = out.vertices[k] || (out.vertices[k] = [0, 0]);
    a[0] += d[0] * w; a[1] += d[1] * w;
  }
  return out;
}
function segment(list, v) {
  if (list.length === 1 || v <= list[0]) return [0, 0, 0];
  if (v >= list[list.length - 1]) return [list.length - 1, list.length - 1, 0];
  let i = 1; while (list[i] < v) i++;
  return [i - 1, i, (v - list[i - 1]) / (list[i] - list[i - 1])];
}
function sample1D(b, value) {
  const keys = b.keys || [];
  if (!keys.length || !Number.isFinite(value)) return neutral();
  const [i, j, t] = segment(keys.map(k => k.value), value), s = ease(t, b.interpolation);
  const o = neutral(); addPose(o, keys[i].pose, 1 - s); if (j !== i) addPose(o, keys[j].pose, s);
  return o;
}
function axisValues(b, axis) { return [...new Set(b.keys.map(k => k.values[axis]))].sort((a, c) => a - c); }
function findKey2D(b, x, y) { return b.keys.find(k => Math.abs(k.values[0] - x) < EPS && Math.abs(k.values[1] - y) < EPS); }
// Missing grid cells fall back to additive edge keys, so a partially keyed 2D
// binding behaves like two independent parameters until corner keys are added.
function gridPose(b, x, y, xs, ys) {
  const k = findKey2D(b, x, y); if (k) return k.pose;
  const near0 = list => list.reduce((a, c) => Math.abs(c) < Math.abs(a) ? c : a, list[0]);
  const x0 = near0(xs), y0 = near0(ys);
  const o = neutral(), ax = findKey2D(b, x, y0), ay = findKey2D(b, x0, y), c = findKey2D(b, x0, y0);
  if (ax) addPose(o, ax.pose); if (ay) addPose(o, ay.pose); if (c && ax && ay) addPose(o, c.pose, -1);
  return o;
}
function sample2D(b, vx, vy) {
  if (!b.keys?.length || !Number.isFinite(vx) || !Number.isFinite(vy)) return neutral();
  const xs = axisValues(b, 0), ys = axisValues(b, 1);
  const [i0, i1, tx] = segment(xs, vx), [j0, j1, ty] = segment(ys, vy), sx = ease(tx, b.interpolation), sy = ease(ty, b.interpolation);
  const o = neutral();
  addPose(o, gridPose(b, xs[i0], ys[j0], xs, ys), (1 - sx) * (1 - sy));
  if (i1 !== i0) addPose(o, gridPose(b, xs[i1], ys[j0], xs, ys), sx * (1 - sy));
  if (j1 !== j0) addPose(o, gridPose(b, xs[i0], ys[j1], xs, ys), (1 - sx) * sy);
  if (i1 !== i0 && j1 !== j0) addPose(o, gridPose(b, xs[i1], ys[j1], xs, ys), sx * sy);
  return o;
}
// values: a number (1D only, legacy) or a {parameterId: value} map.
function sampleBinding(b, values) {
  if (!b) return neutral();
  if (typeof values === 'number') return sample1D(b, values);
  if (b.parameterIds) return sample2D(b, values[b.parameterIds[0]], values[b.parameterIds[1]]);
  return sample1D(b, values[b.parameterId]);
}
function pose(obj, values, skip) {
  const p = { ...identity(), ...obj.transform, vertices: {} };
  for (const b of obj.bindings || []) if(!skip?.(b)) addPose(p, sampleBinding(b, values));
  return p;
}

function findBinding(obj, paramIds) {
  const ids = Array.isArray(paramIds) ? paramIds : [paramIds];
  return (obj.bindings || []).find(b => {
    const p = bindingParams(b); return p.length === ids.length && p.every((id, i) => id === ids[i]);
  });
}
function addKey(obj, param, value) {
  if (!Number.isFinite(value) || value < param.min - EPS || value > param.max + EPS) throw Error('Key outside parameter range');
  let b = findBinding(obj, param.id);
  if (!b) { b = { parameterId: param.id, keys: [{ value: param.defaultValue, pose: neutral() }] }; obj.bindings.push(b); }
  let k = b.keys.find(k => Math.abs(k.value - value) < 1e-8);
  if (!k) { k = { value, pose: clone(sample1D(b, value)) }; b.keys.push(k); b.keys.sort((a, c) => a.value - c.value); }
  b.generated = false;
  return k;
}
function addKey2D(obj, params, values) {
  if (params[0].id === params[1].id) throw Error('A 2D binding needs two different parameters');
  params.forEach((p, i) => { if (!Number.isFinite(values[i]) || values[i] < p.min - EPS || values[i] > p.max + EPS) throw Error('Key outside parameter range: ' + p.id); });
  const ids = params.map(p => p.id);
  let b = findBinding(obj, ids);
  if (!b) { b = { parameterIds: ids, keys: [{ values: params.map(p => p.defaultValue), pose: neutral() }] }; obj.bindings.push(b); }
  let k = findKey2D(b, values[0], values[1]);
  if (!k) { k = { values: [...values], pose: clone(sample2D(b, values[0], values[1])) }; b.keys.push(k); sortKeys(b); }
  b.generated = false;
  return k;
}
function sortKeys(b) {
  if (b.parameterIds) b.keys.sort((a, c) => a.values[1] - c.values[1] || a.values[0] - c.values[0]);
  else b.keys.sort((a, c) => a.value - c.value);
}
function keyAt(b, values) {
  if (!b) return null;
  if (b.parameterIds) return findKey2D(b, values[b.parameterIds[0]], values[b.parameterIds[1]]) || null;
  return b.keys.find(k => Math.abs(k.value - values[b.parameterId]) < 1e-7) || null;
}
function isNeutralKey(model, b, k) {
  const ids = bindingParams(b), v = keyValues(b, k);
  return ids.every((id, i) => Math.abs((model.parameters.find(p => p.id === id)?.defaultValue ?? NaN) - v[i]) < EPS);
}
// Promote a 1D binding to a 2D binding with a second parameter, preserving its keys.
function linkBinding(obj, b, param2) {
  if (b.parameterIds) throw Error('Binding is already two-dimensional');
  if (b.parameterId === param2.id) throw Error('Choose a different parameter');
  if (findBinding(obj, [b.parameterId, param2.id])) throw Error('That 2D binding already exists');
  b.parameterIds = [b.parameterId, param2.id];
  delete b.parameterId;
  b.keys = b.keys.map(k => ({ values: [k.value, param2.defaultValue], pose: k.pose }));
  sortKeys(b);
  return b;
}

// ---------------------------------------------------------------------------
// Affine helpers. Matrices are [a,b,c,d,e,f]: x' = a*x + c*y + e, y' = b*x + d*y + f.
// ---------------------------------------------------------------------------
const I = () => [1, 0, 0, 1, 0, 0];
function mul(a, b) { return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]; }
function matrix(p, pivot) {
  const r = p.rotation * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), a = c * p.sx, b = s * p.sx, d = c * p.sy, e = -s * p.sy;
  return [a, b, e, d, p.tx + pivot.x - a * pivot.x - e * pivot.y, p.ty + pivot.y - b * pivot.x - d * pivot.y];
}
function point(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
function inverse(m) {
  const det = m[0] * m[3] - m[1] * m[2]; if (Math.abs(det) < 1e-12) return null;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}
// Fit an affine matrix to a mapping around a point (used for gizmos and drags).
function affineAt(map, x, y, h = 1) {
  const o = map(x, y), ax = map(x + h, y), ay = map(x, y + h);
  const a = (ax[0] - o[0]) / h, b = (ax[1] - o[1]) / h, c = (ay[0] - o[0]) / h, d = (ay[1] - o[1]) / h;
  return [a, b, c, d, o[0] - a * x - c * y, o[1] - b * x - d * y];
}
// Numerically invert a smooth mapping (Newton iterations with a local Jacobian).
function invertMap(map, tx, ty, guess) {
  let [x, y] = guess || [tx, ty];
  for (let it = 0; it < 30; it++) {
    const p = map(x, y), ex = tx - p[0], ey = ty - p[1];
    if (Math.hypot(ex, ey) < 1e-4) break;
    const inv = inverse(affineAt(map, x, y, 0.5)); if (!inv) break;
    x += inv[0] * ex + inv[2] * ey; y += inv[1] * ex + inv[3] * ey;
  }
  return [x, y];
}
function decompose(m) {
  const sx = Math.hypot(m[0], m[1]), rotation = Math.atan2(m[1], m[0]) * 180 / Math.PI, det = m[0] * m[3] - m[1] * m[2];
  return { tx: m[4], ty: m[5], rotation, sx, sy: sx ? det / sx : 0 };
}

// ---------------------------------------------------------------------------
// Warp deformers: a regular lattice over grid = {x,y,w,h,cols,rows}. Lattice
// points are offset by keyforms (pose.vertices) and the whole lattice is also
// moved by the pose transform about the pivot. Children are mapped bilinearly.
// ---------------------------------------------------------------------------
function latticeRest(grid) {
  const pts = [];
  for (let j = 0; j <= grid.rows; j++) for (let i = 0; i <= grid.cols; i++) pts.push(grid.x + grid.w * i / grid.cols, grid.y + grid.h * j / grid.rows);
  return pts;
}
function warpPoint(grid, pts, x, y) {
  const u = (x - grid.x) / grid.w * grid.cols, v = (y - grid.y) / grid.h * grid.rows;
  const i = Math.max(0, Math.min(grid.cols - 1, Math.floor(u))), j = Math.max(0, Math.min(grid.rows - 1, Math.floor(v)));
  const s = u - i, t = v - j, c = grid.cols + 1;
  const p00 = (j * c + i) * 2, p10 = p00 + 2, p01 = p00 + c * 2, p11 = p01 + 2;
  const w00 = (1 - s) * (1 - t), w10 = s * (1 - t), w01 = (1 - s) * t, w11 = s * t;
  return [pts[p00] * w00 + pts[p10] * w10 + pts[p01] * w01 + pts[p11] * w11, pts[p00 + 1] * w00 + pts[p10 + 1] * w10 + pts[p01 + 1] * w01 + pts[p11 + 1] * w11];
}
function makeWarpGrid(rect, cols = 5, rows = 5) {
  return { x: rect.x, y: rect.y, w: Math.max(1, rect.w), h: Math.max(1, rect.h), cols: Math.max(1, Math.min(20, cols | 0)), rows: Math.max(1, Math.min(20, rows | 0)) };
}
// Resample keyed lattice offsets when the lattice resolution or rectangle changes.
function resizeWarp(def, cols, rows, rect = def.grid) {
  const old = def.grid, grid = makeWarpGrid(rect, cols, rows), restNew = latticeRest(grid), restOld = latticeRest(old);
  for (const b of def.bindings || []) for (const k of b.keys) {
    const vs = k.pose.vertices || {}, moved = restOld.map((v, i) => v + ((vs[i >> 1] || [0, 0])[i & 1])), out = {};
    for (let i = 0; i < restNew.length / 2; i++) {
      const x = restNew[i * 2], y = restNew[i * 2 + 1], a = warpPoint(old, moved, x, y), base = warpPoint(old, restOld, x, y);
      const d = [a[0] - base[0], a[1] - base[1]];
      if (Math.abs(d[0]) > EPS || Math.abs(d[1]) > EPS) out[i] = d;
    }
    k.pose.vertices = out;
  }
  def.grid = grid;
}

// ---------------------------------------------------------------------------
// Evaluation. Each object gets map(x,y): its rest (document) space -> world,
// composed through the parent chain. Layers also get world vertex positions.
// ---------------------------------------------------------------------------
function parameterValues(model, values = {}) {
  return Object.fromEntries(model.parameters.map(p => [p.id, Number.isFinite(values[p.id]) ? Math.min(p.max, Math.max(p.min, values[p.id])) : p.defaultValue]));
}
function evaluate(model, values = {}) {
  const v = parameterValues(model, values);
  const cache = new Map(), byId = new Map(model.deformers.map(d => [d.id, d]));
  const anatomy=globalThis.Anatomy?.projection(model,v,byId);
  const rootUp = { map: (x, y) => [x, y], opacity: 1, matrix: I(), affine: true };
  function get(obj, stack) {
    if (cache.has(obj.id)) return cache.get(obj.id);
    if (stack.has(obj.id)) throw Error('Deformer cycle at ' + obj.id);
    stack.add(obj.id);
    const parent = obj.parentId ? byId.get(obj.parentId) : null;
    const up = parent ? get(parent, stack) : rootUp;
    stack.delete(obj.id);
    const part=anatomy?.prepare(obj);const p=pose(obj,v,part?anatomy.skip:null), M = matrix(p, obj.pivot || { x: 0, y: 0 });
    const result = { pose: p, opacity: up.opacity * Math.max(0, Math.min(1, p.opacity)), parentMap: up.map, parentMatrix: up.matrix, parentAffine: up.affine, vertices: p.vertices, localMatrix: M };
    const upMap = up.map;
    if (obj.type === 'warp' && obj.grid) {
      const rest = latticeRest(obj.grid), pts = new Float64Array(rest.length);
      for (let i = 0; i < rest.length / 2; i++) {
        const d = p.vertices[i] || [0, 0], q = point(M, rest[i * 2] + d[0], rest[i * 2 + 1] + d[1]);
        pts[i * 2] = q[0]; pts[i * 2 + 1] = q[1];
      }
      result.lattice = pts;
      const grid = obj.grid;
      result.map = (x, y) => { const q = warpPoint(grid, pts, x, y); return upMap(q[0], q[1]); };
      result.affine = false;
    } else if (up.affine) {
      const W = mul(up.matrix, M);
      result.map = (x, y) => point(W, x, y);
      result.affine = true;
    } else {
      result.map = (x, y) => { const q = point(M, x, y); return upMap(q[0], q[1]); };
      result.affine = false;
    }
    if(obj.mesh&&!model.settings?.anatomy?.legacy)globalThis.Anatomy?.constrain(obj,p,v);
    if(part)anatomy.wrap(obj,part,result,up,result.lattice&&Object.keys(p.vertices).length?(x,y)=>warpPoint(obj.grid,result.lattice,x,y):(x,y)=>point(M,x,y));
    result.matrix = result.affine ? mul(up.matrix, M) : affineAt(result.map, obj.pivot?.x || 0, obj.pivot?.y || 0);
    if (obj.mesh) {
      const mv = obj.mesh.vertices, n = mv.length / 2, out = new Float32Array(n * 2), local = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const d = p.vertices[i], lx = mv[i * 2] + (d ? d[0] : 0), ly = mv[i * 2 + 1] + (d ? d[1] : 0);
        local[i * 2] = lx; local[i * 2 + 1] = ly;
        const q = result.map(obj.x + lx, obj.y + ly);
        const weights=obj.mesh.weights?.[i]
        if(weights){
          const localPoint=point(M,obj.x+lx,obj.y+ly)
          let sx=0,sy=0,total=0
          for(const [id,w] of Object.entries(weights)){
            if(!byId.has(id)||!Number.isFinite(w)||w<=0)continue
            const [x,y]=get(byId.get(id),stack).map(...localPoint)
            sx+=w*x;sy+=w*y;total+=w
          }
          const rest=Math.max(0,1-total),denom=Math.max(1,total)
          q[0]=(rest*q[0]+sx)/denom;q[1]=(rest*q[1]+sy)/denom
        }
        out[i * 2] = q[0]; out[i * 2 + 1] = q[1];
      }
      result.positions = out; result.local = local;
    }
    cache.set(obj.id, result);
    return result;
  }
  for (const d of model.deformers) get(d, new Set());
  for (const l of model.layers) get(l, new Set());
  const art=model.settings?.anatomy?.profile;
  if(art?.front && cache.has(art.front)&&!model.settings.anatomy.legacy){
    const side=v.headX<0?art.left:art.right;
    const u=Math.min(1,Math.max(0,(Math.abs(v.headX||0)-18)/((model.settings.anatomy.limit||30)-18)));
    const fade=side&&side!==art.front&&cache.has(side)?u*u*(3-2*u):0;
    cache.get(art.front).opacity*=1-fade;
    for(const id of new Set([art.left,art.right]))if(id&&id!==art.front&&cache.has(id)){
      const e=cache.get(id);e.opacity*=id===side?fade:0;e.profileVisible=e.opacity>0;
    }
  }
  return cache;
}
function vertexPosition(layer, i, e) {
  const v = layer.mesh.vertices, d = e?.vertices?.[i] || [0, 0];
  return [v[i * 2] + d[0], v[i * 2 + 1] + d[1]];
}
function worldVertex(e, i) { return [e.positions[i * 2], e.positions[i * 2 + 1]]; }

// ---------------------------------------------------------------------------
// Hierarchy
// ---------------------------------------------------------------------------
function descendantsOf(model, id) {
  const out = new Set([id]); let grew = true;
  while (grew) { grew = false; for (const d of model.deformers) if (!out.has(d.id) && out.has(d.parentId)) { out.add(d.id); grew = true; } }
  return out;
}
const round6 = x => Math.round(x * 1e6) / 1e6;
// Reparent. With keepPlacement the rest transform is compensated so the object
// does not jump on screen (exact for affine chains, a local fit under warps).
function reparent(model, obj, parentId, keepPlacement = false) {
  if (obj.id === 'root') throw Error('Root cannot be reparented.');
  if (!model.deformers.some(d => d.id === parentId)) throw Error('Unknown parent: ' + parentId);
  if (obj.id === parentId || (!obj.mesh && descendantsOf(model, obj.id).has(parentId))) throw Error('Cannot make a circular hierarchy');
  if (keepPlacement) {
    const before = evaluate(model), oldUp = before.get(obj.id).parentMap, newUp = before.get(parentId).map;
    const px = obj.pivot.x, py = obj.pivot.y, B = inverse(affineAt(newUp, px, py, 5));
    if (B) {
      const M = mul(B, mul(affineAt(oldUp, px, py, 5), matrix({ ...identity(), ...obj.transform }, obj.pivot)));
      const d = decompose(M), lin = matrix({ tx: 0, ty: 0, rotation: d.rotation, sx: d.sx, sy: d.sy }, obj.pivot);
      obj.transform = { ...obj.transform, rotation: round6(d.rotation), sx: round6(d.sx), sy: round6(d.sy), tx: round6(M[4] - lin[4]), ty: round6(M[5] - lin[5]) };
    }
  }
  obj.parentId = parentId;
}
// Change a pivot without moving the object at rest.
function movePivot(obj, axis, value) {
  const m = matrix({ ...identity(), ...obj.transform }, obj.pivot); obj.pivot[axis] = value;
  const n = matrix({ ...identity(), ...obj.transform }, obj.pivot); obj.transform.tx += m[4] - n[4]; obj.transform.ty += m[5] - n[5];
}

// ---------------------------------------------------------------------------
// Migration: v1 -> v2 -> v3. Never removes or rewrites user keyforms.
// ---------------------------------------------------------------------------
const GROUP_NAMES = { head: 'Head', upperBody: 'Upper body', hips: 'Hips', legs: 'Legs', tail: 'Tail', body: 'Other' };
function upgrade(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw Error('Project file is not a Rig Studio project (expected a JSON object)');
  if (m.format !== undefined && m.format !== 'rigstudio-project') throw Error('Not a Rig Studio project (format "' + m.format + '")');
  if (!Number.isInteger(m.version)) throw Error('Project version is missing');
  if (m.version < 1) throw Error('Unsupported project version ' + m.version);
  if (m.version > PROJECT_VERSION) throw Error('Project version ' + m.version + ' was written by a newer Rig Studio');
  if (!Array.isArray(m.layers)) throw Error('Project has no layer list');
  const notes = [], from = m.version;
  m.format = 'rigstudio-project';
  if (m.version === 1) { m.version = 2; notes.push('Upgraded version 1 project to version 2'); }
  if (!Array.isArray(m.parameters)) { m.parameters = []; notes.push('Added missing parameter list'); }
  if (!Array.isArray(m.deformers)) { m.deformers = []; notes.push('Added missing deformer list'); }
  const have = new Set(m.parameters.map(p => p.id));
  for (const p of parameterDefaults()) if (!have.has(p.id)) { m.parameters.push(p); notes.push('Added parameter ' + p.id); }
  for (const p of m.parameters) {
    if (!p.name) p.name = p.id;
    if (!Number.isFinite(p.defaultValue)) p.defaultValue = Math.min(p.max, Math.max(p.min, 0));
    if (!p.group) p.group = STANDARD_PARAMETERS.find(s => s[0] === p.id)?.[5] || 'Custom';
  }
  if (!m.deformers.some(d => d.id === 'root')) {
    m.deformers.unshift({ id: 'root', name: 'Model root', parentId: null, pivot: { x: m.width / 2, y: m.height / 2 }, transform: identity(), bindings: [] });
    notes.push('Added model root');
  }
  for (const group of [...new Set(m.layers.map(l => l.group || 'body'))]) {
    const id = 'group-' + group;
    if (m.deformers.some(d => d.id === id)) continue;
    const b = bounds(m.layers.filter(l => (l.group || 'body') === group && !l.hidden && l.opacity > 0));
    m.deformers.push({ id, name: GROUP_NAMES[group] || group, parentId: 'root', pivot: { x: b.x + b.w / 2, y: b.y + b.h * (group === 'head' ? .87 : group === 'tail' ? .15 : .5) }, transform: identity(), bindings: [] });
    notes.push('Added group deformer ' + id);
  }
  const ids = new Set(m.deformers.map(d => d.id));
  for (const d of m.deformers) {
    d.type = d.type === 'warp' && d.grid ? 'warp' : 'rotation';
    d.transform = { ...identity(), ...(d.transform || {}) };
    if (!d.pivot) d.pivot = { x: m.width / 2, y: m.height / 2 };
    if (!Array.isArray(d.bindings)) d.bindings = [];
    if (d.id === 'root') d.parentId = null;
    else if (!ids.has(d.parentId)) { d.parentId = 'root'; notes.push('Reattached orphan deformer ' + d.id); }
  }
  for (const l of m.layers) {
    if (!l.parentId || !ids.has(l.parentId)) { const g = 'group-' + (l.group || 'body'); l.parentId = ids.has(g) ? g : 'root'; }
    if (!l.pivot) l.pivot = { x: l.x + l.w / 2, y: l.y + l.h / 2 };
    l.transform = { ...identity(), ...(l.transform || {}) };
    if (!Array.isArray(l.bindings)) l.bindings = [];
    if (!Array.isArray(l.clip)) l.clip = [];
    if (l.mesh && !Array.isArray(l.mesh.pinned)) l.mesh.pinned = [];
    if (typeof l.locked !== 'boolean') l.locked = false;
  }
  // Mark the simple starter keys produced by Rig Studio 0.3 so the new auto rig may replace them.
  if (from < 3) {
    for (const o of [...m.deformers, ...m.layers]) for (const b of o.bindings) {
      if (b.generated === undefined && isLegacyStarter(o, b)) { b.generated = true; b.legacy = true; notes.push('Marked 0.3 starter keys on ' + o.id + ' / ' + b.parameterId + ' as replaceable'); }
    }
  }
  for (const o of [...m.deformers, ...m.layers]) for (const b of o.bindings) {
    if (!Array.isArray(b.keys)) b.keys = [];
    for (const k of b.keys) { if (!k.pose) k.pose = neutral(); if (!k.pose.vertices) k.pose.vertices = {}; }
  }
  if (Array.isArray(m.warnings)) m.warnings = m.warnings.filter(w => !/^Alpha-aware cell meshes preserve artwork coverage/.test(w));
  if (!m.settings || typeof m.settings !== 'object') m.settings = {};
  if (!m.settings.layerMapping || typeof m.settings.layerMapping !== 'object') m.settings.layerMapping = {};
  if (m.version < PROJECT_VERSION) { m.version = PROJECT_VERSION; notes.push('Upgraded project schema to version ' + PROJECT_VERSION); }
  Object.defineProperty(m, 'migrationNotes', { value: notes, enumerable: false, configurable: true, writable: true });
  return m;
}
function isLegacyStarter(o, b) {
  if (!b.parameterId || !Array.isArray(b.keys)) return false;
  const vals = b.keys.map(k => k.value).join(','), only = (k, allowed) => FIELDS.every(f => allowed.includes(f) || !k.pose?.[f]) && !Object.keys(k.pose?.vertices || {}).length;
  if (o.id === 'group-head' && ['headX', 'headY', 'headZ'].includes(b.parameterId) && vals === '-30,0,30') {
    const [a, , c] = b.keys;
    if (b.parameterId === 'headZ') return only(a, ['rotation']) && only(c, ['rotation']) && a.pose.rotation === -30 && c.pose.rotation === 30;
    if (b.parameterId === 'headX') return only(a, ['tx', 'sx']) && only(c, ['tx', 'sx']) && Math.abs(a.pose.sx + .11) < 1e-9 && Math.abs(a.pose.tx + c.pose.tx) < 1e-6;
    if (b.parameterId === 'headY') return only(a, ['ty', 'sy']) && only(c, ['ty', 'sy']) && Math.abs(a.pose.sy + .08) < 1e-9 && Math.abs(a.pose.ty + c.pose.ty) < 1e-6;
  }
  if (o.id === 'group-upperBody' && b.parameterId === 'breath' && vals === '0,1') return only(b.keys[1], ['sx', 'sy']) && Math.abs(b.keys[1].pose.sx - .012) < 1e-9;
  if (o.mesh && (b.parameterId === 'gazeX' || b.parameterId === 'gazeY') && vals === '-1,0,1') {
    const f = b.parameterId === 'gazeX' ? 'tx' : 'ty', s = b.parameterId === 'gazeX' ? o.w * .12 : o.h * .1;
    return only(b.keys[0], [f]) && only(b.keys[2], [f]) && Math.abs(b.keys[2].pose[f] - s) < 1e-6;
  }
  if (o.mesh && b.parameterId === 'tail' && vals === '-1,0,1') {
    const k = b.keys[2], n = o.mesh.vertices.length / 2;
    for (let i = 0; i < n; i++) { const y = o.mesh.vertices[i * 2 + 1] / o.h, d = k.pose.vertices?.[i]; if (!d || Math.abs(d[0] - o.w * .19 * y * y) > 1e-6) return false; }
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Keyform utilities: reset / mirror / counterpart lookup.
// ---------------------------------------------------------------------------
function resetPose(k) { k.pose = neutral(); }
// Mirror a pose horizontally, either onto the same object or onto its
// left/right counterpart (vertices matched by mirrored rest position).
function mirrorPose(pose, obj, target = obj) {
  const out = clone(pose);
  out.tx = -(pose.tx || 0); out.rotation = -(pose.rotation || 0);
  out.vertices = {};
  if (obj.mesh && target.mesh) {
    const src = obj.mesh.vertices, dst = target.mesh.vertices, n = dst.length / 2;
    const axis = obj === target ? obj.x + obj.w / 2 : (obj.x + obj.w / 2 + target.x + target.w / 2) / 2;
    const tol = (Math.max(obj.w, obj.h) * .1) ** 2;
    for (let i = 0; i < n; i++) {
      const wx = 2 * axis - (target.x + dst[i * 2]), wy = target.y + dst[i * 2 + 1];
      let best = -1, bd = Infinity;
      for (let j = 0; j < src.length / 2; j++) { const d = (obj.x + src[j * 2] - wx) ** 2 + (obj.y + src[j * 2 + 1] - wy) ** 2; if (d < bd) { bd = d; best = j; } }
      const d = pose.vertices?.[best];
      if (d && bd < tol) out.vertices[i] = [-d[0], d[1]];
    }
  } else if (obj.grid && target.grid && target.grid.cols === obj.grid.cols && target.grid.rows === obj.grid.rows) {
    const c = obj.grid.cols + 1;
    for (const [i, d] of Object.entries(pose.vertices || {})) { const x = i % c, y = Math.floor(i / c); out.vertices[y * c + (c - 1 - x)] = [-d[0], d[1]]; }
  }
  return out;
}
function counterpartName(name) {
  const swaps = [['ViewLeft', 'ViewRight'], ['viewleft', 'viewright'], ['Left', 'Right'], ['left', 'right'], ['_L_', '_R_'], ['_L', '_R'], [' L', ' R'], ['-L', '-R']];
  for (const [a, b] of swaps) {
    if (name.includes(a)) return name.replace(a, b);
    if (name.includes(b)) return name.replace(b, a);
  }
  return null;
}
function counterpart(model, obj) {
  const n = counterpartName(obj.name); if (!n) return null;
  return [...model.layers, ...model.deformers].find(o => o.name === n && o !== obj) || null;
}

// ---------------------------------------------------------------------------
// Validation (structure). Mesh quality checks live in RigMesh.validateMeshes.
// ---------------------------------------------------------------------------
function validate(m) {
  const errors = [], warnings = [...(m.warnings || [])];
  if (m.format !== 'rigstudio-project' || m.version !== PROJECT_VERSION) errors.push('Unsupported project format (expected rigstudio-project v' + PROJECT_VERSION + ')');
  if (!Number.isFinite(m.width) || !Number.isFinite(m.height) || m.width <= 0 || m.height <= 0) errors.push('Invalid canvas size');
  if (!Array.isArray(m.layers) || !m.layers.length || !Array.isArray(m.deformers) || !Array.isArray(m.parameters)) return { errors: [...errors, 'Missing model collections'], warnings, layers: 0, triangles: 0 };
  const ids = new Set(), ds = new Set(m.deformers.map(d => d.id)), ps = new Map(), layerIds = new Set(m.layers.map(l => l.id));
  for (const p of m.parameters) {
    if (!p.id || ps.has(p.id) || ![p.min, p.max, p.defaultValue].every(Number.isFinite) || p.min >= p.max || p.defaultValue < p.min || p.defaultValue > p.max) errors.push('Invalid parameter: ' + p.id);
    ps.set(p.id, p);
  }
  for (const o of [...m.deformers, ...m.layers]) {
    if (!o.id || ids.has(o.id)) errors.push('Duplicate/missing object ID: ' + o.id); ids.add(o.id);
    if (o.parentId !== null && !ds.has(o.parentId)) errors.push('Missing parent for ' + o.id + ': ' + o.parentId);
    if (!o.pivot || ![o.pivot.x, o.pivot.y].every(Number.isFinite) || !o.transform || !FIELDS.every(f => Number.isFinite(o.transform[f]))) errors.push('Invalid pivot/transform: ' + o.id);
    if (o.type === 'warp') {
      const g = o.grid;
      if (!g || ![g.x, g.y, g.w, g.h].every(Number.isFinite) || g.w <= 0 || g.h <= 0 || !Number.isInteger(g.cols) || !Number.isInteger(g.rows) || g.cols < 1 || g.rows < 1) errors.push('Invalid warp grid: ' + o.id);
    }
    const seen = new Set(), pointCount = o.mesh ? o.mesh.vertices.length / 2 : o.type === 'warp' && o.grid ? (o.grid.cols + 1) * (o.grid.rows + 1) : 0;
    for (const b of o.bindings || []) {
      const pids = bindingParams(b), sig = pids.join('×');
      if (!pids.every(id => ps.has(id)) || seen.has(sig) || (pids.length === 2 && pids[0] === pids[1])) { errors.push('Bad binding on ' + o.id + ': ' + sig); continue; }
      seen.add(sig);
      const keySeen = new Set();
      for (const k of b.keys || []) {
        const vals = keyValues(b, k);
        if (!Array.isArray(vals) || vals.length !== pids.length || !vals.every(Number.isFinite)) { errors.push('Invalid key value on ' + o.id + ' / ' + sig); continue; }
        const sigk = vals.map(v => v.toFixed(6)).join(',');
        if (keySeen.has(sigk)) errors.push('Duplicate key on ' + o.id + ' / ' + sig + ' at ' + sigk); keySeen.add(sigk);
        pids.forEach((id, i) => { const p = ps.get(id); if (vals[i] < p.min - EPS || vals[i] > p.max + EPS) errors.push('Key outside range on ' + o.id + ' / ' + id); });
        if (!k.pose || FIELDS.some(f => !Number.isFinite(k.pose[f] ?? 0))) errors.push('Invalid key pose on ' + o.id);
        for (const [i, v] of Object.entries(k.pose?.vertices || {}))
          if (!/^(0|[1-9]\d*)$/.test(i) || +i >= pointCount || !Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite)) { errors.push('Invalid vertex key on ' + o.id + ' (index ' + i + ')'); break; }
      }
      if (!b.parameterIds) for (let i = 1; i < (b.keys || []).length; i++) if (b.keys[i].value <= b.keys[i - 1].value) { errors.push('Keys out of order on ' + o.id + ' / ' + sig); break; }
    }
    if (o.mesh) {
      const { vertices, uvs, indices } = o.mesh;
      if (![o.x, o.y, o.w, o.h, o.opacity].every(Number.isFinite) || o.w <= 0 || o.h <= 0 || o.opacity < 0 || o.opacity > 1) errors.push('Bad layer bounds/opacity: ' + o.id);
      if (!Array.isArray(vertices) || !Array.isArray(uvs) || !Array.isArray(indices) || vertices.length % 2 || uvs.length !== vertices.length || indices.length % 3 || !vertices.every(Number.isFinite) || !uvs.every(Number.isFinite) || indices.some(i => !Number.isInteger(i) || i < 0 || i >= vertices.length / 2)) errors.push('Invalid mesh: ' + o.id);
      for (const c of o.clip || []) if (!layerIds.has(c) || c === o.id) errors.push('Invalid clipping mask on ' + o.id + ': ' + c);
    }
  }
  const root = m.deformers.find(d => d.id === 'root'); if (!root || root.parentId !== null) errors.push('Missing model root');
  try { if (!errors.length) evaluate(m); } catch (e) { errors.push(e.message); }
  return { errors, warnings, layers: m.layers.length, triangles: m.layers.reduce((s, l) => s + (l.mesh?.indices?.length || 0) / 3, 0) };
}

globalThis.RigCore = Object.assign(globalThis.RigCore || {}, {
  PROJECT_VERSION, STANDARD_PARAMETERS, clone, identity, neutral, fields: FIELDS, parameterDefaults, bounds, upgrade, isLegacyStarter,
  bindingParams, keyValues, isEmptyPose, bindingIsEmpty, addPose, sampleBinding, sample1D, sample2D, pose, findBinding, addKey, addKey2D, sortKeys, keyAt, isNeutralKey, linkBinding,
  I, mul, matrix, point, inverse, affineAt, invertMap, decompose,
  latticeRest, warpPoint, makeWarpGrid, resizeWarp,
  parameterValues, evaluate, vertexPosition, worldVertex,
  descendantsOf, reparent, movePivot,
  resetPose, mirrorPose, counterpartName, counterpart,
  validate,
});
})();
