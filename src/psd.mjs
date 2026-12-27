// Layered PSD reader for character artwork.
// Supported: PSD (not PSB), RGB or Grayscale, 8 or 16 bits per channel, raster
// layers with raw / RLE / ZIP / ZIP-predicted channels, alpha, user raster masks,
// groups (names, visibility, opacity), clipping flags, fill opacity, unicode names.
// Everything else is reported in `warnings` / `unsupported`, never silently dropped.
import { inflateSync } from "node:zlib";
import { encodePNG } from "./png.mjs";

const U16 = (b, p) => b.readUInt16BE(p), U32 = (b, p) => b.readUInt32BE(p);
const I16 = (b, p) => b.readInt16BE(p), I32 = (b, p) => b.readInt32BE(p);
const str = (b, p, n) => b.toString("ascii", p, p + n);
function check(ok, msg) { if (!ok) throw new Error(msg); }

const MODES = { 0: "Bitmap", 1: "Grayscale", 2: "Indexed", 3: "RGB", 4: "CMYK", 7: "Multichannel", 8: "Duotone", 9: "Lab" };
const BLEND = { norm: "normal", pass: "pass through", "mul ": "multiply", scrn: "screen", over: "overlay", sLit: "soft light", hLit: "hard light", lddg: "linear dodge (add)", lbrn: "linear burn", "dark": "darken", lite: "lighten", diff: "difference", smud: "exclusion", fdiv: "divide", "hue ": "hue", "sat ": "saturation", colr: "color", "lum ": "luminosity", "div ": "color dodge", idiv: "color burn", diss: "dissolve", vLit: "vivid light", lLit: "linear light", pLit: "pin light", hMix: "hard mix", fsub: "subtract", dkCl: "darker color", lgCl: "lighter color" };
const ADJUSTMENT_KEYS = { levl: "Levels", curv: "Curves", brit: "Brightness/Contrast", blnc: "Color Balance", hue2: "Hue/Saturation", "hue ": "Hue/Saturation", selc: "Selective Color", thrs: "Threshold", nvrt: "Invert", post: "Posterize", mixr: "Channel Mixer", grdm: "Gradient Map", phfl: "Photo Filter", expA: "Exposure", vibA: "Vibrance", blwh: "Black & White", CgEd: "Color Lookup", SoCo: "Solid color fill", GdFl: "Gradient fill", PtFl: "Pattern fill" };

function unpackRLE(source, w, h, bpp) {
  const rowBytes = w * bpp, result = Buffer.alloc(rowBytes * h); let offset = h * 2;
  check(source.length >= offset, "Truncated PackBits row table");
  for (let y = 0; y < h; y++) {
    const n = U16(source, y * 2), end = offset + n; let x = 0;
    check(end <= source.length, "Truncated PackBits scanline");
    while (offset < end) {
      const k = source.readInt8(offset++);
      if (k >= 0) { const count = k + 1; check(offset + count <= end && x + count <= rowBytes, "Invalid PackBits literal"); source.copy(result, y * rowBytes + x, offset, offset + count); offset += count; x += count; }
      else if (k !== -128) { const count = 1 - k; check(offset < end && x + count <= rowBytes, "Invalid PackBits repeat"); result.fill(source[offset++], y * rowBytes + x, y * rowBytes + x + count); x += count; }
    }
    check(x === rowBytes, "PackBits scanline size mismatch");
  }
  return result;
}
// Decode one channel to 8-bit samples.
function decodeChannel(data, w, h, depth) {
  check(data.length >= 2, "Missing PSD channel compression");
  const code = U16(data, 0), body = data.subarray(2), bpp = depth / 8, size = w * h * bpp;
  let bytes;
  if (code === 0) { check(body.length >= size, "Truncated raw PSD channel"); bytes = Buffer.from(body.subarray(0, size)); }
  else if (code === 1) bytes = unpackRLE(body, w, h, bpp);
  else if (code === 2 || code === 3) {
    bytes = inflateSync(body, { maxOutputLength: size });
    check(bytes.length === size, "ZIP PSD channel size mismatch");
    if (code === 3) {
      if (bpp === 1) { for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) bytes[y * w + x] = (bytes[y * w + x] + bytes[y * w + x - 1]) & 255; }
      else for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) { const p = (y * w + x) * 2; bytes.writeUInt16BE((bytes.readUInt16BE(p) + bytes.readUInt16BE(p - 2)) & 0xffff, p); }
    }
  } else throw new Error("Unsupported PSD compression " + code);
  if (bpp === 1) return bytes;
  const out = Buffer.alloc(w * h);
  for (let i = 0; i < w * h; i++) out[i] = Math.round(bytes.readUInt16BE(i * 2) / 257);
  return out;
}

