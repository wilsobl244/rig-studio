// Rig Studio mesh tools: alpha-aware contour triangulation, topology editing
// that preserves UVs and keyforms, and mesh quality validation.
(() => {
'use strict';
const C = () => globalThis.RigCore;

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------
const area2 = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
function bary(a, b, c, p) {
  const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(det) < 1e-10) return null;
  const x = ((b[1] - c[1]) * (p[0] - c[0]) + (c[0] - b[0]) * (p[1] - c[1])) / det, y = ((c[1] - a[1]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[1] - c[1])) / det;
  return [x, y, 1 - x - y];
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function pointInPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------------------
// Alpha mask analysis
// ---------------------------------------------------------------------------
// Build a (possibly down-sampled) occupancy grid. A cell is set when any source
// pixel inside it has alpha > threshold, so coverage is conservative.
// `pad` empty cells surround the image so dilation can extend past its edges.
function maskGrid(w, h, rgba, maxCells = 450000, threshold = 0, pad = 0) {
  const s = Math.min(1, Math.sqrt(maxCells / (w * h)));
  const iw = Math.max(1, Math.ceil(w * s)), ih = Math.max(1, Math.ceil(h * s)), sx = w / iw, sy = h / ih;
  const gw = iw + pad * 2, gh = ih + pad * 2, m = new Uint8Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const gy = (Math.min(ih - 1, Math.floor(y / sy)) + pad) * gw + pad;
    for (let x = 0; x < w; x++) if (!rgba || rgba[(y * w + x) * 4 + 3] > threshold) m[gy + Math.min(iw - 1, Math.floor(x / sx))] = 1;
  }
  return { gw, gh, sx, sy, m, pad };
}
// Chamfer distance transform (3-4 metric, in cell units) used for dilation.
function dilate(g, r) {
  const { gw, gh, m } = g, INF = 1e9, d = new Float32Array(gw * gh);
  for (let i = 0; i < d.length; i++) d[i] = m[i] ? 0 : INF;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = y * gw + x; let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) { v = Math.min(v, d[i - gw] + 1); if (x > 0) v = Math.min(v, d[i - gw - 1] + 1.4142); if (x < gw - 1) v = Math.min(v, d[i - gw + 1] + 1.4142); }
    d[i] = v;
  }
  for (let y = gh - 1; y >= 0; y--) for (let x = gw - 1; x >= 0; x--) {
    const i = y * gw + x; let v = d[i];
    if (x < gw - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < gh - 1) { v = Math.min(v, d[i + gw] + 1); if (x < gw - 1) v = Math.min(v, d[i + gw + 1] + 1.4142); if (x > 0) v = Math.min(v, d[i + gw - 1] + 1.4142); }
    d[i] = v;
  }
  const out = new Uint8Array(gw * gh);
  for (let i = 0; i < d.length; i++) out[i] = d[i] <= r ? 1 : 0;
  return { ...g, m: out };
}
// Label 4-connected components and fill their interior holes.
function components(g) {
  const { gw, gh, m } = g, label = new Int32Array(gw * gh), comps = [];
  let next = 0;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || label[s]) continue;
    const id = ++next, stack = [s], cells = []; label[s] = id;
    while (stack.length) {
      const i = stack.pop(); cells.push(i); const x = i % gw, y = (i / gw) | 0;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const j = ny * gw + nx; if (m[j] && !label[j]) { label[j] = id; stack.push(j); }
      }
    }
    comps.push({ id, cells });
  }
  // Fill holes: background cells not reachable from the border belong to the enclosing component.
  const outside = new Uint8Array(gw * gh), stack = [];
  for (let x = 0; x < gw; x++) for (const y of [0, gh - 1]) { const i = y * gw + x; if (!m[i] && !outside[i]) { outside[i] = 1; stack.push(i); } }
  for (let y = 0; y < gh; y++) for (const x of [0, gw - 1]) { const i = y * gw + x; if (!m[i] && !outside[i]) { outside[i] = 1; stack.push(i); } }
  while (stack.length) {
    const i = stack.pop(), x = i % gw, y = (i / gw) | 0;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
      const j = ny * gw + nx; if (!m[j] && !outside[j]) { outside[j] = 1; stack.push(j); }
    }
  }
  for (let i = 0; i < m.length; i++) if (!m[i] && !outside[i]) {
    // Assign the hole to the component found to its left.
    const x = i % gw, y = (i / gw) | 0;
    for (let k = x - 1; k >= 0; k--) { const l = label[y * gw + k]; if (l) { label[i] = l; break; } }
  }
  return { label, comps };
}
// Trace the outer boundary of a labelled component along pixel edges.
function traceBoundary(g, label, id) {
  const { gw, gh } = g, inC = (x, y) => x >= 0 && y >= 0 && x < gw && y < gh && label[y * gw + x] === id;
  const edges = new Map(); // start "x,y" -> list of [ex,ey]
  const add = (ax, ay, bx, by) => { const k = ax + ',' + ay; if (!edges.has(k)) edges.set(k, []); edges.get(k).push([bx, by]); };
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    if (!inC(x, y)) continue;
    // Clockwise in screen space (y down): interior on the right-hand side.
    if (!inC(x, y - 1)) add(x, y, x + 1, y);
    if (!inC(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!inC(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!inC(x - 1, y)) add(x, y + 1, x, y);
  }
  const loops = [];
  while (edges.size) {
    const [startKey, list] = edges.entries().next().value;
    let [sx, sy] = startKey.split(',').map(Number), [nx, ny] = list.pop(); if (!list.length) edges.delete(startKey);
    const loop = [[sx, sy]]; let px = sx, py = sy, cx = nx, cy = ny, guard = 0;
    while (!(cx === sx && cy === sy) && guard++ < 1e7) {
      loop.push([cx, cy]);
      const k = cx + ',' + cy, opts = edges.get(k); if (!opts) break;
      let pick = 0;
      if (opts.length > 1) { // pinch: prefer the sharpest right turn to keep loops simple
        const dx = cx - px, dy = cy - py; let best = -Infinity;
        opts.forEach(([ox, oy], idx) => { const ex = ox - cx, ey = oy - cy, cross = dx * ey - dy * ex, dot = dx * ex + dy * ey, score = Math.atan2(cross, dot); if (score > best) { best = score; pick = idx; } });
      }
      const [ox, oy] = opts.splice(pick, 1)[0]; if (!opts.length) edges.delete(k);
      px = cx; py = cy; cx = ox; cy = oy;
    }
    if (loop.length >= 4) loops.push(loop);
  }
  const signed = l => l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
  loops.sort((a, b) => Math.abs(signed(b)) - Math.abs(signed(a)));
  return loops[0] || null;
}
function douglasPeucker(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let idx = -1, max = tol;
    for (let i = a + 1; i < b; i++) { const d = segDist(pts[i][0], pts[i][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1]); if (d > max) { max = d; idx = i; } }
    if (idx >= 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function simplifyLoop(loop, tol) {
  // Split the closed loop at its two most distant points so DP works on open chains.
  let far = 0, fd = -1;
  for (let i = 0; i < loop.length; i++) { const d = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const a = douglasPeucker(loop.slice(0, far + 1), tol), b = douglasPeucker([...loop.slice(far), loop[0]], tol);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}
// Sutherland–Hodgman clip of a polygon to the rectangle [0,w]x[0,h].
function clipRect(poly, w, h) {
  const planes = [[p => p[0] >= 0, (a, b) => a[0] / (a[0] - b[0])], [p => p[0] <= w, (a, b) => (a[0] - w) / (a[0] - b[0])],
    [p => p[1] >= 0, (a, b) => a[1] / (a[1] - b[1])], [p => p[1] <= h, (a, b) => (a[1] - h) / (a[1] - b[1])]];
  let out = poly;
  for (const [inside, t] of planes) {
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i], b = src[(i + 1) % src.length], ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) { const k = t(a, b); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); }
    }
    if (!out.length) return out;
  }
  return out.map(([x, y]) => [Math.max(0, Math.min(w, x)), Math.max(0, Math.min(h, y))]);
}
function resample(poly, maxLen) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / maxLen));
    for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Delaunay triangulation (Bowyer–Watson). Returns triangles as index triples.
