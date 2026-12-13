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
function land(L, topAt, col, seed, x0 = 0, x1 = L.W, yMax = L.H) {   // (yMax: the land's foot, where it is not the card's)
  const c = [PW.ramp(col, 1.1), PW.ramp(col, 1.05), col, PW.ramp(col, 0.93)].map((v) => v.map((q) => q / 255));
  for (let x = Math.max(0, x0); x < Math.min(L.W, x1); x++) {
    const top = topAt(x); if (top >= L.H) continue;
    const sl = (topAt(x + 2) - topAt(x - 2)) / 4, hh = L.H - top;
    for (let y = Math.max(0, Math.ceil(top)); y < Math.min(L.H, yMax); y++) {
      const k = y - top, p = PW.fbm2(x / 34, y / 8, seed + 5, 2), v = k < 1.5 ? c[0] : p > 0.6 ? c[1] : p < 0.4 ? c[3] : c[2];
      // and its cover in clumps (the maker, gallery 5 Dec: the hills "flat coloured", "no texture"; a hill under greenery reads
      // as crowns and bushes): small rounded masses, lit on top, a shadow under each, wider than tall as seen across a valley
      const q = PW.fbm2(x / 5, y / 2.4, seed + 9, 2), qa = PW.fbm2(x / 5, (y - 1) / 2.4, seed + 9, 2), qb = PW.fbm2(x / 5, (y - 2) / 2.4, seed + 9, 2);
      const t = k < 1.5 ? 1 : q > 0.6 && qa <= 0.6 ? 1.07 : q > 0.6 ? 1.02 : qa > 0.6 || qb > 0.6 ? 0.86 : 1, ny = t > 1.04 ? -0.85 : t < 0.9 ? 0.3 : null;
      L.cn = true; L.cnx = clamp(sl * Math.exp(-k / (8 + hh * 0.6)), -0.8, 0.8); L.cny = ny ?? -0.75 * Math.exp(-k / 6) - 0.1;
      L.set(y * L.W + x, Math.min(1, v[0] * t), Math.min(1, v[1] * t), Math.min(1, v[2] * t));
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
  const RB = rockBlocks(seed + 8, clamp(h / 3, 10, 22), 0.9);   // (big planes: a few to a flank, not a net of cells)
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
      // the cliff: rock in blocks (rockPx), the face turned toward the light on the lit flank and away on the other, grass
      // on a block's top lip here and there
      if (rockPx(L, x, y, rock, RB, { lean: u * 0.6, brow: k < 1.5, grass: g[1] })) continue;
    }
  }
  return topAt;
}
/* Rock in blocks (the maker, 4 Dec: the crag's upright buttress stripes "suck", "bad texture again"; references: Sea of Stars'
 * cliffs - rounded chunks stacked, each with its lit top and its dark crack below - and the moonlit canyon's big planes).
 * The face is broken into blocks of many sizes (a cell pattern: each pixel belongs to the nearest of points scattered over
 * a grid, the grid's cells bs tall and bs * bed wide - bed > 1 bedded rock, < 1 columns), each block its own plane turned
 * a little toward or away from the light and its own tone; along a block's top where the one above ends, a lit lip
 * (it faces up); along its foot and its shaded side, a dark crack; low in a block, a little darker (the ground's
 * shadow under each). Never one stripe repeated. */
const rockBlocks = (seed, bs, bed = 1.3) => {
  const cw = bs * bed, ch = bs, memo = new Map();
  const pt = (i, j) => { const key = i * 4099 + j; let q = memo.get(key);
    if (!q) { const big = hash01(i * 11 + j * 7, seed + 5) < 0.3;   // (some blocks twice the size: the eye reads a few big masses, not a net)
      q = [(i + 0.1 + 0.8 * hash01(i * 31 + j, seed + 1)) * cw, (j + 0.1 + 0.8 * hash01(i * 17 + j * 5, seed + 2)) * ch, hash01(i * 7 + j * 13, seed + 3), hash01(i * 3 + j * 29, seed + 4), big ? 0.55 : 1]; memo.set(key, q); }
    return q; };
  return (x, y) => {   // -> [block id, its point's y, the gap to the next block (px), its two dice]
    const i0 = Math.floor(x / cw), j0 = Math.floor(y / ch); let d1 = 1e9, d2 = 1e9, best = null, bi = 0;
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) { const q = pt(i, j), dx = Math.abs(x - q[0]) / bed, dy = Math.abs(y - q[1]);
      const d = (Math.max(dx, dy) * 0.75 + 0.25 * Math.sqrt(dx * dx + dy * dy)) * q[4];   // (mostly the larger of the two: blocks with straight sides and corners, as jointed rock breaks)
      if (d < d1) { d2 = d1; d1 = d; best = q; bi = i * 4099 + j; } else if (d < d2) d2 = d; }
    return [bi, best[1], d2 - d1, best[2], best[3]];
  };
};/* One pixel of rock in blocks (rockBlocks rb): col its colour; o.lean: which way the whole face is turned (-1 left .. 1
 * right), o.brow: the very top of the mass (lit, facing up), o.grass: grass on some of the lips. Returns true when drawn. */
function rockPx(L, x, y, col, rb, o = {}) {
  const [id, py, gap, a, b] = rb(x, y), lean = o.lean || 0, up = rb(x, y - 1)[0], dn = rb(x, y + 1)[0];
  // the mass first (its lit flank and its shaded flank: what the eye reads from across the valley), each block turned a
  // little its own way; only some joints open (a net of cracks over all of it read as paving - 4 Dec)
  const face = (a - 0.5) * 0.9 + lean * 1.0 > 0 ? 1 : -1, tone = 0.92 + 0.14 * b, open = (j) => hash01(Math.min(id, j) * 7 + Math.max(id, j), 4521) < (o.joints ?? 0.22);   // (o.joints: the share of joints that show - fewer on rock seen from far off, where a net of them reads as paving)
  if (o.brow || (up !== id && open(up))) {                // a lip: the block's top standing out, catching the light
    if (o.grass && !o.brow && hash01(x >> 2, id) > 0.6) { L.cn = true; L.cnx = 0; L.cny = -0.8; L.px(x, y, o.grass); if (hash01(x, id + 3) > 0.5) L.px(x, y - 1, o.grass); L.cn = false; return true; }   // grass and bushes that found the ledge
    facet(L, x, y, col, face, -0.85, tone * 1.06); return true; }
  if (dn !== id && open(dn)) { facet(L, x, y, col, -1, 0.3, tone * 0.74); return true; }   // the shadow under the lip above
  if (gap < 0.6 && open(id + 1)) { facet(L, x, y, col, -1, -0.1, tone * 0.82); return true; }   // an upright joint, a narrow dark
  // (each plane in its own light: the lit ones a little warm, the shaded ones a little cool - the critic, 4 Dec: "push hue,
  // not just value")
  facet(L, x, y, face > 0 ? mixc(col, [222, 196, 150], 0.12) : mixc(col, [112, 124, 156], 0.16), face, -0.25, tone * (y > py + 4 ? 0.97 : 1));
  return true;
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

/* A giant tree, grown so (the maker, gallery 4 Dec: the great tree "looks like an oversized version of a small tree"; make it
 * "more twisted or architectural"). What only a giant has (references: Árbol del Tule's fluted trunk, the Major Oak's
 * low propped boughs, banyans' and kapoks' buttress roots, the camphor in Totoro): a trunk of many strands twisting round
 * each other, roots standing out from it as walls, boughs that run out near level, dip and rise, forking three deep, and
 * a crown broken into many lobes with sky between them, its leaf texture fine for its size. s: 1 = about 100 px tall.
 * Returns where things can stand on it: { fork: [x, y], boughs: [[x, y, dir]...] (low boughs' level stretches) }. */
function giantTree(L, cx, gy, s, fol, seed, bark = [92, 68, 54]) {
  const R = (n) => hash01(n, seed + 900), dk = PW.ramp(bark, 0.78), lt = PW.ramp(bark, 1.08), out = { boughs: [] };
  // the roots: walls of wood running out from the trunk's foot, arched where they leave it
  for (let i = 0; i < 9; i++) { const sd = i % 2 ? 1 : -1, x0 = cx + sd * (4 + R(i) * 12) * s, x1 = cx + sd * (24 + R(i + 20) * 34) * s, ht = (8 + R(i + 40) * 10) * s;
    let px = x0, py = gy - ht; for (let t = 1; t <= 10; t++) { const u = t / 10, x = x0 + (x1 - x0) * u, y = gy - ht * Math.pow(1 - u, 1.6) - 1;
      PW.limb(L, px, py, x, y, Math.max(2, (7 - 5 * u) * s), i % 3 ? bark : dk, sd); px = x; py = y; } }
  // the trunk: strands twisting round each other up to the fork, each its own tone (the flutes)
  const fy = gy - 44 * s, n = 6;
  for (let i = 0; i < n; i++) { const b = (i - (n - 1) / 2) / ((n - 1) / 2), ph = R(i + 60) * 6;
    let px = cx + b * 15 * s, py = gy; for (let t = 1; t <= 14; t++) { const u = t / 14, x = cx + b * (15 - 8 * u) * s + Math.sin(u * 4.2 + ph) * 3.5 * s * (1 - u * 0.3), y = gy - (gy - fy) * u;
      PW.limb(L, px, py, x, y, (9 - 3 * u) * s, [dk, bark, lt, bark, dk, bark][i], b < 0 ? -1 : 1); px = x; py = y; } }
  out.fork = [cx, fy];
  // the boughs: out from the fork, near level and dipping for the low ones, steeper higher up, forking three deep; leaf
  // lobes at the last tips
  const tips = [];
  const bough = (x, y, a, len, w, d, sag) => { let px = x, py = y; const segs = 5;
    for (let t = 1; t <= segs; t++) { const u = t / segs, aa = a - sag * Math.sin(u * Math.PI) * Math.sign(Math.cos(a)) + (R(x * 3 + t + d) - 0.5) * 0.35;
      const x2 = px + Math.cos(aa) * len / segs, y2 = py - Math.sin(aa) * len / segs; PW.limb(L, px, py, x2, y2, Math.max(1.5, w * (1 - 0.4 * u)), bark, Math.cos(a) < 0 ? -1 : 1);
      if (d === 3 && sag > 0.2 && t === 3) out.boughs.push([x2, y2, Math.sign(Math.cos(a))]); px = x2; py = y2; }
    if (d >= 2) tips.push([px, py]);                  // (lobes at the inner forks too: a crown only at the tips was a hollow wreath)
    if (d <= 1) { tips.push([px, py]); return; }
    const kids = 2 + (R(px + d) < 0.5 ? 1 : 0);
    for (let k = 0; k < kids; k++) bough(px, py, a + (k - (kids - 1) / 2) * 0.62 + 0.12 * (R(px + k) - 0.5) + (Math.cos(a) > 0 ? 0.1 : -0.1) * 0, len * 0.62, w * 0.55, d - 1, sag * 0.4); };
  const main = [[Math.PI - 0.08, 46, 0.35], [Math.PI - 0.5, 40, 0.15], [Math.PI - 0.95, 34, 0.05], [Math.PI / 2 + 0.12, 30, 0], [Math.PI / 2 - 0.2, 32, 0], [0.95, 36, 0.05], [0.5, 40, 0.15], [0.06, 48, 0.35]];
  main.forEach(([a, len, sag], i) => bough(cx + Math.cos(a) * 6 * s, fy + (sag > 0.2 ? 6 : 0) * s, a + (R(i + 80) - 0.5) * 0.12, len * s * 0.62, 8 * s * (sag > 0.2 ? 1 : 0.85), 3, sag));
  if (!fol) { for (const [x, y] of tips) L.px(Math.round(x), Math.round(y) - 1, [236, 240, 248]); return out; }
  // the crown: a lobe of small bundles at each tip, lit from above (the bundles low in a lobe a notch darker), the
  // lobes far and low first; sky between them
  const B = [];
  tips.forEach(([x, y], t) => { const lr = (10 + R(t + 200) * 6) * s * 0.7, nb = 13 + Math.floor(R(t + 220) * 6);
    for (let k = 0; k < nb; k++) { const a = R(t * 31 + k) * Math.PI * 2, d = Math.sqrt(R(t * 17 + k + 5)) * lr;
      B.push([x + Math.cos(a) * d * 1.25, y - 3 * s + Math.sin(a) * d * 0.8, (3.2 + R(t * 7 + k) * 2.6) * s * 0.62, (Math.sin(a) * d) / lr]); } });
  B.sort((p, q) => (p[0] * 0.4 - p[1]) - (q[0] * 0.4 - q[1]));
  B.forEach(([x, y, r, lo], k) => { const c = fol[PW.fbm2(x / 40, y / 30, seed + 77, 2) > 0.6 && fol.length > 1 ? 1 : 0];
    PW.leafBundle(L, x, y, r * 1.15, r * 0.85, PW.ramp(c, 0.86 + 0.22 * k / B.length - 0.1 * Math.max(0, lo)), { seed: k + seed }); });
  return out;
}

/* ------------------------------------------------------------------ the valley floor */

/* The floor as a map seen from above, laid on the ground plane row by row (so the near fields pass faster than the far
 * ones). R: the land as it lies. A farmed land has fields in its colours with hedges between; a wild one (FARMED below)
 * its own ground in drifts and patches, no hedge, no furrow (the maker's markup 4 Dec, the Hollow: "are these fields?").
 * A river wanders away across it; o.loop {X, D, rx, ry} bends it round a great loop about texel X, row D (the oxbow). */
const VMW = 1536, VMD = 72, VQ = 2;
const FARMED = new Set(["greenmere", "applewick", "reedwater", "tidewatch", "rustfield", "jadestep", "emberwood"]);
const rowOfZ = (Z) => (1 - 1 / Z) * VMD * 1.02;           // the map's row at depth Z (draw(): dd), and back
const zOfRow = (d) => 1 / (1 - d / (VMD * 1.02));
function floorMap(R, region, seed, o = {}) {
  const rng = new Rng(seed), rgba = new Uint8ClampedArray(VMW * VMD * 4), emit = new Uint8Array(VMW * VMD);
  const snow = !!R.snow, dk = (c, k) => c.map((v) => Math.round(v * k));
  const pal = snow ? [[236, 240, 246], [222, 228, 238], [210, 218, 230], [244, 246, 250]]
    : [R.grass, R.grass, R.mid, dk(R.grass, 0.9), mixc(R.grass, R.dirt, 0.35), ...(rng.random() < 0.6 && R.dress ? [mixc(R.dress[0], R.grass, 0.55)] : [])];
  const put = (x, d, c) => { if (d < 0 || d >= VMD) return; x = ((Math.round(x) % VMW) + VMW) % VMW; const o = (d * VMW + x) * 4; rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255; };
  const hedge = snow ? [170, 178, 190] : dk(R.fg || R.mid, 1.25), tree = snow ? [130, 140, 150] : dk(R.fol ? R.fol[0] : R.mid, 0.72);
  if (FARMED.has(region) || o.fields) for (let d0 = 0; d0 < VMD;) {
    const dh = 4 + rng.integers(0, 6) + Math.floor(d0 / 8), d1 = Math.min(VMD, d0 + dh);
    for (let x0 = 0; x0 < VMW;) {
      const fw = 22 + rng.integers(0, 60), c = rng.choice(pal), furrow = rng.random() < 0.3, j = rng.random() * 0.06 - 0.03;
      for (let d = d0; d < d1; d++) for (let x = x0; x < Math.min(VMW, x0 + fw); x++) put(x, d, c.map((v) => Math.min(255, v * (furrow && (d - d0) % 2 ? 0.94 : 1) * (1 + j))));
      if (rng.random() < 0.5) for (let d = d0; d < d1; d++) put(x0, d, hedge);
      if (rng.random() < 0.5) for (let i = 0; i < 2; i++) { const tx = x0 + rng.integers(0, fw), td = d0 + rng.integers(0, dh); put(tx, td, tree); put(tx + 1, td, tree); }
      x0 += fw;
    }
    d0 = d1;
  } else {                                                // wild ground: drifts of its colours, long across and thin in depth as a plain seen from above is
    const wild = [R.grass, R.mid || R.grass, dk(R.grass, 0.92), mixc(R.grass, R.dirt || R.grass, 0.25)], dens = R.fol ? 0.012 : 0.002;
    for (let d = 0; d < VMD; d++) for (let x = 0; x < VMW; x++) { const a = x / VMW * Math.PI * 2, sc = 3 + d * 0.12;
      const v = PW.fbm2(Math.cos(a) * 14 + 30, d / sc + Math.sin(a) * 14, seed + 41, 3), q = PW.fbm2(Math.cos(a) * 40 + 9, d / (sc * 0.5) + Math.sin(a) * 40, seed + 42, 2);
      put(x, d, wild[v > 0.6 ? 1 : v < 0.38 ? 2 : q > 0.66 ? 3 : 0]);
      if (hash01(x * 131 + d, seed + 43) < dens * (1 + 2 * v)) { put(x, d, tree); put(x + 1, d, tree); } }
  }
  const water = snow ? [196, 210, 226] : [170, 204, 228], bank = snow ? [176, 186, 198] : dk(R.dirt, 0.95);
  const blot = (x, d, hw) => { for (let q = -hw - 1; q <= hw + 1; q++) { const v = Math.abs(q) > hw ? bank : water; put(x + q, d, v); } };
  // a river far off reads by its shine (it holds the sky, paler than any field) and by the dark line of trees along its
  // banks (Cole's Oxbow; a low eye sees a loop as bright strips one behind another, joined at their ends)
  const shine = snow ? [226, 236, 246] : [232, 244, 252], alder = dk(R.fol ? R.fol[0] : R.mid, 0.62);
  const blotL = (x, d, hw, inner) => { for (let q = -hw - 3; q <= hw + 3; q++) { const a = Math.abs(q);
    if (inner) { if (a <= hw) put(x + q, d, shine); } else if (a === hw + 1) put(x + q, d, bank); else if (a > hw + 1 && hash01(Math.round(x + q) * 7 + d, seed + 61) < 0.45) put(x + q, d, alder); } };
  if (o.loop) {                                           // the oxbow: in from the near edge, round the loop nearly to its own neck, away to the far hills
    // (it comes up past the loop's outer side to the far side, swings round it - far, left, near, right - to within a
    // short neck of where it came in, and goes away: never across itself)
    const { X, D, rx, ry } = o.loop, pts = [], a0 = Math.PI * 0.5 + 0.42, turn = Math.PI * 2 * 0.9, at = (an) => [X + Math.cos(an) * rx, D + Math.sin(an) * ry];
    const [sx, sd] = at(a0), ox = X - rx * 1.45;
    for (let d = 0; d <= D + ry + 2; d += 0.25) pts.push([ox + 10 * Math.sin(d / 6) * (1 - d / (D + ry + 2)), d]);
    for (let t = 0; t <= 1; t += 0.02) pts.push([ox + (sx - ox) * t, D + ry + 2 + (sd - D - ry - 2) * t]);
    for (let t = 0; t <= 1; t += 0.0015) pts.push(at(a0 + t * turn));
    const [ex, ed] = pts[pts.length - 1]; for (let d = ed; d < VMD; d += 0.25) pts.push([ex + (d - ed) * 5 + 6 * Math.sin(d / 3), d]);
    // (the banks and their trees, then the water over them; near, the water a row or two deep as well as wide - one row a
    // strip read as dashes, "where is the river?" - the critic, 4 Dec)
    for (const inner of [false, true]) for (const [x, d] of pts) { const hw = Math.max(1, Math.round(5 - d / 12)), dd = d < 34 ? 2 : d < 50 ? 1 : 0;
      for (let k = -dd; k <= dd; k++) blotL(x, Math.round(d) + k, hw, inner); }
  } else {
    const bx = rng.integers(0, VMW), a1 = 30 + rng.random() * 40, p1 = rng.random() * 6, f1 = 7 + rng.random() * 6, dir = rng.random() < 0.5 ? -1 : 1;
    for (let d = 0; d < VMD; d++) {                                         // the river: wide near, a thread far off
      const cx = Math.round(bx + a1 * Math.sin(d / f1 + p1) + 10 * Math.sin(d / 2.9 + p1 * 2) + d * 3 * dir), hw = Math.max(1, Math.round(5 - d / 15));
      for (let x = cx - hw - 1; x <= cx + hw + 1; x++) put(x, d, Math.abs(x - cx) > hw ? bank : water);
    }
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
      // snow lying in the gullies below the cap, in streaks down them (o.gullies: Skyreach's peaks - their strata were "why
      // stripes?", markup 4 Dec; snow keeps to the gullies where the wind cannot reach it)
      if (o.gullies && c !== o.cap && rib && dy > 0 && PW.fbm2(x / 3, y / 14, seed + 9, 2) > 0.55 - 0.25 * Math.exp(-dy / 50)) { c = o.cap; kk = face > 0 ? 1 : 0.9; }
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
  // its windows at their true size (o.win: [w, h] px - a window a metre wide and two high; 2 x 4 px slits on a 30 m tower
  // read as "tiny windows?" - markup 4 Dec): round-headed, dark inside, a lit sill, staggered up the stair
  const [ww, wh] = o.win || [2, 4];
  for (let k = 0; k < (o.slits || 0); k++) { const yy = Math.round(h * (0.22 + 0.6 * k / Math.max(1, o.slits - 1 || 1))), wx = Math.round(cx + lean * yy + ((k % 2) * 2 - 1) * w * 0.14 - ww / 2), wy = gy - yy - wh;
    if (o.ruin && yy > h - 10) continue;
    for (let r = 0; r < wh; r++) { const inset = r === 0 && ww > 2 ? 1 : 0; L.rect(wx + inset, wy + r, wx + ww - inset, wy + r + 1, r < 2 ? [28, 26, 32] : [40, 36, 40]); }
    L.faced([0, -0.85], () => L.rect(wx - 1, gy - yy, wx + ww + 1, gy - yy + 1, PW.ramp(col, 1.15))); }
}
/* A pagoda fungus grown giant (the maker, gallery 4 Dec: the giant caps were "a large version of a small thing instead of
 * something that has grown to be large", their bases "weird"; "mushrooms make all sorts of really weird and fantastic
 * shapes"). After Podoserpula, the real pagoda fungus - caps in tiers up one stem - and the fungal forest of Nausicaä: a
 * fluted stem, a tier of shelf-caps every few metres narrowing upward, each seen from below as we stand under it (its rim
 * lit, its gills fanning in to the stem, glowing a little after dark), a small cone on top, and at its foot no flared
 * "foot" but the mycelium's cords running out over the ground like roots. h: its height in px. */
function pagodaFungus(L, cx, gy, h, col, seed, o = {}) {
  const R = (n) => hash01(n, seed + 1500), stem = o.stem || [226, 214, 200], sw = Math.max(3, h * 0.075), bend = (R(1) - 0.5) * h * 0.16;
  const sxAt = (t) => cx + bend * Math.sin(t * Math.PI * 0.9) + (R(2) - 0.5) * h * 0.04 * t;   // the stem's line, t 0 foot .. 1 top
  for (let i = 0; i < 9; i++) { const sd = i % 2 ? 1 : -1, len = h * (0.14 + R(10 + i) * 0.22); let px = cx + sd * sw * 0.3, py = gy;   // the cords
    for (let t = 1; t <= 8; t++) { const u = t / 8, x = cx + sd * (sw * 0.3 + len * u), y = gy - 1 + Math.round(Math.sin(u * 5 + i) * 1.2) + Math.round(u * 2);
      PW.limb(L, px, py, x, y, Math.max(1.2, sw * 0.42 * (1 - u * 0.8)), PW.ramp(stem, 0.9), sd); px = x; py = y; } }
  const segs = 12; for (let t = 0; t < segs; t++) { const a = t / segs, b = (t + 1) / segs;   // the stem, tapering a little, fluted
    PW.limb(L, sxAt(a), gy - h * a, sxAt(b), gy - h * b, sw * (1.25 - 0.45 * a), stem, 1); }
  for (let y = Math.round(gy - h); y < gy; y++) { const t = (gy - y) / h, x0 = sxAt(t), hw = sw * (1.25 - 0.45 * t) / 2;
    for (let f = -1; f <= 1; f += 2) if (R(y >> 2) < 0.8) L.faced([f * 0.5, 0], () => L.px(Math.round(x0 + f * hw * 0.4), y, PW.ramp(stem, 0.84))); }   // its flutes
  const n = o.tiers || 5 + Math.floor(R(3) * 2);
  for (let i = 0; i < n; i++) { const t = 0.3 + 0.62 * Math.pow(i / (n - 1), 0.95), y0 = Math.round(gy - h * t), x0 = sxAt(t), wi = h * (0.4 - 0.26 * i / (n - 1)) * (0.9 + R(20 + i) * 0.2);
    const dep = Math.max(2, Math.round(wi * 0.16)), droop = Math.max(1, Math.round(wi * 0.08)), th = Math.max(2, Math.round(wi * 0.06));
    const rim = (u) => droop * u * u + Math.round((PW.fbm1(u * 6, seed + i * 17, 2) - 0.5) * 2);   // its edge drooping toward the rim, wavy
    for (let dx = -Math.round(wi); dx <= Math.round(wi); dx++) { const u = Math.abs(dx) / wi, yt = Math.round(y0 - th + rim(u)), yb = Math.round(y0 + rim(u) + dep * Math.sqrt(Math.max(0, 1 - u * u)));
      for (let y = yt; y <= yb; y++) { const X = Math.round(x0 + dx);
        if (y < yt + th) { L.facet3Px(X, y, y === yt ? PW.ramp(col, 1.14) : col, dx / wi, 1.12, 1, 0.8, 0.2, -0.3, -0.7); continue; }   // its rim and top edge
        const gill = Math.round((Math.atan2(y - y0 + 1, dx) * 9)) % 2 === 0;                         // the gills, fanning in to the stem
        L.faced([0, 0.8], () => L.px(X, y, PW.ramp(col, gill ? 0.46 : 0.58), 0.25)); } } }
  const tx = sxAt(1), ty = gy - h, cw = h * 0.07;                                                   // the cone on top
  for (let r2 = 0; r2 < Math.round(cw * 1.5); r2++) { const hw = Math.round(cw * (r2 + 1) / (cw * 1.5)); for (let dx = -hw; dx <= hw; dx++) L.facet3Px(Math.round(tx + dx), Math.round(ty - cw * 1.5 + r2), col, dx / Math.max(1, hw), 1.14, 1, 0.78, 0.3, -0.3, -0.6); }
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
/* A bank of cloud seen across the cloud sea: billows standing up in a row, each round, lit on top by the sun and blue
 * in its underside (the sea's own swells near enough to stand up: a flat pale band read as "water or clouds?" - markup
 * 4 Dec). r0..r1: the billows' sizes (smaller far off). */
function cloudBank(L, seed, r0, r1, tone = [246, 246, 250]) {
  // its billows live (stage.js "billow": each churning on its own slow clock, drawn at the bank's own depth); the bank's
  // body under them drawn here, still
  const lumps = []; for (let x = -10; x < L.W + 10;) { const r = r0 + hash01(x, seed) * (r1 - r0); lumps.push([x, L.H - 1 - r * (0.3 + 0.5 * hash01(x, seed + 1)), r]); x += r * (0.9 + 0.6 * hash01(x, seed + 2)); }
  lumps.sort((a, b) => a[1] - b[1]);                      // (the higher ones behind)
  for (let x = 0; x < L.W; x++) { let top = L.H; for (const [cx, cy, r] of lumps) if (Math.abs(x - cx) < r * 0.85) top = Math.min(top, Math.round(cy + r * 0.1));
    for (let y = top; y < L.H; y++) { L.cn = true; L.cnx = 0; L.cny = 0.3; L.px(x, y, PW.ramp(tone, y - top < 2 ? 0.93 : 0.86)); L.cn = false; } }
  lumps.forEach(([cx, cy, r], i) => L.live(["billow", Math.round(cx), Math.round(cy), r, (seed * 7 + i) % 997, tone], () => {   // (still, where nothing is drawn live)
    for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(L.H, cy + r * 0.45); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(L.W - 1, cx + r); x++) {
      const dx = (x - cx) / r, dy = (y - cy) / r; if (dy < 0 && dx * dx + dy * dy > 1) continue; if (Math.abs(dx) > 1 - Math.max(0, dy) * 0.25) continue;
      L.cn = true; L.cnx = clamp(dx * 0.8, -0.9, 0.9); L.cny = clamp(dy - 0.2, -0.95, 0.6); L.px(x, y, dy > 0.15 ? PW.ramp(tone, 0.86) : tone); L.cn = false; } }));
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
/* The pace of screen row Y of a card's lying rows (c.flat: its first lying row; c.flatFar: the pace of what its far edge meets).
 * On a level surface a row's pace goes linearly with the row (1/Z is linear down the picture): from the card's own pace at
 * its foot back to flatFar at its first lying row - or, without flatFar, by the level of its foot, to the horizon. */
PW.flatPar = (c, Y) => { const foot = c.y + c.h - 0.5, top = c.y + c.flat + 0.5;
  if (c.flatFar != null) return c.flatFar + (c.p - c.flatFar) * clamp((Y + 0.5 - top) / Math.max(1, foot - top), 0, 1);
  return c.p * Math.max(0.3, Y + 0.5 - HORIZON) / Math.max(0.3, foot - HORIZON); };
// the lavafall's curtain: lava over the wall's lip where the strands run, falling by its own physics (vistasim.js, flow.js)
const LAVA_FLOWS = (cr, h, w) => [{ card: cr, kind: "lava", T: 1400, src: cr.lips, win: [Math.max(0, cr.fx0 - cr.fw - 30), 0, Math.min(w, cr.fx0 + cr.fw + 30), h], cell: [3, 3], spin: 60, rate: (q) => (q.live === "surge" ? 40 + 80 * Math.sin(Math.PI * q.k) : 40) }];
const mkCard = (id, w, h, p, sx, draw, o = {}) => {
  const L = new PW.Layer(w, h); L.liveOK = true; const r = draw(L) || {}, a = L.arrays(); if (L.anim) a.anim = L.anim;
  if (L.glints) a.glints = L.glints;                    // a crystal's tips glint on a card as they do in the land (engine.glints)
  return Object.assign({ id, a, w, h, p, sx, y: (o.foot ?? footOf(p)) - h + 1, land: true }, o, r);
};

/* A rock with a way through it or a cave in it: the rock's mass in blocks (rockPx; the ribbed mountain painter made it
 * "ugly texture" near - markup 4 Dec), then the opening - sw wide, sh high, its edge as rock breaks, never a ruled
 * curve ("perfect curve?") - cut through (an arch: the sky behind), or with o.cave the cave's dark inside it, deepest
 * in the middle, shut from the sky, its floor rising a little toward the back. Returns the mass's top and the opening's. */
function archOf(L, cx, base, w, h, sw, sh, col, seed, o = {}) {
  const top = (x) => base - h * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x - cx) / (w / 2), 2.2)), 0.5) * (0.9 + 0.2 * PW.fbm1(x / 17, seed + 1, 2)) - 2 * PW.fbm1(x / 5, seed + 2, 2);
  const RB = rockBlocks(seed + 3, clamp(h / 4, 9, 20), 1.1);
  for (let x = Math.max(0, Math.round(cx - w / 2)); x <= Math.min(L.W - 1, Math.round(cx + w / 2)); x++) { const t0 = top(x); if (t0 >= base) continue;
    for (let y = Math.max(0, Math.ceil(t0)); y <= Math.min(L.H - 1, base); y++) rockPx(L, x, y, col, RB, { lean: (x - cx) / (w / 2) * 0.7, brow: y - t0 < 1.5, grass: o.grass }); }
  const mouth = (x) => { const u = (x - cx) / (sw / 2) * (1 + 0.12 * (PW.fbm1(x / 13, seed + 4, 2) - 0.5)); if (!sw || Math.abs(u) >= 1) return base + 1;
    return base - sh * Math.pow(1 - u * u, 0.62) * (0.84 + 0.3 * PW.fbm1(x / 11, seed + 5, 2)) - 2.5 * (PW.fbm1(x / 4, seed + 6, 2) - 0.5); };
  if (sw) for (let x = Math.round(cx - sw * 0.6); x <= Math.round(cx + sw * 0.6); x++) { const yT = mouth(x); if (yT > base) continue;
    for (let y = Math.max(0, Math.ceil(yT)); y <= Math.min(L.H - 1, base); y++) { if (x < 0 || x >= L.W) continue;
      if (!o.cave) { L.a[y * L.W + x] = 0; continue; }
      const k = y - yT, d = Math.abs(x - cx) / (sw / 2), deep = clamp(1 - d, 0, 1) * clamp(k / 14, 0, 1), fl = base - 3 - Math.round(4 * (1 - d) + 2 * PW.fbm1(x / 9, seed + 7, 2));
      if (k < 2) { facet(L, x, y, col, -1, 0.5, 0.6); continue; }                     // the lip's underside, in shade
      if (y >= fl) { L.occluded(0.85, () => facet(L, x, y, col, x > cx ? -1 : 1, -0.85, 0.5 - 0.15 * deep)); continue; }   // its floor going in
      L.occluded(0.98, () => L.faced([0, 0], () => L.px(x, y, mixc(PW.ramp(col, 0.25), [10, 8, 16], 0.55 + 0.45 * deep)))); } }   // the dark inside, near black at its heart
  return { top, mouth };
}
/* Each city its own architecture (the maker, 4 Dec: "why is all the architecture the same within + across cities?"): a style
 * is the city's walls, roofs, windows and the forms of its tops, after its real models - and within it every house its
 * own colour, width, height, roof and windows by its own dice.
 *   tuscan   the hill town (Emberwood; San Gimignano, Volterra, Corot's and Turner's Italy): ochre, cream and rose
 *            stucco, low hipped roofs of terracotta seen from above, green shutters, square towers
 *   dutch    the canal city (Glimmerfen; Amsterdam's Herengracht, Vermeer's Delft): tall narrow brick fronts in
 *            browns, reds and dark green, each with its own gable - stepped, bell, neck or spout - picked out in white,
 *            big white-framed windows, a hoist beam at the top
 *   jade     the karst city (Jadestep; Guilin, the Hanging Temple): white walls, dark tiled roofs with swept eaves, red
 *            posts, wooden galleries
 *   sky      the floating city (Skyreach; Mont-Saint-Michel's spires, the castles of illustration): pale stone, slender
 *            towers with tall slate cones, blue
 *   glass    the glass city (Saltglass): crystal towers, facets catching the sky */
const STYLES = {
  tuscan: { walls: [[230, 200, 152], [218, 174, 124], [236, 218, 182], [206, 156, 116], [240, 228, 200], [224, 186, 150], [196, 140, 104]],
    roofs: [[178, 92, 62], [162, 82, 58], [192, 112, 78], [150, 98, 78], [170, 100, 70]], roof: "hip", pitch: 0.34, shutters: [[96, 112, 78], [126, 96, 70], [86, 100, 90]], win: [0.9, 1.5], bay: 3.0 },
  dutch: { walls: [[146, 72, 58], [120, 62, 52], [96, 74, 62], [206, 196, 176], [62, 76, 64], [168, 94, 72], [110, 88, 80], [184, 120, 92]], trim: [240, 236, 226],
    roofs: [[72, 66, 70], [90, 70, 64]], roof: "front", gables: ["step", "bell", "neck", "spout", "step", "bell"], win: [1.1, 1.9], bay: 1.9 },
  jade: { walls: [[236, 232, 222], [226, 222, 210], [240, 236, 228]], roofs: [[70, 72, 80], [84, 84, 92], [60, 64, 74]], post: [176, 58, 46], roof: "swept", win: [0.9, 1.3], bay: 2.6 },
  sky: { walls: [[236, 232, 222], [226, 222, 214], [216, 214, 210], [238, 230, 214]], roofs: [[86, 108, 156], [96, 120, 170], [74, 92, 140]], roof: "cone", win: [0.8, 1.6], bay: 2.8 },
  fisher: { walls: [[240, 238, 230], [236, 206, 150], [214, 226, 236], [232, 180, 160], [200, 218, 196], [170, 160, 150], [236, 222, 186], [196, 120, 96]], roofs: [[62, 74, 100], [166, 72, 54], [84, 90, 110], [186, 120, 80], [110, 104, 98]], roof: "gable", pitch: 0.4, shutters: [[70, 100, 140], [60, 110, 100]], win: [0.9, 1.3], bay: 2.6 },
  glass: { walls: [[176, 214, 226], [160, 200, 216], [190, 222, 230], [150, 188, 210]], roofs: [[200, 230, 238]], roof: "glass", win: [1.4, 2.2], bay: 2.0, glass: true },
};
/* True size (the maker, 4 Dec: "keep the scale correct ... you can't just stretch it or it wouldn't be the correct size for a
 * person like the wanderers to enter"): art pixels a metre at pace p, by the one lens (camera.js CAM.lens) - a thing is
 * made bigger by standing nearer or having more storeys, never by drawing it larger than it is. */
const pxm = (p) => 1 / PW.CAM.lens.size(p);
/* A window near enough to see into (the maker, gallery 4 Dec: "when it's this close up, a black window doesn't really work. You
 * expect to have something happening in there ... glass is shiny"): its glass - dark by day, a lamp by night ("lamp") - with
 * the sky caught in its upper panes (glossy glass), a glint off some, curtains drawn back in some, a box of flowers on some
 * sills; each window its own by its dice. */
