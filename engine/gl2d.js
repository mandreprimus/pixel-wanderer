/* The scene's context on the graphics chip (WebGL2), standing in for the 2D canvas context the world draws through.
 * Every country, sprite and catalog entry draws with the calls of a 2D canvas context, and they are drawn here as quads in
 * a few batched draws a frame: the only way the picture is made.
 *
 * What it takes (tools/ctx-surface.js measured it, every catalog entry run): fillRect, drawImage (3, 5 and 9
 * arguments), globalAlpha, globalCompositeOperation ("source-over", "lighter"), fillStyle (colour strings, vertical
 * linear gradients), imageSmoothingEnabled, setTransform / getTransform / resetTransform / transform / translate /
 * scale, save / restore, beginPath + rect + fill (a set of rectangles) or clip (their union, in the stencil), getImageData (read back;
 * slow, for tools). Anything drawn here is in device pixels through the transform, as on a 2D canvas.
 *
 * Pictures: every image drawn is a texture, uploaded once and again only when it has changed. A 2D canvas changes only
 * through its context's calls, so those calls (on every 2D context) count a version on their canvas, and a texture
 * older than its canvas is uploaded again. Textures are dropped when their picture is gone (FinalizationRegistry) and,
 * past a memory budget, the longest unused first.
 * Colours: the 2D canvas hands a fillStyle back normalised ("#rrggbb", "rgba(r, g, b, a)"), and the G-buffer reads
 * it so; here each new string is put through a real 2D context once and both forms kept.
 * Not taken: paths other than rectangles, strokes, text, patterns, filters, other composite modes - none is used on the
 * scene's context; a call to one throws, so a new use is found by the checks at once. */
