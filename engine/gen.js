/* Pixel Wanderer: noise, seeded randomness, the drawing layer, and the seeded generators
 * (trees, mushrooms, crystals, relics, fires, clouds) - the engine's drawing kit (the dragon and the colossus are
 * Pixel Wanderer's: sprites.js).
 * A port of the Python program's noise.py, layer.py and gen.py. Everything drawn here is a
 * function of (seed, world position), so chunks join seamlessly and the world never repeats.
 *
 * Loaded by the page and by the workers (importScripts), so it only touches the PX namespace. */
(function (G) {
"use strict";
const PX = G.PX;

const W = 480, H = 270;
PX.W = W; PX.H = H;
PX.HORIZON = H * 0.64;
PX.WAVE_TILT = 0.035;   // radians at full wave-field deflection
PX.G0 = Math.floor(H * 0.74);           // top of the ground band
PX.FEET_Y = Math.floor(H * 0.885);      // where the walker's feet are (the near road's middle)
PX.PATH0 = Math.floor(H * 0.838); PX.PATH1 = Math.floor(H * 0.922);   // the near road's top and bottom rows

/* ------------------------------------------------------------------ noise */

const posmod = (a, n) => ((a % n) + n) % n;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const trunc = Math.trunc;

/* The light the generators draw by: a unit vector in the picture pointing toward the sun (y runs down, so
 * up is negative). The default is the old fixed light, high on the upper right. PX.bakeLight(deg) sets it
 * from where the sun stands across the sky: 0 the left horizon, 90 overhead, 180 the right horizon; the
 * same scene drawn at a few of these and cross-faded is the light moving through the day. */
/* NEUTRAL (draw in neutral light; the real lights do the rest): the light is put at the viewer
 * (0, 0), so the routines draw form without a lit side - a soft dome, rims a step darker - and record each pixel's
 * facing; the sun, the moon and the lamps then light everything from those facings (lighting.js, light.js).
 * An overcast day is then truly without a lit side. */
PX.NEUTRAL = true;
let LX = 0, LY = 0;
// the painted reference light (upper right): composition that is not lighting keeps it - which cluster of a crown is in
// front and a shade lighter, the order of a tree's parts - and the shading that has no live rule yet (pine tiers,
// willow strands), so with the real light at the upper right everything is exactly as it was
const RX = Math.SQRT1_2, RY = -Math.SQRT1_2;
PX.bakeLight = (deg) => {
  if (deg == null) { LX = PX.NEUTRAL ? 0 : Math.SQRT1_2; LY = PX.NEUTRAL ? 0 : -Math.SQRT1_2; return; }
  const a = deg * Math.PI / 180; LX = -Math.cos(a); LY = -Math.sin(a);
};

/* The same integer hash as noise.py, bit for bit: Python masks to 32 bits, Math.imul is mod 2^32. */
function hash01(i, seed) {
  let x = (Math.imul(i, 374761393) + Math.imul(posmod(seed, 2147483647), 668265263)) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0;
  return ((x ^ (x >>> 16)) & 0xFFFFFF) / 16777215;
}
const hash2 = (ix, iy, seed) => hash01(Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663), seed);

function vnoise1(x, seed) {
  const xi = Math.floor(x), xf = x - xi, t = xf * xf * (3 - 2 * xf);
  return hash01(xi, seed) * (1 - t) + hash01(xi + 1, seed) * t;
}
function fbm1(x, seed, oct = 4, gain = 0.5) {
  let s = 0, a = 1, f = 1, n = 0;
  for (let k = 0; k < oct; k++) { s += a * vnoise1(x * f, seed + k * 17); n += a; a *= gain; f *= 2; }
  return s / n;
}
function vnoise2(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const tx = xf * xf * (3 - 2 * xf), ty = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}
function fbm2(x, y, seed, oct = 4) {
  let s = 0, a = 1, f = 1, n = 0;
  for (let k = 0; k < oct; k++) { s += a * vnoise2(x * f, y * f, seed + k * 31); n += a; a *= 0.5; f *= 2; }
  return s / n;
}

/* 4x4 ordered dither anchored to world x, so it doesn't swim when chunks scroll. */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16);
/* The dither threshold (0..1) for blending two tones at (x, y). Not a checkerboard: constant along short horizontal
 * runs (3-6 px, offset row by row), so where two bands meet the edge breaks into horizontal dashes, the way a
 * 16-bit sky or hillside is hand-pixelled (texture in horizontal runs, clusters not single pixels).
 * The name is kept for its callers; BAYER4 is still there for anything that wants the ordered pattern. */
const bayer = (y, x) => { const len = 3 + (hash01(y, 7701) * 4 | 0), off = hash01(y, 7702) * 6 | 0; return hash2(Math.floor((x + off) / len), y, 7703); };

function smooth1d(a, sigma) {
  const r = Math.max(1, trunc(3 * sigma)), k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-0.5 * (i / sigma) ** 2); k.push(v); sum += v; }
  const n = a.length, out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = -r; j <= r; j++) s += a[clamp(i + j, 0, n - 1)] * k[j + r];
    out[i] = s / sum;
  }
  return out;
}

const lerp = (a, b, t) => a + (b - a) * t;
const C = (c) => [c[0] / 255, c[1] / 255, c[2] / 255];
/* Light and shadow move along a hue-shifted ramp, never straight toward black or white (Slynyrd,
 * Pixelblog 1; Arne Jansson; Pedro Medeiros): darker turns cooler and a little richer, lighter turns
 * warmer and paler, so shadows read as sky-lit and lights as sun-lit. Greys pick up the sky's blue in
 * shadow. k as before: < 1 shades, > 1 lights; 0..255 in and out. */
const COOL_HUE = 232, WARM_HUE = 48;
function rgb2hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, mx > 0 ? d / mx : 0, mx];
}
function hsv2rgb(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}
const towardHue = (h, to, amt) => { const d = ((to - h + 540) % 360) - 180; return (h + Math.sign(d) * Math.min(Math.abs(d), amt) + 360) % 360; };
/* How much light the drawing itself bakes in. The light comes from lighting.js (the sun or moon on each
 * thing's normal map, from where it really is), so the art keeps only a neutral description of its form: the
 * shading steps every generator asks for are scaled toward flat by this (a very neutral base
 * shading that describes the shape, then the lighting, so you're not doubling up). */
const BAKED = 1;   // 0.45 flattened the hand-drawn leaf clusters into smooth blobs: small-scale shading stays drawn
function ramp(c, k) {
  k = 1 + (k - 1) * BAKED;
  if (k === 1) return [clamp(trunc(c[0]), 0, 255), clamp(trunc(c[1]), 0, 255), clamp(trunc(c[2]), 0, 255)];
  let [h, s, v] = rgb2hsv(c[0] / 255, c[1] / 255, c[2] / 255);
  if (k < 1) {
    const t = Math.min(1, 1 - k);
    v *= k;
    if (s < 0.12) { h = s < 0.04 ? COOL_HUE : towardHue(h, COOL_HUE, 70 * t); s += 0.1 * t; }
    else { h = towardHue(h, COOL_HUE, 44 * t); s = Math.min(0.92, s + (1 - s) * 0.32 * t); }
  } else {
    const t = Math.min(1, k - 1), s0 = s;
    if (s > 0.06) h = towardHue(h, WARM_HUE, 40 * t);
    v *= k; s *= 1 - 0.55 * t;
    if (v > 1) v = 1;   // matte: past full brightness a colour stops, it does not drain toward white
    // and near the top it keeps its own tint - at least a faint one, warm if it had none - so a matte colour lit to full is
    // never white (only gloss and light sources go white; snow and salt are matte)
    if (v > 0.9) { const f = (v - 0.9) / 0.1; if (s0 < 0.01) h = WARM_HUE; s = Math.max(s, Math.max(Math.min(s0, 0.06), 0.035) * f); }
  }
  const o = hsv2rgb(h, s, v);
  return [clamp(trunc(o[0] * 255), 0, 255), clamp(trunc(o[1] * 255), 0, 255), clamp(trunc(o[2] * 255), 0, 255)];
}
const ramp01 = (c, k) => ramp([c[0] * 255, c[1] * 255, c[2] * 255], k).map((v) => v / 255);
const mul = ramp;
/* A matte colour (0..1) at the very top kept from white: if every channel is within a hair of full, it keeps a faint tint
 * of its own hue (warm if it has none) - only gloss and light sources reach white. */
function untint(r, g, b) {
  if (Math.min(r, g, b) < 0.975) return [r, g, b];
  let [h, s, v] = rgb2hsv(r, g, b); if (s < 0.01) h = WARM_HUE; s = Math.max(s, 0.035);
  return hsv2rgb(h, s, v);
}

/* ------------------------------------------------------------------ randomness */

/* Seeded generator for what numpy's default_rng did: sfc32, seeded through a 32-bit mix.
 * Accepts a number or an array of numbers (default_rng([a, b, c])). */
function mix32(h) {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
function seedOf(s) {
  const one = (v) => mix32((v | 0) ^ mix32(Math.floor(v / 4294967296) | 0));
  if (Array.isArray(s)) { let h = 0x811c9dc5; for (const v of s) h = mix32(h ^ one(v)); return h; }
  return one(s);
}
class Rng {
  constructor(seed) {
    const h = seedOf(seed);
    this.a = mix32(h ^ 0x9e3779b9); this.b = mix32(h + 0x6a09e667);
    this.c = mix32(h ^ 0xbb67ae85); this.d = mix32(h + 0x3c6ef372) | 1;
    for (let i = 0; i < 12; i++) this.random();
  }
  random() {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return (t >>> 0) / 4294967296;
  }
  uniform(lo, hi) { return lo + (hi - lo) * this.random(); }
  integers(lo, hi) { if (hi === undefined) { hi = lo; lo = 0; } return lo + Math.floor(this.random() * (hi - lo)); }
  normal(mu = 0, sd = 1) {
    let u = 0;
    while (u === 0) u = this.random();
    return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.random());
  }
  choice(arr, p) {
    if (!p) return arr[Math.floor(this.random() * arr.length)];
    let total = 0;
    for (const v of p) total += v;
    let r = this.random() * total;
    for (let i = 0; i < arr.length; i++) { r -= p[i]; if (r < 0) return arr[i]; }
    return arr[arr.length - 1];
  }
}

/* A small stable hash of a string (zlib.crc32's job in world.py). */
function strHash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/* ------------------------------------------------------------------ the layer */

/* How far off each pixel of a picture is (deep, m: 0 where nothing is drawn), a byte each for the chip: from the nearest
 * (0) to the furthest (255) by equal shares of its distance. src gets farB, the bytes, and farR, [nearest, furthest] m. */
PX.farBytes = (src, deep) => {
  let a = 1e9, b = 0; for (const z of deep) if (z > 0) { if (z < a) a = z; if (z > b) b = z; }
  if (!b) return src;
  b = Math.max(b, a * 1.001); const k = 255 / Math.log(b / a), B = src.farB = new Uint8Array(deep.length);
  for (let i = 0; i < B.length; i++) if (deep[i] > 0) B[i] = Math.round(Math.log(deep[i] / a) * k);
  src.farR = [a, b]; return src;
};
/* A low-res drawing surface: unlit colour (0..1), coverage, and an emissive mask - pixels
 * that glow and are left untinted by the light. Colours passed in are 0..255 triples. */
