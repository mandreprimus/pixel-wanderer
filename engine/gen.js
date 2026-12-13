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
/* How much light the drawing itself bakes in. The light now comes from lighting.js (the sun or moon on each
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
    if (this.rec) this.rec.mark(this, i);                 // (a kit record listening: which call drew this pixel - PX.KitRecord)
    this.rgb[j] = r; this.rgb[j + 1] = g; this.rgb[j + 2] = b;
    if (alpha > this.a[i]) this.a[i] = alpha;
    if (this.cyc && this.cyc[i] === 4) this.cyc[i] = 0;   // painted over: no longer open water
    // material: what is painted while gloss is set (0 matte .. 254) shines under the light (lighting.js)
    if (this.gloss) (this.mat || (this.mat = new Uint8Array(this.W * this.H)))[i] = this.gloss; else if (this.mat) this.mat[i] = 0;
    // shut in from the sky (an eave's strip, an arch's underside, a cap's gills): how much of the sky's light it does not
    // see, 0..255 - its sky visibility, V_sky (lighting.js: the sky's term only, so it holds under overcast and at night)
    if (this.occK) (this.occ || (this.occ = new Uint8Array(this.W * this.H)))[i] = this.occK; else if (this.occ) this.occ[i] = 0;
    // what it is made of (materials.js: its id, 0 matte): the material drawn with (Layer.material), else the one its gloss
    // or its leaves stand for - every pixel a material (TODO P3)
    // (and what the whole shape is made of, Layer.madeOf, where nothing nearer says: a trunk's bark under its leaves, a
    // house's plaster under its glass)
    const mid = this.matId ?? (this.leafMode ? MAT_LEAF() : (this.gloss && MAT_OF_GLOSS(this.gloss)) || this.matDef || 0);   // (a gloss no material stands for: what the shape is made of)
    if (mid) (this.mid || (this.mid = new Uint8Array(this.W * this.H)))[i] = mid; else if (this.mid) this.mid[i] = 0;
    if (this.leafMode) (this.leaf || (this.leaf = new Uint8Array(this.W * this.H)))[i] = 1;   // foliage: light comes through its shadow
    else if (this.leaf) this.leaf[i] = 0;
    // the land's own fill (fillRidge), known as what it is rather than guessed from its colour (regions.js paintLand): a
    // shaped thing drawn over it (a facing, a facet, a limb - in either light) is no longer land; plain surface paint
    // (fields, strata) lies on it and stays land
    if (this.landMode) (this.land || (this.land = new Uint8Array(this.W * this.H)))[i] = 1;
    else if (this.land && (this.cn || this.shaping)) this.land[i] = 0;
    if (this.stroke) this.stroke[i] = 0;                 // painted over after the land's brush strokes were recorded: not stroked (paintLand)
    if (emit !== undefined) this.emit[i] = PX.glowLevel(emit);   // how much of its own light it gives: 255 all (a flame), less for a dim glow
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
    const ru = this.cr || (this.cn && PX.NEUTRAL ? 9 : 0);
    if ((ru >= 12 && ru <= 14) || ru === 16) (this.rq || (this.rq = new Float32Array(this.W * this.H)))[i] = this.cq;   // a blob's texture term, or a facet's tones, for its rule
    if (ru === 16) (this.rq2 || (this.rq2 = new Float32Array(this.W * this.H)))[i] = this.cq2;                           // and the facet's thresholds
    if (ru) (this.rule || (this.rule = new Uint8Array(this.W * this.H)))[i] = ru; else if (this.rule) this.rule[i] = 0;
    if (this.box) { const b = this.box, x = i % this.W, y = (i / this.W) | 0; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
  }
  /* Something standing on the ground (a milestone, a rock, a bridge's rail): drawn by draw(S) into a scratch layer and cut
   * out whole, with its foot row, as a little sprite of its own (this.standers). The ground recedes row by row (engine:
   * the ground in perspective); a thing standing on it moves with the row its foot is on, as a traveler does, so its
   * top does not shear away from its base - and the ground under it stays whole. */
  /* What is drawn in fn is shut in from the sky by k (0..1): V_sky = 1 - k (TODO "One light", step 6). */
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
    if (x1 < x0) { T.glints = null; return; }
    if (PX.shadeFacings) PX.shadeFacings(T, [x0, y0, x1, y1]);   // its facings carry its drawn shading (normals.js: check 72)
    const w = x1 - x0 + 1, h = y1 - y0 + 1, o = T.crop(x0, y0, w, h);
    o.x = x0; o.y = y0; o.foot = Math.round(foot); o.ax = ax ?? x0 + w / 2; if (this.standWet) o.wet = true; if (stone) o.stone = true;   // (wet: it belongs to the water - a bridge, a boathouse, reeds)
    // nothing stands on open water but what belongs to it: a foot on this layer's water (its glossy water, a pond's rows)
    // is not put up at all (a stone, a bush, a flower on Glimmerfen's pools: pw artifacts "on water", 25 Nov)
    if (!this.standWet && !stone) { const fx = Math.round(o.ax), fy = o.foot, inL = fx >= 0 && fx < this.W && fy >= 0 && fy < this.H, lk = this.lake;
      if (inL && ((this.mat && this.mat[fy * this.W + fx] === PX.GLOSS.water) || (lk && lk[fx * 2 + 1] && fy >= lk[fx * 2] - 1 && fy <= lk[fx * 2 + 1] + 1))) {
        T.glints = null; T.anim = null; T.clear(x0, y0, w, h); return; } }
    if (T.glints) { o.glints = T.glints.map(([gx, gy, c]) => [gx - x0, gy - y0, c]); T.glints = null; }   // its glints go with it
    if (T.anim) { o.anim = T.anim.map((a) => { const b = a.slice(); b[1] -= x0; b[2] -= y0; return b; }); T.anim = null; }   // and what moves on it, drawn live (engine.drawStanders)
    (this.standers || (this.standers = [])).push(o);
    T.clear(x0, y0, w, h); if (T.sff) for (let y = y0; y < y0 + h; y++) T.sff.fill(0, y * T.W + x0, y * T.W + x0 + w);   // (the scratch layer's next stander shaded afresh)
  }
  /* After water laid later than what stands (a stream drawn over the verge's props): each stander that belongs neither to
   * the water nor is a stone, with half or more of its foot row over this layer's water, is taken away - the same rule as
   * stand's, for water stand could not see yet (pw artifacts "on water": bushes in Glimmerfen's and Jadestep's streams, 1 Dec). */
  settleStanders() {
    if (!this.standers || !this.mat) return;
    const WATER = PX.GLOSS.water;
    this.standers = this.standers.filter((o) => { if (o.wet || o.stone) return true;
      const fy = o.foot, r = fy - o.y; if (fy < 0 || fy >= this.H || r < 0 || r >= o.h) return true;
      let n = 0, wet = 0; for (let u = 0; u < o.w; u++) { if (!o.rgba[(r * o.w + u) * 4 + 3]) continue; const x = o.x + u; if (x < 0 || x >= this.W) continue; n++; if (this.mat[fy * this.W + x] === WATER) wet++; }
      return !(n && wet * 2 >= n); });
  }
  /* A picture cut out by crop (or Layer.stand) laid back into this layer at (dx, dy), everything recorded about its pixels
   * with it (facing, rule, gloss, leaf...): over what is there by its alpha, its records where it is the more opaque. */
  paste(o, dx, dy) {
    const per = { nrec: 2, nhas: 1, rule: 1, rq: 1, rq2: 1, mat: 1, mid: 1, leaf: 1, recId: 1 };
    for (const k in per) if (o[k] && !this[k]) this[k] = new o[k].constructor(this.W * this.H * per[k]);
    for (let y = 0; y < o.h; y++) { const ty = dy + y; if (ty < 0 || ty >= this.H) continue;
      for (let x = 0; x < o.w; x++) { const tx = dx + x; if (tx < 0 || tx >= this.W) continue;
        const j = y * o.w + x, al = o.rgba[j * 4 + 3] / 255; if (al <= 0.01) continue; const i = ty * this.W + tx, under = this.a[i];
        for (let c = 0; c < 3; c++) this.rgb[i * 3 + c] = (o.rgba[j * 4 + c] / 255) * al + this.rgb[i * 3 + c] * (1 - al);
        if (al >= under) { this.emit[i] = o.emit ? o.emit[j] : 0; for (const k in per) if (o[k]) for (let c = 0; c < per[k]; c++) this[k][i * per[k] + c] = o[k][j * per[k] + c]; }
        this.a[i] = al + under * (1 - al); } }
  }
  /* A part of the layer as its own picture, with everything recorded about its pixels; every opaque pixel lit (rule 9
   * where it has no rule of its own), as buildLayer does for a whole layer. */
  crop(x0, y0, w, h) {
    const n = w * h, rgba = new Uint8ClampedArray(n * 4), emit = new Uint8Array(n), o = { w, h, rgba, emit }, per = { nrec: 2, nhas: 1, rule: 1, rq: 1, rq2: 1, mat: 1, mid: 1, leaf: 1, occ: 1, recId: 1 };
    for (const k in per) if (this[k]) o[k] = new this[k].constructor(n * per[k]);
    if (PX.NEUTRAL && !o.rule) o.rule = new Uint8Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y0 + y) * this.W + x0 + x, j = y * w + x;
      rgba[j * 4] = this.rgb[i * 3] * 255; rgba[j * 4 + 1] = this.rgb[i * 3 + 1] * 255; rgba[j * 4 + 2] = this.rgb[i * 3 + 2] * 255; rgba[j * 4 + 3] = this.a[i] * 255;
      emit[j] = this.emit[i];
      for (const k in per) if (this[k]) for (let c = 0; c < per[k]; c++) o[k][j * per[k] + c] = this[k][i * per[k] + c];
      if (PX.NEUTRAL && this.a[i] > 0.03 && !o.rule[j]) o.rule[j] = 9;
    }
    return o;
  }
  clear(x0, y0, w, h) {
    const per = { nrec: 2, nhas: 1, rule: 1, rq: 1, rq2: 1, mat: 1, mid: 1, cyc: 1, leaf: 1, land: 1, stroke: 1, occ: 1, recId: 1 };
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
    if (!PX.NEUTRAL) { this.shaping = (this.shaping || 0) + 1; this.px(x, y, ramp(col, nx > tl ? lk : nx < td ? dk : mk)); this.shaping--; return; }   // (a shape, painted: Layer.set)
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
    if (!PX.NEUTRAL) { this.shaping = (this.shaping || 0) + 1; try { return draw(); } finally { this.shaping--; } }   // (painted: no facing, but still a shape: Layer.set)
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
  /* Everything draw() paints is of material g (PX.GLOSS: how glossy; stone matte until wet). Nests; back to what was. */
  glossy(g, draw) { const g0 = this.gloss; this.gloss = g; try { return draw(); } finally { this.gloss = g0; } }
  /* Drawn with a material (materials.js, by name or id): what is painted in draw is made of it - its id kept a pixel
   * (Layer.mid), its shine as glossy gives it (PX.materialByte), its light through as a leaf's when it lets light through
   * in bands (a leaf, grass: lighting.js leafTone). As faced and glossy, it nests and is put back after. */
  /* What a whole shape is made of, the least said about its pixels (VISTAS-LIFE.md step 0, "nothing dead"): what draw()
   * paints takes this material unless a nearer word says otherwise - an explicit material (Layer.material, which an outer
   * madeOf never overrides), its leaves (leafMode), its gloss. Nested, the inner one is nearer and wins. */
  madeOf(name, draw) { const o = this.matDef; this.matDef = PX.material(name).id; try { return draw(); } finally { this.matDef = o; } }
  material(name, draw) { const m = PX.material(name), o = [this.matId, this.gloss, this.leafMode], b = PX.materialByte(m.id);
    this.matId = m.id; this.gloss = b > 0 && b < 127 ? b : this.gloss; this.leafMode = m.transmit > 0 && m.bands >= 2 ? true : this.leafMode;
    try { return draw(); } finally { [this.matId, this.gloss, this.leafMode] = o; } }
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
    this.set = (i, r, g, b, emit) => { pix.push([i % W - rx, Math.floor(i / W) - ry, Math.round(r * 255), Math.round(g * 255), Math.round(b * 255), PX.glowLevel(emit),
      this.cr === 16 ? this.cnx : 0, this.cr === 16 ? this.cq : 0, this.cr === 16 ? this.cq2 : 0,   // and a facet's facing and tones, for the live light,
      this.cn && this.cr !== 16 ? (this.cf ? this.cf(i % W, Math.floor(i / W)) : [this.cnx, this.cny]) : null]); };   // or the facing it was painted with (Layer.faced)
    try { draw(); } finally { this.set = set0; }
    if (!pix.length) return;
    let ht = 1; for (const p of pix) ht = Math.max(ht, kind === "hang" ? p[1] : -p[1]);
    if (ht < (kind === "hang" ? 3 : 6)) {                // too short to lean a pixel: back into the picture, its facings with it
      const was = this.facing0();                        // (and the facing scope it was drawn in kept for what follows)
      for (const p of pix) { this.cf = null;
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
    return { w: this.W, h: this.H, rgba, emit: this.emit, cyc: this.cyc || null, leaf: this.leaf || null, mat: this.mat || null, mid: this.mid || null, nrec: this.nrec || null, nhas: this.nhas || null, rule: this.rule || null, rq: this.rq || null, rq2: this.rq2 || null, occ: this.occ || null };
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
 * things are not shaded, they are drawn). Warm lights, cool shadows (Kazuo Oga). */
function shadeForms(L, seed, strength = 1, texture = true, side = 1) {   // side: where the light comes from, 1 right, -1 left, 0 no direction (overcast)
  const W = L.W, Hh = L.H, n = W * Hh, src = L.rgb.slice(), a = L.a, top = new Uint16Array(n);
  const op = (i) => a[i] > 0.5;
  const same = (i, j) => Math.abs(src[i * 3] - src[j * 3]) + Math.abs(src[i * 3 + 1] - src[j * 3 + 1]) + Math.abs(src[i * 3 + 2] - src[j * 3 + 2]) < 0.012;
  for (let x = 0; x < W; x++) for (let y = 0; y < Hh; y++) { const i = y * W + x; top[i] = op(i) ? (y > 0 && op(i - W) ? top[i - W] + 1 : 0) : 0; }
  const lit = (i, k) => { const j = i * 3, r = src[j] * (1 + 0.9 * k) + 0.03 * k, g = src[j + 1] * (1 + 0.8 * k) + 0.02 * k, b = src[j + 2] * (1 + 0.45 * k), m = Math.max(1, r, g, b);   // (matte: it stops whole,
    const c = untint(r / m, g / m, b / m); L.rgb[j] = c[0]; L.rgb[j + 1] = c[1]; L.rgb[j + 2] = c[2]; };          //  and keeps a tint at the top)
  const dim = (i, k) => { const j = i * 3; L.rgb[j] = src[j] * (1 - k); L.rgb[j + 1] = src[j + 1] * (1 - k * 0.88); L.rgb[j + 2] = Math.min(1, src[j + 2] * (1 - k * 0.55) + 0.025 * k); };
  for (let y = 1; y < Hh - 1; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!op(i) || L.emit[i]) continue;
    const l = x > 0 ? i - 1 : i, r = x < W - 1 ? i + 1 : i, u = i - W, d = i + W;
    const eqL = !op(l) || same(i, l), eqR = !op(r) || same(i, r), eqU = !op(u) || same(i, u), eqD = !op(d) || same(i, d);
    const flatN = eqL + eqR + eqU + eqD;
    if (flatN < 3) continue;                              // already drawn with care
    const wideL = x > 1 && op(i - 1) && op(i - 2), wideR = x < W - 2 && op(i + 1) && op(i + 2);
    if (!op(u) && op(d)) { lit(i, 0.16 * strength); continue; }                           // the rim on top
    if (top[i] === 1 && op(d)) { lit(i, 0.07 * strength); continue; }
    // the sunny side and the shaded side, mirrored with the light (none without one)
    const sunE = side > 0 ? x < W - 1 && !op(r) && wideL : side < 0 ? x > 0 && !op(l) && wideR : false;
    const shE = side > 0 ? x > 0 && !op(l) && wideR : side < 0 ? x < W - 1 && !op(r) && wideL : false;
    const sh2 = side > 0 ? x > 1 && !op(i - 2) && op(i - 1) && wideR : side < 0 ? x < W - 2 && !op(i + 2) && op(i + 1) && wideL : false;
    if (sunE) { lit(i, 0.11 * strength); continue; }
    if (shE) { dim(i, 0.15 * strength); continue; }
    if (sh2) { dim(i, 0.07 * strength); continue; }
    // the body: darker toward its foot, with clusters of a lighter and a darker tone
    const fall = Math.min(1, Math.max(0, (top[i] - 3) / 46)) * 0.16;
    const t = texture ? fbm2((x + L.x0) / 6.5, y / 4.5, seed + 31, 2) + (hash2((x + L.x0) >> 2, y, seed + 32) - 0.5) * 0.12 : 0.5;   // its edges broken in short horizontal runs, not dithered pixel by pixel (speckle)
    const tex = t > 0.64 ? 0.06 : t < 0.36 ? -0.05 : 0;                       // (no texture on far land: a far hill is two flat tones)
    const k = (tex - fall) * strength;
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
    // like pillars, even rows of like willows: the critic's repetition). Bent by a power, a keeps its order and spread.
    // and, close-set, in clumps a few of them wide with gaps between (plants grow in clumps - a cluster process, as reeds,
    // bamboo and willows stand): one item per cell kept by a threshold stood at nearly even spacing, a planted row -
    // cattails, posts, sticks, bamboo stems, critic 9 #8. A field at about four spacings, by each scatter's own seed; small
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
    // apron flaring at its foot (rounded to four set levels with plumb risers, every mesa a block with a ruler top:
    // critic 8 #14)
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
  // mesas and the streaks in them as posts - "giant figures", the maker's TV, Rustfield 11:06; at 0.9 the air took them away.)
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
      // a shallow slope - the critic's staircases on the far ranges)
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
        if (snow && top < snow.line + 6 && k < snow.d * (d ? 0.45 : 1) * (0.85 + 0.3 * fbm1((x + ctx.x0) / 12, snow.seed + 7 + d, 2)) + (fbm1((x + ctx.x0) / 2.5, snow.seed + 19 + d, 1) - 0.5) * 2) c = snow.lit;   // the snow on its upper slopes, a ragged band (tongues a column wide hung as drips down a round hill: critic 8 #3)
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
const treeBare = (seed, season, evergreen = false) => { if (evergreen) return false; const ph = PX.curLand; return ph ? hash01(Math.abs(Math.trunc(seed)), 4242) < ph.fall - 0.01 : season === "winter"; };
const treeBloom = (seed, season) => { const ph = PX.curLand; return ph ? hash01(Math.abs(Math.trunc(seed)), 4243) < ph.bloom * 0.6 : season === "spring" && hash01(seed, 9) > 0.55; };
function leafyTree(L, x, gy, r, cols, lightdir, seed, kind = "round", season = "summer") {
  x = Math.floor(x); gy = Math.floor(gy);   // (floor, not trunc: a thing just past a piece's left edge lands where the piece before draws it)
  const trunk = kind !== "birch" ? [96, 70, 52] : [226, 222, 214];
  const th = trunc(r * 1.3);
  L.faced(cylAt(x, 1), () => { L.rect(x - 1, gy - th, x + 1, gy, trunk);   // the trunk, round (its marks on it)
    if (kind === "birch") for (let k = 0; k < th; k += 3) L.px(x - 1 + (k % 2), gy - k, [40, 36, 34]); });
  if (treeBare(seed, season, kind === "pine")) {
    const rng = new Rng(Math.abs(trunc(seed)));
    // each bare crown its own: the trunk leaning, each fork uneven - one limb longer and steeper than the other, now and
    // then three, now and then one dropped - and the crown leaning with the trunk (every bare tree the same symmetric Y,
    // evenly spaced, read as machinery: critic 26 Nov)
    const lean = rng.uniform(-0.28, 0.28), spread = rng.uniform(0.32, 0.6);
    const br = (x0, y0, ang, ln, d) => {
      if (d === 0 || ln < 2) return;
      const x1 = x0 + Math.cos(ang) * ln, y1 = y0 - Math.sin(ang) * ln;
      L.faced(segFacing(x0, y0, x1, y1, 0.5), () => L.line(x0, y0, x1, y1, [82, 64, 54]));
      const n = rng.random() < 0.22 ? 3 : rng.random() < 0.12 && d < 4 ? 1 : 2, side = rng.random() < 0.5 ? 1 : -1;
      for (let q = 0; q < n; q++) {
        const off = n === 1 ? rng.uniform(-0.3, 0.3) : n === 2 ? (q ? -1 : 1) * side * spread * rng.uniform(0.6, 1.4) : (q - 1) * spread * rng.uniform(0.8, 1.3);
        br(x1, y1, ang + off + rng.uniform(-0.15, 0.15), ln * rng.uniform(0.55, 0.85), d - 1); }
    };
    br(x, gy - th, Math.PI / 2 + lean, r * rng.uniform(0.75, 1.05), 4);
    return;
  }
  const cy = gy - th - r * 0.6;
  const y0 = trunc(Math.max(0, cy - r - 2)), y1 = trunc(Math.min(L.H, cy + r + 2));
  const x0 = trunc(Math.max(0, x - r - 2)), x1 = trunc(Math.min(L.W, x + r + 2));
  if (y1 <= y0 || x1 <= x0) return;
  // three leaf bundles layered by the light (back-left darkest, top-right lightest), not one ball
  const baseCol = cols[trunc(hash01(seed, 3) * cols.length) % cols.length];
  const lx = lightdir < 0 ? -LX : LX, rlx = lightdir < 0 ? -RX : RX, tks = [0.86, 1.0, 1.12];          // the bundle nearest the (painted) light lightest, drawn last
  const parts = [[-0.38, 0.14, 0.72, 9], [0.36, 0.05, 0.7, 10], [0.08, -0.34, 0.66, 11]].sort((a, b) => (a[0] * rlx + a[1] * RY) - (b[0] * rlx + b[1] * RY)).map((q, n) => [...q, tks[n]]);
  for (const [ox, oy, rk, sd, tk] of parts) leafBundle(L, x + ox * r, cy + oy * r, r * rk, r * rk * 0.9, ramp(baseCol, tk), { seed: seed * 3 + sd });
  if (treeBloom(seed, season))                                             // blossom
    L.faced((px, py) => [clamp((px + 0.5 - x) / r, -1, 1) * 0.8, clamp((py + 0.5 - cy) / r, -1, 1) * 0.8], () => { for (let k = 0; k < r * 3; k++) L.px(x + (hash01(seed + k, 10) - 0.5) * r * 1.6, cy + (hash01(seed + k, 11) - 0.5) * r * 1.4, [240, 176, 196]); });   // on the crown
}

function mushroom(L, x, gy, h, capw, col, stem = [226, 214, 200], spots = [250, 240, 220], glow = false, seed = 0) {
  x = Math.floor(x); gy = Math.floor(gy);
  // the stem leans and swells at its root, the cap a dome sat on its top (straight poles under flat lids read as signposts:
  // the critic's far mushrooms, 24 Nov)
  const sw = Math.max(1, trunc(capw * 0.16)), lean = Math.round((hash01(seed, 7) - 0.5) * capw * 0.5);
  for (let y = gy - h; y < gy; y++) { const t = (gy - y) / h, o = Math.round(lean * t * t), w = sw + (t < 0.2 ? 1 : 0), sx = x + o;
    L.faced(cylAt(sx + 0.5, w + 0.5), () => L.rect(sx - w, y, sx + w + 1, y + 1, stem));   // (each part records its facing)
    L.facetPx(sx - w, y, stem, -0.8, 1.1, 0.8, 0); L.facetPx(sx + w, y, stem, 0.8, 1.1, 0.8, 0); }   // the stem's round sides
  x += lean;
  const ch = Math.max(3, trunc(capw * 0.58)), cLit = mul(col, 1.16), cHi = mul(col, 1.3), cDk = mul(col, 0.8);
  for (let r = 0; r < ch; r++) {                         // a dome lit from the upper right, its far side in shade
    const w = r < ch - 1 ? trunc(capw * Math.sqrt(1 - ((ch - r) / ch) ** 2)) : capw, y = gy - h - ch + r;
    // the dome by facets: each side lit or in shade by where the light is, mirrored - exactly the old cap under the upper-right light
    for (let dx = -w; dx <= w; dx++) { const f = dx / Math.max(1, w), a = Math.abs(f), litK = a > 0.3 && r < ch * 0.4 ? 1.3 : 1.16;
      if (a <= 0.15) L.faced([f * 0.3, -0.4 + r / ch * 0.4], () => L.px(x + dx, y, col)); else L.facetPx(x + dx, y, col, f, litK, a > 0.5 ? 0.8 : 1.0, -0.4 + r / ch * 0.4); }
  }
  L.occluded(0.45, () => L.faced([0, 0.6], () => L.rect(x - capw, gy - h, x + capw + 1, gy - h + 1, col)));      // the cap's underside, shut in from the sky
  for (let k = 0; k < trunc(capw * 0.6); k++) {
    const sx = x + trunc((hash01(seed * 31 + k, 3) - 0.5) * capw * 1.6);
    const sy = gy - h - 1 - trunc(hash01(seed * 17 + k, 4) * (ch - 1));
    if (L.alphaAt(sx, sy) > 0) L.faced([clamp((sx + 0.5 - x) / Math.max(1, capw), -1, 1) * 0.7, -0.4], () => L.px(sx, sy, spots, glow));   // on the dome
  }
}

/* Faceted crystal: lit face, shaded face, pale ridge; only a small tip glows. */
// o.lean: how far its tip leans over (pixels); o.split: where its ridge lies across it (-0.6..0.6, 0 the middle) - a row of
// crystals all upright and split down the middle read as copies of one slab (the critic's Frostspire)
function crystal(L, x, gy, h, w, col = [150, 226, 246], glint = true, o = {}) {
  return L.glossy(PX.GLOSS.ice, () => {   // ice and crystal: glossy
  const hi = col.map((c) => Math.min(255, trunc(c * 0.5 + 128))), lean = o.lean || 0, split = o.split || 0;
  h = Math.max(3, trunc(h));
  if (h >= 6 && L.glint) L.glint(x + Math.round(lean), gy - h + 1, hi);       // its tip catches the light now and then (engine.glints)
  for (let r = 0; r < h; r++) {
    const ww = Math.max(1, Math.round(w * Math.min(1.0, (r + 1) / (h * 0.35)) ** 0.8)), cx = x + Math.round(lean * (1 - r / h)), rd = Math.round(split * ww * 0.8);
    for (let dx = -ww; dx <= ww; dx++) {
      if (dx === rd) L.glossy(0, () => L.faced([0.1, r < 3 ? -0.5 : -0.2], () => L.px(cx + dx, gy - h + r, hi, glint && r < 3)));   // the pale ridge between its faces (frosted, as a shard's is: the faces shine)
      else L.facetPx(cx + dx, gy - h + r, col, dx > rd ? 0.6 : -0.6, 1.0, 0.7);   // two faces, lit or shaded by where the light is
    }
  }
  });
}

function willow(L, x, gy, h, col, seed, bare = false) {
  x = Math.floor(x); gy = Math.floor(gy); if (PX.curLand) bare = treeBare(seed, bare ? "winter" : "summer");
  L.faced(cylAt(x + 0.5, 1.5), () => L.rect(x - 1, gy - h, x + 2, gy, [52, 44, 40]));   // the trunk, round
  const r = trunc(h * 0.45), cy = gy - h;
  if (bare) {                                           // in winter: bare whips, golden, hanging in locks from the crown's dome (a leafy
    const whip = [176, 146, 92], wd = [138, 112, 74];   // grey crown in the snow read as summer: critic 24 Nov)
    for (let dx = -r; dx <= r; dx++) { if ((dx + r) % 2) continue;
      const top = cy - trunc(Math.sqrt(Math.max(0, r * r - dx * dx)) * 0.5), drop = trunc(h * 0.35 + hash01(seed * 7 + dx, 2) * h * 0.35) * (0.4 + 0.6 * Math.abs(dx) / Math.max(1, r));
      L.faced([dx / Math.max(1, r) * 0.6, 0], () => { for (let y = top; y <= cy + drop; y++) L.px(x + dx, y, y < cy ? wd : whip); }); }
    return;
  }
  // the locks hang most of the way down all round, the hem level a little above the ground (a weeping willow is a haystack
  // of falling locks, its trunk seen low and through the gaps: locks short in the middle left a crown on a pole - the maker's
  // "far trees on stalks", 6 Dec)
  // each its own: the crown lopsided (wider one side, its middle off the trunk), its top in a few lumps, the locks of
  // uneven width with uneven gaps, a lock or two hanging much longer (symmetric domes with a lock every third pixel,
  // in rows, read as copies: critic 26 Nov)
  const rng = new Rng(Math.abs(trunc(seed)) + 77), rl = Math.max(3, Math.round(r * rng.uniform(0.75, 1.15))), rr = Math.max(3, Math.round(r * rng.uniform(0.75, 1.15))), ox = Math.round(rng.uniform(-0.18, 0.18) * r);
  let lockLeft = 0, gap = false, drop = 0;
  for (let dx = -rl; dx <= rr; dx++) {                  // a domed crown, then locks hanging with gaps between, lit on the right, tips catching the light
    const rs = dx < 0 ? rl : rr, u = dx / rs, a = Math.abs(u);
    const top = cy - trunc(Math.sqrt(Math.max(0, 1 - u * u)) * r * 0.5 * (0.85 + 0.3 * fbm1((dx + seed) / 4, seed, 2)));
    // (a lock is one bundle: it ends on one row, its tip a cluster across it - ended column by column down the dome's slope,
    // each tip pixel stood alone, a speckle along every crown's hem: check 22 once groves overlapped)
    if (lockLeft <= 0) { gap = !gap && rng.random() < 0.55; lockLeft = gap ? 1 : rng.integers(2, 5); drop = Math.min(h - 2, trunc(h * (0.66 + rng.uniform(0, 0.22)) * (rng.random() < 0.12 ? 1.2 : 1)) * (0.8 + 0.2 * a)); }
    lockLeft--;
    const bottom = cy + (gap ? 1 : Math.round(drop));
    L.facetRect(x + ox + dx, top, x + ox + dx + 1, bottom, col, u, a > 0.3 ? 1.12 : 1.0, 0.8);   // the crown's round, by facets
    if (!gap) L.facetPx(x + ox + dx, bottom, col, u, 1.3, 1.05);
  }
}

/* A broadleaf tree seen far off (a few pixels to a dozen across): its distance model, not the near tree shrunk (pixel-art
 * skill 7d - keep what says what it is and how it stands, in fewer, bigger marks). Far trees over water and across a fen
 * read as broad dark crowns low on short trunks, the bank's scrub at their feet (Constable's Hay Wain, Corot's
 * Mortefontaine, Kensett's Lake George: the far trees are masses wider than tall, the trunk a short dark mark, the foot lost
 * in the undergrowth on the bank - never a ball on a pole). A leafy tree scaled down kept its trunk a third of its height
 * with a crown of the same width on it: a lollipop (the maker, 6 Dec: Glimmerfen's far trees "on stalks", "a real issue").
 * h: its height; col: its leaf colour; o.trunk: its bark; o.scrub: undergrowth at its foot (a carr, a bank); o.bare. */
const mix3 = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
function farTree(L, x, gy, h, col, seed, o = {}) {
  x = Math.floor(x); gy = Math.floor(gy);
  const rng = new Rng(Math.abs(trunc(seed)) + 913), bark = o.trunk || mul(col, 0.42);
  const bare = o.bare != null ? o.bare : treeBare(seed, "summer"), th = Math.max(2, Math.round(h * rng.uniform(0.18, 0.28)));
  const tw = h >= 14 ? 2 : 1;
  L.faced(cylAt(x + tw / 2, tw / 2 + 0.5), () => L.rect(x, gy - th - 2, x + tw, gy, bark));   // the trunk, short and dark (into the crown)
  const ch = h - th, rx = Math.max(2, h * rng.uniform(0.36, 0.48)), ry = Math.max(1.5, ch * 0.5), cy = gy - th - ry + 1, lean = rng.uniform(-0.15, 0.15) * rx;
  if (bare) {                                           // bare: far off the twigs fuse into one soft dome of their own colour, the
    // limbs darker inside it (painters' far winter trees: a purple-brown haze in the crown's shape, never a fan of sticks)
    const twig = o.twig || mix3(bark, o.sky || [190, 196, 210], 0.45);
    leafBundle(L, x + lean, cy, rx * 0.95, ry * 0.95, twig, { seed: seed * 3 + 4 });
    const n = 2 + rng.integers(0, 2), top = gy - th;
    for (let k = 0; k < n; k++) { const a = Math.PI / 2 + (k / Math.max(1, n - 1) - 0.5) * rng.uniform(0.9, 1.3), ln = ch * rng.uniform(0.5, 0.75);
      const bx = x + lean * 0.5 + Math.cos(a) * ln * 0.9, by = top - Math.sin(a) * ln;
      L.faced(segFacing(x, top, bx, by, 0.5), () => L.line(x, top, bx, by, bark)); }
  } else {                                              // the crown: broad masses, the back one in shade, the lit one upper right
    leafBundle(L, x + lean - rx * 0.25, cy + ry * 0.15, rx * 0.8, ry * 0.85, ramp(col, 0.84), { seed: seed * 3 + 1 });
    leafBundle(L, x + lean + rx * 0.3, cy + ry * 0.1, rx * 0.75, ry * 0.8, ramp(col, 0.94), { seed: seed * 3 + 2 });
    leafBundle(L, x + lean + rx * 0.05, cy - ry * 0.3, rx * 0.68, ry * 0.7, ramp(col, 1.06), { seed: seed * 3 + 3 });
  }
  if (o.scrub) { const sw = Math.max(3, h * 0.55), sc = o.scrub;   // the undergrowth it stands in: low, wider than tall, the bank under it
    for (let k = 0; k < 3; k++) { const sx = x + (k - 1) * sw * 0.55 + rng.uniform(-1, 1), r = Math.max(1.5, sw * rng.uniform(0.3, 0.45));
      leafBundle(L, sx, gy - r * 0.35, r, Math.max(1.2, r * 0.55), ramp(sc, 0.9 + k * 0.06), { seed: seed * 5 + k }); } }
}

function floatingIsland(L, x, y, w, seed, grass = [150, 170, 70], rock = [196, 156, 106]) {
  // a torn-off root of earth and rock: a ragged inverted cone in strata, lit on the right and shaded
  // on the left and underneath; a grassy lip with tufts hanging over the edge; trees on top; and a
  // waterfall that thins and breaks into spray as it falls (colour-cycled, class 2)
  x = Math.floor(x); y = Math.floor(y);
  // (each its own root: deeper or shallower, tapering fast or slow, its point off-centre - every island the same
  // inverted triangle: critic 26 Nov)
  const depth = trunc(w * (0.6 + hash01(seed, 26) * 0.7)), taper = 0.8 + hash01(seed, 27) * 1.1, tip = (hash01(seed, 28) - 0.5) * w * 0.6, lit = mul(rock, 1.16), dark = mul(rock, 0.7), deep = mul(rock, 0.55), band = mul(rock, 0.9);
  for (let r = 0; r < depth; r++) {
    const f = r / depth, ww = w * (1 - f) ** taper + (hash01(seed + r, 5) - 0.5) * 2.2 + (fbm1(r / 5, seed + 29, 2) - 0.5) * 3;
    for (let dx = -Math.round(ww); dx <= Math.round(ww); dx++) {
      const side = dx / Math.max(1, ww);
      let c = Math.floor((r + (hash01(seed, dx + 99) > 0.7 ? 1 : 0)) / 4) % 2 ? band : rock;
      if (f > 0.7) { L.facetPx(x + dx + Math.round(tip * f), y + r, rock, side, 1.0, 0.55, 0.5, 0.3); continue; }   // the underside
      L.facet3Px(x + dx + Math.round(tip * f), y + r, rock, side, 1.16, c === band ? 0.9 : 1.0, 0.7, 0.45, -0.35);   // its sides, its strata between
    }
  }
  const glit = mul(grass, 1.15), gdk = mul(grass, 0.72);
  const lip = (px) => clamp((px + 0.5 - x) / (w + 1.5), -1, 1) * 0.6;   // the grassy top: to the sky, rounding over at its ends
  L.faced((px) => [lip(px), -0.4], () => L.rect(x - w - 1, y - 2, x + w + 2, y + 1, grass)); L.faced((px) => [lip(px), -0.85], () => L.rect(x - w - 1, y - 2, x + w + 2, y - 1, glit));
  L.faced((px) => [lip(px), 0.4], () => { for (let dx = -w - 1; dx <= w + 1; dx += 1) if (hash01(seed * 5 + dx, 9) > 0.6) L.px(x + dx, y + 1 + (hash01(seed + dx, 10) > 0.7 ? 1 : 0), gdk); });   // turf over the lip, turned down
  // what grows on top, each island its own: none to five trees of their own heights and crowns (a few tall, a crowd of
  // low ones, one leaning out over the edge), a standing stone or a bush on some (three like lollipops on every island
  // read as copies: critic 26 Nov)
  const n = Math.floor(hash01(seed, 15) * 6 * Math.min(1, w / 10));
  for (let k = 0; k < n; k++) {
    const tx = x - w + 2 + trunc(hash01(seed * 3 + k, 6) * (2 * w - 4)), th = 3 + trunc(hash01(seed * 5 + k, 16) * 7), lean = hash01(seed + k, 17) > 0.8 ? (tx < x ? -1 : 1) : 0;
    L.faced([0.3, 0], () => { for (let r = 1; r <= th; r++) L.px(tx + (lean && r > th / 2 ? lean : 0), y - r, [110, 80, 60]); });
    const cr = 1.6 + hash01(seed * 7 + k, 18) * 2.6, cx = tx + (lean ? lean : 0);
    if (hash01(seed + k * 11, 19) > 0.7) blob(L, cx, y - th - cr * 0.6, cr * 0.7, cr * 1.4, mul(grass, 0.82), { seed: seed + k, rough: 0.3 });   // a poplar
    else blob(L, cx, y - th - cr * 0.4, cr * 1.2, cr, mul(grass, 0.86 + hash01(seed, k + 20) * 0.1), { seed: seed + k, rough: 0.35 });
  }
  if (hash01(seed, 21) > 0.7) { const sx = x + trunc((hash01(seed, 22) - 0.5) * w); L.faced([0.4, 0], () => L.rect(sx, y - 5, sx + 2, y - 1, mul(rock, 0.85))); }   // a standing stone
  if (!n || hash01(seed, 23) > 0.6) blob(L, x + trunc((hash01(seed, 24) - 0.5) * w), y - 2, 2.5 + hash01(seed, 25) * 2, 1.6, mul(grass, 0.8), { seed: seed + 9, rough: 0.4 });   // a bush
  if (hash01(seed, 7) > 0.35) {                         // a waterfall off one edge: its lip (it falls on the page: falls.js)
    const wx = x + trunc((hash01(seed, 8) - 0.5) * w), len = 40 + trunc(hash01(seed, 11) * 30);
    L.faced([0, -0.6], () => { L.px(wx, y, [150, 186, 214]); L.px(wx + 1, y, [190, 226, 248]); L.px(wx + 2, y, [150, 186, 214]); });   // the water at the lip, wet rock
    L.fall(wx, y + 1, 3, len);
  }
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
  // and shade: drawn whole it was one flat disc with a round highlight and a saw-toothed rim (critic 24 Nov)
  if (rx > 10 && !o.sub) {
    const sd = o.seed || 0, sr = clamp(rx * 0.3, 5, 8), st = sr * 1.2, subs = [];
    leafBundle(L, cx, cy + ry * 0.08, rx * 0.9, ry * 0.86, ramp(col, 0.8), { ...o, sub: true });   // the crown's mass in its own shade, behind
    for (let y = cy - ry, r = 0; y <= cy + ry; y += st * 0.8, r++) for (let x = cx - rx + (r % 2) * st / 2; x <= cx + rx; x += st) {
      const jx = x + (hash01(sd * 31 + r * 17 + Math.round(x), 35) - 0.5) * st * 0.6, jy = y + (hash01(sd * 37 + r * 13 + Math.round(x), 36) - 0.5) * st * 0.5;
      const ex = (jx - cx) / rx, ey = (jy - cy) / ry; if (ex * ex + ey * ey > 0.78) continue;
      subs.push([jx, jy, sr * (0.85 + 0.3 * hash01(sd + subs.length, 38)), 0.96 + 0.08 * hash01(sd + subs.length, 39)]);
    }
    subs.sort((p, q) => p[1] - q[1] === 0 ? 0 : q[1] - p[1]);   // lowest first: each upper cluster's shaded underside over the lit top of the one below
    // (each cluster's facing half its own dome, half its place in the whole crown: the light shades the crown as one mass)
    subs.forEach(([x, y, r, t], j) => leafBundle(L, x, y, r, r * ry / rx, ramp(col, t), { ...o, sub: true, seed: sd * 7 + j + 1, crown: [cx, cy, rx, ry] }));
    return;
  }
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
const TREE_SHAPES = {
  oak: { trunk: 0.35, spread: 0.75, splits: [2, 3], depth: 4, decay: 0.72, leaf: [5, 8] },
  birch: { trunk: 0.38, spread: 0.38, splits: [2, 2], depth: 4, decay: 0.7, leaf: [3, 5] },
  poplar: { trunk: 0.3, spread: 0.16, splits: [2, 3], depth: 4, decay: 0.8, leaf: [3, 5] },
  weeping: { trunk: 0.45, spread: 0.9, splits: [2, 3], depth: 3, decay: 0.7, leaf: [4, 6] },
  acacia: { trunk: 0.4, spread: 1.0, splits: [2, 3], depth: 3, decay: 0.75, leaf: [5, 9] },
  twisted: { trunk: 0.45, spread: 0.9, splits: [1, 2], depth: 5, decay: 0.78, leaf: [5, 8] },   // broad wind-shaped pads, not broccoli
  bushy: { trunk: 0.15, spread: 1.1, splits: [3, 4], depth: 3, decay: 0.65, leaf: [4, 6] },
  palm: { trunk: 0.9, spread: 0.0, splits: [1, 1], depth: 1, decay: 1, leaf: [0, 0] },
};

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
  const size = o.size || 1.0, snow = !!o.snow, blossom = o.blossom && (!PX.curLand || treeBloom(seed, "spring")) ? o.blossom : null;   // (in blossom: this tree's share of the country's, PX.curLand)
  const lx = lightdir < 0 ? -LX : LX, rlx = lightdir < 0 ? -RX : RX;   // rlx/RY: the painted reference light (composition, unruled shading)
  const fcol = fol.map((c) => jitter(c, rng));
  const bare = treeBare(seed, season, kind === "pine" || kind === "spruce");
  let bark = jitter(o.bark || [92, 66, 50], rng, 0.08);
  if (kind === "pine" || kind === "spruce") {
    const h = trunc((24 + rng.uniform(0, 26)) * size), tiers = rng.integers(3, 6);
    const lean = rng.uniform(-0.12, 0.12);
    const col = kind === "pine" ? fcol[0] : mul(fcol[0], 0.85);
    limb(L, x, gy, x + lean * h, gy - h, 3 * Math.max(1, size * 0.7), bark, lightdir);
    barkDetail(L, x, gy, x + lean * h, gy - h * 0.3, 3 * Math.max(1, size * 0.7), bark, detailAt(size), trunc(seed), snow ? null : (o.moss || [86, 128, 60]));   // (by depth)
    // tiers of drooping boughs (after Kingdom Two Crowns): each tier's lower edge hangs in ragged
    // frond tips, its upper surface catches the light, and the tier above shades the top of the one
    // below. Painted bottom tier first so upper tiers overlap.
    const lit = mul(col, 1.24), dark = mul(col, 0.7), deepc = mul(col, 0.55);
    for (let t = 0; t < tiers; t++) {
      const ty = gy - h * (0.25 + 0.75 * t / tiers);
      const tw = h * (0.36 - 0.26 * t / tiers) * rng.uniform(0.85, 1.15);
      const th = h * 0.32 * rng.uniform(0.8, 1.2), nr = trunc(th);
      for (let r = 0; r < nr + 1; r++) {
        const f = Math.min(1, r / th), w = tw * f ** (kind === "pine" ? 0.8 : 1.1);
        const yrow = ty - th + r + 1, cx = x + lean * (gy - yrow);
        for (let dx = -trunc(w) - 1; dx <= trunc(w) + 1; dx++) {
          const ax = Math.abs(dx);
          // the ragged hem: frond tips hang a pixel or two below the tier at irregular intervals
          const tip = hash01(trunc(seed) * 131 + t * 17 + Math.floor((dx + 40) / 2), 4);   // tips two pixels wide
          const hem = r === nr ? (tip > 0.62 && ax > 1 ? 1 : 0) : r === nr - 1 ? (tip > 0.2 ? 1 : 0) : 1;
          if (ax > w + (r > nr * 0.5 && hash01(trunc(seed) * 71 + r * 13 + dx, 5) > 0.6 ? 1 : 0) || !hem) continue;
          const side = dx / Math.max(1, w) * rlx * Math.SQRT2 - (1 - f) * 0.4 * RY;   // the side toward the sun, and the upper boughs when it is high
          // the side toward the light by facets: each bough pixel records which way it faces, shifted so that under the
          // reference light it falls on the same side of the same threshold as before (exact), and turns with the light
          // snow in clumps on the boughs, each tier holding its own depth of it (a white band on every tier read as stripes)
          if (snow && r < th * (0.25 + 0.3 * hash01(trunc(seed) * 53 + t, 7)) && r >= 1 && side > -0.6 && hash01(trunc(seed) * 97 + t * 31 + Math.floor((dx + 40) / 3) + r * 7, 6) > 0.28) { L.facetPx(cx + dx, yrow, [232, 238, 248], side > 0 ? 0.5 : -0.5, 1.0, 0.8); continue; }
          const ux = clamp(dx / Math.max(1, w), -1, 1) * 0.8;   // (a cone of boughs: facing out from the trunk)
          if (r < 2 && t < tiers - 1 && ax < w * 0.7) { L.faced([ux, -0.3], () => L.px(cx + dx, yrow, deepc)); continue; }   // in the shade of the tier above
          if (r >= nr - 1) { L.faced([ux, 0.6], () => L.px(cx + dx, yrow, dark)); continue; }                               // the underside of the boughs
          const up = 0.283 * (1 - f), thr = (hash01(trunc(seed) * 97 + r * 31 + dx, 6) > 0.8 ? -0.1 : 0.25) - up;   // the upper boughs catch the light sooner
          L.facet3Px(cx + dx, yrow, col, dx / Math.max(1, w), 1.24, 1.0, 0.7, thr, -0.45 - up);
        }
      }
    }
    return kind;
  }
  // deciduous: recursive branching
  const P = TREE_SHAPES[kind];
  const Ht = (30 + rng.uniform(0, 30)) * size * (kind === "bushy" ? 0.55 : 1.0);
  const trunkLen = Ht * P.trunk * rng.uniform(0.8, 1.2);
  if (kind === "birch") bark = [226, 222, 212];
  const tips = [];
  const branch = (x0, y0, ang, ln, w, d) => {
    // (the trunk itself steady - a trunk wobbled as a limb does leaned up to 45 degrees, a pale stick across the picture:
    // critic 8 #8; twisted: the crookedness in the limbs)
    const wob = d === P.depth ? rng.normal(0, 0.06) : rng.normal(0, kind !== "twisted" ? 0.18 : d >= P.depth - 1 ? 0.22 : 0.42);
    let a = ang + wob;
    if (kind === "acacia" && d < P.depth - 1) a = ang * 0.6 + (ang !== Math.PI / 2 ? Math.sign(ang - Math.PI / 2) * -0.6 : 0);
    const x1 = x0 + Math.cos(a) * ln, y1 = y0 - Math.sin(a) * ln;
    limb(L, x0, y0, x1, y1, Math.max(1, w), bark, lightdir);
    if (d === P.depth && kind !== "birch") barkDetail(L, x0, y0, x1, y1, w, bark, detailAt(size), trunc(seed), bare || snow ? null : (o.moss || [86, 128, 60]));   // (by depth: detailAt)
    if (kind === "birch" && w >= 1.5)                  // short dark lenticels at uneven intervals, across the bark
      for (let k = 1; k < trunc(ln); k += 2 + Math.floor(rng.random() * 3)) {
        const off = (rng.random() - 0.5) * Math.max(0, w - 1), px = x0 + Math.cos(a) * k + Math.sin(a) * off, py = y0 - Math.sin(a) * k + Math.cos(a) * off;
        L.faced(segFacing(x0, y0, x1, y1, Math.max(0.5, w / 2)), () => { L.px(px, py, [52, 46, 44]);
          if (w >= 3 && rng.random() > 0.5) L.px(px + 1, py, [84, 76, 70]); });   // cut in the bark: its facing
      }
    if (d <= 1) { tips.push([x1, y1]); return; }
    const n = rng.integers(P.splits[0], P.splits[1] + 1);
    for (let i = 0; i < n; i++) {
      // (a birch's first fork near upright, its stems running on up together: spread wide, the two read as two trunks leaning apart)
      const off = (n > 1 ? (i - (n - 1) / 2) * P.spread / Math.max(1, n - 1) * 2 : rng.normal(0, 0.3)) * (kind === "birch" && d === P.depth ? 0.45 : 1);
      branch(x1, y1, a + off, ln * P.decay * rng.uniform(0.85, 1.1), w * 0.68, d - 1);
      if (rng.random() < (kind === "twisted" && d <= 3 ? 0.6 : 0.15)) tips.push([x1, y1]);   // twisted: pads along its limbs too, not bare poles with a tuft at the end
    }
  };
  branch(x, gy, Math.PI / 2 + rng.normal(0, 0.08), trunkLen, Math.max(2, Ht / 12), P.depth);
  if (kind === "palm") {
    const [tx, ty] = tips[tips.length - 1];
    const n = rng.integers(5, 8);
    for (let k = 0; k < n; k++) {
      const a = Math.PI * (k / 6) + rng.normal(0, 0.15), ln = rng.uniform(9, 15) * size, m = trunc(ln);
      for (let j = 0; j < m; j++) {
        const t = m === 1 ? 0 : j / (m - 1);
        L.faced([Math.cos(a) * 0.5, -0.7 + t * 0.6], () => L.px(tx + Math.cos(a) * ln * t, ty - Math.sin(a) * ln * t * 0.6 + t * t * ln * 0.5, fcol[0]));   // a frond: its top to the sky, turning down as it droops
      }
    }
    return kind;
  }
  if (bare) {                                         // winter: fine twigs fan out from every branch tip
    const twig = mul(bark, 0.85);
    for (const [tx, ty] of tips) for (let k = 0; k < 3; k++) {
      const a = Math.PI / 2 + (k - 1) * 0.55 + rng.normal(0, 0.2), ln = rng.uniform(3, 6) * size;
      L.faced(segFacing(tx, ty, tx + Math.cos(a) * ln, ty - Math.sin(a) * ln, 0.5), () => L.line(tx, ty, tx + Math.cos(a) * ln, ty - Math.sin(a) * ln, twig));
    }
    if (snow) for (let j = 0; j < tips.length; j += 2) L.faced([0, -0.8], () => L.px(tips[j][0], tips[j][1] - 1, [236, 240, 248]));   // snow lies on top
    return kind;
  }
  const lr = P.leaf;
  // one colour family per tree; the bundles layered by the light: lower-left (back) first and a notch darker,
  // upper-right (front) last and lighter, so the crown reads as one lit mass
  const base = fcol[rng.integers(fcol.length)], order = tips.map((t, j) => j).sort((a, b) => (tips[a][0] * rlx + tips[a][1] * RY) - (tips[b][0] * rlx + tips[b][1] * RY));
  const tone = new Map(order.map((j, n) => [j, 0.84 + 0.24 * (order.length > 1 ? n / (order.length - 1) : 1)]));
  const placed = [];
  // a crown is one mass: behind the bundles at the tips, a darker body spanning them (bundles on forked branches with sky
  // between read as lollipops - the critic's birch on Y-branches, 24 Nov). Not for the columnar, weeping or bare kinds.
  // (every leafy kind: a willow's locks and a poplar's tufts on bare forks read as lollipops - critic 8 #8; a poplar's mass a
  // column from low on its trunk, as a Lombardy poplar's is; the body reaching past every tip, so no tuft stands on its
  // twig above the crown - critic 8 #8's crowns in crowns, the twisted kind's little trees on top)
  if (tips.length >= 2 && !["pine", "palm"].includes(kind)) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [tx, ty] of tips) { x0 = Math.min(x0, tx); x1 = Math.max(x1, tx); y0 = Math.min(y0, ty); y1 = Math.max(y1, ty); }
    if (kind === "poplar") y1 = Math.max(y1, gy - Ht * 0.3);
    const lr0 = (lr[0] + lr[1]) / 2 * size, spread = x1 - x0;
    if (kind === "poplar") {                          // the column stacked of a few bundles, each a little apart, the top one narrowest
      const rx = Math.max(lr0, Math.min(spread / 2 + lr0 * 0.6, Ht * 0.13)), top = y0 - lr0 * 0.6, n = Math.max(2, Math.round((y1 - top) / (rx * 1.5)));
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; leafBundle(L, (x0 + x1) / 2 + (hash01(trunc(seed) + k, 734) - 0.5) * rx * 0.3, top + (y1 - top) * t, rx * (0.75 + 0.3 * t), (y1 - top) / n * 0.8, C(ramp(base, 0.8)).map((v) => v * 255), { seed: trunc(seed) * 7 + 99 + k }); }
    } else if (spread > lr0 * 1.6 || y1 - y0 > lr0 * 1.6) leafBundle(L, (x0 + x1) / 2, (y0 + y1) / 2 + lr0 * (kind === "weeping" ? 0 : 0.2), Math.max(spread / 2 + lr0 * 0.6, lr0 * 1.1), Math.max(lr0 * 0.8, (y1 - y0) / 2 + lr0 * 0.75), C(ramp(base, 0.8)).map((v) => v * 255), { seed: trunc(seed) * 7 + 99 });
  }
  order.map((j) => [tips[j], j]).forEach(([[tx, ty], j]) => {
    if (kind === "poplar" && tips.length >= 2 && j % 2) return;   // (the column is the body: half its tips' bundles over it, each lit; all of them, small, speckled it)
    const rng = new Rng(Math.abs(trunc(seed)) * 13 + j + 1);   // each bundle its own dice, so the crown's shape is the same whichever side the sun is on
    const c = C(ramp(base, tone.get(j))).map((v) => v * 255);
    let rx = rng.uniform(lr[0], lr[1]) * size * (kind === "poplar" ? 0.6 : 1);
    const ry0 = rng.uniform(0.75, 0.95);
    // an oak with many twigs close together: a bundle at every tip made a chain of equal discs along the crown's edge (a
    // caterpillar). One bundle serves the tips it already covers, and the ones kept differ in size.
    if (kind === "oak") { if (placed.some(([px, py, pr]) => Math.hypot(px - tx, py - ty) < 0.62 * Math.max(pr, rx))) return;
      rx *= 0.85 + 0.45 * hash01(trunc(seed) + j * 5, 733); placed.push([tx, ty, rx]); }
    const ry = rx * (kind === "poplar" ? 1.7 : kind === "acacia" || kind === "twisted" ? 0.55 : ry0);
    leafBundle(L, tx, ty - ry * 0.3, rx, ry, c, { seed: trunc(seed) * 7 + j });
    if (kind === "weeping")                           // trailing strands in loose locks, lit on the sunny side
      for (let k = 0; k < trunc(rx * 2); k++) {
        if (k % 4 === 3 || rng.random() < 0.12) continue;                         // locks of three strands with a gap between, the sky showing through
        const sx = tx - rx + k, lock = Math.floor(k / 4), drop = (5 + 11 * hash01(trunc(seed) + lock * 7 + j, 21) + rng.uniform(-1.5, 1.5) - (k % 4 === 1 ? 0 : 1.5)) * size;
        // each strand a facet on the side it hangs (its facing shifted so the reference light gives the old split exactly)
        const nxs = (k - rx) / rx, n = Math.max(1, Math.round(drop));   // facing out on the side it hangs; lit from a little past the middle
        for (let q = 0; q <= n; q++) L.facetPx(Math.round(sx + (k - rx) * 0.06 * q / n), Math.round(ty + drop * q / n), c, nxs, lock % 2 ? 1.0 : 0.92, lock % 2 ? 0.82 : 0.74, -0.2, -0.0877);
        L.facetPx(sx + (k - rx) * 0.06, ty + drop + 1, c, nxs, 1.3, 1.1, -0.2, -0.0877);   // the tip catches the light
      }
    const crown = (x, y) => [clamp((x + 0.5 - tx) / rx, -1, 1) * 0.8, clamp((y + 0.5 - ty + ry * 0.3) / ry, -1, 1) * 0.8];   // on the crown's dome
    if (blossom && rng.random() < 0.85)
      L.faced(crown, () => { for (let k = 0; k < trunc(rx * 2); k++) L.px(tx + rng.uniform(-rx, rx), ty - ry * 0.3 + rng.uniform(-ry, ry) * 0.8, blossom); });
    if (snow)
      L.faced((x, y) => [crown(x, y)[0], -0.8], () => { for (let k = 0; k < trunc(rx * 1.5); k++) L.px(tx + rng.uniform(-rx * 0.8, rx * 0.8), ty - ry * 0.3 - ry * rng.uniform(0.6, 0.95), [236, 240, 248]); });
  });
  return kind;
}

