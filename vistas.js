/* Pixel Wanderer: the vistas (a piece of pixel art that you just walk to arrive at... a scene
 * you can sit on for 5-10 minutes and enjoy... alive and breathing, but beautiful as a static scene as well, memorable
 * and unique each time).
 *
 * A vista is a place on the road (regions.js vistaSpan, world.vistaPlaces). The near trees and the middle hills open,
 * and behind them stands a composed view, made of the same things as the rest of the world: a valley floor on the one
 * ground plane, and painted cards standing on it at their own depths - each moves at its depth's pace, so the picture
 * comes together as the travelers arrive and is whole where they sit. Every card is lit by the scene's own light
 * (its recorded facings), hazed by its depth, and placed by world position.
 *
 * The composition is laid out in screen positions at the moment of sitting: a card at screen x there, at pace p, is at
 * x - (camera - camera at the sit) * p at any other time.
 *
 *   kinds   castle  a crag in the valley with a castle on it, a village at its foot, the river going round
 *           lake    still water to the far shore mirroring the sky and everything standing by it; an island, a sail
 *           tree    one enormous old tree on a rise, far bigger than any other
 *           shroom  the Hollow's great mushroom, its lesser ones beside it, spots glowing after dark
 *           mills   a long ridge across the valley with windmills turning along it, a village under it, fields
 *           stones  a stone circle on a tor, the tor's own rock beside it, a dark tarn at its foot
 *           drowned a round tower leaning in the mere, what is left of its wall, lights over the water after dusk
 *           ice     a keep on its rock in the frozen lake, needles of ice grown round it, snow lying on the ice
 *           cloudsea  three peaks standing out of a slow sea of cloud, a ruin on the nearest
 *           mirror  the salt flat under shallow water, one glass spire and its reflection
 *           caldera the cone, fire in its crown, a thread of lava, its plume in the wind
 *           terraces  paddies stepping up a hill to a pagoda, a waterfall beside them
 *           pithead the old mine, long quiet: the great wheel on its headframe, ivy and moss, a stork on the cold chimney, green hills of spoil
 */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, HORIZON, G0, Rng, hash01 } = PW;
const NEAR = PW.PAR.near, A = G0 + 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
/* The one ground plane: the row a thing at pace p stands on, and how hazed it is. */
const footOf = (p) => Math.round(HORIZON + (A - HORIZON) * p / NEAR);
const hazeOf = (LS, p) => PW.CAM.lens.hazeOf(LS, p);   // (the lens: the air from where a thing at pace p truly stands)
const SIT_X = PW.VISTA.sit;                             // where the clearing's middle is on screen when they sit (world.js)
const MID = PW.VISTA.mid;                               // the valley in the middle land at the sit (the land's own: regions.js openingsOf)

/* ------------------------------------------------------------------ what the cards are painted with */

/* Land with its real form: a surface under topAt(x), painted in broad shapes (never flat), each pixel recording the
 * slope it lies on, so the sun finds the hill's shape (gen.js rollingHills does the same for the layers). */