// ---------------------------------------------------------------------------
function delaunay(pts) {
  const n = pts.length; if (n < 3) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  // A far super triangle and a tiny deterministic jitter (triangulation only) avoid
  // the classic missing-hull-triangle problem on long collinear boundary runs.
  const d = Math.max(maxX - minX, maxY - minY) * 2000 + 100, mx = (minX + maxX) / 2, my = (minY + maxY) / 2;
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - .5) * 1e-3;
  const P = [...pts.map(([x, y]) => [x + rnd(), y + rnd()]), [mx - d, my - d], [mx + d, my - d], [mx, my + d]];
  let tris = [makeTri(P, n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const [x, y] = P[i], bad = [], keep = [];
    for (const t of tris) ((x - t.cx) ** 2 + (y - t.cy) ** 2 < t.r2 * (1 - 1e-12) ? bad : keep).push(t);
    const edgeCount = new Map();
    for (const t of bad) for (const [a, b] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) { const k = a < b ? a + ',' + b : b + ',' + a; edgeCount.set(k, (edgeCount.get(k) || 0) + 1); }
    tris = keep;
    for (const t of bad) for (const [a, b] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
      const k = a < b ? a + ',' + b : b + ',' + a; if (edgeCount.get(k) !== 1) continue;
      const nt = makeTri(P, a, b, i); if (nt) tris.push(nt);
    }
  }
  return tris.filter(t => t.a < n && t.b < n && t.c < n).map(t => [t.a, t.b, t.c]);
}
function makeTri(P, a, b, c) {
  const [ax, ay] = P[a], [bx, by] = P[b], [cx, cy] = P[c], dd = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(dd) < 1e-12) return null;
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / dd, uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / dd;
  return { a, b, c, cx: ux, cy: uy, r2: (ax - ux) ** 2 + (ay - uy) ** 2 };
}