class Layer {
  constructor(w, h) {
    this.W = w; this.H = h; this.x0 = 0;
    this.rgb = new Float32Array(w * h * 3);
    this.a = new Float32Array(w * h);
    this.emit = new Uint8Array(w * h);
  }
  /* Colour 0..1 at a pixel index; emit undefined leaves the emissive flag alone (numpy's
   * L.rgb[m] = ...), true/false sets it (Layer.put / rect / px). */
  set(i, r, g, b, emit, alpha = 1) {
    const j = i * 3;
    if (this.modelZ) this.modelZ[i] = 0;
    if (this.deep) this.deep[i] = this.deepZ;              // (a picture of a place whose painter says how far off each thing in it is, m)
    if (this.branch) this.branch[i] = 0;
    if (this.rec) this.rec.mark(this, i);                 // (a kit record listening: which call drew this pixel - PX.KitRecord)
    this.rgb[j] = r; this.rgb[j + 1] = g; this.rgb[j + 2] = b;
    if (alpha > this.a[i]) this.a[i] = alpha;
    if (this.cyc && this.cyc[i] === 4) this.cyc[i] = 0;   // painted over: no longer open water
    // shut in from the sky (an eave's strip, an arch's underside, a cap's gills): how much of the sky's light it does not
    // see, 0..255 - its sky visibility, V_sky (lighting.js: the sky's term only, so it holds under overcast and at night)
    if (this.occK) (this.occ || (this.occ = new Uint8Array(this.W * this.H)))[i] = this.occK; else if (this.occ) this.occ[i] = 0;
    // what it is made of (materials.js: its id, 0 matte): the material drawn with (Layer.material), else leaves where
    // drawn as leaves, else what the whole shape is made of (Layer.madeOf: a trunk's bark under its leaves, a house's
    // plaster under its glass) - every pixel a material
    const mid = this.matId ?? (this.leafMode ? MAT_LEAF() : this.matDef || 0);
    if (mid) (this.mid || (this.mid = new Uint8Array(this.W * this.H)))[i] = mid; else if (this.mid) this.mid[i] = 0;
    // and its gloss, its material's (0 matte .. 127: lighting.js gives the shine)
    const gl = mid ? GLOSS_OF_ID(mid) : 0;
    if (gl) (this.mat || (this.mat = new Uint8Array(this.W * this.H)))[i] = gl; else if (this.mat) this.mat[i] = 0;
    if (this.leafMode) (this.leaf || (this.leaf = new Uint8Array(this.W * this.H)))[i] = 1;   // foliage: light comes through its shadow
    else if (this.leaf) this.leaf[i] = 0;
    // the land's own fill (fillRidge), known as what it is rather than guessed from its colour (regions.js paintLand): a
    // shaped thing drawn over it (a facing, a facet, a limb - in either light) is no longer land; plain surface paint
    // (fields, strata) lies on it and stays land
    if (this.landMode) (this.land || (this.land = new Uint8Array(this.W * this.H)))[i] = 1;
    else if (this.land && (this.cn || this.shaping)) this.land[i] = 0;
    if (this.stroke) this.stroke[i] = 0;                 // painted over after the land's brush strokes were recorded: not stroked (paintLand)
    // its own light: drawn glowing (emit true; "lamp" the same), as much as its material gives (materials.js glow, lamp:
    // PX.materialByte) - a glow with no glowing material gives none, and is counted (PX.bareGlows: tests/checks)
    if (emit !== undefined) { const b = emit && mid ? glowAt(mid, i) : 0; if (emit && !b) { PX.bareGlows = (PX.bareGlows || 0) + 1; if (PX.bareSites) { const k = (new Error().stack.split("\n").slice(2).find((l) => !/gen\.js/.test(l)) || "?").trim(); PX.bareSites[k] = (PX.bareSites[k] || 0) + 1; } }
      this.emit[i] = b; }   // (PX.bareSites, tools only: where each bare glow was drawn)
    // the pixel's facing, when whoever paints it knows it (blob, leafBundle, limb set cn/cnx/cny while they
    // draw); painted over by something that does not, it forgets it and the normal map falls back to its guess
    // painted without one, it keeps the facing of what it is painted on: things with a shape of their own record it (trees,
    // rocks, roofs, walls...), so what paints plain colour over land is the land's surface - fields, heather, snow, strata -
    // and lies on its form (feed the lowest system true data; the surface paint had erased the hills' shape)
    if (this.cf) { const f = this.cf(i % this.W, (i / this.W) | 0); this.cnx = f[0]; this.cny = f[1]; }   // a facing that varies over the shape (Layer.faced)
    if (this.cn) { const nr = this.nrec || (this.nrec = new Float32Array(this.W * this.H * 2)); nr[i * 2] = this.cnx; nr[i * 2 + 1] = this.cny;
      (this.nhas || (this.nhas = new Uint8Array(this.W * this.H)))[i] = 1; }
    // the shading rule the lighting applies with the real light (1 leaf cluster, 3/4 its leaf accents lit/dark), or 0
    // (9: drawn neutral with a recorded facing and no rule of its own - the sun lights it by its facing alone)
    if(this.planeZ!=null && this.cr!==8)
      (this.modelZ ||= new Uint8Array(this.W*this.H))[i]=clamp(Math.round(128+2*this.planeZ),1,255);
    const ru = this.planeZ!=null ? 8 : this.cr || (this.cn && PX.NEUTRAL ? 9 : 0);
    if ((ru >= 12 && ru <= 14) || ru === 16) (this.rq || (this.rq = new Float32Array(this.W * this.H)))[i] = this.cq;   // a blob's texture term, or a facet's tones, for its rule
    if (ru === 16) (this.rq2 || (this.rq2 = new Float32Array(this.W * this.H)))[i] = this.cq2;                           // and the facet's thresholds
    if (ru) (this.rule || (this.rule = new Uint8Array(this.W * this.H)))[i] = ru; else if (this.rule) this.rule[i] = 0;
    if (this.box) { const b = this.box, x = i % this.W, y = (i / this.W) | 0; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
  }
  /* Something standing on the ground (a milestone, a rock, a bridge's rail): drawn by draw(S) into a scratch layer and cut
   * out whole, with its foot row, as a little sprite of its own (this.standers). The ground recedes row by row (engine:
   * the ground in perspective); a thing standing on it moves with the row its foot is on, as a traveler does, so its
   * top does not shear away from its base - and the ground under it stays whole. */
  /* What is drawn in fn is shut in from the sky by k (0..1): V_sky = 1 - k. */
  occluded(k, fn) { const o = this.occK; this.occK = Math.round(Math.max(0, Math.min(1, k)) * 255); try { fn(); } finally { this.occK = o; } }
  /* A pixel already drawn, shut in from the sky by k (at least: the most wins). */
  occlude(i, k) { if (!this.a[i]) return; const o = this.occ || (this.occ = new Uint8Array(this.W * this.H)), v = Math.round(Math.max(0, Math.min(1, k)) * 255); if (v > o[i]) o[i] = v; }
  stand(foot, draw, ax = null, stone = false) {   // ax: its root's x - a thing cut in two by a piece's edge is placed by it, so the halves meet; stone: a rock may lie in water
    const T = this.standL || (this.standL = new Layer(this.W, this.H));
    T.x0 = this.x0; T.rec = this.rec; T.liveOK = !!this.liveOK; T.anim = null; T.box = [1e9, 1e9, -1, -1]; T.snowy = this.snowy; T.snowCol = this.snowCol;   // (and the land's snow: a town's houses stand here)   // (its moving parts go with it: a hung pennant swings)
    draw(T);
    let [x0, y0, x1, y1] = T.box; T.box = null;
    if (x1 < x0 && T.anim && T.anim.length) for (const a of T.anim) { x0 = Math.min(x0, a[1]); y0 = Math.min(y0, a[2]); x1 = Math.max(x1, a[1]);
      y1 = Math.max(y1, a[2]); }   // all of it moves (a stand of reeds): it stands all the same, its moving parts its picture
    if (x1 < x0) { T.glints = null; T.smoke = null; T.sheds = null; return; }
    if (PX.shadeFacings) PX.shadeFacings(T, [x0, y0, x1, y1]);   // its facings carry its drawn shading (normals.js: check 72)
    const w = x1 - x0 + 1, h = y1 - y0 + 1, o = T.crop(x0, y0, w, h);
    o.x = x0; o.y = y0; o.foot = Math.round(foot); o.ax = ax ?? x0 + w / 2; if (this.standWet) o.wet = true; if (stone) o.stone = true;   // (wet: it belongs to the water - a bridge, a boathouse, reeds)
    // nothing stands on open water but what belongs to it: a foot on this layer's water (its glossy water, a pond's rows)
    // is not put up at all (a stone, a bush, a flower on Glimmerfen's pools: pw artifacts "on water")
    if (!this.standWet && !stone) { const fx = Math.round(o.ax), fy = o.foot, inL = fx >= 0 && fx < this.W && fy >= 0 && fy < this.H, lk = this.lake;
      if (inL && ((this.mid && PX.liquid(this.mid[fy * this.W + fx])) || (lk && lk[fx * 2 + 1] && fy >= lk[fx * 2] - 1 && fy <= lk[fx * 2 + 1] + 1))) {
        T.glints = null; T.anim = null; T.smoke = null; T.sheds = null; T.clear(x0, y0, w, h); return; } }
    if (T.sheds) { o.sheds = T.sheds.map((a) => [a[0] - x0, a[1] - y0, ...a.slice(2)]); T.sheds = null; }   // the crowns on it letting go of leaves or petals (stage.js shed)
    if (T.glints) { o.glints = T.glints.map(([gx, gy, c]) => [gx - x0, gy - y0, c]); T.glints = null; }   // its glints go with it
    if (T.smoke) { o.smoke = T.smoke.map(([sx, sy, sz]) => [sx - x0, sy - y0, sz]); T.smoke = null; }   // and the smoke of its hearths
    if (T.anim) { o.anim = T.anim.map((a) => { const b = a.slice(); b[1] -= x0; b[2] -= y0; return b; }); T.anim = null; }   // and what moves on it, drawn live (engine.drawStanders)
    (this.standers || (this.standers = [])).push(o);
    T.clear(x0, y0, w, h); if (T.sff) for (let y = y0; y < y0 + h; y++) T.sff.fill(0, y * T.W + x0, y * T.W + x0 + w);   // (the scratch layer's next stander shaded afresh)
  }
  /* After water laid later than what stands (a stream drawn over the verge's props): each stander that belongs neither to
   * the water nor is a stone, with half or more of its foot row over this layer's water, is taken away - the same rule as
   * stand's, for water stand could not see yet (pw artifacts "on water": bushes in Glimmerfen's and Jadestep's streams). */
  settleStanders() {
    if (!this.standers || !this.mid) return;
    this.standers = this.standers.filter((o) => { if (o.wet || o.stone || o.ax < 0 || o.ax >= this.W) return true;   // (its root in the next piece: that one says - stage.js standing)
     
      const fy = o.foot, r = fy - o.y; if (fy < 0 || fy >= this.H || r < 0 || r >= o.h) return true;
      let n = 0, wet = 0; for (let u = 0; u < o.w; u++) { if (!o.rgba[(r * o.w + u) * 4 + 3]) continue; const x = o.x + u; if (x < 0 || x >= this.W) continue; n++; if (PX.liquid(this.mid[fy * this.W + x])) wet++; }
      return !(n && wet * 2 >= n); });
  }
  /* A picture cut out by crop (or Layer.stand) laid back into this layer at (dx, dy), everything recorded about its pixels
   * with it (facing, rule, gloss, leaf...): over what is there by its alpha, its records where it is the more opaque. */
  paste(o, dx, dy) {
    const per = { modelZ: 1, nrec: 2, nhas: 1, rule: 1, rq: 1, rq2: 1, mat: 1, mid: 1, leaf: 1, recId: 1 };
    for (const k in per) if (o[k] && !this[k]) this[k] = new o[k].constructor(this.W * this.H * per[k]);
    for (let y = 0; y < o.h; y++) { const ty = dy + y; if (ty < 0 || ty >= this.H) continue;
      for (let x = 0; x < o.w; x++) { const tx = dx + x; if (tx < 0 || tx >= this.W) continue;
        const j = y * o.w + x, al = o.rgba[j * 4 + 3] / 255; if (al <= 0.01) continue; const i = ty * this.W + tx, under = this.a[i];
        for (let c = 0; c < 3; c++) this.rgb[i * 3 + c] = (o.rgba[j * 4 + c] / 255) * al + this.rgb[i * 3 + c] * (1 - al);
        if (al >= under) { if(this.modelZ && !o.modelZ) this.modelZ[i]=0; if (this.deep) this.deep[i] = this.deepZ; this.emit[i] = o.emit ? o.emit[j] : 0; for (const k in per) if (o[k]) for (let c = 0; c < per[k]; c++) this[k][i * per[k] + c] = o[k][j * per[k] + c]; }
        this.a[i] = al + under * (1 - al); } }
  }
  /* A part of the layer as its own picture, with everything recorded about its pixels; every opaque pixel lit (rule 9
   * where it has no rule of its own), as buildLayer does for a whole layer. */
  crop(x0, y0, w, h) {
    const n = w * h, rgba = new Uint8ClampedArray(n * 4), emit = new Uint8Array(n), o = { w, h, rgba, emit }, per = { branch: 1, modelZ: 1, nrec: 2, nhas: 1, rule: 1, rq: 1, rq2: 1, mat: 1, mid: 1, leaf: 1, occ: 1, recId: 1 };
    for (const k in per) if (this[k]) o[k] = new this[k].constructor(n * per[k]);
    if (PX.NEUTRAL && !o.rule) o.rule = new Uint8Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y0 + y) * this.W + x0 + x, j = y * w + x;
      rgba[j * 4] = this.rgb[i * 3] * 255; rgba[j * 4 + 1] = this.rgb[i * 3 + 1] * 255; rgba[j * 4 + 2] = this.rgb[i * 3 + 2] * 255; rgba[j * 4 + 3] = this.a[i] * 255;
      emit[j] = this.emit[i];
      for (const k in per) if (this[k]) for (let c = 0; c < per[k]; c++) o[k][j * per[k] + c] = this[k][i * per[k] + c];
      if (PX.NEUTRAL && this.a[i] > 0.03 && !o.rule[j]) o.rule[j] = 9;
    }
    if(o.branch){
      o.boughs=this.boughs.map(b=>({...b,x:b.x-x0,y:b.y-y0}));
      this.boughs=null; this.branch=null;
    }
    return o;
  }
  clear(x0, y0, w, h) {
    const per = { branch: 1, modelZ: 1, nrec: 2, nhas: 1, rule: 1, rq: 1, rq2: 1, mat: 1, mid: 1, cyc: 1, leaf: 1, land: 1, stroke: 1, occ: 1, recId: 1 };
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = y * this.W + x; this.rgb[i * 3] = this.rgb[i * 3 + 1] = this.rgb[i * 3 + 2] = 0; this.a[i] = 0; this.emit[i] = 0;
      for (const k in per) if (this[k]) for (let c = 0; c < per[k]; c++) this[k][i * per[k] + c] = 0;
    }
  }
  /* Something in this picture that moves (sails, a banner, a flag): listed for the engine to draw live over it
   * (engine.chunkAnims) when whoever made the layer draws them (liveOK: the land builders, props.prop), else
   * drawn still by stat(). */
  /* A pixel on a facet (rule 16), facing sideways by nx (< 0 left, > 0 right). With the light coming from the side it faces
   * it takes ramp(col, litK) when it faces that way by more than thrL, ramp(col, darkK) when by less than thrD, else
   * ramp(col, midK) - and mirrored for a light from the other side, so a symmetric thing lit from the left is the exact
   * mirror image of it lit from the right. Tones and thresholds are kept to 0.01 (both ways, so the match is exact).
   * Drawn neutral in col; without NEUTRAL, the old painted way, as if the light were at the upper right. */
  facet3Px(x, y, col, nx, litK, midK, darkK, thrL = 0, thrD = -1.28, ny = -0.2) {
    col = col.map(Math.round);
    const q = (v) => Math.max(0, Math.min(255, Math.round(v * 100))), qt = (v) => Math.max(0, Math.min(255, Math.round((v + 1.28) * 100)));
    const lk = q(litK) / 100, mk = q(midK) / 100, dk = q(darkK) / 100, tl = qt(thrL) / 100 - 1.28, td = qt(thrD) / 100 - 1.28;
    if (!PX.NEUTRAL && this.planeZ==null) { this.shaping = (this.shaping || 0) + 1; this.px(x, y, ramp(col, nx > tl ? lk : nx < td ? dk : mk)); this.shaping--; return; }   // (a shape, painted: Layer.set)
    const was = this.facing0();
    this.cn = true; this.cnx = Math.max(-0.95, Math.min(0.95, nx)); this.cny = ny; this.cr = 16; this.cf = null;
    this.cq = q(litK) * 65536 + q(midK) * 256 + q(darkK); this.cq2 = qt(thrL) * 256 + qt(thrD);
    this.px(x, y, col); this.facing1(was);                // (back to whatever facing the shape around it set: Layer.faced)
  }
  /* Everything draw() paints records the facing f (feed the lights the true shape): [nx, ny] for a flat face
   * (a wall facing us is [0, 0], a sill's top [0, -0.8]), or (x, y) => [nx, ny] for a curved one (a tent's cone, a person's
   * body). Painted neutral with no rule of its own, it is lit by that facing (rule 9: exactly as drawn under the reference
   * light). Facets and other shapes drawn inside record their own and hand the scope back. Nests. */
  faced(f, draw) {
    if (!PX.NEUTRAL && this.planeZ==null) { this.shaping = (this.shaping || 0) + 1; try { return draw(); } finally { this.shaping--; } }   // (painted: no facing, but still a shape: Layer.set)
    const was = this.facing0();
    this.cn = true; this.cr = 0;
    if (typeof f === "function") this.cf = f; else { this.cf = null; this.cnx = f[0]; this.cny = f[1]; }
    try { return draw(); } finally { this.facing1(was); }
  }
  facing0() { return [this.cn, this.cnx, this.cny, this.cr, this.cf]; }
  facing1(s) { [this.cn, this.cnx, this.cny, this.cr, this.cf] = s; }
  /* A pixel on something round seen face on (a wheel's rim, a ball, a boss): at (dx, dy) from its middle (1 = its edge),
   * toned by the blob rule (lighting.js blobTone, tone set `set` of BLOB_TONES, texture term q) with the real light in
   * both directions - lit toward the light, dark away from it, whichever side it comes from. Drawn neutral in col. */
  domePx(x, y, col, dx, dy, set = 2, q = 0) {
    col = col.map(Math.round);
    if (!PX.NEUTRAL) { const T = BLOB_TONES[set], sv = dx * LX * Math.SQRT2 * 0.7 + dy * LY * Math.SQRT2 * 0.9 + q;
      this.shaping = (this.shaping || 0) + 1; this.px(x, y, ramp(col, sv > 0.42 ? T[0] : sv > -0.3 ? T[1] : T[2])); this.shaping--; return; }
    const was = this.facing0();
    this.cn = true; this.cf = null; this.cnx = Math.max(-0.95, Math.min(0.95, dx / 1.3)); this.cny = Math.max(-0.95, Math.min(0.95, dy / 1.3)); this.cr = 12 + set; this.cq = q;
    this.px(x, y, col); this.facing1(was);
  }
  /* Drawn with a material (materials.js, by name or id): what is painted in draw is made of it - its id kept a pixel
   * (Layer.mid), its shine its material's gloss (Layer.mat), its light through as a leaf's when it lets light through
   * in bands (a leaf, grass: lighting.js leafTone). As faced, it nests and is put back after. */
  /* What a whole shape is made of, the least said about its pixels: what draw()
   * paints takes this material unless a nearer word says otherwise - an explicit material (Layer.material, which an outer
   * madeOf never overrides), its leaves (leafMode). Nested, the inner one is nearer and wins. */
  madeOf(name, draw) { const o = this.matDef; this.matDef = PX.material(name).id; try { return draw(); } finally { this.matDef = o; } }
  material(name, draw) { if (name == null) return draw();   // (none named: what is drawn keeps the material around it)
    const m = PX.material(name), o = [this.matId, this.leafMode];
    this.matId = m.id; this.leafMode = m.transmit > 0 && m.bands >= 2 ? true : this.leafMode;
    try { return draw(); } finally { [this.matId, this.leafMode] = o; } }
  /* The two-tone case: litK facing the light (by more than thr), shadeK otherwise. */
  facetPx(x, y, col, nx, litK, shadeK, ny = -0.2, thr = 0) { this.facet3Px(x, y, col, nx, litK, shadeK, shadeK, thr, -1.28, ny); }
  facetRect(x0, y0, x1, y1, col, nx, litK, shadeK, ny = -0.2) { for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) this.facetPx(x, y, col, nx, litK, shadeK, ny); }
  live(item, stat) { if (this.liveOK) (this.anim || (this.anim = [])).push(item); else if (stat) stat(); }
  /* Something rooted at (rx, ry) that bends in the wind from its root (a reed, a stem, a seed head): draw() paints
   * it as usual; where live parts are drawn, its pixels are kept aside instead and drawn live (engine.chunkAnims
   * "bend"), each shifted downwind by the gust passing over it, more the higher it stands - how much, and whether it flaps,
   * by what it is made of (mat: its stiffness, density and thickness - reactions.js PX.windResponse). */
  bend(rx, ry, draw, kind = "bend", mat = null) {   // mat: what it is made of, for how the wind moves it (reactions.js windResponse; else the material it is drawn in)
    if (!this.liveOK) return draw();
    const pix = [], set0 = this.set, W = this.W;
    this.set = (i, r, g, b, emit) => { pix.push([i % W - rx, Math.floor(i / W) - ry, Math.round(r * 255), Math.round(g * 255), Math.round(b * 255), emit ? glowAt(this.matId ?? (this.leafMode ? MAT_LEAF() : this.matDef || 0), i) : 0,
      this.cr === 16 ? this.cnx : 0, this.cr === 16 ? this.cq : 0, this.cr === 16 ? this.cq2 : 0,   // and a facet's facing and tones, for the live light,
      this.cn && this.cr !== 16 ? (this.cf ? this.cf(i % W, Math.floor(i / W)) : [this.cnx, this.cny]) : null,this.hitDepth,this.matId || this.matDef || 0]); };   // or the facing it was painted with (Layer.faced)
    try { draw(); } finally { this.set = set0; }
    if (!pix.length) return;
    let ht = 1; for (const p of pix) ht = Math.max(ht, kind === "hang" ? p[1] : -p[1]);
    if (ht < (kind === "hang" ? 3 : 6)) {                // too short to lean a pixel: back into the picture, its facings with it
      const was = this.facing0();                        // (and the facing scope it was drawn in kept for what follows)
      for (const p of pix) { this.cf = null;
        if(p[10]!=null) {
          const m=this.matId; this.matId=p[11];
          this.hit(rx+p[0],ry+p[1],p[10],...p[9],p.slice(2,5),p[5]/255);
          this.matId=m;
          continue;
        }
        if (p[7]) { this.cn = true; this.cnx = p[6]; this.cny = -0.2; this.cr = 16; this.cq = p[7]; this.cq2 = p[8]; }
        else if (p[9]) { this.cn = true; this.cnx = p[9][0]; this.cny = p[9][1]; this.cr = 0; } else { this.cn = false; this.cr = 0; }
        set0.call(this, (ry + p[1]) * W + rx + p[0], p[2] / 255, p[3] / 255, p[4] / 255, p[5] === 254 ? "lamp" : p[5] / 255); }
      this.facing1(was);
      return; }   // too short to lean a pixel: stays in the picture
    this.live([kind, rx, ry, pix, ht, mat ?? (this.matId || null)]);
  }
  /* Something hung from (hx, hy) (a lantern, washing, bunting): drawn live, swaying a little from where it hangs. */
  hang(hx, hy, draw, mat = null) { return this.bend(hx, hy, draw, "hang", mat); }
  /* A point that glints now and then (a crystal's tip, a facet): listed for the engine, which lets each catch the light
   * for a moment in its own slow time (engine.glints) - small and brief. */
  glint(x, y, col) { if (x >= 0 && x < this.W && y >= 0 && y < this.H) (this.glints || (this.glints = [])).push([Math.round(x), Math.round(y), col ? col.map(Math.round) : [255, 252, 240]]); }
  put(i, col, emit = false) { this.set(i, col[0] / 255, col[1] / 255, col[2] / 255, emit); }
  rect(x0, y0, x1, y1, col, emit = false) {
    x0 = Math.max(0, Math.round(x0)); x1 = Math.min(this.W, Math.round(x1));
    y0 = Math.max(0, Math.round(y0)); y1 = Math.min(this.H, Math.round(y1));
    if (x1 <= x0 || y1 <= y0) return;
    const r = col[0] / 255, g = col[1] / 255, b = col[2] / 255;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.set(y * this.W + x, r, g, b, emit);
  }
  // Constant-depth construction planes, in front of the object's axis.
  panel(material,z,draw) {
    const old=this.planeZ;
    this.planeZ=z;
    try { return this.madeOf(material,()=>this.faced([0,0],draw)); }
    finally { this.planeZ=old; }
  }
  // A ray hit. Rule 8 takes unlit pigment. Relief uses the normal map's
  // half-pixel units, reserving zero for surfaces still needing integration.
  hit(x,y,z,nx,ny,col,emit=false) {
    x=Math.round(x); y=Math.round(y);
    if(x<0 || y<0 || x>=this.W || y>=this.H) return;
    const i=y*this.W+x, was=this.facing0();
    const long=nx*nx+ny*ny; if(long>1){ const k=1/Math.sqrt(long); nx*=k; ny*=k; }   // (a facing is a direction: edge on at most)
    this.cn=true; this.cf=null; this.cnx=nx; this.cny=ny; this.cr=8;
    this.hitDepth=z;
    this.put(i,col,emit);
    this.hitDepth=null;
    this.facing1(was);
    if(this.set!==Layer.prototype.set) return;
    (this.modelZ ||= new Uint8Array(this.W*this.H))[i]=clamp(Math.round(128+2*z),1,255);
  }
  px(x, y, col, emit = false) {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && x < this.W && y >= 0 && y < this.H) this.put(y * this.W + x, col, emit);
  }
  /* A pixel on something long and round (a root, a furrow in bark), facing (fx, fy) across it: drawn neutral under the limb
   * rule (lighting.js limbTone), or painted in the tone that same rule gives under the painted light - so the two agree. */
  limbPx(x, y, col, fx, fy, rule = 7) {
    const was = this.facing0(); this.cn = true; this.cnx = fx; this.cny = fy; this.cf = null;
    if (PX.NEUTRAL) { this.cr = rule; this.px(x, y, col); }
    else { this.cr = 0; this.px(x, y, ramp(col, PX.limbTone(fx / 0.9, fy / 0.9, LX, LY, rule))); }
    this.facing1(was);                                   // (back to the scope around it: Layer.faced nests)
  }
  line(x0, y0, x1, y1, col, emit = false) {
    const n = trunc(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) + 1;
    for (let k = 0; k < n; k++) {
      const t = n === 1 ? 0 : k / (n - 1);
      this.px(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, col, emit);
    }
  }
  /* Mark a pixel for colour cycling (engine.js cycleOverlay): 1 water, 2 falling water, 3 lava; 4 is open
   * water that does not cycle, kept only so still water can mirror the sky there (reflect.js). */
  /* Water leaving a lip here (falls.js): its left x, the row under the lip, its width and how far it may be seen to fall
   * (px) - not painted: it falls on the page, by the one rule; o: { foot: 1 } where it lands on the land there (a foot of
   * spray and mist), else it falls into the air (a floating island's: it thins to a veil). */
  fall(x, y, w, len, o = null) { (this.falls || (this.falls = [])).push([Math.round(x), Math.round(y), w, len, o]); }
  cycle(x, y, cls) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    if (!this.cyc) this.cyc = new Uint8Array(this.W * this.H);
    this.cyc[y * this.W + x] = cls;
  }
  alphaAt(x, y) { return this.a[clamp(trunc(y), 0, this.H - 1) * this.W + clamp(trunc(x), 0, this.W - 1)]; }
  /* RGBA bytes and the emissive mask, for handing to the page. */
  arrays() {
    const n = this.W * this.H, rgba = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      rgba[i * 4] = this.rgb[i * 3] * 255; rgba[i * 4 + 1] = this.rgb[i * 3 + 1] * 255;
      rgba[i * 4 + 2] = this.rgb[i * 3 + 2] * 255; rgba[i * 4 + 3] = this.a[i] * 255;
    }
    return { w: this.W, h: this.H, rgba, branch:this.branch, boughs:this.boughs, emit: this.emit, cyc: this.cyc || null, leaf: this.leaf || null, mat: this.mat || null, mid: this.mid || null, modelZ: this.modelZ, nrec: this.nrec || null, nhas: this.nhas || null, rule: this.rule || null, rq: this.rq || null, rq2: this.rq2 || null, occ: this.occ || null };
  }
}

/* Form for everything flat. Run over a whole terrain chunk once it is built: wherever a shape is a
 * single flat colour, it gets what the hand-drawn things already have. The light is the same as
 * blob() and limb() use (from the upper right), so it all agrees:
 *   - a lit rim along the silhouette's top, and along its right side
 *   - a cool shaded band down its left side
 *   - a slow darkening toward its foot (light falling off into the mass)
 *   - a little clustered texture (two tones, dithered at their edges), so a wall or hill is a surface
 * Pixels that already differ from their neighbours (shaded art, outlines, texture) are left as drawn,
 * emissive ones too, and shapes under three pixels wide get no side edges (Derek Yu: one-pixel
 * things are not shaded, they are drawn). Warm lights, cool shadows (Kazuo Oga).
 * live: nothing is painted but the texture: the rim is a facing (up) and the darkening toward the foot is sky shut out
 * (occ), so the light of the hour makes both. */
function shadeForms(L, seed, strength = 1, texture = true, side = 1, live = false) {   // side: where the light comes from, 1 right, -1 left, 0 no direction (overcast)
  // Leave model hits and bark to their recorded normals. A second rim
  // around each gap in a crown breaks continuous twigs into flecks.
  const bark=PX.matId?.("bark");
  const W = L.W, Hh = L.H, n = W * Hh, src = L.rgb.slice(), a = L.a, top = new Uint16Array(n);
  const op = (i) => a[i] > 0.5;
  const same = (i, j) => Math.abs(src[i * 3] - src[j * 3]) + Math.abs(src[i * 3 + 1] - src[j * 3 + 1]) + Math.abs(src[i * 3 + 2] - src[j * 3 + 2]) < 0.012;
  for (let x = 0; x < W; x++) for (let y = 0; y < Hh; y++) { const i = y * W + x; top[i] = op(i) ? (y > 0 && op(i - W) ? top[i - W] + 1 : 0) : 0; }
  const lit = (i, k) => { const j = i * 3, r = src[j] * (1 + 0.9 * k) + 0.03 * k, g = src[j + 1] * (1 + 0.8 * k) + 0.02 * k, b = src[j + 2] * (1 + 0.45 * k), m = Math.max(1, r, g, b);   // (matte: it stops whole,
    const c = untint(r / m, g / m, b / m); L.rgb[j] = c[0]; L.rgb[j + 1] = c[1]; L.rgb[j + 2] = c[2]; };          //  and keeps a tint at the top)
  const dim = (i, k) => { const j = i * 3; L.rgb[j] = src[j] * (1 - k); L.rgb[j + 1] = src[j + 1] * (1 - k * 0.88); L.rgb[j + 2] = Math.min(1, src[j + 2] * (1 - k * 0.55) + 0.025 * k); };
  for (let y = 1; y < Hh - 1; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!op(i) || L.rule?.[i]===8 || L.emit[i] || (bark && L.mid?.[i]===bark)) continue;
    const l = x > 0 ? i - 1 : i, r = x < W - 1 ? i + 1 : i, u = i - W, d = i + W;
    const eqL = !op(l) || same(i, l), eqR = !op(r) || same(i, r), eqU = !op(u) || same(i, u), eqD = !op(d) || same(i, d);
    const flatN = eqL + eqR + eqU + eqD;
    if (flatN < 3) continue;                              // already drawn with care
    const wideL = x > 1 && op(i - 1) && op(i - 2), wideR = x < W - 2 && op(i + 1) && op(i + 2);
    if (live && (!op(u) || top[i] === 1) && op(d)) { if (!L.nrec) { L.nrec = new Float32Array(n * 2); L.nhas = new Uint8Array(n); } if (!L.nhas[i]) { L.nrec[i * 2] = 0; L.nrec[i * 2 + 1] = op(u) ? -0.3 : -0.6; L.nhas[i] = 1; } continue; }
    if (!op(u) && op(d)) { lit(i, 0.16 * strength); continue; }                           // the rim on top
    if (top[i] === 1 && op(d)) { lit(i, 0.07 * strength); continue; }
    // the sunny side and the shaded side, mirrored with the light (none without one)
    const sunE = side > 0 ? x < W - 1 && !op(r) && wideL : side < 0 ? x > 0 && !op(l) && wideR : false;
    const shE = side > 0 ? x > 0 && !op(l) && wideR : side < 0 ? x < W - 1 && !op(r) && wideL : false;
    const sh2 = side > 0 ? x > 1 && !op(i - 2) && op(i - 1) && wideR : side < 0 ? x < W - 2 && !op(i + 2) && op(i + 1) && wideL : false;
    if (sunE) { lit(i, 0.11 * strength * Math.abs(side)); continue; }
    if (shE) { dim(i, 0.15 * strength * Math.abs(side)); continue; }
    if (sh2) { dim(i, 0.07 * strength * Math.abs(side)); continue; }
    // the body: darker toward its foot, with clusters of a lighter and a darker tone
    const fall = Math.min(1, Math.max(0, (top[i] - 3) / 46)) * 0.16;
    const t = texture ? fbm2((x + L.x0) / 6.5, y / 4.5, seed + 31, 2) + (hash2((x + L.x0) >> 2, y, seed + 32) - 0.5) * 0.12 : 0.5;   // its edges broken in short horizontal runs, not dithered pixel by pixel (speckle)
    const tex = t > 0.64 ? 0.06 : t < 0.36 ? -0.05 : 0;                       // (no texture on far land: a far hill is two flat tones)
    if (live && fall > 0.01) L.occlude(i, Math.min(0.5, 1.8 * fall * strength));
    const k = (live ? tex : tex - fall) * strength;
    if (k > 0) lit(i, k); else if (k < 0) dim(i, -k);
  }
}

/* ------------------------------------------------------------------ placement and ridges */

/* Where a chunk sits in the world: width/height, left edge in layer coordinates, seed, region, season. */
class Ctx {
  constructor(w, h, x0, seed, region, season) {
    this.W = w; this.H = h; this.x0 = x0; this.seed = seed; this.region = region; this.season = season;
  }
}

/* Deterministic infinite placement in layer coordinates: [local_x, index, a, b].
 * Close-set things (trees, reeds, huts, stones: spacing under 300) are thinned and thickened by a
 * slow field shared by everything in the layer, so the land comes in stretches, a grove and then a
 * clearing, a hamlet's huts together and then open country, instead of an even sprinkle. Callers
 * keep only items whose a passes their threshold, so moving a moves the density. Landmarks, set far
 * apart, are left alone. */
// x in near-layer pixels; other layers convert theirs (ctx.par), so a grove on the slope below the
// road has its fellows on the hills behind it
const zoneAt = (wx, seed) => fbm1(wx / 1100, (seed ^ 0x5a5a) >>> 0, 2);
function scatter(ctx, spacing, seed, margin = 96) {
  const off = ctx.x0, out = [], zoned = spacing < 300;
  const i0 = Math.floor((off - margin) / spacing), i1 = Math.ceil((off + ctx.W + margin) / spacing);
  for (let i = i0; i <= i1; i++) {
    const wx = i * spacing + hash01(i, seed) * spacing * 0.8;
    let a = hash01(i, seed + 1);
    // the stretch thickens or thins what passes a caller's threshold by bending a, not shifting it: shifted and clamped,
    // every a in a thick stretch came out 0.999 - each tower its tallest, each one crowned (eight like pagodas on eight
    // like pillars, even rows of like willows). Bent by a power, a keeps its order and spread.
    // and, close-set, in clumps a few of them wide with gaps between (plants grow in clumps - a cluster process, as reeds,
    // bamboo and willows stand): one item per cell kept by a threshold stood at nearly even spacing, a planted row -
    // cattails, posts, sticks, bamboo stems. A field at about four spacings, by each scatter's own seed; small
    // things only (under 30 px apart): trees keep to the slow stretches, a grove and then a clearing.
    if (zoned) a = Math.min(0.999, a ** Math.pow(2, -(zoneAt(wx * 0.55 / (ctx.par || 0.55), ctx.seed) - 0.5) * 3 - (spacing < 30 ? (fbm1(wx / (spacing * 3.7), seed + 7, 2) - 0.5) * 3.2 : 0)));
    // (nothing rooted where the land opens - a vista's clearing, a bay - decided by its root's world x, the same in every piece
    // it reaches into: decided after, piece by piece, a tree over two pieces was kept in one and cut from the other)
    if (ctx.open && ctx.open(wx - off) > 0.02) continue;
    out.push([wx - off, i, a, hash01(i, seed + 2)]);
  }
  return out;
}

