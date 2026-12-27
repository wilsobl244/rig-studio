// Rig Studio GUI. All rig logic lives in the shared engine (rig-core/mesh/auto/ops);
// this file handles interaction, drawing overlays and panels.
(() => {
'use strict';
const C = RigCore, MESH = RigMesh, AUTO = RigAuto, OPS = RigOps;
const $ = id => document.getElementById(id);
const canvas = $('canvas'), overlay = $('overlay'), ctx = overlay.getContext('2d');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let render, model = null, values = {}, paramId = null, mode = 'preview', tool = 'select';
let selection = new Set(), primary = null;           // object ids
let vsel = new Set();                                 // selected vertex / lattice indices of primary
let editKey = false, keyTarget = null;                // keyTarget: {objId, sig}
let zoom = 1, panX = 0, panY = 0, view = { scale: 1, dx: 0, dy: 0 }, evaluated = null;
let undo = [], redo = [], dirty = false, drag = null, pending = false, clipboard = null, solo = null, spaceDown = false;
let missingTextures = [], migrationNotes = [], projectInfo = {};
const images = new Map(), alphaCache = new Map(), collapsed = new Set();
const UNDO_LIMIT = 40;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const round = x => Math.round(x * 1000) / 1000;
const uid = prefix => prefix + '-' + crypto.randomUUID().slice(0, 8);
const all = () => model ? [...model.deformers, ...model.layers] : [];
const byId = id => all().find(o => o.id === id) || null;
const obj = () => primary ? byId(primary) : null;
const param = id => model?.parameters.find(p => p.id === (id || paramId)) || null;
const defaults = () => Object.fromEntries(model.parameters.map(p => [p.id, p.defaultValue]));
const atDefault = () => model.parameters.every(p => Math.abs(values[p.id] - p.defaultValue) < 1e-9);
const sig = b => C.bindingParams(b).join('×');
const pname = id => param(id)?.name || id;
function el(tag, text, cls, attrs) { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = text; if (cls) n.className = cls; if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; }
function button(text, fn, cls, title) { const b = el('button', text, cls); b.type = 'button'; b.onclick = fn; if (title) b.title = title; return b; }
function numeric(parent, label, value, onchange, step = .1, disabled = false) {
  const row = el('div', undefined, 'field'), l = el('label', label), i = el('input'); i.type = 'number'; i.step = step; i.value = round(value); i.disabled = disabled; i.setAttribute('aria-label', label);
  i.onchange = () => { if (Number.isFinite(i.valueAsNumber)) onchange(i.valueAsNumber); else i.value = round(value); };
  row.append(l, i); parent.append(row); return i;
}
function selectField(parent, label, options, value, onchange) {
  const row = el('div', undefined, 'field'), l = el('label', label), s = el('select'); s.setAttribute('aria-label', label);
  for (const [v, text] of options) { const o = el('option', text); o.value = v; o.selected = v === value; s.append(o); }
  s.onchange = () => onchange(s.value); row.append(l, s); parent.append(row); return s;
}
function note(parent, text, cls = 'note') { parent.append(el('p', text, cls)); }
function toast(text, kind = 'ok', ms = 3200) { const t = el('div', text, 'toast ' + kind); $('toasts').append(t); setTimeout(() => t.remove(), ms); }
function setStatus(text, isDirty) { $('status').textContent = text; $('status').classList.toggle('dirty', !!isDirty); }

// ---------------------------------------------------------------------------
// History & change transactions
// ---------------------------------------------------------------------------
function snapshot() { return JSON.stringify(model); }
function setDirty(on) { dirty = on; window.rigStudio?.setDirty(on); setStatus(on ? 'Unsaved changes' : (projectInfo.isSample ? 'Sample (read-only, Save creates a copy)' : 'Saved'), on); }
function historyButtons() { $('undo').disabled = !undo.length; $('redo').disabled = !redo.length; }
function pushUndo(before) { undo.push(before); if (undo.length > UNDO_LIMIT) undo.shift(); redo = []; setDirty(true); historyButtons(); }
function restore(s) { if(live.on)live.toggle();
  model = C.upgrade(JSON.parse(s));
  for (const id of [...selection]) if (!byId(id)) selection.delete(id);
  if (primary && !byId(primary)) primary = [...selection][0] || null;
  if (!param()) paramId = model.parameters[0]?.id;
  values = { ...defaults(), ...Object.fromEntries(Object.entries(values).filter(([k]) => param(k)).map(([k, v]) => { const p = param(k); return [k, Math.min(p.max, Math.max(p.min, v))]; })) };
  vsel.clear(); editKey = false; keyTarget = null; setDirty(true); refresh();
}
$('undo').onclick = () => { if (!undo.length) return; redo.push(snapshot()); restore(undo.pop()); historyButtons(); toast('Undone'); };
$('redo').onclick = () => { if (!redo.length) return; undo.push(snapshot()); restore(redo.pop()); historyButtons(); toast('Redone'); };
// Run an edit as one undoable, validated transaction.
function change(label, fn, { quiet = false } = {}) {
  if (!model) return false;
  const before = snapshot();
  try {
    const result = fn();
    const r = C.validate(model); if (r.errors.length) throw Error(r.errors.slice(0, 3).join('; '));
    pushUndo(before); refresh();
    if (label && !quiet) toast(typeof result === 'string' ? result : label);
    return true;
  } catch (e) { model = C.upgrade(JSON.parse(before)); refresh(); toast(e.message, 'error', 6000); console.error(e); return false; }
}
function markEdited(o, b) { if (b) { b.generated = false; delete b.legacy; } if (o && o.generated) o.generated = false; }

// ---------------------------------------------------------------------------
// Alpha access (hit testing, remeshing, auto rig)
// ---------------------------------------------------------------------------
function alphaOf(l) {
  if (alphaCache.has(l.id)) return alphaCache.get(l.id);
  const img = images.get(l.id); if (!img || img.placeholder) return null;
  const c = document.createElement('canvas'); c.width = l.w; c.height = l.h; const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0); const a = { w: l.w, h: l.h, rgba: g.getImageData(0, 0, l.w, l.h).data };
  alphaCache.set(l.id, a); return a;
}

// ---------------------------------------------------------------------------
// Key editing target
// ---------------------------------------------------------------------------
function targetBinding() {
  if (!keyTarget) return null; const o = byId(keyTarget.objId); if (!o) return null;
  return o.bindings.find(b => sig(b) === keyTarget.sig) || null;
}
function activeKey() { const b = targetBinding(); return b ? C.keyAt(b, values) : null; }
function goToKey(o, b, k) {
  values = defaults(); C.bindingParams(b).forEach((id, i) => values[id] = C.keyValues(b, k)[i]);
  paramId = C.bindingParams(b)[0]; keyTarget = { objId: o.id, sig: sig(b) }; editKey = true;
  if (primary !== o.id) { primary = o.id; selection = new Set([o.id]); vsel.clear(); }
  if (mode === 'preview') setMode(o.mesh ? 'mesh' : 'deformer', true);
  refresh();
}
function stopKeyEdit() { editKey = false; }

// ---------------------------------------------------------------------------
// Hierarchy tree
// ---------------------------------------------------------------------------
function boundTo(o, pid) { return o.bindings.some(b => C.bindingParams(b).includes(pid)); }
function tree() {
  const box = $('tree'); box.replaceChildren(); if (!model) return;
  $('count').textContent = model.layers.length + ' layers';
  const q = $('filter').value.trim().toLowerCase();
  const partOf = l => AUTO.classifyLayer(model, l).part;
  function row(o, level) {
    const isD = !o.mesh, n = el('div', undefined, 'node' + (isD ? ' deformer' : '') + (selection.has(o.id) ? ' selected' : '') + (o.locked ? ' locked' : ''), { role: 'treeitem' });
    n.style.paddingLeft = 4 + level * 13 + 'px'; n.dataset.id = o.id;
    n.onclick = e => pick(o.id, e.ctrlKey || e.metaKey);
    n.ondblclick = () => fitObjects([o.id]);
    n.oncontextmenu = e => { e.preventDefault(); if (!selection.has(o.id)) pick(o.id, false); objectMenu(e.clientX, e.clientY); };
    if (isD) {
      const hasKids = all().some(c => c.parentId === o.id);
      const f = button(hasKids ? (collapsed.has(o.id) ? '▸' : '▾') : '', e => { e.stopPropagation(); collapsed.has(o.id) ? collapsed.delete(o.id) : collapsed.add(o.id); tree(); }, 'fold'); n.append(f);
      n.append(el('span', o.type === 'warp' ? '▦' : '◈', 'symbol'));
    } else n.append(el('span', '', 'fold'), el('span', '▧', 'symbol'));
    const name = el('span', o.name, 'name'); name.title = o.name + ' (' + o.id + ')'; n.append(name);
    if (!isD) { const p = partOf(o); if (p !== 'other') n.append(el('span', p, 'part')); }
    if (paramId && boundTo(o, paramId)) { const d = el('span', '', 'bound'); d.title = 'Bound to ' + pname(paramId); n.append(d); }
    if (!isD) {
      const eye = button(o.hidden ? '◌' : '●', e => { e.stopPropagation(); if (e.altKey) return toggleSolo([o.id]); change(o.hidden ? 'Shown ' + o.name : 'Hidden ' + o.name, () => { o.hidden = !o.hidden; }, { quiet: true }); }, 'ico' + (o.hidden ? '' : ' on'), 'Visibility (Alt+click: solo)');
      const lock = button(o.locked ? '🔒' : '🔓', e => { e.stopPropagation(); change('', () => { o.locked = !o.locked; }, { quiet: true }); }, 'ico' + (o.locked ? ' on' : ''), 'Lock: prevents selecting on the canvas');
      n.append(eye, lock);
    }
    box.append(n);
  }
  if (q) {
    for (const o of [...model.deformers, ...[...model.layers].reverse()]) if ((o.name + ' ' + o.id + ' ' + (o.mesh ? partOf(o) : o.type)).toLowerCase().includes(q)) row(o, 0);
    return;
  }
  (function walk(parent, level) {
    for (const d of model.deformers.filter(d => d.parentId === parent)) { row(d, level); if (!collapsed.has(d.id)) walk(d.id, level + 1); }
    for (const l of [...model.layers].reverse().filter(l => l.parentId === parent)) row(l, level);
  })(null, 0);
}
$('filter').oninput = tree;
function pick(id, toggle) {
  if (toggle) { selection.has(id) ? selection.delete(id) : selection.add(id); primary = selection.has(id) ? id : [...selection][0] || null; }
  else { selection = new Set(id ? [id] : []); primary = id; }
  vsel.clear(); if (keyTarget && keyTarget.objId !== primary) { editKey = false; keyTarget = null; }
  refresh();
  if (id) document.querySelector('.node[data-id="' + CSS.escape(id) + '"]')?.scrollIntoView({ block: 'nearest' });
}

// ---------------------------------------------------------------------------
// Inspector
// ---------------------------------------------------------------------------
function inspector() { weightControls();
  const out = $('inspector'); out.replaceChildren();
  if (!model) return;
  if (selection.size > 1) return multiInspector(out);
 if(obj()?.mesh&&/upperlip|lowerlip|mouth|teeth|tongue/i.test(obj().name)){
 const repair=repairLips({...model,layers:[obj()]})
 if(repair.changed)out.append(button('Repair folded mouth keys ('+repair.changed+')',()=>{
 if(confirm('Apply the Live preview repair to this layer? Undo restores the original keys.'))change('Repaired mouth keys',()=>{obj().bindings=repair.layers[0].bindings})
 }))
 }
  const o = obj(); if (!o) { note(out, 'Click the character or a hierarchy item to select it. Ctrl+click adds to the selection.'); return; }
  const head = el('div', undefined, 'object-name'); head.append(el('span', o.mesh ? '▧' : o.type === 'warp' ? '▦' : '◈', 'muted'), el('span', o.name));
  out.append(head);
  const row = el('div', undefined, 'row');
  row.append(button('Rename', async () => { const r = await form('Rename', [{ key: 'name', label: 'Name', value: o.name }]); if (r?.name.trim()) change('Renamed', () => { o.name = r.name.trim(); }); }));
  row.append(button('Fit', () => fitObjects([o.id])));
  if (o.mesh) row.append(button(o.hidden ? 'Show' : 'Hide', () => change('', () => { o.hidden = !o.hidden; }, { quiet: true })));
  out.append(row);
  if (o.mesh) {
    const c = AUTO.classifyLayer(model, o);
    selectField(out, 'Rig part' + (c.manual ? ' (manual)' : ' (auto)'), [['', 'Auto: ' + AUTO.PARTS[AUTO.classifyName(o.name, o.sourceGroups || [], model.settings.partRules || [])]], ...Object.entries(AUTO.PARTS)], c.manual ? c.part : '',
      v => change('Rig part updated — run Auto Rig to apply', () => { if (!v) delete model.settings.layerMapping[o.id]; else model.settings.layerMapping[o.id] = { ...(model.settings.layerMapping[o.id] || {}), part: v }; }));
  }
  if (o.id !== 'root') {
    const opts = model.deformers.filter(d => d.id !== o.id && (o.mesh || !C.descendantsOf(model, o.id).has(d.id))).map(d => [d.id, d.name]);
    selectField(out, 'Parent', opts, o.parentId, v => change('Reparented (placement kept)', () => C.reparent(model, o, v, true)));
  }
  out.append(el('div', 'Pivot (document px)', 'subhead'));
  let grid = el('div', undefined, 'unit-grid'); out.append(grid);
  for (const [f, label] of [['x', 'Pivot X'], ['y', 'Pivot Y']]) numeric(grid, label, o.pivot[f], v => change('Pivot moved', () => { C.movePivot(o, f, v); markEdited(o); }), 1);
  out.append(el('div', 'Rest transform', 'subhead'));
  grid = el('div', undefined, 'unit-grid'); out.append(grid);
  for (const [f, label] of [['tx', 'Move X'], ['ty', 'Move Y'], ['rotation', 'Rotate °'], ['sx', 'Scale X'], ['sy', 'Scale Y'], ['opacity', 'Opacity ×']])
    numeric(grid, label, o.transform[f], v => change('Rest transform updated', () => { if ((f === 'sx' || f === 'sy') && v <= .001) throw Error('Scale must be positive'); o.transform[f] = v; }), f === 'rotation' ? 1 : .05);
  if (o.type === 'warp') {
    out.append(el('div', 'Warp lattice', 'subhead'));
    grid = el('div', undefined, 'unit-grid'); out.append(grid);
    for (const [f, label, st] of [['x', 'X', 1], ['y', 'Y', 1], ['w', 'Width', 1], ['h', 'Height', 1], ['cols', 'Columns', 1], ['rows', 'Rows', 1]])
      numeric(grid, label, o.grid[f], v => change('Warp lattice updated', () => {
        const g = { ...o.grid, [f]: v }; if (g.w <= 0 || g.h <= 0) throw Error('Size must be positive'); if (g.cols < 1 || g.rows < 1 || g.cols > 20 || g.rows > 20) throw Error('Columns and rows must be 1–20');
        C.resizeWarp(o, Math.round(g.cols), Math.round(g.rows), g);
      }), st);
    note(out, 'Lattice points are sculpted per keyform in Deformer mode. Children are mapped through the lattice.');
  }
  if (o.mesh) {
    out.append(el('div', 'Layer', 'subhead'));
    numeric(out, 'Layer opacity', o.opacity, v => change('Opacity updated', () => { o.opacity = Math.max(0, Math.min(1, v)); }), .05);
    const i = model.layers.indexOf(o), order = el('div', undefined, 'row');
    order.append(el('span', 'Draw ' + (i + 1) + '/' + model.layers.length, 'muted'),
      button('↑', () => change('Moved up', () => { if (i < model.layers.length - 1) [model.layers[i], model.layers[i + 1]] = [model.layers[i + 1], model.layers[i]]; }), '', 'Draw later (in front)'),
      button('↓', () => change('Moved down', () => { if (i > 0) [model.layers[i], model.layers[i - 1]] = [model.layers[i - 1], model.layers[i]]; }), '', 'Draw earlier (behind)'));
    out.append(order);
    out.append(el('div', 'Clipping masks', 'subhead'));
    const chips = el('div', undefined, 'chips');
    for (const id of o.clip) { const m = byId(id), c = el('span', m?.name || id, 'chip'); c.append(button('×', () => change('Mask removed', () => { o.clip = o.clip.filter(x => x !== id); }), '', 'Remove mask')); chips.append(c); }
    if (!o.clip.length) chips.append(el('span', 'None — drawn unclipped', 'muted'));
    out.append(chips);
    const add = el('select'); add.append(el('option', '+ Clip to layer…'));
    for (const l of [...model.layers].reverse()) if (l !== o && !o.clip.includes(l.id)) { const opt = el('option', l.name); opt.value = l.id; add.append(opt); }
    add.onchange = () => { const id = add.value; if (byId(id)) change('Clipped to ' + byId(id).name, () => { o.clip.push(id); }); };
    out.append(add);
    out.append(el('div', 'Mesh', 'subhead'));
    note(out, o.mesh.vertices.length / 2 + ' vertices · ' + o.mesh.indices.length / 3 + ' triangles · ' + (o.mesh.method || 'grid') + ' mesh' + (o.mesh.spacing ? ', spacing ' + round(o.mesh.spacing) : '') + ((o.mesh.pinned || []).length ? ' · ' + o.mesh.pinned.length + ' pinned' : ''));
    for (const issue of MESH.meshIssues(o)) note(out, '⚠ ' + issue.text, 'note warning');
    if (vsel.size === 1) {
      const vi = [...vsel][0], vg = el('div', undefined, 'unit-grid'); out.append(el('div', 'Vertex ' + vi + (editKey ? ' (keyform offset)' : ' (rest, layer px)'), 'subhead')); out.append(vg);
      const k = editKey ? activeKey() : null;
      for (let axis = 0; axis < 2; axis++) {
        if (k) numeric(vg, axis ? 'Δ Y' : 'Δ X', k.pose.vertices?.[vi]?.[axis] || 0, v => change('Vertex offset set', () => { const d = k.pose.vertices[vi] || [0, 0]; d[axis] = v; k.pose.vertices[vi] = d; markEdited(o, targetBinding()); }), .5);
        else numeric(vg, axis ? 'Y' : 'X', o.mesh.vertices[vi * 2 + axis], v => change('Vertex moved', () => { const p = [o.mesh.vertices[vi * 2], o.mesh.vertices[vi * 2 + 1]]; p[axis] = v; MESH.moveRestVertex(o, vi, p[0], p[1]); o.mesh.userEdited = true; }), 1);
      }
    } else if (vsel.size) note(out, vsel.size + ' vertices selected');
  }
  if (o.mesh) { const n = model.layers.filter(l => l.clip.includes(o.id)); if (n.length) note(out, 'Used as clipping mask by: ' + n.map(l => l.name).join(', ')); }
}
function multiInspector(out) {
  const ids = [...selection], objs = ids.map(byId).filter(Boolean);
  out.append(el('div', objs.length + ' objects selected', 'object-name'));
  const opts = model.deformers.filter(d => !ids.includes(d.id)).map(d => [d.id, d.name]);
  selectField(out, 'Move all under', [['', 'Choose parent…'], ...opts], '', v => v && change('Reparented ' + objs.length + ' objects', () => { for (const o of objs) if (o.id !== 'root') C.reparent(model, o, v, true); }));
  const row = el('div', undefined, 'row');
  row.append(button('Hide', () => change('Hidden', () => objs.forEach(o => o.mesh && (o.hidden = true)))), button('Show', () => change('Shown', () => objs.forEach(o => o.mesh && (o.hidden = false)))), button('Solo', () => toggleSolo(ids)), button('Fit', () => fitObjects(ids)));
  out.append(row);
  out.append(button('Group under new deformer', () => newDeformer('rotation', objs)));
}

// ---------------------------------------------------------------------------
// Parameters
// ---------------------------------------------------------------------------
function params() {
  const box = $('params'); box.replaceChildren(); if (!model) return;
  const q = $('param-filter').value.trim().toLowerCase(), o = obj();
  let group = null;
  const sorted = [...model.parameters];
  for (const p of sorted) {
    if (q && !(p.name + ' ' + p.id).toLowerCase().includes(q)) continue;
    if (p.group !== group) { group = p.group; box.append(el('div', group || 'Custom', 'pgroup')); }
    const r = el('div', undefined, 'param' + (paramId === p.id ? ' active' : '') + (o && boundTo(o, p.id) ? ' bound' : '')), label = el('div', undefined, 'param-label');
    const v = el('span', String(round(values[p.id])));
    label.append(el('strong', p.name), el('span', '', 'grow'), v, button('✎', e => { e.stopPropagation(); editParameter(p); }, 'edit', 'Edit parameter'));
    label.title = p.id + ' · ' + p.min + ' to ' + p.max + ', default ' + p.defaultValue;
    const s = el('input'); s.type = 'range'; s.min = p.min; s.max = p.max; s.step = (p.max - p.min) / 200; s.value = values[p.id]; s.setAttribute('aria-label', p.name);
    r.onclick = () => { if (paramId !== p.id) { paramId = p.id; params(); keyPanel(); tree(); } };
    s.oninput = () => {
      paramId = p.id; values[p.id] = s.valueAsNumber; v.textContent = String(round(values[p.id]));
      if (editKey && !activeKey()) editKey = false;
      for (const item of box.querySelectorAll('.param')) item.classList.toggle('active', item === r);
      keyPanel(); banner(); requestDraw();
    };
    s.ondblclick = () => { values[p.id] = p.defaultValue; params(); keyPanel(); banner(); requestDraw(); };
    s.onchange = () => { tree(); };
    r.append(label, s); box.append(r);
  }
}
$('param-filter').oninput = params;
async function editParameter(p) {
  const used = all().filter(o => boundTo(o, p.id)).length;
  const r = await form('Edit parameter', [
    { key: 'name', label: 'Name', value: p.name }, { key: 'group', label: 'Group', value: p.group || 'Custom' },
    { key: 'min', label: 'Minimum', value: p.min, type: 'number' }, { key: 'max', label: 'Maximum', value: p.max, type: 'number' }, { key: 'defaultValue', label: 'Default', value: p.defaultValue, type: 'number' },
  ], { extra: [['delete', 'Delete parameter', 'danger']], note: 'ID: ' + p.id + ' · drives ' + used + ' object(s)' });
  if (!r) return;
  if (r.action === 'delete') {
    if (used && !confirm('Delete "' + p.name + '" and its keyforms on ' + used + ' object(s)?')) return;
    return change('Parameter deleted', () => { const res = OPS.apply(model, [{ op: 'deleteParameter', id: p.id, force: true }]); model = res.model; delete values[p.id]; if (paramId === p.id) paramId = model.parameters[0]?.id; });
  }
  change('Parameter updated', () => { model = OPS.apply(model, [{ op: 'updateParameter', id: p.id, name: r.name, group: r.group, min: +r.min, max: +r.max, defaultValue: +r.defaultValue }]).model; values[p.id] = Math.min(+r.max, Math.max(+r.min, values[p.id])); });
}
$('new-param').onclick = async e => {
  e.preventDefault(); if (!model) return;
  const r = await form('New parameter', [{ key: 'name', label: 'Name', value: 'Custom motion' }, { key: 'group', label: 'Group', value: 'Custom' }, { key: 'min', label: 'Minimum', value: -1, type: 'number' }, { key: 'max', label: 'Maximum', value: 1, type: 'number' }, { key: 'defaultValue', label: 'Default', value: 0, type: 'number' }]);
  if (!r) return;
  const id = 'p_' + r.name.trim().replace(/[^A-Za-z0-9]+/g, '_').slice(0, 30) + '_' + Math.random().toString(36).slice(2, 6);
  change('Parameter created', () => { model = OPS.apply(model, [{ op: 'addParameter', id, name: r.name.trim() || id, group: r.group, min: +r.min, max: +r.max, defaultValue: +r.defaultValue }]).model; paramId = id; values[id] = +r.defaultValue; });
};
$('reset').onclick = e => { e.preventDefault(); if (!model) return; values = defaults(); editKey = false; refresh(); toast('Pose reset to defaults'); };

// ---------------------------------------------------------------------------
// Keyforms panel
// ---------------------------------------------------------------------------
function keyPanel() {
  const info = $('key-info'), list = $('bindings'), edit = $('key-edit');
  info.replaceChildren(); list.replaceChildren(); edit.replaceChildren();
  const o = obj(), p = param();
  if (!o || !p) { note(info, 'Select an object and a parameter to create and edit keyforms.'); return; }
  const row = el('div', undefined, 'row');
  const addLabel = '＋ Key ' + p.name + ' = ' + round(values[p.id]);
  row.append(button(addLabel, () => change('Key added', () => { const k = C.addKey(o, p, values[p.id]); keyTarget = { objId: o.id, sig: p.id }; editKey = true; values = { ...defaults(), [p.id]: k.value }; }), 'primary', 'Create (or select) a keyform for ' + o.name + ' at the current value'));
  const link = el('select'); link.title = 'Add a 2D keyform combining two parameters (e.g. Head X × Head Y corners)'; link.append(el('option', '＋ 2D key with…'));
  for (const q of model.parameters) if (q.id !== p.id) { const opt = el('option', q.name); opt.value = q.id; link.append(opt); }
  link.onchange = () => { const q = param(link.value); if (!q) return; change('2D key added', () => { const k = C.addKey2D(o, [p, q], [values[p.id], values[q.id]]); keyTarget = { objId: o.id, sig: p.id + '×' + q.id }; editKey = true; values = { ...defaults(), [p.id]: k.values[0], [q.id]: k.values[1] }; }); };
  row.append(link); info.append(row);
  if (!o.bindings.length) note(list, o.name + ' has no keyforms yet. Move a slider, then add a key; the neutral key is created automatically.');
  for (const b of o.bindings) list.append(bindingBox(o, b));
  keyEditor(edit);
}
function bindingBox(o, b) {
  const box = el('div', undefined, 'binding' + (keyTarget && keyTarget.objId === o.id && keyTarget.sig === sig(b) ? ' current' : '')), ids = C.bindingParams(b);
  const head = el('div', undefined, 'binding-head');
  head.append(el('strong', ids.map(pname).join(' × ')));
  if (b.generated) head.append(el('span', b.legacy ? 'old starter' : 'auto', 'gen'));
  head.append(el('span', '', 'grow'));
  const interp = el('select'); interp.title = 'Interpolation between keys';
  for (const m of ['linear', 'smooth', 'step']) { const opt = el('option', m); opt.selected = (b.interpolation || 'linear') === m; interp.append(opt); }
  interp.onchange = () => change('Interpolation: ' + interp.value, () => { b.interpolation = interp.value; markEdited(o, b); });
  head.append(interp, button('🗑', () => { if (confirm('Delete all ' + ids.map(pname).join(' × ') + ' keyforms on ' + o.name + '?')) change('Binding deleted', () => { o.bindings.splice(o.bindings.indexOf(b), 1); if (keyTarget?.sig === sig(b)) { keyTarget = null; editKey = false; } }); }, 'ico', 'Delete this binding'));
  box.append(head);
  const current = C.keyAt(b, values);
  if (!b.parameterIds) {
    const keys = el('div', undefined, 'keys');
    for (const k of b.keys) keys.append(button(String(round(k.value)), () => goToKey(o, b, k), (k === current ? 'at ' : '') + (editKey && k === activeKey() ? 'active' : ''), C.isEmptyPose(k.pose) ? 'Neutral / empty key' : 'Go to key and edit it'));
    box.append(keys);
  } else {
    const xs = [...new Set(b.keys.map(k => k.values[0]))].sort((a, c) => a - c), ys = [...new Set(b.keys.map(k => k.values[1]))].sort((a, c) => a - c);
    const g = el('div', undefined, 'grid2d'); g.style.gridTemplateColumns = '34px repeat(' + xs.length + ', 1fr)';
    g.append(el('span', pname(ids[1]).split(' ').slice(-1)[0] + '↓', 'axis'));
    for (const x of xs) g.append(el('span', round(x), 'axis'));
    for (const y of [...ys].reverse()) {
      g.append(el('span', round(y), 'axis'));
      for (const x of xs) {
        const k = b.keys.find(k => k.values[0] === x && k.values[1] === y);
        if (k) g.append(button('●', () => goToKey(o, b, k), (k === current ? 'at ' : '') + (editKey && k === activeKey() ? 'active' : ''), ids.map(pname).join(', ') + ' = ' + round(x) + ', ' + round(y)));
        else g.append(button('+', () => change('Corner key added', () => { const nk = C.addKey2D(o, ids.map(id => param(id)), [x, y]); goToKey(o, b, nk); }), 'empty', 'Add a corner key at ' + round(x) + ', ' + round(y) + ' (starts from the interpolated pose)'));
      }
    }
    box.append(g);
  }
  return box;
}
function keyEditor(box) {
  const o = obj(), b = targetBinding(), k = activeKey();
  if (!o || !b || !k || keyTarget.objId !== o.id) { note(box, 'Click a key above to edit it. Between keys the pose is interpolated automatically.'); return; }
  const where = C.bindingParams(b).map((id, i) => pname(id) + ' = ' + round(C.keyValues(b, k)[i])).join(', ');
  const t = button(editKey ? '● Editing this keyform' : 'Edit this keyform', () => { editKey = !editKey; if (editKey) goToKey(o, b, k); else refresh(); }, editKey ? 'active' : 'primary');
  box.append(el('div', where, 'subhead'), t);
  if (C.isNeutralKey(model, b, k)) note(box, 'This is the neutral key (default values). Changing it changes the default look.', 'note warning');
  const grid = el('div', undefined, 'unit-grid'); box.append(grid);
  for (const [f, label] of [['tx', 'Δ Move X'], ['ty', 'Δ Move Y'], ['rotation', 'Δ Rotate °'], ['sx', 'Δ Scale X'], ['sy', 'Δ Scale Y'], ['opacity', 'Δ Opacity']])
    numeric(grid, label, k.pose[f] || 0, v => change('Keyform updated', () => { k.pose[f] = v; markEdited(o, b); editKey = true; }), f === 'rotation' ? 1 : .05);
  const nv = Object.keys(k.pose.vertices || {}).length; if (nv) note(box, nv + (o.mesh ? ' vertex' : ' lattice point') + ' offset(s) in this keyform.');
  const r1 = el('div', undefined, 'row');
  r1.append(button('Copy', () => { clipboard = { pose: C.clone(k.pose), from: o.id }; toast('Keyform copied'); }, '', 'Ctrl+C'),
    button('Paste', () => { if (!clipboard) return toast('Copy a keyform first', 'warning'); change('Keyform pasted', () => { const src = byId(clipboard.from); const pose = C.clone(clipboard.pose); if (src && src !== o && (src.mesh?.vertices.length !== o.mesh?.vertices.length || !!src.grid !== !!o.grid)) pose.vertices = {}; k.pose = pose; markEdited(o, b); }); }, '', 'Ctrl+V'),
    button('Reset', () => change('Keyform reset to rest', () => { C.resetPose(k); markEdited(o, b); })));
  const r2 = el('div', undefined, 'row'), cp = C.counterpart(model, o);
  r2.append(button('Mirror here', () => change('Keyform mirrored', () => { k.pose = C.mirrorPose(k.pose, o, o); markEdited(o, b); }), '', 'Flip this keyform horizontally'));
  if (cp) r2.append(button('Mirror → ' + cp.name, () => change('Mirrored to ' + cp.name, () => {
    const ids = C.bindingParams(b), ps = ids.map(id => param(id)), mv = C.keyValues(b, k);
    const tk = ids.length === 2 ? C.addKey2D(cp, ps, mv) : C.addKey(cp, ps[0], mv[0]); tk.pose = C.mirrorPose(k.pose, o, cp);
  }), '', 'Write the mirrored keyform onto the left/right counterpart'));
  r2.append(button('Delete key', () => change('Key deleted', () => { if (C.isNeutralKey(model, b, k) && b.keys.length > 1) throw Error('The neutral key is protected. Delete the other keys first or delete the binding.'); b.keys.splice(b.keys.indexOf(k), 1); if (!b.keys.length) o.bindings.splice(o.bindings.indexOf(b), 1); editKey = false; }), 'danger'));
  box.append(r1, r2);
  note(box, o.mesh ? 'Mesh mode + editing: drag vertices (or use Brush) to sculpt this keyform.' : o.type === 'warp' ? 'Deformer mode + editing: drag lattice points to sculpt this keyform.' : 'Type deltas above, or edit child meshes.');
}

// ---------------------------------------------------------------------------
// Banner, checks, refresh
// ---------------------------------------------------------------------------
function banner() {
  const b = $('mode-banner'), k = editKey ? activeKey() : null, tb = targetBinding();
  if (k && tb) {
    b.className = 'banner key';
    b.textContent = '✎ Editing KEYFORM of ' + byId(keyTarget.objId)?.name + ' · ' + C.bindingParams(tb).map((id, i) => pname(id) + ' = ' + round(C.keyValues(tb, k)[i])).join(', ') + '   (K or Esc to stop)';
  } else if (mode === 'preview') { b.className = 'banner preview'; b.textContent = 'Preview · move sliders to test keyforms · click the character to select'; }
  else { b.className = 'banner rest'; b.textContent = 'Editing REST POSE · ' + (mode === 'mesh' ? 'vertex moves slide the mesh over the artwork (no visual change at rest)' : 'pivots and lattice size') + (atDefault() ? '' : ' · ⚠ parameters are not at default'); }
}
function checks() {
  const list = $('warnings'); list.replaceChildren(); if (!model) return;
  const r = C.validate(model), items = [];
  for (const e of r.errors) items.push(['error', e]);
  for (const t of missingTextures) items.push(['error', 'Missing texture ' + t + ' (shown as a checkerboard). Restore the file from the original export.']);
  for (const i of MESH.validateMeshes(model)) items.push([i.level, i.text]);
  for (const w of r.warnings) items.push(['note', w]);
  for (const n of migrationNotes.filter(n => !n.startsWith('Added parameter'))) items.push(['note', 'Migration: ' + n]);
  if (!items.length) items.push(['note', 'No problems found.']);
  for (const [lvl, t] of items) list.append(el('li', t, lvl));
  const n = items.filter(i => i[0] === 'error' || i[0] === 'warning').length; $('check-count').textContent = n ? String(n) : '';
  $('stats').textContent = r.layers + ' layers · ' + r.triangles + ' triangles · ' + model.deformers.length + ' deformers';
}
function refresh() { if (!model) return; tree(); inspector(); params(); keyPanel(); banner(); checks(); historyButtons(); requestDraw(); }

// ---------------------------------------------------------------------------
// Modes & tools
// ---------------------------------------------------------------------------
function setMode(m, silent) {
  mode = m; document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === m));
  $('mesh-tools').hidden = m !== 'mesh'; vsel.clear();
  $('hint').textContent = { preview: 'Click to select · drag empty space for box selection (Alt: lasso) · middle/Shift-drag to pan', mesh: 'Drag vertices · drag empty space to box-select (Alt: lasso) · Ctrl adds · right-click for vertex actions', deformer: 'Drag the pivot crosshair · in a warp keyform, drag lattice points' }[m];
  if (!silent) { banner(); inspector(); requestDraw(); }
}
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
function setTool(t) { tool = t; document.querySelectorAll('[data-tool]').forEach(x => x.classList.toggle('active', x.dataset.tool === t)); requestDraw(); }
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
const meshLayer = () => { const o = obj(); if (!o?.mesh) { toast('Select a mesh layer first', 'warning'); return null; } return o; };
function deleteVertices() {
  const o = meshLayer(); if (!o || !vsel.size) return;
  if (!atDefault() || editKey) return toast('Reset the pose and stop key editing before changing topology', 'warning');
  change('Deleted ' + vsel.size + ' vertex/vertices', () => { for (const i of [...vsel].sort((a, b) => b - a)) MESH.removeVertex(o, i); o.mesh.userEdited = true; vsel.clear(); });
}
$('delete-vertex').onclick = deleteVertices;
$('subdivide').onclick = () => { const o = meshLayer(); if (!o) return; if (!vsel.size) return toast('Select vertices to subdivide around', 'warning'); change('Subdivided', () => { const added = MESH.subdivide(o, [...vsel]); o.mesh.userEdited = true; added.forEach(i => vsel.add(i)); }); };
$('flip-edge').onclick = () => { const o = meshLayer(); if (!o) return; if (vsel.size !== 2) return toast('Select exactly the two vertices of an edge', 'warning'); const [a, b] = [...vsel]; change('Edge flipped', () => { MESH.flipEdge(o, a, b); o.mesh.userEdited = true; }); };
$('pin').onclick = () => { const o = meshLayer(); if (!o || !vsel.size) return; const pin = new Set(o.mesh.pinned || []), allPinned = [...vsel].every(i => pin.has(i)); change(allPinned ? 'Unpinned' : 'Pinned (brush and soft moves skip pinned vertices)', () => { for (const i of vsel) allPinned ? pin.delete(i) : pin.add(i); o.mesh.pinned = [...pin].sort((a, b) => a - b); }); };
$('remesh').onclick = async () => {
  const o = meshLayer(); if (!o) return;
  const manual = o.bindings.some(b => !b.generated && b.keys.some(k => Object.keys(k.pose.vertices || {}).length));
  if(o.mesh.weights?.length&&!confirm('Remeshing clears weights. Continue?'))return;
  const r = await form('Remesh ' + o.name, [{ key: 'spacing', label: 'Spacing (px, smaller = denser)', value: round(o.mesh.spacing || 32), type: 'number' }], { note: manual ? '⚠ This layer has manual vertex keyforms. Remeshing resets all of its vertex offsets.' : 'Contour-following mesh from the alpha channel. Vertex offsets in keyforms are reset (re-run Auto Rig to regenerate automatic ones).' });
  if (!r) return; const a = alphaOf(o); if (!a) return toast('Texture pixels unavailable for this layer', 'error');
  change('Remeshed', () => { const s = +r.spacing; if (!(s >= 3 && s <= 256)) throw Error('Spacing must be 3–256'); o.mesh = MESH.meshFromAlpha(o.w, o.h, a.rgba, s); for (const b of o.bindings) for (const k of b.keys) k.pose.vertices = {}; vsel.clear(); return 'Remeshed: ' + o.mesh.vertices.length / 2 + ' vertices'; });
};
function toggleSolo(ids) { solo = solo && ids.every(id => solo.has(id)) ? null : new Set(ids.flatMap(id => { const o = byId(id); return o?.mesh ? [id] : model.layers.filter(l => C.descendantsOf(model, id).has(l.parentId)).map(l => l.id); })); toast(solo ? 'Solo on (Alt+click the eye again or press Shift+S to clear)' : 'Solo off'); requestDraw(); }

