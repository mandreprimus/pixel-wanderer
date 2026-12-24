/* The light on the graphics chip: lighting.js lightBase as a shader. Every lit image in the
 * world - each piece of land, each standing thing, each sprite - is kept on the chip as what it is unlit (its base:
 * the colours its drawing rules chose for the light's direction, lighting.js ruleBase), its facings and material, and
 * which of its pixels are lit by their facing and how far the sun is kept off them (its shade); the light is laid on
 * there, into a picture of the chip's own (a texture the 2D stand-in draws like any other). A change of light is a pass
 * over the image on the chip, a fragment a pixel: nothing is lit on the processor, nothing is uploaded but what the
 * drawing or the shadows changed, and no canvas is made.
 *
 *   PX.ChipLight(g2d)          one per GL picture (engine.chip)
 *   .light(src, P, opts) -> pic   src: { w, h, rgba, nrmPacked, rule }; P: lighting.js lightParams; opts: { flip, ax,
 *                              shade (Uint8, 0..255 a pixel), base (ruleBase's, else src.rgba), into (a pic to light
 *                              again: its texture kept) }. pic: { width, height, chip: { t, w, h } (gl2d draws it),
 *                              gsrc, gflip (the G-buffer's), isLit }; pic.raw() reads the lit colours back (tools only).
 *   .drop(pic) / .dropSrc(src)  let the chip's memory go
 * The arithmetic is lightBase's, step for step (`pw compare light`, tools/lighttest.js, holds the two to each other on
 * real images under many lights); the rules stay on the processor (a few times a day: ruleBase). */
