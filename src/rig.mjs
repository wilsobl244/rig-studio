// PSD -> Rig Studio project conversion (shared by CLI and desktop app).
import { RigCore as C, RigMesh as M, RigAuto as A } from "./engine.mjs";

const GROUP_OF = {
  tail: "tail", ear: "head", hairFront: "head", hairSide: "head", hairBack: "head", hairTop: "head",
  neck: "upperBody", torso: "upperBody", arm: "upperBody", hand: "upperBody", hips: "hips", accessory: "hips", leg: "legs", foot: "legs",
};
/** Back-compatible classifier: {group, role, side, part}. */
export function classify(name, groups = []) {
  const part = A.classifyName(name, groups), side = A.sideFromName(name.toLowerCase());
  const group = GROUP_OF[part] || (part === "other" ? "body" : "head");
  const role = { eyeWhite: "sclera", iris: "iris", pupil: "iris", eyeHighlight: "iris", upperLid: "lid", lowerLid: "lid", upperLash: "lid", lowerLash: "lid", brow: "brow", nose: "face", faceBase: "face", faceDetail: "face", ear: "ear", tail: "tail", neck: "body", torso: "body", arm: "body", hand: "body", leg: "leg", foot: "leg", hips: "accessory", accessory: "accessory" }[part]
    || (part.startsWith("hair") ? "hair" : part.startsWith("mouth") || ["upperTeeth", "lowerTeeth", "tongue", "upperLip", "lowerLip"].includes(part) ? "mouth" : "generic");
  return { group, role, side, part };
}

// Decide whether the file's layer records are stored top-first or bottom-first.
// Group dividers decide it exactly; otherwise semantic name pairs vote.
export function detectOrder(psd) {
  if (psd.fileOrder) return { order: psd.fileOrder, reason: "layer groups" };
  const parts = psd.layers.map(l => A.classifyName(l.name, l.sourceGroups));
  const pairs = [["faceBase", "eyeWhite"], ["eyeWhite", "iris"], ["iris", "upperLash"], ["faceBase", "nose"], ["faceBase", "mouthInterior"], ["mouthInterior", "upperLip"], ["hairBack", "faceBase"], ["faceBase", "hairFront"], ["faceBase", "brow"], ["torso", "hand"], ["leg", "foot"]];
  let bottomFirst = 0, topFirst = 0;
  for (const [below, above] of pairs) {
    const lo = psd.layers.filter((_, i) => parts[i] === below), hi = psd.layers.filter((_, i) => parts[i] === above);
    for (const a of lo) for (const b of hi) a.fileIndex < b.fileIndex ? bottomFirst++ : topFirst++;
  }
  for (const l of psd.layers) {
    const n = l.name.toLowerCase(), back = /back|behind|rear/.test(n), front = /front|bang/.test(n);
    if (!back && !front) continue;
    for (const o of psd.layers) { if (o === l) continue; const m = o.name.toLowerCase(); if (back && /front|bang|face/.test(m)) l.fileIndex < o.fileIndex ? bottomFirst++ : topFirst++; if (front && /back|behind/.test(m)) o.fileIndex < l.fileIndex ? bottomFirst++ : topFirst++; }
  }
  if (bottomFirst === topFirst) return { order: "bottom-first", reason: "no evidence; assumed the Photoshop standard", uncertain: true };
  return { order: bottomFirst > topFirst ? "bottom-first" : "top-first", reason: "layer names (" + Math.max(bottomFirst, topFirst) + " of " + (bottomFirst + topFirst) + " cues)", uncertain: Math.min(bottomFirst, topFirst) > Math.max(bottomFirst, topFirst) * .25 };
}

function union(list) {
  if (!list.length) return null;
  const x = Math.min(...list.map(l => l.x)), y = Math.min(...list.map(l => l.y)), right = Math.max(...list.map(l => l.x + l.w)), bottom = Math.max(...list.map(l => l.y + l.h));
  return { x, y, w: right - x, h: bottom - y };
}

/**
 * Convert a parsed PSD into a project.
 * order: 'auto' | 'top-first' | 'bottom-first'; options.autoRig (default true), options.spacing (default 32).
 * Returns { model, records (layers in draw order with rgba), orderInfo, rigReport }.
 */
export function rigPSD(psd, order = "auto", options = {}) {
  if (!["auto", "top-first", "bottom-first"].includes(order)) throw Error("Invalid layer order " + order + " (use auto, top-first or bottom-first)");
  const orderInfo = order === "auto" ? detectOrder(psd) : { order, reason: "chosen explicitly" };
  const records = orderInfo.order === "bottom-first" ? psd.layers : [...psd.layers].reverse();
  const spacing = options.spacing ?? 32;
  const layers = records.map((l, i) => {
    const { rgba, fileIndex, clipping, ...meta } = l;
    return { ...meta, id: "layer-" + String(i + 1).padStart(3, "0"), texture: "textures/" + String(i + 1).padStart(3, "0") + ".png", ...classify(l.name, l.sourceGroups), mesh: M.meshFromAlpha(l.w, l.h, rgba, spacing), clip: [], psdClipping: !!clipping };
  });
  // PSD clipping groups: a clipped layer uses the nearest unclipped layer below it as its mask.
  const warnings = [...psd.warnings];
  for (let i = 0; i < layers.length; i++) {
    if (!layers[i].psdClipping) continue;
    let base = i - 1; while (base >= 0 && layers[base].psdClipping) base--;
    if (base >= 0) layers[i].clip = [layers[base].id];
    else warnings.push("Clipping layer " + layers[i].name + " has no base layer below it; clipping ignored");
  }
  for (const l of layers) delete l.psdClipping;
  const groups = Object.fromEntries(["head", "upperBody", "hips", "legs", "tail", "body"].map(g => [g, union(layers.filter(l => l.group === g && !l.hidden && l.opacity > 0))]));
  if (orderInfo.uncertain) warnings.push("Layer order was guessed (" + orderInfo.reason + "). If the character looks inside-out, re-import with the other order.");
  for (const u of psd.unsupported || []) warnings.push("Unsupported: " + u);
  const model = C.upgrade({ format: "rigstudio-project", version: 1, width: psd.width, height: psd.height, drawOrder: "back-to-front", groups, layers, warnings,
    source: { kind: "psd", order: orderInfo.order, orderReason: orderInfo.reason, depth: psd.depth, mode: psd.mode, skipped: psd.skipped || [] } });
  let rigReport = null;
  if (options.autoRig !== false) {
    const byId = new Map(layers.map((l, i) => [l.id, records[i]]));
    rigReport = A.autoRig(model, { mode: "fill", alphaOf: l => { const r = byId.get(l.id); return r ? { w: r.w, h: r.h, rgba: r.rgba } : null; } });
    for (const i of rigReport.issues) if (i.level !== "info") warnings.push("Auto rig: " + i.text);
  }
  model.warnings = warnings;
  return { model, records, orderInfo, rigReport };
}

export function validate(model) {
  try {
    const m = C.upgrade(C.clone(model)), r = C.validate(m);
    r.meshIssues = M.validateMeshes(m).filter(i => i.level === "error" || /inverted|non-manifold/.test(i.text)).map(i => i.text);
    return r;
  } catch (e) { return { errors: [e.message], warnings: [], meshIssues: [] }; }
}