async function newDeformer(type, children) {
  if (!model) return;
  const sel = children || [...selection].map(byId).filter(o => o && o.id !== 'root');
  const r = await form(type === 'warp' ? 'New warp deformer' : 'New rotation deformer', [{ key: 'name', label: 'Name', value: type === 'warp' ? 'Warp' : 'Rotation' }, ...(type === 'warp' ? [{ key: 'cols', label: 'Columns', value: 4, type: 'number' }, { key: 'rows', label: 'Rows', value: 4, type: 'number' }] : [])], { note: sel.length ? 'The ' + sel.length + ' selected object(s) become its children (placement kept).' : 'Select objects first to wrap them; otherwise it is added under the selection\'s parent.' });
  if (!r) return;
  change('Deformer created', () => {
    const first = sel[0], parentId = first ? (first.parentId || 'root') : 'root', id = uid(type === 'warp' ? 'warp' : 'rot');
    const ev = C.evaluate(model), pts = [];
    for (const o of sel) for (const l of o.mesh ? [o] : model.layers.filter(l => C.descendantsOf(model, o.id).has(l.parentId))) { const e = ev.get(l.id); for (let i = 0; i < e.positions.length; i += 2) pts.push([l.x + l.mesh.vertices[i], l.y + l.mesh.vertices[i + 1]]); }
    const bx = pts.length ? { x: Math.min(...pts.map(p => p[0])), y: Math.min(...pts.map(p => p[1])) } : { x: model.width / 4, y: model.height / 4 };
    const bb = pts.length ? { ...bx, w: Math.max(...pts.map(p => p[0])) - bx.x, h: Math.max(...pts.map(p => p[1])) - bx.y } : { ...bx, w: model.width / 2, h: model.height / 2 };
    const pad = Math.max(bb.w, bb.h) * .05;
    const op = { op: 'addDeformer', id, name: r.name.trim() || id, type, parentId, pivot: { x: bb.x + bb.w / 2, y: bb.y + bb.h / 2 }, children: sel.map(o => o.id) };
    if (type === 'warp') op.grid = { x: bb.x - pad, y: bb.y - pad, w: bb.w + pad * 2, h: bb.h + pad * 2, cols: Math.round(+r.cols) || 4, rows: Math.round(+r.rows) || 4 };
    model = OPS.apply(model, [op]).model; selection = new Set([id]); primary = id;
  });
}
$('new-deformer').onclick = () => newDeformer('rotation');
$('new-warp').onclick = () => newDeformer('warp');

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------
function baseScale() { return Math.max(.01, Math.min((overlay.clientWidth - 30) / model.width, (overlay.clientHeight - 30) / model.height)); }
function zoomBy(f, cx, cy) {
  if (!model) return; const w = overlay.clientWidth, h = overlay.clientHeight; cx ??= w / 2; cy ??= h / 2;
  const prev = view.scale, oldX = view.dx, oldY = view.dy; zoom = Math.min(40, Math.max(.2, zoom * f));
  const ns = baseScale() * zoom; panX = cx - (cx - oldX) * ns / prev - (w - model.width * ns) / 2; panY = cy - (cy - oldY) * ns / prev - (h - model.height * ns) / 2; requestDraw();
}
$('zoom-in').onclick = () => zoomBy(1.25); $('zoom-out').onclick = () => zoomBy(.8);
$('fit').onclick = () => { zoom = 1; panX = panY = 0; requestDraw(); };
function worldBounds(ids) {
  const ev = evaluated || C.evaluate(model, values); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const id of ids) {
    const o = byId(id); if (!o) continue;
    const ls = o.mesh ? [o] : model.layers.filter(l => C.descendantsOf(model, id).has(l.parentId));
    for (const l of ls) { const p = ev.get(l.id).positions; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } }
    if (o.grid) { x0 = Math.min(x0, o.grid.x); y0 = Math.min(y0, o.grid.y); x1 = Math.max(x1, o.grid.x + o.grid.w); y1 = Math.max(y1, o.grid.y + o.grid.h); }
  }
  return x0 < x1 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