function land(L, topAt, col, seed, x0 = 0, x1 = L.W) {
  const c = [PW.ramp(col, 1.1), PW.ramp(col, 1.05), col, PW.ramp(col, 0.93)].map((v) => v.map((q) => q / 255));
  for (let x = Math.max(0, x0); x < Math.min(L.W, x1); x++) {
    const top = topAt(x); if (top >= L.H) continue;
    const sl = (topAt(x + 2) - topAt(x - 2)) / 4, hh = L.H - top;
    for (let y = Math.max(0, Math.ceil(top)); y < L.H; y++) {
      const k = y - top, p = PW.fbm2(x / 34, y / 8, seed + 5, 2), v = k < 1.5 ? c[0] : p > 0.6 ? c[1] : p < 0.4 ? c[3] : c[2];
      L.cn = true; L.cnx = clamp(sl * Math.exp(-k / (8 + hh * 0.6)), -0.8, 0.8); L.cny = -0.75 * Math.exp(-k / 6) - 0.1;
      L.set(y * L.W + x, v[0], v[1], v[2]);
    }
  }
  L.cn = false;
}
const sm = (a, b, t) => { const u = clamp((t - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
/* A hill's outline: rising from x0, highest at xp, down again at x1; h high; its own small unevenness. */
const hillTop = (x0, xp, x1, base, h, seed) => (x) => x <= x0 || x >= x1 ? base + 1
  : base - h * (x < xp ? sm(x0, xp, x) : 1 - sm(xp, x1, x)) * (0.86 + 0.28 * PW.fbm1(x / 46, seed + 3, 3)) - 1.5 * PW.fbm1(x / 9, seed + 4, 2);
const trees = (L, topAt, R, season, seed, n, x0, x1, s0, s1) => {
  if (!R.fol) return;
  for (let k = 0; k < n; k++) {
    const x = Math.round(x0 + hash01(k, seed + 6) * (x1 - x0)), y = Math.round(topAt(x)) + 2; if (y >= L.H) continue;
    PW.genTree(L, x, y, seed + k * 131, R.fol, 1, season, { size: s0 + hash01(k, seed + 7) * (s1 - s0) });
  }
};
/* Rock standing up out of the valley: steep-sided, flat-topped, its faces facets (lit to the right of a wandering edge,
 * shaded to the left, as the mountains are: gen.js fillRidge), in strata; grass on the top and the scree. */
function crag(L, cx, base, w, h, seed, rock, grass) {
  const lean = (hash01(seed, 21) - 0.5) * 0.3, TOP = 0.56, g = [PW.ramp(grass, 1.1), grass, PW.ramp(grass, 0.88)], scree = mixc(rock, grass, 0.45);
  const tOf = (x) => clamp((Math.abs((x - cx) / (w / 2) - lean) - TOP) / (1 - TOP), 0, 1);
  const topAt = (x) => { const t = tOf(x); if (t >= 1) return base + 1;
    return base - h * (t <= 0 ? 1 : 1 - 0.94 * Math.pow(t, 2.4)) * (0.95 + 0.1 * PW.fbm1(x / 13, seed + 1, 2)) - (t <= 0 ? 2 * PW.fbm1(x / 5, seed + 2, 2) : 0); };
  for (let x = Math.max(0, Math.floor(cx - w / 2 - 2)); x < Math.min(L.W, cx + w / 2 + 2); x++) {
    const top = topAt(x); if (top >= base) continue;
    const t = tOf(x), u = (x - cx) / (w / 2) - lean, skirt = base - h * (0.16 + 0.3 * t) * (0.6 + 0.8 * PW.fbm1(x / 19, seed + 9, 2));
    for (let y = Math.max(0, Math.ceil(top)); y < Math.min(L.H, base + 1); y++) {
      const k = y - top;
      if (t <= 0 && k < 2.5 + (hash01(x, seed + 3) > 0.7 ? 1.5 : 0)) {                                  // turf on the top, tufts hanging over the lip
        L.cn = true; L.cnx = clamp(u * 0.4, -0.5, 0.5); L.cny = -0.8; L.px(x, y, g[k < 1.2 ? 0 : 1]); L.cn = false; continue; }
      if (y > skirt) {                                                                                 // the scree and grass banked against its foot
        const gr = PW.fbm2(x / 9, y / 4, seed + 4, 2) > 0.45 - (y - skirt) * 0.03;
        L.cn = true; L.cnx = clamp(u * 0.7, -0.7, 0.7); L.cny = -0.55;
        L.px(x, y, gr ? g[PW.fbm2(x / 14, y / 5, seed + 5, 2) > 0.5 ? 1 : 2] : PW.ramp(scree, y - skirt < 1.5 ? 1.1 : 1)); L.cn = false; continue; }
      // the cliff: buttresses standing out and clefts between them (each a face to the light or away), ledges across
      const but = PW.fbm1(x / 9 + (PW.fbm1(y / 26, seed + 6, 1) - 0.5) * 0.3, seed + 8, 2), face = but > 0.48 - u * 0.12 ? 1 : -1;
      const ly = ((y + Math.round(PW.fbm1(x / 24, seed + 7, 2) * 9)) % 12 + 12) % 12, ledge = ly === 0 && hash01(x >> 3, seed + 10 + Math.floor(y / 12)) > 0.3;
      if (ledge && hash01(x, seed + 11) > 0.62) { L.cn = true; L.cnx = 0; L.cny = -0.8; L.px(x, y, g[1]); L.cn = false; continue; }   // grass that found the ledge
      facet(L, x, y, rock, face, ledge || k < 1.5 ? -0.85 : -0.3, ledge ? 1.06 : ly === 1 ? 0.86 : Math.floor(y / 5) % 3 === 0 ? 0.95 : 1);
    }
  }
  return topAt;
}
/* Small houses seen across a valley: a wall, a roof, a window that is lit after dusk. */
function hamlet(L, cx, gy, n, seed, roofs, spread = 26, s = 1) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const x = Math.round(cx + (hash01(k, seed + 41) - 0.5) * spread * 2), y = gy - Math.round(hash01(k, seed + 42) * 2), w = Math.round((4 + hash01(k, seed + 43) * 3) * s), h = Math.round((3 + hash01(k, seed + 44) * 2) * s);
    const wall = hash01(k, seed + 45) < 0.7 ? [226, 216, 196] : [200, 190, 172], roof = roofs[Math.floor(hash01(k, seed + 46) * roofs.length)];
    L.rect(x, y - h, x + w, y, wall); L.rect(x, y - h, x + 1, y, PW.ramp(wall, 0.84));
    for (let r = 0; r < Math.max(2, Math.round(w / 2)); r++) L.rect(x - 1 + r, y - h - 1 - r, x + w + 1 - r, y - h - r, r === 0 ? PW.ramp(roof, 0.82) : roof);
    if (w >= 4) L.rect(x + w - 2, y - h + 1, x + w - 1, y - h + 2, [255, 206, 120], "lamp");
    if (hash01(k, seed + 47) < 0.45) out.push([x + 1, y - h - Math.max(2, Math.round(w / 2)) - 1]);   // a chimney that smokes
  }
  return out;
}
/* The one great tree (after catalog-places' old tree, larger and in the region's own leaves): roots, a trunk, boughs
 * tapering to twigs, a crown of leaf masses painted low to high. s: its size (1 = 120 wide, 96 tall). */
function greatTree(L, cx, gy, s, fol, seed, bark = [92, 68, 54]) {
  const X = (v) => cx + (v - 60) * s, Y = (v) => gy - (96 - v) * s;
  for (const [rx, rl] of [[-14, 12], [12, 14], [-6, 8], [6, 9]]) PW.limb(L, X(60), Y(92), X(60 + rx * 1.6), Y(96), 4 * s, bark, 1);
  PW.limb(L, X(60), Y(96), X(58), Y(44), 13 * s, bark, 1);
  const tips = [];
  for (const [x1, y1, w] of [[22, 30, 7], [98, 26, 7], [42, 12, 6], [82, 10, 6], [10, 46, 4], [110, 42, 4], [60, 6, 5]]) {
    const x0 = 58 + (x1 - 60) * 0.15, y0 = 54, mx = x0 + (x1 - x0) * 0.55, my = y0 + (y1 - y0) * 0.6 - 3;
    PW.limb(L, X(x0), Y(y0), X(mx), Y(my), w * s, bark, 1); PW.limb(L, X(mx), Y(my), X(x1), Y(y1), Math.max(2, w * 0.55 * s), bark, 1);
    for (const t of [-1, 1]) { const tx = x1 + t * 6 + (x1 - 60) * 0.08, ty = y1 - 5; if (!fol) L.line(X(x1), Y(y1), X(tx), Y(ty), bark); tips.push([tx, ty]); }
    tips.push([x1, y1]);
  }
  if (fol) {
    // the crown: one colour family, many bundles of leaves layered by the light (the far and lower-left ones first and a
    // notch darker, the near upper-right ones last and lighter), wide enough to carry the boughs' ends, a few hanging low
    const masses = [];
    for (let k = 0; k < 44; k++) { const a = hash01(k, seed + 71) * Math.PI, d = Math.sqrt(hash01(k, seed + 72));
      masses.push([60 + Math.cos(a) * 60 * d, 36 - Math.sin(a) * 31 * d, 9 + hash01(k, seed + 73) * 7]); }
    for (let k = 0; k < 9; k++) masses.push([14 + k * 11.5 + (hash01(k, seed + 74) - 0.5) * 6, 42 + hash01(k, seed + 75) * 7, 6 + hash01(k, seed + 76) * 3]);
    const key = (m) => m[0] * 0.55 - m[1]; masses.sort((p, q) => key(p) - key(q));
    masses.forEach(([x, y, r], k) => { const c = fol[PW.fbm2(x / 30, y / 22, seed + 77, 2) > 0.62 && fol.length > 1 ? 1 : 0];
      PW.leafBundle(L, X(x), Y(y), r * s, r * 0.8 * s, PW.ramp(c, 0.84 + 0.3 * k / masses.length), { seed: k + 7 + seed }); });
  } else for (const [x, y] of tips) { L.px(X(x), Y(y) - 1, [236, 240, 248]); L.px(X(x) + 1, Y(y) - 1, [236, 240, 248]); }
}

/* ------------------------------------------------------------------ the valley floor */

/* The floor as a map seen from above, laid on the ground plane row by row (so the near fields pass faster than the far
 * ones): fields in the region's colours, hedges, a river wandering away, hamlets. */
const VMW = 1536, VMD = 72;
function floorMap(region, season, seed) {
  const R = PW.seasonReg(region, season), rng = new Rng(seed), rgba = new Uint8ClampedArray(VMW * VMD * 4), emit = new Uint8Array(VMW * VMD);
  const snow = !!R.snow, dk = (c, k) => c.map((v) => Math.round(v * k));
  const pal = snow ? [[236, 240, 246], [222, 228, 238], [210, 218, 230], [244, 246, 250]]
    : [R.grass, R.grass, R.mid, dk(R.grass, 0.9), mixc(R.grass, R.dirt, 0.35), ...(rng.random() < 0.6 ? [mixc(R.dress[0], R.grass, 0.55)] : [])];
  const put = (x, d, c) => { if (d < 0 || d >= VMD) return; x = ((x % VMW) + VMW) % VMW; const o = (d * VMW + x) * 4; rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255; };
  const hedge = snow ? [170, 178, 190] : dk(R.fg || R.mid, 1.25), tree = snow ? [130, 140, 150] : dk(R.fol ? R.fol[0] : R.mid, 0.72);
  for (let d0 = 0; d0 < VMD;) {
    const dh = 4 + rng.integers(0, 6) + Math.floor(d0 / 8), d1 = Math.min(VMD, d0 + dh);
    for (let x0 = 0; x0 < VMW;) {
      const fw = 22 + rng.integers(0, 60), c = rng.choice(pal), furrow = rng.random() < 0.3, j = rng.random() * 0.06 - 0.03;
      for (let d = d0; d < d1; d++) for (let x = x0; x < Math.min(VMW, x0 + fw); x++) put(x, d, c.map((v) => Math.min(255, v * (furrow && (d - d0) % 2 ? 0.94 : 1) * (1 + j))));
      if (rng.random() < 0.5) for (let d = d0; d < d1; d++) put(x0, d, hedge);
      if (rng.random() < 0.5) for (let i = 0; i < 2; i++) { const tx = x0 + rng.integers(0, fw), td = d0 + rng.integers(0, dh); put(tx, td, tree); put(tx + 1, td, tree); }
      x0 += fw;
    }
    d0 = d1;
  }
  const water = snow ? [196, 210, 226] : [170, 204, 228], bank = snow ? [176, 186, 198] : dk(R.dirt, 0.95);
  const bx = rng.integers(0, VMW), a1 = 30 + rng.random() * 40, p1 = rng.random() * 6, f1 = 7 + rng.random() * 6, dir = rng.random() < 0.5 ? -1 : 1;
  for (let d = 0; d < VMD; d++) {                                         // the river: wide near, a thread far off
    const cx = Math.round(bx + a1 * Math.sin(d / f1 + p1) + 10 * Math.sin(d / 2.9 + p1 * 2) + d * 3 * dir), hw = Math.max(1, Math.round(5 - d / 15));
    for (let x = cx - hw - 1; x <= cx + hw + 1; x++) put(x, d, Math.abs(x - cx) > hw ? bank : water);
  }
  return { w: VMW, h: VMD, rgba, emit };
}

/* ------------------------------------------------------------------ the compositions */

/* A facet of rock, ice or glass: lit to the right of its edge, shaded to the left (as crag's faces are). */
const facet = (L, x, y, col, face, ny = -0.3, k = 1) => L.facetPx(x, y, PW.ramp(col, (face > 0 ? 1.1 : 0.66) * k), face * 0.55, face > 0 ? 1 : 1 / 0.6, face > 0 ? 0.6 : 1, ny);
/* A peak or a needle: w wide at its foot, h high, its edge between light and shade wandering; pow < 1 swells it, > 1
 * thins it to a point; a cap of another colour (snow) over its top part. */
function peak(L, cx, base, w, h, col, seed, o = {}) {
  const pow = o.pow || 1, rough = o.rough || 0;
  for (let y = Math.max(0, base - h); y <= base; y++) {
    const t = (y - (base - h)) / h, hw = (w / 2) * Math.pow(t, pow) * (1 + rough * (PW.fbm1(y / 6, seed + 1, 2) - 0.5)) + 0.5, ox = (o.lean || 0) * (1 - t) * h;
    const edge = cx + ox + (PW.fbm1(y / 9, seed + 2, 2) - 0.5) * hw * (o.wander ?? 0.9) - hw * 0.12;
    for (let x = Math.ceil(cx + ox - hw); x <= cx + ox + hw; x++) {
      const cap = o.cap && t < (o.capK || 0.3) * (0.8 + 0.5 * PW.fbm1(x / 5, seed + 3, 2));
      facet(L, x, y, cap ? o.cap : col, x > edge ? 1 : -1, -0.3, o.strata && Math.floor((y + PW.fbm1(x / 20, seed + 4, 2) * 5) / 4) % 3 === 0 ? 0.93 : 1);
    }
  }
}

/* A mountain with its real form (as the far ranges are painted, gen.js fillRidge: structure before texture): under
 * topAt, a spur running down from each summit parts the lit face from the shaded one and wanders as a real spur does;
 * ribs fan out from the summit down each flank (broad wedges, a tone apart, never ruled lines); a cap of another colour
 * (snow) over the heights with a ragged lower edge; strata in rock that has them. */
function massif(L, topAt, x0, x1, base, col, seed, o = {}) {
  x0 = Math.max(0, Math.round(x0)); x1 = Math.min(L.W - 1, Math.round(x1));
  const n = x1 - x0 + 1, t = new Float64Array(n), s = new Float64Array(n), peaks = [];
  for (let i = 0; i < n; i++) t[i] = topAt(x0 + i);
  for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let k = -4; k <= 4; k++) if (i + k >= 0 && i + k < n) { a += t[i + k]; c++; } s[i] = a / c; }
  for (let i = 6; i < n - 6; i++) { let top = s[i] < base - 8; for (let k = 1; k <= 6 && top; k++) if (s[i] > s[i - k] || s[i] >= s[i + k]) top = false; if (top) peaks.push(i); }
  if (!peaks.length) { let m = 0; for (let i = 1; i < n; i++) if (s[i] < s[m]) m = i; peaks.push(m); }
  const ribs = o.ribs ?? 3.2, capD = o.capD || 14;
  for (let i = 0, p = 0; i < n; i++) {
    while (p + 1 < peaks.length && Math.abs(peaks[p + 1] - i) < Math.abs(peaks[p] - i)) p++;
    const pk = peaks[p], py = t[pk], top = t[i], x = x0 + i, slope = 0.22 + 0.3 * hash01(pk, seed + 5);
    for (let y = Math.max(0, Math.ceil(top)); y <= Math.min(L.H - 1, base); y++) {
      const dy = y - py, k = y - top;
      const spur = pk - dy * slope + (PW.fbm1(y / 7 + pk * 0.37, seed + 6, 2) - 0.5) * Math.min(14, dy * 0.4);
      const face = i > spur ? 1 : -1, ang = (i - pk) / (dy + 9);
      const rib = PW.fbm1(ang * ribs + pk * 0.7 + (PW.fbm1(y / 11, seed + 8, 2) - 0.5) * 0.5, seed + 7, 2) > 0.53;
      let c = col, kk = rib ? (face > 0 ? 0.88 : 1.12) : 1;
      if (o.strata && Math.floor((y + PW.fbm1(x / 26, seed + 4, 2) * 7) / 5) % 3 === 0) kk *= 0.94;
      if (o.cap && k < capD * (0.5 + PW.fbm1(x / 6, seed + 3, 2)) * clamp(((o.capLine ?? base) - top) / 12, 0, 1) && !(rib && face < 0 && k > capD * 0.4)) { c = o.cap;
        kk = rib && face > 0 ? 0.95 : 1; }
      if (k < 1.5 && face > 0) kk *= 1.06;
      facet(L, x, y, c, face, k < 1.5 ? -0.85 : -0.4 * Math.exp(-k / 12) - 0.05, kk);
    }
  }
}
/* A mountain's outline: steep to a summit at cx, a shoulder on one side, rough as rock is. */
const peakTop = (cx, base, w, h, seed, pow = 0.8, sh = 0.3) => (x) => {
  const u = (x - cx) / (w / 2), a = Math.abs(u); if (a >= 1) return base + 1;
  const sd = hash01(seed, 31) < 0.5 ? -1 : 1, v = (u * sd - 0.42) / 0.3, bump = sh * Math.exp(-v * v);
  return base - h * Math.min(1, Math.pow(1 - a, pow) + bump * (1 - a)) * (0.92 + 0.16 * PW.fbm1(x / 13, seed + 1, 3)) + (PW.fbm1(x / 4, seed + 2, 2) - 0.5) * 2;
};
/* A standing stone: a slab tapering upward, its top aslant, leaning a little; a face toward the light and one away. */
function monolith(L, x, gy, w, h, col, seed, k = 1) {
  const lean = (hash01(seed, 51) - 0.5) * 0.14, slant = (hash01(seed, 52) - 0.5) * 1.1;
  for (let yy = 0; yy < h; yy++) {
    const t = yy / h, hw = (w / 2) * (0.7 + 0.3 * Math.min(1, t * 1.7)) + (PW.fbm1(yy / 3, seed + 53, 1) - 0.5) * 0.7, cx = x + lean * (h - yy);
    for (let xx = Math.round(cx - hw); xx <= Math.round(cx + hw - 0.5); xx++) {
      const cut = (xx - cx) * slant + Math.abs(slant) * hw; if (yy < cut) continue;
      facet(L, xx, gy - h + yy, col, xx > cx - hw * 0.25 ? 1 : -1, yy < cut + 1 ? -0.85 : -0.3, k * (Math.floor((yy + seed) / 5) % 3 === 0 ? 0.94 : 1));
    }
  }
}
/* A round tower of coursed stone, standing or leaning (lean: px sideways per px of height), its top whole or broken: a
 * cylinder (lit side, body, shaded side), joints here and there, moss creeping up from the foot, dark slits. */
