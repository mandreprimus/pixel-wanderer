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
const NEAR = PW.PAR.near, A = G0 + 2, LOW = A + 23;   // (A: the row at the near trees' feet; LOW: the valley floor and its water go on under the road's own land to here, so nothing shows between)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
/* The one ground plane: the row a thing at pace p stands on, and how hazed it is. */
const footOf = (p) => Math.round(HORIZON + (A - HORIZON) * p / NEAR);
/* The row where a thing of pace p floats on a view's water, seen from the height that view is seen from. */
const afloat = (sc, p) => Math.round(HORIZON + ((sc.water && sc.water.eye) || PW.OVERLOOK) * PW.CAM.F / PW.CAM.dist(p));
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
      // and its cover in clumps (a hill under greenery reads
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
/* Rock in blocks (not upright buttress stripes; references: Sea of Stars'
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

/* ------------------------------------------------------------------ the compositions */

/* A facet of rock, ice or glass: lit to the right of its edge, shaded to the left (as crag's faces are). */
const facet = (L, x, y, col, face, ny = -0.3, k = 1) => L.facetPx(x, y, PW.ramp(col, (face > 0 ? 1.1 : 0.66) * k), face * 0.55, face > 0 ? 1 : 1 / 0.6, face > 0 ? 0.6 : 1, ny);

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
      // snow lying in the gullies below the cap, in streaks down them (o.gullies: Skyreach's peaks - strata read as
      // stripes; snow keeps to the gullies where the wind cannot reach it)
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
/* Each region has its own view (each place its own vista; no two share a subject). */
/* The pace of screen row Y of a card's lying rows (c.flat: its first lying row; c.flatFar: the pace of what its far edge meets).
 * On a level surface a row's pace goes linearly with the row (1/Z is linear down the picture): from the card's own pace at
 * its foot back to flatFar at its first lying row - or, without flatFar, by the level of its foot, to the horizon. */
PW.flatPar = (c, Y) => { const foot = c.y + c.h - 0.5, top = c.y + c.flat + 0.5;
  if (c.flatFar != null) return c.flatFar + (c.p - c.flatFar) * clamp((Y + 0.5 - top) / Math.max(1, foot - top), 0, 1);
  return c.p * Math.max(0.3, Y + 0.5 - HORIZON) / Math.max(0.3, foot - HORIZON); };
const mkCard = (id, w, h, p, sx, draw, o = {}) => {
  const L = new PW.Layer(w, h); L.liveOK = true; const r = draw(L) || {}, a = L.arrays(); if (L.anim) a.anim = L.anim;
  if (L.glints) a.glints = L.glints;                    // a crystal's tips glint on a card as they do in the land (engine.glints)
  return Object.assign({ id, a, w, h, p, sx, y: (o.foot ?? footOf(p)) - h + 1, land: true }, o, r);
};

/* True size (nothing stretched: everything the correct size for a
 * person like the wanderers to enter): art pixels a metre at pace p, by the one lens (camera.js CAM.lens) - a thing is
 * made bigger by standing nearer or having more storeys, never by drawing it larger than it is. */
const pxm = (p) => 1 / PW.CAM.lens.size(p);
/* A window near enough to see into (this close up, a black window does not work: one
 * expects something happening in there, and glass is shiny): its glass - dark by day, a lamp by night ("lamp") - with
 * the sky caught in its upper panes (glossy glass), a glint off some, curtains drawn back in some, a box of flowers on some
 * sills; each window its own by its dice. */
const CURTAINS = [[222, 210, 190], [176, 70, 60], [96, 120, 90], [210, 190, 120], [120, 100, 150], [236, 232, 222]];
/* A shop's front on a town house's ground floor: a wide window with its goods, its door, a striped awning over it and a
 * sign board (little storefronts, awnings at the first floor). */
const AWNINGS = [[176, 52, 48], [52, 96, 150], [70, 120, 80], [200, 150, 60], [130, 70, 120]];
/* A windmill (homes.js, in the round) at k px a metre, its sails turning live (stage.js "mill"). */
function windmill(L, x, gy, k, seed) { const m = PW.homeModel("windmill", seed), size = k * 1.35, yaw = 0.35; PW.home(L, x, gy, "windmill", { size, yaw, seed });
  L.live(["mill", Math.round(x + m.hub[2] * Math.sin(yaw) * size), Math.round(gy - m.hub[1] * size), hash01(seed, 7) * Math.PI, Math.max(4, Math.round(8.4 * size))]); }
/* A floating island: a flat crown of grass, its underside rock tapering to a point, roots and stones hanging from it. */
function isle(L, cx, cy, w, h, grass, rock, seed) {
  for (let x = Math.round(cx - w / 2); x <= Math.round(cx + w / 2); x++) { const u = (x - cx) / (w / 2), tp = cy - 3 * (1 - u * u) - PW.fbm1(x / 7, seed, 2) * 2, dn = cy + h * Math.pow(Math.max(0, 1 - Math.abs(u)), 1.4) * (0.7 + 0.5 * PW.fbm1(x / 9, seed + 1, 2));
    for (let y = Math.ceil(tp); y <= dn; y++) { const k = y - tp;
      if (k < 3) { L.cn = true; L.cnx = u * 0.4; L.cny = -0.8; L.px(x, y, k < 1 ? PW.ramp(grass, 1.1) : grass); L.cn = false; }
      else facet(L, x, y, rock, u > -0.1 + 0.2 * PW.fbm1(y / 5, seed + 2, 1) ? 1 : -1, -0.2, 1 - 0.15 * (k / (dn - tp + 1))); } }
}
/* The whole view for one place: { kind, water, cards (far to near), life }. Made once, as the place comes near. */
/* What each painter's shapes are made of (every pixel has an XYZ location
 * and an X and Y tilt and a material; nothing dead): the least said about every pixel it draws (Layer.madeOf) - a leaf,
 * a glossy pane or an explicit material inside it says more and wins. The land's cover by the country's soil
 * (land.js soilOf): bare ash, salt or sand where nothing grows, else the green that does; snow over all when it lies. */
let LAND_MAT = "grass";
const madeOfP = (f, mat) => function (L, ...a) { return L.madeOf(typeof mat === "function" ? mat(L, ...a) : mat, () => f.call(this, L, ...a)); };
 massif = madeOfP(massif, "stone");

land = madeOfP(land, () => LAND_MAT);
isle = madeOfP(isle, "stone");
windmill = madeOfP(windmill, "plaster");

// a house: its walls by its style (brick along the canals, glass in the glass city, else plaster and stucco); its roof,
// door and windows their own (inside building)