function fitObjects(ids) {
  const b = worldBounds(ids); if (!b) return toast('Nothing to fit', 'warning');
  const w = overlay.clientWidth, h = overlay.clientHeight, s = Math.min((w - 80) / Math.max(b.w, 8), (h - 80) / Math.max(b.h, 8));
  zoom = Math.min(40, Math.max(.2, s / baseScale())); const ns = baseScale() * zoom;
  panX = w / 2 - (b.x + b.w / 2) * ns - (w - model.width * ns) / 2; panY = h / 2 - (b.y + b.h / 2) * ns - (h - model.height * ns) / 2; requestDraw();
}
$('fit-selected').onclick = () => fitObjects([...selection]);
overlay.addEventListener('wheel', e => { e.preventDefault(); const [x, y] = evt(e); zoomBy(Math.exp(-e.deltaY * .0012), x, y); }, { passive: false });
// Editor physics preview: the same springs as Live, driven by the slider values.
const physics = { state: new Map(), last: 0 };
function physicsValues(v) {
  if (!$('physics')?.checked || mode !== 'preview' || editKey || !globalThis.Motion) { physics.state.clear(); physics.last = 0; return v; }
  const now = performance.now(), dt = physics.last ? Math.min(.05, (now - physics.last) / 1000) : 1 / 60; physics.last = now;
  const groups = Motion.effectiveGroups(model.live?.groups), out = { ...v };
  const par = id => model.parameters.find(p => p.id === id), span = id => { const p = par(id); return p ? (p.max - p.min) / 2 : 0; };
  let moving = false;
  for (const g of groups) {
    if (!g.enabled) continue;
    const ins = String(g.input).split(',').map(s => s.trim()).filter(span); if (!ins.length) continue;
    const key = g.name + '|' + g.outputs; if (!physics.state.has(key)) physics.state.set(key, { y: 0, v: 0 });
    const st = physics.state.get(key), y = Motion.spring(st, g.gain * ins.reduce((s, id) => s + (v[id] ?? 0) / span(id), 0), g, dt, now / 1000);
    if (Math.abs(st.y) > 1e-3 || Math.abs(st.v) > 1e-3) moving = true;
    for (const id of String(g.outputs).split(',').map(s => s.trim())) { const p = par(id); if (p) out[id] = Math.max(p.min, Math.min(p.max, (out[id] ?? p.defaultValue) + y * span(id))); }
  }
  if (moving) requestDraw(); else physics.last = 0;
  return out;
}
function requestDraw() { if (!pending) { pending = true; requestAnimationFrame(draw); } }
const screen = (x, y) => [x * view.scale + view.dx, y * view.scale + view.dy];
const docPoint = (x, y) => [(x - view.dx) / view.scale, (y - view.dy) / view.scale];
function evt(e) { const r = overlay.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
﻿// Skinning weights are sparse. The remaining influence belongs to the original parent.
const weightPanel=el('details',null,'section weightTools')
$('right').prepend(weightPanel)
const brush={id:'',mode:'Paint',size:55,strength:.4,falloff:1,mirror:false,value:.5}
let copiedWeights,stroke
function weightControls(){
 weightPanel.replaceChildren(el('summary','Skin weights'))
 const o=obj()
 if(!o?.mesh||!model.deformers.length){note(weightPanel,'Select a mesh layer with available deformers.');return}
 const m=o.mesh,locks=m.weightLocks||[]
 const choices=model.deformers.filter(d=>d.id!==o.parentId)
 if(!choices.length){note(weightPanel,'Add another deformer to blend with this parent.');return}
 if(!choices.some(d=>d.id===brush.id))brush.id=choices[0].id
 const select=el('select')
 for(const d of choices)select.add(new Option(d.name||d.id,d.id))
 select.value=brush.id;select.onchange=()=>{brush.id=select.value;weightControls();requestDraw()}
 weightPanel.append(select,button(locks.includes(brush.id)?'Unlock':'Lock',()=>change('Influence lock',()=>{m.weightLocks=locks.includes(brush.id)?locks.filter(id=>id!==brush.id):[...locks,brush.id]})))
 const pick=el('select')
 for(const k of ['Paint','Erase','Smooth'])pick.add(new Option(k,k))
 pick.value=brush.mode;pick.onchange=()=>brush.mode=pick.value;weightPanel.append(pick)
 for(const [k,min,max] of [['size',1,500],['strength',0,1],['falloff',0,5],['value',0,1]]){
 const row=el('label',k),n=el('input');n.type='number';n.step=.05;n.value=brush[k];n.onchange=()=>n.value=brush[k]=Motion.clamp(+n.value,min,max);row.append(n);weightPanel.append(row)
 }
 weightPanel.append(button(brush.mirror?'Mirror on':'Mirror off',()=>{brush.mirror=!brush.mirror;weightControls()}),
 button('Set selected',()=>{if(!vsel.size)return toast('Select vertices in Mesh mode first','warning');change('Weights set',()=>vsel.forEach(i=>setWeight(m,i,brush.value)))}),
 button('Auto blend',()=>change('Distance blend',()=>{
 const a=byId(brush.id).pivot,b=byId(o.parentId)?.pivot||o.pivot
 for(let i=0;i<m.vertices.length/2;i++){
 const dist=p=>Math.hypot(m.vertices[i*2]+o.x-p.x,m.vertices[i*2+1]+o.y-p.y)
 setWeight(m,i,dist(b)/(dist(a)+dist(b)||1))
 }
 })),button('Copy',()=>{copiedWeights=[m.vertices.length,structuredClone(m.weights||[])];toast('Weights copied')}),
 button('Paste',()=>{if(copiedWeights?.[0]!==m.vertices.length)return toast('Copy a matching vertex count first','warning')
 if(locks.length)return toast('Unlock influences before replacing weights','warning')
 change('Weights pasted',()=>{m.weights=structuredClone(copiedWeights[1])})}),
 button('Reset',()=>{if(!locks.length&&confirm('Clear all weights on this layer?'))change('Weights cleared',()=>{delete m.weights})}))
 note(weightPanel,'Open in Mesh mode to paint. Blue = parent, red = chosen influence. Close to edit vertices.')
}
weightPanel.ontoggle=requestDraw
function setWeight(m,i,x){
 const id=brush.id,locks=m.weightLocks||[]
 if(locks.includes(id))return
 const w=(m.weights??=[])[i]??={}
 const fixed=locks.reduce((s,k)=>s+(w[k]||0),0)
 w[id]=Motion.clamp(x,0,1-fixed)
 const others=Object.keys(w).filter(k=>k!==id&&!locks.includes(k)),sum=others.reduce((s,k)=>s+w[k],0)
 if(sum>1-fixed-w[id])for(const k of others)w[k]*=(1-fixed-w[id])/sum
}
function paintWeight(e){
 const [x,y]=evt(e),o=stroke.o,m=o.mesh,p=evaluated.get(o.id).positions
 const mid=screen(o.x+o.w/2,0)[0],old=Array.from({length:p.length/2},(_,i)=>m.weights?.[i]?.[brush.id]||0)
 old.forEach((v,i)=>{
 const [a,b]=screen(p[i*2],p[i*2+1])
 const d=Math.min(Math.hypot(x-a,y-b),brush.mirror?Math.hypot(2*mid-x-a,y-b):Infinity)
 if(d>brush.size)return
 let target=brush.mode==='Paint'?1:0
 if(brush.mode==='Smooth'){
 const adj=new Set([i])
 for(let j=0;j<m.indices.length;j+=3){const tri=m.indices.slice(j,j+3);if(tri.includes(i))tri.forEach(k=>adj.add(k))}
 target=[...adj].reduce((s,k)=>s+old[k],0)/adj.size
 }
 setWeight(m,i,v+(target-v)*brush.strength*(1-d/brush.size)**brush.falloff)
 })
 requestDraw()
}
for(const type of ['pointerdown','pointermove','pointerup','pointercancel'])overlay.addEventListener(type,e=>{
 if(type==='pointerdown'&&e.button===0&&weightPanel.open&&mode==='mesh'&&obj()?.mesh&&byId(brush.id)){
 stroke={before:snapshot(),o:obj()};overlay.setPointerCapture(e.pointerId)
 }
 if(!stroke)return
 e.stopImmediatePropagation()
 if(type==='pointerdown'||type==='pointermove')paintWeight(e)
 else{if(snapshot()!==stroke.before)pushUndo(stroke.before);stroke=null;refresh()}
},true)

const live=createLive({button,el,toast,dirty:()=>setDirty(true),draw,model:()=>model,values:()=>values,neutral:()=>{values=defaults();params()},canvas,overlay})
const lab=rigLab({model:()=>model,button,el,change,fitObjects,screen,docPoint,evt,overlay,ctx,requestDraw,missing:()=>missingTextures,live})
function draw() {
  pending = false; if (!model || !render) return;
  if(live.on){
 try{
 const o=live.output,{width:w,height:h}=o
 const size=(W,H)=>{if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H}}
 const pose=live.frame(performance.now()),scale=Math.min(w/model.width,h/model.height)
 const f=pose.follow; if(pose.values.headZ!=null)pose.values.headZ*=pose.neck
 const deformers=model.deformers.map(d=>{
 if(d.id!=='group-upperBody')return d
 const a=d.transform||{}
 return {...d,transform:{...a,rotation:(a.rotation||0)+f.bodyX*4,ty:(a.ty||0)-f.bodyY*model.height*.025}}
 })
 const scene={...model,deformers,layers:pose.layersForDraw.map(l=>Object.hasOwn(pose.layers,l.id)?{...l,hidden:false,opacity:pose.layers[l.id]}:l)}
 const z=scale*(1+f.depth*.1),dx=(w-model.width*z)/2+w*f.positionX*.05,dy=(h-model.height*z)/2+h*f.positionY*.05
 const ev=C.evaluate(scene,pose.values),opts={maskFade:pose.maskFade}
 if(live.streaming)live.sendFrame(scene,ev,{scale:z,dx,dy},opts,id=>images.get(id))
 // Preview at screen resolution: zoom is applied while rendering, not by stretching pixels.
 const t=live.target,dpr=devicePixelRatio||1,cw=t.clientWidth,ch=t.clientHeight
 if(cw>0&&ch>0){
  const W=Math.round(cw*dpr),H=Math.round(ch*dpr),v=live.view(),k=v.zoom*Math.min(cw/w,ch/h)
  const cx=cw/2+v.x,cy=ch/2+v.y,px=dpr*(cx+k*o.x),py=dpr*(cy+k*o.y),K=dpr*k*o.scale
  live.map={s:K*z/dpr,ox:(px+K*(dx-w/2))/dpr,oy:(py+K*(dy-h/2))/dpr}
  size(W,H);render.draw(scene,ev,{scale:K*z,dx:px+K*(dx-w/2),dy:py+K*(dy-h/2)},W,H,opts)
  live.paintPreview(canvas,{dpr,cx,cy,k,px,py})
 }}catch(e){console.error(e);live.toggle();toast(e.message,"error",8000)}return
 }
 const w = overlay.clientWidth, h = overlay.clientHeight; if (w < 1 || h < 1) return; const dpr = devicePixelRatio || 1;
  for (const c of [canvas, overlay]) { const a = Math.round(w * dpr), b = Math.round(h * dpr); if (c.width !== a || c.height !== b) { c.width = a; c.height = b; } }
  view.scale = baseScale() * zoom; view.dx = (w - model.width * view.scale) / 2 + panX; view.dy = (h - model.height * view.scale) / 2 + panY; $('zoom').textContent = Math.round(zoom * 100) + '%';
  const [testScene,testPose]=lab.scene(model,physicsValues(values));try { evaluated = C.evaluate(testScene,testPose); } catch (e) { toast(e.message, 'error'); return; }
  render.draw(testScene, evaluated, view, w, h, { solo });
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  if(lab.paint(evaluated))return;
  const keyMode = editKey && activeKey();
  // Selection outlines (boundary edges) for selected layers / deformer contents.
  ctx.lineWidth = 1.5;
  for (const id of selection) {
    const o = byId(id); if (!o) continue;
    const ls = o.mesh ? [o] : model.layers.filter(l => C.descendantsOf(model, id).has(l.parentId) && !l.hidden);
    ctx.strokeStyle = o.mesh ? (keyMode ? '#f2c48eaa' : '#baa9eeaa') : '#baa9ee55';
    for (const l of ls.slice(0, 80)) outline(l);
    if (!o.mesh || mode !== 'preview') pivotGizmo(o, mode === 'deformer' && id === primary);
  }
  const o = obj();
  if (o && mode === 'mesh' && o.mesh) meshOverlay(o, keyMode);
  if (o && mode === 'deformer' && o.type === 'warp') latticeOverlay(o, keyMode);
  if(o?.mesh&&mode==='mesh'&&weightPanel.open){
 const p=evaluated.get(o.id).positions
 for(let i=0;i<p.length/2;i++){
 const a=o.mesh.weights?.[i]?.[brush.id]||0
 ctx.fillStyle='hsl('+220*(1-a)+' 95% 60%)'
 ctx.beginPath();ctx.arc(...screen(p[i*2],p[i*2+1]),4,0,Math.PI*2);ctx.fill()
 }
 }
 if (drag?.box) { ctx.strokeStyle = '#ffffffcc'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1; ctx.strokeRect(drag.box[0], drag.box[1], drag.box[2] - drag.box[0], drag.box[3] - drag.box[1]); ctx.setLineDash([]); }
  if (drag?.lasso) { ctx.strokeStyle = '#ffffffcc'; ctx.setLineDash([4, 3]); ctx.beginPath(); drag.lasso.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p)); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]); }
  if (mode === 'mesh' && tool === 'brush' && hover) { ctx.strokeStyle = '#ffda83'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(hover[0], hover[1], brushRadius(), 0, Math.PI * 2); ctx.stroke(); }
}
let hover = null;
const brushRadius = () => Math.max(5, Math.min(400, +$('brush-radius').value || 60));
function outline(l) {
  const e = evaluated.get(l.id), ix = l.mesh.indices, count = new Map();
  for (let k = 0; k < ix.length; k += 3) for (let j = 0; j < 3; j++) { const a = ix[k + j], b = ix[k + (j + 1) % 3], key = a < b ? a + ',' + b : b + ',' + a; count.set(key, (count.get(key) || 0) + 1); }
  ctx.beginPath();
  for (const [key, c] of count) { if (c !== 1) continue; const [a, b] = key.split(',').map(Number); ctx.moveTo(...screen(e.positions[a * 2], e.positions[a * 2 + 1])); ctx.lineTo(...screen(e.positions[b * 2], e.positions[b * 2 + 1])); }
  ctx.stroke();
}
function pivotGizmo(o, big) {
  const e = evaluated.get(o.id), p = screen(...e.map(o.pivot.x, o.pivot.y)), r = big ? 15 : 7;
  ctx.strokeStyle = big ? '#ffd58a' : '#ffd58a99'; ctx.lineWidth = big ? 2 : 1; ctx.beginPath(); ctx.moveTo(p[0] - r, p[1]); ctx.lineTo(p[0] + r, p[1]); ctx.moveTo(p[0], p[1] - r); ctx.lineTo(p[0], p[1] + r); ctx.stroke();
  ctx.beginPath(); ctx.arc(...p, big ? 8 : 4, 0, Math.PI * 2); ctx.stroke();
}
function meshOverlay(o, keyMode) {
  const e = evaluated.get(o.id), pos = e.positions, n = pos.length / 2, pin = new Set(o.mesh.pinned || []);
  ctx.strokeStyle = keyMode ? '#f2c48e88' : '#e3beff88'; ctx.lineWidth = .8; ctx.beginPath();
  const ix = o.mesh.indices;
  for (let k = 0; k < ix.length; k += 3) { const a = screen(pos[ix[k] * 2], pos[ix[k] * 2 + 1]), b = screen(pos[ix[k + 1] * 2], pos[ix[k + 1] * 2 + 1]), c = screen(pos[ix[k + 2] * 2], pos[ix[k + 2] * 2 + 1]); ctx.moveTo(...a); ctx.lineTo(...b); ctx.lineTo(...c); ctx.closePath(); }
  ctx.stroke();
  for (let i = 0; i < n; i++) {
    const [x, y] = screen(pos[i * 2], pos[i * 2 + 1]), s = vsel.has(i);
    ctx.fillStyle = s ? '#ffda83' : pin.has(i) ? '#f19a9a' : keyMode ? '#f2c48e' : '#e3beff';
    if (pin.has(i)) ctx.fillRect(x - 3, y - 3, 6, 6); else { ctx.beginPath(); ctx.arc(x, y, s ? 4.2 : 2.4, 0, Math.PI * 2); ctx.fill(); }
  }
}
function latticeOverlay(o, keyMode) {
  const e = evaluated.get(o.id), g = o.grid, c = g.cols + 1, pts = e.lattice, sp = i => screen(...e.parentMap(pts[i * 2], pts[i * 2 + 1]));
  ctx.strokeStyle = keyMode ? '#f2c48ecc' : '#9fd8b0aa'; ctx.lineWidth = 1; ctx.beginPath();
  for (let j = 0; j <= g.rows; j++) for (let i = 0; i <= g.cols; i++) { const p = sp(j * c + i); if (i < g.cols) { ctx.moveTo(...p); ctx.lineTo(...sp(j * c + i + 1)); } if (j < g.rows) { ctx.moveTo(...p); ctx.lineTo(...sp((j + 1) * c + i)); } }
  ctx.stroke();
  for (let i = 0; i < pts.length / 2; i++) { const p = sp(i); ctx.fillStyle = vsel.has(i) ? '#ffda83' : keyMode ? '#f2c48e' : '#9fd8b0'; ctx.fillRect(p[0] - 3, p[1] - 3, 6, 6); }
}