function ridgeTops(ctx, baseY, amp, scale, seed, oct = 4, mesa = false, pad = 0) {
  const n = ctx.W + 2 * pad, out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let v = fbm1((i - pad + ctx.x0) / scale, seed, oct);
    // a mesa: a caprock top, a little eroded and at its own height (the steps' levels wander), a steep cliff and a talus
    // apron flaring at its foot (rounded to four set levels with plumb risers, every mesa a block with a ruler top:)
    if (mesa) { const u = v * 4 + (fbm1((i - pad + ctx.x0) / (scale * 3), seed + 51, 2) - 0.5) * 0.8, q = Math.floor(u), t = u - q;
      const f = t < 0.42 ? 0.18 * t / 0.42 : t < 0.6 ? 0.18 + 0.72 * (t - 0.42) / 0.18 : 0.9 + 0.1 * (t - 0.6) / 0.4;   // talus, cliff, cap
      v = (q + f) / 4 + (fbm1((i - pad + ctx.x0) / 5, seed + 52, 1) - 0.5) * 0.012; }
    out[i] = baseY - v * amp * (ctx.open ? 1 - ctx.open(i - pad) : 1);   // (where the land opens - a vista's valley - the ridge falls into it: regions.js openingsOf)
  }
  return out;
}

/* A ridge silhouette with faceted lit and shaded faces, computed on a padded strip so chunk
 * edges match. Returns the ridge's top per column. */
function fillRidge(L, ctx, baseY, amp, scale, seed, colLit, colShade, o = {}) {
  // snow above the freezing level (climate.js snowLineOf: the land's key), on any range that reaches it, at its true size
  // through the lens (CAM.lens: a far range's pixel some 9 m) - a country's own snow line where the builder set none
  const zl = PX.curLand && PX.curLand.line, lens = PX.CAM && PX.CAM.lens;
  if (o.snow == null && zl != null && zl < 9 && ctx.par && lens) { const yl = baseY - zl * 250 * PX.CAM.F / lens.dOf(ctx.par);
    if (yl > baseY - amp) o = Object.assign({}, o, { snow: yl, snowDepth: o.snowDepth || 8, snowLit: o.snowLit || colLit.map((v) => Math.round(v + (244 - v) * 0.7)),
      snowShade: o.snowShade || colShade.map((v, i) => Math.round(v + ([206, 214, 236][i] - v) * 0.6)) }); }
  const oct = o.oct || 4, P = 160, Wd = L.W, Hd = L.H;
  const full = ridgeTops(ctx, baseY, amp, scale, seed, oct, o.mesa, P);
  if (o.soft) L.softLand = true;                         // (rounded, grown-over hills: their patches lie along the contours - regions.js paintLand)
  // the ridge's line, beyond this piece's edges too (P either side): what paints the land reads its form from it, so a
  // stroke or a shade at a piece's edge is the same seen from either piece (regions.js paintLand)
  if (!L.ridgeTop) L.ridgeTop = (x) => full[Math.max(0, Math.min(full.length - 1, Math.floor(x) + P))];
  const Wp = Wd + 2 * P, t = smooth1d(full, 1.0);
  // the mountains: each peak with the valleys either side of it (split at the midpoint between peaks, so no face ends in a straight vertical edge and a
  // mesa's flat top - a peak at every pixel - is not cut into boxes). Peaks with
  // only a shallow dip between them (under 3 px: a nick, a flat top) are one mountain, its peak the highest of them;
  // each mountain owns the land from the valley on its left to the valley on its right, and below the valley floor
  // the line between two mountains wanders like the terminators do
  let peaks = [];
  for (let i = 1; i < Wp - 1; i++) if (t[i] <= t[i - 1] && t[i] <= t[i + 1] && !(peaks.length && peaks[peaks.length - 1] === i - 1 && t[i] === t[i - 1])) peaks.push(i);
  if (!peaks.length) { let m = 0; for (let i = 1; i < Wp; i++) if (t[i] < t[m]) m = i; peaks.push(m); }
  const valleyOf = (a, b) => { let v = a; for (let i = a; i <= b; i++) if (t[i] > t[v]) v = i; return v; };
  for (let merged = true; merged && peaks.length > 1;) {
    merged = false;
    for (let j = 0; j + 1 < peaks.length; j++) {
      const a2 = peaks[j], b2 = peaks[j + 1], v = valleyOf(a2, b2);
      if (t[v] - Math.max(t[a2], t[b2]) < 3) { peaks.splice(t[a2] <= t[b2] ? j + 1 : j, 1); merged = true; break; }
    }
  }
  const valleys = peaks.slice(0, -1).map((a2, j) => valleyOf(a2, peaks[j + 1]));
  const split = (j, y) => { const v = valleys[j], dy = y - t[v]; return v + (dy > 0 ? (fbm1(y / 7.0 + (v + ctx.x0) * 0.31, seed + 8, 2) - 0.5) * Math.min(8, dy * 0.3) : 0); };
  const lit = C(colLit), shade = C(colShade), snowLit = C(o.snowLit || [236, 240, 250]), snowShade = C(o.snowShade || [180, 192, 220]), snowD = o.snowDepth || 6;
  // strata: a step in hue at nearly the same value - rose, then ochre (a sandstone's beds differ in colour more than in
  // tone). (At 0.8 of the rock's value, under the game's light and air the darker beds read as dark grey rails across the
  // mesas and the streaks in them as posts; at 0.9 the air takes them away.)
  const bed = (c, k) => [c[0] * k, c[1] * k * 0.9, c[2] * k * 0.8];
  const litS = C(o.strata ? bed(colLit, 0.97) : ramp(colLit, 0.9)), shadeS = C(o.strata ? bed(colShade, 0.97) : ramp(colShade, 0.9)),
    crest = C(ramp(colLit, 1.1)), crestS = C(ramp(colShade, 1.06)), ledgeL = C(ramp(colLit, 1.04));
  const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, kq = Math.max(0, Math.min(50, Math.round((Math.max(0.5, Math.min(1, lum(shade) / Math.max(1e-3, lum(lit)))) - 0.5) * 100)));   // how much darker the shaded face is
  const tops = new Float64Array(Wd);
  let p = 0; L.landMode = true;                          // (its pixels are land: Layer.set)
  for (let x = 0; x < Wd; x++) {
    const X = P + x;
    while (p < valleys.length && X >= valleys[p]) p++;    // the mountain whose valleys this column lies between
    const top = full[X];
    tops[x] = top;
    for (let y = Math.max(0, Math.ceil(top)); y < Hd; y++) {
      let q = p; if (q > 0 && X < split(q - 1, y)) q--; else if (q < valleys.length && X >= split(q, y)) q++;
      const ow = peaks[q], py = t[ow];
      // the terminator runs down from each peak at its own angle and wanders like a real spur,
      // instead of the same ruled diagonal on every mountain
      const dy = y - py, slope = 0.25 + 0.4 * hash01(ow + ctx.x0, seed + 5);
      let isLit = X - (ow - dy * slope + (fbm1(y / 6.0 + (ow + ctx.x0) * 0.37, seed + 6, 2) - 0.5) * Math.min(10, dy * 0.35)) > 0;
      if (o.soft) isLit = true;                          // distant rolling hills are flat colour with a lit crest (Slynyrd, 7c); faceting them drew stripes and boxes
      // each face keeps its own colour and records its facing and how far it steps when turned from (or to) the light
      // (lighting.js: 40-90 a face lit under the reference light, 100-150 one in shade), so it is exact under that light
      const face = o.soft ? 0 : isLit ? 1 : -1;
      let c = isLit ? lit : shade;
      // strata as rock lays them (the Grand Canyon's walls: cliff bands and slope bands of many thicknesses, each wandering
      // a little, streaks washed down the cliffs - ruled 5 px stripes read as a pattern, a flat mesa as no rock at all), in the
      // ridge's own two tones so the far layer keeps its few values
      let ledge = false;
      if (o.strata) { const yy = y + 2.2 * (fbm1((X + ctx.x0) / 41, seed + 61, 2) - 0.5) * 2, B = [5, 3, 7, 2, 4, 6, 3], per = 30, m = ((yy % per) + per) % per;
        let acc = 0, band = 0; while (band < B.length && m >= acc + B[band]) { acc += B[band]; band++; }
        if (band % 2) c = isLit ? litS : shadeS;   // (no streaks: a streak a bed tall, two pixels wide, read as a post)
        // each hard bed stands out a little as a ledge, its top facing the sky (the light here keeps a land's form and
        // its fine detail, not broad tones painted on it: a bed shows as rock shows it, by its ledge)
        // (a ledge runs on and breaks off, as beds weather back: unbroken, every bed read as a ruled line)
        else if (m - acc < 1 && y - top > 3 && fbm1((X + ctx.x0) / 11 + band * 3.7, seed + 64, 2) > 0.5) { c = isLit ? ledgeL : crestS; ledge = true; } }
      if (y - top < 1.5) c = isLit ? crest : crestS;                    // the crest
      // (its lower edge broken a pixel here and there, as a brush leaves it: following a smooth curve it stepped evenly down
      // a shallow slope)
      // snow on the upper slopes, ragged at its lower edge in tongues down the fall line (the gullies hold it, the ribs between
      // stand bare: references/photos/alpenglow--mount-alpenglow.jpg) - its depth asked where this row's gully began at the
      // crest, so a tongue leans downhill (column by column it hung in plumb strips, steps across a slanting face)
      // (the lean from the mountain's broad slope, not the crest's every nick: a lean changing column to column sent
      // neighbouring columns far apart down the face, and the snow hung in thin drips; its edge ragged at a few pixels'
      // scale, never a lone column; on rolling hills a ragged band, shallow and broad - long tongues there hung as drips)
      const lean = Math.max(-0.8, Math.min(0.8, (t[Math.min(Wp - 1, X + 18)] - t[Math.max(0, X - 18)]) / 36 * 2.5)), Xg = X + ctx.x0 - (y - top) * lean;
      if (o.snow != null && top < o.snow && y < top + snowD * (o.soft ? 0.85 + 0.3 * fbm1(Xg / 12, seed + 7, 2) : 0.6 + 0.8 * fbm1(Xg / 7, seed + 7, 2)) * Math.min(1, (o.snow - top) / 8) + (fbm1(Xg / 2.5, seed + 19, 1) - 0.5) * 3) c = isLit ? snowLit : snowShade;
      L.landMode = c !== snowLit && c !== snowShade;     // (the snow is not the land paintLand brushes)
      // a face: a facet in its own colour, a step darker (the lit face) or lighter (the shaded one) when turned the other
      // way to the light; exactly as drawn under the reference light
      if (face) { const k = 0.5 + kq / 100, ny = y - top < 1.5 || ledge ? -0.85 : -0.45 * Math.exp(-(y - top) / 12) - 0.05, c255 = c.map((v) => v * 255);
        (L.faceX || (L.faceX = new Float32Array(Wd * Hd)))[y * Wd + x] = face * 0.55;   // (the face it lies on, however it is drawn: regions.js paintLand's light and shade)
        L.facetPx(x, y, c255, face * 0.55, face > 0 ? 1.0 : Math.min(2.5, 1 / k), face > 0 ? k : 1.0, ny); continue; }
      L.set(y * Wd + x, c[0], c[1], c[2]);
    }
  }
  L.cn = false; L.cr = 0;
  // (rolling hills drawn over the ridge carry its snow: drawn plain, they wiped it - every soft far ridge stood bare in
  // winter, Bramblemoor's moor hills blue under a white sky)
  if (o.soft) rollingHills(L, ctx, baseY, amp, scale, seed, lit, crest, full, P, o.snow != null ? { line: o.snow, d: snowD, lit: snowLit, shade: snowShade, seed } : null);
  L.landMode = false;
  tops.ext = (x) => full[Math.max(0, Math.min(full.length - 1, Math.floor(x) + P))];   // (beyond the piece's edges: regions.js topAt)
  return tops;
}
/* Rolling hills as shapes (lit right, the system lights them well; told only their outline, the facing was
 * guessed, and low sun drew bands and cliff edges): in front of the ridge just drawn, nearer rows of foothills in the
 * same layer, each lower and its own outline, filled front to back so nearer ones cover further ones; every land pixel
 * records the slope of the hill it is on - across from that hill's profile, and from facing up at its crest to facing
 * us lower down - so the light finds the real form. The ridge itself (row 0) gets the same. */
function rollingHills(L, ctx, baseY, amp, scale, seed, lit, crest, full, P, snow = null) {
  const Wd = L.W, Hd = L.H, ND = 5, ybuf = new Float64Array(Wd).fill(Hd), spread = Math.max(8, amp * 0.9), soft = smooth1d(full, 4);
  // the outline drawn is the ridge's own; the slope it is lit by is the hill's broad form (rounded, not every nick in the outline)
  const rowH = (d, X, form = false) => d === 0 ? baseY - (form ? soft : full)[X + P] : amp * (0.75 - 0.1 * d) * Math.pow(fbm1((X + ctx.x0) / (scale * (0.8 + 0.15 * d)), seed + 31 * d, 2), 1.3) + 2;
  for (let d = ND - 1; d >= 0; d--) {                                     // nearest first: what is drawn covers what lies behind
    const yb = baseY + spread * d / ND;
    for (let x = 0; x < Wd; x++) {
      const h = rowH(d, x), top = yb - h; if (top >= ybuf[x]) continue;
      const dhdx = (rowH(d, Math.min(Wd - 1 + P - 3, x + 3), true) - rowH(d, Math.max(-P + 3, x - 3), true)) / 6;   // the hill's rise across
      for (let y = Math.max(0, Math.ceil(top)); y < Math.min(Hd, ybuf[x]); y++) {
        const k = y - top, i = y * Wd + x;
        L.cn = true; L.cnx = Math.max(-0.8, Math.min(0.8, -dhdx * 1.0 * Math.exp(-k / (8 + h * 0.6)))); L.cny = -0.75 * Math.exp(-k / 6) - 0.1;
        let c = k < 1.5 ? crest : lit;
        if (snow && top < snow.line + 6 && k < snow.d * (d ? 0.45 : 1) * (0.85 + 0.3 * fbm1((x + ctx.x0) / 12, snow.seed + 7 + d, 2)) + (fbm1((x + ctx.x0) / 2.5, snow.seed + 19 + d, 1) - 0.5) * 2) c = snow.lit;   // the snow on its upper slopes, a ragged band (tongues a column wide hung as drips down a round hill)
        L.landMode = !snow || (c !== snow.lit && c !== snow.shade);
        L.set(i, c[0], c[1], c[2]);
      }
      ybuf[x] = Math.min(ybuf[x], top);
    }
  }
  L.cn = false; L.landMode = true;
}

/* ------------------------------------------------------------------ simple shapes */

/* Whether this tree is bare, and in blossom, on the land being built (PX.curLand: climate.js landKey's state, set by
 * buildLayer): each tree by its own seed against the share of the country's trees that have reached it, so leaves come
 * out and fall a tree at a time. Without a land state: by the season's name, as drawn before. Evergreens never. */
const cohortOf={willow:"early",weeping:"early",birch:"early",larch:"early",poplar:"early",lombardy:"early",oak:"late",beech:"late"};
const treeBare = (seed,season,evergreen=false,kind) => {
  if(evergreen)return false;
  const ph=PX.curLand;
  if(!ph)return season==="winter";
  const share=ph[cohortOf[kind]];
  return hash01(Math.abs(Math.trunc(seed)),4242)<(share==null?ph.fall:1-share)-.01;
};
const treeBloom = (seed, season) => { const ph = PX.curLand; return ph ? hash01(Math.abs(Math.trunc(seed)), 4243) < ph.bloom * 0.6 : season === "spring" && hash01(seed, 9) > 0.55; };
function leafyTree(L, x, gy, r, cols, lightdir, seed, kind = "round", season = "summer") {
  canopy(L,x,gy,seed,kind,r*2.6,cols,{season,blossom:treeBloom(seed,season)?[240,176,196]:null});
}

function mushroom(L, x, gy, h, capw, col, stem = [226, 214, 200], spots = [250, 240, 220], glow = false, seed = 0) {
  x = Math.floor(x); gy = Math.floor(gy);
  fungus(L,x,gy,Math.round(h),capw,"dome",col,stem,spots,seed,glow,false);
}

// Clip parallel viewing rays against a crystal's growth planes. Local axes
// are across the prism, up the prism and toward us. A rotation about the
// growth axis exposes different faces even in a parallel intergrowth.
function mineral(L,x,y,h,w,col,seed,habit,angle,glow=0,mat="crystal",glint=true,recovery=false,hits=null,originZ=0) {
  const rand=k=>hash01(seed,1700+k), cube=habit==="cube", oct=habit==="octahedron";
  const tab=habit==="tablet", blade=habit==="blade", sides=cube || oct || blade?4:6;
  const tilt=.09+.41*rand(1), ct=Math.cos(tilt), st=Math.sin(tilt);
  const ca=Math.cos(angle), sa=Math.sin(angle), spin=rand(2)*Math.PI*2;
  const planes=[];
  // n.X <= d, with the origin at the nucleus and screen y down.
  function plane(u,v,z,d) {
    const length=Math.hypot(u,v,z), up=v*ct-z*st;
    const nx=(u*ca+up*sa)/length, ny=(u*sa-up*ca)/length, nz=(v*st+z*ct)/length;
    planes.push({nx,ny,nz,d:d/length});
  }
  const fractured=!recovery && rand(3)<.22 && h>8 && !cube && !oct;
  const regrown=fractured && rand(4)<.55, cut=h*(.62+.23*rand(5));
  const cap=oct?h*.5:Math.min(h*.42,w*(blade?.6:1.52));
  // The seed is embedded in the matrix. Expose a broad section of
  // the lower pyramid at contact, even in a single-crystal vein.
  if(oct) { x-=.29*h*sa*ct; y+=.29*h*ca*ct; }
  plane(0,-1,0,oct?-.29*h:0);
  plane(fractured?.24:0,1,0,fractured?cut:h);
  for(let j=0;j<sides;j++){
    const a=spin+2*Math.PI*j/sides, u=Math.cos(a), z=Math.sin(a);
    const scale=blade?(j%2?.32:1):1;
    if(!oct) plane(u,0,z,w*scale);
    // Competing {110} faces truncate halite's twelve edges.
    if(cube) {
      const cut=w*(.52+.28*rand(12+j));
      plane(u,1,z,h+cut);
      plane(u,-1,z,cut);
      plane(u-z,0,z+u,w+cut);
    }
    if(!cube && !tab) plane(u,w*scale/cap,z,w*scale*h/cap);
    if(oct) plane(u,-w*scale/cap,z,0);
  }
  const span=w*1.55+h*st, dx=h*sa*ct, dy=-h*ca*ct;
  // milky at the foot, clear and deep in the body, light coming through at the thin tip; a bright line where two faces meet
  const zone=.18+rand(6)*.2, milk=[0,1,2].map(k=>col[k]*.62+[226,220,232][k]*.38);
  const palette=[ramp(milk,.92),ramp(col,.94),ramp(col,1.08),ramp(col,1.24),ramp(col,1.42)];
  const lo=Math.max(0,Math.floor(x+Math.min(0,dx)-span)), hi=Math.min(L.W-1,x+Math.max(0,dx)+span);
  const top=Math.max(0,Math.floor(y+Math.min(0,dy)-span)), bottom=Math.min(L.H-1,y+Math.max(0,dy)+span);
  let peak=null;
  L.material(mat,()=>L.material(null,()=>L.faced([0,0],()=>{
    for(let py=top;py<=bottom;py++) for(let px=lo;px<=hi;px++){
      const X=px-x,Y=py-y;
      let front=Infinity,back=-Infinity,next=Infinity,face;
      for(const p of planes){
        const d=p.d-X*p.nx-Y*p.ny;
        if(Math.abs(p.nz)<1e-7){ if(d<0){front=-Infinity;break;} continue; }
        const t=d/p.nz;
        if(p.nz>0){if(t<front){next=front;front=t;face=p;}else if(t<next)next=t;} else if(t>back) back=t;
        if(front<back) break;
      }
      if(front<back || !face) continue;
      const v=((X*sa-Y*ca)*ct+front*st)/h;
      // Pigment changes at a growth boundary. Only the terminal zone emits.
      const cloud=v+.16*(vnoise2((X*ca+Y*sa)/(w*.7)+seed%31,v*5,seed+9)-.5);
      const edge=h>14 && next-front<.55 && face.ny<.2;
      const tone=edge?4:recovery?2:cloud<zone?0:cloud<.6?1:cloud<.84?2:3;
      const depth=front+originZ;
      if(hits){
        const i=py*L.W+px;
        if(hits.get(i)>=depth) continue;
        hits.set(i,depth);
      }
      L.hit(px,py,depth,face.nx,face.ny,palette[tone],v>.94 && glow);
      if(!peak || py<peak[1]) peak=[px,py];
    }
  })));
  if(regrown) {
    // Secondary points inherit the lattice of the broken parent.
    for(const side of [-1,1]) {
      const u=side*w*.36, v=cut*.88;
      mineral(L,x+u*ca+v*sa*ct,y+u*sa-v*ca*ct,(h-v)*(.68+.32*rand(8+side)),
        w*.46,col,seed,habit,angle,glow,mat,glint,true,hits,originZ+v*st);
    }
  }
  if(glint && peak && L.glint && h>9) L.glint(...peak,palette[4]);
}

const mineralHabits=["quartz","blade","needle","tablet","cube","octahedron","twin","druse","geode"];
function vein(L,x,gy,h,col,seed,o={}) {
  const r=k=>hash01(seed+k,1873), form=o.form || mineralHabits[Math.floor(r(0)*mineralHabits.length)];
  const cavity=form==="geode", bed=form==="druse", equant=form==="cube" || form==="octahedron";
  const habit=bed || cavity || form==="twin"?"quartz":form;
  const count=o.n || (form==="twin"?2:cavity?28:bed?20:equant?6:9)+Math.floor(6*r(1));
  const radius=h*(cavity?.43:bed?.54:equant?.37:form==="twin"?.09:form==="needle"?.12:form==="blade"?.46:form==="tablet"?.22:.18+.17*r(2)), base=Math.round(gy);
  const rock=o.rock || [76,68,94], cy=base-radius*.58;
  const cx=x+(r(8)-.5)*radius*.28, dip=(r(9)-.5)*.44;
  // The agate boundary and the crystal roots share the same cross-section.
  const rim=a=>1+.09*Math.sin(3*a+seed)+.06*Math.cos(5*a-seed);
  const rx=radius*.66, ry=radius*.38;
  if(!o.bare) L.material("stone",()=>{
    if(cavity) {
      boulder(L,x,base,1.54*radius,.94*radius,rock,seed,{wear:.42});
      const bands=[ramp(col,.28),ramp(col,.56),ramp(col,.88),[198,177,161]];
      L.material("crystal",()=>L.faced([0,0],()=>{
        for(let i=Math.ceil(-radius);i<=radius;i++) for(let j=Math.ceil(-1.25*radius);j<=0;j++){
          const u=(x+i-cx)/rx, v=(base+j-cy-dip*(x+i-cx))/ry;
          const d=Math.hypot(u,v)/rim(Math.atan2(-u,v));
          if(d>1) continue;
          // A hollow paraboloid cut into the matrix, with a flat agate lip.
          const depth=.52*ry, q=u*u+v*v, slope=q<1?2*depth:0;
          const nx=-slope*(u/rx-dip*v/ry), ny=-slope*v/ry, len=Math.hypot(nx,ny,1);
          L.hit(x+i,base+j,depth*Math.min(1,q),nx/len,ny/len,bands[d<.64?0:d<.8?1:d<.92?2:3]);
        }
      }));
    } else boulder(L,x,base,radius*1.2,Math.max(1.6,h*(equant?.16:.105)),rock,seed);
  });
  // Random orientations compete for the same space above a curved bed.
  // Rank by advance along the local normal, then stop intersecting axes
  // where they encounter the faster neighbour's side.
  const sites=[], slope=(r(3)-.5)*.62;
  for(let i=0;i<count;i++){
    const k=10+i*8,u=(i+r(k))/count*2-1, a=u*Math.PI;
    const normal=cavity?Math.atan2(Math.sin(a)*ry,Math.cos(a)*rx):Math.atan(.48*u)+slope, error=(r(k+1)-.5)*1.65;
    const potential=(.14+.86*r(k+2)**2)*Math.cos(error)**3;
    const bx=cavity?cx-Math.sin(a)*rx*.83*rim(a):x+u*radius;
    const by=o.surface?o.surface(bx):cavity?cy+dip*(bx-cx)+Math.cos(a)*ry*.83*rim(a):base-(o.bare?0:h*(.105-.06*u*u));
    sites.push({bx,by,angle:normal+error,potential,k});
  }
  sites.sort((a,b)=>b.potential-a.potential);
  const scale=h*(cavity?.135:bed?.39:form==="tablet"?.46:form==="needle"?1.22:equant?.72:1)/sites[0].potential;
  for(let i=0;i<sites.length;i++){
    const s=sites[i], a=s.angle;
    let len=s.potential*scale;
    for(let j=0;j<i;j++){
      const t=sites[j], d=t.bx-s.bx, speed=Math.sin(a)-Math.sin(t.angle);
      if(d*speed>0 && d/speed<t.len) len=Math.min(len,Math.max(2,d/speed));
    }
    s.len=len;
    s.w=Math.max(.78,len*({cube:.5,octahedron:.38,tablet:1.04,needle:.038,blade:.18}[habit] || .095)*(equant?1:.72+.56*r(s.k+3)));
  }
  const hits=new Map();
  for(const s of sites){
    if(s.len<1.6) continue;
    const tint=ramp(col,.83+.28*r(s.k+4));
    const root=cavity?.36*ry:(r(s.k+6)-.5)*radius*.48;
    const draw=(a,l)=>mineral(L,s.bx,s.by,l,s.w,tint,seed+s.k,habit,a,o.glow,o.mat,true,false,hits,root);
    draw(s.angle,s.len);
    if(habit==="cube" && s===sites[0] && s.len>14) {
      const side=s.angle<0?1:-1;
      mineral(L,s.bx+side*s.w*.72,s.by,s.len*.56,s.w*.51,tint,seed+41,habit,s.angle+side*.49,o.glow,o.mat,true,false,hits,root+s.w*.56);
    }
    if((form==="twin" && s===sites[0]) || (!equant && r(s.k+5)<.08))
      draw(s.angle+(s.angle>0?-.74:.74),s.len*.89);
  }
  // The light proxy follows the highest visible emitting tip.
  let tip=null;
  if(o.glow) for(const i of hits.keys()) if(L.emit[i] && (tip===null || i<tip)) tip=i;
  return tip===null?null:[tip%L.W,Math.floor(tip/L.W)];
}