// ---------------------------------------------------------------------------
// Mesh generation
// ---------------------------------------------------------------------------
function gridMesh(w, h, spacing = 32) {
  const step = Math.max(4, Math.min(256, Number(spacing) || 32)), cols = Math.max(1, Math.ceil(w / step)), rows = Math.max(1, Math.ceil(h / step));
  const vertices = [], uvs = [], indices = [];
  for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) { vertices.push(x * w / cols, y * h / rows); uvs.push(x / cols, y / rows); }
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const a = y * (cols + 1) + x, b = a + 1, c = a + cols + 1, d = c + 1; indices.push(a, b, d, a, d, c); }
  return { vertices, uvs, indices, spacing: step, method: 'grid', pinned: [] };
}
// Contour-following mesh. Every pixel with alpha > 0 is guaranteed to be covered.
function meshFromAlpha(w, h, rgba, spacing = 32, options = {}) {
  const step = Math.max(3, Math.min(256, Number(spacing) || 32));
  if (!rgba) return gridMesh(w, h, step);
  const cell0 = Math.max(1, Math.sqrt(w * h / 450000));
  const margin = Math.max(1.5, Math.min(step * .25, 6) / cell0);      // dilation, in grid cells
  const tol = Math.max(.5, margin * .6);                               // simplification tolerance (< margin)
  const pad = Math.ceil(margin) + 1;
  const g = maskGrid(w, h, rgba, 450000, 0, pad);
  const dil = dilate(g, margin), { label, comps } = components(dil);
  const vertices = [], indices = [];
  const iw = g.gw - pad * 2, ih = g.gh - pad * 2;
  const isOrig = (x, y) => { const gx = Math.floor(x / g.sx), gy = Math.floor(y / g.sy); return gx >= 0 && gy >= 0 && gx < iw && gy < ih && g.m[(gy + pad) * g.gw + gx + pad]; };
  for (const comp of comps) {
    if (!comp.cells.some(i => g.m[i])) continue; // only dilation, no real pixels
    const loop = traceBoundary(dil, label, comp.id); if (!loop) continue;
    // Back to layer pixels, clamped to the layer rectangle (texture outside it is undefined).
    let poly = clipRect(simplifyLoop(loop, tol).map(([x, y]) => [(x - pad) * g.sx, (y - pad) * g.sy]), w, h);
    poly = poly.filter((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.abs(p[0] - q[0]) > 1e-6 || Math.abs(p[1] - q[1]) > 1e-6; });
    poly = poly.filter((p, i) => { // drop collinear points created by clamping
      const a = poly[(i + poly.length - 1) % poly.length], b = poly[(i + 1) % poly.length];
      return Math.abs(area2(a[0], a[1], p[0], p[1], b[0], b[1])) > 1e-6;
    });
    if (poly.length < 3) continue;
    poly = resample(poly, step * (options.edgeFactor || .9));
    const pts = poly.map(p => [...p]);
    // Interior samples on a staggered grid, kept away from the boundary.
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of poly) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
    const rowH = step * .866;
    for (let j = 0, y = minY + rowH / 2; y < maxY; j++, y += rowH) for (let x = minX + (j % 2 ? step / 2 : step / 4); x < maxX; x += step) {
      if (!pointInPoly(poly, x, y)) continue;
      let near = Infinity; for (let i = 0; i < poly.length && near >= step * .5; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; near = Math.min(near, segDist(x, y, a[0], a[1], b[0], b[1])); }
      if (near >= step * .5) pts.push([x, y]);
    }
    const tris = delaunay(pts), base = vertices.length / 2, used = new Map();
    for (const [a, b, c] of tris) {
      const [ax, ay] = pts[a], [bx, by] = pts[b], [cx, cy] = pts[c];
      const ar = area2(ax, ay, bx, by, cx, cy); if (Math.abs(ar) < 1e-6) continue;
      let keep = pointInPoly(poly, (ax + bx + cx) / 3, (ay + by + cy) / 3);
      if (!keep) { // keep any triangle that still contains real artwork pixels
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
        const st = Math.max(1, Math.min(g.sx, g.sy) / 2);
        outer: for (let y = y0 + .5; y <= y1 + .5; y += st) for (let x = x0 + .5; x <= x1 + .5; x += st) {
          if (!isOrig(x, y)) continue; const bc = bary([ax, ay], [bx, by], [cx, cy], [x, y]);
          if (bc && bc.every(v => v >= -1e-6)) { keep = true; break outer; }
        }
      }
      if (!keep) continue;
      const tri = ar > 0 ? [a, b, c] : [a, c, b]; // consistent orientation
      for (const v of tri) { if (!used.has(v)) { used.set(v, base + used.size); vertices.push(pts[v][0], pts[v][1]); } indices.push(used.get(v)); }
    }
  }
  if (!indices.length) return gridMesh(w, h, step);
  const uvs = vertices.map((v, i) => v / (i % 2 ? h : w));
  return { vertices, uvs, indices, spacing: step, method: 'contour', pinned: [] };
}
// Count artwork pixels (alpha > 0) not covered by the rest mesh. 0 = no gaps.
function uncoveredPixels(mesh, w, h, rgba) {
  const cover = new Uint8Array(w * h), v = mesh.vertices, ix = mesh.indices;
  for (let k = 0; k < ix.length; k += 3) {
    const a = [v[ix[k] * 2], v[ix[k] * 2 + 1]], b = [v[ix[k + 1] * 2], v[ix[k + 1] * 2 + 1]], c = [v[ix[k + 2] * 2], v[ix[k + 2] * 2 + 1]];
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { if (cover[y * w + x]) continue; const bc = bary(a, b, c, [x + .5, y + .5]); if (bc && bc.every(t => t >= -1e-6)) cover[y * w + x] = 1; }
  }
  let missing = 0; for (let i = 0; i < w * h; i++) if (rgba[i * 4 + 3] > 0 && !cover[i]) missing++;
  return missing;
}

