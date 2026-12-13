/* The passes over the G-buffer, on the graphics chip (Phase 2, R3; TODO.md): what was worked out pixel by pixel on the
 * processor from the processor's copy of the G-buffer (gbuffer.js) and handed to the picture as a full-screen canvas,
 * worked out here by shaders reading the chip's own G-buffer (gbgl.js) and drawn straight into the picture.
 *
 * The passes are drawn offscreen at the G-buffer's size - GS cells an art pixel across and down (gbgl.js) - a
 * fragment a cell, each reading its cell of the G-buffer, into a picture laid over the screen by the 2D stand-in in one
 * quad (premultiplied: a cell holding nothing leaves the screen as it is). Each pass is written in art pixels - a
 * neighbour a pixel off, a march a row at a time - and its fragment works it out on its own lattice of the G-buffer: the
 * cells at the same place within their art pixels (PH), so a pass reads what was drawn at the screen's own grid, as it
 * was drawn, and what it repaints lands where it was (lat: the G-buffer's reads, GF, put on the lattice; at the art's
 * size, the default, a cell an art pixel as before). Nothing is read back. What the processor still decides (where the
 * moving shadows fall: shadow.js lays them; how wet the ground is; the water's slope where it moves) comes as small
 * textures, uploaded over the box they touch.
 *   shadows   (once engine.applyShadows) the moving shadows and the wet ground lit into whatever lies on the ground (or, for
 *             a cloud's shadow on the near layer, on it), from the G-buffer's own colour, as the baked shadows are.
 *   mirrors   (once reflect.pass) in two: the sky as drawn (the sky stage's pictures, again, at the art's size); and each
 *             mirror cell's colour from what its reflected ray meets - a level one's followed up its own column through
 *             the depth, the sky where it points past everything - bent by the water's slope (worked out by the processor,
 *             only when the water moves enough to bend it), laid over by its gloss.
 * The ground's passes (gpass.ground) run right after the ground's part of the G-buffer. (Until 20 Nov the processor had
 * its own copy of each pass, and they were held to these: git history before R5, TODO.md.) */
