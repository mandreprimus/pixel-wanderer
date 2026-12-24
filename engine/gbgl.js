/* The G-buffer on the graphics chip: the same buffers as gbuffer.js - depth, facing,
 * material, stage, lit colour, baked shade, foot row - made by the chip from the same records of what the frame drew
 * (engine.gbChip walks gb.rec as buildDepth does), into render targets of GX cells an art pixel across and GY down
 * (engine opts.gbScale: by default one, the art's size, 480 x 270; [2, 1] the screen's own columns at the TV's scale, so
 * the passes that read it light what is shown where it is shown - ENGINE.md "Motion" for what each costs). Each record is
 * placed on that grid where it is drawn; a cell knows which art pixel of its picture it holds. (At the art's size every
 * pass that repaints a colour from it - the bounce, the lamps, the moving shadows - lays it on the art's grid while the
 * picture under it moves by half pixels: a lit bush steps against its own leaves.)
 *   target 0  RGBA8    the facing and material, the bytes of gbuffer.js's N (normals.js packing; the fourth the material)
 *   target 1  RGBA8    the colour as lit, the bytes of C (alpha 0 where it is not known)
 *   target 2  RGBA32F  (Z, S, FT, SH): depth, stage, foot row (-1: a surface of its own), shade kept from the sun 0..255
 *   target 3  RGBA8    its own colour, unlit (albedo: the chip light's base for what is lit there, else the colour over the
 *            light it was drawn in) - what the lamps light (gpass lamps: they add)
 * Rows are the art's rows from the top (row 0 of the framebuffer is the art's row 0), so a read-back needs no flip.
 * Each record is drawn as one quad, or one a row where the record says something row by row (the receding ground, the
 * sea); later quads cover earlier ones with no blending, as later writes do in buildDepth. Kinds of quad:
 *   FILL     one facing and one colour, given (an opaque fill, a pond's water)
 *   IMAGE    a picture's own cells: where its lit colour is at least half opaque, its facings (mirrored when it was drawn
 *            turned over) and its colour; a piece of a layer or a lit image
 *   GROUND   one row of a piece of the ground at that row's scale: the source column under each cell as blitGround
 *            puts it, its facing, colour and baked shade
 *   SEA      one row of the open sea: its facing given, its colour from the sea's picture
 * Pictures: a lit image is already a texture (gl2d.texOf, which uploads it again when its canvas changes); facings and
 * baked shades are arrays made once and not changed after (a new facing or shade is a new array), each uploaded once
 * and let go with it. Reading back (read) is for tools only.
 * What the processor still asks of the G-buffer (where a light or a spark is, what stands up on the ground, where the
 * sea is open: engine.gbAsk) it asks of the last frame's, packed by the chip into four bytes a cell at the frame's end
 * (PACK: depth 21 bits, stage 3, material 8 - its id) and read back without waiting (into a buffer the chip fills while the
 * processor goes on; taken at the next frame's start, if it is there by then): a frame late, under a pixel at walking
 * pace (13 px a second, the nearest layer twice that, at 30 frames). */
