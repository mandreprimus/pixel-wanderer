/* The passes over the G-buffer, on the graphics chip: what was worked out pixel by pixel on the
 * processor from the processor's copy of the G-buffer (gbuffer.js) and handed to the picture as a full-screen canvas,
 * worked out here by shaders reading the chip's own G-buffer (gbgl.js) and drawn straight into the picture.
 *
 * The passes are drawn offscreen at the G-buffer's size - GS cells an art pixel across and down (gbgl.js) - a
 * fragment a cell, each reading its cell of the G-buffer, into a picture laid over the screen by the 2D stand-in in one
 * quad (premultiplied: a cell holding nothing leaves the screen as it is). Each pass is written in art pixels - a
 * neighbour a pixel off, a march a row at a time - and its fragment works it out on its own lattice of the G-buffer: the
 * cells at the same place within their art pixels (PH), so a pass reads what was drawn at the screen's own grid, as it
 * was drawn, and what it repaints lands where it was (lat: the G-buffer's reads, GF, put on the lattice; at the art's
 * size, the default, a cell an art pixel). Nothing is read back. What the processor still decides (how wet the ground is; the water's slope where it moves) comes as small
 * textures, uploaded over the box they touch.
 *   the ray   from each art pixel toward the sun through the depth: what stands in the way shades it (FS_RAY).
 *   shadows   the sun's ray, the clouds' shadows and the wet ground lit into whatever lies on the ground (or, for
 *             a cloud's shadow on the near layer, on it), from the G-buffer's own colour.
 *   mirrors   (once reflect.pass) in two: the sky as drawn (the sky stage's pictures, again, at the art's size); and each
 *             mirror cell's colour from what its reflected ray meets - a level one's followed up its own column through
 *             the depth, the sky where it points past everything - bent by the water's slope (worked out by the processor,
 *             only when the water moves enough to bend it), laid over by its gloss.
 * The ground's passes (gpass.ground) run right after the ground's part of the G-buffer.  */