const CURTAINS = [[222, 210, 190], [176, 70, 60], [96, 120, 90], [210, 190, 120], [120, 100, 150], [236, 232, 222]];
function glassWindow(L, x, y, w, h, sd, lit) {
  const d = (n) => hash01(sd, 5300 + n), G = PW.GLOSS ? PW.GLOSS.glass : 110;
  L.faced([0, 0], () => {
    L.rect(x, y, x + w, y + h, [255, 214, 140], "lamp");                                       // the room behind: lit after dusk (some), dark glass by day
    if (!lit && d(9) < 0.5) L.rect(x, y, x + w, y + h, [52, 58, 70]);                          // (not every room lit at night)
    L.glossy(G, () => { L.rect(x, y, x + w, y + 1, [176, 196, 214]); if (h >= 5) L.rect(x, y + 1, x + Math.ceil(w / 2), y + 2, [150, 172, 194]);   // the sky in the upper panes
      if (d(1) < 0.4) L.px(x, y, [240, 246, 250]); });                                         // a glint
    if (w >= 3 && h >= 4) L.rect(x, y + Math.floor(h / 2), x + w, y + Math.floor(h / 2) + 1, [70, 60, 56]);   // the transom
    if (d(2) < 0.45) { const c = CURTAINS[Math.floor(d(3) * CURTAINS.length)];                  // curtains drawn back to the sides
      L.rect(x, y + 1, x + 1, y + h, c); if (w >= 3) L.rect(x + w - 1, y + 1, x + w, y + h, PW.ramp(c, 0.85)); }
    if (d(4) < 0.12 && w >= 2) L.px(x + Math.floor(w / 2), y + h - 1, [190, 140, 110]);        // someone at the window, a cat on the sill, a vase
  });
  if (d(5) < 0.22 && w >= 2) L.faced([0, -0.7], () => { L.rect(x - 1, y + h, x + w + 1, y + h + 1, [120, 84, 56]);   // a window box, flowering
    for (let i = -1; i <= w; i++) L.px(x + i, y + h - 1, hash01(i, sd) < 0.5 ? [80, 130, 70] : [[230, 90, 90], [250, 210, 90], [240, 240, 240], [200, 110, 200]][Math.floor(d(6) * 4)]); });
}
/* A shop's front on a town house's ground floor: a wide window with its goods, its door, a striped awning over it and a
 * sign board (the maker, gallery 4 Dec: "little storefronts or something, awnings at the first floor"). */
const AWNINGS = [[176, 52, 48], [52, 96, 150], [70, 120, 80], [200, 150, 60], [130, 70, 120]];
function shopFront(L, x, gy, w, sh, k, seed, wall) {
  const d = (n) => hash01(seed, 5400 + n), top = Math.round(gy - sh * 0.92), aw = AWNINGS[Math.floor(d(1) * AWNINGS.length)], x0 = x + 1, x1 = x + w - 1;
  L.faced([0, 0], () => { L.rect(x0, top, x1, gy, PW.ramp(wall, 0.62));                    // the shopfront's frame (painted wood)
    const gx0 = x0 + 1, gx1 = Math.round(x0 + (x1 - x0) * 0.66), gy0 = top + Math.round(sh * 0.3), gy1 = gy - 1;
    L.rect(gx0, gy0, gx1, gy1, [255, 214, 140], "lamp");                                   // its window: lit at dusk
    L.glossy(PW.GLOSS ? PW.GLOSS.glass : 110, () => L.rect(gx0, gy0, gx1, gy0 + 1, [176, 196, 214]));
    for (let i = gx0 + 1; i < gx1; i += 2) L.px(i, gy1 - 1, [[200, 120, 80], [230, 200, 120], [150, 170, 90], [210, 90, 80]][Math.floor(hash01(i, seed) * 4)]);   // the goods in it
    L.rect(gx1 + 1, gy0 - 1, x1 - 1, gy, [86, 60, 46]);                                    // the door
    L.rect(x0, top, x1, top + Math.max(1, Math.round(0.5 * k)), [44, 40, 40]);             // the sign board
    for (let i = x0 + 1; i < x1 - 1; i++) if (hash01(i, seed + 1) < 0.6) L.px(i, top, [226, 200, 120]); });   // its lettering
  const ay = top + Math.max(1, Math.round(0.5 * k)), ah = Math.max(2, Math.round(0.9 * k));
  L.faced([0, 0.6], () => { for (let r2 = 0; r2 < ah; r2++) for (let i = x0 - 1; i <= x1; i++) L.px(i, ay + r2, ((i - x0) >> 1) % 2 ? [240, 234, 222] : aw); });   // the awning, striped, sloping out
  L.faced([0, 0.9], () => { for (let i = x0 - 1; i <= x1; i += 2) L.px(i, ay + ah, aw); });   // its scalloped edge
}
/* A windmill at its true size (a tower 16 m tall, 7 m at its foot, a cap, sails of 11 m that turn: stage.js "mill"),
 * at k px a metre: its lit and shaded sides, a door, a window. Returns its sails' hub. */
function windmill(L, x, gy, k, seed, o = {}) {
  const mh = Math.max(6, Math.round((o.h || 16) * k)), b = Math.max(2, 3.5 * k), t = Math.max(1.5, 2.2 * k), wall = o.wall || [148, 136, 122], cap = o.cap || [120, 76, 58];   // (weathered stone, a tarred cap: whitewashed, a far tower took the haze's own value and vanished, leaving its sails hung in the sky - the critic, 5 Dec)
  for (let yy = 0; yy < mh; yy++) { const f = yy / mh, hw = t + (b - t) * f, x0 = Math.round(x - hw), x1 = Math.round(x + hw);
    for (let xx = x0; xx <= x1; xx++) L.facetPx(xx, gy - mh + yy, wall, (xx - x) / Math.max(1, hw), 1.1, 1, 0.8, 0.2, -0.2, 0); }
  const ch = Math.max(2, Math.round(3 * k)); for (let yy = 0; yy < ch; yy++) { const hw = Math.round(t + 1 - (ch - yy) * 0.4); for (let xx = -hw; xx <= hw; xx++) L.facetPx(x + xx, gy - mh - ch + yy, cap, xx / Math.max(1, hw), 1.1, 1, 0.78, 0.4, -0.4, -0.5); }
  if (k >= 0.8) L.faced([0, 0], () => { L.rect(x - Math.max(1, Math.round(0.7 * k)), gy - Math.max(2, Math.round(2.2 * k)), x + Math.max(1, Math.round(0.7 * k)), gy, [86, 60, 46]); L.rect(x, gy - Math.round(mh * 0.6), x + 1, gy - Math.round(mh * 0.6) + Math.max(1, Math.round(k)), [255, 206, 120], "lamp"); });
  const hub = [x, gy - mh - Math.round(ch / 2)]; L.live(["mill", hub[0], hub[1], hash01(seed, 7) * Math.PI, Math.max(4, Math.round(11 * k))]);
  return hub;
}
/* A hill's cover of greenery (the maker, gallery 5 Dec: the lake tower's hill "too bland ... a hill that's covered in greenery"):
 * crowns and bushes close together over it as a wooded slope is seen across water - rounded masses of the land's leaves
 * in two or three tones, far rows first, thinning to clearings; topAt the land's top, x0..x1 its extent. */
function greenCover(L, topAt, fol, seed, x0, x1, dens = 0.75) {
  for (let y = 0; y < L.H - 1; y += 2) for (let x = x0 + (y % 4); x < x1; x += 3 + Math.floor(hash01(x, y + seed) * 3)) {
    const t = topAt(x); if (t > y - 1 || PW.fbm2(x / 26, y / 10, seed + 5, 2) > dens) continue;
    const c = fol[Math.floor(hash01(x * 3, y + seed) * fol.length)], rr = 1 + Math.round(hash01(x, y * 7 + seed) * 1.5 + (y - t) / 25);
    PW.blob(L, x, y - rr + 1, rr + 1, Math.max(1, rr), PW.ramp(c, 0.84 + 0.22 * hash01(x * 5, y + seed)), { seed: seed + x * 31 + y }); }
}
/* A building at its true size: wM metres wide, n storeys of 3.2 m, at k px a metre, standing on gy at x (its left).
 * o: style (STYLES key; its dice pick wall, roof, gable by o.seed), or wall, roof (colours) and kind ("gable" | "hip" |
 * "flat" | "dome" | "spire" | "pagoda" | "glass" | "tower" | "front" | "swept" | "cone"); lit (share of windows lit
 * after dusk); side (its shaded side: -1 left); deep (metres of its side wall seen, on the shaded side); top (seen
 * from above: its roof's plane shown deeper). Windows at their true size where a storey has room (a pixel each when
 * small), lit after dusk ("lamp"); a door; the eave's shadow on the wall. Returns its top's row. */
function building(L, x, gy, wM, n, k, o = {}) {
  const st = STYLES[o.style] || {}, seed = o.seed || 0, pick = (arr, q) => arr[Math.floor(hash01(seed * 7 + q, 5101) * arr.length)];
  const w = Math.max(2, Math.round(wM * k)), sh = 3.2 * k, h = Math.max(2, Math.round(n * sh)), top = gy - h, sd = o.side || -1;
  const wall = o.wall || (st.walls ? pick(st.walls, 1) : [222, 212, 192]), rf = o.roof || (st.roofs ? pick(st.roofs, 2) : [150, 80, 60]);
  const kind = o.kind || st.roof || "gable", cx = x + w / 2, dark = st.glass ? [120, 170, 196] : [52, 50, 60];
  // the side wall going back, on the shaded side (a box, not a card: the markup's "flat")
  const dw = o.deep ? Math.max(1, Math.round(o.deep * k * 0.35)) : 0;
  if (dw) L.faced([sd * 0.85, 0], () => L.rect(sd < 0 ? x - dw : x + w, top + 1, sd < 0 ? x : x + w + dw, gy, PW.ramp(wall, 0.9)));
  L.faced([0, 0], () => { L.rect(x, top, x + w, gy, wall);
    if (w >= 6 && !st.glass) for (let y = top; y < gy; y++) for (let xx = x; xx < x + w; xx++) if (PW.fbm2(xx / 4, y / 3, seed + 5102, 2) > 0.68) L.px(xx, y, PW.ramp(wall, 0.95)); });   // (stucco and brick weather unevenly)
  // windows: rows of them, a bay apart, each its true size; shutters beside them where there is room; lit after dusk
  const ww = Math.max(1, Math.round((st.win || [0.9, 1.5])[0] * k)), wh = Math.max(1, Math.round((st.win || [0.9, 1.5])[1] * k)), bay = Math.max(ww + (ww >= 2 ? (st.trim ? 4 : 3) : 1), Math.round((st.bay || 3) * k));   // (wall between framed windows: at one px their frames ran together into white strips - gallery 4 Dec)
  const blank = o.blank ?? kind === "tower";   // (a stone tower is blank but for a few openings near its top: window grids up a tower read as flats - the critic, 4 Dec)
  if (sh >= 2.2 && w >= 3) { const nb = Math.max(1, Math.floor((w - 1) / bay)), x0 = x + Math.round((w - (nb - 1) * bay - ww) / 2), shut = st.shutters && ww >= 1 && k >= 2.2 && hash01(seed, 5103) < 0.7 ? pick(st.shutters, 3) : null;
    for (let q = 0; q < n; q++) { const y = gy - Math.round(q * sh + sh * 0.3) - wh; if (y <= top + 1) continue; if (blank && q < n - 2 && !(q === 0 && k >= 1.2)) continue;
      for (let b = 0; b < nb; b++) { const wx = x0 + b * bay; if (q === 0 && b === Math.floor(nb / 2) && k >= 1.2) continue;   // (the door's place)
        const lit = hash01(wx * 31 + q, seed + 7) < (o.lit ?? 0.35);
        if (st.trim && ww >= 2) L.rect(wx - 1, y - 1, wx + ww + 1, y + wh + 1, st.trim);
        if (ww >= 2 && wh >= 3) glassWindow(L, wx, y, ww, wh, seed * 13 + wx * 7 + q, lit);
        else L.rect(wx, y, wx + ww, y + wh, lit ? [255, 214, 140] : dark, lit ? "lamp" : false);
        if (shut) { L.rect(wx - 1, y, wx, y + wh, shut); L.rect(wx + ww, y, wx + ww + 1, y + wh, PW.ramp(shut, 1.1)); } } } }
  if (o.shops && k >= 2 && w >= 4 * k && n >= 2) shopFront(L, x, gy, w, sh, k, seed, wall);   // (a town's ground floor: shops, their awnings)
  if (k >= 1.2 && !st.glass) { const dW = Math.max(1, Math.round(1.3 * k)), dH = Math.max(2, Math.round(2.3 * k)), dx = Math.round(cx - dW / 2);   // the door
    L.madeOf("wood", () => L.rect(dx, gy - dH, dx + dW, gy, [92, 64, 48])); if (dW >= 2) L.rect(dx, gy - dH, dx + dW, gy - dH + 1, PW.ramp(wall, 0.7)); }
  // the top, by the style's forms (each house its own by its dice)
  // (its roof's material: slate on a cone, a spire and the swept eaves' dark tiles; glass on the glass city's; tile on the rest -
  // a tower's battlements, a flat roof and a front gable are its walls')
  if (!/^(tower|flat|front)$/.test(kind)) L.matDef = PW.material(kind === "glass" ? "glass" : /cone|spire|swept/.test(kind) ? "slate" : kind === "dome" ? "metal" : "tile").id;   // (madeOfP restores it)
  const eaveShade = () => L.faced([0, 0.5], () => L.rect(x, top, x + w, top + 1, PW.ramp(wall, 0.72)));
  if (kind === "hip" || kind === "gable") { const pitch = st.pitch || (kind === "gable" ? 0.42 : 0.3), rh = Math.max(1, Math.round(w * pitch * (o.above ? 1.5 : 1))), ov = w >= 6 ? 1 : 0;
    const ridge = kind === "hip" ? Math.max(0, Math.round(w * (0.2 + 0.4 * hash01(seed, 5104)))) : 0;
    for (let r = 0; r < rh; r++) { const t = (r + 1) / rh, hw = Math.round(ridge / 2 + (w / 2 + ov - ridge / 2) * t), y = top - rh + r;
      for (let dx = -hw; dx <= hw; dx++) { const sideP = Math.abs(dx) > ridge / 2 + (hw - ridge / 2) * 0.5;
        L.facetPx(Math.round(cx) + dx, y, r === rh - 1 ? PW.ramp(rf, 0.84) : (r + (dx >> 1)) % 3 === 0 && w >= 8 ? PW.ramp(rf, 0.93) : rf, sideP ? (dx > 0 ? 0.55 : -0.55) : 0, 1.14, 0.8, -0.65); } }
    eaveShade(); return top - rh; }
  if (kind === "front") {                                  // a gable front standing above the eaves, by its dice
    const g = pick(st.gables || ["step"], 4), gh = Math.max(2, Math.round(w * (g === "spout" ? 0.8 : 1.0))), trim = st.trim || PW.ramp(wall, 1.2);
    for (let r = 0; r < gh; r++) { const t = (r + 1) / gh; let hw;   // (t: 0 at its top, 1 where it meets the eaves)
      if (g === "step") hw = w / 2 * Math.ceil(t * 4) / 4; else if (g === "bell") hw = w / 2 * (t < 0.12 ? 0.22 : t < 0.7 ? 0.38 : 0.38 + 0.62 * Math.pow((t - 0.7) / 0.3, 0.6));
      else if (g === "neck") hw = w / 2 * (t < 0.62 ? 0.4 : 0.4 + 0.6 * Math.pow((t - 0.62) / 0.38, 0.5)); else hw = w / 2 * (0.12 + 0.88 * t);
      hw = Math.max(0.5, hw); const y = top - gh + r, xa = Math.round(cx - hw), xb = Math.round(cx + hw);
      L.faced([0, 0], () => { L.rect(xa, y, xb, y + 1, wall); L.px(xa, y, trim); L.px(xb - 1, y, trim); }); }
    L.faced([0, -0.8], () => L.rect(Math.round(cx - w * 0.2), top - gh - 1, Math.round(cx + w * 0.2) + 1, top - gh, trim));   // its coping
    if (gh >= 6) L.rect(Math.round(cx), top - Math.round(gh * 0.55), Math.round(cx) + 1, top - Math.round(gh * 0.55) + 2, [52, 44, 40]);   // the hoist beam
    return top - gh - 1; }
  if (kind === "tower") { L.faced([0, -0.85], () => { L.rect(x - 1, top - 1, x + w + 1, top, PW.ramp(wall, 1.08)); for (let xx = x - 1; xx < x + w + 1; xx += 2) L.px(xx, top - 2, PW.ramp(wall, 1.08)); });
    eaveShade(); return top - 2; }
  if (kind === "swept") { const rh = Math.max(2, Math.round(w * 0.3)), ov = Math.max(1, Math.round(w * 0.12));   // dark tiles, the eaves swept up at the ends, red posts
    for (let r = 0; r < rh; r++) { const t = (r + 1) / rh, hw = Math.round(w * 0.22 + (w / 2 + ov - w * 0.22) * t * t), y = top - rh + r;
      for (let dx = -hw; dx <= hw; dx++) L.facetPx(Math.round(cx) + dx, y, r % 2 ? PW.ramp(rf, 0.9) : rf, dx > w * 0.22 ? 0.55 : dx < -w * 0.22 ? -0.55 : 0, 1.14, 0.8, -0.65); }
    L.facetPx(Math.round(cx - w / 2 - ov - 1), top - 2, rf, -0.55, 1.14, 0.8, -0.65); L.facetPx(Math.round(cx + w / 2 + ov), top - 2, rf, 0.55, 1.14, 0.8, -0.65);
    if (st.post && k >= 1.5) for (const px of [x, x + w - 1]) L.rect(px, top, px + 1, gy, st.post);
    eaveShade(); return top - rh; }
  if (kind === "cone") { const rh = Math.round(w * (1.6 + hash01(seed, 5105) * 0.8));   // a slender cone of slate
    for (let r = 0; r < rh; r++) { const hw = (w / 2 + 1) * (r + 1) / rh, y = top - rh + r;
      for (let dx = Math.round(-hw); dx <= Math.round(hw); dx++) L.facetPx(Math.round(cx) + dx, y, r % 4 === 3 ? PW.ramp(rf, 0.88) : rf, clamp(dx / Math.max(1, hw), -0.9, 0.9), 1.16, 0.74, -0.4); }
    L.rect(Math.round(cx), top - rh - 3, Math.round(cx) + 1, top - rh, PW.ramp(rf, 0.7)); return top - rh - 3; }
  if (kind === "flat") { L.faced([0, -0.85], () => L.rect(x - 1, top - 1, x + w + 1, top, PW.ramp(wall, 1.1))); return top - 1; }
  if (kind === "dome") { const r = Math.max(2, Math.round(w * 0.45)); L.faced([0, -0.6], () => { for (let dy = 0; dy <= r; dy++) { const hw = Math.round(Math.sqrt(r * r - dy * dy)); L.rect(cx - hw, top - dy, cx + hw + 1, top - dy + 1, dy < r * 0.4 ? rf : PW.ramp(rf, 1.15)); } });
    L.rect(Math.round(cx), top - r - 3, Math.round(cx) + 1, top - r, PW.ramp(rf, 1.2)); return top - r - 3; }
  if (kind === "spire") { const rh = Math.round(w * 2.2); L.faced([0, -0.4], () => { for (let r = 0; r < rh; r++) { const hw = Math.round((w / 2 + 1) * (1 - r / rh)); L.rect(cx - hw, top - r, cx + hw + 1, top - r + 1, r % 5 === 0 ? PW.ramp(rf, 0.85) : rf); } }); return top - rh; }
  if (kind === "pagoda") { const t = Math.max(1, Math.round(sh * 0.6)); L.faced([0, -0.7], () => { L.rect(x - t * 2, top - t, x + w + t * 2, top, rf); L.px(x - t * 2 - 1, top - t - 1, rf); L.px(x + w + t * 2, top - t - 1, rf); }); return top - t; }
  if (kind === "glass") { const rh = Math.round(w * (0.8 + hash01(seed, 5106) * 1.4)); L.faced([0, -0.3], () => { for (let r = 0; r < rh; r++) { const hw = Math.round((w / 2) * (1 - r / rh)); L.rect(cx - hw, top - r, cx + hw + 1, top - r + 1, PW.ramp(wall, 1.1)); } }); return top - rh; }
  return top;
}
/* A town over a slope, row by row from its top (farthest) down to y1, each row's roofs over the walls of the one above
 * (seen from a little above: roofs over roofs - the hill town, the sky city's islands, the harbour's headland).
 * spanAt(y) -> [xa, xb]: where the ground at that row is built on. o: style, roof (kind), towerP (share of tall towers,
 * only above o.towerUp), towerWall, towerKind, wM [min, max] m, n [min, max] storeys, step (px between rows), fol,
 * season, seed, side, smoke (chimneys pushed onto it). */
function townRows(L, spanAt, y0, y1, k, o) {
  const seed = o.seed, R2 = (q) => hash01(seed * 13 + q, 1703), [w0, w1] = o.wM || [6, 12], [n0, n1] = o.n || [2, 4.6], step = o.step || 7;
  let row = 0; const rows = [];
  for (let y = y0; y <= y1; y += step, row++) { const [xa, xb] = spanAt(y); if (xa < 0) continue; rows.push([xa + 2, xb - 2, y + 1]);
    let x = xa + Math.round(R2(2440 + row) * 4), q = 0;
    while (x < xb - 4) { const id = row * 40 + q, wM = w0 + R2(2800 + id) * (w1 - w0), n = n0 + Math.floor(R2(2900 + id) * (n1 - n0)), gy = y + Math.round(R2(3000 + id) * 2);
      if (o.fol && R2(3100 + id) < 0.07) { PW.genTree(L, x + 4, gy, seed + id, o.fol, 1, o.season, { size: 0.32, kind: "bushy" }); x += Math.round(7 * k); q++; continue; }   // a garden
      const tw = R2(3150 + id) < (o.towerP || 0) && y < (o.towerUp ?? y1);
      const t2 = building(L, x, gy, tw ? 6.5 : wM, tw ? 13 + Math.floor(R2(3200 + id) * 5) : n, k, { style: o.style, kind: tw ? o.towerKind || "tower" : Array.isArray(o.roof) ? o.roof[Math.floor(R2(3600 + id) * o.roof.length)] : o.roof, wall: tw && o.towerWall ? PW.ramp(o.towerWall, 0.95 + 0.1 * R2(3300 + id)) : undefined, blank: tw, lit: 0.4, seed: seed + id, side: -o.side, deep: tw ? 6 : 5, above: true });
      if (o.smoke && !tw && R2(3400 + id) < 0.12) o.smoke.push([x + Math.round(wM * k * 0.6), t2 - 1]);
      x += Math.round((tw ? 6.5 : wM) * k) + (R2(3500 + id) < 0.25 ? 1 : 0); q++; } }
  return rows;   // (its streets: each row's foot, where people walk)
}
/* A floating island: a flat crown of grass, its underside rock tapering to a point, roots and stones hanging from it. */
function isle(L, cx, cy, w, h, grass, rock, seed) {
  for (let x = Math.round(cx - w / 2); x <= Math.round(cx + w / 2); x++) { const u = (x - cx) / (w / 2), tp = cy - 3 * (1 - u * u) - PW.fbm1(x / 7, seed, 2) * 2, dn = cy + h * Math.pow(Math.max(0, 1 - Math.abs(u)), 1.4) * (0.7 + 0.5 * PW.fbm1(x / 9, seed + 1, 2));
    for (let y = Math.ceil(tp); y <= dn; y++) { const k = y - tp;
      if (k < 3) { L.cn = true; L.cnx = u * 0.4; L.cny = -0.8; L.px(x, y, k < 1 ? PW.ramp(grass, 1.1) : grass); L.cn = false; }
      else facet(L, x, y, rock, u > -0.1 + 0.2 * PW.fbm1(y / 5, seed + 2, 1) ? 1 : -1, -0.2, 1 - 0.15 * (k / (dn - tp + 1))); } }
}
/* A tower of karst (Guilin's; the maker's marks 4 Dec: "no texture", "trees are the wrong kind"): sheer limestone in tall
 * blocks (rockPx), rounded at its top, dark caves in its face and the black streaks water leaves under its ledges; on its
 * ledges windswept pines, flat-topped and leaning out (Huangshan's), not round bushes. */
function karst(L, cx, base, w, h, rock, fol, season, seed) {
  const top = (x) => { const u = Math.abs(x - cx) / (w / 2); return u >= 1 ? base + 1 : base - h * Math.pow(1 - Math.pow(u, 3.2), 0.35) * (0.94 + 0.12 * PW.fbm1(x / 9, seed + 3, 2)); };
  const RB = rockBlocks(seed + 7, clamp(w / 7, 5, 12), 0.6);
  for (let x = Math.max(0, Math.round(cx - w / 2)); x <= Math.min(L.W - 1, Math.round(cx + w / 2)); x++) { const t0 = top(x); if (t0 >= base) continue;
    for (let y = Math.max(0, Math.ceil(t0)); y <= Math.min(L.H - 1, base); y++) {
      if (PW.fbm2(x / 2, y / 18, seed + 8, 2) > 0.74 && y > t0 + 6) { facet(L, x, y, rock, -1, 0, 0.62); continue; }   // a water streak down the face
      rockPx(L, x, y, rock, RB, { lean: (x - cx) / (w / 2) * 0.7, brow: y - t0 < 1.5 }); } }
  for (let q = 0; q < Math.round(w / 30); q++) { const x = Math.round(cx - w * 0.3 + hash01(q, seed + 9) * w * 0.6), y = Math.round(top(x) + 10 + hash01(q, seed + 10) * h * 0.6), cw = 2 + Math.round(hash01(q, seed + 11) * 4);   // caves
    if (y >= base - 3) continue; for (let yy = y; yy < y + cw + 1; yy++) for (let xx = x - cw; xx <= x + cw; xx++) if (Math.hypot((xx - x) / cw, (yy - y - cw * 0.6) / (cw * 0.9)) < 1 && L.alphaAt(xx, yy)) L.occluded(0.9, () => L.faced([0, 0], () => L.px(xx, yy, [40, 42, 44]))); }
  if (fol) for (let k = 0; k < Math.round(w / 12); k++) { const x = Math.round(cx - w / 2 + 3 + hash01(k, seed + 4) * (w - 6)), y = Math.round(top(x) + hash01(k, seed + 5) * h * 0.7) + 2;
    if (y < base - 2) PW.genTree(L, x, y, seed + k * 7, fol.map((c) => PW.ramp(c, 0.8)), 1, season, { size: 0.3 + hash01(k, seed + 6) * 0.25, kind: hash01(k, seed + 12) < 0.6 ? "twisted" : "acacia" }); }
  return top;
}
/* The whole view for one place: { kind, plane | water | mist, cards (far to near), life }. Made once, as the place comes near. */
/* What each painter's shapes are made of (VISTAS-LIFE.md step 0, the maker 4 Dec: "everything ... should have XYZ location
 * and a X and Y tilt and a material ... nothing dead"): the least said about every pixel it draws (Layer.madeOf) - a leaf,
 * a glossy pane or an explicit material inside it says more and wins. The land's cover by the country's soil
 * (land.js soilOf): bare ash, salt or sand where nothing grows, else the green that does; snow over all when it lies. */