// ---------------------------------------------------------------------------
// Topology editing. New vertices get interpolated UVs and keyform offsets.
// ---------------------------------------------------------------------------
function forEachKeyVertices(layer, fn) { for (const b of layer.bindings || []) for (const k of b.keys) fn(k.pose.vertices || (k.pose.vertices = {})); }
function appendVertex(layer, x, y, weights) { // weights: [[index, w], ...]
  const m = layer.mesh, i = m.vertices.length / 2;
  if(m.weights){
    const row=m.weights[i]={}
    for(const [j,w] of weights)for(const [id,v] of Object.entries(m.weights[j]||{}))row[id]=(row[id]||0)+v*w
  }
  m.vertices.push(x, y);
  m.uvs.push(...[0, 1].map(axis => weights.reduce((s, [id, w]) => s + m.uvs[id * 2 + axis] * w, 0)));
  forEachKeyVertices(layer, vs => {
    const d = [0, 1].map(axis => weights.reduce((s, [id, w]) => s + (vs[id]?.[axis] || 0) * w, 0));
    if (Math.abs(d[0]) > 1e-9 || Math.abs(d[1]) > 1e-9) vs[i] = d;
  });
  return i;
}
function triangles(m) { const t = []; for (let k = 0; k < m.indices.length; k += 3) t.push([m.indices[k], m.indices[k + 1], m.indices[k + 2]]); return t; }
function setTriangles(m, tris) { m.indices = tris.flat(); }
function vtx(m, i) { return [m.vertices[i * 2], m.vertices[i * 2 + 1]]; }