function crystal(L, x, gy, h, w, col = [150, 226, 246], glint = true, o = {}) {
  const seed=o.seed ?? Math.round((x+(L.x0||0))*31+gy*7+(o.split||0)*257);
  return mineral(L,x,gy,Math.max(3,h),w,col,seed,o.habit || "quartz",Math.atan((o.lean||0)/h),0,"ice",glint);
}

function willow(L, x, gy, h, col, seed, bare = false) {
  canopy(L,x,gy,seed,"willow",h,[col],{bare:PX.curLand?treeBare(seed,undefined,false,"willow"):bare});
}
function farTree(L,x,gy,h,col,seed,o={}) {
  const rng=new Rng(Math.abs(trunc(seed))+913);
  canopy(L,x,gy,seed,o.kind || "oak",h,[col],{bare:o.bare,bark:o.trunk || mul(col,.52)});
  if (o.scrub) { const sw = Math.max(3, h * 0.55), sc = o.scrub;   // the undergrowth it stands in: low, wider than tall, the bank under it
    for (let k = 0; k < 3; k++) { const sx = x + (k - 1) * sw * 0.55 + rng.uniform(-1, 1), r = Math.max(1.5, sw * rng.uniform(0.3, 0.45));
      leafBundle(L, sx, gy - r * 0.35, r, Math.max(1.2, r * 0.55), ramp(sc, 0.9 + k * 0.06), { seed: seed * 5 + k }); } }
}

// A weathered block. Joint sets cut opposing faces off an ellipsoid.
// Bedding crosses the resulting surface in object space. The same depth
// intersection supplies the normal for snow retention and relighting.
function boulder(L,x,foot,w,h,col,seed,o={}) {
  const r=k=>hash01(seed,k+644), cuts=[], wear=o.wear ?? r(1);
  const dip=(r(2)-.5)*.8, phase=r(3)*6.28;
  for(let j=0;j<4;j++){
    const angle=phase+j*2.4, z=.16+.65*r(4+j), d=Math.sqrt(1-z*z);
    for(const sign of [-1,1]) cuts.push({
      a:sign*d*Math.cos(angle), b:sign*d*Math.sin(angle), c:sign*z,
      limit:.55+.32*wear+.22*r(12+2*j+sign)
    });
  }
  const tones=[.91,1.06].map(k=>ramp(col,k));
  // Settle the cut block onto the ground. No face can cut further
  // into the centre than its own offset, so this core is always solid.
  const buried=Math.min(.8,...cuts.map(f=>f.limit));
  const cap=[];
  L.material("stone",()=>L.material(o.wet?"wet edge":"stone",()=>L.faced([0,0],()=>{
    for(let i=Math.ceil(-w);i<=w;i++){
      let top=true;
      for(let j=Math.ceil(-1.8*h);j<=0;j++){
        const u=i/w, v=j/h+buried, radius=1-u*u-v*v;
        if(radius<=0) continue;
        let front=Math.sqrt(radius), back=-front, face=null;
        for(const f of cuts){
          const z=(f.limit-u*f.a-v*f.b)/f.c;
          if(f.c<0) back=Math.max(back,z);
          else if(z<front){front=z;face=f;}
        }
        if(front<back) continue;
        const nx=face?face.a:u, ny=(face?face.b:v)*w/h, nz=face?face.c:front;
        const norm=Math.hypot(nx,ny,nz);
        L.cnx=nx/norm; L.cny=ny/norm;
        const bed=Math.floor((v+dip*u+.18*front)*4+phase);
        L.hit(x+i,foot+j,w*front,L.cnx,L.cny,tones[r(34+bed)<.5?0:1]);
        if(top && o.snow && L.cny<-.32) cap.push([x+i,foot+j,L.cnx,w*front]);
        top=false;
      }
    }
  })));
  if(cap.length) L.material("snow",()=>L.faced([0,-.82],()=>{
    for(const [x,y,n,z] of cap){
      L.cnx=.45*n;
      L.hit(x,y,z,.45*n,-.82,[235,242,250]);
    }
  }));
}

// Union of ellipsoids and swept round shoots. Keep the foremost hit
// within a specimen, independent of the order in which branches grow.
function specimen(L,x,y,h,seed,kind,col,o={}) {
  const {sin,cos,sqrt,ceil,round,PI}=Math, r=k=>hash01(seed,730+k);
  h=Math.max(3,round(h)); x=round(x); y=round(y);
  const surface=new Map(), lean=(o.lean||0)*h/24, bloom=o.bloom||[242,197,99];
  function oval(X,Y,Z,A,B,C,mat,c) {
    A=Math.max(.74,A); B=Math.max(.74,B); C=Math.max(.74,C);
    for(let j=ceil(Y-B);j<=Y+B;j++) for(let i=ceil(X-A);i<=X+A;i++) {
      const u=(i-X)/A,v=(j-Y)/B,q=1-u*u-v*v;
      if(q<=0 || x+i<0 || x+i>=L.W || y-j<0 || y-j>=L.H) continue;
      const key=(y-j)*L.W+x+i,z=Z+C*sqrt(q);
      if(surface.get(key)?.z>=z) continue;
      const nx=u*C/A,ny=-v*C/B,d=sqrt(nx*nx+ny*ny+q);
      surface.set(key,{i,j,z,nx:nx/d,ny:ny/d,mat,c});
    }
  }
  function shoot(path,length,width,mat,c) {
    const n=ceil(length*1.7);
    for(let i=0;i<=n;i++){
      const t=i/n,[a,b,d]=path(t),w=width(t);
      oval(a,b,d,w,w,w,mat,c);
    }
  }
  function flower(a,b,d,w,k){
    const count=5+round(r(k)*3);
    for(let j=0;j<count;j++){
      const angle=2*PI*j/count+r(k+1);
      oval(a+w*cos(angle),b+.78*w*sin(angle),d+.3*w*sin(angle),w*.72,w*.69,w*.48,"leaf",bloom);
    }
    oval(a,b,d+w*.55,w*.67,w*.67,w*.55,"leaf",[244,184,63]);
  }
  if(kind==="gorse" || kind==="heather") {
    const heather=kind==="heather", count=heather?19:14;
    for(let k=0;k<count;k++){
      const a=k*2.4+r(40),s=h*.81*sqrt(k/count),dx=s*cos(a),z=s*sin(a);
      const top=h*(.82-.53*k/count+.2*r(k));
      shoot(t=>[dx*t,t*top,t*z],top,()=>h*.055,"bark",[98,72,48]);
      const spread=h*(heather?.14:.28);
      oval(dx,.69*top,z,spread,top*.62,spread,"leaf",col);
      if(heather && o.bloom) for(let j=0;j<3;j++)
        oval(dx,top+h*j*.106,z+spread,h*.056,h*.084,h*.07,"leaf",o.bloom);
      if(o.snow) oval(dx,top+.24*h,z,h*.24,h*.055,h*.24,"snow",[232,239,246]);
      else if(!heather && o.bloom && r(k+10)>.26) flower(dx,top+h*.14,z+h*.21,h*.072,k+44);
    }
  } else if(kind==="cactus" || kind==="coral") {
    const fan=kind==="coral",m=fan?"stone":"leaf",w=h*(fan?.068:.115);
    shoot(t=>[0,h*t,0],h,t=>w*(1-.3*t),m,col);
    for(let k=0;k<(fan?9:2);k++){
      const side=k%2?1:-1,start=h*(.18+r(k)*.4),rise=h*(.2+.23*r(10+k)),span=h*(.23+r(k+20)*(fan?.42:.09));
      const branch=t=>[side*span*sin(t*PI*.5),start+rise*t*t,(r(31+k)-.5)*span*t];
      shoot(branch,span+rise,t=>w*(.69-(fan?.45:.13)*t),m,col);
      if(fan) for(let j=1;j<4;j++){
        const [a,b,z]=branch(j/4);
        shoot(t=>[a+side*t*span*.13,b+t*rise*.49,z+t],rise*.6,t=>w*(.44-.25*t),m,col);
      }
      else if(o.bloom && r(k+5)>.5) flower(...branch(1),w*.53,k+3);
    }
  } else if(kind==="fern" || kind==="grass") {
    for(let k=0;k<7;k++){
      const side=k%2?1:-1,span=h*(.14+.12*k)*side,reach=h*(1-.065*k)*(.82+.24*r(k));
      const frond=t=>[span*t*t,reach*sin(t*(kind==="fern"?2.36:1.58)),h*.28*cos(k*2.4)*t];
      shoot(frond,h*1.6,t=>h*.049*(1-t),"leaf",col);
      if(kind==="fern" && h>8) for(let j=2;j<8;j++){
        const [a,b,z]=frond(j/8);
        for(const s of [-1,1]) oval(a+s*h*.055,b+.45,z,h*.083,h*.046,.82,"leaf",col);
      }
    }
  } else if(kind==="shell") {
    for(let k=0;k<21;k++){
      const a=k*(.35+.08*r(1))+r(3),w=h*.039*k/2;
      oval(w*cos(a),h*.49+w*sin(a),w*.32,w*.54,w*.54,w*.55,"shell",k%5?col:ramp(col,.87));
    }
  } else if(kind==="rib" || kind==="pipe"){
    if(kind==="rib") shoot(t=>[h*(.16+.08*r(0))*(cos(2.24*t)-1),h*sin(2.24*t),h*.26*t],h*1.8,t=>h*(.068-.044*t),"bone",col);
    else {
      shoot(t=>[h*(t-.5),h*.2,0],h,()=>h*.2,"metal",col);
      oval(.49*h,.2*h,0,.09*h,.27*h,.27*h,"metal",[96,158,140]);
    }
  } else {
    const vine=kind==="vine", bamboo=kind==="bamboo", reed=kind==="reed", wheat=kind==="wheat";
    const w=Math.max(.79,h*(bamboo?.044:.032)),m=bamboo?"wood":"reed";
    const axis=t=>[(lean+h*(r(35)-.5)*.21)*t*t+(vine?sin(8*t)*h*.08:0),h*t*(vine?-1:1),.04*h*sin(4*t)];
    shoot(axis,h,()=>w,m,col);
    const nodes=bamboo?Math.max(3,round(h/9)):vine?6:3;
    for(let j=1;j<=nodes;j++){
      const [a,b,z]=axis(j/(nodes+1)),side=j%2?1:-1;
      if(bamboo) oval(a,b,z,1.29*w,w*.54,1.29*w,m,ramp(col,.78));
      if(bamboo && j<nodes/2) continue;
      const len=h*(.15+r(j)*.21);
      shoot(t=>[a+side*len*t,b+len*t*((vine?-.4:1.3)-t),z+t*w],len*1.5,
        t=>len*.15*sin(PI*t),"leaf",col);
    }
    const [a,b,z]=axis(1);
    if(kind==="flower") flower(a,b,z,h*.094,4);
    if(reed) oval(a,b,z,w*1.42,h*.135,w*1.42,"reed",[128,79,48]);
    if(wheat) for(let k=0;k<9;k++) oval(a+(k%2?1:-1)*w,b-k*w*.84,z+w,w,w*1.46,w,"grass",bloom);
  }
  const groups=new Map();
  for(const p of surface.values()){
    if(!groups.has(p.mat)) groups.set(p.mat,[]);
    groups.get(p.mat).push(p);
  }
  const flexible=L.liveOK && L.set===Layer.prototype.set && o.lean==null &&
    h>=6 && ["fern","reed","gorse","heather","flower","wheat","grass"].includes(kind);
  const id=flexible?(L.boughs ||= []).push({
    x,y:y-h,h,root:y,wood:true,omega:12,travel:h*(kind==="gorse"?.09:.18)
  }):0;
  for(const [m,hits] of groups) L.material(m,()=>{
    for(const p of hits){
      L.hit(x+p.i,y-p.j,p.z,p.nx,p.ny,p.c);
      if(id) (L.branch ||= new Uint16Array(L.W*L.H))[(y-p.j)*L.W+x+p.i]=id;
    }
  });
}

function jitter(col, rng, amt = 0.07) {
  return col.map((v) => clamp(trunc(v * (1 + rng.normal(0, amt))), 0, 255));
}

function stampLine(L, x0, y0, x1, y1, w, col) {
  const n = trunc(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) + 1, r = w / 2;
  for (let k = 0; k < n; k++) {
    const t = n === 1 ? 0 : k / (n - 1), x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    L.rect(x - r, y - r, x + r + 1, y + r + 1, col);
  }
}

const BLOB_TONES = [[1.18, 1.0, 0.74], [1.0, 0.94, 0.86], [1.3, 1.0, 0.75]];   // the tone sets in use (lighting.js keeps the same list)
function blob(L, cx, cy, rx, ry, col, o = {}) {
  col = col.map(Math.round);
  const light = o.light || [LX * Math.SQRT2, LY * Math.SQRT2], seed = o.seed || 0, rough = o.rough ?? 0.45, tones = o.tones || [1.18, 1.0, 0.74];
  const x0 = trunc(Math.max(0, cx - rx - 2)), x1 = trunc(Math.min(L.W, cx + rx + 3));
  const y0 = trunc(Math.max(0, cy - ry - 2)), y1 = trunc(Math.min(L.H, cy + ry + 3));
  if (x1 <= x0 || y1 <= y0) return;
  const T = tones.map((k) => C(ramp(col, k))), rxs = Math.max(rx, 0.5), rys = Math.max(ry, 0.5), was = L.facing0(); L.cf = null;
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
    const dx = (xx - cx) / rxs, dy = (yy - cy) / rys;
    L.cn = true; L.cnx = Math.max(-0.95, Math.min(0.95, dx / 1.3)); L.cny = Math.max(-0.95, Math.min(0.95, dy / 1.3));   // a dome: facing out from its middle (its place, /1.3)
    const n = vnoise2((xx + L.x0) / 2.4, yy / 2.4, seed) - 0.5;
    if (dx * dx + dy * dy >= 1 + n * rough) continue;
    const q = (vnoise2((xx + L.x0) / 3.2, yy / 3.2, seed + 9) - 0.5) * 0.45, s = dx * light[0] * 0.7 + dy * light[1] * 0.9 + q;   // clusters, not speckle
    let c = s > 0.42 ? T[0] : s > -0.3 ? T[1] : T[2];
    // neutral: drawn in its own colour with its rule (12-14: which tone set) and texture term; the lighting picks the tone
    // by the same thresholds with the real light (lighting.js blobTone)
    const set = BLOB_TONES.findIndex((t) => t[0] === tones[0] && t[1] === tones[1] && t[2] === tones[2]);
    if (PX.NEUTRAL && !o.emit && !o.light && set >= 0) { L.cr = 12 + set; L.cq = q; c = C(col); }
    L.set(yy * L.W + xx, c[0], c[1], c[2], o.emit ? true : undefined);
    L.cr = 0;
  }
  L.facing1(was);
}

/* A bundle of leaves (Slynyrd, Pixelblogs 2 and 44): a ball whose outline is scalloped by leaf shapes,
 * a crescent of shadow along its lower left, a small lit patch at its upper right, and a few leaf-shaped
 * clusters inside instead of noise. Crowns are built from several, layered by the light. */
function leafBundle(L, cx, cy, rx, ry, col, o = {}) {
  // a big bundle (a tree stepped out near on the verge, a great crown) is a mass of smaller ones, each with its own light
  // and shade: drawn whole it is one flat disc with a round highlight and a saw-toothed rim)
  if (rx > 10 && !o.sub) {
    const sd = o.seed || 0, sr = clamp(rx * 0.3, 5, 8), st = sr * 1.2, subs = [];
    leafBundle(L, cx, cy + ry * 0.08, rx * 0.9, ry * 0.86, ramp(col, 0.8), { ...o, sub: true });   // the crown's mass in its own shade, behind
    for (let y = cy - ry, r = 0; y <= cy + ry; y += st * 0.8, r++) for (let x = cx - rx + (r % 2) * st / 2; x <= cx + rx; x += st) {
      const wx = Math.round(x + (L.x0 || 0));   // (by its place in the world, so a crown across two pieces' edge is one crown)
      const jx = x + (hash01(sd * 31 + r * 17 + wx, 35) - 0.5) * st * 0.6, jy = y + (hash01(sd * 37 + r * 13 + wx, 36) - 0.5) * st * 0.5;
      const ex = (jx - cx) / rx, ey = (jy - cy) / ry; if (ex * ex + ey * ey > 0.78) continue;
      subs.push([jx, jy, sr * (0.85 + 0.3 * hash01(sd + subs.length, 38)), 0.96 + 0.08 * hash01(sd + subs.length, 39)]);
    }
    subs.sort((p, q) => p[1] - q[1] === 0 ? 0 : q[1] - p[1]);   // lowest first: each upper cluster's shaded underside over the lit top of the one below
    // (each cluster's facing half its own dome, half its place in the whole crown: the light shades the crown as one mass)
    subs.forEach(([x, y, r, t], j) => leafBundle(L, x, y, r, r * ry / rx, ramp(col, t), { ...o, sub: true, seed: sd * 7 + j + 1, crown: [cx, cy, rx, ry] }));
    return;
  }
  // Individual legacy leaf masses on large vista trees retain their
  // branch as well. Only register a mass large enough to move a pixel.
  const id=L.liveOK && rx>=4 ? (L.boughs ||= []).push({
    x:cx,y:cy,h:ry*5,root:cy+ry*4,wood:false,omega:4+22/rx,travel:1+Math.min(2,rx*.16)
  }):0;
  col = col.map(Math.round);   // whole numbers, as stored: the tones the lighting derives from the stored colour then match exactly
  const seed = o.seed || 0, dark = C(ramp(col, 0.72)), mid = C(col), lit = C(ramp(col, 1.2)), deep = C(ramp(col, 0.58));
  const x0 = trunc(Math.max(0, cx - rx - 2)), x1 = trunc(Math.min(L.W, cx + rx + 3)), y0 = trunc(Math.max(0, cy - ry - 2)), y1 = trunc(Math.min(L.H, cy + ry + 3));
  const k = Math.max(5, Math.round(Math.PI * (rx + ry) / 3)), ph = hash01(seed, 31) * 6.28, was = L.facing0(), amp = Math.min(0.13, 1.5 / Math.max(rx, ry, 1)); L.cf = null;    // one scallop every ~3 px of edge
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
    const lx0 = (xx + 0.5 - cx) / rx, ly0 = (yy + 0.5 - cy) / ry, rr = Math.hypot(lx0, ly0), th = Math.atan2(ly0, lx0);
    const cw = o.crown, dx = cw ? 0.55 * lx0 + 0.45 * (xx + 0.5 - cw[0]) / cw[2] : lx0, dy = cw ? 0.55 * ly0 + 0.45 * (yy + 0.5 - cw[1]) / cw[3] : ly0;   // (the shape its own; the light's facing blended)
    const edge = 1 + amp * (0.5 + 0.5 * Math.cos(th * k + ph)) - amp * 0.54;   // (scallops at most ~1.5 px deep: deeper on a big one, teeth)
    if (rr > edge) continue;
    const sdx = dx - 0.45 * LX, sdy = dy - 0.45 * LY;                                           // the lit body, offset toward the light
    let c = Math.hypot(sdx, sdy) > 0.98 ? dark : mid;
    if (Math.hypot(dx - 0.48 * LX, dy - 0.5 * LY) < 0.42) c = lit;                              // the sunlit patch
    if (rr > edge - 0.12 && c === dark && dy > 0.2 && dx * LX + dy * LY < 0.1) c = deep;                           // the underside, deepest
    const cxk = Math.floor((xx + L.x0) / 3), cyk = Math.floor(yy / 3), h = hash2(cxk, cyk, seed + 41);   // a leaf-shaped cluster in some cells
    if (c === mid && h > 0.72 && (xx + L.x0) % 3 < 2 && yy % 3 === 1) c = h > 0.86 ? lit : dark;
    // the pixel's place in the cluster (dx, dy, kept / 1.2 to fit) is its facing too (a dome of leaves); in neutral light
    // it is drawn in the cluster's middle tone with its rule, and the lighting chooses its tone with the real light by
    // the same rule as above (lighting.js leafTone) - so with the light at the upper right it is exactly this
    L.cn = true; L.cnx = Math.max(-0.95, Math.min(0.95, dx / 1.2)); L.cny = Math.max(-0.95, Math.min(0.95, dy / 1.2));
    if (PX.NEUTRAL && !o.emit) {
      const acc = h > 0.72 && (xx + L.x0) % 3 < 2 && yy % 3 === 1;
      const nearEdge = rr > edge - 0.12;                // where the deepest shade may fall: 2, or the accents' 10/11
      L.cr = acc ? (h > 0.86 ? (nearEdge ? 10 : 3) : (nearEdge ? 11 : 4)) : nearEdge ? 2 : 1; c = mid;
    }
    L.set(yy * L.W + xx, c[0], c[1], c[2], o.emit ? true : undefined);
    if(id) (L.branch ||= new Uint16Array(L.W*L.H))[yy*L.W+xx]=id;
    L.cr = 0;
  }
  L.facing1(was);
}

/* A branch or trunk with form: a lit edge toward the light and a shaded edge away from it, once it
 * is wide enough to carry them (Derek Yu: nothing worth shading should be one flat pixel wide). */
/* The facing across something long and round from (x0, y0) to (x1, y1), r its half width: out across it, never along it
 * (at its rounded ends too), so a twig, a thin limb, a frond or a stalk records the cylinder it is. */