// ---------------------------------------------------------------------------
// Picking
// ---------------------------------------------------------------------------
function hitLayer(dx, dy) {
  for (let li = model.layers.length - 1; li >= 0; li--) {
    const l = model.layers[li]; if (l.hidden || l.locked || (solo && !solo.has(l.id))) continue;
    const e = evaluated.get(l.id); if (!e || l.opacity * e.opacity <= .02) continue;
    const p = e.positions, ix = l.mesh.indices, a = alphaOf(l);
    for (let k = 0; k < ix.length; k += 3) {
      const A = [p[ix[k] * 2], p[ix[k] * 2 + 1]], B = [p[ix[k + 1] * 2], p[ix[k + 1] * 2 + 1]], Cc = [p[ix[k + 2] * 2], p[ix[k + 2] * 2 + 1]];
      if (dx < Math.min(A[0], B[0], Cc[0]) || dx > Math.max(A[0], B[0], Cc[0]) || dy < Math.min(A[1], B[1], Cc[1]) || dy > Math.max(A[1], B[1], Cc[1])) continue;
      const w = MESH.bary(A, B, Cc, [dx, dy]); if (!w || w.some(v => v < -1e-6)) continue;
      if (!a) return l;
      const uv = l.mesh.uvs, u = uv[ix[k] * 2] * w[0] + uv[ix[k + 1] * 2] * w[1] + uv[ix[k + 2] * 2] * w[2], v = uv[ix[k] * 2 + 1] * w[0] + uv[ix[k + 1] * 2 + 1] * w[1] + uv[ix[k + 2] * 2 + 1] * w[2];
      const px = Math.min(l.w - 1, Math.max(0, Math.floor(u * l.w))), py = Math.min(l.h - 1, Math.max(0, Math.floor(v * l.h)));
      if (a.rgba[(py * l.w + px) * 4 + 3] > 24) return l;
    }
  }
  return null;
}
function nearestVertex(o, x, y, radius = 9) {
  const p = evaluated.get(o.id).positions; let best = -1, bd = radius;
  for (let i = 0; i < p.length / 2; i++) { const s = screen(p[i * 2], p[i * 2 + 1]), d = Math.hypot(s[0] - x, s[1] - y); if (d < bd) { bd = d; best = i; } }
  return best;
}
function nearestLattice(o, x, y, radius = 10) {
  const e = evaluated.get(o.id), pts = e.lattice; let best = -1, bd = radius;
  for (let i = 0; i < pts.length / 2; i++) { const s = screen(...e.parentMap(pts[i * 2], pts[i * 2 + 1])), d = Math.hypot(s[0] - x, s[1] - y); if (d < bd) { bd = d; best = i; } }
  return best;
}
function inPoly(poly, x, y) { return MESH.pointInPoly(poly, x, y); }