(function (G) {
"use strict";
const PX = G.PX;
const K = { FILL: 0, IMAGE: 1, GROUND: 2, SEA: 5 };
// Texture units a batch, by role - colour, facing, shade - each looked up only among its own:
// the Pi's chip runs every branch of a chain of lookups, so a chain of twelve asked three times was 36 reads a cell
// (16 samplers in all: the most a shader may use on every WebGL2 screen - the Pi's chip allows 24 and hid that m's four made
// it 18, which Windows' Chrome refuses: "FRAGMENT shader texture image units count exceeds MAX_TEXTURE_IMAGE_UNITS(16)")
const ROLE = { c: [0, 4], n: [4, 4], s: [8, 2], a: [10, 4], m: [24, 2] }, UNITS = 26, UP = 15, FLOATS = 27, MAXQ = 8192;   // (a: the sources' own colours, albedo - units gpass rebinds before its passes)   // [first unit, how many]; the unit used for uploads; floats a vertex; quads a batch

const VS = `#version 300 es
in vec2 p; in vec4 a0, a1, a2, a3, a4; in vec2 a5; in vec3 a6;
uniform vec2 R;
flat out vec4 b0, b1, b2, b3, b4; flat out vec2 b5; flat out vec3 b6;
void main() { b0 = a0; b1 = a1; b2 = a2; b3 = a3; b4 = a4; b5 = a5; b6 = a6; gl_Position = vec4(p.x / R.x * 2.0 - 1.0, p.y / R.y * 2.0 - 1.0, 0.0, 1.0); }`;
// b0: origin x, y (where the picture's cell 0, 0 lands), kind, z
// b1: stage, foot, colour slot, facing slot (-1: none, the given facing)
// b2: shade slot (-1: none; for a fill, -2 - its given shade), width when drawn turned over (0: not), has a colour (0/1), the ground row's scale (a picture's: under 1, the shade is its pixels' distances, and this its nearest over its furthest)
// b3: the given facing (low, high 16 bits), the given colour (low, high)
// b4: the ground piece's x, its width; where the colour picture lies in its texture (a cell of chiplight's pages)
// b5: where the facings lie in their texture (the chip light's own copy, a cell of its atlas for a small source)
// b6: the own colour's slot, the material's slot (or a fill's id), and how far to the right of its cell it truly lies (PX.TRUE)
/* Where a surface truly is. The cells are whole art pixels, and what goes by is almost never at one: each cell keeps how far across from itself its
 * surface lies (-1.2 to 1.2 art px) in the fraction of its depth's fourth number, whose whole part is the shade already on it. What is worked out from
 * the cells is worked out there (the sun's ray), and laid on the picture where the picture shows that surface (shownOff: gpass.js over) - on whole steps
 * of the screen near by, between them far off (landmesh.js glideAt) - so nothing laid ever moves but with what it lies on. */
PX.TRUE = { pack: (v) => 0.5 + 0.4 * Math.max(-1.2, Math.min(1.2, v)), GLSL: `
float shadeOf(vec4 z) { return floor(z.w) / 255.0; }
float trueOff(vec4 z) { return (fract(z.w) - 0.5) * 2.5; }
` };
/* The materials' properties by id (materials.js PX.materialTable: 256 ids x 8 rows of four), one float texture on a
 * unit of its own that nothing else binds: every pass that asks what a pixel is made of reads it (matRow(id, row)), so
 * a material's numbers reach every system at once. Uploaded again when a material changes. */
PX.MAT_UNIT = 27;   // (gl2d uses 0-1, gbgl 0-15 and 24-25, gpass 10-23, chiplight 21-23)
PX.materialTexture = function (gl) {
  const v = PX.materialsVersion(); if (gl._matT && gl._matV === v) return gl._matT;
  if (!gl._matT && gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) <= PX.MAT_UNIT) throw new Error("materials: too few texture units");
  const was = gl.getParameter(gl.ACTIVE_TEXTURE), pre = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL), al = gl.getParameter(gl.UNPACK_ALIGNMENT);
  gl.activeTexture(gl.TEXTURE0 + PX.MAT_UNIT);
  if (!gl._matT) { gl._matT = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, gl._matT); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 256, 8);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); }
  else gl.bindTexture(gl.TEXTURE_2D, gl._matT);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 8, gl.RGBA, gl.FLOAT, PX.materialTable());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pre); gl.pixelStorei(gl.UNPACK_ALIGNMENT, al); gl.activeTexture(was);
  gl._matV = v; return gl._matT; };
PX.SAMPLER_LIMIT = 16;   // WebGL2's guaranteed MAX_TEXTURE_IMAGE_UNITS: no shader of the engine's may use more, whatever this chip allows
if (Object.values(ROLE).reduce((n, [, k]) => n + k, 0) > PX.SAMPLER_LIMIT) throw new Error("gbgl: the G-buffer shader samples more than " + PX.SAMPLER_LIMIT + " textures");
/* The shader of every kind of surface; plain: the same with its kind known - a picture with no shade of its own, from PLAIN pages of each sort at most,
 * as nearly everything that stands is. The Pi's chip runs a small shader on more pixels at once. */