function splitTriangle(layer, x, y) {
  const m = layer.mesh, tris = triangles(m);
  for (let j = 0; j < tris.length; j++) {
    const tri = tris[j], w = bary(...tri.map(i => vtx(m, i)), [x, y]);
    if (!w || w.some(v => v < -1e-9)) continue;
    // On (or very near) an edge: split the edge instead so neighbours stay conforming.
    const minIdx = w.indexOf(Math.min(...w));
    if (w[minIdx] < .02) { const [a, b] = tri.filter((_, k) => k !== minIdx); return splitEdge(layer, a, b, w[tri.indexOf(b)] / (w[tri.indexOf(a)] + w[tri.indexOf(b)])); }
    const i = appendVertex(layer, x, y, tri.map((id, k) => [id, w[k]]));
    const [a, b, c] = tri; tris.splice(j, 1, [a, b, i], [b, c, i], [c, a, i]); setTriangles(m, tris);
    return i;
  }
  throw Error('Click inside the mesh to add a vertex.');
}
function splitEdge(layer, a, b, t = .5) {
  const m = layer.mesh, tris = triangles(m), owners = tris.filter(tr => tr.includes(a) && tr.includes(b));
  if (!owners.length) throw Error('Vertices ' + a + ' and ' + b + ' do not share an edge.');
  const [ax, ay] = vtx(m, a), [bx, by] = vtx(m, b);
  const i = appendVertex(layer, ax + (bx - ax) * t, ay + (by - ay) * t, [[a, 1 - t], [b, t]]);
  const out = [];
  for (const tr of tris) {
    if (!owners.includes(tr)) { out.push(tr); continue; }
    // Replace edge (a,b) in place, keeping winding: tri with a->b becomes (a,i,c),(i,b,c).
    const k = tr.indexOf(a), next = tr[(k + 1) % 3];
    if (next === b) { const c = tr[(k + 2) % 3]; out.push([a, i, c], [i, b, c]); }
    else { const c = tr[(k + 1) % 3]; out.push([b, i, c], [i, a, c]); }
  }
  setTriangles(m, out);
  return i;
}
function flipEdge(layer, a, b) {
  const m = layer.mesh, tris = triangles(m), owners = tris.filter(tr => tr.includes(a) && tr.includes(b));
  if (owners.length !== 2) throw Error('Only an interior edge shared by two triangles can be flipped.');
  const c = owners[0].find(v => v !== a && v !== b), d = owners[1].find(v => v !== a && v !== b);
  const sign = (t) => Math.sign(area2(...vtx(m, t[0]), ...vtx(m, t[1]), ...vtx(m, t[2])));
  const s = sign(owners[0]);
  let t1 = [c, d, a], t2 = [d, c, b];
  if (sign(t1) !== s) t1 = [d, c, a]; if (sign(t2) !== s) t2 = [c, d, b];
  if (sign(t1) !== s || sign(t2) !== s) throw Error('Flipping this edge would fold the mesh (the quad is not convex).');
  setTriangles(m, [...tris.filter(t => !owners.includes(t)), t1, t2]);
}
function removeVertexIndex(layer, i) {
  const m = layer.mesh;
  m.weights?.splice(i,1); m.vertices.splice(i * 2, 2); m.uvs.splice(i * 2, 2);
  m.indices = m.indices.map(j => j > i ? j - 1 : j);
  m.pinned = (m.pinned || []).filter(j => j !== i).map(j => j > i ? j - 1 : j);
  for (const b of layer.bindings || []) for (const k of b.keys) {
    const vs = {}; for (const [key, d] of Object.entries(k.pose.vertices || {})) if (+key !== i) vs[+key > i ? +key - 1 : key] = d; k.pose.vertices = vs;
  }
}
// Remove a vertex and re-triangulate the hole (interior) or the gap (boundary).
function removeVertex(layer, i) {
  const m = layer.mesh, tris = triangles(m), around = tris.filter(t => t.includes(i)), rest = tris.filter(t => !t.includes(i));
  if (!around.length) { removeVertexIndex(layer, i); return; }
  // Build ordered ring of neighbours following triangle winding.
  const next = new Map();
  for (const t of around) { const k = t.indexOf(i); next.set(t[(k + 1) % 3], t[(k + 2) % 3]); }
  const prevs = new Set(next.values());
  let start = [...next.keys()].find(v => !prevs.has(v)); const closed = start === undefined; if (closed) start = [...next.keys()][0];
  const ring = [start]; let cur = next.get(start), guard = 0;
  while (cur !== undefined && cur !== start && guard++ < 1000) { ring.push(cur); cur = next.get(cur); }
  if (next.size + (closed ? 0 : 1) !== ring.length) throw Error('This vertex has non-manifold topology and cannot be removed safely.');
  const sign = Math.sign(area2(...vtx(m, around[0][0]), ...vtx(m, around[0][1]), ...vtx(m, around[0][2]))) || 1;
  const fill = earClip(ring.map(v => vtx(m, v)), sign);
  if (!fill) throw Error('Removing this vertex would fold the mesh. Move it first or remove a neighbour.');
  setTriangles(m, [...rest, ...fill.map(t => t.map(k => ring[k]))]);
  removeVertexIndex(layer, i);
}
function earClip(poly, sign) {
  const idx = poly.map((_, k) => k), out = [];
  if (poly.length < 3) return poly.length === 2 ? [] : null;
  let guard = 0;
  while (idx.length > 3 && guard++ < 5000) {
    let found = false;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length], b = idx[k], c = idx[(k + 1) % idx.length];
      const s = area2(...poly[a], ...poly[b], ...poly[c]);
      if (Math.sign(s) !== sign || Math.abs(s) < 1e-9) continue;
      if (idx.some(o => o !== a && o !== b && o !== c && (() => { const w = bary(poly[a], poly[b], poly[c], poly[o]); return w && w.every(v => v > 1e-9); })())) continue;
      out.push([a, b, c]); idx.splice(k, 1); found = true; break;
    }
    if (!found) return null;
  }
  if (Math.sign(area2(...poly[idx[0]], ...poly[idx[1]], ...poly[idx[2]])) !== sign) return null;
  out.push([idx[0], idx[1], idx[2]]);
  return out;
}
// Subdivide around a selection: split every edge between two selected vertices
// (or, with a single selected vertex, every edge touching it).
function subdivide(layer, selection) {
  const m = layer.mesh, sel = new Set(selection), edges = new Set();
  for (const t of triangles(m)) for (let k = 0; k < 3; k++) {
    const a = t[k], b = t[(k + 1) % 3], key = a < b ? a + ',' + b : b + ',' + a;
    if (sel.size > 1 ? sel.has(a) && sel.has(b) : sel.has(a) || sel.has(b)) edges.add(key);
  }
  if (!edges.size) throw Error('Select vertices that share edges to subdivide.');
  const added = [];
  for (const key of edges) { const [a, b] = key.split(',').map(Number); added.push(splitEdge(layer, a, b, .5)); }
  return added;
}
// Move rest vertices while sliding the mesh over the texture (artwork unchanged).
function moveRestVertex(layer, i, x, y, keepUV = false) {
  const m = layer.mesh; m.vertices[i * 2] = x; m.vertices[i * 2 + 1] = y;
  if (!keepUV) { m.uvs[i * 2] = x / layer.w; m.uvs[i * 2 + 1] = y / layer.h; }
}