/* A tree grown like painted examples, in 3D (the forge's trees.py kit; IMAGEGEN.md, Pixel Wanderer TODO 7L): kit is a
 * kind's examples, each read from a painted sheet - its crown's outline and leaf coverage row by row, its wood (what joins
 * the trunk) as pixels with their painted tones, its lobes (middle, half-width, half-height), its tones as value ramps and
 * their shares. A new one: the example nearest the height asked (o.h, px), varied in width, height and lean; built as a
 * thing in the round - the trunk and limbs tubes, each lobe a dome with a scalloped edge (tall ones tapering to a tip, up,
 * or down where the leaves hang), the crown's mass set back behind them, all within the example's own coverage, the
 * nearest surface winning each pixel - then lit as painted (the reference light, upper right): by facing, in shadow where
 * a nearer surface stands toward the light, and the example's tones dealt out by that light in the example's shares.
 * (Stamping the painting's own patches read as "green noise" with no 3D shape - the maker, 12 Dec: copy the shape, light it.)
 * Every pixel its tone on the country's ramp (fol: the season's foliage), its material (leaf, bark), and its facing - drawn
 * neutral with its facing it is lit by rule 9: as painted under the reference light, moved by the hour's sun.
 * o: { h, bark, paleBark (a pale-barked kind's: birch white by default), blossom, snow }. Returns false where it cannot (no examples): the caller draws its own. */
