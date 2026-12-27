// WebGL renderer: textured, deformed triangle meshes with soft clipping masks.
// A clipped layer's masks are drawn into an offscreen buffer first; the layer's
// fragment shader then multiplies its alpha by that buffer (same as raster.mjs).
(() => {
'use strict';
function renderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, preserveDrawingBuffer: true });
  if (!gl) throw Error('WebGL is unavailable. Enable hardware acceleration or update your graphics driver.');
  function shader(type, source) { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s)); return s; }
  function program(vs, fs) {
    const p = gl.createProgram(); gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    return { p, pos: gl.getAttribLocation(p, 'a_pos'), uv: gl.getAttribLocation(p, 'a_uv'), size: gl.getUniformLocation(p, 'u_size'), alpha: gl.getUniformLocation(p, 'u_alpha'), tex: gl.getUniformLocation(p, 'u_tex'), mask: gl.getUniformLocation(p, 'u_mask'), useMask: gl.getUniformLocation(p, 'u_useMask'), screen: gl.getUniformLocation(p, 'u_screen') };
  }
  const VS = 'attribute vec2 a_pos; attribute vec2 a_uv; uniform vec2 u_size; varying vec2 v_uv; void main(){gl_Position=vec4(a_pos/u_size*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);v_uv=a_uv;}';
  const main = program(VS, 'precision mediump float; uniform sampler2D u_tex; uniform sampler2D u_mask; uniform float u_alpha; uniform float u_useMask; uniform vec2 u_screen; varying vec2 v_uv;' +
    'void main(){vec4 c=texture2D(u_tex,v_uv)*u_alpha; if(u_useMask>.5){c*=texture2D(u_mask,gl_FragCoord.xy/u_screen).a;} gl_FragColor=c;}');
  const buffers=new WeakMap();const buff = gl.createBuffer(), textures = new Map();
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  // Offscreen mask target (resized with the canvas).
  const maskTex = gl.createTexture(), fbo = gl.createFramebuffer(); let maskW = 0, maskH = 0;
  function ensureMask() {
    if (maskW === canvas.width && maskH === canvas.height) return;
    maskW = canvas.width; maskH = canvas.height;
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, maskW, maskH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, maskTex, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function setTexture(id, img) {
    if (textures.has(id)) gl.deleteTexture(textures.get(id));
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); textures.set(id, tex);
  }
  function geometry(l, e, view) {
    const m = l.mesh, p = e.positions, out = buffers.get(m)?.length===m.indices.length*4?buffers.get(m):new Float32Array(m.indices.length * 4);buffers.set(m,out); let o = 0;
    for (const i of m.indices) { out[o++] = p[i * 2] * view.scale + view.dx; out[o++] = p[i * 2 + 1] * view.scale + view.dy; out[o++] = m.uvs[i * 2]; out[o++] = m.uvs[i * 2 + 1]; }
    return out;
  }
  function drawMesh(data, tex, alpha, useMask) {
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1f(main.alpha, alpha); gl.uniform1f(main.useMask, useMask ? 1 : 0);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); gl.drawArrays(gl.TRIANGLES, 0, data.length / 4);
  }
  // options: { solo:Set|null (only these layers), dim:Set (draw at 25%), showHidden }
  function draw(model, evaluation, view, w, h, options = {}) {
    ensureMask();
    gl.useProgram(main.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(main.size, w, h); gl.uniform2f(main.screen, canvas.width, canvas.height);
    gl.uniform1i(main.tex, 0); gl.uniform1i(main.mask, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, buff); gl.enableVertexAttribArray(main.pos); gl.enableVertexAttribArray(main.uv);
    gl.vertexAttribPointer(main.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(main.uv, 2, gl.FLOAT, false, 16, 8);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const byId = new Map(model.layers.map(l => [l.id, l])), cache = new Map();
    const geo = l => { if (!cache.has(l.id)) cache.set(l.id, geometry(l, evaluation.get(l.id), view)); return cache.get(l.id); };
    for (const l of model.layers) {
      const e = evaluation.get(l.id), tex = textures.get(l.id);
      if (!tex || !e) continue;
      if (options.solo && !options.solo.has(l.id)) continue;
      if (l.hidden && !evaluation.get(l.id)?.profileVisible && !(options.showHidden && options.showHidden.has(l.id))) continue;
      let alpha = l.opacity * e.opacity; if (options.dim?.has(l.id)) alpha *= .25;
      if (alpha <= 0) continue;
      const masks = (l.clip || []).map(id => byId.get(id)).filter(m => m && textures.has(m.id));
      if (masks.length) {
        // Render mask coverage into the offscreen buffer.
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
        for (const mk of masks) { const me = evaluation.get(mk.id); const alpha=me.opacity*(options.maskFade?.[mk.id]??1); if (alpha > 0) drawMesh(geo(mk), textures.get(mk.id), alpha, false); }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, maskTex); gl.activeTexture(gl.TEXTURE0);
      }
      drawMesh(geo(l), tex, alpha, masks.length > 0);
      if (masks.length) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0); }
    }
  }
  return { setTexture, draw, hasTexture: id => textures.has(id), clearTextures() { for (const t of textures.values()) gl.deleteTexture(t); textures.clear(); } };
}
globalThis.createRigRenderer = renderer;
})();