function roundTower(L, cx, gy, w, h, col, seed, o = {}) {
  const lean = o.lean || 0, moss = o.moss || null;
  for (let yy = 0; yy < h; yy++) {
    const y = gy - yy, mx = cx + lean * yy, course = Math.floor(yy / 3), sh = Math.floor(hash01(course, seed + 61) * 5);
    for (let xx = Math.round(mx - w / 2); xx < Math.round(mx + w / 2); xx++) {
      const u = (xx + 0.5 - mx) / (w / 2);
      if (o.ruin && yy > h - 4 - 12 * PW.fbm1((xx - mx) / 5, seed + 62, 2) - (u * (lean < 0 ? 1 : -1) > 0.2 ? 0 : 7)) continue;   // the broken top, higher on the side it leans from
      let c = col, kk = [0.95, 1, 1.05][Math.floor(hash01(course * 31 + Math.floor((xx - Math.round(lean * yy) + sh) / 5), seed + 63) * 3)];
      if (yy % 3 === 0 && hash01(xx >> 1, course + seed, 64) > 0.55) kk = 0.8;                                 // a joint under the course
      if (moss && PW.fbm2(xx / 5, y / 4, seed + 65, 2) > 0.34 + 0.5 * yy / h) c = mixc(col, moss, 0.7);
      if (yy < 3) kk *= 0.8;                                                                                   // dark where the water has stood
      L.facet3Px(xx, y, PW.ramp(c, kk), u, 1.14, 1, 0.7, 0.3, -0.35, -0.15);
    }
  }
  for (let k = 0; k < (o.slits || 0); k++) { const yy = Math.round(h * (0.3 + 0.5 * k / Math.max(1, o.slits - 1 || 1)));
    L.rect(cx + lean * yy - 1 + (k % 2) * 2, gy - yy - 4, cx + lean * yy + (k % 2) * 2, gy - yy, [40, 36, 40]); }
}
/* A great mushroom (the Hollow's own "great tree"), drawn at its size, not scaled up: a stem as a column, a domed cap
 * lit round its form, the gills in shade under its rim, pale spots that glow faintly after dark. */
function greatShroom(L, cx, gy, capW, h, col, seed, o = {}) {
  const stem = o.stem || [232, 222, 210], sw = Math.max(3, capW * 0.2), bend = (hash01(seed, 81) - 0.5) * capW * 0.5, tx = cx + bend, ty = gy - h, ch = Math.round(capW * 0.62);
  PW.limb(L, cx, gy, cx + bend * 0.3, gy - h * 0.5, sw * 1.25, stem, 1); PW.limb(L, cx + bend * 0.3, gy - h * 0.5, tx, ty + 2, sw, stem, 1);
  for (let k = -1; k <= 1; k += 2) PW.limb(L, cx, gy, cx + k * sw * 1.1, gy + 1, sw * 0.6, stem, 1);          // its foot spreading
  const sy = Math.round(gy - h * 0.72), sx = cx + bend * 0.62;                                                 // the skirt
  for (let r = 0; r < 3; r++) L.rect(sx - sw / 2 - 1 - r, sy + r, sx + sw / 2 + 2 + r, sy + r + 1, PW.ramp(stem, r === 2 ? 0.8 : 0.94));
  const gh = Math.max(2, Math.round(capW * 0.09));                                                              // gills: under the cap, in its shade
  for (let r = 0; r < gh; r++) { const w = capW * (0.94 - 0.5 * (r + 1) / gh);
    for (let dx = -Math.round(w); dx <= Math.round(w); dx++) L.px(tx + dx, ty + r, PW.ramp(col, (Math.abs(dx) + r) % 3 === 0 ? 0.42 : 0.54), 0.3); }   // (and glowing a little after dark, as the Hollow's caps do)
  for (let r = 0; r < ch; r++) {
    const f = (r + 1) / ch, w = Math.round(capW * Math.sqrt(f * (2 - f))), y = ty - ch + r;
    for (let dx = -w; dx <= w; dx++) L.facet3Px(Math.round(tx) + dx, y, r === ch - 1 ? PW.ramp(col, 0.86) : col, dx / Math.max(1, w), 1.16, 1, 0.76, 0.3, -0.3, -0.9 + 0.75 * f);
  }
  const pale = o.spots || [250, 240, 222];
  for (let k = 0; k < Math.round(capW * 0.5); k++) {                                                            // spots, crowded and narrow toward the rim as a dome shows them
    const a = (hash01(k, seed + 82) - 0.5) * 2.6, ev = hash01(k, seed + 83) * 0.9, r = Math.floor((1 - Math.cos(ev * 1.5)) * ch * 0.95), f = (r + 1) / ch, w = capW * Math.sqrt(f * (2 - f));
    const x = Math.round(tx + Math.sin(a) * w * 0.92), y = ty - ch + r, big = hash01(k, seed + 84) > 0.5 && Math.abs(Math.sin(a)) < 0.7;
    if (r >= ch - 2) continue;
    L.px(x, y, pale, 0.55); if (big) { L.px(x + 1, y, pale, 0.55); if (capW > 30) L.px(x, y + 1, PW.ramp(pale, 0.9), 0.55); }
  }
}
/* The foot of something standing in a sea of cloud: billows of it lapping round the base. */
function mistFoot(L, seed, tone = [240, 242, 250]) {
  for (let x = 0; x < L.W; x++) {
    if (!L.alphaAt(x, L.H - 14) && !L.alphaAt(x, L.H - 3)) continue;
    const v = PW.fbm1(x / 10, seed + 91, 2), top = L.H - 3 - Math.round(7 * Math.abs(Math.sin(x / 6.5 + v * 5)) * (0.4 + v));
    for (let y = Math.max(0, top); y < L.H; y++) L.px(x, y, y === top ? [250, 250, 254] : y > top + 3 && PW.fbm1(x / 14, seed + 92 + y, 1) > 0.5 ? PW.ramp(tone, 0.92) : tone);
  }
}
/* The sea of cloud as a map seen from above (laid on the ground plane as the valley floor is, so it recedes): billows
 * in three tones, their lit tops in long runs, calmer and paler toward the horizon. */
function mistMap(seed) {
  // four tones a real step apart (three near-whites read as a blank white plane: the critic's Skyreach): the billows' lit
  // tops, their bodies, the blue shade between them, the troughs; the shade narrowing toward the horizon
  const rgba = new Uint8ClampedArray(VMW * VMD * 4), emit = new Uint8Array(VMW * VMD), tones = [[250, 248, 244], [226, 230, 242], [192, 202, 226], [168, 180, 210]];
  for (let d = 0; d < VMD; d++) for (let x = 0; x < VMW; x++) {
    const a = x / VMW * Math.PI * 2, v = PW.fbm2(Math.cos(a) * 9 + 20, d / (5 + d * 0.12) + Math.sin(a) * 9, seed + 95, 3), far = d / VMD;   // (round a circle: the map meets itself)
    const b = PW.fbm2(Math.cos(a) * 26 + 7, d / (2.5 + d * 0.06) + Math.sin(a) * 26, seed + 96, 2);   // the billows' own lumps within the swell
    const t = v + (b - 0.5) * 0.35 * (1 - far), c = tones[t > 0.6 - far * 0.18 ? 0 : t > 0.47 - far * 0.2 ? 1 : t > 0.36 - far * 0.25 ? 2 : 3], o = (d * VMW + x) * 4;
    rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255;
  }
  return { w: VMW, h: VMD, rgba, emit };
}

/* Each region has its own view (each place its own vista; no two share a subject). */
const mkCard = (id, w, h, p, sx, draw, o = {}) => {
  const L = new PW.Layer(w, h); L.liveOK = true; const r = draw(L) || {}, a = L.arrays(); if (L.anim) a.anim = L.anim;
  if (L.glints) a.glints = L.glints;                    // a crystal's tips glint on a card as they do in the land (engine.glints)
  return Object.assign({ id, a, w, h, p, sx, y: (o.foot ?? footOf(p)) - h + 1, land: true }, o, r);
};