function growTree(L, x, gy, seed, kit, fol, o = {}) {
  if (!kit || !kit.length) return false;
  if (kit[0].paint) return paintTree(L, x, gy, seed, kit, fol, o);
  const rng = new Rng(Math.abs(trunc(seed)) + 77), want = o.h || kit[0].h;
  let E = kit[0]; for (const e of kit) if (Math.abs(e.h - want) < Math.abs(E.h - want)) E = e;
  // (smaller than half its example: grown at half the example's size and then brought down whole, each cell its commonest
  // material and its mean tone and facing - the example's clumps scaled with it, not stamped full size on a small crown)
  const red = Math.max(1, Math.min(6, Math.floor(E.h * 0.5 / want))), scale = want * red / E.h;
  const H = Math.max(6, trunc(E.h * scale * rng.uniform(0.85, 1.12))), sw = scale * rng.uniform(0.82, 1.18), lean = rng.uniform(-0.12, 0.12);
  const W = trunc(E.w * sw * 1.3) + 16, cx = W / 2, sy = H / E.h, N = W * H;
  const T = new Int16Array(N).fill(-1), M = new Uint8Array(N), FX = new Float32Array(N), FY = new Float32Array(N);   // tone, material (1 leaf, 2 bark), facing
  const Z = new Float32Array(N).fill(-1e9), NZ = new Float32Array(N);   // the surface's nearness (px toward the eye) and its normal's z
  const gx = (ex, ey) => cx + ex * sw + lean * (H - ey * sy);           // the example's point (ex from its trunk, ey from its top) here
  // The trunk and limbs as round things: each of the example's wood pixels covers its whole cell here (one pixel a row
  // stretched left specks), then each pixel's round from the run it lies in - across a row where the wood is narrower that
  // way (a trunk, a rising limb), down a column where it is narrower so (a level limb) - its surface that far toward us.
  const WM = new Uint8Array(N), WT = new Int8Array(N);                 // (and its painted tone: the bark's furrows)
  for (let k = 0; k + 2 < E.wood.length; k += 3) { const ex = E.wood[k], ey = E.wood[k + 1];
    const xa = Math.floor(gx(ex, ey)), xb = Math.max(xa, Math.ceil(gx(ex + 1, ey)) - 1), ya = Math.floor(ey * sy), yb = Math.max(ya, Math.ceil((ey + 1) * sy) - 1);
    for (let y = ya; y <= yb && y < H; y++) for (let xx = xa; xx <= xb; xx++) if (y >= 0 && xx >= 0 && xx < W) { WM[y * W + xx] = 1; WT[y * W + xx] = E.wood[k + 2]; } }
  const runOf = (i, step, lim) => { let a = 0, b = 0; while (lim(i, -(a + 1)) && WM[i - step * (a + 1)]) a++; while (lim(i, b + 1) && WM[i + step * (b + 1)]) b++; return [a, b]; };
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) { const i = y * W + xx; if (!WM[i]) continue;
    const [ra, rb] = runOf(i, 1, (_, d) => xx + d >= 0 && xx + d < W), [ca, cb] = runOf(i, W, (_, d) => y + d >= 0 && y + d < H);
    const across = ra + rb <= ca + cb, a = across ? ra : ca, b = across ? rb : cb, hw = (a + b + 1) / 2, u = clamp((a + 0.5 - hw) / hw, -0.95, 0.95), nz = Math.sqrt(1 - u * u);
    M[i] = 2; FX[i] = across ? u : 0; FY[i] = across ? 0 : u; NZ[i] = nz; Z[i] = nz * hw; }
  // The crown as lobes in 3D (the maker, 12 Dec: the stamped patches read as "green noise" with no 3D shape): each of the
  // example's lobes, moved a little and sized a little, a dome - an ellipsoid its own half-width and half-height, its edge
  // scalloped by leaves, a tall one narrowing to its tip (up, or down where the leaves hang in strands: a willow) - standing
  // as far toward us as the crown's own round puts it there (some behind the trunk); the nearest surface wins each pixel.
  const top = E.top * sy, bot = E.bot * sy, ccy = (top + bot) / 2, ch = Math.max(2, (bot - top) / 2);
  let cw = 2; for (const p of E.prof) if (p) cw = Math.max(cw, Math.max(-p[0], p[1]) * sw);
  const hang = (E.run || 1) > 1.25;
  // under the lobes, the crown's own mass where the example has leaf (its coverage, through the same warp): a dome set back
  // behind the lobes, so what shows between them is the crown in their shadow, not sky
  // (whether the example has leaf at the point the warp takes (xx, y) back to, within tol of its pixels)
  const covAt = (xx, y, tol) => { const ey = Math.min(E.h - 1, Math.floor(y / sy)), c = E.cov && E.cov[ey]; if (!E.cov) return true; if (!c) return false;
    const ex = (xx + 0.5 - cx - lean * (H - y)) / sw, t = 0.5 + tol / Math.max(0.5, sw);
    for (let k = 0; k < c.length; k += 2) if (ex >= c[k] - t && ex <= c[k + 1] + t) return true; return false; };
  for (let y = 0; y < H; y++) { if (!E.cov || !E.cov[Math.min(E.h - 1, Math.floor(y / sy))]) continue;
    for (let xx = 0; xx < W; xx++) { if (!covAt(xx, y, 0)) continue;
      const u = (xx + 0.5 - cx) / cw, v = (y + 0.5 - ccy) / ch, nz = Math.sqrt(Math.max(0.05, 1 - u * u - v * v)), n = Math.hypot(u, v, nz), zs = (nz - 1) * cw * 0.6, i = y * W + xx;
      if (zs <= Z[i]) continue; M[i] = 1; Z[i] = zs; FX[i] = u / n; FY[i] = v / n; NZ[i] = nz / n; } }
  const LB = new Uint8Array(N), LO = new Float32Array(N), ST = new Uint8Array(N);   // (a lobe's surface, not the mass under them; its own tone; a strand's lock)
  // A clump of leaves is a cushion, not a ball (the maker, 12 Dec: balls read as truffula trees): its face nearly flat toward
  // us, turning only at its rim - so it is painted as the oak in the sheet is, a lit band along its top, a flat middle, a
  // dark band under it where it turns away - three marks, as Sargent paints a pearl, not a smooth ring of gradient. Where
  // leaves hang (a willow) the clump's lower half falls as a curtain of strands in locks, each lock its own length.
  const lobe = (lx, ly, rx, ry) => {
    const d2 = ((lx - cx) / cw) ** 2 + ((ly - ccy) / ch) ** 2, z0 = (rng.random() < 0.28 ? -1 : 1) * Math.sqrt(Math.max(0, 1 - d2)) * cw * 0.7 * rng.uniform(0.5, 1);
    const tip = clamp((ry / rx - 0.9) * 1.5, 0, 0.7), bumps = Math.max(4, Math.round(Math.PI * (rx + ry) / 4)), ph = rng.uniform(0, 6.28), rr = Math.min(rx, ry);
    const own = rng.normal(0, 0.05), ls = rng.integers(1 << 20), P = 2.6, yEnd = hang ? ly + ry * 2.6 : ly + ry;
    for (let y = Math.floor(ly - ry - 1); y <= Math.ceil(yEnd + 1); y++) for (let xx = Math.floor(lx - rx - 1); xx <= Math.ceil(lx + rx + 1); xx++) {
      if (y < 0 || y >= H || xx < 0 || xx >= W) continue;
      if (!covAt(xx, y, 2.5)) continue;                                 // (the painting's own edge and its holes, a birch's air - loosely: a clump cut straight by the outline read as a cut)
      const v = (y + 0.5 - ly) / ry, narrow = 1 - tip * Math.max(0, hang ? 0 : -v), u = (xx + 0.5 - lx) / (rx * Math.max(0.15, narrow));
      let nx, ny, nz, zs, st = 0;
      if (hang && v > 0) {                                              // a strand: round across the curtain, its lock's length
        // (a real willow's curtain: long, fine, uneven, the limbs seen through it where a lock is short - photo, references/photos/tree-willow)
        const lock = Math.floor((xx - Math.floor(lx - rx)) / 2), hl = hash01(lock * 31 + ls, 4251), len = 0.7 + 2.0 * hl - (hash01(xx * 17 + ls, 4252) < 0.35 ? 0.25 : 0);
        if (Math.abs(u) > 1 || v > len || (v > 0.5 && hl < 0.12)) continue;
        nx = u * 0.9; ny = 0.15; nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny)); zs = z0 + rr * nz * 0.8 - v; st = 1 + (hash01(lock * 7 + ls, 4253) * 3 | 0);
      } else {
        const e = 1 + 0.05 * Math.sin(Math.atan2(v, u) * bumps + ph), au = Math.abs(u) / e, av = Math.abs(v) / e, d = (au ** P + av ** P) ** (1 / P); if (d > 1) continue;
        const gu = Math.sign(u) * au ** (P - 1), gv = Math.sign(v) * av ** (P - 1), gn = Math.hypot(gu, gv) || 1, t = d ** 2.2;   // (the rim's turn)
        nx = gu / gn * t; ny = gv / gn * t; nz = Math.sqrt(Math.max(0, 1 - t * t)); zs = z0 + rr * Math.sqrt(1 - d ** 4); }
      const i = y * W + xx; if (zs <= Z[i]) continue;
      M[i] = 1; LB[i] = 1; Z[i] = zs; FX[i] = nx; FY[i] = ny; NZ[i] = nz; LO[i] = own; ST[i] = st; } };
  const LS = E.lobes || [];
  // the lobes as big as the painting's, which cover its crown between them (each lit cap's watershed region is smaller
  // than the lobe it tops): their areas brought to the crown's
  let area = 0, sum = 0; for (let i = 0; i < N; i++) if (M[i] === 1) area++; for (const l of LS) sum += Math.PI * l[2] * sw * l[3] * sy;
  const kz = sum ? clamp(Math.sqrt(area / sum), 1, E.run > 1.05 ? 1.3 : 1.5) : 1;   // (no more: a cypress is many small flames, not a few big ones - the rest fill in below)
  for (const l of LS) { if (rng.random() < 0.08) continue;
    const f = kz * rng.uniform(0.85, 1.15), ey = l[1] + rng.normal(0, 0.3) * l[3];
    lobe(gx(l[0] + rng.normal(0, 0.3) * l[2], ey), ey * sy, Math.max(1.2, l[2] * sw * f), Math.max(1.2, l[3] * sy * f)); }
  // and wherever the crown is still bare of lobes, more of them, each the shape of one of the example's own (its painting
  // has lobes over all its crown: the few round its highlights left the mass showing in broad smooth patches)
  // (only into a hole a lobe wide: the narrow dark gaps between lobes are the painting's too, the limbs seen through them)
  if (LS.length) for (let k = 0; k < 600; k++) { const xx = rng.integers(W), y = rng.integers(H), i = y * W + xx; if (M[i] !== 1 || LB[i]) continue;
    const l = LS[rng.integers(LS.length)], f = kz * rng.uniform(0.8, 1.1), rx = Math.max(1.2, l[2] * sw * f), ry = Math.max(1.2, l[3] * sy * f);
    let n = 0, bare = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const X = Math.round(xx + a * rx / 2.5), Y = Math.round(y + b * ry / 2.5); if (X < 0 || X >= W || Y < 0 || Y >= H) continue; const j = Y * W + X; if (M[j] === 1) { n++; if (!LB[j]) bare++; } }
    if (n && bare / n > 0.6) lobe(xx + 0.5, y + 0.5, rx, ry); }
  // Lit as painted (the reference light, upper right and toward us): each pixel by its facing, in shadow where a nearer
  // surface stands between it and the light (a lobe's base under the lobes over it, the limbs inside the crown), the
  // crown's far side a little darker; then the example's own tones dealt out by that light in the example's own shares,
  // so the tree is as dark and as light as its painting (each material its own).
  const LX = 0.5, LY = -0.6, LZ = 0.62, LL = Math.hypot(LX, LY, LZ), sx = LX / Math.hypot(LX, LY), syl = LY / Math.hypot(LX, LY), rise = LZ / Math.hypot(LX, LY);
  let zmin = 1e9, zmax = -1e9; for (let i = 0; i < N; i++) if (M[i]) { zmin = Math.min(zmin, Z[i]); zmax = Math.max(zmax, Z[i]); }
  const val = new Float32Array(N), DM = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) { const i = y * W + xx; if (!M[i]) continue;
    // (a clump's rim lit from nearer overhead than the trunk: the painter's lit band runs along each clump's whole top)
    let lam = LB[i] ? Math.max(0, FX[i] * 0.33 - FY[i] * 0.85 + NZ[i] * 0.41) : Math.max(0, (FX[i] * LX + FY[i] * LY + NZ[i] * LZ) / LL);
    let sh = 0; for (let s = 1; s <= 10; s++) { const a = Math.round(xx + sx * s), b = Math.round(y + syl * s); if (a < 0 || a >= W || b < 0) break;
      const j = b * W + a; if (M[j] && Z[j] > Z[i] + rise * s + 0.5) { sh = 1 - (s - 1) / 14; break; } }
    if (M[i] === 2) lam = 0.45 * lam + 0.55 * WT[i] / Math.max(1, E.bark.length - 1);   // (the bark's furrows as painted, on its round)
    // each clump its own tone, and its leaves in small strokes a step lighter or darker
    // (the big form first, as a real oak reads: the whole crown one dome, lit over its top and shaded under it, each clump
    // only a smaller turn on it - lit alike wherever they stood, the clumps read as a heap of balls; references/photos/tree-oak)
    if (M[i] === 1) { const u = (xx + 0.5 - cx) / cw, v = (y + 0.5 - ccy) / ch, cz = Math.sqrt(Math.max(0, 1 - Math.min(1, u * u + v * v)));
      // Big shapes of light and dark first, the clumps stated only where they matter (Albala: "paint the large shapes of
      // light and dark that the leaves create"; lost and found edges): the crown's dome gives the light mass and the
      // shadow mass; a clump's own turn shows strongly only near the turn between them, and faintly inside either -
      // there the clumps merge into one flat light or one flat shadow, as painters' trees do
      const D = Math.max(0, (u * LX + v * LY + cz * LZ) / LL), wgt = 0.12 + 0.55 * Math.exp(-(((D - 0.5) / 0.16) ** 2));
      DM[i] = D; lam = D + wgt * (lam - 0.55); }
    if (ST[i]) lam += [0, -0.05, 0.03, 0.11][ST[i]] + LO[i];   // (a willow's locks, each its own tone)
    else if (LB[i]) { const vert = (E.run || 1) > 1.05, cwid = vert ? 2 : 3, chgt = vert ? 3 : 2, row = Math.floor(y / chgt);   // leaves in small strokes, the painting's grain (upright in a poplar)
      lam += LO[i] + 0.08 * (hash01(Math.floor((xx + row * 2) / cwid) * 131 + row, trunc(seed) + 4247) - 0.5); }
    val[i] = (0.25 + 0.75 * lam) * (1 - (M[i] === 1 ? 0.35 : 0.6) * sh) * (0.8 + 0.2 * (Z[i] - zmin) / Math.max(1, zmax - zmin)) * (M[i] === 1 && !LB[i] ? 0.5 + 0.35 * DM[i] : 1); }   // (the gaps between clumps dark in the shadow mass, lost in the light)   // (the mass under the lobes in their shade)
  for (const [m, freq, nt] of [[1, E.lfreq, E.leaf.length], [2, E.bfreq, E.bark.length]]) {
    const idx = []; for (let i = 0; i < N; i++) if (M[i] === m) idx.push(i); if (!idx.length) continue;
    idx.sort((p, q) => val[p] - val[q]); const fr = freq && freq.length === nt ? freq : new Array(nt).fill(1 / nt), tot = fr.reduce((a, b) => a + b, 0) || 1;
    let t = 0, cum = fr[0] / tot; idx.forEach((i, k) => { while (t < nt - 1 && (k + 0.5) / idx.length > cum) cum += fr[++t] / tot; T[i] = t; }); }
  for (let i = 0; i < N; i++) { FX[i] *= 0.8; FY[i] *= 0.8; }
  if (red > 1) return drawGrown(L, x, gy, seed, E, fol, o, rng, ...reduceGrown(T, M, FX, FY, W, H, red));
  return drawGrown(L, x, gy, seed, E, fol, o, rng, T, M, FX, FY, W, H);
}
/* A tree drawn as Gemini painted it, pixel for pixel (the maker, 12 Dec: the grown ones "still don't look as good as the Gemini
 * ones ... just match them 1 to 1"): one of the kind's painted examples, chosen by the tree's seed, brought down to the
 * height asked (never up) a cell at a time - each cell its commonest material and tone, a lone pixel joined - its
 * trunk on x. Its tones stay the painting's, on the country's season's ramp; its facings are those of the thing in the
 * round (the crown a dome, the trunk and limbs tubes), so the hour's light still moves over it (rule 9). */
