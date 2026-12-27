// Rig Studio automatic rigging: semantic layer recognition, artwork analysis
// and generation of deformers, meshes, clipping and editable keyforms.
// Everything generated is marked `generated: true`; manual work is never
// replaced unless mode === 'replace-all'.
(() => {
'use strict';
const C = () => globalThis.RigCore, M = () => globalThis.RigMesh;

// ---------------------------------------------------------------------------
// Part recognition. Rules are tried in order against the lower-cased layer
// name (and then its PSD folder names). Projects can add their own rules in
// settings.partRules = [{pattern, part}] and per-layer overrides in
// settings.layerMapping[layerId] = {part, side}.
// ---------------------------------------------------------------------------
const PARTS = {
  eyeWhite: 'Eye white', iris: 'Iris', pupil: 'Pupil', eyeHighlight: 'Eye highlight', upperLid: 'Upper eyelid', lowerLid: 'Lower eyelid',
  upperLash: 'Upper lashes', lowerLash: 'Lower lashes', brow: 'Eyebrow', eyeShade: 'Eye white shading',
  mouthInterior: 'Mouth interior', upperTeeth: 'Upper teeth', lowerTeeth: 'Lower teeth', tongue: 'Tongue', upperLip: 'Upper lip', lowerLip: 'Lower lip', mouthCover: 'Mouth skin cover', mouthMark: 'Mouth-corner marking',
  nose: 'Nose', faceBase: 'Face base', faceDetail: 'Face marking / blush',
  hairFront: 'Hair front (bangs)', hairSide: 'Hair side strand', hairBack: 'Hair back', hairTop: 'Hair top / cap',
  headwear: 'Hat / headwear', ear: 'Ear', neck: 'Neck', torso: 'Torso / clothing', arm: 'Arm / sleeve', hand: 'Hand', hips: 'Hips / skirt', leg: 'Leg', foot: 'Foot / shoe', tail: 'Tail', accessory: 'Accessory', other: 'Other (not rigged)',
};
const RULES = [
  [/白目/,'eyeWhite'],[/瞳孔/,'pupil'],[/虹彩|黒目/,'iris'],[/眉/,'brow'],[/上まぶた/,'upperLid'],[/下まぶた/,'lowerLid'],[/まつげ/,'upperLash'],[/鼻/,'nose'],[/上唇/,'upperLip'],[/下唇/,'lowerLip'],[/口内/,'mouthInterior'],[/顔/,'faceBase'],[/首/,'neck'],[/前髪/,'hairFront'],[/後髪/,'hairBack'],[/横髪|hair.*face_?frame|face_?frame.*hair/,'hairSide'],[/耳/,'ear'],[/尻尾/,'tail'],[/charm|necklace/,'accessory'],
  [/\btail|_tail|tail_/, 'tail'],
  // Hats sit on the head (not the body); "hair crown" etc. stay hair.
  [/^(?!.*hair).*(?<![a-z])(?:top_?hat|hats?|beret|beanie|helmet|crown|tiara|halo|horns?)(?![a-z])/, 'headwear'],
  [/(?:^|[^a-z])ear(?:s)?(?:[^a-z]|$)|ear_|_ear/, 'ear'],
  [/eye_?(?:white_?)?(?:shade|shadow|shading)|(?:white|sclera)_?(?:shade|shadow|shading)/, 'eyeShade'],
  [/(?:white|sclera)/, 'eyeWhite', /eye/],
  [/iris/, 'iris'], [/pupil/, 'pupil'], [/sparkle|highlight|catchlight|shine/, 'eyeHighlight', /eye/],
  [/(?:upper|up|top)_?lash|lash.*(?:upper|top)/, 'upperLash'], [/(?:lower|low|bottom)_?lash|lash.*(?:lower|bottom)/, 'lowerLash'],
  [/(?:upper|up|top)_?(?:eye_?)?lid|lid.*(?:upper|top)/, 'upperLid'], [/(?:lower|low|bottom)_?(?:eye_?)?lid|lid.*(?:lower|bottom)/, 'lowerLid'],
  [/(?:^|[^a-z]|eye)lash/, 'upperLash'], [/(?:^|[^a-z]|eye)lid/, 'upperLid'],
  [/brow/, 'brow'],
  [/eye/, 'iris'],
  [/(?:skin_?cover|mouth.*cover|cover.*mouth)/, 'mouthCover'],
  // Individual teeth (incisors, molars, fangs) go with their jaw: bottom/lower = lower jaw.
  [/(?:lower|bottom|low)_?(?:[a-z]+_)?(?:teeth|tooth|incisors?|molars?|canines?|fangs?)|(?:teeth|tooth|incisor|molar|canine|fang)s?.*(?:lower|bottom)/, 'lowerTeeth'],
  [/teeth|tooth|incisor|molar|canine|fang/, 'upperTeeth'],
  [/throat|uvula|(?<![a-z])gums?(?![a-z])|mouth_?(?:back|bg)|(?:back|inside)_?(?:of_?)?mouth/, 'mouthInterior'],
  [/(?:makeup|paint|mark|dot|circle).*(?:lip|mouth)|(?:lip|mouth).*(?:makeup|paint|mark|dot|corner)/, 'mouthMark'],
  [/tongue/, 'tongue'],
  [/(?:upper|top)_?lip|(?<![a-z])lip.*(?:upper|top)/, 'upperLip'], [/(?:lower|bottom)_?lip|(?<![a-z])lip.*(?:lower|bottom)/, 'lowerLip'],
  [/mouth.*(?:interior|inside|inner|open|cavity)|(?:interior|inside|inner|cavity).*mouth|oral/, 'mouthInterior'],
  [/mouth|(?<![a-z])lips?(?![a-z])/, 'upperLip'],
  [/nose/, 'nose'],
  [/blush|cheek|mask|marking|freckle|mark|tattoo|whisker/, 'faceDetail', /face|cheek|blush|whisker|freckle/],
  [/face|skin|head_?base/, 'faceBase'],
  [/hair_?(?:pin|clip|tie|band|ornament)|barrette|scrunchie/, 'accessory'],
  [/bang|fringe|front_?hair|hair_?front/, 'hairFront'],
  [/hair.*back|back.*hair|hair_?behind/, 'hairBack'],
  [/hair.*(?:cap|top|crown|base)|ahoge/, 'hairTop'],
  [/hair.*(?:nape)/, 'hairBack'],
  [/hair|strand|lock|ponytail|braid|twintail/, 'hairSide'],
  [/neck/, 'neck'],
  [/hand|finger|palm/, 'hand'],
  [/(?<![a-z])(?:fore)?arm|sleeve|shoulder|elbow/, 'arm'],
  [/shoe|foot|feet|boot/, 'foot'],
  [/(?<![a-z])leg|sock|thigh|knee|stocking/, 'leg'],
  [/skirt|(?<![a-z])hips?(?![a-z])|pants|shorts|belt|waist/, 'hips'],
  [/torso|chest|body|shirt|top|collar|shrug|jacket|abdomen|dress|yoke/, 'torso'],
  [/bow|chain|charm|ribbon|accessor|necklace|(?:^|[^a-z]|hair)pin(?!k)|(?<![a-z])clip/, 'accessory'],
];
const FACE_PARTS = new Set(['eyeWhite', 'eyeShade', 'mouthMark', 'iris', 'pupil', 'eyeHighlight', 'upperLid', 'lowerLid', 'upperLash', 'lowerLash', 'brow', 'mouthInterior', 'upperTeeth', 'lowerTeeth', 'tongue', 'upperLip', 'lowerLip', 'mouthCover', 'nose', 'faceBase', 'faceDetail']);
const HEAD_PARTS = new Set([...FACE_PARTS, 'hairFront', 'hairSide', 'hairBack', 'hairTop', 'ear', 'headwear']);
const EYE_PARTS = new Set(['eyeWhite', 'eyeShade', 'iris', 'pupil', 'eyeHighlight', 'upperLid', 'lowerLid', 'upperLash', 'lowerLash']);
const MOUTH_PARTS = new Set(['mouthInterior', 'upperTeeth', 'lowerTeeth', 'tongue', 'upperLip', 'lowerLip', 'mouthCover', 'mouthMark']);

function sideFromName(n) {
  if (/viewleft|screen_?left/.test(n)) return 'viewLeft';
  if (/viewright|screen_?right/.test(n)) return 'viewRight';
  if (/(?:^|[_ .-])(?:left|l)(?:$|[_ .-])/.test(n)) return 'viewLeft';
  if (/(?:^|[_ .-])(?:right|r)(?:$|[_ .-])/.test(n)) return 'viewRight';
  return 'center';
}
function classifyName(name, groups = [], customRules = []) {
  const n = name.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().replace(/\s+/g, '_'), g = groups.join('/').toLowerCase();
  for (const r of customRules) { try { if (new RegExp(r.pattern, 'i').test(name) && PARTS[r.part]) return r.part; } catch { /* invalid user regex ignored */ } }
  for (const [re, part, needs] of RULES) if (re.test(n) && (!needs || needs.test(n) || needs.test(g) || part !== 'eyeWhite' && part !== 'eyeHighlight' && part !== 'faceDetail')) return part;
  for (const [re, part] of RULES) if (re.test(g)) return part;
  return 'other';
}
function classifyLayer(model, l) {
  const map = model.settings?.layerMapping?.[l.id];
  const part = map?.part && PARTS[map.part] ? map.part : classifyName(l.name, l.sourceGroups || [], model.settings?.partRules || []);
  return { part, side: map?.side || sideFromName(l.name.toLowerCase()), manual: !!map?.part };
}

// ---------------------------------------------------------------------------
// Artwork analysis helpers
// ---------------------------------------------------------------------------
// Column profile of a layer's opaque region: top/bottom edge (document y) per
// document x, smoothed, with clamped extrapolation. Falls back to an ellipse.
function profile(l, alpha, threshold = 96, radius) {
  const cols = [];
  if (alpha) {
    const { w, h, rgba } = alpha;
    for (let x = 0; x < w; x++) {
      let top = -1, bot = -1;
      for (let y = 0; y < h; y++) if (rgba[(y * w + x) * 4 + 3] > threshold) { if (top < 0) top = y; bot = y + 1; }
      cols.push(top < 0 ? null : [l.y + top, l.y + bot]);
    }
  } else {
    for (let x = 0; x < l.w; x++) { const u = (x + .5) / l.w * 2 - 1, s = Math.sqrt(Math.max(0, 1 - u * u)) * l.h / 2; cols.push([l.y + l.h / 2 - s, l.y + l.h / 2 + s]); }
  }
  const valid = cols.map((c, i) => c ? i : -1).filter(i => i >= 0);
  if (!valid.length) return null;
  const first = valid[0], last = valid[valid.length - 1], mid = (l.y * 2 + l.h) / 2;
  const filled = cols.map((c, i) => c || (i < first || i > last ? [mid, mid] : cols[valid.reduce((a, b) => Math.abs(b - i) < Math.abs(a - i) ? b : a)]));
  const r = Math.max(1, Math.round(radius ?? l.w / 40)), sm = filled.map((_, i) => {
    let t = 0, b = 0, n = 0; for (let k = Math.max(0, i - r); k <= Math.min(filled.length - 1, i + r); k++) { t += filled[k][0]; b += filled[k][1]; n++; }
    return [t / n, b / n];
  });
  const at = xDoc => { const i = Math.max(first, Math.min(last, Math.round(xDoc - l.x - .5))); return sm[i]; };
  return { at, x0: l.x + first, x1: l.x + last + 1, top: Math.min(...valid.map(i => sm[i][0])), bottom: Math.max(...valid.map(i => sm[i][1])) };
}
function rect(l) { return { x: l.x, y: l.y, w: l.w, h: l.h, cx: l.x + l.w / 2, cy: l.y + l.h / 2 }; }
function union(ls) { if (!ls.length) return null; const b = C().bounds(ls); return { ...b, cx: b.x + b.w / 2, cy: b.y + b.h / 2 }; }
const visible = l => !l.hidden && l.opacity > 0;
const largest = ls => ls.slice().sort((a, b) => b.w * b.h - a.w * a.h)[0] || null;
// Opaque bounding box from alpha (falls back to the layer rectangle).
// Stray specks (a few pixels left far away on a layer) are ignored.
function opaqueRect(l, alpha) {
  if (!alpha) return rect(l);
  const { w, h, rgba } = alpha, cols = new Float64Array(w), rows = new Float64Array(h); let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3] > 32) { cols[x]++; rows[y]++; n++; }
  if (!n) return rect(l);
  // Outer islands (separated from the rest by an empty gap) holding under 1%
  // of the opaque pixels are dropped; thin hair tips that touch the rest stay.
  const trim = (arr, len) => {
    const segs = []; for (let i = 0; i < len; i++) if (arr[i]) { const last = segs[segs.length - 1]; if (last && i - last.b <= 2) { last.b = i; last.m += arr[i]; } else segs.push({ a: i, b: i, m: arr[i] }); }
    let lo = 0, hi = segs.length - 1, m = 0;
    while (lo < hi && m + segs[lo].m < n * .01) m += segs[lo++].m;
    m = 0; while (hi > lo && m + segs[hi].m < n * .01) m += segs[hi--].m;
    return [segs[lo].a, segs[hi].b];
  };
  const [x0, x1] = trim(cols, w), [y0, y1] = trim(rows, h);
  return { x: l.x + x0, y: l.y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: l.x + (x0 + x1 + 1) / 2, cy: l.y + (y0 + y1 + 1) / 2 };
}