// ---------------------------------------------------------------------------
// Pointer interaction
// ---------------------------------------------------------------------------
// Local (pre-deformation) delta for a world delta at a layer vertex, via the local Jacobian.
function layerJacobianInv(l, e, i) {
  const lx = e.local[i * 2], ly = e.local[i * 2 + 1], J = C.affineAt(e.map, l.x + lx, l.y + ly, .5);
  return C.inverse([J[0], J[1], J[2], J[3], 0, 0]);
}
// Auto-key: with sliders moved off their defaults, a drag creates (or reuses) the keyform at
// those slider values instead of resetting the pose, as in a keyframe animation tool.
function autoKey(o) {
  if (editKey || atDefault() || !$('autokey').checked) return false;
  const off = model.parameters.filter(p => Math.abs(values[p.id] - p.defaultValue) > 1e-9);
  if (off.length > 2) { toast('Auto-key works with one or two moved sliders (' + off.length + ' are moved). Double-click a slider to reset it.', 'warning', 6000); return false; }
  let ps = off;
  if (ps.length === 2) { const ex = o.bindings.find(b => b.parameterIds && ps.every(p => b.parameterIds.includes(p.id))); if (ex) ps = ex.parameterIds.map(id => param(id)); }
  if (ps.length === 1) C.addKey(o, ps[0], values[ps[0].id]); else C.addKey2D(o, ps, ps.map(p => values[p.id]));
  keyTarget = { objId: o.id, sig: ps.map(p => p.id).join('×') }; editKey = true;
  toast('Auto-key: new keyform for ' + o.name + ' at ' + ps.map(p => p.name + ' = ' + round(values[p.id])).join(', '));
  return true;
}
function beginVertexDrag(o, x, y, weights) {
  const before = snapshot(); if (autoKey(o)) { evaluated = C.evaluate(model, values); keyPanel(); banner(); }
  const e = evaluated.get(o.id), k = editKey ? activeKey() : null, b = k ? targetBinding() : null;
  if (editKey && (!k || keyTarget.objId !== o.id)) { toast('This keyform belongs to another object; stop key editing (K) first', 'warning'); return null; }
  if (!editKey && !atDefault()) { values = defaults(); params(); toast('Pose reset so you edit the rest mesh', 'warning'); evaluated = C.evaluate(model, values); }
  const ev = evaluated.get(o.id), items = [];
  for (const [i, w] of weights) { const inv = layerJacobianInv(o, ev, i); if (!inv) continue; items.push({ o, i, w, inv, orig: k ? [...(k.pose.vertices?.[i] || [0, 0])] : [o.mesh.vertices[i * 2], o.mesh.vertices[i * 2 + 1]] }); }
  // Symmetry: mirror onto the counterpart layer (nearest mirrored vertex).
  const cp = $('symmetry').checked ? C.counterpart(model, o) : null;
  if (cp?.mesh) {
    const ce = evaluated.get(cp.id), ck = k ? (() => { const ids = C.bindingParams(b), ps = ids.map(id => param(id)), mv = C.keyValues(b, k); return ids.length === 2 ? C.addKey2D(cp, ps, mv) : C.addKey(cp, ps[0], mv[0]); })() : null;
    const axis = (o.x + o.w / 2 + cp.x + cp.w / 2) / 2;
    for (const it of [...items]) {
      const wx = 2 * axis - (o.x + o.mesh.vertices[it.i * 2]), wy = o.y + o.mesh.vertices[it.i * 2 + 1];
      let best = -1, bd = 36; for (let j = 0; j < cp.mesh.vertices.length / 2; j++) { const d = (cp.x + cp.mesh.vertices[j * 2] - wx) ** 2 + (cp.y + cp.mesh.vertices[j * 2 + 1] - wy) ** 2; if (d < bd) { bd = d; best = j; } }
      if (best < 0) continue; const inv = layerJacobianInv(cp, ce, best); if (!inv) continue;
      items.push({ o: cp, i: best, w: it.w, inv, mirror: true, key: ck, orig: ck ? [...(ck.pose.vertices?.[best] || [0, 0])] : [cp.mesh.vertices[best * 2], cp.mesh.vertices[best * 2 + 1]] });
    }
  }
  return { kind: 'vertices', start: docPoint(x, y), items, key: k, binding: b, before, pinned: new Set(o.mesh.pinned || []) };
}
function applyVertexDrag(d, x, y) {
  const now = docPoint(x, y), wx = now[0] - d.start[0], wy = now[1] - d.start[1];
  for (const it of d.items) {
    const sx = it.mirror ? -wx : wx, lx = (it.inv[0] * sx + it.inv[2] * wy) * it.w, ly = (it.inv[1] * sx + it.inv[3] * wy) * it.w;
    const key = it.key || d.key;
    if (key) { key.pose.vertices ||= {}; key.pose.vertices[it.i] = [it.orig[0] + lx, it.orig[1] + ly]; }
    else MESH.moveRestVertex(it.o, it.i, it.orig[0] + lx, it.orig[1] + ly);
  }
}
overlay.addEventListener('pointerdown', e => {
  if (!model || !evaluated) return; $('menu').hidden = true;
  const [x, y] = evt(e), o = obj(), [dx, dy] = docPoint(x, y);
  if (e.button === 1 || (e.button === 0 && (e.shiftKey || spaceDown))) { e.preventDefault(); drag = { pan: true, x, y, px: panX, py: panY }; overlay.setPointerCapture(e.pointerId); return; }
  if (e.button !== 0) return;
  overlay.setPointerCapture(e.pointerId);
  // Deformer mode: pivot and lattice handles.
  if (mode === 'deformer' && o) {
    const ev = evaluated.get(o.id), pv = screen(...ev.map(o.pivot.x, o.pivot.y));
    if (Math.hypot(x - pv[0], y - pv[1]) < 16) { drag = { kind: 'pivot', o, before: snapshot() }; return; }
    if (o.type === 'warp') {
      const li = nearestLattice(o, x, y);
      if (li >= 0) {
        const before = snapshot(); if (!editKey && autoKey(o)) { evaluated = C.evaluate(model, values); keyPanel(); banner(); }
        if (!(editKey && activeKey() && keyTarget.objId === o.id)) { toast('Select a keyform of this warp (Keyforms panel) to sculpt the lattice. The rest lattice is set by its size fields.', 'warning', 5000); drag = null; return; }
        vsel = new Set([li]); const k = activeKey(), rest = C.latticeRest(o.grid), d0 = k.pose.vertices?.[li] || [0, 0];
        const f = (px, py) => ev.parentMap(...C.point(ev.localMatrix, px, py)), J = C.affineAt(f, rest[li * 2] + d0[0], rest[li * 2 + 1] + d0[1], .5);
        drag = { kind: 'lattice', o, i: li, k, inv: C.inverse([J[0], J[1], J[2], J[3], 0, 0]), orig: [...d0], start: [dx, dy], before }; return;
      }
    }
  }
  if (mode === 'mesh' && o?.mesh) {
    if (tool === 'add') {
      if (!atDefault() || editKey) { toast('Reset the pose (Reset pose) and stop key editing before adding vertices', 'warning'); return; }
      const local = C.invertMap(evaluated.get(o.id).map, dx, dy, [dx, dy]);
      change('Vertex added', () => { const i = MESH.splitTriangle(o, local[0] - o.x, local[1] - o.y); o.mesh.userEdited = true; vsel = new Set([i]); }, { quiet: true }); return;
    }
    if (tool === 'brush') {
      const p = evaluated.get(o.id).positions, r = brushRadius() / view.scale, weights = MESH.brushWeights(p, dx, dy, r, o.mesh.pinned);
      if (!weights.size) return; drag = beginVertexDrag(o, x, y, weights); return;
    }
    const vi = nearestVertex(o, x, y);
    if (vi >= 0) {
      if (e.ctrlKey) { vsel.has(vi) ? vsel.delete(vi) : vsel.add(vi); inspector(); requestDraw(); return; }
      if (!vsel.has(vi)) vsel = new Set([vi]);
      drag = beginVertexDrag(o, x, y, [...vsel].map(i => [i, 1])); inspector(); return;
    }
    drag = e.altKey ? { kind: 'select', lasso: [[x, y]], add: e.ctrlKey } : { kind: 'select', box: [x, y, x, y], add: e.ctrlKey }; return;
  }
  // Preview / deformer: click selects, drag on empty space selects by box/lasso.
  const hit = hitLayer(dx, dy);
  if (hit) { pick(hit.id, e.ctrlKey || e.metaKey); drag = null; return; }
  drag = e.altKey ? { kind: 'select', lasso: [[x, y]], add: e.ctrlKey, objects: true } : { kind: 'select', box: [x, y, x, y], add: e.ctrlKey, objects: true };
});
overlay.addEventListener('pointermove', e => {
  const [x, y] = evt(e); hover = [x, y];
  if (!drag) { if (mode === 'mesh' && tool === 'brush') requestDraw(); return; }
  if (drag.pan) { panX = drag.px + x - drag.x; panY = drag.py + y - drag.y; requestDraw(); return; }
  if (drag.kind === 'select') { if (drag.box) { drag.box[2] = x; drag.box[3] = y; } else drag.lasso.push([x, y]); requestDraw(); return; }
  if (drag.kind === 'vertices') { applyVertexDrag(drag, x, y); requestDraw(); return; }
  if (drag.kind === 'pivot') {
    const [dx, dy] = docPoint(x, y), ev = C.evaluate(model, values).get(drag.o.id), p = C.invertMap(ev.map, dx, dy, [drag.o.pivot.x, drag.o.pivot.y]);
    C.movePivot(drag.o, 'x', p[0]); C.movePivot(drag.o, 'y', p[1]); requestDraw(); return;
  }
  if (drag.kind === 'lattice') {
    const [dx, dy] = docPoint(x, y), wx = dx - drag.start[0], wy = dy - drag.start[1];
    drag.k.pose.vertices ||= {}; drag.k.pose.vertices[drag.i] = [drag.orig[0] + drag.inv[0] * wx + drag.inv[2] * wy, drag.orig[1] + drag.inv[1] * wx + drag.inv[3] * wy]; requestDraw();
  }
});
function finishDrag() {
  const d = drag; drag = null; if (!d || d.pan) return;
  if (d.kind === 'select') {
    const poly = d.box ? [[d.box[0], d.box[1]], [d.box[2], d.box[1]], [d.box[2], d.box[3]], [d.box[0], d.box[3]]] : d.lasso;
    const tiny = d.box ? Math.abs(d.box[2] - d.box[0]) + Math.abs(d.box[3] - d.box[1]) < 4 : d.lasso.length < 3;
    if (d.objects) {
      if (tiny) { if (!d.add) pick(null, false); return; }
      const ids = model.layers.filter(l => !l.hidden && !l.locked && (!solo || solo.has(l.id))).filter(l => { const p = evaluated.get(l.id).positions; for (let i = 0; i < p.length; i += 2) if (inPoly(poly, ...screen(p[i], p[i + 1]))) return true; return false; }).map(l => l.id);
      if (!d.add) selection.clear(); ids.forEach(id => selection.add(id)); primary = ids[0] || [...selection][0] || null; vsel.clear(); refresh(); toast(ids.length + ' layer(s) selected'); return;
    }
    const o = obj(); if (!o?.mesh) return; if (!d.add) vsel.clear();
    if (!tiny) { const p = evaluated.get(o.id).positions; for (let i = 0; i < p.length / 2; i++) if (inPoly(poly, ...screen(p[i * 2], p[i * 2 + 1]))) vsel.add(i); }
    inspector(); requestDraw(); return;
  }
  if (d.before === snapshot()) return;
  const o = d.o || obj();
  if (d.kind === 'vertices') { if (d.key) markEdited(o, d.binding); else for (const it of d.items) it.o.mesh.userEdited = true; }
  if (d.kind === 'lattice') markEdited(d.o, targetBinding());
  if (d.kind === 'pivot') markEdited(d.o);
  const r = C.validate(model);
  if (r.errors.length) { model = C.upgrade(JSON.parse(d.before)); toast(r.errors[0], 'error'); refresh(); return; }
  pushUndo(d.before); refresh();
  if (d.kind === 'vertices' && o?.mesh) { const ev = C.evaluate(model, values), inv = MESH.invertedInEvaluation(o, ev.get(o.id)); if (inv) toast(inv + ' triangle(s) are now inverted (folded). Move vertices back or undo.', 'warning', 5000); }
}
overlay.addEventListener('pointerup', finishDrag); overlay.addEventListener('pointercancel', finishDrag);
overlay.addEventListener('pointerleave', () => { hover = null; if (mode === 'mesh' && tool === 'brush') requestDraw(); });
overlay.addEventListener('contextmenu', e => {
  e.preventDefault(); if (!model || !evaluated) return; const [x, y] = evt(e), o = obj();
  if (mode === 'mesh' && o?.mesh) { const vi = nearestVertex(o, x, y); if (vi >= 0 && !vsel.has(vi)) { vsel = new Set([vi]); requestDraw(); } return vertexMenu(e.clientX, e.clientY); }
  const hit = hitLayer(...docPoint(x, y)); if (hit && !selection.has(hit.id)) pick(hit.id, false);
  if (selection.size) objectMenu(e.clientX, e.clientY);
});

