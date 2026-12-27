// Minimal PSD writer for tests (raw channel data). Layers are given TOP-FIRST;
// `order` decides how the records are stored ('bottom-first' is what Photoshop writes).
// A layer: {name, x, y, w, h, rgba|color:[r,g,b,a], opacity, hidden, clipping, mask:{x,y,w,h,data,background}}
// A group: {group:'Name', children:[...], hidden, opacity}
export function writePSD({ width, height, depth = 8, mode = 'rgb', order = 'bottom-first', layers }) {
  const gray = mode === 'gray', bytes = depth / 8;
  // Flatten into top-first records with group open/close markers.
  const top = [];
  (function walk(list) {
    for (const l of list) {
      if (l.group) { top.push({ name: l.group, section: 1, hidden: l.hidden, opacity: l.opacity ?? 1 }); walk(l.children); top.push({ name: '</Layer group>', section: 3 }); }
      else top.push(l);
    }
  })(layers);
  // In bottom-first files the divider (3) comes first; reversing a top-first list does exactly that.
  const records = order === 'bottom-first' ? [...top].reverse() : top;
  const chunks = [], u8 = n => Buffer.from([n]), u16 = n => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; }, i16 = n => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; };
  const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; }, i32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
  const sample = v => bytes === 1 ? Buffer.from([v]) : u16(v * 257);
  function plane(w, h, f) { const parts = [u16(0)]; for (let i = 0; i < w * h; i++) parts.push(sample(f(i))); return Buffer.concat(parts); }
  function pascal(name) { const n = Buffer.from(name.slice(0, 255), 'latin1'), len = Math.ceil((n.length + 1) / 4) * 4, b = Buffer.alloc(len); b[0] = n.length; n.copy(b, 1); return b; }
  function block(key, data) { const pad = data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0); return Buffer.concat([Buffer.from('8BIM'), Buffer.from(key), u32(data.length), data, pad]); }
  const recordBufs = [], dataBufs = [];
  for (const r of records) {
    const isSection = !!r.section, w = isSection ? 0 : r.w, h = isSection ? 0 : r.h, x = r.x || 0, y = r.y || 0;
    const px = (i, c) => r.rgba ? r.rgba[i * 4 + c] : r.color[c];
    const channels = [];
    if (!isSection) {
      channels.push([-1, plane(w, h, i => px(i, 3))]);
      if (gray) channels.push([0, plane(w, h, i => px(i, 0))]);
      else for (let c = 0; c < 3; c++) channels.push([c, plane(w, h, i => px(i, c))]);
      if (r.mask) channels.push([-2, plane(r.mask.w, r.mask.h, i => r.mask.data[i])]);
    } else for (const id of gray ? [-1, 0] : [-1, 0, 1, 2]) channels.push([id, u16(0)]);
    const maskData = r.mask ? Buffer.concat([i32(r.mask.y), i32(r.mask.x), i32(r.mask.y + r.mask.h), i32(r.mask.x + r.mask.w), u8(r.mask.background ?? 0), u8(0), u16(0)]) : Buffer.alloc(0);
    const extra = Buffer.concat([u32(maskData.length), maskData, u32(0), pascal(r.name), isSection ? block('lsct', u32(r.section)) : Buffer.alloc(0)]);
    recordBufs.push(Buffer.concat([i32(y), i32(x), i32(y + h), i32(x + w), u16(channels.length), ...channels.map(([id, d]) => Buffer.concat([i16(id), u32(d.length)])),
      Buffer.from('8BIMnorm'), u8(Math.round((r.opacity ?? 1) * 255)), u8(r.clipping ? 1 : 0), u8(r.hidden ? 2 : 0), u8(0), u32(extra.length), extra]));
    dataBufs.push(...channels.map(c => c[1]));
  }
  let layerInfo = Buffer.concat([i16(records.length), ...recordBufs, ...dataBufs]);
  if (layerInfo.length % 2) layerInfo = Buffer.concat([layerInfo, Buffer.alloc(1)]);
  const lmi = Buffer.concat([u32(layerInfo.length), layerInfo, u32(0)]);
  const channelsN = gray ? 1 : 3;
  const header = Buffer.concat([Buffer.from('8BPS'), u16(1), Buffer.alloc(6), u16(channelsN), u32(height), u32(width), u16(depth), u16(gray ? 1 : 3)]);
  const composite = Buffer.concat([u16(0), Buffer.alloc(width * height * channelsN * bytes)]);
  chunks.push(header, u32(0), u32(0), u32(lmi.length), lmi, composite);
  return Buffer.concat(chunks);
}
// Solid ellipse RGBA helper.
export function ellipse(w, h, color) {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (x + .5) / w * 2 - 1, dy = (y + .5) / h * 2 - 1, i = (y * w + x) * 4;
    if (dx * dx + dy * dy <= 1) { rgba[i] = color[0]; rgba[i + 1] = color[1]; rgba[i + 2] = color[2]; rgba[i + 3] = color[3] ?? 255; }
  }
  return rgba;
}