function paintTree(L, x, gy, seed, kit, fol, o) {
  // (one tall enough for the height asked, by the seed among them - a painting is only ever brought down, not up)
  const rng = new Rng(Math.abs(trunc(seed)) + 77), w0 = o.h || kit[0].h, tall = kit.filter((e) => e.h >= w0 * 0.92);
  const pool = tall.length ? tall : [kit.reduce((a, b) => (b.h > a.h ? b : a))], E = pool[rng.integers(pool.length)], want = o.h || E.h;
  const s = Math.min(1, want / E.h), Ws = E.w, Hs = E.h, P = E.paint, F = E.face, pcx = E.pcx != null ? E.pcx : Ws / 2;
  const at = (sx, sy) => { const c = P.charCodeAt(sy * Ws + sx); return c >= 97 ? [1, c - 97] : c >= 65 && c <= 90 ? [2, c - 65] : [0, 0]; };
  // the cells, anchored on the trunk and the foot: cell (x, y) covers the painting from its trunk out and its foot up
  const half = Math.ceil(Math.max(pcx, Ws - pcx) * s) + 1, W = half * 2 + 1, H = Math.max(4, Math.ceil(Hs * s)), N = W * H;
  const T = new Int16Array(N).fill(-1), M = new Uint8Array(N), FX = new Float32Array(N), FY = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
    const ya = Math.floor(Hs - (H - y) / s), yb = Math.max(ya + 1, Math.floor(Hs - (H - y - 1) / s)), xa = Math.floor(pcx + (xx - half - 0.5) / s), xb = Math.max(xa + 1, Math.floor(pcx + (xx - half + 0.5) / s));
    const n = [0, 0, 0], tc = [null, new Int16Array(26), new Int16Array(26)], fs = [0, 0, 0, 0, 0, 0];
    for (let sy = Math.max(0, ya); sy < Math.min(Hs, yb); sy++) for (let sx = Math.max(0, xa); sx < Math.min(Ws, xb); sx++) { const [m, t] = at(sx, sy); n[m]++;
      if (m) { tc[m][t]++; if (F) { const j = (sy * Ws + sx) * 2; fs[m * 2] += (F.charCodeAt(j) - 97) / 7.5 - 1; fs[m * 2 + 1] += (F.charCodeAt(j + 1) - 97) / 7.5 - 1; } } }
    const tot = n[0] + n[1] + n[2]; if (!tot || n[0] * 2 > tot) continue;
    const q = n[2] && n[2] * 2 >= n[1] ? 2 : n[1] ? 1 : 2; let best = 0; for (let v = 1; v < 26; v++) if (tc[q][v] > tc[q][best]) best = v;
    const i = y * W + xx; M[i] = q; T[i] = best; if (F) { FX[i] = fs[q * 2] / n[q] * 0.8; FY[i] = fs[q * 2 + 1] / n[q] * 0.8; } }
  if (F) return drawGrown(L, x, gy, seed, E, fol, o, rng, T, M, FX, FY, W, H);   // (each pixel's facing as the forge found it: its clump's, its limb's)
  // facings: the crown a dome over its leaf, the trunk and limbs round across their narrow way
  let t0 = H, t1 = -1, l0 = W, l1 = -1; for (let i = 0; i < N; i++) if (M[i] === 1) { const y = (i / W) | 0, xx = i % W; t0 = Math.min(t0, y); t1 = Math.max(t1, y); l0 = Math.min(l0, xx); l1 = Math.max(l1, xx); }
  const ccx = (l0 + l1 + 1) / 2, ccy = (t0 + t1 + 1) / 2, rw = Math.max(1, (l1 - l0 + 1) / 2), rh = Math.max(1, (t1 - t0 + 1) / 2);
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) { const i = y * W + xx;
    if (M[i] === 1) { FX[i] = clamp((xx + 0.5 - ccx) / rw, -1, 1) * 0.8; FY[i] = clamp((y + 0.5 - ccy) / rh, -1, 1) * 0.8; }
    else if (M[i] === 2) { let a = 0, b = 0; while (xx - a - 1 >= 0 && M[i - a - 1] === 2) a++; while (xx + b + 1 < W && M[i + b + 1] === 2) b++;
      const hw = (a + b + 1) / 2; FX[i] = clamp((a + 0.5 - hw) / hw, -0.95, 0.95) * 0.8; } }
  return drawGrown(L, x, gy, seed, E, fol, o, rng, T, M, FX, FY, W, H);
}
function reduceGrown(T, M, FX, FY, W, H, k) {
  const w = Math.ceil(W / k), h = Math.ceil(H / k), t = new Int16Array(w * h).fill(-1), m = new Uint8Array(w * h), fx = new Float32Array(w * h), fy = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = [0, 0, 0], tc = [new Int16Array(16), new Int16Array(16), new Int16Array(16)], ax = [0, 0, 0], ay = [0, 0, 0];   // (anchored at the foot: the bottom row of cells ends on the tree's last row)
    for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) { const yy = H - h * k + y * k + b, xx = x * k + a; if (yy < 0 || xx >= W) continue;
      const i = yy * W + xx, q = M[i]; n[q]++; if (q) { tc[q][clamp(T[i], 0, 15)]++; ax[q] += FX[i]; ay[q] += FY[i]; } }
    const q = n[2] * 2 >= n[1] && n[2] ? 2 : n[1] ? 1 : 0;   // (the trunk kept where it is a cell's half: a small tree still stands on one)
    if (!q || n[0] > k * k * 0.6) continue;
    let best = 0; for (let v = 1; v < 16; v++) if (tc[q][v] > tc[q][best]) best = v;   // (its commonest tone: a mean of a lit cap and a dark gap is a flat middle)
    const j = y * w + x; m[j] = q; t[j] = best; fx[j] = ax[q] / n[q]; fy[j] = ay[q] / n[q];
  }
  return [t, m, fx, fy, w, h];
}
function drawGrown(L, x, gy, seed, E, fol, o, rng, T, M, FX, FY, W, H) {
  const cx = W / 2, nl = E.leaf.length;
  const base = jitter(fol[rng.integers(fol.length)], rng, 0.05), bark = E.barkCol ? o.paleBark || [226, 222, 212] : jitter(o.bark || [92, 66, 50], rng, 0.08);   // (a pale bark - birch, beech - by its own tones on the birch's white: the sheet's own colour carried the key's pink)
  const x0 = Math.round(x - cx), y0 = Math.round(gy) - H + 1, snow = [236, 240, 248];
  const leafCols = E.leaf.map((k) => ramp(base, k)), barkCols = E.bark.map((k) => ramp(bark, k));
  // lone pixels joined, as a pixel artist cleans a sprite (the land's lint: under 50 a thousand - the grown trees left
  // 68-89, 11 Dec): a cell alone in its material goes; a tone no 4-neighbour shares takes its neighbours' commonest
  for (let pass = 0; pass < 2; pass++) for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) { const i = y * W + xx, m = M[i]; if (!m) continue;
    const nb = [[xx - 1, y], [xx + 1, y], [xx, y - 1], [xx, y + 1]].filter(([a, b]) => a >= 0 && a < W && b >= 0 && b < H && M[b * W + a] === m).map(([a, b]) => T[b * W + a]);
    if (!nb.length) { M[i] = 0; continue; }
    if (nb.includes(T[i])) continue;
    const cnt = {}; let best = nb[0]; for (const v of nb) { cnt[v] = (cnt[v] || 0) + 1; if (cnt[v] > cnt[best]) best = v; } T[i] = best; }
  const draw = (m) => { for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) { const i = y * W + xx; if (M[i] !== m) continue;
    let col = m === 1 ? leafCols[T[i]] : barkCols[clamp(T[i], 0, barkCols.length - 1)];
    if (m === 1 && o.snow && FY[i] < -0.45) col = snow;                                                       // snow lies on what faces the sky
    else if (m === 1 && o.blossom && T[i] >= nl - 2 && hash01(trunc(seed) * 31 + i, 4244) < 0.3) col = o.blossom;   // in flower: on the lit caps
    L.faced([FX[i], FY[i]], () => L.px(x0 + xx, y0 + y, col)); } };
  L.material("bark", () => draw(2));
  L.material("leaf", () => draw(1));
  return true;
}