// ---------------------------------------------------------------------------
// Context menus
// ---------------------------------------------------------------------------
function showMenu(x, y, items) {
  const m = $('menu'); m.replaceChildren();
  for (const it of items) { if (it === '-') { m.append(el('hr')); continue; } const b = button(it[0], () => { m.hidden = true; it[1](); }); b.disabled = !!it[2]; m.append(b); }
  m.hidden = false; const r = m.getBoundingClientRect(); m.style.left = Math.min(x, innerWidth - r.width - 6) + 'px'; m.style.top = Math.min(y, innerHeight - r.height - 6) + 'px';
}
document.addEventListener('pointerdown', e => { if (!$('menu').contains(e.target)) $('menu').hidden = true; });
function objectMenu(x, y) {
  const o = obj(), ids = [...selection];
  showMenu(x, y, [
    ['✎ Quick Rig this part…', () => quickRig(o), !o || o.id === 'root'], ['Set part (face base, eye, mouth…)…', () => setPart(o), !o?.mesh], '-',
    ['Fit to view', () => fitObjects(ids)], ['Solo', () => toggleSolo(ids)],
    ['Hide', () => change('Hidden', () => ids.map(byId).forEach(o => o?.mesh && (o.hidden = true)))], ['Show', () => change('Shown', () => ids.map(byId).forEach(o => o?.mesh && (o.hidden = false)))],
    ['Lock', () => change('Locked', () => ids.map(byId).forEach(o => o?.mesh && (o.locked = true)))], '-',
    ['Wrap in rotation deformer…', () => newDeformer('rotation')], ['Wrap in warp deformer…', () => newDeformer('warp')],
    ['Edit mesh', () => setMode('mesh'), !o?.mesh], ['Edit pivot / lattice', () => setMode('deformer')], '-',
    ['Delete deformer (children move up)', () => change('Deformer deleted', () => { model = OPS.apply(model, [{ op: 'deleteDeformer', object: o.id }]).model; selection.clear(); primary = null; }), !o || !!o.mesh || o.id === 'root'],
  ]);
}
function vertexMenu(x, y) {
  showMenu(x, y, [
    ['Delete vertices', deleteVertices, !vsel.size], ['Subdivide around selection', () => $('subdivide').click(), !vsel.size], ['Flip edge', () => $('flip-edge').click(), vsel.size !== 2],
    ['Pin / unpin', () => $('pin').click(), !vsel.size], '-', ['Select all vertices', () => { const o = obj(); vsel = new Set(Array.from({ length: o.mesh.vertices.length / 2 }, (_, i) => i)); requestDraw(); }],
    ['Clear selection', () => { vsel.clear(); requestDraw(); }], ['Remesh layer…', () => $('remesh').click()],
  ]);
}