let LAND_MAT = "grass";
const madeOfP = (f, mat) => function (L, ...a) { return L.madeOf(typeof mat === "function" ? mat(L, ...a) : mat, () => f.call(this, L, ...a)); };
peak = madeOfP(peak, "stone"); massif = madeOfP(massif, "stone"); monolith = madeOfP(monolith, "stone"); roundTower = madeOfP(roundTower, "stone");
greatShroom = madeOfP(greatShroom, "fungus"); mistFoot = madeOfP(mistFoot, "cloud"); hamlet = madeOfP(hamlet, "plaster");
land = madeOfP(land, () => LAND_MAT); rockPx = madeOfP(rockPx, "stone"); crag = madeOfP(crag, "stone"); karst = madeOfP(karst, "stone");
archOf = madeOfP(archOf, "stone"); isle = madeOfP(isle, "stone"); giantTree = madeOfP(giantTree, "bark"); pagodaFungus = madeOfP(pagodaFungus, "fungus");
cloudBank = madeOfP(cloudBank, "cloud"); windmill = madeOfP(windmill, "plaster"); greenCover = madeOfP(greenCover, "leaf");
glassWindow = madeOfP(glassWindow, "glass"); shopFront = madeOfP(shopFront, "wood");
// a house: its walls by its style (brick along the canals, glass in the glass city, else plaster and stucco); its roof,
// door and windows their own (inside building)
building = madeOfP(building, (L, x, gy, wM, n, k, o = {}) => ({ dutch: "brick", glass: "glass" })[o.style] || "plaster");
function compose(region, season, seed, kindWanted, anchor = 0) {   // anchor: the floor map's texel under the screen's middle at the sit
  // the land as it lies now (the scene's season with its phase: snow lying, leaves turning - the vista made from the bare
  // season stood summer green beside the snowy road: the ice vista's green strip, markup 4 Dec)
  const R = PW.seasonReg(region, season), r = (k) => hash01(seed * 13 + k, 1700);
  season = PW.parseLand ? PW.parseLand(season).season : season;
  const kind = kindWanted || PW.subjectOf(region),   // (land.js: what stands out most in this land)
    side = r(2) < 0.5 ? -1 : 1;      // side: where the subject stands (left or right of the middle)
  const landCol = R.snow ? [226, 232, 242] : R.mid, grass = R.snow ? [236, 240, 248] : R.grass, rock = R.stone || mixc(R.dirt, [132, 126, 130], 0.6);
  const roofs = PW.roofsOf(region) || [[176, 74, 52], [150, 96, 70], [120, 110, 120]];
  { const so = PW.soilOf ? PW.soilOf(region) : null; LAND_MAT = R.snow ? "snow" : ["ash", "salt", "sand"].includes(so) ? so : "grass"; }   // (what the land's cover is made of: madeOfP)   // (land.js: what the land gives to build with)
  const cards = [], life = { smoke: [], birds: null, boats: [] }, floorO = {};
  const water = { caldera: { refl: 0.5 }, lake: { refl: 0.5 }, canalcity: { refl: 0.55 }, glacier: { refl: 0.5 }, glasscity: { refl: 0.85, still: true }, karstcity: { refl: 0.5 },
    cataract: { refl: 0.45 }, lighthouse: { refl: 0.5 }, harbour: { refl: 0.55 }, drowned: { refl: 0.5 }, ice: { refl: R.snow || R.frozen ? 0.3 : 0.6, ice: !!(R.snow || R.frozen) },   // (frozen when the land is: a frozen lake beside summer grass broke the place's own rules - the critic, 4 Dec)
    mirror: { refl: 0.85, still: true } }[kind] || null;
  // (a land with hot springs colours its lakes as its ponds: the caldera's pond was mineral blue beside a plain lake -
  // the maker, gallery 5 Dec: "if you're going to do a mineralized lake ... keep it consistent")
  if (water && !water.ice && PW.hotSpring && PW.hotSpring(region)) water.tint = PW.hotSpring(region);
  const mist = kind === "cloudsea" || kind === "skycity";
  // what each card is made of where its painters do not say (step 0: every pixel a material) - by the vista and the card's
  // name (its number dropped: row3 is a row): the land's cover, the rock, the ice, the falling water, the lava
  const CARD_MAT = { "mills/ridge": LAND_MAT, "mills/dyke": LAND_MAT, "caldera/cone": "stone", "terraces/terrace": LAND_MAT,
    "glade/depth": "cloud", "clove/cloveair": "cloud", "clove/clove": "stone", "grotto/grotto": "bark", "glacier/glacier": "ice",
    "glasscity/quay": "salt", "hillcity/hilltown": "stone", "canalcity/quay": "brick", "storm/ridge": "stone", "lavafall/columns": "stone",
    "lavafall/lavalake": "lava", "canyon/nearrim": "stone", "orchard/row": LAND_MAT, "cataract/falls": "white water",
    "castle/crag": "stone", "stones/tor": "stone", "drowned/ruin": "stone", "drowned/farruin": "stone", "ice/spires": "ice",
    "glasscity/crystals": "crystal", "mirror/spire": "crystal", "skycity/shore": "stone", "glacier/floe": "ice", "glacier/range": "stone",
    "canyon/farwall": "stone", "canyon/butte": "stone", "harbour/isle": "stone", "harbour/headland": "stone", "harbour/breakwater": "stone",
    "harbour/moorings": "wood", "lighthouse/headland": "stone", "lighthouse/ship": "wood", "lighthouse/stack": "stone", "pithead/pit": "earth", "karstcity/tower": "stone",
    "karstcity/karstcity": "stone" };
  const add = (id, w, h, p, sx, draw, o) => { const m = CARD_MAT[kind + "/" + id.replace(/\d+$/, "")], dr = m ? (L) => L.madeOf(m, () => draw(L)) : draw;
    const c = mkCard(id, w, h, p, Math.round(sx), dr, o); cards.push(c);
    for (const [x, y] of c.smokeAt || []) life.smoke.push({ card: c, x, y });
    for (const pa of c.paths || []) if (pa.pts && pa.pts.length > 1) (life.walk || (life.walk = [])).push(Object.assign({ card: c }, pa)); return c; };

  // No framing cards (the maker, gallery 4 Dec: the near great tree and bank "look pasted in every time", the same on every
  // vista; "having the existing elements become a frame is really going to be the only way"): each vista's own land,
  // trees and buildings, nearest at its edges, frame it.
  const far = -side;
  const hx = W / 2 + side * (70 + r(20) * 40);          // where the subject stands at the sit: a third of the way in, not the middle
  // (a sea has no far shore: the coast's vistas drew one, and sea, shore line, water and beach stacked in bands - the maker's
  // marks 4 Dec, 19 and 20: "shores don't usually stack")
  if (water && !["harbour", "lighthouse"].includes(kind)) add("shore", 1500, 9, 0.095, -500, (L) => {  // the far shore: a line of low land at the water's end
    const dark = R.snow ? [150, 160, 176] : PW.ramp(R.fol ? R.fol[0] : R.mid, 0.8);
    land(L, (x) => 9 - 2.5 - 5 * PW.fbm1(x / 60, seed + 800, 3) - 1.5 * PW.fbm1(x / 7, seed + 801, 2), dark, seed + 10);
  }, { foot: Math.round(HORIZON) + 2 });

  const forged = PW.forgeCard ? PW.forgeCard(kind, R) : null;   // (generated art on trial, ?forge=KIND:NAME: forgeart.js)
  // (a vista whose moving parts are the engine's keeps its own code, the forged piece standing in for its painted wall: FORGE_INTO)
  const FORGE_INTO = new Set(["lavafall", "skycity", "cloudsea", "oxbow"]);
  // (its live parts - a mill's sails - where its model put them: forged.anim [band, screen x, y, phase, sail px])
  const forgedAnim = (i, C) => { const an = (forged.anim || []).filter((q) => q[0] === i).map(([, x, y, ...rest]) => ["mill", Math.round(x - C.sx), Math.round(y - C.y), ...rest]);   // (numbers only in the model's data: mills so far)
    return an.length ? Object.assign({}, C.a, { anim: an }) : C.a; };
  // (a forged card's lying rows, from its model's facings: up from its foot, each row whose drawn pixels mostly face the sky
  // - a field, a lake, a terrace floor lying back - so they go into the G-buffer at the depth of each row, not the card's one:
  // PW.flatPar. 6 Dec's c.flat was only on painted cards: the orchard's rows and other forged floors stood upright)
  const lyingFrom = (a, w, h) => { if (!a || !a.nrec || !a.rgba) return null; let top = h;
    for (let y = h - 1; y >= 0; y--) { let n = 0, up = 0; for (let x = 0; x < w; x++) { const i = y * w + x; if (a.rgba[i * 4 + 3] < 128) continue; n++; if (a.nrec[i * 2 + 1] < -0.6) up++; }
      if (n < w * 0.2 || up < n * 0.6) break; top = y; }
    return h - top >= 3 ? top : null; };
  // (a band standing on the floor moves at the floor's pace where its foot is, as a thing stands at the depth of its foot:
  // the model's own pace for the band put the mirror flat's spire (0.273) nearer than the water at its foot, and the
  // mirror passed it by - shots/probe/mir_b_saltglass.png, 13 Dec. Bands that end above the floor, or stand further than the floor at their foot - a range behind the far shore - keep the model's.)
  const footPace = (C) => { const a = C.a; if (!a || !a.rgba) return null; let foot = -1;
    for (let y = C.h - 1; y >= 0 && foot < 0; y--) for (let x = 0; x < C.w; x++) if (a.rgba[(y * C.w + x) * 4 + 3] >= 128) { foot = y; break; }
    const Y = C.y + foot + 1; return foot >= 0 && Y > HORIZON + 2 && Y < A ? NEAR * (Y - HORIZON) / (A - HORIZON) : null; };
  const pushForged = () => forged.cards.forEach((C, i) => { const fl = lyingFrom(C.a, C.w, C.h), fp = fl == null ? footPace(C) : null;
    cards.push(Object.assign({ id: "forged" + i, a: forgedAnim(i, C), w: C.w, h: C.h, p: fp != null && fp < C.p - 0.02 ? fp : C.p, sx: C.sx, y: C.y, land: true }, fl != null ? { flat: fl } : {})); });   // (a card a band of its model)
  if (forged && forged.cards && !FORGE_INTO.has(kind)) pushForged();
  else if (forged && !forged.fit && !forged.cards) { const p = forged.p || 0.3; { const fl = lyingFrom(forged.a, forged.w, forged.h); cards.push(Object.assign({ id: "forged", a: forged.a, w: forged.w, h: forged.h, p, sx: Math.round(hx - forged.w / 2), y: footOf(p) - forged.h + 1, land: true }, fl != null ? { flat: fl } : {})); }
    const c = cards[cards.length - 1]; for (const [x, y] of forged.smoke || []) life.smoke.push({ card: c, x, y });   // (its chimneys, from its block model)
    if (forged.walk && forged.walk.length > 1) (life.walk || (life.walk = [])).push({ card: c, pts: forged.walk, n: 5, k: forged.pxm || pxm(p), carts: 0.3 });   // (its road)
    if (kind === "castle") life.birds = { x: hx, y: c.y + 10, p, n: 5, rx: 44, ry: 9 }; }
  else if (kind === "castle") {                          // Greenmere: the castle on the crag
    // at its true size (a curtain 12 m, towers 22-24 m, the keep 34 m, a gate 3.5 m wide in its gatehouse - a door a
    // traveler walks through), made large in the picture by standing nearer (p 0.3), not by being drawn bigger; the crag
    // 30-40 m, its top wider than the castle on it (markup 4 Dec: walls hung past the rock's edges; "huge door, no path up").
    // Gallery notes 4 Dec night: the road swoops (two long sweeps and a hairpin, not straight legs); the village always at
    // the crag's foot on the side toward the picture's middle, where the road comes down; the keep as real keeps are
    // (Dover, the Tower of London, Château de Vincennes): the widest tower, flat and crenellated with corner turrets - the tall
    // cones belong on narrow towers; windows a traveler could see from the valley (1.2 x 2.2 m, rows of them on the keep);
    // the lord's blue banners hung on the keep and pennants streaming from the towers.
    const p = 0.3, k = pxm(p), m = (v) => Math.max(1, Math.round(v * k)), cw = m(112 + r(22) * 18), ch = m(30 + r(21) * 10), w = cw + 240, h = ch + m(46) + 54, st = [196, 190, 182];
    const inw = -side, blue = [52, 84, 170], gold = [226, 186, 84];
    const cr = add("crag", w, h, p, hx - w / 2, (L) => {
      const mound = hillTop(2, w / 2, w - 2, h - 1, 9, seed + 500); land(L, mound, landCol, seed + 7);
      const top = crag(L, w / 2, h - 3, cw, ch, seed + 510, rock, grass), gy = Math.round(top(w / 2)) + 3, x0 = Math.round(w / 2 - m(24)), x1 = Math.round(w / 2 + m(24));
      const gx = Math.round(w / 2 + inw * m(9)), road = [150, 128, 100];
      // the village at the crag's foot, toward the middle; the road leaves it along the foot, sweeps up across the face
      // to the far shoulder, turns in a hairpin and sweeps back to the gate (a Catmull-Rom curve through those points)
      const vx = Math.round(w / 2 + inw * (cw / 2 + 52)), vy = Math.round(mound(vx)) + 1, fy = h - 6;
      const C = [[vx - inw * 10, vy - 1], [w / 2 + inw * cw * 0.36, fy], [w / 2 - inw * cw * 0.18, fy - (fy - gy) * 0.22], [w / 2 - inw * cw * 0.36, fy - (fy - gy) * 0.5],
        [w / 2 - inw * cw * 0.12, fy - (fy - gy) * 0.74], [gx, gy]];
      const pts = [];
      for (let i = 0; i + 1 < C.length; i++) { const P0 = C[Math.max(0, i - 1)], P1 = C[i], P2 = C[i + 1], P3 = C[Math.min(C.length - 1, i + 2)];
        const n = Math.ceil(Math.hypot(P2[0] - P1[0], P2[1] - P1[1]) * 2);
        for (let s = 0; s < n; s++) { const t = s / n, t2 = t * t, t3 = t2 * t, f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
          pts.push([f(P0[0], P1[0], P2[0], P3[0]), f(P0[1], P1[1], P2[1], P3[1])]); } }
      pts.push([gx, gy]);
      const on = new Set(); for (const [x, y] of pts) { const X = Math.round(x), Y = Math.round(y); on.add(X + "," + Y); on.add(X + "," + (Y - 1)); }
      for (const key of on) { const [x, y] = key.split(",").map(Number);
        L.faced([0, -0.85], () => L.px(x, y, (x + y) % 5 ? road : PW.ramp(road, 0.92)));                       // its surface, seen from a little above
        if (!on.has(x + "," + (y + 1))) { L.faced([0, 0], () => L.px(x, y + 1, PW.ramp(st, 0.8)));            // the low wall on its outer edge
          if (!on.has(x + "," + (y + 2))) L.occluded(0.6, () => L.faced([0, 0.4], () => L.px(x, y + 2, rock))); } }   // the shadow under it
      PW.masonry(L, x0, gy - m(12), x1, gy, PW.ramp(st, 0.95), { seed: seed + 511, moss: [100, 130, 80] });   // the curtain wall
      for (let x = x0; x < x1; x += 4) { PW.masonry(L, x, gy - m(12) - 3, x + 2, gy - m(12), st, { seed: x }); L.rect(x, gy - m(12) - 3, x + 2, gy - m(12) - 2, PW.ramp(st, 1.2)); }
      // the keep first (behind the curtain, the side away from the gate): the widest tower, crenellated
      const kx = Math.round(w / 2 - inw * m(7)), kw = m(14), kh = m(26), kb = gy - m(10), kt = kb - kh, kc = PW.ramp(st, 0.92);
      PW.tower(L, kx, kb, kw, kh, { col: kc, seed: seed % 53, slits: 0 });
      const win = (x, y, ww, hh, wall) => { PW.windowAt(L, x, y, ww, hh, wall);
        L.faced([0, 0], () => { L.px(x, y, PW.ramp(wall, 0.55)); L.px(x + ww - 1, y, PW.ramp(wall, 0.55)); }); };   // (round-headed: the top corners stone)
      const ww = m(1.2), wh = m(2.2), kx0 = kx - kw / 2;
      for (const [fy0, n, sc] of [[0.16, 3, 1.25], [0.42, 3, 1], [0.66, 2, 0.8]]) { const yy = Math.round(kt + kh * fy0), w1 = Math.max(2, Math.round(ww * sc)), h1 = Math.max(3, Math.round(wh * sc));
        if (yy + h1 > gy - m(12) - 2) continue;
        for (let i = 0; i < n; i++) win(Math.round(kx0 + kw * (i + 0.5) / n - w1 / 2), yy, w1, h1, kc); }
      for (const sd of [-1, 1]) { const tx = Math.round(kx + sd * (kw / 2 - m(1))), tw = m(3.6), tb = kt + m(2), tt = tb - m(5);   // the corner turrets, corbelled out, cones on them
        L.faced([0, 0], () => { for (let y = tb; y < tb + m(2.4); y++) { const hw = Math.round(tw / 2 * (1 - (y - tb) / m(2.4))); L.rect(tx - hw, y, tx + hw + 1, y + 1, PW.ramp(kc, 0.82)); } });
        PW.masonry(L, tx - Math.round(tw / 2), tt, tx + Math.round(tw / 2) + 1, tb, kc, { seed: seed + 520 + sd });
        PW.roof(L, tx, tt, Math.round(tw / 2) + 1, m(4.5), [86, 92, 118], "slate", seed + 521 + sd);
        L.rect(tx, tt - m(4.5) - 6, tx + 1, tt - m(4.5), [80, 70, 60]); L.live(["flag", tx + 1, tt - m(4.5) - 6, 8, 3, blue, tx], () => L.rect(tx + 1, tt - m(4.5) - 6, tx + 9, tt - m(4.5) - 3, blue)); }
      for (const f of [0.3, 0.7]) { const bx = Math.round(kx0 + kw * f) - 2, by = kt + 2, bl = m(7), bw = 5;   // the banners hung from the parapet: blue, a gold band, a swallowtail
        L.faced([0, 0], () => { for (let y = by; y < by + bl; y++) for (let x = bx; x < bx + bw; x++) { const tail = y >= by + bl - 2 && (x === bx + 2 || (y === by + bl - 1 && x > bx && x < bx + 4));
          if (tail) continue; L.px(x, y, y === by + 3 || y === by + 4 ? gold : PW.ramp(blue, x === bx ? 0.8 : x === bx + bw - 1 ? 0.9 : 1.05)); } }); }
      // the curtain's towers and the gatehouse, in front of the keep: windows a man's height, a pennant each
      for (const [tx, th, ts] of [[x0, m(24), 61], [x1, m(22), 59]]) { const tw = m(8), tt = gy - th;
        PW.tower(L, tx, gy, tw, th, { col: st, seed: seed % ts, slits: 0 });
        for (const fy0 of [0.2, 0.45]) { const yy = Math.round(tt + th * fy0); if (yy + wh < gy - m(12)) win(tx - Math.floor(ww / 2), yy, ww, wh, st); }
        L.rect(tx, tt - 14, tx + 1, tt - 3, [80, 70, 60]); L.live(["flag", tx + 1, tt - 14, 11, 3, blue, tx], () => L.rect(tx + 1, tt - 14, tx + 12, tt - 11, blue)); }
      PW.tower(L, gx, gy, m(9), m(15), { col: PW.ramp(st, 1.02), seed: seed % 47, slits: 0 });                 // the gatehouse
      win(gx - Math.floor(ww / 2), gy - m(15) + m(3), ww, wh, PW.ramp(st, 1.02));
      const dw = m(3.5), dh = m(4.5), ar = Math.floor(dw / 2);                                              // its gate: an arch, oak doors
      L.faced([0, 0], () => { for (let y = gy - dh; y < gy; y++) { const t = y - (gy - dh), hw = t < ar ? Math.round(Math.sqrt(ar * ar - (ar - t) * (ar - t))) : ar;
        L.rect(gx - hw - 1, y, gx + hw + 1 + (dw % 2), y + 1, PW.ramp(st, 0.7)); if (hw > 0) L.rect(gx - hw + 1 - 1, y, gx + hw + (dw % 2), y + 1, t < 2 ? [54, 42, 36] : [104, 72, 50]); }
        L.rect(gx, gy - dh + ar, gx + 1, gy, [74, 52, 40]); });
      const chim = hamlet(L, vx, vy, 12 + Math.floor(r(25) * 4), seed + 520, roofs, 30, k / 0.93);
      trees(L, mound, R, season, seed + 530, 6, 8, w - 8, 0.5, 0.7);
      const walk = pts.filter((_, i) => i % 6 === 0); walk.push([gx, gy]);
      return { smokeAt: chim, topY: kt - m(10), paths: [{ pts: walk, n: 5, k, carts: 0.3 }] };
    });
    life.birds = { x: hx, y: cr.y + 10, p, n: 5, rx: 44, ry: 9 };
  } else if (kind === "tree") {                          // Emberwood: the great tree
    // a giant grown so (giantTree), in its red forest, a village among its roots and up it (the maker, gallery 4 Dec: "surrounding
    // it with more of this red forest", "more houses around it, larger"): houses at their true size round the clearing at
    // its foot, a stair up the trunk, a house on a low bough, lanterns hung in it
    const p = 0.22, k = pxm(p), s = 1.55 + r(21) * 0.15, w = 640, h = Math.round(96 * s) + 34, fol = R.fol && R.fol.length ? R.fol : null;
    const cr = add("tree", w, h, p, hx - w / 2, (L) => {
      const mound = hillTop(2, w / 2, w - 2, h - 1, 16, seed + 600); land(L, mound, landCol, seed + 8);
      const cx = w / 2, gy = Math.round(mound(cx)) + 3, clear = 62 * s;
      const forest = (n, y0, y1, s0, s1, sd) => { for (let q = 0; q < n; q++) { const x = Math.round(26 + r(sd + q) * (w - 52)); if (Math.abs(x - cx) < clear * (0.55 + 0.45 * r(sd + 400 + q))) continue;
        const y = Math.round(mound(x)) + y0 + Math.round(r(sd + 200 + q) * (y1 - y0)); if (y >= h - 1) continue;
        PW.genTree(L, x, y, seed + sd + q, fol || [[170, 80, 60]], 1, season, { size: s0 + r(sd + 300 + q) * (s1 - s0), kind: r(sd + 500 + q) < 0.5 ? "oak" : "bushy" }); } };
      forest(60, 0, 6, 0.42, 0.62, 1000);                                                                // the red forest behind and round it
      const T = giantTree(L, cx, gy, s, fol, seed + 620);
      // the stair: flights of planks zigzagging up the trunk to the fork, a rail along each
      const plank = [176, 134, 88];
      for (let f = 0; f < 6; f++) { const y0 = gy - 6 - f * (T.fork[1] < gy ? (gy - T.fork[1] - 8) / 6 : 8), y1 = y0 - (gy - T.fork[1] - 8) / 6, a = f % 2 ? -1 : 1;
        for (let t = 0; t <= 1; t += 0.04) { const x = Math.round(cx + a * (t - 0.5) * 22 * s), y = Math.round(y0 + (y1 - y0) * t);
          L.madeOf("wood", () => { L.faced([0, -0.8], () => L.px(x, y, plank)); L.faced([0, 0], () => L.px(x, y - 2, PW.ramp(plank, 0.7))); }); } }
      // a house on a low bough, on a platform
      const chim = [];
      for (const [bx, by, d] of T.boughs.slice(0, 2)) { const x = Math.round(bx - 2.5 * k), yb = Math.round(by) - 1;
        L.faced([0, -0.8], () => L.rect(x - 3, yb, x + Math.round(5 * k) + 3, yb + 2, plank));
        const top = building(L, x, yb, 5, 1, k, { wall: [214, 184, 150], roof: roofs[0], kind: "swept", lit: 0.8, seed: seed + Math.round(bx), side: -d, deep: 2 }); chim.push([x + 3, top - 1]); }
      // the village at its foot: houses round the clearing, between the roots
      for (let q = 0; q < 9; q++) { const sd = q % 2 ? 1 : -1, d = 34 * s + q * 7 * s * 0.9 + r(1600 + q) * 10, x = Math.round(cx + sd * d), gq = Math.round(mound(x)) + 4 + Math.round(r(1610 + q) * 4);
        const wm = 6 + Math.round(r(1620 + q) * 4), n = r(1630 + q) < 0.45 ? 2 : 1;
        const top = building(L, x - Math.round(wm * k / 2), gq, wm, n, k, { wall: r(1640 + q) < 0.6 ? [222, 200, 170] : [196, 164, 132], roof: roofs[q % roofs.length], kind: r(1650 + q) < 0.5 ? "swept" : "gable", lit: 0.6, seed: seed + 1660 + q, side: sd, deep: 3 });
        if (r(1670 + q) < 0.6) chim.push([x, top - 1]); }
      // lanterns hung from the boughs, lit after dusk
      for (let q = 0; q < 16; q++) { const x = Math.round(cx + (r(1700 + q) - 0.5) * 150 * s), y = Math.round(T.fork[1] - r(1710 + q) * 30 * s + 6 * s);
        L.madeOf("wood", () => { L.px(x, y - 2, [70, 50, 40]); L.px(x, y - 1, [70, 50, 40]); }); L.material("lamp glass", () => L.px(x, y, [255, 206, 120], "lamp")); }
      forest(14, 10, 22, 0.32, 0.44, 2000);                                                              // and a few nearer, at the clearing's edges
      const py = Math.round(mound(cx)) + 8;
      return { smokeAt: chim, topY: 4, paths: [{ pts: [[cx - 140, py + 2], [cx - 60, py], [cx + 60, py], [cx + 140, py + 2]], n: 5, k }] };
    });
    life.birds = { x: hx, y: cr.y + 20, p, n: 9, rx: 70 * s, ry: 16 };
  } else if (kind === "shroom") {                          // the Hollow: the pagoda fungi
    // a grove of them, the great one near (p 0.3: nearer than the land's own far caps, so it stands larger than they do in
    // the picture - the maker, gallery 4 Dec: "by perspective ... not that much bigger than the giant caps out in the
    // distance"), two more behind it, and ordinary caps, a person's height, at their feet for scale; lanterns of the folk
    // who live under them
    const p = 0.3, k = pxm(p), cols = R.fol && R.fol.length ? R.fol : [[226, 120, 96]], H0 = Math.round(66 * k), w = 520, h = H0 + 40;
    add("pagodas", w, Math.round(h * 0.8), 0.24, hx - w / 2 - side * 60, (L) => {                   // the two behind, smaller with distance
      const top = hillTop(2, w / 2, w - 2, L.H - 1, 8, seed + 640); land(L, top, landCol, seed + 9);
      for (const [fx, hh, c] of [[0.3, 0.62, 1], [0.72, 0.5, 2]]) { const x = Math.round(w * fx); pagodaFungus(L, x, Math.round(top(x)) + 3, Math.round(L.H * hh), cols[c % cols.length], seed + 660 + c, { tiers: 4 }); } });
    const cr = add("tree", w, h, p, hx - w / 2, (L) => {
      const mound = hillTop(2, w / 2, w - 2, h - 1, 10, seed + 600); land(L, mound, landCol, seed + 8);
      const gy = Math.round(mound(w / 2)) + 3;
      pagodaFungus(L, w / 2, gy, H0, cols[0], seed + 610);
      for (let q = 0; q < 16; q++) { const x = Math.round(30 + r(631 + q) * (w - 60)); if (Math.abs(x - w / 2) < 14) continue;   // ordinary caps, a person high and less
        const cw = Math.max(1, Math.round((0.5 + r(640 + q) * 1.2) * k)); greatShroom(L, x, Math.round(mound(x)) + 2 + Math.round(r(650 + q) * 4), cw, Math.round(cw * 1.6) + 1, cols[(q + 1) % cols.length], seed + 650 + q); }
      for (let q = 0; q < 8; q++) { const x = Math.round(w / 2 + (r(700 + q) - 0.5) * 140), y = Math.round(mound(x)) + 1;   // lanterns on posts along the path
        L.rect(x, y - Math.round(2 * k), x + 1, y, [70, 54, 44]); L.px(x, y - Math.round(2 * k) - 1, [255, 206, 120], "lamp"); }
      const py = Math.round(mound(w / 2)) + 6;
      return { topY: gy - H0 - 6, paths: [{ pts: [[w / 2 - 160, py + 2], [w / 2 - 40, py], [w / 2 + 40, py], [w / 2 + 160, py + 2]], n: 3, k }] };
    });
    life.birds = { x: hx, y: cr.y + 14, p, n: 4, rx: 60, ry: 12 };
  } else if (kind === "mills") {                         // Applewick: the mill ridge
    // (nearer and larger than it was: at the far hills' distance the mills were dots - the audit's Applewick)
    const p = 0.3, w = 700, hgt = 44 + r(21) * 16, h = Math.round(hgt * 1.2 + 46);
    const cr = add("ridge", w, h, p, hx - w / 2, (L) => {
      const top = hillTop(2, w * (0.5 - side * 0.06), w - 2, h - 1, hgt, seed + 700); land(L, top, landCol, seed + 9);
      // (the maker, gallery 5 Dec: "look up windmill farms ... we can fit on more than that ... not all at the highest point ...
      // cover the foreground as well" - Kinderdijk's nineteen in rows along the dykes, La Mancha's strung along their ridges)
      const kk = pxm(p), n = 7 + Math.floor(r(27) * 3), mills = [];
      for (let q = 0; q < n; q++) { const x = Math.round(30 + (q + 0.5) / n * (w - 60) + (r(40 + q) - 0.5) * 30), down = q % 3 === 1 ? 0.25 + r(45 + q) * 0.35 : 0;   // along the crest, and some down its shoulders
        const gy = Math.round(top(x) + down * (h - top(x))) + 2; if (gy >= h - 4) continue; windmill(L, x, gy, kk * (1 + down * 0.15), seed + 60 + q); mills.push([x, gy]); }
      // (the maker 4 Dec: "so bare and empty") The ridge worked and lived on: fields in strips down its face with hedgerows between
      // them, the lane winding up to the mills with a cart on it, a miller's cottage at each mill's foot, an orchard in its
      // lee, a flock on the slope.
      const k = pxm(p), chim = [], hedge = PW.ramp(R.fol ? R.fol[0] : R.mid, 0.7);
      for (let q = 0; q < 7; q++) { const y0 = Math.round(h - 4 - q * 9 - 4 * PW.fbm1(q, seed + 735, 1));   // hedgerows along the contours, the field strips between them tinted
        for (let x = 0; x < w; x++) { const y = y0 + Math.round(3 * Math.sin(x / 50 + q) + (x - w / 2) * 0.02 * q); if (y <= top(x) + 2 || y >= h) continue;
          L.faced([0, -0.6], () => L.px(x, y, hash01(x >> 1, q + seed) > 0.25 ? hedge : PW.ramp(hedge, 1.2)));
          if (q % 2 && hash01(x, seed + q) > 0.5) for (let yy = y + 1; yy < Math.min(h, y + 8); yy++) if (yy > top(x) + 2) L.faced([0, -0.8], () => L.px(x, yy, PW.ramp(landCol, (yy + x) % 5 ? 1.06 : 0.97))); } }
      const lane = [], lx0 = Math.round(w / 2 + side * 140); for (let y = h - 1; y > top(w / 2) + 6; y--) { const x = Math.round(lx0 - side * (h - y) * 2.4 + 8 * Math.sin(y / 7)); if (y <= top(x) + 2) break; if (y % 3 === 0) lane.push([x, y]);   // the lane up
        L.faced([0, -0.85], () => L.rect(x - 1, y, x + 2, y + 1, mixc(R.dirt || [150, 120, 90], [210, 190, 150], 0.3))); if (y === h - 20) { L.rect(x - 3, y - 4, x + 3, y - 1, [120, 84, 56]); L.rect(x - 2, y - 7, x + 2, y - 4, [226, 214, 186]); L.px(x - 3, y, [50, 40, 36]); L.px(x + 2, y, [50, 40, 36]); } }   // a cart of sacks
      for (const [mx, my] of mills.filter((_, i) => i % 2 === 0)) { const cx = mx + side * 9, gy = my + 1; const t2 = building(L, cx - Math.round(3 * k), gy, 6, 1, k, { wall: [226, 214, 190], roof: roofs[0], kind: "gable", lit: 0.5, seed: seed + mx, side: -side, deep: 4 }); chim.push([cx, t2]); }   // the millers' cottages
      for (let q = 0; q < 14; q++) { const x = Math.round(w / 2 - side * (70 + r(740 + q) * 120)); PW.genTree(L, x, Math.round(top(x) + 6 + r(760 + q) * 16), seed + 770 + q, R.fol || [[110, 150, 80]], 1, season, { size: 0.32, kind: "bushy" }); }   // the orchard in its lee
      for (let q = 0; q < 12; q++) { const x = Math.round(w / 2 + side * (20 + r(780 + q) * 60)), y = Math.round(top(x) + 10 + r(800 + q) * 14); if (y < h - 2) L.faced([0, -0.3], () => { L.rect(x, y - 2, x + 3, y, [238, 234, 224]); L.px(x + (side > 0 ? 3 : -1), y - 2, [60, 56, 58]); }); }   // the flock
      return { smokeAt: chim, paths: [{ pts: lane, n: 4, k, carts: 0.4 }] };
    });
    // rows of mills along the dykes across the valley floor, at three depths, each its own true size (Kinderdijk), and one
    // near by the road at the side away from the ridge - the view framed by its own mills
    for (const [pp, n2, sd] of [[0.15, 9, 1], [0.2, 7, 2], [0.25, 5, 3]]) { const kd = pxm(pp), wd = W + 600, hd = Math.round(20 * kd) + 16;
      add("dyke" + sd, wd, hd, pp, -300, (L) => { const gy = hd - 4;
        L.glossy(PW.GLOSS.water, () => { for (let x = 0; x < wd; x++) L.faced([0, -0.95], () => L.px(x, gy + 2, [120, 150, 170])); });   // the drain along the dyke
        for (let x = 0; x < wd; x++) { L.faced([0, -0.8], () => L.rect(x, gy, x + 1, gy + 2, PW.ramp(landCol, 0.95))); }
        for (let q = 0; q < n2; q++) { const x = Math.round((q + 0.3 + 0.4 * hash01(q, seed + sd * 31)) * wd / n2); windmill(L, x, gy, kd, seed + sd * 100 + q); } }, { flat: hd - 3 }); }   // (the dyke's top and its drain lying: rows at their own depth)
    { const pn = 0.42, kn = pxm(pn), wn = 120, hn = Math.round(30 * kn) + 12, xn = side > 0 ? 40 : W - 40;
      add("nearmill", wn, hn, pn, xn - wn / 2, (L) => { const gy = hn - 3; land(L, (x) => gy - 2 - 3 * Math.sin(clamp(x / wn, 0, 1) * Math.PI), landCol, seed + 870); windmill(L, wn / 2, gy, kn, seed + 871); }); }
    life.birds = { x: hx - side * 30, y: cr.y - 6, p, n: 4, rx: 60, ry: 8 };
  } else if (kind === "lake") {                          // Reedwater: the broad lake, an island with its tower, a sail
    // (nearer and larger: at the far hills' distance the island, its tower and its trees were dots - the audit's Reedwater)
    const p = 0.28, w = Math.round(240 + r(21) * 60), hgt = 20 + r(22) * 9, h = Math.round(hgt + 80);
    const cr = add("isle", w, h, p, hx - w / 2, (L) => {
      const top = hillTop(1, w * (0.45 + r(23) * 0.1), w - 1, h - 1, hgt, seed + 810); land(L, top, landCol, seed + 11);
      const tx = Math.round(w * (0.5 + side * 0.16)), ty = Math.round(top(tx)) + 1;
      greenCover(L, top, R.fol || [[110, 140, 90]], seed + 820, 1, w - 1);
      PW.tower(L, tx, ty, 12, 46 + Math.round(r(25) * 12), { col: rock, seed: seed % 97, roof: roofs[0], slits: 4 });
      trees(L, top, R, season, seed + 830, 6, 6, w - 6, 0.34, 0.6);
    });
    life.birds = { x: hx, y: cr.y - 4, p, n: 4, rx: 46, ry: 7 };
    life.boats.push({ x0: W / 2 - side * (60 + r(26) * 60), p: 0.3, ph: r(27) * 6, sail: r(28) < 0.5 ? [244, 238, 224] : [214, 96, 70] });
  } else if (kind === "harbour") {                      // Tidewatch: a harbour town climbing its headland over a dark cliff, the
    // breakwater's arm round the water with the light at its end, boats moored along the quay (and two houseboats), sails
    // coming and going outside. Nearer than the other countries' subjects (the coast's haze would take it at the hills' distance).
    const p = 0.3, w = 330, hgt = 62 + r(21) * 14, h = Math.round(hgt + 36), cliff = [128, 112, 98], turf = [118, 150, 92], stone = [184, 176, 162];
    const townRoofs = [[62, 74, 100], [166, 72, 54], [96, 100, 116], [62, 74, 100]], hx0 = hx + side * 60;
    // (the maker, gallery 5 Dec: "I don't like the hard edge on the side of the Harbor Town"; "more architectural variation ... look
    // at ... cities of a similar physical layout" - Mousehole, Polperro, Portofino) The headland runs down to a strand at the
    // harbour's side where boats are drawn up; the town starts back from it, thinning at its ends; on the quay a warehouse
    // and the harbourmaster's house with its clock; the houses in the washes of such towns, granite among them.
    const sw2 = 110, W2 = w + sw2;
    const cr = add("headland", W2, h, p, hx0 - w / 2 - (side > 0 ? sw2 : 0), (L) => {
      const ux = (x) => side > 0 ? (x - sw2) / w : 1 - x / w, u = (x) => Math.max(0, ux(x));   // 0 at the harbour's side, 1 out at the point (below 0: the strand)
      const top = (x) => ux(x) < 0 ? h - 4 - 2 * Math.max(0, 1 + ux(x) * 3) + PW.fbm1(x / 9, seed + 1202, 1) : h - 1 - (hgt * Math.pow(Math.min(1, u(x) * 1.4), 0.7) + 6) + 3 * PW.fbm1(x / 17, seed + 1201, 2);
      land(L, top, turf, seed + 14);
      for (let x = 0; x < W2; x++) if (ux(x) < 0.02) for (let y = Math.ceil(top(x)); y < h; y++) L.faced([0, -0.8], () => L.px(x, y, (x + y) % 5 ? [222, 206, 170] : [204, 190, 156]));   // the strand
      for (let q = 0; q < 3; q++) { const x = side > 0 ? 20 + q * 30 : W2 - 20 - q * 30; PW.sailboat(L, x, h - 3, PW.RIGS[q % 6], 1.2, side, true); }   // boats drawn up on it
      for (let x = 0; x < W2; x++) { if (ux(x) < 0.05) continue;   // the cliff under the turf, falling to the sea: its top ragged, buttresses lit
        // on the sun's side and in shade between them (facets: the light follows the sun), a ledge of strata now and then
        const cl = Math.round(10 + 14 * u(x) + 8 * PW.fbm1(x / 11, seed + 1204, 2)), t0 = Math.ceil(top(x)), bt = PW.fbm1(x / 6, seed + 1205, 2), face = bt > 0.55 ? 0.6 : bt < 0.4 ? -0.6 : 0;
        for (let y = Math.max(t0 + 3, h - cl); y < h; y++) { const ledge = (y + Math.floor(PW.fbm1(x / 9, seed + 1206, 1) * 6)) % 6 === 0;
          L.facetPx(x, y, ledge ? PW.ramp(cliff, 1.12) : cliff, ledge ? 0 : face, ledge ? 1.0 : 1.14, ledge ? 1.0 : 0.8, ledge ? -0.85 : 0); } }
      const smoke = [];
      // the town in rows up the slope (townRows: every house on its own ground - the hamlets' houses hung off the hill,
      // markup 4 Dec), white and washed colours, slate and red roofs, steep gables (fisher)
      const kk = pxm(p), hiY = Math.round(Math.min(...Array.from({ length: W2 }, (_, x) => top(x)))), spanAt = (y) => { let a2 = -1, b2 = -1; const f = (y - hiY) / (h - hiY); for (let x = 0; x < W2; x++) if (top(x) < y - 4 && ux(x) > 0.06 + 0.08 * (1 - f) && ux(x) < 0.66 + 0.06 * f) { if (a2 < 0) a2 = x; b2 = x; } return [a2, b2]; };   // (narrower up the slope: it thins at its ends)
      const lanes = townRows(L, spanAt, hiY + 8, h - 8, kk, { style: "fisher", roof: ["gable", "hip", "gable", "flat", "hip"], fol: null, season, seed: seed + 1210, side, smoke, step: 6, wM: [5, 9], n: [2, 3.6] });
      const qa = side > 0 ? sw2 - 10 : Math.round(w * 0.6), qb = side > 0 ? sw2 + Math.round(w * 0.4) : w + 10;   // the quay wall along the water, under the town
      L.faced([0, 0], () => L.rect(qa, h - 5, qb, h, PW.ramp(stone, 0.86))); L.faced([0, -0.85], () => L.rect(qa, h - 6, qb, h - 5, PW.ramp(stone, 1.1)));
      const paths = [{ pts: [[qa + 2, h - 8], [qb - 2, h - 8]], n: 6, k: pxm(p), carts: 0.25 }, ...lanes.filter((_, i) => i % 2).map(([a2, b2, y]) => ({ pts: [[a2, y], [b2, y]], n: 2, k: pxm(p) }))];
      const cx = side > 0 ? sw2 + Math.round(w * 0.78) : Math.round(w * 0.22), cy = Math.round(top(cx)) + 2;   // the chapel on the height, a mark for the boats
      L.faced([0, 0], () => { L.rect(cx - 5, cy - 11, cx + 5, cy, [238, 232, 218]); L.rect(cx - 2, cy - 20, cx + 2, cy - 11, [238, 232, 218]);
        L.rect(cx - 1, cy - 17, cx + 1, cy - 14, [60, 56, 64]); });
      L.faced([0, -0.8], () => { for (let q = 0; q < 3; q++) L.rect(cx - 6 + q, cy - 12 - q, cx + 6 - q, cy - 11 - q, townRoofs[0]);
        L.rect(cx - 2, cy - 23, cx + 2, cy - 20, townRoofs[0]); L.px(cx, cy - 24, townRoofs[0]); });
      const wq = side > 0 ? sw2 + 2 : w - Math.round(26 * kk);                                      // the warehouse and the harbourmaster's house on the quay
      building(L, wq, h - 6, 18, 2, kk, { wall: [170, 160, 150], roof: [110, 104, 98], kind: "gable", blank: true, lit: 0, seed: seed + 1240, side: -side, deep: 4 });
      const hm = wq + side * Math.round(20 * kk), ht = building(L, hm, h - 6, 8, 3, kk, { wall: [236, 222, 186], roof: [62, 74, 100], kind: "hip", lit: 0.5, seed: seed + 1241, side: -side, deep: 4 });
      const ckx = hm + Math.round(4 * kk); L.faced([0, 0], () => { const cr2 = Math.max(1, Math.round(0.8 * kk)); for (let y = -cr2; y <= cr2; y++) for (let x = -cr2; x <= cr2; x++) if (x * x + y * y <= cr2 * cr2) L.px(ckx + x, ht + Math.round(2 * kk) + y, [244, 240, 226]); L.px(ckx, ht + Math.round(2 * kk), [40, 40, 44]); });   // its clock
      return { smokeAt: smoke, paths };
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
    // (the maker 4 Dec: "cool idea, bad execution"; the tarn a dark disc floating on the hill) Nearer, so the stones are stones:
    // each a weathered slab of its own shape and lean, lichen on its lit face, two pairs still capped, one fallen, an altar
    // stone in the middle; the ring an ellipse on the crown, the far stones smaller and higher; heather and a path up.
    const p = 0.32, k = pxm(p), m = (v) => Math.max(1, Math.round(v * k)), w = 420, hgt = 34 + r(21) * 8, h = Math.round(hgt + m(7) + 20), n = 11;
    const heath = [[132, 84, 120], [150, 100, 138], [118, 76, 104]], lich = [[196, 198, 150], [170, 180, 140]];
    const cr = add("tor", w, h, p, hx - w / 2, (L) => {
      const top = hillTop(4, w * 0.5, w - 4, h - 1, hgt, seed + 900), crownY = Math.round(top(w / 2));
      // a broad crown, rounded up under the whole ring so the far stones stand on it (they stood 3 m above a flat crown:
      // the maker, gallery 5 Dec, "not really correctly attached to the land ... embedded in the land")
      const ringW = m(15) * 1.6 + m(5), dome = (x) => { const u = (x - w / 2) / ringW; return Math.abs(u) < 1.3 ? crownY + 2 - (m(3) + 2) * Math.max(0, 1 - u * u * 0.6) : crownY + 2; };
      const ground = (x) => Math.max(top(x), Math.min(dome(x), crownY + 2));
      land(L, ground, landCol, seed + 12);
      for (let q = 0; q < 140; q++) { const x = Math.round(r(950 + q) * w), y = Math.round(Math.max(top(x), crownY + 2) + 2 + r(1100 + q) * (h - crownY)); if (y >= h - 1) continue;   // heather in clumps
        PW.blob(L, x, y, 2 + Math.round(r(1250 + q) * 3), 1 + Math.round(r(1400 + q)), heath[q % 3], { seed: seed + q }); }
      const px0 = Math.round(w / 2 - side * 40); for (let y = crownY + 4; y < h; y++) { const x = Math.round(px0 - side * (y - crownY) * 1.6 + 3 * Math.sin(y / 4)); L.faced([0, -0.85], () => L.rect(x - 1, y, x + 2, y + 1, mixc(landCol, [196, 184, 160], 0.5))); }   // the path up
      const ring = []; for (let q = 0; q < n; q++) { const a = (q + 0.5) / n * Math.PI * 2 + 0.2; ring.push([Math.cos(a), Math.sin(a), q]); }
      ring.sort((u, v) => u[1] - v[1]);                                                                    // the far stones first
      const caps = [ring.findIndex((q) => q[1] > 0.5 && q[0] < 0), ring.findIndex((q) => q[1] > 0.2 && q[0] > 0.4)], R0 = m(15);
      const footTufts = (x, gy, sw) => { for (let xx = Math.round(x - sw / 2 - 2); xx <= Math.round(x + sw / 2 + 2); xx++) {   // grass and heather grown up round its foot, its shadow on the ground
        L.faced([0, -0.8], () => L.px(xx, gy + 1, PW.ramp(landCol, 0.72)));
        if (hash01(xx, seed + 977) < 0.7) L.faced([0, -0.6], () => L.px(xx, gy, hash01(xx, seed + 978) < 0.35 ? heath[xx % 3] : PW.ramp(landCol, 0.95)));
        if (hash01(xx, seed + 979) < 0.3) L.faced([0, -0.6], () => L.px(xx, gy - 1, PW.ramp(landCol, 1.05))); } };
      ring.forEach(([cx, dz, q], i) => {
        const sc = 1 + dz * 0.12, x = Math.round(w / 2 + cx * R0 * 1.6), gy = crownY + 3 + Math.round(dz * m(3)), sh = Math.round(m(4 + r(40 + q) * 2.2) * sc), sw = Math.round(m(1.6 + r(50 + q) * 1.2) * sc);
        if (r(60 + q) < 0.12 && !caps.includes(i)) { for (let xx = x - m(2.5); xx < x + m(2.5); xx++) for (let yy = gy - m(1.2); yy < gy; yy++) facet(L, xx, yy, rock, 1, yy === gy - m(1.2) ? -0.85 : -0.3, 0.92); return; }   // one fallen
        monolith(L, x, gy + 1, sw, sh + 1, rock, seed + 920 + q, 1 + dz * 0.07);                            // (sunk a little: it stands in the ground, not on it)
        footTufts(x, gy, sw);
        for (let t = 0; t < sh * sw * 0.15; t++) { const lx = x - sw / 2 + Math.round(r(1500 + q * 20 + t) * sw), ly = gy - Math.round(r(1600 + q * 20 + t) * sh * 0.8); if (L.alphaAt(lx, ly)) L.faced([0.4, 0], () => L.px(lx, ly, lich[t % 2])); }   // lichen
        if (caps.includes(i)) { const x2 = x + m(3.2); monolith(L, x2, gy + 1, sw, sh + 1, rock, seed + 960 + q, 1 + dz * 0.07); footTufts(x2, gy, sw);   // a trilithon: its partner, its lintel
          for (let xx = x - sw / 2 - 1; xx < x2 + sw / 2 + 2; xx++) for (let yy = gy - sh - m(1.1); yy < gy - sh + 1; yy++) facet(L, Math.round(xx), yy, rock, xx > x + m(1.6) ? 1 : -1, yy === gy - sh - m(1.1) ? -0.85 : -0.3); }
      });
      for (let xx = w / 2 - m(1.5); xx < w / 2 + m(1.5); xx++) for (let yy = crownY + 3 - m(0.8); yy < crownY + 3; yy++) facet(L, Math.round(xx), yy, PW.ramp(rock, 0.9), 1, yy === crownY + 3 - m(0.8) ? -0.85 : -0.3);   // the altar stone
      trees(L, top, R, season, seed + 930, 2, w * (side > 0 ? 0.84 : 0.04), w * (side > 0 ? 0.96 : 0.16), 0.3, 0.42);   // a thorn or two off to the side: the moor is bare
    });
    life.birds = { x: hx, y: cr.y + 4, p, n: 5, rx: 56, ry: 8 };
  } else if (kind === "drowned") {                       // Glimmerfen: the drowned tower leaning in the mere, lights over the water at dusk
    const p = 0.38, k = pxm(p), w = 260, h = Math.round(34 * k) + 10, lean = -side * 0.13, th = Math.round((26 + r(21) * 6) * k), moss = R.snow ? [214, 222, 232] : [78, 112, 80];   // (a ruined round tower 26-32 m, 11 m across: nearer, not larger)
    const cr = add("ruin", w, h, p, hx - w / 2, (L) => {
      const bx = w * (0.5 + side * 0.24), top = hillTop(bx - 46, bx, bx + 46, h - 1, 5, seed + 1000); land(L, top, landCol, seed + 13, bx - 46, bx + 46);   // a mudbank beside it
      const tx = Math.round(w * (0.5 - side * 0.1));
      for (let k = 0; k < 3; k++) { const x = Math.round(tx - side * (22 + k * 9)), wh = 13 - k * 4;
        roundTower(L, x, h - 1, 7, wh + Math.round(r(30 + k) * 4), PW.ramp(rock, 0.92), seed + 1010 + k, { ruin: true, moss }); }   // what is left of its wall, going under
      roundTower(L, tx, h - 1, Math.round(11 * k), th, rock, seed + 1001, { lean, ruin: true, moss, slits: 4, win: [Math.max(2, Math.round(1.1 * k)), Math.round(2.2 * k)] });
      for (let k = 0; k < 3; k++) { const x = bx - 16 + k * 15, gy = Math.round(top(x)) + 1, hh = 15 + k * 4;
        PW.limb(L, x, gy, x + side * (2 - k) * 2, gy - hh, 2.6, [70, 64, 70], 1);
        PW.limb(L, x + side * (2 - k), gy - hh * 0.55, x + 7 - k * 6, gy - hh - 2, 1.5, [70, 64, 70], 1);
        PW.limb(L, x + side * (2 - k) * 0.6, gy - hh * 0.3, x - 6 + k * 3, gy - hh * 0.7, 1.2, [70, 64, 70], 1); }   // drowned trees
      trees(L, top, R, season, seed + 1030, 2, bx + 6, bx + 40, 0.3, 0.42);
    });
    // the drowned town beyond it (the maker, gallery 4 Dec: "a few more tilted ruins out into the distance"): stumps of towers,
    // an arcade, a church's gable, each leaning its own way as the mud took it, at their true size for their distance
    const fr = [[0.21, -0.42], [0.25, 0.3], [0.29, -0.14], [0.31, 0.44], [0.23, 0.06]];
    fr.forEach(([pp, fx], q) => { const kk = pxm(pp), lq = (r(1200 + q) - 0.5) * 0.36, ww = Math.round(26 * kk) + 12, hh = Math.round(24 * kk) + 6, xs = W / 2 + fx * W * (side > 0 ? -1 : 1) * 0.9;
      if (Math.abs(xs - (hx - side * 0.1 * w)) < 50) return;
      add("farruin" + q, ww, hh, pp, xs - ww / 2, (L) => { const mm = (v) => Math.max(1, Math.round(v * kk)), cxq = Math.round(ww / 2), kind2 = q % 3;
        if (kind2 === 0) roundTower(L, cxq, hh - 1, mm(7 + r(1210 + q) * 3), mm(12 + r(1220 + q) * 10), PW.ramp(rock, 0.95), seed + 1230 + q, { lean: lq, ruin: true, moss, slits: 2 });
        else if (kind2 === 1) { for (let a = 0; a < 3; a++) { const px = Math.round(cxq + (a - 1) * mm(5)), ph = mm(6 + (a === 1 ? 2 : 0) - a);   // an arcade going under, its arches broken
            PW.limb(L, px, hh - 1, px + lq * ph, hh - 1 - ph, Math.max(1.5, mm(1.2)), PW.ramp(rock, 0.95), 1);
            if (a < 2) for (let t = 0; t <= 1; t += 0.08) { const x2 = px + mm(5) * t + lq * ph, y2 = hh - 1 - ph - Math.sin(t * Math.PI) * mm(2); if (a === 1 && t > 0.6) break; L.px(Math.round(x2), Math.round(y2), PW.ramp(rock, 1.05)); } } }
        else { const gw = mm(8), gh = mm(13);                                                            // a church's west front, its gable and window
          for (let y = 0; y < gh; y++) { const hwid = y < gw / 2 ? y : gw / 2, yy = hh - 1 - gh + y; for (let x = -hwid; x <= hwid; x++) { const X = Math.round(cxq + x + lq * (gh - y));
            L.faced([0, 0], () => L.px(X, yy, (x + y) % 5 ? PW.ramp(rock, 0.98) : PW.ramp(rock, 0.88))); } }
          const wy = hh - 1 - Math.round(gh * 0.55); for (let y = wy; y < wy + mm(3); y++) L.faced([0, 0], () => L.px(Math.round(cxq + lq * (hh - 1 - y)), y, [52, 56, 60])); }
        for (let x = 0; x < ww; x++) if (hash01(x, seed + q) < 0.2) L.px(x, hh - 1, moss);
      }); });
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
      L.rect(kx - 2, ky - 24, kx + 1, ky - 19, [58, 50, 46]); L.rect(kx - 1, ky - 23, kx + 1, ky - 20, [255, 206, 120], "lamp");   // someone keeps a light (a window you can see)
      L.rect(kx - 15, ky - 14, kx - 13, ky - 11, [255, 200, 110], "lamp");
      for (const [x0, x1, y] of [[kx - 8, kx + 8, ky - 41], [kx - 13, kx + 12, ky - 14], [kx + 11, kx + 20, ky - 20]]) for (let x = x0; x < x1; x++) { L.px(x, y, snow);
        if (hash01(x, seed + 1105) > 0.6) L.px(x, y + 1, PW.ramp(ice, 1.1)); if (hash01(x, seed + 1106) > 0.82) L.px(x, y + 2, ice); }   // snow on the wall heads, ice hanging from them
      ns.filter((q) => q[1] <= 60).forEach(needle);                                                       // the lesser ones round its foot
      for (let x = 2; x < w - 2; x++) { const d = Math.abs(x - w / 2) / (w / 2); if (d < 0.97) L.px(x, h - 1, snow);
        if (d < 0.8 && PW.fbm1(x / 9, seed + 1107, 1) > 0.4) L.px(x, h - 2, snow); }   // drifted snow where it meets the ice
    });
    life.birds = { x: hx, y: cr.y + 14, p, n: 3, rx: 30, ry: 6 };
  } else if (kind === "cloudsea") {                      // Skyreach: peaks standing out of a sea of cloud, a ruin on the nearest
    // (the maker's marks 4 Dec: "why stripes?" on the peaks, "what is this?" on the ruin, "is this water or clouds?") The peaks
    // in ridges with snow in their gullies; on the near one's shoulder a monastery clinging to the rock (Taktsang, the
    // Meteora): white walls, slate cones, a thread of smoke; banks of billowing cloud standing up out of the sea at
    // three depths, so the sea reads as cloud.
    const snow = [240, 242, 250];
    const mk = (id, w, h, p, sx, pw, k, sd, mon) => add(id, w, h, p, sx, (L) => {
      const top = peakTop(w / 2 + sd * w * 0.06, h - 1, w - 4, h - 6, seed + 1200 + w, pw, 0.34);
      massif(L, top, 2, w - 2, h - 1, PW.ramp(rock, k), seed + 1201 + w, { cap: snow, capD: 15, capLine: h * 0.55, gullies: true, ribs: 4 });
      // (at the scale the peak shows - some 700 m of it above the cloud - not at the card's lens: drawn at the lens a house was a
      // sixth of the mountain; the maker, gallery 4 Dec: "you would barely be able to resolve a house on the side of it")
      if (mon) { const kk = Math.max(0.25, h / 700 * 1.8), smoke = [], mx = Math.round(w / 2 - sd * w * 0.2);
        for (let q = 0; q < 6; q++) { const x = Math.round(mx - sd * q * 11 * kk), gy = Math.round(top(x + 1)) + 1;   // stepping down the shoulder
          const t2 = building(L, x, gy, 7 + r(1240 + q) * 5, 2 + Math.floor(r(1250 + q) * 2.5), kk, { style: "sky", kind: q === 2 ? "cone" : "hip", lit: 0.5, seed: seed + 1260 + q, side: -side, deep: 5 });
          if (q === 1) smoke.push([x + 3, t2]); }
        return { smokeAt: smoke }; }
    });
    for (const [q, pp, r0, r1] of [[0, 0.13, 3, 7], [1, 0.19, 5, 11], [2, 0.27, 8, 16]]) add("bank" + q, W + 500, r1 * 2 + 4, pp, -250, (L) => cloudBank(L, seed + 1270 + q, r0, r1));
    if (forged && forged.cards) { pushForged(); const c = cards[cards.length - 1];   // (its peaks forged: forge/blockouts/peaks.py; the cloud sea stays the game's)
      life.birds = { x: c.sx + c.w / 2, y: c.y + 10, p: c.p, n: 5, rx: 50, ry: 10 };
    } else { mk("pk0", 180, 74, 0.11, hx - side * 200 - 90, 1.25, 1.08, side);
      mk("pk1", 220, 104, 0.16, hx + side * 70 - 110, 1.15, 1, -side);
      const c = mk("pk2", 250, 132, 0.22, hx - side * 50 - 125, 1.1, 0.92, side, true);
      life.birds = { x: hx - side * 50, y: c.y + 10, p: 0.22, n: 5, rx: 50, ry: 10 }; }
  } else if (kind === "mirror") {                        // Saltglass: the mirror flat, one glass spire and its reflection
    const p = 0.2, w = 90, h = 176, glass = [142, 214, 226];
    add("spire", w, h, p, hx - w / 2, (L) => {
      peak(L, w / 2 - 14, h - 1, 12, 70, PW.ramp(glass, 0.9), seed + 1300, { pow: 0.85, lean: -0.1, wander: 0.4 });
      peak(L, w / 2 + 15, h - 1, 13, 94, PW.ramp(glass, 0.95), seed + 1301, { pow: 0.85, lean: 0.08, wander: 0.4 });
      peak(L, w / 2 - 30, h - 1, 7, 34, PW.ramp(glass, 0.86), seed + 1303, { pow: 0.85, lean: -0.16, wander: 0.4 });
      peak(L, w / 2, h - 1, 22, 172, glass, seed + 1302, { pow: 0.8, wander: 0.4 });
      for (let k = 0; k < 6; k++) L.px(Math.round(w / 2 - 1 + (r(30 + k) - 0.5) * 3), Math.round(10 + k * 19 + r(40 + k) * 8), [255, 255, 255], 0.5);   // light caught in it
      // translucent (the maker, gallery 5 Dec: "needs some translucency in the spire ... more interest"): its edges solid and lit,
      // its body letting the sky and the far land through, tinted by the glass, light refracted in lines across it
      for (let y = 0; y < h; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (!L.a[i]) continue;
        const edge = !L.a[i - 1] || !L.a[i + 1] || (y > 0 && !L.a[i - w]), ref = ((x * 3 + y) % 23 === 0) || ((y - x * 2) % 31 === 0);
        if (edge) { L.set(i, Math.min(1, L.rgb[i * 3] * 1.12), Math.min(1, L.rgb[i * 3 + 1] * 1.1), Math.min(1, L.rgb[i * 3 + 2] * 1.06), 0, 1); continue; }
        if (ref) { L.set(i, 0.92, 0.98, 1, 0.3); L.a[i] = 0.9; continue; }
        L.a[i] = 0.5 + 0.15 * Math.abs(Math.sin(x * 0.7 + y * 0.05)); }   // (set only raises alpha: lowered here)
    });
    life.birds = { x: hx, y: footOf(p) - 120, p, n: 3, rx: 26, ry: 6 };
  } else if (kind === "caldera") {
    // Cinderveil, after Church's Cotopaxi (1862; references/paintings/volcano--cotopaxi-church): the cone standing pale and
    // sharp against its own dark canopy of ash, bent downwind across half the sky - the dark behind it is what gives a far,
    // hazed mountain its edge; a lake before it holding the cone, the ash and the fire; a range behind for another plane;
    // dark basalt near at one side, a dead tree on it, and a low dark spur at the other, so the light lies in the middle.
    // (Until 4 Dec: one flat orange cone wearing a crown of tall pink crystals, the haze taking every value to one.)
    const p = 0.13, w = 420, h = 176, cx = 210, dark = mixc(PW.ramp(rock, 0.95), [196, 186, 182], 0.35), crater = 20, ash = [54, 44, 46];
    add("range", 760, 64, 0.1, hx - 380 - side * 160, (L) => {           // the far range: low, blue with distance, behind the cone
      const top = (x) => 63 - 34 * Math.pow(0.5 + 0.5 * Math.sin(x / 760 * Math.PI * 3 + seed % 7), 1.6) * (0.7 + 0.3 * PW.fbm1(x / 80, seed + 1410, 3)) - 6 * PW.fbm1(x / 17, seed + 1411, 2);
      massif(L, top, 0, 759, 63, PW.ramp(mixc(rock, [96, 104, 130], 0.5), 0.8), seed + 1412, { ribs: 3 }); });
    // the canopy of ash: from the crater up and over, bent across the sky over the view (Church's spreads over half the
    // picture, the sun burning through it) and spreading, its billows
    // dark and soft-topped; standing behind the cone, its foot at the crater's height (a card of its own air: hz)
    const aw = 640, ah = 160, sag = 46, asd = side > 0 ? -1 : 1, ax0 = asd > 0 ? 40 : aw - 40;   // (room all round for its billows and the lobes below the crater's height: cut square by the card's edges before)
    add("ashcloud", aw, ah, 0.115, hx - cx + cx - ax0, (L) => {
      // (the column rises, slowing, and turns over where the air stops lifting it - within the picture: it rose 72 rows over a
      // crater ~60 rows from the frame's top, and its canopy lay along the top edge, cut by it: "a ceiling", "a flat sausage",
      // the critic 21, 22, 50) Then it is carried downwind, spreading as it goes (an umbrella cloud in the wind: Sparks 1986 -
      // its depth growing with distance, its base sagging as the ash falls out of it), its underside hanging in lobes (ash
      // settling out in fingers: mammatus-like, Etna's and Sakurajima's plumes), thinning to separate billows at its far end
      // (u along it, the column its first fifth)
      const craterRow = footOf(p) - 112 - 6, base = ah - sag - 6, riseR = clamp(craterRow - 26, 24, 72);   // (its top a little below the frame's top)
      for (let k = 0; k < 90; k++) { const u = k / 89, rise = Math.min(1, u / 0.22), x = ax0 + asd * (Math.max(0, u - 0.15) * 480 + (hash01(k, seed + 1420) - 0.5) * 26 * u);
        if (u > 0.75 && hash01(k, seed + 1426) < (u - 0.75) * 2.6) continue;   // (its far end broken into separate billows)
        const y = base - riseR * Math.sqrt(rise) + (u > 0.22 ? (u - 0.22) * 22 : 0) + (hash01(k, seed + 1421) - 0.5) * 56 * u * u;   // (sagging downwind, deeper and deeper: its billows spread over more height as it goes)
        const rx = 5 + Math.min(u, 0.6) * 36 + hash01(k, seed + 1422) * 10 * (0.3 + u), ry = rx * (0.55 + 0.25 * hash01(k, seed + 1423)) * (0.85 + 0.6 * u) * (u > 0.75 ? 0.7 : 1);
        const tone = 0.85 + 0.3 * hash01(k, seed + 1424) + 0.25 * u, X = Math.round(x), Y = Math.round(y);   // each billow: its body, its top lit by the sun above, its underside in its own shade
        PW.blob(L, X, Y, rx, ry, PW.ramp(ash, tone), { seed: seed + 1425 + k });
        PW.blob(L, X - asd * Math.round(rx * 0.15), Math.round(Y - ry * 0.35), rx * 0.72, ry * 0.55, PW.ramp(ash, tone * 1.45), { seed: seed + 1525 + k });
        PW.blob(L, X + asd * Math.round(rx * 0.1), Math.round(Y + ry * 0.4), rx * 0.6, ry * 0.4, PW.ramp(ash, tone * 0.75), { seed: seed + 1625 + k });
        if (u > 0.3 && u < 0.9 && hash01(k, seed + 1427) < 0.7) { const lx = X + Math.round((hash01(k, seed + 1428) - 0.5) * rx), lr = 2 + hash01(k, seed + 1429) * rx * 0.4;   // a lobe of falling ash hanging beneath
          PW.blob(L, lx, Math.round(Y + ry * 0.7 + lr * 0.8), lr, lr * 1.5, PW.ramp(ash, tone * 0.7), { seed: seed + 1725 + k }); } } },
      { foot: footOf(p) - 112 + sag });
    const cr = add("cone", w, h, p, hx - cx, (L) => {
      const topAt = (x) => { const u = Math.abs(x - cx);
        return u < crater ? h - 116 + 3 * Math.cos(u / crater * 1.57) - (x > cx ? 2 : 0) + PW.fbm1(x / 4, seed + 1401, 2) * 2 : h - 1 - 115 * Math.pow(clamp(1 - (u - crater) / (w / 2 - crater), 0, 1), 1.75) * (0.95 + 0.1 * PW.fbm1(x / 30, seed + 1405, 2)) - PW.fbm1(x / 11, seed + 1402, 2) * 3; };
      massif(L, topAt, 0, w - 1, h - 1, dark, seed + 1400, { ribs: 5.2, cap: R.snow ? [236, 240, 250] : null, capD: 14, capLine: h - 92 });
      // its crown: crystals grown from the rim, short and leaning out from the heat (the land's own: Cinderveil's gems), the
      // tallest on its shoulders - a crown, not a forest of spikes
      const am = PW.GEM.amethyst, op = PW.GEM.opal, crown = [[-1.3, 14, am], [-0.9, 22, am], [-0.55, 12, op], [0.6, 13, am], [1.0, 24, am], [1.4, 12, op], [-2.1, 8, am], [2.0, 9, am]];
      for (const [u, ht, col] of crown.sort((a, b) => b[1] - a[1])) { const x = cx + u * crater, hh = ht * (0.85 + 0.3 * hash01(Math.round(u * 10), seed + 1408));
        PW.shard(L, x, Math.round(topAt(Math.round(x))) + 3, hh, Math.max(1.5, hh * 0.12), u * 0.2, col, col === op ? 0.5 : 0.3, 110); }
      for (let x = cx - crater; x <= cx + crater; x++) { const ty = Math.round(topAt(x)); L.px(x, ty, [255, 176, 76], true);
        L.px(x, ty + 1, [236, 96, 40], 0.7); if (hash01(x, seed + 1406) > 0.5) L.px(x, ty + 2, [150, 60, 40], 0.35); }   // the fire in the crown, its light on the rim
      // the lava (the maker 4 Dec: "more lava!!"): not painted - it wells over the crater's rim and runs down the cone's own
      // surface by its own physics (vistasim.js, engine flow.js: life.flows below)
      // its gullies (the maker 5 Dec: "add some gullies and stuff to the volcano so the lava flows in a more interesting
      // pattern"): channels radiating from the rim down the fall lines, as on Etna's and Fuji's flanks - narrow and shallow
      // at the top, wider and deeper below, wandering, some forking - grooves in the drawing (their walls facing in, their
      // floors in shade) and the same grooves in the surface the lava runs on (bedAt: px down, flow.js surfaceOf)
      const gul = [];
      for (let k = 0; k < 11; k++) { const u = -1.15 + 2.3 * (k + 0.5 * hash01(k, seed + 1490)) / 11, x0 = cx + u * crater, y0 = Math.round(topAt(Math.round(x0))) + 2, xs = [];
        const fan = u * (w / 2 - crater) / 115 * (0.75 + 0.3 * hash01(k, seed + 1491)), len = 0.55 + 0.45 * hash01(k, seed + 1492);
        let x = x0; for (let y = y0; y < h - 3 && y < y0 + (h - y0) * len; y++) { x += fan / Math.max(1, 1 + (y - y0) / 200) + (PW.fbm1(y / 13, seed + 1493 + k, 2) - 0.5) * 1.1; if (!L.alphaAt(Math.round(x), y)) break; xs.push(x); }
        gul.push({ y0, xs });
        if (hash01(k, seed + 1494) > 0.55 && xs.length > 40) { const yb = y0 + Math.round(xs.length * (0.35 + 0.3 * hash01(k, seed + 1495))), sb = Math.sign(fan) || 1, xb = [];   // (a fork: a branch off it)
          let xx = xs[yb - y0]; for (let y = yb; y < h - 3 && y < yb + xs.length * 0.5; y++) { xx += sb * 0.45 + (PW.fbm1(y / 9, seed + 1496 + k, 2) - 0.5); if (!L.alphaAt(Math.round(xx), y)) break; xb.push(xx); } gul.push({ y0: yb, xs: xb }); } }
      const gw = (t) => 1.2 + t / 45, gd = (t) => 1 + t / 40;   // (its half-width and depth, px, by how far down it is)
      for (const g of gul) g.xs.forEach((gx, i) => { const y = g.y0 + i, hw = gw(i);
        for (let dx = -Math.ceil(hw); dx <= Math.ceil(hw); dx++) { const x = Math.round(gx + dx), e = (x + 0.5 - gx) / hw; if (Math.abs(e) > 1 || !L.alphaAt(x, y)) continue;
          L.faced([-e * 0.6, -0.3 - 0.3 * (1 - Math.abs(e))], () => L.px(x, y, PW.ramp(dark, 0.78 + 0.14 * Math.abs(e)))); } });
      const bedAt = (u2, v2) => { let b = 0; for (const g of gul) { const i = v2 - g.y0; if (i < 0 || i >= g.xs.length) continue; const hw = gw(i), e = (u2 + 0.5 - g.xs[i]) / hw; if (Math.abs(e) < 1) b = Math.min(b, -gd(i) * (1 - e * e)); } return b; };
      for (let x = cx - crater + 3; x <= cx + crater - 3; x++) for (let y = Math.round(topAt(x)) + 1; y < Math.round(topAt(x)) + 3; y++) L.px(x, y, [255, 170, 70], true);   // the lava lake in the crater, brimming
      // its true round: at each row the cone's radius (its profile, topAt inverted), each pixel as far toward the eye as the
      // round of the cone there (sqrt(r^2 - dx^2), px) - the surface its lava runs down (flow.js surfaceOf o.relief)
      const radAt = (y) => { const k = Math.max(0, Math.min(1, (h - 1 - y) / 115)); return crater + (w / 2 - crater) * (1 - Math.pow(k, 1 / 1.75)); };
      const reliefAt = (u2, v2) => { const r = radAt(v2), dx = u2 + 0.5 - cx; return Math.sqrt(Math.max(0, r * r - dx * dx)); };
      return { crater: [cx, h - 116], topAt, bedAt, reliefAt, gullies: gul };
    });
    // (no spur at the side: a frame card glued in - the maker, gallery 4 Dec)
    // the crater's supply over its rim (an effusive vent's few cubic metres a second; an eruption's many times that)
    // (over the rim at its two lowest breaches - where a crater brims over, as Kilauea's and Etna's do - not all round it)
    const lowOn = (sg) => [0.3, 0.42, 0.55].map((a2) => sg * a2).map((u) => [u, cr.topAt(Math.round(cx + u * crater))]).sort((a2, b2) => b2[1] - a2[1])[0];   // (each shoulder's lowest point: the rim's y is down the picture)
    const head = (x) => { let b = null; for (const g of cr.gullies) if (g.xs.length && (!b || Math.abs(g.xs[0] - x) < Math.abs(b.xs[0] - x))) b = g; return b ? [Math.round(b.xs[0]), b.y0 + 1] : null; };
    const brim = [lowOn(-1), lowOn(1)].map(([u, y]) => head(cx + u * crater) || [cx + u * crater, Math.round(y) + 2]);   // (one each side of the front, into the head of the gully there: two flows down the face we see - from a shoulder its fall line runs down the silhouette, an outline)
    life.flows = [{ card: cr, kind: "lava", T: 1420, src: brim, cell: [2, 2], spin: 2400, rate: (q) => (q.live === "eruption" ? 14 + 60 * Math.min(1, q.k * 6) : 14) }];
    life.plume = { card: cr, x: cx, y: h - 115, size: 3 }; life.birds = null;   // (rising out of the crater, not a ball over it: the maker's "egg", gallery 5 Dec)
  } else if (kind === "terraces") {                      // Jadestep: paddies stepping up a hill to a pagoda, a waterfall beside
    const p = 0.21, w = 380, hgt = 84 + r(21) * 14, h = Math.round(hgt + 56), paddy = [158, 212, 212], bank = PW.ramp(landCol, 0.74);
    const cr = add("terrace", w, h, p, hx - w / 2, (L) => {
      const px = Math.round(w * (0.5 - side * 0.05)), top = hillTop(2, px, w - 2, h - 1, hgt, seed + 1500); land(L, top, landCol, seed + 15);
      // (the maker, gallery 5 Dec: "look up how terraces actually look ... the waterfall meandering down amongst them and spilling
      // from one to the other ... a path that's visually interesting to follow" - Banaue, Yuanyang, Longji) The contours follow
      // the hill's own form: bowed toward us over each spur, tucked back into each gully; the stream comes down the main gully
      // spilling from paddy to paddy; a stepped path zigzags up the banks to the pagoda.
      const ph1 = r(1508) * 6, ph2 = r(1509) * 6, spur = (x) => 7 * Math.sin((x - px) / 30 + ph1) + 3 * Math.sin((x - px) / 11 + ph2);
      let gx = px + side * 58, gmin = 1e9; for (let x = Math.round(px + side * 30); Math.abs(x - px) < 90; x += side) if (spur(x) < gmin) { gmin = spur(x); gx = x; }   // the main gully
      const fx = Math.round(gx), bow = (x) => 16 * Math.pow(Math.abs(x - px) / (w / 2), 1.8) - spur(x), STEP = 7, pathX = (n) => Math.round(px - side * 34 + (n % 2 ? 1 : -1) * 6);
      // each step (the maker 4 Dec: "paddies look weird + have fake water"): seen from below, mostly its bank - a wall of earth
      // and grass in shade, the bund's lit lip along its top - and over it a thin strip of the paddy itself: real water,
      // mirroring the sky (glossy, facing up: the same water as the lake's), young rice greening some of them; every
      // contour its own wander
      const wig = (x, n) => 2.2 * (PW.fbm1(x / 37 + n * 1.7, seed + 1504, 2) - 0.5);
      for (let x = 4; x < w - 4; x++) { const t0 = Math.ceil(top(x)) + 7; for (let y = t0; y < h - 2; y++) {
        let n = Math.floor((y + bow(x)) / STEP), e = n * STEP - bow(x) + wig(x, n); if (y < e) { n--; e = n * STEP - bow(x) + wig(x, n); }
        const q = y - Math.round(e); if (y - t0 < q || q < 0) continue;
        if (q < 2) { const rice = PW.fbm1(n * 3.1 + x / 60, seed + 1505, 1) > 0.62 && hash01(x, n + seed) > 0.4;   // the paddy's water (or its rice)
          if (rice) L.faced([0, -0.8], () => L.px(x, y, PW.ramp(grass, 1.1))); else L.glossy(PW.GLOSS.water, () => L.faced([0, -0.95], () => L.px(x, y, mixc(paddy, [120, 150, 160], 0.3))));
          continue; }
        if (q === 2) { L.faced([0, -0.85], () => L.px(x, y, PW.ramp(grass, 1.12))); continue; }               // the bund's lip
        const sp = Math.abs(x - fx - ((n % 3) - 1)) <= (n % 2 ? 1 : 0);                                      // the stream spilling over this bank into the next
        if (sp) { L.glossy(PW.GLOSS.water, () => L.faced([0, 0.2], () => L.px(x, y, (y + n) % 3 ? [226, 240, 246] : [190, 220, 234]))); continue; }
        const pa = pathX(n), st = Math.abs(x - (pa + (n % 2 ? -1 : 1) * (q - 3) * 1.4)) < 1.2;                // the path's steps climbing the bank
        if (st) { L.faced([0, -0.6], () => L.px(x, y, mixc(bank, [200, 176, 140], 0.6))); continue; }
        L.faced([0, 0.1], () => L.px(x, y, hash01(x * 3 + y, seed + 1506) > 0.8 ? PW.ramp(bank, 1.12) : bank)); } }   // its bank
      const gy = Math.round(top(px)) + 3, wood = [132, 62, 52], plaster = [232, 222, 202], tile = roofs[0];   // the pagoda at the top: five tiers narrowing, each under its upswept roof
      L.rect(px - 13, gy - 2, px + 13, gy + 1, [150, 150, 150]);
      for (let k = 0; k < 5; k++) { const bw = 20 - k * 3.4, y0 = gy - 2 - k * 9, x0 = Math.round(px - bw / 2), x1 = Math.round(px + bw / 2);
        L.rect(x0, y0 - 6, x1, y0, k % 2 ? plaster : wood); L.rect(x0, y0 - 6, x0 + 1, y0, PW.ramp(k % 2 ? plaster : wood, 0.8));
        if (k % 2 === 0) for (let x = x0 + 2; x < x1 - 1; x += 3) L.rect(x, y0 - 5, x + 1, y0 - 1, PW.ramp(wood, 0.7));
        L.rect(x0 - 4, y0 - 8, x1 + 4, y0 - 6, tile); L.rect(x0 - 2, y0 - 9, x1 + 2, y0 - 8, PW.ramp(tile, 1.18)); L.rect(x0 - 4, y0 - 6, x1 + 4, y0 - 5, PW.ramp(tile, 0.7));
        L.px(x0 - 5, y0 - 9, tile); L.px(x1 + 4, y0 - 9, tile); L.px(x0 - 6, y0 - 10, PW.ramp(tile, 1.18)); L.px(x1 + 5, y0 - 10, PW.ramp(tile, 1.18));
        if (k < 4 && k % 2) L.rect(px - 1, y0 - 4, px + 1, y0 - 2, [255, 206, 120], "lamp"); }
      L.rect(px, gy - 54, px + 1, gy - 47, [206, 176, 84]); L.px(px, gy - 55, [240, 214, 120]);
      trees(L, top, R, season, seed + 1530, 3, px - 60, px - 22, 0.3, 0.42); trees(L, top, R, season, seed + 1540, 3, px + 20, px + 50, 0.28, 0.4);
      return { gullyTop: [fx, Math.ceil(top(fx)) + 8] };
    });
    // the stream into the top paddy, spilling paddy to paddy at their notches (vistasim.js, flow.js: each paddy full to its
    // bund, the rain swelling the stream, a frost freezing what stands still)
    life.flows = [{ card: cr, kind: "water", still: true, src: [cr.gullyTop], spin: 240, rate: (q) => 0.6 * (0.3 + 1.4 * q.wet) }];
    life.birds = { x: hx, y: cr.y - 6, p, n: 4, rx: 50, ry: 8 };
  } else if (kind === "pithead") {                       // Rustfield: the old pithead, long quiet - its great wheel still on the frame, ivy up the legs, moss on the
    // shed roofs, a stork on the cold chimney, the spoil heaps grown into green hills, young trees all round
    const p = 0.21, w = 320, hgt = 20 + r(21) * 6, h = Math.round(hgt + 126), rust = [176, 98, 64], iron = [112, 74, 66], slag = R.snow ? landCol : mixc(grass, [168, 120, 100], 0.3);
    const leafs = R.snow ? [[226, 232, 242]] : R.fol.map((c) => mixc(c, landCol, 0.2)), moss = R.snow ? [232, 236, 244] : mixc(R.fol[0], [150, 150, 110], 0.4);
    const cr = add("pit", w, h, p, hx - w / 2, (L) => {
      const top = hillTop(2, w * 0.5, w - 2, h - 1, hgt, seed + 1600);
      const heap = (hcx, hw, hh, sd) => massif(L, (x) => { const u = Math.abs(x - hcx) / hw;
        return u >= 1 ? h : h - 4 - hh * Math.pow(1 - u * u, 1.3) - (PW.fbm1(x / 9, sd, 2) - 0.5) * 3; }, hcx - hw, hcx + hw, h - 1, slag, sd, { ribs: 2 });
      // (the maker, gallery 5 Dec: "flat colored ... no texture") as old spoil tips are: gullies washed down their sides, grass
      // and scrub taking the lower slopes, birches - the first trees on spoil - coming up through it
      const dress = (hcx, hw, hh, sd) => { const tAt = (x) => { const u = Math.abs(x - hcx) / hw; return u >= 1 ? h : h - 4 - hh * Math.pow(1 - u * u, 1.3); };
        for (let g = 0; g < 9; g++) { const x0 = hcx + (hash01(g, sd) - 0.5) * hw * 0.6, dir = Math.sign(x0 - hcx) || 1; let x = x0;
          for (let y = Math.round(tAt(x0)) + 3; y < h - 2; y++) { x += dir * (0.5 + 0.4 * hash01(y, sd + g)); if (y <= tAt(Math.round(x)) + 1) continue; L.faced([dir * 0.6, 0], () => L.px(Math.round(x), y, PW.ramp(slag, 0.8))); } }
        for (let q = 0; q < 50; q++) { const x = Math.round(hcx + (hash01(q, sd + 5) - 0.5) * hw * 1.9), t0 = tAt(x), y = Math.round(t0 + (h - t0) * (0.35 + 0.6 * hash01(q, sd + 6))); if (y >= h - 1 || y <= t0) continue;
          PW.blob(L, x, y, 2 + Math.round(hash01(q, sd + 7) * 2), 1, mixc(grass, slag, 0.25 * hash01(q, sd + 8)), { seed: sd + q }); }
        for (let q = 0; q < 6; q++) { const x = Math.round(hcx + (hash01(q, sd + 9) - 0.5) * hw * 1.6), t0 = tAt(x), y = Math.round(t0 + (h - t0) * (0.5 + 0.4 * hash01(q, sd + 10))); if (y >= h - 1 || y <= t0 + 2) continue;
          PW.genTree(L, x, y, sd + 40 + q, R.fol || [[120, 160, 90]], 1, season, { size: 0.22 + 0.1 * hash01(q, sd + 11), kind: "bushy", bark: [226, 222, 212] }); } };
      heap(w / 2 - side * 92, 64, hgt + 38, seed + 1601); heap(w / 2 - side * 40, 44, hgt + 18, seed + 1602);   // the spoil heaps, rounded off and green
      dress(w / 2 - side * 92, 64, hgt + 38, seed + 1601); dress(w / 2 - side * 40, 44, hgt + 18, seed + 1602);
      land(L, top, R.snow ? landCol : mixc(landCol, grass, 0.45), seed + 16);
      const cx = Math.round(w * 0.5 + side * 22), gy = Math.round(top(cx)) + 2, fh = 80, ty = gy - fh, wr = 17, lg = 19, nb = 7;
      const hwAt = (y) => 4 + (lg - 4) * (gy - y) / -fh * -1;                                                 // the frame's half width at a height
      L.material("rust", () => L.faced([0, 0], () => {                                                      // the headframe: rusted iron, its girders facing us
      const beam = (x0, y0, x1, y1, c = iron) => { L.line(x0, y0, x1, y1, c); L.line(x0 + 1, y0, x1 + 1, y1, rust);
        L.line(x0 + 2, y0, x1 + 2, y1, PW.ramp(rust, 1.2)); };   // three wide: shade, iron red, its lit edge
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
      L.rect(cx - 2, wy - 2, cx + 3, wy + 3, rust); L.rect(cx - 1, wy - 1, cx + 2, wy + 2, [98, 160, 140]); }));
      const hx2 = cx + side * 64, hy = Math.round(top(hx2)) + 2;                                            // the winding house: brick, a slate roof, an arched window lit at dusk
      L.madeOf("brick", () => L.faced([0, 0], () => { L.rect(hx2 - 11, hy - 14, hx2 + 11, hy, [142, 84, 70]); L.rect(hx2 - 11, hy - 14, hx2 - 9, hy, [112, 66, 58]);
      for (let y = hy - 12; y < hy; y += 3) L.rect(hx2 - 9, y, hx2 + 11, y + 1, [128, 76, 64]); }));
      for (let q = 0; q < 6; q++) L.madeOf("slate", () => L.faced([0, -0.7], () => L.rect(hx2 - 13 + q * 2, hy - 15 - q, hx2 + 13 - q * 2, hy - 14 - q, q === 5 ? PW.ramp(moss, 1.15) : q % 2 ? moss : [96, 94, 108])));   // moss over the slates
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
  } else if (kind === "oxbow") {                        // Greenmere's second (after Cole's The Oxbow, 1836): the river's great loop
    // through the valley floor, seen from a height - fields, a spire, the far hills blue; the eye taken round the bend
    if (!(forged && forged.cards)) add("hills", 900, 60, 0.12, hx - 450, (L) => land(L, (x) => 59 - 28 * (0.5 + 0.5 * Math.sin(x / 140 + seed % 5)) * (0.7 + 0.3 * PW.fbm1(x / 60, seed + 1700, 3)), PW.ramp(R.mid, 0.95), seed + 1701));
    // the loop lies on the valley floor itself (floorMap o.loop), not on a card standing up (that read as "a green wall"
    // with the river ending in it - markup 4 Dec): in from the near edge, round the loop, away to the far hills; the
    // village at its neck, nearer the middle ("center this more")
    const lx = W / 2 + side * 30, Z0 = 1.9, rx = 130, ry = 14, X = anchor + (lx - W / 2) * Z0 / VQ, D = rowOfZ(Z0);
    floorO.loop = { X, D, rx, ry };
    const dn = D + ry, Zn = zOfRow(dn), p = NEAR / Zn, k = pxm(p), nx = W / 2 + (X - anchor - rx * 0.1) * VQ / Zn, w = 240, h = Math.round(40 * k) + 12;
    // (forged: forge/blockouts/oxbow.py - its far hills where the model put them, its village card moved to the neck, the
    // model's village drawn round screen x 240)
    if (forged && forged.cards) { pushForged(); const c = cards[cards.length - 1], dx = Math.round(nx - 240); c.sx0 = c.sx; c.sx += dx; c.p = p;   // (sx0: where the model put it, for its smoke)
      life.birds = { x: nx, y: c.y + 10, p, n: 6, rx: 80, ry: 10 };
    } else { const cr = add("village", w, h, p, nx - w / 2, (L) => {
      const gy = h - 2, chim = hamlet(L, w / 2, gy, 9, seed + 1705, roofs, 30, k / 1.6);
      building(L, Math.round(w / 2 - side * 18), gy, 6, 6, k, { wall: [214, 206, 192], roof: [96, 100, 118], kind: "spire", lit: 0.1, seed: seed + 1706 });   // the church's spire
      trees(L, () => gy - 1, R, season, seed + 1704, 7, 50, w - 50, 0.3, 0.45);
      return { smokeAt: chim };
    });
    life.birds = { x: nx, y: cr.y - 10, p, n: 6, rx: 80, ry: 10 }; }
  } else if (kind === "glade") {                        // the Deepwood (after Durand's forest interiors): a colonnade of great trunks
    // going back into the wood's blue dark, a clearing lit in the middle where the sun comes down, a pool holding it
    // (the maker's marks 4 Dec: "what?" at round bushes perched on the trunks' tops, "a wall?" behind, a floor band ending in
    // the air) The brief: trunks at three depths - slim and pale far off in the blue air, huge and dark near - under a
    // ceiling of leaves seen from below (dark, its lower edge ragged, lit where the sun comes through), open over the
    // clearing where the shaft comes down onto ferns and the pool.
    const fol = R.fol || [[60, 90, 60]], bark = [78, 64, 58], gapS = W / 2 + side * 30;
    const forest = (L, w, h, n, tw0, tw1, sx, sd) => { const gy = h - 3, gx = gapS - sx;
      const ceil = (x) => { const d = Math.abs(x - gx), open = clamp((70 - d) / 40, 0, 1); return Math.round((26 + 16 * PW.fbm1(x / 23, sd + 1, 3) + 7 * PW.fbm1(x / 6, sd + 2, 2)) * (1 - open)); };
      for (let q = 0; q < n; q++) { const x = Math.round((q + 0.2 + 0.6 * hash01(q, sd + 3)) * w / n), tw = Math.round(tw0 + hash01(q, sd + 4) * (tw1 - tw0));
        if (Math.abs(x - gx) < 34 + tw) continue;                                                            // (the clearing kept open)
        for (let y = 0; y < gy; y++) { const fl = y > gy - tw * 1.2 ? Math.round((y - (gy - tw * 1.2)) * 0.8) : 0;   // the trunk, flaring into its roots
          for (let dx = -Math.round(tw / 2) - fl; dx <= Math.round(tw / 2) + fl; dx++) facet(L, x + dx, y, PW.ramp(bark, 0.9 + 0.1 * hash01(q, sd + 5)), dx > -tw * 0.15 + (PW.fbm1(y / 13, sd + q, 1) - 0.5) * 3 ? 1 : -1, -0.1, PW.fbm2((x + dx) / 3, y / 9, sd + q, 2) > 0.62 ? 0.9 : 1); }
        for (let y = gy - Math.round(tw * 2); y < gy; y++) for (let dx = -Math.round(tw / 2); dx <= 0; dx++) if (PW.fbm2((x + dx) / 2, y / 3, sd + 6, 2) > 0.5) L.faced([-0.5, 0], () => L.px(x + dx, y, mixc(bark, fol[0], 0.6))); }   // moss on its shaded foot
      for (let x = 0; x < w; x++) { const e = ceil(x); for (let y = 0; y < e; y++) { const tr = PW.fbm2(x / 5, y / 4, sd + 7, 2), c = tr > 0.7 ? PW.ramp(fol[0], 1.15) : tr < 0.35 ? PW.ramp(fol[0], 0.5) : PW.ramp(fol[0], 0.66);   // the ceiling, seen from below
          L.material("leaf", () => L.faced([0, 0.7], () => L.px(x, y, c))); }
        if (e > 3 && hash01(x, sd + 8) < 0.25) for (let y = e; y < e + 2 + Math.round(hash01(x, sd + 9) * 4); y++) L.occluded(0.5, () => L.faced([0, 0.5], () => L.px(x, y, PW.ramp(fol[0], 0.85)))); }   // leaves hanging from its edge
      for (let q = 0; q < w / 9; q++) { const x = Math.round(hash01(q, sd + 10) * w); if (Math.abs(x - gx) < 20) continue;   // ferns at the feet
        for (let f = -3; f <= 3; f++) L.material("leaf", () => PW.limb(L, x, gy, x + f * 2.2, gy - 4 + Math.abs(f) * 0.8, 1, PW.ramp(fol[1 % fol.length], 0.85), 1)); } };   // (fronds: leaf)
    // the depth of the wood (the maker, gallery 5 Dec: "this wall in the back"; references - Durand's In the Woods, old beech
    // woods in mist): it goes on, trunk after trunk, paler and thinner, until the far ones are only shapes in the lit
    // haze - the haze itself luminous, brightest where the light comes down, filling the whole depth so nothing behind it
    // (the land's own ridges) shows through as a line
    add("depth", W + 600, 240, 0.1, -300, (L) => { const fogc = mixc(fol[0], [214, 228, 206], 0.62), gx = gapS + 300;
      for (let x = 0; x < L.W; x++) for (let y = 0; y < L.H; y++) { const d = Math.abs(x - gx) / 260, t = clamp(1 - d, 0, 1) * 0.12 + (y / L.H) * 0.05;
        L.cn = true; L.cnx = 0; L.cny = 0; L.px(x, y, PW.ramp(fogc, 0.9 + t + (PW.fbm2(x / 40, y / 30, seed + 1700, 2) - 0.5) * 0.04)); L.cn = false; }
      for (let q = 0; q < 46; q++) { const x = Math.round(hash01(q, seed + 1701) * L.W), tw = 1 + Math.round(hash01(q, seed + 1702) * 2), c = PW.ramp(fogc, 0.82 + 0.08 * hash01(q, seed + 1703));
        for (let y = 0; y < L.H - 2; y++) for (let dx = 0; dx < tw; dx++) L.madeOf("bark", () => L.faced([dx ? 0.5 : -0.5, 0], () => L.px(x + dx, y, c))); } });
    for (const [id, pp, n, a0, a1] of [["far", 0.14, 16, 3, 5], ["midwood", 0.19, 11, 6, 10]]) add(id, W + 500, 200, pp, -250, (L) => L.madeOf("bark", () => forest(L, W + 500, 200, n, a0, a1, -250, seed + 1710 + n)));
    const p = 0.26, w = W + 400, h = 220;
    const cr = add("glade", w, h, p, -200, (L) => {
      L.madeOf("bark", () => forest(L, w, h, 7, 12, 20, -200, seed + 1730));
      const px = Math.round(gapS + 200), gy = h - 3; L.glossy(PW.GLOSS.water, () => { for (let y = gy - 3; y <= gy; y++) for (let x = px - 30 + (gy - y) * 4; x <= px + 30 - (gy - y) * 4; x++) L.faced([0, -0.95], () => L.px(x, y, [70, 96, 104])); });   // the pool
    });
    life.birds = null; life.light = { card: cr, x: gapS + 200 };
  } else if (kind === "clove") {                        // the Deepwood's second (after Gifford's Kauterskill Clove, 1862): a gorge
    // between steep wooded sides closing into a V, a fall in the notch, the far end lost in a golden haze
    // (the maker's marks 4 Dec: "why wall?" at the smooth green slopes, bushes perched on trunks, a white patch "?") The walls
    // clothed in the wood's own trees standing out from them on every ledge, crown over crown down to the water, rock
    // showing in ledges between; the fall in two steps into a dark pool, its spray rising.
    const p = 0.18, w = 800, h = 200;
    // the air at the gorge's far end and above it, under the wood's own roof: golden haze, brightest through the notch
    // (behind it the wood's far layer stood in the air - its roof hanging, its trunks cut by the gorge's walls: the maker,
    // gallery 5 Dec, "floating, or topless trunks and floating tops")
    add("cloveair", W + 600, 260, 0.1, -300, (L) => { const gold = mixc(R.fol ? R.fol[0] : [90, 120, 80], [246, 222, 160], 0.6), gx = Math.round(hx + side * 30 + 300);
      for (let x = 0; x < L.W; x++) for (let y = 0; y < L.H; y++) { const d = Math.hypot((x - gx) / 220, (y - L.H * 0.7) / 160);
        L.cn = true; L.cnx = 0; L.cny = 0; L.px(x, y, PW.ramp(gold, 1.08 - 0.22 * clamp(d, 0, 1) + (PW.fbm2(x / 50, y / 30, seed + 1765, 2) - 0.5) * 0.05)); L.cn = false; } });
    const cr = add("clove", w, h, p, hx - w / 2, (L) => {
      const nx = w / 2 + side * 30, slope = (x) => { const u = (x - nx) / (w / 2); return Math.min(h - 1 - (h - 20) * Math.min(1, Math.pow(Math.abs(u) * 1.3, 0.9)) - 8 * PW.fbm1(x / 23, seed + 1760, 3),
        h - 96 + Math.pow(Math.abs(x - nx) / 12, 1.5) + 3 * PW.fbm1(x / 7, seed + 1764, 2)); };   // (and the head wall the gorge ends in, the fall pouring over it: without it the "fall" was 8 px at the V's foot - the maker, gallery 5 Dec: "a little waterfall or something?")
      massif(L, slope, 0, w - 1, h - 1, PW.ramp(rock, 0.8), seed + 1761, { ribs: 4 });
      const tr = []; for (let q = 0; q < 150; q++) { const x = Math.round(r(1770 + q) * w), d = Math.abs(x - nx); if (d < 34) continue;
        const t0 = slope(x), y = Math.round(t0 + 2 + Math.pow(r(1930 + q), 1.4) * (h - t0) * 0.85); if (y >= h - 2) continue; tr.push([x, y, q]); }
      tr.sort((a2, b2) => a2[1] - b2[1]);                                                                  // (higher on the wall: farther, drawn first)
      for (const [x, y, q] of tr) PW.genTree(L, x, y, seed + 1780 + q, R.fol || [[70, 100, 70]], 1, season, { size: 0.45 + 0.5 * (y / h) + r(2090 + q) * 0.15, kind: r(2100 + q) < 0.4 ? "pine" : "bushy" });
      const fy = Math.round(slope(nx)) + 4, mid2 = Math.round((fy + h) / 2) - 6;
      for (let y = fy; y < h - 8; y++) { const step2 = y > mid2, fw = (step2 ? 5 : 3) + Math.round((y - (step2 ? mid2 : fy)) / 14), ox = step2 ? side * 4 : 0;   // the fall, in two steps
        if (y >= mid2 - 1 && y <= mid2 + 2) { L.rect(nx - 9 + ox, y, nx + 10 + ox, y + 1, PW.ramp(rock, 0.65)); continue; }   // the ledge between
        L.rect(nx - fw - 1 + ox, y, nx + fw + 2 + ox, y + 1, PW.ramp(rock, 0.6)); for (let x = nx - fw + ox; x <= nx + fw + ox; x++) L.px(x, y, (x + y >> 1) % 3 ? [236, 244, 248] : [206, 222, 232]); }
      L.glossy(PW.GLOSS.water, () => { for (let y = h - 8; y < h; y++) for (let x = nx - 24 + (h - y) * 2; x <= nx + 24 - (h - y) * 2; x++) L.faced([0, -0.95], () => L.px(x, y, [52, 70, 80])); });   // the pool, dark
      for (let x = nx - 14; x < nx + 14; x++) for (let y = h - 12; y < h - 5; y++) if (PW.fbm2(x / 5, y / 3, seed + 1763, 2) > 0.5 + Math.abs(x - nx) / 40) L.px(x, y, [236, 242, 246]);   // its spray
      return { fall: [nx - 6, fy, h - 8, 12] };
    });
    life.fall = { card: cr }; life.birds = { x: hx, y: cr.y + 30, p, n: 3, rx: 60, ry: 10 };
  } else if (kind === "grotto") {                       // Mycelium's second: the fallen colossus (the grotto scrapped, gallery 4 Dec)
    // A tree of the old forest lying where it fell across the valley, a nurse log (the maker, gallery 4 Dec: the grotto "just isn't
    // working ... caves go down into the earth ... scrap this one and come up with something else"): its torn-up root plate
    // standing on end, a wall of roots and earth; its trunk, 20 m through, banded by the light as any trunk is, bark split
    // along it; shelf fungi in tiers along its flank, saplings on its back, its broken end hollow, and foxfire - the glow of
    // fungus in rotting wood - in the hollow and along its underside after dark. Folk have cut a door and windows into it.
    const p = 0.33, k = pxm(p), w = 600, D = Math.round(18 * k), h = D + Math.round(34 * k) + 20, cols = R.fol && R.fol.length ? R.fol : [[226, 120, 96]], bark = [104, 86, 78];
    const cr = add("grotto", w, h, p, hx - w / 2, (L) => {
      const mound = hillTop(2, w / 2, w - 2, h - 1, 6, seed + 1860); land(L, mound, landCol, seed + 14);
      // lying away from us into the valley: its broken end near, facing us, the trunk narrowing and rising to its root plate far off
      const dir = side < 0 ? 1 : -1, xe = Math.round(w / 2 - dir * 95), xr = Math.round(w / 2 + dir * 125), ye = Math.round(mound(xe)) + 2 - D * 0.45, Df = Math.round(D * 0.6), yr = Math.round(mound(xr)) - Df * 0.5 - D * 0.5;
      const ga = Math.round(yr + Df * 0.5), gb = ga, rootEnd = true;
      const Dat = (t) => Df + (D - Df) * t, yAt = (t) => yr + (ye - yr) * t;                            // (t 0 at the root plate .. 1 at the broken end)
      for (let i = 0; i < 10; i++) { const t0 = i / 10, t1 = (i + 1) / 10; PW.limb(L, xr + (xe - xr) * t0, yAt(t0), xr + (xe - xr) * t1, yAt(t1), Dat((t0 + t1) / 2), bark, 1); }   // the trunk, lit as a trunk is
      for (let i = 0; i < 70; i++) { const t = r(2200 + i), x = Math.round(xr + (xe - xr) * t), yc = yAt(t), off = (r(2240 + i) - 0.5) * Dat(t) * 0.8, len = 6 + Math.round(r(2280 + i) * 18);
        for (let j = 0; j < len * (0.4 + t); j++) L.px(x + (xe > xr ? j : -j), Math.round(yc + off), PW.ramp(bark, off < 0 ? 0.86 : 0.62)); }   // its bark split along it
      for (let x = Math.min(xr, xe); x <= Math.max(xr, xe); x++) { const t = (x - xr) / (xe - xr), yt = Math.round(yAt(t) - Dat(t) / 2);   // moss along its back
        for (let y = yt; y < yt + 2 + (hash01(x, seed) < 0.3 ? 1 : 0); y++) L.faced([0, -0.8], () => L.px(x, y, PW.ramp(R.grass || [110, 140, 90], y === yt ? 1.1 : 0.95))); }
      // the root plate standing on end where it tore out of the ground: a disc of earth and stones twice the trunk's breadth,
      // roots standing out of its rim and hanging from it, a crater at its foot
      const pr = Df * 1.15;
      for (let y = Math.round(yr - pr); y <= Math.round(yr + pr); y++) for (let x = Math.round(xr - pr * 0.45); x <= Math.round(xr + pr * 0.45); x++) {
        const u = (x - xr) / (pr * 0.45), v = (y - yr) / pr, d = Math.sqrt(u * u + v * v) - (PW.fbm1(Math.atan2(v, u) * 4, seed + 1890, 2) - 0.5) * 0.35; if (d > 1) continue;
        const stone = PW.fbm2(x / 3, y / 3, seed + 1891, 2) > 0.68;
        L.faced([dir * -0.6, v * 0.5], () => L.px(x, y, stone ? [132, 126, 120] : PW.ramp([96, 72, 56], 0.8 + 0.3 * (1 - d) + (v < 0 ? 0.1 : 0)))); }
      for (let i = 0; i < 34; i++) { const a = (i / 34) * Math.PI * 2 + (r(1900 + i) - 0.5) * 0.3, len = pr * (0.12 + r(1930 + i) * 0.3), ex = xr + Math.cos(a) * pr * 0.42, ey = yr + Math.sin(a) * pr * 0.95;
        const hang = Math.sin(a) > -0.1; let px = ex, py = ey;                                             // (roots curling out of its rim; the lower ones hanging, earth still on them)
        for (let t = 1; t <= 4; t++) { const u = t / 4, x2 = ex + Math.cos(a) * len * 0.6 * u + Math.sin(u * 3 + i) * 1.5, y2 = ey + (hang ? len * u * 1.4 : Math.sin(a) * len * u - len * 0.3 * u * u);
          PW.limb(L, px, py, x2, y2, Math.max(1.2, Df * 0.05 * (1 - u * 0.6)), PW.ramp(bark, 0.78), dir); px = x2; py = y2; } }
      // the broken end: the hollow, rings of pale wood round a dark heart
      const er = D / 2;
      for (let y = Math.round(ye - er); y <= Math.round(ye + er); y++) for (let x = Math.round(xe - er * 0.7); x <= Math.round(xe + er * 0.7); x++) {
        const u = (x - xe) / (er * 0.7), v = (y - ye) / er, d = Math.sqrt(u * u + v * v) + (PW.fbm1(Math.atan2(v, u) * 3, seed + 2300, 2) - 0.5) * 0.12; if (d > 1) continue;
        L.faced([xe > xr ? 0.9 : -0.9, 0], () => L.px(x, y, d > 0.82 ? PW.ramp(bark, 0.8) : d > 0.62 ? ((Math.round(d * 30) % 2) ? [196, 168, 132] : [170, 140, 108]) : [24, 20, 26])); }
      for (let i = 0; i < 18; i++) { const a = r(2320 + i) * Math.PI * 2, d = Math.sqrt(r(2340 + i)) * 0.58; L.px(Math.round(xe + Math.cos(a) * d * er * 0.7), Math.round(ye + Math.sin(a) * d * er), [150, 255, 200], 0.6); }   // foxfire in the hollow
      // shelf fungi along its flank, in tiers
      for (let c = 0; c < 9; c++) { const t = 0.12 + 0.76 * r(2400 + c), x = Math.round(xr + (xe - xr) * t), yc = yAt(t), fc = cols[c % cols.length];
        for (let tier = 0; tier < 2 + Math.floor(r(2420 + c) * 3); tier++) { const sw2 = Math.round((3 + r(2440 + c + tier) * 4) * k * 0.5), yy = Math.round(yc - Dat(t) * 0.3 + tier * Math.max(3, k * 1.8) + (r(2460 + c) - 0.5) * Dat(t) * 0.3), xx = x + Math.round((r(2480 + c * 3 + tier) - 0.5) * 10);
          for (let dx = -sw2; dx <= sw2; dx++) { const u = dx / sw2, th2 = Math.max(1, Math.round(2 * Math.sqrt(1 - u * u)));
            L.facet3Px(xx + dx, yy - 1, PW.ramp(fc, 1.12), u, 1.1, 1, 0.8, 0.2, -0.3, -0.8); for (let y2 = yy; y2 < yy + th2; y2++) L.faced([0, 0.7], () => L.px(xx + dx, y2, PW.ramp(fc, 0.6), 0.25)); } } }
      for (let i = 0; i < 60; i++) { const t = r(2500 + i), x = Math.round(xr + (xe - xr) * t), y = Math.round(yAt(t) + Dat(t) * (0.25 + r(2520 + i) * 0.22)); L.px(x, y, [150, 255, 200], 0.45); }   // foxfire along its underside
      // the folk's door and windows cut into it, a stair of planks up to its back
      const dxp = Math.round(xr + (xe - xr) * 0.62), dyc = yAt(0.62), dw = Math.max(2, Math.round(1.6 * k)), dh = Math.round(2.4 * k), dy0 = Math.round(dyc + Dat(0.62) * 0.5 - dh) - 1;
      L.faced([0, 0], () => { L.rect(dxp, dy0, dxp + dw, dy0 + dh, [70, 48, 36]); L.rect(dxp, dy0, dxp + dw, dy0 + 1, [40, 30, 26]); });
      for (const f of [0.5, 0.7, 0.76]) { const wx = Math.round(xr + (xe - xr) * f), wy = Math.round(yAt(f) - Dat(f) * 0.05); glassWindow(L, wx, wy, Math.max(2, Math.round(k)), Math.max(3, Math.round(1.4 * k)), seed + wx, true); }
      for (let i = 0; i < 4; i++) { const t = 0.2 + i * 0.17, x = Math.round(xr + (xe - xr) * t), y = Math.round(yAt(t) - Dat(t) / 2) + 1;   // saplings on its back
        PW.genTree(L, x, y, seed + 2600 + i, R.fol || [[110, 140, 90]], 1, season, { size: 0.3 + r(2610 + i) * 0.2, kind: "bushy" }); }
      return { topY: Math.round(Math.min(yr, ye) - D) };
    });
    life.birds = { x: hx, y: cr.y + 10, p, n: 3, rx: 60, ry: 8 };
  } else if (kind === "glacier") {                      // Frostspire's second: a glacier coming down its valley to the lake
    // (the maker's markup 4 Dec on the old one, a pale block with a needle: "bad texture, what even is this?") A valley glacier
    // as it is (Alaska's and Patagonia's tidewater glaciers, Church's The Icebergs): its tongue pouring down between two dark
    // mountains, widening toward us; arcs of crevasses across it bowed down-glacier, a dark moraine down its middle and
    // grey ones along its sides; its snout a cliff of ice in seracs where it meets the water, blue in its cracks; floes,
    // flat-topped, standing off it.
    add("range", 900, 70, 0.11, hx - 450, (L) => massif(L, (x) => 69 - 50 * (0.5 + 0.5 * Math.sin(x / 160 + seed % 4)) * (0.7 + 0.3 * PW.fbm1(x / 40, seed + 1860, 3)), 0, 899, 69, [196, 206, 222], seed + 1861, { ribs: 3, cap: [244, 248, 252], capD: 10 }));
    const ice = [224, 236, 246], blue = [120, 170, 214], deepB = [70, 118, 170], till = [118, 108, 100], p = 0.17, k = pxm(p), w = 960, h = 210;   // (wide enough for both flanks whole: check 14)
    const cr = add("glacier", w, h, p, hx - w / 2, (L) => {
      const cx = w / 2, mR = PW.ramp(rock, 0.62), snout = h - 1 - Math.round(16 * k), head = h - 92;
      // the mountains either side first; the ice fills the valley between them (where their outlines leave the V open) and,
      // low down where it spreads out of the valley toward us, lies over their feet
      // (and behind the ice's far end the wall at the valley's head, a cirque, so the ice ends against rock, not in the sky)
      massif(L, peakTop(cx + side * 20, h - 40, 260, 128, seed + 1874, 1.1, 0.2), cx - 110, cx + 150, h - 40, PW.ramp(rock, 0.7), seed + 1875, { ribs: 3, cap: [240, 244, 250], capD: 22, capLine: h - 60 });
      const sides = [-1, 1].map((sd) => { const mx = cx + sd * 250, top = peakTop(mx, snout - 2, 260, 118, seed + 1862 + sd, 0.9, 0.25);
        massif(L, top, mx - 150, mx + 150, snout - 2, mR, seed + 1864 + sd, { ribs: 3.6, cap: [238, 242, 250], capD: 16, capLine: h - 70 }); return top; });
      const behind = (x, y) => sides.some((t) => y >= t(x));
      // (the maker, gallery 4 Dec: "does not look like a glacier ... look up reference images"; after Perito Moreno and Grey
      // Glacier from their lakes) Its surface a field of seracs - pinnacles of broken ice, large near the front and smaller up
      // the valley, each lit on its sunward face, blue-grey on the other, deep blue in the gaps between - with dark moraine
      // streaks running down its length and converging up the valley; its front a long wall of ice standing in the lake,
      // its top the front row's pinnacles, its face fractured in blue columns, darker toward the waterline.
      const hwAt = (y) => 30 + 200 * Math.pow(clamp((y - head) / (snout - head), 0, 1), 1.6);   // (foreshortened: from the shore its surface rises slowly, widening fast only near us)
      const cxAt = (y) => cx + side * 110 * Math.pow(1 - clamp((y - head) / (snout - head), 0, 1), 2);   // (its valley bending away out of sight)
      const lit = [240, 246, 252], shd = [176, 198, 222], gap = [104, 148, 196], rowOf = new Float32Array(h);
      { let acc = 0; for (let y = head; y < snout; y++) { const t = (y - head) / (snout - head); acc += 1 / (1.6 + 7 * Math.pow(t, 1.4)); rowOf[y] = acc; } }
      for (let y = head; y < snout; y++) { const hw = hwAt(y), t = (y - head) / (snout - head), sz = 1.6 + 7 * Math.pow(t, 1.4), ccx = cxAt(y);
        for (let x = Math.round(ccx - hw - 6); x <= Math.round(ccx + hw + 6); x++) { if (behind(x, y)) continue;
          // (the crevasse rows bow and wander across the ice, each pinnacle its own width: in even rows of even wedges it read
          // as a grid - the critic's "wedges", 10)
          const rw = rowOf[y] + 0.9 * (PW.fbm1(x / (14 + 30 * t), seed + 1913, 2) - 0.5) + 0.35 * Math.pow((x - ccx) / Math.max(1, hw), 2), row = Math.floor(rw), fr = rw - row;
          const u = (x - ccx) / (hw + 6 * (PW.fbm1(y / 9 + (x > ccx ? 5 : 0), seed + 1902, 2) - 0.5)); if (Math.abs(u) > 1) continue; const cw0 = sz * 1.7, xo0 = x + hash01(row, seed + 1890) * cw0, cw = cw0 * (0.6 + 0.9 * hash01(Math.floor(xo0 / (cw0 * 2.3)) * 7 + row, seed + 1914)), xo = x + hash01(row, seed + 1890) * cw, xi = Math.floor(xo / cw), fx = xo / cw - xi;
          const tall = 0.55 + 0.45 * hash01(xi * 7 + row, seed + 1891), tri = 1 - Math.abs(2 * fx - 1);
          let c, nx = 0, ny = -0.6;
          const broken = t > 0.35 + 0.25 * PW.fbm2(x / 50, y / 12, seed + 1903, 2);                // (up the valley, snowfield; broken into seracs only lower down, where it flows fastest)
          if (!broken) { c = PW.ramp(lit, 0.97 + 0.05 * PW.fbm2(x / 20, y / 5, seed + 1904, 2)); if (hash01(x >> 2, y + seed) < 0.03) c = shd; }
          else if (fr < 1 - tri * tall) { c = fr > 0.7 ? gap : mixc(gap, shd, 0.5); ny = 0.2; }          // the gap behind the pinnacle: shadow, blue
          else if (fx > 0.5) { c = lit; nx = 0.6; } else { c = shd; nx = -0.6; }                     // its faces
          const mor = [-0.46, 0.12].some((o2) => Math.abs(u - o2 - 0.06 * Math.sin(t * 5 + o2 * 9)) < (0.5 + 1.2 * t) / hw);
          if (mor && hash01(x * 3 + y, seed + 1892) < 0.55) c = mixc(till, c, 0.35);                  // moraine down its length
          if (Math.abs(u) > 0.93) c = mixc(till, c, 0.5);                                            // and along its sides
          L.cn = true; L.cnx = nx; L.cny = ny; L.px(x, y, c); L.cn = false; } }
      // the front: the wall of ice in the lake
      const sw2 = hwAt(snout - 1), fh = h - snout;
      // (until 6 Dec in columns - each face, each crack the wall's whole height, its top in repeating triangles: "a picket
      // fence", the critic 10. Perito Moreno's and the Columbia's fronts: blocks in both directions, fractures that start,
      // wander and stop, seracs of very different heights, the lower wall darker and bluer)
      const band = (x, y) => Math.floor((y - snout + 9 * PW.fbm1(x / 23, seed + 1905, 2)) / (5 + 4 * hash01(Math.floor(x / 11), seed + 1906)));   // (the wall's layers, wandering)
      for (let x = Math.round(cx - sw2); x <= Math.round(cx + sw2); x++) { if (behind(x, snout - 1) && behind(x, snout - 6)) continue;
        // the front's top: seracs of many sizes, each a pinnacle of its own (a block's own peak, off its middle), now and then a great one
        const big = PW.fbm1(x / 41, seed + 1900, 2), sw3 = 3 + Math.floor(6 * hash01(Math.floor(x / 9), seed + 1909)), si = Math.floor((x + 4 * hash01(Math.floor(x / 23), seed + 1910)) / sw3), sf = ((x + 4 * hash01(Math.floor(x / 23), seed + 1910)) / sw3) % 1, pk = 2 + 9 * Math.pow(hash01(si, seed + 1911), 1.5), off = 0.3 + 0.4 * hash01(si, seed + 1912);
        const tip = Math.round(1 + 3 * PW.fbm1(x / 6.5, seed + 1896, 2) + pk * Math.max(0, 1 - Math.abs(sf - off) / (sf < off ? off : 1 - off)) + (big > 0.62 ? (big - 0.62) * 40 : 0));
        for (let y = snout - tip; y < h; y++) { const k2 = (y - snout) / fh, bd = band(x, y);
          // the block this pixel is in: its own width in its own layer, so faces and edges change down the wall
          const xo = x + 7 * hash01(bd, seed + 1907), wB = 4 + 7 * hash01(Math.floor(xo / 9) * 13 + bd, seed + 1898), ci = Math.floor(xo / wB), fxB = xo / wB - ci;
          const face = hash01(ci * 31 + bd * 7, seed + 1894) > 0.45 ? 1 : -1;
          // a fracture: at a block's edge now and then, running some rows of its own down, wandering a pixel
          const fr = fxB < 1 / wB + 0.01 && hash01(ci * 17 + bd, seed + 1895) < 0.45, fr2 = hash01(Math.floor((x + Math.round(2 * PW.fbm1(y / 5, seed + 1908, 1))) / 1) * 7 + (y >> 2), seed + 1901) < 0.015 && k2 > 0.1;
          if ((fr || fr2) && y > snout + 1) { facet(L, x, y, gap, -1, 0, 0.85); continue; }
          const col = k2 < 0.15 ? lit : k2 < 0.6 ? mixc(lit, [150, 190, 228], (k2 - 0.15) / 0.45) : mixc([150, 190, 228], [92, 136, 186], (k2 - 0.6) / 0.4);
          facet(L, x, y, col, face * 0.4, y - (snout - tip) < 1.5 ? -0.85 : -0.05, hash01(ci * 13 + bd * 5 + (y >> 2), seed + 1897) < 0.2 ? 0.92 : 1); } }   // (faces turned a little each way: an ice front is near flat to us)
    });
    const fl = [[-150, 0.22, 34, 9], [40, 0.25, 22, 6], [170, 0.24, 46, 11]];   // floes off the snout: tabular, a lit top, blue faces, a darker waterline
    fl.forEach(([dx, pp, fw, fh], q) => add("floe" + q, fw + 8, fh + 4, pp, hx + dx * side - fw / 2, (L) => {
      for (let x = 4; x < fw + 4; x++) { const tt = fh - Math.round(2 * PW.fbm1(x / 6, seed + 1880 + q, 2)) - (x < 6 || x > fw + 1 ? 2 : 0);
        for (let y = fh + 3 - tt; y < fh + 4; y++) facet(L, x, y, y - (fh + 3 - tt) < 1.5 ? ice : y > fh + 1 ? deepB : blue, x < fw * 0.45 ? -1 : 1, y - (fh + 3 - tt) < 1.5 ? -0.85 : -0.1); } }));
    life.birds = { x: hx, y: cr.y + 20, p, n: 3, rx: 50, ry: 8 };
  } else if (kind === "glasscity") {                    // Saltglass's second: a city grown of crystal out of the salt flood
    // (the maker, 4 Dec, on the skyline of glass office blocks: "does not look fantasy, also does not make me want to visit")
    // The brief: grown, not built - each tower one prism of pale crystal, faceted, pointed, leaning a little as crystals
    // in a druse do, in families round a tallest; lit from within (amber, rose, teal cores that glow at dusk), ringed with
    // balconies where gardens hang, glass bridges between; the flood holding it all.
    const p = 0.17, k = pxm(p), w = W + 240, h = Math.round(200 * k) + 10, tints = [[178, 216, 228], [226, 200, 216], [200, 190, 230], [190, 226, 214], [232, 224, 200]];
    const cores = [[255, 196, 120], [255, 160, 170], [140, 236, 220], [200, 170, 255]];
    const prism = (L, cx, gy, wM, hM, lean, q) => { const wpx = Math.max(4, Math.round(wM * k)), hpx = Math.round(hM * k), tip = Math.round(wpx * 1.3), col = tints[q % tints.length], core = cores[(q >> 1) % cores.length];
      const tops = [];
      for (let r = 0; r < hpx; r++) { const y = gy - r, ox = lean * r, hw = r >= hpx - tip ? (wpx / 2) * (hpx - r) / tip : wpx / 2, x0 = Math.round(cx + ox - hw), x1 = Math.round(cx + ox + hw);
        for (let x = x0; x <= x1; x++) { const u = (x - (cx + ox)) / Math.max(1, wpx / 2), f = u < -0.45 ? -1 : u > 0.45 ? 1 : 0;   // three faces of the hexagon: away, toward us, toward the light
          const inCore = Math.abs(u) < 0.22 && r > 3 && r < hpx - tip, c = inCore ? mixc(col, core, 0.45) : col;
          L.glossy(PW.GLOSS.glass, () => L.facet3Px(x, y, c, f * 0.7, 1.22, 1.0, 0.72, 0.3, -0.3, r >= hpx - tip ? -0.6 : -0.1));
          if (inCore && hash01(x * 7 + r, seed + q) < 0.3) L.px(x, y, core, 0.35); }   // its heart lit, glowing faintly after dusk
        if (r > 8 && r < hpx - tip - 4 && r % Math.round(14 * k + 6) === 0) { tops.push([Math.round(cx + ox), y]);   // a balcony ring, its garden
          L.faced([0, -0.85], () => L.rect(x0 - 2, y, x1 + 3, y + 1, PW.ramp(col, 1.18)));
          for (let x = x0 - 2; x < x1 + 3; x++) if (hash01(x, seed + q + r) > 0.45) L.faced([0, -0.6], () => L.px(x, y - 1, R.fol ? R.fol[0] : [120, 170, 110])); } }
      const tx = Math.round(cx + lean * (hpx - 1)); if (L.glint) L.glint(tx, gy - hpx + 2, [250, 252, 255]);
      return tops; };
    const cr = add("crystals", w, h, p, -120, (L) => {
      const fam = [[-0.3, 0.7, 5], [side * 0.06, 1, 7], [0.32, 0.6, 4]];   // three families: the tallest a little off the middle
      let q = 0; const ledges = [];
      for (const [u0, tall, n] of fam) { const fx = Math.round(w / 2 + u0 * W); const order = [];
        for (let j = 0; j < n; j++) { const v = n === 1 ? 0 : j / (n - 1) * 2 - 1; order.push([v, (1 - 0.6 * Math.abs(v)) * (0.8 + 0.25 * r(2100 + q + j))]); }
        order.sort((a2, b2) => a2[1] - b2[1]);                   // (lesser ones first, the tallest drawn last, in front)
        for (const [v, f] of order) { const hM = 180 * tall * f, wM = 18 + 12 * f;
          ledges.push(...prism(L, fx + Math.round(v * 34), h - 1, wM, hM, v * 0.08, q++)); } }
      for (let j = 0; j < 4; j++) { const [ax, ay] = ledges[Math.floor(r(2150 + j) * ledges.length)] || [0, 0], [bx, by] = ledges[Math.floor(r(2160 + j) * ledges.length)] || [0, 0];   // glass bridges
        if (!ax || Math.abs(ax - bx) < 20 || Math.abs(ax - bx) > 140 || Math.abs(ay - by) > 30) continue;
        for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) { const t = (x - ax) / (bx - ax), y = Math.round(ay + (by - ay) * t - 3 * Math.sin(Math.PI * t)); L.glossy(PW.GLOSS.glass, () => L.faced([0, -0.6], () => L.px(x, y, [214, 238, 246]))); } }
      for (let x = 0; x < w; x++) if (PW.fbm1(x / 30, seed + 2170, 2) > 0.45) L.faced([0, -0.8], () => L.px(x, h - 1, [236, 232, 222]));   // salt crust along the waterline
    });
    // the city at their feet (the maker, gallery 5 Dec: "really cool, but it's not clear that it's a city ... more city-ish"): what
    // tells a city is its streets - many small houses at a person's scale round the great towers, a quay with its steps and
    // boats, lamps, people. Salt-stone houses, two to four storeys, glass domes and roof gardens, along the flood.
    { const pq = 0.2, kq = pxm(pq), wq = W + 300, hq = Math.round(26 * kq) + 10, salt = [[240, 234, 226], [236, 222, 222], [226, 228, 236], [238, 230, 214]];
      add("quay", wq, hq, pq, -150, (L) => { const gy = hq - 4, chim = [], walk = [];
        L.faced([0, 0], () => L.rect(0, gy, wq, hq, [208, 200, 196])); L.faced([0, -0.85], () => L.rect(0, gy, wq, gy + 1, [236, 232, 226]));   // the quay wall
        for (let x = 0; x < wq;) { const id = 7000 + x, wM = 6 + r(id) * 7, n = 2 + Math.floor(r(id + 1) * 3), kind2 = ["flat", "dome", "swept", "flat", "glass"][Math.floor(r(id + 2) * 5)];
          if (r(id + 3) < 0.12) { x += Math.round(5 * kq); continue; }                                   // a street running up between them
          const t2 = building(L, x, gy, wM, n, kq, { wall: salt[Math.floor(r(id + 4) * 4)], roof: kind2 === "dome" || kind2 === "glass" ? tints[Math.floor(r(id + 5) * tints.length)] : [196, 186, 196], kind: kind2, lit: 0.6, seed: seed + id, side: -side, deep: 3, shops: r(id + 6) < 0.5 });
          if (kind2 === "flat") for (let gx2 = x + 1; gx2 < x + Math.round(wM * kq) - 1; gx2++) if (hash01(gx2, id) < 0.6) L.faced([0, -0.6], () => L.px(gx2, t2 - 1, R.fol ? R.fol[0] : [120, 170, 110]));   // a roof garden
          x += Math.round(wM * kq) + (r(id + 7) < 0.3 ? 2 : 0); }
        for (let q2 = 0; q2 < 6; q2++) { const sx = Math.round((q2 + 0.5) * wq / 6); for (let st = 0; st < 3; st++) L.faced([0, -0.85], () => L.rect(sx - 2 + st, gy + 1 + st, sx + 3 + st, gy + 2 + st, [228, 222, 216])); }   // steps down to the flood
        for (let x = 4; x < wq; x += Math.round(9 * kq)) { L.rect(x, gy - Math.round(3 * kq), x + 1, gy, [70, 66, 72]); L.px(x, gy - Math.round(3 * kq) - 1, [255, 214, 140], "lamp"); }   // its lamps
        return { paths: [{ pts: [[20, gy - 1], [wq - 20, gy - 1]], n: 8, k: kq }] }; }); }
    life.boats.push({ x0: W / 2 + side * 60, p: 0.28, ph: r(2190) * 6, sail: [236, 214, 226] }, { x0: W / 2 - side * 120, p: 0.24, ph: r(2191) * 6, sail: [214, 226, 236] });
    life.birds = { x: hx, y: cr.y + 20, p, n: 4, rx: 70, ry: 10 };
  } else if (kind === "karstcity") {                    // Jadestep's second: a city built on and between towers of karst - houses
    // on their tops and ledges, bridges strung between them, pagodas on the highest - the river below (Guilin's karst,
    // the hanging monasteries)
    const p = 0.24, k = pxm(p), lime = PW.ramp(mixc(rock, [200, 204, 196], 0.4), 0.95), fol = R.fol || null, tops = [];
    for (let q = 0; q < 3; q++) add("tower" + q, 170, 160 - q * 25, 0.12 + q * 0.03, hx + side * (180 - q * 110) - 85, (L) => karst(L, 85, 159 - q * 25, 90, 140 - q * 26, lime, fol, season, seed + 2300 + q));
    const w = 520, h = 210;
    const cr = add("karstcity", w, h, p, hx - w / 2, (L) => {
      for (let q = 0; q < 4; q++) { const cx = Math.round(70 + q * 125 + (r(2310 + q) - 0.5) * 30), th = 120 + Math.round(r(2320 + q) * 70), tw = 70 + Math.round(r(2330 + q) * 30);
        const top = karst(L, cx, h - 1, tw, th, lime, fol, season, seed + 2340 + q), ty = Math.round(top(cx)) + 2; tops.push([cx, ty]);
        // (the maker, gallery 5 Dec: "buildings literally floating off the sides ... look up buildings built on karst" - Yangshuo,
        // Xingping, Hengshan's Hanging Temple) Each house on its own footing: a stone platform walled down to the rock where
        // the drop under it is short, timber stilts and braces where it is deep; set back from the edge, not past it
        for (let b = 0; b < 4; b++) { const wM = 8 + r(2350 + q * 4 + b) * 4, bwp = Math.round(wM * k), bx = Math.round(cx - tw * 0.32 + b * tw * 0.17);
          let hi = 1e9; for (let x = bx; x < bx + bwp; x++) hi = Math.min(hi, top(x)); const by = Math.round(hi) + 2;
          for (let x = bx - 1; x <= bx + bwp; x++) { const drop = Math.round(top(x)) + 3 - by; if (drop <= 0) continue;
            if (drop < 7) L.faced([0, 0], () => { for (let y = by; y < by + drop; y++) L.px(x, y, (x + y) % 4 ? PW.ramp(lime, 0.86) : PW.ramp(lime, 0.74)); });   // a retaining wall
            else if ((x - bx) % 3 === 0 || x === bx + bwp) L.faced([0, 0], () => { for (let y = by; y < by + drop; y++) L.px(x, y, [96, 70, 52]); if (drop > 9) for (let t = 0; t < 4; t++) L.px(x + (x < bx + bwp / 2 ? t : -t), by + t, [96, 70, 52]); }); }   // stilts, braced
          building(L, bx, by, wM, 2 + Math.floor(r(2370 + q * 4 + b) * 2), k, { style: "jade", lit: 0.5, seed: seed + q * 9 + b, side: -side, deep: 5 }); }
        if (q % 2 === 0) { let tyy = ty; for (let t = 0; t < 4; t++) tyy = building(L, cx - Math.round((5 - t) * k), tyy, 10 - t * 2, 1, k, { wall: [196, 70, 54], roof: roofs[0], kind: "pagoda", lit: 0.6, seed: seed + t }); } }
      const paths = [];
      for (let q = 0; q + 1 < tops.length; q++) { const [ax, ay] = tops[q], [bx, by] = tops[q + 1], sag = 10, pts = [];   // the bridges, sagging between the towers
        for (let x = ax; x <= bx; x++) { const u = (x - ax) / (bx - ax), y = Math.round(ay + 6 + (by - ay) * u + sag * 4 * u * (1 - u)); L.px(x, y, [90, 66, 50]); if (x % 3 === 0) L.px(x, y - 1, [120, 92, 70]); if (x % 6 === 0) pts.push([x, y]); }
        paths.push({ pts, n: 2, k }); }
      return { paths };
    });
    life.boats.push({ x0: W / 2 - side * 80, p: 0.3, ph: r(2390) * 6, sail: [190, 150, 110] }); life.birds = { x: hx, y: cr.y + 20, p, n: 4, rx: 60, ry: 10 };
  } else if (kind === "hillcity") {                     // Emberwood's second: a walled town climbing its hill in the valley, looked
    // down on from the rise they sit on (Turner's Rome, Corot's Volterra): roofs in rings up to the cathedral, the wall
    // round its foot, the valley's autumn round it
    add("hills", 900, 70, 0.11, hx - 450, (L) => land(L, (x) => 69 - 36 * (0.5 + 0.5 * Math.sin(x / 120 + seed % 7)) * (0.7 + 0.3 * PW.fbm1(x / 50, seed + 2400, 3)), mixc(R.mid, [120, 130, 160], 0.4), seed + 2401));
    // (the maker's markup 4 Dec: "city looks dead and flat, I would not want to visit it"; the houses stood in one ring along
    // the skyline, the hill's face bare - "why no buildings here?" - and the old wall was a pale strip along its crest -
    // "what is this strip?") Now as a hill town is seen from a rise: houses over the whole face in rows, each row's roofs
    // over the walls of the one above (the upper rows farther), San Gimignano's towers standing out of them, the
    // cathedral's dome at the top, the wall with its towers and gate round the foot, olives, cypresses and vines below;
    // smoke from the chimneys, windows lit after dusk.
    const p = 0.25, k = pxm(p), w = 520, h = 240, stone = [206, 186, 152];
    const cr = add("hilltown", w, h, p, hx - w / 2, (L) => {
      const cx = w / 2, top = hillTop(8, cx, w - 8, h - 1, 128, seed + 2402); land(L, top, landCol, seed + 2403);
      const peakY = Math.round(top(cx)), wallY = Math.round(peakY + (h - peakY) * 0.74), smoke = [];
      const spanAt = (y) => { let a = -1, b = -1; for (let x = 0; x < w; x++) if (top(x) < y - 5) { if (a < 0) a = x; b = x; } return [a, b]; };
      // below the wall: olive groves, vine rows, cypresses along the road up (drawn first: the town stands over them)
      for (let q = 0; q < 70; q++) { const x = Math.round(20 + r(2420 + q) * (w - 40)), y = Math.round(Math.max(top(x) + 2, wallY + 4 + r(2490 + q) * (h - wallY - 6)));
        if (y >= h - 1 || y < top(x) + 2) continue;
        if (q % 5 === 0) { const ch2 = 6 + Math.round(r(2560 + q) * 6); for (let yy = 0; yy < ch2; yy++) { const hw = yy < ch2 * 0.75 ? 1 : 0; L.faced([0, 0], () => L.rect(x - hw, y - yy, x + hw + 1, y - yy + 1, yy % 3 ? [52, 74, 50] : [64, 88, 58])); } }   // a cypress
        else PW.blob(L, x, y - 2, 2 + Math.round(r(2630 + q) * 1.5), 2, R.fol && R.fol[0] ? mixc(R.fol[0], [120, 130, 110], 0.5) : [122, 132, 104], { seed: seed + q }); }   // an olive
      for (let y = wallY + 6; y < h - 2; y += 3) for (let x = 0; x < w; x++) if (top(x) < y - 1 && (x + y * 2) % 5 === 0 && PW.fbm2(x / 40, y / 9, seed + 2700, 2) > 0.55) L.px(x, y, PW.ramp(landCol, 0.8));   // the vine rows
      // and the woods up to the wall (the maker, gallery 4 Dec: "the trees sort of extended all the way out to the wall"): groves
      // of the land's own trees over the slope, thick under the wall and down the hill, far rows first, leaving the vines'
      // plots and the road up to the gate open
      const gfol = R.fol && R.fol.length ? R.fol : [[122, 132, 104]], gateX = Math.round(cx - side * 30);
      for (let y = wallY + 3; y < h - 1; y += 2) for (let x = 4 + (y % 4); x < w - 4; x += 4 + Math.floor(hash01(x, y + seed) * 4)) {
        if (top(x) > y - 2 || PW.fbm2(x / 40, y / 9, seed + 2700, 2) > 0.55 || Math.abs(x - gateX - (y - wallY) * side * 0.6) < 5) continue;
        if (PW.fbm2(x / 30, y / 12, seed + 2750, 2) < 0.3) continue;   // (clearings: groves, not a carpet)
        const c = gfol[Math.floor(hash01(x * 3, y + seed) * gfol.length)], rr = 2 + Math.round(hash01(x, y * 7 + seed) * 1.6 + (y - wallY) / 30);
        PW.blob(L, x, y - rr, rr, Math.max(2, rr - 1), PW.ramp(c, 0.86 + 0.18 * hash01(x * 5, y)), { seed: seed + x * 31 + y }); }
      // the town, row by row from the top (farthest) down
      const streets = townRows(L, spanAt, peakY + 10, wallY, k, { style: "tuscan", roof: "hip", towerP: 0.06, towerUp: wallY - 20, towerWall: stone, fol: R.fol, season, seed, side, smoke });
      // the cathedral at the top: its nave, a dome on a drum, the campanile beside it
      const dx = Math.round(cx - 12 * k), dy = peakY + 9;
      building(L, dx, dy, 24, 4, k, { wall: [238, 228, 206], roof: [168, 92, 64], kind: "hip", lit: 0.2, seed: seed + 2701, side: -side, deep: 10, above: true });
      const drumX = Math.round(cx - 6 * k), drumTop = building(L, drumX, dy - Math.round(12 * k), 12, 2, k, { wall: [232, 222, 200], kind: "flat", lit: 0, seed: seed + 2702 });
      building(L, drumX, drumTop + 1, 12, 0, k, { roof: [170, 96, 70], kind: "dome", wall: [232, 222, 200], seed: seed + 2703 });
      building(L, Math.round(cx + side * 16 * k), dy + 1, 5, 14, k, { wall: [236, 226, 206], roof: [160, 90, 66], kind: "hip", lit: 0.1, seed: seed + 2704, side: -side, deep: 5 });
      // the wall round its foot: its walk, merlons, towers at its turns, the gate toward us with the road going in
      const [wa, wb] = spanAt(wallY + 4), wh = Math.round(9 * k), wyAt = (x) => wallY + 4 + Math.round(6 * (1 - Math.pow((x - cx) / ((wb - wa) / 2 + 1), 2)));   // (a contour round the hill, seen from a rise: its near arc lower)
      for (let x = wa; x <= wb; x++) { const y = wyAt(x);
        L.faced([0, 0], () => L.rect(x, y - wh, x + 1, y + 2, PW.ramp(stone, 0.9 + 0.06 * hash01(x >> 2, seed + 2705)))); if (x % 3 === 0) L.faced([0, -0.85], () => L.px(x, y - wh - 1, PW.ramp(stone, 1.05))); }
      for (let x = wa + 18; x < wb - 10; x += 46) { const y = wyAt(x); building(L, x - Math.round(3.5 * k), y + 2, 7, 4, k, { wall: PW.ramp(stone, 0.96), kind: "tower", lit: 0, seed: seed + x, side: -side, deep: 6 }); }
      const gx = Math.round(cx - side * 30), gy2 = wyAt(gx); building(L, gx - Math.round(5 * k), gy2 + 2, 10, 5, k, { wall: PW.ramp(stone, 1.02), kind: "tower", lit: 0, seed: seed + 2706, side: -side, deep: 7 });
      const gw = Math.round(3.4 * k), gh = Math.round(4.4 * k); L.rect(gx - (gw >> 1), gy2 + 2 - gh, gx - (gw >> 1) + gw, gy2 + 2, [58, 46, 40]);   // its arch, open
      for (let y = gy2 + 3; y < h - 1; y++) { const x = Math.round(gx + (y - gy2) * side * 0.9); L.faced([0, -0.85], () => L.rect(x - 1, y, x + 2, y + 1, mixc(R.dirt || [160, 130, 100], [220, 200, 170], 0.3))); }   // the road down to the valley
      const paths = [{ pts: [[gx, gy2 + 2], [Math.round(gx + (h - 2 - gy2) * side * 0.9), h - 2]], n: 5, k, carts: 0.3 }];
      for (const [a2, b2, y] of streets.filter((_, i) => i % 2 === 0)) paths.push({ pts: [[a2, y], [b2, y]], n: 3, k });
      return { smokeAt: smoke, paths };
    });
    life.birds = { x: hx, y: cr.y + 10, p, n: 6, rx: 80, ry: 10 };
  } else if (kind === "skycity") {                      // Skyreach's second: a city on its floating islands - towers and halls on
    // each island, chains and bridges between them, water falling from the largest into the sea of cloud below
    // (the maker's marks 4 Dec: "same architecture?", "???" at a row of white blocks on an island's rim, the fall "in the
    // tree?") The brief: three islands at three depths, the main one large; on each the town crowding up its crown in
    // rows (the sky style: pale stone, slate-blue cones), the great hall's spire at the main one's top; a river across it
    // to the rim and over, falling into the cloud; cloud banks standing up from the sea below.
    const rockI = PW.ramp(rock, 0.9), spots = [[-175, 70, 0.14, 150], [160, 46, 0.17, 170], [0, 96, 0.22, 300]];
    let main = null;
    for (const [q, pp, r0, r1] of [[0, 0.13, 3, 7], [1, 0.2, 5, 11], [2, 0.29, 8, 16]]) add("bank" + q, W + 500, r1 * 2 + 4, pp, -250, (L) => cloudBank(L, seed + 2790 + q, r0, r1));
    if (forged && forged.cards) {                        // its islands forged (forge/blockouts/skycity.py): a card a band, the fall and the chimneys where the model put them
      pushForged();
      for (const [b, x, y0, y1, fw] of forged.fall || []) { const c = cards.find((q) => q.id === "forged" + b); if (c) { c.fall = [Math.round(x - c.sx), Math.round(y0 - c.y), Math.round(y1 - c.y), fw]; main = c; } }
      main = main || cards[cards.length - 1];
    } else for (const [dx, dy, pp, iw] of spots) { const kk = pxm(pp), big = pp === 0.22, cw = iw + 40, ch = 220, cy = 110;
      const c = add(big ? "skycity" : "isle" + dx, cw, ch, pp, hx + side * dx - cw / 2, (L) => {
        isle(L, cw / 2, cy, iw, big ? 100 : 60, grass, rockI, seed + 2800 + dx);
        const crown = hillTop(cw / 2 - iw / 2 + 6, cw / 2 + side * iw * 0.08, cw / 2 + iw / 2 - 6, cy - 2, big ? 34 : 18, seed + 2805 + dx);
        land(L, crown, grass, seed + 2806 + dx, cw / 2 - iw / 2, cw / 2 + iw / 2, cy + 1);
        const spanAt = (y) => { let a2 = -1, b2 = -1; for (let x = 0; x < cw; x++) if (crown(x) < y - 4) { if (a2 < 0) a2 = x; b2 = x; } return [a2, b2]; };
        const pk = Math.round(Math.min(...Array.from({ length: iw }, (_, i) => crown(cw / 2 - iw / 2 + i)))), smoke = [];
        const st2 = townRows(L, spanAt, pk + 8, cy + 2, kk, { style: "sky", roof: "hip", towerP: big ? 0.08 : 0.05, towerKind: "cone", fol: R.fol, season, seed: seed + 2810 + dx, side, smoke, step: 6 });
        if (big) { const hxm = Math.round(cw / 2 + side * iw * 0.08 - 8 * kk), ht = building(L, hxm, pk + 6, 16, 7, kk, { style: "sky", kind: "flat", lit: 0.4, seed: seed + 2830, side: -side, deep: 10 });   // the great hall
          building(L, hxm + Math.round(4 * kk), ht + 1, 8, 4, kk, { style: "sky", kind: "cone", lit: 0.3, seed: seed + 2831, side: -side, deep: 6 });
          const fx = Math.round(cw / 2 - side * (iw / 2 - 8));   // the river to the rim, and over it
          for (let x = Math.round(cw / 2); side > 0 ? x > fx : x < fx; x -= side) { const y = cy - 1 + Math.round(Math.sin(x / 9) * 1.5); L.glossy(PW.GLOSS.water, () => L.faced([0, -0.95], () => L.rect(x, y, x + 1, y + 2, [168, 206, 232]))); }
          for (let y = cy; y < ch; y++) L.madeOf("white water", () => { const sp = 2 + Math.floor((y - cy) / 30); L.rect(fx - sp, y, fx + sp + 1, y + 1, [224, 238, 248]); if (y % 3) L.px(fx + ((y >> 2) % 3) - 1, y, [196, 222, 240]); });
          return { fall: [fx - 3, cy, ch - 2, 7], smokeAt: smoke, paths: st2.map(([a2, b2, y]) => ({ pts: [[a2, y], [b2, y]], n: 3, k: kk })) }; }
        return { smokeAt: smoke, paths: st2.map(([a2, b2, y]) => ({ pts: [[a2, y], [b2, y]], n: 2, k: kk })) };
      }, { foot: footOf(pp) - dy + (ch - cy + 14) });
      if (big) main = c; }
    life.fall = { card: main }; life.birds = { x: hx, y: main.y + 60, p: 0.22, n: 5, rx: 70, ry: 12 };
  } else if (kind === "canalcity") {                    // Glimmerfen's second: a canal city's waterfront across the fen's water
    // (the maker's markup 4 Dec: every house the same, within and across cities; a blank white box - the church - standing
    // in the water.) Now the waterfront of a canal city across its water (Vermeer's View of Delft, Amsterdam's
    // Herengracht): along the quay tall narrow brick houses, no two alike - their gables stepped, bell, neck or spout,
    // picked out in white - elms along the quay before them, a stone bridge over the mouth of a side canal going in;
    // behind, a second row taller (warehouses), the church's tower and spire and the town hall's dome over the roofs.
    const pf = 0.34, kf = pxm(pf), pb = 0.25, kb = pxm(pb), wv = W + 260, bridgeAt = Math.round(wv / 2 + side * 70);
    add("backrow", wv, Math.round(150 * kb) + 30, pb, -130, (L) => {
      const gy = L.H - 1; let x = 0, q = 0;
      while (x < wv - 6) { const id = 4000 + q, wM = 7 + r(id) * 9, n = 7 + Math.floor(r(id + 300) * 4);   // (warehouses, taller than the quay's houses: their tops show over them)
        building(L, x, gy, wM, n, kb, { style: "dutch", lit: 0.45, seed: seed + id, kind: r(id + 600) < 0.35 ? "gable" : "front", side: -side }); x += Math.round(wM * kb) + (r(id + 900) < 0.3 ? 2 : 0); q++; }
      const tx = Math.round(130 + W / 2 + side * 50), tt = building(L, tx, gy, 9, 22, kb, { wall: [150, 84, 66], kind: "flat", blank: true, lit: 0.1, seed: seed + 4500, side: -side, deep: 9 });   // the church tower
      const lt = building(L, tx + 1, tt, 7, 2, kb, { wall: [214, 206, 190], kind: "flat", lit: 0, seed: seed + 4501 });   // its lantern stage
      building(L, tx + 1, lt, 7, 0, kb, { roof: [74, 92, 92], kind: "spire", seed: seed + 4502 });
      const hx2 = Math.round(130 + W / 2 - side * 120), ht = building(L, hx2, gy, 24, 9, kb, { wall: [224, 214, 192], roof: [80, 84, 92], kind: "flat", lit: 0.3, seed: seed + 4503, side: -side, deep: 12, style: "dutch" });   // the town hall
      building(L, hx2 + Math.round(8 * kb), ht, 8, 1, kb, { wall: [224, 214, 192], roof: [96, 140, 124], kind: "dome", seed: seed + 4504 });
    });
    const cr = add("quay", wv, Math.round(30 * kf) + 24, pf, -130, (L) => {
      const gy = L.H - 4, smoke = []; let x = 0, q = 0;
      L.faced([0, 0], () => L.rect(0, gy, wv, L.H, [120, 108, 98])); L.faced([0, -0.85], () => L.rect(0, gy, wv, gy + 1, [168, 156, 140]));   // the quay wall
      while (x < wv - 6) { const id = 5000 + q, wM = 5 + r(id) * 4, n = 3 + Math.floor(r(id + 300) * 3);
        if (Math.abs(x - bridgeAt) < 12 * kf) { x = Math.round(bridgeAt + 12 * kf); q++; continue; }   // the side canal's mouth
        const t2 = building(L, x, gy, wM, n, kf, { style: "dutch", lit: 0.45, seed: seed + id, side: -side, shops: r(id + 700) < 0.6 });
        if (r(id + 600) < 0.15) smoke.push([x + 2, t2]);
        x += Math.round(wM * kf); q++; }
      // the bridge over the side canal: a stone arch, its parapet, the canal's dark going in under it
      const ba = Math.round(bridgeAt - 12 * kf), bb = Math.round(bridgeAt + 12 * kf), deck = gy - Math.round(3.4 * kf), sp = (bb - ba) / 2 - 2;
      // (6 Dec: by night it was a flat dark slab on the canal - one rectangle of stone, an even dark arch. A canal bridge at
      // night reads by its lamps and the lit canal seen through it: its stone in courses, a ring of voussoirs, a lamp on a
      // post at each end of its parapet, and under the arch the side canal's water holding its lit windows going in)
      const stone = [184, 166, 146], archY = (xx) => { const u = (xx - bridgeAt) / sp; return Math.abs(u) >= 1 ? L.H : Math.round(deck + 3 + (L.H - deck - 3) * (1 - Math.sqrt(Math.max(0, 1 - u * u)))); };
      for (let xx = ba; xx < bb; xx++) for (let y = deck; y < L.H; y++) { const crs = Math.floor((y - deck) / 3), bx = Math.floor((xx + (crs % 2) * 2) / 4), seam = (y - deck) % 3 === 2 || (xx + (crs % 2) * 2) % 4 === 0;
        L.faced([0, 0], () => L.px(xx, y, PW.ramp(stone, (seam ? 0.84 : 0.96 + 0.08 * hash01(bx * 31 + crs, seed + 5650))))); }
      for (let xx = ba + 2; xx < bb - 2; xx++) { const ay = archY(xx); if (ay >= L.H) continue;
        for (let y = ay - 2; y < ay; y++) L.faced([0, 0], () => L.px(xx, y, PW.ramp(stone, (xx + y) % 3 ? 1.06 : 0.86)));   // the voussoirs, a ring of lighter stones round it
        if ((xx - ba) % 3 === 1) L.rect(xx, ay - 1, xx + 1, ay, [255, 220, 150], "lamp");   // (bulbs along the arch, as Amsterdam's bridges are lit: by night the arch and its reflection an eye of lights)
        for (let y = ay; y < L.H; y++) { const d = (y - ay) / Math.max(1, L.H - ay);   // the canal going in: dark under the vault, its water at the foot
          if (y >= L.H - 3 && hash01(xx * 7 + y, seed + 5660) < 0.35) L.rect(xx, y, xx + 1, y + 1, [255, 200, 120], "lamp");   // (its lit windows' reflections, far in)
          else L.px(xx, y, y >= L.H - 3 ? [40, 52, 66] : mixc([30, 32, 40], [46, 50, 58], d)); } }
      L.faced([0, -0.85], () => L.rect(ba - 1, deck - 2, bb + 1, deck, [200, 184, 164]));
      for (const lx of [ba, bb - 1]) { const ph = Math.max(3, Math.round(3 * kf)); L.faced([0, 0], () => L.rect(lx, deck - 2 - ph, lx + 1, deck - 2, [52, 50, 54]));   // a lamp on its post at each end
        L.rect(lx - (lx === ba ? 0 : 1), deck - 4 - ph, lx + (lx === ba ? 2 : 1), deck - 2 - ph, [255, 214, 140], "lamp"); }
      for (let t = 0; t < 14; t++) { const ex = Math.round(10 + t * (wv - 20) / 13 + (r(5600 + t) - 0.5) * 14); if (Math.abs(ex - bridgeAt) < 14 * kf) continue;   // the elms along the quay
        PW.genTree(L, ex, gy, seed + 5700 + t, R.fol || [[90, 120, 80]], 1, season, { size: 0.55 + r(5800 + t) * 0.2, kind: "bushy" }); }
      return { smokeAt: smoke, paths: [{ pts: [[0, gy], [ba - 2, gy]], n: 8, k: kf, carts: 0.2 }, { pts: [[bb + 2, gy], [wv, gy]], n: 8, k: kf, carts: 0.2 }, { pts: [[ba, deck - 1], [bb, deck - 1]], n: 2, k: kf }] };
    }, { foot: footOf(pf) - 13 });   // (its quay above the fen's own mere, which lies in front of it: on the waterline the walkway was hidden)
    for (let q = 0; q < 3; q++) life.boats.push({ x0: W / 2 + (q - 1) * 90, p: 0.3 + q * 0.03, ph: r(3110 + q) * 6, sail: [60, 50, 46] });
    life.birds = { x: W / 2, y: cr.y, p: pf, n: 5, rx: 90, ry: 8 };
  } else if (kind === "storm") {                        // Bramblemoor's second (after Heade's Approaching Thunder Storm, 1859): a
    // ruined chapel alone on a long ridge of moor, a dark tarn under it, a lone thorn bent by the wind
    // (the maker 4 Dec: "bad, no detail or interest", "so empty") A gothic chapel and its moor: the nave's pointed windows
    // open to the storm, buttresses between them, the west gable with its great window's empty tracery, the square bell
    // tower with its belfry, ivy, fallen stones; a graveyard with a yew, a dry-stone wall along the ridge, boulders,
    // heather and gorse, the sheep track up, sheep.
    const w = 640, h = 170, p = 0.34, heath = [[96, 56, 92], [116, 70, 108]], gorse = [236, 196, 60];
    const cr = add("ridge", w, h, p, hx - w / 2, (L) => {
      const top = hillTop(2, w / 2 + side * 40, w - 2, h - 1, 62, seed + 1910); land(L, top, landCol, seed + 1911);
      const cx = Math.round(w / 2 + side * 40), gy = Math.round(top(cx)) + 3, st = PW.ramp(rock, 1.1);
      const k = pxm(p), m = (v) => Math.max(1, Math.round(v * k));   // (true size: a nave 24 m long, its walls 8 m, the tower 20 m)
      for (let q = 0; q < 160; q++) { const x = Math.round(r(1915 + q) * w), y = Math.round(top(x) + 3 + r(2080 + q) * (h - top(x))); if (y >= h - 1 || y < top(x) + 2) continue;   // heather, gorse, boulders
        const kq = r(2240 + q); if (kq < 0.16) PW.blob(L, x, y, 2 + Math.round(kq * 24), 2, PW.ramp(rock, 1.1), { seed: seed + q }); else PW.blob(L, x, y, 2 + Math.round(r(2400 + q) * 3), 1, kq < 0.3 ? gorse : heath[q % 2], { seed: seed + q }); }
      for (let x = 0; x < w; x++) { const y = Math.round(top(x)) + 5 + Math.round(10 * Math.abs(x - cx) / w); if (Math.abs(x - cx) < m(18)) continue;   // the dry-stone wall along the ridge
        L.faced([0, 0], () => L.rect(x, y - 2, x + 1, y + 1, PW.ramp(rock, 0.86 + 0.14 * hash01(x >> 1, seed + 1919)))); if (x % 2) L.faced([0, -0.85], () => L.px(x, y - 3, PW.ramp(rock, 1.05))); }
      const track = []; for (let y = gy + 2; y < h; y++) { const x = Math.round(cx + side * (y - gy) * 2.2 + 6 * Math.sin(y / 5)); L.faced([0, -0.85], () => L.rect(x - 1, y, x + 1, y + 1, mixc(landCol, [200, 188, 166], 0.45))); if (y % 3 === 0) track.push([x, y]); }   // the sheep track
      // the chapel whole (the maker, gallery 5 Dec: "the roof doesn't fit on right ... a single weird tilty tree ... needs more
      // thought"): its west front toward us under a steep gable, the nave's roof running back from it, a tall pointed
      // window, a rose over it, the door at the track's end; the square tower beside, its belfry, a short spire; lit
      // after dusk for evensong. Hawthorns in the lee of the churchyard wall, not one thorn alone on the skyline.
      const slate = [74, 78, 92], fw = 9, fx = Math.round(cx - m(fw) / 2);
      const ftop = building(L, fx, gy, fw, 2.6, k, { wall: st, roof: slate, kind: "gable", blank: true, lit: 0, seed: seed + 1920, side: -side, deep: 16 });
      { const eave = Math.round(gy - 2.6 * 3.2 * k), rh = Math.round(m(fw) * 0.42), dir2 = side > 0 ? -1 : 1;   // the nave's roof running back: its plane from the eave to the ridge over the side wall
        let xa = dir2 < 0 ? fx - 1 : fx + m(fw); while (L.alphaAt(xa, eave + 2) && Math.abs(xa - fx) < m(30)) xa += dir2;
        const xs = Math.min(xa, dir2 < 0 ? fx : fx + m(fw)), xe = Math.max(xa, dir2 < 0 ? fx : fx + m(fw));
        for (let x = xs; x < xe; x++) for (let y = eave - rh; y <= eave; y++) L.faced([0, -0.5], () => L.px(x, y, y === eave - rh ? PW.ramp(slate, 1.2) : (y - eave) % 2 ? slate : PW.ramp(slate, 0.92))); }
      const wx = Math.round(cx), ww2 = Math.max(2, m(1.6)), wt = gy - m(7.2), wb = gy - m(3.4);   // the great west window, pointed
      L.faced([0, 0], () => { for (let y = wt; y < wb; y++) { const t = y - wt, hw = t < ww2 ? Math.round(ww2 / 2 * Math.sqrt(t / ww2)) : Math.round(ww2 / 2);
        L.rect(wx - hw - 1, y, wx + hw + 2, y + 1, PW.ramp(st, 0.8)); if (hw > 0) L.rect(wx - hw, y, wx + hw + 1, y + 1, [255, 214, 140], "lamp"); }
        L.rect(wx, wt + 2, wx + 1, wb, PW.ramp(st, 0.8)); });                                                   // its mullion
      const ry = gy - m(9.4), rr = Math.max(1, m(0.8)); L.faced([0, 0], () => { for (let y = -rr - 1; y <= rr + 1; y++) for (let x = -rr - 1; x <= rr + 1; x++) { const d = Math.hypot(x, y);
        if (d <= rr + 0.6) L.px(wx + x, ry + y, d > rr - 0.4 ? PW.ramp(st, 0.8) : [255, 214, 140], d > rr - 0.4 ? false : "lamp"); } });   // the rose
      const dw = Math.max(2, m(1.6)), dh = m(2.8); L.faced([0, 0], () => { for (let y = gy - dh; y < gy; y++) { const t = y - (gy - dh), hw = t < dw / 2 ? Math.round(dw / 2 * Math.sqrt(t / (dw / 2))) : Math.round(dw / 2);
        L.rect(wx - hw - 1, y, wx + hw + 2, y + 1, PW.ramp(st, 0.78)); L.rect(wx - hw, y, wx + hw + 1, y + 1, [96, 66, 48]); } });   // the door, arched
      for (const d of [-1, 1]) L.faced([d * 0.7, 0], () => L.rect(fx + (d < 0 ? -1 : m(fw)), gy - m(6), fx + (d < 0 ? 0 : m(fw) + 1), gy, PW.ramp(st, 0.92)));   // its corner buttresses
      const tx = Math.round(side > 0 ? fx + m(fw) + m(1) : fx - m(7));                                        // the tower
      const tt = building(L, tx, gy, 6, 6, k, { wall: PW.ramp(st, 0.96), kind: "flat", blank: true, lit: 0, seed: seed + 1930, side: -side, deep: 6 });
      for (let x = tx + m(1.2); x < tx + m(5); x += m(2)) L.faced([0, 0], () => L.rect(x, tt + m(1.5), x + m(1), tt + m(4), [48, 44, 50]));   // the belfry's louvred openings
      for (let x = tx; x < tx + m(6); x += 2) L.faced([0, -0.8], () => L.rect(x, tt - 2, x + 1, tt, PW.ramp(st, 1.08)));   // its parapet
      building(L, tx + m(1), tt, 4, 0, k, { roof: slate, kind: "spire", seed: seed + 1931 });               // a short spire
      PW.ivy(L, tx, gy - m(10), tx + m(4), gy, { seed: seed + 1932 });
      const gyx = Math.round(cx - side * m(10));                                                              // the churchyard: headstones, its wall, a lychgate on the track
      for (let q = 0; q < 12; q++) { const x = Math.round(gyx - side * (r(1940 + q) * m(14))), y = Math.round(top(x)) + 4 + Math.round(r(1941 + q) * 3);
        L.faced([0, 0], () => { L.rect(x, y - m(1), x + Math.max(1, m(0.6)), y, PW.ramp(rock, 1.15)); L.px(x, y - m(1) - 1, PW.ramp(rock, 1.2)); }); }
      for (let x = Math.round(Math.min(gyx, gyx - side * m(16))); x < Math.max(gyx, gyx - side * m(16)); x++) { const y = Math.round(top(x)) + 9; L.faced([0, 0], () => L.rect(x, y - 2, x + 1, y + 1, PW.ramp(rock, 0.92 + 0.12 * hash01(x, seed)))); }
      for (let q = 0; q < 3; q++) { const x = Math.round(gyx - side * (m(16) + q * 9)); if (R.fol) PW.genTree(L, x, Math.round(top(x)) + 6, seed + 1945 + q, [[70, 88, 60], [86, 104, 70]], 1, season, { size: 0.45 + 0.1 * q, kind: "twisted" }); }   // hawthorns in the lee of its wall
      return { paths: [{ pts: track, n: 1, k }] };   // (a shepherd on the track)
    });
    life.birds = { x: hx, y: cr.y + 20, p, n: 4, rx: 60, ry: 8 };
  } else if (kind === "lighthouse") {                   // Tidewatch's second: the light on its low island, a big sky and a big sea
    // (the maker, gallery 5 Dec: "the rock the lighthouse is on looks weird ... a lighthouse on a low island and have other pieces
    // of visual interest ... a big sky and a big ocean") A skerry a few metres above the waves - rounded slabs, thrift and
    // grass on its back - the tower at its true size (26 m, gallery and lantern), the keeper's cottage, a landing with a
    // boat; out at sea a stack white with birds, a ship under sail, surf on the reefs.
    const cliff = [132, 120, 108], w = 300, p = 0.24, k = pxm(p), m = (v) => Math.max(1, Math.round(v * k)), h = m(30) + m(6) + 8;
    add("stack", 60, 50, 0.13, hx - side * 210 - 30, (L) => {                                   // a far stack, white with birds
      const RB = rockBlocks(seed + 1930, 6, 0.8), top = (x) => 49 - 38 * Math.pow(Math.max(0, 1 - Math.abs(x - 30) / 16), 0.5) - 2 * PW.fbm1(x / 4, seed + 1931, 2);
      for (let x = 10; x < 50; x++) for (let y = Math.max(0, Math.ceil(top(x))); y < 50; y++) { if (y < top(x) + 1.5 && hash01(x, seed + 1932) < 0.7) { L.px(x, y, [244, 244, 238]); continue; } rockPx(L, x, y, cliff, RB, { lean: (x - 30) / 20, brow: y < top(x) + 1 }); }
      for (let x = 8; x < 52; x++) if (hash01(x, seed + 1933) < 0.5) L.px(x, 49, [246, 250, 252]); });
    add("ship", 40, 34, 0.17, hx + side * 170 - 20, (L) => {                                   // a ship under sail, hull down a little
      L.faced([0, 0], () => { for (let x = 8; x < 32; x++) L.px(x, 32, [70, 56, 50]); for (let x = 10; x < 30; x++) L.px(x, 31, [96, 76, 64]); L.rect(19, 8, 20, 31, [80, 66, 56]); L.rect(27, 14, 28, 31, [80, 66, 56]); });
      for (const [mx, top, bot, wd] of [[19, 9, 29, 7], [27, 15, 29, 5]]) for (let y = top; y < bot; y++) { const hw = Math.round(wd * (0.6 + 0.4 * (y - top) / (bot - top))); for (let dx = -hw; dx <= hw; dx++) L.facetPx(mx + dx, y, [240, 236, 222], dx / hw, 1.1, 1, 0.84, 0.2, -0.2, 0); } });
    const cr = add("headland", w, h, p, hx - w / 2, (L) => {
      const RB = rockBlocks(seed + 1920, 7, 1.5), base = h - 1, isl = (x) => { const u = Math.abs(x - w / 2) / (w * 0.42); return u >= 1 ? base + 1 : base - m(5) * Math.pow(1 - u * u, 0.35) - 1.5 * PW.fbm1(x / 11, seed + 1924, 2); };
      for (let x = 0; x < w; x++) { const t = isl(x); for (let y = Math.max(0, Math.ceil(t)); y <= base; y++) {
        if (y < t + 1.8) { L.faced([0, -0.8], () => L.px(x, y, hash01(x, seed + 1925) < 0.15 ? [226, 150, 170] : [118, 150, 92])); continue; }   // grass and thrift on its back
        rockPx(L, x, y, cliff, RB, { lean: (x - w / 2) / (w / 2) * 0.6 }); } }
      for (let q = 0; q < 6; q++) { const x = Math.round(w / 2 + (q < 3 ? -1 : 1) * (w * 0.45 + r(1950 + q) * 30)); for (let dx = -3; dx <= 3; dx++) for (let y = base - 2 + Math.abs(dx) / 2; y <= base; y++) rockPx(L, x + dx, Math.round(y), cliff, RB, {}); }   // reefs off it
      const lx = Math.round(w / 2 + side * 20), ly = Math.round(isl(lx)) + 2, th = m(26), tw = m(5);
      L.faced(PW.cylAt ? PW.cylAt(lx + 0.5, tw / 2 + 1) : [0, 0], () => { for (let y = ly - th; y < ly; y++) { const t = (y - (ly - th)) / th, hw = Math.round(tw / 2 * (0.8 + 0.2 * t)); L.rect(lx - hw, y, lx + hw + 1, y + 1, Math.floor((ly - y) / m(5)) % 2 ? [182, 64, 58] : [240, 238, 230]); } });
      L.faced([0, -0.8], () => L.rect(lx - tw / 2 - 2, ly - th - 2, lx + tw / 2 + 3, ly - th, [56, 54, 60]));   // the gallery
      for (let x = lx - Math.round(tw / 2) - 2; x <= lx + Math.round(tw / 2) + 2; x += 2) L.px(x, ly - th - 3, [56, 54, 60]);   // its rail
      L.rect(lx - m(1.4), ly - th - m(3), lx + m(1.4) + 1, ly - th - 2, [255, 236, 170], "lamp");   // the lantern
      for (let rr = 0; rr < m(1.6); rr++) L.faced([0, -0.6], () => L.rect(lx - m(1.6) + rr, ly - th - m(3) - rr, lx + m(1.6) + 1 - rr, ly - th - m(3) - rr + 1, [56, 54, 60]));
      const cx = Math.round(lx + side * m(9)), cyy = Math.round(isl(cx)) + 2;   // the keeper's cottage
      building(L, cx - m(3.5), cyy, 7, 1, k, { wall: [236, 232, 222], roof: [62, 74, 100], kind: "gable", lit: 0.6, seed: seed + 1923, side: -side, deep: 4 });
      const jx = Math.round(w / 2 - side * w * 0.3);                                                // the landing: a jetty on posts, the boat at it
      L.faced([0, -0.85], () => L.rect(Math.min(jx, jx - side * 24), base - 2, Math.max(jx, jx - side * 24), base - 1, [150, 116, 82])); for (let i = 0; i <= 24; i += 6) L.px(jx - side * i, base - 1, [90, 70, 56]);
      L.faced([0, 0], () => { const bx = jx - side * 20; L.rect(bx - 4, base - 1, bx + 5, base, [176, 70, 52]); L.rect(bx - 3, base, bx + 4, base + 1, [120, 50, 40]); });
      for (let x = 0; x < w; x++) if (isl(x) < base + 1 || PW.fbm1(x / 6, seed + 1921, 2) > 0.62) if (PW.fbm1(x / 5, seed + 1926, 2) > 0.4) L.px(x, base - Math.round(PW.fbm1(x / 9, seed + 1922, 1) * 1.5), [246, 250, 252]);   // the surf round it
      const walk = [[jx, base - 3], [lx, ly - 1], [cx, cyy - 1]];
      return { beam: [lx, ly - th - m(1.5)], paths: [{ pts: walk, n: 1, k }] };   // (the keeper between the landing, the light and home)
    });
    life.birds = { x: hx - side * 210, y: cr.y + 4, p: 0.13, n: 8, rx: 30, ry: 12 }; life.lamp = cr;
  } else if (kind === "lavafall" && forged && forged.cards) {   // the lavafall with its wall forged (forge/blockouts/lavafall.py): the wall
    // a card a band as painted, the notch where the model says (forged.notch: screen px), the lava over its lip and the lake
    // the engine's as below
    const w = 900, p0 = 0.21, C = forged.cards[forged.cards.length - 1], a = C.a, fx0 = (forged.notch || [300, 66])[0] - C.sx, fw = (forged.notch || [300, 66])[1];
    const top = (x) => { for (let y = 0; y < C.h; y++) if (a.rgba[(y * C.w + x) * 4 + 3] > 127) return y; return C.h; };
    for (let x = 0; x < C.w; x++) for (let y = C.h - 50; y < C.h; y++) { const i = y * C.w + x; if (y < 0 || a.rgba[i * 4 + 3] < 128) continue;   // the lake's light up the columns' feet
      const g = Math.pow((y - (C.h - 50)) / 50, 2) * (1 - Math.min(1, Math.abs(x - fx0) / 420)); if (g <= 0.08) continue;
      const c = mixc([a.rgba[i * 4], a.rgba[i * 4 + 1], a.rgba[i * 4 + 2]], [220, 90, 50], g * 0.7); a.rgba[i * 4] = c[0]; a.rgba[i * 4 + 1] = c[1]; a.rgba[i * 4 + 2] = c[2]; }
    forged.cards.forEach((K, i) => cards.push({ id: "forged" + i, a: K.a, w: K.w, h: K.h, p: K.p, sx: K.sx, y: K.y, land: true }));
    const cr = cards[cards.length - 1], lips = [];
    for (let x = Math.max(0, fx0 - fw); x <= Math.min(C.w - 1, fx0 + fw); x += 2) { const u = (x - fx0) / fw; if (PW.fbm1(x / 3.2, seed + 1937, 2) > 0.42 + 0.3 * u * u) lips.push([x, top(x)]); }
    Object.assign(cr, { lips, fx0, fw, vent: [fx0, C.h - 4] });
    const lk = add("lavalake", w, 24, 0.26, cr.sx + fx0 - w / 2, (L) => {
      for (let x = 0; x < w; x++) { const e = 1 + Math.round(2 * PW.fbm1(x / 40, seed + 1940, 2));
        for (let y = e; y < 24; y++) { L.cn = true; L.cnx = 0; L.cny = -0.9; L.px(x, y, [62, 46, 50]); L.cn = false; } } }, { flat: 0, flatFar: p0 });
    life.lake = { card: lk, ups: [[Math.round(w / 2 - side * 260), 14, 40], [Math.round(w / 2 + side * 330), 9, 30], [Math.round(w * 0.12), 17, 25], [Math.round(w * 0.9), 12, 25]] };
    life.flows = LAVA_FLOWS(cr, C.h, C.w);
    life.plume = null; life.steamAt = cr;
  } else if (kind === "lavafall") {                     // Cinderveil's second: a curtain of lava over a cliff of basalt columns into a lava lake
    // (the maker, gallery 5 Dec: "a lava waterfall would be wider ... basalt spires ... across the whole wall ... into a lava lake";
    // the brief rewritten, VISTAS.md 22) After Svartifoss and Reynisfjara: the whole wall in columns, hexagonal, standing in
    // ranks of their own heights, broken into steps along the crest; the lava coming over the lip as a curtain many
    // strands wide, braided, crusting dark at its edges as it falls; a lake of it at the foot, crust in plates with the
    // glow in the cracks, brightest where the fall strikes; its light up the columns' feet.
    const w = 900, h = 190, p = 0.21, basalt = [66, 62, 80];
    const cr = add("columns", w, h, p, hx - w / 2, (L) => {
      const fx0 = Math.round(w / 2 + side * 40), fw = 70 + Math.round(r(1935) * 20);
      const crest = (x) => (h - 26) * (0.62 + 0.3 * Math.pow(0.5 + 0.5 * Math.sin(x / w * Math.PI * 1.6 + seed % 3), 1.3)) - (Math.abs(x - fx0) < fw ? 10 * (1 - Math.pow((x - fx0) / fw, 2)) : 0);   // (the lip a little notched where the lava has cut it)
      const RB = rockBlocks(seed + 1934, 8, 0.6);                                              // the cliff a solid mass first,
      for (let x = 0; x < w; x++) { const t0 = h - 1 - crest(x) * 0.92; for (let y = Math.max(0, Math.ceil(t0)); y < h; y++) rockPx(L, x, y, PW.ramp(basalt, 0.85), RB, { lean: 0, joints: 0.1 }); }
      PW.organPipes(L, 0, w - 1, h - 1, (x) => crest(x) * 0.9, seed + 1931, { cw: 6, col: basalt });   // (organPipes varies each 0.8-1.2: the tallest just reach the crest)   // its face in columns, the whole wall
      for (let x = 0; x < w; x++) for (let y = h - 50; y < h; y++) { if (!L.alphaAt(x, y)) continue; const g = Math.pow((y - (h - 50)) / 50, 2) * (1 - Math.min(1, Math.abs(x - fx0) / 420));   // the lake's glow on their feet
        if (g > 0.08) L.px(x, y, mixc(basalt, [220, 90, 50], g * 0.7), g * 0.4); }
      const top = (x) => Math.round(h - 1 - crest(x)) + 1;
      // the curtain: not painted - lava comes over the lip where the strands run and falls down the columns' face by its own
      // physics (vistasim.js, engine flow.js: life.flows below)
      const lips = []; for (let x = fx0 - fw; x <= fx0 + fw; x += 2) { const u = (x - fx0) / fw; if (PW.fbm1(x / 3.2, seed + 1937, 2) > 0.42 + 0.3 * u * u) lips.push([x, top(x)]); }
      return { vent: [fx0, h - 4], lips, fx0, fw };
    });
    const lk = add("lavalake", w, 24, 0.26, hx - w / 2, (L) => {                                 // the lake: its bed, a skin of crust (its plates and cracks are the
      // simulation's, drawn each frame: engine lavalake.js, vistasim.js life.lake)
      for (let x = 0; x < w; x++) { const e = 1 + Math.round(2 * PW.fbm1(x / 40, seed + 1940, 2));   /* (row 0 kept clear: the card's top never cuts the lake) */
        for (let y = e; y < 24; y++) { L.cn = true; L.cnx = 0; L.cny = -0.9; L.px(x, y, [62, 46, 50]); L.cn = false; } } }, { flat: 0, flatFar: p });   // (from the columns' foot, its far shore)   // (lying: each row at its own depth)
    life.lake = { card: lk, ups: [[Math.round(w / 2 - side * 260), 14, 40], [Math.round(w / 2 + side * 330), 9, 30], [Math.round(w * 0.12), 17, 25], [Math.round(w * 0.9), 12, 25]] };   // (where it wells up of itself, m2/s of new surface; and where the fall pours in)
    life.flows = LAVA_FLOWS(cr, h, w);
    life.plume = null; life.steamAt = cr;
  } else if (kind === "canyon") {                       // Rustfield's second (after Moran's Grand Canyon of the Yellowstone, 1872)
    // (the maker 4 Dec: "stripes?", "????" at the butte; the critic: "no gulf", 1/5) From the plain's own level a canyon is not
    // seen into: the plain simply ends at the near rim, and across the gulf the far wall's face drops away below the
    // horizon - its rim at the plain's level (on the horizon), its ledges and talus slopes stepping down, side ravines
    // cut back into it in shadow; a butte stands out in the gulf, its flat cap level with the rims; the near rim's broken
    // edge in front, and where it dips, a glint of the river far down.
    const red = mixc(rock, [196, 108, 72], 0.6), cream = mixc(red, [236, 214, 176], 0.6), rimY = Math.round(HORIZON) + 1;
    const wallCard = (id, p, h, sd2, ravines) => add(id, W + 400, h, p, -200, (L) => {
      const w = W + 400, RB = rockBlocks(seed + sd2, 6, 2.4), top = (x) => 1 + 2 * PW.fbm1(x / 30, seed + sd2 + 1, 2);
      const rav = (x) => { let d = 0; for (let q = 0; q < ravines; q++) { const rx = (q + 0.5) / ravines * w + (hash01(q, seed + sd2 + 2) - 0.5) * 60, dx = Math.abs(x - rx) / (10 + 12 * hash01(q, seed + sd2 + 3)); if (dx < 1) d = Math.max(d, 1 - dx); } return d; };
      for (let x = 0; x < w; x++) { const t0 = top(x), rv = rav(x);
        for (let y = Math.ceil(t0); y < h; y++) {
          // ledges: cliff bands (steep, lit, in blocks) and talus between them (gentler, shaded, finer), in the rock's own
          // colours by the beds - the bands broken by the ravines, which cut back in shadow
          const yy = y + 4 * PW.fbm1(x / 50, seed + sd2 + 4, 2), band = Math.floor(yy / 9), f = (yy % 9 + 9) % 9, cliff = f < 5;
          const col = mixc([cream, red, PW.ramp(red, 0.85), cream, red][band % 5], [150, 160, 196], clamp(y / h, 0, 1) * 0.35), inRav = rv > 0.15 + 0.5 * (y / h);   // (deeper, bluer: the gulf full of air)
          if (inRav) { facet(L, x, y, PW.ramp(col, 0.8), x % 7 < 3 ? -1 : 1, -0.1, 0.72); continue; }
          if (cliff) rockPx(L, x, y, col, RB, { lean: 0.3, brow: f === 0, joints: 0.12 }); else facet(L, x, y, PW.ramp(col, 0.95), -1, -0.7, hash01(x * 5 + y, seed) > 0.85 ? 0.85 : 0.92); } }
      if (sd2 === 1973) L.glossy(PW.GLOSS.water, () => { for (let x = 0; x < w; x++) { const y = h - 3 + Math.round(Math.sin(x / 23) * 1.2); L.faced([0, -0.95], () => L.rect(x, y, x + 1, y + 2, [120, 170, 160])); } });   // the river at its foot
    }, { foot: rimY + h - 2 });
    wallCard("farwall", 0.13, 32, 1973, 5);
    const bp = 0.2, k = pxm(bp), bw = Math.round(90 * k) + 20, bh = 30;
    const BW = Math.round(bw * 1.6) + 70;   // (the card wide enough for its talus skirt, a row of air over its cap: it was cut by its edges - check 14)
    add("butte", BW, bh + 2, bp, W / 2 - side * 70 - BW / 2, (L) => {   // the butte, its cap level with the rims
      const cx = BW / 2, RB = rockBlocks(seed + 1980, 6, 2.2);
      for (let y = 0; y < bh; y++) { const t = y / bh, hw = (bw / 2) * (y < 5 ? 1 : 1 + (t - 0.1) * 0.5) + (y > bh * 0.55 ? (y - bh * 0.55) * 1.6 : 0);   // its cap, its walls, its talus skirt
        for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) { const u = (x - cx) / hw;
          if (y < 5) rockPx(L, x, y + 2, cream, RB, { lean: u, brow: y === 0, joints: 0.15 });
          else if (y > bh * 0.55 && Math.abs(u) > (bw / 2) / hw) facet(L, x, y + 2, PW.ramp(red, 0.9), u > 0 ? 1 : -1, -0.6, 0.9);
          else rockPx(L, x, y + 2, [red, PW.ramp(red, 0.85)][Math.floor(y / 8) % 2], RB, { lean: u * 1.2, joints: 0.15 }); } }
    }, { foot: rimY + 4 + bh - 2 });
    const cr = add("nearrim", W + 400, 30, 0.3, -200, (L) => {                  // the near rim: our plain's broken edge
      const w = W + 400, dip = W / 2 + 200 + side * 40, RB = rockBlocks(seed + 1990, 5, 1.8);
      for (let x = 0; x < w; x++) { const t0 = 6 + 4 * PW.fbm1(x / 25, seed + 1991, 3) + 14 * Math.exp(-Math.pow((x - dip) / 36, 2));
        for (let y = Math.ceil(t0); y < 30; y++) { if (y - t0 < 2) L.faced([0, -0.85], () => L.px(x, y, PW.ramp(landCol, 1.05))); else rockPx(L, x, y, red, RB, { lean: -0.3, joints: 0.2 }); } }
    }, { foot: A + 20 });   // (the brink at the road's own edge: they sit at the rim, the whole band below the horizon the far wall)
    life.birds = { x: hx, y: rimY + 6, p: 0.18, n: 3, rx: 80, ry: 10 };
  } else if (kind === "orchard") {                      // Applewick's second: the orchard in its rows, the farm and its bridge beyond
    // (the maker, gallery 5 Dec: "look up a reference image of an orchard ... sloped up instead of extending out is weird ... the
    // scale of the building ... the trees ... does need framing ... the existing elements") An orchard as it is: trees pruned
    // low and round, 4-5 m, planted in straight rows 6 m apart on level ground, a mown alley along each row, receding from the
    // road to the farm; apples in them; the nearest rows only at the sides, framing the alleys that lead in; beyond, the
    // farmhouse and barn at their true size and the covered bridge over the stream.
    const fol = R.fol || [[110, 150, 80]], apple = [206, 48, 40], fruit = !R.snow && R.fol, rows = [0.14, 0.165, 0.19, 0.22, 0.26, 0.31, 0.37, 0.43, 0.49];
    const bp = 0.12, bk = pxm(bp), bw = Math.round(60 * bk) + 120, bh = Math.round(14 * bk) + 10;
    add("farm", bw, bh, bp, Math.round(W / 2 - side * 30) - bw / 2, (L) => {                                               // the farm and its bridge, at true size
      const gy = bh - 3, red = [168, 64, 52], stone = [170, 160, 150], dk2 = [40, 30, 28], m = (v) => Math.max(1, Math.round(v * bk));
      L.glossy(PW.GLOSS.water, () => { for (let x = 0; x < bw; x++) L.faced([0, -0.95], () => L.px(x, gy + 1, [170, 200, 220])); });
      const bx = Math.round(bw / 2 - side * m(22)), bl = bx - m(9), br = bx + m(9);              // the covered bridge, 18 m
      for (const ax of [bl - m(1.5), br]) L.faced([0, 0], () => L.rect(ax, gy - 1, ax + m(1.5), gy + 2, stone));
      L.faced([0, 0], () => L.rect(bl, gy - m(4), br, gy - 1, red)); for (let x = bl + 1; x < br; x += 2) L.faced([0, 0], () => L.rect(x, gy - m(4), x + 1, gy - 1, PW.ramp(red, 0.86)));
      for (let r2 = 0; r2 < m(1.6); r2++) L.faced([0, -0.7], () => L.rect(bl - 1 + r2, gy - m(4) - 1 - r2, br + 1 - r2, gy - m(4) - r2, r2 === 0 ? [70, 62, 66] : [92, 82, 86]));
      for (const px of [bl, br - m(2.5)]) L.faced([0, 0], () => L.rect(px, gy - m(3.4), px + m(2.5), gy - 1, dk2));
      const fx = Math.round(bw / 2 - m(5)), chim = [];
      const t1 = building(L, fx, gy, 10, 2, bk, { wall: [232, 222, 200], roof: roofs[0], kind: "gable", lit: 0.6, seed: seed + 1996, side: -side, deep: 6 }); chim.push([fx + m(2), t1]);   // the farmhouse
      building(L, fx + side * m(13), gy, 14, 2, bk, { wall: [150, 70, 56], roof: [96, 90, 92], kind: "gable", blank: true, lit: 0, seed: seed + 1997, side: -side, deep: 10 });   // the barn
      return { smokeAt: chim };
    });
    // the rows run away from the road (an orchard is read down its alleys: seen side-on from eye height its rows pile into
    // one wall): at each depth the trees stand at the same places either side of the central alley, so the rows converge
    // on the farm at its end, and shear past each other as one walks by
    const ax = Math.round(W / 2 - side * 30), depths = []; for (let d = 0; d < 19; d++) depths.push(0.13 * Math.pow(0.8 / 0.13, d / 18));   // (out to the road's own side: the near rows big at the edges frame the alleys - at 0.5 the whole orchard was one band)
    depths.forEach((pp, i) => { const kk = pxm(pp), wr = W + 800, th = Math.round(5.5 * kk) + 6, cxr = ax + 400, sp = 6 * kk;
      add("row" + i, wr, th + 4, pp, ax - cxr, (L) => { const gy = th + 1;
        for (let x = 0; x < wr; x++) L.faced([0, -0.8], () => L.rect(x, gy, x + 1, gy + 3, PW.ramp(landCol, 1.02)));
        for (let j = 0; ; j++) { const off = (j + 0.5) * sp * 1.4 + 2.5 * sp * 0.2; if (off > wr / 2 - 4) break;   // (the central alley wider: the cart track)
          if (pp < 0.2 && off < 34 * kk) continue;   // (the rows end at the farmyard: the farm seen down the alley, not hidden behind its own last rows)
          for (const sd of [-1, 1]) { const x = Math.round(cxr + sd * (off + (j ? 0 : sp * 0.35)) + (hash01(j * 2 + sd, seed + i * 13) - 0.5) * kk * 0.6);
            PW.genTree(L, x, gy, seed + 2000 + i * 97 + j * 2 + sd, fol, 1, season, { size: Math.max(0.15, 4.6 * kk / 30), kind: "bushy" });
            if (fruit && kk > 1.5) for (let a = 0; a < Math.round(kk * 1.2); a++) { const fx2 = x + Math.round((hash01(j * 7 + a, seed + i) - 0.5) * 3.4 * kk), fy2 = gy - Math.round((0.45 + 0.4 * hash01(j * 5 + a, seed + i + 3)) * 4.4 * kk); if (L.alphaAt(fx2, fy2)) L.px(fx2, fy2, apple); } } }
        return {}; }); });
    life.birds = { x: W / 2, y: footOf(0.19) - 40, p: 0.19, n: 6, rx: 90, ry: 10 };
  } else if (kind === "cataract") {                     // Reedwater's second (after Church's Niagara, 1857): the lake pouring over a wide
    // horseshoe of rock in a white wall, the spray rising, the river beyond it shining
    // (the maker 4 Dec: "is this water real??", "falls from the sky?") From below the falls, the land beyond shows over the lip:
    // the far bank's wood and an island of trees dividing the falls, the river's lip bending green-glassy over the edge
    const w = 800, h = 70, p = 0.2;
    add("beyond", w, 64, 0.18, hx - w / 2, (L) => {
      const top = (x) => 64 - 10 - 8 * PW.fbm1(x / 60, seed + 2004, 2); land(L, top, PW.ramp(R.fol ? R.fol[0] : landCol, 0.8), seed + 2005);
      for (let q = 0; q < 36; q++) { const x = Math.round(r(2006 + q) * w); PW.genTree(L, x, Math.round(top(x)) + 3, seed + 2010 + q, R.fol || [[90, 120, 80]], 1, season, { size: 0.4 + r(2050 + q) * 0.3, kind: r(2090 + q) < 0.3 ? "poplar" : "bushy" }); } },
      { foot: footOf(0.2) - 70 + 16 });
    const cr = add("falls", w, h, p, hx - w / 2, (L) => {
      const lip = (x) => 14 + 8 * Math.pow(Math.abs(x - w / 2) / (w / 2), 2);
      for (let x = 0; x < w; x++) { const ty = Math.round(lip(x)), fb = Math.round(3 + 3 * PW.fbm1(x / 23, seed + 2002, 2));   // the far bank, its trees' tops uneven (the river ran up to a ruled top edge)
        for (let y = fb - Math.round(2 * PW.fbm1(x / 4, seed + 2003, 2)); y < fb + 2; y++) L.faced([0, -0.5], () => L.px(x, y, PW.ramp(R.fol ? R.fol[0] : landCol, 0.62)));
        for (let y = fb + 2; y < ty; y++) L.faced([0, -0.9], () => L.px(x, y, y < fb + 4 ? [200, 220, 234] : [150, 186, 210]));   // the river coming to the edge
        // (the lip: the river bending over the edge deep, smooth and green-glassy - Church's Niagara, the Horseshoe Falls - for
        // five rows, its first white streaks starting in it where the water thins; then the falling water in streaks)
        const lipN = 5 + Math.round(2 * PW.fbm1(x / 30, seed + 2007, 2));
        for (let y = ty; y < h; y++) { const st = PW.fbm1(x / 3 + y / 40, seed + 2000, 1), d = y - ty, lip = d < lipN;
          if (lip) { const g2 = d / lipN, streak = hash01(x, seed + 2008) < g2 * 0.7;
            L.glossy(PW.GLOSS.water, () => L.faced([0, -0.6 + 0.9 * g2], () => L.px(x, y, streak ? [214, 234, 236] : mixc([84, 150, 130], [130, 190, 176], g2)))); continue; }
          L.faced([0, 0], () => L.px(x, y, st > 0.55 ? [250, 252, 255] : st > 0.35 ? [226, 238, 246] : [196, 216, 232])); } }
      return { fall: [w / 2 - 40, 16, h - 4, 80], lipAt: lip };
    });
    // the river over the lip, all along its horseshoe: the engine's falling water (falls.js), its flow by the ground's wetness
    life.lips = []; for (let x = 8; x < w - 8; x += 40) { const y = Math.round(cr.lipAt(x + 20)) + 6; life.lips.push({ card: cr, x, y, w: 40, len: h - 2 - y, wide: true, foot: true }); }   // (into its pool: churn and the mist rising off it, falls.js)
    life.birds = { x: hx, y: cr.y - 20, p, n: 5, rx: 100, ry: 10 };
  }
  // every fall the engine's falling water (falls.js: off the lip under gravity, the sheet holding together as far as its
  // water lets it, then spray; breaking on the rock at its foot into churn and a mist leaning with the wind; the climate's
  // flow, the frost): its lips, each frame (vistasim.js) - a free-falling sheet is that system's, not the surface flow's
  // (the critic, 5 Dec: the clove's and the cataract's falls flat slabs, no lip, no spray)
  if (forged && forged.cards && !FORGE_INTO.has(kind) && forged.fall) { const [b, x, y0, y1, fw] = forged.fall[0], c = cards.find((q) => q.id === "forged" + b);   // (a fall from where its model says: forged.fall [band, screen x, y0, y1, width])
    if (c) { c.fall = [Math.round(x - (c.sx0 ?? c.sx)), Math.round(y0 - c.y), Math.round(y1 - c.y), fw]; life.fall = { card: c }; } }
  if (forged && forged.cards && forged.light) { const [b, x] = forged.light[0], c = cards.find((q) => q.id === "forged" + b);   // (a shaft of light down through a gap: forged.light [band, screen x])
    if (c) { life.light = { card: c, x: Math.round(x - (c.sx0 ?? c.sx)) }; life.birds = null; } }
  const fcard = (b) => cards.find((q) => q.id === "forged" + b), fx = (c, x) => Math.round(x - (c.sx0 ?? c.sx));
  if (forged && forged.cards && !FORGE_INTO.has(kind) && forged.lava) { const c = fcard(forged.lava[0][0]);   // (lava from its crater's brim, down the cone: forged.lava [band, screen x, y])
    if (c) life.flows = [{ card: c, kind: "lava", T: 1420, src: forged.lava.map(([, x, y]) => [fx(c, x), Math.round(y - c.y)]), cell: [2, 2], spin: 2400, rate: (q) => (q.live === "eruption" ? 14 + 60 * Math.min(1, q.k * 6) : 14) }]; }
  if (forged && forged.cards && forged.plume) { const [b, x, y] = forged.plume[0], c = fcard(b); if (c) { life.plume = { card: c, x: fx(c, x), y: Math.round(y - c.y), size: 3 }; life.birds = null; } }   // (its ash plume: forged.plume)
  if (forged && forged.cards && forged.lips) { life.lips = []; for (const [b, x, y, w, len] of forged.lips) { const c = fcard(b); if (c) life.lips.push({ card: c, x: fx(c, x), y: Math.round(y - c.y), w, len, wide: true, foot: true }); } }   // (a curtain fall's lip, a piece at a time: forged.lips [band, screen x, y, width, drop])
  if (life.fall && life.fall.card.fall) { const c = life.fall.card, [fx, fy0, fy1, fw] = c.fall; (life.lips || (life.lips = [])).push({ card: c, x: fx, y: fy0, w: fw, len: fy1 - fy0 }); life.fall = null; }
  // a repaint of one of this vista's own cards (forge.py fit: the same box, pixel for pixel): its pixels and fields in
  // the card's place, the card's life (smoke, walks, birds) kept
  if (forged && forged.cards && forged.flow) for (const [b, x, y] of forged.flow) {   // (a stream from where its model says: forged.flow [band, screen x, y])
    const c = cards.find((q) => q.id === "forged" + b); if (c) (life.flows || (life.flows = [])).push({ card: c, kind: "water", still: true, src: [[Math.round(x - (c.sx0 ?? c.sx)), Math.round(y - c.y)]], spin: 240, rate: (q) => 0.6 * (0.3 + 1.4 * q.wet) }); }   // (a banded piece: a card a band, each at its pace and place)
  if (forged && forged.cards && forged.beam) { const [b, x, y] = forged.beam[0], c = cards.find((q) => q.id === "forged" + b);   // (a light's beam from its lantern: forged.beam)
    if (c) { c.beam = [Math.round(x - (c.sx0 ?? c.sx)), Math.round(y - c.y)]; life.lamp = c; } }
  if (forged && forged.cards && forged.smoke) for (const [b, x, y] of forged.smoke) {   // (its chimneys, from its model: forged.smoke [band, screen x, y])
    const c = cards.find((q) => q.id === "forged" + b); if (c) life.smoke.push({ card: c, x: Math.round(x - (c.sx0 ?? c.sx)), y: Math.round(y - c.y) }); }
  // a forged piece keeps the vista's air and water life its branch gave (the branch is skipped): birds over its nearest
  // card, and on a water vista a sail crossing (the lake's was lost with its branch, 11 Dec)
  if (forged && forged.cards && !FORGE_INTO.has(kind)) { const near = cards.filter((c) => c.id.startsWith("forged")).pop();
    if (near && !life.birds) life.birds = { x: near.sx + near.w / 2, y: near.y + 8, p: near.p, n: 4 + (seed % 3), rx: Math.min(70, near.w / 3), ry: 9 };
    if (kind === "drowned" && near) life.wisps = { x: near.sx + near.w / 2, p: near.p, n: 7, col: [176, 255, 204] };   // (the fen's lights at dusk)
    if (water && !life.boats.length) life.boats.push({ x0: W / 2 - side * (60 + r(26) * 60), p: 0.3, ph: r(27) * 6, sail: r(28) < 0.5 ? [244, 238, 224] : [214, 96, 70] }); }
  if (forged && forged.fit && !forged.cards) { const c = cards.find((q) => q.id === forged.fit); if (c && c.w === forged.w && c.h === forged.h) c.a = forged.a; }
  cards.sort((a, b) => a.p - b.p);
  return { kind, water, mist, cards, life, plane: water ? null : mist ? mistMap(seed) : floorMap(R, region, seed, floorO), side };
}
PW.vistaCompose = compose;