// ---------------------------------------------------------------------------
// Analysis: which parts exist, where the face and features are, what is missing.
// ---------------------------------------------------------------------------
function analyze(model, alphaOf = () => null) {
  const parts = new Map(), issues = [], info = [];
  for (const l of model.layers) { const c = classifyLayer(model, l); parts.set(l.id, c); }
  const of = (part, side) => model.layers.filter(l => parts.get(l.id).part === part && (!side || eyeSide(l) === side));
  // The face is sized from its skin colour layer when it is split into colour,
  // shading and lineart: lineart can hold stray strokes outside the face.
  const fbs = of('faceBase').filter(visible), fill = fbs.filter(l => !/line|ink|shad|shade|highlight/i.test(l.name));
  const faceBase = largest(fill) || largest(fbs) || largest(of('faceBase'));
  const headLayers = model.layers.filter(l => HEAD_PARTS.has(parts.get(l.id).part) && visible(l));
  // Opaque extents, so a stray speck on a layer cannot stretch the head.
  const head = union(headLayers.map(l => { const a = alphaOf(l); if (!a) return l; const r = opaqueRect(l, a); return { ...r, hidden: false, opacity: 1 }; }));
  const face = faceBase ? opaqueRect(faceBase, alphaOf(faceBase)) : head;
  function eyeSide(l) { // geometry decides screen side relative to the face centre
    if (!face) return parts.get(l.id).side;
    const cx = l.x + l.w / 2, d = cx - face.cx;
    if (Math.abs(d) < face.w * .04) return parts.get(l.id).side === 'center' ? 'center' : parts.get(l.id).side;
    return d < 0 ? 'viewLeft' : 'viewRight';
  }
  for (const l of model.layers) parts.get(l.id).screenSide = eyeSide(l);
  if (!faceBase) issues.push({ level: 'error', text: 'No face base layer recognised. Assign a layer to "Face base" so the head can be rigged.' });
  if (!head) issues.push({ level: 'error', text: 'No head layers recognised. Use descriptive layer names or assign parts manually.' });
  // Auto-classified mouth parts must lie on the face and be mouth-sized; otherwise a
  // misnamed layer (e.g. a long hair strand) inflates the mouth warp and every vowel.
  if (face) for (const l of model.layers) {
    const c = parts.get(l.id);
    if (c.manual || !MOUTH_PARTS.has(c.part)) continue;
    const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
    const inside = cx > face.x && cx < face.x + face.w && cy > face.y && cy < face.y + face.h;
    if (!inside || l.h > face.h * .45 || l.w > face.w * .7) {
      issues.push({ level: 'warning', text: '"' + l.name + '" was named like a mouth part but is ' + (inside ? 'too large' : 'outside the face') + ', so it was not rigged as mouth. Assign its part manually if this is wrong.' });
      c.part = 'other';
    }
  }
  // Unnamed layers ("Layer10") that sit on the face and are face-feature sized
  // follow the face instead of staying on the body.
  if (face) for (const l of model.layers) {
    const c = parts.get(l.id);
    if (c.manual || c.part !== 'other' || !visible(l)) continue;
    const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
    if (cx > face.x && cx < face.x + face.w && cy > face.y && cy < face.y + face.h && l.w < face.w * .6 && l.h < face.h * .4) {
      c.part = 'faceDetail'; c.inferred = true;
      info.push('"' + l.name + '" has no recognised name but lies on the face, so it follows the face as a marking. Assign its part if it is something else.');
    }
  }
  const eyes = {};
  for (const side of ['viewLeft', 'viewRight']) {
    const e = { side, white: largest(of('eyeWhite', side)), irises: of('iris', side), pupils: of('pupil', side), highlights: of('eyeHighlight', side),
      shades: of('eyeShade', side), upperLids: of('upperLid', side), lowerLids: of('lowerLid', side), upperLashes: of('upperLash', side), lowerLashes: of('lowerLash', side), brows: of('brow', side) };
    e.parts = [e.white, ...e.shades, ...e.irises, ...e.pupils, ...e.highlights, ...e.upperLids, ...e.lowerLids, ...e.upperLashes, ...e.lowerLashes].filter(Boolean);
    const label = side === 'viewLeft' ? 'screen-left eye' : 'screen-right eye';
    if (!e.parts.length) { issues.push({ level: 'warning', text: 'No ' + label + ' layers found; blink and gaze for that eye are skipped.' }); eyes[side] = null; continue; }
    if (!e.white) issues.push({ level: 'warning', text: 'The ' + label + ' has no separate eye-white layer. The iris cannot be clipped; blink will squash the iris instead. Paint an eye white for best results.' });
    if (!e.irises.length) issues.push({ level: 'warning', text: 'The ' + label + ' has no separate iris layer; eye tracking is skipped for it.' });
    if (!e.upperLashes.length && !e.upperLids.length) issues.push({ level: 'warning', text: 'The ' + label + ' has no upper lid or lash layer; the blink will only close the eye white.' });
    const base = e.white || largest(e.irises) || largest(e.parts);
    e.rect = e.white ? opaqueRect(e.white, alphaOf(e.white)) : union(e.parts.filter(visible)) || rect(base);
    e.profile = profile(e.white || base, alphaOf(e.white || base));
    if (e.pupils.some(l => !visible(l)) || e.highlights.some(l => !visible(l))) info.push('Hidden optional pupil/highlight layers on the ' + label + ' were kept hidden (the iris artwork already contains them) but are rigged and clipped in case you enable them.');
    eyes[side] = e;
  }
  const mouth = { interiors: of('mouthInterior'), marks: of('mouthMark'), interior: largest(of('mouthInterior')), upperTeeth: of('upperTeeth'), lowerTeeth: of('lowerTeeth'), tongue: of('tongue'), upperLip: of('upperLip'), lowerLip: of('lowerLip'), covers: of('mouthCover') };
  mouth.parts = [...mouth.interiors, ...mouth.marks, ...mouth.upperTeeth, ...mouth.lowerTeeth, ...mouth.tongue, ...mouth.upperLip, ...mouth.lowerLip, ...mouth.covers].filter(Boolean);
  if (!mouth.parts.length) { issues.push({ level: 'warning', text: 'No mouth layers found; mouth parameters are skipped.' }); }
  else {
    mouth.rect = union(mouth.parts.filter(l => visible(l) && !['mouthCover', 'mouthMark'].includes(parts.get(l.id).part))) || union(mouth.parts);
    mouth.drawnOpen = !!(mouth.interior && visible(mouth.interior));
    if (!mouth.interior) issues.push({ level: 'warning', text: 'No mouth interior layer found. Mouth opening needs separate interior artwork; only the lips will move.' });
    else if (!visible(mouth.interior)) issues.push({ level: 'warning', text: 'The mouth interior is hidden (mouth drawn closed). Opening keys move the lips only; show the interior layer and re-run for a full open mouth.' });
    if (mouth.interior) {
      mouth.profile = profile(mouth.interior, alphaOf(mouth.interior), 64);
      mouth.closeProfile = profile(mouth.interior, alphaOf(mouth.interior), 64, mouth.interior.w / 8); // smooth closing line
    }
  }
  const brows = { viewLeft: of('brow', 'viewLeft'), viewRight: of('brow', 'viewRight') };
  const flattened = model.layers.filter(l => visible(l) && head && l.w * l.h > head.w * head.h * .8 && parts.get(l.id).part !== 'hairBack');
  if (flattened.length && model.layers.length < 8) issues.push({ level: 'error', text: 'The artwork looks flattened (very few, very large layers). Separate the face, eyes, mouth and hair into their own layers before auto rigging.' });
  const unknown = model.layers.filter(l => parts.get(l.id).part === 'other');
  if (unknown.length) issues.push({ level: 'info', text: unknown.length + ' layer(s) were not recognised and will not be auto rigged: ' + unknown.slice(0, 8).map(l => l.name).join(', ') + (unknown.length > 8 ? '…' : '') + '. Assign a part to include them.' });
  return { parts, faceBase, face, head, eyes, mouth, brows, issues, info, of };
}