// Snow lying on the ground, laid into its own colour as the chip light lays it into its lit colour (chiplight.js snowAt), so that the light finds the colour it lit. SNOW: how much at most (0 none); SNOWM:
// each material's hold, four ids a vector (materials.js PX.snowTable: the G-buffer's shader has no sampler left); SNOWC: its colour (0..1) and how much an upright face takes; SNOWR: the trodden rows;
// SNOWT: toward the sun, and how much a surface square to it has lost to it. N, mi, shut: the pixel's facing, its material, how much of the sky is shut from it.
PX.SNOW_GLSL = `uniform vec4 SNOWM[64], SNOWC, SNOWT; uniform float SNOW; uniform vec3 SNOWR;
// much, side: how much at most lies on this one, and the share an upright face of it takes; row: what its row keeps of it.
vec3 snowed(vec3 own, vec4 N, int mi, float shut, float much, float side, float row) {
  if (much <= 0.0 || floor(N.a * 255.0 + 0.5) >= 254.0) return own;
  vec2 n = floor(N.rg * 255.0 + 0.5) / 127.5 - 1.0; float thaw = SNOWT.w * max(0.0, dot(vec3(n, sqrt(max(0.0, 1.0 - dot(n, n)))), SNOWT.xyz));
  return mix(own, SNOWC.rgb, much * (1.0 - min(1.0, thaw)) * SNOWM[mi >> 2][mi & 3] * (1.0 - shut) * clamp(side - (1.0 - side) * n.y, 0.0, 1.0) * row);
}
vec3 snowedLand(vec3 own, vec4 N, int mi, float shut, float y) { return snowed(own, N, mi, shut, SNOW, SNOWC.a, y >= SNOWR.x && y < SNOWR.y ? SNOWR.z : 1.0); }
`;
const PLAIN = 2, fsOf = (plain) => `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D ${Object.values(plain ? Object.fromEntries(Object.entries(ROLE).filter(([k]) => k !== "s").map(([k, [a]]) => [k, [a, PLAIN]])) : ROLE).flatMap(([a, n]) => Array.from({ length: n }, (_, i) => "T" + (a + i))).join(", ")};
uniform vec2 R;
uniform vec2 GS;     // cells an art pixel, across and down
uniform float FOC;   // the lens's focal length, art px (PX.CAM.F): a pixel's relief in px of its picture is FOC-ths of its distance
${PX.SNOW_GLSL}uniform vec3 MULT;   // (the light on a surface facing out, shown: what a colour not lit on the chip was lit by - its albedo is its colour over it)
flat in vec4 b0, b1, b2, b3, b4; flat in vec2 b5; flat in vec3 b6;
layout(location = 0) out vec4 oN; layout(location = 1) out vec4 oC; layout(location = 2) out vec4 oZ; layout(location = 3) out vec4 oA;
${Object.entries(ROLE).map(([r, [a, n]]) => [r, [a, plain ? (r === "s" ? 0 : PLAIN) : n]]).map(([r, [a, n]]) => `vec4 at_${r}(int s, ivec2 q) {
  ${Array.from({ length: n }, (_, i) => `if (s == ${i}) return texelFetch(T${a + i}, q, 0);`).join("\n  ")}
  return vec4(0.0);
}`).join("\n")}
vec4 word(float lo, float hi) { int L = int(lo + 0.5), H = int(hi + 0.5); return vec4(float(L & 255), float(L >> 8), float(H & 255), float(H >> 8)) / 255.0; }
vec4 unpre(vec4 c) { return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0); }   // (the lit pictures are uploaded premultiplied)
void main() {
  vec2 fa = gl_FragCoord.xy / GS;                     // where this cell lies, in art pixels (b0's origin is on the screen's grid)
  ivec2 px = ivec2(floor(fa)), t = ivec2(floor(fa - b0.xy));
  ${plain ? "const int kind = 1; int" : "int kind = int(b0.z + 0.5),"} cs = int(b1.z + 0.5), ns = int(b1.w + 0.5), ss = int(b2.x + 0.5);
  float z = b0.w, sh = 0.0;
  vec4 N = word(b3.x, b3.y), C = word(b3.z, b3.w), A = vec4(-1.0); int as_ = int(b6.x + 0.5), ms = int(b6.y + 0.5); float mid = b6.y < -1.5 ? -b6.y - 2.0 : 0.0;   // mid: its material id (materials.js; a fill's given)
  if (kind == 1) {
    ivec2 co = ivec2(b4.zw); vec4 c = at_c(cs, t + co); if (c.a < 0.5) discard;           // (a cell is a surface where it is at least half opaque: chunkSpans)
    int fw = int(b2.y + 0.5);
    if (b1.w >= 0.0) { N = at_n(ns, (fw > 0 ? ivec2(fw - 1 - t.x, t.y) : t) + ivec2(b5)); if (fw > 0) N.r = 1.0 - N.r; }   // turned over: its facing's x too
    vec4 X = b6.y >= 0.0 ? at_m(ms, (fw > 0 ? ivec2(fw - 1 - t.x, t.y) : t) + ivec2(b5)) : vec4(0.0); if (b6.y >= 0.0) mid = floor(X.a * 255.0 + 0.5);   // its material (the chip light's aux, a)
    if (b6.x >= 0.0) A = at_a(as_, (fw > 0 ? ivec2(fw - 1 - t.x, t.y) : t) + ivec2(b5));   // its own colour (the chip light's base: as drawn, by its rules)
    if (b6.x >= 0.0) A.rgb = snowed(A.rgb, N, int(mid), X.b, b4.x, b4.y, 1.0);   // (and what its own light has laid on it: chiplight.js lies)
    C = b2.z > 0.5 ? unpre(c) : vec4(0.0);
    if (${!plain} && b2.x >= 0.0) { float q = at_s(ss, fw > 0 ? ivec2(fw - 1 - t.x, t.y) : t).r; if (b2.w < 1.0) z *= pow(b2.w, q); else sh = floor(q * 255.0 + 0.5); }   // (how far off each pixel of a wide place is, from its nearest to its furthest: PX.farBytes; else a land piece's own shade, baked into its light)
  } else if (kind == 2) {
    float u = R.x * 0.5 + (fa.x + b6.z - R.x * 0.5) / b2.w - b4.x;   // the source column under this cell (blitGround), its row moved by whole cells: a cell keeps its piece of the ground
    ivec2 q = ivec2(int(clamp(floor(u), 0.0, b4.y - 1.0)), px.y);
    if (at_c(cs, q + ivec2(b4.zw)).a < 0.5) discard;   // (bare between what is laid: laidSpans)
    if (b1.w >= 0.0) N = at_n(ns, q + ivec2(b5));
    if (b6.x >= 0.0) A = at_a(as_, q + ivec2(b5));
    vec4 X = b6.y >= 0.0 ? at_m(ms, q + ivec2(b5)) : vec4(0.0);
    if (b6.y >= 0.0) mid = floor(X.a * 255.0 + 0.5);
    // the snow lying, in its own colour as the chip light lays it into its lit colour (chiplight.js snowAt): what the lamps light
    if (b6.x >= 0.0) A.rgb = snowedLand(A.rgb, N, int(mid), X.b, float(q.y));
    C = b2.z > 0.5 ? unpre(at_c(cs, q + ivec2(b4.zw))) : vec4(0.0);
    if (b2.x >= 0.0) sh = floor(at_s(ss, q).r * 255.0 + 0.5);
  } else if (kind == 5) {
    C = b2.z > 0.5 ? unpre(at_c(cs, t + ivec2(b4.zw))) : vec4(0.0);
  }
  // each pixel at its own depth: its picture's, brought nearer by its relief (the facings integrated into how far it stands
  // out toward the eye, px of the picture: normals.js reliefOf, the z byte 128 + 2 h) - a crown's dome, a peak's face
  // receding up its slope, a tower's round - so the lamps, the air, the shadows' marches and the mirrors meet the shape,
  // not a sheet
  if ((kind == 1 || kind == 2) && FOC > 0.0) z /= max(0.25, 1.0 - (floor(N.b * 255.0 + 0.5) - 128.0) * 0.5 / FOC);
  oN = N; oC = C; oZ = vec4(z, b1.x, b1.y, sh + 0.5 + 0.4 * clamp(b6.z, -1.2, 1.2));
  oA = vec4(A.x >= 0.0 ? A.rgb : min(vec3(1.0), C.rgb / max(MULT, vec3(0.02))), mid / 255.0);   // albedo: the source's own colour, or what lit it taken off; a: its material id
}`;

