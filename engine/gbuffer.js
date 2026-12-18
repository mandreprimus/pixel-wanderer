/* The G-buffer: what every pixel of the frame is, besides its colour, in one set of buffers and one format, so
 * that light, shadow, reflection and shafts ask the picture what is there instead of each thing lighting or darkening
 * itself. 480x270, one cell an art pixel, remade every frame by engine.buildDepth from what was drawn, in the order it
 * was drawn (nearer things drawn later cover what is behind them, as on the screen). The chip makes the frame's
 * buffers from the same records (gbgl.js, engine.gbChip), and the passes read those; this copy, the processor's, is made
 * only for the tools (engine.gbCPU: pw compare gbuffer, pw artifacts) and, in a small box, for stopHidden. What the
 * processor asks of a cell (engine.gbAsk: z, s, m) it asks of the chip's, read back a frame or two late.
 *   Z  Float32  depth: the pixel's parallax (how fast it moves is how near it is: sky 0, far hills 0.08, the near trees
 *               0.55, the ground by its row 0.55..1+, the grass in front 1.35, the blur nearest the eye 2)
 *   N  Uint8x4  facing and material, the normal maps' packing (normals.js): x, y, z as (n * 0.5 + 0.5) * 255; the fourth
 *               byte the material - 0..127 its gloss (gen.js GLOSS), 128..253 part its own light, 254 a lamp (lit after
 *               dusk), 255 all its own light (a flame, a lit window: an emitter, never lit)
 *   M  Uint8    what it is made of (materials.js id, 0 unknown): the sources' mid, a surface's own
 *   S  Uint8    the stage it was drawn in (STAGES), 0 for the sky
 *   C  Uint32   its colour as lit this frame (RGBA bytes; alpha 0 where it is not known) - what a reflection or a moving
 *               shadow starts from, without reading the screen back. The ponds and rivers hold their water's own colour as
 *               lakes.js paints it (an empty record dimmed every reflection on them to a flat grey: Reedwater)
 *   SH Uint8    how much of the sun was already kept from it in that colour (the ground's baked shadows, lit in)
 *   FT Int16    the row the thing it belongs to stands on (its foot), -1 for land that is a surface of its own (a hill, the
 *               ground): where a mirror shows it (reflect.js)
 * What fills it - nothing is drawn outside it:
 *   - every piece of every layer (its runs of pixels, its recorded facings: engine.drawLayer notes it);
 *   - every image drawn through the scene's one 2D context that was lit from a source (engine.sprite, tint: the source's
 *     facings and materials go with it), at the depth of its stage - things on the ground at the ground's depth where
 *     their foot is (engine.installGB watches drawImage);
 *   - every opaque fill drawn the same way (a catalog entry's pixels), facing out, matte - or its own light when its
 *     colour came from PX.glowCss - at its stage's depth, standing on the ground at its lowest row (fillRect watched).
 * Translucent paint (a mist's share, a glow's halo, a fade), light added over the picture and the effects drawn at
 * twice the art's size (rain, sparks) are not surfaces and do not enter it. */