// ---------------------------------------------------------------------------
// Manual rigging helpers: Set part, Quick Rig wizard
// ---------------------------------------------------------------------------
async function setPart(o) {
  if (!o?.mesh) return;
  const cur = AUTO.classifyLayer(model, o), r = await form('Set part · ' + o.name, [
    { key: 'part', label: 'This layer is', type: 'select', options: Object.entries(AUTO.PARTS), value: cur.part },
    { key: 'side', label: 'Side (as seen on screen)', type: 'select', options: [['center', 'Center'], ['viewLeft', 'Screen left'], ['viewRight', 'Screen right']], value: cur.side || 'center' },
  ], { note: 'Tells Auto Rig what this layer is. Use "Face base" for the main face/skin shape. Saved with the project; Auto Rig keeps your choice.' });
  if (!r) return;
  change('', () => { model.settings.layerMapping ||= {}; model.settings.layerMapping[o.id] = { part: r.part, side: r.side }; }, { quiet: true });
  toast(o.name + ' is now "' + AUTO.PARTS[r.part] + '". Run Auto Rig → Regenerate to rig it, or Quick Rig to rig it by hand.', 'ok', 6000);
}
// What to do at a key, in plain words, for the common parameters.
function quickHint(p, v) {
  const up = v > p.defaultValue, id = p.id;
  if (/^blink/.test(id)) return up ? 'Close the eye: drag the upper eyelid down until it meets the lower lid.' : 'Open the eye wider.';
  if (id === 'mouth') return up ? 'Open the mouth: drag the lower lip down. Keep the corners in place.' : 'Close the mouth.';
  if (id === 'mouthForm') return up ? 'Smile: lift the mouth corners up.' : 'Frown: pull the mouth corners down.';
  if (id === 'mouthWidth') return up ? 'Make the mouth wider.' : 'Make the mouth narrower.';
  if (/^vowel/.test(id)) return 'Shape the open mouth for the vowel "' + id.slice(5) + '".';
  if (id === 'headX') return 'Turn the head to the screen-' + (up ? 'right' : 'left') + ': slide the face features that way and squash the far side a little.';
  if (id === 'headY') return 'Look ' + (up ? 'up' : 'down') + ': move the features ' + (up ? 'up' : 'down') + ' and squash the ' + (up ? 'chin' : 'forehead') + ' side.';
  if (id === 'headZ') return 'Tilt the head ' + (up ? 'one way' : 'the other way') + '. Tip: on a rotation deformer, type Δ Rotate in the Keyforms panel.';
  if (id === 'gazeX') return 'Move the iris to the screen-' + (up ? 'right' : 'left') + ', staying inside the eye white.';
  if (id === 'gazeY') return 'Move the iris ' + (up ? 'up' : 'down') + ', staying inside the eye white.';
  if (/^brow.*Y$/.test(id)) return (up ? 'Raise' : 'Lower') + ' the eyebrow.';
  if (/^brow.*(Angle|Form)$/.test(id)) return up ? 'Angry: pull the inner end of the brow down.' : 'Worried: lift the inner end of the brow.';
  if (/breath/i.test(id)) return 'Breathe in: lift the shoulders and chest slightly.';
  return 'Shape the part for ' + p.name + ' = ' + round(v) + '.';
}
// Suggested parameters for a part, best first.
function quickSuggest(part) {
  const m = { upperLid: ['blinkL', 'blinkR'], upperLash: ['blinkL', 'blinkR'], lowerLid: ['blinkL', 'blinkR'], lowerLash: ['blinkL', 'blinkR'], eyeWhite: ['blinkL', 'blinkR'],
    iris: ['gazeX', 'gazeY'], pupil: ['gazeX', 'gazeY'], eyeHighlight: ['gazeX', 'gazeY'], upperLip: ['mouth', 'mouthForm'], lowerLip: ['mouth', 'mouthForm'],
    mouthInterior: ['mouth'], tongue: ['mouth'], upperTeeth: ['mouth'], lowerTeeth: ['mouth'], brow: ['browLY', 'browRY', 'browLForm', 'browRForm'],
    faceBase: ['headX', 'headY', 'headZ'], hairFront: ['headX', 'hairSway'], hairSide: ['headX', 'hairSway'], hairBack: ['headX', 'hairSway'], tail: ['tail'], body: ['breath', 'bodyX'] };
  return (m[part] || []).filter(id => param(id));
}
let wiz = null; // { objId, pid, steps: [values], i }
async function quickRig(o) {
  if (!model) return;
  o ||= obj();
  if (!o || o.id === 'root') return toast('Click a part of the character first (or pick it in the layer list), then Quick Rig.', 'warning', 6000);
  const part = o.mesh ? AUTO.classifyLayer(model, o).part : null, sug = quickSuggest(part);
  const opts = [...sug.map(id => [id, '★ ' + pname(id)]), ...model.parameters.filter(p => !sug.includes(p.id)).map(p => [p.id, p.name]), ['__new', '＋ New parameter…']];
  const r = await form('Quick Rig · ' + o.name, [
    { key: 'pid', label: 'What should this part do?', type: 'select', options: opts, value: sug[0] || paramId },
    { key: 'name', label: 'New parameter name (only for "New parameter")', value: '' },
  ], { note: 'Pick the slider that should move this part. Quick Rig makes the keyforms and walks you through shaping each one; in between, motion is interpolated. ★ = suggested for ' + (part && part !== 'other' ? AUTO.PARTS[part] : 'this part') + '.' });
  if (!r) return;
  let pid = r.pid;
  const ok = change('', () => {
    if (pid === '__new') {
      const name = r.name.trim() || o.name + ' motion';
      pid = 'p_' + name.replace(/[^A-Za-z0-9]+/g, '_').slice(0, 30) + '_' + Math.random().toString(36).slice(2, 6);
      model = OPS.apply(model, [{ op: 'addParameter', id: pid, name, group: 'Custom', min: -1, max: 1, defaultValue: 0 }]).model;
    }
    const p = param(pid), target = byId(o.id);
    for (const v of [p.min, p.max]) if (Math.abs(v - p.defaultValue) > 1e-9) C.addKey(target, p, v);
  }, { quiet: true });
  if (!ok) return;
  const p = param(pid);
  wiz = { objId: o.id, pid, steps: [p.min, p.max].filter(v => Math.abs(v - p.defaultValue) > 1e-9), i: 0 };
  wizStep(0);
}
function wizStep(i) {
  const o = byId(wiz?.objId), p = param(wiz?.pid), b = o && p && C.findBinding(o, p.id);
  if (!b) { wizClose(); return; }
  wiz.i = i; const k = b.keys.find(k => Math.abs(k.value - wiz.steps[i]) < 1e-8);
  if (!k) { wizClose(); return; }
  goToKey(o, b, k); setMode(o.mesh ? 'mesh' : 'deformer'); if (o.mesh) setTool('brush');
  wizPanel();
}
function wizPanel() {
  const box = $('wizard'), o = byId(wiz?.objId), p = param(wiz?.pid);
  if (!o || !p) { box.hidden = true; return; }
  box.replaceChildren(); box.hidden = false;
  const n = wiz.steps.length, v = wiz.steps[wiz.i], dots = el('div', undefined, 'dots');
  for (let j = 0; j < n; j++) dots.append(el('span', '', j < wiz.i ? 'done' : j === wiz.i ? 'now' : ''));
  const how = o.mesh ? 'Drag on the character to sculpt (B: soft brush, S: single points). Tick Symmetry to mirror to the other side.' : o.type === 'warp' ? 'Drag the lattice points.' : 'Use Δ Move / Δ Rotate in the Keyforms panel.';
  box.append(el('h3', '✎ Quick Rig · ' + o.name + ' · ' + p.name), dots,
    el('div', 'Step ' + (wiz.i + 1) + ' of ' + n + ' · ' + p.name + ' = ' + round(v), 'step'),
    el('div', quickHint(p, v), 'do'), el('small', how + ' Ctrl+Z undoes. The rest pose is not changed.'));
  const row = el('div', undefined, 'row');
  if (wiz.i > 0) row.append(button('◀ Back', () => wizStep(wiz.i - 1)));
  row.append(button('▶ Test', () => wizTest(false), '', 'Play the motion from rest to this key and back'));
  row.append(wiz.i < n - 1 ? button('Next ▶', () => wizStep(wiz.i + 1), 'primary') : button('✓ Finish', () => wizTest(true), 'primary'));
  row.append(button('Close', wizClose, '', 'Stop the guide (keyforms you made are kept)'));
  box.append(row);
}
function wizClose() { wiz = null; $('wizard').hidden = true; }
// Sweep the parameter so the user sees the interpolated motion.
function wizTest(finish) {
  const p = param(wiz?.pid); if (!p) return;
  const name = byId(wiz.objId)?.name || 'the part', back = wiz.i;
  editKey = false; setMode('preview'); $('wizard').hidden = true;
  const t0 = performance.now(), T = 2600, seq = [p.defaultValue, ...(finish ? [p.min, p.max] : [wiz.steps[wiz.i]]), p.defaultValue];
  (function tick(now) {
    const u = Math.min(1, (now - t0) / T) * (seq.length - 1), j = Math.min(seq.length - 2, Math.floor(u)), f = u - j, e = f * f * (3 - 2 * f);
    values[p.id] = seq[j] + (seq[j + 1] - seq[j]) * e; params(); requestDraw();
    if (now - t0 < T) return requestAnimationFrame(tick);
    values[p.id] = p.defaultValue; refresh();
    if (finish) { toast('Rigged! ' + p.name + ' now moves ' + name + '. Move its slider to try it, then Save.', 'ok', 7000); wizClose(); }
    else if (wiz) wizStep(back);
  })(t0);
}
$('quick-rig').onclick = () => quickRig();
$('autokey').checked = localStorage.getItem('rs-autokey') !== '0';
$('autokey').onchange = () => { localStorage.setItem('rs-autokey', $('autokey').checked ? '1' : '0'); toast($('autokey').checked ? 'Auto-key on: move a slider, then drag the mesh to key it' : 'Auto-key off: dragging edits the rest pose'); };


// ---------------------------------------------------------------------------
// Forms & dialogs
// ---------------------------------------------------------------------------
function form(title, fields, opts = {}) {
  return new Promise(resolve => {
    const d = $('form-dialog'), body = $('form-body'), inputs = {}; $('form-title').textContent = title; body.replaceChildren(); $('form-error').textContent = '';
    if (opts.note) note(body, opts.note);
    for (const f of fields) {
      const row = el('div', undefined, 'field'), l = el('label', f.label), i = f.type === 'textarea' ? el('textarea') : f.type === 'select' ? el('select') : el('input');
      if (f.type === 'select') for (const [v, t] of f.options) { const o = el('option', t); o.value = v; i.append(o); }
      if (f.type === 'number') { i.type = 'number'; i.step = 'any'; }
      i.value = f.value ?? ''; inputs[f.key] = i; if (f.type === 'textarea') body.append(l, i); else { row.append(l, i); body.append(row); }
    }
    const extras = [];
    for (const [action, label, cls] of opts.extra || []) { const b = button(label, () => { d.returnValue = 'extra:' + action; d.close(); }, cls); extras.push(b); body.append(b); }
    d.returnValue = 'cancel';
    d.addEventListener('close', () => {
      extras.forEach(b => b.remove());
      if (d.returnValue.startsWith('extra:')) return resolve({ action: d.returnValue.slice(6) });
      if (d.returnValue !== 'ok') return resolve(null);
      const out = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]));
      for (const f of fields) if (f.type === 'number' && !Number.isFinite(+out[f.key])) { toast(f.label + ' must be a number', 'error'); return resolve(null); }
      resolve(out);
    }, { once: true });
    d.showModal(); const first = Object.values(inputs)[0]; first?.focus(); first?.select?.();
  });
}
function report(title, sections) {
  $('report-title').textContent = title; const body = $('report-body'); body.replaceChildren();
  for (const [head, items, cls] of sections) { if (!items?.length) continue; body.append(el('h3', head)); const ul = el('ul'); for (const t of items) ul.append(el('li', t, cls || '')); body.append(ul); }
  $('report-dialog').showModal();
}

// Auto rig dialog with editable part assignments.
$('auto-rig').onclick = () => {
  if (!model) return;
  const a = AUTO.analyze(model, alphaOf), tbody = $('ar-table').querySelector('tbody'), pendingMap = {};
  tbody.replaceChildren();
  for (const l of [...model.layers].reverse()) {
    const c = a.parts.get(l.id), tr = el('tr', undefined, c.part === 'other' ? 'other' : '');
    const s = el('select'); for (const [k, v] of Object.entries(AUTO.PARTS)) { const o = el('option', v); o.value = k; o.selected = k === c.part; s.append(o); }
    s.onchange = () => { pendingMap[l.id] = { ...(pendingMap[l.id] || {}), part: s.value }; };
    const side = el('select'); for (const [k, v] of [['viewLeft', 'Screen left'], ['center', 'Center'], ['viewRight', 'Screen right']]) { const o = el('option', v); o.value = k; o.selected = k === c.screenSide; side.append(o); }
    side.onchange = () => { pendingMap[l.id] = { ...(pendingMap[l.id] || { part: s.value }), side: side.value }; };
    const name = el('td', l.name + (l.hidden ? ' (hidden)' : '')); name.title = l.id;if(c.manual)name.append(' · manual');else if(c.part==='other'||AUTO.classifyName(l.name)!==c.part)name.append(' · review');
    tr.append(name, el('td'), el('td')); tr.children[1].append(s); tr.children[2].append(side); tbody.append(tr);
  }
  const iss = $('ar-issues'); iss.replaceChildren(); for (const i of a.issues) iss.append(el('div', i.text, 'issue ' + i.level));
  const manual = AUTO.manualBindingCount(model); $('ar-manual').textContent = manual ? '(' + manual + ' manual binding(s) would be overwritten)' : '';
  const d = $('autorig-dialog'); d.returnValue = 'cancel';
  d.addEventListener('close', () => {
    if (d.returnValue !== 'run') return;
    const m = d.querySelector('input[name=ar-mode]:checked').value;
    if (m === 'replace-all' && manual && !confirm('Replace ' + manual + ' manually edited binding(s) with generated ones? This can be undone with Ctrl+Z.')) return;
    let r;
    const ok = change('', () => {
      for (const [id, v] of Object.entries(pendingMap)) model.settings.layerMapping[id] = { ...(model.settings.layerMapping[id] || {}), ...v };
      r = AUTO.autoRig(model, { mode: m, remesh: $('ar-remesh').checked, alphaOf });
      if (r.ok === false) throw Error(r.summary);
    }, { quiet: true });
    if (!ok) return;
    values = defaults(); toast(r.summary, r.issues.some(i => i.level === 'warning') ? 'warning' : 'ok', 6000);
    report('Auto Rig report', [['Summary', [r.summary]], ['Artwork issues to review', r.issues.map(i => i.level.toUpperCase() + ': ' + i.text), 'warning'], ['Notes', r.info], ['New deformers', r.created], ['Kept (not overwritten)', r.skipped], ['Clipping', r.clipped], ['Remeshed', r.remeshed.length ? [r.remeshed.join(', ')] : []]]);
    refresh();
  }, { once: true });
  d.showModal();
};

// Batch script runner (same operations as `rigstudio edit`).
$('run-script').onclick = async () => {
  if (!model) return;
  const r = await form('Run batch script', [{ key: 'ops', label: 'JSON array of operations (see README · Operations: ' + OPS.names().join(', ') + ')', type: 'textarea', value: '[\n  {"op":"setKey","object":"group-head","parameter":"headZ","value":30,"pose":{"rotation":20}}\n]' }]);
  if (!r) return;
  let ops; try { ops = JSON.parse(r.ops); } catch (e) { return toast('Invalid JSON: ' + e.message, 'error', 6000); }
  change('', () => { const res = OPS.apply(model, ops, { alphaOf }); model = res.model; toast('Script applied: ' + ops.length + ' operation(s)'); }, { quiet: true });
};