(function (G) {
"use strict";
const PX = G.PX;

/* ---- the version of every 2D canvas: bumped by each call that can change its pixels */
function countVersions() {   // (installed by the first GL2D)
  for (const C of [G.CanvasRenderingContext2D, G.OffscreenCanvasRenderingContext2D]) {
    if (!C || C.prototype.__pwv) continue;
    C.prototype.__pwv = true;
    for (const k of ["putImageData", "drawImage", "fillRect", "clearRect", "fill", "stroke", "fillText", "strokeText", "strokeRect", "reset"]) {
      const f = C.prototype[k]; if (!f) continue;
      C.prototype[k] = function () { const c = this.canvas; c.__v = (c.__v || 0) + 1; return f.apply(this, arguments); };
    }
  }
}

const VS = `#version 300 es
in vec2 p; in vec2 t; in vec4 c; in float u;
uniform vec2 res; uniform float fy;      // fy: 1 on the screen, -1 into a picture of the chip's own (its first row is the top, as an uploaded picture's)
out vec2 vt; out vec4 vc; flat out int vu;
void main() { vt = t; vc = c; vu = int(u + 0.5); gl_Position = vec4(p.x / res.x * 2.0 - 1.0, fy * (1.0 - p.y / res.y * 2.0), 0.0, 1.0); }`;
const GLIDE = `/* a picture standing between two of the screen's pixels: whole texels, but for the one pixel across which each upright edge falls, shared by how much of it each side covers */
vec4 glide() { ivec2 z = textureSize(T1, 0); highp float x = vt.x * float(z.x), b = floor(x + 0.5), k = clamp((x - b) / max(1e-4, abs(dFdx(x))) + 0.5, 0.0, 1.0); int y = int(vt.y * float(z.y));
  return mix(texelFetch(T1, ivec2(int(b) - 1, y), 0), texelFetch(T1, ivec2(int(b), y), 0), k); }
`;
const FS = (G) => `#version 300 es
precision mediump float;
uniform sampler2D T0, T1;
uniform int mode;                        // 0: picture x colour; 1: the picture's alpha as a grey (brighten's light); 2: the picture's colour (light by channel)
in highp vec2 vt; in vec4 vc; flat in int vu; out vec4 o;
${G[0] === "g" ? GLIDE : ""}void main() {
  // one picture a batch (T1) and the fills (slot 0, no picture): one lookup a pixel. A choice among eight pictures in one
  // batch cost every pixel all eight lookups on this chip (it runs every branch): 4-8 ms a frame (pw perf, Deepwood)
  vec4 s = vu == 0 ? vec4(1.0) : ${G};
  o = mode == 1 ? vec4(vec3(s.a * vc.a), 1.0) : mode == 2 ? vec4(s.rgb * vc.a, 1.0) : s * vc;
}`;
const UNITS = 2, FLOATS = 9, MAXQ = 8192;   // texture slots a batch (0: white, for fills; 1: the batch's one picture), floats a vertex, quads a batch
const BUDGET = 160 * 1024 * 1024;           // texture memory kept before the longest unused are dropped

class GL2D {
  constructor(canvas) {
    // (alpha: true and preserveDrawingBuffer: false measured: no gain in the page's loop)
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    // every program linked on it held to what every WebGL2 screen allows (16 samplers a shader), not to this chip's own more
    // generous limit - the Pi allows 24 and passed a G-buffer shader of 18 that Windows refused
    if (gl && !gl.__limited) { gl.__limited = true; const link = gl.linkProgram.bind(gl);
      gl.linkProgram = (p) => { link(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return;
        const S = [gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY, gl.INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D, gl.SAMPLER_2D_SHADOW];
        let n = 0; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const u = gl.getActiveUniform(p, i); if (u && S.includes(u.type)) n += u.size; }
        if (n > (PX.SAMPLER_LIMIT || 16)) throw new Error("a shader samples " + n + " textures: more than the " + (PX.SAMPLER_LIMIT || 16) + " every WebGL2 screen allows"); }; }
    if (!gl) throw new Error("no WebGL2");
    countVersions();
    this.canvas = canvas; this.gl = gl; this.isGL = true;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const link = (look) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS(look))); ["p", "t", "c", "u"].forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); gl.useProgram(p); for (let i = 0; i < UNITS; i++) gl.uniform1i(gl.getUniformLocation(p, "T" + i), i); return p; };
    const gp = link("glide()"), pr = this.prog = link("texture(T1, vt)"); this.gliding = false; this.rw = this.rh = this.rf = 1;
    this.glideProg = { pr: gp, res: gl.getUniformLocation(gp, "res"), fy: gl.getUniformLocation(gp, "fy") };
    gl.useProgram(pr);
    this.uRes = gl.getUniformLocation(pr, "res"); this.uMode = gl.getUniformLocation(pr, "mode"); this.uFy = gl.getUniformLocation(pr, "fy"); gl.uniform1f(this.uFy, 1);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.vbuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf); gl.bufferData(gl.ARRAY_BUFFER, MAXQ * 4 * FLOATS * 4, gl.DYNAMIC_DRAW);
    const at = (name, n, off) => { const l = gl.getAttribLocation(pr, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, FLOATS * 4, off * 4); };
    at("p", 2, 0); at("t", 2, 2); at("c", 4, 4); at("u", 1, 8);
    const idx = new Uint16Array(MAXQ * 6);              // (16-bit indices: 8192 quads is 32768 vertices)
    for (let q = 0, v = 0; q < MAXQ; q++, v += 4) idx.set([v, v + 1, v + 2, v, v + 2, v + 3], q * 6);
    this.ibuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    this.verts = new Float32Array(MAXQ * 4 * FLOATS); this.nq = 0;
    this.white = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.white); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    this.param(this.white, false);
    this.slots = new Array(UNITS).fill(null); this.slots[0] = this.white; this.nSlots = 1; this.slotFilter = new Array(UNITS).fill(false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this.blend = "source-over"; this.mode = 0; gl.uniform1i(this.uMode, 0);
    this.tex = new WeakMap(); this.live = new Map(); this.bytes = 0; this.frameNo = 0; this.uploads = 0;   // live: texture record -> last frame used (the eviction order)
    this.gone = G.FinalizationRegistry ? new FinalizationRegistry((r) => this.drop(r)) : null;
    this.css = new Map(); this.cssOld = new Map(); this.probe = document.createElement("canvas").getContext("2d");
    this.resize();
    this.st = this.fresh(); this.stack = []; this.path = [];
  }
  fresh() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, alpha: 1, op: "source-over", fill: "#000000", fillRGBA: [0, 0, 0, 1], smooth: true, glide: false, clip: 0 }; }   // clip: how many clips deep (the stencil's level)
  resize() { const { gl, canvas } = this, T = this.into; this.W = T ? T.width : canvas.width; this.H = T ? T.height : canvas.height;   // (the screen, or the picture being drawn into)
    if (T) gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo); gl.viewport(0, 0, this.W, this.H); gl.uniform2f(this.uRes, this.rw = this.W, this.rh = this.H); gl.uniform1f(this.uFy, this.rf = T ? -1 : 1); }
  param(t, smooth) { const gl = this.gl, f = smooth ? gl.LINEAR : gl.NEAREST; gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }

  /* ---- state, as the 2D context has it */
  get globalAlpha() { return this.st.alpha; }
  set globalAlpha(v) { if (typeof v === "number" && v >= 0 && v <= 1) this.st.alpha = v; }
  get globalCompositeOperation() { return this.st.op; }
  set globalCompositeOperation(v) { if (v === "source-over" || v === "lighter" || v === "destination-in" || v === "destination-out" || v === "multiply" || v === "scale") this.st.op = v;
    else throw new Error("gl2d: composite " + v + " not taken"); }
  get glide() { return this.st.glide; }   // pictures drawn between the screen's pixels, sideways (glide(): sharp but for the pixel an edge falls on)
  set glide(v) { this.st.glide = !!v; }
  get imageSmoothingEnabled() { return this.st.smooth; }
  set imageSmoothingEnabled(v) { this.st.smooth = !!v; }
  get fillStyle() { return this.st.fill; }
  set fillStyle(v) {
    if (v && v.isGrad) { this.st.fill = v; this.st.fillRGBA = null; return; }
    if (typeof v !== "string") return;
    // (two generations: the colours of the moment kept, the rest let go - lit colours are made from a light that drifts all
    // day, so the strings never stop coming; a cache cleared at 8000 held thousands nobody would ask for again)
    let k = this.css.get(v);
    if (!k) { k = this.cssOld.get(v);
      if (!k) { const p = this.probe; p.fillStyle = "#000000"; p.fillStyle = v; const n = p.fillStyle; k = [n, rgbaOf(n)]; }
      if (this.css.size >= 768) { this.cssOld = this.css; this.css = new Map(); } this.css.set(v, k); }
    this.st.fill = k[0]; this.st.fillRGBA = k[1];
  }
  getTransform() { const s = this.st; return { a: s.a, b: s.b, c: s.c, d: s.d, e: s.e, f: s.f, is2D: true }; }
  setTransform(a, b, c, d, e, f) { const s = this.st; if (typeof a === "object" && a) ({ a, b, c, d, e, f } = a); else if (a === undefined) { a = 1; b = 0; c = 0; d = 1; e = 0; f = 0; }
    s.a = a; s.b = b; s.c = c; s.d = d; s.e = e; s.f = f; }
  resetTransform() { this.setTransform(1, 0, 0, 1, 0, 0); }
  transform(a, b, c, d, e, f) { const s = this.st; this.setTransform(s.a * a + s.c * b, s.b * a + s.d * b, s.a * c + s.c * d, s.b * c + s.d * d, s.a * e + s.c * f + s.e, s.b * e + s.d * f + s.f); }
  translate(x, y) { this.transform(1, 0, 0, 1, x, y); }
  scale(x, y) { this.transform(x, 0, 0, y, 0, 0); }
  rotate(r) { const c = Math.cos(r), s = Math.sin(r); this.transform(c, s, -s, c, 0, 0); }
  save() { this.stack.push(Object.assign({}, this.st)); }
  restore() { const s = this.stack.pop(); if (!s) return; if (s.clip < this.st.clip) this.unclip(s.clip); this.st = s; }

  /* ---- paths: rectangles only */
  beginPath() { this.path.length = 0; }
  rect(x, y, w, h) { this.path.push(x, y, w, h); }
  fill(given) {   // (a Path2D cannot be read: one handed in was ignored and the path left over filled instead - so it throws)
    if (given !== undefined) throw new Error("gl2d: fill(path) is not supported - rect() the shape into the context's path, or fillRect");
    const p = this.path; for (let i = 0; i < p.length; i += 4) this.fillRect(p[i], p[i + 1], p[i + 2], p[i + 3]); }
  /* clip(): the union of the path's rectangles, met with the clip there is - in the stencil buffer, a level a clip:
   * pixels inside every clip in force hold the level, and only they are drawn. A rectangle on a pixel already raised
   * leaves it (so overlapping rectangles are a union, not counted twice). */
  clip() {
    const p = this.path, d = this.st.clip, gl = this.gl; this.flush();
    gl.enable(gl.STENCIL_TEST); gl.colorMask(false, false, false, false);
    gl.stencilFunc(gl.EQUAL, d, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    // (each pixel raised once: a second rectangle over it finds d + 1, not d, and leaves it)
    for (let i = 0; i < p.length; i += 4) this.rawQuad(p[i], p[i + 1], p[i + 2], p[i + 3]);
    this.flushRaw(); gl.colorMask(true, true, true, true);
    this.st.clip = d + 1; this.applyClip(d + 1);
  }
  unclip(d) {   // back to level d: every pixel above it lowered to it
    const gl = this.gl; this.flush(); gl.enable(gl.STENCIL_TEST); gl.colorMask(false, false, false, false);
    gl.stencilFunc(gl.LESS, d, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    const s = this.st, m = [s.a, s.b, s.c, s.d, s.e, s.f]; s.a = 1; s.b = 0; s.c = 0; s.d = 1; s.e = 0; s.f = 0;
    this.rawQuad(0, 0, this.W, this.H); this.flushRaw(); [s.a, s.b, s.c, s.d, s.e, s.f] = m;
    gl.colorMask(true, true, true, true); this.applyClip(d);
  }
  rawQuad(x, y, w, h) { const s = this.st, V = this.verts, o = this.nq * 4 * FLOATS;
    [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].forEach(([X, Y], j) => { const q = o + j * FLOATS; V[q] = s.a * X + s.c * Y + s.e;
      V[q + 1] = s.b * X + s.d * Y + s.f; V[q + 2] = 0; V[q + 3] = 0; V[q + 4] = V[q + 5] = V[q + 6] = V[q + 7] = 1; V[q + 8] = 0; });
    if (++this.nq >= MAXQ) this.flushRaw(); }
  flushRaw() { if (!this.nq) return; const gl = this.gl; for (let i = 0; i < UNITS; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.white); }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf); gl.bufferData(gl.ARRAY_BUFFER, this.verts, gl.STREAM_DRAW, 0, this.nq * 4 * FLOATS);
    gl.drawElements(gl.TRIANGLES, this.nq * 6, gl.UNSIGNED_SHORT, 0); this.nq = 0; this.draws++; }   // (new storage each draw: see flush)
  dev(x, y) { const s = this.st; return [s.a * x + s.c * y + s.e, s.b * x + s.d * y + s.f]; }
  createLinearGradient(x0, y0, x1, y1) { const g = { isGrad: true, x0, y0, x1, y1, stops: [], addColorStop: (o, c) => { const p = this.probe;
        p.fillStyle = "#000000"; p.fillStyle = c; g.stops.push([o, rgbaOf(p.fillStyle)]); g.stops.sort((a, b) => a[0] - b[0]); } }; return g; }

  /* ---- drawing */
  fillRect(x, y, w, h) {
    const s = this.st; if (!(w > 0 && h > 0)) { if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; } if (!(w > 0 && h > 0)) return; }
    if (s.fillRGBA) { const [r, g, b, a] = s.fillRGBA, k = a * s.alpha; this.quad(this.white, s.smooth, x, y, w, h, 0, 0, 1, 1, r * k, g * k, b * k, k, r * k, g * k, b * k, k); return; }
    const gr = s.fill; if (!gr.stops.length) return;
    if (Math.abs(gr.x1 - gr.x0) > 1e-6) throw new Error("gl2d: only vertical gradients are taken");
    // a vertical gradient: the rectangle cut at its stops, each strip shaded from the colour at its top to the one at its bottom
    const at = (yy) => { const t = gr.y1 === gr.y0 ? 0 : (yy - gr.y0) / (gr.y1 - gr.y0), S = gr.stops; if (t <= S[0][0]) return S[0][1]; if (t >= S[S.length - 1][0]) return S[S.length - 1][1];
      for (let i = 1; i < S.length; i++) if (t <= S[i][0]) { const u = (t - S[i - 1][0]) / Math.max(1e-9, S[i][0] - S[i - 1][0]);
        return S[i - 1][1].map((v, j) => v + (S[i][1][j] - v) * u); } return S[S.length - 1][1]; };
    const cuts = [y, ...gr.stops.map((st) => gr.y0 + st[0] * (gr.y1 - gr.y0)).filter((yy) => yy > y && yy < y + h), y + h].sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) { const c0 = at(cuts[i - 1]), c1 = at(cuts[i]), k0 = c0[3] * s.alpha, k1 = c1[3] * s.alpha;
      this.quad(this.white, false, x, cuts[i - 1], w, cuts[i] - cuts[i - 1], 0, 0, 1, 1, c0[0] * k0, c0[1] * k0, c0[2] * k0, k0, c1[0] * k1, c1[1] * k1, c1[2] * k1, k1); }
  }
  drawImage(img, a, b, c, d, e, f, h, i) {
    const n = arguments.length; if (!img) return;
    const t = this.texOf(img); if (!t) return;
    let sx = 0, sy = 0, sw = t.w, sh = t.h, dx = a, dy = b, dw = t.w, dh = t.h;
    if (n === 5) { dw = c; dh = d; } else if (n === 9) { sx = a; sy = b; sw = c; sh = d; dx = e; dy = f; dw = h; dh = i; }
    if (!(sw > 0 && sh > 0 && dw > 0 && dh > 0)) return;
    if (sx < 0) { dx -= sx * dw / sw; dw += sx * dw / sw; sw += sx; sx = 0; } if (sy < 0) { dy -= sy * dh / sh; dh += sy * dh / sh; sh += sy; sy = 0; }   // (a source box past the picture's edge is cut to it, as the 2D canvas does)
    if (sx + sw > t.w) { dw *= (t.w - sx) / sw; sw = t.w - sx; } if (sy + sh > t.h) { dh *= (t.h - sy) / sh; sh = t.h - sy; }
    if (!(sw > 0 && sh > 0)) return;
    if (this.st.glide && n < 9 && t.ox) { const q = dw / sw; dx -= q; dw += 2 * q; sx -= 1; sw += 2; }   // (its margin with it: its own edges are shared too)
    const k = this.st.alpha, TW = t.tw || t.w, TH = t.th || t.h, ox = t.ox || 0, oy = t.oy || 0;   // (a picture in a cell of a bigger texture: chiplight.js pages)
    this.quad(t.t, this.st.smooth, dx, dy, dw, dh, (sx + ox) / TW, (sy + oy) / TH, (sx + sw + ox) / TW, (sy + sh + oy) / TH, k, k, k, k, k, k, k, k);
  }
  clearRect(x, y, w, h) { const op = this.st.op, al = this.st.alpha, fs = this.st.fillRGBA, fl = this.st.fill; this.st.op = "source-over"; this.st.alpha = 1;
    this.st.fill = "#000000"; this.st.fillRGBA = [0, 0, 0, 1];
    this.fillRect(x, y, w, h); this.st.op = op; this.st.alpha = al; this.st.fillRGBA = fs; this.st.fill = fl; }   // (the canvas is opaque: cleared is black)
  /* brighten (engine.js): each pixel's colour times (1 + the mask's alpha), done by the blend itself (colour x picture +
   * picture) - on the 2D canvas it had to copy the screen out and back. */
  brightenBy(mask, sx, sy, sw, sh, dx, dy, dw, dh) {
    this.flush(); const gl = this.gl; gl.blendFunc(gl.DST_COLOR, gl.ONE); gl.uniform1i(this.uMode, 1); this.mode = 1; this.blend = "brighten";
    const sm = this.st.smooth, al = this.st.alpha; this.st.smooth = false; this.st.alpha = 1;
    this.drawImage(mask, sx, sy, sw, sh, dx, dy, dw, dh); this.flush();
    this.st.smooth = sm; this.st.alpha = al; gl.uniform1i(this.uMode, 0); this.mode = 0; this.setBlend(this.st.op);
  }
  /* The same with a texture of the chip's own at the art's size (gpass.js), over its box (x, y, w, h) in art pixels. */
  brightenTex(t, x, y, w, h) {
    this.flush(); const gl = this.gl; gl.blendFunc(gl.DST_COLOR, gl.ONE); gl.uniform1i(this.uMode, 1); this.mode = 1; this.blend = "brighten";
    const al = this.st.alpha, W = PX.W, H = PX.H; this.st.alpha = 1;
    this.quad(t, false, x, y, w, h, x / W, y / H, (x + w) / W, (y + h) / H, 1, 1, 1, 1, 1, 1, 1, 1); this.flush();
    this.st.alpha = al; gl.uniform1i(this.uMode, 0); this.mode = 0; this.setBlend(this.st.op);
  }
  /* Light on surfaces, by channel (gpass.js lamps: a lamp's and the bounce's): each pixel's own colour times (1 + the
   * picture's colour, channel by channel) - a warm lamp brings out the reds of what it falls on and leaves a black thing
   * black, as light does; nothing is added that the surface does not have. */
  brightenRGB(t, x, y, w, h) {
    this.flush(); const gl = this.gl; gl.blendFunc(gl.DST_COLOR, gl.ONE); gl.uniform1i(this.uMode, 2); this.mode = 2; this.blend = "brighten";
    const al = this.st.alpha, W = PX.W, H = PX.H; this.st.alpha = 1;
    this.quad(t, false, x, y, w, h, x / W, y / H, (x + w) / W, (y + h) / H, 1, 1, 1, 1, 1, 1, 1, 1); this.flush();
    this.st.alpha = al; gl.uniform1i(this.uMode, 0); this.mode = 0; this.setBlend(this.st.op);
  }
  setBlend(op) { const gl = this.gl; if (op === "lighter") gl.blendFunc(gl.ONE, gl.ONE); else if (op === "destination-in") gl.blendFunc(gl.ZERO, gl.SRC_ALPHA);
    else if (op === "multiply") gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
    else if (op === "scale") gl.blendFunc(gl.DST_COLOR, gl.SRC_ALPHA);   // (the gl2d's own: dst x (rgb + a) - each pixel's colour scaled by a factor below or above 1, its hue kept: gpass lean)   // (premultiplied: dst x (src + 1 - alpha) - a factor where alpha is 1, nothing where 0: a pass's light laid on the picture, gpass)
    else if (op === "destination-out") gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this.blend = op; }   // (the last two: a mask over a picture of the chip's own, a crossing's zone)

  /* ---- drawing into a picture of the chip's own instead of the screen (a crossing's zone, a far piece scaled up for its
   * smooth glide): the same calls, into a texture with its own stencil, cleared to nothing; endTarget() goes back to
   * what was being drawn, its state as it was. The picture is drawn like any other (texOf: its .chip). */
  target(w, h, T = null) {
    const gl = this.gl; if (T && T.width === w && T.height === h) return T;
    if (T) this.dropTarget(T);
    this.flush(); gl.activeTexture(gl.TEXTURE0 + UNITS - 1);   // (its own unit for the making, as texOf: another pass's texture left bound where it is)
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); this.param(t, false);
    const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.STENCIL_INDEX8, w, h);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.STENCIL_ATTACHMENT, gl.RENDERBUFFER, rb);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, this.into ? this.into.fbo : null);
    if (!ok) throw new Error("gl2d: a target incomplete");
    this.tBytes = (this.tBytes || 0) + w * h * 5;
    return { width: w, height: h, chip: { t, w, h }, fbo, rb, v: 0 };
  }
  dropTarget(T) { if (!T || !T.fbo) return; const gl = this.gl; this.flush(); gl.deleteFramebuffer(T.fbo); gl.deleteRenderbuffer(T.rb);
    gl.deleteTexture(T.chip.t); this.tBytes -= T.width * T.height * 5; T.fbo = null; T.chip.t = null; }
  beginTarget(T) {
    this.flush(); const gl = this.gl;
    (this.tstack || (this.tstack = [])).push({ into: this.into, st: this.st, stack: this.stack, clipOn: this.clipOn || 0 });
    this.into = T; this.resize(); this.st = this.fresh(); this.stack = [];
    gl.disable(gl.STENCIL_TEST); gl.clearColor(0, 0, 0, 0); gl.clearStencil(0); gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); this.applyClip(0);
    T.v++;
  }
  endTarget() {
    this.flush(); const gl = this.gl, s = this.tstack.pop();
    this.into = s.into; if (!this.into) gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.resize();
    this.st = s.st; this.stack = s.stack; this.applyClip(s.clipOn); if (this.blend !== this.st.op) this.setBlend(this.st.op);
  }

  /* one quad, axis-aligned in the user's space, through the transform; colours premultiplied (top, bottom) */
  quad(tex, smooth, x, y, w, h, u0, v0, u1, v1, r0, g0, b0, a0, r1, g1, b1, a1) {
    const s = this.st;
    if (!this.mode && s.op !== this.blend) { this.why = "blend " + this.blend + ">" + s.op; this.flush(); this.setBlend(s.op); }   // (mode 1, brightenBy: its own blend, set there)
    if (s.clip !== this.clipOn) { this.why = "clip"; this.flush(); this.applyClip(s.clip); }
    if (this.nq >= MAXQ) this.flush();
    // drawn after the frame's end (a project's screens over it: the window, a menu, the score): handed to the chip before the
    // browser shows the picture, or the last of it waited for the next frame's clear and was never seen (the game menu's
    // last row, a find's words)
    if (this.ended) { this.ended = false; queueMicrotask(() => this.flush()); }
    const gd = s.glide && tex !== this.white && !this.mode; if (gd !== this.gliding) { if (this.nq) { this.why = "glide"; this.flush(); } this.gliding = gd; }   // (a program of its own: the lookups it needs are not paid for by every other pixel)
    let u = this.slots.indexOf(tex);
    if (u > 0 && this.slotFilter[u] !== smooth) { this.why = "filter"; this.flush(); u = -1; }   // (the same picture wanted sharp and smooth in one batch)
    if (u < 0) { if (this.nSlots >= UNITS) { this.why = "slots"; this.flush(); } u = this.nSlots++; this.slots[u] = tex; this.slotFilter[u] = smooth; }
    const V = this.verts, o = this.nq * 4 * FLOATS, x1 = x + w, y1 = y + h;
    const put = (j, X, Y, U, Vv, r, g, b, a) => { const q = o + j * FLOATS; V[q] = s.a * X + s.c * Y + s.e; V[q + 1] = s.b * X + s.d * Y + s.f; V[q + 2] = U;
      V[q + 3] = Vv; V[q + 4] = r / 255; V[q + 5] = g / 255; V[q + 6] = b / 255; V[q + 7] = a; V[q + 8] = u; };
    // (fills carry colours 0..255 and alpha 0..1; pictures carry the alpha in every channel: scaled the same way)
    const sc = tex === this.white ? 1 : 255;
    put(0, x, y, u0, v0, r0 * sc, g0 * sc, b0 * sc, a0); put(1, x1, y, u1, v0, r0 * sc, g0 * sc, b0 * sc, a0);
    put(2, x1, y1, u1, v1, r1 * sc, g1 * sc, b1 * sc, a1); put(3, x, y1, u0, v1, r1 * sc, g1 * sc, b1 * sc, a1);
    this.nq++;
  }
  applyClip(d) { const gl = this.gl; this.clipOn = d; if (!d) { gl.disable(gl.STENCIL_TEST); return; } gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, d, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); }
  flush() {
    if (!this.nq) { this.why = null; return; }
    if (this.flushWhy) { const k = this.why || ((new Error().stack || "").split("\n")[2] || "").trim().replace(/^at /, "").replace(/ \(.*\/([^/]+:\d+):\d+\)$/, " $1");
      this.flushWhy.set(k, (this.flushWhy.get(k) || 0) + 1); }   // (tools: why each batch was cut - pw perf loop)
    this.why = null;
    const gl = this.gl;
    // (every unit the shader declares is bound, the unused to white: a texture left on one - a target just made, a
    // picture just uploaded - is still "sampled" in the chip's eyes, and a draw into it is refused as a feedback loop)
    for (let i = 0; i < UNITS; i++) { if (i >= this.nSlots) this.slots[i] = this.white; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.slots[i]);
      if (this.slots[i] !== this.white) { const f = this.slotFilter[i] ? gl.LINEAR : gl.NEAREST; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f); } }
    // (the buffer given new storage each draw, not written over: writing into the one the last draw still reads makes the
    // driver end the chip's job and wait for it - Mesa's "Blocking on resource BO for bo map"; gbgl.js the same)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf); gl.bufferData(gl.ARRAY_BUFFER, this.verts, gl.STREAM_DRAW, 0, this.nq * 4 * FLOATS);
    if (this.gliding) { const P = this.glideProg; gl.useProgram(P.pr); gl.uniform2f(P.res, this.rw, this.rh); gl.uniform1f(P.fy, this.rf); }
    gl.drawElements(gl.TRIANGLES, this.nq * 6, gl.UNSIGNED_SHORT, 0);
    if (this.gliding) gl.useProgram(this.prog);
    this.draws++; this.nq = 0; this.nSlots = 1; for (let i = 1; i < UNITS; i++) this.slots[i] = null;
  }
  /* the end of a frame: everything drawn handed to the chip; old textures let go past the budget */
  endFrame() {
    this.flush(); this.ended = true; if (this.st.clip) { this.st.clip = 0; this.stack.length = 0; }   // (a frame left clipped: unwound)
    const gl = this.gl; gl.clearStencil(0); gl.clear(gl.STENCIL_BUFFER_BIT); this.applyClip(0); this.frameNo++; this.lastDraws = this.draws; this.draws = 0;
    this.lastUploads = this.uploads; this.uploads = 0; this.lastUpBytes = this.upBytes; this.upBytes = 0;
    if (this.bytes > BUDGET) { const old = [...this.live].sort((a, b) => a[1] - b[1]);
      for (const [r, used] of old) { if (this.bytes <= BUDGET * 0.8 || used >= this.frameNo - 1) break; this.drop(r); } }
  }

  /* ---- pictures as textures */
  texOf(img) {
    if (img.chip) { img.chip.used = this.frameNo; return img.chip.t ? img.chip : null; }   // a picture of the chip's own (chiplight.js, a target): nothing to upload
    let r = this.tex.get(img);
    const w = img.width, h = img.height; if (!w || !h) return null;
    const v = img.__v || 0;
    if (r && r.t && r.v === v && r.w === w && r.h === h) { this.live.set(r, this.frameNo); return r; }
    const gl = this.gl;
    if (!r) { r = { t: null, v: -1, w: 0, h: 0, bytes: 0 }; this.tex.set(img, r); if (this.gone) this.gone.register(img, r); }
    // (a picture already in this batch, changed since: the batch is drawn first, with it as it was)
    if (r.t && this.slots.includes(r.t)) { this.why = "changed picture"; this.flush(); }
    const made = !r.t; if (made) r.t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + UNITS - 1); gl.bindTexture(gl.TEXTURE_2D, r.t);
    if (made) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); }   // (complete from the start: a picture only the G-buffer reads, gbgl.js, is never given one by flush)
    if (r.w !== w || r.h !== h) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, img);
    // (unit 7 was borrowed for the upload: flush binds every slot again before drawing)
    this.bytes += w * h * 4 - r.bytes; r.bytes = w * h * 4; r.w = w; r.h = h; r.v = v; this.uploads++; this.upBytes += w * h * 4;
    if (this.whoUploads) { const k = w + "x" + h + " " + ((new Error().stack || "").split("\n")[3] || "").trim().replace(/^at /, "").replace(/https?:\/\/[^/]+\/[^ ]*?([a-z0-9-]+\.js)/, "$1");
      this.whoUploads.set(k, (this.whoUploads.get(k) || 0) + 1); }
    this.live.set(r, this.frameNo);
    return r;
  }
  drop(r) { if (!r.t) return; if (this.slots.includes(r.t)) return; this.gl.deleteTexture(r.t); r.t = null; r.v = -1; r.w = r.h = 0; this.bytes -= r.bytes; r.bytes = 0; this.live.delete(r); }

  /* ---- reading back (tools only: slow) */
  getImageData(x, y, w, h) {
    this.flush(); const gl = this.gl, px = new Uint8Array(w * h * 4); gl.readPixels(x, this.H - y - h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const out = new ImageData(w, h); for (let row = 0; row < h; row++) out.data.set(px.subarray((h - 1 - row) * w * 4, (h - row) * w * 4), row * w * 4);
    return out;
  }
  close() { this.flush(); for (const r of [...this.live.keys()]) this.drop(r); }
}
const rgbaOf = (n) => {   // the canvas's own forms: "#rrggbb" or "rgba(r, g, b, a)"
  if (n.charCodeAt(0) === 35) { const v = parseInt(n.slice(1, 7), 16); return [v >> 16, (v >> 8) & 255, v & 255, 1]; }
  const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)/.exec(n);
  return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : [0, 0, 0, 1];
};
GL2D.prototype.draws = 0; GL2D.prototype.upBytes = 0;
PX.GL2D = GL2D;
})(typeof self !== "undefined" ? self : this);