export function readPSD(b) {
  check(b.length >= 26 && str(b, 0, 4) === "8BPS", "Not a PSD file");
  const version = U16(b, 4);
  check(version !== 2, "PSB (large document) files are not supported. Save as PSD (max 30,000 px).");
  check(version === 1, "Unknown PSD version " + version);
  const height = U32(b, 14), width = U32(b, 18), depth = U16(b, 22), mode = U16(b, 24);
  check(mode === 3 || mode === 1, (MODES[mode] || "Unknown") + " colour mode is not supported. Convert the document to RGB (Image > Mode > RGB Color).");
  check(depth === 8 || depth === 16, depth + "-bit documents are not supported. Convert to 8 or 16 bits per channel.");
  check(width > 0 && height > 0 && width * height <= 64_000_000, "Unsupported document dimensions " + width + "x" + height);
  let p = 26;
  for (let i = 0; i < 2; i++) p += 4 + U32(b, p); // colour mode data, image resources
  const sectionLength = U32(b, p); p += 4; check(sectionLength > 0, "This PSD has no layers (it is flattened). Export a layered PSD.");
  const layerInfoLength = U32(b, p); p += 4; check(layerInfoLength > 0, "This PSD has no layers (it is flattened). Export a layered PSD.");
  const count = Math.abs(I16(b, p)); p += 2; check(count > 0, "This PSD has no layers (it is flattened). Export a layered PSD."); check(count <= 2000, "Too many layers (" + count + "); the limit is 2000");
  const records = [], warnings = [], unsupported = [];
  const note = (list, text) => { if (!list.includes(text)) list.push(text); };
  for (let i = 0; i < count; i++) {
    const top = I32(b, p), left = I32(b, p + 4), bottom = I32(b, p + 8), right = I32(b, p + 12); p += 16;
    const channelCount = U16(b, p); p += 2;
    const channels = []; for (let j = 0; j < channelCount; j++) { channels.push({ id: I16(b, p), len: U32(b, p + 2) }); p += 6; }
    check(str(b, p, 4) === "8BIM", "Invalid PSD blend signature on layer " + (i + 1));
    const blend = str(b, p + 4, 4), opacity = b[p + 8] / 255, clipping = b[p + 9], flags = b[p + 10]; p += 12;
    const extraLen = U32(b, p); p += 4; const end = p + extraLen;
    const maskLength = U32(b, p); p += 4;
    let mask = null;
    if (maskLength >= 18) {
      const mt = I32(b, p), ml = I32(b, p + 4), mb = I32(b, p + 8), mr = I32(b, p + 12);
      mask = { x: ml, y: mt, w: mr - ml, h: mb - mt, background: b[p + 16], flags: b[p + 17] };
    }
    p += maskLength;
    const blendRanges = U32(b, p); p += 4 + blendRanges;
    const n = b[p]; let name = b.toString("latin1", p + 1, p + 1 + n); p += Math.ceil((n + 1) / 4) * 4;
    let section = 0, sectionBlend = null, fill = 1; const keys = [];
    while (p + 12 <= end) {
      const sig = str(b, p, 4), key = str(b, p + 4, 4), len = U32(b, p + 8), start = p + 12;
      if ((sig !== "8BIM" && sig !== "8B64") || start + len > end) break;
      keys.push(key);
      if (key === "luni" && len >= 4) { const chars = U32(b, start); if (chars * 2 + 4 <= len) { const buf = Buffer.from(b.subarray(start + 4, start + 4 + chars * 2)); buf.swap16(); name = buf.toString("utf16le").replace(/\0+$/, ""); } }
      if ((key === "lsct" || key === "lsdk") && len >= 4) { section = U32(b, start); if (len >= 12 && str(b, start + 4, 4) === "8BIM") sectionBlend = str(b, start + 8, 4); }
      if (key === "iOpa" && len >= 1) fill = b[start] / 255;
      p = start + len + (len % 2);
    }
    p = end;
    records.push({ index: i, name: name || "Layer " + (i + 1), x: left, y: top, w: right - left, h: bottom - top, channels, opacity, fill, hidden: Boolean(flags & 2), blend, clipping, maskLength, mask, section, sectionBlend, keys });
  }
  // Group structure: Photoshop stores the bounding divider (type 3) before (below)
  // its folder record; some exporters write top-first files where it comes after.
  const firstSection = records.find(r => r.section);
  const fileOrder = !firstSection ? null : firstSection.section === 3 ? "bottom-first" : "top-first";
  const topFirst = fileOrder === "bottom-first" ? [...records].reverse() : records, stack = [];
  for (const r of topFirst) {
    if (r.section === 1 || r.section === 2) {
      stack.push(r);
      if (r.opacity < 1) note(warnings, "Group opacity is applied to each child layer (approximation): " + r.name);
      if (r.sectionBlend && r.sectionBlend !== "pass" && r.sectionBlend !== "norm") note(unsupported, "Group blend mode \"" + (BLEND[r.sectionBlend] || r.sectionBlend) + "\" on " + r.name + " is drawn as normal");
    } else if (r.section === 3) stack.pop();
    else {
      r.sourceGroups = stack.map(g => g.name);
      r.hidden = r.hidden || stack.some(g => g.hidden);
      r.opacity *= stack.reduce((x, g) => x * g.opacity, 1);
    }
  }
  const layers = [], skipped = [];
  for (const r of records) {
    const isGroup = !!r.section, valid = !isGroup && r.w > 0 && r.h > 0 && r.w * r.h <= 32_000_000;
    const decoded = new Map();
    for (const channel of r.channels) {
      check(p + channel.len <= b.length, "Truncated PSD layer data on " + r.name);
      try {
        if (valid && [-1, 0, 1, 2].includes(channel.id)) decoded.set(channel.id, decodeChannel(b.subarray(p, p + channel.len), r.w, r.h, depth));
        if (valid && channel.id === -2 && r.mask && r.mask.w > 0 && r.mask.h > 0 && r.mask.w * r.mask.h <= 32_000_000) decoded.set(-2, decodeChannel(b.subarray(p, p + channel.len), r.mask.w, r.mask.h, depth));
      } catch (e) { note(warnings, "Could not decode channel " + channel.id + " of " + r.name + ": " + e.message); }
      p += channel.len;
    }
    if (isGroup) continue;
    const adj = r.keys.map(k => ADJUSTMENT_KEYS[k]).find(Boolean);
    if (adj) { skipped.push({ name: r.name, reason: adj + " adjustment/fill layer (no pixels) — bake it into the artwork if it matters" }); continue; }
    if (!valid) { skipped.push({ name: r.name, reason: r.w <= 0 || r.h <= 0 ? "empty layer (no pixels)" : "layer too large" }); continue; }
    const gray = mode === 1;
    if (!decoded.has(0) || (!gray && (!decoded.has(1) || !decoded.has(2)))) { skipped.push({ name: r.name, reason: "missing colour channels" }); continue; }
    if (r.blend !== "norm" && r.blend !== "pass") note(unsupported, "Blend mode \"" + (BLEND[r.blend] || r.blend.trim()) + "\" on " + r.name + " is drawn as normal");
    if (r.keys.some(k => k === "lfx2" || k === "lrFX" || k === "lmfx")) note(unsupported, "Layer effects (shadow, stroke, glow…) on " + r.name + " are not rendered; rasterize them in Photoshop if needed");
    if (r.keys.includes("vmsk") || r.keys.includes("vsms")) note(unsupported, "Vector mask on " + r.name + " is ignored; rasterize it to a pixel mask");
    if (r.keys.some(k => k === "SoLd" || k === "PlLd" || k === "SoLE")) note(warnings, "Smart object " + r.name + " was imported from its rendered pixels");
    if (r.keys.includes("TySh") || r.keys.includes("tySh")) note(warnings, "Text layer " + r.name + " was imported from its rendered pixels");
    if (r.maskLength > 20 && r.mask) note(warnings, "Mask density/feather on " + r.name + " may not be reproduced exactly");
    const rgba = Buffer.alloc(r.w * r.h * 4), a = decoded.get(-1), R = decoded.get(0), G = gray ? R : decoded.get(1), B = gray ? R : decoded.get(2);
    for (let i = 0; i < r.w * r.h; i++) { rgba[i * 4] = R[i]; rgba[i * 4 + 1] = G[i]; rgba[i * 4 + 2] = B[i]; rgba[i * 4 + 3] = a ? Math.round(a[i] * r.fill) : Math.round(255 * r.fill); }
    if (r.mask && decoded.has(-2) && !(r.mask.flags & 2)) {
      // Mask rectangles are in document coordinates; outside it the background colour applies.
      const m = r.mask, md = decoded.get(-2);
      for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
        const ix = r.x + x - m.x, iy = r.y + y - m.y;
        let amount = ix >= 0 && ix < m.w && iy >= 0 && iy < m.h ? md[iy * m.w + ix] : m.background;
        if (m.flags & 4) amount = 255 - amount;
        const k = (y * r.w + x) * 4 + 3; rgba[k] = Math.round(rgba[k] * amount / 255);
      }
    } else if (r.mask && r.mask.flags & 2) note(warnings, "Disabled layer mask on " + r.name + " was ignored (as in Photoshop)");
    else if (r.maskLength && r.mask && r.mask.w > 0 && !decoded.has(-2)) note(warnings, "Layer mask on " + r.name + " could not be read");
    let opaque = false; for (let i = 3; i < rgba.length; i += 4) if (rgba[i]) { opaque = true; break; }
    if (!opaque) { skipped.push({ name: r.name, reason: "fully transparent (no visible pixels)" }); continue; }
    layers.push({ name: r.name, x: r.x, y: r.y, w: r.w, h: r.h, opacity: Math.max(0, Math.min(1, r.opacity)), hidden: r.hidden, blend: r.blend, clipping: r.clipping, sourceGroups: r.sourceGroups || [], fileIndex: r.index, rgba });
  }
  for (const s of skipped) note(warnings, "Skipped \"" + s.name + "\": " + s.reason);
  return { width, height, depth, mode: MODES[mode], fileOrder, layers, skipped, warnings, unsupported };
}

/** Back-compatible alias: encode straight-alpha RGBA as PNG. */
export function rgbaPNG(rgba, w, h) { return encodePNG(rgba, w, h); }