// ---------------------------------------------------------------------------
// Generation helpers
// ---------------------------------------------------------------------------
function ensureDeformer(model, report, spec) {
  let d = model.deformers.find(x => x.id === spec.id);
  if (!d) {
    d = { id: spec.id, name: spec.name, type: spec.type || 'rotation', parentId: spec.parentId, pivot: { ...spec.pivot }, transform: C().identity(), bindings: [], generated: true };
    if (spec.grid) d.grid = spec.grid;
    model.deformers.push(d); report.created.push('Deformer ' + spec.name);
  } else if (d.generated && report.mode !== 'fill') {
    // Refresh geometry of auto deformers when regenerating (manual pivot edits clear `generated`).
    d.pivot = { ...spec.pivot };
    // A new lattice size would scramble the user's own grid keys: keep theirs.
    const manualGrid = d.grid && spec.grid && (d.grid.cols !== spec.grid.cols || d.grid.rows !== spec.grid.rows) && d.bindings.some(b => !b.generated && !C().bindingIsEmpty(b));
    if (spec.grid && !manualGrid) { d.grid = spec.grid; d.type = 'warp'; }
  }
  if (d.parentId !== spec.parentId && d.generated && model.deformers.some(x => x.id === spec.parentId) && !C().descendantsOf(model, d.id).has(spec.parentId)) d.parentId = spec.parentId;
  return d;
}
// Put a layer/deformer under an auto deformer unless the user chose its parent.
function adopt(model, report, obj, parentId) {
  if (!obj || obj.parentId === parentId) return;
  const cur = obj.parentId || '';
  if (cur === 'root' || cur.startsWith('group-') || cur.startsWith('auto-') || report.mode === 'replace-all') { obj.parentId = parentId; }
  else report.skipped.push(obj.name + ': kept manual parent "' + cur + '"');
}
// Generator version stamped on generated bindings. Bump when generated keys
// change meaning, so "fill" replaces keys made by an older Auto Rig instead of
// mixing them with new ones (0.7.6: an old lower-lip drop of 116 px stayed next
// to new teeth/interior keys and tore the mouth open).
const GENERATOR = 15; // 15: head outline stays put in a turn (skull sized from the face), upper body follows the head turn; 14: looking up raises the chin (shorter face, wider jaw), three-quarter art turns less toward the front; 13: gentler head turn and nod range (more natural three-quarter view); 12: whole-head three-quarter turn (hair, hat and ears turn with the face, chin swings, far cheek flattens), stray-speck-proof face size, eye clips fixed, smooth nod, alternative mouth lines; 11: rounded-box face section (far eye ~0.7x, near ~1.1x), near jaw holds; 10: 10: three-quarter face turn (row arcs, 12x12 face warp); 9: smaller resting mouth (30% narrower); 8: resting mouth sits lower; 7: smaller resting mouth with raised corners, lip colour fades when shut; 6: 6: shared Face warp (jaw, cheeks, chin) for face base, shading, lineart and features; 4: one shared lower-lip falloff (sharp lip line when closing); 5: rests closed, teeth and lower lip line hidden when shut
// Install a generated binding, respecting manual work.
function bind(model, report, obj, paramIds, keys, extra = {}) {
  if (!obj) return false;
  const ids = Array.isArray(paramIds) ? paramIds : [paramIds];
  if (!ids.every(id => model.parameters.some(p => p.id === id))) { report.skipped.push(obj.name + ': parameter ' + ids.join('×') + ' missing'); return false; }
  const existing = C().findBinding(obj, ids);
  if (existing) {
    const empty = C().bindingIsEmpty(existing);
    if (!existing.generated && !empty && report.mode !== 'replace-all') { report.skipped.push(obj.name + ' / ' + ids.join('×') + ': manual keyforms kept'); report.conflicts++; return false; }
    // 'fill' keeps earlier generated keys unless they are 0.3 starters or the layer was remeshed.
    if (existing.generated && !empty && report.mode === 'fill' && !existing.legacy && existing.gen === GENERATOR && !report.remeshedIds.has(obj.id)) return false;
    obj.bindings.splice(obj.bindings.indexOf(existing), 1);
  }
  const b = ids.length === 2
    ? { parameterIds: ids, keys: keys.map(([values, pose]) => ({ values, pose: fullPose(pose) })), generated: true, gen: GENERATOR, ...extra }
    : { parameterId: ids[0], keys: keys.map(([value, pose]) => ({ value, pose: fullPose(pose) })), generated: true, gen: GENERATOR, ...extra };
  C().sortKeys(b);
  obj.bindings.push(b); report.bindings++;
  return true;
}
function fullPose(p) { const n = C().neutral(); for (const f of C().fields) if (p?.[f]) n[f] = round(p[f]); if (p?.vertices) for (const [i, d] of Object.entries(p.vertices)) if (Math.abs(d[0]) > 1e-4 || Math.abs(d[1]) > 1e-4) n.vertices[i] = [round(d[0]), round(d[1])]; return n; }
const round = x => Math.round(x * 1000) / 1000;
function vertexDeltas(l, fn) { // fn(docX, docY, localX, localY) -> [dx,dy]
  const v = l.mesh.vertices, out = {};
  for (let i = 0; i < v.length / 2; i++) { const d = fn(l.x + v[i * 2], l.y + v[i * 2 + 1], v[i * 2], v[i * 2 + 1]); if (d && (Math.abs(d[0]) > 1e-4 || Math.abs(d[1]) > 1e-4)) out[i] = d; }
  return out;
}
function latticeDeltas(def, fn) {
  const pts = C().latticeRest(def.grid), out = {};
  for (let i = 0; i < pts.length / 2; i++) { const d = fn(pts[i * 2], pts[i * 2 + 1], i % (def.grid.cols + 1), Math.floor(i / (def.grid.cols + 1))); if (d && (Math.abs(d[0]) > 1e-4 || Math.abs(d[1]) > 1e-4)) out[i] = d; }
  return out;
}
const charSide = screenSide => screenSide === 'viewLeft' ? 'R' : 'L'; // screen-left = character's right
function remesh(model, report, l, spacing, alphaOf) {
  if (!l?.mesh) return;
  if(Object.keys(l.mesh.weights||{}).length||Object.keys(l.mesh.pins||{}).length){report.skipped.push(l.name+' (weighted or pinned mesh)');return}
  const manualVertexKeys = l.bindings.some(b => !b.generated && b.keys.some(k => Object.keys(k.pose.vertices || {}).length));
  if (manualVertexKeys) { report.skipped.push(l.name + ': kept mesh (has manual vertex keyforms)'); return; }
  if (l.mesh.userEdited && report.mode !== 'replace-all') return;
  if (Math.abs((l.mesh.spacing || 32) - spacing) < .5 && l.mesh.method === 'contour') return;
  const a = alphaOf(l); if (!a) return;
  l.mesh = M().meshFromAlpha(l.w, l.h, a.rgba, spacing);
  for (const b of l.bindings) if (b.generated) for (const k of b.keys) k.pose.vertices = {};
  report.remeshed.push(l.name); report.remeshedIds.add(l.id);
}
function meshSpacing(part, l) {
  const s = Math.min(l.w, l.h);
  if (EYE_PARTS.has(part) || part === 'brow') return Math.max(4, Math.min(10, s / 3.5));
  if (MOUTH_PARTS.has(part) || part === 'nose') return Math.max(4, Math.min(8, s / 3));
  if (part === 'faceBase') return Math.max(7,Math.min(38,Math.round(s/22)));
  if (part === 'faceDetail') return Math.max(8, Math.min(18, s / 4));
  if (part.startsWith('hair')) return Math.max(10, Math.min(24, s / 4));
  if (part === 'tail') return 24;
  if (part === 'neck') return 14;
  return 0; // keep existing
}

// ---------------------------------------------------------------------------
// Head turn model: points on an ellipsoid fitted to the face are rotated in 3D
// and projected orthographically. Depth offsets give parallax per feature.
// ---------------------------------------------------------------------------
// The skull (hair, hat, ears) is a second, larger ellipsoid around the whole
// head: on the face-sized one alone everything outside the face had no depth,
// so hair and hat only squeezed and never turned with the face.
function headModel(face, settings = {}, skull = null, asym = () => 1) {
  // Turning left/right is stronger than nodding: the face is drawn from the
  // front and the jaw would stretch on a strong up/down nod.
  const k = settings.headStrength ?? (skull ? .6 : .55), kY = settings.headStrengthY ?? (skull ? .4 : k); // 0.8.7: gentler, more natural range
  const cx = face.cx, cy = face.y + face.h * .52, rx = face.w / 2 * 1.12, ry = face.h / 2 * 1.08, rz = (rx + ry) / 2 * .85;
  // The skull is a little wider than the face. Sizing it to the whole hair
  // outline (0.8.6-0.8.8) gave nearly all the hair front-of-head depth, so the
  // whole head slid sideways off the neck in a turn instead of turning; hair
  // beyond the skull now stays near its place, like a real head's outline.
  const sx = skull ? Math.max(rx, Math.min(Math.max(skull.x + skull.w - cx, cx - skull.x) * 1.2, rx * (settings.skullWidth ?? 1.3))) : 0, sy0 = skull ? skull.y - (cy - skull.y) * .15 : 0;
  const sry = skull ? Math.max(ry, (cy - sy0)) : 0;
  function rotate(x, y, z, ax, ay) {
    const t = ax * asym(ax) * k * Math.PI / 180, f = ay * kY * Math.PI / 180;
    // Points on the outline (no depth) keep their place instead of shrinking
    // toward the middle: on a real head, hair from behind comes into view
    // there, so the outline holds. The front still foreshortens fully.
    const zn = Math.max(0, Math.min(1, z / rz)), ct = 1 - (1 - Math.cos(t)) * zn, cf = 1 - (1 - Math.cos(f)) * zn;
    const x1 = x * ct + z * Math.sin(t), z1 = -x * Math.sin(t) + z * Math.cos(t), y2 = y * cf - z1 * Math.sin(f);
    return [x1, y2];
  }
  function surface(px, py) {
    // With a skull the face shape is a softer, wider dome: its steep rim right
    // at the face outline made the jaw lumpy when turning.
    const soft = skull ? 1.3 : 1, u = (px - cx) / (rx * soft), v = (py - cy) / (ry * (skull ? 1.15 : 1)), r2 = u * u + v * v, f = Math.sqrt(Math.max(0, 1 - r2)) * rz;
    if (!skull) return f;
    // The skull fades out smoothly below the face centre (only the face and jaw
    // have depth there); a hard cut folded the hair beside the jaw.
    const below = py > cy ? Math.min(1, (py - cy) / (ry * .5)) : 0, fade = 1 - below * below * (3 - 2 * below);
    if (fade <= 0) return f;
    const su = (px - cx) / sx, sv = Math.min(0, (py - cy) / sry), s2 = su * su + sv * sv;
    return Math.max(f, Math.sqrt(Math.max(0, 1 - s2)) * rz * .8 * fade);
  }
  // Displacement of a document point on the face surface (plus depth offset).
  function displace(px, py, ax, ay, depth = 0) {
    const x = px - cx, y = py - cy, z = surface(px, py) + depth * rz, [x1, y1] = rotate(x, y, z, ax, ay);
    return [x1 - x, y1 - y];
  }
  // Extra displacement from a feature's depth (parallax relative to the surface).
  function parallax(px, py, ax, ay, depth) {
    const a = displace(px, py, ax, ay, depth), b = displace(px, py, ax, ay, 0);
    return [a[0] - b[0], a[1] - b[1]];
  }
  return { cx, cy, rx, ry, rz, displace, parallax, k };
}
const CORNERS = [-30, 0, 30];
function grid2D(fn) { const keys = []; for (const ay of CORNERS) for (const ax of CORNERS) keys.push([[ax, ay], ax === 0 && ay === 0 ? {} : fn(ax, ay)]); return keys; }