function segFacing(x0, y0, x1, y1, r) {
  const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy || 1, ln = Math.sqrt(len2), n0x = -dy / ln, n0y = dx / ln;
  return (x, y) => { const px = x + 0.5 - x0, py = y + 0.5 - y0, t = clamp((px * dx + py * dy) / len2, 0, 1), pj = clamp(((px - t * dx) * n0x + (py - t * dy) * n0y) / Math.max(0.5, r), -1, 1);
    return [Math.max(-0.95, Math.min(0.95, pj * n0x * 0.9)), Math.max(-0.95, Math.min(0.95, pj * n0y * 0.9))]; };
}
function limb(L, x0, y0, x1, y1, w, col, lightdir = 1) {
  if (w < 2.5) { L.faced(segFacing(x0, y0, x1, y1, Math.max(0.5, w / 2)), () => stampLine(L, x0, y0, x1, y1, w, col)); return; }   // too thin to band: lit by its facing alone
  // shade by the distance across the branch: a lit band on the side facing the light, a shaded band
  // on the other, so the bands run the length of the limb at any angle (no stipple on diagonals)
  const lit = ramp(col, 1.22), mid2 = ramp(col, 0.84), dark = ramp(col, 0.66), r = w / 2;
  const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy || 1, ln = Math.sqrt(len2);
  const lx = lightdir < 0 ? -LX : LX;
  let nx = -dy / ln, ny = dx / ln;
  if (nx * lx + ny * LY < 0) { nx = -nx; ny = -ny; }
  const nl = nx * lx + ny * LY;                        // 1 when the light falls square across the limb, 0 when along it
  const tLit = 0.95 - 0.7 * nl, tDark = -0.95 + 0.57 * nl;
  const xa = Math.floor(Math.min(x0, x1) - r - 1), xb = Math.ceil(Math.max(x0, x1) + r + 1);
  const ya = Math.floor(Math.min(y0, y1) - r - 1), yb = Math.ceil(Math.max(y0, y1) + r + 1), was = L.facing0(); L.cf = null;
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
    const px = x + 0.5 - x0, py = y + 0.5 - y0, t = clamp((px * dx + py * dy) / len2, 0, 1);
    const ex = px - t * dx, ey = py - t * dy, d = Math.sqrt(ex * ex + ey * ey);
    if (d > r + 0.25) continue;
    const across = (ex * nx + ey * ny) / Math.max(0.5, r);
    // a cylinder: facing out across it - only the part across the limb (at the rounded ends the offset runs along it too,
    // and the rule reads only how far across), so the lighting's rule gives exactly the bands drawn here
    const n0x = -dy / ln, n0y = dx / ln, pj = (ex * n0x + ey * n0y) / Math.max(0.5, r);
    L.cn = true; L.cnx = Math.max(-0.95, Math.min(0.95, pj * n0x * 0.9)); L.cny = Math.max(-0.95, Math.min(0.95, pj * n0y * 0.9));
    if (PX.NEUTRAL) { L.cr = w >= 4 ? 7 : 6; L.px(x, y, col); L.cr = 0; }   // neutral: the lighting bands it by the same rule (lighting.js limbTone)
    else L.px(x, y, across > tLit ? lit : across < tDark ? dark : across < -0.1 && w >= 4 ? mid2 : col);
  }
  L.facing1(was);
}

/* ------------------------------------------------------------------ trees */

const TREE_KINDS = ["oak", "birch", "poplar", "weeping", "acacia", "twisted", "bushy", "pine", "spruce", "palm"];
/* Detail by depth (a thing is the same thing at every depth): how much texture a thing carries
 * is one smooth function of its size - and its size is its nearness (the near line 1, a verge tree up to ~1.8, the
 * framing trees at the eye ~2.5 and ~3.6: regions.js nearest) - the same in every layer, nothing on the far small ones,
 * rising evenly to all of it nearest: 0 at size 1.1 and below, 1 at 3. */
const detailAt = (size) => clamp((size - 1.1) / 1.9, 0, 1);
/* Bark by depth on a trunk from (x0, y0) up to (x1, y1), w wide: furrows - short vertical dashes a tone darker, more of
 * them the nearer - plates between them catching the light on their sunward lip, a knot or two, moss at the foot. Each
 * mark on the trunk's round (its facing), so the light shades them as the bark. */