(function (G) {
"use strict";
const PX = G.PX;
const UNIT = { BASE: 21, NRM: 22, AUX: 23 };
const SPAGE = 2048, SPAGES = 2, SMAX = 256;   // the small sources' atlas: page size, pages, the largest side that goes in it
const SPARE = 24 << 20;   // the most bytes of let-go large textures kept for reuse (pieces of land are mostly of a few sizes)
/* The lit pictures are kept in a few big pages (an atlas), not a texture each: the picture's drawing (gl2d) takes one
 * picture a batch - a choice among several cost every pixel all their lookups on this chip - so pictures that share a
 * page share a batch. A picture's cell has a clear pixel round it (no neighbour bleeds into a smoothed draw); a cell let
 * go is reused by the next picture of its size (the pieces of a layer, a sprite's frames, come back in the same sizes). */
const PAGE = 2048, PAGES = 6;   // texture units (gl2d's batches use 0-7, gbgl 0-9 and 15, gpass 10-20)

const VS = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const COLOUR = `
const float COOL = 232.0, WARM = 48.0;   // gen.js COOL_HUE, WARM_HUE
vec3 rgb2hsv(vec3 c) { float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), d = mx - mn, h = 0.0;
  if (d > 0.0) h = mx == c.r ? mod((c.g - c.b) / d + 6.0, 6.0) : mx == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0;
  return vec3(h * 60.0, mx > 0.0 ? d / mx : 0.0, mx); }
float hf(float n, vec3 c) { float k = mod(n + c.x / 60.0, 6.0); return c.z - c.z * c.y * max(0.0, min(min(k, 4.0 - k), 1.0)); }
vec3 hsv2rgb(vec3 c) { return vec3(hf(5.0, c), hf(3.0, c), hf(1.0, c)); }
float toward(float h, float to, float amt) { float d = mod(to - h + 540.0, 360.0) - 180.0; return mod(h + sign(d) * min(abs(d), amt) + 360.0, 360.0); }
vec3 ramp(vec3 c, float k) {   // gen.js ramp (BAKED 1): a colour (0..255) a step along its own ramp
  if (k == 1.0) return clamp(trunc(c), 0.0, 255.0);
  vec3 q = rgb2hsv(c / 255.0); float h = q.x, s = q.y, v = q.z;
  if (k < 1.0) { float t = min(1.0, 1.0 - k); v *= k;
    if (s < 0.12) { h = s < 0.04 ? COOL : toward(h, COOL, 70.0 * t); s += 0.1 * t; } else { h = toward(h, COOL, 44.0 * t); s = min(0.92, s + (1.0 - s) * 0.32 * t); } }
  else { float t = min(1.0, k - 1.0), s0 = s; if (s > 0.06) h = toward(h, WARM, 40.0 * t); v *= k; s *= 1.0 - 0.55 * t; if (v > 1.0) v = 1.0;
    if (v > 0.9) { float f = (v - 0.9) / 0.1; if (s0 < 0.01) h = WARM; s = max(s, max(min(s0, 0.06), 0.035) * f); } }
  return clamp(trunc(hsv2rgb(vec3(h, s, v)) * 255.0), 0.0, 255.0);
}
float b255(float v) { return floor(v * 255.0 + 0.5); }
`;
/* The near trees' turning leaves (life.js flicker): of one set, each leaf's lit colour moved along its ramp by the ratio of
 * its tones turned and not (plane: r its set + 1, g its two tones' places in TONES), every other pixel left empty. */
const FS_FLICKER = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D uLit, uPlane; uniform float uSet; uniform ivec2 uOff, uLitOff;   // (where this picture and the lit one lie in their pages)
out vec4 o;
` + COLOUR + `
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) - uOff; vec4 L = texelFetch(uLit, p + uLitOff, 0), Q = texelFetch(uPlane, p, 0);
  if (L.a == 0.0 || b255(Q.r) != uSet + 1.0) { o = vec4(0.0); return; }
  const float T[4] = float[4](0.58, 0.72, 1.0, 1.2); int k = int(b255(Q.g));
  vec3 lit = floor(L.rgb / L.a * 255.0 + 0.5);
  o = vec4(ramp(lit, T[k & 3] / T[k >> 2]) / 255.0, 1.0);
}`;
const HARMONIZE = `
vec3 harmonize(vec3 c) {   // lighting.js harmonize: the colour script
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), v = mx / 255.0, sat = mx > 0.0 ? (mx - mn) / mx : 0.0;
  if (sat < 0.06) return c;
  float h = mx == mn ? 0.0 : mx == c.r ? (c.g - c.b) / (mx - mn) : mx == c.g ? (c.b - c.r) / (mx - mn) + 2.0 : (c.r - c.g) / (mx - mn) + 4.0;
  h = mod(h * 60.0 + 360.0, 360.0);
  float best = uKeyHues.x, bd = 999.0;
  for (int i = 0; i < 3; i++) { if (i >= uNHues) break; float kh = uKeyHues[i], dd = abs(mod(kh - h + 540.0, 360.0) - 180.0); if (dd < bd) { bd = dd; best = kh; } }
  h = pull(h, best, min(bd, 32.0) * uKeyK);
  if (v < 0.42) h = pull(h, uKeyShadow, (0.42 - v) / 0.42 * 40.0 * uKeyK);
  float cc = v * sat, x = cc * (1.0 - abs(mod(h / 60.0, 2.0) - 1.0)), oo = v - cc; int s6 = int(floor(h / 60.0)) % 6;
  vec3 r = s6 == 0 ? vec3(cc, x, 0) : s6 == 1 ? vec3(x, cc, 0) : s6 == 2 ? vec3(0, cc, x) : s6 == 3 ? vec3(0, x, cc) : s6 == 4 ? vec3(x, 0, cc) : vec3(cc, 0, x);
  return (r + oo) * 255.0;
}
`;
const FS = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D uBase, uNrm, uAux; uniform ivec2 uSrc;   // uSrc: where the source lies in its textures (a small one shares an atlas page)   // aux: r the pixel's rule (0 none, 1..8 model visibility, 9 calibrated, else its tone x100), g its shade, b the sky shut out
uniform ivec2 uSize, uOff; uniform bool uFlip; uniform int uAx;   // uOff: where the picture lies in its page
uniform vec3 uZl, uAdd, uD, uHu, uHd, uHx, uHz, uHb; uniform float uK, uMt, uH, uHFar;   // the one light (lighting.js lightBase): direct, the dome, the bounce; mt what the air leaves, zl its own light, h how much air
uniform vec3 uWarm, uCool, uNight, uSkyH; uniform float uFill, uTerm, uFlatS, uFlatD, uScot, uAerial;   // the painter (sky.js painterParams)
uniform vec3 uAlpen; uniform float uAlpenY;   // the peaks' afterglow after sunset (engine step 7), by the pixel's height above the horizon
uniform bool uSun, uRelight, uKeys; uniform vec3 uSunV, uSunH, uSunCol; uniform float uSunKK, uSunK;
uniform bool uSunLow; uniform vec3 uSunG, uSunR;   // the sun's true height: each facing's share of the direct light (lighting.js lightParams g)
uniform float uLampOn, uAsleep, uPane, uWet, uGlass, uWetGloss, uTilt, uDry;   // uTilt: how far the rain leans, its drift over its fall (+: come from the right); uDry: how much the sun has taken back of a face it stands square on
uniform highp sampler2D MATT;   // the materials' properties by id (materials.js PX.materialTable, gbgl.js PX.materialTexture)
vec4 matRow(float id, int row) { return texelFetch(MATT, ivec2(int(id), row), 0); }
uniform float uSnow, uSnowSide, uSnowThin, uThaw; uniform vec3 uSnowCol, uSnowRow;   // snow lying on it: how much at most (0: none), its colour, the trodden rows (y0, y1, the share they keep); uSnowSide: how much an upright face takes of it (snow is blown at one, rime lies only on what faces the sky); uSnowThin: how much of its thinness (the light through it) a blade or a leaf takes of it on every side, having no warmth of its own to keep it off (not a crown's: its leaves face each other, not the sky); uThaw: how much the sun has taken of it off a face square to it
uniform vec3 uKeyHues; uniform int uNHues; uniform float uKeyShadow, uKeyK;
out vec4 o;
const float STEP = ${PX.LIGHT_STEP}, EDGE = ${PX.LIGHT_EDGE};
` + COLOUR + `
const int STONE = ${PX.matId("stone")}, BRICK = ${PX.matId("brick")};   // (a picture drawn before every pixel had a material: its gloss byte 1, 2 - materials.js's ids, kept in order)
int midOf(vec4 A, float m) { int i = int(b255(A.a)); return i > 0 ? i : m == 1.0 ? STONE : m == 2.0 ? BRICK : 0; }
float wrapOf(int i) { vec4 r = matRow(float(i), 1); return i > 0 && r.z < 2.0 ? r.x : 0.0; }   // (how far round past the shade the light reaches; none for a banded one)
// snow lying: laid into the surface's own colour (so the sun, the shadows, the hour and the lamps light it as they light the
// ground) where it faces the sky, by what it is made of and how much of the sky it sees - gbgl.js lays the same into the
// albedo, lighting.js the same on the processor
float snowAt(int y, vec4 N, int mi, float vs) {
  if (uSnow <= 0.0) return 0.0;
  float ny = b255(N.g) / 127.5 - 1.0, row = float(y) >= uSnowRow.x && float(y) < uSnowRow.y ? uSnowRow.z : 1.0;
  float thaw = 0.0; if (uThaw > 0.0 && uSun) { float nx = (b255(N.r) / 127.5 - 1.0) * (uFlip ? -1.0 : 1.0); thaw = uThaw * max(0.0, dot(vec3(nx, ny, sqrt(max(0.0, 1.0 - nx * nx - ny * ny))), uSunV)); }
  float side = min(1.0, uSnowSide + uSnowThin * (matRow(float(mi), 7).x > 0.0 ? 0.0 : matRow(float(mi), 1).y));
  return uSnow * matRow(float(mi), 5).x * vs * clamp(side - (1.0 - side) * ny, 0.0, 1.0) * row * (1.0 - min(1.0, thaw));
}
float pull(float t, float to, float amt) { float d = mod(to - t + 540.0, 360.0) - 180.0; return mod(t + sign(d) * min(abs(d), amt) + 360.0, 360.0); }
`+ HARMONIZE + `vec3 nOf(vec4 n) { float x = b255(n.r) / 127.5 - 1.0, y = b255(n.g) / 127.5 - 1.0; return vec3(x * (uFlip ? -1.0 : 1.0), y, sqrt(max(0.0, 1.0 - x * x - y * y))); }   // (z from x, y: z's byte is the relief, normals.js)
// How much of the direct light a facing takes, against the one its drawing was made for (lighting.js takes): past that, it
// eases off as the eye does before a bright field, so no surface runs into the ceiling.
float takes(vec3 n, float ru, float tr) {
  float gb = (ru >= 1.0 && ru <= 8.0) ? 0.579 : mix(dot(n, uSunR), 0.579, min(1.0, 2.0 * tr)), m = min(1.5, max(0.0, dot(n, uSunG)) / max(0.2, gb));
  return m > 1.0 ? 1.0 + (m - 1.0) * ${PX.LIGHT_EASE} : m;
}
float tcOf(vec3 n, float wr, float rule, float tr) {   // the tone a facing gives in the direct light (lightBase tc); wr: its material's wrap
  if (uSunLow) { float m = takes(n, rule, tr) - 1.0; if (m < 0.0) m /= 1.0 + wr; return 1.0 + clamp(m * uSunK, -(uRelight ? 0.3 : 0.2), 0.2); }   // (one answer to how lit it is: the step along its ramp and its brightness both come of it)
  float dd = (rule >= 1.0 && rule <= 8.0) ? dot(n, uSunV) - 0.32 : uRelight ? dot(n, uSunV) - (n.x * 0.585 - n.y * 0.585 + n.z * 0.579) : dot(n, uSunV) - uSunV.z, cap = uRelight ? 0.3 : 0.2;
  if (dd < 0.0) dd /= 1.0 + wr;
  return 1.0 + clamp(dd * uSunKK * (uRelight ? 1.3 : 1.0), -cap, cap);
}
float s2l(float v) { v /= 255.0; return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4); }
vec3 s2l(vec3 c) { return vec3(s2l(c.r), s2l(c.g), s2l(c.b)); }
float l2s(float v) { return (v <= 0.0031308 ? 12.92 * max(0.0, v) : 1.055 * pow(v, 1.0 / 2.4) - 0.055) * 255.0; }
vec3 l2s(vec3 v) { return vec3(l2s(v.r), l2s(v.g), l2s(v.b)); }
bool litByFacing(float ru) { return (ru >= 1.0 && ru <= 8.0) || (uRelight ? ru == 9.0 : ru == 0.0); }
float upLate(ivec2 q) { if (uAsleep <= 0.0) return 1.0; int P = int(uPane), a = q.x / P, b = q.y / P; return (float((a * 73 + b * 151 + a * b * 31) % 97) + 0.5) / 97.0 >= uAsleep ? 1.0 : 0.0; }   // (PX.upLate)
float snowBy(ivec2 q) {   // what a neighbour takes (rime bridges a gap a pixel wide, a tile's joint; lightBase the same)
  if (q.x < 0 || q.y < 0 || q.x >= uSize.x || q.y >= uSize.y || texelFetch(uBase, q + uSrc, 0).a == 0.0) return 0.0;
  vec4 Nq = texelFetch(uNrm, q + uSrc, 0), Aq = texelFetch(uAux, q + uSrc, 0); float mq = b255(Nq.a);
  return mq >= 254.0 ? 0.0 : snowAt(q.y, Nq, midOf(Aq, mq), 1.0 - b255(Aq.b) / 255.0);
}
void main() {
  int X = int(gl_FragCoord.x) - uOff.x, Y = int(gl_FragCoord.y) - uOff.y, x = uFlip ? uSize.x - 1 - X : X, y = Y;   // (written turned over: read from the mirrored column)
  ivec2 p = ivec2(x, y);
  vec4 B = texelFetch(uBase, p + uSrc, 0); float a = b255(B.a);
  if (a == 0.0) { o = vec4(0.0); return; }
  vec3 c = vec3(b255(B.r), b255(B.g), b255(B.b));
  vec4 N = texelFetch(uNrm, p + uSrc, 0), A = texelFetch(uAux, p + uSrc, 0); float mat = b255(N.a), ru = b255(A.r);
  vec3 col;
  if (mat == 255.0) col = c * uK + uAdd;   // all its own light: not lit
  else {
    bool lamp = mat == 254.0; float lampOn = lamp ? uLampOn * upLate(p) : 0.0, glow = lamp ? lampOn : mat >= 128.0 ? (mat - 127.0) / 126.0 : 0.0;
    vec3 c0 = lamp ? vec3(58, 68, 86) : c;
    int mi = midOf(A, mat); vec4 M4 = matRow(float(mi), 4), ML = mi > 0 ? vec4(M4.y, matRow(float(mi), 1).y, M4.z, M4.w) : vec4(1.0, 0.0, 0.0, 0.0);   // its material: shadow share, transmit, wet dark, wet gloss
    vec4 Med = matRow(float(mi), 7);   // a porous body the light goes into (a crown's leaves): its extinction, single scattering albedo, asymmetry
    float vs = 1.0 - b255(A.b) / 255.0;   // the sky's visibility (V_sky: contact, an eave, an arch's underside)
    { float sn = lamp ? 0.0 : snowAt(y, N, mi, vs); if (uSnow > 0.0 && uSnowThin > 0.0 && !lamp) sn = max(sn, max(min(snowBy(p + ivec2(0, -1)), snowBy(p + ivec2(0, 1))), min(snowBy(p + ivec2(-1, 0)), snowBy(p + ivec2(1, 0))))); if (sn > 0.0) c0 += (uSnowCol - c0) * sn; }   // (before the rain: snow lying is not wet ground)
    vec3 nw = nOf(N);
    float wet = uWet * vs * clamp(0.3 + 0.7 * (nw.x * uTilt - nw.y), 0.0, 1.0);   // (the rain reaches what sees the sky, along its own slant: level ground always takes the same, a wall the more the wind drives at it, its lee stays dry; lightBase the same)
    if (uDry > 0.0 && uSun) wet = max(0.0, wet - uDry * max(0.0, dot(nw, uSunV)) * (1.0 - b255(A.g) / 255.0));   // (and the sun dries first what it stands on)
    if (ML.z > 0.0 && wet > 0.0) { float q = 1.0 - ML.z * wet, m = (c0.r + c0.g + c0.b) / 3.0, sa = 1.0 + 0.8 * ML.z * wet; c0 = clamp((m + (c0 - m) * sa) * vec3(q, q, q * 1.03), 0.0, 255.0); }   // (darker and deeper in colour)
    float sh = b255(A.g) / 255.0;   // how much of the direct light is kept off
    const ivec2 NB[4] = ivec2[4](ivec2(-1, 0), ivec2(1, 0), ivec2(0, -1), ivec2(0, 1));
    bool volume = Med.x > 0.0;
    float V = 1.0 - sh * ML.x;
    if (ru >= 1.0 && ru <= 8.0) V *= volume ? exp(-Med.x * (8.0 - ru)) : 1.0 - 0.12 * (8.0 - ru);
    float fd = uFlatD * uH, fs = min(1.0, uFlatS * sh + fd);   // the painter's masses: texture eased with distance and in shadow
    vec3 c1 = c0, c2 = c0;
    if (fs > 0.0) { vec3 av = vec3(0.0); float n = 0.0;
      for (int i = 0; i < 4; i++) { ivec2 q = p + NB[i]; if (q.x < 0 || q.y < 0 || q.x >= uSize.x || q.y >= uSize.y) continue; vec4 Bq = texelFetch(uBase, q + uSrc, 0);
        if (Bq.a == 0.0) continue; vec3 cq = vec3(b255(Bq.r), b255(Bq.g), b255(Bq.b));
        if (uSnow > 0.0) { vec4 Nq = texelFetch(uNrm, q + uSrc, 0), Aq = texelFetch(uAux, q + uSrc, 0); float mq = b255(Nq.a);
          if (mq < 254.0) cq += (uSnowCol - cq) * snowAt(q.y, Nq, midOf(Aq, mq), 1.0 - b255(Aq.b) / 255.0); }   // (its neighbours snowed as it is)
        av += cq; n += 1.0; }
      if (n > 0.0) { av /= n; c1 += (av - c0) * fd; c2 += (av - c0) * fs; } }
    vec3 cS = c1, cN = c2;   // the colour the direct light falls on (its facing's step), and the neutral one the sky lights (a rule's tone undone)
    if (ru >= 10.0 && ru != 100.0) cN = ramp(max(vec3(1.0), trunc(c2)), 100.0 / ru);
    float step_ = 1.0;   // (the step its light has already moved its colour along its ramp)
    vec3 n = nOf(N); bool lifted = uSun && litByFacing(ru);
    if (lifted) {
      float tc = tcOf(n, wrapOf(mi), ru, ML.y);
      float lo = 1.0 + floor((tc - 1.0) / STEP + 1e-6) * STEP, fr = (tc - lo) / STEP, t = fr >= 0.5 ? lo + STEP : lo;
      if (fr > 0.5 - EDGE / 2.0 && fr < 0.5 + EDGE / 2.0) {   // near a step's edge: broken by the dither where a neighbour falls on another step
        float k0 = floor((tc - 1.0) / STEP + 0.5); bool edge = false;
        for (int i = 0; i < 4; i++) {
          ivec2 q = p + NB[i];
          if (q.x < 0 || q.y < 0 || q.x >= uSize.x || q.y >= uSize.y) continue;
          if (texelFetch(uBase, q + uSrc, 0).a == 0.0) continue;
          vec4 Nj = texelFetch(uNrm, q + uSrc, 0), Aj = texelFetch(uAux, q + uSrc, 0); float mj = b255(Nj.a);
          if (mj == 255.0 || mj == 254.0 || !litByFacing(b255(Aj.r))) continue;
          int mij = midOf(Aj, mj); float tj = tcOf(nOf(Nj), wrapOf(mij), b255(Aj.r), mij > 0 ? matRow(float(mij), 1).y : 0.0);
          if (floor((tj - 1.0) / STEP + 0.5) != k0) { edge = true; break; }
        }
        if (edge) { float e = clamp((fr - 0.5) / EDGE + 0.5, 0.0, 1.0); t = lo + STEP * e * e * (3.0 - 2.0 * e); }   // (each pixel its own tone across the edge: lighting.js)
      }
      float tq = floor(t * 100.0 + 0.5) / 100.0;
      if (!volume && tq != 1.0) { cS = ramp(max(vec3(1.0), trunc(c1)), tq); step_ = tq; }
    }
    float up = (1.0 - n.y) / 2.0;   // the facing's share of the dome (image y down: up is -1)
    float gk = 1.0;
    if (uSun && uSunLow && !lamp) gk = floor(takes(n, ru, ML.y) * 8.0 + 0.5) / 8.0 / pow(step_, 2.2);   // (in eighths: painted steps; what the ramp's step has given is not given twice)
    if (volume && uSun) {
      float mu = dot(n,uSunV), chord = sqrt(mu*mu+0.25)-mu;
      float hl = 0.5+0.5*mu;   // (leaves scatter: the light goes round a crown, falling off softly)
      gk = Med.y*(0.10+1.3*hl*hl) + ML.y*exp(-chord)*(1.0-Med.z*uSunV.z);
    }
    if (volume && uSun) { float tv = 1.0 + floor(clamp((gk * V - 0.45) * 0.55, -0.24, 0.16) / STEP + 0.5) * STEP; if (tv != 1.0) { cS = ramp(max(vec3(1.0), trunc(c1)), tv); gk /= pow(tv, 2.2); } }   // (and its colour a step along its ramp by how lit it is: warm where the sun strikes, cool in the crown)
    vec3 su = s2l(cS) * uD * V * gk;
    if (!volume && ML.y > 0.0 && uSun) { vec3 nb = nOf(N); su += s2l(cN) * uD * (min(1.5, max(0.0, -dot(nb, uSunV)) / 0.579) * ML.y * V); }   // light through it from behind, in the same measure as the light on its face (gk: 1 at the drawing's own incidence; lighting.js the same)
    vec3 sk = s2l(cN) * max(vec3(0.0), uHd + (uHu - uHd) * up + uHb * (1.0 - n.y * n.y) + uHx * n.x + uHz * n.z) * uFill * vs;
    vec3 L = su * uWarm + sk * uCool;   // warm light, cool shadow, each on its own term
    const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
    if (uTerm > 0.0) { float ls = dot(su, LW), lk = dot(sk, LW), wsh = lk / max(1e-9, ls + lk), tt = uTerm * (1.0 - abs(2.0 * wsh - 1.0)), Y = dot(L, LW); L = Y + (L - Y) * (1.0 + tt); }
    { float wy = clamp((uAlpenY - float(y)) / 6.0 + 0.5, 0.0, 1.0); if (wy > 0.0) L += s2l(cN) * uAlpen * wy; }   // the last sun on what stands high enough to see it (engine: alpenY)
    if (uScot > 0.0) { float Ys = dot(L, vec3(0.05, 0.62, 0.33)); L = L + (Ys * uNight - L) * uScot; }   // the rods' sight
    // (a piece that recedes - landmesh.js - stands deeper in the air toward its first row: uHFar there, uH at its last)
    float hRow = uHFar >= 0.0 ? max(0.0, mix(uHFar, uH, float(y) / max(1.0, float(uSize.y - 1)))) : uH;
    float trans = uHFar >= 0.0 ? 1.0 - hRow : uMt, air = uHFar >= 0.0 ? hRow / max(1e-4, uH) : 1.0;
    L=max(L,0.0)*trans+uZl*air;
    if (uAerial > 0.0) { float Y = dot(L, LW), q = uAerial * uH; L = L + (Y * uSkyH - L) * q; }   // the painter's distance
    vec3 r = l2s(L) * uK + uAdd;
    if (lifted) {
      float gl = lamp ? floor(uGlass * (1.0 - lampOn) + 0.5) : max(mat < 128.0 ? mat : 0.0, floor(wet * uWetGloss * ML.w + 0.5));   // (wet: its film's shine)
      if (gl > 0.0 && gl < 128.0) {   // the shine
        float ndh = max(0.0, dot(n, uSunH)), sp2 = ndh > 0.0 ? pow(ndh, 6.0 + gl / 6.0) * (gl / 254.0) * uSunK : 0.0;
        float q = (sp2 > 0.5 ? 1.0 : sp2 > 0.25 ? 0.6 : sp2 > 0.1 ? 0.3 : 0.0) * V;
        r += q * 150.0 * uSunCol;
      }
    }
    float mx = max(r.r, max(r.g, r.b)); if (mx > 255.0) r *= 255.0 / mx;   // matte: brighter, never whiter
    if (uKeys) r = harmonize(clamp(r, 0.0, 255.0));
    if (glow > 0.0) r = r * (1.0 - glow) + (c * uK + uAdd) * glow;
    col = r;
  }
  vec3 v = clamp(floor(col + 0.5), 0.0, 255.0) / 255.0, al = vec3(a / 255.0);
  o = vec4(floor(v * al * 255.0 + 0.5) / 255.0, a / 255.0);   // premultiplied, as every picture the stand-in draws
}`;