(function (G) {
"use strict";
const PX = G.PX;
const STAGES = PX.GB_STAGES, STAGE_ID = PX.GB_STAGE_ID;   // (the project's, px.js setup stages: "sky" first; filled when it gives them)
// facing straight out at the viewer, matte: what a fill or an unrecorded pixel is (little-endian bytes 128, 128, 255, 0)
const FACE_OUT = (0 << 24) | (128 << 16) | (128 << 8) | 128;   // (facing out: x, y 0; z's byte the relief, none)
class GBuffer {
  constructor(W, H) {
    this.W = W; this.H = H; this.GW = W; this.GH = H; this.CS = 1;   // (GW, GH, CS: the names the depth map's readers use)
    this.Z = new Float32Array(W * H); this.N = new Uint8Array(W * H * 4); this.N32 = new Uint32Array(this.N.buffer); this.S = new Uint8Array(W * H); this.M = new Uint8Array(W * H);
    this.C = new Uint32Array(W * H); this.SH = new Uint8Array(W * H); this.FT = new Int16Array(W * H);
    this.rec = []; this.skyRec = [];                   // what was drawn this frame, in order (engine.drawLayer, installGB); the sky's pictures
  }
  z(j) { return this.Z[j]; }                         // what the processor asks of cell j (engine.gbAsk; gbgl.js LateGB the same):
  s(j) { return this.S[j]; }                         //   its depth, its stage,
  m(j) { const n = this.N[j * 4 + 3]; return n >= 128 ? n : this.M[j]; }   //   its material (id), or its own light (128+)
  clear(x0, x1, y0, y1) {                            // all of it, or a box [x0, x1) x [y0, y1)
    if (x0 === undefined) { this.Z.fill(0); this.N32.fill(FACE_OUT); this.S.fill(0); this.M.fill(0); this.C.fill(0); this.SH.fill(0); this.FT.fill(-1); return; }
    for (let y = Math.max(0, y0); y < Math.min(this.H, y1); y++) { const a = y * this.W + Math.max(0, x0), b = y * this.W + Math.min(this.W, x1);
      this.Z.fill(0, a, b); this.N32.fill(FACE_OUT, a, b); this.S.fill(0, a, b); this.M.fill(0, a, b); this.C.fill(0, a, b); this.SH.fill(0, a, b); this.FT.fill(-1, a, b); }
  }
  /* One run of a row [a, b) at depth z, its facings copied from a word array src (from offset sb + x), or facing out;
   * its materials from mid (from sb + x), or none. */
  run(o, a, b, z, st, src, sb, col, cb = sb, ft = -1, mid = null) {   // col: the lit colours as words (from cb + x), or null; ft: its foot's row
    const Z = this.Z, S = this.S, N32 = this.N32, C = this.C;
    this.FT.fill(ft, o + a, o + b);
    if (b - a > 24) {                                  // a long run: block copies (a far hill's row is hundreds of pixels)
      Z.fill(z, o + a, o + b); S.fill(st, o + a, o + b); this.SH.fill(0, o + a, o + b);
      if (src) N32.set(src.subarray(sb + a, sb + b), o + a); else N32.fill(FACE_OUT, o + a, o + b);
      if (mid) this.M.set(mid.subarray(sb + a, sb + b), o + a); else this.M.fill(0, o + a, o + b);
      if (col) C.set(col.subarray(cb + a, cb + b), o + a); else C.fill(0, o + a, o + b);
      if (src) this.relief(o + a, o + b, z);
      return;
    }
    // a short one: one loop, not several fills (most runs are a few pixels, where a call costs more than the writes)
    const SH = this.SH, M = this.M;
    for (let p = a; p < b; p++) { const j = o + p; Z[j] = z; S[j] = st; SH[j] = 0; N32[j] = src ? src[sb + p] : FACE_OUT; C[j] = col ? col[cb + p] : 0; M[j] = mid ? mid[sb + p] : 0; }
    if (src) this.relief(o + a, o + b, z);
  }
  /* each pixel at its own depth: brought nearer by its relief (the facing's z byte, 128 + 2 h px of its picture; gbgl.js the same) */
  relief(j0, j1, z) { const F = PX.CAM ? PX.CAM.F : 0; if (!F) return; const N = this.N, Z = this.Z;
    for (let j = j0; j < j1; j++) { const h = (N[j * 4 + 2] - 128) * 0.5; if (h) Z[j] = z / Math.max(0.25, 1 - h / F); } }
}
/* The material byte of a fill: its own light when its colour came from PX.glowCss (lit windows, embers drawn as pixels),
 * else matte. glowCss notes each colour it hands out (a bounded set: the colours repeat frame to frame). */
const GLOW_STYLES = new Map();   // (each with what it is made of, when the drawing says: a candle's flame, a lantern - how bright it is, emit.js)
PX.noteGlowStyle = (s, mat = null) => { if (GLOW_STYLES.size > 4000) GLOW_STYLES.clear(); if (mat != null || !GLOW_STYLES.has(s)) GLOW_STYLES.set(s, mat); return s; };
PX.isGlowStyle = (s) => GLOW_STYLES.has(s);
PX.glowMatOf = (s) => GLOW_STYLES.get(s) ?? null;
/* The colours PX.litCss hands out lit by the sun's light alone (no shade asked for): a fill of one on the ground is a
 * matte thing standing in the scene, and takes the shade where it stands (engine.shadeFill). A bounded set, as above. */
const LIT_STYLES = new Map();
PX.noteLitStyle = (s, v) => { if (!LIT_STYLES.has(s)) { if (LIT_STYLES.size > 4000) LIT_STYLES.clear(); LIT_STYLES.set(s, v); } return s; };
PX.litOf = (s) => LIT_STYLES.get(s);
/* The thin ones (a < 1: a fog's bank, a wet shine, paper the light shows through) - a medium lit by the one light, dark only
 * because the light is (a pale fog at night): the light's own, never a darkening laid over the picture (tests/canvas.js
 * lightAudit asks). A bounded set, as above. */
// (kept by its numbers: the context hands a colour back normalised, "rgba(200, 206, 216, 0.6)" for "rgba(200,206,216,0.60)")
const THIN_STYLES = new Set(), thinKey = (s) => typeof s === "string" ? (s.match(/[\d.]+/g) || []).map(Number).join(",") : "";
PX.noteThinStyle = (s) => { if (THIN_STYLES.size > 4000) THIN_STYLES.clear(); THIN_STYLES.add(thinKey(s)); return s; };
PX.isThinLit = (s) => THIN_STYLES.has(thinKey(s));
/* A fill's colour as a G-buffer word (RGBA bytes), from the canvas's "#rrggbb" or "rgba(r, g, b, a)". */
const WORD = new Map();
PX.styleWord = (s) => {
  let v = WORD.get(s); if (v !== undefined) return v;
  let r = 0, g = 0, b = 0;
  if (s.charCodeAt(0) === 35) { const n = parseInt(s.slice(1, 7), 16); r = n >> 16; g = (n >> 8) & 255; b = n & 255; }
  else { const m = /(\d+),\s*(\d+),\s*(\d+)/.exec(s); if (m) { r = +m[1]; g = +m[2]; b = +m[3]; } }
  v = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0; if (WORD.size > 4000) WORD.clear(); WORD.set(s, v); return v;
};
/* How opaque a canvas fillStyle is (the context hands it back as "#rrggbb" when opaque, "rgba(r, g, b, a)" otherwise). */
const ALPHA = new Map();
PX.styleAlpha = (s) => {
  if (typeof s !== "string") return 0;                // a pattern or gradient: not a surface
  if (s.charCodeAt(0) === 35) return 1;               // "#rrggbb"
  let a = ALPHA.get(s); if (a === undefined) { const m = /,\s*([\d.]+)\s*\)$/.exec(s); a = m ? +m[1] : 1; if (ALPHA.size > 4000) ALPHA.clear(); ALPHA.set(s, a); }
  return a;
};
/* flat, facing the sky, with material id's gloss: a surface's facing word (the sea, a pond, a puddle) */
const skyFace = (id) => ((PX.glossOf ? PX.glossOf(id) : 0) << 24) | (128 << 16) | 128;
/* whether a material id is water a thing may stand in, swim or mirror in: fresh or salt */
let WIDS = null; const isWater = (id) => { if (!WIDS) WIDS = [PX.matId("water"), PX.matId("seawater")]; return id === WIDS[0] || id === WIDS[1]; };
Object.assign(PX, { GBuffer, GB_FACE_OUT: FACE_OUT, skyFace, isWater });
})(typeof self !== "undefined" ? self : this);