$('help').onclick = () => {
  const rows = [['V / M / D', 'Preview / Mesh / Deformer mode'], ['K or Esc', 'Stop editing a keyform'], ['S / B / A', 'Select / Brush / Add-vertex tool'], ['Ctrl+Z, Ctrl+Y', 'Undo, redo'], ['Ctrl+S, Ctrl+Shift+S', 'Save, save as'], ['F, Shift+F', 'Fit character, fit selection'], ['Delete', 'Delete selected vertices'], ['Ctrl+A', 'Select all vertices (Mesh mode)'], ['P', 'Pin / unpin vertices'], ['H', 'Hide / show selected layers'], ['Shift+S', 'Solo selection on/off'], ['Ctrl+C / Ctrl+V', 'Copy / paste keyform'], ['0', 'Reset pose'], ['Space+drag, middle-drag, Shift+drag', 'Pan'], ['Wheel', 'Zoom at cursor'], ['Ctrl+click', 'Add to selection'], ['Alt+drag', 'Lasso selection']];
  $('report-title').textContent = 'Keyboard shortcuts'; const body = $('report-body'); body.replaceChildren(); const g = el('div', undefined, 'shortcuts');
  for (const [k, v] of rows) { const kk = el('span'); kk.append(el('kbd', k)); g.append(kk, el('span', v)); } body.append(g); $('report-dialog').showModal();
};

// ---------------------------------------------------------------------------
// Panel resizing
// ---------------------------------------------------------------------------
document.querySelectorAll('.resizer').forEach(r => r.addEventListener('pointerdown', e => {
  r.setPointerCapture(e.pointerId); r.classList.add('dragging'); const side = r.dataset.resize, start = e.clientX, root = document.documentElement;
  const initial = parseFloat(getComputedStyle(root).getPropertyValue(side === 'left' ? '--left-w' : '--right-w'));
  const move = ev => { const dw = side === 'left' ? ev.clientX - start : start - ev.clientX; root.style.setProperty(side === 'left' ? '--left-w' : '--right-w', Math.max(180, Math.min(560, initial + dw)) + 'px'); requestDraw(); };
  const up = () => { r.classList.remove('dragging'); r.removeEventListener('pointermove', move); localStorage.setItem('rs-' + side, getComputedStyle(root).getPropertyValue(side === 'left' ? '--left-w' : '--right-w')); };
  r.addEventListener('pointermove', move); r.addEventListener('pointerup', up, { once: true });
}));
for (const side of ['left', 'right']) { const v = localStorage.getItem('rs-' + side); if (v) document.documentElement.style.setProperty(side === 'left' ? '--left-w' : '--right-w', v); }

// ---------------------------------------------------------------------------
// Keyboard
// ---------------------------------------------------------------------------
document.addEventListener('keydown', e => {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) || document.querySelector('dialog[open]');
  const k = e.key.toLowerCase();
  if (e.ctrlKey && k === 's') { e.preventDefault(); save(e.shiftKey); return; }
  if (typing||live.on) return;
  if (e.ctrlKey && k === 'z') { e.preventDefault(); (e.shiftKey ? $('redo') : $('undo')).click(); return; }
  if (e.ctrlKey && k === 'y') { e.preventDefault(); $('redo').click(); return; }
  if (e.ctrlKey && k === 'a' && mode === 'mesh' && obj()?.mesh) { e.preventDefault(); vsel = new Set(Array.from({ length: obj().mesh.vertices.length / 2 }, (_, i) => i)); inspector(); requestDraw(); return; }
  if (e.ctrlKey && k === 'c') { const kk = activeKey(); if (kk) { clipboard = { pose: C.clone(kk.pose), from: keyTarget.objId }; toast('Keyform copied'); } return; }
  if (e.ctrlKey && k === 'v') { [...$('key-edit').querySelectorAll('button')].find(b => b.textContent === 'Paste')?.click(); return; }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (k === ' ') { spaceDown = true; e.preventDefault(); return; }
  if (k === 'v') setMode('preview'); else if (k === 'm') setMode('mesh'); else if (k === 'd') setMode('deformer');
  else if (k === 'b') setTool('brush'); else if (k === 'a') setTool('add');
  else if (k === 's' && e.shiftKey) toggleSolo([...selection]);
  else if (k === 's') setTool('select');
  else if (k === 'k' || k === 'escape') { if (editKey) { editKey = false; refresh(); toast('Stopped editing the keyform'); } else if (k === 'escape') { vsel.clear(); requestDraw(); } }
  else if (k === 'f' && e.shiftKey) fitObjects([...selection]); else if (k === 'f') $('fit').click();
  else if (k === 'delete' || k === 'backspace') deleteVertices();
  else if (k === 'p') $('pin').click();
  else if (k === 'h' && selection.size) { const objs = [...selection].map(byId).filter(o => o?.mesh); const hide = objs.some(o => !o.hidden); change('', () => objs.forEach(o => o.hidden = hide), { quiet: true }); }
  else if (k === '0') $('reset').click();
  else if (k === '?') $('help').click();
});
document.addEventListener('keyup', e => { if (e.key === ' ') spaceDown = false; });

// ---------------------------------------------------------------------------
// Loading, saving, autosave
// ---------------------------------------------------------------------------
function placeholder(l) {
  const c = document.createElement('canvas'); c.width = Math.max(1, l.w); c.height = Math.max(1, l.h); const g = c.getContext('2d');
  for (let y = 0; y < l.h; y += 16) for (let x = 0; x < l.w; x += 16) { g.fillStyle = ((x + y) / 16) % 2 ? '#ff00ff88' : '#00000044'; g.fillRect(x, y, 16, 16); }
  c.placeholder = true; return c;
}
async function setModel(m, { keepView = false } = {}) {
  model = C.upgrade(m); values = defaults(); paramId = model.parameters.find(p => p.id === 'headX')?.id || model.parameters[0]?.id;
  migrationNotes = model.migrationNotes || [];
  images.clear(); alphaCache.clear(); render.clearTextures(); missingTextures = [];
  await Promise.all(model.layers.map(async l => {
    let img;
    try { if (!l.previewURL && l.previewURL !== undefined) throw Error('missing'); img = new Image(); img.src = l.previewURL || 'output/' + l.texture; await img.decode(); }
    catch { img = placeholder(l); missingTextures.push(l.texture); }
    images.set(l.id, img); render.setTexture(l.id, img); delete l.previewURL;
  }));
  const head = model.deformers.find(d => d.id === 'group-head'); selection = new Set(head ? [head.id] : []); primary = head?.id || null;
  if (!keepView) { zoom = 1; panX = panY = 0; }
  undo = []; redo = []; editKey = false; keyTarget = null;
}
async function load() {
  try {
    render = createRigRenderer(canvas);
    const result = window.rigStudio ? await window.rigStudio.load() : { model: await (await fetch('output/model.json')).json(), isSample: true };
    projectInfo = result;
    await setModel(result.model);
    setDirty(!!result.fromBackup);
    $('empty').hidden = true; refresh(); new ResizeObserver(requestDraw).observe($('stage'));
    if (result.fromBackup) toast('Opened the backup copy. Save to replace the damaged model.json.', 'warning', 8000);
    if (missingTextures.length) toast(missingTextures.length + ' texture file(s) are missing; they are shown as checkerboards. See Project checks.', 'error', 8000);
    const upgraded = migrationNotes.filter(n => !n.startsWith('Added parameter'));
    if (upgraded.length) toast('Project upgraded to format v' + C.PROJECT_VERSION + '. Your keyforms were kept; old auto starter keys can be regenerated with Auto Rig.', 'warning', 8000);
    if (result.recovery && window.rigStudio) {
      const when = new Date(result.recovery.time).toLocaleString();
      if (confirm('Rig Studio found unsaved changes from ' + when + ' (autosave). Recover them?')) {
        const r = await window.rigStudio.recover(); await setModel(r.model, { keepView: true }); setDirty(true); refresh(); toast('Recovered autosaved changes. Save to keep them.', 'warning', 6000);
      } else await window.rigStudio.discardAutosave();
    }
    fixStaleRig();
  } catch (e) { setStatus('Load failed'); $('empty').hidden = false; $('empty-message').textContent = e.message; console.error(e); }
}
// Rigs generated before 0.7.1 can carry auto mouth/eye keys on hair layers (a strand read
// as a lip), which bends the mouth and drags hair during speech and expressions.
function fixStaleRig() {
  const stale = AUTO.staleBindings(model), old = AUTO.outdatedBindings ? AUTO.outdatedBindings(model) : [];
  if (!stale.length && !old.length) return;
  const list = stale.length ? stale : old, names = list.slice(0, 3).join(', ') + (list.length > 3 ? '…' : '');
  if (!confirm((stale.length ? 'This rig has outdated auto-generated mouth/eye keys on ' + stale.length + ' layer(s) that are not mouth or eye parts (' + names + ').'
    : 'This rig has auto-generated keys from an older Auto Rig on ' + old.length + ' part(s) (' + names + '). The current Auto Rig makes better ones (for example a head turn where the outline of the head stays put and the shoulders follow, a natural look up and down where the chin rises with the face and the neck stays attached, a gentler three-quarter turn, mouth-corner makeup lined up with the closed mouth, fixed eye clipping, and one clean closed-mouth line).') + '\n\nOutdated keys can distort the mouth, vowels and expressions. Fix now? This regenerates auto-generated keys only; your manual edits are kept, and Ctrl+Z undoes it.')) return;
  let r;
  const ok = change('', () => { r = AUTO.autoRig(model, { mode: 'refresh', remesh: true, alphaOf }); if (r.ok === false) throw Error(r.summary); }, { quiet: true });
  if (ok) { values = defaults(); refresh(); toast('Rig fixed: ' + r.summary + ' Save to keep it.', 'ok', 7000); }
}
async function save(as = false) {
  if (!model) return;
  if (!window.rigStudio) return toast('Saving is available in the desktop app', 'warning');
  try {
    setStatus('Saving…', true);
    const result = await window.rigStudio.save(model, as);
    if (!result.cancelled) { projectInfo = { ...projectInfo, isSample: false, dir: result.dir }; setDirty(false); $('status').title = result.dir; toast('Saved to ' + result.dir); }
    else setDirty(dirty);
  } catch (e) { setDirty(dirty); toast('Save failed: ' + e.message, 'error', 8000); }
}
$('save').onclick = () => save(false); $('save-as').onclick = () => save(true);
$('reload').onclick = () => location.reload();
let lastAuto=Date.now()
setInterval(async () => { if(Date.now()-lastAuto<1000*(+localStorage.autoSeconds||60))return
 lastAuto=Date.now()
 if (dirty && model && window.rigStudio?.autosave) { try { await window.rigStudio.autosave(model); setStatus('Unsaved changes · autosaved ' + new Date().toLocaleTimeString(), true); } catch (e) { console.warn('Autosave failed', e); } } }, 1000);
if (window.rigStudio) {
  $('desktop-actions').hidden = false;
  async function action(fn, label) {
    if (dirty && !confirm('Discard unsaved changes? Save first if you want to keep them.')) return;
    const ids = ['import', 'open', 'sample', 'save', 'save-as']; ids.forEach(id => $(id).disabled = true); setStatus(label + '…');
    try {
      const result = await fn();
      if (!result.cancelled) {
        if (result.rigSummary || result.unsupported?.length || result.skipped?.length) sessionStorage.setItem('rs-import-report', JSON.stringify(result));
        await window.rigStudio.discardAutosave(); window.rigStudio.setDirty(false); location.reload();
      } else setDirty(dirty);
    } catch (e) { toast(e.message, 'error', 9000); setStatus('Operation failed'); }
    finally { ids.forEach(id => $(id).disabled = false); }
  }
  const projects=el('details',null,'section')
 projects.append(el('summary','Project & recovery'))
 $('left').prepend(projects)
 const recent=el('select')
 recent.add(new Option('Recent projects',''))
 window.rigStudio.projects().then(list=>list.forEach((dir,i)=>recent.add(new Option(dir,String(i)))))
 recent.onchange=()=>{if(recent.value!==''){const index=+recent.value;recent.value='';action(()=>rigStudio.projects(index),'Opening')}}
 const seconds=el('input');seconds.type='number';seconds.min=10;seconds.max=3600;seconds.value=localStorage.autoSeconds||60
 seconds.onchange=()=>seconds.value=localStorage.autoSeconds=Math.round(Motion.clamp(+seconds.value,10,3600))
 projects.append(button('New from PSD',()=>$('import').click()),button('Restore missing PNGs',()=>action(()=>rigStudio.projects('textures'),'Relinking')),recent,el('p','Autosave interval in seconds'),seconds)
 $('import').onclick = () => action(() => window.rigStudio.importPSD($('order').value), 'Importing');
  $('open').onclick = () => action(() => window.rigStudio.openProject(), 'Opening');
  $('sample').onclick = () => action(() => window.rigStudio.loadSample(), 'Opening sample');
}
load().then(() => {
  const rep = sessionStorage.getItem('rs-import-report'); if (!rep) return; sessionStorage.removeItem('rs-import-report');
  const r = JSON.parse(rep);
  report('PSD imported', [['Result', [r.layers + ' layers, ' + r.triangles + ' triangles', 'Layer order: ' + r.order?.order + ' (' + r.order?.reason + ')', r.rigSummary].filter(Boolean)], ['Not supported (drawn approximately)', r.unsupported, 'warning'], ['Skipped layers', (r.skipped || []).map(s => s.name + ': ' + s.reason), 'warning'], ['Notes', (r.warnings || []).filter(w => !w.startsWith('Unsupported') && !w.startsWith('Skipped'))]]);
});
})();