/* ------------------------------------------------------------------ the moments */

/* What may happen while the travelers sit (the maker, 4 Dec: "each vista should have an event or a menu of different
 * events. Sometimes nothing will happen at a vista, sometimes something will happen ... at a vista with a volcano, some
 * of the time that volcano will erupt"). Each kind's menu: [id, weight, seconds]; one is drawn by the place's own seed
 * (so a place keeps its moment whenever it is looked at), "nothing" among them; it begins a while after they sit down.
 * PW.vistaMoment: a moment asked for by name, at once (the tools). */
const MOMENTS = {
  caldera: [["nothing", 3], ["eruption", 3, 150], ["steam", 2, 300]],
  castle: [["nothing", 3], ["beacon", 2, 300], ["hawks", 2, 200]],
  tree: [["nothing", 3], ["leaffall", 3, 200], ["lanterns", 2, 420]],
  shroom: [["nothing", 3], ["spores", 3, 320], ["lanterns", 1, 420]],
  mills: [["nothing", 3], ["murmuration", 3, 240]],
  lake: [["nothing", 3], ["regatta", 2, 420], ["swans", 2, 120]],
  harbour: [["nothing", 3], ["ship", 3, 520], ["gulls", 2, 200]],
  stones: [["nothing", 3], ["stonelight", 2, 360], ["ravens", 2, 200]],
  drowned: [["nothing", 3], ["heron", 2, 150], ["swans", 1, 120]],
  ice: [["nothing", 3], ["aurora", 3, 900], ["ravens", 1, 200]],
  cloudsea: [["nothing", 3], ["eagles", 3, 260]],
  mirror: [["nothing", 3], ["flamingos", 3, 360]],
  terraces: [["nothing", 3], ["skylanterns", 3, 420], ["herons", 2, 160]],
  pithead: [["nothing", 3], ["storks", 2, 200], ["murmuration", 2, 240]],
  oxbow: [["nothing", 3], ["murmuration", 2, 240], ["hawks", 2, 200]],
  glade: [["nothing", 3], ["fireflies", 3, 420], ["ravens", 1, 200]],
  clove: [["nothing", 3], ["hawks", 2, 200], ["fireflies", 1, 420]],
  grotto: [["nothing", 3], ["spores", 3, 320], ["lanterns", 1, 420]],
  glacier: [["nothing", 3], ["aurora", 3, 900], ["ravens", 1, 200]],
  storm: [["nothing", 3], ["lightning", 3, 240], ["ravens", 2, 200]],
  glasscity: [["nothing", 3], ["skylanterns", 2, 420], ["flamingos", 2, 360]],
  karstcity: [["nothing", 3], ["skylanterns", 3, 420], ["regatta", 2, 420]],
  hillcity: [["nothing", 3], ["beacon", 2, 300], ["murmuration", 2, 240]],
  skycity: [["nothing", 3], ["eagles", 2, 260], ["skylanterns", 2, 420]],
  canalcity: [["nothing", 3], ["regatta", 2, 420], ["lanterns", 2, 420]],
  lighthouse: [["nothing", 3], ["ship", 3, 520], ["gulls", 2, 200]],
  lavafall: [["nothing", 3], ["surge", 3, 150], ["steam", 2, 300]],
  canyon: [["nothing", 3], ["eagles", 3, 260]],
  orchard: [["nothing", 3], ["murmuration", 3, 240]],
  cataract: [["nothing", 3], ["rainbow", 3, 360], ["swans", 2, 120]],
};
function pickMoment(kind, seed) {
  const list = MOMENTS[kind]; if (!list) return null;
  const want = PW.vistaMoment && list.find((q) => q[0] === PW.vistaMoment), r = new Rng([seed, 4401]);
  const m = want || r.choice(list, list.map((q) => q[1]));
  return m[0] === "nothing" ? null : { id: m[0], dur: m[2], wait: want ? 0 : r.uniform(25, 90), t0: null };
}
const swell = (k, a, b) => sm(0, a, k) * (1 - sm(b, 1, k));   // up quickly, held, down at the end
/* Each moment's drawing: o { E, g, LS, sc, k (0..1 through it), s (seconds into it) }. */
const subj = (sc) => sc.cards.find((q) => q.x != null && !/^(wood|frametree|ledge|bank|shore|range|ashcloud|cliff|spur|sh-?1)$/.test(q.id));   // (the subject's card)
const at = (c, u, v) => [c.x + c.w * u, c.y + c.h * v];
// birds as the vista's own are drawn (a pixel and two wings); col, big: a heron's or a swan's span
const litc = (o, c) => `rgb(${c.map((v, i) => Math.round(clamp(v * o.LS.mult[i] + o.LS.haze[i] * 20, 0, 255)))})`;
// a flock as boids (engine agents.js Flock: separation, alignment, cohesion - the maker 5 Dec: "everything that should be
// simulated is simulated"), kept on the scene by its moment: its home where the moment says - a point over the subject
// they wheel about, or one going across (a skein passing over) - flying in from one side, keeping to their range, carried
// a little by the wind, scattering at the end (or settling: a perch); each bird's wingbeat its own
function boids(o, key, n, home, oo = {}) { const st = o.sc.boids || (o.sc.boids = {}); let f = st[key]; const [hx, hy] = home;
  if (!f || f.s > o.s + 1) { const from = oo.from ?? -1; f = st[key] = { F: new PX.Flock(n, Object.assign({ x: hx + from * 170, y: hy - 15, rx: 50, ry: 12, speed: 10, seed: 4500 + n }, oo)), s: o.s }; }
  f.s = o.s; const F = f.F, dt = Math.min(0.1, o.E.dtLast || 1 / 30); F.o.x = hx; F.o.y = hy;
  const end = o.k > (oo.leave ?? 0.88);
  F.step(dt, { wind: ((o.E.life && o.E.life.U) || 0) * 0.3, flee: end && !oo.perch ? [[hx, hy, 400]] : [], perch: end && oo.perch ? oo.perch : null });
  const col = oo.col || litc(o, [40, 36, 40]), big = oo.big || 0;
  for (const b of F.birds) { if (b.x < -10 || b.x > W + 10) continue; const up = Math.sin(b.ph) > 0, X = o.E.snap(b.x), Y = Math.round(b.y); o.g.fillStyle = col;
    if (oo.dot) { o.g.fillRect(X, Y, 1, 1); continue; }
    o.g.fillRect(X - big, Y, 1 + 2 * big, 1); for (let q = 1; q <= 1 + big * 2; q++) { const dy = up ? -Math.ceil(q / 2) : big ? Math.floor(q / 3) : 0; o.g.fillRect(X - big - q, Y + dy, 1, 1); o.g.fillRect(X + big + q, Y + dy, 1, 1); } } }
