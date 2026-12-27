// Rig Studio batch operations. The CLI and the GUI script runner both apply
// edits through these functions so they share one engine and one file format.
// apply() works on a copy and returns it only if every operation succeeds.
(() => {
'use strict';
const C = () => globalThis.RigCore, M = () => globalThis.RigMesh, A = () => globalThis.RigAuto;

class OpError extends Error { constructor(index, op, message) { super('Operation ' + (index + 1) + ' (' + (op?.op || '?') + '): ' + message); this.index = index; } }
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

function finite(v, name) { if (!Number.isFinite(v)) throw Error(name + ' must be a number'); return v; }
function point(p, name = 'point') { if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw Error(name + ' must be {"x":number,"y":number}'); return { x: p.x, y: p.y }; }

function makeContext(m, ctx = {}) {
  const all = () => [...m.deformers, ...m.layers];
  const obj = ref => {
    if (typeof ref !== 'string' || !ref) throw Error('object must be an object id or name');
    const o = all().find(o => o.id === ref) || all().find(o => o.name === ref);
    if (!o) throw Error('Object not found: ' + ref);
    return o;
  };
  const layer = ref => { const o = obj(ref); if (!o.mesh) throw Error(ref + ' is not a mesh layer'); return o; };
  const deformer = ref => { const o = obj(ref); if (o.mesh) throw Error(ref + ' is not a deformer'); return o; };
  const param = id => { const p = m.parameters.find(p => p.id === id) || m.parameters.find(p => p.name === id); if (!p) throw Error('Parameter not found: ' + id); return p; };
  const vertex = (l, i) => { if (!Number.isInteger(i) || i < 0 || i >= l.mesh.vertices.length / 2) throw Error('Invalid vertex index ' + i + ' (mesh has ' + l.mesh.vertices.length / 2 + ')'); return i; };
  // Resolve {parameter, value} or {parameters:[a,b], values:[x,y]}.
  const keySpec = op => {
    if (op.parameters) { if (!Array.isArray(op.parameters) || op.parameters.length !== 2 || !Array.isArray(op.values) || op.values.length !== 2) throw Error('2D keys need "parameters":[a,b] and "values":[x,y]'); return { params: op.parameters.map(param), values: op.values.map((v, i) => finite(v, 'values[' + i + ']')) }; }
    return { params: [param(op.parameter)], values: [finite(op.value, 'value')] };
  };
  const getKey = (o, spec, create) => {
    if (spec.params.length === 2) {
      if (create) return C().addKey2D(o, spec.params, spec.values);
      const b = C().findBinding(o, spec.params.map(p => p.id)); return b ? b.keys.find(k => k.values.every((v, i) => Math.abs(v - spec.values[i]) < 1e-7)) : null;
    }
    if (create) return C().addKey(o, spec.params[0], spec.values[0]);
    const b = C().findBinding(o, spec.params[0].id); return b ? b.keys.find(k => Math.abs(k.value - spec.values[0]) < 1e-7) : null;
  };
  return { m, ctx, obj, layer, deformer, param, vertex, keySpec, getKey };
}

const OPS = {
  // ---- Parameters
  addParameter(x, op) {
    if (!ID_RE.test(op.id || '')) throw Error('Parameter id must be 1-80 letters, digits, _ . : -');
    if (x.m.parameters.some(p => p.id === op.id)) throw Error('Parameter already exists: ' + op.id);
    const p = { id: op.id, name: String(op.name || op.id), min: finite(op.min ?? -1, 'min'), max: finite(op.max ?? 1, 'max'), defaultValue: finite(op.defaultValue ?? 0, 'defaultValue'), group: op.group || 'Custom' };
    if (p.min >= p.max || p.defaultValue < p.min || p.defaultValue > p.max) throw Error('Need min < max and min <= defaultValue <= max');
    x.m.parameters.push(p); return { created: p.id };
  },
  updateParameter(x, op) {
    const p = x.param(op.id), next = { ...p };
    for (const f of ['min', 'max', 'defaultValue']) if (op[f] !== undefined) next[f] = finite(op[f], f);
    if (op.name !== undefined) next.name = String(op.name);
    if (op.group !== undefined) next.group = String(op.group);
    if (next.min >= next.max || next.defaultValue < next.min || next.defaultValue > next.max) throw Error('Need min < max and min <= defaultValue <= max');
    for (const o of [...x.m.deformers, ...x.m.layers]) for (const b of o.bindings) {
      const i = C().bindingParams(b).indexOf(p.id); if (i < 0) continue;
      for (const k of b.keys) { const v = C().keyValues(b, k)[i]; if (v < next.min - 1e-9 || v > next.max + 1e-9) throw Error('Key at ' + v + ' on ' + o.name + ' would fall outside the new range'); }
    }
    Object.assign(p, next); return { updated: p.id };
  },
  deleteParameter(x, op) {
    const p = x.param(op.id); let removed = 0, manual = 0;
    for (const o of [...x.m.deformers, ...x.m.layers]) for (const b of o.bindings) if (C().bindingParams(b).includes(p.id) && !b.generated && !C().bindingIsEmpty(b)) manual++;
    if (manual && !op.force) throw Error(manual + ' manual binding(s) use ' + p.id + '; pass "force":true to delete them too');
    for (const o of [...x.m.deformers, ...x.m.layers]) { const n = o.bindings.length; o.bindings = o.bindings.filter(b => !C().bindingParams(b).includes(p.id)); removed += n - o.bindings.length; }
    x.m.parameters.splice(x.m.parameters.indexOf(p), 1); return { deleted: p.id, bindingsRemoved: removed };
  },
  // ---- Deformers & hierarchy
  addDeformer(x, op) {
    if (!ID_RE.test(op.id || '')) throw Error('Deformer id must be 1-80 letters, digits, _ . : -');
    if ([...x.m.deformers, ...x.m.layers].some(o => o.id === op.id)) throw Error('Object id already exists: ' + op.id);
    const parentId = op.parentId ? x.deformer(op.parentId).id : 'root', type = op.type || 'rotation';
    if (!['rotation', 'warp'].includes(type)) throw Error('type must be "rotation" or "warp"');
    const d = { id: op.id, name: String(op.name || op.id), type, parentId, pivot: point(op.pivot || { x: x.m.width / 2, y: x.m.height / 2 }, 'pivot'), transform: C().identity(), bindings: [] };
    if (type === 'warp') {
      const g = op.grid || {}; if (![g.x, g.y, g.w, g.h].every(Number.isFinite) || g.w <= 0 || g.h <= 0) throw Error('Warp deformers need "grid":{"x","y","w","h","cols","rows"}');
      d.grid = C().makeWarpGrid(g, g.cols ?? 4, g.rows ?? 4);
    }
    x.m.deformers.push(d);
    for (const c of op.children || []) C().reparent(x.m, x.obj(c), d.id, op.keepPlacement !== false);
    return { created: d.id };
  },
  deleteDeformer(x, op) {
    const d = x.deformer(op.object || op.id); if (d.id === 'root') throw Error('The model root cannot be deleted');
    for (const o of [...x.m.deformers, ...x.m.layers]) if (o.parentId === d.id) o.parentId = d.parentId;
    x.m.deformers.splice(x.m.deformers.indexOf(d), 1); return { deleted: d.id };
  },
  reparent(x, op) { const o = x.obj(op.object); C().reparent(x.m, o, x.deformer(op.parentId).id, !!op.keepPlacement); return { object: o.id, parentId: o.parentId }; },
  setPivot(x, op) {
    const o = x.obj(op.object), p = point(op.pivot, 'pivot');
    if (op.keepPlacement === false) o.pivot = p; else { C().movePivot(o, 'x', p.x); C().movePivot(o, 'y', p.y); }
    o.generated = false; return { object: o.id, pivot: o.pivot };
  },
  setTransform(x, op) {
    const o = x.obj(op.object), t = op.transform || {};
    for (const [k, v] of Object.entries(t)) { if (!C().fields.includes(k)) throw Error('Unknown transform field ' + k); o.transform[k] = finite(v, k); }
    if (o.transform.sx <= 0 || o.transform.sy <= 0) throw Error('Scale must be positive');
    return { object: o.id };
  },
  setWarpGrid(x, op) {
    const d = x.deformer(op.object); if (d.type !== 'warp') throw Error(d.id + ' is not a warp deformer');
    C().resizeWarp(d, op.cols ?? d.grid.cols, op.rows ?? d.grid.rows, op.rect ? { ...d.grid, ...op.rect } : d.grid); return { object: d.id, grid: d.grid };
  },
  rename(x, op) { const o = x.obj(op.object); if (!op.name || typeof op.name !== 'string') throw Error('name required'); o.name = op.name; return { object: o.id }; },
  // ---- Layer properties
  setHidden(x, op) { const o = x.layer(op.object); o.hidden = !!op.hidden; return { object: o.id }; },
  setLocked(x, op) { const o = x.layer(op.object); o.locked = !!op.locked; return { object: o.id }; },
  setOpacity(x, op) { const o = x.layer(op.object), v = finite(op.opacity, 'opacity'); if (v < 0 || v > 1) throw Error('opacity must be 0..1'); o.opacity = v; return { object: o.id }; },
  setClip(x, op) {
    const o = x.layer(op.object), masks = (op.masks || []).map(r => x.layer(r).id);
    if (masks.includes(o.id)) throw Error('A layer cannot clip to itself');
    o.clip = [...new Set(masks)]; return { object: o.id, clip: o.clip };
  },
  moveLayer(x, op) {
    const o = x.layer(op.object), L = x.m.layers, i = L.indexOf(o);
    let to = op.to === 'up' ? i + 1 : op.to === 'down' ? i - 1 : op.to === 'top' ? L.length - 1 : op.to === 'bottom' ? 0 : op.index;
    if (!Number.isInteger(to)) throw Error('"to" must be up, down, top, bottom or use "index"');
    to = Math.max(0, Math.min(L.length - 1, to)); L.splice(i, 1); L.splice(to, 0, o); return { object: o.id, drawIndex: to };
  },
  setPart(x, op) {
    const o = x.layer(op.object); if (op.part && !A().PARTS[op.part]) throw Error('Unknown part "' + op.part + '". Known: ' + Object.keys(A().PARTS).join(', '));
    const map = x.m.settings.layerMapping;
    if (!op.part) delete map[o.id]; else map[o.id] = { part: op.part, ...(op.side ? { side: op.side } : {}) };
    return { object: o.id, part: op.part || null };
  },
  addPartRule(x, op) {
    if (!A().PARTS[op.part]) throw Error('Unknown part ' + op.part);
    try { new RegExp(op.pattern, 'i'); } catch { throw Error('Invalid regular expression: ' + op.pattern); }
    (x.m.settings.partRules ||= []).push({ pattern: op.pattern, part: op.part }); return { rules: x.m.settings.partRules.length };
  },
  // ---- Keyforms
  setKey(x, op) {
    const o = x.obj(op.object), spec = x.keySpec(op), k = x.getKey(o, spec, true), pose = op.pose || {};
    if (op.replace) C().resetPose(k);
    for (const [f, v] of Object.entries(pose)) {
      if (f === 'vertices') {
        const count = o.mesh ? o.mesh.vertices.length / 2 : o.grid ? (o.grid.cols + 1) * (o.grid.rows + 1) : 0;
        for (const [i, d] of Object.entries(v || {})) { if (!/^\d+$/.test(i) || +i >= count || !Array.isArray(d) || d.length !== 2 || !d.every(Number.isFinite)) throw Error('Invalid vertex offset ' + i); k.pose.vertices[i] = d; }
      } else if (C().fields.includes(f)) k.pose[f] = finite(v, f);
      else throw Error('Unknown pose field ' + f);
    }
    return { object: o.id };
  },
  deleteKey(x, op) {
    const o = x.obj(op.object), spec = x.keySpec(op), b = C().findBinding(o, spec.params.map(p => p.id));
    if (!b) throw Error('No binding for ' + spec.params.map(p => p.id).join('×') + ' on ' + o.id);
    const k = x.getKey(o, spec, false); if (!k) throw Error('No key at ' + spec.values.join(','));
    if (C().isNeutralKey(x.m, b, k) && b.keys.length > 1) throw Error('The neutral key is protected; delete the other keys first or use deleteBinding');
    b.keys.splice(b.keys.indexOf(k), 1); if (!b.keys.length) o.bindings.splice(o.bindings.indexOf(b), 1); return { object: o.id };
  },
  deleteBinding(x, op) {
    const o = x.obj(op.object), ids = op.parameters || [op.parameter], b = C().findBinding(o, ids.map(id => x.param(id).id));
    if (!b) throw Error('No such binding'); o.bindings.splice(o.bindings.indexOf(b), 1); return { object: o.id };
  },
  setInterpolation(x, op) {
    const o = x.obj(op.object), ids = op.parameters || [op.parameter], b = C().findBinding(o, ids.map(id => x.param(id).id));
    if (!b) throw Error('No such binding'); if (!['linear', 'smooth', 'step'].includes(op.interpolation)) throw Error('interpolation must be linear, smooth or step');
    b.interpolation = op.interpolation; b.generated = false; return { object: o.id };
  },
  linkParameters(x, op) { // promote a 1D binding to 2D
    const o = x.obj(op.object), b = C().findBinding(o, x.param(op.parameter).id); if (!b) throw Error('No 1D binding for ' + op.parameter);
    C().linkBinding(o, b, x.param(op.with)); return { object: o.id };
  },
  resetKey(x, op) { const o = x.obj(op.object), k = x.getKey(o, x.keySpec(op), false); if (!k) throw Error('No such key'); C().resetPose(k); return { object: o.id }; },
  copyKey(x, op) {
    const fo = x.obj(op.from.object), fk = x.getKey(fo, x.keySpec(op.from), false); if (!fk) throw Error('Source key not found');
    const to = x.obj(op.to.object), tk = x.getKey(to, x.keySpec(op.to), true);
    let pose = C().clone(fk.pose);
    if (op.mirror) pose = C().mirrorPose(fk.pose, fo, to);
    else if (fo !== to && (fo.mesh?.vertices.length !== to.mesh?.vertices.length)) pose.vertices = {};
    tk.pose = pose; return { object: to.id };
  },
  mirrorKey(x, op) { // mirror a key onto the counterpart object (or itself)
    const o = x.obj(op.object), spec = x.keySpec(op), k = x.getKey(o, spec, false); if (!k) throw Error('Key not found');
    const target = op.target ? x.obj(op.target) : (C().counterpart(x.m, o) || o);
    const tk = x.getKey(target, spec, true); tk.pose = C().mirrorPose(k.pose, o, target); return { object: target.id };
  },
  // ---- Mesh editing
  moveVertex(x, op) {
    // Either absolute {x, y} (layer px) or a relative offset: [dx, dy].
    const l = x.layer(op.object), i = x.vertex(l, op.index), rx = l.mesh.vertices[i * 2], ry = l.mesh.vertices[i * 2 + 1];
    if (op.offset !== undefined && !(Array.isArray(op.offset) && op.offset.length === 2 && op.offset.every(Number.isFinite))) throw Error('offset must be [dx, dy]');
    if (op.offset === undefined) { finite(op.x, 'x'); finite(op.y, 'y'); }
    if (op.parameter || op.parameters) {
      const k = x.getKey(l, x.keySpec(op), true), d = k.pose.vertices[i] || [0, 0];
      k.pose.vertices[i] = op.offset ? [d[0] + op.offset[0], d[1] + op.offset[1]] : [op.x - rx, op.y - ry];
    } else { const [nx, ny] = op.offset ? [rx + op.offset[0], ry + op.offset[1]] : [op.x, op.y]; M().moveRestVertex(l, i, nx, ny, !!op.deformTexture); l.mesh.userEdited = true; }
    return { object: l.id, index: i };
  },
  splitTriangle(x, op) { const l = x.layer(op.object); const i = M().splitTriangle(l, finite(op.x, 'x'), finite(op.y, 'y')); l.mesh.userEdited = true; return { object: l.id, vertex: i }; },
  splitEdge(x, op) { const l = x.layer(op.object); const i = M().splitEdge(l, x.vertex(l, op.a), x.vertex(l, op.b), op.t ?? .5); l.mesh.userEdited = true; return { object: l.id, vertex: i }; },
  flipEdge(x, op) { const l = x.layer(op.object); M().flipEdge(l, x.vertex(l, op.a), x.vertex(l, op.b)); l.mesh.userEdited = true; return { object: l.id }; },
  deleteVertex(x, op) { const l = x.layer(op.object); M().removeVertex(l, x.vertex(l, op.index)); l.mesh.userEdited = true; return { object: l.id }; },
  subdivide(x, op) { const l = x.layer(op.object); const added = M().subdivide(l, (op.vertices || []).map(i => x.vertex(l, i))); l.mesh.userEdited = true; return { object: l.id, added }; },
  pinVertices(x, op) {
    const l = x.layer(op.object), set = new Set(l.mesh.pinned || []);
    for (const i of op.vertices || []) { x.vertex(l, i); op.pinned === false ? set.delete(i) : set.add(i); }
    l.mesh.pinned = [...set].sort((a, b) => a - b); return { object: l.id, pinned: l.mesh.pinned.length };
  },
  remesh(x, op) {
    const l = x.layer(op.object), s = finite(op.spacing ?? 32, 'spacing'); if (s < 3 || s > 256) throw Error('spacing must be 3..256');
    if (l.bindings.some(b => !b.generated && b.keys.some(k => Object.keys(k.pose.vertices || {}).length)) && !op.force) throw Error(l.name + ' has manual vertex keyforms; remeshing resets them. Pass "force":true');
    const alpha = x.ctx.alphaOf?.(l); if (!alpha) throw Error('Texture pixels are not available for ' + l.name);
    l.mesh = M().meshFromAlpha(l.w, l.h, alpha.rgba, s);
    for (const b of l.bindings) for (const k of b.keys) k.pose.vertices = {};
    return { object: l.id, vertices: l.mesh.vertices.length / 2, triangles: l.mesh.indices.length / 3 };
  },
  // ---- Automatic rig
  autoRig(x, op) {
    const mode = op.mode || (op.replace ? 'replace-all' : 'fill');
    const r = A().autoRig(x.m, { mode, remesh: op.remesh !== false, alphaOf: x.ctx.alphaOf });
    if (r.ok === false && !op.allowIncomplete) throw Error(r.summary);
    return { summary: r.summary, issues: r.issues, report: r };
  },
};

function apply(model, ops, ctx = {}) {
  if (!Array.isArray(ops)) throw Error('Operations must be a JSON array');
  const m = C().upgrade(C().clone(model)), x = makeContext(m, ctx), results = [];
  ops.forEach((op, i) => {
    if (!op || typeof op !== 'object' || typeof op.op !== 'string') throw new OpError(i, op, 'each operation needs an "op" field');
    const fn = OPS[op.op]; if (!fn) throw new OpError(i, op, 'unknown operation. Known: ' + Object.keys(OPS).join(', '));
    try { results.push({ op: op.op, ...fn(x, op) }); } catch (e) { throw new OpError(i, op, e.message); }
  });
  const report = C().validate(m);
  if (report.errors.length) { const e = Error('The edited rig is invalid: ' + report.errors.join('; ')); e.validation = report; throw e; }
  return { model: m, results, report };
}

globalThis.RigOps = { OPS, apply, OpError, names: () => Object.keys(OPS) };
})();