// ---------------------------------------------------------------------------
// Main entry. options: { alphaOf(layer)->{w,h,rgba}|null, mode: 'fill'|'refresh'|'replace-all', remesh: bool }
// ---------------------------------------------------------------------------
function autoRig(model, options = {}) {
  if (typeof options === 'boolean') options = { mode: options ? 'replace-all' : 'fill' };
  const alphaOf = options.alphaOf || (() => null);
  const mode = options.mode || 'fill';
  if (!['fill', 'refresh', 'replace-all'].includes(mode)) throw Error('Unknown auto rig mode "' + mode + '" (use fill, refresh or replace-all)');
  const report = { mode, remeshedIds: new Set(), created: [], skipped: [], remeshed: [], clipped: [], issues: [], info: [], bindings: 0, conflicts: 0, parts: {} };
  const A = analyze(model, alphaOf);
  report.issues.push(...A.issues); report.info.push(...A.info);
  for (const l of model.layers) { const p = A.parts.get(l.id); report.parts[l.id] = { name: l.name, part: p.part, side: p.screenSide, manual: p.manual }; }
  // Refresh/replace: drop stale *generated* feature bindings left on layers that are no
  // longer classified as that feature (e.g. a hair strand once misread as a lip). Manual keys stay.
  if (mode !== 'fill')
    for (const { layer: l, part, stale } of staleList(model, A)) {
      const n = l.bindings.length; l.bindings = l.bindings.filter(b => !stale(b));
      report.info.push('Removed ' + (n - l.bindings.length) + ' outdated generated mouth/eye binding(s) from "' + l.name + '" (now classified as ' + (PARTS[part] || part) + ').');
    }
  const P = id => model.parameters.find(p => p.id === id);
  if (A.issues.some(i => i.level === 'error') && !A.faceBase) { report.ok = false; report.summary = 'Auto rig stopped: ' + A.issues.filter(i => i.level === 'error').map(i => i.text).join(' '); return report; }
  const headGroup = model.deformers.find(d => d.id === 'group-head') || ensureDeformer(model, report, { id: 'group-head', name: 'Head', parentId: 'root', pivot: { x: A.face.cx, y: A.face.y + A.face.h } });

  // Remesh recognised parts at a density suitable for their motion.
  if (options.remesh !== false) for (const l of model.layers) { const s = meshSpacing(A.parts.get(l.id).part, l); if (s) remesh(model, report, l, s, alphaOf); }

  // ---- Head: pivot at the neck, tilt (Z), 3D turn warp (X/Y with corner keys).
  const neck = largest(A.of('neck'));
  const pivotY = neck ? neck.y + Math.min(neck.h * .3, A.face.h * .1) : A.face.y + A.face.h * .95;
  if (C().isEmptyPose({ ...headGroup.transform, sx: headGroup.transform.sx - 1, sy: headGroup.transform.sy - 1, opacity: headGroup.transform.opacity - 1 }) && (headGroup.generated || !headGroup.bindings.some(b => !b.generated && !C().bindingIsEmpty(b)))) {
    C().movePivot(headGroup, 'x', A.face.cx); C().movePivot(headGroup, 'y', pivotY);
  }
  for (const b of headGroup.bindings.filter(b => b.legacy && b.generated && (b.parameterId === 'headX' || b.parameterId === 'headY'))) headGroup.bindings.splice(headGroup.bindings.indexOf(b), 1);
  bind(model, report, headGroup, 'headZ', [[-30, { rotation: -30 * .6 }], [0, {}], [30, { rotation: 30 * .6 }]], { interpolation: 'linear' });
  const manualHeadXY = headGroup.bindings.some(b => !b.generated && ['headX', 'headY'].some(id => C().bindingParams(b).includes(id)) && !C().bindingIsEmpty(b));
  const head = A.head, pad = Math.max(head.w, head.h) * .04;
  const warp = ensureDeformer(model, report, { id: 'auto-head-warp', name: 'Head turn warp', type: 'warp', parentId: headGroup.id, pivot: { x: head.cx, y: head.cy }, grid: C().makeWarpGrid({ x: head.x - pad, y: head.y - pad, w: head.w + pad * 2, h: head.h + pad * 2 }, 14, 14) }); // 10x10: a 6x6 grid bent the lips into a wave when looking up
  // Art drawn at a three-quarter angle (the nose well off the face's middle):
  // the drawn pose is the neutral key, and the head can turn further toward
  // profile than back toward the front, where the front-facing side of the face
  // isn't drawn and would only stretch. settings.drawnFacing: 'auto' (default),
  // 'front', 'left' or 'right' (the way the face points on screen).
  const asym = (() => {
    const noses = A.of('nose').filter(l => !l.hidden), nb = noses.length ? union(noses) : null;
    const want = model.settings?.drawnFacing || 'auto', off = nb ? (nb.cx - A.face.cx) / (A.face.w / 2) : 0;
    const dir = want === 'left' ? -1 : want === 'right' ? 1 : want === 'front' ? 0 : Math.abs(off) > .18 ? Math.sign(off) : 0;
    if (!dir) return () => 1;
    const front = model.settings?.frontTurnScale ?? .55;
    report.info.push('The face is drawn at a three-quarter angle, facing screen ' + (dir > 0 ? 'right' : 'left') + '. Turning back toward the front uses ' + Math.round(front * 100) + '% of the range (settings.frontTurnScale); set settings.drawnFacing to "front" if this is wrong. Mirror-copying head keys does not suit three-quarter art.');
    return ax => (ax * dir > 0 ? 1 : front); // +Head X turns the face toward screen right: further that way is toward profile
  })();
  const H = headModel(A.face, model.settings, A.head, asym);
  const chinY = A.face.y + A.face.h, gridBottom = warp.grid.y + warp.grid.h;
  const neckFalloff = y => y <= chinY - A.face.h * .15 ? 1 : 1 - .45 * Math.min(1, (y - (chinY - A.face.h * .15)) / Math.max(1, gridBottom - (chinY - A.face.h * .15)));
  if (manualHeadXY) report.skipped.push('Head turn warp: "Head" already has manual Head X/Y keyforms; generated turn keys were not added (use Replace all to override).');
  const headKey = (ax, ay) => latticeDeltas(warp, (x, y) => { const d = H.displace(x, y, ax, ay), w = neckFalloff(y); return [d[0] * w, d[1] * w]; });
  if (!manualHeadXY) bind(model, report, warp, ['headX', 'headY'], grid2D((ax, ay) => ({ vertices: headKey(ax, ay) })));
  // How the head turn warp really moves a point at a key: its lattice is
  // interpolated between nodes, so it differs from the exact head shape near
  // the face edge. The face warp cancels this real motion (cancelling the
  // exact one left lumps along the jaw).
  const headMoveCache = new Map();
  const headMove = (ax, ay) => {
    const key = ax + ',' + ay; let f = headMoveCache.get(key);
    if (!f) {
      const rest = C().latticeRest(warp.grid), d = headKey(ax, ay), pts = new Float64Array(rest.length);
      for (let i = 0; i < rest.length / 2; i++) { const o = d[i] || [0, 0]; pts[i * 2] = rest[i * 2] + o[0]; pts[i * 2 + 1] = rest[i * 2 + 1] + o[1]; }
      f = (x, y) => { const q = C().warpPoint(warp.grid, pts, x, y); return [q[0] - x, q[1] - y]; };
      headMoveCache.set(key, f);
    }
    return f;
  };

  // ---- Face warp: one shared deformer for every layer of the face (skin colour,
  // shading, lineart, markings) and the facial features, so they all receive the
  // same silhouette change and can never drift apart. The head turn warp moves
  // the face over the 3D head shape; this adds what a sphere misses in a
  // three-quarter view: the far cheek and jaw pull in, the near cheek keeps its
  // volume, and the chin swings toward the turn (it sits forward of the cheeks).
  // Looking down tucks the chin, looking up lengthens the jaw a little.
  // Children can add their own corrective keys on top (Auto-key at a head angle).
  const F = A.face, fpad = Math.max(F.w, F.h) * .08;
  const faceWarp = ensureDeformer(model, report, { id: 'auto-face-warp', name: 'Face', type: 'warp', parentId: warp.id, pivot: { x: F.cx, y: F.y + F.h * .5 }, grid: C().makeWarpGrid({ x: F.x - fpad, y: F.y - fpad, w: F.w + fpad * 2, h: F.h + fpad * 2 }, 16, 16) });
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // The face outline row by row, from the skin layer's alpha (falls back to an
  // ellipse): each row's left and right edge.
  const rowEdges = (() => {
    const fb = A.faceBase, al = fb && alphaOf(fb), rows = new Map();
    const ellipse = y => { const v = (y - (F.y + F.h * .5)) / (F.h / 2), h = F.w / 2 * Math.sqrt(Math.max(.04, 1 - Math.min(1, v * v))); return [F.cx - h, F.cx + h]; };
    if (!al) return ellipse;
    let first = -1, last = -1;
    for (let ly = 0; ly < al.h; ly++) {
      let l = -1, r = -1; const lx0 = Math.max(0, Math.floor(F.x - fb.x) - 2), lx1 = Math.min(al.w, Math.ceil(F.x + F.w - fb.x) + 2); // inside the face (no stray specks)
      for (let lx = lx0; lx < lx1; lx++) if (al.rgba[(ly * al.w + lx) * 4 + 3] > 128) { if (l < 0) l = lx; r = lx; }
      if (l >= 0 && r - l > 4) { rows.set(ly, [fb.x + l, fb.x + r + 1]); if (first < 0) first = ly; last = ly; }
    }
    if (first < 0) return ellipse;
    // Fill gaps and smooth the outline over about 1/12 of the face height:
    // jagged rows (stray pixels, hair notches) made a lumpy jaw when turning.
    const n = last - first + 1, Ls = new Float64Array(n), Rs = new Float64Array(n);
    for (let i = 0, prev = rows.get(first); i < n; i++) { const r = rows.get(first + i) || prev; prev = r; Ls[i] = r[0]; Rs[i] = r[1]; }
    const win = Math.max(2, Math.round(F.h / 12)), Lm = new Float64Array(n), Rm = new Float64Array(n);
    for (let i = 0; i < n; i++) { let sl = 0, sr = 0, c = 0; for (let j = Math.max(0, i - win); j <= Math.min(n - 1, i + win); j++) { sl += Ls[j]; sr += Rs[j]; c++; } Lm[i] = sl / c; Rm[i] = sr / c; }
    return y => { const i = Math.max(0, Math.min(n - 1, Math.round(y - fb.y) - first)); return [Lm[i], Rm[i]]; };
  })();
  // Three-quarter turn of the face. Each row of the face is a cross-section of
  // a rounded box (superellipse |u|^4 + |z|^4 = 1): anime faces are flat at the
  // front with the eyes near the sides, and a sphere crushes anything near the
  // edge (0.8.4: far eye 0.5x, near eye 1.35x). The section is rotated by T,
  // the part turned away is flattened against the far outline, and the result
  // is rescaled so the outline stays put. At a full turn the far eye is ~0.7x
  // as wide and the near eye ~1.1x.
  const turnCache = new Map();
  function turnU(us, T) {
    if (T < 1e-6) return us;
    const key = Math.round(T * 1e4);
    let t = turnCache.get(key);
    if (!t) {
      const c = Math.cos(T), sn = Math.sin(T), f = q => q * c + Math.pow(Math.max(0, 1 - Math.abs(q) ** 4), .25) * sn;
      let M = -Infinity, at = 1; for (let i = 0; i <= 400; i++) { const q = -1 + i / 200, v = f(q); if (v > M) { M = v; at = q; } }
      t = { f, M, at, lo: f(-1) }; turnCache.set(key, t);
    }
    const v = us >= t.at ? t.M : t.f(us);
    return -1 + 2 * (v - t.lo) / (t.M - t.lo);
  }
  // The outline itself follows the head turn warp (so hair and
  // ears stay attached), the chin swings toward the turn, the jaw follows it,
  // and looking down/up tucks/lengthens the chin. Skin, shading and lineart all
  // ride this one warp, so the lineart can never leave the skin.
  const turnK = (model.settings?.faceTurnStrength ?? .48) * Math.PI / 180; // the head warp now also narrows the far side
  const parentX = (x, y, ax) => headMove(ax, 0)(x, y)[0];
  const settings = model.settings || {};
  function faceShape(x, y, ax, ay) {
    const g = asym(ax), s = Math.sign(ax), a = Math.abs(ax) * g / 30, b = ay / 30, T = ax * g * turnK;
    const [L, R] = rowEdges(y), c = (L + R) / 2, hw = Math.max(1, (R - L) / 2);
    const u = Math.max(-1, Math.min(1, (x - c) / hw));
    // The section is steepest right at the outline; easing the slide to zero
    // over the outer fifth keeps the outline smooth between lattice points.
    // Below the mouth the slide hands over to the chin swing: the rows narrow
    // quickly there and a per-row slide made the jaw outline step.
    const vRow = (y - (F.y + F.h * .5)) / (F.h / 2);
    const along = s ? hw * (turnU(u * s, Math.abs(T)) * s - u) * (1 - smooth(.6, .9, Math.abs(u))) * (1 - smooth(.7, 1.05, vRow)) : 0; // no turn: no slide
    // The outline follows the head shape, except that the near cheek and jaw
    // keep their drawn fullness (half on the cheeks, fully along the jaw):
    // pulling them in would uncover the hair behind the jaw.
    const vv = (y - (F.y + F.h * .5)) / (F.h / 2), hold = settings.faceNearHold ?? 0; // 0: the near cheek moves with the head and the hair beside it (holding it back fought the head warp and left lumps)
    // Cheek silhouette: the far cheek flattens in toward the far eye and the
    // near cheek rounds out a little (most at cheekbone height).
    const v = (y - (F.y + F.h * .5)) / (F.h / 2), chin = smooth(.35, 1, v);
    const cheek = smooth(-.6, 0, v) * (1 - smooth(.5, .95, v)), sk = settings.faceCheekStrength ?? 1;
    const farIn = -s * a * F.w * .035 * cheek * sk, nearOut = 0; // a bulge here showed as a lump in the drawn near jaw
    const eL = parentX(L, y, ax) * (s > 0 ? 1 - hold : 1) + (s > 0 ? nearOut : farIn), eR = parentX(R, y, ax) * (s < 0 ? 1 - hold : 1) + (s > 0 ? farIn : nearOut);
    // Outside the face (hair, neck and background beside it) points follow
    // the head turn at their own place, plus the outline's own correction
    // fading out with distance; following the outline's motion made the jaw
    // step where the rows narrow toward the chin.
    const uRaw = (x - c) / hw, px = parentX(x, y, ax);
    const edge = uRaw < -1 ? px + (eL - parentX(L, y, ax)) * (1 - smooth(0, .35, -1 - uRaw))
      : uRaw > 1 ? px + (eR - parentX(R, y, ax)) * (1 - smooth(0, .35, uRaw - 1))
      : eL + (eR - eL) * (u + 1) / 2;
    // Chin swing: the chin moves toward the far side (it sits in front of the
    // cheeks). The near jawline stays on its outline and stretches into a long
    // diagonal; the far jaw is squeezed short between the chin and the far
    // cheek instead of bulging out past it.
    // Measured across the whole face (not per row): narrow chin rows made the
    // chin shear sideways.
    const U = (x - F.cx) / (F.w / 2), nearJaw = Math.max(0, -U * s), farJaw = Math.max(0, U * s);
    const swing = (1 - .92 * smooth(0, .85, nearJaw)) * (1 - .55 * smooth(.35, 1, farJaw));
    // Looking up the lower jaw widens a little (seen from below); looking down it tapers.
    const jaw = smooth(.2, 1, v) * (b > 0 ? .05 : .03) * b * hw * u * (1 - smooth(.85, 1.2, Math.abs(uRaw)));
    const dx = along + edge - parentX(x, y, ax) + s * a * F.w * .08 * chin * swing + jaw;
    // The jaw stays seated on the neck: when looking up the lower face rises
    // only about half as far as the head shape alone would lift it.
    const lift = headMove(ax, ay)(x, y)[1], seat = 0; // 0.8.8: no longer held back on the neck when looking up (that stretched the jaw)
    // Nodding: the head shape lifts the middle of the face more than its sides,
    // which bent the mouth and eyes. Inside the face most of that sideways
    // difference is taken out (the outline still follows the head exactly).
    const pY = (px, py) => headMove(ax, ay)(px, py)[1];
    const flat = ay ? .7 * (pY(c, y) - pY(x, y)) * (1 - u * u * u * u) : 0;
    // Looking up, the lower face rises together with the middle of the face
    // (the nose and mouth sit in front of the face and rise most): the jaw is
    // seen from slightly below, so it keeps its length or gets a little shorter.
    const upFollow = b > 0 ? (settings.faceUpFollow ?? 1) * smooth(-.1, .8, v) * (pY(F.cx, F.y + F.h * .62) - pY(c, y)) : 0;
    // Looking up: the chin and lower jaw rise toward the features (the face is
    // seen from below, so it gets shorter, not longer). Looking down: a small tuck.
    const dy = (b > 0 ? -b * F.h * (settings.faceUpChin ?? .02) : b * F.h * .018) * chin * (1 - .7 * u * u) - Math.abs(a) * F.h * .012 * chin * Math.max(0, -u * s) - lift * seat + flat + upFollow;
    return [dx, dy];
  }
  // faceShape gives the offset that cancels the head warp at the point itself,
  // but the head warp then acts where the point was moved to. A few
  // fixed-point steps make each lattice point land exactly on its target.
  function faceKey(x, y, ax, ay) {
    const P = headMove(ax, ay), d0 = faceShape(x, y, ax, ay), p0 = P(x, y), T = [d0[0] + p0[0], d0[1] + p0[1]];
    let d = d0;
    for (let it = 0; it < 6; it++) { const p = P(x + d[0], y + d[1]); d = [T[0] - p[0], T[1] - p[1]]; }
    return d;
  }
  if (!manualHeadXY) bind(model, report, faceWarp, ['headX', 'headY'], grid2D((ax, ay) => ({ vertices: latticeDeltas(faceWarp, (x, y) => faceKey(x, y, ax, ay)) })));
  // Feature deformers made by an older Auto Rig sat directly on the head warp.
  for (const id of ['auto-nose', 'auto-eye-L', 'auto-eye-R', 'auto-brow-L', 'auto-brow-R', 'auto-mouth']) {
    const d = model.deformers.find(x => x.id === id);
    if (d && d.generated && d.parentId === warp.id) d.parentId = faceWarp.id;
  }

  // ---- Feature deformers with depth parallax.
  const depthOf = { eye: .07, brow: .1, nose: .2, mouth: .12, hairFront: .08, hairSide: -.04, hairBack: -.3, ear: -.12, hairTop: 0, headwear: .04 };
  function parallaxBinding(obj, px, py, depth) {
    if (manualHeadXY || !obj) return;
    if (obj.type === 'warp') bind(model, report, obj, ['headX', 'headY'], grid2D((ax, ay) => { const d = H.parallax(px, py, ax, ay, depth); return { vertices: latticeDeltas(obj, () => d) }; }));
    else bind(model, report, obj, ['headX', 'headY'], grid2D((ax, ay) => { const d = H.parallax(px, py, ax, ay, depth); return { tx: d[0], ty: d[1] }; }));
  }
  const group = (id, name, layers, pivot, depth, parentId = warp.id) => {
    const ls = layers.filter(Boolean); if (!ls.length) return null;
    const b = union(ls), d = ensureDeformer(model, report, { id, name, parentId, pivot: pivot || { x: b.cx, y: b.cy } });
    for (const l of ls) adopt(model, report, l, d.id);
    if (depth !== undefined) parallaxBinding(d, d.pivot.x, d.pivot.y, depth);
    return d;
  };
  // Face base & markings follow the warp directly.
  // Face base & markings follow the shared face warp.
  const faceLayers = [...A.of('faceBase'), ...A.of('faceDetail')];
  for (const l of faceLayers) adopt(model, report, l, faceWarp.id);
  if (A.of('faceBase').length > 1) report.info.push('Face: ' + A.of('faceBase').map(l => '"' + l.name + '"').join(', ') + ' are one face (colour, shading and lineart) and share the "Face" warp.');
  group('auto-nose', 'Nose', A.of('nose'), null, depthOf.nose, faceWarp.id);
  group('auto-hair-front', 'Hair front', A.of('hairFront'), null, depthOf.hairFront);
  group('auto-hair-side', 'Hair sides', A.of('hairSide'), null, depthOf.hairSide);
  group('auto-hair-top', 'Hair top', A.of('hairTop'), null, depthOf.hairTop);
  const backD = group('auto-hair-back', 'Hair back', A.of('hairBack'), null, depthOf.hairBack);
  // Back hair that hangs below the jaw sits right behind the neck: there it
  // follows the jaw instead of sliding the other way (which would show it as
  // stripes under the chin in a three-quarter view).
  if (backD && !manualHeadXY) for (const l of A.of('hairBack')) if (l.mesh && l.y + l.h > chinY - F.h * .2) {
    const lowW = y => smooth(chinY - F.h * .5, chinY - F.h * .12, y);
    bind(model, report, l, ['headX', 'headY'], grid2D((ax, ay) => { const d = H.parallax(backD.pivot.x, backD.pivot.y, ax, ay, depthOf.hairBack); return { vertices: vertexDeltas(l, (x, y) => [-d[0] * lowW(y), -d[1] * lowW(y)]) }; }));
  }
  // Side locks hang at the sides of the head, which hardly move sideways when
  // the head turns (only the face in front does). Their lower parts beside the
  // cheeks stay at the side, so the near cheek outline stays covered and the
  // far lock overlaps the far cheek, as in a real three-quarter view.
  if (!manualHeadXY) for (const l of A.of('hairSide')) if (l.mesh) {
    const w = (x, y) => smooth(F.y + F.h * .45, F.y + F.h * .8, y) * smooth(.6, .98, Math.abs(x - F.cx) / (F.w / 2));
    const keys = grid2D((ax, ay) => ({ vertices: vertexDeltas(l, (x, y) => { const k = w(x, y); if (!k) return null; const t = ax * H.k * Math.PI / 180; return [(-headMove(ax, 0)(x, y)[0] + (x - H.cx) * (Math.cos(t) - 1)) * k * .85, 0]; }) }));
    if (keys.some(([, p]) => p.vertices && Object.keys(p.vertices).length)) bind(model, report, l, ['headX', 'headY'], keys);
  }
  // Hats: one rigid accessory resting on the scalp. Pivot at the contact point
  // (bottom centre), follows the head turn warp and tilt; no physics.
  const hats = A.of('headwear');
  if (hats.length) { const b = union(hats); group('auto-headwear', 'Hat / headwear', hats, { x: b.cx, y: b.y + b.h * .9 }, depthOf.headwear); }

  // ---- Ears: twitch rotation at the base + parallax.
  for (const side of ['viewLeft', 'viewRight']) {
    const ears = A.of('ear', side); if (!ears.length) continue;
    const b = union(ears), cs = charSide(side), d = group('auto-ear-' + cs, 'Ear ' + cs, ears, { x: b.cx, y: b.y + b.h * .92 }, depthOf.ear);
    const out = side === 'viewLeft' ? -1 : 1;
    bind(model, report, d, 'ear' + cs, [[-1, { rotation: -10 * out }], [0, {}], [1, { rotation: 10 * out }]], { interpolation: 'smooth' });
  }

  // ---- Hair sway: each hair group has its own sway (and spring in Live), so
  // bangs, sides, back hair and the ahoge move with different weight. Roots stay
  // on the scalp, tips bend most; an ahoge grows upwards, so its root is at the bottom.
  const SWAY = { hairFront: 'hairFrontSway', hairSide: 'hairSideSway', hairBack: 'hairBackSway', hairTop: 'ahogeSway' };
  const hairLayers = [...A.of('hairFront'), ...A.of('hairSide'), ...A.of('hairBack'), ...A.of('hairTop')];
  // Shading / highlight / lineart layers bend exactly like the lock they belong
  // to (same name without the suffix, or the larger hair layer covering them),
  // so they never slide off it.
  const stem = n => n.toLowerCase().replace(/[_ .-]*(?:shade|shadow|shading|highlights?|hl|line(?:art)?|colou?r|base)(?=$|[_ .-]|\d)/g, '');
  const cover = (o, l) => { const ix = Math.max(0, Math.min(o.x + o.w, l.x + l.w) - Math.max(o.x, l.x)), iy = Math.max(0, Math.min(o.y + o.h, l.y + l.h) - Math.max(o.y, l.y)); return ix * iy / Math.max(1, l.w * l.h); };
  const ownerOf = l => hairLayers.find(o => o !== l && stem(o.name) === stem(l.name) && o.w * o.h > l.w * l.h)
    || (/shade|shadow|highlight|line/i.test(l.name) ? hairLayers.filter(o => o !== l && A.parts.get(o.id).part === A.parts.get(l.id).part && o.w * o.h > l.w * l.h && cover(o, l) > .8).sort((p, q) => q.w * q.h - p.w * p.h)[0] : null) || l;
  for (const l of hairLayers) {
    if (!l.mesh) continue;
    const o = ownerOf(l), part = A.parts.get(o.id).part, param = P(SWAY[part]) ? SWAY[part] : 'hairSway', up = part === 'hairTop';
    if (o !== l) report.info.push('"' + l.name + '" bends with its hair lock "' + o.name + '".');
    const amp = Math.min(o.w * (part === 'hairFront' ? .08 : up ? .12 : .14), part === 'hairFront' ? 10 : 18);
    const make = s => ({ vertices: vertexDeltas(l, (x, y) => { const f = (y - o.y) / o.h, t = Math.max(0, Math.min(1, up ? 1 - f : f)); return [s * amp * t ** 1.6, (up ? 1 : -1) * Math.abs(s) * amp * .08 * t ** 2]; }) });
    if (param !== 'hairSway') l.bindings = l.bindings.filter(b => !(b.generated && b.parameterId === 'hairSway'));
    bind(model, report, l, param, [[-1, make(-1)], [0, {}], [1, make(1)]], { interpolation: 'smooth' });
  }

  // ---- Eyes: blink (contour-following lids, collapsing white, clipped iris) and gaze.
  for (const side of ['viewLeft', 'viewRight']) {
    const e = A.eyes[side]; if (!e) continue;
    // Clip to this eye's white. A link to the other eye's white (left by an
    // older rig whose eyes were mixed up) is removed: it hides the iris.
    const otherWhite = A.eyes[side === 'viewLeft' ? 'viewRight' : 'viewLeft']?.white;
    const clipToWhite = l => {
      if (otherWhite && l.clip.includes(otherWhite.id)) { l.clip = l.clip.filter(id => id !== otherWhite.id); report.info.push('"' + l.name + '" was clipped to the other eye\'s white; fixed.'); }
      if (!l.clip.includes(e.white.id)) { l.clip.push(e.white.id); report.clipped.push(l.name + ' → ' + e.white.name); }
    };
    const cs = charSide(side), blink = 'blink' + cs;
    const d = group('auto-eye-' + cs, 'Eye ' + cs, e.parts, { x: e.rect.cx, y: e.rect.cy }, depthOf.eye, faceWarp.id);
    const pr = e.profile, closeAt = x => { const [t, b] = pr.at(x); return t + (b - t) * .68; };
    const upperMove = x => { const [t] = pr.at(x); return closeAt(x) - t; }, lowerMove = x => { const [, b] = pr.at(x); return closeAt(x) - b; };
    // Fade movement to zero beyond the eye corners so the lid ends stay anchored.
    const span = x => { const m = (pr.x1 - pr.x0) * .06; return x < pr.x0 ? Math.max(0, 1 - (pr.x0 - x) / Math.max(1, m)) : x > pr.x1 ? Math.max(0, 1 - (x - pr.x1) / Math.max(1, m)) : 1; };
    for (const l of [...e.upperLashes, ...e.upperLids]) {
      if (!l.mesh) continue;
      const isLid = A.parts.get(l.id).part === 'upperLid';
      bind(model, report, l, blink, [[0, {}], [1, { vertices: vertexDeltas(l, (x, y, lx, ly) => { const f = isLid ? .45 + .55 * (ly / l.h) : 1; return [0, upperMove(x) * span(x) * f]; }) }]]);
    }
    for (const l of [...e.lowerLashes, ...e.lowerLids]) if (l.mesh) bind(model, report, l, blink, [[0, {}], [1, { vertices: vertexDeltas(l, x => [0, lowerMove(x) * span(x)]) }]]);
    // The white collapses onto the closing line (iris is clipped to it). The last
    // stretch fades it out so the zero-height sliver never shows.
    if (e.white?.mesh) {
      const collapse = f => vertexDeltas(e.white, (x, y) => [0, (closeAt(x) - y) * f]);
      bind(model, report, e.white, blink, [[0, {}], [.8, { vertices: collapse(.8) }], [1, { vertices: collapse(1), opacity: -1 }]]);
    }
    const whiteW = e.rect.w, whiteH = e.rect.h;
    for (const l of [...e.irises, ...e.pupils, ...e.highlights]) {
      const part = A.parts.get(l.id).part, irisW = largest(e.irises)?.w || l.w;
      const f = part === 'eyeHighlight' ? .6 : 1, mx = Math.max(3, (whiteW - irisW) / 2 * .8) * f, my = Math.max(2, whiteH * .16) * f;
      bind(model, report, l, 'gazeX', [[-1, { tx: -mx }], [0, {}], [1, { tx: mx }]]);
      if (part === 'pupil' && l.mesh) { const pcx = l.x + l.w / 2, pcy = l.y + l.h / 2, size = k => ({ vertices: vertexDeltas(l, (x, y) => [(x - pcx) * k, (y - pcy) * k]) }); bind(model, report, l, 'pupilSize', [[-1, size(-.35)], [0, {}], [1, size(.4)]], { interpolation: 'smooth' }); }
      bind(model, report, l, 'gazeY', [[-1, { ty: my }], [0, {}], [1, { ty: -my }]]);
      if (e.white) clipToWhite(l);
      else if (l.mesh) bind(model, report, l, blink, [[0, {}], [1, { vertices: vertexDeltas(l, (x, y) => [0, (e.rect.y + e.rect.h * .7 - y)]) }]]);
    }
    // Shading painted on the eye white stays put and is clipped to the white,
    // so it vanishes with the white when the eye closes.
    if (e.white) for (const l of e.shades) clipToWhite(l);
    // Brows for this side.
    const brows = A.brows[side];
    if (brows.length) {
      const b = union(brows), bd = group('auto-brow-' + cs, 'Brow ' + cs, brows, { x: b.cx, y: b.cy }, depthOf.brow, faceWarp.id);
      const lift = Math.max(4, whiteH * .42), out = side === 'viewLeft' ? -1 : 1;
      bind(model, report, bd, 'brow' + cs + 'Y', [[-1, { ty: lift * .6 }], [0, {}], [1, { ty: -lift }]], { interpolation: 'smooth' });
      bind(model, report, bd, 'brow' + cs + 'Angle', [[-1, { rotation: 16 * out }], [0, {}], [1, { rotation: -16 * out }]], { interpolation: 'smooth' });
      for (const l of brows) if (l.mesh) {
        const inner = x => { const t = (x - b.x) / b.w; return side === 'viewLeft' ? t : 1 - t; }; // 1 at the end nearest the face centre
        const form = s => ({ vertices: vertexDeltas(l, x => { const t = Math.max(0, Math.min(1, inner(x))), arch = 1 - (2 * t - 1) ** 2; return [0, s * lift * .75 * t ** 1.5 - s * lift * .2 * arch]; }) });
        bind(model, report, l, 'brow' + cs + 'Form', [[-1, form(-1)], [0, {}], [1, form(1)]], { interpolation: 'smooth' });
      }
    }
  }

  // ---- Mouth: warp for form/width/vowels, per-layer open/close, clipping.
  const mo = A.mouth;
  if (mo.parts.length && mo.rect) {
    const r = mo.rect, mpx = r.w * .3, mpy = r.h * .8;
    const mw = ensureDeformer(model, report, { id: 'auto-mouth', name: 'Mouth', type: 'warp', parentId: faceWarp.id, pivot: { x: r.cx, y: r.cy }, grid: C().makeWarpGrid({ x: r.x - mpx, y: r.y - mpy, w: r.w + mpx * 2, h: r.h + mpy * 2 }, 8, 4) }); // 8x4: a 4x2 grid bent a smile into a sharp V
    for (const l of mo.parts) adopt(model, report, l, mw.id);
    parallaxBinding(mw, r.cx, r.cy, depthOf.mouth);
    // The visible opening, not the layer boxes: interiors are usually painted up
    // under the upper lip and down under the lower lip, and lip-skin layers can
    // reach the chin. Upper edge = lowest upper-lip edge, lower edge = highest
    // lower-lip edge, both limited to the interior.
    const vis = ls => ls.filter(visible).map(l => profile(l, alphaOf(l), 64)).filter(Boolean);
    const upperProfiles = vis(mo.upperLip), lowerProfiles = vis(mo.lowerLip);
    const ip = mo.interior && mo.profile, cyRest = r.cy;
    const inTop = x => ip ? ip.at(x)[0] : cyRest - r.h * .1, inBot = x => ip ? ip.at(x)[1] : cyRest + r.h * .1;
    const openBot = x => { let b = inBot(x); for (const p of lowerProfiles) if (x >= p.x0 && x <= p.x1) b = Math.min(b, Math.max(p.at(x)[0], inTop(x) + 2)); return b; };
    const openTop = x => { let t = inTop(x); for (const p of upperProfiles) if (x >= p.x0 && x <= p.x1) t = Math.max(t, Math.min(p.at(x)[1], openBot(x) - 2)); return t; };
    const cx = r.cx, hw = r.w / 2, oTop = openTop(cx), oBot = openBot(cx), oh = Math.max(6, oBot - oTop), cy = (oTop + oBot) / 2;
    // Space between the opening and the chin: no mouth shape may push the lips past it.
    const room = A.face ? Math.max(oh * .4, (A.face.y + A.face.h - oBot) * .6) : oh;
    // Movement fades out away from the mouth (to zero around the chin and nose)
    // so lip-skin layers and the face around the mouth stretch smoothly.
    const fade = (u, v) => { const fv = Math.abs(v) <= 1 ? 1 : Math.max(0, 1 - (Math.abs(v) - 1) / 3), fu = Math.abs(u) <= 1 ? 1 : Math.max(0, 1 - (Math.abs(u) - 1) / .8); return fv * fu; };
    const lat = fn => ({ vertices: latticeDeltas(mw, (x, y) => { const U = (x - cx) / hw, v = (y - cy) / (oh / 2), u = Math.max(-1, Math.min(1, U)), f = fade(U, v); const d = fn(u, Math.max(-1, Math.min(1, v)), x, y); return [d[0] * f, d[1] * f]; }) });
    bind(model, report, mw, 'mouthForm', [
      [-1, lat(u => [u * r.w * .02, (u * u) * oh * .55 - (1 - u * u) * oh * .12])],
      [0, {}],
      [1, lat(u => [u * r.w * .05, -(u * u) * oh * .7 + (1 - u * u) * oh * .15])],
    ], { interpolation: 'smooth' });
    bind(model, report, mw, 'mouthWidth', [[-1, lat(u => [-u * hw * .22, 0])], [0, {}], [1, lat(u => [u * hw * .22, 0])]]);
    // A mouth drawn open rests closed (0); shut, it is a little narrower than the
    // drawn opening with the corners raised into a soft closed smile, and widens
    // back to the drawing as it opens. The corner makeup follows the corners.
    // It also sits lower: the lips meet near the middle of the drawn opening,
    // not right under the upper lip, so it is not crowded under the nose.
    const drop = Math.min(oh * .36, room * .45);
    if (mo.drawnOpen) bind(model, report, mw, 'mouth', [[0, lat(u => [-u * hw * .3, drop - (u * u) * oh * .26 + (1 - u * u) * oh * .04])], [.5, {}], [1, {}]]);
    // Vowels change the shape of the opening (jaw drop = lower half, lips = width).
    // round pulls the corners in and down into an oval (O, U).
    const vowel = (wide, tall, round = 0) => lat((u, v) => [u * hw * wide, Math.max(0, v) * Math.min(oh * .5 * tall, room) + Math.min(0, v) * oh * .12 * tall + round * Math.abs(u) ** 2 * oh * .25]);
    bind(model, report, mw, 'vowelA', [[0, {}], [1, vowel(.04, 1.7)]]);
    bind(model, report, mw, 'vowelI', [[0, {}], [1, vowel(.26, -1.9)]]);
    bind(model, report, mw, 'vowelU', [[0, {}], [1, vowel(-.42, -.45, .4)]]);
    bind(model, report, mw, 'vowelE', [[0, {}], [1, vowel(.16, -.1)]]);
    bind(model, report, mw, 'vowelO', [[0, {}], [1, vowel(-.3, 1.2, .6)]]);
    // Alternative closed-mouth lines drawn as separate layers ("…Smile",
    // "…Neutral"): only one shows at a time, switched by Mouth form, so the
    // resting mouth never shows a double line.
    for (const lips of [mo.upperLip, mo.lowerLip]) {
      const smileL = lips.filter(l => visible(l) && /smile|happy|笑/i.test(l.name)), neutralL = lips.filter(l => visible(l) && /neutral|normal|default|rest/i.test(l.name));
      if (!smileL.length || !neutralL.length) continue;
      for (const l of smileL) bind(model, report, l, 'mouthForm', [[-1, { opacity: -1 }], [0, { opacity: -1 }], [1, {}]]);
      for (const l of neutralL) bind(model, report, l, 'mouthForm', [[-1, {}], [0, {}], [1, { opacity: -1 }]]);
      report.info.push('Mouth lines: ' + neutralL.map(l => '"' + l.name + '"').join(', ') + ' shows at rest; ' + smileL.map(l => '"' + l.name + '"').join(', ') + ' fades in as Mouth form goes to smile.');
    }
    // Independent corners (asymmetric smirk). Character left = screen right.
    for (const [id, dir] of [['mouthCornerL', 1], ['mouthCornerR', -1]]) {
      const corner = s => lat(u => { const t = Math.max(0, u * dir); return [u * 0 + dir * t * t * hw * .05 * Math.max(0, s), -s * t * t * oh * .6]; });
      bind(model, report, mw, id, [[-1, corner(-1)], [0, {}], [1, corner(1)]], { interpolation: 'smooth' });
    }
    // Tongue: forward/down and bigger (out), sideways, up/down. It stays inside
    // the mouth: in most PSDs it is drawn under the lower-lip skin.
    for (const l of mo.tongue) if (l.mesh) {
      // Out = towards the viewer: it grows from its base and rises into the
      // opening (teeth and lips drawn above it still cover the sides).
      const tx = l.x + l.w / 2, ty = l.y + l.h;
      bind(model, report, l, 'tongueOut', [[0, {}], [1, { vertices: vertexDeltas(l, (x, y) => [(x - tx) * .35, (y - ty) * .45 - oh * .12]) }]], { interpolation: 'smooth' });
      bind(model, report, l, 'tongueX', [[-1, { tx: -l.w * .22 }], [0, {}], [1, { tx: l.w * .22 }]], { interpolation: 'smooth' });
      bind(model, report, l, 'tongueY', [[-1, { ty: oh * .2 }], [0, {}], [1, { ty: -oh * .25 }]], { interpolation: 'smooth' });
    }
    // Open / close on layers.
    const mouthParam = P('mouth');
    if (mo.interior && mo.drawnOpen && mo.profile) {
      // The lips meet just below the upper lip (it barely moves); M/B/P close here.
      const top = openTop, bot = openBot, closeY = x => top(x) + Math.max(1, (bot(x) - top(x)) * .12);
      const neutralValue = .5;
      const mouthBindings = model.layers.concat(model.deformers).some(o => o.bindings.some(b => C().bindingParams(b).includes('mouth') && !b.generated && !C().bindingIsEmpty(b)));
      // The character rests with the mouth closed (not showing teeth); the
      // artwork as drawn is keyed at 0.5. A user-chosen default is kept when
      // the mouth already has manual keys.
      if (!mouthBindings && Math.abs(mouthParam.defaultValue) > 1e-9) {
        mouthParam.defaultValue = 0;
        report.info.push('"Mouth open" rests at 0 (closed). The artwork is drawn with an open mouth, so 0 = closed, 0.5 = as drawn, 1 = wide open.');
      }
      const nv = neutralValue, open = 1.75; // wide-open stretch of the interior height
      // hide: the part fades out over the last 25% of closing (teeth, tongue,
      // throat and the lower lip line), so a shut mouth is one clean line.
      const keysFor = (l, closedFn, wideFn, hide) => bind(model, report, l, 'mouth', (hide
        ? [[0, { vertices: vertexDeltas(l, closedFn), opacity: hide === true ? -1 : -hide }], [nv * .25, { vertices: vertexDeltas(l, (x, y) => closedFn(x, y).map(d => d * .75)) }], [nv, {}], [1, { vertices: vertexDeltas(l, wideFn) }]]
        : [[0, { vertices: vertexDeltas(l, closedFn) }], [nv, {}], [1, { vertices: vertexDeltas(l, wideFn) }]]).filter((k, i, a) => a.findIndex(z => z[0] === k[0]) === i));
      // Interior: collapses to the lip line (fading out over the last 20%), stretches when wide open.
      const lowerShiftAt = x => Math.min((bot(x) - top(x)) * (open - 1), room);
      // Interior: stretches across the opening; below the lower lip edge it moves
      // exactly like the lip skin covering it, so it never peeks out under the chin.
      const lipEnd = Math.max(0, ...mo.lowerLip.filter(visible).map(l => l.y + l.h));
      const interiorWeight = (x, y) => { const t = top(x), b = bot(x); if (y <= b) return Math.max(0, (y - t) / Math.max(1, b - t)); return lipEnd > b ? Math.max(0, 1 - (y - b) / Math.max(8, lipEnd - b)) : 1; };
      if (mo.interior.mesh) {
        const shut = f => vertexDeltas(mo.interior, (x, y) => [0, (closeY(x) - y) * f]);
        bind(model, report, mo.interior, 'mouth', [[0, { vertices: shut(1), opacity: -1 }], [nv * .25, { vertices: shut(.75) }], [nv, {}], [1, { vertices: vertexDeltas(mo.interior, (x, y) => [0, interiorWeight(x, y) * lowerShiftAt(x)]) }]]);
      }
      const lowerShift = x => Math.min((bot(x) - top(x)) * (open - 1), room), closeShift = x => closeY(x) - bot(x);
      // Lower-lip skin below the lip edge stays attached to the chin: full
      // movement at the edge, fading to none at the layer's bottom.
      // One falloff for every lower-lip layer (line, colour, shading, skin), ending
      // at the bottom of the lowest one: each layer then moves the same at the
      // same point, so the thin lip line keeps its shape instead of being
      // squashed into a smear (0.7.7 used each layer's own bottom edge).
      const lowEnd = Math.max(0, ...mo.lowerLip.filter(visible).map(l => l.y + l.h));
      const lipWeight = (l, x, y) => { const e = bot(x), end = Math.max(lowEnd, l.y + l.h); return y <= e ? 1 : Math.max(0, 1 - (y - e) / Math.max(8, end - e)); };
      // The lower lip's outline (a line layer spanning the mouth) would sit on the
      // upper lip line when shut and read as a doubled, smeared line: it fades out.
      const lipLine = l => /line|outline|lineart|ink/i.test(l.name) && l.w > mo.interior.w * .5;
      // Lip colour and shading painted around an open mouth bunch up into a band
      // above and a smudge below the shut lips: they mostly fade out.
      const lipPaint = l => /colou?r|shade|shadow|shading|tint|blush/i.test(l.name) ? .85 : false;
      for (const l of mo.lowerLip) if (l.mesh) keysFor(l, (x, y) => [0, closeShift(x) * lipWeight(l, x, y)], (x, y) => [0, lowerShift(x) * lipWeight(l, x, y)], lipLine(l) || lipPaint(l));
      for (const l of mo.lowerTeeth) if (l.mesh) keysFor(l, x => [0, closeShift(x)], x => [0, lowerShift(x)], true);
      for (const l of mo.tongue) if (l.mesh) keysFor(l, x => [0, closeShift(x) * .9], x => [0, lowerShift(x) * .8], true);
      // Further interior layers (throat, back of mouth) sit deep: they follow the jaw halfway.
      const deep = mo.interiors.filter(l => l !== mo.interior);
      for (const l of deep) if (l.mesh) keysFor(l, x => [0, closeShift(x) * .5], x => [0, lowerShift(x) * .5], true);
      for (const l of mo.upperTeeth) if (l.mesh) keysFor(l, () => [0, -1], () => [0, 0], true);
      for (const l of mo.upperLip) if (l.mesh) keysFor(l, () => [0, 1], x => [0, -Math.min(2, lowerShift(x) * .05)], lipPaint(l));
      // Clip teeth and tongue to the mouth interior.
      for (const l of [...mo.upperTeeth, ...mo.lowerTeeth, ...mo.tongue, ...deep]) if (!l.clip.includes(mo.interior.id)) { l.clip.push(mo.interior.id); report.clipped.push(l.name + ' → ' + mo.interior.name); }
      // Skin covers fade in when closed only if the face has a hole under the mouth.
      const faceAlpha = A.faceBase && alphaOf(A.faceBase);
      if (mo.covers.length && faceAlpha) {
        let s = 0, n = 0; const fb = A.faceBase;
        for (let y = Math.round(r.y); y < r.y + r.h; y++) for (let x = Math.round(r.x); x < r.x + r.w; x++) { const lx = x - fb.x, ly = y - fb.y; if (lx >= 0 && ly >= 0 && lx < fb.w && ly < fb.h) { s += faceAlpha.rgba[(ly * fb.w + lx) * 4 + 3]; n++; } }
        if (n && s / n < 200) for (const l of mo.covers) {
          if (l.opacity === 0 || l.hidden) { l.autoRigOriginal = { opacity: l.opacity, hidden: l.hidden }; l.opacity = 1; l.hidden = false; }
          bind(model, report, l, 'mouth', [[0, {}], [nv, { opacity: -1 }], [1, { opacity: -1 }]]);
          report.info.push(l.name + ' fades in when the mouth closes (the face layer has a hole under the mouth).');
        }
      }
    } else if (mouthParam) {
      for (const l of mo.lowerLip) if (l.mesh) bind(model, report, l, 'mouth', [[0, {}], [1, { ty: Math.max(3, r.h * .5) }]]);
    }
  }

  // ---- Neck follows the chin a little so the head stays attached.
  const bodyTorso = union(A.of('torso').filter(visible)), bodyFollow = bodyTorso ? A.face.w * (model.settings?.bodyFollow ?? .035) : 0;
  const bodyW = y => { if (!bodyTorso) return 0; const top = Math.min(chinY, bodyTorso.y), bot = bodyTorso.y + bodyTorso.h, t = Math.max(0, Math.min(1, (bot - y) / Math.max(1, bot - top - (bodyTorso.y - top) - bodyTorso.h * .25))); return t * t * (3 - 2 * t); };
  if (neck?.mesh && !manualHeadXY) {
    adopt(model, report, neck, neck.parentId); // keep its body parent
    bind(model, report, neck, ['headX', 'headY'], grid2D((ax, ay) => {
      const d = H.displace(A.face.cx, chinY, ax, ay), w = neckFalloff(chinY) * .55;
      // Looking up the chin rises off the neck; the neck just under the chin
      // stretches up with it (easing to nothing at the collar), or the empty
      // space behind the chin would show (the neck art stops at the jaw).
      const fs0 = ay > 0 ? faceShape(F.cx, chinY, ax, ay) : null, hm = ay > 0 ? headMove(ax, ay)(F.cx, chinY) : null, up = ay > 0 ? fs0[1] + hm[1] : 0;
      const collar = neck.y + neck.h * .8;
      return { vertices: vertexDeltas(neck, (x, y, lx, ly) => {
        const t = Math.max(0, 1 - ly / (neck.h * .8)), bx = bodyFollow * bodyW(y) * ax / 30;
        if (ay <= 0) return [d[0] * w * t + bx, d[1] * w * t * .5];
        const tu = y <= chinY ? 1 : Math.max(0, 1 - (y - chinY) / Math.max(1, collar - chinY)), e = tu * tu * (3 - 2 * tu);
        return [d[0] * w * t + bx, Math.min(d[1] * w * t * .5, up * e)];
      }) };
    }));
    // Tilt: the head rotates about its pivot near the top of the neck. The neck
    // bends with it, fully at the top and not at all inside the collar.
    const hp = headGroup.pivot, bottom = neck.y + neck.h * .85;
    const bend = deg => ({ vertices: vertexDeltas(neck, (x, y) => {
      const t = y <= hp.y ? 1 : Math.max(0, 1 - (y - hp.y) / Math.max(1, bottom - hp.y)), a = deg * Math.PI / 180 * t * t * (3 - 2 * t), dx = x - hp.x, dy = y - hp.y;
      return [dx * Math.cos(a) - dy * Math.sin(a) - dx, dx * Math.sin(a) + dy * Math.cos(a) - dy];
    }) });
    if (!C().findBinding(neck, ['headZ']) || C().findBinding(neck, ['headZ']).generated) bind(model, report, neck, 'headZ', [[-30, bend(-30 * .6)], [0, {}], [30, bend(30 * .6)]], { interpolation: 'linear' });
  }

  // ---- Body: arms, breathing, tail.
  const upper = model.deformers.find(d => d.id === 'group-upperBody');
  for (const side of ['viewLeft', 'viewRight']) {
    const arms = A.of('arm', side), hands = A.of('hand', side); if (!arms.length) continue;
    const b = union(arms), cs = charSide(side), parent = upper ? upper.id : 'root';
    const d = ensureDeformer(model, report, { id: 'auto-arm-' + cs, name: 'Arm ' + cs, parentId: parent, pivot: { x: b.cx + (side === 'viewLeft' ? b.w * .15 : -b.w * .15), y: b.y + Math.min(b.h * .06, 40) } });
    for (const l of [...arms, ...hands]) adopt(model, report, l, d.id);
    const out = side === 'viewLeft' ? 1 : -1;
    bind(model, report, d, 'arm' + cs, [[-1, { rotation: -5 * out }], [0, {}], [1, { rotation: 5 * out }]], { interpolation: 'smooth' });
  }
  if (upper) {
    const ub = union(model.layers.filter(l => l.parentId === upper.id || ['torso', 'arm', 'hand', 'neck'].includes(A.parts.get(l.id).part)).filter(visible));
    bind(model, report, upper, 'breath', [[0, {}], [1, { sx: .008, sy: .014, ty: -(ub ? ub.h * .004 : 2) }]], { interpolation: 'smooth' });
  }
  // The upper body follows a head turn a little (the shoulders turn with the
  // head; a frozen body under a turning head looks pasted on). The torso bends
  // from the hips: full shift at the shoulders, none at the bottom. Sleeves and
  // the base of the neck shift with the shoulders so nothing separates.
  if (bodyFollow && !manualHeadXY) {
    const torsos = A.of('torso').filter(l => l.mesh && !l.hidden);
    for (const l of torsos) bind(model, report, l, 'headX', [[-30, { vertices: vertexDeltas(l, (x, y) => [-bodyFollow * bodyW(y), 0]) }], [0, {}], [30, { vertices: vertexDeltas(l, (x, y) => [bodyFollow * bodyW(y), 0]) }]], { interpolation: 'linear' });
    for (const cs of ['L', 'R']) { const d = model.deformers.find(x => x.id === 'auto-arm-' + cs); if (d) bind(model, report, d, 'headX', [[-30, { tx: -bodyFollow * bodyW(d.pivot.y) }], [0, {}], [30, { tx: bodyFollow * bodyW(d.pivot.y) }]], { interpolation: 'linear' }); }
  }
  const tails = A.of('tail');
  const tailGroup = model.deformers.find(d => d.id === 'group-tail');
  for (const l of tails) {
    if (!l.mesh) continue;
    const bx = l.x + l.w * .18, by = l.y + l.h * .1, maxD = Math.hypot(Math.max(bx - l.x, l.x + l.w - bx), Math.max(by - l.y, l.y + l.h - by));
    const make = s => ({ vertices: vertexDeltas(l, (x, y) => {
      const dx = x - bx, dy = y - by, t = Math.min(1, Math.hypot(dx, dy) / maxD), a = s * 14 * Math.PI / 180 * t ** 1.5;
      return [dx * Math.cos(a) - dy * Math.sin(a) - dx, dx * Math.sin(a) + dy * Math.cos(a) - dy];
    }) });
    bind(model, report, l, 'tail', [[-1, make(-1)], [0, {}], [1, make(1)]], { interpolation: 'smooth' });
  }
  if (tailGroup && tails.length) bind(model, report, tailGroup, 'tail', [[-1, { rotation: -3 }], [0, {}], [1, { rotation: 3 }]], { interpolation: 'smooth' });

  // Measure artwork that clipping hides at rest (visible pixels outside the mask, not covered above).
  for (const l of model.layers) {
    if (!l.clip.length || l.hidden || !l.opacity) continue;
    const loss = clipLoss(model, l, alphaOf);
    if (loss > 0) report.info.push(loss + ' visible edge pixel(s) of ' + l.name + ' fall outside its clipping mask and are trimmed at rest.');
  }
  // Drop deformers this generator created earlier that are now empty.
  for (const d of model.deformers.filter(d => d.generated && d.id.startsWith('auto-'))) {
    const used = model.layers.some(l => l.parentId === d.id) || model.deformers.some(c => c.parentId === d.id);
    if (!used && !d.bindings.some(b => !b.generated)) model.deformers.splice(model.deformers.indexOf(d), 1);
  }
  const v = C().validate(model);
  report.ok = !v.errors.length;
  if (v.errors.length) report.issues.push(...v.errors.map(text => ({ level: 'error', text })));
  delete report.remeshedIds;
  if(globalThis.repairLips){
    const generated=model.layers.filter(l=>l.bindings.some(b=>b.generated&&b.parameterId==='mouth')&&!l.bindings.some(b=>!b.generated&&b.parameterId==='mouth'))
    const repaired=globalThis.repairLips({layers:generated})
    if(repaired.changed){
      generated.forEach((l,i)=>{l.bindings=repaired.layers[i].bindings})
      report.info.push('Stabilized '+repaired.changed+' generated mouth keys.')
    }
  }
  alignMouthMarks(model, report, A, alphaOf);
  const problems = report.issues.filter(i => i.level !== 'info').length;
  report.summary = (report.ok ? 'Auto rig complete' : 'Auto rig finished with errors') + ': ' + report.bindings + ' keyform bindings, ' + report.created.length + ' new deformers, ' + report.clipped.length + ' clipping links, ' + report.remeshed.length + ' layers remeshed' + (report.conflicts ? ', ' + report.conflicts + ' manual bindings kept' : '') + (problems ? ', ' + problems + ' artwork issue(s) to review' : '') + '.';
  return report;
}
// Mouth-corner markings (clown circles, dimples) keep the place the artist
// drew them relative to the closed-mouth line: the resting mouth is narrower
// and lower than the drawn opening, and following the mouth warp alone left
// the circles above and outside the ends of the line.
function alignMouthMarks(model, report, A, alphaOf) {
  const mo = A.mouth; if (!mo || !mo.drawnOpen || !mo.marks.length) return;
  const restOpacity = C().evaluate(model, { mouth: 0 });
  // The closed-mouth line: an upper-lip line layer that shows at rest.
  const lines = mo.upperLip.filter(l => visible(l) && l.mesh && /line/i.test(l.name) && restOpacity.get(l.id).opacity > .5);
  const line = largest(lines); if (!line) return;
  const la = alphaOf(line); if (!la) return;
  // Drawn line ends (artwork coordinates).
  let x0 = la.w, x1 = -1;
  for (let y = 0; y < la.h; y++) for (let x = 0; x < la.w; x++) if (la.rgba[(y * la.w + x) * 4 + 3] > 64) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  if (x1 < 0) return;
  const endY = x => { let s = 0, n = 0; for (let y = 0; y < la.h; y++) for (let dx = 0; dx < 3; dx++) if (la.rgba[(y * la.w + x + (x === x0 ? dx : -dx)) * 4 + 3] > 64) { s += y; n++; } return n ? s / n : la.h / 2; };
  const drawnEnds = [[line.x + x0, line.y + endY(x0)], [line.x + x1 + 1, line.y + endY(x1)]];
  const mid = (drawnEnds[0][0] + drawnEnds[1][0]) / 2;
  report.remeshedIds = report.remeshedIds || new Set();
  for (const mark of mo.marks.filter(l => visible(l) && l.mesh)) {
    const ma = alphaOf(mark); if (!ma) continue;
    // Drawn centre of the marking on each side of the mouth.
    const cen = [[0, 0, 0], [0, 0, 0]];
    for (let y = 0; y < ma.h; y++) for (let x = 0; x < ma.w; x++) if (ma.rgba[(y * ma.w + x) * 4 + 3] > 64) { const c = cen[mark.x + x < mid ? 0 : 1]; c[0] += mark.x + x; c[1] += mark.y + y; c[2]++; }
    const sides = cen.map((c, i) => c[2] ? { offset: [c[0] / c[2] - drawnEnds[i][0], c[1] / c[2] - drawnEnds[i][1]], centre: [c[0] / c[2], c[1] / c[2]] } : null);
    let delta = {};
    for (let it = 0; it < 4; it++) {
      if (Object.keys(delta).length) bind(model, report, mark, 'mouth', [[0, { vertices: delta }], [.5, {}], [1, {}]]);
      const ev = C().evaluate(model, { mouth: 0 }), lp = ev.get(line.id).positions, mp = ev.get(mark.id).positions;
      const lv = line.mesh.vertices; let li = 0, ri = 0;
      for (let i = 0; i < lv.length / 2; i++) { if (lv[i * 2] < lv[li * 2]) li = i; if (lv[i * 2] > lv[ri * 2]) ri = i; }
      const restEnds = [[lp[li * 2], lp[li * 2 + 1]], [lp[ri * 2], lp[ri * 2 + 1]]];
      // Each vertex goes to its drawn place moved as a whole with its side's
      // circle, so the markings keep their drawn round shape (no stretching).
      const mv = mark.mesh.vertices, next = {}; let worst = 0;
      for (let i = 0; i < mv.length / 2; i++) {
        const k = mark.x + mv[i * 2] < mid ? 0 : 1; if (!sides[k]) continue;
        const tx = mark.x + mv[i * 2] + restEnds[k][0] + sides[k].offset[0] - sides[k].centre[0], ty = mark.y + mv[i * 2 + 1] + restEnds[k][1] + sides[k].offset[1] - sides[k].centre[1];
        const fx = tx - mp[i * 2], fy = ty - mp[i * 2 + 1], d = delta[i] || [0, 0]; worst = Math.max(worst, Math.hypot(fx, fy));
        next[i] = [d[0] + fx, d[1] + fy];
      }
      if (worst < .5) break;
      delta = next;
    }
    if (Object.keys(delta).length) { bind(model, report, mark, 'mouth', [[0, { vertices: delta }], [.5, {}], [1, {}]]); report.info.push('"' + mark.name + '" lines up with the ends of "' + line.name + '" when the mouth is shut.'); }
  }
  delete report.remeshedIds;
}
function clipLoss(model, l, alphaOf) {
  const a = alphaOf(l); if (!a) return 0;
  const masks = l.clip.map(id => model.layers.find(x => x.id === id)).filter(Boolean).map(m => ({ m, a: alphaOf(m) })).filter(x => x.a);
  if (!masks.length) return 0;
  const above = model.layers.slice(model.layers.indexOf(l) + 1).filter(o => !o.hidden && o.opacity > .9).map(o => ({ o, a: alphaOf(o) })).filter(x => x.a);
  const alphaAt = (x, ref) => { const lx = x[0] - ref.o.x, ly = x[1] - ref.o.y; return lx >= 0 && ly >= 0 && lx < ref.o.w && ly < ref.o.h ? ref.a.rgba[(ly * ref.o.w + lx) * 4 + 3] : 0; };
  let n = 0;
  for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) {
    if (a.rgba[(y * l.w + x) * 4 + 3] < 48) continue;
    const p = [l.x + x, l.y + y];
    if (masks.some(k => alphaAt(p, { o: k.m, a: k.a }) > 16)) continue;
    if (above.some(k => alphaAt(p, k) > 230)) continue;
    n++;
  }
  return n;
}
// Does the project contain manual (non-generated, non-empty) bindings an auto rig could touch?
// Layers carrying generated mouth/eye keys although they are no longer classified as a
// mouth/eye part (rigs made before the word-aware names fix: "FlippedStrand" read as a lip).
function staleList(model, A = analyze(model, () => null)) {
  const keep = new Set(['faceBase', 'faceDetail', 'neck', 'nose']), MOUTH_IDS = /^(?:mouth|mouthForm|mouthWidth|vowel[AIUEO])$/, EYE_IDS = /^(?:blink[LR]|gaze[XY])$/, out = [];
  for (const l of model.layers) {
    const part = A.parts.get(l.id)?.part; if (!part || keep.has(part)) continue;
    // Eye-white shading stays put: gaze keys on it come from when it was read as an iris.
    const stale = b => b.generated && C().bindingParams(b).some(id => (MOUTH_IDS.test(id) && !MOUTH_PARTS.has(part)) || (EYE_IDS.test(id) && !EYE_PARTS.has(part)) || (part === 'eyeShade' && /^gaze[XY]$/.test(id)));
    if ((l.bindings || []).some(stale)) out.push({ layer: l, part, stale });
  }
  return out;
}
function staleBindings(model) { return staleList(model).map(s => s.layer.name); }
// A rig that mixes generated keys from this Auto Rig with older generated keys
// (a partial regeneration) tears the mouth apart. Returns the outdated objects.
function outdatedBindings(model) {
  const all = [...model.layers, ...model.deformers], live = b => b.generated && !C().bindingIsEmpty(b);
  const out = new Set();
  if (all.some(o => (o.bindings || []).some(b => live(b) && b.gen === GENERATOR)))
    for (const o of all) if ((o.bindings || []).some(b => live(b) && b.gen !== GENERATOR)) out.add(o.name);
  // Keys stamped by an older Auto Rig (0.7.7 on): offer the improved keys.
  for (const o of all) if ((o.bindings || []).some(b => live(b) && Number.isInteger(b.gen) && b.gen < GENERATOR)) out.add(o.name);
  // Unstamped rigs: with a mouth drawn open (default > 0) the current generator
  // keys every mouth part at 0, the default and 1. Parts keyed only at 0 and 1
  // come from an older Auto Rig and no longer line up with the rest.
  const mp = model.parameters.find(p => p.id === 'mouth');
  if (mp) {
    const drawn = mp.defaultValue > 0 && mp.defaultValue < 1 ? mp.defaultValue : .5;
    const mouthKeys = all.flatMap(o => (o.bindings || []).filter(b => live(b) && b.parameterId === 'mouth').map(b => ({ o, b })));
    const current = ({ b }) => b.keys.some(k => Math.abs(k.value - drawn) < 1e-6);
    if (mouthKeys.some(current)) for (const x of mouthKeys) if (!current(x)) out.add(x.o.name);
  }
  return [...out];
}
function manualBindingCount(model) {
  let n = 0; for (const o of [...model.deformers, ...model.layers]) for (const b of o.bindings) if (!b.generated && !C().bindingIsEmpty(b)) n++;
  return n;
}

globalThis.RigAuto = { PARTS, RULES, classifyName, classifyLayer, analyze, autoRig, profile, headModel, manualBindingCount, staleBindings, outdatedBindings, GENERATOR, sideFromName };
Object.assign(globalThis.RigCore || (globalThis.RigCore = {}), { autoRig });
})();