// lights rising slowly from a place (sky lanterns at a festival; motes off a mushroom's gills), each its own glow
function rising(o, x0, y0, w, n, col, speed, sway, lv = 1) { const { E, s } = o, F = swell(o.k, 0.12, 0.8);
  for (let i = 0; i < n; i++) { const t0 = hash01(i, 4511) * o.dur * 0.7, age = s - t0; if (age < 0) continue;
    const x = x0 + (hash01(i, 4512) - 0.5) * w + Math.sin(age * 0.3 + i) * sway + (o.E.life.airAt ? o.E.life.airAt(x0) * age * 0.2 : 0), y = y0 - age * speed * (0.7 + 0.6 * hash01(i, 4513));
    if (y < -4) continue; E.emit(E.snap(x), Math.round(y), 1, 1, col, lv * F * (0.6 + 0.4 * Math.sin(s * 2 + i))); } }
// things falling and drifting downwind (leaves taken off a crown by a gust)
function falling(o, x0, y0, w, n, cols, ground) { const { E, g, s } = o, F = swell(o.k, 0.05, 0.6);
  for (let i = 0; i < n * F; i++) { const P = 6 + hash01(i, 4521) * 6, age = (s + hash01(i, 4522) * P) % P, x = x0 + (hash01(i, 4523) - 0.5) * w + age * 9 + Math.sin(age * 2 + i) * 4, y = y0 + age * (ground - y0) / P;
    g.fillStyle = litc(o, cols[i % cols.length]); g.fillRect(E.snap(x), Math.round(y), 1, 1); } }