function barkDetail(L, x0, y0, x1, y1, w, bark, d, seed, moss) {
  if (d <= 0 || w < 3) return;
  const len = Math.hypot(x1 - x0, y1 - y0), fur = ramp(bark, 0.7), lip = ramp(bark, 1.12), r = (k) => hash01(seed + k, 1471);
  const at = (t, u) => [x0 + (x1 - x0) * t + u * w / 2, y0 + (y1 - y0) * t];   // t along, u across (-1..1)
  const seg = segFacing(x0, y0, x1, y1, Math.max(0.5, w / 2));
  L.faced(seg, () => {
    const n = Math.round(len * w * 0.06 * d);
    for (let k = 0; k < n; k++) {                        // furrows: dashes along the trunk, two to six long, more toward its edges
      const t = r(k * 3), u = (r(k * 3 + 1) - 0.5) * 1.7, run = 2 + Math.floor(r(k * 3 + 2) * 4 * d);
      for (let j = 0; j < run; j++) { const [px, py] = at(t - j / len, u); L.px(px, py, fur); }
      if (d > 0.4) { const [px, py] = at(t, u + 2 / w); L.px(px, py, lip); }   // the plate beside it, its lip lit
    }
    if (d > 0.45 && w >= 5) for (let k = 0; k < 1 + Math.floor(d * 2); k++) {   // a knot: a dark hollow, its lit lip above
      const [kx, ky] = at(0.25 + r(90 + k) * 0.55, (r(95 + k) - 0.5) * 1.2); L.px(kx, ky, ramp(bark, 0.55)); L.px(kx + 1, ky, ramp(bark, 0.62)); L.px(kx, ky - 1, lip); }
  });
  if (moss && d > 0.3) L.faced([0, -0.5], () => {   // moss at the foot, climbing the shaded side
    const n = Math.round(w * 3 * d);
    for (let k = 0; k < n; k++) { const [px, py] = at(r(200 + k) * 0.12 * d, (r(300 + k) - 0.65) * 1.6); L.px(px, py, ramp(moss, 0.8 + r(400 + k) * 0.3)); }
  });
}
function genTree(L, x, gy, seed, fol, lightdir = 1, season = "summer", o = {}) {
  if (L.mainXs && !L.inMain) { if (L.mainXs.some((t) => Math.abs(t - x) < 12)) return o.kind || "oak"; L.mainXs.push(x); }   // (the near line's: never one straight in front of another - regions.js near main)
  if (L.stepOut && L.stepOut(x, gy, (S, foot, r) => genTree(S, x, foot + 1, seed, fol, lightdir, season, Object.assign({}, o, { size: (o.size || 1) * r })))) return;   // (it stands out on the verge instead: regions.js)
  const rng = new Rng(Math.abs(trunc(seed)));
  const kind = o.kind || rng.choice(TREE_KINDS.slice(0, 8), [0.22, 0.12, 0.1, 0.1, 0.1, 0.1, 0.12, 0.14]);
  const h=(o.h || 47*(o.size || 1)*(kind==="bushy"?.57:1))*rng.uniform(.78,1.17);
  const blossom=o.blossom && treeBloom(seed,season) ? o.blossom : null;
  canopy(L,x,gy,seed,kind,h,fol,{...o,season,blossom});
  return kind;
}
// Forge callers retain their sizing and species metadata.
function growTree(L,x,gy,seed,kit,fol,o={}) {
  if(!kit?.length) return false;
  return canopy(L,x,gy,seed,o.kind || kit[0].kind || "oak",(o.h || kit[0].h)*(.86+.27*hash01(seed,77)),fol,{...o,bark:o.paleBark});
}
// The same scaffold at every depth. Lengths in hundredths of height,
// y up and z toward the viewer. A crown's shoots share its exposure.
const habits = {
  oak:{width:1}, round:{width:.93,start:38}, beech:{width:.87,start:24,bark:[139,128,115],tint:[.95,1.06,.86]},
  birch:{width:1,bark:[222,216,206],tint:[1.13,1.09,.94]},
  lombardy:{width:.105,start:10,bark:[116,105,87]}, poplar:{width:.28,start:14,bark:[139,124,103],tint:[1.09,1.06,.9]},
  tall:{width:.52,start:33}, twisted:{width:1.14,start:32,bark:[83,65,65],tint:[.88,.86,1.05]},
  hawthorn:{width:1.18,start:12,bark:[91,77,67]}, orchard:{width:.64,start:49},
  bushy:{width:1.28,start:10}, acacia:{width:1.43,start:53,flat:true,bark:[112,87,64],tint:[1.14,1,.82]},
  palm:{width:.92,bark:[146,109,73],tint:[.84,1.07,.91],evergreen:true},
  weeping:{width:1.07,start:44,hang:true}, willow:{width:1.07,start:44,hang:true},
  pine:{width:1.12,start:54,bark:[133,82,52],tint:[.75,.91,.91],evergreen:true},
  spruce:{width:.78,start:9,bark:[87,62,49],tint:[.66,.84,1.07],evergreen:true},
  larch:{width:.92,start:24,bark:[114,79,63],tint:[1.12,1.09,.8]}
};
habits.weeping = habits.willow = {...habits.willow,bark:[92,86,65],tint:[1.1,1.06,.77]};
function canopy(L,x,gy,seed,kind,h,fol,o) {
  h=Math.max(4,Math.round(h));
  x=Math.floor(x); gy=Math.floor(gy);
  if(x+1.3*h<0 || x-1.3*h>=L.W) return true;
  const profile=habits[kind] || habits.oak, bare=o.bare ?? treeBare(seed,o.season,profile.evergreen,kind);
  const {sin,cos,sqrt,hypot,round,max,floor}=Math;
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  const unit=(x,y,z)=>{const d=hypot(x,y,z)||1;return [x/d,y/d,z/d];};
  let state=Math.imul(seed,0x9e3779b1);
  const random=(a,b)=>a+(b-a)*((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const birch=kind==="birch", pine=kind==="pine", conifer=pine || kind==="spruce" || kind==="larch", far=h<30 || kind==="lombardy", near=h>=60;
  const scale=h/100, stride=h*4, surface=new Map(), crowns=[];
  const key=(x,y)=>y*stride+x;
  function put(x,y,z,n,group,tone=0) {
    const i=key(x,y);
    if(y>=0 && !(surface.get(i)?.z>=z)) surface.set(i,{x,y,z,n,group,tone});
  }
  // Sweep tapered round limbs with a minimum projected width for connected twigs.
  function limb(a,b,r,s,detail=0,group=null) {
    if (detail > (near ? 2 : far ? 0 : 1)) return;
    const steps=Math.ceil(hypot(b[0]-a[0],b[1]-a[1])*scale*2)+1;
    for(let j=0;j<=steps;j++){
      const t=j/steps,X=(a[0]+(b[0]-a[0])*t)*scale,Y=(a[1]+(b[1]-a[1])*t)*scale,Z=(a[2]+(b[2]-a[2])*t)*scale, R=max(bare ? (near?1.04:.86) : r<.7 ? .61 : .74,(r+(s-r)*t)*scale);
      for(let y=Math.ceil(Y-R);y<=Y+R;y++) for(let x=Math.ceil(X-R);x<=X+R;x++){
        const d=R*R-(x-X)**2-(y-Y)**2;
        if(d>=0) put(x,y,Z+sqrt(d),unit(x-X,y-Y,sqrt(d)),group,group ? group.flush : 0);
      }
    }
  }
  function bough(a,b,r,s,bend,detail=0) {
    if(far){ limb(a,b,r,s,detail); return; }
    const joints=[];
    let last=a, radius=r;
    for(let i=1;i<=4;i++){
      const t=i/4,p=mix(a,b,t);
      if(i<4){
        p[0]+=random(-1,1)*bend;
        p[1]-=sin(t*Math.PI)*bend;
        p[2]+=random(-1,1)*bend;
      }
      const next=r+(s-r)*t;
      limb(last,p,radius,next,detail);
      joints.push(p);
      radius=next;
      last=p;
    }
    return joints;
  }
  const lean=random(-1,1)*(conifer?4:10), spread=random(.78,1.19)*profile.width;
  const thick=kind==="palm"?2.8:kind==="lombardy"?1.8:conifer?2.4:birch?2.1:kind==="poplar"?2.6:kind==="orchard"?3:random(5,7);
  let base=[0,0,0];
  for(let i=-1;i<=1;i++) limb([0,7,0],[i*thick*random(1.6,2.7),0,random(0,4)],thick*.83,.55);
  const levels=pine?(far?3:5):far ? (conifer?5:3) : conifer?floor(random(8,13)):birch?floor(random(5,9)):floor(random(4,7));
  const start=profile.start || (conifer?18:random(17,27)), twist=random(0,6);
  if(kind==="palm"){
    // Arching petioles spring from one terminal bud. Each carries two
    // ranks of leaflets that hang progressively lower towards the tip.
    for(let j=1;j<=9;j++){
      const t=j/9, next=[lean*(3*t-2*t*t),78*t,0];
      limb(base,next,3.1-t,3-t); base=next;
    }
    // Older ranks spread out and sag under their own weight.
    const pairs=far?2:3, steps=near?10:far?4:7;
    if(!bare) for(let j=0;j<pairs;j++) for(const side of [-1,1]){
      const age=j/(pairs-1), angle=(side<0?Math.PI:0)+random(-.42,.42);
      const reach=(25+29*age)*spread, lift=random(17,21)-age*48;
      let last=base;
      const frond={flush:round(32*(1-2*age))};
      for(let k=1;k<=steps;k++){
        const t=k/steps, d=reach*t;
        const tip=[base[0]+cos(angle)*d,78+lift*t+(27+age*21)*t*(1-t),sin(angle)*d];
        limb(last,tip,1.55-t,1.4-t,0,frond);
        if(k>1) for(const rank of [-1,1]){
          const w=sin(t*Math.PI)*random(9,15);
          limb(tip,[tip[0]+side*w*(.24+rank*.23),tip[1]-w*(.76+rank*.29),tip[2]+rank*w],.65,.18,0,frond);
        }
        last=tip;
      }
    }
  } else for(let j=0;j<=levels;j++){
    const t=j/levels, y=start+(conifer?96-start:84-start)*t;
    const joint=[lean*y/100+(kind==="twisted"?11*sin(j*1.6+twist):0)+random(-1,1)*(conifer ? .6:birch?2:4),y,random(-2,2)];
    const width=thick*(1-t*.89);
    bough(base,joint,j?width+thick*.89/levels:thick,width,kind==="twisted"?6:conifer ? .35:1.3);
    base=joint;
    const count=far?2:pine?2:conifer?5:birch?2:3;
    for(let k=0;k<count;k++){
      const angle=twist+j*2.4+(k+random(-.15,.15))*6.283/count;
      const reach=spread*random(.7,1.13)*(pine?random(10,30)*(1-.65*t):conifer?27*(1-t)**.72:birch?20*(1-t)**.55:37*sqrt(1-t*t));
      const lift=pine?random(2,12):kind==="spruce"?-reach*.27:conifer?random(-4,2):random(10,23)*(1-.7*t);
      const end=[joint[0]+cos(angle)*reach,y+lift,joint[2]+sin(angle)*reach*.77];
      if (profile.flat) end[1]=88+random(-4,4);
      const elbow=mix(joint,end,random(.42,.69));
      elbow[1]+=pine?random(-5,2):conifer?-2:random(-4,3);
      const r=width*(conifer ? .35:.68);
      bough(joint,elbow,r,r*.53,conifer ? .45:1.7);
      const outer=bough(elbow,end,r*.53,.28,conifer ? .5:1.4);
      const size=random(.77,1.22);
      const rx=size*(kind==="lombardy"?6:kind==="poplar"?9:conifer?3+reach*.39:birch?7.8:16), ry=size*(profile.flat?5:kind==="lombardy"?17:conifer?5:birch?10:11);
      if (!far) for(let l=-1;l<=1;l++){
        const tip=[end[0]+l*rx*(conifer ? .35:.68),end[1]+random(.34,.94)*ry*(conifer ? .67:1),end[2]+random(-4,4)];
        const origin=l?outer[2]:end;
        // Grow the same joints across seasons. Resolve bare sprays as
        // fewer continuous strokes, merging the terminal buds at close range.
        const sparse=bare && !conifer;
        const visible=!sparse || (l && (near || l===(k%2?1:-1)));
        const twig=bough(origin,tip,sparse?1.55:r*.32,.13,.83,visible?1:3);
        const fork=[tip[0]+random(-4,4),tip[1]+random(-2,3),tip[2]];
        if(!conifer && !bare) limb(twig[1],fork,.32,.1,2);
        if(sparse && visible && near) limb(tip,mix(tip,fork,.25),1.6,1.35);
      }
      crowns.push({c:conifer?mix(elbow,end,.74):end,rx,ry,rz:rx*.86,tilt:pine?.08:conifer?-cos(angle)*.48:random(-.29,.29)});
    }
  }
  // Each tilted ellipsoid supplies the gradient at its own front intersection.
  if(!bare) for(const g of crowns){
    const {c,rx,ry,rz,tilt}=g;
    // High, outlying shoots carry younger leaves. Each bough flushes
    // together, with a small variation in age among neighbouring boughs.
    g.flush=(c[1]-65)/46 + (Math.abs(c[0])+Math.abs(c[2])-25)/60
      + 1.3*(hash2(round(c[0]),round(c[1]),seed)-.5);
    function tuft(u,v,w,r,aspect=1){
      const X=c[0]+u*rx,Y=c[1]+v*ry,Z=c[2]+w*rz;
      const A=rx*r,B=ry*r*aspect,C=rz*r;
      // High tips on the outside see more sky than the sheltered base.
      // Store one flush per spray in thirty-seconds of the pigment range.
      const flush=round(32*(g.flush+.5*clamp(v,-1,1)+.25*w));
      for(let x=Math.ceil((X-A)*scale);x<=(X+A)*scale;x++){
        const a=(x/scale-X)/A, center=Y+tilt*(x/scale-c[0]);
        for(let y=Math.ceil((center-B)*scale);y<=(center+B)*scale;y++){
          const b=(y/scale-center)/B,d=1-a*a-b*b;
          if(d<=0) continue;
          const z=Z+C*sqrt(d);
          if(surface.get(key(x,y))?.z>=z*scale) continue;
          const local=unit((a/A-tilt*b/B)*C,b*C/B,sqrt(d));
          put(x,y,z*scale,local,g,flush);
        }
      }
    }
    // One branch envelope dominates. Keep sprays around its perimeter.
    const mass=(conifer?1.01:birch?1.06:profile.flat?1.12:1.21)*(far?1.08:near?1:1.04);
    tuft(0,0,0,mass);
    if (profile.hang) for(let i=-3;i<=3;i++){
      const length=Math.min(c[1]*.85,random(14,42));
      tuft(i*.27,-length/(2*ry),.15,.11+random(0,.06),length/(.25*ry));
    }
    for(let i=0;i<(far?5:near?26:15);i++){
      const a=i*2.4, d=random(.38,.95);
      // Sprays bud on the envelope. Increasing the parent radius must not bury them.
      const u=d*cos(a)*mass, v=d*sin(a)*mass, r=random(.13,.29);
      const w=mass*sqrt(1-d*d)-r*random(.34,1.24);
      tuft(u,v,w,r);
      // Short sprays, long hanging shoots on birches. Keep their silhouette
      // at middle distance and merge into the parent in the far layer.
      if(!far && d>.64) {
        if(birch && v<0) tuft(u,v-.38,w,.12,4.6);
        else tuft(u+r*.74*cos(a),v+r*.74*sin(a),w+.06,r*.61,conifer?1.4:.8);
      }
    }
  }
  // Coverage of subpixel twigs can leave a floating tip. Keep only the
  // eight-connected component that grows from the foot.
  const attached=new Set([key(0,0)]);
  for(const i of attached) {
    for(const d of [-1,1,stride,-stride,stride-1,stride+1,1-stride,-1-stride])
      if(surface.has(i+d)) attached.add(i+d);
  }
  for(const i of surface.keys()) if(!attached.has(i)) surface.delete(i);

  const pigment=fol[Math.floor(hash01(seed,352)*fol.length)];
  const leaf=profile.tint ? pigment.map((v,i)=>Math.min(255,v*profile.tint[i])) : pigment;
  const wood=o.bark || profile.bark || [104,75,60];
  // Fresh growth adds yellow to green leaves and gold to turning leaves.
  // Pale foliage carries less pigment. The autumn palette sets the same
  // progression from deep russet to gold without a separate season rule.
  const [red,green,blue]=leaf;
  const gold=clamp(.35+(red-green)/125,0,1), top=max(red,green,blue);
  // The turn is a share of the leaf's own brightness, so a dark leaf keeps its hue, and differs from tree to tree.
  const strength=Math.min(1,.22+(top-Math.min(red,green,blue))/110)*Math.min(1,top/190)*(.55+.6*hash01(seed,353));
  // A crimson leaf holds little yellow under its red: its young shoots are vermilion, not gold.
  const yellow=Math.min(1,(green/(.6*top))**2);
  const shift=[48-36*gold*yellow-20*(1-yellow),10+24*gold*yellow,-32+20*gold];
  const stain=(base,delta,t)=>base.map((v,i)=>clamp(round(v+t*delta[i]),0,255));
  const grain=[6,9,-5];
  const bark=[ramp(wood,1),stain(wood,grain,.65),stain(wood,grain,-1.45)];
  let flushSum=0;
  // Overlapping shallow leaf domes on the exposed surface. Evaluate the
  // upper envelope in tree coordinates so neighbours and chunk cuts agree.
  // Relief is small relative to a shoot. Its gradient perturbs the shoot
  // normal, preserving the large-scale horizon and transmitted light.
  const pitch=Math.min(6,scale*(birch?5.6:conifer?6.4:profile.hang?6:8.5));
  // The domes are scattered, never in rows: one to a cell of a square grid, each at its own place anywhere in its cell
  // (both ways), its own size and its own shape from upright to wide - a jittered point process, as leaf clumps fall.
  // (In staggered rows of wide domes the lit tops read as courses of brick.)
  const cs=pitch*(conifer?.8:.85), gain=Math.min(1,(pitch-1.5)/1.7);
  const groups=[[],[],[],[]];
  for(const p of surface.values()){
    if(gain>0 && p.group?.c){
      let best=0, dx=0, dy=0, rx=1, ry=1;
      const py=p.y/cs, px=p.x/cs, cj=Math.floor(py), ck=Math.floor(px);
      for(let j=cj-1;j<=cj+1;j++) for(let k=ck-1;k<=ck+1;k++){
        const ox=k+.5+.9*(hash2(k,j,seed)-.5), oy=j+.5+.9*(hash2(k,j,seed+52)-.5);
        const r=.6+.45*hash2(k,j,seed+97), asp=(conifer?.75:.8)+.5*hash2(k,j,seed+131);
        const a=(px-ox)/r, v=(py-oy)/(r*asp), z=1-a*a-v*v;
        if(z>best){best=z; dx=a; dy=v; rx=r*cs; ry=r*asp*cs;}
      }
      const f=.23*gain*pitch;
      p.z+=best*f;
      p.n=unit(p.n[0]+2*f*dx/rx,p.n[1]+2*f*dy/ry,p.n[2]);
    }
    // Longitudinal splits wander with the grain. Palm frond scars
    // run across the trunk. Both cut into the visible wood.
    if(!p.group && near && p.z>1.5){
      const palm=kind==="palm", phase=palm?p.y/max(3,round(7*scale)):
        (p.x+1.6*sin(.12*p.y+seed)+.5*sin(.34*p.y))/3.8;
      const f=phase-floor(phase);
      p.tone=f<.31 ? 2 : 1;
      if(f<.31){
        const [a,b,c]=p.n, tilt=(f<.155?1:-1)*.72;
        p.z-=.8;
        p.n=unit(a+(palm?0:tilt*c),b+(palm?tilt*c:0),c);
      }
    }
    const top=!surface.has(key(p.x,p.y+1));
    // Loose snow needs a shelf wide enough to stay on the branch.
    const shelf=o.snow && top && p.n[1]>0 && [-1,1].some(dx=>{
      const q=surface.get(key(p.x+dx,p.y));
      return q && q.n[1]>0 && !surface.has(key(p.x+dx,p.y+1));
    });
    const m=shelf ? 3 : !p.group ? 0 :
      o.blossom && hash2(p.x,p.y,seed)<.17 ? 2 : 1;
    p.m=m;
    if(m===1) flushSum+=p.tone;
    else if(m>1) p.tone=0;
    groups[m].push(p);
  }
  // Centre the pigment mix on the visible leaves of this crown.
  // Five pigments spaced 16 units apart put the mean halfway through bin 2.
  const centre=2*16+8-round(flushSum/(groups[1].length || 1));
  const leaves=[-.65,-.35,0,.5,1].map(t=>stain(leaf,shift,t*strength));
  const colours=[bark,leaves,[ramp(o.blossom || leaf,1)],[[220,233,241]]];
  // A visible sample keeps its branch even after the volume is flattened
  // for the worker. Later writers erase ownership just like model depth.
  const moving=L.liveOK && h>=15;
  const trunk={}, ids=new Map();
  function branchOf(p){
    const g=p.group || trunk;
    if(ids.has(g)) return ids.get(g);
    const [a,b]=g.c || (p.group?[p.x/scale,p.y/scale]:[0,85]);
    const reach=Math.min(1,(Math.abs(a)+b*.57)/86);
    const size=Math.min(1,(g.rx||9)/22);
    const bough={x:x+a*scale,y:gy-b*scale,h,root:gy,wood:!p.group,
      omega:3+reach*4+(1-size)*5, travel:h*(p.group?.018+.05*reach*(1.4-size):.014)};
    const id=(L.boughs ||= []).push(bough);
    ids.set(g,id);
    return id;
  }
  groups.forEach((ps,m)=>{
    if(!ps.length) return;
    L.material(["bark",kind==="palm"?"leaf":"foliage","leaf","snow"][m],()=>L.faced([0,0],()=>{
      for(const p of ps){
        const px=x+p.x, py=gy-p.y;
        const tone=m===1 ? clamp((p.tone+centre)>>4,0,4) : p.tone;
        L.hit(px,py,p.z,p.n[0],-p.n[1],colours[m][tone]);
        if(px<0 || px>=L.W || py<0 || py>=L.H) continue;
        if(moving && (p.group || p.y>.52*h))
          (L.branch ||= new Uint16Array(L.W*L.H))[py*L.W+px]=branchOf(p);
        if(far) continue;
        // Sky visibility from the horizon of the neighbouring shoots.
        // The diffuse dome is fixed in the world as the sun crosses it.
        let blocked=0;
        for(let a=-2;a<=2;a++){
          let slope=0;
          for(let d=2;d<=h*.5;d*=2){
            const q=surface.get(key(p.x+a*d,p.y+d));
            if(q) slope=max(slope,(q.z-p.z)/(d*sqrt(1+a*a)));
          }
          blocked+=slope/sqrt(1+slope*slope);
        }
        if(blocked) L.occlude(py*L.W+px,blocked/5);
      }
    }));
  });
  return true;
}

/* Land grown like a painted strip (the forge's hills.py extend, ported): kl is one receding layer of a country's
 * hills, painted whole by Gemini (its hidden parts painted in) - a ridge, a palette, each colour's material, the pixels.
 * The layer is made as wide as the world from its own painting: long runs of it moved across only (never sheared, never
 * stepped), each run's start where its ridge goes on from the run before and its paint meets best, the join the path of
 * least difference through their overlap (Efros & Freeman's image quilting, 2001: the seams run along hedgerows). All of it
 * by world x - the runs planned a block at a time from the block's own dice - so a piece of land is the same however the
 * world is cut into pieces. Below the strip the land goes on down, its last rows again, behind whatever is in front.
 *   o: { top: the row the strip's first row lies on, seed, tint(mat, rgb, i) -> rgb (the country's season on it) }
 * Every pixel its material, and its facing from the ridge's slope (up at the crest, toward us lower down). Returns the
 * ridge's row per column (.ext beyond the piece's edges), as fillRidge does. */
const QUILT_BLOCK = 1024, QUILT_OV = 6, QUILT_WHOLE = new Set(["plaster", "tile", "wood", "brick", "glass", "iron", "lamp"]);   // (built: kept whole, never seamed)
function quiltPlan(kl, seed) {
  if (!kl._px) { const s = typeof atob === "function" ? atob(kl.px) : Buffer.from(kl.px, "base64").toString("binary"); kl._px = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) kl._px[i] = s.charCodeAt(i);
    kl._plans = new Map(); kl._seams = new Map();
    // lone pixels joined once, in the strip itself (a painted strip snapped to the grid keeps the painter's specks: up to 60 a
    // thousand, over the lint's cap of 50): a colour no 4-neighbour shares takes their commonest
    const P0 = kl._px, w0 = kl.w, h0 = kl.h;
    for (let pass = 0; pass < 2; pass++) for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) { const i = y * w0 + x, v = P0[i]; if (!v) continue;
      const nb = []; if (x > 0) nb.push(P0[i - 1]); if (x < w0 - 1) nb.push(P0[i + 1]); if (y > 0) nb.push(P0[i - w0]); if (y < h0 - 1) nb.push(P0[i + w0]);
      const own = nb.filter((q) => q); if (!own.length || own.includes(v)) continue;
      const cnt = {}; let best = own[0]; for (const q of own) { cnt[q] = (cnt[q] || 0) + 1; if (cnt[q] > cnt[best]) best = q; } P0[i] = best; } }
  const Ws = kl.w, Hs = kl.h, P = kl._px, pal = kl.pal, OV = QUILT_OV;
  const colOf = (sx, y) => P[y * Ws + sx];
  // the things painted whole in the strip - a farm, a spire (anything built: QUILT_WHOLE) - never cut by a seam: their
  // columns, joined across gaps of 3 and 2 wider each way, kept out of every run's ends
  if (!kl._whole) { const hit = new Uint8Array(Ws), out = new Uint8Array(Ws);
    for (let i = 0; i < P.length; i++) if (P[i] && QUILT_WHOLE.has(kl.mat[P[i] - 1])) hit[i % Ws] = 1;
    let last = -99; for (let x = 0; x < Ws; x++) if (hit[x]) { const a0 = x - last <= 4 ? last : x; for (let q = Math.max(0, a0 - 2); q <= Math.min(Ws - 1, x + 2); q++) out[q] = 1; last = x; }
    kl._whole = out; }
  const W0 = kl._whole, cuts = (sx, len) => { for (const e of [sx, sx + len]) for (let j = -1; j <= OV; j++) if (W0[clamp(e + j, 0, Ws - 1)]) return true; return false; };
  const diff = (sa, sb) => { let d = 0; for (let y = 0; y < Hs; y++) { const a = colOf(sa, y), b = colOf(sb, y); if (!a !== !b) d += 4000; else if (a && b) { const p = pal[a - 1], q = pal[b - 1]; d += (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; } } return d; };
  const block = (B) => { const key = seed + ":" + B; let runs = kl._plans.get(key); if (runs) return runs;
    runs = []; let a = B * QUILT_BLOCK, k = 0; const end = (B + 1) * QUILT_BLOCK;
    while (a < end) { let len = 90 + Math.floor(hash01(B * 97 + k, seed + 1201) * 90); if (end - (a + len) < 90) len = end - a;
      const hi = Ws - len - OV - 2; let sx;
      if (!runs.length) for (let c = 0; c < 40; c++) { sx = 2 + Math.floor(hash01(B * 97 + k + c * 7919, seed + 1202) * Math.max(1, hi - 2)); if (!cuts(sx, len)) break; }   // (a block's first run by its own dice)
      else { const p = runs[runs.length - 1], pe = p.sx + (a - p.a); let best = 1e18;   // the rest: where the ridge goes on and the paint meets the last run's
        for (let c = 0; c < 60; c++) { const s0 = 2 + Math.floor(hash01(B * 9973 + k * 61 + c, seed + 1203) * Math.max(1, hi - 2));
          let d = 60 * Math.abs(kl.crest[s0] - kl.crest[pe]) + (cuts(s0, len) ? 1e12 : 0); for (let j = 0; j < OV; j += 2) d += diff(pe + j, s0 + j) / 3000;
          if (d < best) { best = d; sx = s0; } } }
      runs.push({ a, sx, len }); a += len; k++; }
    kl._plans.set(key, runs); return runs; };
  // the run at world column X, and the one before it (perhaps the last of the block before)
  const runAt = (X) => { const B = Math.floor(X / QUILT_BLOCK), rs = block(B); let i = rs.length - 1; while (i > 0 && rs[i].a > X) i--;
    const prev = i > 0 ? rs[i - 1] : block(B - 1)[block(B - 1).length - 1]; return [rs[i], prev]; };
  const seam = (p, r) => { let cut = kl._seams.get(seed + ":" + r.a); if (cut) return cut;
    const E = new Float64Array(Hs * OV), D = new Float64Array(Hs * OV), pa = p.sx + (r.a - p.a);
    for (let y = 0; y < Hs; y++) for (let j = 0; j < OV; j++) { const a = colOf(pa + j, y), b = colOf(r.sx + j, y);
      E[y * OV + j] = !a !== !b ? 4000 : a && b ? (pal[a - 1][0] - pal[b - 1][0]) ** 2 + (pal[a - 1][1] - pal[b - 1][1]) ** 2 + (pal[a - 1][2] - pal[b - 1][2]) ** 2 : 0; }
    for (let j = 0; j < OV; j++) D[j] = E[j];
    for (let y = 1; y < Hs; y++) for (let j = 0; j < OV; j++) { let m = D[(y - 1) * OV + j]; if (j > 0) m = Math.min(m, D[(y - 1) * OV + j - 1]); if (j < OV - 1) m = Math.min(m, D[(y - 1) * OV + j + 1]); D[y * OV + j] = E[y * OV + j] + m; }
    cut = new Uint8Array(Hs); let k = 0; for (let j = 1; j < OV; j++) if (D[(Hs - 1) * OV + j] < D[(Hs - 1) * OV + k]) k = j;
    for (let y = Hs - 1; y >= 0; y--) { cut[y] = k; if (y) { let b = k; for (const j of [k - 1, k + 1]) if (j >= 0 && j < OV && D[(y - 1) * OV + j] < D[(y - 1) * OV + b]) b = j; k = b; } }
    kl._seams.set(seed + ":" + r.a, cut); return cut; };
  // the strip's source column for world column X at strip row y (the seam decides near a join)
  const src = (X, y) => { const [r, p] = runAt(X), j = X - r.a; if (j < OV && p) { const cut = seam(p, r); if (j < cut[y]) return p.sx + (X - p.a); } return r.sx + j; };
  const crestAt = (X) => { for (let y = 0; y < Hs; y++) if (colOf(src(X, y), y)) return y; return Hs; };   // (the first painted row of the joined column)
  return { src, crestAt, colOf, Ws, Hs };
}
function quiltLand(L, ctx, kl, o = {}) {
  const Q = quiltPlan(kl, o.seed || 0), W = L.W, Hd = L.H, top = o.top || 0, pal = kl.pal, mats = kl.mat, Hs = Q.Hs;
  const drop = (x) => (ctx.open ? ctx.open(x) * (o.openDrop || 30) : 0);   // (where the land opens - a vista's valley - it falls away: regions.js openingsOf)
  const ridge = (x) => top + Q.crestAt(Math.floor(x) + ctx.x0) + drop(x);
  const tops = new Float64Array(W); if (!L.ridgeTop) L.ridgeTop = ridge;
  const byMat = {}; for (let x = 0; x < W; x++) {
    const X = x + ctx.x0, c0 = ridge(x), dy = Math.round(drop(x)); tops[x] = c0;
    // the hill's rise across, from its broad form (its every nick, column by column, would light the land in vertical stripes)
    const dc = (ridge(x + 20) + ridge(x + 12) - ridge(x - 12) - ridge(x - 20)) / 64;
    for (let y = Math.max(0, Math.ceil(c0)); y < Hd; y++) {
      let sy = y - top - dy; if (sy < 0) continue; if (sy >= Hs) sy = Hs - 8 + ((sy - Hs) % 8);   // (below the strip: its last rows again)
      const v = Q.colOf(Q.src(X, sy), sy); if (!v) continue;
      const k = y - c0, nx = clamp(dc * Math.exp(-k / 14), -0.4, 0.4), ny = -0.4 * Math.exp(-k / 4) - 0.08, m = mats[v - 1];   // (seen from the eye's height far land mostly faces us: only its crest turns up to the sky)
      (byMat[m] || (byMat[m] = [])).push(x, y, v, nx, ny); }
  }
  for (const m of Object.keys(byMat)) { const a = byMat[m];
    L.material(m === "crop" ? "grass" : m, () => { for (let i = 0; i < a.length; i += 5) { const v = a[i + 2], c = o.tint ? o.tint(m, pal[v - 1], v) : pal[v - 1];
      L.faced([a[i + 3], a[i + 4]], () => L.px(a[i], a[i + 1], c)); } }); }
  tops.ext = ridge;
  return tops;
}

/* ------------------------------------------------------------------ mushrooms */

const CAP_SHAPES = ["dome", "cone", "plate", "funnel", "bell", "parasol", "puffball"];
const CAP_HEIGHT = { dome: 0.55, cone: 0.9, plate: 0.32, funnel: 0.45, bell: 0.75, parasol: 0.38 };

function genMushroom(L, x, gy, seed, palette, o = {}) {
  const rng = new Rng(Math.abs(trunc(seed)));
  const size = o.size || 1.0;
  const n = o.cluster || rng.choice([1, 1, 1, 2, 3, 4]);
  const shape = o.shape || rng.choice(CAP_SHAPES);
  const baseCol = jitter(palette[rng.integers(palette.length)], rng, 0.1);
  for (let k = 0; k < n; k++) {
    const s = size * (k === 0 ? 1.0 : rng.uniform(0.35, 0.7));
    const mx = x + (k === 0 ? 0 : shape==="puffball"
      ? (k%2?1:-1)*rng.uniform(6,10)*Math.ceil(k/2)*size
      : rng.uniform(-14, 14) * size);
    oneMushroom(L, mx, gy, rng, shape, baseCol, s, !!o.glow, !!o.frost);
  }
  return shape;
}

function capWidth(shape, f) {
  switch (shape) {
    case "dome": return Math.sqrt(1-(1-1.27*f)**2);
    case "cone": return Math.min(1,1.15*f,1.94-f);
    case "funnel": return Math.sqrt(1-Math.max(0,1-4*f)**2*.64)*(f<.25?1:1-.7*(f-.25)/.75);
    case "plate": case "parasol": return Math.sqrt(1-(1-1.21*f)**2);
    default: return Math.sqrt(1-(1-1.2*f)**2)*(.79+.21*f*f); // bell
  }
}

function oneMushroom(L, x, gy, rng, shape, col, s, glow, frost) {
  const h = rng.uniform(8, 26) * s;
  const capw = rng.uniform(5, 13) * s * (shape === "plate" || shape === "parasol" ? 1.5 : 1);
  const stem = rng.choice([[232, 222, 206], [210, 196, 186], [196, 170, 150], [236, 230, 240]]);
  fungus(L,x,gy,Math.round(h),capw,shape,col,stem,rng.choice([[250,244,232],[255,220,140],[180,250,240]]),
    rng.integers(100000),glow,frost);
}

// A surface of revolution sampled by axial row. At each row the
// silhouette radius R and centre C give z²=R²-(x-C)². Differentiate
// the same profile for the normal, including the bend of the stalk.
function lathe(L,x,y,height,profile,paint) {
  let prev=profile(-1), row=profile(0);
  for(let j=0;j<height;j++) {
    const next=profile(j+1), [c,r]=row, dc=(next[0]-prev[0])/2, dr=(next[1]-prev[1])/2;
    for(let px=Math.ceil(x+c-r);px<=x+c+r;px++) {
      const dx=px-x-c, z=Math.sqrt(Math.max(0,r*r-dx*dx)), ny=-r*dr-dx*dc;
      const d=Math.hypot(r,ny)||1;
      paint(px,y+j,z,dx/d,ny/d,j,dx/r);
    }
    prev=row; row=next;
  }
}
function fungus(L,x,gy,h,w,shape,col,stem,mark,seed,glow,frost) {
  const random=k=>hash01(seed,470+k), lean=(random(1)-.5)*h*.51;
  if(shape==="puffball") return puffball(L,x,gy,w,col,seed,frost);
  const rows=Math.max(4,Math.round(w*CAP_HEIGHT[shape]));
  const tx=Math.round(x+lean), ty=Math.round(gy-h), radius=Math.max(.8,w*(.12+.09*random(2)));
  const ring=h>15 && random(4)<.44, spots=[];
  if(w>=5) for(let k=0;k<w*.48;k++)
    spots.push([(random(10+2*k)-.5)*1.8,random(11+2*k),.08+.09*random(90+k)]);

  L.material("fungus",()=>{
    if(h) lathe(L,x,ty,h+1,j=>{
      const t=j/h;
      return [lean*Math.cos(1.57*t),radius*(1+.48*t**5+(ring && Math.abs(t-.31)<.06?.7:0))];
    },(px,py,z,nx,ny)=>L.hit(px,py,z,nx,ny,stem));
    const profile=j=>{
      const f=clamp((j+.5)/rows,0,1);
      // Continue beyond the silhouette's widest parallel. A revolved
      // lip rolls back underneath, even on shallow parasols.
      const width=capWidth(shape,f)*(shape==="funnel"?1:1-.085*Math.max(0,(f-.81)/.19)**2);
      return [0,Math.max(.6,w*width)];
    };
    lathe(L,tx,ty-rows,rows,profile,(px,py,z,nx,ny,j,u)=>{
      const f=(j+.5)/rows;
      const patch=spots.some(([a,b,r])=>((px-tx)/w-a)**2+((f-b)*rows/w)**2<r*r);

      if(frost && ny<-.6) L.material("snow",()=>L.hit(px,py,z,nx,ny,[236,240,250]));
      else if (glow && patch) L.material("glowcap",()=>L.hit(px,py,z,nx,ny,mark,true)); else L.hit(px,py,z,nx,ny,patch?mark:col);
    });
    // The rolled edge hides the outer ends of the radial folds.
    // The skirt retreats toward the stipe, closing off the sky.
    const r=profile(rows-1)[1], depth=Math.max(1,Math.round(.16*r));
    for(let j=0;j<depth;j++){
      const t=(j+.5)/depth, span=r*(.95-.46*t*t);
      L.occluded(.66+.24*t,()=>{
        for(let i=Math.ceil(-span);i<=span;i++){
          const u=i/span, z=Math.sqrt(Math.max(0,span*span-i*i));
          const phase=Math.asin(u)*r*.8;   // (each fold some pixels wide: finer, they alias into stitches)
          const nx=.52*u+.2*Math.sin(phase);
          if(z*.78<radius && j>0) continue;
          L.hit(tx+i,ty+j,.78*z-.24*(1+Math.cos(phase)),nx,.74,stem);
        }
      });
    }
  });
}
// A slightly flattened sac. Drying contracts the skin in meridional
// folds. The deepest creases open at the pole as the sac matures.
function puffball(L,x,gy,w,col,seed,frost) {
  const age=hash01(seed,83), r=Math.max(2,w*.83), h=Math.round(1.8*r);
  const skin=(u,v)=>{
    const a=Math.atan2(u,v), rho=Math.hypot(u,v);
    const fold=Math.pow(.5+.5*Math.cos(7*a+seed+2*rho),4);
    const split=age>.57 && v<-.28 && fold>.68 && rho>.72;
    return Math.sqrt(Math.max(0,1-rho*rho))*(1-age*.19*fold*rho)*(split?.28:1);
  };
  const e=.36/r;
  L.material("fungus",()=>{
    for(let j=0;j<h;j++) for(let i=Math.ceil(-r);i<=r;i++){
      const u=i/r,v=(j+.5)*1.85/h-1;
      if(u*u+v*v>=1) continue;
      const nx=(skin(u-e,v)-skin(u+e,v))/(2*e);
      const ny=(skin(u,v-e)-skin(u,v+e))*1.85*r/(2*e*h);
      const d=Math.hypot(nx,ny,1), z=r*skin(u,v);
      const put=c=>L.hit(x+i,gy-h+j,z,nx/d,ny/d,c);
      if(frost && ny/d<-.68) L.material("snow",()=>put([236,240,250]));
      else put(col);
    }
  });
}
// A bracket grows from a straight attachment toward a semicircular
// margin. Project the upper face and its rounded lip separately.
function shelfFungus(L,x,y,w,seed,col=[197,135,84]) {
  const bands=[col,ramp(col,.73),ramp(col,1.13)], edge=[246,222,178];
  L.material("fungus",()=>{
    for(let k=2;k>=0;k--){
      const r=w*(1-.17*k), cx=Math.round(x+w*.25*Math.sin(seed+k*4));
      const cy=y-Math.round(k*(.8*w+2)+w*.55), pitch=.55, thick=Math.max(1,Math.round(.2*r));
      for(let i=Math.ceil(-r);i<=r;i++){
        const reach=Math.sqrt(r*r-i*i), end=Math.round(pitch*reach);
        for(let j=0;j<end;j++){
          const z=j/pitch, t=Math.hypot(i,z)/r;
          L.hit(cx+i,cy+j,z,0,-1/Math.hypot(1,pitch),bands[Math.floor(t*7)%3]);
        }
        for(let j=0;j<thick;j++) L.hit(cx+i,cy+end+j,reach,i/r,.3*j/thick,edge);   // (its rounded lip, fleshy)
        for(let j=0;j<thick;j++) if(reach>2+2*j) L.occluded(.6+.3*j/thick,()=>L.hit(cx+i,cy+end+thick+j,(.8-.3*j/thick)*reach,.55*i/r,.8,ramp(col,.9)));
      }
    }
  });
}

/* ------------------------------------------------------------------ relics */

const RELIC_BASES = ["pedestal", "stones", "stump", "column", "altar", "cairn"];
const RELIC_OBJS = ["orb", "crystal", "idol", "ring", "sword", "bell", "mask", "obelisk", "tablet", "egg"];
const MATERIALS = {
  marble: [214, 208, 196], basalt: [78, 76, 86], sandstone: [206, 170, 120], jade: [110, 170, 130],
  bronze: [176, 120, 64], bone: [230, 222, 196], obsidian: [44, 36, 58], gold: [230, 186, 70],
};
const GLOWS = [[120, 240, 230], [255, 210, 110], [230, 120, 255], [140, 255, 140], [255, 120, 120], [180, 200, 255]];

function genRelic(L, x, gy, seed, s = 1.0) {
  const rng = new Rng(Math.abs(trunc(seed)));
  const base = rng.choice(RELIC_BASES), obj = rng.choice(RELIC_OBJS);
  const names = Object.keys(MATERIALS);
  const mat = MATERIALS[rng.choice(names)]; let omat = MATERIALS[rng.choice(names)];
  if (omat === mat) omat = MATERIALS[names[(names.indexOf(rng.choice(names)) + 3) % names.length]];   // (the thing never the stuff of its stand: it would not part from it)
  const glow = GLOWS[rng.integers(GLOWS.length)], n = (v) => Math.max(1, Math.round(v * s));
  x = Math.round(x); gy = Math.round(gy);
  // A solid seen from the front, hw to each side of cx over rows y0..y1-1: round (a drum: its facing turns across it) or
  // square (a block: an edge column each side catches or loses the light). Lit by the real light, from either side.
  const ellipsoid=(cx,cy,w,h,c,emit=false)=>{
    for(let j=Math.ceil(-h);j<=h;j++) for(let i=-w;i<=w;i++){
      const u=i/w,v=j/h,q=1-u*u-v*v;
      if(q<0) continue;
      const z=Math.sqrt(q),d=Math.hypot(u,v*w/h,z);
      L.hit(cx+i,cy+j,w*z,u/d,v*w/h/d,c,emit);
    }
  };
  const groove=(dx,y0,y1,r,c,m)=>L.material(m,()=>{
    const z=Math.sqrt((r+.5)**2-dx*dx);
    const tilt=dx/z+.8;
    for(let y=y0;y<y1;y++) L.hit(x+dx,y,z-.8,tilt/Math.hypot(1,tilt),0,c);
  });
  // Inlays and crusts follow the surface they are set into.
  const inlay=(px,py,c,emit=false)=>{
    const i=Math.round(px)+Math.round(py)*L.W;
    const z=L.modelZ?.[i]?(L.modelZ[i]-128)/2:1;
    L.material(emit?"crystal":"stone",()=>L.hit(px,py,z+(emit?-.5:.5),
      L.nrec?.[2*i]||0,L.nrec?.[2*i+1]||0,c,emit));
  };
  const solid=(cx,y0,y1,hw,col,round=false)=>{
    const radius=hw+.5;
    for(let y=y0;y<y1;y++) for(let dx=-hw;dx<=hw;dx++){
      const edge=Math.abs(dx)===hw;
      L.hit(cx+dx,y,round?Math.sqrt(radius*radius-dx*dx):radius-(edge?.75:0),
        round?dx/radius:edge?.7*Math.sign(dx):0,0,col);
    }
  };
  const cap=(cx,y,hw,col)=>L.panel("stone",hw,()=>L.faced([0,-.8],()=>L.rect(cx-hw,y,cx+hw+1,y+1,col)));
  const under=(cx,y,hw,col)=>L.occluded(.5,()=>L.faced([0,.74],()=>L.rect(cx-hw,y,cx+hw+1,y+1,col)));
  let top = gy, tw = 4;                                  // the stand's top row, and its half width there
  if (base === "pedestal") {                             // stepped plinth, a shaft, a capital
    const tiers = rng.integers(1, 3);
    for (let t = 0; t < tiers; t++) { const hw = n(8 - t * 2), h = n(3); solid(x, top - h, top, hw, mat); cap(x, top - h, hw, mat); top -= h; }
    const sh = n(rng.integers(5, 10)); solid(x, top - sh, top, n(3), mat, true); top -= sh;
    under(x, top, n(3), mat); solid(x, top - 3, top, n(5), mat); cap(x, top - 3, n(5), mat); top -= 3; tw = n(5);
  } else if (base === "stones") {                        // a low slab among standing stones, the near ones lower
    for (const [ox, lo, hi, k] of [[-14, 9, 14, 0.8], [13, 8, 13, 0.8], [-9, 4, 7, 1], [9, 4, 7, 1]]) {
      const sx = x + Math.round(ox * s) + rng.integers(-1, 2), sh = n(rng.integers(lo, hi + 1)), c = mul(mat, k);
      solid(sx, gy - sh + 1, gy, 2, c); solid(sx, gy - sh, gy - sh + 1, 1, mul(c, 1.1));
    }
    solid(x, gy - 4, gy, n(6), mat); cap(x, gy - 4, n(6), mat); top = gy - 4; tw = n(6);
  } else if (base === "stump") {                         // a sawn stump: bark, the pale cut face, roots
    const hw = n(rng.integers(5, 8)), h = n(rng.integers(5, 9)), bark = [104, 76, 56];
    L.material("bark",()=>solid(x,gy-h,gy,hw,bark,true));
    for(let k=-hw+2;k<hw;k+=3) groove(k,gy-h+2,gy-1,hw,bark,"bark");
    solid(x - hw - 1, gy - 2, gy, 1, bark); solid(x + hw + 1, gy - 2, gy, 1, bark); inlay(x - hw - 3, gy - 1, bark); inlay(x + hw + 3, gy - 1, bark);
    L.faced([0, -0.8], () => { L.rect(x - hw, gy - h - 1, x + hw + 1, gy - h + 1, [196, 166, 124]); L.rect(x - hw + 2, gy - h, x + hw - 1, gy - h + 1, [172, 140, 100]); });
    top = gy - h - 1; tw = hw - 1;
  } else if (base === "column") {                        // a fluted drum on its footing, whole or broken off
    const h = n(rng.integers(10, 19)), hw = n(4), whole = rng.random() < 0.5;
    solid(x, gy - 2, gy, hw + 2, mat); cap(x, gy - 2, hw + 2, mat);
    solid(x, gy - h, gy - 2, hw, mat, true);
    for(let k=-hw+1;k<hw;k+=2) groove(k,gy-h+1,gy-2,hw,mat,"stone");
    top = gy - h;
    if (whole) { under(x, top, hw, mat); solid(x, top - 2, top, hw + 1, mat); cap(x, top - 2, hw + 1, mat); top -= 2; tw = hw + 1; }
    else { for (let dx = -hw; dx <= hw; dx++) { const j = Math.round(hash01(seed + dx, 2) * 2 + (dx < 0 ? 1 : 0));
        if (j) solid(x + dx, top - j, top, 0, mul(mat, dx < 0 ? 0.8 : 1)); } cap(x, top, hw - 1, mat); tw = hw - 1; }
  } else if (base === "altar") {                         // a table of stone: two piers and a slab over the dark between them
    const hw = n(rng.integers(9, 13)), h = n(rng.integers(5, 8));
    L.occluded(.78,()=>L.panel("stone",-3,()=>L.rect(x-hw+3,gy-h,x+hw-2,gy,mat)));
    solid(x - hw + 2, gy - h, gy, 2, mat); solid(x + hw - 2, gy - h, gy, 2, mat);
    solid(x, gy - h - 3, gy - h, hw + 1, mat); cap(x, gy - h - 3, hw + 1, mat); under(x, gy - h, hw - 3, mat);
    top = gy - h - 3; tw = hw + 1;
  } else {                                               // a cairn: round stones stacked, each smaller
    const k = rng.integers(3, 6); let rx = n(8);
    for (let j = 0; j < k; j++) {
      const ry = Math.max(2, n(2.4 - j * 0.15)), ox = rng.integers(-1, 2);
      ellipsoid(x+ox,top-ry,rx,ry,mul(mat,rng.uniform(.86,1.1)));
      top -= ry * 2 - 1; rx = Math.max(2, rx - rng.integers(1, 3));
    }
    top += 1; tw = rx;
  }
  if (base === "pedestal" || base === "altar" || base === "column") {   // runes cut in it, faintly lit: one row, on the stone
    const ry = base === "column" ? gy - 5 : base === "altar" ? top + 1 : gy - 2, hw = base === "column" ? n(3) : base === "altar" ? tw - 2 : n(6);
    for (let dx = -hw; dx <= hw; dx++) if (hash01(seed * 31 + dx, 5) > 0.5 && L.alphaAt(x + dx, ry) > 0.5) inlay(x + dx, ry, glow, 0.5);
  }
  if (rng.random() < 0.6) {                              // moss: on the stone itself, low down and on its ledges, in clusters
    const moss = [86, 134, 70], m2 = [66, 108, 58];
    for (let k = rng.integers(3, 7); k > 0; k--) {
      const mx = x + rng.integers(-tw - 4, tw + 5), my = gy - 1 - Math.floor(rng.random() ** 2 * (gy - top));
      for (const [ax, ay, c] of [[0, 0, moss], [1, 0, moss], [0, 1, m2], [-1, 1, m2]]) if (L.alphaAt(mx + ax, my + ay) > 0.5 && my + ay < gy) inlay(mx + ax, my + ay, c);
    }
  }
  let oy = top;                                          // the thing itself: it stands on the stand, or (an orb, a ring) hangs just over it
  if (obj === "orb") {
    const r = Math.min(n(rng.uniform(3, 4.5)), tw + 1);
    inlay(x - 2, oy - 1, mul(omat, 0.8)); inlay(x + 2, oy - 1, mul(omat, 1.1)); L.rect(x - 1, oy - 1, x + 2, oy, omat);   // its cup
    L.material("crystal",()=>ellipsoid(x,oy-r-3,r,r,glow,true));
    inlay(x + Math.round(r * 0.4), oy - r - 3 - Math.round(r * 0.45), [255, 255, 250], true);
  } else if (obj === "crystal") {
    const k = rng.integers(1, 4);
    for (const j of [1, 2, 0].slice(0, k)) {             // the tall one in the middle, the others leaning out from its foot
      const h = n(rng.integers(j ? 5 : 9, j ? 9 : 14)), ox = j === 0 ? 0 : j === 1 ? -3 : 3;
      mineral(L,x+ox,oy,h,Math.max(1,1.3*s),glow,seed+j,"quartz",Math.sign(ox)*.25,.8);
    }
  } else if (obj === "idol") {                           // a squat figure: legs, a belly, arms folded, a big head with lit eyes
    const h = n(rng.integers(5, 8));
    solid(x, oy - h, oy, 2, omat, true); L.rect(x - 3, oy - h + 2, x + 4, oy - h + 3, mul(omat, 0.8)); inlay(x, oy - 1, mul(omat, 0.55));
    solid(x, oy - h - 5, oy - h, 3, omat, true); cap(x, oy - h - 5, 2, omat);
    inlay(x - 1, oy - h - 3, glow, true); inlay(x + 2, oy - h - 3, glow, true); L.rect(x - 1, oy - h - 1, x + 2, oy - h, mul(omat, 0.55));
  } else if (obj === "ring") {                           // a hoop of stone stood on edge, gems set round it
    const r = n(rng.integers(5, 7));
    for(let dy=-r;dy<=r;dy++) for(let dx=-r;dx<=r;dx++){
      const d=Math.hypot(dx,dy), t=d-(r-.7);
      if(d && Math.abs(t)<=1) L.hit(x+dx,oy-r-1+dy,Math.sqrt(1-t*t),dx*t/d,dy*t/d,omat);
    }
    for (let j = 0; j < 4; j++) { const a = Math.PI / 4 + j * Math.PI / 2; inlay(x + Math.round(Math.cos(a) * (r - 0.7)), oy - r - 1 + Math.round(Math.sin(a) * (r - 0.7)), glow, true); }
    inlay(x, oy - 2 * r - 1, glow, true);
  } else if (obj === "sword") {                          // driven into it point first: pommel, grip, guard, the blade two tones wide
    const h = n(rng.integers(9, 14));
    L.rect(x, oy - h, x + 1, oy, [226, 230, 238]); L.rect(x + 1, oy - h, x + 2, oy, [150, 158, 176]);
    L.rect(x - 2, oy - h - 1, x + 4, oy - h, omat); inlay(x - 3, oy - h, omat); inlay(x + 4, oy - h, omat);
    L.rect(x, oy - h - 4, x + 2, oy - h - 1, [104, 76, 56]); L.rect(x, oy - h - 5, x + 2, oy - h - 4, glow, true);
  } else if (obj === "bell") {                           // a bell stood on its lip: crown loop, shoulder, the flare, a lit clapper under it
    const h = n(rng.integers(6, 9));
    for (let r = 0; r < h; r++) { const hw = r === 0 ? 1 : r < h - 2 ? 2 + Math.floor(r * 2 / h) : 4; solid(x, oy - h + r - 1, oy - h + r, hw, omat, true); }
    L.rect(x - 4, oy - 1, x + 5, oy, mul(omat, 0.7)); inlay(x, oy - h - 2, omat); inlay(x - 1, oy - h - 3, omat); inlay(x + 1, oy - h - 3, omat); inlay(x, oy - h - 4, omat);
    inlay(x, oy - 1, glow, true);
  } else if (obj === "mask") {                           // a face on a short post: brow, lit eyes, a mouth
    const hw = n(rng.integers(3, 5)), h = hw * 2 + 1;
    solid(x, oy - 2, oy, 0, mul(omat, 0.7)); oy -= 2;
    for (let r = 0; r < h; r++) { const q = r / (h - 1), w = Math.round(hw * (q < 0.5 ? 0.75 + q * 0.5 : 1 - (q - 0.5) * 1.1)); solid(x, oy - h + r, oy - h + r + 1, w, omat, true); }
    const ey = oy - h + Math.round(h * 0.38);
    L.rect(x - hw + 1, ey - 1, x + hw, ey, mul(omat, 0.7));
    inlay(x - Math.ceil(hw / 2), ey, glow, true); inlay(x + Math.ceil(hw / 2), ey, glow, true);
    L.rect(x - 1, oy - 3, x + 2, oy - 2, mul(omat, 0.45));
  } else if (obj === "obelisk") {                        // a needle: square shaft a touch wider at the foot, a point on top, a lit sign down its face
    const h = n(rng.integers(13, 20));
    for (let r = 0; r < h; r++) { const hw = r < 1 ? 0 : r < 3 ? 1 : r > h - 4 ? 3 : 2;
      for(let dx=-hw;dx<=hw;dx++){
        const a=Math.sign(dx), b=r<3?-1:0, d=Math.hypot(a,b,1);
        L.hit(x+dx,oy-h+r,hw+1-Math.abs(dx),a/d,b/d,omat);
      } }
    for (let k = 0; k < Math.floor((h - 8) / 3); k++) inlay(x, oy - h + 5 + k * 3, glow, true);
  } else if (obj === "tablet") {                         // a stele, round-shouldered, lines of lit writing
    const hw = n(rng.integers(4, 6)), h = hw * 2 + 2;
    solid(x, oy - h + 1, oy, hw, omat); solid(x, oy - h, oy - h + 1, hw - 1, mul(omat, 1.1));
    for (let k = 0; k < Math.floor((h - 3) / 2); k++) { const a = rng.integers(0, 2), b = rng.integers(0, 3);
      for(let dx=-hw+2+a;dx<hw-1-b;dx++) inlay(x+dx,oy-h+3+k*2,glow,.7); }
  } else {                                               // an egg in a nest of twigs
    const r = n(rng.integers(3, 5));
    ellipsoid(x,oy-Math.round(r*1.3)-1,r,r*1.35,omat);
    for (let k = 0; k < 3; k++) inlay(x + rng.integers(-r + 1, r), oy - 2 - rng.integers(1, r * 2), glow, 0.8);
    for (let dx = -r - 1; dx <= r + 1; dx++) { inlay(x + dx, oy - 1, (dx + r) % 2 ? [122, 92, 62] : [92, 68, 48]); if (Math.abs(dx) >= r) inlay(x + dx, oy - 2, [106, 80, 54]); }
  }
  return { base, obj, glow };
}

/* ------------------------------------------------------------------ fires */

const FIRE_PALETTES = {
  hearth: [[255, 246, 200], [255, 210, 90], [255, 150, 50], [226, 76, 34]],
  spirit: [[230, 250, 255], [150, 220, 255], [70, 140, 255], [40, 70, 200]],
  witch: [[230, 255, 210], [150, 255, 120], [60, 200, 90], [30, 120, 60]],
  amethyst: [[250, 230, 255], [220, 150, 255], [160, 80, 230], [90, 40, 160]],
  sunfire: [[255, 255, 240], [255, 240, 160], [255, 200, 80], [240, 140, 40]],
  ember: [[255, 200, 120], [240, 120, 50], [190, 60, 30], [110, 30, 20]],
};

function genFire(L, x, gy, seed, t = 0.0, s = 1.0, o = {}) {   // o.base: only the hearth (stones, wood, brazier); the flame is the heat automaton's (air.js Flame)
  const rng = new Rng(Math.abs(trunc(seed)));
  // mostly honest flame; a magic fire now and then (o.magic false: wood burning as wood burns - a traveler's own campfire,
  // whose green flame nothing in the world explained)
  const kind = rng.choice(Object.keys(FIRE_PALETTES), o.magic === false ? [0.55, 0, 0, 0, 0.18, 0.18] : [0.55, 0.03, 0.03, 0.03, 0.18, 0.18]);
  const pal = FIRE_PALETTES[kind];
  const layout = rng.choice(["teepee", "cross", "log", "ring", "brazier"]);
  x = Math.round(x); gy = Math.round(gy);
  // a stick or a log from (x0, y0) to (x1, y1), th thick: bark lit along its top, dark under, the sawn end pale
  const log = (x0, y0, x1, y1, th, col, endAt = 0) => { const m = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) || 1, steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
    for (let i = 0; i <= m; i++) { const px = Math.round(x0 + (x1 - x0) * i / m), py = Math.round(y0 + (y1 - y0) * i / m);
      for (let k = 0; k < th; k++) { const c = th === 1 ? col : k === 0 ? mul(col, 1.2) : k === th - 1 ? mul(col, 0.72) : col; if (steep) L.px(px + th - 1 - k, py, c); else L.px(px, py + k, c); }
      if ((endAt > 0 && i === m) || (endAt < 0 && i === 0)) for (let k = 0; k < th; k++) { if (steep) L.px(px + k, py, [206, 170, 124]); else L.px(px, py + k, [206, 170, 124]); } } };
  const ash = () => { L.rect(x - 5 * s, gy, x + 5 * s + 1, gy + 1, [62, 54, 54]); L.rect(x - 3 * s, gy - 1, x + 3 * s + 1, gy, [44, 36, 36]);   // the bed: char, ash, an ember or two
    L.px(x - 4 * s, gy, [150, 144, 140]); L.px(x + 3 * s, gy, [134, 128, 126]); L.px(x - 1, gy - 1, [255, 150, 60], 0.7); L.px(x + 2, gy, [240, 110, 50], 0.6); };
  const stones = () => { for (const ox of [-10, -6, -2, 3, 7]) {   // a ring of stones, the near arc of it: each its own stone, lit on top, dark at the foot
      const c = jitter([132, 128, 136], rng, 0.05), h = 2 + rng.integers(0, 2), up = Math.abs(ox + 1) > 6 ? 1 : 0, sx = x + Math.round(ox * s), w = ox === -2 ? 4 : 3;
      L.rect(sx, gy - h + 1 - up, sx + w, gy + 1 - up, c); L.rect(sx, gy - up, sx + w, gy + 1 - up, mul(c, 0.7));
      L.faced([0, -0.8], () => L.rect(sx + (rng.random() < 0.5 ? 1 : 0), gy - h - up, sx + w - 1, gy - h + 1 - up, mul(c, 1.16))); } };
  let base;
  if (layout === "brazier") {                            // an iron bowl on three legs
    const iron = [74, 68, 78], hw = Math.round(7 * s), ty = gy - Math.round(8 * s);
    L.line(x - hw + 2, ty + 3, x - hw, gy, mul(iron, 0.8)); L.line(x + hw - 2, ty + 3, x + hw, gy, mul(iron, 0.8)); L.rect(x, ty + 4, x + 1, gy + 1, mul(iron, 0.62));
    L.px(x - hw - 1, gy, mul(iron, 0.8)); L.px(x + hw + 1, gy, mul(iron, 0.8));
    for (let r = 0; r < 4; r++) { const w2 = hw - (r === 0 ? 0 : r === 1 ? 1 : r === 2 ? 2 : 4);
      for (let dx = -w2; dx <= w2; dx++) L.facet3Px(x + dx, ty + r, r === 0 ? mul(iron, 1.25) : iron, dx / (w2 + 0.5), 1.25, 1.0, 0.7, 0.45, -0.45); }
    L.rect(x - hw + 2, ty - 1, x + hw - 1, ty, [46, 38, 38]); L.px(x - 2, ty - 1, [255, 150, 60], 0.7); L.px(x + 3, ty - 1, [240, 110, 50], 0.6);   // the coals in it
    base = ty;
  } else {
    base = gy - 1;
    const wood = jitter([104, 70, 48], rng);
    ash();
    if (layout === "teepee") {                           // sticks leaned together, the far ones darker
      for (const [fx, k] of [[-3, 0.7], [4, 0.7], [-6, 1], [1, 0.9], [6, 1.05]]) log(x + Math.round(fx * s), gy, x + (fx < 0 ? 0 : 1), gy - Math.round(9 * s), fx === 1 ? 1 : 2, mul(wood, k), 0);
    } else if (layout === "cross") {                     // two logs laid across each other
      log(x - 9 * s, gy - 3 * s, x + 8 * s, gy - 1, 2, mul(wood, 0.8), -1); log(x - 8 * s, gy - 1, x + 9 * s, gy - 4 * s, 2, wood, 1);
    } else if (layout === "log") {                       // one big log, kindling leaned on it
      for (let r = 0; r < 4; r++) L.rect(x - 9 * s + (r === 0 || r === 3 ? 1 : 0), gy - 3 + r, x + 9 * s, gy - 2 + r, mul(wood, [1.22, 1.0, 0.9, 0.7][r]));
      for (let k = -6; k < 7; k += 4) L.px(x + k * s, gy - 2, mul(wood, 0.7));
      L.rect(x + 8 * s, gy - 3, x + 9 * s + 1, gy + 1, [206, 170, 124]); L.px(x + 9 * s, gy - 3, mul(wood, 0.8)); L.px(x + 9 * s, gy, mul(wood, 0.7)); L.px(x + 8 * s, gy - 1, [170, 132, 92]);
      log(x - 6 * s, gy, x - 1, gy - 8 * s, 1, mul(wood, 0.9)); log(x + 4 * s, gy, x + 1, gy - 7 * s, 1, mul(wood, 1.1));
    } else {                                             // a ring of stones, small wood in it
      log(x - 5 * s, gy - 1, x + 4 * s, gy - 4 * s, 1, wood); log(x - 4 * s, gy - 4 * s, x + 5 * s, gy - 1, 1, mul(wood, 0.8)); log(x - 1, gy - 1, x, gy - 6 * s, 1, mul(wood, 1.1));
    }
    if (layout === "ring" || (layout !== "log" && rng.random() < 0.5)) stones();
  }
  const w = trunc(rng.uniform(4, 8) * s), hmax = rng.uniform(10, 20) * s;
  if (o.base) return { kind, layout, col: C(pal[1]), pal, w, hmax, base };
  for (let dx = -w; dx <= w; dx++) {
    const f = 1 - (dx / (w + 0.5)) ** 2;
    const n = vnoise2(dx / 2.0 + seed, t * 3 + seed * 0.1, seed) + 0.4 * vnoise2(dx + 3.0, t * 7.0, seed + 1);
    const h = hmax * f * (0.5 + 0.5 * n);
    for (let r = 0; r < trunc(h); r++) {
      const q = r / Math.max(h, 1);
      const c = q < 0.35 && Math.abs(dx) < w * 0.5 ? pal[0] : q < 0.6 ? pal[1] : q < 0.85 ? pal[2] : pal[3];
      L.px(x + dx + Math.sin(t * 5 + r * 0.4) * q * 1.5, base - r, c, true);
    }
  }
  const sparks = rng.integers(2, 7);
  for (let k = 0; k < sparks; k++) L.px(x + rng.uniform(-w, w), base - hmax * rng.uniform(1.0, 1.8), pal[1], true);
  return { kind, layout, col: C(pal[1]) };
}

