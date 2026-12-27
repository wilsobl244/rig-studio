// OBS / output page. Draws the avatar with the editor's renderer from geometry
// streamed by Rig Studio (see desktop/stream.mjs and sendFrame in live.js).
// Nothing here leaves this PC: it only talks to Rig Studio on 127.0.0.1.
(() => {
  'use strict';
  const gl = document.getElementById('gl'), bgCanvas = document.getElementById('bg'), bgx = bgCanvas.getContext('2d');
  const render = createRigRenderer(gl);
  let layers = [], ready = null, bg = null, bgImage = null;
  globalThis.shown = 0;
  globalThis.received = 0;
  const text = new TextDecoder();
  function onSetup(json) {
    const s = JSON.parse(json);
    render.clearTextures();
    layers = s.layers.map(l => ({ id: l.id, clip: l.clip, opacity: 1, hidden: false, verts: l.uvs.length, mesh: { indices: l.indices, uvs: l.uvs } }));
    ready = null;
  }
  function onTexture(json) {
    const { id, url } = JSON.parse(json), img = new Image();
    img.src = url;
    img.decode().then(() => render.setTexture(id, img), () => {});
  }
  function paintBackground() {
    const w = bgCanvas.width, h = bgCanvas.height;
    bgx.clearRect(0, 0, w, h);
    if (!bg) return;
    const color = { Green: '#00ff00', Blue: '#0000ff', Solid: bg.color }[bg.background];
    if (color) { bgx.fillStyle = color; bgx.fillRect(0, 0, w, h); }
    if (bg.background === 'Image' && bgImage?.naturalWidth) bgx.drawImage(bgImage, 0, 0, w, h);
  }
  function onBackground(json) {
    bg = JSON.parse(json);
    bgImage = null;
    if (bg.background === 'Image' && bg.image) { const img = new Image(); img.src = bg.image; img.decode().then(() => { bgImage = img; paintBackground(); }, () => {}); }
    paintBackground();
  }
  // Frame: [u32 json length][json][pad to 4][f32 positions for every setup layer].
  function onFrame(bytes) {
    const n = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
    const meta = JSON.parse(text.decode(bytes.subarray(4, 4 + n)));
    const off = bytes.byteOffset + ((4 + n + 3) & ~3);
    globalThis.received++;
    ready = { meta, positions: new Float32Array(bytes.buffer, off, (bytes.byteLength - (off - bytes.byteOffset)) / 4) };
  }
  function paint() {
    requestAnimationFrame(paint);
    if (!ready) return;
    const { meta, positions } = ready;
    ready = null;
    const { w, h } = meta;
    if (gl.width !== w || gl.height !== h) { gl.width = bgCanvas.width = w; gl.height = bgCanvas.height = h; paintBackground(); }
    const evaluation = new Map();
    let o = 0;
    layers.forEach((l, i) => {
      const [opacity, hidden, evOpacity, profileVisible] = meta.L[i];
      l.opacity = opacity; l.hidden = !!hidden;
      if (evOpacity >= 0) evaluation.set(l.id, { positions: positions.subarray(o, o + l.verts), opacity: evOpacity, profileVisible: !!profileVisible });
      o += l.verts;
    });
    render.draw({ layers: meta.order.map(i => layers[i]) }, evaluation, { scale: 1, dx: 0, dy: 0 }, w, h, { maskFade: meta.fade });
    globalThis.shown++;
  }
  requestAnimationFrame(paint);
  const handlers = { 1: b => onSetup(text.decode(b)), 2: b => onTexture(text.decode(b)), 3: b => onBackground(text.decode(b)), 4: onFrame };
  async function run() {
    try {
      const r = await fetch(location.pathname + '/stream');
      if (!r.ok) throw Error('status ' + r.status);
      const reader = r.body.getReader(), head = new Uint8Array(8);
      let hn = 0, body = null, bn = 0, type = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        let i = 0;
        while (i < value.length) {
          if (!body) {
            const k = Math.min(8 - hn, value.length - i);
            head.set(value.subarray(i, i + k), hn); hn += k; i += k;
            if (hn < 8) continue;
            type = head[0]; body = new Uint8Array(new DataView(head.buffer).getUint32(4, true)); bn = 0; hn = 0;
          }
          const k = Math.min(body.length - bn, value.length - i);
          body.set(value.subarray(i, i + k), bn); bn += k; i += k;
          if (bn === body.length) { const b = body; body = null; try { handlers[type]?.(b); } catch (e) { console.warn('output message', type, e); } }
        }
      }
    } catch {}
    setTimeout(run, 500);
  }
  run();
})();