/* The whole view for one place: { kind, plane | water | mist, cards (far to near), life }. Made once, as the place comes near. */
function compose(region, season, seed, kindWanted) {
  const R = PW.seasonReg(region, season), r = (k) => hash01(seed * 13 + k, 1700);
  const kind = kindWanted || PW.subjectOf(region),   // (land.js: what stands out most in this land)
    side = r(2) < 0.5 ? -1 : 1;      // side: where the subject stands (left or right of the middle)
  const landCol = R.snow ? [226, 232, 242] : R.mid, grass = R.snow ? [236, 240, 248] : R.grass, rock = R.stone || mixc(R.dirt, [132, 126, 130], 0.6);
  const roofs = PW.roofsOf(region) || [[176, 74, 52], [150, 96, 70], [120, 110, 120]];   // (land.js: what the land gives to build with)
  const cards = [], life = { smoke: [], birds: null, boats: [] };
  const water = { lake: { refl: 0.5 }, harbour: { refl: 0.55 }, drowned: { refl: 0.5 }, ice: { refl: 0.3, ice: true }, mirror: { refl: 0.85, still: true } }[kind] || null, mist = kind === "cloudsea";
  const add = (id, w, h, p, sx, draw, o) => { const c = mkCard(id, w, h, p, Math.round(sx), draw, o); cards.push(c);
    for (const [x, y] of c.smokeAt || []) life.smoke.push({ card: c, x, y }); return c; };

  // the framing, by the place's own dice (every vista had the same two shoulders, the taller one away from the subject -
  // the same right-hand hill in half of them): both shoulders; one only, on the subject's side (a spur it stands on);
  // none (an open valley); or a great tree near at one edge in place of the far shoulder
  const fr = r(30), frame = fr < 0.4 ? "both" : fr < 0.6 ? "spur" : fr < 0.78 ? "open" : "tree";
  if (frame === "tree") { const sd = -side, tw = 150, th = 200;   // the tree near, its crown over the top corner of the view
    add("frametree", tw, th, 0.42, sd < 0 ? -50 - r(31) * 20 : W - tw + 50 + r(31) * 20, (L) => {
      const top = (x) => th - 3 - 4 * Math.sin(x / tw * Math.PI); land(L, top, landCol, seed + 41);
      if (R.fol) PW.genTree(L, Math.round(tw * (sd < 0 ? 0.42 : 0.58)), th - 4, seed + 42, R.fol, 1, season, { size: 3.0 + r(32) * 0.6, kind: r(33) < 0.6 ? "oak" : "bushy" }); }); }
  for (const sd of [-1, 1]) {
    if (frame === "open" || (frame === "spur" && sd !== side) || (frame === "tree" && sd !== side)) continue;
    const big = frame === "both" ? sd !== side : true, hgt = (big ? 40 : 24) + r(10 + sd) * 16, w = Math.round((big ? 290 : 230) + r(12 + sd) * 60), h = Math.round(hgt * 1.25 + 26);
    const sx = sd < 0 ? Math.round(-90 - r(14) * 30) : Math.round(W - w + 100 + r(15) * 30), xp = sd < 0 ? w * (0.3 + r(16) * 0.15) : w * (0.7 - r(17) * 0.15);
    add("sh" + sd, w, h, 0.25, sx, (L) => {
      const top = hillTop(4, xp, w - 4, h - 1, hgt, seed + 100 * sd + 300);
      land(L, top, landCol, seed + sd);
      trees(L, top, R, season, seed + 50 * sd + 60, big ? 7 : 4, w * 0.12, w * 0.88, 0.4, 0.6);
    });
  }
  const hx = W / 2 + side * (70 + r(20) * 40);          // where the subject stands at the sit: a third of the way in, not the middle
  if (water) add("shore", 1500, 9, 0.095, -500, (L) => {  // the far shore: a line of low land at the water's end
    const dark = R.snow ? [150, 160, 176] : PW.ramp(R.fol ? R.fol[0] : R.mid, 0.8);
    land(L, (x) => 9 - 2.5 - 5 * PW.fbm1(x / 60, seed + 800, 3) - 1.5 * PW.fbm1(x / 7, seed + 801, 2), dark, seed + 10);
  }, { foot: Math.round(HORIZON) + 2 });

  if (kind === "castle") {                               // Greenmere: the castle on the crag
    const p = 0.21, ch = Math.round(44 + r(21) * 20), cw = Math.round(124 + r(22) * 36), w = cw + 150, h = ch + 12, c = PW.farProp && PW.farProp("castle-m");
    let topY = 0;
    const cr = add("crag", w, h, p, hx - w / 2, (L) => {
      const mound = hillTop(2, w / 2, w - 2, h - 1, 9, seed + 500); land(L, mound, landCol, seed + 7);
      const top = crag(L, w / 2, h - 3, cw, ch, seed + 510, rock, grass); topY = Math.round(top(w / 2));
      const vx = w / 2 + (r(24) < 0.5 ? -1 : 1) * (cw / 2 + 22);
      const chim = hamlet(L, vx, Math.round(mound(vx)) + 1, 6 + Math.floor(r(25) * 4), seed + 520, roofs, 20);
      trees(L, mound, R, season, seed + 530, 4, 8, w - 8, 0.3, 0.45);
      return { smokeAt: chim };
    });
    if (c) cards.push({ id: "castle", a: c, w: c.w, h: c.h, p, sx: Math.round(hx - c.w / 2), y: cr.y + topY - c.h + 3, land: false });
    life.birds = { x: hx, y: cr.y + topY - (c ? c.h : 0) - 8, p, n: 5, rx: 34, ry: 9 };
  } else if (kind === "tree" || kind === "shroom") {                          // Emberwood: the great tree (the Hollow: the giant mushroom)
    const p = 0.22, shroom = kind === "shroom", s = 0.95 + r(21) * 0.3, tw = Math.round(130 * s), th = Math.round(100 * s), w = tw + 120, h = th + 16;
    const cr = add("tree", w, h, p, hx - w / 2, (L) => {
      const mound = hillTop(2, w / 2, w - 2, h - 1, 13, seed + 600); land(L, mound, landCol, seed + 8);
      const gy = Math.round(mound(w / 2)) + 3;
      if (shroom) { const cols = R.fol && R.fol.length ? R.fol : [[226, 120, 96]];
        for (const [dx, cw, hh, k] of [[-0.3, 0.2, 0.42, 1], [0.27, 0.15, 0.3, 2], [0, 0.42, 0.72, 0]]) greatShroom(L, w / 2 + dx * tw, Math.round(mound(w / 2 + dx * tw)) + 3, cw * tw, hh * th, cols[k % cols.length], seed + 610 + k);
      }
      else greatTree(L, w / 2, gy, s, R.fol && R.fol.length ? R.fol : null, seed + 620);
      trees(L, mound, R, season, seed + 630, 5, 6, w - 6, 0.28, 0.4);                                    // ordinary trees at its feet, for its size
      return { smokeAt: hamlet(L, w / 2 + (r(26) < 0.5 ? -1 : 1) * (tw * 0.34 + 16), Math.round(mound(w / 2 + tw * 0.4)) + 2, 3, seed + 640, roofs, 8) };
    });
    life.birds = { x: hx, y: cr.y + 14, p, n: 7, rx: tw * 0.5, ry: 12 };
  } else if (kind === "mills") {                         // Applewick: the mill ridge
    // (nearer and larger than it was: at the far hills' distance the mills were dots - the audit's Applewick)
    const p = 0.3, w = 700, hgt = 30 + r(21) * 14, h = Math.round(hgt * 1.2 + 34);
    const cr = add("ridge", w, h, p, hx - w / 2, (L) => {
      const top = hillTop(2, w * (0.5 - side * 0.06), w - 2, h - 1, hgt, seed + 700); land(L, top, landCol, seed + 9);
      const n = 3 + Math.floor(r(27) * 3);
      for (let k = 0; k < n; k++) {
        const x = Math.round(w / 2 + (k - (n - 1) / 2) * (56 + r(30 + k) * 20) + (r(40 + k) - 0.5) * 12), gy = Math.round(top(x)) + 2, mh = 20 + Math.round(r(50 + k) * 6);
        for (let yy = 0; yy < mh; yy++) { const hw = yy < 4 ? 2 : 2 + (yy / mh) * 2.4;
          L.rect(x - hw + 0.5, gy - mh + yy, x + hw + 0.5, gy - mh + yy + 1, yy < 3 ? [150, 96, 70] : [232, 228, 214]); }
        L.rect(x - 2, gy - mh + 4, x - 1, gy, [196, 190, 176]); L.rect(x, gy - 5, x + 1, gy - 1, [70, 50, 40]); L.rect(x - 1, gy - mh + 8, x, gy - mh + 10, [70, 60, 56]);   // its shaded side, its door, a window
        L.live(["mill", x, gy - mh + 3, r(60 + k) * Math.PI, 12]);
      }
      const chim = hamlet(L, w / 2 - side * 60, Math.round(top(w / 2 - side * 60)) + 5, 8, seed + 720, roofs, 30);
      trees(L, top, R, season, seed + 730, 9, 20, w - 20, 0.3, 0.46);
      return { smokeAt: chim };
    });
    life.birds = { x: hx - side * 30, y: cr.y - 6, p, n: 4, rx: 60, ry: 8 };
  } else if (kind === "lake") {                          // Reedwater: the broad lake, an island with its tower, a sail
    // (nearer and larger: at the far hills' distance the island, its tower and its trees were dots - the audit's Reedwater)
    const p = 0.28, w = Math.round(170 + r(21) * 60), hgt = 12 + r(22) * 7, h = Math.round(hgt + 60);
    const cr = add("isle", w, h, p, hx - w / 2, (L) => {
      const top = hillTop(1, w * (0.45 + r(23) * 0.1), w - 1, h - 1, hgt, seed + 810); land(L, top, landCol, seed + 11);
      const tx = Math.round(w * (0.5 + side * 0.16)), ty = Math.round(top(tx)) + 1;
      PW.tower(L, tx, ty, 9, 30 + Math.round(r(25) * 10), { col: rock, seed: seed % 97, roof: roofs[0], slits: 3 });
      trees(L, top, R, season, seed + 830, 6, 6, w - 6, 0.34, 0.6);
    });
    life.birds = { x: hx, y: cr.y - 4, p, n: 4, rx: 46, ry: 7 };
    life.boats.push({ x0: W / 2 - side * (60 + r(26) * 60), p: 0.3, ph: r(27) * 6, sail: r(28) < 0.5 ? [244, 238, 224] : [214, 96, 70] });
  } else if (kind === "harbour") {                      // Tidewatch: a harbour town climbing its headland over a dark cliff, the
    // breakwater's arm round the water with the light at its end, boats moored along the quay (and two houseboats), sails
    // coming and going outside. Nearer than the other countries' subjects (the coast's haze would take it at the hills' distance).
    const p = 0.3, w = 330, hgt = 62 + r(21) * 14, h = Math.round(hgt + 36), cliff = [128, 112, 98], turf = [118, 150, 92], stone = [184, 176, 162];
    const townRoofs = [[62, 74, 100], [166, 72, 54], [96, 100, 116], [62, 74, 100]], hx0 = hx + side * 60;
    const cr = add("headland", w, h, p, hx0 - w / 2, (L) => {
      const u = (x) => side > 0 ? x / w : 1 - x / w;     // 0 at the harbour's side, 1 out at the point
      const top = (x) => h - 1 - (hgt * Math.pow(Math.min(1, u(x) * 1.4), 0.7) + 6) + 3 * PW.fbm1(x / 17, seed + 1201, 2);
      land(L, top, turf, seed + 14);
      for (let x = 0; x < w; x++) {                      // the cliff under the turf, falling to the sea: its top ragged, buttresses lit
        // on the sun's side and in shade between them (facets: the light follows the sun), a ledge of strata now and then
        const cl = Math.round(10 + 14 * u(x) + 8 * PW.fbm1(x / 11, seed + 1204, 2)), t0 = Math.ceil(top(x)), bt = PW.fbm1(x / 6, seed + 1205, 2), face = bt > 0.55 ? 0.6 : bt < 0.4 ? -0.6 : 0;
        for (let y = Math.max(t0 + 3, h - cl); y < h; y++) { const ledge = (y + Math.floor(PW.fbm1(x / 9, seed + 1206, 1) * 6)) % 6 === 0;
          L.facetPx(x, y, ledge ? PW.ramp(cliff, 1.12) : cliff, ledge ? 0 : face, ledge ? 1.0 : 1.14, ledge ? 1.0 : 0.8, ledge ? -0.85 : 0); } }
      const smoke = [];
      for (let k = 0; k < 6; k++) {                      // the town in steps up the slope, white walls, slate and red roofs
        const uu = 0.08 + k * 0.11, x = Math.round(side > 0 ? uu * w : w - uu * w);
        smoke.push(...hamlet(L, x, Math.round(top(x)) + 2, 4 - (k >> 1), seed + 1210 + k, townRoofs, 16, 1.6));
      }
      const qa = side > 0 ? 0 : Math.round(w * 0.6), qb = side > 0 ? Math.round(w * 0.4) : w;   // the quay wall along the water, under the town
      L.faced([0, 0], () => L.rect(qa, h - 5, qb, h, PW.ramp(stone, 0.86))); L.faced([0, -0.85], () => L.rect(qa, h - 6, qb, h - 5, PW.ramp(stone, 1.1)));
      const cx = side > 0 ? Math.round(w * 0.78) : Math.round(w * 0.22), cy = Math.round(top(cx)) + 2;   // the chapel on the height, a mark for the boats
      L.faced([0, 0], () => { L.rect(cx - 5, cy - 11, cx + 5, cy, [238, 232, 218]); L.rect(cx - 2, cy - 20, cx + 2, cy - 11, [238, 232, 218]);
        L.rect(cx - 1, cy - 17, cx + 1, cy - 14, [60, 56, 64]); });
      L.faced([0, -0.8], () => { for (let q = 0; q < 3; q++) L.rect(cx - 6 + q, cy - 12 - q, cx + 6 - q, cy - 11 - q, townRoofs[0]);
        L.rect(cx - 2, cy - 23, cx + 2, cy - 20, townRoofs[0]); L.px(cx, cy - 24, townRoofs[0]); });
      return { smokeAt: smoke };
    });
    const bw = 230, bh = 46, bp = 0.32;                  // the breakwater: a long low arm of stone out from the quay, the light at its end
    add("breakwater", bw, bh, bp, (side > 0 ? hx0 - w / 2 - bw + 50 : hx0 + w / 2 - 50), (L) => {
      const tip = side > 0 ? 10 : bw - 11;
      for (let x = 0; x < bw; x++) { const bl = PW.fbm1(x / 4, seed + 1230, 1) > 0.6;   // its blocks
        L.faced([0, 0], () => L.rect(x, bh - 5, x + 1, bh, PW.ramp(stone, bl ? 0.78 : 0.9))); L.faced([0, -0.85], () => L.rect(x, bh - 6, x + 1, bh - 5, PW.ramp(stone, 1.12))); }
      L.faced(PW.cylAt ? PW.cylAt(tip + 0.5, 3.5) : [0, 0], () => { for (let y = bh - 34; y < bh - 6; y++) L.rect(tip - 3, y, tip + 4, y + 1, Math.floor((y - (bh - 34)) / 6) % 2 ? [192, 58, 48] : [242, 238, 230]); });   // the light: a round tower, banded
      L.faced([0, -0.8], () => L.rect(tip - 4, bh - 35, tip + 5, bh - 34, [56, 54, 60]));
      L.rect(tip - 2, bh - 39, tip + 3, bh - 35, [255, 236, 170], "lamp");                      // its lamp, lit after dusk
      L.faced([0, -0.8], () => { L.rect(tip - 2, bh - 40, tip + 3, bh - 39, [56, 54, 60]); L.px(tip, bh - 41, [56, 54, 60]); });
    });
    const mw = 230, mh = 26;                             // the moorings: boats along the quay, sails stowed; two houseboats among them
    add("moorings", mw, mh, 0.31, (side > 0 ? hx0 - w / 2 + 4 : hx0 + w / 2 - mw - 4), (L) => {
      const smoke = [], n = 7, h0 = Math.floor(r(31) * n), hb = [h0, (h0 + 3) % n];
      for (let k = 0; k < n; k++) { const x = Math.round(16 + k * (mw - 32) / (n - 1) + (r(40 + k) - 0.5) * 8);
        if (hb.includes(k)) smoke.push(PW.houseboat(L, x, mh - 2, 1.1, Math.floor(r(50 + k) * 12)));
        else PW.sailboat(L, x, mh - 2, PW.RIGS[Math.floor(r(60 + k) * 6)], 1.5, r(70 + k) < 0.5 ? 1 : -1, true); }
      return { smokeAt: smoke };
    });
    life.birds = { x: hx0, y: cr.y + 6, p, n: 6, rx: 80, ry: 10 };
    for (let k = 0; k < 2 + Math.floor(r(80) * 2); k++)
      life.boats.push({ x0: W / 2 - side * (30 + k * 70 + r(81 + k) * 40), p: 0.14 + k * 0.05, ph: r(85 + k) * 6, rig: PW.RIGS[Math.floor(r(90 + k) * 6)], sail: [244, 238, 224] });
  } else if (kind === "stones") {                        // Bramblemoor: the stone circle on its tor, a dark tarn below
    const p = 0.21, w = 360, hgt = 40 + r(21) * 10, h = Math.round(hgt + 40), n = 9;
    const cr = add("tor", w, h, p, hx - w / 2, (L) => {
      const flat = (x) => 1 - 0.5 * Math.exp(-Math.pow((x - w / 2) / 62, 4));                              // a broad, nearly level crown
      const hill = hillTop(2, w * 0.5, w - 2, h - 1, hgt, seed + 900), top = (x) => h - 1 - (h - 1 - hill(x)) * (0.62 + 0.38 * flat(x) + 0.38 * (1 - flat(x)) * 2 * 0.5);
      land(L, top, landCol, seed + 12);
      const ox = Math.round(w / 2 + side * 96), oy = Math.round(top(ox)) + 4;                              // the tor's own rock, weathered into stacked slabs
      for (const [dx, dy, rx, ry] of [[-10, 0, 14, 7], [9, 1, 12, 6], [-2, -8, 12, 5], [5, -14, 9, 4], [-4, -19, 6, 3]]) PW.blob(L, ox + dx, oy + dy - 1, rx, ry, rock, { seed: seed + 910 + dx });
      const tx = Math.round(w / 2 - side * 86), ty = h - 8;                                              // the tarn in the hollow at its foot: dark peat water, the far bank's pale line, the hill held in it
      for (let y = -4; y <= 4; y++) { const hw = Math.round(44 * Math.sqrt(1 - y * y / 20)); for (let x = tx - hw; x <= tx + hw; x++) {
        const c = y === -4 ? [158, 166, 176] : y < -1 ? mixc([40, 46, 62], landCol, 0.35) : PW.fbm1(x / 9 + y * 3, seed + 905, 1) > 0.72 ? [70, 84, 108] : [40, 46, 62];
        L.cn = true; L.cnx = 0; L.cny = -1; L.px(x, ty + y, c); L.cn = false; } }
      const ring = []; for (let k = 0; k < n; k++) { const a = (k + 0.5) / n * Math.PI * 2; ring.push([Math.cos(a), Math.sin(a), k]); }
      ring.sort((u, v) => u[1] - v[1]);                                                                  // the far stones first
      const big = ring.findIndex((q) => q[1] > 0.3 && Math.abs(q[0]) < 0.7);
      ring.forEach(([cx, dz, k], q) => {
        const x = Math.round(w / 2 + cx * 50), gy = Math.round(top(x)) + 3 + Math.round(dz * 4), sc = 1 + dz * 0.14, sh = Math.round((14 + r(40 + k) * 8) * sc), sw = Math.round((5.6 + r(50 + k) * 2.6) * sc);
        if (r(60 + k) < 0.14 && q !== big) { for (let xx = x - 5; xx < x + 6; xx++) for (let yy = gy - 3; yy < gy; yy++) facet(L, xx, yy, rock, 1, yy === gy - 3 ? -0.85 : -0.3, 0.92);
          return; }   // one fallen
        monolith(L, x, gy, sw, sh, rock, seed + 920 + k, 1 + dz * 0.07);
        if (q === big) { monolith(L, x + 13, gy, sw, sh - 1, rock, seed + 940, 1 + dz * 0.07);
          for (let xx = x - 4; xx < x + 18; xx++) for (let yy = gy - sh - 4; yy < gy - sh; yy++) facet(L, xx, yy, rock, xx > x + 2 ? 1 : -1, yy === gy - sh - 4 ? -0.85 : -0.3); }   // one pair still capped
      });
      trees(L, top, R, season, seed + 930, 2, w * (side > 0 ? 0.84 : 0.04), w * (side > 0 ? 0.96 : 0.16), 0.28, 0.38);   // a thorn or two off to the side: the moor is bare
    });
    life.birds = { x: hx, y: cr.y + 4, p, n: 5, rx: 56, ry: 8 };
  } else if (kind === "drowned") {                       // Glimmerfen: the drowned tower leaning in the mere, lights over the water at dusk
    const p = 0.2, w = 170, h = 96, lean = -side * 0.13, th = 70 + Math.round(r(21) * 10), moss = R.snow ? [214, 222, 232] : [78, 112, 80];
    const cr = add("ruin", w, h, p, hx - w / 2, (L) => {
      const bx = w * (0.5 + side * 0.24), top = hillTop(bx - 46, bx, bx + 46, h - 1, 5, seed + 1000); land(L, top, landCol, seed + 13, bx - 46, bx + 46);   // a mudbank beside it
      const tx = Math.round(w * (0.5 - side * 0.1));
      for (let k = 0; k < 3; k++) { const x = Math.round(tx - side * (22 + k * 9)), wh = 13 - k * 4;
        roundTower(L, x, h - 1, 7, wh + Math.round(r(30 + k) * 4), PW.ramp(rock, 0.92), seed + 1010 + k, { ruin: true, moss }); }   // what is left of its wall, going under
      roundTower(L, tx, h - 1, 17, th, rock, seed + 1001, { lean, ruin: true, moss, slits: 3 });
      for (let k = 0; k < 3; k++) { const x = bx - 16 + k * 15, gy = Math.round(top(x)) + 1, hh = 15 + k * 4;
        PW.limb(L, x, gy, x + side * (2 - k) * 2, gy - hh, 2.6, [70, 64, 70], 1);
        PW.limb(L, x + side * (2 - k), gy - hh * 0.55, x + 7 - k * 6, gy - hh - 2, 1.5, [70, 64, 70], 1);
        PW.limb(L, x + side * (2 - k) * 0.6, gy - hh * 0.3, x - 6 + k * 3, gy - hh * 0.7, 1.2, [70, 64, 70], 1); }   // drowned trees
      trees(L, top, R, season, seed + 1030, 2, bx + 6, bx + 40, 0.3, 0.42);
    });
    life.birds = { x: hx - side * 10, y: cr.y + 10, p, n: 3, rx: 30, ry: 6 };
    life.wisps = { x: hx, p, n: 7, col: [176, 255, 204] };
  } else if (kind === "ice") {                           // Frostspire: the ice-bound keep on its rock in the frozen lake, needles of ice grown round it
    const p = 0.2, w = 210, h = 128, ice = [168, 204, 238], snow = [236, 240, 250], stone = PW.ramp(rock, 0.86);
    const cr = add("spires", w, h, p, hx - w / 2, (L) => {
      const ns = [];
      for (let k = 0; k < 8; k++) ns.push([w * (0.14 + 0.72 * (k + r(30 + k) * 0.6) / 8), k === 3 ? 104 : k === 5 ? 78 : 30 + r(40 + k) * 40, 9 + r(50 + k) * 9, (r(60 + k) - 0.5) * 0.24]);
      const needle = ([x, nh, nw, lean]) => peak(L, Math.round(x), h - 4, nw, nh, PW.ramp(ice, 0.9 + 0.2 * (nh / 100)), seed + Math.round(x), { pow: 0.8, lean, wander: 0.5 });
      ns.filter((q) => q[1] > 60).forEach(needle);                                                        // the tall ones behind the keep
      const top = hillTop(8, w * 0.5, w - 8, h - 1, 16, seed + 1100); massif(L, top, 8, w - 8, h - 1, PW.ramp(rock, 0.8), seed + 1101, { cap: snow, capD: 5, ribs: 2 });
      const kx = Math.round(w * 0.5 + side * 8), ky = Math.round(top(kx)) + 3;
      PW.tower(L, kx - 17, ky + 1, 9, 24, { col: stone, seed: seed % 71, roof: roofs[0], slits: 1 });
      PW.tower(L, kx + 15, ky + 2, 8, 17, { col: stone, seed: seed % 67, slits: 1 });
      L.rect(kx - 13, ky - 11, kx + 12, ky + 1, stone); for (let x = kx - 13; x < kx + 12; x += 4) L.rect(x, ky - 13, x + 2, ky - 11, stone);
      L.rect(kx - 13, ky - 11, kx + 12, ky - 10, PW.ramp(stone, 0.8));   // the curtain wall
      PW.tower(L, kx, ky, 14, 36, { col: stone, seed: seed % 73, slits: 2 });
      L.rect(kx - 2, ky - 22, kx - 1, ky - 20, [255, 206, 120], "lamp");                                 // someone keeps a light
      for (const [x0, x1, y] of [[kx - 8, kx + 8, ky - 41], [kx - 13, kx + 12, ky - 14], [kx + 11, kx + 20, ky - 20]]) for (let x = x0; x < x1; x++) { L.px(x, y, snow);
        if (hash01(x, seed + 1105) > 0.6) L.px(x, y + 1, PW.ramp(ice, 1.1)); if (hash01(x, seed + 1106) > 0.82) L.px(x, y + 2, ice); }   // snow on the wall heads, ice hanging from them
      ns.filter((q) => q[1] <= 60).forEach(needle);                                                       // the lesser ones round its foot
      for (let x = 2; x < w - 2; x++) { const d = Math.abs(x - w / 2) / (w / 2); if (d < 0.97) L.px(x, h - 1, snow);
        if (d < 0.8 && PW.fbm1(x / 9, seed + 1107, 1) > 0.4) L.px(x, h - 2, snow); }   // drifted snow where it meets the ice
    });
    life.birds = { x: hx, y: cr.y + 14, p, n: 3, rx: 30, ry: 6 };
  } else if (kind === "cloudsea") {                      // Skyreach: peaks standing out of a sea of cloud, a ruin on the nearest
    const snow = [240, 242, 250];
    const mk = (id, w, h, p, sx, pw, k, sd, ruin) => add(id, w, h, p, sx, (L) => {
      const top = peakTop(w / 2 + sd * w * 0.06, h - 1, w - 4, h - 6, seed + 1200 + w, pw, 0.34);
      massif(L, top, 2, w - 2, h - 1, PW.ramp(rock, k), seed + 1201 + w, { cap: snow, capD: 15, capLine: h * 0.55, strata: true });
      if (ruin) { const rx = Math.round(w / 2 - sd * w * 0.2), ry = Math.round(top(rx)) + 3;
        roundTower(L, rx, ry, 9, 22, PW.ramp(rock, 1.2), seed + 1230, { ruin: true, slits: 2 });
        roundTower(L, rx - sd * 10, ry + 3, 6, 9, PW.ramp(rock, 1.1), seed + 1231, { ruin: true }); }
      mistFoot(L, seed + w);
    });
    mk("pk0", 180, 74, 0.11, hx - side * 200 - 90, 1.25, 1.08, side);
    mk("pk1", 220, 104, 0.16, hx + side * 70 - 110, 1.15, 1, -side);
    const c = mk("pk2", 250, 132, 0.22, hx - side * 50 - 125, 1.1, 0.92, side, true);
    life.birds = { x: hx - side * 50, y: c.y + 10, p: 0.22, n: 5, rx: 50, ry: 10 };
  } else if (kind === "mirror") {                        // Saltglass: the mirror flat, one glass spire and its reflection
    const p = 0.2, w = 60, h = 136, glass = [142, 214, 226];
    add("spire", w, h, p, hx - w / 2, (L) => {
      peak(L, w / 2 - 9, h - 1, 9, 52, PW.ramp(glass, 0.9), seed + 1300, { pow: 0.85, lean: -0.1, wander: 0.4 });
      peak(L, w / 2 + 10, h - 1, 10, 70, PW.ramp(glass, 0.95), seed + 1301, { pow: 0.85, lean: 0.08, wander: 0.4 });
      peak(L, w / 2, h - 1, 17, 132, glass, seed + 1302, { pow: 0.8, wander: 0.4 });
      for (let k = 0; k < 6; k++) L.px(Math.round(w / 2 - 1 + (r(30 + k) - 0.5) * 3), Math.round(10 + k * 19 + r(40 + k) * 8), [255, 255, 255], 0.5);   // light caught in it
    });
    life.birds = { x: hx, y: footOf(p) - 120, p, n: 3, rx: 26, ry: 6 };
  } else if (kind === "caldera") {                       // Cinderveil: the cone crowned with great crystals round its crater, the fire within, a thread of lava, its plume
    const p = 0.13, w = 420, h = 176, cx = 210, dark = PW.ramp(rock, 0.7), crater = 20;
    const cr = add("cone", w, h, p, hx - cx, (L) => {
      const topAt = (x) => { const u = Math.abs(x - cx);
        return u < crater ? h - 116 + 3 * Math.cos(u / crater * 1.57) - (x > cx ? 2 : 0) + PW.fbm1(x / 4, seed + 1401, 2) * 2 : h - 1 - 115 * Math.pow(clamp(1 - (u - crater) / (w / 2 - crater), 0, 1), 1.75) * (0.95 + 0.1 * PW.fbm1(x / 30, seed + 1405, 2)) - PW.fbm1(x / 11, seed + 1402, 2) * 3; };
      massif(L, topAt, 0, w - 1, h - 1, dark, seed + 1400, { ribs: 4.2 });
      // the crown: great crystals grown from the rim, leaning out from the heat, the tallest on its shoulders; smaller ones down the flanks
      const am = PW.GEM.amethyst, op = PW.GEM.opal, crown = [[-1.5, 24, am], [-1.05, 44, am], [-0.62, 30, op], [0.55, 26, am], [0.98, 52, am], [1.42, 30, op], [-2.3, 14, am], [2.2, 16, am], [-3.4, 9, op], [3.3, 10, am]];
      for (const [u, ht, col] of crown.sort((a, b) => b[1] - a[1])) { const x = cx + u * crater, hh = ht * (0.85 + 0.3 * hash01(Math.round(u * 10), seed + 1408));
        PW.shard(L, x, Math.round(topAt(Math.round(x))) + 3, hh, Math.max(1.5, hh * 0.11), u * 0.16, col, col === op ? 0.5 : 0.3, 110); }
      for (let x = cx - crater; x <= cx + crater; x++) { const ty = Math.round(topAt(x)); L.px(x, ty, [255, 176, 76], true);
        L.px(x, ty + 1, [236, 96, 40], 0.7); if (hash01(x, seed + 1406) > 0.5) L.px(x, ty + 2, [150, 60, 40], 0.35); }   // the fire in the crown, its light on the rim
      let lx = cx + 9; const y0 = Math.round(topAt(lx)) + 2;                                               // the lava's thread, down a gully, cooling and going under its crust lower down
      for (let y = y0; y < h - 18; y++) { lx += (PW.fbm1(y / 7, seed + 1404, 2) - 0.3) * 1.8; const f = (y - y0) / (h - 18 - y0), crust = f > 0.5 && PW.fbm1(y / 3, seed + 1407, 1) < (f - 0.5) * 1.5;
        if (!crust) { L.px(Math.round(lx), y, f < 0.5 ? [255, 150, 56] : [240, 104, 40], f < 0.5 ? true : 0.8); if (f < 0.6 && y % 3) L.px(Math.round(lx) + 1, y, [214, 70, 30], 0.6); } }
    });
    life.plume = { card: cr, x: cx, y: h - 118 }; life.birds = null;
  } else if (kind === "terraces") {                      // Jadestep: paddies stepping up a hill to a pagoda, a waterfall beside
    const p = 0.21, w = 340, hgt = 62 + r(21) * 10, h = Math.round(hgt + 52), paddy = [158, 212, 212], bank = PW.ramp(landCol, 0.74);
    const cr = add("terrace", w, h, p, hx - w / 2, (L) => {
      const px = Math.round(w * (0.5 - side * 0.05)), top = hillTop(2, px, w - 2, h - 1, hgt, seed + 1500); land(L, top, landCol, seed + 15);
      const fx = Math.round(px + side * 58), bow = (x) => 16 * Math.pow(Math.abs(x - px) / (w / 2), 1.8), STEP = 7;
      for (let x = 4; x < w - 4; x++) { const t0 = Math.ceil(top(x)) + 7; for (let y = t0; y < h - 2; y++) {   // each step: the grass lip of its bank, the bank in shade, then its water holding the sky
        const yy = y - Math.round(bow(x)), q = ((yy % STEP) + STEP) % STEP, n = Math.floor(yy / STEP);
        if (y - t0 < q) continue;                                                                             // a step begins whole or not at all
        if (q === 0) L.px(x, y, PW.ramp(grass, 1.12)); else if (q < 3) L.px(x, y, bank);
        else if (q >= STEP - 3) L.px(x, y, hash01(n * 7 + (x >> 1), seed + 1501) > 0.74 ? PW.ramp(grass, 1.05) : (q === STEP - 1 && PW.fbm1(x / 12 + n, seed + 1502, 1) > 0.6 ? PW.ramp(paddy, 1.08) : paddy));   // rice in rows
      } }
      const gy = Math.round(top(px)) + 3, wood = [132, 62, 52], plaster = [232, 222, 202], tile = roofs[0];   // the pagoda at the top: five tiers narrowing, each under its upswept roof
      L.rect(px - 13, gy - 2, px + 13, gy + 1, [150, 150, 150]);
      for (let k = 0; k < 5; k++) { const bw = 20 - k * 3.4, y0 = gy - 2 - k * 9, x0 = Math.round(px - bw / 2), x1 = Math.round(px + bw / 2);
        L.rect(x0, y0 - 6, x1, y0, k % 2 ? plaster : wood); L.rect(x0, y0 - 6, x0 + 1, y0, PW.ramp(k % 2 ? plaster : wood, 0.8));
        if (k % 2 === 0) for (let x = x0 + 2; x < x1 - 1; x += 3) L.rect(x, y0 - 5, x + 1, y0 - 1, PW.ramp(wood, 0.7));
        L.rect(x0 - 4, y0 - 8, x1 + 4, y0 - 6, tile); L.rect(x0 - 2, y0 - 9, x1 + 2, y0 - 8, PW.ramp(tile, 1.18)); L.rect(x0 - 4, y0 - 6, x1 + 4, y0 - 5, PW.ramp(tile, 0.7));
        L.px(x0 - 5, y0 - 9, tile); L.px(x1 + 4, y0 - 9, tile); L.px(x0 - 6, y0 - 10, PW.ramp(tile, 1.18)); L.px(x1 + 5, y0 - 10, PW.ramp(tile, 1.18));
        if (k < 4 && k % 2) L.rect(px - 1, y0 - 4, px + 1, y0 - 2, [255, 206, 120], "lamp"); }
      L.rect(px, gy - 54, px + 1, gy - 47, [206, 176, 84]); L.px(px, gy - 55, [240, 214, 120]);
      const fy = Math.round(top(fx)) + 5;                                                                    // the fall: down a cleft beside the paddies, white where it drops, mist at its foot
      for (let y = fy; y < h - 6; y++) { const wv = Math.round((PW.fbm1(y / 9, seed + 1503, 2) - 0.5) * 5);
        L.rect(fx + wv - 3, y, fx + wv + 4, y + 1, PW.ramp(rock, 0.8)); L.rect(fx + wv - 1, y, fx + wv + 2, y + 1, [226, 240, 246]);
        L.px(fx + wv + 1, y, [190, 220, 234]); }
      L.rect(fx - 8, h - 6, fx + 10, h - 3, paddy); L.rect(fx - 3, h - 7, fx + 5, h - 5, [244, 250, 252]);
      trees(L, top, R, season, seed + 1530, 3, px - 60, px - 22, 0.3, 0.42); trees(L, top, R, season, seed + 1540, 3, px + 20, px + 50, 0.28, 0.4);
      return { fall: [fx - 3, fy, h - 7, 7] };
    });
    life.fall = { card: cr }; life.birds = { x: hx, y: cr.y - 6, p, n: 4, rx: 50, ry: 8 };
  } else if (kind === "pithead") {                       // Rustfield: the old pithead, long quiet - its great wheel still on the frame, ivy up the legs, moss on the
    // shed roofs, a stork on the cold chimney, the spoil heaps grown into green hills, young trees all round
    const p = 0.21, w = 320, hgt = 20 + r(21) * 6, h = Math.round(hgt + 126), rust = [176, 98, 64], iron = [112, 74, 66], slag = R.snow ? landCol : mixc(grass, [168, 120, 100], 0.3);
    const leafs = R.snow ? [[226, 232, 242]] : R.fol.map((c) => mixc(c, landCol, 0.2)), moss = R.snow ? [232, 236, 244] : mixc(R.fol[0], [150, 150, 110], 0.4);
    const cr = add("pit", w, h, p, hx - w / 2, (L) => {
      const top = hillTop(2, w * 0.5, w - 2, h - 1, hgt, seed + 1600);
      const heap = (hcx, hw, hh, sd) => massif(L, (x) => { const u = Math.abs(x - hcx) / hw;
        return u >= 1 ? h : h - 4 - hh * Math.pow(1 - u * u, 1.3) - (PW.fbm1(x / 9, sd, 2) - 0.5) * 3; }, hcx - hw, hcx + hw, h - 1, slag, sd, { ribs: 2 });
      heap(w / 2 - side * 92, 64, hgt + 38, seed + 1601); heap(w / 2 - side * 40, 44, hgt + 18, seed + 1602);   // the spoil heaps, rounded off and green
      land(L, top, R.snow ? landCol : mixc(landCol, grass, 0.45), seed + 16);
      const cx = Math.round(w * 0.5 + side * 22), gy = Math.round(top(cx)) + 2, fh = 80, ty = gy - fh, wr = 17, lg = 19, nb = 7;
      const beam = (x0, y0, x1, y1, c = iron) => { L.line(x0, y0, x1, y1, c); L.line(x0 + 1, y0, x1 + 1, y1, rust);
        L.line(x0 + 2, y0, x1 + 2, y1, PW.ramp(rust, 1.2)); };   // three wide: shade, iron red, its lit edge
      const hwAt = (y) => 4 + (lg - 4) * (gy - y) / -fh * -1;                                                 // the frame's half width at a height
      for (const dx of [-1, 1]) beam(cx + dx * lg - 1, gy, cx + dx * 4 - 1, ty);                              // the headframe's legs, braced across and crosswise
      for (let k = 1; k < nb; k++) { const y = gy - k * fh / nb, y1 = y + fh / nb, hw = hwAt(y), hw2 = hwAt(y1); L.line(cx - hw, y, cx + hw + 1, y, iron);
        L.line(cx - hw, y + 1, cx + hw + 1, y + 1, rust);
        L.line(cx - hw2, y1, cx + hw, y, PW.ramp(rust, 0.8)); if (k % 2) L.line(cx + hw2, y1, cx - hw, y, PW.ramp(rust, 0.7)); }
      beam(cx + 4 * side, ty + 2, cx + 62 * side, gy + 2); beam(cx + 2 * side, ty + 20, cx + 40 * side, gy + 2);   // its back stays, toward the winding house
      L.rect(cx - 8, ty - 2, cx + 9, ty + 1, iron); L.rect(cx - 8, ty - 2, cx + 9, ty - 1, PW.ramp(rust, 1.2));
      const wy = ty - wr - 1;                                                                                // the great wheel: a rim two wide, lit round its upper right, eight spokes, a hub
      for (let a = 0; a < 200; a++) { const an = a / 200 * Math.PI * 2, lit = Math.cos(an) - Math.sin(an) > 0.3;
        for (const rr of [wr, wr - 1]) L.px(Math.round(cx + Math.cos(an) * rr), Math.round(wy + Math.sin(an) * rr), rr === wr ? (lit ? PW.ramp(rust, 1.2) : iron) : rust); }
      for (let sp = 0; sp < 4; sp++) { const an = sp / 4 * Math.PI + 0.3;
        L.line(cx - Math.cos(an) * (wr - 2), wy - Math.sin(an) * (wr - 2), cx + Math.cos(an) * (wr - 2), wy + Math.sin(an) * (wr - 2), iron); }
      L.rect(cx - 2, wy - 2, cx + 3, wy + 3, rust); L.rect(cx - 1, wy - 1, cx + 2, wy + 2, [98, 160, 140]);
      const hx2 = cx + side * 64, hy = Math.round(top(hx2)) + 2;                                            // the winding house: brick, a slate roof, an arched window lit at dusk
      L.rect(hx2 - 11, hy - 14, hx2 + 11, hy, [142, 84, 70]); L.rect(hx2 - 11, hy - 14, hx2 - 9, hy, [112, 66, 58]);
      for (let y = hy - 12; y < hy; y += 3) L.rect(hx2 - 9, y, hx2 + 11, y + 1, [128, 76, 64]);
      for (let q = 0; q < 6; q++) L.rect(hx2 - 13 + q * 2, hy - 15 - q, hx2 + 13 - q * 2, hy - 14 - q, q === 5 ? PW.ramp(moss, 1.15) : q % 2 ? moss : [96, 94, 108]);   // moss over the slates
      PW.overgrow(L, hx2 - 6, hy - 13, hy, 6, leafs, seed + 1640, { dens: 0.8, fall: 0.8 });
      L.rect(hx2 - 2, hy - 9, hx2 + 2, hy - 3, [255, 206, 120], "lamp"); L.px(hx2 - 2, hy - 9, [142, 84, 70]); L.px(hx2 + 1, hy - 9, [142, 84, 70]);
      const sx = cx - side * 46, sy = Math.round(top(sx)) + 2;                                               // the sheds, saw-roofed
      for (let k = 0; k < 3; k++) { const x0 = sx - 18 + k * 12; L.rect(x0, sy - 9, x0 + 12, sy, [124, 108, 104]); L.rect(x0, sy - 9, x0 + 1, sy, [96, 84, 84]);
        for (let q = 0; q < 6; q++) L.rect(x0 + q * 2, sy - 10 - Math.floor(q / 2) - (q > 3 ? 1 : 0), x0 + 12, sy - 9 - Math.floor(q / 2), k === 1 ? (q % 2 ? moss : PW.ramp(moss, 0.84)) : q % 2 ? rust : PW.ramp(rust, 0.82)); }
      PW.overgrow(L, sx, sy - 9, sy, 18, leafs, seed + 1641, { dens: 0.5, fall: 0.8 });
      const kx = Math.round(cx + side * 92), ky = Math.round(top(kx)) + 2, kh = 50;                         // the chimney: a tapering brick stack, banded, cold now; ivy to its middle, a stork's nest on top
      for (let yy = 0; yy < kh; yy++) { const hw = 1.6 + yy / kh * 2, y = ky - kh + yy;
        for (let x = Math.round(kx - hw); x <= Math.round(kx + hw); x++) L.facet3Px(x, y, yy < 3 ? iron : yy % 9 === 4 ? [118, 70, 60] : [150, 86, 70], (x - kx) / (hw + 0.5), 1.12, 1, 0.74, 0.3, -0.3, -0.15); }
      PW.overgrow(L, kx, ky - Math.round(kh * 0.6), ky, 3, leafs, seed + 1642, { dens: 1.2, fall: 0.8, size: 0.9 });
      PW.storkNest(L, kx, ky - kh, R, 0.5);
      PW.overgrow(L, cx, gy - Math.round(fh * 0.6), gy, (y) => hwAt(y) + 1, leafs, seed + 1643, { dens: 0.9, fall: 0.9, size: 0.9 });   // ivy up the headframe's legs
      trees(L, top, R, season, seed + 1630, 3, w * (side > 0 ? 0.74 : 0.06), w * (side > 0 ? 0.94 : 0.26), 0.28, 0.42);
      trees(L, top, R, season, seed + 1631, 2, cx - side * 26 - 8, cx - side * 26 + 8, 0.24, 0.34); trees(L, top, R, season, seed + 1632, 2, w / 2 - side * 92 - 30, w / 2 - side * 92 + 30, 0.22, 0.3);
      return {};
    });
    life.birds = { x: hx, y: cr.y + 10, p, n: 5, rx: 40, ry: 9 };
  }
  cards.sort((a, b) => a.p - b.p);
  return { kind, water, mist, cards, life, plane: water ? null : mist ? mistMap(seed) : floorMap(region, season, seed), side };
}
PW.vistaCompose = compose;