// the cells the processor asks of, four bytes each: depth (x 2^19, 21 bits), stage (3 bits), material (a byte)
const FS_PACK = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gN, gZ, gA;
uniform ivec2 GS;
out vec4 o;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy) * GS; vec4 z = texelFetch(gZ, c, 0);   // (an art pixel's first cell)
  uint w = uint(clamp(z.x, 0.0, 3.999) * 524288.0 + 0.5) | ((uint(z.y + 0.5) & 7u) << 21u), n = uint(texelFetch(gN, c, 0).a * 255.0 + 0.5), m = uint(texelFetch(gA, c, 0).a * 255.0 + 0.5);   // (what it is made of)
  o = vec4(float(w & 255u), float((w >> 8u) & 255u), float((w >> 16u) & 255u), float(m)) / 255.0;
}`;
const PACK_UNITS = [10, 12, 13];   // (gN, gZ, gA: the units gpass.js reads them from too)
/* The last frame's G-buffer as read back (PACK): the questions the processor asks of a cell j, as gbuffer.js's GBuffer
 * answers them (z, s, m) - for this frame: each cell asked where what is there now stood when it was made (cam: the
 * camera then, the path's px; dx: the camera's move since, set by engine.gbAsk). Everything moves across the screen by
 * the camera's move times its own pace (a layer's PAR; a ground row's groundPar; the depth z is that pace), so what stood
 * at x now stood at x + dx z then: reprojected, as a renderer's temporal passes reproject the last frame (Nehab et al.,
 * "Accelerating real-time shading with reverse reprojection caching", 2007) - exact for all that stands still; a thing
 * walking with the camera is off by its own step (under a pixel). (Answered a frame late, a particle
 * would hide by a crown's edge a pixel off, a light take its depth from the land beside it.) */
class LateGB {
  constructor(W, H) { this.W = W; this.H = H; this.u8 = new Uint8Array(W * H * 4); this.u32 = new Uint32Array(this.u8.buffer); this.n = 0; this.cam = null; this.dx = 0; }
  at(j) {                                              // the cell that held what is at j now
    const dx = this.dx; if (!dx) return j;
    const W = this.W, y = (j / W) | 0, x = j - y * W, r = y * W, cl = (v) => (v < 0 ? 0 : v >= W ? W - 1 : v), zr = (k) => (this.u32[k] & 0x1fffff) / 524288;
    const p = zr(j), k1 = r + cl(Math.round(x + dx * p)), p1 = zr(k1);   // (asked again at its own depth: an edge, where the cell beside holds another pace)
    return p1 === p ? k1 : r + cl(Math.round(x + dx * p1));
  }
  z(j) { return (this.u32[this.at(j)] & 0x1fffff) / 524288; }
  s(j) { return (this.u32[this.at(j)] >>> 21) & 7; }
  m(j) { return this.u32[this.at(j)] >>> 24; }
}

const PATIENCE = 20;                                    // frames a finished read-back waits for the chip to rest (GBufGL.poll)
const ASK = 10;                                         // a read-back for the processor every so many frames: three a second
class GBufGL {
  constructor(g2d, W, H, GS = 1) {                   // GS: cells an art pixel, across and down ([gx, gy], or one number for both)
    const gl = this.gl = g2d.gl; this.g2d = g2d; this.W = W; this.H = H;
    const [GX, GY] = Array.isArray(GS) ? GS : [GS, GS]; this.GX = GX; this.GY = GY; this.GS = [GX, GY];
    if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("no float render targets");
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const vsh = sh(gl.VERTEX_SHADER, VS), NAMES = ["p", "a0", "a1", "a2", "a3", "a4", "a5", "a6"], program = (plain) => {
      const pr = gl.createProgram(); gl.attachShader(pr, vsh); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fsOf(plain)));
      NAMES.forEach((n, i) => gl.bindAttribLocation(pr, i, n)); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      const u = (n) => gl.getUniformLocation(pr, n); gl.useProgram(pr); gl.uniform2f(u("R"), W, H); gl.uniform2f(u("GS"), GX, GY); gl.uniform1f(u("FOC"), PX.CAM ? PX.CAM.F : 0);
      for (const [a, n] of Object.values(ROLE)) for (let i = a; i < a + n; i++) gl.uniform1i(u("T" + i), i);
      return [pr, u]; };
    const [pr, u] = program(false), [plain, up] = program(true); this.prog = pr; this.plain = plain; this.uMultP = up("MULT");
    this.uMult = u("MULT"); this.uSnow = this.snowPlaces(pr);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.vbuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf); gl.bufferData(gl.ARRAY_BUFFER, MAXQ * 4 * FLOATS * 4, gl.DYNAMIC_DRAW);
    const at = (name, n, off) => { const l = NAMES.indexOf(name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, FLOATS * 4, off * 4); };
    at("p", 2, 0); at("a0", 4, 2); at("a1", 4, 6); at("a2", 4, 10); at("a3", 4, 14); at("a4", 4, 18); at("a5", 2, 22); at("a6", 3, 24);
    const idx = new Uint16Array(MAXQ * 6); for (let q = 0, v = 0; q < MAXQ; q++, v += 4) idx.set([v, v + 1, v + 2, v, v + 2, v + 3], q * 6);
    this.ibuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(g2d.vao); gl.useProgram(g2d.prog);
    this.verts = new Float32Array(MAXQ * 4 * FLOATS); this.nq = 0; this.slots = { c: [], n: [], s: [], a: [], m: [] }; this.draws = 0; this.quads = 0; this.ups = 0;   // (counted for tools)
    // the three targets and their framebuffer
    const target = (fmt, one = false) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UP); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, one ? W : W * GX, one ? H : H * GY);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t; };
    this.tN = target(gl.RGBA8); this.tC = target(gl.RGBA8); this.tZ = target(gl.RGBA32F); this.tA = target(gl.RGBA8);
    this.fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    [this.tN, this.tC, this.tZ, this.tA].forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3]);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) throw new Error("G-buffer targets incomplete");
    this.arr = new WeakMap(); this.gone = G.FinalizationRegistry ? new FinalizationRegistry((t) => gl.deleteTexture(t)) : null;
    this.FACE_OUT = PX.GB_FACE_OUT >>> 0;
    // the packed copy for the processor, and the buffer it is read back into
    const fs = sh(gl.FRAGMENT_SHADER, FS_PACK), vs = sh(gl.VERTEX_SHADER, `#version 300 es