/* ------------------------------------------------------------------ clouds */

/* A puff's tone step (0 its shaded foot .. 3 the lit crown) at a pixel of its sphere (dx, dy: from its middle, in radii; alt: how high
 * in the cloud, 0 its base .. 1 its top) lit from side s (-1 the left .. 1 the right, 0 overhead) and
 * from before or behind (front: 1 the light at our backs .. -1 the cloud between us and it): how it faces the light, and how much
 * cloud stands over it - the heap lets less through the lower one looks, and its base lies in its own shadow. */
function cloudTone(dx, dy, alt, s, front = 0) {
  const lx = 0.55 * s, ly = -0.83, ln = Math.hypot(lx, ly), d2 = dx * dx + dy * dy, z = Math.sqrt(Math.max(0, 1 - d2));
  const face = (dx * lx + dy * ly) / ln * 0.86 + z * (0.12 + 0.30 * front);      // (a little of the light always comes from our side: the sky's)
  const v = 0.45 + 0.16 * Math.min(0, front) + 0.64 * face + 0.34 * (Math.min(1, alt * 1.15) - 0.5) - 0.3 * Math.max(0, 0.14 - alt) / 0.14;
  return v > 0.82 ? 3 : v > 0.58 ? 2 : v > 0.33 ? 1 : 0;
}
PX.cloudTone = cloudTone; PX.CLOUD_T = [0.05, 0.38, 0.72, 1.0];   // (few flat tones, each a shape of its own)
/* One cloud into L, shaded lit/mid/shade. Cumulus and towers are stacked puffs painted
 * back to front; stratus a ragged band; cirrus strokes; lenticular stacked lenses; mackerel
 * a patch of cloudlets in loose diagonal rows. */