const MOMENT = {
  // the cone erupting (Wright's Vesuvius, Church's Cotopaxi; photographs of strombolian bursts): the ash column swells and
  // goes dark, bombs thrown up from the crater on their arcs, glowing and fading as they fall, new lava running down the
  // flanks and slowly crusting over, the vent's glow lighting the ash and the land round it, flickering
  eruption(o) {
    const { E, sc, k, s } = o, c = sc.cards.find((q) => q.id === "cone"); if (!c || c.x == null) return;
    const X = c.x + c.crater[0], Y = c.y + c.crater[1], I = swell(k, 0.06, 0.72), hot = [255, 170, 80];
    E.chimneySmoke([[X, Y, 6 + Math.round(5 * I), 17]], 0, o.LS, 1);
    E.world.ash = Math.min(0.6, (E.world.ash || 0) + I * 0.004 * (E.dtLast || 1 / 30));   // (the ash it puts into the air - the haze, the sun's colour through it, the light's split all follow: climate.js airState)
    { const l = [X, Y - 8, [1, 0.45, 0.16], 40 + 50 * I, 1.6 * I * (0.85 + 0.15 * Math.sin(s * 9.3) * Math.sin(s * 3.1))]; l.far = true; E.light(l); }   // (sized where it stands: light.js l.far)
    for (let x = -18; x <= 18; x += 2) E.emit(X + x, Y - 1, 2, 1, hot, 0.5 + 0.6 * I);   // the crater brimming
    if (I > 0.15) for (let i = 0; i < 64; i++) {         // the bombs: each its own period and arc, thrown again and again
      const P = 2.4 + hash01(i, 4410) * 1.8, tau = (s + hash01(i, 4411) * P) % P, vx = (hash01(i, 4412) - 0.5) * 36, vy = 30 + hash01(i, 4413) * 34;
      const x = X + vx * tau, y = Y - 2 - vy * tau + 22 * tau * tau; if (y > Y + 26 + Math.abs(vx * tau) * 0.6) continue;   // (landed on the flank)
      const lv = I * (1 - 0.7 * tau / P) * 1.5, big = hash01(i, 4414) > 0.7; E.emit(E.snap(x), Math.round(y), big ? 2 : 1, big ? 2 : 1, hot, lv);   // (some big: a bomb, the rest lapilli)
      for (let q = 1; q <= 3; q++) E.emit(E.snap(x - vx * 0.04 * q), Math.round(y + (vy - 44 * tau) * 0.04 * q), 1, 1, [236, 96, 40], lv * (0.6 - q * 0.15)); }   // (its trail)
    // (the new lava down the flanks is the crater's flow, its supply raised: vistasim.js, the caldera's life.flows)
  },
  // a fire lit on the castle's high tower (a beacon - news passing from height to height), its smoke, its light by night
  beacon(o) { const c = subj(o.sc); if (!c) return; const { E } = o, I = swell(o.k, 0.08, 0.85), [x, y] = at(c, 0.5, 0.02);
    E.emit(x - 1, y - 2, 3, 2, [255, 180, 80], 1.2 * I); E.emit(x, y - 4, 1, 2, [255, 230, 150], I);
    E.light([x, y - 3, [1, 0.6, 0.25], 30, 0.9 * I]); E.chimneySmoke([[x, y - 4, 2, 7]], 0, o.LS, I); },
  // birds of prey turning slowly high over the subject, two of them
  // birds of prey turning slowly high over the subject, two of them, riding its updraught
  hawks(o) { const c = subj(o.sc); if (!c) return; const [x, y] = at(c, 0.5, 0); boids(o, "hawks", 2, [x, y - 30], { rx: 60, ry: 12, speed: 8, sep: 30, view: 90, coh: 0.02, ali: 0.05, big: 1, col: litc(o, [48, 40, 40]) }); },
  ravens(o) { const c = subj(o.sc); if (!c) return; const [x, y] = at(c, 0.5, 0.1); boids(o, "ravens", 5, [x, y - 14], { rx: 40, ry: 10, speed: 9, sep: 6, view: 30, col: litc(o, [30, 28, 34]) }); },
  eagles(o) { const c = subj(o.sc); if (!c) return; const [x, y] = at(c, 0.5, 0.2); boids(o, "eagles", 3, [x, y - 10], { rx: 80, ry: 14, speed: 7, sep: 30, view: 90, coh: 0.02, ali: 0.05, big: 1, col: litc(o, [60, 46, 40]) }); },
  // a skein passing over (storks, herons, swans): its home going across the view, the birds keeping their places in it
  storks(o) { const c = subj(o.sc); if (!c) return; boids(o, "storks", 4, at(c, -0.3 + 1.6 * o.k, 0.05), { rx: 14, ry: 5, speed: 16, sep: 7, view: 24, ali: 1.4, big: 1, leave: 1, col: litc(o, [236, 232, 226]) }); },
  heron(o) { const c = subj(o.sc); if (!c) return; boids(o, "heron", 1, at(c, 1.3 - 1.6 * o.k, 0.55), { rx: 6, ry: 3, speed: 12, big: 2, leave: 1, from: 1, col: litc(o, [180, 186, 196]) }); },
  herons(o) { const c = subj(o.sc); if (!c) return; boids(o, "herons", 3, at(c, -0.3 + 1.6 * o.k, 0.3), { rx: 10, ry: 4, speed: 14, sep: 6, view: 20, ali: 1.2, big: 1, leave: 1, col: litc(o, [236, 238, 240]) }); },
  swans(o) { const c = subj(o.sc); if (!c) return; boids(o, "swans", 5, at(c, 1.4 - 1.9 * o.k, 0.7), { rx: 16, ry: 4, speed: 16, sep: 6, view: 24, ali: 1.4, big: 1, leave: 1, from: 1, col: litc(o, [246, 246, 244]) }); },
  gulls(o) { const c = subj(o.sc); if (!c) return; const [x, y] = at(c, 0.6, 0.1); boids(o, "gulls", 8, [x, y - 8], { rx: 60, ry: 14, speed: 12, sep: 6, view: 30, col: litc(o, [244, 244, 246]) }); },
  // starlings at evening: a murmuration - many, close, turning together (alignment strong, a short view: the waves
  // through it are each bird answering its seven nearest - Ballerini et al. 2008), roosting in the land at the end
  // (a ribbon that streams and folds: each bird by its seven nearest, the flock's home wandering so the sheet turns over itself)
  murmuration(o) { const c = subj(o.sc); if (!c) return; const [x0, y0] = at(c, 0.5, -0.2), x = x0 + 70 * Math.sin(o.s * 0.23), y = y0 + 12 * Math.sin(o.s * 0.37);
    boids(o, "murmuration", 260, [x, y], { rx: 110, ry: 22, speed: 22, sep: 2.6, view: 24, topo: 7, ali: 3, coh: 0.35, dot: true, leave: 0.8, perch: at(c, 0.5, 0.9), col: litc(o, [34, 30, 36]) }); },
  // a gust taking leaves off the crown, drifting down and away
  leaffall(o) { const c = subj(o.sc); if (!c) return; const R = PW.seasonReg(o.E.world.region, o.E.world.scene[1]); if (!R.fol) return;
    const [x, y] = at(c, 0.5, 0.25); falling(o, x, y, c.w * 0.5, 70, R.fol, c.y + c.h); },
  // lanterns lit in the crown (a festival night): warm points among the leaves, swaying
  lanterns(o) { if (o.LS.night < 0.4) return; const c = subj(o.sc); if (!c) return; const { E } = o, F = swell(o.k, 0.1, 0.9);
    for (let i = 0; i < 16; i++) { const x = c.x + c.w * (0.3 + 0.4 * hash01(i, 4531)), y = c.y + c.h * (0.15 + 0.35 * hash01(i, 4532)) + Math.sin(o.s * 1.3 + i) * 0.6;
      E.emit(E.snap(x), Math.round(y), 1, 1, [255, 196, 110], F * (0.7 + 0.3 * Math.sin(o.s * 3 + i))); }
    E.light([c.x + c.w / 2, c.y + c.h * 0.35, [1, 0.7, 0.4], 50, 0.5 * F]); },
  spores(o) { const c = subj(o.sc); if (!c) return; const [x, y] = at(c, 0.5, 0.3); rising(o, x, y, c.w * 0.6, 60, [220, 255, 200], 3, 6, o.LS.night > 0.3 ? 1 : 0.5); },
  skylanterns(o) { if (o.LS.night < 0.3) return; const c = subj(o.sc); if (!c) return; const [x, y] = at(c, 0.5, 0.75); rising(o, x, y, c.w * 0.5, 40, [255, 190, 110], 2.2, 10, 1.1); },
  stonelight(o) { if (o.LS.night < 0.4) return; const c = subj(o.sc); if (!c) return; const { E } = o, F = swell(o.k, 0.15, 0.85);
    for (let i = 0; i < 9; i++) { const x = c.x + c.w * (0.36 + 0.28 * (i / 8)), y = c.y + c.h * 0.45 + Math.sin(i) * 3; E.emit(E.snap(x), Math.round(y), 1, 3, [160, 220, 255], F * (0.5 + 0.5 * Math.sin(o.s * 0.8 + i))); }
    E.light([c.x + c.w / 2, c.y + c.h * 0.45, [0.6, 0.85, 1], 60, 0.6 * F]); },
  aurora(o) { if (o.LS.night < 0.5) return; o.E.world.events.aurora = 5; },
  // sails: more boats out (a regatta), crossing slowly, each its reflection
  regatta(o) { const { E, g } = o, F = swell(o.k, 0.05, 0.95), y = footOf(0.3) + 1;
    // (each boat sailed by the wind: on a broad reach a dinghy makes about half the wind's speed, each by its own trim -
    // the field spreads out as they go; with no wind they lie becalmed)
    const R = o.sc.regatta || (o.sc.regatta = Array.from({ length: 6 }, (_, i) => ({ x: hash01(i, 4541) * W, eff: 0.35 + 0.25 * hash01(i, 4542) })));
    const U = (E.life && E.life.U) || 0, kpx = 1 / PW.CAM.lens.size(0.3), dt = Math.min(0.1, E.dtLast || 1 / 30);
    for (let i = 0; i < 6; i++) { const b = R[i]; b.x += Math.sign(U || 1) * Math.max(0.2, Math.abs(U)) * b.eff * kpx * dt; b.x = ((b.x + 20) % (W + 40) + W + 40) % (W + 40) - 20;
      const x = b.x, sail = i % 3 ? [244, 238, 224] : [214, 96, 70]; if (F < 0.2) continue;
      g.fillStyle = litc(o, [92, 70, 54]); g.fillRect(E.snap(x) - 3, y + i % 2 * 3, 7, 1); g.fillStyle = litc(o, sail); for (let k = 0; k < 7; k++) g.fillRect(E.snap(x), y + i % 2 * 3 - 1 - k, Math.max(1, 4 - Math.floor(k * 0.6)), 1); } },
  // a tall ship coming in from the sea and turning for the harbour
  ship(o) { const { E, g } = o, y = footOf(0.2), x = W + 60 - (W * 0.7) * sm(0, 0.8, o.k), sail = litc(o, [240, 234, 220]), hull = litc(o, [58, 48, 44]);
    g.fillStyle = hull; g.fillRect(E.snap(x) - 14, y - 2, 28, 3); g.fillRect(E.snap(x) - 12, y + 1, 24, 1);
    g.fillStyle = sail; for (const [mx, mh] of [[-7, 22], [1, 28], [9, 18]]) { g.fillRect(E.snap(x) + mx, y - mh - 2, 1, mh); for (let k = 0; k < mh - 4; k += 5) g.fillRect(E.snap(x) + mx - 4 + (k % 10 ? 1 : 0), y - mh + k, 9 - (k % 10 ? 2 : 0), 4); } },
  // flamingos wading along the shallows, feeding, each its own way (engine agents.js Crowd: wandering a line of the shore)
  flamingos(o) { const { E, g } = o, y = footOf(0.24); let C = o.sc.wade;
    if (!C) { const Gr = new PX.PathGraph(); Gr.polyline(Array.from({ length: 9 }, (_, i) => [W * (0.15 + 0.7 * i / 8), 0]), [], 1); C = o.sc.wade = new PX.Crowd(Gr, { seed: 4551, sepR: 3 });
      for (let i = 0; i < 12; i++) C.add({ speed: 1.2 + 0.6 * hash01(i, 4552), schedule: [[0, 24, "wander"]] }); }
    C.step(Math.min(0.1, E.dtLast || 1 / 30), { hour: 12 }); g.fillStyle = litc(o, [236, 140, 150]);
    for (const a of C.agents) { const X = E.snap(a.x), step = a.moving && Math.floor(o.s * 2 + a.x) % 2;
      g.fillRect(X, y - 6, 2, 2); g.fillRect(X + (a.facing > 0 ? 1 : 0), y - 9, 1, 3); g.fillRect(X + (a.facing > 0 ? 1 : -1), y - 10, 2, 1); g.fillRect(X + (step ? 0 : 1), y - 4, 1, 4); } },
  // fireflies in the low ground after dusk: slow greenish points drifting near the floor, each blinking its own beat
  fireflies(o) { if (o.LS.night < 0.4) return; const { E, s } = o, F = swell(o.k, 0.1, 0.85), y0 = footOf(0.3);
    for (let i = 0; i < 40; i++) { const on = Math.sin(s * (1.5 + hash01(i, 4561)) + i * 2.3); if (on < 0.4) continue;
      const x = (hash01(i, 4562) * W + Math.sin(s * 0.2 + i) * 20) % W, y = y0 - hash01(i, 4563) * 30 + Math.sin(s * 0.3 + i * 1.7) * 4;
      E.emit(E.snap(x), Math.round(y), 1, 1, [200, 255, 140], F * (on - 0.4) * 1.6); } },
  // lightning out of the storm over the moor: now and then a bolt to the ridge, its flash on everything
  lightning(o) { const c = subj(o.sc); if (!c) return; const { E, s } = o, F = swell(o.k, 0.1, 0.85);
    const n = Math.floor(s / 9), ph = s - n * 9, strike = hash01(n, 4571) < 0.6 * F && ph < 0.25; if (!strike) return;
    let x = c.x + c.w * (0.2 + 0.6 * hash01(n, 4572)); const y1 = c.y + c.h * 0.4;
    for (let y = 0; y < y1; y += 2) { x += (hash01(n * 97 + y, 4573) - 0.5) * 5; E.emit(E.snap(x), y, 1, 2, [240, 244, 255], 1.4); }
    E.light([x, y1 * 0.5, [0.85, 0.9, 1], 200, 2.5 * (1 - ph * 4)]); o.sc.strikeAt = [x, y1]; o.sc.strikeT = E.t; },   // (where it struck: the birds and the townsfolk scatter from it - vistasim.js)
  // the lava fall surging: the fall swells, gobbets thrown from its lip, steam bursting off the pool
  surge(o) { const c = subj(o.sc); if (!c || !c.vent) return; const { E, s } = o, I = swell(o.k, 0.08, 0.75), X = c.x + c.vent[0], Y = c.y + c.vent[1];
    E.chimneySmoke([[X, Y, 3 + Math.round(3 * I), 31]], 0, o.LS, 0.9, "steam"); E.light([X, Y - 20, [1, 0.45, 0.16], 40 + 30 * I, 1.2 * I]);
    for (let i = 0; i < 24; i++) { const P = 2 + hash01(i, 4581) * 1.5, tau = (s + hash01(i, 4582) * P) % P, vx = (hash01(i, 4583) - 0.5) * 30, vy = 16 + hash01(i, 4584) * 20;
      const y = Y - vy * tau + 24 * tau * tau; if (y > Y + 2) continue; E.emit(E.snap(X + vx * tau), Math.round(y), 1, 1, [255, 170, 80], I * 1.2); } },
  // a rainbow in the fall's spray: the sun behind the watcher, a bow standing in the mist (red outside, violet in)
  rainbow(o) { const c = subj(o.sc); if (!c || !o.LS.sunL || o.LS.night > 0.2) return; const { g, E } = o, F = swell(o.k, 0.15, 0.8) * 0.45;
    const cx = c.x + c.w / 2, cy = c.y + c.h + 30, R0 = c.w * 0.32, bands = [[255, 80, 60], [255, 170, 60], [250, 240, 100], [120, 220, 110], [90, 150, 255], [150, 100, 220]];
    bands.forEach((b, i) => { g.fillStyle = `rgba(${b},${F.toFixed(2)})`; const Rr = R0 - i * 2;
      for (let a = 0; a < 140; a++) { const an = Math.PI * (1 + a / 140); const x = cx + Math.cos(an) * Rr, y = cy + Math.sin(an) * Rr * 0.9; if (y < c.y + c.h - 2) g.fillRect(E.snap(x), Math.round(y), 2, 2); } }); },
  // steam: the ground round the cone breathing - white plumes from vents at its foot and from the lake's edge, rising
  // and leaning with the wind (the same steam as the hot springs')
  steam(o) {
    const { E, sc, k } = o, c = sc.cards.find((q) => q.id === "cone") || subj(sc); if (!c || c.x == null) return;
    const I = swell(k, 0.15, 0.7), vents = [];
    for (let i = 0; i < 5; i++) vents.push([c.x + c.w * (0.2 + 0.6 * hash01(i, 4430)), c.y + c.h - 2 - hash01(i, 4431) * 6, 3, i * 31]);
    E.chimneySmoke(vents, 0, o.LS, 0.9 * I, "steam");
  },
};