class ChipLight {
  constructor(g2d) {
    const gl = this.gl = g2d.gl; this.g2d = g2d;
    if (gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) <= UNIT.AUX) throw new Error("chiplight: too few texture units");
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("chiplight: " + gl.getShaderInfoLog(s)); return s; };
    const prog = (fs) => { const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error("chiplight: " + gl.getProgramInfoLog(pr));
      gl.useProgram(pr); const u = {}, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(pr, i).name.replace(/\[0\]$/, ""); u[nm] = gl.getUniformLocation(pr, nm); } return [pr, u]; };
    let u; [this.prog, u] = prog(FS); this.u = u;
    gl.uniform1i(u.uBase, UNIT.BASE); gl.uniform1i(u.MATT, PX.MAT_UNIT); gl.uniform1i(u.uNrm, UNIT.NRM); gl.uniform1i(u.uAux, UNIT.AUX);
    gl.uniform1f(u.uGlass, PX.GLOSS.glass); gl.uniform1f(u.uWetGloss, PX.GLOSS.wet);
    [this.fprog, this.fu] = prog(FS_FLICKER); gl.uniform1i(this.fu.uLit, UNIT.BASE); gl.uniform1i(this.fu.uPlane, UNIT.NRM);
    gl.useProgram(g2d.prog);
    this.live = new Set(); this.srcs = new Set();       // what it holds, for letting the longest unused go past the budget (sweep)
    this.vao = gl.createVertexArray(); gl.bindVertexArray(g2d.vao);
    this.fbo = gl.createFramebuffer();
    this.bytes = 0; this.passes = 0; this.lastPasses = 0; this.uploads = 0;
    this.pages = []; this.cells = new Map();   // (cells let go, by size)
    this.spages = []; this.scells = new Map();   // the small sources' atlas: pages of three textures (base, facings, aux), cells by size
    this.spare = new Map(); this.spareBytes = 0;    // a large source's textures let go, by size, for the next of that size (up to SPARE bytes)
  }
  tex(w, h, fmt, data) {   // a texture of bytes, nearest, edge-clamped; data null: empty (a target)
    const spare = data && this.spare.get(w + "x" + h + "x" + fmt);   // one of this size let go lately: filled, not made (no driver allocation)
    if (spare && spare.length) { const t = spare.pop(); this.spareBytes -= w * h * fmt; this.bytes += w * h * fmt; this.upload(t, w, h, fmt, data); return t; }
    const gl = this.gl, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UNIT.BASE); gl.bindTexture(gl.TEXTURE_2D, t);   // (on a unit of its own: binding on whatever unit is active would take another pass's texture off it)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const [ifmt, f] = fmt === 2 ? [gl.RG8, gl.RG] : [gl.RGBA8, gl.RGBA];
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, f, gl.UNSIGNED_BYTE, data || null);
    this.bytes += w * h * fmt; return t;
  }
  upload(t, w, h, fmt, data, x = 0, y = 0) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + UNIT.BASE); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, fmt === 2 ? gl.RG : gl.RGBA, gl.UNSIGNED_BYTE, data); this.uploads++; }
  /* the source's own textures on the chip (src.chipM): base, facings, rule and shade; each uploaded again only when it changes */
  material(src, base, shade, sv, ao = null) {
    const gl = this.gl, { w, h } = src; let M = src.chipM && src.chipM.owner === this ? src.chipM : null;   // (a source kept from another engine's chip - the app opened again - is made anew here)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (!M) {
      const nrm = src.nrmPacked || PX.normalsPacked(src), N = w * h;
      // (a small source - a critter, a stander, a sprite's pose - in a cell of the atlas: three textures each, made and let go
      // as things came into view, were driver allocations every few frames once the chip was at its budget)
      const sc = this.scell(w, h);
      if (sc) { M = src.chipM = { owner: this, w, h, base: sc.pg.base, nrm: sc.pg.nrm, aux: sc.pg.aux, sx: sc.x, sy: sc.y, cell: sc, b: base, s: undefined, ru: null, ao: undefined };
        this.upload(M.base, w, h, 4, base, sc.x, sc.y); this.upload(M.nrm, w, h, 4, nrm, sc.x, sc.y); }
      else M = src.chipM = { owner: this, w, h, base: this.tex(w, h, 4, base), b: base, nrm: this.tex(w, h, 4, nrm), aux: null, sx: 0, sy: 0, s: undefined, ru: null, ao: undefined };
      M.ru = new Uint8Array(N * 4); M.rt = undefined;
    } else if (M.b !== base) { this.upload(M.base, w, h, 4, base, M.sx, M.sy); M.b = base; }
    if (M.nv !== (src.nrmV || 0)) { if (M.nv !== undefined) this.upload(M.nrm, w, h, 4, src.nrmPacked, M.sx, M.sy); M.nv = src.nrmV || 0; }   // (its relief come back from the builders: normals.js)
    // aux r: 0 lit by nothing of its own, 9 lit by its facing, else a rule's tone x100 (10..250: its neutral colour for the
    // sky's light, lighting.js ruleBase's base.tone) - new with each base; g: the shade, new each time it is baked
    const tone = base && base.tone || null, rule = src.rule; let ruNew = M.rt !== tone;
    if (ruNew) { const ru = M.ru, N = w * h; if (rule) for (let i = 0; i < N; i++) { const r = rule[i]; ru[i * 4] = r === 8 ? 8 - (tone ? tone[i] : 0) : r === 9 ? 9 : r ? (tone ? Math.max(10, tone[i] || 100) : 100) : 0; } M.rt = tone; }
    // aux b: the sky shut out (V_sky = 1 - b / 255): what its drawing marked (src.occ) and its contact (ao), the most of the two
    if (M.mv !== (src.mid || null)) { const ru = M.ru, N = w * h, mid = src.mid || null; for (let i = 0; i < N; i++) ru[i * 4 + 3] = mid ? mid[i] : 0; M.mv = src.mid || null; ruNew = true; }   // aux a: its material id (materials.js)
    const aoNew = M.ao !== ao; if (aoNew || ruNew && M.ao === undefined) { const ru = M.ru, N = w * h, oc = src.occ || null; for (let i = 0; i < N; i++) ru[i * 4 + 2] = Math.max(oc ? oc[i] : 0, ao ? ao[i] : 0); M.ao = ao; }
    if (ruNew || aoNew || M.s !== shade || M.sv !== sv || !M.aux || (M.cell && !M.auxIn)) {
      const ru = M.ru; if (shade) for (let i = 0, N = w * h; i < N; i++) ru[i * 4 + 1] = shade[i]; else if (M.s) for (let i = 0, N = w * h; i < N; i++) ru[i * 4 + 1] = 0;
      if (M.cell) { this.upload(M.aux, w, h, 4, ru, M.sx, M.sy); M.auxIn = true; } else if (!M.aux) M.aux = this.tex(w, h, 4, ru); else this.upload(M.aux, w, h, 4, ru);
      M.s = shade; M.sv = sv;
    }
    M.used = this.g2d.frameNo; this.srcs.add(src);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    return M;
  }
  /* A cell of w x h (and its clear rim) in a page: a cell let go of that size, room on a shelf, a new page; null when
   * every page is full (the caller makes a texture of its own). */
  cell(w, h, avoid = null, recycled = false) {   // avoid: a page not to use (the one a pass reads while it draws: the chip refuses a draw into the texture it samples)
    const W2 = w + 2, H2 = h + 2, key = W2 + "x" + H2, L = this.cells.get(key);
    let r = null;
    if (L) for (let i = L.length - 1; i >= 0; i--) if (L[i].pg.t !== avoid) { r = L.splice(i, 1)[0]; break; }
    if (!r) for (let i = 0; i <= this.pages.length && !r; i++) {
      let pg = this.pages[i]; if (pg && pg.t === avoid) continue;
      if (!pg) { if (this.pages.length >= PAGES) break; const gl = this.gl, t = this.tex(PAGE, PAGE, 4, null); this.bytes -= PAGE * PAGE * 4;
        this.pageBytes = (this.pages.length + 1) * PAGE * PAGE * 4; const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.g2d.resize(); pg = { t, fbo, shelves: [], top: 0 }; this.pages.push(pg); }
      for (const sh of pg.shelves) if (sh.h >= H2 && sh.h <= H2 + 8 + (H2 >> 3) && sh.x + W2 <= PAGE) { r = { pg, x: sh.x, y: sh.y, W2, H2, key }; sh.x += W2; break; }
      if (!r && pg.top + H2 <= PAGE) { pg.shelves.push({ y: pg.top, h: H2, x: W2 }); r = { pg, x: 0, y: pg.top, W2, H2, key }; pg.top += H2; }
    }
    if (!r && !recycled && this.recycle(this.pages, avoid, (pg) => [...this.live].filter((p) => p.chip.cell && p.chip.cell.pg === pg), (p) => p.chip.used, (p) => this.drop(p), this.cells)) return this.cell(w, h, avoid, true);
    if (!r) return null;
    const gl = this.gl; this.g2d.flush(); gl.bindFramebuffer(gl.FRAMEBUFFER, r.pg.fbo); gl.enable(gl.SCISSOR_TEST); gl.scissor(r.x, r.y, W2, H2);   // (clear: the rim, and what was there)
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.SCISSOR_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.g2d.resize();
    return r;
  }
  /* A cell for a small source in the atlas (SPAGE square pages of base, facings and aux): a cell let go of its size, room on
   * a shelf, a new page (up to SPAGES); full, the longest unused small sources of that size let go; null when it is too big. */
  scell(w, h) {
    if (w > SMAX || h > SMAX) return null;
    const key = w + "x" + h, f = this.g2d.frameNo, take = () => { const L = this.scells.get(key); if (L && L.length) return L.pop();
      for (let i = 0; i <= this.spages.length; i++) { let pg = this.spages[i];
        if (!pg) { if (this.spages.length >= SPAGES) return null;
          pg = { base: this.tex(SPAGE, SPAGE, 4, null), nrm: this.tex(SPAGE, SPAGE, 4, null), aux: this.tex(SPAGE, SPAGE, 4, null), shelves: [], top: 0 };
          this.bytes -= SPAGE * SPAGE * 10; this.spages.push(pg); }
        for (const sh of pg.shelves) if (sh.h >= h && sh.h <= h + 4 + (h >> 3) && sh.x + w <= SPAGE) { const r = { pg, x: sh.x, y: sh.y, key }; sh.x += w; return r; }
        if (pg.top + h <= SPAGE) { pg.shelves.push({ y: pg.top, h, x: w }); const r = { pg, x: 0, y: pg.top, key }; pg.top += h; return r; } }
      return null; };
    let r = take();
    if (!r && this.recycle(this.spages, null, (pg) => [...this.srcs].filter((s) => s.chipM && s.chipM.cell && s.chipM.cell.pg === pg), (s) => s.chipM.used, (s) => this.letGo(s), this.scells)) r = take();
    if (!r) { const old = [...this.srcs].filter((s) => s.chipM && s.chipM.cell && (s.chipM.used || 0) < f - 2).sort((a, b) => a.chipM.used - b.chipM.used);
      for (const s of old.filter((s) => s.chipM.cell.key === key).slice(0, 4)) this.letGo(s);
      r = take(); }
    return r;
  }
  /* Nothing fits: the page used least lately emptied whole and its shelves begun again. Cells let go are kept by their
   * size and never joined, so over hours a page fills with holes of sizes nobody asks for (pw soak days=1: 385 sizes,
   * new pictures given textures of their own, 46 MB); a whole page let go is room for anything. Not a page with
   * anything drawn in the last two frames (it would be blank a frame), nor avoid. Its pictures are lit again when wanted. */
  recycle(pages, avoid, on, usedOf, drop, freed) {
    const f = this.g2d.frameNo; let best = null, bestU = Infinity;
    for (const pg of pages) { if (pg.t === avoid || pg.base === avoid) continue; const L = on(pg); let u = -1; for (const o of L) u = Math.max(u, usedOf(o) || 0);
      if (u >= f - 2) continue; if (u < bestU) { bestU = u; best = [pg, L]; } }
    if (!best) return false;
    const [pg, L] = best; for (const o of L) drop(o);
    for (const [k, C] of freed) { const keep = C.filter((c) => c.pg !== pg); if (keep.length) freed.set(k, keep); else freed.delete(k); }
    pg.shelves = []; pg.top = 0; this.recycles = (this.recycles || 0) + 1; return true;
  }
  /* A new picture of w x h: a cell in a page, or a texture of its own. pic.chip is what gl2d draws: its texture, its
   * size, where it lies in it (ox, oy) and the texture's whole size (tw, th).
   * own: always a texture of its own - for what is lit in the middle of a frame: a page the screen's drawing already reads
   * cannot be lit into before that drawing is finished, and the tiling chip then stores the whole screen and loads it back. */
  newPic(w, h, avoid = null, own = false) {
    let r = own ? null : this.cell(w, h, avoid);
    if (!r && !own) {                                            // every page full: what has not been drawn for longest let go, until a cell of this size is free
      const f = this.g2d.frameNo, key = (w + 2) + "x" + (h + 2), old = [...this.live].filter((p) => p.chip.cell && (p.chip.used || 0) < f - 2).sort((a, b) => (a.chip.used || 0) - (b.chip.used || 0));
      for (const p of old.filter((p) => p.chip.cell.key === key).slice(0, 1)) this.drop(p);
      r = this.cell(w, h, avoid);
      if (!r) { for (const p of old.slice(0, Math.ceil(old.length / 2))) this.drop(p); r = this.cell(w, h, avoid); }   // (none of its size: half the oldest ones, for shelves of their sizes)
    }
    const pic = { owner: this, isLit: true, width: w, height: h, raw: () => this.raw(pic) };
    pic.chip = r ? { t: r.pg.t, fbo: r.pg.fbo, w, h, ox: r.x + 1, oy: r.y + 1, tw: PAGE, th: PAGE, cell: r, lit: true } : { t: this.tex(w, h, 4, null), fbo: null, w, h, ox: 0, oy: 0, tw: w, th: h, lit: true };
    return pic;
  }
  light(src, P, opts = {}) {
    const gl = this.gl, g = this.g2d, u = this.u, { w, h } = src, flip = !!opts.flip, shade = opts.shade || null;
    const M = this.material(src, opts.base || src.rgba, shade, opts.sv, opts.ao || null);
    let pic = opts.into && opts.into.chip && opts.into.chip.t && opts.into.owner === this && opts.into.chip.w === w && opts.into.chip.h === h ? opts.into : null;
    if (!pic) pic = this.newPic(w, h, null, !!opts.own);
    pic.lies = P.snow || 0; pic.liesSide = P.snowSide ?? 0.3;   // (what lies on it: the G-buffer lays the same into its own colour)
    pic.gsrc = src; pic.gflip = flip; pic.v = (pic.v || 0) + 1; pic.chip.used = g.frameNo; this.live.add(pic);
    this.into(pic.chip);
    gl.useProgram(this.prog); gl.uniform2i(u.uOff, pic.chip.ox, pic.chip.oy);
    gl.activeTexture(gl.TEXTURE0 + UNIT.BASE); gl.bindTexture(gl.TEXTURE_2D, M.base);
    gl.activeTexture(gl.TEXTURE0 + UNIT.NRM); gl.bindTexture(gl.TEXTURE_2D, M.nrm);
    gl.activeTexture(gl.TEXTURE0 + UNIT.AUX); gl.bindTexture(gl.TEXTURE_2D, M.aux);
    gl.uniform2i(u.uSize, w, h); gl.uniform2i(u.uSrc, M.sx, M.sy); gl.uniform1i(u.uFlip, flip ? 1 : 0); gl.uniform1i(u.uAx, (opts.ax || 0) | 0);
    gl.uniform3fv(u.uZl, P.zl); gl.uniform3fv(u.uAdd, P.add); gl.uniform1f(u.uK, P.k); gl.uniform1f(u.uH, P.h || 0); gl.uniform1f(u.uHFar, P.hFar ?? -1);
    { const pa = P.paint; gl.uniform3fv(u.uWarm, pa.warm); gl.uniform3fv(u.uCool, pa.cool); gl.uniform3fv(u.uNight, pa.night); gl.uniform3fv(u.uSkyH, pa.sky);
      gl.uniform1f(u.uFill, pa.fill); gl.uniform1f(u.uTerm, pa.term); gl.uniform1f(u.uFlatS, pa.flatS); gl.uniform1f(u.uFlatD, pa.flatD); gl.uniform1f(u.uScot, pa.scot); gl.uniform1f(u.uAerial, pa.aerial); }
    gl.uniform3fv(u.uAlpen, P.alpen || [0, 0, 0]); gl.uniform1f(u.uAlpenY, P.alpenY ?? PX.HORIZON - 70);
    gl.uniform3fv(u.uD, P.D); gl.uniform3fv(u.uHu, P.Hu); gl.uniform3fv(u.uHd, P.Hd); gl.uniform3fv(u.uHx, P.Hx); gl.uniform3fv(u.uHz, P.Hz); gl.uniform3fv(u.uHb, P.Hb); gl.uniform1f(u.uMt, P.mt);
    const s = P.sun; gl.uniform1i(u.uSun, s ? 1 : 0);
    if (s) { gl.uniform3f(u.uSunV, s.x, s.y, s.z); gl.uniform3f(u.uSunH, s.hx, s.hy, s.hz); gl.uniform3fv(u.uSunCol, s.col); gl.uniform1f(u.uSunKK, s.kk); gl.uniform1f(u.uSunK, s.k);
      gl.uniform1i(u.uSunLow, s.g ? 1 : 0); if (s.g) { gl.uniform3fv(u.uSunG, s.g); gl.uniform3fv(u.uSunR, s.r); } }
    else gl.uniform1i(u.uSunLow, 0);
    PX.materialTexture(gl);
    gl.uniform1i(u.uRelight, P.relight ? 1 : 0); gl.uniform1f(u.uLampOn, P.lampOn || 0); gl.uniform1f(u.uAsleep, P.asleep || 0); gl.uniform1f(u.uPane, P.pane || 4); gl.uniform1f(u.uWet, P.wet || 0); gl.uniform1f(u.uTilt, P.tilt || 0); gl.uniform1f(u.uDry, P.dry || 0);
    gl.uniform1f(u.uSnow, P.snow || 0); if (P.snow) { gl.uniform1f(u.uSnowSide, P.snowSide ?? 0.3); gl.uniform1f(u.uThaw, P.thaw || 0); gl.uniform1f(u.uSnowThin, P.snowThin || 0); gl.uniform3fv(u.uSnowCol, P.snowCol || PX.material("snow").colour); gl.uniform3fv(u.uSnowRow, P.snowRow || [0, 0, 1]); }
    const K = P.keys; gl.uniform1i(u.uKeys, K ? 1 : 0);
    if (K) { const hs = K.hues.slice(0, 3); gl.uniform3f(u.uKeyHues, hs[0] || 0, hs[1] || 0, hs[2] || 0); gl.uniform1i(u.uNHues, hs.length);
      gl.uniform1f(u.uKeyShadow, K.shadow); gl.uniform1f(u.uKeyK, K.k); }
    gl.drawArrays(gl.TRIANGLES, 0, 3); this.back();
    return pic;
  }
  into(c) { const gl = this.gl; this.g2d.flush();   // (a picture's cell: its page, the viewport over the cell alone)
    if (c.fbo) gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo); else { gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, c.t, 0); }
    gl.viewport(c.ox, c.oy, c.w, c.h); gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST); gl.bindVertexArray(this.vao); }
  back() { const gl = this.gl, g = this.g2d;   // (resize: back into the picture being drawn into, if any)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(g.prog); gl.bindVertexArray(g.vao); g.resize(); gl.enable(gl.BLEND);
    g.setBlend(g.blend === "brighten" ? g.st.op : g.blend); g.applyClip(g.clipOn || 0); this.passes++; }
  /* One set of the near trees' turning leaves from a lit piece (life.js flicker): plane, RG bytes a pixel (its set + 1, its
   * tones), uploaded once for the light's direction (plane.t); into: the set's picture before (kept). */
  flicker(lit, plane, set, into) {
    const gl = this.gl, { w, h } = lit.chip;
    if (!plane.t) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); plane.t = this.tex(w, h, 2, plane.px);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); }
    // (never on the lit piece's own page: drawing into a texture while sampling it, even another part of it, is refused)
    const reuse = into && into.chip && into.chip.t && into.owner === this && into.chip.w === w && into.chip.h === h && into.chip.t !== lit.chip.t;
    if (into && !reuse && into.owner === this) this.drop(into);
    const pic = reuse ? into : this.newPic(w, h, lit.chip.t);
    pic.v = (pic.v || 0) + 1; pic.chip.used = this.g2d.frameNo; this.live.add(pic);
    this.into(pic.chip); gl.useProgram(this.fprog); gl.uniform1f(this.fu.uSet, set); gl.uniform2i(this.fu.uOff, pic.chip.ox, pic.chip.oy); gl.uniform2i(this.fu.uLitOff, lit.chip.ox, lit.chip.oy);
    gl.activeTexture(gl.TEXTURE0 + UNIT.BASE); gl.bindTexture(gl.TEXTURE_2D, lit.chip.t); gl.activeTexture(gl.TEXTURE0 + UNIT.NRM); gl.bindTexture(gl.TEXTURE_2D, plane.t);
    gl.drawArrays(gl.TRIANGLES, 0, 3); this.back();
    return pic;
  }
  close() { for (const p of [...this.live]) this.drop(p); for (const s of [...this.srcs]) this.dropSrc(s);
    for (const pg of this.pages) { this.gl.deleteFramebuffer(pg.fbo); this.gl.deleteTexture(pg.t); } this.pages = []; this.cells.clear();
    for (const pg of this.spages) for (const t of [pg.base, pg.nrm, pg.aux]) this.gl.deleteTexture(t); this.spages = []; this.scells.clear();
    for (const L of this.spare.values()) for (const t of L) this.gl.deleteTexture(t); this.spare.clear(); this.spareBytes = 0; }
  dropPlane(plane) { if (plane && plane.t) { this.gl.deleteTexture(plane.t); this.bytes -= plane.px.length; plane.t = null; } }
  /* Past the budget, what has not been drawn or lit for longest let go (its owner lights it again when it is next wanted:
   * a picture with no texture is not drawn, and is made again - engine.chipPiece, sprite, drawStanders) */
  sweep(budget = 64 * 1024 * 1024) {                   // (the sources' textures and the pictures of their own; the pages are fixed, PAGES of them, their cells reused)
    if (this.bytes <= budget) return;
    const f = this.g2d.frameNo, all = [];
    for (const p of this.live) if (!p.chip.cell) all.push([p.chip.used || 0, p, 0]);
    for (const s of this.srcs) if (s.chipM && !s.chipM.cell) all.push([s.chipM.used || 0, s, 1]);   // (the atlas's cells hold no memory of their own: let go only for room in it, scell)
    all.sort((a, b) => a[0] - b[0]);
    for (const [used, o, kind] of all) { if (this.bytes <= budget * 0.8 || used >= f - 2) break; if (kind) this.letGo(o); else this.drop(o); }
  }
  /* the lit colours read back, unpremultiplied as a canvas's getImageData gives them (tools, and the processor's copy of the
   * G-buffer when a tool asks for it: slow) */
  raw(pic) {
    if (pic.rawV === pic.v && pic.rawPx) return pic.rawPx;
    const gl = this.gl, c = pic.chip, { w, h } = c, px = new Uint8Array(w * h * 4); this.g2d.flush();
    if (c.fbo) gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo); else { gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, c.t, 0); }
    gl.readPixels(c.ox, c.oy, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.g2d.resize();
    const out = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) { const o = i * 4, a = px[o + 3]; if (!a) continue; out[o] = px[o] * 255 / a; out[o + 1] = px[o + 1] * 255 / a; out[o + 2] = px[o + 2] * 255 / a; out[o + 3] = a; }
    pic.rawV = pic.v; return (pic.rawPx = out);
  }
  drop(pic) { if (!pic || !pic.chip || pic.owner !== this) return; this.live.delete(pic); if (!pic.chip.t) return; this.g2d.flush();
    const c = pic.chip; if (c.cell) { const L = this.cells.get(c.cell.key) || []; L.push(c.cell); this.cells.set(c.cell.key, L);
      c.cell = null; } else { this.gl.deleteTexture(c.t); this.bytes -= c.w * c.h * 4; }   // (a cell: free for the next of its size)
    c.t = null; }
  /* A source's textures as the G-buffer reads them for what is drawn (null: it holds none): asked for is used, as lit is - what stands on the
   * screen, lit once and drawn for minutes, is never the longest unused. */
  record(src) { const M = src.chipM; if (!M || M.owner !== this) return null; M.used = this.g2d.frameNo; return M; }
  /* A source let go for room, and the pictures lit from it that are not on the screen with it: a picture never comes back into view without
   * what the light on it asks of its source (its own colour, facings, material), but is lit again whole. */
  letGo(src) { const f = this.g2d.frameNo; this.dropSrc(src); for (const p of [...this.live]) if (p.gsrc === src && (p.chip.used || 0) < f - 2) this.drop(p); }
  dropSrc(src) { const M = src && src.chipM; this.srcs.delete(src); if (!M || M.owner !== this) return;
    if (M.cell) { const L = this.scells.get(M.cell.key) || []; L.push(M.cell); this.scells.set(M.cell.key, L); src.chipM = null; return; }   // (in the atlas: its cell free for the next of its size)
    const gl = this.gl; this.g2d.flush(); this.bytes -= M.w * M.h * 10; src.chipM = null;
    for (const [t, fmt] of [[M.base, 4], [M.nrm, 4], [M.aux, 4]]) { if (!t) continue; const k = M.w + "x" + M.h + "x" + fmt, L = this.spare.get(k) || [];
      if (this.spareBytes + M.w * M.h * fmt <= SPARE) { L.push(t); this.spare.set(k, L); this.spareBytes += M.w * M.h * fmt; } else gl.deleteTexture(t); } }
}
PX.ChipLight = ChipLight;
})(typeof self !== "undefined" ? self : this);