/* ------------------------------------------------------------------ the place itself */

/* Started by the engine as the place comes near (well before, so that everything in it comes in from the right at its
 * own pace: nothing appears); the travelers stop and sit there (world.js); it ends when the last of it has gone by. */
const vista = { id: "vista", name: "A view opens", tier: "arc", regions: null, dur: 7200, layer: "far",
  when: () => false,
  init(e, E) {
    const w = E.world, un = w.camXf * NEAR, sp = E.pendingVista || { a: un + W + 60 + PW.VISTA.lead, b: un + W + 60 + PW.VISTA.lead + PW.VISTA.len, key: "x" + Math.round(w.camXf), seed: w.seed };
    E.pendingVista = null; e.key = sp.key; e.a = sp.a; e.b = sp.b; e.seed = sp.seed >>> 0; e.camSit = ((sp.a + sp.b) / 2 - SIT_X) / NEAR;
    e.scene = compose(w.region, w.season, e.seed, PW.vistaKind || null); w.vistaKey = e.key;
    const d0 = e.camSit - w.camXf;
    // nothing appears: a card that would already be in view at its own pace comes at the pace that brings it in from the right
    for (const c of e.scene.cards) if (d0 > 0 && c.sx + d0 * c.p < W + 4) { c.p = Math.min(0.5, (W + 4 - c.sx) / d0); }
    e.trail = Math.max(...e.scene.cards.map((c) => (c.sx + c.w + 20) / c.p), (MID[1] + 20) / 0.25);
  },
  draw(e, E, LS) {
    const w = E.world, g = E.g, d = w.camXf - e.camSit, un = w.camXf * NEAR, sc = e.scene;
    const near = [e.a - un, e.b - un], mid = [MID[0] - d * 0.25, MID[1] - d * 0.25];
    if (d > e.trail || w.prev) { w.vistaMid = null; w.vistaKey = null; return false; }      // gone by
    w.vistaMid = (near[0] + near[1]) / 2;                // where the clearing's middle is on screen (world.js stops them there)
    const [a, b] = mid, x0 = Math.max(0, a), x1 = Math.min(W, b), open = x1 > x0, yTop = Math.round(HORIZON) - 8, t = E.t;
    const P = PW.lightParams(LS, hazeOf(LS, 0.21), false), lit = (c) => `rgb(${c.map((v, i) => Math.round(clamp(v * P.m[i] + P.z[i], 0, 255)))})`;
    if (open && sc.plane) {
      // the valley floor on the one ground plane (the road's and the sea's): a row at depth Z moves at PAR.near / Z of
      // the road's pace and shows Z times as much of the world as at the near trees' foot (1 texel = 2 px there)
      const img = E.sprite("vistafloor|" + e.key, sc.plane, LS, sc.mist ? 0.12 : hazeOf(LS, 0.4)), Cn = un + W / 2 + (sc.mist ? t * 1.2 : 0), q = 2;   // (the cloud drifts, slowly)
      // (its top ragged, a few rows lower or higher by place: at one row across the gap it cut the far hills' feet with a
      // ruler line - the critic's pale slab with ruler edges, Mycelium)
      g.save(); g.beginPath(); for (let cx = Math.floor(x0 / 3) * 3; cx < x1; cx += 3) { const wx = Math.floor((cx + w.camXf * 0.08) / 3);   // (fixed to the far land, moving at its pace)
        const ek = clamp(1 - Math.min(cx - x0, x1 - cx) / 30, 0, 1) ** 1.5;   // (toward its ends it sinks: a valley seen between shoulders, not a block cut square)
        g.rect(Math.max(x0, cx), yTop + 2 + Math.round(PW.fbm1(wx / 9, 6101, 2) * 6 + PW.hash01(wx, 6102) * 1.5 + ek * (A - yTop)), Math.min(3, x1 - cx), H); } g.clip();
      for (let y = yTop; y < A; y++) {
        const Z = (A - HORIZON) / Math.max(0.6, y - HORIZON + 0.5);
        const dd = Math.min(VMD - 1, Math.floor((1 - 1 / Math.max(1, Z)) * VMD * 1.02)), sw = Math.min(VMW - 2, W * Z / q);
        const sx = ((((Cn - W / 2 * Z) / q) % VMW) + VMW) % VMW, w1 = Math.min(sw, VMW - sx), dw1 = W * w1 / sw;
        g.drawImage(img, sx, dd, w1, 1, 0, y, dw1, 1);
        if (w1 < sw) g.drawImage(img, 0, dd, sw - w1, 1, dw1, y, W - dw1, 1);
      }
      // air between here and there: the far rows go into the haze - in steps, whole rows, the step edges dithered row by
      // row (pixel art: no smooth gradient laid over)
      const hz = LS.haze.map((v, i) => Math.round(Math.min(255, (v * 0.7 + LS.horizon[i] * 0.3) * 255))), steps = [0.62, 0.52, 0.43, 0.35, 0.27, 0.2, 0.14, 0.08, 0.03, 0];   // (eight steps: four read as stripes - critic 24 Nov)
      for (let y = yTop; y < A; y++) {
        const tt = (y - yTop) / (A - yTop) * 9.4, k = Math.floor(tt), f = tt - k, s = (y % 2) && f > 0.6 ? k + 1 : k, al = steps[Math.min(9, s)];
        if (al) { g.fillStyle = `rgba(${hz},${al})`; g.fillRect(0, y, W, 1); }
      }
      g.restore();
    }
    const yW = Math.round(HORIZON) + 2;                  // the lake's far edge
    // still water: its own body, lit as the scene is (what it mirrors - the sky nearly whole far off - is the mirror's, by
    // Fresnel: gpass mirrorCol). Each row's colour, for the water itself and for whatever is mixed into it (a sail's)
    const R = PW.seasonReg(w.region, w.scene[1]), body = sc.water && (sc.water.ice ? [214, 228, 244] : sc.water.still ? mixc(R.far, [150, 190, 210], 0.6) : R.sea || mixc(R.far, [60, 110, 150], 0.6)).map((v, i) => v * P.m[i] + P.z[i]);
    const waterAt = () => body.map((v) => Math.round(clamp(v, 0, 255)));
    const mixIn = (c, y, k) => { const wv = waterAt(y); return `rgb(${c.map((v, i) => Math.round(clamp(v * P.m[i] + P.z[i], 0, 255) * k + wv[i] * (1 - k)))})`; };
    if (open && sc.water) {
      E.gbFace = E.gb ? (sc.water.ice ? E.gb.ICE : E.gb.WATER) : null;   // (water or ice to the G-buffer: it mirrors what stands in and beyond it by its gloss, reflect.js)
      for (let y = yW; y < A; y++) { g.fillStyle = `rgb(${waterAt(y)})`; g.fillRect(x0, y, x1 - x0, 1); }
      E.gbFace = null;
      if (sc.water.ice) {                                // snow lying on the ice in long windblown drifts, fixed where they lie (each row at its own depth's pace)
        g.fillStyle = lit([244, 247, 252]); const Cn = un + W / 2;
        for (let y = yW + 2; y < A; y++) { const Z = (A - HORIZON) / (y - HORIZON + 0.5), cell = 90, X0 = Cn - W / 2 * Z;
          for (let c = Math.floor(X0 / cell); c * cell < X0 + W * Z; c++) { if (hash01(c * 131 + y * 7, e.seed % 977) < 0.8) continue;
            const xs = (c * cell + hash01(c, y) * cell - X0) / Z, xa = Math.max(x0, E.snap(xs)), xb = Math.min(x1, E.snap(xs + (30 + hash01(c, y + 5) * 70) / Z));
            if (xb > xa) g.fillRect(xa, y, xb - xa, 1); } }
      }
    }
    // the water's surface: the same plane water as the sea's and the mere's (each row in its own place on the water, so a
    // ring stays where it fell); rain, the wind, a fish rising and the sail's wake push it; drawn after the mirror: crests,
    // troughs, the mirrored picture bent where it slopes (lakes.surface does the same for the ponds, streams and puddles)
    let vf = null;
    if (open && sc.water && !sc.water.ice && !(PW.off && PW.off.has("lakes"))) {
      // the lake on the one wave field of plane water (water.js PlaneWater): rows at their depth's pace, rain, the wind, fish
      const pw = e.pw || (e.pw = new PW.PlaneWater(e.seed));
      pw.frame(E, { x0, x1, yW, yB: A, cam: d, rate: (y) => NEAR / ((A - HORIZON) / Math.max(0.6, y - HORIZON + 0.5)), ruffle: sc.water.still ? 0.05 : 0.3, fish: true });
      if (E.notePlane) E.notePlane(pw);
      for (const bt of sc.life.boats) if (hash01(pw.fr * 7 + Math.round(bt.ph * 100), 61) < (E.dtLast || 0.033) * 2) pw.poke(E.snap(bt.x0 - d * bt.p + Math.sin(t * 0.011 + bt.ph) * 46) - 3, footOf(bt.p) + 3, 0.35);   // the sail's wake
      vf = pw;
    }
    // the cards, far to near, each at its own pace; on a lake each one mirrored below its foot, the image broken by
    // the water's slow movement (row by row, a pixel either way)
    for (const c of sc.cards) {
      const x = c.sx - d * c.p; c.x = x; if (x > W || x + c.w < 0) continue;
      const hz = hazeOf(LS, c.p), s = E.sprite("vista|" + e.key + "|" + c.id, c.a, LS, hz, false, c.land), xs = E.snap(x), foot = c.y + c.h;
      // (on the water each card is mirrored about its foot as every mirror shows what stands on it: reflect.js)
      g.drawImage(s, xs, c.y);
      if (c.a.anim) E.chunkAnims(c.a.anim, x, c.y, LS, hz, 1);
      if (c.a.glints) E.glints(c.a.glints, xs, Math.round(c.sx), LS, 1 - hz * 0.5, c.y);
    }
    g.globalAlpha = 1;
    if (vf) {                                            // the surface over the water, never over a card standing in it (after the mirror)
      const onCard = (x, y) => sc.cards.some((c) => c.id !== "shore" && x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h);
      E.afterMirror.push(() => vf.surface(E, LS, x0, x1, onCard));
    }
    if (open) {
      g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, H); g.clip();
      // glints on the water where the sun's light comes off it: a few at a time, each a moment
      const sl = LS.sunL, gl = sl ? Math.min(1, sl.k * 1.5) : 0;
      if (sc.water && !sc.water.ice && gl > 0) {
        const sx = W / 2 + clamp(sl.x * 1.6, -1, 1) * W * 0.42; g.fillStyle = `rgb(${(LS.light || [1, 1, 1]).map((v) => Math.round(Math.min(255, v * 255)))})`;
        for (let y = yW + 1; y < A; y++) for (let k = 0; k < 3; k++) { const hx = sx + (PW.hash2(y, k, Math.floor(t * 0.7 + y * 0.37 + k)) - 0.5) * (4 + (y - yW) * 1.6);
          if (PW.hash2(y, k + 9, Math.floor(t * 0.7 + k * 3.1)) > 0.8 - 0.25 * gl) g.fillRect(Math.round(hx), y, 1 + (y - yW > 12 ? 1 : 0), 1); }
      }
      // a sail on the lake, drifting about as fast as a cloud
      for (const bt of sc.life.boats) {
        const bx = E.snap(bt.x0 - d * bt.p + Math.sin(t * 0.011 + bt.ph) * 46), by = footOf(bt.p) + 2;
        if (bt.rig && PW.propReady && PW.propReady("sea-" + bt.rig)) {   // a rigged boat (the harbour's), heading the way it is moving
          PW.blitProp(E, `sea-${bt.rig}${Math.cos(t * 0.011 + bt.ph) >= 0 ? "" : "-l"}`, bx, by + 1, LS, { haze: hazeOf(LS, bt.p), shadow: false }); continue; }
        g.fillStyle = lit([92, 70, 54]); g.fillRect(bx - 3, by, 7, 1); g.fillRect(bx - 2, by + 1, 5, 1);
        g.fillStyle = lit(bt.sail); for (let k = 0; k < 6; k++) g.fillRect(bx, by - 1 - k, Math.max(1, 4 - Math.floor(k * 0.7)), 1);
        g.fillStyle = lit([70, 56, 46]); g.fillRect(bx - 1, by - 7, 1, 7);
        for (let k = 0; k < 4; k++) { g.fillStyle = mixIn(bt.sail, by + 2 + k, 0.4);
          g.fillRect(bx + (Math.sin(t * 0.7 + k) > 0.5 ? 1 : 0), by + 2 + k, Math.max(1, 4 - k), 1); }   // its reflection, mixed into the water
      }
      g.restore();
    }
    // the mountain's plume, in the one air; water coming down the fall (small bright dashes slipping down it); lights over
    // the fen's water after dusk, wandering slowly, each with its gleam on the water below
    if (sc.life.plume) { const pl = sc.life.plume; E.chimneySmoke([[pl.x, pl.card.y + pl.y, 5]], pl.card.x, LS, 1); }
    if (sc.life.fall && sc.life.fall.card.fall) { const c = sc.life.fall.card, [fx, fy0, fy1, fw] = c.fall, len = fy1 - fy0; g.fillStyle = lit([250, 252, 255]);
      for (let k = 0; k < 7; k++) { const ph = (t * 0.5 + k / 7 + hash01(k, 3) * 0.1) % 1, y = Math.round(c.y + fy0 + ph * ph * len);
        g.fillRect(E.snap(c.x + fx + 2 + Math.round(hash01(k, 4) * (fw - 4))), y, 1, 2); }
      g.fillStyle = lit([226, 234, 242]); for (let k = 0; k < 4; k++) { const ph = (t * 0.12 + k / 4) % 1;
        g.fillRect(E.snap(c.x + fx - 3 + k * 4 + Math.sin(t * 0.3 + k) * 1.5), Math.round(c.y + fy1 - ph * 5), 2, 1); } }   // the spray at its foot
    const wz = sc.life.wisps, wk = wz ? clamp(LS.night * 2 - 0.3, 0, 1) : 0;
    if (wk > 0 && open) { g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, H); g.clip(); const fy = footOf(wz.p);
      for (let k = 0; k < wz.n; k++) { const sl = 0.5 + 0.5 * Math.sin(t * (0.05 + 0.02 * hash01(k, 7)) + k * 2.4), x = E.snap(wz.x - d * wz.p + (hash01(k, 8) - 0.5) * 170 + Math.sin(t * 0.021 + k * 1.9) * 16), y = Math.round(fy - 4 - hash01(k, 9) * 12 - Math.sin(t * 0.034 + k) * 3);
        const b = wk * (0.35 + 0.65 * sl); if (b < 0.15) continue;   // each a glowing body (its own light: the glow), its gleam on the water below
        g.fillStyle = PW.glowCss(wz.col.map((v) => v * b), LS); g.fillRect(x, y, 1, 1); E.fx.glow.draw(g, x * 2 + 1, y * 2 + 1, 6, wz.col, b * 0.8); }   // (its gleam on the water below: a light's, drawn out by the mirror - reflect.js)
      g.restore(); }
    // smoke from a chimney or two, rising slowly and leaning with the wind; birds turning over the subject
    if (LS.night <= 0.6) E.chimneySmoke(sc.life.smoke.map((sm, i) => [sm.card.x + sm.x, sm.card.y + sm.y, 1, i * 37]), 0, LS, 0.75);   // (the same threads as every chimney's)
    const bd = sc.life.birds;
    if (bd && LS.night < 0.5 && w.weather !== "storm") {
      g.fillStyle = lit([52, 48, 56]);
      for (let k = 0; k < bd.n; k++) {
        const ang = t * (0.11 + 0.02 * (k % 3)) + k * 2.1, x = E.snap(bd.x - d * bd.p + Math.cos(ang) * bd.rx * (0.6 + 0.4 * hash01(k, 5))), y = Math.round(bd.y + Math.sin(ang * 1.3 + k) * bd.ry - k * 2);
        if (x < -4 || x > W + 4) continue;
        const up = Math.sin(t * 2.2 + k * 1.7) > 0; g.fillRect(x, y, 1, 1); g.fillRect(x - 1, y + (up ? -1 : 0), 1, 1); g.fillRect(x + 1, y + (up ? -1 : 0), 1, 1);
      }
    }
    return true;
  } };
PW.CATALOG.push(vista);
})(typeof self !== "undefined" ? self : globalThis);