/* ------------------------------------------------------------------ the place itself */

/* Started by the engine as the place comes near (well before, so that everything in it comes in from the right at its
 * own pace: nothing appears); the travelers stop and sit there (world.js); it ends when the last of it has gone by. */
const vista = { id: "vista", name: "A view opens", tier: "arc", regions: null, dur: 7200, layer: "skyfar",
  when: () => false,
  init(e, E) {
    const w = E.world, un = w.camXf * NEAR, sp = E.pendingVista || { a: un + W + 60 + PW.VISTA.lead, b: un + W + 60 + PW.VISTA.lead + PW.VISTA.len, key: "x" + Math.round(w.camXf), seed: w.seed };
    E.pendingVista = null; e.key = sp.key; e.a = sp.a; e.b = sp.b; e.seed = sp.seed >>> 0; e.camSit = ((sp.a + sp.b) / 2 - SIT_X) / NEAR;
    e.scene = compose(w.region, w.scene[1], e.seed, PW.vistaKind || sp.kind || null, (e.camSit * NEAR + W / 2) / VQ); w.vistaKey = e.key; w.vistaKind = e.scene.kind;
    const d0 = e.camSit - w.camXf;
    // nothing appears: a card that would already be in view at its own pace comes at the pace that brings it in from the right
    for (const c of e.scene.cards) if (d0 > 0 && c.sx + d0 * c.p < W + 4) { c.p = Math.min(0.5, (W + 4 - c.sx) / d0); }
    e.trail = Math.max(...e.scene.cards.map((c) => (c.sx + c.w + 20) / c.p), (MID[1] + 20) / 0.25);
    e.moment = pickMoment(e.scene.kind, e.seed);   // (what will happen while they sit, if anything)
    if (PW.vistaSim) PW.vistaSim.start(e, E);       // its townsfolk, birds and flows (vistasim.js)
  },
  draw(e, E, LS) {
    const w = E.world, g = E.g, d = w.camXf - e.camSit, un = w.camXf * NEAR, sc = e.scene;
    const near = [e.a - un, e.b - un], mid = [MID[0] - d * 0.25, MID[1] - d * 0.25];
    if (d > e.trail || w.prev) { w.vistaMid = null; w.vistaKey = null; w.vistaKind = null; return false; }      // gone by
    w.vistaMid = (near[0] + near[1]) / 2;                // where the clearing's middle is on screen (world.js stops them there)
    const [a, b] = mid, x0 = Math.max(0, a), x1 = Math.min(W, b), open = x1 > x0, yTop = Math.round(HORIZON) - 8, t = E.t;
    const rowPar = (y) => NEAR / ((A - HORIZON) / Math.max(0.6, y - HORIZON + 0.5));   // the pace of the ground plane's row y (a row at depth Z moves at PAR.near / Z: the water's rate below)
    const P = PW.lightParams(LS, hazeOf(LS, 0.21), false), lit = (c) => `rgb(${c.map((v, i) => Math.round(clamp(v * P.m[i] + P.z[i], 0, 255)))})`;
    if (open && sc.plane) {
      // the valley floor on the one ground plane (the road's and the sea's): a row at depth Z moves at PAR.near / Z of
      // the road's pace and shows Z times as much of the world as at the near trees' foot (1 texel = 2 px there)
      const img = E.sprite("vistafloor|" + e.key, sc.plane, LS, sc.mist ? 0.12 : hazeOf(LS, 0.4)), Cn = un + W / 2 + (sc.mist ? t * 1.2 : 0), q = VQ;   // (the cloud drifts, slowly)
      // (its top ragged, a few rows lower or higher by place: at one row across the gap it cut the far hills' feet with a
      // ruler line - the critic's pale slab with ruler edges, Mycelium)
      // (across the whole width, not the opening alone: it is the one ground plane, and the middle land - drawn after it -
      // stands in front of it wherever there is land; cut to the opening, its ends stood in the air as a table where the
      // land beside the opening was low - the great tree, 11 Dec)
      g.save(); g.beginPath(); for (let cx = 0; cx < W; cx += 3) { const wx = Math.floor((cx + w.camXf * 0.08) / 3);   // (fixed to the far land, moving at its pace)
        g.rect(cx, yTop + 2 + Math.round(PW.fbm1(wx / 9, 6101, 2) * 6 + PW.hash01(wx, 6102) * 1.5), 3, H); } g.clip();
      for (let y = yTop; y < A; y++) {
        const Z = (A - HORIZON) / Math.max(0.6, y - HORIZON + 0.5);
        const dd = Math.min(VMD - 1, Math.floor((1 - 1 / Math.max(1, Z)) * VMD * 1.02)), sw = Math.min(VMW - 2, W * Z / q);
        const sx = ((((Cn - W / 2 * Z) / q) % VMW) + VMW) % VMW, w1 = Math.min(sw, VMW - sx), dw1 = W * w1 / sw;
        E.gbPar = rowPar(y); g.drawImage(img, sx, dd, w1, 1, 0, y, dw1, 1);   // (each row into the G-buffer at its own depth's pace, as the cards are: the lamps, the mist and the mirrors meet the floor where it lies)
        if (w1 < sw) g.drawImage(img, 0, dd, sw - w1, 1, dw1, y, W - dw1, 1);
      }
      E.gbPar = null;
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
    const R = PW.seasonReg(w.region, w.scene[1]), body = sc.water && (sc.water.ice ? [214, 228, 244] : sc.water.tint ? mixc(sc.water.tint, R.far, 0.25) : sc.water.still ? mixc(R.far, [150, 190, 210], 0.6) : R.sea || mixc(R.far, [60, 110, 150], 0.6)).map((v, i) => v * P.m[i] + P.z[i]);
    const waterAt = () => body.map((v) => Math.round(clamp(v, 0, 255)));
    const mixIn = (c, y, k) => { const wv = waterAt(y); return `rgb(${c.map((v, i) => Math.round(clamp(v * P.m[i] + P.z[i], 0, 255) * k + wv[i] * (1 - k)))})`; };
    if (open && sc.water && !(PW.off && PW.off.has("vistawater"))) {
      E.gbFace = E.gb ? (sc.water.ice ? E.gb.ICE : E.gb.WATER) : null;   // (water or ice to the G-buffer: it mirrors what stands in and beyond it by its gloss, reflect.js)
      for (let y = yW; y < A; y++) { g.fillStyle = `rgb(${waterAt(y)})`; E.gbPar = rowPar(y); g.fillRect(x0, y, x1 - x0, 1); }   // (each row at its own depth, as the floor's)
      E.gbFace = null; E.gbPar = null;
      if (sc.water.ice) {                                // snow lying on the ice in long windblown drifts, fixed where they lie (each row at its own depth's pace)
        g.fillStyle = lit([244, 247, 252]); const Cn = un + W / 2;
        for (let y = yW + 2; y < A; y++) { const Z = (A - HORIZON) / (y - HORIZON + 0.5), cell = 90, X0 = Cn - W / 2 * Z;
          E.gbPar = rowPar(y);
          for (let c = Math.floor(X0 / cell); c * cell < X0 + W * Z; c++) { if (hash01(c * 131 + y * 7, e.seed % 977) < 0.8) continue;
            const xs = (c * cell + hash01(c, y) * cell - X0) / Z, xa = Math.max(x0, E.snap(xs)), xb = Math.min(x1, E.snap(xs + (30 + hash01(c, y + 5) * 70) / Z));
            if (xb > xa) g.fillRect(xa, y, xb - xa, 1); } }
        E.gbPar = null;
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
      for (const bt of sc.life.boats) if ((!bt.ag || Math.abs(bt.ag.v) > 0.05) && hash01(pw.fr * 7 + Math.round(bt.ph * 100), 61) < (E.dtLast || 0.033) * 2) pw.poke(E.snap(bt.x0 - d * bt.p + (bt.ag ? bt.ag.x : 0)) - 3, footOf(bt.p) + 3, 0.35);   // the sail's wake
      vf = pw;
    }
    // the cards, far to near, each at its own pace; on a lake each one mirrored below its foot, the image broken by
    // the water's slow movement (row by row, a pixel either way)
    for (const c of sc.cards) {
      const x = c.sx - d * c.p; c.x = x; if (x > W || x + c.w < 0) continue;
      const hz = hazeOf(LS, c.p), s = E.sprite("vista|" + e.key + "|" + c.id, c.a, LS, hz, false, c.land), xs = E.snap(x), foot = c.y + c.h;
      // (on the water each card is mirrored about its foot as every mirror shows what stands on it: reflect.js)
      // (into the G-buffer at its own pace, not the far layer's: the lamps, the mist and the fog, the mirrors, the lava's own
      // light all meet it where it stands - recorded at the far layer's, a cone's lava lit nothing a light's reach behind it)
      // (a card's lying rows - c.flat: from that row of it to its foot, a lake, a drain, a pool on the floor - each at its own
      // depth as the floor's rows are: PW.flatPar; the rest stands at the card's one depth)
      const fl = c.flat == null ? c.h : Math.max(0, c.flat);
      E.gbPar = c.p; if (fl > 0) g.drawImage(s, 0, 0, c.w, fl, xs, c.y, c.w, fl);
      for (let v = fl; v < c.h; v++) { E.gbPar = PW.flatPar(c, c.y + v); g.drawImage(s, 0, v, c.w, 1, xs, c.y + v, c.w, 1); }
      E.gbPar = null;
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
      // the boats: each its own errands on the water (engine agents.js's way: a goal, steering, a day's schedule) - out from
      // its berth after its own hour in the morning, sailing to a point on the water and lying there a while, then another,
      // as fast as the wind lets it; home to its berth by its own hour in the evening, its sail stowed for the night
      const hr = w.hour ? w.hour() : 12, windU = E.life && E.life.U ? E.life.U : 3, dtb = Math.min(0.1, E.dtLast || 1 / 30);
      for (const bt of sc.life.boats) {
        const B = bt.ag || (bt.ag = { x: Math.sin(bt.ph) * 30, v: 0, goal: 0, wait: 0, r: PX.rnd(Math.round(bt.ph * 1e4) + 7) }), out = hr >= 6.5 + bt.ph * 0.25 && hr < 18 + bt.ph * 0.3;
        const vmax = 0.25 + Math.min(1.2, windU * 0.12);                 // (px a second: as fast as a cloud in a light air, a few times that in a breeze)
        if (!out) B.goal = 0; else if (B.wait > 0) B.wait -= dtb; else if (Math.abs(B.goal - B.x) < 1) { B.goal = (B.r() * 2 - 1) * 70; B.wait = 20 + B.r() * 60; }
        const want = Math.max(-vmax, Math.min(vmax, (B.goal - B.x) * 0.08)); B.v += (want - B.v) * Math.min(1, dtb * 0.4); B.x += B.v * dtb;   // (arrive: slowing in to its goal, a boat's slow turn of speed)
        if (Math.abs(B.v) > 0.02) B.face = B.v >= 0 ? 1 : -1;
        const moored = !out && Math.abs(B.x) < 2;
        const bx = E.snap(bt.x0 - d * bt.p + B.x), by = footOf(bt.p) + 2;
        if (bt.rig && PW.propReady && PW.propReady("sea-" + bt.rig)) {   // a rigged boat (the harbour's), heading the way it is moving
          PW.blitProp(E, `sea-${bt.rig}${(B.face || 1) > 0 ? "" : "-l"}`, bx, by + 1, LS, { haze: hazeOf(LS, bt.p), shadow: false }); continue; }
        g.fillStyle = lit([92, 70, 54]); g.fillRect(bx - 3, by, 7, 1); g.fillRect(bx - 2, by + 1, 5, 1);
        if (!moored) { g.fillStyle = lit(bt.sail); for (let k = 0; k < 6; k++) g.fillRect((B.face || 1) > 0 ? bx : bx - Math.max(1, 4 - Math.floor(k * 0.7)) + 1, by - 1 - k, Math.max(1, 4 - Math.floor(k * 0.7)), 1); }
        g.fillStyle = lit([70, 56, 46]); g.fillRect(bx - 1, by - 7, 1, 7);
        if (!moored) for (let k = 0; k < 4; k++) { g.fillStyle = mixIn(bt.sail, by + 2 + k, 0.4);
          g.fillRect(bx + (Math.sin(t * 0.7 + k) > 0.5 ? 1 : 0), by + 2 + k, Math.max(1, 4 - k), 1); }   // its reflection, mixed into the water
      }
      g.restore();
    }
    // the mountain's plume, in the one air; water coming down the fall (small bright dashes slipping down it); lights over
    // the fen's water after dusk, wandering slowly, each with its gleam on the water below
    const mo = e.moment; if (mo && mo.t0 == null && d > -3) mo.t0 = t + mo.wait;   // (it begins a while after they have sat down)
    const live = mo && mo.t0 != null && t >= mo.t0 && t < mo.t0 + mo.dur;
    if (sc.life.plume && !(live && mo.id === "eruption")) { const pl = sc.life.plume; E.chimneySmoke([[pl.x, pl.card.y + pl.y, pl.size || 5]], pl.card.x, LS, 1); }
    if (live) MOMENT[mo.id]({ E, g, LS, sc, k: (t - mo.t0) / mo.dur, s: t - mo.t0, dur: mo.dur });
    if (sc.life.steamAt && sc.life.steamAt.x != null && sc.life.steamAt.vent) { const c = sc.life.steamAt; E.chimneySmoke([[c.x + c.vent[0], c.y + c.vent[1], 3, 11]], 0, LS, 0.7, "steam"); }   // (the lava's pool always steaming)
    if (sc.life.lamp && sc.life.lamp.beam && LS.night > 0.4) { const c = sc.life.lamp, [bx, by] = c.beam, a = Math.cos(t * 0.6), X = c.x + bx, Y = c.y + by;   // the light's beam sweeping round: seen side on, a ray going out and back
      for (let q = 4; q < 150; q += 2) E.emit(E.snap(X + a * q), Math.round(Y + q * 0.02), 2, 1, [255, 240, 190], 0.5 * (1 - q / 150) * Math.abs(a)); }
    const wz = sc.life.wisps, wk = wz ? clamp(LS.night * 2 - 0.3, 0, 1) : 0;
    if (wk > 0 && open) { g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, H); g.clip(); const fy = footOf(wz.p);
      for (let k = 0; k < wz.n; k++) { const sl = 0.5 + 0.5 * Math.sin(t * (0.05 + 0.02 * hash01(k, 7)) + k * 2.4), x = E.snap(wz.x - d * wz.p + (hash01(k, 8) - 0.5) * 170 + Math.sin(t * 0.021 + k * 1.9) * 16), y = Math.round(fy - 4 - hash01(k, 9) * 12 - Math.sin(t * 0.034 + k) * 3);
        const b = wk * (0.35 + 0.65 * sl); if (b < 0.15) continue;   // each a glowing body (its own light: the glow), its gleam on the water below
        g.fillStyle = PW.glowCss(wz.col.map((v) => v * b), LS); g.fillRect(x, y, 1, 1); E.fx.glow.draw(g, x * 2 + 1, y * 2 + 1, 6, wz.col, b * 0.8); }   // (its gleam on the water below: a light's, drawn out by the mirror - reflect.js)
      g.restore(); }
    // smoke from a chimney or two, rising slowly and leaning with the wind; birds turning over the subject
    if (LS.night <= 0.6) E.chimneySmoke(sc.life.smoke.map((sm, i) => [sm.card.x + sm.x, sm.card.y + sm.y, 1, i * 37]), 0, LS, 0.75);   // (the same threads as every chimney's)
    // the townsfolk, the birds and what flows (vistasim.js: the engine's agents and flow, the moment as their state)
    if (PW.vistaSim) { const cone = live && mo.id === "eruption" ? sc.cards.find((q) => q.id === "cone") : null;
      const struck = sc.strikeAt && t - sc.strikeT < 3 ? sc.strikeAt : null;   // (a lightning strike these last seconds)
      PW.vistaSim.frame(e, E, LS, { live: live ? mo.id : null, k: live ? (t - mo.t0) / mo.dur : 0, d, at: cone && cone.x != null ? [cone.x + cone.crater[0], cone.y + cone.crater[1]] : struck }); }
    return true;
  } };
PW.CATALOG.push(vista);
})(typeof self !== "undefined" ? self : globalThis);