function genCloud(L, x, y, seed, lit, shade, size = 1.0, kind, side = 1) {   // side: the sun's side, 1 right, -1 left
  const rng = new Rng(Math.abs(trunc(seed)));
  kind = kind || rng.choice(["cumulus", "tower", "stratus", "cirrus", "lenticular", "mackerel"], [0.42, 0.14, 0.13, 0.14, 0.05, 0.12]);
  const Wd = L.W, Hd = L.H;
  const mid = [(lit[0] + shade[0]) / 2, (lit[1] + shade[1]) / 2, (lit[2] + shade[2]) / 2];
  const cols = [C(lit), C(mid), C(shade)];
  const paintPx = (i, tone) => L.set(i, cols[tone][0], cols[tone][1], cols[tone][2]);
  // stepped shading for the puffy kinds: a cool body barely off the sky, up through the lit side to a warm highlight rim
  // (lit and shade are white and black when masking)
  const T4 = PX.CLOUD_T.map((t) => [shade[0] + (lit[0] - shade[0]) * t, shade[1] + (lit[1] - shade[1]) * t, shade[2] + (lit[2] - shade[2]) * t].map((v) => v / 255));
  const paint4 = (i, k) => L.set(i, T4[k][0], T4[k][1], T4[k][2]);
  // (congestus: the fair-weather afternoon's towering heap - a tower's body with no anvil; the anvil is the storm's. Drawn
  // with one, a clear summer sky held a mushroom cloud)
  const towerish = kind === "tower" || kind === "congestus";
  const form = kind.puffs;                              // (a cloud of a given shape: its puffs, [across, up, radius] in shares of its span - size, px)
  if (kind === "cumulus" || towerish || form) {
    // a cauliflower of round puffs painted from the top down: the heap is broadest at its foot, so the lower billows stand
    // nearer and each shows its lit crown against the shaded flank of the one above it. The base is flat and in shadow.
    const w = rng.uniform(30, 56) * size, base = form ? Hd : y, puffs = form ? form.map(([u, v, r]) => [x + u * size, y - v * size, r * size]) : [];
    const n = form ? 0 : !towerish ? rng.integers(14, 20) : rng.integers(32, 42);
    const height = !towerish ? rng.uniform(10, 18) * size : rng.uniform(34, 52) * size;
    for (let k = 0; k < n; k++) {
      let u, hfrac, r;
      if (towerish) {                                   // a heavy broad base, a column nearly as broad climbing from it
        // (it narrowed to under half its width and held few puffs up high, so under its anvil it read as a stem under a
        // cap)
        hfrac = rng.uniform(0, 1) ** 1.1;
        u = rng.uniform(-1, 1) * (1.0 - 0.62 * hfrac);
        r = rng.uniform(7, 11) * size * (1.15 - 0.25 * hfrac);
      } else {
        u = rng.uniform(-1, 1);
        hfrac = (1 - Math.abs(u) ** 1.6) * rng.uniform(0.35, 1.0);
        r = rng.uniform(5, 10) * size * (1.3 - 0.6 * Math.abs(u));
      }
      puffs.push([x + u * w / 2, base - r * 0.6 - hfrac * height, r]);
    }
    if (kind === "tower") {                             // the anvil, sheared downwind (to the left) by the winds aloft
      const ty = base - height - 4 * size;
      // (a broad flat cap over the whole head, spreading a little upwind and far downwind, thinning to its tip, and joined to
      // the tower under it: it was a string of small puffs off one shoulder - a spout, not an anvil)
      // (its reach downwind a little more than the tower's own width: much wider, over a column, it was a cap on a stem)
      for (let k = 0; k < 20; k++) { const f = k / 19; puffs.push([x + w * 0.42 - f * w * 1.2, ty + f * 1.5 + rng.uniform(-1.5, 1.5), rng.uniform(4.5, 6.5) * size * (1 - 0.45 * f)]); }
      for (let k = 0; k < 6; k++) puffs.push([x + rng.uniform(-0.3, 0.3) * w, ty + rng.uniform(3, 9) * size, rng.uniform(6.5, 9) * size]);
    }
    if (!form) for (let k = 0, m = Math.round(rng.uniform(5, 8)); k < m; k++) { const u = (k + rng.uniform(0.2, 0.8)) / m * 2 - 1; const r = rng.uniform(4.5, 7) * size * (1 - 0.62 * u * u); puffs.push([x + u * w * 0.72, base - r * rng.uniform(0.55, 0.8), r]); }   // (its foot, broader than anything over it, dwindling to small puffs at its ends)
    // each billow with smaller ones budding from it, and those again while they are large enough to see
    const bud = ([cx, cy, r], out, deep, on) => { out.push([cx, cy, r, on]); if (r < 4 || deep > 1) return out;
      const n = deep ? 2 : 3 + Math.min(3, Math.round(r / 8)); for (let k = 0; k < n; k++) { const a = rng.uniform(Math.PI * 0.04, Math.PI * 0.96), d = r * (k % 3 ? 0.82 : rng.uniform(0.3, 0.7)); bud([cx + Math.cos(a) * d, cy - Math.sin(a) * d * 0.95, r * rng.uniform(0.4, 0.62)], out, deep + 1, on); }
      return out; };
    const heads = puffs.splice(0).sort((p, q) => (p[1] + p[2] * 0.4) - (q[1] + q[2] * 0.4)); for (const p of heads) puffs.push(...bud(p, [], 0, p));
    if (L.rec) L.rec.cloud = { puffs: puffs.map((p) => [p[0], p[1], p[2]]), base, x, kind };   // (a kit record listening: the puffs, the cloud's own shape)
    let ytop = Infinity, low = form ? 0 : base;           // (low: its underside, in its own shadow)
    for (const p of puffs) { ytop = Math.min(ytop, p[1] - p[2]); if (form) low = Math.max(low, p[1] + p[2]); }
    for (const [cx, cy, r, on = [cx, cy, r]] of puffs) {   // (on: the billow it buds from, whose roundness it shares: a swelling of it, not a ball stuck on; and the whole heap is round, with a side of its own to the light)
      const xa = Math.max(0, Math.floor(cx - r - 1)), xb = Math.min(Wd - 1, Math.ceil(cx + r + 1));
      const ya = Math.max(0, Math.floor(cy - r - 1)), yb = Math.min(Hd - 1, Math.ceil(cy + r + 1));
      for (let yy = ya; yy <= yb; yy++) {
        if (yy > base) continue;
        for (let xx = xa; xx <= xb; xx++) {
          const dx = (xx - cx) / r, dy = (yy - cy) / r, d2 = dx * dx + dy * dy;
          if (d2 >= 1 + (vnoise2(xx / 4.0, yy / 4.0, seed) - 0.5) * 0.14) continue;
          if (!form && base - yy < 3.5 * size * (vnoise2(xx / (9 * size), 3.7, seed + 5) - 0.35)) continue;   // (a flat base, never ruled)
          let nx = 0.30 * (xx - on[0]) / on[2] + 0.50 * dx + 0.42 * clamp((xx - x) / (w * 0.6), -1, 1), ny = 0.30 * (yy - on[1]) / on[2] + 0.58 * dy; const nl = Math.hypot(nx, ny); if (nl > 1) { nx /= nl; ny /= nl; }
          const alt = clamp((low - yy) / Math.max(1, low - ytop), 0, 1);
          if (L.cloudGeo) { const G = L.cloudGeo, j = yy * Wd + xx; G.dx[j] = nx; G.dy[j] = ny; G.alt[j] = alt; G.on[j] = 1; }   // (its puff's shape here: lit by the light's true side when drawn - cloudTone)
          paint4(yy * Wd + xx, cloudTone(nx, ny, alt, side));
        }
      }
    }
  } else if (kind === "stratus") {
    // a long low bank: a lumpy lit crown of small puffs over a flat shaded base (Slynyrd's stamped
    // circles, flattened), rather than three ruled stripes
    const w = rng.uniform(40, 85) * size, th = rng.uniform(4, 8) * size;   // (shorter: a long bank read as a ruled bar)
    for (let xx = Math.max(0, trunc(x - w / 2)); xx < Math.min(Wd, x + w / 2); xx++) {
      const u = (xx - x) / (w / 2), env = Math.max(0, 1 - u * u) ** 0.75;   // (its ends taper)
      const crown = th * env * (0.55 + 0.45 * vnoise2(xx / 6.0, 0.5, seed)) + 1.5 * vnoise2(xx / 2.5, 1.5, seed + 1);
      // its underside sags and lifts in lumps and frays a pixel here and there: a smooth curve under a long bank read as
      // a ruled grey bar (the)
      const bot = y + th * env * (0.2 + 0.45 * vnoise2(xx / 7.0, 2.5, seed + 2)) + (vnoise2(xx / 2.0, 3.5, seed + 3) > 0.72 ? 1 : 0);
      for (let yy = Math.max(0, Math.round(y - crown)); yy <= Math.min(Hd - 1, Math.round(bot)); yy++) {
        // (modelled in four tones as the cumulus are - lit crown, light body, shaded belly, its base - not one flat tone: the)
        const depth = yy - (y - crown), span = Math.max(1, bot - (y - crown)), f = depth / span;
        paint4(yy * Wd + xx, depth < 1.5 ? 3 : f < 0.45 ? 2 : yy >= Math.round(bot) - 0.5 ? 0 : 1);
      }
    }
  } else if (kind === "cirrus") {
    // a veil, not strokes: one feathered band bending along the wind, its thickness swelling and thinning, combed into
    // fibres along its length (a noise stretched along the band), lit where thickest and fading through a broken mid tone
    // into the blue at its edges (combs of parallel ruler-straight streaks read as cartoon speed lines)
    // (two to four veils, overlapping, each its own length, lean and bend - one read as a lens)
    const nv = rng.integers(2, 5);
    for (let q = 0; q < nv; q++) {
    const len = rng.uniform(40, 110) * size * (q ? 0.75 : 1), th0 = rng.uniform(3.5, 8) * size * (q ? 0.7 : 1), bend = rng.uniform(-0.014, 0.014), tilt = rng.uniform(-0.16, 0.1), ph = rng.uniform(0, 6.3);
    const ox = x + (q ? rng.uniform(-30, 30) * size : 0), oy = y + (q ? rng.uniform(-9, 9) * size : 0), sd = seed + q * 17;
    for (let xx = Math.max(0, trunc(ox - len / 2)); xx < Math.min(Wd, ox + len / 2); xx++) {
      const u = xx - ox, t = u / (len / 2), prof = Math.max(0, 1 - t * t) ** 0.7 * (0.6 + 0.4 * fbm1(xx / 17, seed + 3, 2));
      const hk = (q % 2 ? -1 : 1) * Math.max(0, t - 0.55) ** 2 * 18 * size;   // (one end curls up into a hook, as mares' tails do)
      const cy = oy + tilt * u + bend * u * u + Math.sin(u / 23 + ph) * 2 * size - hk, th = th0 * prof * 1.25; if (th < 0.6) continue;
      for (let yy = Math.max(0, trunc(cy - th - 1)); yy <= Math.min(Hd - 1, cy + th + 1); yy++) {
        const v = (yy - cy) / th, env = 1 - v * v; if (env <= 0) continue;
        // (the fibres run along the band but are a few pixels thick, not one a row: rows of single-pixel fibres read as combs)
        const fib = vnoise2(xx / 14, yy * 0.32, sd + 5) * 0.7 + vnoise2(xx / 6, yy * 0.55, sd + 6) * 0.3, d = env * prof * (0.45 + 0.9 * fib);
        if (d > 0.66) paintPx(yy * Wd + xx, 0); else if (d > 0.42 || (d > 0.3 && bayer(xx, yy) < (d - 0.3) / 0.12)) paintPx(yy * Wd + xx, 1);
      }
    }
    }
  } else if (kind === "lenticular") {
    // stacked lenses with roughened, tapered rims: lit tops, a shaded underside, a gap of sky between
    const n = rng.integers(1, 3);
    for (let k = 0; k < n; k++) {
      const rx = rng.uniform(26, 44) * size * (1 - k * 0.25), ry = rng.uniform(3.5, 5.5) * size, cy = y - k * (ry * 1.7), cx = x + rng.uniform(-4, 4);
      for (let yy = Math.max(0, trunc(cy - ry - 2)); yy < Math.min(Hd, cy + ry + 2); yy++) for (let xx = Math.max(0, trunc(cx - rx - 2)); xx < Math.min(Wd, cx + rx + 2); xx++) {
        const u = (xx - cx) / rx, v = (yy - cy) / (ry * (1 - 0.5 * u * u));
        if (u * u + v * v >= 1 + (vnoise2(xx / 3.0, yy / 2.0, seed + k) - 0.5) * 0.5) continue;
        paintPx(yy * Wd + xx, v < -0.3 ? 0 : v < 0.45 ? 1 : 2);
      }
    }
  } else {                                              // mackerel sky
    // rows of small rounded cloudlets, each a little puff lit along its top, shrinking toward the
    // edges of the patch (whole shapes, no torn fragments)
    // (one rippled sheet: the cloudlets close enough to touch, a thin veil of the same cloud under them that the rows ride
    // on, thinning out at the patch's edge - cloudlets standing apart read as confetti)
    const pw = Math.min(90.0, rng.uniform(55, 95) * size), ph = Math.min(22.0, rng.uniform(12, 22) * size);
    const ang = rng.uniform(-0.2, 0.2), ca = Math.cos(ang), sa = Math.sin(ang), row = rng.uniform(4, 5.5);
    for (let yy = Math.max(0, trunc(y - ph - 4)); yy <= Math.min(Hd - 1, y + ph + 4); yy++) for (let xx = Math.max(0, trunc(x - pw - 4)); xx <= Math.min(Wd - 1, x + pw + 4); xx++) {
      const u = (xx - x) * ca + (yy - y) * sa, v = -(xx - x) * sa + (yy - y) * ca, env = 1 - (u / pw) ** 2 - (v / ph) ** 2 + (vnoise2(xx / 9, yy / 4, seed + 9) - 0.5) * 0.5;
      if (env > 0.55 || (env > 0.42 && bayer(xx, yy) < (env - 0.42) / 0.13)) paint4(yy * Wd + xx, 0); }   // (the veil only at the patch's heart: spread under it all it read as a flat slab)
    for (let v = -ph; v <= ph; v += row) {
      const off = rng.uniform(0, 4);
      for (let u = -pw + off; u <= pw; u += rng.uniform(3.5, 6.5)) {
        const env = 1 - (u / pw) ** 2 - (v / ph) ** 2;
        if (env <= 0.12 || rng.random() < 0.06) continue;
        const rx = (1.8 + 3.2 * env) * rng.uniform(0.75, 1.25), ry = Math.max(1.5, rx * rng.uniform(0.5, 0.75));
        const cx = x + u * ca - v * sa + rng.uniform(-1.5, 1.5), cy = y + u * sa + v * ca + rng.uniform(-1.5, 1.5);
        for (let yy = Math.max(0, Math.floor(cy - ry - 1)); yy <= Math.min(Hd - 1, cy + ry + 1); yy++)
          for (let xx = Math.max(0, Math.floor(cx - rx - 1)); xx <= Math.min(Wd - 1, cx + rx + 1); xx++) {
            const dx = (xx - cx) / rx, dy = (yy - cy) / ry;
            if (dx * dx + dy * dy >= 1) continue;
            paint4(yy * Wd + xx, dy < -0.35 ? 3 : dy < 0.25 ? 2 : 1);
          }
      }
    }
  }
  return kind;
}


/* Polygon and thick-line rasterising (gen.py drew with PIL): inside a polygon, distance to a segment. */
function inPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/* Leaves, whatever draws them, are marked as such on the layer (Layer.leaf), so their shadows can be
 * lighter and dappled than the shadows of trunks, walls and stones (engine.chunkSil). */
const asLeaves = (fn) => function (L, ...a) { const m = L.leafMode; L.leafMode = true; try { return fn(L, ...a); } finally { L.leafMode = m; } };
blob = asLeaves(blob); leafBundle = asLeaves(leafBundle);

/* A lighthouse seen from the side: a small steady glow that flares as the turning beam sweeps toward the viewer,
 * once a period (seconds). phase: something per lighthouse so they do not flash together; a: the beam's own
 * angle when the caller draws the beam (facing the viewer at a quarter turn). */
const beamFlash = (t, period, phase = 0, a = null) => {
  const c = a == null ? Math.cos((t / period + phase * 0.0137) * Math.PI * 2) : Math.sin(a);
  return 0.35 + 0.9 * Math.max(0, c) ** 12;
};

/* Luminosity (what glows is not lit): a pixel drawn glowing gives its material's own light (Layer.set: materials.js
 * glow, as PX.materialByte packs it) - 255 all its own light (a flame), less for a dim glow (an ember's crust, a glowcap),
 * 254 a lamp (lamp glass, a lantern: lit after dusk, plain glass or iron lit by the scene by day - lighting.js). */
/* Facings of common shapes, for Layer.faced (record the true shape as it is drawn). [nx, ny], ny < 0 up.
 * A mound or a lying stone, centre cx, foot row gy, about r across: its sides turn away, its top faces up.
 * An upright cylinder (a post, a stem, a stalk), axis cx, half-width hw: round to each side, facing us in the middle.
 * A cap or lid on something, centre cx, top row y0, half-width hw: its top faces up, its rim us and to each side. */
/* The gloss of some materials, by name, for the lighting's own sums (0 matte .. 127; lighting.js gives the shine): each
 * its material's (materials.js, the one table - read when first asked, as materials.js loads after this). Stone is matte
 * until the rain wets it (1: the lighting reads it as wet * GLOSS.wet); worn and polished metal shines, rust a little;
 * glass and ice most; the wet edge of water between. A pixel's gloss is its material's (Layer.set): never what names it. */
const GLOSS_OF = { stone: "stone", brick: "brick", wet: "wet", metal: "metal", rust: "rust", glass: "glass", ice: "ice", water: "water", film: "wet sand", wetEdge: "wet edge", lacquer: "lacquer" };
const GLOSS = {};
for (const [k, n] of Object.entries(GLOSS_OF)) Object.defineProperty(GLOSS, k, { enumerable: true, configurable: true,
  get() { const v = Math.round(PX.material(n).gloss * 127); Object.defineProperty(GLOSS, k, { value: v, enumerable: true }); return v; } });
// a material's gloss byte by its id, and the leaves' id (0 where materials.js is not loaded)
var LEAF_ID = 0, MATV = -1, GLOSS_IDS = null, GLOW_IDS = null, VARY_IDS = null;
/* each material's gloss byte (0..127), own light (a level 1..255, 254 a lamp) and glowVary, by id: remade when a material changes */
function matCache() { if (!PX.material || MATV === PX.materialsVersion()) return; MATV = PX.materialsVersion();
  GLOSS_IDS = new Uint8Array(256); GLOW_IDS = new Uint8Array(256); VARY_IDS = new Float32Array(256);
  for (const m of PX.materials()) { if (!m || !m.id) continue; const b = PX.materialByte(m.id);
    GLOSS_IDS[m.id] = Math.min(127, Math.round((m.gloss || 0) * 127)); VARY_IDS[m.id] = m.glowVary || 0;
    GLOW_IDS[m.id] = b >= 254 ? b : b >= 128 ? Math.max(1, Math.min(253, Math.round((b - 128) / 125 * 255))) : 0; } }
function GLOSS_OF_ID(id) { matCache(); return GLOSS_IDS ? GLOSS_IDS[id] : 0; }
function GLOW_OF_ID(id) { matCache(); return GLOW_IDS ? GLOW_IDS[id] : 0; }
/* A pixel's own light, drawn glowing: its material's, each pixel down to 1 - glowVary of it (foxfire's patches), by its place */
function glowAt(id, i) { const b = GLOW_OF_ID(id); if (b === 254 || !b) return b;
  const v = VARY_IDS[id]; return v ? Math.max(1, Math.min(253, Math.round(b * (1 - v * hash01(i, 977))))) : b; }
PX.bareGlows = 0; PX.bareSites = null;   // (glows drawn with no glowing material: how many, and - when a tool sets bareSites to {} - where)
function MAT_LEAF() { if (!LEAF_ID && PX.matId) LEAF_ID = PX.matId("leaf"); return LEAF_ID; }
/* What rain does to a material that is matte while dry (its gloss byte 1 or 2): how much darker wet (the water filling
 * its pores and surface takes light the dry grains scattered back), and how glossy wet, as a share of a full film of water
 * (GLOSS.wet). Smooth stone, slate, tile, flags and boards hold a film and shine; brick is porous and rough - it soaks the
 * rain up, goes much darker, and keeps only a faint sheen. */
/* Wet materials, from what they are (not hand-set numbers): a surface darkens when water fills its pores - the
 * light that went in is caught inside by the water's surface (Lekner and Dorf, 1988: the share kept is about 1 - 1/n^2,
 * n the water's index, 1.333) - so by how porous it is; and it shines by the film of water left on top once the pores are
 * full, as smooth as the surface under it. Material 1: stone (dense, smooth: a dark film, a mirror when wet); material
 * 2: brick and boards (porous, rough: much darker, a dull sheen). dark: how much of its colour the wet takes at full
 * wetness; gloss: its film's share of the wet gloss (GLOSS.wet). */
const WATER_N = 1.333, WET_MATS = { 1: { porosity: 0.06, rough: 0 }, 2: { porosity: 0.3, rough: 0.7 } };
const WET = Object.fromEntries(Object.entries(WET_MATS).map(([k, m]) => [k, { dark: +((1 - 1 / (WATER_N * WATER_N)) * (1 - Math.exp(-m.porosity / 0.08))).toFixed(3),
  gloss: +((1 - m.rough) * (1 - m.porosity)).toFixed(3), porosity: m.porosity, rough: m.rough }]));
const moundAt = (cx, gy, r) => (x, y) => { const u = clamp((x + 0.5 - cx) / Math.max(1, r), -1, 1), v = clamp((gy - y) / Math.max(1, r), 0, 1); return [u * 0.8, -0.3 - 0.5 * v]; };
const cylAt = (cx, hw) => (x) => [clamp((x + 0.5 - cx) / Math.max(0.5, hw), -1, 1) * 0.9, 0];
const capAt = (cx, y0, hw) => (x, y) => [clamp((x + 0.5 - cx) / Math.max(0.5, hw), -1, 1) * 0.7, y <= y0 ? -0.8 : -0.25];
/* The kit's calls recorded: with a KitRecord on a layer (L.rec), every call of the drawing kit below is listed - its name,
 * its arguments, the call it was made inside - and every pixel notes the innermost call that drew it (L.recId, 1-based; 0
 * drawn outside the kit). The calls are the authorship: what the editor can show and select by ("this leaf bundle, inside
 * this tree"), and what a pixel was made as. Without a record nothing is done (one test a call). */
class KitRecord {
  constructor() { this.calls = []; this.stack = []; this.tag = null; }
  open(name, args, L) { const id = this.calls.length; this.calls.push({ id, name, args, on: L, parent: this.stack.length ? this.stack[this.stack.length - 1] : -1, tag: this.tag }); this.stack.push(id); return id; }
  close() { this.stack.pop(); }
  mark(L, i) { (L.recId || (L.recId = new Int32Array(L.W * L.H)))[i] = this.stack.length ? this.stack[this.stack.length - 1] + 1 : 0; }
}
const kitRec = (name, f) => function (L, ...a) {
  const R = L && L.rec; if (!R) return f.call(this, L, ...a);
  R.open(name, a, L); try { return f.call(this, L, ...a); } finally { R.close(); } };
specimen = kitRec("specimen", specimen);
boulder = kitRec("boulder", boulder);
blob = kitRec("blob", blob); leafBundle = kitRec("leafBundle", leafBundle); limb = kitRec("limb", limb); stampLine = kitRec("stampLine", stampLine);
fillRidge = kitRec("fillRidge", fillRidge); rollingHills = kitRec("rollingHills", rollingHills); leafyTree = kitRec("leafyTree", leafyTree);
farTree = kitRec("farTree", farTree); mushroom = kitRec("mushroom", mushroom); crystal = kitRec("crystal", crystal); willow = kitRec("willow", willow); 
vein = kitRec("vein", vein); mineral = kitRec("mineral", mineral); canopy = kitRec("canopy", canopy); genTree = kitRec("genTree", genTree); growTree = kitRec("growTree", growTree); quiltLand = kitRec("quiltLand", quiltLand); genMushroom = kitRec("genMushroom", genMushroom); oneMushroom = kitRec("oneMushroom", oneMushroom);
const buildRelic=genRelic;
genRelic=kitRec("genRelic",(L,...args)=>L.panel("stone",1,()=>buildRelic(L,...args))); genFire = kitRec("genFire", genFire); genCloud = kitRec("genCloud", genCloud); shadeForms = kitRec("shadeForms", shadeForms);
PX.KitRecord = KitRecord;
// what each of the kit's shapes is made of, the least said about its pixels (Layer.madeOf: its leaves, its gloss and any
// material the caller names say more): a tree's wood is bark, a mushroom's flesh fungus, a crystal crystal, a cloud cloud,
// a relic and a floating island stone (every pixel a material)
const madeOfK = (name, f) => function (L, ...a) { return L && L.madeOf ? L.madeOf(name, () => f.call(this, L, ...a)) : f.call(this, L, ...a); };
genTree = madeOfK("bark", genTree); leafyTree = madeOfK("bark", leafyTree); willow = madeOfK("bark", willow); farTree = madeOfK("bark", farTree);   // (not limb: it draws ferns and reeds too - its caller says)
genMushroom = madeOfK("fungus", genMushroom); oneMushroom = madeOfK("fungus", oneMushroom); mushroom = madeOfK("fungus", mushroom);
crystal = madeOfK("crystal", crystal); genCloud = madeOfK("cloud", genCloud); genRelic = madeOfK("stone", genRelic); 

/* The engine's own pass on a piece's toned base (px.js setup posts; lighting.js ruleBase): flat shapes given form. */
PX.formPost = (L, post, side) => shadeForms(L, post.seed, post.form, post.near, side);
Object.assign(PX, { specimen, lathe, fungus, shelfFungus, recordGenerator: kitRec, treeBare, treeBloom, detailAt, barkDetail, GLOSS, glossOf: GLOSS_OF_ID, WET, WET_MATS, untint, moundAt, cylAt, capAt, segFacing, ramp, ramp01, beamFlash, limb, rgb2hsv, hsv2rgb,
  posmod, clamp, hash01, hash2, zoneAt, shadeForms, leafBundle, vnoise1, fbm1, vnoise2, fbm2, bayer, smooth1d, lerp, C, mul,
  Rng, strHash, Layer, Ctx, scatter, ridgeTops, fillRidge, leafyTree, farTree, mushroom, crystal, mineral, vein, mineralHabits, willow,
  boulder, jitter, stampLine, blob, canopy, treeHabits:Object.keys(habits), genTree, growTree, quiltLand, quiltPlan, genMushroom, genRelic, genFire, genCloud,
  inPoly, segDist,
});
})(typeof self !== "undefined" ? self : this);
