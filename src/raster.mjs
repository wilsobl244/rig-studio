// CPU reference renderer: draws an evaluated rig exactly like the WebGL
// renderer (textured triangles, layer opacity, clipping masks, premultiplied
// "over" blending). Used by `rigstudio render` and the regression tests.
import { RigCore as C } from "./engine.mjs";

function sampler(tex) {
  const { w, h, rgba } = tex;
  // Bilinear, premultiplied, clamp-to-edge (matches WebGL LINEAR + CLAMP_TO_EDGE).
  return (u, v, out) => {
    const x = u * w - .5, y = v * h - .5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const px = Math.max(0, Math.min(w - 1, x0 + i)), py = Math.max(0, Math.min(h - 1, y0 + j)), k = (py * w + px) * 4;
      const wt = (i ? fx : 1 - fx) * (j ? fy : 1 - fy), al = rgba[k + 3] / 255 * wt;
      r += rgba[k] / 255 * al; g += rgba[k + 1] / 255 * al; b += rgba[k + 2] / 255 * al; a += al;
    }
    out[0] = r; out[1] = g; out[2] = b; out[3] = a;
  };
}
// Rasterise one layer's triangles; fn(index, premultipliedRGBA) per covered pixel.
function rasterLayer(l, e, view, W, H, sample, fn) {
  const ix = l.mesh.indices, p = e.positions, uv = l.mesh.uvs, px = new Float32Array(4);
  const sx = i => p[i * 2] * view.scale + view.dx, sy = i => p[i * 2 + 1] * view.scale + view.dy;
  const covered = new Uint8Array(W * H); // avoid double-blending pixels on shared edges
  for (let k = 0; k < ix.length; k += 3) {
    const a = ix[k], b = ix[k + 1], c = ix[k + 2];
    const ax = sx(a), ay = sy(a), bx = sx(b), by = sy(b), cx = sx(c), cy = sy(c);
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const qx = x + .5, qy = y + .5;
      const w1 = ((cx - bx) * (qy - by) - (cy - by) * (qx - bx)) / det, w2 = ((ax - cx) * (qy - cy) - (ay - cy) * (qx - cx)) / det, w3 = 1 - w1 - w2;
      if (w1 < -1e-7 || w2 < -1e-7 || w3 < -1e-7) continue;
      const idx = y * W + x; if (covered[idx]) continue; covered[idx] = 1;
      sample(uv[a * 2] * w1 + uv[b * 2] * w2 + uv[c * 2] * w3, uv[a * 2 + 1] * w1 + uv[b * 2 + 1] * w2 + uv[c * 2 + 1] * w3, px);
      if (px[3] > 0) fn(idx, px);
    }
  }
}

/**
 * Render a model. textures: Map(layerId -> {w,h,rgba}).
 * options: { values, scale=0.5, crop:{x,y,w,h} (document px), background:[r,g,b]|null, showHidden }
 * Returns { width, height, rgba (Buffer, straight alpha) }.
 */
export function renderModel(model, textures, options = {}) {
  const crop = options.crop || { x: 0, y: 0, w: model.width, h: model.height }, scale = options.scale ?? .5;
  const W = Math.max(1, Math.round(crop.w * scale)), H = Math.max(1, Math.round(crop.h * scale));
  const view = { scale, dx: -crop.x * scale, dy: -crop.y * scale };
  const ev = C.evaluate(model, options.values || {});
  const buf = new Float32Array(W * H * 4), byId = new Map(model.layers.map(l => [l.id, l]));
  const samplers = new Map();
  const get = l => { if (!samplers.has(l.id)) { const t = textures.get(l.id); samplers.set(l.id, t ? sampler(t) : null); } return samplers.get(l.id); };
  for (const l of model.layers) {
    const e = ev.get(l.id), s = get(l), alpha = l.opacity * e.opacity;
    if (!s || (l.hidden && !e.profileVisible) || alpha <= 0) continue;
    let mask = null;
    if (l.clip?.length) {
      mask = new Float32Array(W * H);
      for (const id of l.clip) {
        const ml = byId.get(id), ms = ml && get(ml); if (!ms) continue;
        const me = ev.get(id), ma = me.opacity;
        rasterLayer(ml, me, view, W, H, ms, (i, px) => { const a = px[3] * ma; mask[i] = a + mask[i] * (1 - a); });
      }
    }
    rasterLayer(l, e, view, W, H, s, (i, px) => {
      const k = alpha * (mask ? mask[i] : 1); if (k <= 0) return;
      const o = i * 4, a = px[3] * k, inv = 1 - a;
      buf[o] = px[0] * k + buf[o] * inv; buf[o + 1] = px[1] * k + buf[o + 1] * inv; buf[o + 2] = px[2] * k + buf[o + 2] * inv; buf[o + 3] = a + buf[o + 3] * inv;
    });
  }
  const bg = options.background === undefined ? null : options.background, out = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const a = buf[i * 4 + 3], o = i * 4;
    if (bg) { for (let c = 0; c < 3; c++) out[o + c] = Math.round(Math.min(1, buf[o + c] + bg[c] / 255 * (1 - a)) * 255); out[o + 3] = 255; }
    else { for (let c = 0; c < 3; c++) out[o + c] = a > 0 ? Math.round(Math.min(1, buf[o + c] / a) * 255) : 0; out[o + 3] = Math.round(a * 255); }
  }
  return { width: W, height: H, rgba: out };
}

/** Plain layer composite (no meshes, no rig) — the "original artwork" reference. */
export function compositeLayers(model, textures, options = {}) {
  const crop = options.crop || { x: 0, y: 0, w: model.width, h: model.height }, scale = options.scale ?? .5;
  const W = Math.max(1, Math.round(crop.w * scale)), H = Math.max(1, Math.round(crop.h * scale)), buf = new Float32Array(W * H * 4);
  for (const l of model.layers) {
    const t = textures.get(l.id); if (!t || l.hidden || l.opacity <= 0) continue; const s = sampler(t), px = new Float32Array(4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = crop.x + (x + .5) / scale - l.x, dy = crop.y + (y + .5) / scale - l.y;
      if (dx < 0 || dy < 0 || dx >= l.w || dy >= l.h) continue;
      s(dx / l.w, dy / l.h, px); const k = l.opacity, o = (y * W + x) * 4, a = px[3] * k, inv = 1 - a;
      buf[o] = px[0] * k + buf[o] * inv; buf[o + 1] = px[1] * k + buf[o + 1] * inv; buf[o + 2] = px[2] * k + buf[o + 2] * inv; buf[o + 3] = a + buf[o + 3] * inv;
    }
  }
  const bg = options.background, out = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) { const a = buf[i * 4 + 3], o = i * 4; for (let c = 0; c < 3; c++) out[o + c] = bg ? Math.round(Math.min(1, buf[o + c] + bg[c] / 255 * (1 - a)) * 255) : a > 0 ? Math.round(Math.min(1, buf[o + c] / a) * 255) : 0; out[o + 3] = bg ? 255 : Math.round(a * 255); }
  return { width: W, height: H, rgba: out };
}

export function imageDiff(a, b) {
  if (a.width !== b.width || a.height !== b.height) throw Error("Image sizes differ");
  let max = 0, sum = 0, over = 0;
  for (let i = 0; i < a.rgba.length; i++) { const d = Math.abs(a.rgba[i] - b.rgba[i]); if (d > max) max = d; sum += d; if (d > 24) over++; }
  return { max, mean: sum / a.rgba.length, pixelsOver24: over };
}