function compose(region, season, seed, kindWanted) {
  // the land as it lies now (the scene's season with its phase: snow lying, leaves turning - the vista made from the bare
  // season stood summer green beside the snowy road: the ice vista's green strip)
  const R = PW.seasonReg(region, season), r = (k) => hash01(seed * 13 + k, 1700);
  season = PW.parseLand ? PW.parseLand(season).season : season;
  const kind = kindWanted || PW.subjectOf(region),   // (land.js: what stands out most in this land)
    side = r(2) < 0.5 ? -1 : 1;      // side: where the subject stands (left or right of the middle)
  const landCol = R.snow ? [226, 232, 242] : R.mid, grass = R.snow ? [236, 240, 248] : R.grass, rock = R.stone || mixc(R.dirt, [132, 126, 130], 0.6);
  const roofs = PW.roofsOf(region) || [[176, 74, 52], [150, 96, 70], [120, 110, 120]];
  { const so = PW.soilOf ? PW.soilOf(region) : null; LAND_MAT = R.snow ? "snow" : ["ash", "salt", "sand"].includes(so) ? so : "grass"; }   // (what the land's cover is made of: madeOfP)   // (land.js: what the land gives to build with)
  const cards = [], life = { smoke: [], birds: null, boats: [] };
  if (kind === "mirror" || kind === "glasscity") life.waders = { kind: "flamingo", n: 14 + Math.floor(26 * r(29)), x: W * (0.2 + 0.6 * r(30)) };   // (the salt lakes' flamingos, feeding in the shallows in a loose flock)
  const water = { caldera: { refl: 0.5 }, oxbow: { refl: 0.6 }, cataract: { refl: 0.45 }, lake: { refl: 0.5 }, canalcity: { refl: 0.55 }, glacier: { refl: 0.5 }, glasscity: { refl: 0.85, still: true }, karstcity: { refl: 0.5 },
    lighthouse: { refl: 0.5 }, harbour: { refl: 0.55 }, drowned: { refl: 0.5 }, ice: { refl: R.snow || R.frozen ? 0.3 : 0.6, ice: !!(R.snow || R.frozen) },   // (frozen when the land is: a frozen lake beside summer grass broke the place's own rules)
    mirror: { refl: 0.85, still: true } }[kind] || null;
  // (a land with hot springs colours its lakes as its ponds: the caldera's pond was mineral blue beside a plain lake -
  // a mineralized lake kept consistent)
  if (water && !water.ice && PW.hotSpring && PW.hotSpring(region)) water.tint = PW.hotSpring(region);
  if (water) water.eye = PW.AFAR[kind] ? PW.planOf(kind, 0).eye : PW.OVERLOOK;   // (how high over it the road runs, m)
  // what each card is made of where its painters do not say (step 0: every pixel a material) - by the vista and the card's
  // name (its number dropped: row3 is a row): the land's cover, the rock, the ice, the falling water, the lava
  const CARD_MAT = { "caldera/cone": "stone", "lavafall/columns": "stone", "lavafall/lavalake": "lava",
    "harbour/isle": "stone", "harbour/headland": "stone", "harbour/moorings": "wood" };
  const add = (id, w, h, p, sx, draw, o) => { const m = CARD_MAT[kind + "/" + id.replace(/\d+$/, "")], dr = m ? (L) => L.madeOf(m, () => draw(L)) : draw;
    const c = mkCard(id, w, h, p, Math.round(sx), dr, o); cards.push(c);
    for (const [x, y] of c.smokeAt || []) life.smoke.push({ card: c, x, y });
    for (const pa of c.paths || []) if (pa.pts && pa.pts.length > 1) (life.walk || (life.walk = [])).push(Object.assign({ card: c }, pa)); return c; };

  // No framing cards (a card pasted in front looks the same on every
  // vista): each vista's own land,
  // trees and buildings, nearest at its edges, frame it.
  const far = -side;
  const hx = W / 2 + side * (70 + r(20) * 40);          // where the subject stands at the sit: a third of the way in, not the middle
  // (a sea has no far shore: drawing one stacks sea, shore line, water and beach in bands -
  // shores don't stack so)
  if (water && !["harbour", "lighthouse"].includes(kind)) add("shore", 1500, 9, PW.CAM.par(PW.CAM.F * water.eye / 2), -500, (L) => {  // the far shore: a line of low land at the water's end, as far off as its foot, two rows under the horizon, says it is
    const dark = R.snow ? [150, 160, 176] : PW.ramp(R.fol ? R.fol[0] : R.mid, 0.8);
    land(L, (x) => 9 - 2.5 - 5 * PW.fbm1(x / 60, seed + 800, 3) - 1.5 * PW.fbm1(x / 7, seed + 801, 2), dark, seed + 10);
  }, { foot: Math.round(HORIZON) + 2 });

  if (PW.AFAR[kind] && kind !== "harbour" && kind !== "cataract") {       // a place drawn whole from its plan (fartown.js)
    const P = PW.planOf(kind, 0), p = PW.CAM.par(PW.shoreOf(P)), w = P.wide, FOOT = Math.ceil(HORIZON + P.eye * PW.CAM.F / P.near) + 1, h = FOOT - 9, flip = -side, eye = { x0: w / 2, hy: HORIZON - (FOOT - h + 1), E: P.eye, flip };
    const c = add(kind, w, h, p, hx - w / 2, () => {}, { foot: FOOT, later: ["fartown", kind, Math.floor(r(21) * 40), eye, w, h, region, season, seed] });
    for (const way of PW.waysSeen(P, eye, w, h)) (life.walk || (life.walk = [])).push(Object.assign({ card: c }, way));   // (its people, on its ways)
    if (P.wisps) life.wisps = { x: hx, p, n: 7, col: P.wisps };   // (lights drifting over it at dusk)
    if (P.beam) { const [x, z, high] = P.beam, k = PW.CAM.F / z; c.beam = [Math.round(w / 2 + x * k * flip), Math.round(eye.hy + (eye.E - high) * k)]; life.lamp = c; }   // (a light turning on it)
    if (P.fall) { const [x, z, high, wide] = P.fall, k = PW.CAM.F / z; c.fall = [Math.round(w / 2 + x * k * flip), Math.round(eye.hy + (eye.E - high) * k), h - 2, Math.max(3, Math.round(wide * k))]; life.fall = { card: c }; }   // (a river going over an edge of it)
    const seen = (x, z) => { const k = PW.CAM.F / z; return [Math.round(w / 2 + x * k * flip), Math.round(eye.hy + (eye.E - P.hill(x, z)) * k)]; };   // (where a place of it shows on its card)
    if (P.vents) { const V = P.vents, src = V.at.map(([x, z]) => seen(x, z)).map(([x, y]) => [x, y + 1]), us = src.map((q) => q[0]), wide = V.reach * PW.CAM.F / V.at[0][1];   // (molten rock comes out of it, and runs where the ground takes it: vistasim.js)
      life.flows = [{ card: c, kind: "lava", T: V.T, src, cell: [V.cell, V.cell], spin: V.spin, win: [Math.max(0, Math.round(Math.min(...us) - wide)), 0, Math.min(w, Math.round(Math.max(...us) + wide)), h], rate: (q) => V.rate + (q.live === V.when ? V.more * Math.min(1, 6 * q.k, 6 * (1 - q.k)) : 0) }];
      if (P.lavalake) { const row = (z) => Math.round(HORIZON + P.eye * PW.CAM.F / z), lf = row(PW.CAM.dist(0.26)), lh = lf - row(V.at[0][1]) + 3, lk = add("lavalake", w, lh, 0.26, hx - w / 2, (L) => {   // (the lake it falls into: its skin of crust, whose plates and cracks are lavalake.js's; lying, each row at its own depth, its far shore the wall's foot)
          L.material("stone", () => L.faced([0, -0.9], () => { for (let x = 0; x < w; x++) for (let y = 1 + Math.round(2 * PW.fbm1(x / 40, seed + 1940, 2)); y < lh; y++) L.px(x, y, [62, 46, 50]); })); }, { foot: lf, flat: 0, flatFar: p });
        life.lake = { card: lk, ups: [[0.2, 0.55, 40], [0.86, 0.35, 30], [0.12, 0.7, 25], [0.9, 0.5, 25]].map(([u, v, q]) => [Math.round(w * u), Math.round(lh * v), q]) };   // (where it wells up of itself, m2/s of new surface; and where the fall pours in)
        life.steam = { card: c, x: Math.round((Math.min(...us) + Math.max(...us)) / 2), y: h - 4 }; } }
    if (P.plume) { const [x, y] = seen(...P.plume); life.plume = { card: c, x, y, size: 3 }; }   // (its smoke)
    if (P.birds) life.birds = { x: hx, y: HORIZON - P.birds * 2, p, n: 5, rx: 50, ry: 9 };
    if (kind === "lake") life.boats.push({ x0: W / 2 - side * (60 + r(26) * 60), p: 0.17, ph: r(27) * 6, rig: PW.RIGS[Math.floor(r(28) * 6)] });
  } else if (kind === "harbour") {                      // Tidewatch: the steep coast's town across its bay, seen from the high path: towns.js "rockharbour", one plan drawn as it lies
    const p = 0.3, flip = -side, FOOT = 199, w = 760, h = 160, x0 = flip > 0 ? 470 : w - 470, eye = { x0, hy: HORIZON - (FOOT - h + 1), E: PW.OVERLOOK, flip };
    const cr = add("headland", w, h, p, W / 2 - x0, () => {}, { foot: FOOT, later: ["fartown", "rockharbour", Math.floor(r(21) * 40), eye, w, h, region, season, seed] }), hx0 = W / 2 - flip * 55;
    const mw = 230, mh = 26;                             // the moorings: boats along the quay, sails stowed; two houseboats among them
    add("moorings", mw, mh, 0.31, hx0 - mw / 2, (L) => {
      const smoke = [], n = 7, h0 = Math.floor(r(31) * n), hb = [h0, (h0 + 3) % n];
      for (let k = 0; k < n; k++) { const x = Math.round(16 + k * (mw - 32) / (n - 1) + (r(40 + k) - 0.5) * 8);
        if (hb.includes(k)) smoke.push(PW.houseboat(L, x, mh - 2, 1.1, Math.floor(r(50 + k) * 12)));
        else PW.sailboat(L, x, mh - 2, PW.RIGS[Math.floor(r(60 + k) * 6)], 1.5, r(70 + k) < 0.5 ? 1 : -1, true); }
      return { smokeAt: smoke };
    }, { foot: FOOT + 5 });
    life.birds = { x: hx0, y: cr.y + 6, p, n: 6, rx: 80, ry: 10 };
    for (let k = 0; k < 2 + Math.floor(r(80) * 2); k++)
      life.boats.push({ x0: W / 2 - side * (30 + k * 70 + r(81 + k) * 40), p: 0.12 + k * 0.03, ph: r(85 + k) * 6, rig: PW.RIGS[Math.floor(r(90 + k) * 6)] });
  } else if (kind === "glade") {                        // the old wood: the land itself, its nearest trees standing back (landscape.js cleared)
  } else if (kind === "cataract") {                     // Reedwater's second (after Church's Niagara, 1857): the lake pouring over a wide
    // horseshoe of rock in a white wall, the spray rising, the river beyond it shining
    // From below the falls, the land beyond shows over the lip:
    // the far bank's wood and an island of trees dividing the falls, the river's lip bending green-glassy over the edge
    // (the cliff, the lake behind its lip and the woods are the plan's; before it the water: from the lip's row to the pool's)
    const p = 0.27, w = 282, h = 56, top = 142, FOOT = 199, H = FOOT - 9, bw = 900, eye = { x0: bw / 2, hy: HORIZON - (FOOT - H + 1), E: PW.OVERLOOK, flip: -side };
    add("beyond", bw, H, p, hx - bw / 2, () => {}, { foot: FOOT, later: ["fartown", "cataract", Math.floor(r(21) * 40), eye, bw, H, region, season, seed] });
    const columns = [], cr = add("falls", w, h, p, hx - w / 2, (L) => {
      for (let x = 0; x < w; x++) { const lip = Math.round(6.5 + 1.2 * (PW.fbm1(x / 30, seed + 2002, 2) - 0.5)), foot = 50;
        columns.push({ bank: lip - 2, lip, foot, depth: (0.95 + 1.5 * PW.fbm1(x / 34, seed + 2004, 3)) * Math.min(1, Math.min(x, w - 1 - x) / 22 + 0.5 * PW.fbm1(x / 4, seed + 2005, 2)), obstacle: Math.max(0, 1.6 - 22 * Math.abs(x / w - 0.62)) });
        if (x > 2 && x < w - 3) L.material("white water", () => L.faced([0, -0.9], () => { L.rect(x, lip - 2, x + 1, lip, [82, 159, 174]); L.rect(x, foot, x + 1, h, [48, 112, 139]); })); } }, { foot: top + h - 1 });
    life.curtain = { card: cr, columns, seed, height: 24 };
    life.birds = { x: hx, y: cr.y - 20, p, n: 5, rx: 100, ry: 10 };
  }
  // every fall the engine's falling water (falls.js: off the lip under gravity, the sheet holding together as far as its
  // water lets it, then spray; breaking on the rock at its foot into churn and a mist leaning with the wind; the climate's
  // flow, the frost): its lips, each frame (vistasim.js) - a free-falling sheet is that system's, not the surface flow's
  // (a fall has a lip and spray, never a flat slab)
  if (life.fall && life.fall.card.fall) { const c = life.fall.card, [fx, fy0, fy1, fw] = c.fall; (life.lips || (life.lips = [])).push({ card: c, x: fx, y: fy0, w: fw, len: fy1 - fy0 }); life.fall = null; }
  cards.sort((a, b) => a.p - b.p);
  return { kind, water, cards, life, side, within: kind === "glade" };   // (within: the view is the land itself, no card before it)
}
/* The same with nothing left to the builders: every card drawn before it returns (the sheets and the checks). */
PW.vistaWhole = (...a) => { const sc = compose(...a); for (const c of sc.cards) if (c.later) { const [maker, ...args] = c.later; c.a = PW.MAKERS[maker](c.id, ...args); c.later = null; } return sc; };