// ---------------------------------------------------------------------------
// Falloff brush: returns per-vertex weights for a soft-selection drag.
// ---------------------------------------------------------------------------
function brushWeights(points, cx, cy, radius, pinned = [], falloff = 'smooth') {
  const out = new Map(), pin = new Set(pinned);
  for (let i = 0; i < points.length / 2; i++) {
    if (pin.has(i)) continue;
    const d = Math.hypot(points[i * 2] - cx, points[i * 2 + 1] - cy); if (d >= radius) continue;
    const t = d / radius, w = falloff === 'linear' ? 1 - t : falloff === 'constant' ? 1 : (1 - t * t) ** 2;
    if (w > 1e-4) out.set(i, w);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Mesh validation: degenerate / inverted triangles at rest and in each keyform,
// non-manifold edges and unused vertices.
// ---------------------------------------------------------------------------
function meshIssues(layer, opts = {}) {
  const m = layer.mesh, issues = [], v = m.vertices, n = v.length / 2;
  if (!m.indices.length) return [{ level: 'error', text: 'Mesh has no triangles' }];
  const tris = triangles(m), restSign = [], used = new Uint8Array(n), edgeUse = new Map();
  let degenerate = 0;
  for (const t of tris) {
    t.forEach(i => used[i] = 1);
    const a = area2(v[t[0] * 2], v[t[0] * 2 + 1], v[t[1] * 2], v[t[1] * 2 + 1], v[t[2] * 2], v[t[2] * 2 + 1]);
    restSign.push(Math.sign(a)); if (Math.abs(a) < 1e-3) degenerate++;
    for (let k = 0; k < 3; k++) { const a1 = t[k], b1 = t[(k + 1) % 3], key = a1 < b1 ? a1 + ',' + b1 : b1 + ',' + a1; edgeUse.set(key, (edgeUse.get(key) || 0) + 1); }
  }
  if (degenerate) issues.push({ level: 'warning', text: degenerate + ' degenerate (zero-area) rest triangle(s)' });
  const pos = restSign.filter(s => s > 0).length, neg = restSign.filter(s => s < 0).length;
  if (pos && neg) issues.push({ level: 'warning', text: Math.min(pos, neg) + ' rest triangle(s) are folded over their neighbours' });
  const nm = [...edgeUse.values()].filter(c => c > 2).length; if (nm) issues.push({ level: 'error', text: nm + ' non-manifold edge(s)' });
  const unused = n - used.reduce((s, x) => s + x, 0); if (unused) issues.push({ level: 'warning', text: unused + ' unused vertex/vertices' });
  const major = pos >= neg ? 1 : -1;
  for (const b of layer.bindings || []) for (const k of b.keys) {
    const vs = k.pose.vertices || {}; if (!Object.keys(vs).length) continue;
    if ((layer.transform?.opacity ?? 1) + (k.pose.opacity || 0) <= 1e-3) continue; // invisible keyform
    let inverted = 0;
    tris.forEach(t => {
      const p = t.map(i => { const d = vs[i] || [0, 0]; return [v[i * 2] + d[0], v[i * 2 + 1] + d[1]]; });
      const a = area2(...p[0], ...p[1], ...p[2]), rest = Math.abs(area2(v[t[0] * 2], v[t[0] * 2 + 1], v[t[1] * 2], v[t[1] * 2 + 1], v[t[2] * 2], v[t[2] * 2 + 1]));
      // A flip matters when it is a noticeable fraction of the triangle (not a sub-pixel sliver).
      if (Math.sign(a) === -major && Math.abs(a) > Math.max(opts.flipTolerance ?? .5, rest * .05)) inverted++;
    });
    if (inverted) issues.push({ level: 'warning', text: inverted + ' inverted triangle(s) in keyform ' + C().bindingParams(b).join('×') + ' @ ' + C().keyValues(b, k).map(x => +x.toFixed(3)).join(',') });
  }
  return issues;
}
function invertedInEvaluation(layer, e) {
  const m = layer.mesh, v = m.vertices, p = e.positions; let count = 0, pos = 0, neg = 0;
  const tris = triangles(m);
  for (const t of tris) { const a = area2(v[t[0] * 2], v[t[0] * 2 + 1], v[t[1] * 2], v[t[1] * 2 + 1], v[t[2] * 2], v[t[2] * 2 + 1]); a > 0 ? pos++ : neg++; }
  const major = pos >= neg ? 1 : -1;
  for (const t of tris) {
    const a = area2(p[t[0] * 2], p[t[0] * 2 + 1], p[t[1] * 2], p[t[1] * 2 + 1], p[t[2] * 2], p[t[2] * 2 + 1]);
    const rest = Math.abs(area2(v[t[0] * 2], v[t[0] * 2 + 1], v[t[1] * 2], v[t[1] * 2 + 1], v[t[2] * 2], v[t[2] * 2 + 1]));
    if (Math.sign(a) === -major && Math.abs(a) > Math.max(.5, rest * .05)) count++;
  }
  return count;
}
function validateMeshes(model) {
  const out = [];
  for (const l of model.layers) for (const i of meshIssues(l)) out.push({ ...i, object: l.id, text: l.name + ': ' + i.text });
  return out;
}

globalThis.RigMesh = {
  bary, area2, pointInPoly, maskGrid, delaunay, gridMesh, meshFromAlpha, uncoveredPixels,
  triangles, splitTriangle, splitEdge, flipEdge, removeVertex, removeVertexIndex, subdivide, moveRestVertex,
  brushWeights, meshIssues, invertedInEvaluation, validateMeshes,
};
// Back-compatible aliases on RigCore.
Object.assign(globalThis.RigCore || (globalThis.RigCore = {}), {
  meshFromAlpha, gridMesh, splitTriangle, splitEdge, flipEdge, removeVertex,
  removeInteriorVertex: removeVertex,
});
})();