/* Land grown like a painted strip (the forge's hills.py extend, ported; TODO 7L): kl is one receding layer of a country's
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
    // lone pixels joined once, in the strip itself (a painted strip snapped to the grid kept the painter's specks: 60 a
    // thousand in Greenmere's mid land, the lint's cap 50 - 11 Dec): a colour no 4-neighbour shares takes their commonest
    const P0 = kl._px, w0 = kl.w, h0 = kl.h;
    for (let pass = 0; pass < 2; pass++) for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) { const i = y * w0 + x, v = P0[i]; if (!v) continue;
      const nb = []; if (x > 0) nb.push(P0[i - 1]); if (x < w0 - 1) nb.push(P0[i + 1]); if (y > 0) nb.push(P0[i - w0]); if (y < h0 - 1) nb.push(P0[i + w0]);
      const own = nb.filter((q) => q); if (!own.length || own.includes(v)) continue;
      const cnt = {}; let best = own[0]; for (const q of own) { cnt[q] = (cnt[q] || 0) + 1; if (cnt[q] > cnt[best]) best = q; } P0[i] = best; } }
  const Ws = kl.w, Hs = kl.h, P = kl._px, pal = kl.pal, OV = QUILT_OV;
  const colOf = (sx, y) => P[y * Ws + sx];
  // the things painted whole in the strip - a farm, a spire (anything built: QUILT_WHOLE) - never cut by a seam: their
  // columns, joined across gaps of 3 and 2 wider each way, kept out of every run's ends (TODO 7L.2)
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
    // the hill's rise across, from its broad form (its every nick, column by column, lit the land in vertical stripes: 11 Dec)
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
const CAP_HEIGHT = { dome: 0.55, cone: 0.9, plate: 0.22, funnel: 0.45, bell: 0.75, parasol: 0.3, puffball: 0.9 };

function genMushroom(L, x, gy, seed, palette, o = {}) {
  const rng = new Rng(Math.abs(trunc(seed)));
  const size = o.size || 1.0;
  const n = o.cluster || rng.choice([1, 1, 1, 2, 3, 4]);
  const shape = rng.choice(CAP_SHAPES);
  const baseCol = jitter(palette[rng.integers(palette.length)], rng, 0.1);
  for (let k = 0; k < n; k++) {
    const s = size * (k === 0 ? 1.0 : rng.uniform(0.35, 0.7));
    const mx = x + (k === 0 ? 0 : rng.uniform(-14, 14) * size);
    oneMushroom(L, mx, gy, rng, shape, baseCol, s, !!o.glow, !!o.frost);
  }
  return shape;
}

function capWidth(shape, f, rows, r) {
  switch (shape) {
    case "dome": case "puffball": return Math.sqrt(f * (2 - f));
    case "cone": return f;
    case "plate": case "parasol": return Math.sqrt(f);
    case "funnel": return r < rows - 1 ? 0.45 + 0.55 * (1 - f) ** 0.6 : 1;
    default: return Math.min(1, f ** 0.6 * 1.05);      // bell
  }
}

function oneMushroom(L, x, gy, rng, shape, col, s, glow, frost) {
  const h = rng.uniform(8, 26) * s;
  const capw = rng.uniform(5, 13) * s * (shape === "plate" || shape === "parasol" ? 1.5 : 1);
  const stem = rng.choice([[232, 222, 206], [210, 196, 186], [196, 170, 150], [236, 230, 240]]);
  const sw = Math.max(1, capw * rng.uniform(0.12, 0.24));
  const curve = rng.uniform(-0.35, 0.35) * h;
  const m = trunc(h) + 1;
  let tx = x, ty = gy;
  // every part records the shape it is: the stem a cylinder (its shaded side a facet, so it turns with the
  // light), the cap a dome by facets, the gills its underside, the frost on its top
  for (let j = 0; j < m; j++) {
    const t = m === 1 ? 0 : j / (m - 1);
    const px = x + curve * Math.sin(Math.PI * t / 2), py = gy - h * t;
    L.faced(cylAt(px, sw + 0.5), () => L.rect(px - sw, py, px + sw + 1, py + 1, stem));
    L.facetPx(px - sw, py, stem, -0.85, 1.0, 0.78, 0);
    tx = px; ty = py;
  }
  if (rng.random() < 0.35 && h >= 14 && sw >= 1.5) {   // a ring on the stem: a skirt hanging from it, lit on its top, the stem shaded
    // under it (a flat bar one pixel wider than the stem, darker, read as a band cut across it: the maker's photo, 28 Nov; too
    // small to show as a skirt, none)
    const ry = Math.round(gy - h * 0.7), rx = x + curve * Math.sin(Math.PI * 0.35);
    L.faced(cylAt(rx, sw + 1), () => L.rect(rx - sw - 0.5, ry, rx + sw + 1.5, ry + 1, ramp(stem, 1.08)));
    L.faced(cylAt(rx, sw + 1.5), () => L.rect(rx - sw - 1, ry + 1, rx + sw + 2, ry + 2, stem));
    L.occluded(0.4, () => L.faced(cylAt(rx, sw + 0.5), () => L.rect(rx - sw, ry + 2, rx + sw + 1, ry + 3, stem)));   // (shut in under it)
  }
  const rows = trunc(Math.max(2, CAP_HEIGHT[shape] * capw));
  for (let r = 0; r < rows; r++) {
    const f = (r + 1) / rows;
    const w = shape === "funnel" ? capw * (0.25 + 0.75 * (1 - f)) : capWidth(shape, f, rows, r) * capw, yrow = ty - rows + r, top = f < 0.35;
    for (let px = Math.round(tx - w); px < Math.round(tx + w + 1); px++) {
      const u = clamp((px + 0.5 - tx) / Math.max(1, w), -1, 1);
      L.facet3Px(px, yrow, col, u * 0.9, 1.18, top ? 1.1 : 1.0, 0.84, 0.35, -0.45, top ? -0.75 : -0.3 + 0.3 * f);   // lit toward the light, shaded away, the crown brightest
    }
  }
  // each row's half-width as drawn: the gills under the bottom row, the margin (where a rim lies) the widest row - a funnel's
  // is its top (both at the full width under a funnel's narrow foot hung a bar in the air either side: the maker's photo, 28 Nov)
  const rowW = (r) => { const f = (r + 1) / rows; return shape === "funnel" ? capw * (0.25 + 0.75 * (1 - f)) : capWidth(shape, f, rows, r) * capw; };
  let mr = rows - 1; for (let r = 0; r < rows; r++) if (rowW(r) > rowW(mr) + 0.01) mr = r;
  const gw = Math.round(rowW(rows - 1)), mw = Math.round(rowW(mr)), my = ty - rows + mr;
  if (shape !== "puffball") L.faced((px) => [clamp((px + 0.5 - tx) / Math.max(1, gw), -1, 1) * 0.5, 0.8], () => {   // gills: the cap's underside
    L.occluded(0.45, () => L.rect(tx - gw, ty, tx + gw + 1, ty + 1, col));   // (shut in under the cap: the sky's light, not a darker paint)
    L.occluded(0.7, () => { for (let gx = -gw; gx < gw; gx += 4) { L.px(tx + gx, ty, col); L.px(tx + gx + 1, ty, col); } });   // the gills' gaps deeper, in pairs (no lone pixels)
  });
  const pattern = rng.choice(["spots", "spots", "stripes", "rim", "speckle", "plain"]);
  const pc = rng.choice([[250, 244, 232], [255, 220, 140], [180, 250, 240], [250, 170, 210], mul(col, 0.6)]);
  const dome = capAt(tx, ty - rows + 1, capw);         // (marks on the cap lie on its dome)
  L.faced(dome, () => {
    if (pattern === "spots" || pattern === "speckle") {
      for (let k = 0; k < trunc(capw * (pattern === "spots" ? 0.8 : 2)); k++) {
        const sx = tx + rng.uniform(-capw * 0.85, capw * 0.85), sy = ty - rng.uniform(1, rows - 0.5);
        if (L.alphaAt(sx, sy) > 0) {
          L.px(sx, sy, pc, glow);
          L.px(sx + 1, sy, pc, glow);                  // every spot and fleck two wide: a cluster, never a lone pixel
        }
      }
    } else if (pattern === "stripes") {
      for (let k = trunc(-capw); k <= trunc(capw); k += 3) for (let r = 0; r < rows; r++) L.px(tx + k * (r + 1) / rows, ty - rows + r, pc, glow);
    } else if (pattern === "rim") {                      // a pale margin: the edge of the cap's widest row, in from its tips, broken
      // where the gills meet it, and a pixel up the cap at either end (a ruler line the cap's whole width, glowing under a cap
      // the night had made black, floated as a bar in the air: the maker's photo, 28 Nov)
      for (let px = Math.round(tx) - mw + 1; px <= Math.round(tx) + mw - 1; px++) if (posmod(px - Math.round(tx) + mw, 6) < 4) L.px(px, my, pc, glow);
      if (mr > 0) for (const ex of [Math.round(tx) - mw + 1, Math.round(tx) + mw - 1]) if (L.alphaAt(ex, my - 1) > 0) L.px(ex, my - 1, pc, glow);
    }
  });
  if (frost) L.faced([0, -0.8], () => L.rect(tx - capw * 0.8, ty - rows, tx + capw * 0.8 + 1, ty - rows + 2, [236, 240, 250]));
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
  const solid = (cx, y0, y1, hw, col, round = false) => { for (let y = y0; y < y1; y++) for (let dx = -hw; dx <= hw; dx++)
    L.facet3Px(cx + dx, y, col, hw ? (round ? dx / (hw + 0.5) : dx <= -hw + (hw > 3 ? 1 : 0) ? -0.9 : dx >= hw - (hw > 3 ? 1 : 0) ? 0.9 : 0) : 0, 1.16, 1.0, 0.74, 0.5, -0.5); };
  const cap = (cx, y, hw, col) => L.faced([0, -0.8], () => L.rect(cx - hw, y, cx + hw + 1, y + 1, mul(col, 1.12)));   // a top face, one row of it seen
  const under = (cx, y, hw, col) => L.rect(cx - hw, y, cx + hw + 1, y + 1, mul(col, 0.62));                             // the shade under an overhang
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
    solid(x, gy - h, gy, hw, bark, true);
    for (let k = -hw + 2; k < hw; k += 3) L.rect(x + k, gy - h + 2, x + k + 1, gy - 1, mul(bark, 0.8));   // furrows
    solid(x - hw - 1, gy - 2, gy, 1, bark); solid(x + hw + 1, gy - 2, gy, 1, bark); L.px(x - hw - 3, gy - 1, bark); L.px(x + hw + 3, gy - 1, bark);
    L.faced([0, -0.8], () => { L.rect(x - hw, gy - h - 1, x + hw + 1, gy - h + 1, [196, 166, 124]); L.rect(x - hw + 2, gy - h, x + hw - 1, gy - h + 1, [172, 140, 100]); });
    top = gy - h - 1; tw = hw - 1;
  } else if (base === "column") {                        // a fluted drum on its footing, whole or broken off
    const h = n(rng.integers(10, 19)), hw = n(4), whole = rng.random() < 0.5;
    solid(x, gy - 2, gy, hw + 2, mat); cap(x, gy - 2, hw + 2, mat);
    solid(x, gy - h, gy - 2, hw, mat, true);
    for (let k = -hw + 1; k < hw; k += 2) L.rect(x + k, gy - h + 1, x + k + 1, gy - 2, mul(mat, 0.84));
    top = gy - h;
    if (whole) { under(x, top, hw, mat); solid(x, top - 2, top, hw + 1, mat); cap(x, top - 2, hw + 1, mat); top -= 2; tw = hw + 1; }
    else { for (let dx = -hw; dx <= hw; dx++) { const j = Math.round(hash01(seed + dx, 2) * 2 + (dx < 0 ? 1 : 0));
        if (j) solid(x + dx, top - j, top, 0, mul(mat, dx < 0 ? 0.8 : 1)); } cap(x, top, hw - 1, mat); tw = hw - 1; }
  } else if (base === "altar") {                         // a table of stone: two piers and a slab over the dark between them
    const hw = n(rng.integers(9, 13)), h = n(rng.integers(5, 8));
    L.rect(x - hw + 3, gy - h, x + hw - 2, gy, mul(mat, 0.5));
    solid(x - hw + 2, gy - h, gy, 2, mat); solid(x + hw - 2, gy - h, gy, 2, mat);
    solid(x, gy - h - 3, gy - h, hw + 1, mat); cap(x, gy - h - 3, hw + 1, mat); under(x, gy - h, hw - 3, mat);
    top = gy - h - 3; tw = hw + 1;
  } else {                                               // a cairn: round stones stacked, each smaller
    const k = rng.integers(3, 6); let rx = n(8);
    for (let j = 0; j < k; j++) {
      const ry = Math.max(2, n(2.4 - j * 0.15)), ox = rng.integers(-1, 2);
      blob(L, x + ox, top - ry, rx, ry, mul(mat, rng.uniform(0.86, 1.1)), { seed: seed + j * 13, rough: 0.12 });
      top -= ry * 2 - 1; rx = Math.max(2, rx - rng.integers(1, 3));
    }
    top += 1; tw = rx;
  }
  if (base === "pedestal" || base === "altar" || base === "column") {   // runes cut in it, faintly lit: one row, on the stone
    const ry = base === "column" ? gy - 5 : base === "altar" ? top + 1 : gy - 2, hw = base === "column" ? n(3) : base === "altar" ? tw - 2 : n(6);
    for (let dx = -hw; dx <= hw; dx++) if (hash01(seed * 31 + dx, 5) > 0.5 && L.alphaAt(x + dx, ry) > 0.5) L.px(x + dx, ry, glow, 0.5);
  }
  if (rng.random() < 0.6) {                              // moss: on the stone itself, low down and on its ledges, in clusters
    const moss = [86, 134, 70], m2 = [66, 108, 58];
    for (let k = rng.integers(3, 7); k > 0; k--) {
      const mx = x + rng.integers(-tw - 4, tw + 5), my = gy - 1 - Math.floor(rng.random() ** 2 * (gy - top));
      for (const [ax, ay, c] of [[0, 0, moss], [1, 0, moss], [0, 1, m2], [-1, 1, m2]]) if (L.alphaAt(mx + ax, my + ay) > 0.5 && my + ay < gy) L.px(mx + ax, my + ay, c);
    }
  }
  let oy = top;                                          // the thing itself: it stands on the stand, or (an orb, a ring) hangs just over it
  if (obj === "orb") {
    const r = Math.min(n(rng.uniform(3, 4.5)), tw + 1);
    L.px(x - 2, oy - 1, mul(omat, 0.8)); L.px(x + 2, oy - 1, mul(omat, 1.1)); L.rect(x - 1, oy - 1, x + 2, oy, omat);   // its cup
    blob(L, x, oy - r - 3, r, r, glow, { seed, rough: 0, tones: [1.3, 1.0, 0.75], emit: true });
    L.px(x + Math.round(r * 0.4), oy - r - 3 - Math.round(r * 0.45), [255, 255, 250], true);
  } else if (obj === "crystal") {
    const k = rng.integers(1, 4);
    for (const j of [1, 2, 0].slice(0, k)) {             // the tall one in the middle, the others leaning out from its foot
      const h = n(rng.integers(j ? 5 : 9, j ? 9 : 14)), ox = j === 0 ? 0 : j === 1 ? -3 : 3;
      for (let r = 0; r < h; r++) { const hw = r < 2 ? 0 : 1, lean = j === 0 ? 0 : Math.round((h - r) * 0.25) * (j === 1 ? -1 : 1);
        for (let dx = -hw; dx <= hw; dx++) L.px(x + ox + lean + dx, oy - h + r, mul(glow, dx < 0 ? 0.62 : dx > 0 ? 1.25 : 0.95), true); }
    }
  } else if (obj === "idol") {                           // a squat figure: legs, a belly, arms folded, a big head with lit eyes
    const h = n(rng.integers(5, 8));
    solid(x, oy - h, oy, 2, omat, true); L.rect(x - 3, oy - h + 2, x + 4, oy - h + 3, mul(omat, 0.8)); L.px(x, oy - 1, mul(omat, 0.55));
    solid(x, oy - h - 5, oy - h, 3, omat, true); cap(x, oy - h - 5, 2, omat);
    L.px(x - 1, oy - h - 3, glow, true); L.px(x + 2, oy - h - 3, glow, true); L.rect(x - 1, oy - h - 1, x + 2, oy - h, mul(omat, 0.55));
  } else if (obj === "ring") {                           // a hoop of stone stood on edge, gems set round it
    const r = n(rng.integers(5, 7));
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const d = Math.hypot(dx, dy); if (d <= r + 0.3 && d >= r - 1.7) L.domePx(x + dx, oy - r - 1 + dy, omat, dx / r, dy / r, 0); }
    for (let j = 0; j < 4; j++) { const a = Math.PI / 4 + j * Math.PI / 2; L.px(x + Math.round(Math.cos(a) * (r - 0.7)), oy - r - 1 + Math.round(Math.sin(a) * (r - 0.7)), glow, true); }
    L.px(x, oy - 2 * r - 1, glow, true);
  } else if (obj === "sword") {                          // driven into it point first: pommel, grip, guard, the blade two tones wide
    const h = n(rng.integers(9, 14));
    L.rect(x, oy - h, x + 1, oy, [226, 230, 238]); L.rect(x + 1, oy - h, x + 2, oy, [150, 158, 176]);
    L.rect(x - 2, oy - h - 1, x + 4, oy - h, omat); L.px(x - 3, oy - h, omat); L.px(x + 4, oy - h, omat);
    L.rect(x, oy - h - 4, x + 2, oy - h - 1, [104, 76, 56]); L.rect(x, oy - h - 5, x + 2, oy - h - 4, glow, true);
  } else if (obj === "bell") {                           // a bell stood on its lip: crown loop, shoulder, the flare, a lit clapper under it
    const h = n(rng.integers(6, 9));
    for (let r = 0; r < h; r++) { const hw = r === 0 ? 1 : r < h - 2 ? 2 + Math.floor(r * 2 / h) : 4; solid(x, oy - h + r - 1, oy - h + r, hw, omat, true); }
    L.rect(x - 4, oy - 1, x + 5, oy, mul(omat, 0.7)); L.px(x, oy - h - 2, omat); L.px(x - 1, oy - h - 3, omat); L.px(x + 1, oy - h - 3, omat); L.px(x, oy - h - 4, omat);
    L.px(x, oy - 1, glow, true);
  } else if (obj === "mask") {                           // a face on a short post: brow, lit eyes, a mouth
    const hw = n(rng.integers(3, 5)), h = hw * 2 + 1;
    solid(x, oy - 2, oy, 0, mul(omat, 0.7)); oy -= 2;
    for (let r = 0; r < h; r++) { const q = r / (h - 1), w = Math.round(hw * (q < 0.5 ? 0.75 + q * 0.5 : 1 - (q - 0.5) * 1.1)); solid(x, oy - h + r, oy - h + r + 1, w, omat, true); }
    const ey = oy - h + Math.round(h * 0.38);
    L.rect(x - hw + 1, ey - 1, x + hw, ey, mul(omat, 0.7));
    L.px(x - Math.ceil(hw / 2), ey, glow, true); L.px(x + Math.ceil(hw / 2), ey, glow, true);
    L.rect(x - 1, oy - 3, x + 2, oy - 2, mul(omat, 0.45));
  } else if (obj === "obelisk") {                        // a needle: square shaft a touch wider at the foot, a point on top, a lit sign down its face
    const h = n(rng.integers(13, 20));
    for (let r = 0; r < h; r++) { const hw = r < 1 ? 0 : r < 3 ? 1 : r > h - 4 ? 3 : 2;
      for (let dx = -hw; dx <= hw; dx++) L.facet3Px(x + dx, oy - h + r, omat, dx < 0 ? -0.9 : dx > 0 ? 0.9 : 0, 1.16, 1.0, 0.72, 0.5, -0.5); }
    for (let k = 0; k < Math.floor((h - 8) / 3); k++) L.px(x, oy - h + 5 + k * 3, glow, true);
  } else if (obj === "tablet") {                         // a stele, round-shouldered, lines of lit writing
    const hw = n(rng.integers(4, 6)), h = hw * 2 + 2;
    solid(x, oy - h + 1, oy, hw, omat); solid(x, oy - h, oy - h + 1, hw - 1, mul(omat, 1.1));
    for (let k = 0; k < Math.floor((h - 3) / 2); k++) { const a = rng.integers(0, 2), b = rng.integers(0, 3);
      L.rect(x - hw + 2 + a, oy - h + 3 + k * 2, x + hw - 1 - b, oy - h + 4 + k * 2, glow, 0.7); }
  } else {                                               // an egg in a nest of twigs
    const r = n(rng.integers(3, 5));
    blob(L, x, oy - Math.round(r * 1.3) - 1, r, r * 1.35, omat, { seed, rough: 0.02 });
    for (let k = 0; k < 3; k++) L.px(x + rng.integers(-r + 1, r), oy - 2 - rng.integers(1, r * 2), glow, 0.8);
    for (let dx = -r - 1; dx <= r + 1; dx++) { L.px(x + dx, oy - 1, (dx + r) % 2 ? [122, 92, 62] : [92, 68, 48]); if (Math.abs(dx) >= r) L.px(x + dx, oy - 2, [106, 80, 54]); }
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
  // whose green flame nothing in the world explained: playtest 2 Dec)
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

/* A puff's tone step (0 shade .. 3 the lit rim) at a pixel of its sphere (dx, dy: from its middle, in radii; alt: how high
 * in the cloud, 0 its base .. 1 its top) lit from side s (-1 the left .. 1 the right, 0 overhead): genCloud's rule, with the
 * light's direction continuous. */