/* ------------------------------------------------------------------ the moments */

/* What may happen while the travelers sit (each vista has a menu of different
 * events: sometimes nothing happens, sometimes something does - at a vista with a volcano, some
 * of the time that volcano erupts). Each kind's menu: [id, weight, seconds]; one is drawn by the place's own seed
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
  terraces: [["nothing", 3], ["skylanterns", 3, 420], ["herons", 2, 160]],
  pithead: [["nothing", 3], ["storks", 2, 200], ["murmuration", 2, 240]],
  oxbow: [["nothing", 3], ["murmuration", 2, 240], ["hawks", 2, 200]],
  cataract: [["nothing", 3], ["rainbow", 3, 360], ["swans", 2, 120]],
  glade: [["nothing", 3], ["fireflies", 3, 420], ["ravens", 1, 200]],
  grotto: [["nothing", 3], ["spores", 3, 320], ["lanterns", 1, 420]],
  glacier: [["nothing", 3], ["aurora", 3, 900], ["ravens", 1, 200]],
  storm: [["nothing", 3], ["lightning", 3, 240], ["ravens", 2, 200]],
  glasscity: [["nothing", 3], ["skylanterns", 2, 420]],
  karstcity: [["nothing", 3], ["skylanterns", 3, 420], ["regatta", 2, 420]],
  hillcity: [["nothing", 3], ["beacon", 2, 300], ["murmuration", 2, 240]],
  skycity: [["nothing", 3], ["eagles", 2, 260], ["skylanterns", 2, 420]],
  canalcity: [["nothing", 3], ["regatta", 2, 420], ["lanterns", 2, 420]],
  lighthouse: [["nothing", 3], ["ship", 3, 520], ["gulls", 2, 200]],
  lavafall: [["nothing", 3], ["surge", 3, 150], ["steam", 2, 300]],
  canyon: [["nothing", 3], ["eagles", 3, 260]],
  orchard: [["nothing", 3], ["murmuration", 3, 240]],
};
function pickMoment(kind, seed) {
  const list = MOMENTS[kind]; if (!list) return null;
  const want = PW.vistaMoment && list.find((q) => q[0] === PW.vistaMoment), r = new Rng([seed, 4401]);
  const m = want || r.choice(list, list.map((q) => q[1]));
  return m[0] === "nothing" ? null : { id: m[0], dur: m[2], wait: want ? 0 : r.uniform(25, 90), t0: null };
}
const swell = (k, a, b) => sm(0, a, k) * (1 - sm(b, 1, k));   // up quickly, held, down at the end
/* A boat under sail on a view's water, heading the way it goes (props.js sailboat, the sea's own: afloat, its mirror the water's, no shadow laid on it). */
const afloatUnder = (E, rig, face, x, y, LS, p) => { E.gbPar = p; PW.blitProp(E, `sea-${rig}${face > 0 ? "" : "-l"}`, E.snap(x), y + 1, LS, { haze: hazeOf(LS, p), shadow: false }); E.gbPar = null; };
/* Each moment's drawing: o { E, g, LS, sc, k (0..1 through it), s (seconds into it) }. */
const subj = (sc) => sc.cards.find((q) => q.x != null && !/^(wood|frametree|ledge|bank|shore|range|ashcloud|cliff|spur|sh-?1)$/.test(q.id));   // (the subject's card)
const at = (c, u, v) => [c.x + c.w * u, c.y + c.h * v];
// birds as the vista's own are drawn (a pixel and two wings); col, big: a heron's or a swan's span
const litc = (o, c) => `rgb(${c.map((v, i) => Math.round(clamp(v * o.LS.mult[i] + o.LS.haze[i] * 20, 0, 255)))})`;
// a flock as boids (engine agents.js Flock: separation, alignment, cohesion - everything that should be
// simulated is simulated), kept on the scene by its moment: its home where the moment says - a point over the subject
// they wheel about, or one going across (a skein passing over) - flying in from one side, keeping to their range, carried
// a little by the wind, scattering at the end (or settling: a perch); each bird's wingbeat its own
function boids(o, key, n, home, oo = {}) { const st = o.sc.boids || (o.sc.boids = {}); let f = st[key]; const [hx, hy] = home;
  if (!f || f.s > o.s + 1) { const from = oo.from ?? -1; f = st[key] = { F: new PX.Flock(n, Object.assign({ x: hx + from * 170, y: hy - 15, rx: 50, ry: 12, speed: 10, seed: 4500 + n }, oo)), s: o.s }; }
  f.s = o.s; const F = f.F, dt = Math.min(0.1, o.E.dtLast ?? 1 / 30); F.o.x = hx; F.o.y = hy;
  const end = o.k > (oo.leave ?? 0.88);
  F.step(dt, { wind: x => o.E.life ? o.E.life.driftAt(x,.3) : 0, flee: end && !oo.perch ? [[hx, hy, 400]] : [], perch: end && oo.perch ? oo.perch : null });
  const col = oo.col || litc(o, [40, 36, 40]), big = oo.big || 0;
  for (const b of F.birds) { if (b.x < -10 || b.x > W + 10) continue; const up = Math.sin(b.ph) > 0, X = o.E.snap(b.x), Y = Math.round(b.y); o.g.fillStyle = col;
    if (oo.dot) { o.g.fillRect(X, Y, 1, 1); continue; }
    o.g.fillRect(X - big, Y, 1 + 2 * big, 1); for (let q = 1; q <= 1 + big * 2; q++) { const dy = up ? -Math.ceil(q / 2) : big ? Math.floor(q / 3) : 0; o.g.fillRect(X - big - q, Y + dy, 1, 1); o.g.fillRect(X + big + q, Y + dy, 1, 1); } } }