(function (G) {
"use strict";
const PX = G.PX;
const { W, H, G0, PAR } = PX;
// what a cell's material is, the passes ask of its properties (materials.js's table, on its own unit: gbgl.js
// PX.materialTexture), never which material it is
const MATS = `uniform highp sampler2D MATT;   // the materials' properties by id (materials.js PX.materialTable, gbgl.js PX.materialTexture)
vec4 matRow(float id, int row) { return texelFetch(MATT, ivec2(int(id), row), 0); }
`;
const UNIT = { N: 10, C: 11, Z: 12, A: 13, GM: 14, ENV: 16, SKY: 17, BEND: 18, LUM: 19, CREST: 20, BAND: 21, LEAN: 22, MAT: 23, RAY: 26, ROOF: 28, SHADE: 29, THERE: 30, SHOWN: 31 };   // texture units of the passes (gl2d batches use 0-1, gbgl 0-15 and 24-25; the materials 27: gbgl.js PX.MAT_UNIT)
const HW = W >> 1;
/* The map of the crowns overhead (shadow.js roof draws it, FS_RAY asks it): its columns, each RU world px of the road, its rows from d0 to d1 m by the log, and the heights it is known at. */
PX.ROOF = { w: 256, h: 64, RU: 12, d0: 14, d1: 120, tall: [14, 21, 28, 35] };
// where the picture shows a cell's surface, from the cell: whole steps of the screen near by, its true place far off (landmesh.js glideAt)
const PRECISE = "precision highp float; precision highp int;\n", SHOWN = `float shownOff(vec4 z) { float t = trueOff(z), k = clamp((0.8 - z.x) / 0.35, 0.0, 1.0); return mix(floor(t * 2.0 + 0.5) * 0.5, t, k * k * (3.0 - 2.0 * k)); }\n`;
/* A pass's source put on the G-buffer's lattice (see the head): every read of the G-buffer by an art pixel q reads the cell q * GS + PH; the fragment's own art pixel c is gl_FragCoord / GS;
 * APOS(q) is where the lattice's cell of q lies, in art pixels (a continuous place: a ray's start, a cloud's shadow).
 * vertex: a vertex shader's (no fragment: its lattice the first cells). */
function lat(src, [GX, GY], vertex = false) {
  const head = `#define GF(T, Q, L) texelFetch(T, (Q) * GS + PH, L)\n#define APOS(q) ((vec2((q) * GS + PH) + 0.5) / vec2(GS))\nconst ivec2 GS = ivec2(${GX}, ${GY}); ivec2 PH = ivec2(0);\n${src.includes("trueOff(") || src.includes("shadeOf(") || src.includes("shownOff(") ? PRECISE + PX.TRUE.GLSL + SHOWN : ""}`;
  let t = src.replace(/^(#version 300 es\n)/, "$1" + head).replace(/texelFetch\((gN|gC|gZ|gA|gM|SHD|AIRT), /g, "GF($1, ").replace(/vec2\(c\) \+ 0\.5/g, "APOS(c)");
  if (!vertex) t = t.replace(/ivec2\(gl_FragCoord\.xy\)/g, "(ivec2(gl_FragCoord.xy) / GS)").replace(/void main\(\) \{/, "void main() { PH = ivec2(gl_FragCoord.xy) % GS;");
  return t;
}

// gen.js hash01, hash2 and bayer (the dither), bit for bit
const HASH = `
float hash01(int i, int seed) {
  uint x = uint(i) * 374761393u + uint(seed) * 668265263u;
  x = (x ^ (x >> 13u)) * 1274126177u;
  return float((x ^ (x >> 16u)) & 0xFFFFFFu) / 16777215.0;
}
float hash2(int ix, int iy, int seed) { return hash01(int(uint(ix) * 73856093u ^ uint(iy) * 19349663u), seed); }
float bayer(int y, int x) { int len = 3 + int(hash01(y, 7701) * 4.0), off = int(hash01(y, 7702) * 6.0); return hash2(int(floor(float(x + off) / float(len))), y, 7703); }
`;
// ---- the mirrors (reflect.js decides what the processor must). Shared: the gloss a cell mirrors with, hash01.
const MIRROR = `
uniform float WG;                                           // a full film of rain's gloss now (GLOSS.wet, by how wet)
uniform highp sampler2D gM;                                 // what each cell is made of (gbgl target 3, its a: the material's id)
float mirrorAt(ivec2 c) {                                   // the gloss a cell mirrors with (0: none): flat and glossy, or wet by its material
  if (c.x >= ${W}) return 0.0;
  vec4 n = texelFetch(gN, c, 0); float z = texelFetch(gZ, c, 0).x, m = floor(n.a * 255.0 + 0.5);
  int mi = int(floor(texelFetch(gM, c, 0).a * 255.0 + 0.5)); if (mi == 0 && (m == 1.0 || m == 2.0)) mi = m == 1.0 ? ${PX.matId("stone")} : ${PX.matId("brick")};   // (a picture drawn before every pixel had a material: its gloss 1 stone, 2 brick - materials.js's ids)
  float gg = max(m < 128.0 ? m : 0.0, mi > 0 ? WG * matRow(float(mi), 4).w : 0.0);   // (a wet slate roof a mirror, a wet brick barely)
  return z != 0.0 && floor(n.g * 255.0 + 0.5) < 60.0 && gg >= 30.0 ? gg : 0.0;
}
` + HASH;
// The dome : what a mirror's ray finds where the march finds nothing - every ray going back behind
// the camera (all of a wall's, a pane's, a metal facet's: they face us), any that leaves the screen - read from one small
// picture wrapped round the camera, made from the frame itself every frame (gpass.ground), so it follows the hour,
// the weather and a crossing by itself. 64 x 32: across, the half in front of the camera (16-47) is the screen's width
// (as the sky is painted: sky.js skyXY spreads the half-sky in front over it), the half behind it the front mirrored, a
// step darker and blurred (the camera never turns: nothing behind it need be simulated); down, the sky as drawn (rows
// 0-11, overhead to 8 degrees up), a band of the far and middle land along the horizon (12-19), the near land and the
// ground (20-31) - each band averaged per column within it, so a range or a town on the horizon still reads in a wet road
// as darker and lighter patches. Quantised to a few tones, painterly. (It was three hand-set bands per country,
// reflect.behind: the same sky, strip and grass whatever stood there.)
// the land's two bands, per column, in pieces the chip can do side by side (32 x 60: across, the front half's 32 columns;
// down, the far and middle land's 30 slices of rows and then the near land's): each its average colour and in alpha how
// many of its samples were that band's. The dome sums a column's slices (FS_ENV). (Made by each row of the dome over the
// whole height it costs 8.9 ms a frame, by one fragment a column over the whole height 5.5 ms - long loops in few
// fragments leave the chip idle)
const ENV_SL = 30, ENV_SH = Math.ceil(H / ENV_SL);
const FS_BAND = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gC, gZ;
uniform float NEARP;
out vec4 o;
void main() {
  int i = int(gl_FragCoord.x), fy = int(gl_FragCoord.y); bool far = fy < ${ENV_SL}; int sl = far ? fy : fy - ${ENV_SL};
  float xc = (float(i) + 0.5) / 32.0 * ${W}.0, hw = ${W}.0 / 64.0; int x0 = int(max(0.0, xc - hw)), x1 = int(min(${W - 1}.0, xc + hw));
  vec3 c = vec3(0.0); float n = 0.0, m = 0.0;
  for (int x = x0; x <= x1; x += 2) for (int y = sl * ${ENV_SH}; y < min(${H}, sl * ${ENV_SH} + ${ENV_SH}); y += 3) { m += 1.0; vec4 z = texelFetch(gZ, ivec2(x, y), 0);
    if (z.x <= 0.0 || (far ? z.x >= NEARP : z.x < NEARP)) continue; vec4 k = texelFetch(gC, ivec2(x, y), 0); if (k.a <= 0.0) continue; c += k.rgb; n += 1.0; }
  o = vec4(c / max(1.0, n), n / max(1.0, m));
}`;
const FS_ENV = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D SKY, BAND;
uniform float HOR;
out vec4 o;
vec3 skyAt(int x, int y) { vec4 k = texelFetch(SKY, ivec2(clamp(x, 0, ${W - 1}), clamp(y, 0, ${H - 1})), 0); return k.a > 0.0 ? k.rgb / k.a : vec3(0.0); }
void main() {
  int u = int(gl_FragCoord.x), v = 31 - int(gl_FragCoord.y);   // (v from the top: 0 overhead .. 31 the ground at our feet)
  bool back = u < 16 || u >= 48; int uf = u < 16 ? 32 - u : u >= 48 ? min(47, 96 - u) : u;
  float xc = (float(uf - 16) + 0.5) / 32.0 * ${W}.0, hw = ${W}.0 / 64.0 * (back ? 3.0 : 1.0);
  int x0 = int(max(0.0, xc - hw)), x1 = int(min(${W - 1}.0, xc + hw));
  vec3 c = vec3(0.0); float n = 0.0;
  if (v < 12) {                                               // the sky as drawn, at the height (the painted sky's rows: 55 degrees over them)
    float el = 90.0 - (float(v) + 0.5) / 12.0 * 82.0, y = HOR - min(el, 55.0) / 55.0 * (HOR - ${Math.round(H * 0.05)}.0);
    for (int x = x0; x <= x1; x += 2) { c += skyAt(x, int(y)); n += 1.0; }
  } else {                                                    // a band of the land: its column's slices summed (FS_BAND; behind, three columns)
    int i = uf - 16, b0 = v < 20 ? 0 : ${ENV_SL};
    for (int d = back ? -1 : 0; d <= (back ? 1 : 0); d++) { int ii = clamp(i + d, 0, 31);
      for (int sl = 0; sl < ${ENV_SL}; sl++) { vec4 k = texelFetch(BAND, ivec2(ii, b0 + sl), 0); c += k.rgb * k.a; n += k.a; } }
    if (n <= 0.0) { for (int x = x0; x <= x1; x += 2) { c += skyAt(x, int(HOR)); n += 1.0; } }   // (no land there: the sky at the horizon)
  }
  c /= max(1e-4, n); if (back) c *= 0.8;
  o = vec4(floor(c * 12.0 + 0.5) / 12.0, 1.0);
}`;
// the sky stage's pictures again, at the art's size (rows from the top, as the G-buffer's)
const VS_PIC = `#version 300 es
in vec2 p; uniform vec4 BOX; out vec2 t;
void main() { t = p; vec2 q = BOX.xy + p * BOX.zw; gl_Position = vec4(q.x / ${W}.0 * 2.0 - 1.0, q.y / ${H}.0 * 2.0 - 1.0, 0.0, 1.0); }`;
const FS_PIC = `#version 300 es
precision mediump float;
uniform sampler2D P; uniform float AL; in vec2 t; out vec4 o;
void main() { o = texture(P, t) * AL; }`;
// the lean: what grows on the ground bent by the wind (the project's lean field: how far, in 128ths, LEANF.r) shows its
// colour scaled by that lean's factor, in eight steps (LV: the light its new facing takes over the upright one). Each blade is as stiff
// as it is, in streaks along the wind, by the pixel of the ground it is (CAMB: the camera from a round number of blades, and those), each pixel by how much
// its own material bends (its row 5: reactions.js PX.bendOf - grass and reeds, not paving, earth, stone or a walker's cloth),
// and only what lies on the ground (its stage). Laid with gl2d's "scale": dst x (rgb + a) - (0,0,0,1) leaves it as it is.
const FS_LEAN = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gZ, gM, LEANF; uniform float GROUND, CAMB; uniform ivec2 BLADE; uniform float LV[8]; out vec4 o;
` + MATS + HASH + `
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); o = vec4(0.0, 0.0, 0.0, 1.0);
  float bend = texelFetch(LEANF, c, 0).r * 255.0 / 128.0; if (bend <= 0.0) return;
  vec4 z = texelFetch(gZ, c, 0); if (abs(z.y - GROUND) >= 0.5) return;
  float wx = (float(c.x) + 0.5 + trueOff(z) - ${W / 2}.0) / z.x + CAMB + ${W / 2}.0;
  int k = int(floor((bend - hash2(int(floor(wx / 3.0)) + BLADE.x, int(floor(wx * 0.37)) + BLADE.y + c.y * 7, 613) * 0.35) * 7.0 + 0.5)); if (k <= 0) return;
  int mi = int(floor(texelFetch(gM, c, 0).a * 255.0 + 0.5)); float b = matRow(float(mi), 5).y; if (b <= 0.0) return;
  float f = LV[min(k, 7)] * b;
  o = f >= 0.0 ? vec4(f, f, f, 1.0) : vec4(0.0, 0.0, 0.0, 1.0 + f);
}`;
// the ground's passes in one, at the art's size, a fragment a cell (rows from the top, as the G-buffer's): the moving shadows and over them the mirrors, one and then the other
// What truly stands across each art pixel, for the sun's ray, worked out once a frame: its own surface from its true place on, the one on its left as far as that
// reaches over it, the one on its right from where that begins - each its depth and foot (gZ x, z), packed two to a number, and the two places where one gives way to the next
const FS_THERE = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gZ; out uvec4 o;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec4 z = texelFetch(gZ, c, 0), l = c.x > 0 ? texelFetch(gZ, c - ivec2(1, 0), 0) : z, r = c.x < ${W - 1} ? texelFetch(gZ, c + ivec2(1, 0), 0) : z;
  float e = trueOff(z), el = c.x > 0 ? trueOff(l) : 0.0, er = c.x < ${W - 1} ? trueOff(r) : 0.0;
  float a = el > 0.0 ? l.x > z.x ? el : min(el, e) : 0.0, b = er < 0.0 ? r.x > z.x ? 1.0 + er : max(1.0 + er, 1.0 + e) : 2.0;
  o = uvec4(packHalf2x16(z.xz), packHalf2x16(l.xz), packHalf2x16(r.xz), packHalf2x16(vec2(a, b)));
}`;
// Which cells each of the screen's pixels takes a pass's picture from (r and g, from its own cell, 2 none), how they are shared (b), and whose surface the picture shows there (a):
// worked out once a frame for all that is laid (FS_OVER). A surface is shown shownOff from its cell; where it lies between the screen's pixels two cells share one, never past its edge
const FS_SHOWN = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D LZ; uniform vec4 GRID; out vec4 o;   // GRID: cells a screen pixel across and down, the screen's height, cells an art pixel across
void main() {
  vec2 a = vec2(gl_FragCoord.x * GRID.x, gl_FragCoord.y); ivec2 c0 = ivec2(floor(a)), c = c0;
  int n = textureSize(LZ, 0).x; ivec2 b = ivec2(clamp(c.x + (fract(a.x) < 0.5 ? -1 : 1), 0, n - 1), c.y);
  vec4 z = texelFetch(LZ, c, 0), zb = texelFetch(LZ, b, 0); float sc = shownOff(z) * GRID.w, sb = shownOff(zb) * GRID.w, fc = a.x - float(c.x) - sc, fb = a.x - float(b.x) - sb;
  if (fb >= 0.0 && fb < 1.0 && (zb.x > z.x || fc < 0.0 || fc >= 1.0)) { c = b; z = zb; sc = sb; }   // (the cell whose surface the picture shows here: its own, or the one beside it reaching over)
  float h = GRID.x * 0.5, u = a.x - sc;
  int i0 = clamp(int(floor(u - h + 0.01)), 0, n - 1), i1 = clamp(int(floor(u + h - 0.01)), 0, n - 1);
  if (i0 != c.x) { vec4 q = texelFetch(LZ, ivec2(i0, c.y), 0); if (abs(q.x - z.x) > 0.02 || (q.z >= 0.0) != (z.z >= 0.0)) i0 = c.x; }
  if (i1 != c.x) { vec4 q = texelFetch(LZ, ivec2(i1, c.y), 0); if (abs(q.x - z.x) > 0.02 || (q.z >= 0.0) != (z.z >= 0.0)) i1 = c.x; }
  o = vec4(ivec4(i0 - c0.x + 4, i1 - c0.x + 4, int(clamp((u + h - floor(u + h)) / (2.0 * h), 0.0, 1.0) * 255.0 + 0.5), c.x - c0.x + 4)) / 255.0;
}`;
// a pass's picture laid over the screen by that. MET: its own picture says how far off each cell is shown (a mirror: as far as what it mirrors)
const FS_OVER = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D LT, LO, LW; uniform vec4 GRID; uniform int MET; uniform float ROW0; out vec4 o;
void main() {
  float y = (GRID.z - gl_FragCoord.y) * GRID.y; if (y < ROW0) discard;
  int x = int(gl_FragCoord.x * GRID.x), row = int(y); ivec4 w = ivec4(texelFetch(LW, ivec2(int(gl_FragCoord.x), row), 0) * 255.0 + 0.5); ivec2 i = x + w.xy - 4; float k = float(w.z) / 255.0;
  if (MET == 1) { int c = x + w.w - 4, n = textureSize(LT, 0).x; float h = GRID.x * 0.5, u = gl_FragCoord.x * GRID.x - (texelFetch(LO, ivec2(c, row), 0).r - 0.5) * 2.5 * GRID.w;
    i = clamp(ivec2(floor(vec2(u - h + 0.01, u + h - 0.01))), 0, n - 1); k = clamp((u + h - floor(u + h)) / (2.0 * h), 0.0, 1.0);
    if (texelFetch(LT, ivec2(i.x, row), 0).a == 0.0) i.x = c; if (texelFetch(LT, ivec2(i.y, row), 0).a == 0.0) i.y = c; }
  o = texelFetch(LT, ivec2(i.x, row), 0); if (i.y != i.x) o = mix(o, texelFetch(LT, ivec2(i.y, row), 0), k);
}`;
// What stands in a light's way: the one rule, for the sun, the moons and every lamp. A ray on its way to its light is at cell k, d metres off, having come t metres; there stands
// zk (its depth and foot, gZ x and z). How much of the light is kept off there: a standing thing is as thick as it bulges toward us (its relief, gbgl.js) and a body's half
// metre more, about its own middle, so it throws a body's shadow and not a card's, and what light its stuff lets through goes on; land is solid behind its face, past what a ring
// of it is deep there (far off its distance is known only so closely). z, c0: what is lit (its cell of gZ, its depth as drawn); c1: how far off what bears the light is: neither
// is in its own light's way but well under its skin. wide: how much of the land a great source shines round, m
const STOPS = `
uniform highp sampler2D gN, gZ, gMat; uniform vec4 GP, CAM;
float matAt(ivec2 c) { return floor(texelFetch(gMat, c, 0).a * 255.0 + 0.5); }
` + MATS + `
float groundPar(float y) { return y <= GP.x ? GP.y : GP.y + (GP.z - GP.y) * (y - GP.x) / (GP.w - GP.x); }
bool onGround(float y, float z) { return y > GP.x && abs(z - groundPar(y)) <= 0.02; }   // (lying on the road's ground at its row; above its rows are the land's, where a house stands at that very pace)
float drawnZ(ivec2 q, float z) { return z * max(0.25, 1.0 - (floor(texelFetch(gN, q, 0).b * 255.0 + 0.5) - 128.0) * 0.5 / CAM.x); }   // (a surface's depth as drawn: marchLevel)
float stops(ivec2 k, vec2 zk, float d, float t, vec4 z, float c0, float c1, float wide) {
  if (zk.x < 0.12 || abs(CAM.y / zk.x - d) > 14.0 || onGround(float(k.y) + 0.5, zk.x)) return 0.0;   // (the ground at its own row: the ray is over it)
  if (zk.y >= 0.0) {
    float df = CAM.y / zk.x; if (abs(df - d) > 0.5 + 0.34 * df) return 0.0;          // (past the most any relief can bulge: nothing more is asked of it)
    vec4 nk = texelFetch(gN, k, 0); if (nk.a > 0.994) return 0.0;                 // (a flame, a lit pane: light, not a body)
    float up = (floor(nk.b * 255.0 + 0.5) - 128.0) * 0.5, dc = df / max(0.25, 1.0 - up / CAM.x), rel = max(0.0, up) * dc / CAM.x;   // (dc: as drawnZ has it)
    bool own = z.z >= 0.0 && abs(dc - c0) < 0.35 && abs(zk.y - z.z) < 1.5 || abs(dc - c1) < 0.35;   // (its own body: so that a face does not shade itself in stripes; a crown shades its trunk, eaves their wall)
    if (own ? z.x < 0.3 || t < 0.4 || d < dc - rel + 0.35 || d > dc + rel * 0.85 : abs(d - dc) > rel + 0.45) return 0.0;
    return 1.0 - 0.55 * matRow(matAt(k), 1).y; }                                  // (each layer of leaves takes its share of what the last let through)
  if (t <= 0.4) return 0.0;
  float b = d - CAM.y / zk.x; return b > 0.35 + 0.02 * t + 0.0012 * d * d + wide && b < 9.0 + 0.1 * d ? 1.0 : 0.0;
}
`;
const FS_RAY = `#version 300 es
precision highp float; precision highp int;
uniform highp usampler2D THERE; out vec4 o;
` + STOPS + `
// The ray of a light in the sky (the sun, the moon; again for a second moon): from the pixel's place in the world toward it (SUNR: a shadow's run sideways and toward the eye a metre of
// its caster's height - stage.js shadowDir; z how much of the light is its, 0 none), a pixel at a time and then in longer steps, asking at each what stops it (stops). What is off
// the picture is not known, and throws none. No list of what casts: what is drawn, casts.
uniform vec4 SUNR, SUNL;
// and the leaves overhead that are off the picture, from the map of the crowns (shadow.js roof): the ray asks it at each of its heights, and what holds the most of the sun counts. Through a roof
// the sun comes in flecks: each chink an image of its disc, half a metre to a metre across where the crowns part a little, drifting as the boughs stir (ROOFU: the road's place round its map's length twenty times, on or off, the boughs' swing, m)
uniform highp sampler2D ROOFT; uniform vec4 ROOFU; uniform vec3 LENS;
float die(vec2 i) { vec3 p = fract(i.xyx * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }   // (no sine: the Pi's chip makes a poor one of a large number)
float cell(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(die(i), die(i + vec2(1, 0)), f.x), mix(die(i + vec2(0, 1)), die(i + vec2(1, 1)), f.x), f.y); }
float roofAt(float X, float d0, float Y) {
  if (ROOFU.y <= 0.0 || Y > 13.0) return 0.0; float s = 0.0;
  for (int b = 0; b < 4; b++) { float t = ${PX.ROOF.tall[0]}.0 + float(b) * ${PX.ROOF.tall[1] - PX.ROOF.tall[0]}.0 - Y, d = max(4.0, d0 + SUNR.y * t), par = d <= LENS.y ? CAM.y / d : LENS.x * pow(d / LENS.y, -LENS.z), U = ROOFU.x + (X - SUNR.x * t) * CAM.x / d / par;
    s = max(s, textureLod(ROOFT, vec2(U / ${(PX.ROOF.w * PX.ROOF.RU).toFixed(1)}, log(d / ${PX.ROOF.d0.toFixed(1)}) / ${Math.log(PX.ROOF.d1 / PX.ROOF.d0).toFixed(5)}), 0.0)[b]); }
  vec2 P = vec2(ROOFU.x / 15.0 + X - SUNR.x * (20.0 - Y) + ROOFU.z, d0 + SUNR.y * (20.0 - Y) + ROOFU.z * 0.4); float n = cell(P * vec2(0.9, 0.62)) * 0.62 + cell(P * vec2(0.27, 0.19) + 7.3) * 0.38, far = clamp((d0 - 60.0) / 60.0, 0.0, 1.0);
  return s * (1.0 - mix(smoothstep(0.60, 0.70, n), 0.2, far)) * (1.0 - smoothstep(9.0, 13.0, Y));
}
float rayShade(ivec2 c, vec4 z) {
  if (SUNR.z <= 0.0 || z.x < 0.12) return 0.0;
  float F = CAM.x, d0 = CAM.y / z.x, u = d0 / F, lens = length(vec3(SUNR.x, 1.0, SUNR.y)); vec2 q = APOS(c); q.x += trueOff(z);   // (from where its surface truly is, not its cell: a shadow stays where it lies as the ground goes by)
  vec4 n0 = texelFetch(gN, c, 0); float face = 1.0; bool stands = z.z >= 0.0;
  if (stands) { vec2 nn = n0.xy * 2.0 - 1.0; float nz = sqrt(max(0.0, 1.0 - dot(nn, nn))); face = clamp(dot(vec3(nn, nz), SUNL.xyz) * 3.0 + 0.5, 0.0, 1.0); if (face <= 0.0) return 0.0; }   // (what is turned from the sun has none of it to lose)
  float c0 = stands ? CAM.y / drawnZ(c, z.x) : d0, X = (q.x - ${W / 2}.0) * d0 / F, Y = CAM.z - (q.y - CAM.w) * d0 / F, t = 0.0, px = 1.0, kept = roofAt(X, d0, Y); if (kept > 0.9) return kept * face;
  for (int i = 0; i < 24; i++) {
    t += px * u / lens; px = min(px * 1.35, max(6.0, (i < 14 ? 0.7 : 1.6) / u));   // (never a stride a chimney could stand between; far out, where a shadow is soft, a trunk)
    float d = d0 + SUNR.y * t; if (d < 4.0 || t > 16.0) break;
    vec2 s = vec2(${W / 2}.0 + (X - SUNR.x * t) * F / d, CAM.w + (CAM.z - Y - t) * F / d); if (s.x < 0.0 || s.x >= ${W}.0 || s.y < 0.0) break; if (s.y >= ${H}.0) continue;
    ivec2 k = ivec2(s); uvec4 K = texelFetch(THERE, k, 0); vec2 ab = unpackHalf2x16(K.w), zk; float f = s.x - float(k.x);   // (what truly stands there: FS_THERE)
    if (f < ab.x) { zk = unpackHalf2x16(K.y); k.x--; } else if (f >= ab.y) { zk = unpackHalf2x16(K.z); k.x++; } else zk = unpackHalf2x16(K.x);
    kept = 1.0 - (1.0 - kept) * (1.0 - stops(k, zk, d, t, z, c0, -1e9, 0.0)); if (kept > 0.9) break;
  }
  return kept * face;
}
// and one who casts a shadow and is not there (stage.js unseen): a walker with a hat and a staff, WHO: its place across (m), its distance (m), how dark, the run of its shadow toward the eye; its run sideways WHOX
uniform vec4 WHO; uniform float WHOX;
float unseen(ivec2 c, vec4 z) {
  if (WHO.z <= 0.0 || z.z >= 0.0 || z.x < 0.12) return 0.0; vec2 q = APOS(c); q.x += trueOff(z); float d = CAM.y / z.x, t = (WHO.y - d) / WHO.w; if (t < 0.0 || t > 2.1) return 0.0;
  float x = (q.x - ${W / 2}.0) * d / CAM.x - WHOX * t - WHO.x, y = CAM.z - (q.y - CAM.w) * d / CAM.x + t, a = abs(x);
  bool on = y < 0.75 ? a > 0.05 && a < 0.24 : y < 1.4 ? a < 0.30 : y < 1.62 ? a < 0.17 : y < 1.70 ? a < 0.33 : y < 1.92 && a < 0.15; return on || abs(x - 0.52) < 0.05 && y < 1.75 ? WHO.z : 0.0; }
void main() { ivec2 c = ivec2(gl_FragCoord.xy); vec4 z = texelFetch(gZ, c, 0); o = vec4(max(rayShade(c, z), unseen(c, z))); }`;
// ---- the ground's two passes: the shade (FS_SHADE), then the mirrors (FS_MIRROR), which read what they mirror's shade from the
// picture the first made. Each its own program: the chip's compiler takes a time that grows far faster than a program's length,
// and one that holds it for ten seconds is stopped by the browser as hung - with every picture on the screen. GROUND: what both ask.
const GROUND = `
uniform highp sampler2D gN, gC, gZ, CRT;
uniform highp sampler2D gMat;   // gMat: what each cell is made of (gbgl target 3's a)
float matAt(ivec2 c) { return floor(texelFetch(gMat, c, 0).a * 255.0 + 0.5); }
` + MATS + `
bool flows(float m) { return matRow(m, 6).x > 0.5; }   // (its surface moves: water, the sea, lava)
uniform vec4 GP, CAM;
uniform int LIGHT;   // (1: the shade is the share of each channel kept, multiplied; else the shaded colour, laid over)
float groundPar(float y) { return y <= GP.x ? GP.y : GP.y + (GP.z - GP.y) * (y - GP.x) / (GP.w - GP.x); }
bool onGround(float y, float z) { return y > GP.x && abs(z - groundPar(y)) <= 0.02; }   // (lying on the road's ground at its row; above its rows are the land's, where a house stands at that very pace)
// the sun past the land behind (stage.js crestTable, sunPast - the same rule, the same arithmetic): of the land layers
// farther than the pixel (PACE by stage, 0 for none), each one's crest (CRT: a row a stage, a screen column a texel, as
// it lay last frame, H for none; its foot 8 rows on - a floating island has sky under it) where the ray toward the sun
// crosses it - the pixel's place moved toward the sun's (SUNP.xy) by f = 1 - its pace / the pixel's - seen from the pixel
// in the sky's rows (SKYR a radian), against the disc (SUNP.z); what of the disc is left
uniform vec4 SUNP; uniform float PACE[8], SKYR, GSTAGE;   // GSTAGE: the ground's stage id
float seenRow(float r, float zl, float zp, float yp) { float yc = (CAM.w - r) * zl / CAM.x; return r - (atan(yc - yp, zl - zp) - atan(yc, zl)) * SKYR; }
float sunPast(vec2 q, float pm) {
  if (SUNP.w <= 0.0) return 1.0;
  float acc = 1.0, zp = CAM.y / pm, yp = -(q.y - CAM.w) * zp / CAM.x;
  for (int s = 0; s < 8; s++) { float pl = PACE[s]; if (pl <= 0.0 || pl >= pm - 0.005) continue;
    // (the crest read between its columns: a near pixel is a fifth of a far one, and read a whole column at a time each
    // one-row step of the ridge would lay a band five pixels wide with a ruler-straight edge on a tree at dawn)
    float f = 1.0 - pl / pm, xf = q.x + (SUNP.x - q.x) * f - 0.5; int xi = int(floor(xf)); if (xi < 0 || xi >= ${W}) continue;
    float cr = texelFetch(CRT, ivec2(xi, s), 0).r; if (cr >= ${H}.0) continue;
    float fr = texelFetch(CRT, ivec2(xi, s + 8), 0).r;
    if (xi + 1 < ${W}) { float c2 = texelFetch(CRT, ivec2(xi + 1, s), 0).r, f2 = texelFetch(CRT, ivec2(xi + 1, s + 8), 0).r, t = fract(xf);
      if (c2 < ${H}.0) cr = mix(cr, c2, t); if (fr < ${H}.0 && f2 < ${H}.0) fr = mix(fr, f2, t); }
    float zl = CAM.y / pl, r = SUNP.z, top = seenRow(cr, zl, zp, yp), ft = fr >= ${H}.0 ? 1e9 : seenRow(fr, zl, zp, yp);
    // (the air between the crest and here scatters sunlight into its shadow: a far hill's shade lies lighter the further it
    // reaches - Koschmieder, clear air's ~0.35 a km)
    float air = exp(-0.00035 * max(0.0, zl - zp));
    acc *= 1.0 - air * clamp((SUNP.y + r - top) / (2.0 * r), 0.0, 1.0) * clamp((ft - SUNP.y + r) / (2.0 * r), 0.0, 1.0); }
  return acc;
}
float drawnZ(ivec2 q, float z) { return z * max(0.25, 1.0 - (floor(texelFetch(gN, q, 0).b * 255.0 + 0.5) - 128.0) * 0.5 / CAM.x); }   // (a surface's depth as drawn: marchLevel)
uniform highp sampler2D RAYT;                             // how much of the sun what stands about keeps from each art pixel (FS_RAY)
`;
const LINEAR = `float s2l(float v) { return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4); }
vec3 s2l(vec3 c) { return vec3(s2l(c.r), s2l(c.g), s2l(c.b)); }
float l2s(float v) { return v <= 0.0031308 ? 12.92 * max(0.0, v) : 1.055 * pow(v, 1.0 / 2.4) - 0.055; }
vec3 l2s(vec3 v) { return vec3(l2s(v.r), l2s(v.g), l2s(v.b)); }
`;   // (between the shown colours and the light)
const FS_SHADE = `#version 300 es
precision highp float; precision highp int;
out vec4 o;
` + GROUND + `
uniform highp sampler2D A;
uniform int SHAD; uniform vec4 SB; uniform vec3 ADD, SKYU, SKYD, SKYX, SKYZ, SKYB, SUND, AIRL, NIGHT; uniform float NEAR, GK, SCOT, HZ[17];   // the light as the surfaces were lit by it (lighting.js lightParams): SKYU, SKYD: the sky's from above and the ground's from below; SKYX, SKYZ, SKYB: what of the sky's comes from the right, from behind us, and on all that stands upright; SUND: the sun's or
// the moon's on a surface facing it; NIGHT, SCOT: the eye's colour in the dark, and how much of it; AIRL: the air's own light through the whole of it, HZ: how much air there is before a surface, by its pace
` + LINEAR + `// the clouds' shadows: each pixel placed in the world by the camera (CAM, as the lamps' FS_PL), its ray
// toward the sun followed up to the cloud layer (CLA: its height, the shadow's run sideways and toward the eye a metre of
// height - life.js shadowDir - and the penumbra the sun's disc gives at that height), and the overhead clouds there
// (CLD: each a disc on the cloud layer, its middle across and in depth from the camera, its radius, its own seed for a
// ragged edge: engine.cloudDiscs). A cumulus a kilometre across shades the whole of the ground in view or none of it; its
// edge sweeps across the scene with the wind aloft, a penumbra some metres wide.
uniform vec4 CLA; uniform int NCL; uniform vec4 CLD[6]; uniform float CLOUDK;
float cloudAt(vec2 q, float par) {
  if (NCL == 0) return 0.0;
  float d = CAM.y / max(1e-4, par), X = (q.x - ${W / 2}.0) * d / CAM.x, Y = CAM.z - (q.y - CAM.w) * d / CAM.x, h = max(0.0, CLA.x - Y);
  vec2 P = vec2(X - h * CLA.y, d + h * CLA.z); float s = 0.0;
  for (int i = 0; i < 6; i++) { if (i >= NCL) break; vec4 k = CLD[i]; vec2 v = P - k.xy; float an = atan(v.y, v.x);
    float r = k.z + min(k.z, 1200.0) * (0.1 * sin(an * 3.0 + k.w) + 0.05 * sin(an * 7.0 + 2.3 * k.w));   // (its edge's bays no larger than a cloud's, however wide it is)
    s = max(s, clamp((r - length(v)) / CLA.w + 0.5, 0.0, 1.0)); }
  return s;
}
// the sky shut out where something stands on the ground (ambient occlusion from the depth, in place of a painted
// oval at each thing's foot): of a few places above and beside a ground pixel, the share
// held by something standing up (not lying on its own row) at about the pixel's own distance (from 2 m nearer to 0.6 m
// further: its foot is there), the nearer places counting more; at most AOK of the sky
uniform float AOK;
float ssao(ivec2 c, float zp) {
  float dp = CAM.y / zp, occ = 0.0, tot = 0.0;
  const ivec2 OFF[12] = ivec2[12](ivec2(0, -1), ivec2(0, -2), ivec2(0, -4), ivec2(0, -7), ivec2(-2, -1), ivec2(2, -1), ivec2(-3, -3), ivec2(3, -3), ivec2(-5, -2), ivec2(5, -2), ivec2(-2, -5), ivec2(2, -5));
  for (int k = 0; k < 12; k++) { ivec2 q = c + OFF[k]; float w = 1.0 / (1.0 + length(vec2(OFF[k])) / 3.0); tot += w;
    if (q.x < 0 || q.y < 0 || q.x >= ${W}) continue; vec4 zq = texelFetch(gZ, q, 0); if (zq.x <= 0.0 || onGround(float(q.y) + 0.5, zq.x)) continue;
    float dq = CAM.y / zq.x; if (dq > dp - 2.0 && dq < dp + 0.6) occ += w; }
  return clamp(occ / tot * 1.6, 0.0, 1.0) * AOK;
}
float hazeOf(float p) { float i = clamp((log2(max(p, 0.001)) + 5.1) * 2.75, 0.0, 15.99); int k = int(i); return mix(HZ[k], HZ[k + 1], i - float(k)); }
// The light on a surface is a sum: the sky's, as much of the sky as it sees, and the sun's or the moon's, as much of it as reaches it past the clouds, the land behind and all that stands
// about (the ray). The picture comes here with every surface lit as if all of it did: the sky's part is known (its own colour by the sky's light on its facing), the rest is the
// sun's, and it is summed again with each by what arrives. In linear light: the grade and the air before it taken off first, and put back.
vec4 shadowAt(ivec2 c) {
  vec4 col = texelFetch(gC, c, 0), z = texelFetch(gZ, c, 0), own = texelFetch(gMat, c, 0), n4 = texelFetch(gN, c, 0); float m = floor(own.a * 255.0 + 0.5), mat = floor(n4.a * 255.0 + 0.5);
  if (col.a <= 0.0 || flows(m) || mat == 255.0) return vec4(0.0);   // (its colour not known; what flows shows its mirror or its own light, laid after; what is its own light)
  bool lies = onGround(float(c.y) + 0.5, z.x);    // lying on the ground at its row
  int st = int(z.y + 0.5); bool land = !lies && st >= 0 && st < 8 && (PACE[st] > 0.0 || abs(z.y - NEAR) < 0.5);   // a land layer's own pixel (the near layer's always: the clouds')
  bool stands = !lies && !land && abs(z.y - GSTAGE) < 0.5 && z.z >= 0.0;
  if (!land && !lies && !stands || z.x <= 0.0) return vec4(0.0);
  // (what stands on the ground, its foot's row known, is under the clouds and behind the hills where its foot is: else a hill's shadow at a low sun takes the ground and leaves the sheep in it sunlit)
  float fy = z.z + 0.5, pm = stands ? groundPar(fy) : z.x; vec2 at = stands ? vec2(APOS(c).x, fy) : APOS(c);
  float cl = NCL > 0 && (!land || abs(z.y - NEAR) < 0.5) ? cloudAt(at, pm) * CLOUDK : 0.0, sun = (1.0 - cl) * sunPast(at, pm) * (1.0 - texelFetch(RAYT, c, 0).r);
  bool inB = lies && SHAD != 0 && float(c.x) >= SB.x && float(c.x) <= SB.z && float(c.y) >= SB.y && float(c.y) <= SB.w;
  float dk = inB ? texelFetch(A, c, 0).b : 0.0, sky = lies ? 1.0 - ssao(c, z.x) : 1.0, was = 1.0 - shadeOf(z);   // dk: the wet; was: how much of the sun its picture already has it lit by (its own shade)
  sun = min(1.0, sun / max(0.004, was));                          // (kept off by both, it is kept off once)
  if (sun >= 1.0 && sky >= 1.0 && dk <= 0.0) return vec4(0.0);
  float h = hazeOf(z.x); vec3 cv = floor(col.rgb * 255.0 + 0.5), air = AIRL * h, L = max(s2l(clamp((cv - ADD * 255.0) / (GK * 255.0), 0.0, 1.0)) - air, 0.0);
  vec2 nn = n4.xy * 2.0 - 1.0; vec3 H = max(vec3(0.0), mix(SKYD, SKYU, (1.0 - nn.y) * 0.5) + SKYB * (1.0 - nn.y * nn.y) + SKYX * nn.x + SKYZ * sqrt(max(0.0, 1.0 - dot(nn, nn)))), S = s2l(own.rgb) * H; S = mix(S, dot(S, vec3(0.05, 0.62, 0.33)) * NIGHT, SCOT) * (1.0 - h);
  vec3 least = H / max(vec3(1e-6), H + SUND * 1.6);               // (no surface has more of the sun than one turned full to it: what its drawing made darker or brighter than its own colour is not taken for sunlight)
  S = own.r + own.g + own.b <= 0.0 || mat >= 128.0 ? L * (H / max(vec3(1e-6), H + SUND)) : clamp(S, L * least, L);   // (a fill, its own colour not known; a pane, part its own light: by a surface facing out)
  vec3 nc = clamp(min(cv, floor((l2s((S * sky + (L - S) * sun) * (1.0 - dk) + air) * GK + ADD) * 255.0 + 0.5)), 0.0, 255.0);
  // (LIGHT: the share of each channel kept, laid on the picture by multiplying, so the picture's own pixels, at the screen's grid, stay as drawn; else the colour itself, laid over)
  return LIGHT == 1 ? vec4(cv.r > 0.5 ? nc.r / cv.r : 1.0, cv.g > 0.5 ? nc.g / cv.g : 1.0, cv.b > 0.5 ? nc.b / cv.b : 1.0, 1.0) : vec4(nc / 255.0, 1.0);
}
void main() { o = shadowAt(ivec2(gl_FragCoord.xy)); }`;
const FS_MIRROR = `#version 300 es
precision highp float; precision highp int;
` + LINEAR + `layout(location = 0) out vec4 o; layout(location = 1) out vec4 off;   // (premultiplied, laid over)
` + GROUND + MIRROR + `
uniform highp sampler2D SKY, BEND, SHD, LUM, AIRT; uniform float LAMPK, AIRON, SKYLIT;   // SHD: the sum of the sky and the sun, as FS_SHADE made it; LUM: the lamps' light where it fell a frame ago (FS_PL: the lamps are added last, and their light hardly stirs in a frame), LAMPK how much of it shows, 0 none
uniform int RAIN, BENT; uniform float BEAT, ROUGH, CALM, SALT, ICY, GROUND;
// the mirrors, step 2: what lands on a mirror cell, or the sky beyond; how much by its gloss (premultiplied; 0: none)
uniform highp sampler2D ENVM;                             // the dome (FS_ENV)
// what lies round the camera in a direction (across, up, away): the dome's texel there (FS_ENV's rows and columns)
vec3 dome(vec3 d) {
  d = normalize(d); float az = atan(d.x, d.z), el = asin(clamp(d.y, -1.0, 1.0)) * 57.29578;
  float u = clamp(32.0 + az / 3.14159265 * 32.0, 0.0, 63.0);
  float v = el >= 8.0 ? (90.0 - el) / 82.0 * 12.0 : el >= -2.0 ? 12.0 + (8.0 - el) / 10.0 * 8.0 : 20.0 + min(1.0, (-2.0 - el) / 30.0) * 11.99;
  return texelFetch(ENVM, ivec2(int(u), 31 - clamp(int(v), 0, 31)), 0).rgb;
}
const float WTILT = ${PX.WAVE_TILT};                                // (the steepest a wave field's facet tips: 2 degrees - at a grazing look that already sends the mirrored ray 30 rows up)
// One rule for every gloss. The view ray through row y falls atan((y - horizon) / F) below the horizon (the one camera,
// camera.js CAM; for a level surface the horizon of the land's plane, row GV), whatever the depth; with the pixel's own facing (the G-buffer's normal) that gives the angle of incidence, and how much is
// reflected is Fresnel's (Schlick: a few percent for water, ice, glass and a wet film looked at square on, nearly all at a
// grazing look; metal much more), times the material's smoothness (its gloss byte: what a rough surface blurs away).
// What is reflected is what the reflected ray meets: a level surface - water, ice, or a wet gloss lying on the ground -
// mirrors the world about its plane (marchLevel below); anything else faces out toward us more or less
// (a wall's bricks, a rock's face, a pane: their pixels' normals all have us in front of them), so its ray comes back out
// toward the eye and meets what is behind the camera - the dome, FS_ENV; brick never mirrors
// brick. Only a ray going on away from us is followed across the screen to the first surface at or before its depth. Only liquid water ripples (the wave field's bend, a
// ruffle tipping rows to the sky, the calm): ice, wet stone, glass and metal are still. (Rippled, wet bricks would each mirror a fleck
// of the ground's horizon and flicker with the lakes' ruffle.)
// A level mirror (water, ice, a wet film on the ground) shows what its reflected ray meets. The ray from
// the eye to the cell turned about the level plane through the cell keeps the cell's column (x / z is the same all along
// it), so it is followed up that column a row at a time: at each row its depth is known exactly, and the first surface it
// passes behind there - beyond the mirror itself, crossed between this row and the last or within a hand of it - is what
// the mirror shows; past every surface, the open sky where the ray points. The level is the land's: the ground's plane
// (its rows linear in pace, vanishing at row GV, the camera's grade - camera.js CAM), and a sheet of water's is its own (levelOf).
// (Not a scatter - every cell above a mirror thrown down to where the mirror shows it about its foot row: that throws a
// thing nearer than the water - on the beach before the sea - into the sea too, sand-coloured ladders.)
// a surface's depth as drawn - its picture's, its relief taken back out (gbgl.js puts each pixel's relief into its depth):
// what a mirror's ray is held to. Else a crown's dome bulging toward the eye lets the ray slip past half of it, and a tree's
// reflection in a pond breaks into blocks
float reachZ(float z) { return z * (1.0 + 64.0 / CAM.x); }   // (the most drawnZ can make of it, whatever its relief: asked first, the relief's own texel only where it could matter)
float planeGV() { return GP.x - GP.y * (GP.w - GP.x) / (GP.z - GP.y); }   // the row the ground's plane vanishes at
float LEVEL = 0.0;   // (the row the mirror's own level vanishes at)
/* The row a level sheet vanishes at, from the sheet itself: along one level the pace falls evenly, row by row, to nothing at its vanishing row - so two of its rows, some way apart, tell where that is,
 * whatever it is: a pond by the road, a mere on rising land, the sea, a lake far below. One that does not say (a single row of it, or all of it at one depth) lies as the land does. */
float levelOf(int x, int y, vec4 zc) {
  float mt = matAt(ivec2(x, y)); int a = y, b = y; vec4 za = zc, zb = zc;
  for (int k = 1; k <= 12; k++) { if (a == y - k + 1 && y - k >= 0) { vec4 q = texelFetch(gZ, ivec2(x, y - k), 0); if (q.y == zc.y && q.x > 0.0 && q.x <= za.x && matAt(ivec2(x, y - k)) == mt) { a = y - k; za = q; } }
    if (b == y + k - 1 && y + k < ${H}) { vec4 q = texelFetch(gZ, ivec2(x, y + k), 0); if (q.y == zc.y && q.x >= zb.x && matAt(ivec2(x, y + k)) == mt) { b = y + k; zb = q; } } }
  float rise = (zb.x - za.x) / max(1.0, float(b - a)); if (b - a < 2 || rise < 1e-5) return planeGV();
  return min(float(y) - 0.5, float(y) + 0.5 - zc.x / rise);
}
// the sky where a reflected ray of rise ry points: on the screen, as drawn; above it, the dome
vec3 skyAlong(int x, float ry) {
  float GV = LEVEL, F = CAM.x, sy = floor(GV - ry * F);
  if (sy < 0.0) return dome(vec3((float(x) + 0.5 - ${W / 2}.0) / F, ry, 1.0));
  vec4 sk = texelFetch(SKY, ivec2(x, int(sy)), 0);
  return sk.a > 0.0 ? sk.rgb / sk.a : dome(vec3((float(x) + 0.5 - ${W / 2}.0) / F, ry, 1.0));
}
// returns the colour (a: 1 found) and in h the height of what it found above the plane, in rows (the sky: 0); in skyc the
// sky the ray points at (what shows between the strokes when open water breaks what it mirrors)
float metOff = 0.0;    // (how far from its cell the picture shows what is mirrored - the sky, nought: it is laid as far off, and goes with it)
float gotMat = 0.0;   // (what the last march met: its material byte - a lamp's 254, its own light 255)
int gotRow = -1; float gotDR = 0.0;   // (and the row it met it on, and the water's distance over the thing's there)
// how far off a surface is, m: by its pace; the far range's by the lens, which draws a range kilometres off at the pace the art
// scrolls it (camera.js CAM.lens) - by its pace alone the hills stand in the middle of any wide water before them
uniform vec4 FARL;   // (the near layer's pace and distance, the lens's exponent, the far range's stage)
float awayOf(vec4 z, float pace) { return abs(z.y - FARL.w) < 0.5 && pace < FARL.x ? FARL.y * pow(FARL.x / max(1e-4, pace), 1.0 / FARL.z) : CAM.y / max(1e-4, pace); }
vec4 marchLevel(int x, int y, float zc, float tilt, out float h, out vec3 skyc) {
  gotMat = 0.0; gotRow = -1;
  float GV = LEVEL, F = CAM.x, Hc = (GP.w - GV) * CAM.y / (F * GP.z), yc = float(y) + 0.5;
  float d = CAM.y / max(1e-4, zc), Ph = Hc - (yc - GV) * d / F;      // the cell's distance and its height above the plane
  float ry = (Hc - Ph) / d + tilt, zp = d;                           // the reflected ray's rise a metre outward (tilt: a ripple's)
  h = 0.0; skyc = skyAlong(x, ry);
  for (int yr = y - 1; yr >= 0; yr--) {
    float den = float(yr) + 0.5 - GV + ry * F; if (den <= 0.0) break;   // (beyond this row the ray has gone to the sky)
    float zr = F * (Hc - Ph + ry * d) / den;                        // its depth where it crosses this row
    // (one texel a row for most: a thing the ray is still short of, at its nearest, is not met - its relief, facing and
    // material are asked only where the ray has reached it)
    vec4 zq = texelFetch(gZ, ivec2(x, yr), 0); if (zq.x <= 0.0 || zr * reachZ(zq.x) < CAM.y) { zp = zr; continue; }
    float dq = awayOf(zq, drawnZ(ivec2(x, yr), zq.x));
    if (dq <= d + 0.5) continue;                       // (something nearer than the water hides what is there: the ray's place is kept, so the land it goes behind meanwhile is met where it shows again)
    if (zr >= dq && (zp < dq || zr - dq < max(1.5, 0.06 * dq))) {
      float mq = matAt(ivec2(x, yr));
      if (matRow(mq, 0).x >= 0.5 && floor(texelFetch(gN, ivec2(x, yr), 0).g * 255.0 + 0.5) < 60.0) { zp = zr; continue; }   // (another smooth sheet lying level - water, ice: the rising ray passes over it - a mere on its card is not a wall)
      vec4 cc = texelFetch(gC, ivec2(x, yr), 0); if (cc.a <= 0.0) { zp = zr; continue; }   // (its colour not known: seen past)
      h = ry * (zr - d) * F / zr; gotMat = mq; gotRow = yr; metOff = shownOff(zq); gotDR = d / dq; return vec4(cc.rgb, 1.0); }
    zp = zr;
  }
  return vec4(skyc, 1.0);
}
// The sun's or moon's light mirrored by every gloss - the light itself, not an effect laid on it. The light is a small
// disc (as the sky paints it: its radius SUNR, rise per row 1/F) far brighter than the sky round it, so what a gloss
// mirrors of it outshines what it mirrors of the sky. Each cell's surface faces as the world makes it (nU: for water,
// tipped by the wave field the cell can see); within the cell, ripples too small to see tip its facets about that
// facing by a slope distribution, exp(-tan^2 / sigma^2) (Cox and Munk 1954 for water, sigma^2 = 0.003 + 0.00512 U with
// the wind; Beckmann's for the rest, sigma^2 by how rough). The cell shows the light its facets send to the eye on
// average - the microfacet law: Fresnel at the half-vector x the share of facets facing it / (4 cos^4 x cos of the look),
// for a disc of the light's size - never a dice throw for which facet flashes. Nothing here draws a glitter, a path or
// bars: a still pond mirrors the disc; waves the field can see break it into what their crests and troughs tip toward
// it - bars along long low swells, sparks where rings cross; ripples it cannot see smear it into a path as long as the
// wind roughens them. SUNV: toward the light, across, up, away (as the sky is painted: reflect.js glitter); SUNC its
// colour, 0 for none; SIG2 the water's unseen ripples now. nU the surface's facing and v the look (eye to point), both
// across, up, away; f0: the gloss's Fresnel at a square-on look (water 0.02, glass 0.04, metal 0.6), less as it is rough.
// SUNV2, SUNC2: a second moon's, by night (the rose moon's own small one beside the moon's).
uniform vec3 SUNV, SUNC, SUNV2, SUNC2; uniform float SIG2; uniform vec2 DISC_RADII;
float smithG1(float c, float s2) {                          // (Beckmann's, in Walter et al. 2007's rational fit)
  float t = sqrt(max(0.0, 1.0 - c * c)) / max(c, 1e-4), a = 1.0 / (sqrt(s2) * max(t, 1e-4));
  return a >= 1.6 ? 1.0 : (3.535 * a + 2.181 * a * a) / (1.0 + 2.276 * a + 2.577 * a * a);
}
// How many glints a cell holds now. The light comes back off the water from the small ripples riding on the waves (WAVEL:
// their size, growing with the wind): each is a facet, and it faces within the disc's cone for a moment - a ripple's
// period. Where a cell holds many such facets it shows their mean (a calm pond's whole disc, a far smooth path);
// where it holds only a few, some cells hold one and shine and their neighbours none - sparkle, which is how the sun on
// a breezy sea looks in photographs. The count is drawn from Poisson's law with the mean the physics gives, afresh each
// wave period, out of step cell to cell (the one throw of chance: which facets happen to face the sun).
uniform float WAVEL;
float glintShare(ivec2 c, float N, float salt) {
  if (N >= 30.0 || WAVEL <= 0.0) return 1.0;                  // (many facets: the mean)
  float T = sqrt(6.2832 * WAVEL / 9.81), ph = hash01(c.x * 131 + c.y * 7, 941), slot = floor(BEAT / 1.6 / T + ph);
  float u = hash2(c.x, c.y + int(mod(slot, 4093.0)) * 271, int(salt)), p = exp(-N), cum = p, k = 0.0;
  for (int i = 0; i < 40; i++) { if (u <= cum) break; k += 1.0; p *= N / k; cum += p; }
  return k / max(N, 1e-4);
}
vec3 lightMirrored(vec3 nU, vec3 v, float s2, float f0, vec3 LV, vec3 LC, ivec2 c, float A, float salt, float R) {
  if (LC.r + LC.g + LC.b <= 0.0) return vec3(0.0);
  vec3 h = normalize(LV - v); float ch = dot(h, nU), cv = dot(nU, -v); if (ch <= 0.05 || cv <= 0.0) return vec3(0.0);
  // Match the uniform disc's second moments on the half-vector plane.
  // In-plane deflection halves. The transverse axis stretches by 1/(V.H).
  // Beckmann's width parameter is twice the per-axis variance.
  float vh = max(dot(h, -v), R);
  float narrow = s2 + R*R/8.0, wide = s2 + R*R/(8.0*vh*vh);
  vec3 axis = cross(h,v);
  float lateral = dot(nU,axis);
  float transverse = lateral*lateral/max(dot(axis,axis),1e-7);
  float along = max(0.0,1.0-ch*ch-transverse);
  float D = exp(-(along/narrow+transverse/wide)/(ch*ch)) /
            (3.14159 * sqrt(narrow*wide) * ch*ch*ch*ch);
  float Fh = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(h, -v), 0.0, 1.0), 5.0), cl = dot(nU, LV); if (cl <= 0.0) return vec3(0.0);
  // the ripples hide one another at a grazing look and from a low light (Smith's shadowing and masking for this slope
  // distribution): without it far water at a grazing look mirrored the sun as a white slab
  float G = smithG1(cv, s2) * smithG1(cl, s2);
  // the light's radiance against the scene's diffuse white: its irradiance on a surface facing it (LC, the light's own
  // colour and strength) over the disc - against E / pi for white paper
  float I = Fh * D * G * 3.14159 / (4.0 * cv);
  // the facets the cell holds that face within the disc's cone: its area in waves x the share of slopes there
  if (A > 0.0 && WAVEL > 0.0) {
    // dOmega_light = 4 (V.H) dOmega_half. At grazing incidence the
    // disc covers more normals. D cos(theta_h) is their density.
    float share = D * ch * 3.14159 * R * R / (4.0 * max(dot(h, -v), R));
    float N = A / (WAVEL * WAVEL) * min(1.0, share);
    I *= glintShare(c, N, salt); }
  // (the eye takes brightness by ratios: the sun mirrored runs from hundreds of times paper white at its heart to a trace at
  // its edge, so it is shown by the logarithm, white at 200 times - a straight limit made a white slab with hard sides)
  return log(vec3(1.0) + LC * I) / log(201.0);
}
vec3 glint(ivec2 c, vec3 nU, vec3 v, float s2, float f0, float A) {   // A: the cell's area of water, m^2 (0: not wave facets - a pane, a metal edge)
  return lightMirrored(nU, v, s2, f0, SUNV, SUNC, c, A, 943.0, DISC_RADII.x) + lightMirrored(nU, v, s2, f0, SUNV2, SUNC2, c, A, 947.0, DISC_RADII.y);
}
// A light's radius describes its pool on land. Only the emitting surface
// in this frame's G-buffer has radiance for the mirror to integrate.
uniform float LAMPON; uniform float STREAKS;
// How wide a sheet of ice in the open spreads what it mirrors: bare, as smooth as ice is; under rime and blown snow, as rough
// as they are. They lie in patches some metres broad, kept by the place (ICEC: how much of it they cover, LS.iceUnder; CAMM:
// the camera along the road, m), so a pond flashes where it is bare and glows where it is not.
uniform float ICEC, CAMM;
float iceSpread(ivec2 c, float par, float bare) {
  float d = CAM.y / max(1e-4, par); vec2 q = vec2(((float(c.x) + 0.5 + trueOff(texelFetch(gZ, c, 0)) - ${W / 2}.0) * d / CAM.x + CAMM) / 3.0, d / 5.0), i = floor(q), f = q - i; f = f * f * (3.0 - 2.0 * f);
  float n = mix(mix(hash2(int(i.x), int(i.y), 953), hash2(int(i.x) + 1, int(i.y), 953), f.x), mix(hash2(int(i.x), int(i.y) + 1, 953), hash2(int(i.x) + 1, int(i.y) + 1, 953), f.x), f.y);
  return mix(bare, matRow(${PX.matId("snow")}.0, 5).w, smoothstep(-0.12, 0.12, ICEC * 1.24 - 0.12 - n));
}
// What is mirrored is seen through the air that lies before it: the mist, rain or fog the picture has over it where it stands (AIRT: FS_AIR's a frame ago, as LUM is; AIRON 0: none), less the stretch
// from the eye to the mirror, which is laid over the mirror with all the rest.
vec3 airBefore(vec3 col, ivec2 q, ivec2 c) {
  if (AIRON < 0.5) return col;
  vec4 a = texelFetch(AIRT, q, 0); if (a.a <= 0.0) return col;
  float f = clamp(1.0 - (1.0 - a.a) / max(0.02, 1.0 - texelFetch(AIRT, c, 0).a), 0.0, 1.0); return mix(col, a.rgb / a.a, f);
}
vec4 mirrorCol(ivec2 c) {
  // (each cell its own, every frame: worked out two columns at a time, a pair sharing one march, what a mirror shows
  // steps in twos and jumps as a thing in front of it moves across a pair)
  int xe = c.x, y = c.y; ivec2 ce = ivec2(xe, y);
  float g = mirrorAt(ce); if (g <= 0.0) return vec4(0.0);
  // (rain does not punch holes in the mirror: in photographs of rain on still water the mirror holds - dark under trees,
  // pale where it holds the sky - and the drops show as rings, small flattened ellipses catching the sky, crowded and
  // small far off, larger near: the wave field's rings, each where a drop lands (fx.js, engine.dropLands). Not a
  // share of its cells sent to the water's own dark: that is salt and pepper.)
  vec4 zc = texelFetch(gZ, ce, 0), nn = texelFetch(gN, c, 0);
  float nx0 = floor(nn.r * 255.0 + 0.5) / 127.5 - 1.0, ny0 = floor(nn.g * 255.0 + 0.5) / 127.5 - 1.0;
  vec3 n = normalize(vec3(nx0, ny0, sqrt(max(0.0, 1.0 - nx0 * nx0 - ny0 * ny0))));   // (z from x, y: z's byte is the relief, normals.js)
  // (what it is made of, by its properties: whether it flows - its face the wave field's -, whether water lies on it, how
  // much a smooth face gives back head on (F0: ior, metallic) and how wide its highlight spreads; a frozen ground (ICY) is
  // the ice material's)
  float mt = matAt(c); float lie = matRow(mt, 6).z; bool icy = ICY > 0.5 && abs(zc.y - GROUND) < 0.5, water = !icy && flows(mt), ice = icy || (lie > 1.5 && !flows(mt)), sheet = lie > 0.5;
  vec4 m5 = icy ? matRow(${PX.matId("ice")}.0, 5) : matRow(mt, 5);
  bool lying = abs(zc.y - GROUND) < 0.5 && abs(zc.x - groundPar(float(y) + 0.5)) <= 0.02, lvl = sheet || ice || lying;
  LEVEL = lvl ? levelOf(xe, y, zc) : planeGV();
  // the look, eye to the point (x right, y down the screen, z toward the eye): the one camera (camera.js CAM); a level
  // surface's by the land's plane (its horizon row GV)
  vec3 dv = normalize(vec3((float(c.x) + 0.5 - ${W / 2}.0) / CAM.x, (float(y) + 0.5 - (lvl ? LEVEL : CAM.w)) / CAM.x, -1.0));
  if (lvl) n = vec3(0.0, -1.0, 0.0);
  // The same resolved facet drives Fresnel, glitter and the central ray.
  ivec2 bv = water && BENT == 1 ?
    ivec2(floor(texelFetch(BEND, ce, 0).rg * 255.0 + 0.5)) : ivec2(31);
  float wsx = float((bv.x & 63)-31)/31.0, wsz = float((bv.y & 63)-31)/31.0;
  float wake = float((bv.x >> 6) | ((bv.y >> 6) << 2))/15.0;
  float variance = SIG2 + 0.012 * wake;
  if (water) n = normalize(vec3(-wsx * WTILT, -1.0, -wsz * WTILT));                         // (a level surface faces straight up: a facing drawn tipped toward us - a ford, lily pads - is its paint's, not its plane's)
  float cosT = clamp(dot(n, -dv), 0.0, 1.0);
  float F0 = m5.z, F = F0 + (1.0 - F0) * pow(1.0 - cosT, 5.0);
  // (how smooth: a level sheet of water or ice is a whole mirror - its gloss byte is for what lies on it; ruffled water
  // breaks up what it mirrors - the tilts below - and loses a little of it to its own churn)
  float k = min(0.96, F * (lvl && (water || ice) ? 1.0 : g / 127.0) * (water ? 0.85 + 0.15 * CALM : 1.0));
  if (k < 0.04) return vec4(0.0);
  // the sun's or moon's highlight, where its light reaches (as much of it as the shade leaves): light added to what the mirror
  // shows. (Taking the mirror's place, at dusk in fog - the light's colour nearly black - each glint along the
  // glitter's path would be a dark hole in the mirror, moving with the glitter's beat.)
  vec3 glc = vec3(0.0);
  float sunned = (1.0 - shadeOf(zc)) * (1.0 - texelFetch(RAYT, ce, 0).r) * (zc.x > 0.0 ? sunPast(APOS(ce), zc.x) : 1.0);   // (what of the light reaches it: the shade laid on it, what stands about, the land behind)
  if (sunned > 0.004) {
    vec3 nU = vec3(n.x, -n.y, -n.z), vU = vec3(dv.x, -dv.y, -dv.z);
    // (the cell's patch of water: its width and depth on the water at its distance - foreshortened by the look)
    float dm = CAM.y / max(1e-4, zc.x), Ac = water ? (dm / CAM.x) * (dm / CAM.x) / max(cosT, 0.02) : 0.0;
    glc = glint(c, nU, vU, water && !ice ? variance : ice && lvl ? iceSpread(c, zc.x, m5.w) : m5.w, F0 * (water || ice ? 1.0 : min(1.0, g / 64.0)), Ac) * sunned; }
  vec3 col;
  if (!lvl) {                            // a facet on something standing: follow the reflected ray
    vec3 r = normalize(reflect(dv, n)); float L = max(abs(r.x), abs(r.y));
    vec3 rU = vec3(r.x, -r.y, -r.z);                         // (across, up, away)
    if (r.z > 0.0) col = dome(rU);                           // back out toward the eye (a wall's facets face us: nearly all): what is behind us
    else if (L < 0.25) return glc.r + glc.g + glc.b > 0.0 ? vec4(glc, 0.0) : vec4(0.0);   // (straight into what stands behind it, at its own place: itself)
    else {
      vec2 st = r.xy / L, p = vec2(float(c.x) + 0.5, float(y) + 0.5); bool got = false; float zme = drawnZ(ce, zc.x) - 0.004;
      for (int k2 = 1; k2 <= 48; k2++) { p += st; ivec2 q = ivec2(floor(p)); if (q.x < 0 || q.y < 0 || q.x >= ${W} || q.y >= ${H}) break;
        vec4 zk = texelFetch(gZ, q, 0);
        if (zk.x == 0.0) { vec4 sk = texelFetch(SKY, q, 0); if (sk.a > 0.0) { col = sk.rgb / sk.a; got = true; } break; }   // the open sky
        if (reachZ(zk.x) >= zme && drawnZ(q, zk.x) >= zme) { vec4 cc = texelFetch(gC, q, 0); if (cc.a > 0.0) { col = airBefore(cc.rgb, q, c); got = true; metOff = shownOff(zk); } break; } }   // a surface at or before it
      if (!got) col = dome(rU);                              // (off the screen or past everything: the dome)
    }
  } else {                                                   // a level surface: the world mirrored about its plane
    int bx = water && !ice ? int(round(-2.0 * wsx)) : 0;   // (transverse bend)
    int xd = xe + bx >= 0 && xe + bx < ${W} ? xe + bx : xe;
    // the mirrored ray tipped by the facet the wave field gives (above): a facet turned toward the eye sends the ray up
    // to the sky higher up, one turned away down toward the bank - by twice its tilt. The wind keeps the field astir
    // (water.js wind), so a breeze breaks the mirror where its wavelets run, and a calm one holds it whole.
    // (Each row tipped by a hash on a beat, and a ruffle now and then, and open water broken into strokes by a hash of
    // the cell: three stand-ins for waves the field now carries.)
    float tilt = water && !ice ? 2.0 * n.z : 0.0;
    float hr; vec3 skyc; vec4 mm = marchLevel(xd, y, zc.x, tilt, hr, skyc);
    if (mm.a <= 0.0) return glc.r + glc.g + glc.b > 0.0 ? vec4(glc, 0.0) : vec4(0.0);
    if (gotRow >= 0) { vec4 sh = texelFetch(SHD, ivec2(xd, gotRow), 0); if (sh.a > 0.0) mm.rgb = LIGHT == 1 ? mm.rgb * sh.rgb : sh.rgb;
      if (LAMPK > 0.0 && gotMat < 128.0) mm.rgb = l2s(s2l(mm.rgb) + s2l(texelFetch(gM, ivec2(xd, gotRow), 0).rgb) * texelFetch(LUM, ivec2(xd, gotRow), 0).rgb * LAMPK);
      mm.rgb = airBefore(mm.rgb, ivec2(xd, gotRow), ce); }   // (what it mirrors stands in its own light: the sky's and the sun's, and the lamps')
    col = mix(mm.rgb, skyc, 0.24 * wake);
    // Three-point Gaussian quadrature on each slope axis. A transverse
    // normal tilt moves the reflected ray by 2 cos(view) times the tilt.
    // Reuse the march for every node landing in the central pixel.
    if (water && !ice && LAMPON > 0.2 && STREAKS > 0.5 && gotRow >= 0) {
      float span = CAM.x * (1.0 - gotDR) * sqrt(6.0 * variance);
      ivec2 reach = ivec2(round(vec2(cosT,1.0) * span));
      for (int tap=0; tap<9; tap++) {
        ivec2 node = ivec2(tap%3-1,tap/3-1);
        float weight = LAMPON*k*(node.x==0 ? 4.0 : 1.0)*(node.y==0 ? 4.0 : 1.0)/36.0;
        ivec2 q = ivec2(xd,gotRow)+node*reach;
        if (q.x==xd && q.y==gotRow) {
          if (gotMat >= 254.0) glc += mm.rgb * weight;
          continue;
        }
        if (q.x<0 || q.x>=${W} || q.y<0 || q.y>=y) continue;
        if (floor(texelFetch(gN, q, 0).a * 255.0 + 0.5) < 254.0) continue;
        // The footprint is on the surface hit by the ray. Reject foreground
        // lamps and other layers projected into the same column.
        float ratio = drawnZ(q, texelFetch(gZ, q, 0).x) / zc.x;
        if (ratio <= 0.0 || ratio >= 1.0 || abs(ratio - gotDR) > 0.02) continue;
        vec4 cc = texelFetch(gC, q, 0); if (cc.a > 0.0) glc += cc.rgb * weight; } }
  }
  // what the mirror shows is darker than the thing itself and takes the colour of what mirrors it (the water's own, wet
  // stone's): seen in it, not pasted over it (mirrored whole, the pale sky washed every pond to a flat pale pill)
  vec3 own = texelFetch(gC, c, 0).rgb; float hi = max(max(own.r, own.g), max(own.b, 0.06));
  // (lightly: in photographs a calm lake mirrors the far hills at nearly their own colour and brightness, a little darker -
  // references/photos/lake-reflection--*; Fresnel already takes its share. 35% toward the water's colour and 0.92 on top
  // would leave a mere at the horizon half as bright as the sky over it)
  col = col * mix(vec3(1.0), own / hi, 0.15) * 0.97;
  // Light adds as light, not as the screen's numbers: over dark water or a soaked road a seventh of the sky's light is a third of its brightness to the eye, over snow next to nothing. So the
  // share is worked out in light, and laid as the share of the screen's numbers that shows the same.
  // The sky is drawn no brighter than a picture can hold, and under a deck of cloud far darker than the light it gives (SKYLIT: how bright a white sheet lies under it, which is the sky's own mean brightness); the land
  // is drawn as lit by the true one. So a level mirror's share is of the true sky, and shows at most the sky as drawn: a puddle on a grey day is paler than the grass, as it is.
  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722); if (lvl && gotRow < 0) k = min(0.96, k * max(1.0, SKYLIT / max(1e-4, dot(s2l(min(col, vec3(1.0))), LUMA))));
  vec4 at = texelFetch(SHD, c, 0); vec3 body = LIGHT == 1 && at.a > 0.0 ? own * at.rgb : own;
  float la = dot(s2l(min(body, vec3(1.0))), LUMA), lb = dot(s2l(min(col, vec3(1.0))), LUMA), sa = l2s(vec3(la)).x, sb = l2s(vec3(lb)).x;
  if (abs(sb - sa) > 0.02) k = clamp((l2s(vec3(mix(la, lb, k))).x - sa) / (sb - sa), 0.0, 0.96);
  k = floor(k * 255.0 + 0.5) / 255.0; vec3 o = floor(col * 255.0 + 0.5) / 255.0 * k;
  // Add reflected radiance without erasing the transmitted body colour
  // wherever even a vanishingly faint tail of the distribution is positive.
  // (the gleam is shown by the eye's ratios - lightMirrored - so it takes a share of what is left up to white: over a pale
  // sheet it brightens and still has a middle and an edge, where added whole it was one flat white block)
  vec3 lies = min(vec3(1.0), own * (1.0 - k) + o);
  return vec4(min(vec3(1.0), o + min(glc, vec3(1.0)) * 0.9 * (1.0 - lies)), k);
}
void main() { o = mirrorCol(ivec2(gl_FragCoord.xy)); off = vec4(metOff * 0.4 + 0.5); }`;

// ---- the lamps: each a point in the world, lit per pixel. FS_PL draws one quad a light over the
// pixels it can reach, adding into a float picture (ACC) the light that arrives at each: the pixel and the light placed by
// the one camera (PX.CAM: the G-buffer's depth is the pace, its distance D0 / pace - each pixel's own, its relief in it: gbgl.js), the light thinning as the square of the distance (I / (r^2 + r0^2), r0 the source's
// own size), turned by the facing (N.L, wrapped a little past the terminator for what comes back off the ground and walls near
// it), and its shadow found by marching the depth from the pixel toward the light (Bend Studio's screen-space shadows):
// a surface nearer than the ray by more than a hand and less than THICK metres blocks it. A dome of leaves stands nearer
// than the chord between two of its points, so a lantern hung in a crown lights the leaves round it and not through it;
// a flat wall lies along its own chord, so a window lights its own wall. The light's holder (own) does not block it.
// Every light has a direction (a lit window throws its light out into the street, not across the wall
// beside it). What gives it one is what it is set in: a window or a door is an opening in a wall with the lit room behind
// it - light leaves only through the opening, as from a diffuse aperture, by the cosine of its angle from the wall's
// facing (Lambert), none along the wall itself and none behind it; a flame or a lamp standing free in the air has
// nothing round it and shines every way. A light found in a picture brings this from it (d: emit.js); what hangs or is
// carried in the open is set in nothing. It is never asked of the screen, whose pixels round a light change as it goes by:
// E.xyz the facing, E.w how far it is set in one (0 free .. 1 an opening in a plane). FS_PL lights by it: the same light
// sent into the half-space in front, I = 2 cos theta of what it was all round (not a rule for windows: what holds a light
// decides it).
const VS_PL = `#version 300 es
precision highp float; precision highp int;
in vec2 p; in vec4 a, b, c, d;   // d: what it is set in, from its own picture (emit.js), or w < 0: nothing, it hangs or is carried in the open
uniform vec2 DR;
flat out vec4 A, B, O, E;
void main() { A = vec4(floor(a.xy) + 0.5, a.zw);   // (at the middle of its cell, as all it lights and all that stands in its way is: between two cells, half the frames, its shadows would jump as the land goes by)
  B = b; O = c; E = d.w >= 0.0 ? d : vec4(0.0, 0.0, -1.0, 0.0);
  gl_Position = vec4(p.x / DR.x * 2.0 - 1.0, p.y / DR.y * 2.0 - 1.0, 0.0, 1.0); }`;
const OCT = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7];   // (an eight-sided shape's six triangles)
// A surface's facing in the world, by its cell's own (n: gN; z: gZ).
// (what lies is drawn tipped toward the eye, 0.85 of its true facing up: the road's lies level, the land's by its own slope - the rest of it toward the eye, or it would not be seen. So a lamp's pool
// lies all round its foot, and a window lights the ground before its house from behind)
const FACING = `
float bt(float v) { return floor(v * 255.0 + 0.5); }
vec3 lying(vec2 n) { float l = dot(n, n); return l > 1.0 ? vec3(n * inversesqrt(l), 0.0) : vec3(n, -sqrt(1.0 - l)); }
vec3 facing(ivec2 c, vec4 z, vec4 n) { float nx = bt(n.r) / 127.5 - 1.0, ny = bt(n.g) / 127.5 - 1.0, nz = sqrt(max(0.0, 1.0 - nx * nx - ny * ny));
  return z.z < 0.0 && onGround(float(c.y) + 0.5, z.x) ? vec3(nx, sqrt(max(0.0, 1.0 - nx * nx)), 0.0) : z.z < 0.0 ? lying(vec2(nx, -ny) / 0.85) : vec3(nx, -ny, -nz); }
`;
// A great light (its reach past GREAT metres: a lava flow, a burning town) falls so softly that two cells side by side hardly differ in it but by the way they face. So the great ones are summed at half
// the size each way, a quarter of the cells (half: FS_PL's other form): how much light comes, and from what way on the whole; and FS_GREAT gives it to each cell from those beside it at its own depth, turned by its own facing.
const GREAT = 5;   // (past the reach of a lantern in the hand, whose light is looked at from close by)
const poolsOf = (half) => `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gC;
` + STOPS + FACING + `
flat in vec4 A, B, O, E;   // A: the light's x, y (art px), pace, reach (metres); B: its colour by its strength, and how much nearer its glass is than the middle of its holder; O: its holder's box (or none); E: what it is set in (VS_PL)
` + (half ? "layout(location = 0) out vec4 o; layout(location = 1) out vec4 way;" : "out vec4 o;") + `
vec3 world(vec2 q, float par) { float d = CAM.y / max(1e-4, par); return vec3((q.x - ${W / 2}.0) * d / CAM.x, CAM.z - (q.y - CAM.w) * d / CAM.x, d); }
vec2 screenOf(vec3 P) { return vec2(${W / 2}.0 + P.x * CAM.x / P.z, CAM.w + (CAM.z - P.y) * CAM.x / P.z); }
// (what no light reaches adds nothing, and returns: a discard does not stop the Pi's chip, which works out the rest of the program for it all the same)
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy)` + (half ? " * 2" : "") + `; vec4 z = texelFetch(gZ, c, 0);` + (half ? " way = vec4(0.0);" : "") + `
  if (z.x <= 0.0) { o = vec4(0.0); return; }
  vec3 P = world(vec2(c) + 0.5, z.x);   // (its relief is in its depth: gbgl.js)
  vec3 L = world(A.xy, A.z * B.w), V = L - P; float r2 = dot(V, V), R = A.w;
  // (windowed so that it reaches nothing at its reach, e = 1.2 R, smoothly - Karis, "Real Shading in Unreal Engine 4",
  // 2013: (1 - (r/e)^4)^2. Cut where it had thinned to 0.08 it ended in a step, and on a dark night ground that step was a
  // rim round every pool and pad)
  float w4 = r2 / (1.44 * R * R); w4 = clamp(1.0 - w4 * w4, 0.0, 1.0);
  if (w4 <= 0.0) { o = vec4(0.0); return; }
  float v = 0.12 * R * R / (r2 + 0.0625 * R * R) * w4 * w4;
  v *= mix(1.0, 2.0 * max(0.0, dot(E.xyz, -V * inversesqrt(max(1e-6, r2)))), E.w);   // (out through what it is set in: VS_PL)
  if (v < 0.001) { o = vec4(0.0); return; }
` + (half ? "" : `  vec4 n = texelFetch(gN, c, 0); if (bt(n.a) == 255.0 || texelFetch(gC, c, 0).a <= 0.0) { o = vec4(0.0); return; }   // what glows is not lit (and what no light reaches is asked nothing more)
  float ndl = dot(facing(c, z, n), V * inversesqrt(max(1e-6, r2)));
  // (what a surface takes of it by its facing: Lambert, N.L, and a little wrapped past the terminator for what comes back
  // off the ground and walls near it - none on a face turned away. With a floor of 0.39 whatever the facing, the hidden
  // windows of a back row would light the faces of the houses in front of them, turned away from them)
  v *= 0.9 * max(0.0, ndl) + 0.1 * clamp(ndl + 0.5, 0.0, 1.0);
`) + `  float give = max(B.r, max(B.g, B.b)) * v; if (give < 0.002) { o = vec4(0.0); return; }
  // the shadow: the ray from here to the light, asking on its way what stops it (stops: the sun's own rule). (A great source - a lava flow tens of metres across - is not shut off
  // by every swell of the slope: what is smaller than a part of it only softens its edge)
  vec2 s0 = vec2(c) + 0.5, s1 = A.xy; float len = length(s1 - s0), far = sqrt(r2), c0 = z.z >= 0.0 ? CAM.y / drawnZ(c, z.x) : P.z; int ns = give < 0.02 ? 0 : int(clamp(len / 4.0, 0.0, R > ${GREAT}.0 ? 4.0 : 8.0));   // (what is too faint to tell from its own shadow asks nothing; a great light's shadow is soft, and asks half as often)
  float vis = 1.0;
  for (int k = 1; k <= 8; k++) { if (k > ns) break;
    float t = float(k) / float(ns + 1); vec3 Q = P + V * t; vec2 q = screenOf(Q);
    if (length(q - s0) < 1.5 || length(q - s1) < 1.5) continue;
    if (O.z > O.x && q.x >= O.x && q.x <= O.z && q.y >= O.y && q.y <= O.w) continue;   // (its holder)
    ivec2 qi = ivec2(floor(q)); if (qi.x < 0 || qi.y < 0 || qi.x >= ${W} || qi.y >= ${H}) continue;
    vis *= 1.0 - stops(qi, texelFetch(gZ, qi, 0).xz, Q.z, t * far, z, c0, CAM.y / A.z, 0.05 * max(0.0, R - 10.0)); if (vis < 0.1) { o = vec4(0.0); return; } }
  o = vec4(B.rgb * v * vis, 1.0);` + (half ? " float w = dot(o.rgb, vec3(0.3, 0.59, 0.11)); way = vec4(V * inversesqrt(max(1e-6, r2)) * w, w);" : "") + `
}`;
const FS_PL = poolsOf(false), FS_PLH = poolsOf(true);
const FS_GREAT = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gC, LUM, WAYT;   // LUM: the great lights' light at half the size (FS_PLH); WAYT: the way it comes from, by how much
` + STOPS + FACING + `
out vec4 o;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec4 z = texelFetch(gZ, c, 0), n = texelFetch(gN, c, 0); o = vec4(0.0);
  if (z.x <= 0.0 || bt(n.a) == 255.0 || texelFetch(gC, c, 0).a <= 0.0) return;
  // (a cell that was asked itself has its own answer; one between takes it from the two or four about it, the nearer to its own depth and lying or standing as it does the more)
  ivec2 b = c >> 1, odd = c & 1, last = ivec2(${W / 2 - 1}, ${H / 2 - 1}); float d = CAM.y / z.x, sum = 0.0; vec3 lit = vec3(0.0); vec4 way = vec4(0.0);
  for (int k = 0; k < 4; k++) { ivec2 s = ivec2(k & 1, k >> 1); if (s.x > odd.x || s.y > odd.y) continue; ivec2 q = min(b + s, last);
    vec4 zq = texelFetch(gZ, q * 2, 0); if (zq.x <= 0.0) continue; float e = (CAM.y / zq.x - d) / (0.3 + 0.01 * d), w = 1.0 / (0.01 + e * e + ((zq.z < 0.0) == (z.z < 0.0) ? 0.0 : 1.0));
    lit += texelFetch(LUM, q, 0).rgb * w; way += texelFetch(WAYT, q, 0) * w; sum += w; }
  if (sum <= 0.0 || way.a <= 0.0) return;
  // (what it takes by its facing, as FS_PL has it, of many lights at once: m the mean of their N.L, and by how far they come from all sides (1 - the length of the mean way) those on its
  // own side still count when as many stand behind it - a lone light's is its own N.L)
  vec3 D = way.xyz / way.a; float m = dot(facing(c, z, n), D), up = 0.5 * (m + sqrt(m * m + 0.08 * max(0.0, 1.0 - dot(D, D))));
  o = vec4(lit / sum * (0.9 * up + 0.1 * clamp(m + 0.5, 0.0, 1.0)), 1.0);
}`;
// ---- the water in the air: a mist and a fog, one thing of two depths - a layer lying level over the land, thickest at the bottom, by each pixel's true distance and true height. Cold air runs
// down and lies as water would, so it stands deep in the vales and over the water, the slopes rise out of it and the peaks stand clear; as the sun lifts it (its scale height grows:
// climate.js airState) it goes up the slopes and thins. Patchy, and drifting with the wind. Laid over the picture by its own depth (premultiplied, over), so a near thing
// stands clear of the mist behind it. (Not a band of the haze's colour across fixed rows, nor ribbons of fog behind the near trees: those
// make a rectangle across a wood and wash pillars as if see-through.)
//   How much of a layer the eye looks through (through; stage.js airLow has the same): M a metre at the path's height, less by e every H metres up, along a straight way of d metres from
//   the eye's height to the pixel's (the camera's: CAM); no more than some three times M however deep the vale.
const FS_AIR = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gN, gC, gZ;
uniform highp sampler2D gMat;   // gMat: what each cell is made of (gbgl target 3's a)
float matAt(ivec2 c) { return floor(texelFetch(gMat, c, 0).a * 255.0 + 0.5); }
` + MATS + `
uniform vec4 CAM, LENS;   // CAM: F, D0, HC, HOR; LENS: the near pace, its distance, the lens's exponent g, the ground's first row
uniform vec4 MIST;        // its density a metre (M), its scale height (HM), the wind's drift (m), how much darker the air is in a shadow (the sun's share of the light)
uniform float FOG;        // a fog's extinction a metre (0: none) - by the true distance, everything in it (sky.js hazeAt leaves it out)
uniform vec3 COL; uniform float SWATER;
uniform vec3 SKYR[48]; uniform int SKYN;   // the sky's colour by row, top to bottom (SKYN 0: none - COL)
out vec4 o;
` + HASH + `
float bt(float v) { return floor(v * 255.0 + 0.5); }
float dOf(float p) { return p >= LENS.x ? CAM.y / max(1e-4, p) : LENS.y * pow(LENS.x / max(1e-4, p), 1.0 / LENS.z); }
float through(float M, float H, float d, float h) { float k = max((h - CAM.z) / H, -2.2); return M * d * exp(-CAM.z / H) * (abs(k) < 0.02 ? 1.0 - 0.5 * k : (1.0 - exp(-k)) / k); }
float vn(vec2 q) { vec2 i = floor(q), f = q - i; f = f * f * (3.0 - 2.0 * f); int x = int(i.x), y = int(i.y);
  return mix(mix(hash2(x, y, 811), hash2(x + 1, y, 811), f.x), mix(hash2(x, y + 1, 811), hash2(x + 1, y + 1, 811), f.x), f.y); }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec4 z = texelFetch(gZ, c, 0);
  // (a thing lies on the screen's grid, finer than these cells: over open sky a sliver of it can hang out of its own cells by its edge or over its top. The sky's cell beside it or above it takes its
  // air: the sky's own colour, so the sky itself is not changed - else each far thing in a fog had a thin black line down one side or along its ridge)
  if (z.x <= 0.0) { z = texelFetch(gZ, c + ivec2(1, 0), 0); if (z.x <= 0.0 && c.x > 0) z = texelFetch(gZ, c - ivec2(1, 0), 0); if (z.x <= 0.0 && c.y < ${H - 1}) z = texelFetch(gZ, c + ivec2(0, 1), 0); if (z.x > 0.0) z.w = 0.0; }
  if (z.x <= 0.0) { o = vec4(0.0); return; }
  float st = floor(z.y + 0.5), y = float(c.y) + 0.5, d = dOf(z.x), mpp = d / CAM.x;
  float h = CAM.z + (CAM.w - y) * mpp;   // (its height over the path)
  // (patches: a field in the world's metres, carried by the wind)
  float dp = CAM.y / z.x, X = (float(c.x) + 0.5 - ${W / 2}.0) * dp / CAM.x, n = vn(vec2((X + MIST.z) / 70.0, dp / 45.0));   // (in the parallax's world, as the land scrolls)
  bool wet = st == SWATER || matRow(matAt(c), 6).y > 0.5;   // (over water, what gives off vapour)
  // (its top rises and falls with the patches - the land under it not flat, the mist deeper in some places: on a level
  // floor a mist of one depth drew a straight edge across a whole far wood)
  float n2 = vn(vec2((X + MIST.z * 0.6) / 23.0, dp / 31.0 + 7.0)), hm = MIST.y * (0.55 + 0.9 * n2);
  float m = MIST.x * (0.35 + 1.3 * n) * (wet ? 1.5 : 1.0), tau = through(m, hm, min(d, 600.0), h);   // (a ray crosses at most 600 m of it: mist lies in patches, not kilometres on end)
  if (FOG > 0.0) tau += through(FOG * (0.85 + 0.3 * n), 250.0, d, h);   // (a fog: the same, deep)
  float f = 1.0 - exp(-tau);
  // (smoothly, as the shadows: in steps with broken edges it is a camouflage mottle over a whole mountain near the
  // dew point, and a per-pixel dither stripes)
  if (f <= 0.004) { o = vec4(0.0); return; }
  float lit = 1.0 - MIST.w * shadeOf(z);   // (the air in a shadow is less lit, by how much of the light is the sun's: MIST.w - a flat share would make a fogged land after sunset, all of it shade, darker than the sky over it, cut-outs)
  vec3 col = COL;
  if (SKYN > 0) { float t = clamp(y / ${H}.0 * 47.0, 0.0, 47.0); int i = int(t); col = mix(SKYR[i], SKYR[min(i + 1, 47)], fract(t)); }   // (the sky behind it, at its row)
  o = vec4(col * lit * f, f);
}`;
// ---- the lamps laid on, and what the ground they light sends up, at the art's size: the lamps' light (ACC, FS_PL's sum) in painted steps, its
// colour the light's own; added to each cell's own colour (albedo) in linear light
const FS_LAMPS = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gN, gC, gZ, gA, LUM, RAYT, SHD;   // SHD: the sum of the sky and the sun, as FS_SHADE made it; gA: its own colour, unlit (gbgl target 3); LUM: the lamps' light (ACC); RAYT: what stands about keeps of the sun's light and of the second moon's (FS_RAY)
uniform vec4 GP;
` + LINEAR + `uniform int LAMPS, MOON2, LIGHT;
` + MATS + `
uniform float KK, LAMPON, CAMR, SGROUND, ACCK;
uniform vec4 CAM; uniform vec3 M2V, M2C;   // the camera (F, D0, HC, HOR); a second moon: toward it (across, up, away), its light (exposed linear, on a facing turned to it)
out vec4 o;
float groundPar(float y) { return y <= GP.x ? GP.y : GP.y + (GP.z - GP.y) * (y - GP.x) / (GP.w - GP.x); }
bool onGround(float y, float z) { return y > GP.x && abs(z - groundPar(y)) <= 0.02; }   // (lying on the road's ground at its row; above its rows are the land's, where a house stands at that very pace)
` + HASH + `
float bt(float v) { return floor(v * 255.0 + 0.5); }        // a texel's byte
bool openGround(ivec2 c) { vec4 z = texelFetch(gZ, c, 0); return abs(z.y - SGROUND) < 0.5 && abs(z.x - groundPar(float(c.y) + 0.5)) <= 0.03 && texelFetch(gC, c, 0).a > 0.0; }
// What a lamp lights lights in its turn: its light that lands on the open ground below a cell that stands, sent up by the ground's own colour onto what faces it (a wall half of it,
// an underside the whole), the less the higher over it. (The sun's, the moon's and the sky's back up off the ground: sky.js albedoOf, in the light itself.)
vec3 offGround(ivec2 c, float ny) {
  vec3 sum = vec3(0.0); float face = 0.5 + 0.5 * ny; if (face < 0.2) return sum;
  for (int k = 0; k < 3; k++) { ivec2 q = ivec2(c.x, c.y + (k == 0 ? 4 : k == 1 ? 11 : 24)); if (q.y >= ${H}) break;
    vec3 a = texelFetch(LUM, q, 0).rgb; if (a.r + a.g + a.b < 0.004 / ACCK || !openGround(q)) continue;
    sum += a * s2l(texelFetch(gA, q, 0).rgb) * face * (k == 0 ? 0.45 : k == 1 ? 0.30 : 0.15); }
  return sum;
}
// the lamps: the light that arrived (ACC), in steps, each 0.6 of the one before (even steps to the eye, as linear light is
// not) - up toward the source as well as down (clamped at one step it made a flat plateau of every pool), and
// down until a step is too faint to see on the darkest ground (a sixtieth: stopped at a twentieth, the last step is a rim
// round the pool and the light ends suddenly). The light itself falls to nothing at its reach (FS_PL's
// window); dithered by a part of a step at each edge, so an edge is a dashed one; the light's own colour
vec4 lampsAt(ivec2 c) {
  if (LAMPS == 0) return vec4(0.0);
  vec4 n = texelFetch(gN, c, 0), z = texelFetch(gZ, c, 0), acc = texelFetch(LUM, c, 0); if (z.x > 0.0 && !openGround(c)) acc.rgb += offGround(c, bt(n.g) / 127.5 - 1.0); acc *= ACCK;
  float best = max(acc.r, max(acc.g, acc.b)); if (best < 0.004) return vec4(0.0);
  float ga = bt(n.a); if (ga == 255.0) return vec4(0.0);   // what glows is not lit
  best *= ga == 254.0 ? 1.0 - LAMPON : ga >= 128.0 ? (253.0 - ga) / 126.0 : 1.0;   // (a lit window takes as much as it is not lit itself)
  float t = best * (1.0 + (bayer(c.y, int(floor(float(c.x) + CAMR * z.x + 0.5))) - 0.5) * 0.35) / 0.62;
  float band = min(4.6, pow(0.6, ceil(log(max(t, 1e-4)) / log(0.6))));
  if (band < 0.017) return vec4(0.0);
  vec3 hue = acc.rgb / max(1e-6, max(acc.r, max(acc.g, acc.b)));
  return vec4(s2l(hue) * band * KK, 1.0);   // (the lamp's light, linear: its colour by how much)
}
// a second moon: the rose moon beside the moon - or the moon while the rose moon is the brighter - a light
// of its own from where it stands: by each pixel's facing (N.L, in three painted steps, their edges dithered) and kept off
// by what stands between, its ray sent as the first one's is (FS_RAY) - so a tree under two moons throws two shadows, the second faint and rose
vec3 moon2At(ivec2 c) {
  if (MOON2 == 0) return vec3(0.0);
  vec4 z = texelFetch(gZ, c, 0); if (z.x <= 0.0) return vec3(0.0);
  vec4 n = texelFetch(gN, c, 0); if (bt(n.a) == 255.0) return vec3(0.0);
  float nx = bt(n.r) / 127.5 - 1.0, ny = bt(n.g) / 127.5 - 1.0, nz = sqrt(max(0.0, 1.0 - nx * nx - ny * ny));
  float ndl = dot(vec3(nx, -ny, -nz), M2V); if (ndl <= 0.0) return vec3(0.0);
  float t = ndl / 0.6 + (bayer(c.y, c.x) - 0.5) * 0.3, step = t > 1.2 ? 1.33 : t > 0.6 ? 1.0 : t > 0.2 ? 0.5 : 0.0; if (step == 0.0) return vec3(0.0);
  return M2C * step * (1.0 - texelFetch(RAYT, c, 0).g);
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec4 r = lampsAt(c);
  const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
  vec3 m2 = moon2At(c); if (dot(m2, LW) > 0.0) { r = vec4(r.rgb * r.a + m2, 1.0); }
  if (r.a <= 0.0) { o = vec4(0.0); return; }
  // light adds: what the cell shows, and its own colour (albedo, gbgl) times the light that
  // arrives, in linear light - so a lamp lights a dark wall as well as a lit one, never multiplying what is there
  vec4 C = texelFetch(gC, c, 0), A = texelFetch(gA, c, 0); if (C.a <= 0.0 || matRow(floor(A.a * 255.0 + 0.5), 6).x > 0.5) { o = vec4(0.0); return; }   // (what flows shows what it mirrors, lamps and moons with it: no light is laid on it as on ground)
  { vec4 S = texelFetch(SHD, c, 0); if (S.a > 0.0) C.rgb = LIGHT == 1 ? C.rgb * S.rgb : S.rgb; }   // (added to what the sky and the sun give it: a lantern does not light up the moon's shadows round it)
  vec3 col = l2s(s2l(C.rgb) + s2l(A.rgb) * r.rgb);
  vec3 nc = clamp(floor(col * 255.0 + 0.5) / 255.0, 0.0, 1.0);
  o = vec4(nc, 1.0);
}`;

// ---- quads with their own parameters (two vec4 a quad): the glows (into a picture at the art's size, summed) and the
// shafts (into the screen, added). p in art cells; SCREEN: drawn into the screen at its scale, else into an art-size target.
const VS_Q = `#version 300 es
in vec2 p; in vec4 a, b;
uniform int SCREEN; uniform vec2 DR; uniform float S, OX;
flat out vec4 A, B;
void main() { A = a; B = b;
  gl_Position = SCREEN == 1 ? vec4((p.x * S + OX) / DR.x * 2.0 - 1.0, 1.0 - p.y * S / DR.y * 2.0, 0.0, 1.0) : vec4(p.x / ${W}.0 * 2.0 - 1.0, p.y / ${H}.0 * 2.0 - 1.0, 0.0, 1.0); }`;
const Q_HEAD = `#version 300 es
precision highp float; precision highp int;
uniform int SCREEN; uniform vec2 DR; uniform float S, OX;
flat in vec4 A, B; out vec4 o;
ivec2 cell() { return SCREEN == 1 ? ivec2(floor((gl_FragCoord.x - OX) / S), floor((DR.y - gl_FragCoord.y) / S)) : ivec2(floor(gl_FragCoord.xy / S)); }
// the fragment's middle in art units, at the screen's own pixels (S of them to an art pixel), and a place put on that grid
// as everything drawn is (stage.js snap): a light's glow or a shaft is drawn whole around its own snapped place and its
// dither is counted from there, so it moves with what makes it, step for step (laid at the art's size from the screen's
// cells, glows stood still and jumped as their lamps slid under them: the motion)
vec2 at() { return SCREEN == 1 ? vec2((gl_FragCoord.x - OX) / S, (DR.y - gl_FragCoord.y) / S) : gl_FragCoord.xy / S; }
float snapS(float v) { return floor(v * S + 0.5) / S; }
` + HASH;
// engine.flushGlows: A (x, y, r, strength), B (colour 0..255, kind: 0 a glow with its body, 1 without, 2 an emitting
// pixel at level A.w; below 0 a halo in the air, -1 less its lamp's own depth, 0 where it is not known): rgb what it adds (the tint), alpha how much it brightens - summed by the blend
const FS_GLOW = Q_HEAD + `
uniform highp sampler2D gZ;
// how much of a lamp is seen from here: its depth against what is drawn over it, at it and just round it (a farm's window
// behind a wood or a nearer roof has no halo before them; one half hid by leaves, half of one)
float seen(vec2 at, float z) {
  if (z <= 0.0) return 1.0; float n = 0.0; ivec2 q = ivec2(floor(at)), hi = ivec2(${W - 1}, ${H - 1});
  for (int i = 0; i < 5; i++) { ivec2 d = i == 0 ? ivec2(0) : i == 1 ? ivec2(2, 0) : i == 2 ? ivec2(-2, 0) : i == 3 ? ivec2(0, 2) : ivec2(0, -2); if (texelFetch(gZ, clamp(q + d, ivec2(0), hi), 0).x <= z * 1.05 + 0.004) n += i == 0 ? 2.0 : 1.0; }
  return n / 6.0;
}
void main() {
  int kind = B.w < 0.0 ? 3 : int(B.w + 0.5);
  if (kind == 2) { o = vec4(B.rgb * A.w / 255.0, 0.0); return; }
  vec2 ctr = vec2(snapS(A.x), snapS(A.y)), p = at() - ctr; ivec2 c = ivec2(floor(p + 64.0));   // (from its own snapped middle)
  // kind 3: a light's glow in the air round it (mist, rain, a damp night: its light scattered toward the eye) - light added,
  // whatever is behind, in even steps falling to nothing at its edge: a lamp's halo seen against the dark (on black the
  // brightening the others do gives nothing)
  // (a bright core and a long thin tail, as the light scattered in haze falls off - Henyey-Greenstein's forward lobe seen
  // round a lamp - its steps broken by the dither where they meet; (1 - d)^2 in five even steps ended in a flat faint ring
  // with a hard edge, a disc laid on the night)
  if (kind == 3) { float d3 = length(p) / (A.z + 0.5);
    if (d3 >= 1.0) discard; float g = (1.0 - d3) * (1.0 - d3) / (1.0 + 12.0 * d3 * d3); g = floor(g * 6.0 + (bayer(c.y, c.x) - 0.5) * 0.9 + 0.5) / 6.0; if (g <= 0.0) discard; g *= seen(A.xy, -B.w - 1.0);
    // (the air that glows is the air about the lamp: what stands well before it hides it)
    float zl = -B.w - 1.0; if (zl > 0.0) g *= 1.0 - smoothstep(zl * 1.08 + 0.004, zl * 1.3 + 0.01, texelFetch(gZ, clamp(ivec2(floor(at())), ivec2(0), ivec2(${W - 1}, ${H - 1})), 0).x); if (g <= 0.0) discard;
    o = vec4(B.rgb * g * A.w / 255.0, 0.0); return; }
  float d = length(p) / (A.z + 0.5) + (bayer(c.y, c.x) - 0.5) * 0.12;
  float f = d < 0.22 ? 0.9 : d < 0.5 ? 0.45 : d < 0.85 ? 0.18 : 0.0; if (f == 0.0) discard;
  float tk = f > 0.5 && kind == 0 ? 1.0 : f > 0.3 ? 0.3 : 0.1;   // its body its own colour; round it, mostly the pixels' own
  o = vec4(B.rgb * f * A.w * tk / 255.0, f * A.w * 0.8);
}`;
// shafts.draw: a beam's light added. Kind 0, a gap in the canopy: A (x at its gap, gap row, end row, half width),
// B (lean, brightness, -, 0). Kind 1, a break in the clouds: A (gap x, gap row, width, bottom row), B (sun x, sun y, k, 1).
const FS_BEAM = Q_HEAD + `
uniform vec3 COL; uniform int TE;
void main() {
  vec2 P = at(); ivec2 c = cell(); float y = float(c.y), x = P.x - 0.5 / S, L = 0.0;   // (x: the screen pixel's left edge, in art units)
  if (B.w < 0.5) {
    float cx = snapS(A.x) + B.x * (y - A.y); bool pool = y >= A.z - 2.0; float hw = A.w * (pool ? 1.6 : 1.0);   // (from its gap's snapped place: it moves with the canopy)
    if (y < max(0.0, A.y) || y > A.z + 2.0 || x < cx - hw - 1.0 || x > cx + hw + 1.0) discard;
    ivec2 q = ivec2(floor(P.x - snapS(A.x) + 64.0), c.y);
    float d = abs(P.x - cx) / hw, t = (1.0 - d) + (bayer(q.y, q.x) - 0.5) * 0.35;
    L = (t > 0.55 ? 0.16 : t > 0.12 ? 0.08 : 0.0) * B.y * (pool ? 1.5 : 1.0);
  } else {
    if (y < A.y || y >= A.w) discard;
    // what is seen of a beam is the lit air against the shadowed air either side of it, and that shadow starts at the
    // clouds' undersides: at their bases there is nothing to tell the beam from the air round it, so it comes in from
    // nothing over the rows below them (not starting at full strength on a straight row in the open sky beside a cloud)
    // and fades again toward the land with the haze
    float f = (y - B.y) / max(1.0, A.y - B.y), xa = B.x + (A.x - B.x) * f, xb = B.x + (A.x + A.z - B.x) * f;
    float fade = (1.0 - (y - A.y) / (A.w - A.y)) * smoothstep(0.0, 1.0, (y - A.y) / max(6.0, (A.w - A.y) * 0.3));
    float e = float((c.y + TE) % 2), q = (xb - xa) * 0.25;   // (edges dithered row by row)
    if (x >= snapS(xa) + e && x < snapS(xb) - e) L += 0.05 * B.z * fade;          // the band
    if (x >= snapS(xa + q) + e && x < snapS(xb - q) - e) L += 0.05 * B.z * fade;  // its brighter core
  }
  if (L <= 0.0) discard;
  o = vec4(COL * L, 0.0);
}`;

class GPass {
  constructor(E) {
    const g2d = this.g2d = E.g, gl = this.gl = g2d.gl; this.E = E; this.gbgl = E.gbGL; this.lays = [];
    const GS = this.GS = this.gbgl.GS, GW = this.GW = W * GS[0], GH = this.GH = H * GS[1];   // (the G-buffer's size, and its passes')
    this.aTex = this.texture(gl.RGBA8, W, H); this.aBuf = new Uint8Array(W * H * 4);
    this.tCrest = this.texture(gl.R32F, W, 16); this.crestBuf = new Float32Array(W * 16);   // (the land layers' crests by stage: stage.js crestTable)
    // the ground's passes into one picture at the art's size; the mirrors' sky, column table, points landed (colour + the key as depth), the slope's bend
    this.rayProg = this.program(FS_RAY, true, null, true); this.tRay = this.texture(gl.RG8, W, H); this.fbRay = this.fbo(this.tRay);
    this.shadeProg = this.program(FS_SHADE, true); this.tShade = this.texture(gl.RGBA8, GW, GH); this.fbShade = this.fbo(this.tShade);
    this.mirrorProg = this.program(FS_MIRROR, true); this.tMirror = this.texture(gl.RGBA8, GW, GH); this.tMet = this.texture(gl.R8, GW, GH); this.fbMirror = this.fbo(this.tMirror, null, this.tMet);
    this.thereProg = this.program(FS_THERE, true, null, true); this.tThere = this.texture(gl.RGBA32UI, W, H); this.fbThere = this.fbo(this.tThere);
    this.shownProg = this.program(FS_SHOWN, true); this.tShown = this.texture(gl.RGBA8, W * E.S, GH); this.fbShown = this.fbo(this.tShown); this.overProg = this.program(FS_OVER, true);
    // (LIGHT: the passes lay what they do to the light - a share kept, a light added - not a colour of their own; E.opts.passLight false: the older colour passes)
    this.light = E.opts.passLight !== false;
    this.lampsProg = this.program(FS_LAMPS, true); this.tL = this.texture(gl.RGBA8, GW, GH); this.fbL = this.fbo(this.tL);
    this.airProg = this.program(FS_AIR, true); this.tAir = this.texture(gl.RGBA8, GW, GH); this.fbAir = this.fbo(this.tAir);
    // the lamps' light summed (FS_PL), in half floats where the chip can draw into them (else bytes at a quarter)
    this.plProg = this.program(FS_PL, false, VS_PL, true); this.accF = !!gl.getExtension("EXT_color_buffer_float");
    this.tAcc = this.texture(this.accF ? gl.RGBA16F : gl.RGBA8, W, H); this.fbAcc = this.fbo(this.tAcc); this.accK = this.accF ? 1 : 4;
    if (this.accF) { this.plhProg = this.program(FS_PLH, false, VS_PL, true); this.greatProg = this.program(FS_GREAT, true, null, true); gl.useProgram(this.greatProg.pr); gl.uniform1i(this.greatProg.u.WAYT, UNIT.LEAN);
      this.tHalf = this.texture(gl.RGBA16F, W / 2, H / 2); this.tWay = this.texture(gl.RGBA16F, W / 2, H / 2); this.fbHalf = this.fbo(this.tHalf, null, this.tWay); }
    this.plVao = gl.createVertexArray(); gl.bindVertexArray(this.plVao); this.plBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.plBuf);
    for (const [name, nn, off] of [["p", 2, 0], ["a", 4, 2], ["b", 4, 6], ["c", 4, 10], ["d", 4, 14]]) { const l = gl.getAttribLocation(this.plProg.pr, name);
      gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, nn, gl.FLOAT, false, 72, off * 4); }
    this.plv = new Float32Array(18 * 6 * 64); gl.bindVertexArray(g2d.vao);
    this.glowProg = this.program(FS_GLOW, false, VS_Q); this.beamProg = this.program(FS_BEAM, false, VS_Q); this.tGl = this.texture(gl.RGBA8, W * E.S, H * E.S); this.fbGl = this.fbo(this.tGl);   // (the glows at the screen's own size)
    this.qVao = gl.createVertexArray(); gl.bindVertexArray(this.qVao); this.qBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.qBuf);
    for (const [name, n, off] of [["p", 2, 0], ["a", 4, 2], ["b", 4, 6]]) { const l = gl.getAttribLocation(this.glowProg.pr, name);
      gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 40, off * 4); }
    this.qv = new Float32Array(10 * 6 * 256); gl.bindVertexArray(g2d.vao);
    this.picProg = this.program(FS_PIC, false, VS_PIC);
    this.tSky = this.texture(gl.RGBA8, W, H); this.tBend = this.texture(gl.RG8, W, H); this.bendBuf = new Uint8Array(2 * W * H);
    this.fbSky = this.fbo(this.tSky);
    this.envProg = this.program(FS_ENV, true); this.tEnv = this.texture(gl.RGBA8, 64, 32); this.fbEnv = this.fbo(this.tEnv);   // the dome (FS_ENV)
    this.bandProg = this.program(FS_BAND, true); this.tBand = this.texture(gl.RGBA8, 32, 2 * ENV_SL); this.fbBand = this.fbo(this.tBand);   // its land bands (FS_BAND)
    this.picVao = gl.createVertexArray(); gl.bindVertexArray(this.picVao); this.picBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.picBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    this.noVao = gl.createVertexArray(); gl.bindVertexArray(g2d.vao);
  }
  fbo(t, depth = null, t2 = null) {
    const gl = this.gl, f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    if (t2) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, t2, 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); }
    if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, null); if (!ok) throw new Error("gpass: a target incomplete");
    return f;
  }
  program(fs, full = false, vs = null, art = false) {   // full: a quad over its whole target (no attributes); art: a target of the art's size, each art pixel asked at its middle cell
    const gl = this.gl, sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    if (full) vs = `#version 300 es
void main() { vec2 q = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0); gl_Position = vec4(q, 0.0, 1.0); }`;
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, lat(vs, this.GS, true))); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, art ? lat(fs, this.GS).replace("(ivec2(gl_FragCoord.xy) / GS)", "ivec2(gl_FragCoord.xy)").replace("PH = ivec2(gl_FragCoord.xy) % GS;", "PH = GS / 2;") : lat(fs, this.GS)));
    gl.bindAttribLocation(pr, 0, "p"); gl.bindAttribLocation(pr, 1, "a"); gl.bindAttribLocation(pr, 2, "b"); gl.bindAttribLocation(pr, 3, "c"); gl.bindAttribLocation(pr, 4, "d"); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr); const u = {}, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(pr, i).name; u[name] = gl.getUniformLocation(pr, name); }
    for (const [k, unit] of [["gN", UNIT.N], ["gC", UNIT.C], ["gZ", UNIT.Z], ["A", UNIT.A], ["P", UNIT.A], ["gA", UNIT.A], ["gM", UNIT.GM], ["ENVM", UNIT.ENV], ["SKY", UNIT.SKY], ["BEND", UNIT.BEND], ["LUM", UNIT.LUM], ["AIRT", UNIT.LEAN], ["RAYT", UNIT.RAY], ["ROOFT", UNIT.ROOF], ["SHD", UNIT.SHADE], ["LZ", UNIT.Z], ["LT", UNIT.A], ["LO", UNIT.SHADE], ["LW", UNIT.SHOWN], ["THERE", UNIT.THERE], ["CRT", UNIT.CREST], ["BAND", UNIT.BAND], ["gMat", UNIT.MAT], ["MATT", PX.MAT_UNIT]]) if (u[k]) gl.uniform1i(u[k], unit);
    gl.useProgram(this.g2d.prog);
    return { pr, u };
  }
  texture(fmt, w, h) {
    const gl = this.gl, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UNIT.A); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t;
  }
  /* A box [x0, x1] x [y0, y1] of rows of a staging buffer (W wide, RGBA8 or R8) into its texture. */
  upload(t, buf, x0, y0, x1, y1, rg = false) {   // rg: two bytes a pixel, or gl.RED: one
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + UNIT.A); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
    if (rg) gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1, rg === true ? gl.RG : rg || gl.RGBA, gl.UNSIGNED_BYTE, buf);
    if (rg) gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }
  /* A target of the art's size (or the column table's) bound for an offscreen pass, the G-buffer readable. */
  offscreen(fb, w, h, P) {
    const gl = this.gl, gb = this.gbgl; PX.materialTexture(gl); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h); gl.disable(gl.STENCIL_TEST);
    gl.useProgram(P.pr);
    for (const [t, unit] of [[gb.tN, UNIT.N], [gb.tC, UNIT.C], [gb.tZ, UNIT.Z], [gb.tA, UNIT.MAT]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
    return P.u;
  }
  bindTex(unit, t) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }

  /* ---- the ground's passes (the moving shadows, then the mirrors), right after the ground's part of the G-buffer is
   * made: every offscreen pass follows it before the screen is drawn into again (each return to the screen on the Pi's
   * tiling chip stores it out and loads it back), and the screen gets one picture over it all.
   * sh: { wl, wv (the wet cells, how wet), q, z, zN
   * (the light in shadow, the ground's and the near layer's haze) } or null; mi: the mirrors' { wg, rain, beat, rough,
   * calm, salt, icy } or null; skyRec: the sky stage's pictures [raw, x, y, w, h, alpha, picture, added (light, not paint)]. */
  ground(sh, mi, skyRec) {
    const T = this.timing, gl = this.gl, lap = T ? (k) => { gl.finish(); const n = performance.now(); T[k] = (T[k] || 0) + n - T.at; T.at = n; } : null;   // (timing: tools only - the chip made to finish after each step)
    if (T) { gl.finish(); T.at = performance.now(); }
    const sb = sh && this.wetTex(sh); if (lap) lap("shadow lays");
    const g = this.g2d, a = G0 + 2; g.flush(); if (lap) lap("before");
    let u, bent = false;
    if (mi) {
      // the sky as drawn, at the art's size
      u = this.offscreen(this.fbSky, W, H, this.picProg); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.bindVertexArray(this.picVao); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const r of skyRec) { const img = r[6], t = img && g.texOf(img); if (!t) continue;
        this.bindTex(UNIT.A, t.t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.blendFunc(gl.ONE, r[7] ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA); gl.uniform4f(u.BOX, r[1], r[2], r[3], r[4]); gl.uniform1f(u.AL, r[5]); gl.drawArrays(gl.TRIANGLES, 0, 6); }
      gl.disable(gl.BLEND); if (lap) lap("sky");
      // the dome, from this frame (64 x 32: a few thousand fragments; made only every second and a half, what a
      // mirror shows of the sky and the land behind would stand up to that late and then jump - single pixels, every frame)
      if (!(PX.off && PX.off.has("dome"))) { u = this.offscreen(this.fbBand, 32, 2 * ENV_SL, this.bandProg); gl.uniform1f(u.NEARP, PAR.near - 0.01);
        gl.bindVertexArray(this.noVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
        u = this.offscreen(this.fbEnv, 64, 32, this.envProg); this.bindTex(UNIT.BAND, this.tBand); this.bindTex(UNIT.SKY, this.tSky); gl.uniform1f(u.HOR, PX.CAM.HOR);
        gl.bindVertexArray(this.noVao); gl.drawArrays(gl.TRIANGLES, 0, 3); if (lap) lap("dome"); }
      bent = this.bends(); if (lap) lap("bends");
    }
    // the sun's ray from each art pixel 
    { const LS = this.E.lsLast, sd = sh && this.E.sdFrame, S = LS && LS.sunL, C = PX.CAM, who = this.E.unseenAt, moon2 = this.E.lamps.moon2Of(LS), on = (who || moon2 || sd && S && sd.alpha >= 0.03) && !(PX.off && (PX.off.has("envshadows") || PX.off.has("sunray")));
      gl.disable(gl.BLEND); if (on) { this.offscreen(this.fbThere, W, H, this.thereProg); gl.bindVertexArray(this.noVao); gl.drawArrays(gl.TRIANGLES, 0, 3); this.bindTex(UNIT.THERE, this.tThere); }   // (what stands across each pixel, for the ray)
      u = this.offscreen(this.fbRay, W, H, this.rayProg);
      if (!on) gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      else { gl.uniform4f(u.GP, a, PAR.near, PAR.ground, this.E.feetY); gl.uniform4f(u.CAM, C.F, C.D0, C.HC, C.HOR); gl.uniform4f(u.SUNR, sd ? sd.ax : 0, sd ? sd.ay : 0, sd && S && sd.alpha >= 0.03 ? sd.alpha : 0, 0); gl.uniform4f(u.SUNL, S ? S.x : 0, S ? S.y : 0, S ? S.z : 1, 0);
        gl.uniform4f(u.WHO, who ? who.x : 0, who ? who.d : 1, who ? who.k : 0, who ? who.ay : 1); gl.uniform1f(u.WHOX, who ? who.ax : 0);
        { const R = this.E.shadow.roof(), Q = PX.ROOF; if (R && R.id !== this.roofId) { this.roofId = R.id; if (!this.tRoof) this.tRoof = this.texture(gl.RGBA8, Q.w, Q.h); this.bindTex(UNIT.ROOF, this.tRoof); gl.activeTexture(gl.TEXTURE0 + UNIT.ROOF); gl.bindTexture(gl.TEXTURE_2D, this.tRoof); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, Q.w, Q.h, gl.RGBA, gl.UNSIGNED_BYTE, R.data); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
          if (R) this.bindTex(UNIT.ROOF, this.tRoof); const w = this.E.world, wd = this.E.env ? this.E.env.U || 0 : 0, s = performance.now() / 1000; const at = w.camXf * PAR.ground + W / 2, round = Q.w * Q.RU * 20; gl.uniform4f(u.ROOFU, at - Math.floor(at / round) * round, R && !(PX.off && PX.off.has("roof")) ? 1 : 0, (0.05 + 0.02 * Math.min(12, Math.abs(wd))) * Math.sin(s * 0.9) * (1 + 0.5 * Math.sin(s * 0.37)), 0); gl.uniform3f(u.LENS, PAR.near, C.lens.dNear, C.lens.g); }
        gl.bindVertexArray(this.noVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.colorMask(false, true, false, false);   // (green: the second moon's ray, the same way)
        if (moon2) { const [x, y, z] = moon2.v; gl.uniform4f(u.SUNR, -x / y, z / y, 1, 0); gl.uniform4f(u.SUNL, x, -y, -z, 0); gl.uniform4f(u.WHO, 0, 1, 0, 1); gl.drawArrays(gl.TRIANGLES, 0, 3); }
        else gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
        gl.colorMask(true, true, true, true); }
      this.bindTex(UNIT.RAY, this.tRay); if (lap) lap("sun ray"); }
    // the shade: what the clouds, the land behind, the sun's ray and what stands near keep from each pixel
    const C = PX.CAM, crest = this.E.crestTab, sun = sh && crest && crest.sun, pace = new Float32Array(8);   // (the sun past the land behind: the crests as they lay, by stage, and where the sun stands - stage.js crestTable)
    if (sun) { const B = this.crestBuf; B.fill(H, 0, W * 8); B.fill(0, W * 8); for (const L of crest.L) { B.set(L.row, L.st * W); B.set(L.foot, (L.st + 8) * W); pace[L.st] = L.par; }
      this.bindTex(UNIT.CREST, this.tCrest); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, 16, gl.RED, gl.FLOAT, B); }
    const pass = (fb, prog) => {   // (one of the two begun: what both ask)
      u = this.offscreen(fb, this.GW, this.GH, prog); gl.bindVertexArray(this.noVao); gl.disable(gl.BLEND); this.bindTex(UNIT.CREST, this.tCrest);
      gl.uniform4f(u.GP, a, PAR.near, PAR.ground, this.E.feetY); gl.uniform4f(u.CAM, C.F, C.D0, C.HC, C.HOR); gl.uniform1i(u.LIGHT, this.light ? 1 : 0);
      gl.uniform1fv(u["PACE[0]"], pace); gl.uniform4f(u.SUNP, sun ? sun.x : 0, sun ? sun.y : 0, sun ? sun.r : 0, sun ? 1 : 0); gl.uniform1f(u.SKYR, (PX.HORIZON - H * 0.05) / 55 * 180 / Math.PI); };
    pass(this.fbShade, this.shadeProg); this.bindTex(UNIT.A, this.aTex);
    gl.uniform1i(u.SHAD, sb ? 1 : 0); gl.uniform1f(u.GSTAGE, PX.GB_STAGE_ID.ground); gl.uniform1f(u.AOK, PX.off && PX.off.has("envshadows") ? 0 : 150 / 255);   // (AOK: as the painted contact was, 150 of 255)
    { const cd = (sh && sh.clouds) || null, n = cd ? Math.min(6, cd.discs.length) : 0; gl.uniform1i(u.NCL, n);
      if (n) { gl.uniform4f(u.CLA, cd.A, cd.ax, cd.ay, cd.pen); gl.uniform1f(u.CLOUDK, cd.k);
        const f = new Float32Array(24); cd.discs.slice(0, 6).forEach((d, i) => f.set(d, i * 4)); gl.uniform4fv(u["CLD[0]"], f); } }
    if (sh) { gl.uniform4f(u.SB, ...(sb || [0, 0, -1, -1])); gl.uniform3f(u.SKYU, ...sh.up); gl.uniform3f(u.SKYD, ...sh.down); gl.uniform3f(u.SKYX, ...sh.across); gl.uniform3f(u.SKYZ, ...sh.toward); gl.uniform3f(u.SKYB, ...sh.upright); gl.uniform3f(u.SUND, ...sh.sun); gl.uniform3f(u.AIRL, ...sh.air); gl.uniform3f(u.NIGHT, ...sh.night); gl.uniform1f(u.SCOT, sh.scot); gl.uniform1fv(u["HZ[0]"], sh.hz); gl.uniform3f(u.ADD, ...sh.add); gl.uniform1f(u.GK, sh.k); gl.uniform1f(u.NEAR, PX.GB_STAGE_ID.near); }
    gl.drawArrays(gl.TRIANGLES, 0, 3); if (lap) lap("shade pass");
    if (mi || !this.mirrorMade) { this.mirrorMade = true; pass(this.fbMirror, this.mirrorProg);   // (drawn once at the opening whatever is in view: the chip makes a program ready at its first drawing, seconds for this one, and the first pond is no place to stop)
      this.bindTex(UNIT.SHADE, this.tShade); this.bindTex(UNIT.SKY, this.tSky); this.bindTex(UNIT.ENV, this.tEnv); this.bindTex(UNIT.BEND, this.tBend);
      { const L = C.lens; gl.uniform4f(u.FARL, L ? PAR.near : 0, L ? L.dNear : 1, L ? L.g : 1, PX.GB_STAGE_ID.far ?? -1); }
      this.bindTex(UNIT.GM, this.gbgl.tA); this.bindTex(UNIT.LUM, this.tAcc); gl.uniform1f(u.LAMPK, this.lampK || 0); this.lampK = 0;
      this.bindTex(UNIT.LEAN, this.tAir); gl.uniform1f(u.AIRON, this.airOn ? 1 : 0); this.airOn = false;   // (the unit the lean's bytes take after it)
      if (mi) { gl.uniform1f(u.WG, mi.wg); gl.uniform1i(u.RAIN, mi.rain); gl.uniform1f(u.BEAT, mi.beat); gl.uniform1i(u.BENT, bent ? 1 : 0);
      gl.uniform1f(u.ROUGH, mi.rough); gl.uniform1f(u.CALM, mi.calm); gl.uniform1f(u.SALT, mi.salt); gl.uniform1f(u.SKYLIT, mi.sky);
      gl.uniform1f(u.LAMPON, PX.off && PX.off.has("lamppaths") ? 0 : this.E.lampOn || 0);
      gl.uniform1f(u.STREAKS, PX.off && PX.off.has("streaks") ? 0 : 1);
      gl.uniform1f(u.ICY, mi.icy ? 1 : 0); gl.uniform1f(u.ICEC, (this.E.lsLast && this.E.lsLast.iceUnder) || 0); gl.uniform1f(u.CAMM, PX.CAM.alongM(this.E.world.camXf)); gl.uniform1f(u.GROUND, PX.GB_STAGE_ID.ground);
      const gs = mi.glit;
      gl.uniform2f(u.DISC_RADII, gs?.radius || 0, gs?.two?.radius || 0);
      gl.uniform3f(u.SUNV, ...(gs ? gs.v : [0, 1, 0])); gl.uniform3f(u.SUNC, ...(gs ? gs.c : [0, 0, 0]));
      gl.uniform3f(u.SUNV2, ...(gs && gs.two ? gs.two.v : [0, 1, 0])); gl.uniform3f(u.SUNC2, ...(gs && gs.two ? gs.two.c : [0, 0, 0])); gl.uniform1f(u.SIG2, gs ? gs.sig2 : 0.01); gl.uniform1f(u.WAVEL, gs ? gs.wavel : 0); }
      gl.drawArrays(gl.TRIANGLES, 0, 3); if (lap) lap("mirror pass"); }
    // laid over the screen, a cell an art pixel: the shade, then the mirrors (premultiplied: what holds nothing leaves the screen as it is)
    this.lays.push(() => { this.over(this.tShade, this.light ? "multiply" : "source-over"); if (mi) this.over(this.tMirror, "source-over", 0, this.tMet); });
  }
  /* One pass's picture t over the screen (within lay): op the 2D stand-in's blending; row0: from this row down; met: the picture's own offsets. */
  over(t, op, row0 = 0, met = null) {
    const gl = this.gl, g = this.g2d, P = this.overProg, u = P.u, S = this.E.S; g.flush(); g.setBlend(op);
    gl.useProgram(P.pr); gl.bindVertexArray(this.noVao); this.bindTex(UNIT.A, t); if (met) this.bindTex(UNIT.SHADE, met);
    gl.uniform4f(u.GRID, this.GS[0] / S, this.GS[1] / S, H * S, this.GS[0]); gl.uniform1i(u.MET, met ? 1 : 0); gl.uniform1f(u.ROW0, row0 * this.GS[1]); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(g.prog); gl.bindVertexArray(g.vao); g.setBlend("source-over");
  }
  /* ---- back to the screen: what the passes made since the last time laid over it, in their order. Each return to the
   * screen on the Pi's tiling chip stores the whole of it out and loads it back, so passes that follow one another
   * (the ground's and the lean; the lamps' and the air's) are all made first and laid in one visit. */
  lay() {
    const L = this.lays; if (!L.length) return; this.lays = [];
    const gl = this.gl, g = this.g2d, S = this.E.S; g.flush();
    { const u = this.offscreen(this.fbShown, W * S, this.GH, this.shownProg); gl.disable(gl.BLEND); gl.uniform4f(u.GRID, this.GS[0] / S, this.GS[1] / S, H * S, this.GS[0]); gl.bindVertexArray(this.noVao); gl.drawArrays(gl.TRIANGLES, 0, 3); this.bindTex(UNIT.SHOWN, this.tShown); }   // (where each of them is laid)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(g.prog); gl.bindVertexArray(g.vao); g.resize(); gl.enable(gl.BLEND);
    g.setBlend(g.blend === "brighten" ? g.st.op : g.blend); g.applyClip(g.clipOn || 0);
    this.E.low(); const st = g.st, op = st.op, al = st.alpha; for (const f of L) f(); st.op = op; st.alpha = al;
  }
  /* ---- the lean (FS_LEAN): o { buf (W x H bytes, the step), lv (8 factors) }, after the ground's
   * passes, once the G-buffer says what each pixel is made of. */
  lean(o) {
    const gl = this.gl, g = this.g2d;
    if (!this.leanProg) { this.leanProg = this.program(FS_LEAN, true); this.tLeanF = this.texture(gl.R8, W, H); this.tLean = this.texture(gl.RGBA8, this.GW, this.GH); this.fbLean = this.fbo(this.tLean);
      gl.useProgram(this.leanProg.pr); gl.uniform1i(this.leanProg.u.LEANF, UNIT.LEAN); gl.useProgram(g.prog); }
    g.flush(); this.upload(this.tLeanF, o.buf, 0, G0 + 2, W - 1, H - 1, gl.RED);
    const u = this.offscreen(this.fbLean, this.GW, this.GH, this.leanProg); this.bindTex(UNIT.GM, this.gbgl.tA); this.bindTex(UNIT.LEAN, this.tLeanF);
    const y0 = G0 + 2, ky = this.GS[1];                // (the ground's rows alone: nothing above them is asked)
    gl.disable(gl.BLEND); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, y0 * ky, this.GW, (H - y0) * ky);
    gl.uniform1fv(u["LV[0]"], o.lv); const cam = this.E.world.camXf * PAR.ground, n = Math.floor(cam / 3000); gl.uniform1f(u.CAMB, cam - n * 3000); gl.uniform2i(u.BLADE, n * 1000, n * 1110); gl.uniform1f(u.GROUND, PX.GB_STAGE_ID.ground);
    gl.bindVertexArray(this.noVao); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
    this.lays.push(() => this.over(this.tLean, "scale", y0));
  }
  /* ---- light.apply on the chip: the lamps' light (the light builder's answer, uploaded when a new one comes) and what the ground
   * they light sends up, worked out per cell into one picture at the art's size (rgb: the light by channel; alpha: its mean, for the tools) and
   * laid over the screen as each lit cell's colour with the light added to it - its own colour (albedo, gbgl) times the
 * light, in linear light (not multiplied into the screen: on black that gives nothing).
   * o: { field (light.js: three groups' { w, h, lum, hue, lit } or null), geo (each group's rows, first row, pace),
   * groupOf (stage -> group), lamps (whether they are on), kk, lampOn, camR }. */
  lamps(o) {
    const gl = this.gl, g = this.g2d, a = G0 + 2, L = o.lamps ? o.lights : []; this.lampK = L.length ? o.kk * this.accK : 0;
    g.flush();
    if (L.length) {
      // every light's quad over what it can reach, its light added into ACC
      const C = PX.CAM, great = this.accF && !(PX.off && PX.off.has("halfpools")) ? L.filter((l) => l.R > GREAT) : [], order = great.length ? [...great, ...L.filter((l) => l.R <= GREAT)] : L;
      let v = this.plv; if (v.length < L.length * 324) v = this.plv = new Float32Array(L.length * 324 * 2);
      let k = 0; const ak = 1 / this.accK;
      for (const l of order) { const [x0, y0, x1, y1] = l.box, own = l.own || [0, 0, -1, -1], st = l.set || [0, 0, -1, -1];   // (st: what it is set in, or w -1: found by VS_PL)
        // (its box with the corners its ball does not reach cut off: light.js boxOf's sums and differences of x and y)
        const [, , , , s0, s1, d0, d1] = l.box, most = Math.min(x1 - x0, y1 - y0) / 2, cut = (c) => Math.max(0, Math.min(most, c)), a0 = cut(s0 - x0 - y0), a1 = cut(x1 - y0 - d1), a2 = cut(x1 + y1 - s1), a3 = cut(d0 - x0 + y1);
        const P8 = [[x0 + a0, y0], [x1 - a1, y0], [x1, y0 + a1], [x1, y1 - a2], [x1 - a2, y1], [x0 + a3, y1], [x0, y1 - a3], [x0, y0 + a0]];
        for (const n of OCT) { const [X, Y] = P8[n];
          v[k++] = X; v[k++] = Y; v[k++] = l.x; v[k++] = l.y; v[k++] = l.z; v[k++] = l.R;
          v[k++] = l.col[0] * l.k * ak; v[k++] = l.col[1] * l.k * ak; v[k++] = l.col[2] * l.k * ak; v[k++] = l.front || 1;
          v[k++] = own[0]; v[k++] = own[1]; v[k++] = own[2]; v[k++] = own[3]; v[k++] = st[0]; v[k++] = st[1]; v[k++] = st[2]; v[k++] = st[3]; } }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.plBuf); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STREAM_DRAW, 0, k); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); const n1 = great.length * OCT.length;
      const into = (fb, w, h, P) => { const u = this.offscreen(fb, w, h, P); gl.uniform4f(u.CAM, C.F, C.D0, C.HC, C.HOR); gl.uniform4f(u.GP, a, PAR.near, PAR.ground, this.E.feetY); if (u.DR) gl.uniform2f(u.DR, W, H); };
      if (n1) { into(this.fbHalf, W / 2, H / 2, this.plhProg); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); gl.bindVertexArray(this.plVao); gl.drawArrays(gl.TRIANGLES, 0, n1); }
      into(this.fbAcc, W, H, this.plProg); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.bindVertexArray(this.plVao); gl.drawArrays(gl.TRIANGLES, n1, k / 18 - n1);
      if (n1) { this.bindTex(UNIT.LUM, this.tHalf); this.bindTex(UNIT.LEAN, this.tWay); into(this.fbAcc, W, H, this.greatProg); gl.bindVertexArray(this.noVao); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      gl.disable(gl.BLEND);
    }
    const u = this.offscreen(this.fbL, this.GW, this.GH, this.lampsProg); gl.bindVertexArray(this.noVao); gl.disable(gl.BLEND);
    this.bindTex(UNIT.LUM, this.tAcc);
    this.bindTex(UNIT.A, this.gbgl.tA); this.bindTex(UNIT.SHADE, this.tShade);   // (its own colours: gbgl target 3, read as gA; the sky's and the sun's light, summed)
    gl.uniform4f(u.GP, a, PAR.near, PAR.ground, this.E.feetY);
    gl.uniform1i(u.LAMPS, L.length ? 1 : 0); gl.uniform1i(u.LIGHT, this.light ? 1 : 0); gl.uniform1f(u.ACCK, this.accK);
    { const C = PX.CAM, m = o.moon2; gl.uniform1i(u.MOON2, m ? 1 : 0); gl.uniform4f(u.CAM, C.F, C.D0, C.HC, C.HOR);
      gl.uniform3f(u.M2V, ...(m ? m.v : [0, 1, 0])); gl.uniform3f(u.M2C, ...(m ? m.c : [0, 0, 0])); }
    gl.uniform1f(u.KK, o.kk); gl.uniform1f(u.LAMPON, o.lampOn); gl.uniform1f(u.CAMR, o.camR);
    gl.uniform1f(u.SGROUND, PX.GB_STAGE_ID.ground);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // laid over: each lit cell's colour with the light added (alpha 1 where there is any, for the tools too)
    this.lays.push(() => this.over(this.tL, "source-over"));
  }
  /* The air lying low (FS_AIR), laid over the picture. o: { M (its density a metre), HM (its scale height, m), drift (m),
   * col (its colour, shown) }. */
  air(o) {
    const gl = this.gl, g = this.g2d, C = PX.CAM, Ls = C.lens; g.flush(); this.airOn = true;
    const u = this.offscreen(this.fbAir, this.GW, this.GH, this.airProg); gl.bindVertexArray(this.noVao); gl.disable(gl.BLEND);
    gl.uniform4f(u.CAM, C.F, C.D0, C.HC, C.HOR); gl.uniform4f(u.LENS, PAR.near, Ls.dNear, Ls.g, G0 + 1);
    gl.uniform4f(u.MIST, o.M, o.HM, o.drift, o.shade ?? 0.35); gl.uniform3f(u.COL, ...o.col); gl.uniform1f(u.FOG, o.fog || 0);
    gl.uniform1i(u.SKYN, o.rows ? 48 : 0); if (o.rows && u["SKYR[0]"]) gl.uniform3fv(u["SKYR[0]"], o.rows);
    gl.uniform1f(u.SWATER, PX.GB_STAGE_ID.water);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.lays.push(() => this.over(this.tAir, "source-over"));
  }
  /* Tools only (slow: it waits for the chip): how much the last lamps or glows pass brightened each art pixel, 0..255 by
   * art pixel (y * W + x), each art pixel's first cell - the light detector's reading (tools/artifacts.js). which: "lamps" or "glows". */
  peekLight(which) {
    const gl = this.gl, px = new Uint8Array(W * H * 4); this.g2d.flush();
    const [SX, SY] = which === "glows" ? [this.E.S, this.E.S] : this.GS, big = SX * SY > 1 ? new Uint8Array(W * H * SX * SY * 4) : px;   // (the glows at the screen's size, the lamps at the G-buffer's: each art pixel's first)
    gl.bindFramebuffer(gl.FRAMEBUFFER, which === "glows" ? this.fbGl : this.fbL); gl.readPixels(0, 0, W * SX, H * SY, gl.RGBA, gl.UNSIGNED_BYTE, big);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.g2d.resize();
    const A = new Uint8Array(W * H); for (let j = 0; j < A.length; j++) A[j] = big[(((j / W) | 0) * SY * W * SX + (j % W) * SX) * 4 + 3]; return A;
  }
  /* A list of quads, each [x0, y0, x1, y1, a (4), b (4)] in art cells, drawn with P (VS_Q). */
  drawQuads(P, list, screen) {
    const gl = this.gl, E = this.E, g = this.g2d, u = P.u; let v = this.qv;
    if (v.length < list.length * 60) v = this.qv = new Float32Array(list.length * 60 * 2);
    let k = 0;
    for (const q of list) for (const [X, Y] of [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[1]], [q[2], q[3]], [q[0], q[3]]]) {
      v[k++] = X; v[k++] = Y; for (let i = 4; i < 12; i++) v[k++] = q[i]; }
    gl.uniform1i(u.SCREEN, screen ? 1 : 0); gl.uniform2f(u.DR, g.W, g.H); gl.uniform1f(u.S, E.S); gl.uniform1f(u.OX, E.ox);
    gl.bindVertexArray(this.qVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.qBuf); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STREAM_DRAW, 0, k); gl.drawArrays(gl.TRIANGLES, 0, k / 10);
  }
  /* ---- engine.flushGlows on the chip: the glows and emitting pixels noted since the last flush summed into a picture at
   * the art's size (over their box only) - how much each pixel is brightened, and the tint added - then laid over the
   * screen as brighten does. q: [x, y, r, colour 0..255, strength, body?]; pq: [x, y, w, h, colour, level]; box [x0, y0, x1, y1]. */
  glows(q, pq, box) {
    const gl = this.gl, g = this.g2d, [x0, y0, x1, y1] = box, list = [];
    for (const [x, y, r, col, s, body = true, z = 0] of q) list.push([Math.max(x0, Math.floor(x - r - 1)), Math.max(y0, Math.floor(y - r - 1)), Math.min(x1, Math.ceil(x + r + 1)) + 1, Math.min(y1, Math.ceil(y + r + 1)) + 1, x, y, r, s, col[0], col[1], col[2], body === "air" ? -1 - z : body ? 0 : 1]);
    for (const [x, y, w, h, col, lv] of pq) list.push([Math.max(x0, x), Math.max(y0, y), Math.min(x1, x + w - 1) + 1, Math.min(y1, y + h - 1) + 1, 0, 0, 0, lv, col[0], col[1], col[2], 2]);
    g.flush();
    const S = this.E.S; gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbGl); gl.viewport(0, 0, W * S, H * S); gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(x0 * S, y0 * S, (x1 - x0 + 1) * S, (y1 - y0 + 1) * S); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(this.glowProg.pr); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    this.drawQuads(this.glowProg, list, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(g.prog); gl.bindVertexArray(g.vao); g.resize(); g.setBlend(g.blend === "brighten" ? g.st.op : g.blend); g.applyClip(g.clipOn || 0);
    this.E.low(); this.layLight(this.tGl, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }
  /* A picture of light at the art's size (alpha: how much brighter, rgb: the tint) laid over a box of the screen: each
   * pixel's colour times (1 + alpha), then the tint added (as engine.brighten). */
  layLight(t, x, y, w, h) {
    const g = this.g2d; g.brightenTex(t, x, y, w, h);
    const st = g.st, op = st.op, al = st.alpha; st.op = "lighter"; st.alpha = 1;
    g.quad(t, false, x, y, w, h, x / W, y / H, (x + w) / W, (y + h) / H, 1, 1, 1, 0, 1, 1, 1, 0); st.op = op; st.alpha = al;
  }
  /* ---- shafts.draw on the chip: each beam a quad, its light added to the screen (lighter). list: [x0, y0, x1, y1, a (4),
   * b (4)] (FS_BEAM's parameters); col: the sun's colour 0..1; te: the cloud beams' dither step. */
  beams(list, col, te) {
    if (!list.length) return;
    const gl = this.gl, g = this.g2d; g.flush();
    gl.useProgram(this.beamProg.pr); gl.uniform3f(this.beamProg.u.COL, col[0], col[1], col[2]); gl.uniform1i(this.beamProg.u.TE, te);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.STENCIL_TEST);
    this.drawQuads(this.beamProg, list, true);
    gl.useProgram(g.prog); gl.bindVertexArray(g.vao); g.setBlend(g.blend === "brighten" ? g.st.op : g.blend); g.applyClip(g.clipOn || 0);
  }
  /* The light builder's answer as two textures, the three groups one above another: each cell's light from the four
   * directions (lum), its hue and whether it or a neighbour is lit (hue + lit). */
  /* The water's slope as a bend of up to two columns per cell, or false when no
   * water moves enough to bend anything (every |slope| under 1/186 rounds to no bend). Each plane of water over its own
   * box, the first listed on top, then the ponds' field over its rows where it slopes at all (it is asked first). */
  bends() {
    const E = this.E, field = E.water && E.water.field, axis = G0 + 3, planes = E.planesNow ? [...E.planesNow].filter((pw) => pw.base !== null) : [];
    const live = (field && field.energy >= 1 / 186) || planes.some((pw) => pw.F && (pw.F.train || pw.F.energy >= 1 / 186)); if (!live) return false;
    const B = this.bendBuf; B.fill(31);
    // (each column its own, as the mirrors are: worked out two columns at a time, a reflection's ripple stepped in twos)
    for (let p = planes.length - 1; p >= 0; p--) { const pw = planes[p], xa = Math.max(0, Math.ceil(pw.x0)), n = Math.ceil(Math.min(W, pw.x1) - xa); if (n <= 0) continue;
      for (let y = Math.max(0, pw.yW); y < Math.min(H, pw.yW + pw.rows); y++) pw.F.bendRow(y - pw.yW, pw.colOf(xa, y), pw.colOf(xa + 1, y) - pw.colOf(xa, y), n, B, y * W + xa, 1, true); }
    if (field) for (let y = axis; y < Math.min(H, axis + 80); y++) { const g0 = E.shadow.gw(0, y); field.bendRow(y - axis, g0, E.shadow.gw(1, y) - g0, W, B, y * W, 1); }
    if (this.timing) { const n = performance.now(); this.timing["bends js"] = (this.timing["bends js"] || 0) + n - this.timing.at; }
    this.upload(this.tBend, B, 0, 0, W - 1, H - 1, true);
    return true;
  }
  /* The wet cells into their texture, over their box only: [x0, y0, x1, y1], or null when there are none. */
  wetTex(sh) {
    const { wl, wv } = sh; let x0 = W, y0 = H, x1 = -1, y1 = -1;
    const grow = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    for (const i of wl) grow(i % W, (i / W) | 0);
    if (x1 < x0) return null;
    const B = this.aBuf; for (let y = y0; y <= y1; y++) B.fill(0, (y * W + x0) * 4, (y * W + x1 + 1) * 4);
    for (let k = 0; k < wl.length; k++) B[wl[k] * 4 + 2] = wv[k];
    this.upload(this.aTex, B, x0, y0, x1, y1);
    return [x0, y0, x1, y1];
  }
}
PX.GPass = GPass;
})(typeof self !== "undefined" ? self : this);