(function (G) {
"use strict";
const PX = G.PX;
const { W, H, G0, PAR } = PX;
const UNIT = { N: 10, C: 11, Z: 12, A: 13, GM: 14, ENV: 16, SKY: 17, BEND: 18, LUM: 19, CREST: 20, BAND: 21 };   // texture units of the passes (gl2d batches use 0-7, gbgl 0-9 and 15)
const HW = W >> 1;
/* A pass's source put on the G-buffer's lattice (see the head): every read of the G-buffer (and of the lamps' sum, LUM,
 * at its size too) by an art pixel q reads the cell q * GS + PH; the fragment's own art pixel c is gl_FragCoord / GS;
 * APOS(q) is where the lattice's cell of q lies, in art pixels (a continuous place: a ray's start, a cloud's shadow).
 * vertex: a vertex shader's (no fragment: its lattice the first cells). */
function lat(src, [GX, GY], vertex = false) {
  const head = `#define GF(T, Q, L) texelFetch(T, (Q) * GS + PH, L)\n#define APOS(q) ((vec2((q) * GS + PH) + 0.5) / vec2(GS))\nconst ivec2 GS = ivec2(${GX}, ${GY}); ivec2 PH = ivec2(0);\n`;
  let t = src.replace(/^(#version 300 es\n)/, "$1" + head).replace(/texelFetch\((gN|gC|gZ|gA|gM|LUM), /g, "GF($1, ").replace(/vec2\(c\) \+ 0\.5/g, "APOS(c)");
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
uniform vec4 MWG[16];                                       // each material's wet film, as a share of WG (materials.js PX.wetOf), four ids a vector
float mirrorAt(ivec2 c) {                                   // the gloss a cell mirrors with (0: none): flat and glossy, or wet by its material
  if (c.x >= ${W}) return 0.0;
  vec4 n = texelFetch(gN, c, 0); float z = texelFetch(gZ, c, 0).x, m = floor(n.a * 255.0 + 0.5);
  int mi = int(floor(texelFetch(gM, c, 0).a * 255.0 + 0.5)); if (mi == 0 && (m == 1.0 || m == 2.0)) mi = int(m);   // (a picture drawn before every pixel had a material: its gloss 1 stone, 2 brick - materials.js's ids)
  float gg = max(m < 128.0 ? m : 0.0, mi > 0 ? WG * MWG[mi >> 2][mi & 3] : 0.0);   // (a wet slate roof a mirror, a wet brick barely)
  return z != 0.0 && floor(n.g * 255.0 + 0.5) < 60.0 && gg >= 30.0 ? gg : 0.0;
}
` + HASH;
// The dome (TODO C4b, decided 28 Nov): what a mirror's ray finds where the march finds nothing - every ray going back behind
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
// whole height it cost 8.9 ms a frame, by one fragment a column over the whole height 5.5 ms - long loops in few
// fragments leave the chip idle: 7 Dec)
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
// the ground's passes in one, at the art's size, a fragment a cell (rows from the top, as the G-buffer's): the moving shadows and over them the mirrors, one and then the other
const FS_GROUND = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gN, gC, gZ, A, SKY, BEND, CRT;
uniform vec4 GP;
layout(location = 0) out vec4 o; layout(location = 1) out vec4 o2;   // o: the mirrors (premultiplied, over); o2: the shadows - LIGHT 1: the share of each channel kept (multiplied), else their colour (over)
uniform int LIGHT;
float groundPar(float y) { return y <= GP.x ? GP.y : GP.y + (GP.z - GP.y) * (y - GP.x) / (GP.w - GP.x); }
` + MIRROR + `
uniform int SHAD; uniform vec4 SB; uniform vec3 Q, QG, ADD, ZS[8];   /* QG: Q on the level ground (the sun at its own height there) */ uniform float NEAR, WATERG, GK;   // Q: what of the light is left without the direct light, linear; ZS: the air's own light (linear) by stage, the ground's and each land layer's; GK, ADD: the grade
float s2l(float v) { return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4); }
vec3 s2l(vec3 c) { return vec3(s2l(c.r), s2l(c.g), s2l(c.b)); }
float l2s(float v) { return v <= 0.0031308 ? 12.92 * max(0.0, v) : 1.055 * pow(v, 1.0 / 2.4) - 0.055; }
vec3 l2s(vec3 v) { return vec3(l2s(v.r), l2s(v.g), l2s(v.b)); }
// the clouds' shadows (TODO C2, 28 Nov): each pixel placed in the world by the camera (CAM, as the lamps' FS_PL), its ray
// toward the sun followed up to the cloud layer (CLA: its height, the shadow's run sideways and toward the eye a metre of
// height - life.js shadowDir - and the penumbra the sun's disc gives at that height), and the overhead clouds there
// (CLD: each a disc on the cloud layer, its middle across and in depth from the camera, its radius, its own seed for a
// ragged edge: engine.cloudDiscs). A cumulus a kilometre across shades the whole of the ground in view or none of it; its
// edge sweeps across the scene with the wind aloft, a penumbra some metres wide.
uniform vec4 CAM, CLA; uniform int NCL; uniform vec4 CLD[6]; uniform float CLOUDK;
float cloudAt(vec2 q, float par) {
  if (NCL == 0) return 0.0;
  float d = CAM.y / max(1e-4, par), X = (q.x - ${W / 2}.0) * d / CAM.x, Y = CAM.z - (q.y - CAM.w) * d / CAM.x, h = max(0.0, CLA.x - Y);
  vec2 P = vec2(X - h * CLA.y, d + h * CLA.z); float s = 0.0;
  for (int i = 0; i < 6; i++) { if (i >= NCL) break; vec4 k = CLD[i]; vec2 v = P - k.xy; float an = atan(v.y, v.x);
    float r = k.z * (1.0 + 0.1 * sin(an * 3.0 + k.w) + 0.05 * sin(an * 7.0 + 2.3 * k.w));
    s = max(s, clamp((r - length(v)) / CLA.w + 0.5, 0.0, 1.0)); }
  return s;
}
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
    // one-row step of the ridge laid a band five pixels wide with a ruler-straight edge on a tree at dawn - 6 Dec)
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
// the sky shut out where something stands on the ground (TODO C2: ambient occlusion from the depth, in place of a painted
// oval at each thing's foot - the critic's pancakes, 8 #6): of a few places above and beside a ground pixel, the share
// held by something standing up (not lying on its own row) at about the pixel's own distance (from 2 m nearer to 0.6 m
// further: its foot is there), the nearer places counting more; at most AOK of the sky
uniform float AOK;
float ssao(ivec2 c, float zp) {
  float dp = CAM.y / zp, occ = 0.0, tot = 0.0;
  const ivec2 OFF[12] = ivec2[12](ivec2(0, -1), ivec2(0, -2), ivec2(0, -4), ivec2(0, -7), ivec2(-2, -1), ivec2(2, -1), ivec2(-3, -3), ivec2(3, -3), ivec2(-5, -2), ivec2(5, -2), ivec2(-2, -5), ivec2(2, -5));
  for (int k = 0; k < 12; k++) { ivec2 q = c + OFF[k]; float w = 1.0 / (1.0 + length(vec2(OFF[k])) / 3.0); tot += w;
    if (q.x < 0 || q.y < 0 || q.x >= ${W}) continue; vec4 zq = texelFetch(gZ, q, 0); if (zq.x <= 0.0 || abs(zq.x - groundPar(float(q.y) + 0.5)) <= 0.02) continue;
    float dq = CAM.y / zq.x; if (dq > dp - 2.0 && dq < dp + 0.6) occ += w; }
  return clamp(occ / tot * 1.6, 0.0, 1.0) * AOK;
}
// the moving shadows: A.r the moving shadows on the ground, A.b the wet; and the clouds', and the sky shut out (ssao)
vec4 shadowAt(ivec2 c) {
  bool inB = SHAD != 0 && float(c.x) >= SB.x && float(c.x) <= SB.z && float(c.y) >= SB.y && float(c.y) <= SB.w;
  vec4 a = inB ? texelFetch(A, c, 0) * 255.0 : vec4(0.0);
  vec4 col = texelFetch(gC, c, 0); if (col.a <= 0.0) return vec4(0.0);   // (its colour not known)
  if (floor(texelFetch(gN, c, 0).a * 255.0 + 0.5) == WATERG) return vec4(0.0);   // (open water: what it shows is its mirror, laid after)
  vec4 z = texelFetch(gZ, c, 0);
  bool lies = abs(z.x - groundPar(float(c.y) + 0.5)) <= 0.02;    // lying on the ground at its row
  int st = int(z.y + 0.5); bool land = !lies && st >= 0 && st < 8 && (PACE[st] > 0.0 || abs(z.y - NEAR) < 0.5);   // a land layer's own pixel (the near layer's always: the clouds')
  // a thing standing on the ground (a sheep, a bush, a house: its foot's row known) stands in the land's shade where its foot
  // does - a hill's shadow at a low sun took the ground and left the sheep in it sunlit (the critic, 5 Dec, 31)
  bool stands = !lies && !land && abs(z.y - GSTAGE) < 0.5 && z.z >= 0.0;
  if (!land && !lies && !stands) return vec4(0.0);
  if (stands) { float fy = z.z + 0.5, hz2 = 1.0 - sunPast(vec2(APOS(c).x, fy), groundPar(fy)); if (hz2 <= 0.0) return vec4(0.0);
    float was2 = z.w / 255.0, t2 = max(was2, hz2); if (t2 <= was2) return vec4(0.0);
    vec3 k0s = 1.0 - was2 * (1.0 - Q), k1s = (1.0 - t2) * (1.0 - Q) + Q, zzs = ZS[clamp(st, 0, 7)], cvs = floor(col.rgb * 255.0 + 0.5);
    vec3 Ls = s2l(clamp((cvs - ADD * 255.0) / (GK * 255.0), 0.0, 1.0)), sfs = max(Ls - zzs, 0.0), nvs = (l2s(sfs * k1s / k0s + zzs) * GK + ADD) * 255.0;
    vec3 ncs = clamp(min(cvs, floor(nvs + 0.5)), 0.0, 255.0);
    return LIGHT == 1 ? vec4(ncs / max(cvs, vec3(1.0)), 1.0) : vec4(ncs / 255.0, 1.0); }
  float cl = NCL > 0 && z.x > 0.0 && (lies || abs(z.y - NEAR) < 0.5) ? cloudAt(APOS(c), z.x) : 0.0;   // (the clouds' shadows on the ground and the near layer)
  float hz = z.x > 0.0 ? 1.0 - sunPast(APOS(c), z.x) : 0.0;      // the land behind (in the same steps)
  // (smoothly: its edge fades, no steps and no dither - shadow.js shadeLevel)
  float kept = 1.0 - (1.0 - cl * CLOUDK) * (1.0 - hz);
  cl = kept * 255.0;
  bool up = land;
  if (up && cl <= 0.0) return vec4(0.0);
  float v = up ? cl : max(a.r, cl), dk = up ? 0.0 : a.b / 255.0;
  float was = z.w / 255.0, t = max(was, v / 255.0), ao = up ? 0.0 : ssao(c, z.x);   // (smoothly, as the shadows)
  if (t <= was && dk <= 0.0 && ao <= 0.0) return vec4(0.0);
  // in linear light, as lighting.js lightBase: the shown colour back to the surface's light (the grade and the air's own light
  // taken off), the direct light's share that the shadow keeps off taken out of it, and shown again
  // (k: the light that arrives against the whole - the direct share by what of it arrives, the sky's by what of the sky is
  // seen: a moving thing's contact shuts some out, ao)
  vec3 Qc = lies ? QG : Q;   // (on the level ground the sun's share at its own height)
  vec3 k0 = 1.0 - was * (1.0 - Qc), k1 = (1.0 - t) * (1.0 - Qc) + Qc * (1.0 - ao), zz = ZS[clamp(st, 0, 7)], cv = floor(col.rgb * 255.0 + 0.5);
  vec3 L = s2l(clamp((cv - ADD * 255.0) / (GK * 255.0), 0.0, 1.0)), surf = max(L - zz, 0.0);
  vec3 nv = (l2s(surf * k1 / k0 * (up ? 1.0 : 1.0 - dk) + zz) * GK + ADD) * 255.0;
  // (never lighter than it was: a colour below the air's light came out brighter in "shade" - a cloud's shadow on
  // Tidewatch's dark sand cliff was a pale panel)
  vec3 nc = clamp(min(cv, floor(nv + 0.5)), 0.0, 255.0);
  // (LIGHT: what the shade does to the light - the share kept, channel by channel - laid on the picture by multiplying, so
  // the picture's own pixels, at the screen's grid, stay as drawn; else the shaded colour itself, laid over)
  return LIGHT == 1 ? vec4(cv.r > 0.5 ? nc.r / cv.r : 1.0, cv.g > 0.5 ? nc.g / cv.g : 1.0, cv.b > 0.5 ? nc.b / cv.b : 1.0, 1.0) : vec4(nc / 255.0, 1.0);
}
uniform int MIR, RAIN, BENT; uniform float BEAT, ROUGH, CALM, SALT, ICE, ICY, GROUND;
// the mirrors, step 2: what lands on a mirror cell, or the sky beyond; how much by its gloss (premultiplied; 0: none)
uniform highp sampler2D ENVM;                             // the dome (FS_ENV)
// what lies round the camera in a direction (across, up, away): the dome's texel there (FS_ENV's rows and columns)
vec3 dome(vec3 d) {
  d = normalize(d); float az = atan(d.x, d.z), el = asin(clamp(d.y, -1.0, 1.0)) * 57.29578;
  float u = clamp(32.0 + az / 3.14159265 * 32.0, 0.0, 63.0);
  float v = el >= 8.0 ? (90.0 - el) / 82.0 * 12.0 : el >= -2.0 ? 12.0 + (8.0 - el) / 10.0 * 8.0 : 20.0 + min(1.0, (-2.0 - el) / 30.0) * 11.99;
  return texelFetch(ENVM, ivec2(int(u), 31 - clamp(int(v), 0, 31)), 0).rgb;
}
uniform float METALG, GLASSG;                             // the metal's and glass's gloss
// One rule for every gloss. The view ray through row y falls atan((y - horizon) / F) below the horizon (the one camera,
// camera.js CAM; for a level surface the horizon of the land's plane, row GV), whatever the depth; with the pixel's own facing (the G-buffer's normal) that gives the angle of incidence, and how much is
// reflected is Fresnel's (Schlick: a few percent for water, ice, glass and a wet film looked at square on, nearly all at a
// grazing look; metal much more), times the material's smoothness (its gloss byte: what a rough surface blurs away).
// What is reflected is what the reflected ray meets: a level surface - water, ice, or a wet gloss lying on the ground -
// mirrors the world about its plane (marchLevel below); anything else faces out toward us more or less
// (a wall's bricks, a rock's face, a pane: their pixels' normals all have us in front of them), so its ray comes back out
// toward the eye and meets what is behind the camera - the dome, FS_ENV; brick never mirrors
// brick. Only a ray going on away from us is followed across the screen to the first surface at or before its depth. Only liquid water ripples (the wave field's bend, a
// ruffle tipping rows to the sky, the calm): ice, wet stone, glass and metal are still. (Wet bricks each mirrored a fleck
// of the ground's horizon and flickered with the lakes' ruffle; the strength was a "more when far" stand-in: 25 Nov.)
// A level mirror (water, ice, a wet film on the ground) shows what its reflected ray meets (TODO C4, 28 Nov). The ray from
// the eye to the cell turned about the level plane through the cell keeps the cell's column (x / z is the same all along
// it), so it is followed up that column a row at a time: at each row its depth is known exactly, and the first surface it
// passes behind there - beyond the mirror itself, crossed between this row and the last or within a hand of it - is what
// the mirror shows; past every surface, the open sky where the ray points. The level is the land's: the ground's plane
// (its rows linear in pace, vanishing at row GV, the camera's grade - camera.js CAM) gives the eye's height above it and
// the row its horizon is at; a sheet of open water (the sea, a mere) lies on that plane at its row, not on its card.
// (Until 28 Nov a scatter: every cell above a mirror thrown down to where the mirror shows it about its foot row, the
// gaps marched. A thing nearer than the water - on the beach before the sea - was thrown into the sea too: sand-coloured
// ladders, critic 8 #18; and a pond under trees, the crowns not over it, took the sky: critic 5 #12.)
// a surface's depth as drawn - its picture's, its relief taken back out (gbgl.js puts each pixel's relief into its depth):
// what a mirror's ray is held to. A crown's dome bulging toward the eye let the ray slip past half of it, and a tree's
// reflection in a pond broke into blocks (the maker's TV photo, 5 Dec)
float drawnZ(ivec2 q, float z) { return z * max(0.25, 1.0 - (floor(texelFetch(gN, q, 0).b * 255.0 + 0.5) - 128.0) * 0.5 / CAM.x); }
float planeGV() { return GP.x - GP.y * (GP.w - GP.x) / (GP.z - GP.y); }   // the row the ground's plane vanishes at
// the sky where a reflected ray of rise ry points: on the screen, as drawn; above it, the dome
vec3 skyAlong(int x, float ry) {
  float GV = planeGV(), F = CAM.x, sy = floor(GV - ry * F);
  if (sy < 0.0) return dome(vec3((float(x) + 0.5 - ${W / 2}.0) / F, ry, 1.0));
  vec4 sk = texelFetch(SKY, ivec2(x, int(sy)), 0);
  return sk.a > 0.0 ? sk.rgb / sk.a : dome(vec3((float(x) + 0.5 - ${W / 2}.0) / F, ry, 1.0));
}
// returns the colour (a: 1 found) and in h the height of what it found above the plane, in rows (the sky: 0); in skyc the
// sky the ray points at (what shows between the strokes when open water breaks what it mirrors)
float gotMat = 0.0;   // (what the last march met: its material byte - a lamp's 254, its own light 255)
int gotRow = -1; float gotDR = 0.0;   // (and the row it met it on, and the water's distance over the thing's there)
vec4 marchLevel(int x, int y, float zc, float tilt, out float h, out vec3 skyc) {
  gotMat = 0.0; gotRow = -1;
  float GV = planeGV(), F = CAM.x, Hc = (GP.w - GV) * CAM.y / (F * GP.z), yc = float(y) + 0.5;
  float d = CAM.y / max(1e-4, zc), Ph = Hc - (yc - GV) * d / F;      // the cell's distance and its height above the plane
  float ry = (Hc - Ph) / d + tilt, zp = d;                           // the reflected ray's rise a metre outward (tilt: a ripple's)
  h = 0.0; skyc = skyAlong(x, ry);
  for (int yr = y - 1; yr >= 0; yr--) {
    float den = float(yr) + 0.5 - GV + ry * F; if (den <= 0.0) break;   // (beyond this row the ray has gone to the sky)
    float zr = F * (Hc - Ph + ry * d) / den;                        // its depth where it crosses this row
    vec4 zq = texelFetch(gZ, ivec2(x, yr), 0); if (zq.x <= 0.0) { zp = zr; continue; }
    float dq = CAM.y / drawnZ(ivec2(x, yr), zq.x);
    vec4 nq = texelFetch(gN, ivec2(x, yr), 0); float mq = floor(nq.a * 255.0 + 0.5);
    if ((mq == WATERG || mq == ICE) && floor(nq.g * 255.0 + 0.5) < 60.0) { zp = zr; continue; }   // (other water lying level: the rising ray passes over it - a mere on its card is not a wall)
    if (dq > d + 0.5 && zr >= dq && (zp < dq || zr - dq < max(1.5, 0.06 * dq))) {
      vec4 cc = texelFetch(gC, ivec2(x, yr), 0); if (cc.a <= 0.0) { zp = zr; continue; }   // (its colour not known: seen past)
      h = ry * (zr - d) * F / zr; gotMat = mq; gotRow = yr; gotDR = d / dq; return vec4(cc.rgb, 1.0); }
    zp = zr;
  }
  return vec4(skyc, 1.0);
}
// The sun's or moon's highlight on every gloss (TODO C4, C4b, 28 Nov): a surface is a crowd of tiny facets, and a facet
// sends the light to the eye when its normal is the half-vector between the light and the eye. How often a facet is tilted
// that far from the surface's own facing is a slope distribution, exp(-tan^2 / sigma^2) (Cox and Munk 1954 for water,
// sigma^2 = 0.003 + 0.00512 U with the wind; Beckmann's for the rest, sigma^2 by how rough): so a low sun lays a long broken
// path on the water under it, a high one none in view (it would lie far below the frame), a calm sea draws it in tight and a
// windy one scatters it wide; a wet stone, a pane or a metal fitting glints where it faces the half-vector. SUNV: toward
// the light, across, up, away (its side as the sky is painted - sky.js skyXY - its height as it stands); SUNC its colour,
// 0 for none; SIG2 the water's spread now; GLB the moment (a glint is brief: speed <-> degree). nU the surface's facing and
// v the look (eye to point), both across, up, away; dens how many facets a cell holds.
// SUNV2, SUNC2: a second moon's, by night (TODO D1: the rose moon's own small path beside the moon's).
uniform vec3 SUNV, SUNC, SUNV2, SUNC2; uniform float SIG2, GLB;
vec4 glint1(ivec2 c, vec3 nU, vec3 v, float s2, float dens, vec3 LV, vec3 LC, int salt) {
  if (LC.r + LC.g + LC.b <= 0.0 || dot(LV, nU) <= 0.0) return vec4(0.0);
  vec3 h = normalize(LV - v); float ch = dot(h, nU); if (ch <= 0.05) return vec4(0.0);
  float t2 = (1.0 - ch * ch) / (ch * ch), p = exp(-t2 / s2);
  // each cell its own beat, out of step with its neighbours: a glint swells and fades over its beat (a third of a second)
  // rather than the whole glitter drawn afresh at once five times a second - a moonlit pond read as boiling static
  // (pw motion, 1 Dec, after the maker's "Flicker" photos)
  float ph = hash2(c.x, c.y, salt + 7), bt = GLB + ph; int b = int(floor(bt)); float env = sin(3.14159 * fract(bt));
  return hash2(c.x * 3 + b, c.y, salt) < dens * p ? vec4(LC * env, env) : vec4(0.0);
}
// A lamp's path on the water (6 Dec; the vista critic 34 and the road's 51: a canal and a mere at night a black bar under
// lit windows): the same facets as the sun's and the moon's glitter (Cox and Munk), for a light at its own place - LLP: its
// place on the screen (x, y), its pace, its strength; LLC its colour - so each lit window, lantern or lamp is drawn out
// down the water below it, tight on calm water and broad in a wind, each row trembling on its own beat.
uniform vec4 LLP[12]; uniform vec3 LLC[12]; uniform int NLL; uniform float LAMPON; uniform float STREAKS;
vec3 lampPaths(ivec2 c, float zm, float s2) {
  if (NLL == 0) return vec3(0.0);
  float F = CAM.x, GV = planeGV(), Hc = (GP.w - GV) * CAM.y / (F * GP.z), d = CAM.y / max(1e-4, zm);
  vec3 P = vec3((float(c.x) + 0.5 - ${W / 2}.0) * d / F, 0.0, d), v = normalize(P - vec3(0.0, Hc, 0.0)), acc = vec3(0.0);
  for (int i = 0; i < 12; i++) { if (i >= NLL) break; vec4 lp = LLP[i]; float dl = CAM.y / max(1e-4, lp.z);
    vec3 L = vec3((lp.x - ${W / 2}.0) * dl / F, Hc - (lp.y - GV) * dl / F, dl); if (L.y <= 1.0 || dl < d * 0.98) continue;   // (a light at the water itself - a wisp - lays no path: its geometry is a smear)   // (above the water, beyond the cell: the light the water holds is behind it)
    vec3 LV = normalize(L - P), h = normalize(LV - v); float ch = h.y; if (ch <= 0.05) continue;
    float t2 = (1.0 - ch * ch) / (ch * ch), pr = exp(-t2 / s2);
    float tr = 0.55 + 0.45 * sin(BEAT * 2.3 + hash01(c.y * 7 + i, 871) * 6.283);   // (each row trembling on its own beat)
    acc += LLC[i] * min(1.2, pr * lp.w * tr); }
  return acc;
}
vec4 glint(ivec2 c, vec3 nU, vec3 v, float s2, float dens) {
  vec4 a = glint1(c, nU, v, s2, dens, SUNV, SUNC, 4411); if (a.a > 0.0) return a;
  return glint1(c, nU, v, s2, dens, SUNV2, SUNC2, 4417);
}
vec4 mirrorCol(ivec2 c) {
  if (MIR == 0) return vec4(0.0);
  // (each cell its own, every frame: worked out two columns at a time, a pair shared one march - what a mirror showed
  // stepped in twos and jumped as a thing in front of it moved across a pair: the maker, 5 Dec, "everything needs to be single
  // pixels every frame")
  int xe = c.x, y = c.y; ivec2 ce = ivec2(xe, y);
  float g = mirrorAt(ce); if (g <= 0.0) return vec4(0.0);
  // (rain does not punch holes in the mirror: in photographs of rain on still water the mirror holds - dark under trees,
  // pale where it holds the sky - and the drops show as rings, small flattened ellipses catching the sky, crowded and
  // small far off, larger near: the wave field's rings, each where a drop lands (fx.js, engine.dropLands). Until 28 Nov a
  // share of its cells went to the water's own dark: salt and pepper.)
  vec4 zc = texelFetch(gZ, ce, 0), nn = texelFetch(gN, c, 0);
  float nx0 = floor(nn.r * 255.0 + 0.5) / 127.5 - 1.0, ny0 = floor(nn.g * 255.0 + 0.5) / 127.5 - 1.0;
  vec3 n = normalize(vec3(nx0, ny0, sqrt(max(0.0, 1.0 - nx0 * nx0 - ny0 * ny0))));   // (z from x, y: z's byte is the relief, normals.js)
  bool water = g == WATERG, ice = g == ICE || (ICY > 0.5 && abs(zc.y - GROUND) < 0.5), metal = g == METALG;
  bool lying = abs(zc.y - GROUND) < 0.5 && abs(zc.x - groundPar(float(y) + 0.5)) <= 0.02, lvl = water || ice || lying;
  // the look, eye to the point (x right, y down the screen, z toward the eye): the one camera (camera.js CAM); a level
  // surface's by the land's plane (its horizon row GV)
  vec3 dv = normalize(vec3((float(c.x) + 0.5 - ${W / 2}.0) / CAM.x, (float(y) + 0.5 - (lvl ? planeGV() : CAM.w)) / CAM.x, -1.0));
  if (lvl) n = vec3(0.0, -1.0, 0.0);                         // (a level surface faces straight up: a facing drawn tipped toward us - a ford, lily pads - is its paint's, not its plane's)
  float cosT = clamp(dot(n, -dv), 0.0, 1.0);
  float F0 = metal ? 0.6 : g == GLASSG ? 0.04 : 0.02, F = F0 + (1.0 - F0) * pow(1.0 - cosT, 5.0);
  // (how smooth: a level sheet of water or ice is a whole mirror - its gloss byte is for what lies on it; ruffled water
  // breaks up what it mirrors - the tilts below - and loses a little of it to its own churn)
  float k = min(0.96, F * (lvl && (water || ice) ? 1.0 : g / 127.0) * (water && !ice ? 0.85 + 0.15 * CALM : 1.0));
  if (k < 0.04) return vec4(0.0);
  // the sun's or moon's highlight, where its light reaches (the baked shade under half): light added to what the mirror
  // shows. (It took the mirror's place: at dusk in fog the light's colour is nearly black, so each glint along the
  // glitter's path was a dark hole in the mirror, moving with the glitter's beat - a fen's water came apart into black
  // strokes, the maker's TV photos, 1 Dec.)
  vec3 glc = vec3(0.0);
  if (zc.w < 128.0) {
    vec3 nU = vec3(n.x, -n.y, -n.z), vU = vec3(dv.x, -dv.y, -dv.z);
    vec4 gl = glint(c, nU, vU, water && !ice ? SIG2 : ice ? 0.006 : lvl ? 0.02 : metal || g == GLASSG ? 0.01 : 0.02, water && !ice ? 0.45 : 0.5 * min(1.0, g / 64.0));
    glc = gl.rgb * gl.a; }
  vec3 col;
  if (!lvl) {                            // a facet on something standing: follow the reflected ray
    vec3 r = normalize(reflect(dv, n)); float L = max(abs(r.x), abs(r.y));
    vec3 rU = vec3(r.x, -r.y, -r.z);                         // (across, up, away)
    if (r.z > 0.0) col = dome(rU);                           // back out toward the eye (a wall's facets face us: nearly all): what is behind us
    else if (L < 0.25) return glc.r + glc.g + glc.b > 0.0 ? vec4(glc, 1.0) : vec4(0.0);   // (straight into what stands behind it, at its own place: itself)
    else {
      vec2 st = r.xy / L, p = vec2(float(c.x) + 0.5, float(y) + 0.5); bool got = false;
      for (int k2 = 1; k2 <= 48; k2++) { p += st; ivec2 q = ivec2(floor(p)); if (q.x < 0 || q.y < 0 || q.x >= ${W} || q.y >= ${H}) break;
        vec4 zk = texelFetch(gZ, q, 0);
        if (zk.x == 0.0) { vec4 sk = texelFetch(SKY, q, 0); if (sk.a > 0.0) { col = sk.rgb / sk.a; got = true; } break; }   // the open sky
        if (drawnZ(q, zk.x) >= drawnZ(ce, zc.x) - 0.004) { vec4 cc = texelFetch(gC, q, 0); if (cc.a > 0.0) { col = cc.rgb; got = true; } break; } }   // a surface at or before it
      if (!got) col = dome(rU);                              // (off the screen or past everything: the dome)
    }
  } else {                                                   // a level surface: the world mirrored about its plane
    int bx = water && !ice && BENT == 1 ? (int(floor(texelFetch(BEND, ce, 0).r * 255.0 + 0.5)) & 7) - 2 : 0;   // (the low three bits: the bend; the rest the surface's mark)
    int xd = xe + bx >= 0 && xe + bx < ${W} ? xe + bx : xe;
    bool off = water && abs(zc.y - GROUND) >= 0.5;            // open water lying off (the sea, a mere: not a pond on the ground)
    float GV = planeGV(), zm = off && float(y) + 0.5 > GV + 0.5 ? (float(y) + 0.5 - GV) / (GP.w - GV) * GP.z : zc.x;   // (lying off: on the plane at its row)
    // liquid water is never quite still: each row tipped a little (a row of ripple: the mirror's rows broken sideways and
    // a light drawn out into a streak), and a ruffle now and then tips a row far enough to catch the sky higher up. Each
    // eases from one beat's tilt to the next (BEAT runs on: 1.6 a second) and a ruffle swells and dies over two seconds:
    // the mirrored rows slide as ripples do. (Until 1 Dec each beat drew a new tilt at once: a row under a moonlit sky
    // flipped between the dark bank and the bright sky 1.6 times a second - the maker's TV photos, Greenmere at 7 pm.)
    float tilt = 0.0;
    if (water && !ice) { int b0 = int(floor(BEAT)); float fb = smoothstep(0.0, 1.0, fract(BEAT));
      tilt = (mix(hash01(y * 3 + b0 % 5, 863), hash01(y * 3 + (b0 + 1) % 5, 863), fb) - 0.5) * (1.6 + 6.0 * ROUGH) / CAM.x;
      if (ROUGH > 0.05) { float rb = BEAT * 0.3; int r0 = int(floor(rb)); float fr = smoothstep(0.0, 1.0, fract(rb));
        float a0 = hash01(y * 5 + r0 % 7, 861) < ROUGH * 0.45 ? 5.0 + floor(hash01(y, r0) * 14.0) : 0.0;
        float a1 = hash01(y * 5 + (r0 + 1) % 7, 861) < ROUGH * 0.45 ? 5.0 + floor(hash01(y, r0 + 1) * 14.0) : 0.0;
        tilt += mix(a0, a1, fr) * (1.0 + 3.0 * ROUGH) / CAM.x; } }
    float hr; vec3 skyc; vec4 mm = marchLevel(xd, y, zm, tilt, hr, skyc);
    if (mm.a <= 0.0) return glc.r + glc.g + glc.b > 0.0 ? vec4(glc, 1.0) : vec4(0.0);
    // open water breaks what it mirrors into strokes, the higher the mirrored thing stands the fewer (a whole mirrored
    // island read as a spinning top: the audit's cones, the critic's saucer); between the strokes the sky it stands in
    // front of, mirrored - not the water's own colour, which waits under the mirror nearly black (a fen's far bank at
    // dusk in fog came apart into black rows shifting with the ripples: the maker's TV photos, 1 Dec)
    // (by how rough it is: a calm canal holds the whole city upside down, its lit windows in it; broken by height alone, a
    // still canal before a waterfront showed four rows of sky in five - at night a black canal under lit windows: the
    // vista critic, 5 Dec, 34; each column its own)
    col = off && hr > 1.0 && hash01(xe * 7 + y * 131, 977) < clamp((0.08 + hr * 0.045) * (0.2 + 0.8 * ROUGH), 0.0, 0.8) ? skyc : mm.rgb;
    if (water && !ice) glc += lampPaths(c, zm, max(SIG2, 0.004) * 2.0);
    // what glows - a lit window, a lamp's glass - drawn out down the water by the ripples: the facets tipped a little each
    // way show it from rows above and below its mirror point, and only a light is bright enough to show so (by night)
    // A facet tipped by dt meets what the level ray met a few rows up or down the same column: on a standing surface at
    // distance dq, seen from water at d, the meeting row moves by -F dt (1 - d / dq) - so each tipped facet is read there,
    // on the thing itself (four marches a water pixel cost 7 ms a frame at night on the Pi: pw perf cost streaks, 13 Dec)
    if (water && !ice && LAMPON > 0.2 && STREAKS > 0.5 && gotRow >= 0) { int r0 = gotRow; float sc = -CAM.x * (1.0 - gotDR);
      for (int k = 1; k <= 4; k++) { float tk = (k % 2 == 1 ? -1.0 : 1.0) * float((k + 1) / 2) * (1.2 + 3.0 * ROUGH) / CAM.x, tr = 0.5 + 0.5 * sin(BEAT * 2.1 + hash01(y * 5 + k, 873) * 6.283);
        int yk = r0 + int(floor(sc * tk + 0.5)); if (yk < 0 || yk >= y) continue;
        ivec2 q = ivec2(xd, yk); if (floor(texelFetch(gN, q, 0).a * 255.0 + 0.5) < 254.0 || texelFetch(gZ, q, 0).x <= 0.0) continue;
        vec4 cc = texelFetch(gC, q, 0); if (cc.a > 0.0) glc += cc.rgb * LAMPON * tr * (k <= 2 ? 0.55 : 0.3); } }
  }
  // what the mirror shows is darker than the thing itself and takes the colour of what mirrors it (the water's own, wet
  // stone's): seen in it, not pasted over it (mirrored whole, the pale sky washed every pond to a flat pale pill)
  vec3 own = texelFetch(gC, c, 0).rgb; float hi = max(max(own.r, own.g), max(own.b, 0.06));
  // (lightly: in photographs a calm lake mirrors the far hills at nearly their own colour and brightness, a little darker -
  // references/photos/lake-reflection--*; Fresnel already takes its share. 35% toward the water's colour and 0.92 on top
  // left a mere at the horizon half as bright as the sky over it: critic 8 #10, ruler bands not taking the sky)
  col = col * mix(vec3(1.0), own / hi, 0.15) * 0.97;
  k = floor(k * 255.0 + 0.5) / 255.0; vec3 o = floor(col * 255.0 + 0.5) / 255.0 * k;
  if (glc.r + glc.g + glc.b > 0.0) return vec4(min(vec3(1.0), o + glc), 1.0);   // (as bright as the glint over the mirror: it was opaque before too)
  return vec4(o, k);
}
// the water's own surface (the wave field's crests catching the sky, its troughs a little darker: lakes.js), laid over
// what the water shows - and only where the G-buffer says it is the water: drawn over the screen after the mirror, the
// marks lay on whatever stood in the water too (a cattail's stem, a stilt house's legs), a dark pattern running over
// them with the waves (the maker's TV film, 5 Dec)
uniform vec4 MKL, MKF, MKD;
vec4 marked(ivec2 c, vec4 m) { if (BENT != 1) return m; float mk = floor(floor(texelFetch(BEND, c, 0).r * 255.0 + 0.5) / 8.0); if (mk <= 0.0 || mirrorAt(c) <= 0.0) return m;
  vec4 q = mk == 1.0 ? MKL : mk == 2.0 ? MKF : MKD; return vec4(q.rgb * q.a, q.a) + m * (1.0 - q.a); }
void main() { ivec2 c = ivec2(gl_FragCoord.xy); vec4 s = shadowAt(c), m = marked(c, mirrorCol(c));
  if (LIGHT == 1) { o = m; o2 = s; } else { o = m + s * (1.0 - m.a); o2 = vec4(0.0); } }`;

// ---- the lamps (TODO C2, 28 Nov): each a point in the world, lit per pixel. FS_PL draws one quad a light over the
// pixels it can reach, adding into a float picture (ACC) the light that arrives at each: the pixel and the light placed by
// the one camera (PX.CAM: the G-buffer's depth is the pace, its distance D0 / pace - each pixel's own, its relief in it: gbgl.js), the light thinning as the square of the distance (I / (r^2 + r0^2), r0 the source's
// own size), turned by the facing (N.L, wrapped a little past the terminator for what comes back off the ground and walls near
// it), and its shadow found by marching the depth from the pixel toward the light (Bend Studio's screen-space shadows):
// a surface nearer than the ray by more than a hand and less than THICK metres blocks it. A dome of leaves stands nearer
// than the chord between two of its points, so a lantern hung in a crown lights the leaves round it and not through it;
// a flat wall lies along its own chord, so a window lights its own wall. The light's holder (own) does not block it.
// Every light has a direction (29 Nov, the maker: a lit window throws its light out into the street, not across the wall
// beside it). What gives it one is what it is set in: a window or a door is an opening in a wall with the lit room behind
// it - light leaves only through the opening, as from a diffuse aperture, by the cosine of its angle from the wall's
// facing (Lambert), none along the wall itself and none behind it; a flame or a lamp standing free in the air has
// nothing round it and shines every way. So each light finds, once (here, per light), how much of the ring round it is a
// surface at its own depth - the wall it is set in (its holder, a traveler's body, is not) - and that surface's facing
// (a light found in the land brings this from its own picture, d: regions.js lampSources - the screen cannot see round a
// window hidden behind a house, or tell sky above the eaves from open air round a flame):
// E.xyz the facing, E.w how far it is set in one (0 free .. 1 an opening in a plane). FS_PL lights by it: the same light
// sent into the half-space in front, I = 2 cos theta of what it was all round (not a rule for windows: what holds a light
// decides it).
const VS_PL = `#version 300 es
precision highp float; precision highp int;
in vec2 p; in vec4 a, b, c, d;   // d: what it is set in, from its own picture (regions.js lampSources), or w < 0: found here
uniform vec2 DR;
uniform highp sampler2D gN, gZ;
uniform vec4 CAM;
flat out vec4 A, B, O, E;
float btv(float v) { return floor(v * 255.0 + 0.5); }
void main() { A = a; B = b; O = c;
  gl_Position = vec4(p.x / DR.x * 2.0 - 1.0, p.y / DR.y * 2.0 - 1.0, 0.0, 1.0);
  if (d.w >= 0.0) { E = d; return; }
  float dL = CAM.y / max(1e-4, a.z), hit = 0.0, seen = 0.0; vec3 n = vec3(0.0);
  for (int k = 0; k < 12; k++) { float t = float(k) * 0.5236; vec2 q = a.xy + vec2(cos(t), sin(t)) * 4.0; ivec2 qi = ivec2(floor(q));
    if (qi.x < 0 || qi.y < 0 || qi.x >= ${W} || qi.y >= ${H}) continue;
    if (c.z > c.x && q.x >= c.x && q.x <= c.z && q.y >= c.y && q.y <= c.w) continue;   // (its holder)
    // (what stands nearer than it hides what is round it - a house in front of a window: it says nothing; open air is what
    // lies behind it at that place, the sky or the land beyond)
    // (a surface it is set in may lean in the depth - the land layers' depth runs by row - so only what is clearly in front,
    // a building's depth or more, is another thing)
    vec4 z = texelFetch(gZ, qi, 0); float dq = z.x > 0.0 ? CAM.y / z.x : 1e9, tol = 0.6 + 0.03 * dL;
    if (dq < dL - 3.0 - 0.08 * dL) continue;
    seen += 1.0; if (dq > dL + tol) continue;                                          // (open air round it there)
    hit += 1.0; vec4 m = texelFetch(gN, qi, 0); if (btv(m.a) >= 254.0) continue;     // (its own glass lies in the plane; its facing is not the wall's)
    float nx = btv(m.r) / 127.5 - 1.0, ny = btv(m.g) / 127.5 - 1.0; n += vec3(nx, -ny, -sqrt(max(0.0, 1.0 - nx * nx - ny * ny))); }
  // (too little of its ring seen to say - a window behind a house in front: what is drawn says it, every light in the land
  // being glass in something facing the eye - set in a surface turned to us; shining every way, the hidden windows of a
  // back row lit their own walls round them)
  float L = length(n); E = seen > 2.0 ? vec4(L > 1e-3 ? n / L : vec3(0.0, 0.0, -1.0), L > 1e-3 ? smoothstep(0.45, 0.9, hit / seen) : 0.0) : vec4(0.0, 0.0, -1.0, 1.0); }`;
const FS_PL = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gN, gC, gZ;
uniform vec4 CAM;   // F, D0, HC, HOR
uniform float THICK;
flat in vec4 A, B, O, E;   // A: the light's x, y (art px), pace, reach (metres); B: its colour by its strength; O: its holder's box (or none); E: what it is set in (VS_PL)
out vec4 o;
float bt(float v) { return floor(v * 255.0 + 0.5); }
vec3 world(vec2 q, float par) { float d = CAM.y / max(1e-4, par); return vec3((q.x - ${W / 2}.0) * d / CAM.x, CAM.z - (q.y - CAM.w) * d / CAM.x, d); }
vec2 screenOf(vec3 P) { return vec2(${W / 2}.0 + P.x * CAM.x / P.z, CAM.w + (CAM.z - P.y) * CAM.x / P.z); }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec4 z = texelFetch(gZ, c, 0);
  if (z.x <= 0.0 || texelFetch(gC, c, 0).a <= 0.0) discard;
  vec4 n = texelFetch(gN, c, 0); if (bt(n.a) == 255.0) discard;   // what glows is not lit
  vec3 P = world(vec2(c) + 0.5, z.x);   // (its relief is in its depth: gbgl.js)
  vec3 L = world(A.xy, A.z), V = L - P; float r2 = dot(V, V), R = A.w;
  // (windowed so that it reaches nothing at its reach, e = 1.2 R, smoothly - Karis, "Real Shading in Unreal Engine 4",
  // 2013: (1 - (r/e)^4)^2. Cut where it had thinned to 0.08 it ended in a step, and on a dark night ground that step was a
  // rim round every pool and pad: critic 9 #4)
  float w4 = r2 / (1.44 * R * R); w4 = clamp(1.0 - w4 * w4, 0.0, 1.0);
  float v = 0.12 * R * R / (r2 + 0.0625 * R * R) * w4 * w4;
  v *= mix(1.0, 2.0 * max(0.0, dot(E.xyz, -V * inversesqrt(max(1e-6, r2)))), E.w);   // (out through what it is set in: VS_PL)
  if (v < 0.001) discard;
  float nx = bt(n.r) / 127.5 - 1.0, ny = bt(n.g) / 127.5 - 1.0, nz = sqrt(max(0.0, 1.0 - nx * nx - ny * ny));
  float ndl = dot(vec3(nx, -ny, -nz), V * inversesqrt(max(1e-6, r2)));
  // (what a surface takes of it by its facing: Lambert, N.L, and a little wrapped past the terminator for what comes back
  // off the ground and walls near it - none on a face turned away. With a floor of 0.39 whatever the facing, the hidden
  // windows of a back row lit the faces of the houses in front of them, turned away from them: 29 Nov)
  v *= 0.9 * max(0.0, ndl) + 0.1 * clamp(ndl + 0.5, 0.0, 1.0);
  // the shadow: the ray from here to the light, marched on the screen; what the G-buffer holds at each step, nearer than
  // the ray by more than a hand and less than THICK, stands in its way
  vec2 s0 = vec2(c) + 0.5, s1 = A.xy; float len = length(s1 - s0); int ns = int(clamp(len / 4.0, 0.0, 8.0)); float vis = 1.0;
  for (int k = 1; k <= 8; k++) { if (k > ns) break;
    float t = float(k) / float(ns + 1); vec3 Q = P + V * t; vec2 q = screenOf(Q);
    if (length(q - s0) < 1.5 || length(q - s1) < 1.5) continue;
    if (O.z > O.x && q.x >= O.x && q.x <= O.z && q.y >= O.y && q.y <= O.w) continue;   // (its holder)
    ivec2 qi = ivec2(floor(q)); if (qi.x < 0 || qi.y < 0 || qi.x >= ${W} || qi.y >= ${H}) continue;
    vec4 zq = texelFetch(gZ, qi, 0); if (zq.x <= 0.0) continue;
    float dg = CAM.y / zq.x;   // (its relief in it: gbgl.js)
    float ahead = Q.z - dg, hand = 0.12 + 0.004 * Q.z + 0.05 * R;   // (a great source - a lava flow tens of metres across - is not shut off by every swell of the slope: what is smaller than a part of it only softens its edge)
    if (ahead > hand && ahead < THICK) { vis -= 0.5; if (vis <= 0.0) discard; } }
  o = vec4(B.rgb * v * vis, 1.0);
}`;
// ---- the air lying low (TODO C3, 28 Nov): mist and the low part of a fog, by each pixel's true distance and its height
// above the land under it - thick in the vales, over water and under a canopy, thin up the slopes and gone over the
// peaks, patchy and drifting with the wind. Laid over the picture by its own depth (premultiplied, over), so a near thing
// stands clear of the mist behind it. (Until 28 Nov a band of the haze's colour across fixed rows after the far and the
// middle layers, and ribbons of fog behind the near trees: a rectangle across the Deepwood, the lower halves of
// Saltglass's pillars washed as if see-through.)
//   the land under a pixel: a standing thing's foot row (the G-buffer's own), the ground where it lies, else the land
//   layers' line (heightfield.js: on or under the row the ground begins, G0 + 1); its height above that in true metres
//   (the lens: CAM.lens size); the eye 4.4 m up; the path's optical depth M d (e^(-h_eye / HM) + e^(-h / HM)) / 2.
const FS_AIR = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gN, gC, gZ;
uniform vec4 CAM, LENS;   // CAM: F, D0, HC, HOR; LENS: the near pace, its distance, the lens's exponent g, the ground's first row
uniform vec4 MIST;        // its density a metre (M), its scale height (HM), the wind's drift (m), how much darker the air is in a shadow (the sun's share of the light)
uniform float FOG;        // a fog's extinction a metre (0: none) - by the true distance, everything in it (sky.js hazeAt leaves it out)
uniform vec3 COL; uniform float SGROUND, SFG, SWATER, WATERG, T;
uniform vec3 SKYR[48]; uniform int SKYN;   // the sky's colour by row, top to bottom (SKYN 0: none - COL)
out vec4 o;
` + HASH + `
float bt(float v) { return floor(v * 255.0 + 0.5); }
float dOf(float p) { return p >= LENS.x ? CAM.y / max(1e-4, p) : LENS.y * pow(LENS.x / max(1e-4, p), 1.0 / LENS.z); }
float vn(vec2 q) { vec2 i = floor(q), f = q - i; f = f * f * (3.0 - 2.0 * f); int x = int(i.x), y = int(i.y);
  return mix(mix(hash2(x, y, 811), hash2(x + 1, y, 811), f.x), mix(hash2(x, y + 1, 811), hash2(x + 1, y + 1, 811), f.x), f.y); }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec4 z = texelFetch(gZ, c, 0);
  if (z.x <= 0.0 || texelFetch(gC, c, 0).a <= 0.0) { o = vec4(0.0); return; }
  float st = floor(z.y + 0.5), y = float(c.y) + 0.5, d = dOf(z.x), mpp = d / CAM.x;
  float land = z.z >= 0.0 ? z.z : (st == SGROUND || st == SFG) ? y : max(y, LENS.w);
  float h = max(0.0, land - y) * mpp, he = CAM.z;
  // (patches: a field in the world's metres, carried by the wind)
  float dp = CAM.y / z.x, X = (float(c.x) + 0.5 - ${W / 2}.0) * dp / CAM.x, n = vn(vec2((X + MIST.z) / 70.0, dp / 45.0));   // (in the parallax's world, as the land scrolls)
  bool wet = st == SWATER || bt(texelFetch(gN, c, 0).a) == WATERG;
  // (its top rises and falls with the patches - the land under it not flat, the mist deeper in some places: on a level
  // floor a mist of one depth drew a straight edge across a whole far wood)
  float n2 = vn(vec2((X + MIST.z * 0.6) / 23.0, dp / 31.0 + 7.0)), hm = MIST.y * (0.55 + 0.9 * n2);
  float m = MIST.x * (0.35 + 1.3 * n) * (wet ? 1.5 : 1.0), tau = m * min(d, 600.0) * 0.5 * (exp(-he / hm) + exp(-h / hm));   // (a ray crosses at most 600 m of it: mist lies in patches, not kilometres on end)
  tau += FOG * d * (0.85 + 0.3 * n) * (0.5 + 0.5 * exp(-h / 250.0));   // (a fog: thinning everything by its true distance, a little thinner up a high slope)
  float f = 1.0 - exp(-tau);
  // (smoothly, as the shadows: until 4 Dec in sixths, each step's edge broken in clumps three pixels across - a camouflage
  // mottle over a whole mountain when the air neared its dew point; before 28 Nov a per-pixel dither, which striped)
  if (f <= 0.004) { o = vec4(0.0); return; }
  float lit = 1.0 - MIST.w * z.w / 255.0;   // (the air in a shadow is less lit, by how much of the light is the sun's: MIST.w - a flat 0.35 until 12 Dec, so after sunset, all of it shade, a fogged land went darker than the sky over it, cut-outs)
  vec3 col = COL;
  if (SKYN > 0) { float t = clamp(y / ${H}.0 * 47.0, 0.0, 47.0); int i = int(t); col = mix(SKYR[i], SKYR[min(i + 1, 47)], fract(t)); }   // (the sky behind it, at its row)
  o = vec4(col * lit * f, f);
}`;
// ---- the lamps laid on, and the one bounce, at the art's size: the lamps' light (ACC, FS_PL's sum) in painted steps, its
// colour the light's own; added to each cell's own colour (albedo) in linear light
const FS_LAMPS = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D gN, gC, gZ, gA, LUM;   // gA: its own colour, unlit (gbgl target 3); LUM: the lamps' light (ACC)
uniform vec4 GP;
float s2l(float v) { return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4); }
vec3 s2l(vec3 c) { return vec3(s2l(c.r), s2l(c.g), s2l(c.b)); }
float l2s(float v) { return v <= 0.0031308 ? 12.92 * max(0.0, v) : 1.055 * pow(v, 1.0 / 2.4) - 0.055; }
vec3 l2s(vec3 v) { return vec3(l2s(v.r), l2s(v.g), l2s(v.b)); }
uniform int LAMPS, BOUNCE, MOON2;
uniform float KK, LAMPON, CAMR, K, UNDER, SGROUND, SNEAR, ACCK;
uniform vec4 CAM; uniform vec3 M2V, M2C;   // the camera (F, D0, HC, HOR); a second moon: toward it (across, up, away), its light (exposed linear, on a facing turned to it)
layout(location = 0) out vec4 o; layout(location = 1) out vec4 o2; uniform int LIGHT;
float groundPar(float y) { return y <= GP.x ? GP.y : GP.y + (GP.z - GP.y) * (y - GP.x) / (GP.w - GP.x); }
` + HASH + `
float bt(float v) { return floor(v * 255.0 + 0.5); }        // a texel's byte
bool openGround(ivec2 c) { vec4 z = texelFetch(gZ, c, 0); return abs(z.y - SGROUND) < 0.5 && abs(z.x - groundPar(float(c.y) + 0.5)) <= 0.03 && texelFetch(gC, c, 0).a > 0.0; }
// light.bounce: an upright cell facing down a little takes the colour of the first open ground below it (within 40 rows)
vec4 bounceAt(ivec2 c) {
  vec4 z = texelFetch(gZ, c, 0); bool g = abs(z.y - SGROUND) < 0.5;
  if (!g && abs(z.y - SNEAR) >= 0.5) return vec4(0.0);
  if (g && openGround(c)) return vec4(0.0);
  int b = -1; for (int k = 1; k <= 40; k++) { int yy = c.y + k; if (yy >= ${H}) break; if (openGround(ivec2(c.x, yy))) { b = yy; break; } }
  if (b < 0) return vec4(0.0);
  vec4 n = texelFetch(gN, c, 0); float ny = bt(n.g) / 127.5 - 1.0; if (ny < 0.15 - UNDER || bt(n.a) == 255.0) return vec4(0.0);
  vec3 cc = vec3(255.0, 214.0, 150.0) / 255.0; float lit = 1.0;
  if (UNDER <= 0.0) { ivec2 q = ivec2(c.x, b); cc = floor(texelFetch(gC, q, 0).rgb * 255.0 + 0.5) / 255.0; lit = 1.0 - floor(texelFetch(gZ, q, 0).w + 0.5) / 255.0; }
  float t = max(ny, UNDER) * lit * K * 6.0 + (bayer(c.y, c.x) - 0.5) * 0.25, band = t > 0.75 ? 1.0 : t > 0.35 ? 0.5 : 0.0; if (band == 0.0) return vec4(0.0);
  // (the light the ground sends up, by channel: its colour - a green field greens the wall's own colour, multiplied)
  // (the light the ground sends up: its own lit colour, so a green field greens what it lights - added, in linear light)
  return vec4(s2l(cc) * K * band * 2.0, 1.0);
}
vec4 bounceCell(ivec2 c) {                                  // (each cell its own, every frame - in pairs, an odd cell taking its even neighbour's, its edge stepped in twos: the maker, 5 Dec)
  if (BOUNCE == 0) return vec4(0.0);
  return bounceAt(c);
}
// the lamps: the light that arrived (ACC), in steps, each 0.6 of the one before (even steps to the eye, as linear light is
// not) - up toward the source as well as down (clamped at one step it made a flat plateau of every pool: critic 9 #4), and
// down until a step is too faint to see on the darkest ground (a sixtieth: stopped at a twentieth, the last step was a rim
// round the pool; the maker, 27 Nov: the light ended suddenly). The light itself falls to nothing at its reach (FS_PL's
// window); dithered by a part of a step at each edge, so an edge is a dashed one; the light's own colour
vec4 lampsAt(ivec2 c) {
  if (LAMPS == 0) return vec4(0.0);
  vec4 acc = texelFetch(LUM, c, 0) * ACCK; float best = max(acc.r, max(acc.g, acc.b)); if (best < 0.004) return vec4(0.0);
  vec4 n = texelFetch(gN, c, 0), z = texelFetch(gZ, c, 0); float ga = bt(n.a); if (ga == 255.0) return vec4(0.0);   // what glows is not lit
  best *= ga == 254.0 ? 1.0 - LAMPON : ga >= 128.0 ? (253.0 - ga) / 126.0 : 1.0;   // (a lit window takes as much as it is not lit itself)
  float t = best * (1.0 + (bayer(c.y, int(floor(float(c.x) + CAMR * z.x + 0.5))) - 0.5) * 0.35) / 0.62;
  float band = min(4.6, pow(0.6, ceil(log(max(t, 1e-4)) / log(0.6))));
  if (band < 0.017) return vec4(0.0);
  vec3 hue = acc.rgb / max(1e-6, max(acc.r, max(acc.g, acc.b)));
  return vec4(s2l(hue) * band * KK, 1.0);   // (the lamp's light, linear: its colour by how much)
}
// a second moon (TODO D1, 28 Nov): the rose moon beside the moon - or the moon while the rose moon is the brighter - a light
// of its own from where it stands: by each pixel's facing (N.L, in three painted steps, their edges dithered) and kept off
// by what stands between, the depth marched toward it as the lamps' are (Bend Studio's screen-space shadows are a sun's:
// a light at infinity, every ray the same direction) - so a tree under two moons throws two shadows, the second faint and rose
vec3 world2(vec2 q, float par) { float d = CAM.y / max(1e-4, par); return vec3((q.x - ${W / 2}.0) * d / CAM.x, CAM.z - (q.y - CAM.w) * d / CAM.x, d); }
vec2 screen2(vec3 P) { return vec2(${W / 2}.0 + P.x * CAM.x / P.z, CAM.w + (CAM.z - P.y) * CAM.x / P.z); }
vec3 moon2At(ivec2 c) {
  if (MOON2 == 0) return vec3(0.0);
  vec4 z = texelFetch(gZ, c, 0); if (z.x <= 0.0) return vec3(0.0);
  vec4 n = texelFetch(gN, c, 0); if (bt(n.a) == 255.0) return vec3(0.0);
  float nx = bt(n.r) / 127.5 - 1.0, ny = bt(n.g) / 127.5 - 1.0, nz = sqrt(max(0.0, 1.0 - nx * nx - ny * ny));
  float ndl = dot(vec3(nx, -ny, -nz), M2V); if (ndl <= 0.0) return vec3(0.0);
  float t = ndl / 0.6 + (bayer(c.y, c.x) - 0.5) * 0.3, step = t > 1.2 ? 1.33 : t > 0.6 ? 1.0 : t > 0.2 ? 0.5 : 0.0; if (step == 0.0) return vec3(0.0);
  vec3 P = world2(vec2(c) + 0.5, z.x);
  float far = P.z * 0.06 + 0.5;   // (a step a few pixels long at any depth)
  for (int k = 1; k <= 10; k++) { vec3 Q = P + M2V * far * float(k); vec2 q = screen2(Q); ivec2 qi = ivec2(floor(q));
    if (qi.x < 0 || qi.y < 0 || qi.x >= ${W} || qi.y >= ${H}) break;
    if (qi == c) continue;
    vec4 zq = texelFetch(gZ, qi, 0); if (zq.x <= 0.0) continue;
    float dg = CAM.y / zq.x;
    float ahead = Q.z - dg; if (ahead > 0.12 + 0.004 * Q.z && ahead < 3.0 + 0.05 * Q.z) return vec3(0.0); }
  return M2C * step;
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec4 r = bounceCell(c), l = lampsAt(c); o2 = vec4(0.0);
  const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
  bool lamp = l.a > 0.0 && (r.a <= 0.0 || dot(l.rgb, LW) > dot(r.rgb, LW));
  if (lamp) r = l;   // (the bounce already brighter here: it stays)
  vec3 m2 = moon2At(c); if (dot(m2, LW) > 0.0) { r = vec4(r.rgb * r.a + m2, 1.0); lamp = true; }
  if (r.a <= 0.0) { o = vec4(0.0); return; }
  // light adds (TODO "One light", step 9): what the cell shows, and its own colour (albedo, gbgl) times the light that
  // arrives, in linear light - so a lamp lights a dark wall as well as a lit one, never multiplying what is there
  vec4 C = texelFetch(gC, c, 0), A = texelFetch(gA, c, 0); if (C.a <= 0.0) { o = vec4(0.0); return; }
  vec3 col = l2s(s2l(C.rgb) + s2l(A.rgb) * r.rgb);
  vec3 nc = clamp(floor(col * 255.0 + 0.5) / 255.0, 0.0, 1.0);
  // (LIGHT, the bounce alone here: how many times brighter each channel comes out - light falls on a surface in proportion
  // to what it reflects, so the factor is the light's and holds for the picture's own pixels beside this cell's, laid on
  // by the blend (o2: the factor less one, at most doubling - the ground's light sent up is never more). A lamp's or a
  // second moon's light can make a dark wall ten times brighter: a factor that large, taken from one cell and laid on a
  // brighter pixel beside it, burns it out (the kerbs blazed orange, 4 Dec) - laid as the cell's colour, as before.)
  if (LIGHT == 1 && !lamp) { vec3 f = vec3(C.r > 0.004 ? nc.r / C.r : 1.0, C.g > 0.004 ? nc.g / C.g : 1.0, C.b > 0.004 ? nc.b / C.b : 1.0);
    o = vec4(0.0); o2 = vec4(clamp(f - 1.0, 0.0, 1.0), 1.0); return; }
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
// cells, glows stood still and jumped as their lamps slid under them: the motion critic, 3 Dec)
vec2 at() { return SCREEN == 1 ? vec2((gl_FragCoord.x - OX) / S, (DR.y - gl_FragCoord.y) / S) : gl_FragCoord.xy / S; }
float snapS(float v) { return floor(v * S + 0.5) / S; }
` + HASH;
// engine.flushGlows: A (x, y, r, strength), B (colour 0..255, kind: 0 a glow with its body, 1 without, 2 an emitting
// pixel at level A.w): rgb what it adds (the tint), alpha how much it brightens - summed by the blend
const FS_GLOW = Q_HEAD + `
void main() {
  int kind = int(B.w + 0.5);
  if (kind == 2) { o = vec4(B.rgb * A.w / 255.0, 0.0); return; }
  vec2 ctr = vec2(snapS(A.x), snapS(A.y)), p = at() - ctr; ivec2 c = ivec2(floor(p + 64.0));   // (from its own snapped middle)
  // kind 3: a light's glow in the air round it (mist, rain, a damp night: its light scattered toward the eye) - light added,
  // whatever is behind, in even steps falling to nothing at its edge: a lamp's halo seen against the dark (on black the
  // brightening the others do gave nothing - 28 Nov)
  // (a bright core and a long thin tail, as the light scattered in haze falls off - Henyey-Greenstein's forward lobe seen
  // round a lamp - its steps broken by the dither where they meet; (1 - d)^2 in five even steps ended in a flat faint ring
  // with a hard edge, a disc laid on the night: critic 8 #20, D4)
  if (kind == 3) { float d3 = length(p) / (A.z + 0.5);
    if (d3 >= 1.0) discard; float g = (1.0 - d3) * (1.0 - d3) / (1.0 + 12.0 * d3 * d3); g = floor(g * 6.0 + (bayer(c.y, c.x) - 0.5) * 0.9 + 0.5) / 6.0; if (g <= 0.0) discard;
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
    // nothing over the rows below them (it started at full strength on a straight row in the open sky beside a cloud: 25 Nov)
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
    const g2d = this.g2d = E.g, gl = this.gl = g2d.gl; this.E = E; this.gbgl = E.gbGL;
    const GS = this.GS = this.gbgl.GS, GW = this.GW = W * GS[0], GH = this.GH = H * GS[1];   // (the G-buffer's size, and its passes')
    this.aTex = this.texture(gl.RGBA8, W, H); this.aBuf = new Uint8Array(W * H * 4);
    this.tCrest = this.texture(gl.R32F, W, 16); this.crestBuf = new Float32Array(W * 16);   // (the land layers' crests by stage: stage.js crestTable)
    // the ground's passes into one picture at the art's size; the mirrors' sky, column table, points landed (colour + the key as depth), the slope's bend
    this.groundProg = this.program(FS_GROUND, true); this.tG = this.texture(gl.RGBA8, GW, GH); this.tGs = this.texture(gl.RGBA8, GW, GH); this.fbG = this.fbo(this.tG, null, this.tGs);
    // (LIGHT: the passes lay what they do to the light - a share kept, a light added - not a colour of their own; E.opts.passLight false: as before 4 Dec)
    this.light = E.opts.passLight !== false;
    this.lampsProg = this.program(FS_LAMPS, true); this.tL = this.texture(gl.RGBA8, GW, GH); this.tL2 = this.texture(gl.RGBA8, GW, GH); this.fbL = this.fbo(this.tL, null, this.tL2);
    this.airProg = this.program(FS_AIR, true); this.tAir = this.texture(gl.RGBA8, GW, GH); this.fbAir = this.fbo(this.tAir);
    // the lamps' light summed (FS_PL), in half floats where the chip can draw into them (else bytes at a quarter)
    this.plProg = this.program(FS_PL, false, VS_PL); this.accF = !!gl.getExtension("EXT_color_buffer_float");
    this.tAcc = this.texture(this.accF ? gl.RGBA16F : gl.RGBA8, GW, GH); this.fbAcc = this.fbo(this.tAcc); this.accK = this.accF ? 1 : 4;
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
    this.tSky = this.texture(gl.RGBA8, W, H); this.tBend = this.texture(gl.R8, W, H); this.bendBuf = new Uint8Array(W * H);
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
  program(fs, full = false, vs = null) {   // full: a quad over its whole target (no attributes)
    const gl = this.gl, sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    if (full) vs = `#version 300 es
void main() { vec2 q = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0); gl_Position = vec4(q, 0.0, 1.0); }`;
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, lat(vs, this.GS, true))); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, lat(fs, this.GS)));
    gl.bindAttribLocation(pr, 0, "p"); gl.bindAttribLocation(pr, 1, "a"); gl.bindAttribLocation(pr, 2, "b"); gl.bindAttribLocation(pr, 3, "c"); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr); const u = {}, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(pr, i).name; u[name] = gl.getUniformLocation(pr, name); }
    for (const [k, unit] of [["gN", UNIT.N], ["gC", UNIT.C], ["gZ", UNIT.Z], ["A", UNIT.A], ["P", UNIT.A], ["gA", UNIT.A], ["gM", UNIT.GM], ["ENVM", UNIT.ENV], ["SKY", UNIT.SKY], ["BEND", UNIT.BEND], ["LUM", UNIT.LUM], ["CRT", UNIT.CREST], ["BAND", UNIT.BAND]]) if (u[k]) gl.uniform1i(u[k], unit);
    gl.useProgram(this.g2d.prog);
    return { pr, u };
  }
  texture(fmt, w, h) {
    const gl = this.gl, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UNIT.A); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t;
  }
  /* A box [x0, x1] x [y0, y1] of rows of a staging buffer (W wide, RGBA8 or R8) into its texture. */
  upload(t, buf, x0, y0, x1, y1, red = false) {   // red: one byte a cell (R8)
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + UNIT.A); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
    if (red) gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1, red ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, buf);
    if (red) gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }
  /* A target of the art's size (or the column table's) bound for an offscreen pass, the G-buffer readable. */
  offscreen(fb, w, h, P) {
    const gl = this.gl, gb = this.gbgl; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h); gl.disable(gl.STENCIL_TEST);
    gl.useProgram(P.pr);
    for (const [t, unit] of [[gb.tN, UNIT.N], [gb.tC, UNIT.C], [gb.tZ, UNIT.Z]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
    return P.u;
  }
  bindTex(unit, t) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }

  /* ---- the ground's passes (the moving shadows, then the mirrors), right after the ground's part of the G-buffer is
   * made: every offscreen pass follows it before the screen is drawn into again (each return to the screen on the Pi's
   * tiling chip stores it out and loads it back), and the screen gets one picture over it all.
   * sh: the shadows' lays { px, up (x, y, v on the ground, on the near layer), wl, wv (the wet cells, how wet), q, z, zN
   * (the light in shadow, the ground's and the near layer's haze) } or null; mi: the mirrors' { wg, rain, beat, rough,
   * calm, salt, icy } or null; skyRec: the sky stage's pictures [raw, x, y, w, h, alpha, picture]. */
  ground(sh, mi, skyRec) {
    const T = this.timing, gl = this.gl, lap = T ? (k) => { gl.finish(); const n = performance.now(); T[k] = (T[k] || 0) + n - T.at; T.at = n; } : null;   // (timing: tools only - the chip made to finish after each step)
    if (T) { gl.finish(); T.at = performance.now(); }
    const sb = sh && this.shadowTex(sh); if (lap) lap("shadow lays");
    const g = this.g2d, a = G0 + 2; g.flush(); if (lap) lap("before");
    let u, bent = false;
    if (mi) {
      // the sky as drawn, at the art's size
      u = this.offscreen(this.fbSky, W, H, this.picProg); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.bindVertexArray(this.picVao); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const r of skyRec) { const img = r[6], t = img && g.texOf(img); if (!t) continue;
        this.bindTex(UNIT.A, t.t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.uniform4f(u.BOX, r[1], r[2], r[3], r[4]); gl.uniform1f(u.AL, r[5]); gl.drawArrays(gl.TRIANGLES, 0, 6); }
      gl.disable(gl.BLEND); if (lap) lap("sky");
      // the dome, from this frame (64 x 32: a few thousand fragments; until 7 Dec made every second and a half, so what a
      // mirror showed of the sky and the land behind stood up to that late and then jumped - single pixels, every frame)
      if (!(PX.off && PX.off.has("dome"))) { u = this.offscreen(this.fbBand, 32, 2 * ENV_SL, this.bandProg); gl.uniform1f(u.NEARP, PAR.near - 0.01);
        gl.bindVertexArray(this.noVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
        u = this.offscreen(this.fbEnv, 64, 32, this.envProg); this.bindTex(UNIT.BAND, this.tBand); this.bindTex(UNIT.SKY, this.tSky); gl.uniform1f(u.HOR, PX.CAM.HOR);
        gl.bindVertexArray(this.noVao); gl.drawArrays(gl.TRIANGLES, 0, 3); if (lap) lap("dome"); }
      bent = this.bends(); if (lap) lap("bends");
      { const M = this.E.waterMarks, cs = M && M.cols; this.markCols = cs || null; }
    }
    // the shadows and the mirrors into one picture
    u = this.offscreen(this.fbG, this.GW, this.GH, this.groundProg); gl.bindVertexArray(this.noVao);
    this.bindTex(UNIT.A, this.aTex); this.bindTex(UNIT.SKY, this.tSky); this.bindTex(UNIT.ENV, this.tEnv); this.bindTex(UNIT.BEND, this.tBend);
    gl.uniform4f(u.GP, a, PAR.near, PAR.ground, this.E.feetY);
    gl.uniform1i(u.SHAD, sb ? 1 : 0);
    { const cd = (sh && sh.clouds) || null, n = cd ? Math.min(6, cd.discs.length) : 0, C = PX.CAM; gl.uniform1i(u.NCL, n);
      gl.uniform4f(u.CAM, C.F, C.D0, C.HC, C.HOR); gl.uniform1f(u.AOK, PX.off && PX.off.has("envshadows") ? 0 : 150 / 255);   // (AOK: as the painted contact was, 150 of 255)
      if (n) { gl.uniform4f(u.CLA, cd.A, cd.ax, cd.ay, cd.pen); gl.uniform1f(u.CLOUDK, cd.k);
        const f = new Float32Array(24); cd.discs.slice(0, 6).forEach((d, i) => f.set(d, i * 4)); gl.uniform4fv(u["CLD[0]"], f); } }
    if (sh) { gl.uniform4f(u.SB, ...(sb || [0, 0, -1, -1])); gl.uniform3f(u.Q, ...sh.q); gl.uniform3f(u.QG, ...(sh.qg || sh.q)); gl.uniform3fv(u["ZS[0]"], sh.zs); gl.uniform3f(u.ADD, ...sh.add); gl.uniform1f(u.GK, sh.k); gl.uniform1f(u.NEAR, PX.GB_STAGE_ID.near); gl.uniform1f(u.WATERG, PX.GLOSS.water); }
    // the sun past the land behind: the crests as they lay, by stage, and where the sun stands (stage.js crestTable)
    { const T = this.E.crestTab, sun = sh && T && T.sun, pace = new Float32Array(8);
      if (sun) { const B = this.crestBuf; B.fill(H, 0, W * 8); B.fill(0, W * 8); for (const L of T.L) { B.set(L.row, L.st * W); B.set(L.foot, (L.st + 8) * W); pace[L.st] = L.par; }
        this.bindTex(UNIT.CREST, this.tCrest); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, 16, gl.RED, gl.FLOAT, B); }
      this.bindTex(UNIT.CREST, this.tCrest); gl.uniform1fv(u["PACE[0]"], pace); gl.uniform1f(u.GSTAGE, PX.GB_STAGE_ID.ground); gl.uniform4f(u.SUNP, sun ? sun.x : 0, sun ? sun.y : 0, sun ? sun.r : 0, sun ? 1 : 0); gl.uniform1f(u.SKYR, (PX.HORIZON - H * 0.05) / 55 * 180 / Math.PI); }
    gl.uniform1i(u.MIR, mi ? 1 : 0);
    { const cs = this.markCols || [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]; gl.uniform4f(u.MKL, ...cs[0]); gl.uniform4f(u.MKF, ...cs[1]); gl.uniform4f(u.MKD, ...cs[2]); }
    if (mi) { gl.uniform1f(u.WG, mi.wg); this.bindTex(UNIT.GM, this.gbgl.tA);
      if (this.mwgV !== PX.materialsVersion()) { const T = PX.materialTable(), v = new Float32Array(64); for (let id = 0; id < 64; id++) v[id] = T[(4 * 256 + id) * 4 + 3]; gl.uniform4fv(u["MWG[0]"], v); this.mwgV = PX.materialsVersion(); } gl.uniform1i(u.RAIN, mi.rain); gl.uniform1f(u.BEAT, mi.beat); gl.uniform1i(u.BENT, bent ? 1 : 0);
      gl.uniform1f(u.ROUGH, mi.rough); gl.uniform1f(u.CALM, mi.calm); gl.uniform1f(u.SALT, mi.salt);
      { // the lamps whose paths the water may hold (lampPaths): lit, on the screen, at their depth (the G-buffer's, read back)
        const E = this.E, on = E.lampOn || 0, q = E.gbAsk ? E.gbAsk() : null, P = this.llp || (this.llp = new Float32Array(48)), C3 = this.llc || (this.llc = new Float32Array(36)); let n = 0;
        if (on > 0.05 && q && !(PX.off && PX.off.has("lamppaths"))) { const L = (E.lights || []).filter((l) => !l.sky && l[3] <= 40 && l[0] >= -20 && l[0] < W + 20 && l[1] >= 0 && l[1] < H).sort((a, b) => b[3] * (b[4] ?? 1) - a[3] * (a[4] ?? 1));
          for (const l of L) { if (n >= 12) break; const xi = Math.max(0, Math.min(W - 1, Math.round(l[0]))), yi = Math.max(0, Math.min(H - 1, Math.round(l[1]))), z = l.z ?? q.z(yi * W + xi); if (!(z > 0)) continue;
            P.set([l[0], l[1], z, on * (l[4] ?? 1) * Math.min(1.5, l[3] / 6)], n * 4); C3.set(l[2].slice(0, 3), n * 3); n++; } }
        this.llNote = Array.from(P.slice(0, n * 4)).map((v) => +v.toFixed(3));   // (tools: what was passed)
        gl.uniform1f(u.LAMPON, PX.off && PX.off.has("lamppaths") ? 0 : on); gl.uniform1f(u.STREAKS, PX.off && PX.off.has("streaks") ? 0 : 1); gl.uniform1i(u.NLL, n); if (n) { gl.uniform4fv(u["LLP[0]"], P); gl.uniform3fv(u["LLC[0]"], C3); } }
      gl.uniform1f(u.ICE, PX.GLOSS.ice); gl.uniform1f(u.WATERG, PX.GLOSS.water); gl.uniform1f(u.METALG, PX.GLOSS.metal); gl.uniform1f(u.GLASSG, PX.GLOSS.glass);
      gl.uniform1f(u.ICY, mi.icy ? 1 : 0); gl.uniform1f(u.GROUND, PX.GB_STAGE_ID.ground);
      const gs = mi.glit; gl.uniform3f(u.SUNV, ...(gs ? gs.v : [0, 1, 0])); gl.uniform3f(u.SUNC, ...(gs ? gs.c : [0, 0, 0]));
      gl.uniform3f(u.SUNV2, ...(gs && gs.two ? gs.two.v : [0, 1, 0])); gl.uniform3f(u.SUNC2, ...(gs && gs.two ? gs.two.c : [0, 0, 0])); gl.uniform1f(u.SIG2, gs ? gs.sig2 : 0.01); gl.uniform1f(u.GLB, mi.glb); }
    gl.uniform1i(u.LIGHT, this.light ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3); if (lap) lap("ground pass");
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(g.prog); gl.bindVertexArray(g.vao); g.resize(); gl.enable(gl.BLEND);
    g.setBlend(g.blend === "brighten" ? g.st.op : g.blend); g.applyClip(g.clipOn || 0);
    // laid over the screen, a cell an art pixel (premultiplied: what holds nothing leaves the screen as it is)
    this.E.low(); const st = g.st, op = st.op, al = st.alpha; st.op = "source-over"; st.alpha = 1;
    if (this.light) { st.op = "multiply"; g.quad(this.tGs, false, 0, 0, W, H, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1); st.op = "source-over"; }   // the shade, as a share of the light kept, then the mirrors over
    g.quad(this.tG, false, 0, 0, W, H, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1); st.op = op; st.alpha = al;
    if (lap) { g.flush(); lap("laid over"); }
  }
  /* ---- light.apply on the chip: the lamps' light (the light builder's answer, uploaded when a new one comes) and the one
   * bounce, worked out per cell into one picture at the art's size (rgb: the light by channel; alpha: its mean, for the tools) and
   * laid over the screen as each lit cell's colour with the light added to it - its own colour (albedo, gbgl) times the
 * light, in linear light (TODO "One light", step 9: it multiplied the screen, so on black it gave nothing).
   * o: { field (light.js: three groups' { w, h, lum, hue, lit } or null), geo (each group's rows, first row, pace),
   * groupOf (stage -> group), lamps, bounce (whether each is on), kk, lampOn, K, under, camR }. */
  lamps(o) {
    const gl = this.gl, g = this.g2d, a = G0 + 2, L = o.lamps ? o.lights : [];
    g.flush();
    if (L.length) {
      // every light's quad over what it can reach, its light added into ACC
      const C = PX.CAM; let u = this.offscreen(this.fbAcc, this.GW, this.GH, this.plProg); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.uniform4f(u.CAM, C.F, C.D0, C.HC, C.HOR); gl.uniform1f(u.THICK, 3.0); gl.uniform2f(u.DR, W, H);
      let v = this.plv; if (v.length < L.length * 108) v = this.plv = new Float32Array(L.length * 108 * 2);
      let k = 0; const ak = 1 / this.accK;
      for (const l of L) { const [x0, y0, x1, y1] = l.box, own = l.own || [0, 0, -1, -1], st = l.set || [0, 0, -1, -1];   // (st: what it is set in, or w -1: found by VS_PL)
        for (const [X, Y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]]) {
          v[k++] = X; v[k++] = Y; v[k++] = l.x; v[k++] = l.y; v[k++] = l.z; v[k++] = l.R;
          v[k++] = l.col[0] * l.k * ak; v[k++] = l.col[1] * l.k * ak; v[k++] = l.col[2] * l.k * ak; v[k++] = 1;
          v[k++] = own[0]; v[k++] = own[1]; v[k++] = own[2]; v[k++] = own[3]; v[k++] = st[0]; v[k++] = st[1]; v[k++] = st[2]; v[k++] = st[3]; } }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(this.plVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.plBuf); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STREAM_DRAW, 0, k); gl.drawArrays(gl.TRIANGLES, 0, k / 18);
      gl.disable(gl.BLEND);
    }
    const u = this.offscreen(this.fbL, this.GW, this.GH, this.lampsProg); gl.bindVertexArray(this.noVao); gl.disable(gl.BLEND);
    this.bindTex(UNIT.LUM, this.tAcc);
    this.bindTex(UNIT.A, this.gbgl.tA);   // (its own colours: gbgl target 3, read as gA)
    gl.uniform4f(u.GP, a, PAR.near, PAR.ground, this.E.feetY);
    gl.uniform1i(u.LAMPS, L.length ? 1 : 0); gl.uniform1i(u.BOUNCE, o.bounce ? 1 : 0); gl.uniform1f(u.ACCK, this.accK);
    { const C = PX.CAM, m = o.moon2; gl.uniform1i(u.MOON2, m ? 1 : 0); gl.uniform4f(u.CAM, C.F, C.D0, C.HC, C.HOR);
      gl.uniform3f(u.M2V, ...(m ? m.v : [0, 1, 0])); gl.uniform3f(u.M2C, ...(m ? m.c : [0, 0, 0])); }
    gl.uniform1f(u.KK, o.kk); gl.uniform1f(u.LAMPON, o.lampOn); gl.uniform1f(u.CAMR, o.camR); gl.uniform1f(u.K, o.K); gl.uniform1f(u.UNDER, o.under);
    gl.uniform1f(u.SGROUND, PX.GB_STAGE_ID.ground); gl.uniform1f(u.SNEAR, PX.GB_STAGE_ID.near); gl.uniform1i(u.LIGHT, this.light ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(g.prog); gl.bindVertexArray(g.vao); g.resize(); gl.enable(gl.BLEND);
    g.setBlend(g.blend === "brighten" ? g.st.op : g.blend); g.applyClip(g.clipOn || 0);
    // laid over: each lit cell's colour with the light added (alpha 1 where there is any, for the tools too)
    this.E.low(); { const st = g.st, op = st.op, al = st.alpha; if (this.light) g.brightenRGB(this.tL2, 0, 0, W, H);   // (the bounce: a factor on the picture's own pixels)
      st.op = "source-over"; st.alpha = 1; g.quad(this.tL, false, 0, 0, W, H, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1); st.op = op; st.alpha = al; }
  }
  /* The air lying low (FS_AIR), laid over the picture. o: { M (its density a metre), HM (its scale height, m), drift (m),
   * col (its colour, shown) }. */
  air(o) {
    const gl = this.gl, g = this.g2d, C = PX.CAM, Ls = C.lens; g.flush();
    const u = this.offscreen(this.fbAir, this.GW, this.GH, this.airProg); gl.bindVertexArray(this.noVao); gl.disable(gl.BLEND);
    gl.uniform4f(u.CAM, C.F, C.D0, C.HC, C.HOR); gl.uniform4f(u.LENS, PAR.near, Ls.dNear, Ls.g, G0 + 1);
    gl.uniform4f(u.MIST, o.M, o.HM, o.drift, o.shade ?? 0.35); gl.uniform3f(u.COL, ...o.col); gl.uniform1f(u.FOG, o.fog || 0);
    gl.uniform1i(u.SKYN, o.rows ? 48 : 0); if (o.rows && u["SKYR[0]"]) gl.uniform3fv(u["SKYR[0]"], o.rows);
    gl.uniform1f(u.SGROUND, PX.GB_STAGE_ID.ground); gl.uniform1f(u.SFG, PX.GB_STAGE_ID.fg); gl.uniform1f(u.SWATER, PX.GB_STAGE_ID.water); gl.uniform1f(u.WATERG, PX.GLOSS.water);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(g.prog); gl.bindVertexArray(g.vao); g.resize(); gl.enable(gl.BLEND);
    g.setBlend(g.blend === "brighten" ? g.st.op : g.blend); g.applyClip(g.clipOn || 0);
    this.E.low(); { const st = g.st, op = st.op, al = st.alpha; st.op = "source-over"; st.alpha = 1; g.quad(this.tAir, false, 0, 0, W, H, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1); st.op = op; st.alpha = al; }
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
    for (const [x, y, r, col, s, body = true] of q) list.push([Math.max(x0, Math.floor(x - r - 1)), Math.max(y0, Math.floor(y - r - 1)), Math.min(x1, Math.ceil(x + r + 1)) + 1, Math.min(y1, Math.ceil(y + r + 1)) + 1, x, y, r, s, col[0], col[1], col[2], body === "air" ? 3 : body ? 0 : 1]);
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
  /* The water's slope as a bend of -2, 0 or 2 columns a cell (engine.waterSlope, at the even columns), or false when no
   * water moves enough to bend anything (every |slope| under 1/6 rounds to no bend). Each plane of water over its own
   * box, the first listed on top, then the ponds' field over its rows where it slopes at all (it is asked first). */
  bends() {
    const E = this.E, field = E.water && E.water.field, axis = G0 + 3, planes = E.planesNow ? [...E.planesNow].filter((pw) => pw.base !== null) : [];
    const M = E.waterMarks && E.waterMarks.n ? E.waterMarks : null;   // (the water's surface marks this frame: lakes.js; packed above the bend, three bits up)
    const live = (field && field.energy >= 1 / 6) || planes.some((pw) => pw.F && pw.F.energy >= 1 / 6); if (!live && !M) return false;
    const B = this.bendBuf; B.fill(2);   // (2: none)
    // (each column its own, as the mirrors are: worked out two columns at a time, a reflection's ripple stepped in twos)
    for (let p = planes.length - 1; p >= 0; p--) { const pw = planes[p], xa = Math.max(0, Math.ceil(pw.x0)), n = Math.ceil(Math.min(W, pw.x1) - xa); if (n <= 0) continue;
      for (let y = Math.max(0, pw.yW); y < Math.min(H, pw.yW + pw.rows); y++) pw.F.bendRow(y - pw.yW, pw.colOf(xa, y), pw.colOf(xa + 1, y) - pw.colOf(xa, y), n, B, y * W + xa, 1, true); }
    if (field) for (let y = axis; y < Math.min(H, axis + 80); y++) { const g0 = E.shadow.gw(0, y); field.bendRow(y - axis, g0, E.shadow.gw(1, y) - g0, W, B, y * W, 1); }
    if (M) { const mb = M.buf; for (let i = 0; i < mb.length; i++) if (mb[i]) B[i] = (B[i] & 7) | (mb[i] << 3); M.n = 0; M.used = true; }
    if (this.timing) { const n = performance.now(); this.timing["bends js"] = (this.timing["bends js"] || 0) + n - this.timing.at; }
    this.upload(this.tBend, B, 0, 0, W - 1, H - 1, true);
    return true;
  }
  /* The shadows' lays into their texture, over their box only: [x0, y0, x1, y1], or null when there are none. */
  shadowTex(sh) {
    const { px, up, wl, wv } = sh; let x0 = W, y0 = H, x1 = -1, y1 = -1;
    const grow = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    for (let j = 0; j < px.length; j += 3) grow(px[j], px[j + 1]);
    for (let j = 0; j < up.length; j += 3) grow(up[j], up[j + 1]);
    for (const i of wl) grow(i % W, (i / W) | 0);
    if (x1 < x0) return null;
    const B = this.aBuf; for (let y = y0; y <= y1; y++) B.fill(0, (y * W + x0) * 4, (y * W + x1 + 1) * 4);
    for (let j = 0; j < px.length; j += 3) { const o = (px[j + 1] * W + px[j]) * 4; if (px[j + 2] > B[o]) B[o] = px[j + 2]; }
    for (let j = 0; j < up.length; j += 3) { const o = (up[j + 1] * W + up[j]) * 4 + 1; if (up[j + 2] > B[o]) B[o] = up[j + 2]; }
    for (let k = 0; k < wl.length; k++) B[wl[k] * 4 + 2] = wv[k];
    this.upload(this.aTex, B, x0, y0, x1, y1);
    return [x0, y0, x1, y1];
  }
}
PX.GPass = GPass;
})(typeof self !== "undefined" ? self : this);