void main() { vec2 q = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0); gl_Position = vec4(q, 0.0, 1.0); }`);
    const pp = this.packProg = gl.createProgram(); gl.attachShader(pp, vs); gl.attachShader(pp, fs); gl.linkProgram(pp);
    if (!gl.getProgramParameter(pp, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pp));
    gl.useProgram(pp); gl.uniform1i(gl.getUniformLocation(pp, "gN"), PACK_UNITS[0]); gl.uniform1i(gl.getUniformLocation(pp, "gZ"), PACK_UNITS[1]); gl.uniform1i(gl.getUniformLocation(pp, "gA"), PACK_UNITS[2]); gl.uniform2i(gl.getUniformLocation(pp, "GS"), GX, GY); gl.useProgram(g2d.prog);
    this.tP = target(gl.RGBA8, true); this.fbP = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbP);   // (the processor's copy at the art's size)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tP, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // the read-backs in a ring of three buffers: one is never read while another the chip may still be writing shares its
    // memory (one buffer, read the frame after it was asked for, made the driver wait on it 0.7 times a frame: pw stalls)
    this.ring = [0, 1, 2].map(() => { const b = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, W * H * 4, gl.STREAM_READ); return { b, fence: null }; });
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); this.flying = [];   // (the ring's buffers asked for, oldest first)
    this.noVao = gl.createVertexArray(); this.late = new LateGB(W, H); this.lateMiss = 0;   // (lateMiss: frames the read-back was not there yet: tools)
  }

  /* ---- a build: begin (cleared when it is a new frame's), quads, end */
  begin(clear) {
    const gl = this.gl; this.g2d.flush();                   // (what the 2D stand-in holds is drawn first, with its own state)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, this.W * this.GX, this.H * this.GY);
    gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST); gl.useProgram(this.plain); gl.uniform3fv(this.uMultP, this.mult || [1, 1, 1]); gl.useProgram(this.prog); gl.bindVertexArray(this.vao);
    if (clear) { const f = this.FACE_OUT; gl.clearBufferfv(gl.COLOR, 0, [(f & 255) / 255, ((f >> 8) & 255) / 255, ((f >> 16) & 255) / 255, (f >>> 24) / 255]);
      gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 2, [0, 0, -1, PX.TRUE.pack(0)]); gl.clearBufferfv(gl.COLOR, 3, [0, 0, 0, 0]); }
    gl.uniform3fv(this.uMult, this.mult || [1, 1, 1]);
    this.layInSnow(this.uSnow);
  }
  /* What a program that writes the G-buffer asks, to lay the lying snow into a colour (PX.SNOW_GLSL): its places in it; and the snow as it now lies (engine.gbChip: LS.snowLie). */
  snowPlaces(pr) { return ["SNOWM", "SNOW", "SNOWC", "SNOWR", "SNOWT"].map((n) => this.gl.getUniformLocation(pr, n)); }
  layInSnow(at, rows = true) {                         // (rows: the road's trodden ones keep less)
    const gl = this.gl, S = this.snow, V = this.sunV, [lm, ls, lc, lr, lt] = at; gl.uniform1f(ls, S ? S.snow : 0); if (!S) return;
    if (at.v !== PX.materialsVersion()) { gl.uniform4fv(lm, PX.snowTable()); at.v = PX.materialsVersion(); }
    gl.uniform4f(lc, ...(S.snowCol || PX.material("snow").colour).map((v) => v / 255), S.snowSide ?? 0.3); gl.uniform3fv(lr, rows && S.snowRow || [0, 0, 1]); gl.uniform4f(lt, V ? V.x : 0, V ? V.y : 0, V ? V.z : 0, V ? S.thaw || 0 : 0);
  }
  end(pack = false) {   // pack: the frame's G-buffer is whole: packed and read back for the processor (late; this.cam: the camera it was made under, LateGB)
    this.flush(); const gl = this.gl, g = this.g2d;
    const free = this.ring.find((r) => !r.fence);
    if (pack && free && (this.asks = (this.asks || 0) + 1) % ASK === 1 && !(PX.off && PX.off.has("gbread"))) {   // (one frame in ASK: the browser fetches it behind everything still queued for the chip, so each one stops the script until the picture is done; what the processor asks of it is reprojected by the camera's move - LateGB)
        // (all three still out: this frame's is not asked for; PX.off "gbread": none, to measure it)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbP); gl.viewport(0, 0, this.W, this.H); gl.useProgram(this.packProg); gl.bindVertexArray(this.noVao);
      gl.activeTexture(gl.TEXTURE0 + PACK_UNITS[0]); gl.bindTexture(gl.TEXTURE_2D, this.tN); gl.activeTexture(gl.TEXTURE0 + PACK_UNITS[1]); gl.bindTexture(gl.TEXTURE_2D, this.tZ); gl.activeTexture(gl.TEXTURE0 + PACK_UNITS[2]); gl.bindTexture(gl.TEXTURE_2D, this.tA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, free.b); gl.readPixels(0, 0, this.W, this.H, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      free.cam = this.cam ?? null; free.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); this.flying.push(free); gl.flush();   // (sent to the chip now, not with the frame's end)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(g.prog); gl.bindVertexArray(g.vao); g.resize();
    gl.enable(gl.BLEND); g.setBlend(g.blend === "brighten" ? g.st.op : g.blend); g.applyClip(g.clipOn || 0);
  }
  slot(role, tex) {   // the batch's slot for a texture in its role (-1: none); room for it made beforehand (quad)
    if (!tex) return -1;
    const L = this.slots[role], u = L.indexOf(tex); if (u >= 0) return u;
    L.push(tex); return L.length - 1;
  }
  full(role, tex) { const L = this.slots[role]; return tex && !L.includes(tex) && L.length >= ROLE[role][1]; }
  holds(tex) { const S = this.slots; return S.c.includes(tex) || S.n.includes(tex) || S.s.includes(tex) || S.a.includes(tex) || S.m.includes(tex); }
  /* One quad [x0, x1) x [y0, y1) in art pixels, on the G-buffer's grid (across a multiple of 1 / GX, down of 1 / GY). o: { kind, ox, oy, z, st, ft, c (colour texture), n (facing texture),
   * s (shade texture), flipW, col (has colour), sc, gx, cw, face, word, off (where it truly lies: PX.TRUE) }. */
  quad(x0, y0, x1, y1, o) {
    if (x1 <= x0 || y1 <= y0) return;
    if (this.nq >= MAXQ) this.flush();
    // (its pictures need units: when the batch has too few left, it is drawn first)
    if (this.full("c", o.c) || this.full("n", o.n) || this.full("s", o.s) || this.full("a", o.a) || this.full("m", o.m)) this.flush();
    const cs = this.slot("c", o.c), ns = this.slot("n", o.n), ss = this.slot("s", o.s), as = this.slot("a", o.a), ms = this.slot("m", o.m);
    if (o.kind !== K.IMAGE || o.s) this.mixed = true;
    const V = this.verts, b = this.nq * 4 * FLOATS, f = (o.face ?? this.FACE_OUT) >>> 0, w = (o.word ?? 0) >>> 0;
    V[b] = x0; V[b + 1] = y0; V[b + FLOATS] = x1; V[b + FLOATS + 1] = y0; V[b + 2 * FLOATS] = x1; V[b + 2 * FLOATS + 1] = y1; V[b + 3 * FLOATS] = x0; V[b + 3 * FLOATS + 1] = y1;
    const q = b + 2;   // the rest, the same at the four corners: written once and copied
    V[q] = o.ox || 0; V[q + 1] = o.oy || 0; V[q + 2] = o.kind; V[q + 3] = o.z || 0; V[q + 4] = o.st || 0; V[q + 5] = o.ft ?? -1; V[q + 6] = cs; V[q + 7] = ns; V[q + 8] = o.s ? ss : -1;
    V[q + 9] = o.flipW || 0; V[q + 10] = o.col ? 1 : 0; V[q + 11] = o.sc || 1; V[q + 12] = f & 0xffff; V[q + 13] = f >>> 16; V[q + 14] = w & 0xffff;
    V[q + 15] = w >>> 16; V[q + 16] = o.gx || 0; V[q + 17] = o.cw || 1; V[q + 18] = o.cox || 0; V[q + 19] = o.coy || 0; V[q + 20] = o.nox || 0;
    V[q + 21] = o.noy || 0; V[q + 22] = o.a ? as : -1; V[q + 23] = o.m ? ms : o.mid ? -2 - o.mid : -1;   // (its material: the source's ids, or a fill's own)
    V[q + 24] = o.off || 0;
    for (let j = 1; j < 4; j++) V.copyWithin(b + j * FLOATS + 2, q, q + 25);
    this.nq++; this.quads++;
  }
  flush() {
    const S = this.slots; if (!this.nq) { S.c.length = S.n.length = S.s.length = S.a.length = S.m.length = 0; return; }
    const gl = this.gl;
    for (const r in ROLE) S[r].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + ROLE[r][0] + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    // every other unit the shader declares emptied: one left holding a G-buffer target (the passes read theirs on 10-13,
    // gpass UNIT) is "sampled while drawn into" and the whole draw refused - after the lamps' pass bound the albedo on 13,
    // the G-buffer stops filling and the lamps go dark (gl2d binds its unused units to white)
    for (const r in ROLE) for (let i = S[r].length; i < ROLE[r][1]; i++) { gl.activeTexture(gl.TEXTURE0 + ROLE[r][0] + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    // (the buffer given new storage each draw, not written over: writing into one the last draw still reads makes the
    // driver wait for the chip - ~2 ms a draw on the Pi)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf); gl.bufferData(gl.ARRAY_BUFFER, this.verts, gl.STREAM_DRAW, 0, this.nq * 4 * FLOATS);
    const plain = !this.mixed && S.c.length <= PLAIN && S.n.length <= PLAIN && S.a.length <= PLAIN && S.m.length <= PLAIN; this.mixed = false;
    if (plain) gl.useProgram(this.plain); gl.drawElements(gl.TRIANGLES, this.nq * 6, gl.UNSIGNED_SHORT, 0); if (plain) { gl.useProgram(this.prog); this.plains = (this.plains || 0) + 1; }
    this.nq = 0; S.c.length = S.n.length = S.s.length = S.a.length = S.m.length = 0; this.draws++;
  }

  /* ---- pictures */
  picture(img) { const r = img && this.g2d.texOf(img); this.picOff = r ? [r.ox || 0, r.oy || 0] : [0, 0]; return r ? r.t : null; }   // (picOff: where it lies in its texture - a cell of chiplight's pages)   // a lit image: the 2D stand-in's own texture
  /* A fixed array as a texture: RGBA bytes (facings, w x h x 4) or one byte a cell (shades, w x h). */
  array(a, w, h, v = 0) {                              // v: the array's version (a sprite's relief laid in later: normals.js)
    let t = this.arr.get(a); if (t && t.v === v) return t;
    if (t) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + UP); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, a.length >= w * h * 4 ? gl.RGBA : gl.RED, gl.UNSIGNED_BYTE, a instanceof Uint8Array ? a : new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); t.v = v; this.ups++; return t; }
    const gl = this.gl, rgba = a.length >= w * h * 4; t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + UP); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const view = a instanceof Uint8Array ? a : new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    gl.texImage2D(gl.TEXTURE_2D, 0, rgba ? gl.RGBA8 : gl.R8, w, h, 0, rgba ? gl.RGBA : gl.RED, gl.UNSIGNED_BYTE, view);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.ups++; t.v = v; this.arr.set(a, t); if (this.gone) this.gone.register(a, t);
    return t;
  }

  /* The packed copy, if the chip has finished it (asked at a frame's start; never waited for): the last frame's
   * G-buffer as the processor asks of it, or null until the first is there. The browser fetches it behind all that is still
   * queued for the chip and stops the script till then, so it is fetched when nothing is (idle) - or, on a chip that never
   * rests, when it has waited PATIENCE frames. */
  poll(idle = true) {
    const gl = this.gl; this.polls = (this.polls || 0) + 1;   // (polls, lateMiss: how often nothing new was back by the next frame - the 10-minute log)
    if (!idle && this.late.n && this.flying.length && (this.waited = (this.waited || 0) + 1) < PATIENCE) { this.lateMiss++; return this.late; }
    let got = null;                                      // the newest finished: the older ones let go unread
    // (lateEvery N: tools only - every Nth frame acts as if nothing were back yet, as on the TV ~1 frame in 60: tools/probe/flash.js &late=N)
    const skip = this.lateEvery && this.polls % this.lateEvery === 0;
    while (!skip && this.flying.length) { const r = this.flying[0], st = gl.clientWaitSync(r.fence, 0, 0); if (st === gl.TIMEOUT_EXPIRED) break;
      gl.deleteSync(r.fence); r.fence = null; this.flying.shift(); if (st !== gl.WAIT_FAILED) got = r; }
    if (got) { this.waited = 0; this.fetched = (this.fetched || 0) + 1; if (!idle) this.stopped = (this.stopped || 0) + 1; gl.bindBuffer(gl.PIXEL_PACK_BUFFER, got.b); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.late.u8); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); this.late.n++; this.late.cam = got.cam; }
    else if (this.flying.length) this.lateMiss++;
    return this.late.n ? this.late : null;
  }
  /* ---- reading back (tools only: it makes the processor wait for the chip). The same shape as gbuffer.js's GBuffer: at
   * the art's size, each art pixel's first cell (phase: which of its GX x GY cells, [0, 0] the first). */
  read(phase = [0, 0]) {
    const gl = this.gl, W = this.W, H = this.H, kx = this.GX, ky = this.GY, WK = W * kx, HK = H * ky; this.g2d.flush();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbo);
    const Nb = new Uint8Array(WK * HK * 4), Cbb = new Uint8Array(WK * HK * 4), Fb = new Float32Array(WK * HK * 4);
    gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, WK, HK, gl.RGBA, gl.UNSIGNED_BYTE, Nb);
    gl.readBuffer(gl.COLOR_ATTACHMENT1); gl.readPixels(0, 0, WK, HK, gl.RGBA, gl.UNSIGNED_BYTE, Cbb);
    gl.readBuffer(gl.COLOR_ATTACHMENT2); gl.readPixels(0, 0, WK, HK, gl.RGBA, gl.FLOAT, Fb);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    const pick = (A, T) => { if (kx === 1 && ky === 1) return A; const o = new T(W * H * 4);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = ((y * ky + phase[1]) * WK + x * kx + phase[0]) * 4, d = (y * W + x) * 4; o[d] = A[s]; o[d + 1] = A[s + 1]; o[d + 2] = A[s + 2]; o[d + 3] = A[s + 3]; }
      return o; };
    const N = pick(Nb, Uint8Array), Cb = pick(Cbb, Uint8Array), F = pick(Fb, Float32Array);
    const Z = new Float32Array(W * H), S = new Uint8Array(W * H), FT = new Int16Array(W * H), SH = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) { Z[i] = F[i * 4]; S[i] = F[i * 4 + 1]; FT[i] = F[i * 4 + 2]; SH[i] = F[i * 4 + 3]; }
    return { W, H, GW: W, GH: H, CS: 1, Z, N, N32: new Uint32Array(N.buffer), S, C: new Uint32Array(Cb.buffer), SH, FT, chip: true };
  }
}
GBufGL.K = K; GBufGL.LateGB = LateGB;
PX.GBufGL = GBufGL;
})(typeof self !== "undefined" ? self : this);