// lights rising slowly from a place (sky lanterns at a festival; motes off a mushroom's gills), each its own glow
function rising(o, x0, y0, w, n, col, speed, sway, lv = 1) { const { E, s } = o, F = swell(o.k, 0.12, 0.8);
  for (let i = 0; i < n; i++) { const t0 = hash01(i, 4511) * o.dur * 0.7, age = s - t0; if (age < 0) continue;
    const x = x0 + (hash01(i, 4512) - 0.5) * w + Math.sin(age * 0.3 + i) * sway + (o.E.life?.driftAt ? o.E.life.driftAt(x0,.2) * age : 0), y = y0 - age * speed * (0.7 + 0.6 * hash01(i, 4513));
    if (y < -4) continue; E.emit(E.snap(x), Math.round(y), 1, 1, col, lv * F * (0.6 + 0.4 * Math.sin(s * 2 + i))); } }
// things falling and drifting downwind (leaves taken off a crown by a gust)
function falling(o, x0, y0, w, n, cols, ground) { const { E, g, s } = o, F = swell(o.k, 0.05, 0.6);
  for (let i = 0; i < n * F; i++) { const P = 6 + hash01(i, 4521) * 6, age = (s + hash01(i, 4522) * P) % P, x = x0 + (hash01(i, 4523) - 0.5) * w + age * (E.life?.driftAt(x0,.3) || 0) + Math.sin(age * 2 + i) * 4, y = y0 + age * (ground - y0) / P;
    g.fillStyle = litc(o, cols[i % cols.length]); g.fillRect(E.snap(x), Math.round(y), 1, 1); } }