function cloudTone(dx, dy, alt, s) {
  const lx = 0.55 * s, ly = -0.83, ln = Math.hypot(lx, ly) / Math.hypot(0.55, 0.83), d2 = dx * dx + dy * dy;
  const q = (dx * lx + dy * ly) / ln / Math.max(0.35, Math.sqrt(d2));
  let k = d2 > 0.62 && q > 0.35 ? 3 : q > 0.05 ? 2 : q > -0.45 ? 1 : 0;
  if (alt < 0.22 && k > 0) k--; if (alt < 0.08) k = 0; return k;
}
PX.cloudTone = cloudTone; PX.CLOUD_T4 = [0.12, 0.42, 0.74, 1.0];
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
  // four-step shading for the puffy kinds, as in Owlboy's skies: a cool body barely off the sky, a
  // mid tone, the lit side, and a warm highlight rim (lit and shade are white and black when masking)
  const T4 = [0.12, 0.42, 0.74, 1.0].map((t) => [shade[0] + (lit[0] - shade[0]) * t, shade[1] + (lit[1] - shade[1]) * t, shade[2] + (lit[2] - shade[2]) * t].map((v) => v / 255));
  const paint4 = (i, k) => L.set(i, T4[k][0], T4[k][1], T4[k][2]);
  // (congestus: the fair-weather afternoon's towering heap - a tower's body with no anvil; the anvil is the storm's. Drawn
  // with one, a clear summer sky held a mushroom cloud: the critic's only critical, 24 Nov)
  const towerish = kind === "tower" || kind === "congestus";
  if (kind === "cumulus" || towerish) {
    // a cauliflower of round puffs painted from the bottom up; each puff is shaded on its own toward
    // the sun (upper right), so the boundaries between puffs show inside the cloud as lit rims over
    // the shaded flank of the puff below. The base is flat and in shadow.
    const w = rng.uniform(30, 56) * size, base = y, puffs = [];
    const n = !towerish ? rng.integers(14, 20) : rng.integers(32, 42);
    const height = !towerish ? rng.uniform(10, 18) * size : rng.uniform(34, 52) * size;
    for (let k = 0; k < n; k++) {
      let u, hfrac, r;
      if (towerish) {                                   // a heavy broad base, a column nearly as broad climbing from it
        // (it narrowed to under half its width and held few puffs up high, so under its anvil it read as a stem under a
        // cap: the critic's mushroom cloud, 24 Nov)
        hfrac = rng.uniform(0, 1) ** 1.1;
        u = rng.uniform(-1, 1) * (1.0 - 0.36 * hfrac);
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
    // small bumps along the upper rims give the cauliflower edge
    const big = puffs.slice();
    for (const [cx, cy, r] of big) for (let k = 0; k < 3; k++) {
      const a = rng.uniform(Math.PI * 0.15, Math.PI * 0.85);
      puffs.push([cx + Math.cos(a) * r * 0.85, cy - Math.sin(a) * r * 0.8, r * rng.uniform(0.28, 0.42)]);
    }
    puffs.sort((p, q) => (q[1] + q[2]) - (p[1] + p[2]));   // lowest first, so upper puffs overlap them
    if (L.rec) L.rec.cloud = { puffs: puffs.map((p) => [p[0], p[1], p[2]]), base, x, kind };   // (a kit record listening: the puffs, the cloud's own shape)
    let ytop = Infinity;
    for (const p of puffs) ytop = Math.min(ytop, p[1] - p[2]);
    const LX = 0.55 * side, LY = -0.83;                 // toward the light (the sun's side: shaded both ways, blended by where it is)
    for (const [cx, cy, r] of puffs) {
      const xa = Math.max(0, Math.floor(cx - r - 1)), xb = Math.min(Wd - 1, Math.ceil(cx + r + 1));
      const ya = Math.max(0, Math.floor(cy - r - 1)), yb = Math.min(Hd - 1, Math.ceil(cy + r + 1));
      for (let yy = ya; yy <= yb; yy++) {
        if (yy > base) continue;
        for (let xx = xa; xx <= xb; xx++) {
          const dx = (xx - cx) / r, dy = (yy - cy) / r, d2 = dx * dx + dy * dy;
          if (d2 >= 1 + (vnoise2(xx / 4.0, yy / 4.0, seed) - 0.5) * 0.18) continue;
          const q = (dx * LX + dy * LY) / Math.max(0.35, Math.sqrt(d2));          // facing the light, 0 at the terminator
          const alt = clamp((base - yy) / Math.max(1, base - ytop), 0, 1);
          if (L.cloudGeo) { const G = L.cloudGeo, j = yy * Wd + xx; G.dx[j] = dx; G.dy[j] = dy; G.alt[j] = alt; G.on[j] = 1; }   // (its puff's shape here: lit by the light's true side when drawn - cloudTone)
          let k = d2 > 0.62 && q > 0.35 ? 3 : q > 0.05 ? 2 : q > -0.45 ? 1 : 0;
          if (alt < 0.22 && k > 0) k--;                 // the underside is in its own shadow
          if (alt < 0.08) k = 0;
          paint4(yy * Wd + xx, k);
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
      // a ruled grey bar (the critic's "flat strips")
      const bot = y + th * env * (0.2 + 0.45 * vnoise2(xx / 7.0, 2.5, seed + 2)) + (vnoise2(xx / 2.0, 3.5, seed + 3) > 0.72 ? 1 : 0);
      for (let yy = Math.max(0, Math.round(y - crown)); yy <= Math.min(Hd - 1, Math.round(bot)); yy++) {
        // (modelled in four tones as the cumulus are - lit crown, light body, shaded belly, its base - not one flat tone: the
        // critic's "pancakes", 26 Nov)
        const depth = yy - (y - crown), span = Math.max(1, bot - (y - crown)), f = depth / span;
        paint4(yy * Wd + xx, depth < 1.5 ? 3 : f < 0.45 ? 2 : yy >= Math.round(bot) - 0.5 ? 0 : 1);
      }
    }
  } else if (kind === "cirrus") {
    // a veil, not strokes: one feathered band bending along the wind, its thickness swelling and thinning, combed into
    // fibres along its length (a noise stretched along the band), lit where thickest and fading through a broken mid tone
    // into the blue at its edges (combs of parallel ruler-straight streaks read as cartoon speed lines: critic 26 Nov)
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
    // on, thinning out at the patch's edge - cloudlets standing apart read as confetti: critic 26 Nov)
    const pw = Math.min(90.0, rng.uniform(55, 95) * size), ph = Math.min(22.0, rng.uniform(12, 22) * size);
    const ang = rng.uniform(-0.2, 0.2), ca = Math.cos(ang), sa = Math.sin(ang), row = rng.uniform(4, 5.5);
    for (let yy = Math.max(0, trunc(y - ph - 4)); yy <= Math.min(Hd - 1, y + ph + 4); yy++) for (let xx = Math.max(0, trunc(x - pw - 4)); xx <= Math.min(Wd - 1, x + pw + 4); xx++) {
      const u = (xx - x) * ca + (yy - y) * sa, v = -(xx - x) * sa + (yy - y) * ca, env = 1 - (u / pw) ** 2 - (v / ph) ** 2 + (vnoise2(xx / 9, yy / 4, seed + 9) - 0.5) * 0.5;
      if (env > 0.55 || (env > 0.42 && bayer(xx, yy) < (env - 0.42) / 0.13)) paint4(yy * Wd + xx, 0); }   // (the veil only at the patch's heart: spread under it all it read as a flat slab - critic 26 Nov)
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
blob = asLeaves(blob); leafyTree = asLeaves(leafyTree); willow = asLeaves(willow); leafBundle = asLeaves(leafBundle);

/* A lighthouse seen from the side: a small steady glow that flares as the turning beam sweeps toward the viewer,
 * once a period (seconds). phase: something per lighthouse so they do not flash together; a: the beam's own
 * angle when the caller draws the beam (facing the viewer at a quarter turn). */
const beamFlash = (t, period, phase = 0, a = null) => {
  const c = a == null ? Math.cos((t / period + phase * 0.0137) * Math.PI * 2) : Math.sin(a);
  return 0.35 + 0.9 * Math.max(0, c) ** 12;
};

/* Luminosity (what glows is not lit): a pixel's own light as a level, 0 none .. 255 all its own light (a
 * flame). true is 255; a number up to 1 is a fraction (0.4: an ember's dull crust, lit partly by the scene). */
PX.glowLevel = (e) => e === true ? 255 : e === "lamp" ? 254 : !e ? 0 : Math.max(1, Math.min(253, Math.round(e <= 1 ? e * 255 : e)));
/* "lamp" (254): a light that is lit after dusk - a window, a street lamp: its own light by night, plain glass or iron
 * lit by the scene by day (lighting.js; windows glowed at noon). */
/* Facings of common shapes, for Layer.faced (record the true shape as it is drawn). [nx, ny], ny < 0 up.
 * A mound or a lying stone, centre cx, foot row gy, about r across: its sides turn away, its top faces up.
 * An upright cylinder (a post, a stem, a stalk), axis cx, half-width hw: round to each side, facing us in the middle.
 * A cap or lid on something, centre cx, top row y0, half-width hw: its top faces up, its rim us and to each side. */
/* Materials by how glossy they are (Layer.gloss, 0 matte .. 127; lighting.js gives the shine): stone is matte until the
 * rain wets it (1: the lighting reads it as wet * GLOSS.wet); worn and polished metal shines, rust a little; glass and
 * ice most; the wet edge of water between. */
const GLOSS = { stone: 1, brick: 2, wet: 64, metal: 70, rust: 16, glass: 110, ice: 96, water: 104, wetEdge: 56, lacquer: 40 };
// the material each gloss of the kit stands for (materials.js names), so a pixel drawn glossy or as leaves knows what it is
// made of (0, matte, where materials.js is not loaded)
var GLOSS_MAT_IDS = null, LEAF_ID = 0;
function matIds() { if (GLOSS_MAT_IDS || !PX.matId) return; GLOSS_MAT_IDS = {};
  for (const [g, n] of Object.entries({ 1: "stone", 2: "brick", 64: "wet", 70: "metal", 16: "rust", 110: "glass", 96: "ice", 104: "water", 56: "wet edge", 40: "lacquer" })) GLOSS_MAT_IDS[g] = PX.matId(n);
  LEAF_ID = PX.matId("leaf"); }
function MAT_OF_GLOSS(g) { matIds(); return GLOSS_MAT_IDS ? GLOSS_MAT_IDS[g] || 0 : 0; }
function MAT_LEAF() { matIds(); return LEAF_ID; }
/* What rain does to a material that is matte while dry (its gloss byte 1 or 2): how much darker wet (the water filling
 * its pores and surface takes light the dry grains scattered back), and how glossy wet, as a share of a full film of water
 * (GLOSS.wet). Smooth stone, slate, tile, flags and boards hold a film and shine; brick is porous and rough - it soaks the
 * rain up, goes much darker, and keeps only a faint sheen. (Brick shone like a puddle: 25 Nov.) */
/* Wet materials, from what they are (25 Nov; before, hand-set numbers): a surface darkens when water fills its pores - the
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
blob = kitRec("blob", blob); leafBundle = kitRec("leafBundle", leafBundle); limb = kitRec("limb", limb); stampLine = kitRec("stampLine", stampLine);
fillRidge = kitRec("fillRidge", fillRidge); rollingHills = kitRec("rollingHills", rollingHills); leafyTree = kitRec("leafyTree", leafyTree);
farTree = kitRec("farTree", farTree); mushroom = kitRec("mushroom", mushroom); crystal = kitRec("crystal", crystal); willow = kitRec("willow", willow); floatingIsland = kitRec("floatingIsland", floatingIsland);
genTree = kitRec("genTree", genTree); growTree = kitRec("growTree", growTree); quiltLand = kitRec("quiltLand", quiltLand); genMushroom = kitRec("genMushroom", genMushroom); oneMushroom = kitRec("oneMushroom", oneMushroom);
genRelic = kitRec("genRelic", genRelic); genFire = kitRec("genFire", genFire); genCloud = kitRec("genCloud", genCloud); shadeForms = kitRec("shadeForms", shadeForms);
PX.KitRecord = KitRecord;
// what each of the kit's shapes is made of, the least said about its pixels (Layer.madeOf: its leaves, its gloss and any
// material the caller names say more): a tree's wood is bark, a mushroom's flesh fungus, a crystal crystal, a cloud cloud,
// a relic and a floating island stone (every pixel a material: Pixel Wanderer VISTAS-LIFE.md step 0)
const madeOfK = (name, f) => function (L, ...a) { return L && L.madeOf ? L.madeOf(name, () => f.call(this, L, ...a)) : f.call(this, L, ...a); };
genTree = madeOfK("bark", genTree); leafyTree = madeOfK("bark", leafyTree); willow = madeOfK("bark", willow); farTree = madeOfK("bark", farTree);   // (not limb: it draws ferns and reeds too - its caller says)
genMushroom = madeOfK("fungus", genMushroom); oneMushroom = madeOfK("fungus", oneMushroom); mushroom = madeOfK("fungus", mushroom);
crystal = madeOfK("crystal", crystal); genCloud = madeOfK("cloud", genCloud); genRelic = madeOfK("stone", genRelic); floatingIsland = madeOfK("stone", floatingIsland);

/* The engine's own pass on a piece's toned base (px.js setup posts; lighting.js ruleBase): flat shapes given form. */
PX.formPost = (L, post, side) => shadeForms(L, post.seed, post.form, post.near, side);
Object.assign(PX, { treeBare, treeBloom, detailAt, barkDetail, GLOSS, WET, WET_MATS, untint, moundAt, cylAt, capAt, segFacing, ramp, ramp01, beamFlash, limb, rgb2hsv, hsv2rgb,
  posmod, clamp, hash01, hash2, zoneAt, shadeForms, leafBundle, vnoise1, fbm1, vnoise2, fbm2, bayer, smooth1d, lerp, C, mul,
  Rng, strHash, Layer, Ctx, scatter, ridgeTops, fillRidge, leafyTree, farTree, mushroom, crystal, willow,
  floatingIsland, jitter, stampLine, blob, genTree, growTree, quiltLand, quiltPlan, genMushroom, genRelic, genFire, genCloud,
  inPoly, segDist,
});
})(typeof self !== "undefined" ? self : this);