const MOMENT = {
  // the cone erupting (Wright's Vesuvius, Church's Cotopaxi; photographs of strombolian bursts): the ash column swells and
  // goes dark, bombs thrown up from the crater on their arcs, glowing and fading as they fall, new lava running down the
  // flanks and slowly crusting over, the vent's glow lighting the ash and the land round it, flickering
  eruption(o) {
    const { E, sc, k, s } = o, pl = sc.life.plume, c = pl && pl.card; if (!c || c.x == null) return;
    const X = c.x + pl.x, Y = c.y + pl.y, I = swell(k, 0.06, 0.72), hot = [255, 170, 80];
    E.chimneySmoke([[X, Y, 6 + Math.round(5 * I), 17]], 0, o.LS, 1);
    E.world.ash = Math.min(0.6, (E.world.ash || 0) + I * 0.004 * (E.dtLast ?? 1 / 30));   // (the ash it puts into the air - the haze, the sun's colour through it, the light's split all follow: climate.js airState)
    for (let x = -18; x <= 18; x += 2) E.emit(X + x, Y - 1, 2, 1, hot, 0.5 + 0.6 * I);   // the crater brimming
    if (I > 0.15) for (let i = 0; i < 64; i++) {         // the bombs: each its own period and arc, thrown again and again
      const P = 2.4 + hash01(i, 4410) * 1.8, tau = (s + hash01(i, 4411) * P) % P, vx = (hash01(i, 4412) - 0.5) * 36, vy = 30 + hash01(i, 4413) * 34;
      const x = X + vx * tau, y = Y - 2 - vy * tau + 22 * tau * tau; if (y > Y + 26 + Math.abs(vx * tau) * 0.6) continue;   // (landed on the flank)
      const lv = I * (1 - 0.7 * tau / P) * 1.5, big = hash01(i, 4414) > 0.7; E.emit(E.snap(x), Math.round(y), big ? 2 : 1, big ? 2 : 1, hot, lv);   // (some big: a bomb, the rest lapilli)
      for (let q = 1; q <= 3; q++) E.emit(E.snap(x - vx * 0.04 * q), Math.round(y + (vy - 44 * tau) * 0.04 * q), 1, 1, [236, 96, 40], lv * (0.6 - q * 0.15)); }   // (its trail)
    // (the new lava down the flanks is the crater's flow, its supply raised: the plan's vents)
  },
  // a fire lit on the castle's high tower (a beacon - news passing from height to height), its smoke, its light by night
  beacon(o) { const c = subj(o.sc); if (!c) return; const { E } = o, I = swell(o.k, 0.08, 0.85), [x, y] = at(c, 0.5, 0.02);
    E.emit(x - 1, y - 2, 3, 2, [255, 180, 80], 1.2 * I, null, "flame"); E.emit(x, y - 4, 1, 2, [255, 230, 150], I, null, "flame");   // (its light its flame's: emit.js)
    E.chimneySmoke([[x, y - 4, 2, 7]], 0, o.LS, I); },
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
  lanterns(o) { if (!(o.E.lampOn > 0)) return; const c = subj(o.sc); if (!c) return; const { E } = o, F = swell(o.k, 0.1, 0.9);
    for (let i = 0; i < 16; i++) { const x = c.x + c.w * (0.3 + 0.4 * hash01(i, 4531)), y = c.y + c.h * (0.15 + 0.35 * hash01(i, 4532)) + Math.sin(o.s * 1.3 + i) * 0.6;
      E.emit(E.snap(x), Math.round(y), 1, 1, [255, 196, 110], F * E.lampOn * PW.EV.candle(E, "crown" + i, x), null, "lantern"); } },   // (each its own light, its flame's heat)
  spores(o) { const c = subj(o.sc); if (!c) return; const [x, y] = at(c, 0.5, 0.3); rising(o, x, y, c.w * 0.6, 60, [220, 255, 200], 3, 6, o.LS.night > 0.3 ? 1 : 0.5); },
  skylanterns(o) { if (o.LS.night < 0.3) return; const c = subj(o.sc); if (!c) return; const [x, y] = at(c, 0.5, 0.75); rising(o, x, y, c.w * 0.5, 40, [255, 190, 110], 2.2, 10, 1.1); },
  stonelight(o) { if (o.LS.night < 0.4) return; const c = subj(o.sc); if (!c) return; const { E } = o, F = swell(o.k, 0.15, 0.85);
    for (let i = 0; i < 9; i++) { const x = c.x + c.w * (0.36 + 0.28 * (i / 8)), y = c.y + c.h * 0.45 + Math.sin(i) * 3; E.emit(E.snap(x), Math.round(y), 1, 3, [160, 220, 255], F * (0.5 + 0.5 * Math.sin(o.s * 0.8 + i))); } },   // (their light their own: emit.js)
  aurora(o) { if (o.LS.night < 0.5) return; o.E.world.events.aurora = 5; },
  // sails: more boats out (a regatta), crossing slowly, each its reflection
  regatta(o) { const { E } = o, y = afloat(o.sc, 0.17);
    // (each boat sailed by the wind: on a broad reach a dinghy makes about half the wind's speed, each by its own trim -
    // the field spreads out as they go; with no wind they lie becalmed)
    const kpx = 1 / PW.CAM.lens.size(0.17), dt = Math.min(0.1, E.dtLast ?? 1 / 30), way = (x) => (E.life ? E.life.velocityAt(x, .17) : 0), from = way(W / 2) < 0 ? 1 : 0;   // (they come in from upwind)
    const R = o.sc.regatta || (o.sc.regatta = Array.from({ length: 6 }, (_, i) => ({ x: from ? W + 20 + 240 * hash01(i, 4541) : -20 - 240 * hash01(i, 4541), eff: 0.35 + 0.25 * hash01(i, 4542), rig: PW.RIGS[Math.floor(6 * hash01(i, 4543))] })));
    for (const [i, b] of R.entries()) { const v = way(b.x) * b.eff * kpx; b.x += v * dt; if (b.x > -20 && b.x < W + 20) afloatUnder(E, b.rig, v < 0 ? -1 : 1, b.x, y + i % 2 * 3, o.LS, 0.17 + 0.02 * (i % 2)); } },
  // a tall ship coming in from the sea and turning for the harbour
  ship(o) { afloatUnder(o.E, "brig", -1, W + 60 - (W * 0.7) * sm(0, 0.8, o.k), afloat(o.sc, 0.09), o.LS, 0.09); },
  // fireflies in the low ground after dusk: slow greenish points drifting near the floor, each blinking its own beat
  fireflies(o) { if (o.LS.night < 0.4) return; const { E, s } = o, F = swell(o.k, 0.1, 0.85), y0 = footOf(0.3);
    for (let i = 0; i < 40; i++) { const on = Math.sin(s * (1.5 + hash01(i, 4561)) + i * 2.3); if (on < 0.4) continue;
      const x = (hash01(i, 4562) * W + Math.sin(s * 0.2 + i) * 20) % W, y = y0 - hash01(i, 4563) * 30 + Math.sin(s * 0.3 + i * 1.7) * 4;
      E.emit(E.snap(x), Math.round(y), 1, 1, [200, 255, 140], F * (on - 0.4) * 1.6); } },
  // lightning out of the storm over the moor: now and then a bolt to the ridge, its flash on everything
  lightning(o) { const c = subj(o.sc); if (!c) return; const { E, s } = o, F = swell(o.k, 0.1, 0.85);
    const n = Math.floor(s / 9), strike = hash01(n, 4571) < 0.6 * F; if (!strike || o.sc.struck === n) return;
    o.sc.struck = n; E.fx.strike([c.x + c.w * (0.2 + 0.6 * hash01(n, 4572)), c.y + c.h * 0.4]); },   // (the one lightning: fx.js strike - its bolt, its flash, where it struck)
  // the lava fall surging: the fall swells, gobbets thrown from its lip, steam bursting off the pool
  surge(o) { const st = o.sc.life.steam, c = st && st.card; if (!c || c.x == null) return; const { E, s } = o, I = swell(o.k, 0.08, 0.75), X = c.x + st.x, Y = c.y + st.y;
    E.chimneySmoke([[X, Y, 3 + Math.round(3 * I), 31]], 0, o.LS, 0.9, "steam");
    for (let i = 0; i < 24; i++) { const P = 2 + hash01(i, 4581) * 1.5, tau = (s + hash01(i, 4582) * P) % P, vx = (hash01(i, 4583) - 0.5) * 30, vy = 16 + hash01(i, 4584) * 20;
      const y = Y - vy * tau + 24 * tau * tau; if (y > Y + 2) continue; E.emit(E.snap(X + vx * tau), Math.round(y), 1, 1, [255, 170, 80], I * 1.2); } },
  // a rainbow in the fall's spray: the bow every drop makes, on the ring 42 degrees round the point opposite the sun (the
  // same ring as the sky's bow, through the painted sky's map: events double-rainbow) - seen only where that ring
  // crosses the spray, so it slides down and out of the mist as the sun climbs, and is gone when the ring misses it
  rainbow(o) {
    const { g, E, LS, sc } = o, [sel, saz] = E.world.sun();
    if (sel <= 0 || !LS.src?.P.sun) return;
    const light = Math.min(1, Math.max(...LS.src.P.sun.D)) * swell(o.k, 0.15, 0.8);
    const {cx,cy,deg}=PW.antisolar(sel,saz), R=42*deg;
    const bands = [[255,80,60], [255,170,60], [250,240,100], [120,220,110], [90,150,255], [150,100,220]];
    sc.sprayLight = (x, y, density) => {
      const i = Math.round((R - Math.hypot(x - cx, y - cy)) / 2);
      if (!bands[i] || !light) return;
      g.fillStyle = `rgba(${bands[i]},${(light * density * 0.65).toFixed(2)})`;
      g.fillRect(x, y, 1, 1);
    };
  },
  // steam: the ground round the cone breathing - white plumes from vents at its foot and from the lake's edge, rising
  // and leaning with the wind (the same steam as the hot springs')
  steam(o) {
    const { E, sc, k } = o, c = subj(sc); if (!c || c.x == null) return;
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
    E.pendingVista = null; e.key = sp.key; e.region = w.region; e.a = sp.a; e.b = sp.b; e.seed = sp.seed >>> 0; e.camSit = ((sp.a + sp.b) / 2 - SIT_X) / NEAR;
    e.scene = compose(w.region, w.scene[1], e.seed, PW.vistaKind || sp.kind || null); w.vistaKey = e.key; w.vistaKind = e.scene.kind;
    // what is slow to draw is asked of the builders, long before it comes into view; its smoke with it
    for (const c of e.scene.cards) if (c.later) { const [maker, ...args] = c.later; E.pool.run("make", [maker, c.id, ...args], (a) => { if (!a) return; c.a = a; c.later = null; for (const [x, y] of a.smoke || []) e.scene.life.smoke.push({ card: c, x, y }); }); }
    const d0 = e.camSit - w.camXf;
    // nothing appears: a card that would already be in view at its own pace comes at the pace that brings it in from the right
    // (how it moves; how far off it stands - its haze, its mirror in the water, the light on it - stays its own: c.far)
    for (const c of e.scene.cards) c.far = c.p;
    for (const c of e.scene.cards) if (d0 > 0 && c.sx + d0 * c.p < W + 4) { c.p = Math.min(0.5, (W + 4 - c.sx) / d0); }
    e.trail = Math.max(...e.scene.cards.map((c) => (c.sx + c.w + 20) / c.p), (MID[1] + 20) / 0.25);
    e.moment = pickMoment(e.scene.kind, e.seed);   // (what will happen while they sit, if anything)
    if (PW.vistaSim) PW.vistaSim.start(e, E);       // its townsfolk, birds and flows (vistasim.js)
  },
  draw(e, E, LS) {
    const w = E.world, g = E.g, d = w.camXf - e.camSit, un = w.camXf * NEAR, sc = e.scene;
    const near = [e.a - un, e.b - un], mid = [MID[0] - d * 0.25, MID[1] - d * 0.25];
    if (d > e.trail || w.region !== e.region) { w.vistaMid = null; w.vistaKey = null; w.vistaKind = null; return false; }      // gone by
    w.vistaMid = (near[0] + near[1]) / 2;                // where the clearing's middle is on screen (world.js stops them there)
    const [a, b] = mid, x0 = Math.max(0, a), x1 = Math.min(W, b), open = x1 > x0, t = E.t;
    // the pace of row y of what lies level: on the road's own plane, or a water's, seen from its height (water.eye, m) as the place across it is
    const below = (y) => Math.max(0.6, y - HORIZON + 0.5), rowPar = (y) => (sc.water ? PW.CAM.par(PW.CAM.F * sc.water.eye / below(y)) : NEAR * below(y) / (A - HORIZON));
    const P = PW.lightParams(LS, hazeOf(LS, 0.21), false), lit = (c) => `rgb(${c.map((v, i) => Math.round(clamp(v * P.m[i] + P.z[i], 0, 255)))})`;
    const yW = Math.round(HORIZON) + 2;                  // the lake's far edge
    // still water: its own body, lit as the scene is (what it mirrors - the sky nearly whole far off - is the mirror's, by
    // Fresnel: gpass mirrorCol). Each row's colour, for the water itself and for whatever is mixed into it (a sail's)
    const R = PW.seasonReg(w.region, w.scene[1]), body = sc.water && (sc.water.ice ? [214, 228, 244] : sc.water.tint ? mixc(sc.water.tint, R.far, 0.25) : sc.water.still ? mixc(R.far, [150, 190, 210], 0.6) : R.sea || mixc(R.far, [60, 110, 150], 0.6)).map((v, i) => v * P.m[i] + P.z[i]);
    const waterAt = () => body.map((v) => Math.round(clamp(v, 0, 255)));
    if (open && sc.water && !(PW.off && PW.off.has("vistawater"))) {
      E.gbFace = sc.water.ice ? "ice" : "water";   // (water or ice to the G-buffer: it mirrors what stands in and beyond it by its gloss, reflect.js)
      for (let y = yW; y < LOW; y++) { g.fillStyle = `rgb(${waterAt(y)})`; E.gbPar = rowPar(y); g.fillRect(x0, y, x1 - x0, 1); }   // (each row at its own depth, as the floor's)
      E.gbFace = null; E.gbPar = null;
      if (sc.water.ice) {                                // snow lying on the ice in long windblown drifts, fixed where they lie (each row at its own depth's pace)
        g.fillStyle = lit([244, 247, 252]); const Cn = un + W / 2;
        for (let y = yW + 2; y < LOW; y++) { const Z = (A - HORIZON) / (y - HORIZON + 0.5), cell = 90, X0 = Cn - W / 2 * Z;
          E.gbPar = rowPar(y);
          for (let c = Math.floor(X0 / cell); c * cell < X0 + W * Z; c++) { if (hash01(c * 131 + y * 7, e.seed % 977) < 0.8) continue;
            const xs = (c * cell + hash01(c, y) * cell - X0) / Z, xa = Math.max(x0, E.snap(xs)), xb = Math.min(x1, E.snap(xs + (30 + hash01(c, y + 5) * 70) / Z));
            if (xb > xa) g.fillRect(xa, y, xb - xa, 1); } }
        E.gbPar = null;
      }
    }
    // the water's surface: the same plane water as the sea's and the mere's (each row in its own place on the water, so a
    // ring stays where it fell); rain, the wind, a fish rising and the sail's wake push it; seen through the mirror: its
    // facets tip what each cell mirrors and how much (gpass mirrorCol; lakes.surface's field the same for the ponds)
    if (open && sc.water && !sc.water.ice && !(PW.off && PW.off.has("lakes"))) {
      // the lake on the one wave field of plane water (water.js PlaneWater): rows at their depth's pace, rain, the wind, fish
      const pw = e.pw || (e.pw = new PW.PlaneWater(e.seed));
      pw.frame(E, { x0, x1, yW, yB: LOW, cam: d, rate: rowPar, ruffle: sc.water.still ? 0.05 : 0.3, fish: true, force(fr) {
          for (const bt of sc.life.boats) if ((!bt.ag || Math.abs(bt.ag.v) > 0.05) && hash01(fr * 7 + Math.round(bt.ph * 100), 61) < .2) pw.poke(E.snap(bt.x0 - d * bt.p + (bt.ag ? bt.ag.x : 0)) - 3, afloat(sc, bt.p) + 1, 0.35);   // the sail's wake
      } });
      if (E.notePlane) E.notePlane(pw);
    }
    // the cards, far to near, each at its own pace; on a lake each one mirrored below its foot, the image broken by
    // the water's slow movement (row by row, a pixel either way)
    for (const c of sc.cards) {
      const x = c.sx - d * c.p; c.x = x; if (c.later || x > W || x + c.w < 0) continue;
      const hz = hazeOf(LS, c.far), s = E.sprite("vista|" + e.key + "|" + c.id, c.a, LS, hz, false, c.land), xs = E.snap(x), foot = c.y + c.h;
      // (on the water each card is mirrored about its foot as every mirror shows what stands on it: reflect.js)
      // (into the G-buffer at its own pace, not the far layer's: the lamps, the mist and the fog, the mirrors, the lava's own
      // light all meet it where it stands - recorded at the far layer's, a cone's lava lit nothing a light's reach behind it)
      // (a card's lying rows - c.flat: from that row of it to its foot, a lake, a drain, a pool on the floor - each at its own
      // depth as the floor's rows are: PW.flatPar; the rest stands at the card's one depth)
      const fl = c.flat == null ? c.h : Math.max(0, c.flat);
      E.gbPar = c.far;
      const rects=c.a.branch && E.life?.sway?.(c.a,x,c.p,c.y);
      if(rects) { E.life.underlay(s,x,c.a,c.y,fl); E.life.drawBoughs(s,x,c.y,rects,[-99,0,c.w+99,fl]); }
      else if (fl > 0) g.drawImage(s, 0, 0, c.w, fl, xs, c.y, c.w, fl);
      for (let v = fl; v < c.h; v++) { E.gbPar = PW.flatPar(c, c.y + v); g.drawImage(s, 0, v, c.w, 1, xs, c.y + v, c.w, 1); }
      if(sc.life.curtain?.card===c && E.falls && !PW.off?.has("falls"))
        PW.drawCurtain(E,LS,sc.life.curtain);
      E.gbPar = null;
      if (c.a.anim) E.chunkAnims(c.a.anim, x, c.y, LS, hz, 1); if (c.a.sheds) E.letGo(c.a.sheds, x, c.y);
      if (c.a.glints) E.glints(c.a.glints, xs, Math.round(c.sx), LS, 1 - hz * 0.5, c.y);
    }
    g.globalAlpha = 1;
    // (the water's waves are seen through the mirrors: its field's facets - gpass mirrorCol; no painted crests over it)
    if (open) {
      g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, H); g.clip();
      // (the sun's glitter on the water is the mirrors': gpass mirrorCol, by its field's facets - not hashed dots here)
      // the boats: each its own errands on the water (engine agents.js's way: a goal, steering, a day's schedule) - out from
      // its berth after its own hour in the morning, sailing to a point on the water and lying there a while, then another,
      // as fast as the wind lets it; home to its berth by its own hour in the evening, its sail stowed for the night
      const hr = w.hour ? w.hour() : 12, dtb = Math.min(0.1, E.dtLast ?? 1 / 30);
      for (const bt of sc.life.boats) {
        const B = bt.ag || (bt.ag = { x: Math.sin(bt.ph) * 30, v: 0, goal: 0, wait: 0, r: PX.rnd(Math.round(bt.ph * 1e4) + 7) }), out = hr >= 6.5 + bt.ph * 0.25 && hr < 18 + bt.ph * 0.3;
        const air = E.life?.velocityAt(bt.x0 - d * bt.p + B.x,bt.p) || 0;
        const vmax = Math.min(1.45, Math.abs(air) * PW.CAM.pxPerM(bt.p) * (air*(B.goal-B.x)>0 ? .65 : .3));                 // (px a second: as fast as a cloud in a light air, a few times that in a breeze)
        if (!out) B.goal = 0; else if (B.wait > 0) B.wait -= dtb; else if (Math.abs(B.goal - B.x) < 1) { B.goal = (B.r() * 2 - 1) * 70; B.wait = 20 + B.r() * 60; }
        const want = Math.max(-vmax, Math.min(vmax, (B.goal - B.x) * 0.08)); B.v += (want - B.v) * Math.min(1, dtb * 0.4); B.x += B.v * dtb;   // (arrive: slowing in to its goal, a boat's slow turn of speed)
        if (Math.abs(B.v) > 0.02) B.face = B.v >= 0 ? 1 : -1;
        afloatUnder(E, bt.rig, B.face || 1, bt.x0 - d * bt.p + B.x, afloat(sc, bt.p), LS, bt.p);
      }
      g.restore();
    }
    // birds wading in the shallows, each where it feeds, a few steps and a while with its bill down (alive.js)
    if (sc.life.waders && open) { const f = sc.life.waders; for (let i = 0; i < f.n; i++) { const p = 0.19 + 0.06 * hash01(i, 4551), out = (hash01(i, 4552) + hash01(i, 4553) - 1) * 190; PW.alive(E, { kind: "beast:" + f.kind, h: 1.5 * 15 * p, sd: i * 7 + 3, y: afloat(sc, p), key: "wade" + e.key + i }, f.x + out - d * p, p, LS); } }
    // the mountain's plume, in the one air; water coming down the fall (small bright dashes slipping down it); lights over
    // the fen's water after dusk, wandering slowly, each with its gleam on the water below
    const mo = e.moment; if (mo && mo.t0 == null && d > -3) mo.t0 = t + mo.wait;   // (it begins a while after they have sat down)
    const live = mo && mo.t0 != null && t >= mo.t0 && t < mo.t0 + mo.dur;
    if (sc.life.plume && !(live && mo.id === "eruption")) { const pl = sc.life.plume; E.chimneySmoke([[pl.x, pl.card.y + pl.y, pl.size || 5]], pl.card.x, LS, 1); }
    sc.sprayLight = null;
    if (live) MOMENT[mo.id]({ E, g, LS, sc, k: (t - mo.t0) / mo.dur, s: t - mo.t0, dur: mo.dur });
    if (sc.life.steam && sc.life.steam.card.x != null) { const st = sc.life.steam; E.chimneySmoke([[st.card.x + st.x, st.card.y + st.y, 3, 11]], 0, LS, 0.7, "steam"); }   // (the lava's pool always steaming)
    if (sc.life.lamp && sc.life.lamp.beam && E.lampOn > 0) { const c = sc.life.lamp, [bx, by] = c.beam, a = Math.cos(t * 0.6), X = c.x + bx, Y = c.y + by;   // the light's beam sweeping round: seen side on, a ray going out and back
      for (let q = 4; q < 150; q += 2) E.emit(E.snap(X + a * q), Math.round(Y + q * 0.02), 2, 1, [255, 240, 190], 0.5 * (1 - q / 150) * Math.abs(a)); }
    const wz = sc.life.wisps, wk = wz ? clamp(LS.night * 2 - 0.3, 0, 1) : 0;
    if (wk > 0 && open) { g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, H); g.clip(); const fy = afloat(sc, wz.p);
      for (let k = 0; k < wz.n; k++) { const sl = 0.5 + 0.5 * Math.sin(t * (0.05 + 0.02 * hash01(k, 7)) + k * 2.4), x = E.snap(wz.x - d * wz.p + (hash01(k, 8) - 0.5) * 170 + Math.sin(t * 0.021 + k * 1.9) * 16), y = Math.round(fy - 4 - hash01(k, 9) * 12 - Math.sin(t * 0.034 + k) * 3);
        const b = wk * (0.35 + 0.65 * sl); if (b < 0.15) continue;   // each a glowing body (its own light: the glow), its gleam on the water below
        g.fillStyle = PW.glowCss(wz.col.map((v) => v * b), LS); g.fillRect(x, y, 1, 1); E.fx.glow.draw(g, x * 2 + 1, y * 2 + 1, 1, wz.col, b * 0.8); }   // (its gleam on the water below: a light's, drawn out by the mirror - reflect.js)
      g.restore(); }
    // smoke from a chimney or two, rising slowly and leaning with the wind; birds turning over the subject
    if (LS.night <= 0.6) E.chimneySmoke(sc.life.smoke.map((sm, i) => [sm.card.x + sm.x, sm.card.y + sm.y, 1, i * 37]), 0, LS, 0.75);   // (the same threads as every chimney's)
    // the townsfolk, the birds and what flows (vistasim.js: the engine's agents and flow, the moment as their state)
    if (PW.vistaSim) { const pl = live && mo.id === "eruption" ? sc.life.plume : null;
      PW.vistaSim.frame(e, E, LS, { live: live ? mo.id : null, k: live ? (t - mo.t0) / mo.dur : 0, d, at: pl && pl.card.x != null ? [pl.card.x + pl.x, pl.card.y + pl.y] : null }); }
    return true;
  } };
PW.CATALOG.push(vista);
})(typeof self !== "undefined" ? self : globalThis);
