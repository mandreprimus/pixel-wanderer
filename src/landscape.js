/* Pixel Wanderer: the land beyond the verge as one receding country (the engine's landmesh.js draws it). A country listed
 * in LANDSCAPE has no cards of hills between the road's verge and the far ranges: its fields, lanes, hedges, woods and
 * houses lie on one land that rises and falls to the horizon, each at its own distance.
 *
 * Places. U: path pixels along the road (15 to a metre at the road). p: the pace, D0 / distance; d: the true distance, m
 * (CAM.lens.dOf). X = U / 15; q = ln(d / near). A true metre at pace p spans F / d pixels. Everything here is a pure
 * function of (U, p) and the seed, so pieces join whatever builds them, and what is laid by the road asks the same lane. */
(function (root) {
"use strict";
const PW = root.PW, { hash01, hash2, fbm1, fbm2, C, ramp, clamp, Layer, CAM } = PW;
const K = PW.MESH, NEAR = CAM.lens.dNear, mPx = (p) => CAM.F / CAM.lens.dOf(p);   // pixels a true metre spans at pace p
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/* How a hill rises out of a noise: from its foot at a as a smooth step does, and rounded over at its head: past its half ever more gently, to its height about b, and never level. */
const hillAt = (a, b, x) => { const t = Math.max(0, (x - a) / (b - a)); return t < 0.5 ? t * t * (3 - 2 * t) : 0.5 + 0.6 * (1 - Math.exp(-2.5 * (t - 0.5))); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const ROWS = 199, ROWP = (ROWS + 0.5 - CAM.GV) / (PW.FEET_Y - CAM.GV);   // (the row from which the land's rings are the picture's rows, and its pace)
PW.setup({ landBands: [[0.10, 0.22], [0.22, ROWP], { rows: ROWS }] });
const CARD = 24;                                       // the height under which a tree is drawn with its neighbours, px
const BOT = 0.552, REACH = 0.775;                      // the paces between which the land comes level by the road (joinAt), its ragged edge always short of the land's last ring
/* Where the level by the road, with its ponds, streams and all that is laid on it, gives way to
 * the land: no line, but an edge wandering nearer and further, so swells begin at every distance from the road. It keeps
 * back where water lies or runs there, and at a town. */
const joins = new Map();
function joinAt(region, seed, U) {
  const k = Math.round(U / 8), id = region + seed + "|" + k; let v = joins.get(id); if (v !== undefined) return v; if (joins.size > 6000) joins.clear();
  const u = k * 8, thr = PW.lakeThreshold ? PW.lakeThreshold(region) : null; let keep = thr == null || !PW.lowness ? 0 : sm(-0.14, -0.03, PW.lowness(region, u, seed) - thr);
  if (keep < 1 && PW.streamsAlong) for (const x of PW.streamsIn(region, seed, u - 190, u + 190)) keep = Math.max(keep, sm(180, 70, Math.abs(x - u)));
  keep = Math.max(keep, townAt(region, seed, u));
  v = BOT + (REACH - BOT) * (1 - keep) * (0.18 + 0.82 * sm(0.26, 0.70, fbm1(u / 210, seed + 2191, 3))); joins.set(id, v); return v;
}
function townAt(region, seed, U) { const t = PW.townSpan ? PW.townSpan(region, PW.W / 2 + (U - PW.W / 2) * PW.PAR.near / PW.PAR.ground, seed) : null; return t ? sm(0, 0.35, t.e) : 0; }
/* The town at a place, if one is there (towns.js): its plan, the place in its metres, and how far it is the town's ground (0..1). */
function inTown(S, seed, U, p) { if (!PW.townPlan || p > 0.60) return null; const P = PW.townPlan(S.region, seed, U); if (!P) return null; const x = (U - P.U) * p / mPx(p), z = CAM.lens.dOf(p) - NEAR, k = sm(P.R, P.R - 12, Math.abs(x)) * sm(P.deep + 30, P.deep + 4, z); return k > 0 ? { P, x, z, k } : null; }
/* The road's middle, rows off the travelers' level: it bends as country roads do, straight through a town. */
const roadBend = (region, seed, U) => 9.5 * clamp((fbm1(U / 230, seed + 2192, 2) - 0.5) * 3.6, -1, 1) * (1 - townAt(region, seed, U));

/* What each receding country's land is. land: its gentle ground (docs/briefs/landforms.md), forms laid one on another - swell [m high, m across]; hill [m high,
 * m across, how far off it begins and is full (q), how much of the ground it takes (two levels of a noise), where it ends]; ridge [m high, m across, how far
 * off, how broad]: a long line of hill along the skyline; dyke [m high, how far apart]. stands: what is steep, standing on it (massif.js) - [kind, m high from,
 * to, m apart, from how far, to, how many places have one]; range: what stands along its horizon, where that is not the last of these; rock: their colours. Then what the fields
 * hold and how often (crops), what each of those looks like (fields: its colour, null the turf's own; rows: sown in rows; stand: what is planted
 * in it, [kind, m high, m apart, rows deep]), what parts them (edge: bushes, a dry-stone wall, or nothing; edges: how many have it), the trees
 * (trees; high up; where it is wet; near, by the road; left in the hedges), the tool its people work its fields with (folk.js CARRY), the houses of its farms, byres and cottages. mere: still water lying in its
 * hollows (share, m across), reeds at its edge; sea: a coast - how far off its shore runs (ln of its distance), how far that wanders, m from bay to bay: the land comes down to a beach there and ends, and the live sea lies beyond (engine.drawSea); terrace: hillsides cut in steps, m high; seams: fire showing in cracks; crust: salt, dried in plates with a raised rim to each, and in the wet seasons a film of water over all but the highest of it. wooded: the pace its woods come up to, nearer than others'. own:KIND - one of the country's own
 * things that stand where another has trees (regions.js TREES). herd: the animals in its fields. sights: what stands alone out on the land, now and then (homes.js; sightsIn). */
const LANDSCAPE = PW.LANDSCAPE = {
  greenmere: { sights: ["stonering", "ruinchapel", "ruinkeep", "watermill", "sheeppen"], tool: "rake", herd: ["sheep", "sheep", "pony"], land: [["swell", 5, 34], ["hill", 34, 60, 1.1, 2.3, 0.36, 0.72], ["hill", 120, 95, 2.5, 3.6, 0.34, 0.74]], field: 40, slant: 16,
    crops: [["grass", 0.56], ["hay", 0.16], ["crop", 0.14], ["wood", 0.14]],
    fields: { hay: { col: [204, 184, 98], rows: true }, crop: { col: [104, 146, 70], rows: true } }, farms: ["limestone", "thatched", "limestone", "timbered"], byre: "barn", cottages: ["thatched", "limestone", "thatched", "timbered"], trees: ["oak", "beech", "oak", "birch", "beech", "lime", "thorn", "oak", "gnarl", "birch", "poplar"], high: ["pine", "pine", "spruce", "beech"], wet: ["willow", "willow", "birch"] },
  applewick: { sights: ["spire", "watermill", "belfry", "ruinchapel"], tool: "basket", herd: ["pony", "goat"], land: [["swell", 3, 70], ["hill", 9, 150, 0.6, 1.6, 0.36, 0.7], ["ridge", 74, 210, 2.75, 0.42]], mere: [0.10, 90], field: 44, slant: -12,
    crops: [["orchard", 0.34], ["wheat", 0.28], ["grass", 0.26], ["crop", 0.06], ["wood", 0.06]], fields: { orchard: { col: null, stand: ["apple", 5.2, 7.5, 4] }, wheat: { col: "wheat", rows: true }, crop: { col: [128, 158, 74], rows: true } },
    farms: ["gabled", "timbered", "gabled"], byre: "barn", cottages: ["gabled", "timbered"], trees: ["apple", "lime", "oak", "apple", "chestnut", "lime"], high: ["oak", "chestnut", "spruce"], wet: ["willow", "poplar"], near: ["apple", "apple", "thorn"], hedge: ["lime", "apple", "chestnut", "oak"] },
  bramblemoor: { sights: ["stonering", "ruinkeep", "sheeppen", "ruinchapel", "builderstone"], tool: "spade", herd: ["sheep", "sheep", "black-sheep", "elk"], land: [["swell", 2.2, 80], ["hill", 5, 170, 1.0, 2.0, 0.4, 0.75]], stands: [["edge", 9, 20, 520, 1.5, 2.6, 0.55]], range: "worn", rock: { rock: [128, 118, 126] }, mere: [0.12, 60], field: 70, slant: 30, edge: "wall", edges: 0.42,
    crops: [["grass", 0.88], ["pasture", 0.09], ["wood", 0.03]], fields: { pasture: { col: [132, 156, 84] } }, farms: ["longhouse"], byre: "fieldbarn", cottages: ["longhouse"], farmed: 0.07,
    trees: ["rowan", "thorn", "birch", "gnarl"], high: ["thorn", "pine"], wet: ["birch", "willow"], near: ["thorn", "gnarl", "rowan"], hedge: ["thorn", "rowan"], sparse: 0.35, bushes: 1.6, rocks: true },
  emberwood: { sights: ["pagoda", "shrine", "gatetower", "bellgate", "watermill"], tool: "basket", herd: ["elk", "goat"], land: [["swell", 2, 60], ["ridge", 15, 90, 2.45, 0.28], ["ridge", 38, 120, 3.2, 0.36]], range: "worn", rock: { rock: [126, 118, 120], wooded: true }, mere: [0.18, 110], field: 34, slant: 20, edge: "none",
    crops: [["wood", 0.52], ["grass", 0.26], ["vine", 0.12], ["paddy", 0.10]], fields: { vine: { col: [150, 112, 72], rows: true, stand: ["vine", 1.7, 3.2, 7] }, paddy: { col: [206, 170, 88], rows: true } }, farms: ["minka", "minka", "villa"], byre: "storehouse", cottages: ["minka"],
    trees: ["maple", "maple", "chestnut", "maple", "oak", "maple"], high: ["cypress", "pine", "maple", "cypress"], wet: ["maple", "willow"], near: ["maple"], hedge: ["maple", "cypress"], sparse: 3.2 },
  rustfield: { sights: ["headframe", "stack", "viaduct", "beegantry", "scaffold"], tool: "spade", herd: ["pony", "goat", "rabbit"], land: [["swell", 1.8, 70]], stands: [["heap", 11, 24, 260, 1.1, 2.4, 0.7]], range: "mesa", rock: { rock: [172, 98, 72], scree: [164, 116, 88] }, mere: [0.09, 55], field: 38, slant: 8, edges: 0.4,
    crops: [["grass", 0.62], ["hay", 0.16], ["plots", 0.12], ["wood", 0.10]], fields: { hay: { col: [206, 186, 104], rows: false }, plots: { col: [120, 100, 72], rows: true, stand: ["bush", 1.0, 4, 5] } }, farms: ["terrace", "shed"], byre: "shed", cottages: ["terrace", "shed"],
    trees: ["birch", "birch", "alder", "poplar", "thorn"], high: ["acacia", "pine"], wet: ["willow", "alder"], near: ["birch", "thorn"], hedge: ["birch", "thorn"] },
  reedwater: { sights: ["laketower", "belfry", "light", "ruinkeep"], tool: "scythe", herd: ["heron", "crane", "pony"], land: [["swell", 0.7, 60], ["dyke", 3.2, 0.62]], field: 40, slant: 6, edges: 0.5, mere: [0.62, 60],
    crops: [["grass", 0.70], ["hay", 0.14], ["crop", 0.08], ["wood", 0.08]], fields: { hay: { col: [198, 184, 122], rows: true }, crop: { col: [128, 158, 104], rows: true } }, farms: ["stepgable"], byre: "barn", cottages: ["stepgable"], farmed: 0.1,
    trees: ["willow", "poplar", "alder", "willow", "oak"], high: ["oak", "lime"], wet: ["willow", "alder"], near: ["willow", "alder"], hedge: ["poplar", "willow"] },
  glimmerfen: { sights: ["drownedtower", "light", "builderstone", "ruinchapel"], tool: "scythe", herd: ["heron", "crane", "heron"], land: [["swell", 1.4, 26]], afloat: true, field: 36, slant: 14, edge: "none", mere: [0.82, 34],
    crops: [["grass", 0.80], ["berry", 0.10], ["wood", 0.10]], fields: { berry: { col: [150, 74, 78] } }, farms: ["stilt"], byre: "stilt", cottages: ["stilt"], farmed: 0.08, trees: ["alder", "willow", "birch", "alder"], wet: ["alder", "willow"], near: ["alder", "willow"], bushes: 1.6 },
  jadestep: { sights: ["pagoda", "whitepagoda", "shrine", "gatetower"], tool: "basket", herd: ["crane", "crane", "goat"], land: [["swell", 0.8, 60], ["hill", 9, 210, 0.7, 2.3, 0.44, 0.84, 2.4, 3.0]], stands: [["karst", 40, 84, 125, 1.3, 2.2, 0.62], ["karst", 80, 170, 230, 2.2, 3.5, 0.8]], rock: { rock: [172, 176, 164], turf: [92, 142, 92] }, field: 46, slant: 10, edge: "none", terrace: 2.2, mere: [0.46, 40],
    crops: [["paddy", 0.44], ["flood", 0.18], ["tea", 0.16], ["grass", 0.12], ["wood", 0.10]], fields: { paddy: { col: [122, 186, 96], rows: true }, flood: { col: "water" }, tea: { col: [74, 134, 88], rows: true } }, farms: ["horsehead"], byre: "horsehead", cottages: ["horsehead"], farmed: 0.1,
    trees: ["bamboo", "bamboo", "maple", "bamboo"], high: ["pine", "bamboo"], wet: ["bamboo", "willow"], near: ["bamboo"], sparse: 1.8 },
  frostspire: { sights: ["ruinkeep", "shrine", "belfry", "iceneedle"], herd: ["goat", "elk", "goat"], land: [["swell", 4, 40], ["hill", 16, 90, 0.9, 1.7, 0.30, 0.66]], stands: [["alp", 110, 210, 260, 1.7, 2.35, 0.74], ["alp", 260, 480, 460, 2.45, 3.5, 0.9]], rock: { rock: [116, 124, 144], scree: [150, 152, 156], snow: 0.56 }, field: 60, slant: 24, edge: "none", mere: [0.16, 60],
    crops: [["grass", 0.70], ["wood", 0.30]], fields: {}, farms: ["chalet"], byre: "chalet", cottages: ["chalet"], farmed: 0.08, trees: ["spruce", "icespire", "spruce", "larch", "icespire", "pine", "spruce"], high: ["spruce", "pine"], near: ["spruce", "icespire", "larch"], rocks: true, sparse: 1.8 },
  skyreach: { sights: ["brokenarch", "observatory", "sleeper", "amphitheater", "builderstone", "column"], herd: ["goat", "sheep"], land: [["swell", 2, 60]], stands: [["mesa", 20, 38, 360, 1.35, 2.2, 0.5], ["mesa", 60, 110, 620, 2.4, 3.5, 0.8]], rock: { rock: [214, 180, 134], scree: [222, 198, 150] }, field: 60, slant: 18, edge: "wall", edges: 0.16,
    crops: [["grass", 0.93], ["barley", 0.07]], fields: { barley: { col: [222, 196, 118], rows: true } }, farms: ["monastery"], byre: "monastery", cottages: ["monastery"], farmed: 0.05,
    trees: ["own:column", "own:broken", "own:stump", "thorn", "own:obelisk", "own:stele", "cypress"], high: ["own:obelisk", "own:column", "cypress"], near: ["own:broken", "thorn", "own:stump"], hedge: ["thorn"], sparse: 0.8, bushes: 1.4, rocks: true },
  cinderveil: { sights: ["brokenarch", "gemneedle", "sleeper", "fort", "ruinkeep"], tool: "spade", land: [["swell", 2.6, 40]], stands: [["cone", 26, 50, 330, 1.4, 2.2, 0.45], ["cone", 70, 170, 520, 2.3, 3.5, 0.75]], rock: { rock: [92, 82, 98], scree: [150, 92, 84] }, field: 60, slant: 30, edge: "none", seams: true,
    crops: [["grass", 0.86], ["glass", 0.14]], fields: { glass: { col: null, stand: ["own:druse", 3.4, 9, 3] } }, farms: ["ashtower"], byre: "ashtower", cottages: ["ashtower"], farmed: 0.05,
    trees: ["own:quartz", "own:blade", "own:needle", "own:twin", "own:cube"], high: ["own:needle", "own:blade"], near: ["own:druse", "own:geode", "own:quartz"], sparse: 1.1, bushes: 1.6, rocks: "all" },
  tidewatch: { sights: ["greatlight", "fort", "ruinkeep", "ruinchapel"], tool: "basket", herd: ["sheep", "sheep", "goat"], land: [["swell", 4, 34], ["hill", 11, 60, 0.35, 0.95, 0.36, 0.72]], sea: [1.22, 0.34, 46], stands: [["mesa", 13, 26, 260, 1.45, 2.3, 0.42], ["mesa", 34, 70, 620, 2.4, 3.3, 0.5]], rock: { rock: [240, 235, 220], turf: [150, 178, 108], scree: [226, 220, 204] }, stone: [208, 202, 188], cliff: [134, 122, 124], field: 46, slant: 14, edge: "wall", edges: 0.42,
    crops: [["grass", 0.68], ["barley", 0.16], ["orchard", 0.10], ["wood", 0.06]], fields: { barley: { col: [222, 200, 124], rows: true }, orchard: { col: null, stand: ["orchard", 4.2, 6.5, 3.6] }, beach: { col: [230, 212, 168] } }, farms: ["harbour", "thatched"], byre: "barn", cottages: ["harbour", "thatched"], farmed: 0.16, trees: ["thorn", "pine", "thorn", "palm"], high: ["pine", "thorn"], near: ["thorn", "gnarl", "palm"], hedge: ["thorn"], sparse: 0.7, bushes: 1.8, rocks: true },
  saltglass: { sights: ["crystaltower", "saltcones", "brokenarch", "sleeper", "column"], tool: "rake", herd: ["crane"], land: [["swell", 0.35, 90]], stands: [["mesa", 22, 40, 420, 1.7, 2.5, 0.4], ["mesa", 70, 130, 520, 2.6, 3.5, 0.85]], rock: { rock: [138, 106, 118], turf: [158, 128, 136], scree: [170, 144, 152] }, field: 60, slant: 12, edge: "none", crust: true, mere: [0.30, 70],
    crops: [["grass", 0.94], ["rakes", 0.06]], fields: { rakes: { col: [250, 240, 238], rows: true } }, farms: ["saltdome"], byre: "saltdome", cottages: ["saltdome"], farmed: 0.04, trees: ["own:quartz", "own:blade"], near: ["own:druse"], sparse: 0.25, bushes: 0.5, rocks: "all" },
  deepwood: { sights: ["shrine", "treehouse", "ruinkeep"], tool: "basket", herd: ["elk"], land: [["swell", 2.4, 26], ["hill", 7, 60, 0.7, 1.6, 0.4, 0.72]], rock: { rock: [104, 110, 96] }, field: 40, slant: 14, edge: "none", mere: [0.10, 30],
    crops: [["wood", 1]], fields: {}, farms: ["stump"], byre: "stump", cottages: ["stump"], farmed: 0.02, trees: ["fir", "fir", "oldoak", "fir", "fir"], high: ["fir"], wet: ["fir"], near: ["spruce", ""], sparse: 0.5, bushes: 2.6, rocks: true, wooded: 2 },
  mycelium: { sights: ["pagodafungus", "shrine", "builderstone"], tool: "basket", land: [["swell", 6, 17], ["hill", 13, 30, 0.7, 1.5, 0.34, 0.66]], field: 34, slant: -18, edge: "none",
    crops: [["grass", 0.60], ["wood", 0.30], ["felt", 0.10]], fields: { felt: { col: [170, 158, 92] } }, farms: ["caphouse"], byre: "caphouse", cottages: ["caphouse"], farmed: 0.1, trees: ["toadstool", "toadstool", "toadstool", "toadstool"], near: ["toadstool"], sparse: 2.4, bushes: 1.2 },
};
for (const k in LANDSCAPE) LANDSCAPE[k].region = k;

/* The land's height above the plane it lies on (camera.js: the plane itself rises gently away), true metres. */
function heightAt(S, seed, U, p) { const h = ownHeight(S, seed, U, p); if (!S.border) return h; const k = sm(-SLOPE, SLOPE, pastBorder(S.border, U, p)), w = borderBrook(S, U, p); return (k === 1 ? h : h * k + ownHeight(S.border.S, seed, U, p) * (1 - k)) * (w < 14 ? sm(0.6, 14, w) : 1); }
/* Where two countries meet: one line across the land, about a sight line from where the travelers were when it came near, so it enters at the right at every
 * distance together, wandering to either side of it as a brook or an old hedge does (borderLine: where it lies, px, at pace p). border [the other country, the place along the road it starts from, 1 its land lies left of the line or -1 right]. Within SLOPE pixels of
 * it the two lands' heights become one, a sea comes to its shore, and each country's ground and all that stands on it keep to their own side. */
const SLOPE = 90, LINE = PW.W / 2 + 124, OVER = 8;   // (the line's start, pixels right of the middle of the view; how far the left country's ground runs on under the right's)
const borderLine = (at, p) => LINE + p * (90 * (fbm1(Math.log(p) / 0.34 + 60, 977 + Math.abs(Math.round(at)) % 997, 2) - 0.5) + 50 * (fbm1(Math.log(p) / 0.12 + 60, 976 + Math.abs(Math.round(at)) % 997, 1) - 0.5));
const pastBorder = (B, U, p) => B.side * ((U - B.at) * p - borderLine(B.at, p));
/* What marks a border: a brook in wet country, a drystone wall in rock, a hedge between farmlands, else a wall. */
const WET = ["reedwater", "glimmerfen", "tidewatch"], ROCK = ["frostspire", "skyreach", "cinderveil", "saltglass"], FARM = ["greenmere", "applewick", "bramblemoor", "emberwood", "jadestep"];
const borderKind = (a, b) => WET.includes(a) || WET.includes(b) ? "brook" : ROCK.includes(a) || ROCK.includes(b) ? "drystone" : FARM.includes(a) && FARM.includes(b) ? "hedge" : "wall";
/* A border's brook: half its breadth, px, at pace p (a stream's: streamAt); and how far a place lies from its middle in those (as streamAt), 99 where there is none: it comes down out of the middle distance. */
const borderBreadth = (at, p) => Math.max(1, 8.6 * p * (0.75 + 0.8 * fbm1(Math.log(p) / 0.11 + 90, 978 + Math.abs(Math.round(at)) % 997, 2)));
function borderBrook(S, U, p) {
  const B = S.border; if (!B || borderKind(S.region, B.S.region) !== "brook") return 99; const q = Math.log(CAM.lens.dOf(p) / NEAR), end = sm(1.9, 1.3, q);
  return end > 0 ? Math.abs(pastBorder(B, U, p)) / borderBreadth(B.at, p) / end : 99;
}
function ownHeight(S, seed, U, p) {
  const qj = p < 0.32 ? 9 : Math.log(joinAt(S.region, seed, U) / p); if (qj <= 0) return 0;   // (level by the road)
  const X = U / 15, d = CAM.lens.dOf(p), q = Math.log(d / NEAR);
  let h = 0; for (let i = 0; i < S.land.length; i++) { const [form, high, a, b, c, e, f, g0, g1] = S.land[i];
    if (form === "swell") h += high * (0.5 + 0.5 * sm(0.1, 0.8, q)) * (fbm2(X / a + 0.31 * q, q * 1.5 + 7, seed + 2101, 3) - 0.46) * 2 * sm(0, 0.5, qj);
    else if (form === "hill") h += high * hillAt(e, f, fbm2(X / a + (i % 2 ? 0.5 : -0.3) * q, q * 0.9, seed + 2101 + 2 * i, S.terrace ? 1 : 3)) * sm(b, c, q) * (g1 ? sm(g1, g0, q) : 1);
    else if (form === "ridge") { const u = (q - b - 0.45 * (fbm1(X / a / 1.7, seed + 2221 + i, 2) - 0.5)) / c; h += high * Math.exp(-u * u) * (0.35 + 1.1 * fbm1(X / a, seed + 2223 + i, 3)); }
    else if (form === "dyke") h += high * Math.exp(-((((q / a + 0.15 + 0.1 * (fbm1(X / 400, seed + 2225, 2) - 0.5)) % 1 - 0.5) / 0.045) ** 2)) * sm(0.5, 0.9, q); }
  if (S.sea) h *= sm(0, 0.34, -coastAt(S, seed, U, p));   // (it comes down to its beach)
  const T = inTown(S, seed, U, p); if (T) h += (T.P.hill(T.x, T.z) - h) * T.k;
  if (S.mere) h = Math.max(-0.4, h + 1.2) * sm(0, 0.16, mereAt(S, seed, U, p)) - 0.4; h *= sm(0, 0.35, qj);
  if (p < 0.60) { const w = streamAt(S, seed, U, p); if (w < 14) h *= sm(0.6, 14, w); }   // (a stream lies in the bottom of its own vale)
  if (S.terrace && p < 0.5 && !(T && T.k > 0.3)) { const g = stepOf(S, p), t = Math.max(0, h) / g, i = Math.floor(t), f = t - i; h = g * (i + 0.6 * f + 0.4 * sm(0, 0.6, f)); }   // (cut in steps along its contours)
  return h;
}
/* How far out past the shore a place lies (in ln of distance: under 0 the land): the coast's own bays and points wandering, and by a town the shore its plan gives it. */
function coastAt(S, seed, U, p) { const X = U / 15, q = Math.log(CAM.lens.dOf(p) / NEAR), open = S.sea[0] + 2 * S.sea[1] * (fbm1(X / S.sea[2], seed + 2261, 3) - 0.5), [v, near] = bayAt(S, seed, U);
  return q - open + (open - near) * v - 0.02 * (fbm1(X / 2.4, seed + 2262, 2) - 0.5); }
function seaAt(S, seed, U, p) { if (!S.sea) return -9; const c = shoreAt(S, seed, U, p); if (!S.border) return c; const k = sm(0, SLOPE, pastBorder(S.border, U, p)); return c * k - 0.4 * (1 - k); }
function shoreAt(S, seed, U, p) { const c = coastAt(S, seed, U, p), T = inTown(S, seed, U, p); return T && T.P.sea ? c + (clamp(T.P.sea(T.x, T.z) / 40, -1, 1) - c) * T.k : c; }
/* Where the road runs along a beach (regions.js beachSpan) the shore has come in to it: how far, 0..1, and where it then lies (in ln of distance) - the line the surf breaks on (regions.js beachShore). Kept by the few metres, and read between. */
const bays = new Map();
const bayNode = (S, seed, c) => { const id = S.region + seed + "|" + c; let v = bays.get(id); if (v === undefined) { if (bays.size > 9000) bays.clear();
  const q = PW.beachSpan(S.region, PW.W / 2 + (c * 24 - PW.W / 2) * PW.PAR.near / PW.PAR.ground, seed), row = q && PW.beachShore(S.region, c * 24, seed);
  bays.set(id, v = q && row != null ? [sm(0, 0.5, q.e), Math.log(CAM.lens.dOf((row - CAM.GV) / (PW.FEET_Y - CAM.GV)) / NEAR)] : [0, 0]); } return v; };
function bayAt(S, seed, U) { const c = Math.floor(U / 24), f = U / 24 - c, a = bayNode(S, seed, c), b = bayNode(S, seed, c + 1), near = !a[0] ? b[1] : !b[0] ? a[1] : a[1] + (b[1] - a[1]) * f; return [a[0] + (b[0] - a[0]) * f, near]; }
/* Whether the sea lies at a place of a country's land (the surf breaks only where it does). */
PW.seaReaches = (region, seed, U, p) => { const S = LANDSCAPE[region]; return !S || !S.sea || seaAt(S, seed, U, p) > -0.03; };
/* A terrace's rise at pace p: its own near by, never under a few pixels far off (as an eye groups them). */
const stepOf = (S, p) => Math.max(S.terrace, 5.5 / mPx(p));
/* How far a place lies above the still water in the land's hollows: under 0 the water, a little over it its marsh. */
/* The salt's plates: which one a place lies in (v), and how near its rim (0: on it). Some metres across, their rims lost where they are finer than a pixel. */
function crustAt(X, q, seed) { const z = NEAR * Math.exp(q), size = 3.2 * Math.max(1, 2 ** Math.ceil(Math.log2(Math.max(1, z / 90)))), gx = Math.floor(X / size), gz = Math.floor(z / size); let a = 9, b = 9, v = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = gx + i, cz = gz + j, d = Math.hypot(X / size - cx - hash2(cx, cz, seed + 2271), z / size - cz - hash2(cx, cz, seed + 2272)); if (d < a) { b = a; a = d; v = hash2(cx, cz, seed + 2273); } else if (d < b) b = d; } return { rim: b - a, v }; }
/* How light the crust is there, against its own colour: a raised rim, the crack inside it, the plate. */
const crustTone = (X, q, seed) => { const e = crustAt(X, q, seed); return e.rim < 0.10 ? 1.12 : e.rim < 0.18 ? 0.86 : 0.95 + 0.07 * e.v; };
PW.crustAtRow = (wx, y, seed) => crustTone(wx / 15, Math.log(CAM.lens.dOf((y - CAM.GV) / (PW.FEET_Y - CAM.GV)) / NEAR), seed);
function mereAt(S, seed, U, p) { if (p > 0.60) return 1; const q = Math.log(CAM.lens.dOf(p) / NEAR); return fbm2(U / 15 / S.mere[1] + 0.2 * q, q * 2.3, seed + 2201, 2) - (0.24 + 0.5 * S.mere[0]) + 0.5 * sm(0.42, 0.60, p) + (S.afloat ? -0.4 : 0.6) * ((inTown(S, seed, U, p) || { k: 0 }).k); }
const rowAt = (S, seed, U, p) => CAM.GV + (PW.FEET_Y - CAM.GV) * p - heightAt(S, seed, U, p) * mPx(p);

/* The lanes: now and then one leaves the road and runs back over the land, bending, by dry ground: a lane goes where people could walk it. Of the places
 * it might leave the road (over a river, the fords alone) it takes the first it can go all its length from, or the one that takes it furthest,
 * down to the water's edge; if water lies before every one there is no lane. laneAt -> its distance from (U, p) in
 * half breadths (under 1: on it), or 9. The road's ground asks it too (pace BOT..1). */
const LANE = 1500, LANE_LEAST = 0.9, laneQ = (p) => Math.log(CAM.lens.dOf(Math.max(p, 0.02)) / 30), lanes = new Map();
const laneBend = (seed, i, q) => { const a = hash01(i, seed + 2111) - 0.5; return 260 * a * q * q + 70 * Math.sin(q * 2.6 + a * 9) * Math.min(1, q * 1.4); };
const wetGround = (S, seed, U, p) => (p > 0.5 && (PW.hasRiver(S.region) ? [0] : [-22, 0, 22]).some((d) => PW.pondAt(S.region, seed, U + d, CAM.lens.dOf(p)))) || (!!S.mere && mereAt(S, seed, U, p) < 0.05);
function laneOf(S, seed, i) {
  const id = S.region + seed + "|" + i; let L = lanes.get(id); if (L !== undefined) return L; if (lanes.size > 2000) lanes.clear(); L = null;
  if (hash01(i, seed + 2112) >= 0.25) { const q0 = laneQ(CAM.D0 / 47), end = 1.3 + 1.6 * hash01(i, seed + 2113);   // (end: how far it is seen, ln of its length over the road's 30 m; q0: where a river's middle lies)
    const from = PW.hasRiver(S.region) ? PW.fordsIn(S.region, seed, i * LANE, (i + 1) * LANE).map((x) => x - laneBend(seed, i, q0)) : [0, 1, 2, 3, 4, 5].map((n) => (i + 0.2 + 0.6 * hash01(i, seed + 2110 + n * 40)) * LANE);
    for (const U of from) { let q = 0; while (q < end && !wetGround(S, seed, U + laneBend(seed, i, q), CAM.lens.parOf(30 * Math.exp(q)))) q += 0.05;
      if (q >= LANE_LEAST && (!L || q > L.end)) L = { U, end: Math.min(q, end) }; if (L && L.end === end) break; } }
  lanes.set(id, L); return L;
}
function laneAt(S, seed, U, p) {
  const i = Math.floor(U / LANE), q = laneQ(p), w = 1.25 * mPx(p) / p; let best = 9;
  for (let k = i - 1; k <= i + 1; k++) { const L = laneOf(S, seed, k); if (L && q <= L.end) best = Math.min(best, Math.abs(U - L.U - laneBend(seed, k, q)) / w); }
  return best;
}
/* The streams that cross the road (regions.js stream: the same course, by the same dice), followed back into the land they come out of, winding wider
 * as they go: how far a place lies from the nearest, in half breadths of it (under 1: in it), or 99. */
const brooks = new Map();
function streamAt(S, seed, U, p) {
  if (p > 0.60 || !PW.streamsAlong) return 99; let best = borderBrook(S, U, p); const k = Math.floor(U / 512), id = S.region + seed + "|" + k; let L = brooks.get(id);
  if (!L) { if (brooks.size > 400) brooks.clear(); brooks.set(id, L = PW.streamsIn(S.region, seed, k * 512 - 900, k * 512 + 1412).map((x) => { const sw = Math.round(x), hv = (n) => hash01(sw * 7 + n * 131, seed + 700 + n); return { x: sw + PW.inflowOf(S.region, seed, sw), a: 7 + hv(2) * 9, k1: 5 + hv(3) * 5, b: 2 + hv(1) * 3, k2: 13 + hv(10) * 8, drift: (hv(11) - 0.5) * 14, ph: hv(12) * 6.3, ws: 1.05 + hv(4) * 0.75, end: 1.5 + 1.3 * hv(13), side: hv(14) - 0.5 }; })); }
  const u = 1 / p, u0 = 1 / BOT, far = Math.max(0, u - u0), q = Math.log(CAM.lens.dOf(p) / NEAR);
  for (const s of L) { if (q > s.end) continue; const c = s.x + (s.a * Math.sin(u * s.k1 + s.ph) + s.b * Math.sin(u * s.k2 + s.ph * 2)) + s.drift * (u0 - u) + far * (260 * s.side + 95 * Math.sin(far * 2.1 + s.ph)), hw = 8.6 * s.ws * (1 - 0.55 * sm(s.end - 0.7, s.end, q)); best = Math.min(best, Math.abs(U - c) / hw); }
  return best;
}
/* The field a place lies in: its cell, what grows there, how near its edge (in the cell's own breadth). */
function fieldAt(S, seed, U, p) {
  const X = U / 15, q = Math.log(CAM.lens.dOf(p) / NEAR), wob = (fbm2(X / 26, q * 2, seed + 2121, 2) - 0.5) * 9;
  const r = q / 0.52 + (fbm1(X / 48, seed + 2122, 2) - 0.5) * 0.9, j = Math.floor(r), a = (X + S.slant * q + wob) / S.field + hash01(j, seed + 2123), i = Math.floor(a);
  let v = hash2(i, j, seed + 2124), kind = "grass"; for (const [k, s] of S.crops) { if (v < s) { kind = k; break; } v -= s; }
  if (inTown(S, seed, U, p) || (j < 1 && S.crops.some(([k]) => k === "grass"))) kind = "grass";   // (the land by the road is meadow, in a country that has any)
  if (S.mere) { const m = mereAt(S, seed, U, p); if (m < 0) kind = "mere"; else if (m < 0.03 && !S.crust) kind = "marsh"; }
  if (S.sea) { const m = seaAt(S, seed, U, p); if (m > 0.11) kind = "mere"; else if (m > -0.09) kind = "beach"; }   // (the sand runs on down under the water's edge)
  return { i, j, kind, fa: a - i, fr: r - j, v: hash2(i, j, seed + 2125) };
}

/* Turf seen near: broad patches of light and shade, blades in clusters on them, larger the nearer (regions.js coverOf asks it too). */
const turf = PW.turf = function (F, wx, y, p, seed) {
  const patch = fbm2(wx / 26, y / 7, seed + 71, 3), bh = p > 1.07 ? 3 : p > 0.75 ? 2 : 1;
  const own = y + Math.floor(hash01(wx, seed + 79) * bh);   // (each blade from a row of its own: from one row, their tips and their feet are stripes across the meadow)
  if (fbm2(wx / 14, y / 5, seed + 77, 2) > 0.45 && hash2(bh === 1 ? wx >> 1 : wx, Math.floor(own / bh), seed + 78) > 0.86) return own % bh === 0 ? F.hi : F.deep;
  return patch > 0.6 ? F.hi : patch < 0.36 ? F.lo : F.g;
};
/* What stands on the level by the road (regions.js ground): [U, p, h m, kind, seed]. */
PW.vergeTrees = (region, seed, U0, U1) => { const S = LANDSCAPE[region]; return S ? standing(S, seed, U0, U1, BOT, 0.91).filter(([U, p]) => p >= joinAt(region, seed, U)) : []; };
/* What stands on this side of the road, between it and the eye: trees of a wood it runs through, drawn at the front layer's pace, on the strip of ground that pace stands for. */
PW.raiseFront = (L, ctx, R, snowy) => { const { region, seed, season } = ctx, S = LANDSCAPE[region]; if (!S) return; const P = PW.PAR.fg, gy = Math.round(CAM.GV + (PW.FEET_Y - CAM.GV) * P), toU = (n) => PW.W / 2 + (n - PW.W / 2) / P;
  for (const [U, , hm, kind, sd] of standing(S, seed, toU(ctx.x0 - 190), toU(ctx.x0 + L.W + 190), P - 0.18, P + 0.25)) { if (!(formOf(kind)[5] || {}).tall || openIn(ctx.vistas || [], seed, U, P) > 0.12) continue;
    const x = Math.round(PW.W / 2 + (U - PW.W / 2) * P - ctx.x0); raise(L, x, gy, { h: hm * mPx(P), kind, sd, bare: bareNow(kind, sd, season) }, { R, S, region, season, snowy }); } };

/* ---------------------------------------------------------------- trees */
/* A tree as lobes of leaf round its limbs, in the round, drawn with its foot at (x, gy), h pixels tall. Its facings are
 * the crown's own first (one mass: a lit side and a shaded side) and its lobes' second; the leaves lie in clumps of a few
 * pixels, each tipped its own way; what is under or behind other leaves sees less of the sky (occ). The light does the rest. */
const OWN = [0.55, 0, 0, 0, 0];                        // (one of a country's own things: its half breadth)
const FORM = {                                         // breadth, where the crown begins, lobes, lobe size, trunk; and what else is the species' own
  oak: [0.45, 0.34, 21, 0.150, 0.052], beech: [0.40, 0.26, 20, 0.150, 0.045, { bark: [150, 142, 130], tint: [0.96, 1.05, 0.88] }], lime: [0.31, 0.24, 17, 0.140, 0.040, { tint: [1.06, 1.05, 0.9] }],
  thorn: [0.56, 0.24, 13, 0.170, 0.040, { bark: [94, 80, 70], bloom: [248, 246, 236] }], poplar: [0.13, 0.12, 12, 0.105, 0.030, { early: true }], bush: [0.62, 0.12, 8, 0.230, 0], farm: [2.2, 0, 0, 0, 0], cottage: [0.8, 0, 0, 0, 0],
  // birch: slight and airy, its small leaves in loose sprays on a white stem; willow: a dome whose boughs hang to the ground in
  // curtains; gnarl: an old pollard, thick and leaning, its crown gone to one side
  birch: [0.23, 0.26, 17, 0.095, 0.026, { bark: [222, 216, 206], tint: [1.14, 1.09, 0.92], airy: 0.30, marks: true, early: true }],
  willow: [0.44, 0.40, 17, 0.135, 0.050, { bark: [98, 90, 70], tint: [1.10, 1.06, 0.78], hang: 2.3, stroke: true, early: true }],
  // apple: low and round on a short stem, its fruit in it; chestnut: broad and full; rowan: small and upright, berried; alder: narrow, dark;
  // maple: clouds of leaf in flat tiers on spreading limbs; cypress: a dark flame; vine: a trained row
  apple: [0.46, 0.26, 12, 0.185, 0.050, { bark: [116, 96, 80], fruit: true, bloom: [252, 232, 234] }], chestnut: [0.44, 0.22, 21, 0.155, 0.055, { bark: [120, 96, 78], tint: [0.98, 0.98, 0.9], bloom: [250, 240, 224], candles: 0.24 }], rowan: [0.27, 0.28, 13, 0.135, 0.032, { bark: [132, 124, 116], fruit: [214, 74, 48], bloom: [244, 238, 220], early: true }],
  larch: [0.26, 0.14, 9, 0.0, 0.028, { bark: [120, 88, 70], tint: [1.1, 1.12, 0.8], tiers: true }], bamboo: [0.30, 0, 0, 0, 0], toadstool: [0.62, 0, 0, 0, 0], icespire: [0.5, 0, 0, 0, 0], reeds: [0.6, 0, 0, 0, 0],
  alder: [0.22, 0.18, 16, 0.120, 0.034, { bark: [96, 88, 82], tint: [0.88, 0.95, 0.88] }], maple: [0.52, 0.34, 17, 0.150, 0.036, { bark: [98, 78, 74], flat: 0.62, cherry: true }], cypress: [0.085, 0.05, 13, 0.090, 0.026, { column: true, fol: [[52, 84, 62], [60, 92, 64]], evergreen: true }], vine: [0.62, 0.30, 5, 0.260, 0.06, { early: true }], wall: [1, 0, 0, 0, 0], rock: [1.2, 0, 0, 0, 0],
  // orchard: pruned to an open bowl on a clear stem, in fruit; acacia: a flat table of leaf on a high forked stem; palm: fronds on a bare ringed stem
  orchard: [0.42, 0.44, 9, 0.150, 0.046, { bark: [124, 108, 92], tint: [0.94, 1.0, 0.86], fruit: [250, 212, 84], flat: 0.86, evergreen: true }],
  acacia: [0.60, 0.68, 22, 0.170, 0.036, { bark: [112, 87, 64], tint: [1.10, 1.0, 0.82], flat: 0.38, fork: 0.38 }], palm: [0.34, 0, 0, 0, 0, { evergreen: true }],
  gnarl: [0.46, 0.36, 13, 0.150, 0.088, { bark: [92, 74, 70], tint: [0.90, 0.92, 0.98], lean: 0.16 }],
  // pine: a bare red stem and flat clouds of needles at its head; spruce: tier under tier to the ground. Neither loses its leaf.
  pine: [0.33, 0.58, 10, 0.135, 0.034, { bark: [158, 98, 64], fol: [[70, 104, 72], [82, 112, 70]], flat: 0.55, evergreen: true }],
  // fir and oldoak: the trees of an old wood, several times the height of any other (tall), and as far apart as such trees come to stand (stand: m^2 each); clean-stemmed for half of it, their lower boughs long shaded out: from the road a trunk that leaves the picture
  fir: [0.16, 0.56, 7, 0.0, 0.040, { bark: [104, 74, 58], fol: [[44, 84, 62], [56, 96, 60]], tiers: true, evergreen: true, tall: 3.4, stand: 110 }],
  oldoak: [0.42, 0.50, 24, 0.140, 0.062, { bark: [96, 84, 66], tint: [0.86, 0.98, 0.84], tall: 2.1, stand: 160 }],
  spruce: [0.27, 0.07, 10, 0.0, 0.030, { bark: [92, 68, 54], fol: [[50, 90, 74], [60, 98, 72]], tiers: true, evergreen: true }],
};
const TAME = new Set(["sheep", "black-sheep", "goat", "pony"]);   // (what is minded)
const THINGS = new Set(["bush", "farm", "cottage", "wall", "rock", "bamboo", "toadstool", "icespire", "reeds"]), formOf = (k) => FORM[k] || OWN;   // (what is no tree)
/* The colour a tree is in flower with, or null: the fruit trees, the thorn, the rowan and the chestnut each its own, while the country's year has them in bloom (climate.js), a tree at a time; where a
 * country has its own spring blossom (regions.js), its flat-crowned maples are cherries then, in that colour. */
const inBloom = (kind, seed, blossom) => { const o = formOf(kind)[5] || {}, ph = PW.curLand, c = o.bloom || (o.cherry && blossom) || null; return c && ph && hash01(Math.abs(Math.trunc(seed)), 4243) < ph.bloom * 1.2 - 0.1 ? c : null; };
const bareNow = (kind, seed, season) => { const o = formOf(kind)[5] || {}; return formOf(kind) !== OWN && !THINGS.has(kind) && !o.evergreen && !!PW.treeBare && PW.treeBare(seed, season, false, o.early ? "birch" : undefined); };
/* An animal out in the fields (beasts.js), most with their heads down. */
function beastAt(L, x, gy, h, kind, seed) {
  const F = PW.BEASTS[kind], yaw = (hash01(seed, 2208) > 0.5 ? 1 : -1) * (0.8 + 0.7 * hash01(seed, 2209)), graze = hash01(seed, 2210) > 0.35, size = Math.pow(1.13, Math.round(Math.log(h / (F.h / 15)) / Math.log(1.13)));
  PW.drawSolid(L, x, gy, PW.folkModel(F, { yaw, graze }), { size, yaw: Math.round(yaw * 5) / 5, line: size > 7 ? 1 : 0, detail: 2, key: ["beast", kind, graze].join() });
}
/* One of the country's own things that stand (regions.js TREES), h pixels high. ownSize: how high it is at its own scale and how broad to its farther side, in heights, measured once for each of its forms. */
const ownSizes = new Map();
function putOwn(L, x, gy, s, kind, seed, region, season, R) { PW.TREES[region].draw(L, x, gy, s, kind, seed % 5 * 7919 + 1, { ctx: { season: season || "summer", region, seed: 7, x0: 0 }, R, lights: [], a: 0, i: 0 }); }
function ownSize(kind, seed, region, season, R) {
  const id = region + kind + (seed % 5); let v = ownSizes.get(id); if (v) return v;
  const W = 420, M = new Layer(W, 220); M.x0 = 0; putOwn(M, W / 2, 210, 1, kind, seed, region, season, R); let top = 206, far = 2;
  for (let y = 0; y < 210; y++) for (let x = 0; x < W; x++) if (M.a[y * W + x] > 0.4) { top = Math.min(top, y); far = Math.max(far, Math.abs(x - W / 2) + 1); }
  ownSizes.set(id, v = { high: 210 - top, broad: far / (210 - top) }); return v;
}
function ownThing(L, x, gy, h, kind, seed, o) {
  if (PW.TREES[o.region]) putOwn(L, Math.round(x), Math.round(gy), clamp(h / ownSize(kind, seed, o.region, o.season, o.R).high, 0.12, 2.2), kind, seed, o.region, o.season, o.R);
}
/* A palm: a bare stem, ringed, curving a little up to a head of fronds that rise, arch over and hang, their leaflets drooping either side of the rib; dates or nuts under the crown. */
function palm(L, x, gy, h, seed, fol) {
  const r = (k) => hash01(seed * 11 + k, 2207), base = mix(fol[seed % fol.length], [96, 150, 84], 0.5), bend = (r(1) - 0.5) * 0.36 * h, th = h * 0.74, at = (t) => [x + bend * t * t, gy - th * t], tw = Math.max(1, h * 0.042), [tx, ty] = at(1);
  L.material("bark", () => { for (let i = 0, m = Math.ceil(th); i <= m; i++) { const t = i / m, [cx, cy] = at(t), w = Math.max(1, Math.round(tw * (1.5 - 0.5 * Math.min(1, t * 6)) * (1 - 0.25 * t))), ring = i % Math.max(3, Math.round(h * 0.05)) === 0; for (let k = 0; k < w; k++) { const u = w > 1 ? (k + 0.5) / w * 2 - 1 : 0; L.hit(Math.round(cx - w / 2) + k, Math.round(cy), Math.sqrt(1 - u * u) * w / 2, u * 0.85, ring ? -0.4 : -0.05, ramp([150, 122, 92], (ring ? 0.8 : 1) * (0.92 + 0.14 * hash2(k, i >> 1, seed)))); } } });
  const n = h > 30 ? 13 : h > 14 ? 9 : 6, R = h * 0.36;
  L.material("foliage", () => { for (let f = 0; f < n; f++) { const a = f * 2.4 + r(f + 10), out = Math.cos(a), z = Math.sin(a), up = 0.35 + 0.65 * r(f + 30), len = R * (0.85 + 0.3 * r(f + 50)), m = Math.ceil(len * 1.5), c = ramp(base, 0.86 + 0.28 * r(f + 70));
    for (let i = 0; i <= m; i++) { const t = i / m, px = tx + out * len * (t * 1.05), py = ty - len * (up * 1.5 * t - (1.15 + 0.5 * up) * t * t), slope = -(up * 1.5 - 2 * (1.15 + 0.5 * up) * t), lf = Math.max(0, h * 0.085 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) * (0.75 + 0.5 * hash2(i, f, seed + 3)));
      L.hit(Math.round(px), Math.round(py), z * len * t + 1, out * 0.3, -0.75, ramp(c, 1.12)); if (h > 14 && i % 3 === 2) continue;   // (the gaps between its leaflets)
      for (let q = 1; q <= lf; q++) L.hit(Math.round(px + out * q * 0.35), Math.round(py + q), z * len * t - q * 0.1, out * 0.5, slope > 0.3 ? 0.1 : -0.35, ramp(c, 1 - 0.05 * q)); } } });
  if (h > 24) L.material("foliage", () => { for (let k = 0; k < 7; k++) L.hit(Math.round(tx + (r(k + 90) - 0.5) * h * 0.09), Math.round(ty + h * (0.02 + 0.05 * r(k + 95))), 2, (r(k) - 0.5), -0.3, [222, 156, 70]); });
}
/* A stand of bamboo: canes rising together and arching apart at their heads, jointed, leaves in sprays off the upper joints. */
function bamboo(L, x, gy, h, seed, fol) {
  const n = h > 40 ? 9 : h > 18 ? 6 : 4, w = h > 46 ? 2 : 1, r = (k) => hash01(seed * 7 + k, 2205), base = fol[seed % fol.length], cane = mix(base, [168, 186, 96], 0.45);
  for (let c = 0; c < n; c++) { const hh = h * (0.62 + 0.38 * r(c)), x0 = x + (r(c + 20) - 0.5) * h * 0.22, arc = (r(c + 40) - 0.5) * h * 0.34, at = (t) => [x0 + arc * t * t, gy - hh * t * (1 - 0.05 * t)], z = (r(c + 60) - 0.5) * 8;
    L.material("reed", () => { for (let i = 0, m = Math.ceil(hh); i <= m; i++) { const [cx, cy] = at(i / m), joint = i % Math.max(4, Math.round(h * 0.11)) === 0; for (let k = 0; k < w; k++) L.hit(Math.round(cx) + k, Math.round(cy), z, k ? 0.6 : -0.3, -0.1, ramp(cane, (joint ? 0.72 : 1) * (0.86 + 0.28 * r(c + 80)))); } });
    L.material("foliage", () => { const m = Math.max(4, Math.round(h * 0.34)); for (let i = 0; i < m; i++) { const t = 0.42 + 0.58 * hash01(i + c * 31, seed + 11), [cx, cy] = at(t), s = hash01(i + c * 31, seed + 12) > 0.5 ? 1 : -1, len = Math.max(2, h * 0.09 * (0.7 + 0.6 * hash01(i, seed + 13))); for (let k = 0; k < len; k++) { const X = Math.round(cx + s * k), Y = Math.round(cy + k * k / len * 0.55 - 1); L.hit(X, Y, z + 2, s * 0.35, -0.55 + 0.5 * k / len, ramp(base, 0.86 + 0.34 * hash01(i + c * 7, seed + 14))); if (h > 26 && k < len * 0.6) L.hit(X, Y + 1, z + 2, s * 0.2, 0.25, ramp(base, 0.74)); } } }); }
}
/* Reeds and rushes at the water's edge: blades to a soft head, some with a brown mace. */
function reeds(L, x, gy, h, seed, o) {
  const w = Math.max(2, Math.round(h * 0.9)), g = (o.R && o.R.grass) || [128, 158, 112], blade = o.snow ? [186, 168, 128] : mix(g, [176, 170, 100], 0.42);
  L.material("reed", () => { for (let X = -w; X <= w; X++) { const v = hash01(x + X, seed + 5), hh = Math.round(h * (0.5 + 0.5 * v) * (1 - 0.35 * (X / w) ** 2)), lean = (hash01(x + X, seed + 6) - 0.5) * 2.4; if (v < 0.12) continue; for (let Y = 0; Y < hh; Y++) { const t = Y / Math.max(1, hh); L.hit(x + X + Math.round(lean * t * t), gy - Y, v * 3, lean * 0.2, -0.15 - 0.4 * t, h > 9 && v > 0.8 && t > 0.72 && t < 0.94 ? [116, 78, 56] : ramp(blade, 0.74 + 0.4 * t + 0.14 * (v - 0.5))); } } });
}
/* A length of dry-stone wall, or a boulder with moss on it: h pixels high, its foot at (x, gy). */
function stones(L, x, gy, h, kind, seed, o) {
  const col = o.stone || [150, 144, 146], w = kind === "wall" ? Math.max(3, Math.round(h * 1.45)) : Math.max(2, Math.round(h * 0.95)), hh = Math.max(2, Math.round(h * (kind === "wall" ? 1 : 0.85)));
  L.material("stone", () => { for (let X = -w; X <= w; X++) { const top = kind === "wall" ? hh - Math.round(hash01((x + X) >> 1, seed % 97 + 2175) * 1.2) : Math.round(hh * Math.sqrt(Math.max(0, 1 - (X / (w + 0.5)) ** 2)) * (0.86 + 0.28 * hash01(X >> 1, seed + 3)));
    for (let Y = 0; Y < top; Y++) { const c = hash2((x + X + (Y >> 1)) >> 1, Y >> 1, seed % 97 + 7), edge = Y === top - 1, u = X / w; L.hit(x + X, gy - Y, kind === "wall" ? 0.5 : Math.sqrt(Math.max(0, 1 - u * u)) * w * 0.6, kind === "wall" ? (c - 0.5) * 0.5 : u * 0.8, edge ? -0.7 : kind === "wall" ? -0.05 : -0.55 * Y / hh, ramp(col, edge ? 1.12 : 0.82 + 0.34 * c)); } } });
  if (o.snow) L.material("snow", () => { for (let X = -w; X <= w; X++) { const Y = hh - 1; if (hash01((x + X) >> 1, seed + 9) > 0.25) L.hit(x + X, gy - Y, 1, 0, -0.85, [232, 238, 248]); } });
}
function crown(L, x, gy, h, kind, seed, fol, o = {}) {
  if (kind.startsWith("beast:")) return beastAt(L, x, gy, h, kind.slice(6), seed);
  if (kind.startsWith("own:")) return ownThing(L, x, gy, h, kind.slice(4), seed, o);
  if (kind === "palm") return palm(L, Math.round(x), Math.round(gy), h, seed, fol); if (kind === "bamboo") return bamboo(L, Math.round(x), Math.round(gy), h, seed, fol); if (kind === "reeds") return reeds(L, Math.round(x), Math.round(gy), h, seed, o);
  if (kind === "toadstool" || kind === "icespire") { const s = Math.pow(1.13, Math.round(Math.log(h / 6.4) / Math.log(1.13))); PW.home(L, x, gy, kind, { size: s, yaw: 0, seed: seed % 17, line: h > 30 ? 1 : 0, snow: !!o.snow }); return; }
  if (kind === "wall" || kind === "rock") return stones(L, Math.round(x), Math.round(gy), h, kind, seed, o);
  const [wd, lo, n, ls, tk, own = {}] = FORM[kind], r = (k) => hash01(seed * 13 + k, 2131), lobes = [], flower = inBloom(kind, seed, o.R && o.R.blossom), bare = o.bare && !flower, side = r(5) > 0.5 ? 1 : -1, lean = (own.lean || 0) * h * side; if (own.fol) fol = own.fol;
  for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, a = k * 2.4 + r(k) * 0.8;
    if (kind === "poplar" || own.column) { lobes.push([x + (r(k + 40) - 0.5) * wd * 0.7 * h, gy - h * (lo + (0.90 - lo) * t), (r(k + 60) - 0.5) * 0.08 * h, h * (ls * Math.sin(Math.PI * (0.2 + 0.72 * t)) + 0.02)]); continue; }
    if (own.tiers) { const w = wd * Math.pow(1 - t, 0.9) + 0.025; lobes.push([x + (r(k + 40) - 0.5) * 0.05 * h, gy - h * (lo + (0.93 - lo) * t), k % 2 ? 0 : h * 0.02, h * w * (0.92 + 0.16 * r(k + 50)), Math.min(1.6, 0.052 / w)]); continue; }   // (a tier: broad, shallow, each overhanging the next below)
    const yy = lo + (0.86 - lo) * t + (r(k + 20) - 0.5) * 0.08, sp = wd * Math.sqrt(Math.max(0.03, 1 - ((yy - lo - 0.1) / (0.96 - lo)) ** 2)) * (0.45 + 0.4 * r(k + 40));
    { const rr = h * ls * (1.12 - 0.3 * t) * (0.72 + 0.6 * r(k + 60)), sy = own.hang ? 1 + (own.hang - 1) * Math.min(1, Math.abs(Math.cos(a)) * sp / wd * 1.6) : own.flat || 1;   // (hang: the outer boughs weep, their lobes drawn out downward)
      lobes.push([x + lean + Math.cos(a) * sp * h, gy - yy * h + (sy > 1 ? rr * (sy - 1) * 0.75 : 0), Math.sin(a) * sp * h * 0.75, rr, sy]); } }
  if (kind !== "poplar" && !own.column && !own.tiers && !own.airy && !own.flat) lobes.push([x + lean, gy - h * (lo + 0.26), 0, h * wd * 0.52]);
  // wood: the trunk, flared at its foot, and limbs up into the lobes
  const bark = o.bark || own.bark || [112, 90, 72], limb = (ax, ay, bx, by, w0, w1, flare) => { const m = Math.max(1, Math.ceil(Math.max(Math.abs(ay - by), Math.abs(ax - bx))));
    for (let s = 0; s <= m; s++) { const t = s / m, cx = ax + (bx - ax) * t, cy = Math.round(ay + (by - ay) * t), w = Math.max(1, w0 + (w1 - w0) * t + (flare ? w0 * 0.7 * Math.max(0, 1 - s / (w0 * 1.1 + 1)) : 0)), x0 = Math.round(cx - w / 2), nn = Math.max(1, Math.round(w));
      for (let i = 0; i < nn; i++) { const u = nn > 1 ? ((i + 0.5) / nn) * 2 - 1 : 0, g = own.marks && flare ? hash2(0, cy >> 1, seed + 5) > 0.74 && hash2(i, cy >> 1, seed + 6) > 0.35 : nn > 3 && hash2(x0 + i, cy >> 2, seed + 5) > 0.72; L.hit(x0 + i, cy, Math.sqrt(1 - u * u) * w / 2 - 1, u * 0.85, -0.1, g ? ramp(bark, own.marks ? 0.42 : 0.8) : bark); } } };
  if (tk) L.material("bark", () => { const tw = Math.max(1, h * tk), top = gy - h * (kind === "poplar" || own.column || own.tiers ? 0.8 : own.fork || lo + 0.26); limb(x, gy, x + lean * 0.8 + h * 0.02 * (r(3) - 0.5), top, tw, tw * 0.45, tw > 2);
    if ((h > 26 || own.fork) && !bare && !own.tiers) for (let k = 0; k < Math.min(lobes.length, own.fork ? 5 : 7); k++) { const q = lobes[k]; limb(x + lean * 0.6, gy - h * (own.fork || lo * 0.8 + 0.2 * r(k + 80)), q[0], q[1], Math.max(1, tw * 0.42), 1); }
    // in winter the whole of it shows: each limb forks, and each fork again, thinner and shorter, spreading as the crown did
    if (bare) { const levels = h > 55 ? 4 : h > 30 ? 3 : h > 13 ? 2 : 1, wide = kind === "poplar" ? 0.32 : 0.62 + wd * 0.5;
      const fork = (ax, ay, a, len, w, l, id) => { const bx = ax + Math.sin(a) * len, by = ay - Math.cos(a) * len; limb(ax, ay, bx, by, w, Math.max(1, w * 0.6)); if (l <= 0) return;
        const nn = l > 1 && hash01(id, seed + 31) > 0.45 ? 3 : 2; for (let c = 0; c < nn; c++) fork(ax + (bx - ax) * (c === 0 ? 1 : 0.55 + 0.4 * hash01(id + c, seed + 32)), ay + (by - ay) * (c === 0 ? 1 : 0.55 + 0.4 * hash01(id + c, seed + 32)),
          a * 0.8 + (c - (nn - 1) / 2) * wide * 1.1 + (hash01(id * 3 + c, seed + 33) - 0.5) * 0.35, len * (0.62 + 0.16 * hash01(id * 5 + c, seed + 34)), w * 0.6, l - 1, id * 4 + c + 1); };
      const n1 = levels > 1 ? 5 : 3; for (let c = 0; c < n1; c++) { const t = c / (n1 - 1), y1 = gy - h * (lo * 0.8 + 0.34 * t); fork(x + lean * 0.8 * clamp((gy - y1) / (h * (lo + 0.26)), 0, 1), y1, (c === n1 - 1 ? 0.05 : (c % 2 ? 1 : -1) * (1.05 - 0.6 * t)) * wide * 1.35, h * (0.30 - 0.08 * t) * (c === n1 - 1 ? 1.1 : 1), Math.max(1, tw * 0.5), levels - 1, c * 17 + 3); } }
  });
  if (bare) return;
  const x0 = Math.floor(Math.min(...lobes.map((q) => q[0] - q[3] * 1.35))), x1 = Math.ceil(Math.max(...lobes.map((q) => q[0] + q[3] * 1.35))), y0 = Math.floor(Math.min(...lobes.map((q) => q[1] - q[3] * (q[4] || 1) * 1.35))), y1 = Math.min(gy - (own.hang ? 1 : 0), Math.ceil(Math.max(...lobes.map((q) => q[1] + q[3] * (q[4] || 1) * 1.35))));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, ex = (x1 - x0) / 2, ey = (y1 - y0) / 2, big = clamp(h / 17, 1, 4), fine = own.airy ? 0.72 : 1, cw = Math.max(1, own.stroke ? big * 0.6 : big * 1.35 * fine), ch = Math.max(1, own.stroke ? big * 2.0 : big * 1.05 * fine);   // (its leaves' clumps a little broader than high; a willow's run down)
  // (a country's foliage lists its trees one by one, the turned and the bare among them - regions.js seasonReg: this one takes its own, a leafy one)
  const ph = PW.curLand; let fi = Math.floor(r(9) * fol.length); for (let t = 0; ph && fol.length === 16 && t < 16 && hash01(fi, 7719) < ph.fall - 0.01; t++) fi = (fi + 1) % 16;
  const fruit = own.fruit && h > 11 && o.season !== "spring" ? (own.fruit === true ? o.fruit : own.fruit) : null, base = own.tint ? fol[fi].map((v, k) => Math.min(255, v * own.tint[k])) : fol[fi], tone = 0.94 + 0.14 * r(10);
  // what bends in the wind bends by the bough (life.js sway): its lobes in a few boughs, each pixel of leaf in the one that bears it
  const nb = h > 34 && !own.tiers && L.liveOK !== false ? Math.min(6, Math.max(2, Math.round(h / 16))) : 0, first = nb ? (L.boughs || (L.boughs = [])).length : 0, boughOf = [];
  if (nb) { const order = lobes.map((q, k) => [Math.atan2(q[1] - (gy - h * 0.55), q[0] - x), k]).sort((a, b) => a[0] - b[0]); order.forEach(([, k], n) => { boughOf[k] = Math.floor(n / order.length * nb); });
    for (let b = 0; b < nb; b++) { const own_ = lobes.filter((q, k) => boughOf[k] === b), mx = own_.reduce((s, q) => s + q[0], 0) / own_.length, my = own_.reduce((s, q) => s + q[1], 0) / own_.length; L.boughs.push({ x: mx, y: my, root: gy, travel: clamp(h * 0.030 * (0.6 + (gy - my) / h) * (own.hang || own.airy ? 1.7 : 1), 0.8, 5), omega: clamp(9 - h * 0.035, 3.4, 8) * (0.88 + 0.24 * r(b + 90)), wood: false }); }
    if (!L.branch) L.branch = new Uint16Array(L.W * L.H); }
  const put = (X, Y, z, nx, ny, col, k) => { L.hit(X, Y, z, nx, ny, col); if (nb && X >= 0 && Y >= 0 && X < L.W && Y < L.H) L.branch[Y * L.W + X] = first + boughOf[k] + 1; };
  L.material("foliage", () => { for (let Y = Math.max(0, y0); Y <= Math.min(L.H - 1, y1); Y++) for (let X = Math.max(0, x0); X <= Math.min(L.W - 1, x1); X++) {   // (what of it is on the canvas)
    const gu = (X + (hash2(X, Y, seed + 23) - 0.5) * 1.3) / cw, gv = (Y + (hash2(X, Y, seed + 24) - 0.5) * 1.1) / ch, iu = Math.floor(gu), iv = Math.floor(gv); let cd = 9, cell = iu, row = iv, ku = 0, kv = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const cu = iu + a, cv = iv + b, du = gu - cu - 0.15 - 0.7 * hash2(cu, cv, seed + 1), dv = gv - cv - 0.15 - 0.7 * hash2(cu, cv, seed + 21), sl = (hash2(cu, cv, seed + 22) - 0.5) * 1.5, u = du + sl * dv * 0.5, v = dv - sl * du * 0.5, e = own.stroke ? u * u * 2.2 + v * v * 0.5 : u * u * 0.8 + v * v * 1.15; if (e < cd) { cd = e; cell = cu; row = cv; ku = u; kv = v; } }
    const cn = hash2(cell, row, seed + 2), rag = 1 + 0.42 * (cn - 0.5) + 0.12 * (hash2(X >> 1, Y, seed + 3) - 0.5);
    let bz = -1e9, bk = -1, bx = 0, by = 0, over = 0;
    for (let k = 0; k < lobes.length; k++) { const q = lobes[k], R = q[3] * rag, dx = (X + 0.5 - q[0]) / R, dy = (Y + 0.5 - q[1]) / (R * (q[4] || 1)), s = dx * dx + dy * dy; if (s >= 1) continue; const z = q[2] + Math.sqrt(1 - s) * q[3]; if (z > bz) { bz = z; bk = k; bx = dx; by = dy; } }
    if (bk < 0 || (own.airy && hash2(cell, row, seed + 12) < own.airy)) continue;   // (airy: the sky through it)
    for (const q of lobes) if (q !== lobes[bk] && q[1] < Y - q[3] * 0.4) { const dx = (X - q[0]) / q[3], dz = (bz - q[2]) / q[3]; if (dx * dx + dz * dz < 1) over++; }
    const mx = clamp((X - cx) / ex, -1, 1), my = clamp((Y - cy) / ey, -1, 1), j1 = hash2(cell, row, seed + 6) - 0.5, j2 = hash2(cell, row, seed + 7) - 0.5;
    let nx = 0.52 * mx + 0.40 * bx + j1 * 0.26 + ku * 0.34, ny = 0.52 * my + 0.40 * by + j2 * 0.26 + kv * 0.52 - 0.08; const nl = Math.hypot(nx, ny); if (nl > 0.96) { nx *= 0.96 / nl; ny *= 0.96 / nl; }
    // the leaf clump it lies in: irregular, each its own slant, lit on its top and dark beneath (a grid of cells reads as bricks)
    const lob = hash01(bk, seed + 8), k0 = tone * (0.90 + 0.14 * cn + 0.12 * lob), c0 = flower && hash2(cell, row, seed + 13) < (own.candles || 0.84) ? flower : base;   // (in flower: clump by clump, the young leaf between)
    put(X, Y, bz * 0.6, nx, ny, fruit && hash2(X, Y, seed + 41) > 0.945 ? fruit : ramp(c0, k0), bk); if (L.occluded) { const shut = 0.26 * over + clamp(0.55 * kv + 0.06, 0, 0.36); if (shut > 0.03) markOcc(L, X, Y, Math.min(0.78, shut)); }   // (shut from the sky by the crown over it, and by its own clump: open on top, under it dim - what shapes a tree out of the sun)
  } });
  // what is green holds; a turned leaf or a petal is let go (stage.js shedding): from where in the crown, and of what colour
  if (h > 8 && !own.tiers && (flower || base[0] > base[1] || base[2] > base[1])) (L.sheds || (L.sheds = [])).push([Math.round(x), Math.round(cy), flower || base, ex, ey]);
}
const markOcc = (L, x, y, v) => { if (x < 0 || y < 0 || x >= L.W || y >= L.H) return; (L.occ || (L.occ = new Uint8Array(L.W * L.H)))[y * L.W + x] = Math.round(v * 255); };

/* A farm, its foot at (x, gy), s pixels to the metre: a long house, its gable turned to us, and a lower byre against it. */
function farm(L, x, gy, s, seed, snowy, grass, S) {
  if (s > 1.5 && PW.home) {                             // near enough to be a house: made in the round, turned its own way, a barn across the yard
    const r = (k) => hash01(seed + k, 2162), yaw = (r(1) - 0.5) * 2.2, kind = S.farms[Math.floor(r(2) * S.farms.length)], side = r(3) > 0.5 ? 1 : -1;
    if (r(5) > 0.25) PW.home(L, x + side * 11.5 * s, gy - Math.max(1, Math.round(0.35 * s)), S.byre, { size: s, yaw: yaw + side * 0.9, seed, snow: snowy }); settle(L, PW.home(L, x - side * 2.5 * s, gy, kind, { size: s, yaw, seed, snow: snowy }), grass, seed, snowy); return; }
  const r = (k) => hash01(seed + k, 2161), dir = r(1) > 0.5 ? 1 : -1, [wall, roof0] = PW.homeTones(S.farms[Math.floor(r(2) * S.farms.length)]), roof = snowy ? [226, 232, 242] : roof0;   // (far off, the same house in its two tones)
  const body = (x0, long, high, gab) => { const w = Math.max(3, Math.round(long * s)), h = Math.max(2, Math.round(high * s)), g = Math.max(2, Math.round(gab * s)), rf = Math.max(2, Math.round(high * 0.95 * s)), gx = dir > 0 ? x0 : x0 + w;   // (the gable on the side it is turned to)
    L.material("plaster", () => { L.faced([0.1, 0], () => L.rect(x0, gy - h, x0 + w, gy + 1, wall));
      L.faced([-0.75 * dir, 0], () => { for (let i = 0; i < g; i++) { const u = (i + 0.5) / g, up = h + rf * (1 - Math.abs(u * 2 - 1)); L.rect(gx - dir * (i + 1) + (dir > 0 ? 0 : -1) + (dir > 0 ? 0 : 1), Math.round(gy - up), gx - dir * (i + 1) + 1 + (dir > 0 ? 0 : 0), gy + 1, wall); } }); });
    L.material(snowy ? "snow" : "tile", () => L.faced([0.1, -0.62], () => { for (let y = 0; y < rf; y++) { const sh = Math.round((1 - (y + 0.5) / rf) * g / 2); const a = dir > 0 ? x0 - (g >> 1) + (g >> 1) - sh : x0, b = dir > 0 ? x0 + w - sh : x0 + w + sh; L.rect(a, gy - h - rf + y, b + (dir > 0 ? 1 : 0), gy - h - rf + y + 1, s > 1.4 && y % 2 ? ramp(roof, 0.9) : roof); } }));
    if (s > 0.9) for (let k = 0; k * 2.6 * s < w - 2 * s; k++) { const wx = Math.round(x0 + s * 1.1 + k * 2.6 * s), q = Math.max(1, Math.round(0.8 * s)); if (r(20 + k) < 0.2) continue; L.material("lamp glass", () => L.rect(wx, gy - Math.round(h * 0.72), wx + q, gy - Math.round(h * 0.72) + q, [255, 204, 128], r(30 + k) > 0.45 ? "lamp" : undefined)); }
    if (s > 1.6) L.material("brick", () => L.faced([0.2, 0], () => L.rect(x0 + Math.round(w * 0.7), gy - h - rf - Math.round(1.1 * s), x0 + Math.round(w * 0.7) + Math.max(1, Math.round(0.8 * s)), gy - h - rf + 1, [150, 96, 78]))); };
  body(Math.round(x - 6 * s), 10, 3.0, 5); body(Math.round(x + (dir > 0 ? 4 : -12) * s), 6.5, 2.1, 3.6);
}
/* The ground come up round a thing's foot: tufts over its lowest rows, in clumps, so it stands in the grass and not on it. */
function settle(L, b, grass, seed, snowy) {
  if (!b || !grass) return; L.material(snowy ? "snow" : "grass", () => { for (let x = b.x0 - 1; x <= b.x1 + 1; x++) { const h = Math.round((fbm1(x / 5, seed + 2168, 2) - 0.34) * 6 + (hash01(x, seed + 2169) - 0.5) * 1.6); for (let k = 0; k < h; k++) L.hit(x, b.y - k, 30, 0, -0.8, k === h - 1 && !snowy ? ramp(grass, 1.1) : k === 0 ? ramp(grass, 0.86) : grass); } });
}
/* A cottage by the road, turned its own way. */
function cottage(L, x, gy, s, seed, snowy, grass, region = "greenmere") {
  settle(L, PW.home(L, x, gy, LANDSCAPE[region].cottages[seed % LANDSCAPE[region].cottages.length], { size: s, yaw: (hash01(seed, 2163) - 0.5) * 2.0, seed, snow: snowy }), grass, seed, snowy);
}
/* Where one stands: here and there along the road, between the verge and the first hedges, clear of water, lanes and towns. */
const COTTAGE = 2600;
function cottageIn(S, seed, i) { if (hash01(i, seed + 2164) < 0.42) return null; const U = (i + 0.15 + 0.7 * hash01(i, seed + 2165)) * COTTAGE, p = 0.50 + 0.17 * hash01(i, seed + 2166);
  if (townAt(S.region, seed, U) > 0 || laneAt(S, seed, U, p) < 6 || (S.mere && mereAt(S, seed, U, p) < 0.1) || (S.sea && seaAt(S, seed, U, p) > -0.2) || (PW.lowness && PW.lowness(S.region, U, seed) - (PW.lakeThreshold(S.region) ?? 9) > -0.1) || (PW.streamsAlong && PW.streamsIn(S.region, seed, U - 160, U + 160).length)) return null; return [U, p, 8, "cottage", i * 31 + 7]; }
const nearCottage = (S, seed, U, p) => { const i = Math.floor(U / COTTAGE); for (let k = i - 1; k <= i + 1; k++) { const c = cottageIn(S, seed, k); if (c && Math.abs(c[0] - U) < 130 && p > c[1] - 0.12) return true; } return false; };
/* Whatever stands on the land, set up on layer Q with its foot at (x, row): o { h its height in pixels there, kind, sd its number, bare, lot a town's plot }, wherever it stands - far off, or beside the road. */
function raise(Q, x, row, o, { R, S, region, season, snowy }) {
  if (o.kind === "farm") farm(Q, x, row, o.h / 6.4, o.sd, snowy, R.grass, S);
  else if (o.lot) settle(Q, PW.home(Q, x, row, o.lot.kind, { size: o.h / PW.homeModel(o.lot.kind, o.lot.seed).h, yaw: o.lot.yaw, seed: o.lot.seed, snow: snowy }), R.grass, o.sd, snowy);
  else if (o.kind.startsWith("folk")) PW.townsperson(Q, x, row, { h: o.h, region, seed: o.sd, tool: o.kind.slice(5) || null, flip: hash01(o.sd, 2173) > 0.5 });
  else if (o.kind === "cottage") cottage(Q, x, row, o.h / 8, o.sd, snowy, R.grass, region);
  else crown(Q, x, row, Math.max(2.5, o.h), o.kind, o.sd, R.fol, { bare: o.bare, snow: snowy, fruit: R.fruit, stone: R.wallStone || S.stone, region, R, season });
}
/* Where the ceiling of an old wood is open: between the crowns of its tall trees as they stand, over w columns from x0 at the near pace: [x, y, wide]. */
PW.canopyGaps = (region, seed, x0, w) => { const S = LANDSCAPE[region], k = PW.PAR.near / PW.PAR.ground, toU = (n) => PW.W / 2 + (n - PW.W / 2) / k, toN = (U) => PW.W / 2 + (U - PW.W / 2) * k, out = [], P = 90;
  const shut = standing(S, seed, toU(x0 - P), toU(x0 + w + P), 0.40, 0.84).filter((o) => (formOf(o[3])[5] || {}).tall).map((o) => { const r = formOf(o[3])[0] * o[2] * mPx(o[1]) * 0.8; return [toN(o[0]) - r, toN(o[0]) + r]; }).sort((a, b) => a[0] - b[0]);
  let to = x0 - P; for (const [a, b] of shut.concat([[x0 + w + P, x0 + w + P]])) { for (let g = to; a - g > 12; g += 64) { const wide = Math.min(48, a - g), x = Math.round(g + wide / 2 - x0); if (x >= 0 && x < w) out.push([x, 27, Math.round(wide)]); } to = Math.max(to, b); }
  return out; };
/* The crowns of the tall trees about a piece of the near layer (w columns from x0), seen or above the picture: [U, d m, radius m, their foot and their head m up, how much sun they hold], for the roof they make (shadow.js roof). */
PW.crownsOver = (region, seed, x0, w, season) => { const S = LANDSCAPE[region], k = PW.PAR.near / PW.PAR.ground, toU = (n) => PW.W / 2 + (n - PW.W / 2) / k, out = [];
  for (const [U, p, h, kind, sd] of standing(S, seed, toU(x0) - 700, toU(x0 + w) + 700, 0.36, 1.9)) { const f = formOf(kind); if (!(f[5] || {}).tall || (p > 0.91 && p < PW.PAR.fg - 0.18)) continue; out.push([Math.round(U), CAM.lens.dOf(p), f[0] * h, f[1] * h, h, f[5].tiers ? 1 : 0, bareNow(kind, sd, season) ? 0.3 : 0.94]); }
  return out; };
/* Whoever keeps a house, about its yard and garden: [kind, how far along from the house]. */
const keepers = (S, kind, sd) => kind !== "cottage" && kind !== "farm" ? [] : [0, 1].filter((n) => (n === 0 || kind === "farm") && hash01(sd + n * 17, 2170) > 0.3).map((n) => [hash01(sd + n, 2171) > 0.5 && S.tool ? "folk:" + S.tool : "folk", (n ? -1 : 1) * (6.5 + 4 * hash01(sd + n, 2172)) * 15]);
PW.raiseVerge = (L, U0, w, seed, region, season, R, snowy, vistas = []) => { const S = LANDSCAPE[region]; if (!S) return;   // (what stands this side of the land, on the road's own ground: a piece of it w wide from U0)
  for (const [U, p, hm, kind, sd, lot] of PW.vergeTrees(region, seed, U0 - 190, U0 + w + 190)) { const gy = Math.round(CAM.GV + (PW.FEET_Y - CAM.GV) * p), h = hm * mPx(p), x = Math.round(U - U0);
    const lives = (q, dx) => { const ax = x + dx * p; if (ax >= 0 && ax < w) (L.living || (L.living = [])).push({ foot: gy + (dx ? 2 : 0), ax, alive: { kind: q, h: dx ? 1.6 * mPx(p) : h, sd: sd + Math.round(dx), y: gy + (dx ? 1 : -1) } }); };   // (drawn as they go: alive.js)
    if (/^(folk|beast)/.test(kind)) { lives(kind, 0); continue; }
    if (h > 16 && openIn(vistas, seed, U, p) > 0.12) continue;   // (nothing tall stands before a view)
    for (const [q, dx] of keepers(S, kind, sd)) lives(q, dx);
    if (x > -h * 0.7 && x < w + h * 0.7) L.stand(gy, (Q) => raise(Q, x, gy, { h, kind, sd, lot, bare: bareNow(kind, sd, season) }, { R, S, region, season, snowy }), x); } };
/* Which tree a place grows: willows where the land lies wet, pines and spruces on the high ground, the country's own between;
 * and in stands, as trees seed: a neighbour is mostly of the same kind. */
function speciesAt(S, seed, U, p, sd) {
  const q = Math.log(CAM.lens.dOf(p) / NEAR), cell = hash2(Math.floor(U / 15 / 26 + q * 1.7), Math.floor(q / 0.4), seed + 2147), pick = (L) => L[Math.floor((sd % 100 < 68 ? cell : (sd % 997) / 997) * L.length)];
  if (S.wet && p > 0.36 && PW.lowness) { const thr = PW.lakeThreshold(S.region); if (thr != null && PW.lowness(S.region, U, seed) - thr > -0.07) return pick(S.wet); }
  if (S.high && q > 1.1 && heightAt(S, seed, U, p) > (S.highland || 16)) return pick(S.high);
  return pick(S.trees);
}
/* Everything that stands on the land between two places along the road and two paces: [U, p, h m, kind, seed]. Specimen
 * trees and groves in the meadows, hedges along the fields' edges (bushes, a tree left to grow here and there), woods. */
function standing(S, seed, U0, U1, p0, p1) {
  const HT = S.hedge || ["oak", "lime", "birch", "thorn"], NR = S.near || ["thorn", "birch", ""], many = S.sparse || 1, bushy = S.bushes || 1;
  const out = [], q0 = Math.log(CAM.lens.dOf(p1) / NEAR), q1 = Math.log(CAM.lens.dOf(p0) / NEAR), dq = 0.055, clear = (U, p, m) => laneAt(S, seed, U, p) < m;
  for (let j = Math.floor(q0 / dq) - 1; j <= Math.ceil(q1 / dq) + 1; j++) {
    const qj = j * dq, pj = CAM.lens.parOf(NEAR * Math.exp(qj)), px = mPx(pj) / pj, gap = Math.max(2.6 * px, 4.5 / pj);   // (a place every few metres, never closer than a few pixels)
    for (let i = Math.floor(U0 / gap) - 1; i <= Math.ceil(U1 / gap) + 1; i++) {
      const h1 = hash2(i, j, seed + 2141), h2 = hash2(i, j, seed + 2142), h3 = hash2(i, j, seed + 2143), U = (i + h1 * 0.9) * gap, q = qj + (h2 - 0.5) * dq * 0.9;
      const p = CAM.lens.parOf(NEAR * Math.exp(q)); if (U < U0 || U >= U1 || p < p0 || p >= p1 || inTown(S, seed, U, p)) continue;
      const f = fieldAt(S, seed, U, p), wb = p < 0.60 ? streamAt(S, seed, U, p) : 99; if (f.kind === "mere" || wb < 2 || (f.kind === "beach" && seaAt(S, seed, U, p) > -0.01)) continue; if (wb < 4.5 && h1 > 0.80) { out.push(h3 > 0.72 ? [U, p, 6 + 4 * h2, (S.wet || S.trees)[Math.floor(h2 * (S.wet || S.trees).length)], Math.floor(h3 * 1e6)] : [U, p, 1.2 + h2, h3 > 0.3 ? "reeds" : "bush", Math.floor(h3 * 1e6)]); continue; } if (f.kind === "marsh") { if (h1 > 0.35) out.push([U, p, 1.7 + 1.1 * h2, h3 > 0.93 && S.wet ? S.wet[0] : "reeds", Math.floor(h3 * 1e6)]); continue; }
      const edge = Math.min(f.fa, 1 - f.fa) * S.field * 15 / px, edgeR = Math.min(f.fr, 1 - f.fr) * 0.52 / dq, sd = Math.floor(h3 * 1e6);
      if (farmIn(S, seed, f.i, f.j) && Math.abs(f.fa - 0.5) * S.field < 13 && Math.abs(f.fr - 0.5) < 0.3) continue;   // (the yard)
      // the country opens and closes along the road: long stretches of open land, the distance in full view, then trees about it
      const shut = sm(0.44, 0.60, fbm1(U / 15 / 90, seed + 2146, 2)), close = p > (S.wooded || 0.27);
      const hedge = f.j >= 1 && (edge < 1.7 || edgeR < 0.5) && S.edge !== "none" && hash2(f.i, f.j, seed + 2144) < (S.edges ?? 0.88);
      if (hedge) { if (clear(U, p, 2) || h1 < 0.12) continue; out.push(h3 > (close ? 0.985 - 0.08 * shut : 0.93) ? [U, p, 8 + 6 * h2, HT[sd % HT.length], sd] : S.edge === "wall" ? [U, p, 1.35, "wall", sd] : [U, p, 1.8 + 1.3 * h2, "bush", sd]); continue; }
      if (f.kind === "wood" && !close && !(q < 0.3 && nearCottage(S, seed, U, p))) { const kd = speciesAt(S, seed, U, p, sd), own = (formOf(kd)[5] || {}).stand, many = own ? Math.min(gap / px * dq * CAM.lens.dOf(pj) / own, gap * pj / (3 * formOf(kd)[0] * 12 * formOf(kd)[5].tall * mPx(pj))) : 0.75;   // (a place's own ground over what one such tree takes; and in one rank no closer than a crown and a half: far off the ranks behind close the gaps)
        if (h1 < Math.min(0.75, many)) { if (!clear(U, p, 3)) out.push([U, p, 9 + 6 * h2, kd, sd]); continue; } if (!own) continue; }
      if (q < -0.42) continue;   // (a wood comes up to the road on both its sides; all else keeps back from it)   // (between giants there is room for all that grows small)
      // by the road itself: now and then a tree on this side of everything, a thorn or a young one the nearer it stands
      if (q < 0.3 && nearCottage(S, seed, U, p)) { if (h1 > 0.96 && q < 0.1) out.push([U, p, 0.8 + 0.7 * h2, "bush", sd]); continue; }   // (its garden)
      if (q < 0.12) { const t = townAt(S.region, seed, U); if (t < 0.05 && h1 < (0.0045 + 0.012 * shut) * many && !clear(U, p, 5)) out.push([U, p, q < -0.2 ? 4.5 + 2.5 * h2 : 6.5 + 5 * h2, q < -0.2 ? (NR[Math.floor(h3 * NR.length)] || speciesAt(S, seed, U, p, sd)) : speciesAt(S, seed, U, p, sd), sd]);
        else if (t < 0.05 && h1 > 1 - 0.012 * bushy && !clear(U, p, 3)) out.push([U, p, 0.8 + 0.9 * h2, S.rocks && (S.rocks === "all" || h3 > 0.55) ? "rock" : "bush", sd]); continue; }
      if (f.kind !== "grass" && f.kind !== "wood") continue;
      const grove = fbm2(U / 15 / 19, q * 3.4, seed + 2145, 2);
      if (h1 < (grove > 0.62 ? 0.11 : 0.007) * many * (close ? shut : 1) && !clear(U, p, 4)) out.push([U, p, 8.5 + 6.5 * h2, speciesAt(S, seed, U, p, sd), sd]);
      else if (h1 > 1 - 0.015 * bushy && !clear(U, p, 3)) out.push([U, p, 1.5 + h2, S.rocks && (S.rocks === "all" || h3 > 0.6) ? "rock" : "bush", sd]);
    }
  }
  for (let i = Math.floor(U0 / COTTAGE) - 1; i <= Math.ceil(U1 / COTTAGE); i++) { const c = cottageIn(S, seed, i); if (c && c[0] >= U0 && c[0] < U1 && c[1] >= p0 && c[1] < p1) out.push(c); }
  // what is planted: orchards, vines, in rows across their field
  if (S.fields) { const jA = Math.floor((q0 - 0.4) / 0.52) - 1, jB = Math.ceil((q1 + 0.4) / 0.52) + 1; for (let j = Math.max(1, jA); j <= Math.min(jB, 6); j++) { const sh = hash01(j, seed + 2123), qm = (j + 0.5) * 0.52, X0 = (U0 / 15 + S.slant * qm) / S.field, X1 = (U1 / 15 + S.slant * qm) / S.field;
    for (let i = Math.floor(X0 + sh) - 2; i <= Math.ceil(X1 + sh) + 2; i++) { let v = hash2(i, j, seed + 2124), kd = "grass"; for (const [k, s] of S.crops) { if (v < s) { kd = k; break; } v -= s; } const st = S.fields[kd] && S.fields[kd].stand; if (!st || farmIn(S, seed, i, j)) continue;
      const [kind, high, apart, deep] = st, n = Math.floor(S.field / apart) + 1; for (let b = -1; b <= deep; b++) for (let a = -1; a <= n; a++) { const q = (j + (b + 0.5) / deep) * 0.52, U = ((i + (a + 0.5) / n - sh) * S.field - S.slant * q) * 15 + (hash2(a, b, seed + i) - 0.5) * 9; if (U < U0 || U >= U1) continue; const p = CAM.lens.parOf(NEAR * Math.exp(q)); if (p < p0 || p >= p1) continue;
        const f = fieldAt(S, seed, U, p); if (f.i !== i || f.j !== j || f.kind !== kd || !clearOf(S, seed, U, p, 2)) continue; const sd = i * 977 + j * 131 + a * 17 + b; out.push([U, p, high * (0.85 + 0.3 * hash01(sd, 2174)), kind, Math.abs(sd)]); } } } }
  // herds: a few of the country's animals together in one grass field in three
  if (S.herd) { const jA = Math.floor((q0 - 0.4) / 0.52) - 1, jB = Math.ceil((q1 + 0.4) / 0.52) + 1; for (let j = Math.max(0, jA); j <= Math.min(jB, 4); j++) { const sh = hash01(j, seed + 2123), qm = (j + 0.5) * 0.52, X0 = (U0 / 15 + S.slant * qm) / S.field, X1 = (U1 / 15 + S.slant * qm) / S.field;
    for (let i = Math.floor(X0 + sh) - 1; i <= Math.ceil(X1 + sh) + 1; i++) { if (hash2(i, j, seed + 2211) > 0.32 || farmIn(S, seed, i, j)) continue; const kd = S.herd[Math.floor(hash2(i, j, seed + 2212) * S.herd.length)], n = 3 + Math.floor(5 * hash2(i, j, seed + 2213));
      const minded = TAME.has(kd) && hash2(i, j, seed + 2216) > 0.35 ? 1 : 0;   // (and whoever minds them)
      for (let a = 0; a < n + minded; a++) { const sd = i * 311 + j * 57 + a * 7919, q = (j + 0.2 + 0.6 * hash01(sd, 2214)) * 0.52, U = ((i + 0.15 + 0.7 * hash01(sd, 2215) - sh) * S.field - S.slant * q) * 15, p = CAM.lens.parOf(NEAR * Math.exp(q)); if (U < U0 || U >= U1 || p < p0 || p >= p1) continue;
        if (fieldAt(S, seed, U, p).kind !== "grass" || laneAt(S, seed, U, p) < 3) continue; out.push(a < n ? [U, p, PW.BEASTS[kd].h / 15, "beast:" + kd, Math.abs(sd)] : [U, p, 1.6, "folk:crook", Math.abs(sd)]); } } } }
  // and people at the country's own work: two or three together in one cropped field in three
  if (S.tool) { const jB = Math.ceil((q1 + 0.4) / 0.52) + 1; for (let j = 0; j <= Math.min(jB, 3); j++) { const sh = hash01(j, seed + 2123), qm = (j + 0.5) * 0.52, X0 = (U0 / 15 + S.slant * qm) / S.field, X1 = (U1 / 15 + S.slant * qm) / S.field;
    for (let i = Math.floor(X0 + sh) - 1; i <= Math.ceil(X1 + sh) + 1; i++) { if (hash2(i, j, seed + 2221) > 0.3 || farmIn(S, seed, i, j)) continue;
      for (let a = 0; a < 3; a++) { const sd = i * 401 + j * 73 + a * 6151, q = (j + 0.25 + 0.4 * hash01(sd, 2222)) * 0.52, U = ((i + 0.3 + 0.14 * a + 0.06 * hash01(sd, 2223) - sh) * S.field - S.slant * q) * 15, p = CAM.lens.parOf(NEAR * Math.exp(q)); if (U < U0 || U >= U1 || p < p0 || p >= p1) continue;
        if (["grass", "wood", "mere", "marsh", "beach"].includes(fieldAt(S, seed, U, p).kind) || laneAt(S, seed, U, p) < 2) continue; out.push([U, p, 1.6, "folk:" + S.tool, Math.abs(sd)]); } } } }
  // the steep landforms, each in its own stretch of the land, the farther the larger
  for (const m of massifsIn(S, seed, U0, U1, p0, p1)) out.push(m);
  // farms: in the middle of a meadow here and there, two or three poplars by the house
  const jA = Math.floor((q0 - 0.4) / 0.52) - 1, jB = Math.ceil((q1 + 0.4) / 0.52) + 1;
  for (let j = Math.max(1, jA); j <= jB; j++) { const q = (j + 0.5) * 0.52, X0 = (U0 / 15 + S.slant * q) / S.field, X1 = (U1 / 15 + S.slant * q) / S.field, sh = hash01(j, seed + 2123);
    for (let i = Math.floor(X0 + sh) - 1; i <= Math.ceil(X1 + sh) + 1; i++) { if (!farmIn(S, seed, i, j)) continue;
      const U = ((i + 0.5 - sh) * S.field - S.slant * q) * 15, p = CAM.lens.parOf(NEAR * Math.exp(q - 0.02)), sd = i * 131 + j * 17, add = (u, e, h, k) => { const pp = CAM.lens.parOf(NEAR * Math.exp(q + e)); if (u >= U0 && u < U1 && pp >= p0 && pp < p1) out.push([u, pp, h, k, sd + Math.round(u)]); };
      if (["wood", "mere", "marsh", "beach"].includes(fieldAt(S, seed, U, p).kind)) continue; add(U, -0.02, 6.4, "farm"); const side = hash01(sd, 2171) > 0.5 ? 1 : -1, m = mPx(p) / p; for (let k = 0; k < 3; k++) add(U + side * (11 + 4 * k) * m, 0.02 + 0.012 * k, (S.edge === "wall" ? 5 : 12) + 4 * hash01(sd + k, 2172), S.farmTree || (S.edge === "wall" ? "thorn" : S.trees.includes("maple") && S.high.includes("cypress") ? "cypress" : S.trees.includes("poplar") || !S.near ? "poplar" : S.near[0])); } }
  // a town: its houses as they are set out, the trees in its gardens, whoever is about
  const wild = out.filter((o) => !inTown(S, seed, o[0], o[1])); out.length = 0; out.push(...wild);
  if (PW.townPlan) for (const P of new Set([PW.townPlan(S.region, seed, U0), PW.townPlan(S.region, seed, (U0 + U1) / 2), PW.townPlan(S.region, seed, U1)])) if (P) { const put = (x, z, h, kind, sd, lot) => { const p = CAM.lens.parOf(NEAR + z), U = P.U + x * mPx(p) / p; if (Math.abs(x) < P.R && U >= U0 && U < U1 && p >= p0 && p < p1) out.push([U, p, h, kind, sd, lot]); };
    P.lots.forEach((l) => { put(l.x, l.z, PW.homeModel(l.kind, l.seed).h * l.size, "home:" + l.kind, l.seed, l); for (let n = 0; n < 2; n++) if (hash01(l.seed + n * 31, 1343) > (n ? 0.86 : 0.62)) { const [w, d] = PW.townFoot[l.kind], a = (n ? 0.7 : -0.6) * w, b = d + 0.8 + n; put(l.x + a * Math.cos(l.yaw) + b * Math.sin(l.yaw), l.z + a * Math.sin(l.yaw) - b * Math.cos(l.yaw), 1.6, "folk", l.seed + n * 7); } });
    P.trees.forEach(([x, z, h, kind], n) => put(x, z, h, kind, (P.t.c * 71 + n * 17 + 9999) % 9973)); }
  const sights = sightsIn(S, seed, U0 - 900, U1 + 900); if (sights.length) { const open = out.filter(sightOver(sights)); out.length = 0; out.push(...open, ...sights.filter((o) => o[0] >= U0 && o[0] < U1 && o[1] >= p0 && o[1] < p1)); }
  for (const s of out) s[4] = Math.abs(s[4]);   // (its own number: a count, on either side of where the road is measured from)
  for (const o of out) { const f = formOf(o[3])[5]; if (f && f.tall) o[2] *= f.tall; }
  return out;
}
const massifsIn = (S, seed, U0, U1, p0, p1) => { const out = []; (S.stands || []).forEach(([kind, h0, h1, apart, qa, qb, share], n) => { const rows = Math.max(1, Math.round((qb - qa) / 0.42)); for (let r = 0; r < rows; r++) for (let i = Math.floor(U0 / 15 / apart) - 2; i <= Math.ceil(U1 / 15 / apart) + 1; i++) {
    const sd = i * 613 + r * 37 + n * 7 + 90001, v = (k) => hash01(sd, seed + 2230 + k); if (v(0) > share) continue; const q = qa + (r + 0.15 + 0.7 * v(1)) / rows * (qb - qa), U = (i + v(2)) * apart * 15, p = CAM.lens.parOf(NEAR * Math.exp(q)); if (U < U0 || U >= U1 || p < p0 || p >= p1) continue;
    out.push([U, p, h0 + (h1 - h0) * (0.35 * (q - qa) / (qb - qa) + 0.65 * v(3)), "massif:" + kind, Math.abs(sd)]); } }); return out; };
/* How far along the road the widest landform of a country's band reaches to either side of its middle (the road's own pixels; 0 where none stands): as far as
 * that must a piece of the land be told of what decides whether one stands - a view it would hide, a border - or one piece draws its part of a mountain and the next does not. */
const reaches = new Map();
PW.landReach = (region, b) => { const id = region + b; let r = reaches.get(id); if (r === undefined) { const S = LANDSCAPE[region], { p } = PW.landBand(b), far = p[0], near = p[p.length - 1]; r = 0;
  for (const [kind, , h1, , qa, qb] of S && S.stands || []) if (CAM.lens.parOf(NEAR * Math.exp(qb)) < near && CAM.lens.parOf(NEAR * Math.exp(qa)) >= far) r = Math.max(r, Math.ceil(PW.massifWide(kind, Math.round(h1 * mPx(near))) / near) + 60);
  reaches.set(id, r); } return r; };
/* Whether a landform w pixels to either side of (U, p) stands by a border: one of the country being left that was in view as the border came stays, whole, over the line; one
 * of the country beyond stands only where all of it is past the line. */
const byBorder = (B, U, p, w) => !B || (B.side < 0 ? pastBorder(B, U, p) + w > LINE - PW.W / 2 : pastBorder(B, U, p) - w > 0);
/* The landforms with a part of them in piece k of band b, [U, p, m high, kind, its number, half its width in pixels]: every piece one crosses answers alike. */
const landformsIn = (S, seed, b, k, vistas) => { const B = PW.landBand(b), U0 = k * B.CW, reach = PW.landReach(S.region, b), out = [];
  for (const [U, p, hm, id, sd] of massifsIn(S, seed, U0 - reach, U0 + B.CW + reach, B.p[0], B.p[B.p.length - 1])) { const kind = id.slice(7), w = PW.massifWide(kind, Math.round(hm * mPx(p)));
    if ((U - U0) * p + w >= 0 && (U - U0) * p - w <= B.CW * p && byBorder(S.border, U, p, w) && !cleared(S, vistas, seed, U, p)) out.push([U, p, hm, kind, sd, w]); }
  return out; };
const bordered = (S, border) => border ? Object.assign(Object.create(S), { border: { S: LANDSCAPE[border[0]], at: border[1], side: border[2] } }) : S;
PW.landforms = (region, seed, b, k, vistas, border) => landformsIn(bordered(LANDSCAPE[region], border), seed, b, k, vistas || []);
/* The lone sights of a country (S.sights: homes.js kinds): one here and there out on the land, as far off as makes it a sight - so many pixels high, whatever its size -
 * clear of water, lanes and towns, on dry open ground. Each a plot of its own, as a town's houses are; nothing grows through it (sightOver). */
const SIGHT = 430 * 15;
const sightsIn = (S, seed, U0, U1) => { const out = []; if (S.sights) for (let i = Math.floor(U0 / SIGHT) - 1; i <= Math.floor(U1 / SIGHT) + 1; i++) { const v = (k) => hash01(i * 41 + k, seed + 2240); if (v(0) > 0.72) continue;
  const kind = S.sights[Math.floor(v(1) * S.sights.length)], sd = Math.floor(v(2) * 16), M = PW.homeModel(kind, sd), d = clamp(CAM.F * M.h / (26 + 30 * v(3)), NEAR * 1.5, NEAR * 11), p = CAM.lens.parOf(d), U = (i + 0.15 + 0.7 * v(4)) * SIGHT;
  if (townAt(S.region, seed, U) > 0 || inTown(S, seed, U, p) || ["mere", "marsh", "beach"].includes(fieldAt(S, seed, U, p).kind) || (S.sea && seaAt(S, seed, U, p) > -0.1) || laneAt(S, seed, U, p) < 4) continue;
  out.push([U, p, M.h, "home:" + kind, sd, { kind, size: 1, yaw: (v(5) - 0.5) * 1.2, seed: sd, r: M.r }]); } return out; };
const sightOver = (all) => (o) => !all.some((a) => { const m = a[5].r + 2 + (/^[a-z]+$/.test(o[3]) && o[3] !== "bush" ? 0.35 * o[2] : 0), da = CAM.lens.dOf(a[1]), d = CAM.lens.dOf(o[1]); return Math.abs(o[0] - a[0]) / 15 < m && d < da + a[5].r && d > da - a[5].r - 0.4 * da; });   // (nor do the trees before it hide it: it is seen down an opening)
const farmIn = (S, seed, i, j) => j >= 1 && j <= 5 && hash2(i, j, seed + 2170) < (S.farmed || 0.16);
const clearOf = (S, seed, U, p, m) => laneAt(S, seed, U, p) >= m;

/* ---------------------------------------------------------------- a piece (landmesh.js: rows the rings, far to near) */
PW.landPiece = function (region, season, name, k, seed, vistas = null, border = null) {
  return PW.onLand(season, (now) => piece(region, now, season, +name.split("@")[1], k, seed, (vistas || []).filter(Boolean), border), region);
};
/* Where a vista opens the land (0 shut .. 1 open): what is seen between the clearing's two sides from the place the
 * travelers stop, at every distance - the land falls away there, its ends banks going down into the view: by the road a bank a few metres
 * long, the hills behind it coming down to the valley by long shoulders. */
const shoulder = (p) => 46 + 420 * Math.max(0, 1 - p / PW.PAR.near), WAVER = 10;   // (how long its banks are on the screen at that pace; how far their line wavers)
function openIn(vistas, seed, U, p) {
  let o = 0; const SW = PW.W, PN = PW.PAR.near, V = PW.VISTA;
  for (const [a, b] of vistas) { const un = (a + b) / 2 - V.sit, x = SW / 2 + (U - un / PN - SW / 2) * p, w = (fbm1(U * p / 37, seed + 2181, 2) - 0.5) * 2 * WAVER, slope = shoulder(p); o = Math.max(o, sm(-slope, 40, Math.min(x - (a - un), b - un - x) + w)); }
  return o;
}
PW.viewOpens = openIn;
/* All the land of a band a view from a to b opens, banks and all: [from, to], the road's own pixels. As far as that a piece of the land must be told of it, or one falls away and the next does not. */
PW.viewReach = (a, b, band) => { const SW = PW.W, PN = PW.PAR.near, un = (a + b) / 2 - PW.VISTA.sit; let lo = Infinity, hi = -Infinity;
  for (const p of PW.landBand(band).p) { const far = shoulder(p) + WAVER, U = (x) => un / PN + SW / 2 + (x - SW / 2) / p; lo = Math.min(lo, U(a - un - far)); hi = Math.max(hi, U(b - un + far)); }
  return [lo, hi]; };
/* Is this place kept clear of what stands on the land, for a view? Where the view is a glade in an old wood, the nearest trees stand back and the ranks behind close it; to one that lies beyond, the wood opens all the way. */
const through = (S, vistas) => S.wooded ? vistas.filter((v) => !v[2]) : vistas;
const cleared = (S, vistas, seed, U, p) => { const vs = p < (S.wooded || 0) + 0.02 ? through(S, vistas) : vistas; return vs.length > 0 && openIn(vs, seed, U, p) > 0.12; };
/* Where a picture's things are: the boxes round each run of columns that holds any, so that drawing it does not draw the air between
 * them (a row of hedges as wide as its piece is six parts in seven air). */
function bitsOf(t) {
  const { w, h, rgba: a, emit: e } = t, out = []; let b = null, air = 0;
  for (let x = 0; x < w; x++) { let y0 = h, y1 = -1; for (let y = 0; y < h; y++) if (a[(y * w + x) * 4 + 3] > 0 || (e && e[y * w + x] > 0)) { if (y < y0) y0 = y; y1 = y; }
    if (y1 < 0) { if (b && ++air > 9) { out.push(b); b = null; } continue; }
    air = 0; if (!b) b = [x, y0, x, y1]; else { b[1] = Math.min(b[1], y0); b[2] = x; b[3] = Math.max(b[3], y1); } }
  if (b) out.push(b); return out.map(([x0, y0, x1, y1]) => [x0, y0, x1 - x0 + 1, y1 - y0 + 1]);
}
function piece(region, season, key, b, k, seed, vistas, border) {
  let S = LANDSCAPE[region]; if (!S) return null; S = bordered(S, border);
  const beyond = (U, p) => !!S.border && pastBorder(S.border, U, p) < 0;
  const R = PW.seasonReg(region, key), B = PW.landBand(b), W = K.TEX, J = K.RINGS, M = K.COLS, U0 = k * B.CW, L = new Layer(W, J), snowy = !!R.snow;
  L.x0 = 0; if (snowy) { L.snowy = true; L.snowCol = R.grass; }
  const rowOf = new Float32Array(J * (M + 1));
  const lies = through(S, vistas);   // (the views the land falls away before)
  for (let j = 0; j < J; j++) for (let m = 0; m <= M; m++) { const U = U0 + m * B.CW / M, p = B.p[j], off = p < BOT ? 1 : sm(0, 0.05, joinAt(region, seed, U) - p);   // off: how far off the level by the road, which keeps its height before every view
    rowOf[j * (M + 1) + m] = rowAt(S, seed, U, p) - 0.5 + (off && lies.length ? off * 110 * openIn(lies, seed, U, p) : 0) + (off && S.sea ? off * 130 * sm(0.01, 0.10, seaAt(S, seed, U, p)) : 0); }   // (a ring is a row of the picture on level ground, from its top edge; past its shore the land is not: the sea is)
  const H1 = new Float32Array(W + 2), fams = {}; const fam = (n, c) => fams[n] || (fams[n] = { g: c, hi: ramp(c, 1.13), lo: ramp(c, 0.85), deep: ramp(c, 0.7) });
  const grass = fam("grass", R.grass), dirt = R.dirt || [196, 166, 116], cover = PW.coverOf(region, R, seed);
  L.madeOf(PW.coverStuff(region, R), () => { for (let j = 0; j < J; j++) {
    const p = B.p[j], n = B.n[j], d = CAM.lens.dOf(p), px = mPx(p), stepU = B.CW / n, pz = p * 0.985, dz = CAM.lens.dOf(pz) - d, q = Math.log(d / NEAR);
    for (let i = -1; i <= n; i++) H1[i + 1] = heightAt(S, seed, U0 + (i + 0.5) * stepU, p);
    const mX = stepU * p / px;                          // (true metres a texel spans across)
    for (let i = 0; i < n; i++) {
      const U = U0 + (i + 0.5) * stepU; if (S.border && pastBorder(S.border, U, p) < (S.border.side < 0 ? -OVER : 0)) continue;
      if (p >= BOT && p >= joinAt(region, seed, U)) { const g = cover(Math.floor(U), Math.floor(CAM.GV + (PW.FEET_Y - CAM.GV) * p), p); L.faced(g.up, () => L.set(j * W + i, ...g.c)); continue; }   // (the level by the road: what lies on it - the road, water, flowers - is laid over it, regions.js ground)
      const wx = Math.round(U / stepU), hz = heightAt(S, seed, U, pz), sx = (H1[i + 2] - H1[i]) / (2 * mX), sz = (hz - H1[i + 1]) / dz;
      const l = Math.hypot(sx, 1, sz) / 0.85, nx = -sx / l, ny = -1 / l;   // (level ground faces up as the road's does: GROUND_UP)
      const f = fieldAt(S, seed, U, p), town = inTown(S, seed, U, p), lane = town ? 9 : laneAt(S, seed, U, p), X = U / 15, patch = fbm2(X / 8 + q * 3, q * 26, seed + 2151, 3), cl = hash2(wx >> 1, j, seed + 2152);
      let F = grass, c, mat = null;
      const sown = S.fields[f.kind]; if (snowy) {} else if (f.kind === "wood") F = fam("wood", ramp(R.grass, 0.78)); else if (sown && sown.col && sown.col !== "water") F = fam(f.kind, sown.col === "wheat" ? R.wheat || [222, 196, 112] : sown.col);
      else if (R.patch) { const k = sm(0.42, 0.56, p), pv = (k < 1 ? fbm2(X / 11 + q * 0.7, q * 8.5, seed + 2157, 3) : 0) * (1 - k) + (k > 0 ? fbm2(U / 58, (CAM.GV + (PW.FEET_Y - CAM.GV) * p) / 9, seed + 81, 3) : 0) * k; if (pv > 0.6 - 0.05 * (1 - k)) F = fam("p0", R.patch[0]); else if (pv < 0.38 + 0.04 * (1 - k) && R.patch[1]) F = fam("p1", R.patch[1]); }   // (by the road as the verge has it - regions.js ground - and beyond as growth lies on a hill, in patches some metres broad)
      c = patch > 0.60 ? F.hi : patch < 0.38 ? F.lo : F.g;
      if (sown && sown.rows && Math.floor((f.fa * S.field) / 1.5) % 2 === 0 && p > 0.16) c = c === F.lo ? F.deep : F.lo;   // (sown or cut in rows running back)
      else if (cl > 0.88 && patch > 0.42) c = F.hi; else if (cl < 0.09 && patch < 0.56) c = F.deep;
      // nearer than the first hedges it is turf as the level by the road has it
      if (!snowy && f.kind === "grass" && p > 0.40 + 0.12 * hash2(wx >> 1, j, seed + 2153)) { c = turf(F, Math.round(U), Math.round(CAM.GV + (PW.FEET_Y - CAM.GV) * p), p, seed); const dress = R.dress;
        if (dress && fbm2(U / 20, (CAM.GV + (PW.FEET_Y - CAM.GV) * p) / 6, seed + 78, 2) > 0.60 && hash2(wx, j, seed + 2154) > 0.972) { c = dress[Math.floor(hash2(wx, j, seed + 2155) * dress.length)]; } }
      // still water: the sky low over it, streaked by the air; its banks; a flooded terrace; a terrace's stone face
      let face = null; const brook = f.kind === "mere" ? 99 : streamAt(S, seed, U, p), film = S.crust && R.mirror && !town && lane > 1.4 && p < 0.52 && fbm2(X / 26 + q, q * 5, seed + 2274, 3) < 0.60, pool = f.kind === "mere" || film || brook < 1 || (sown && sown.col === "water" && !snowy && p < 0.5 && lane > 1.4);   // (between flooded fields a lane is a bank)
      let tread = 1; if (S.terrace && p < 0.5 && !town) { const t = Math.max(0, H1[i + 1]) / stepOf(S, p), ft = t - Math.floor(t); if (t > 0.05) { tread = ft > 0.52 ? 1 : 0; if (!tread) { face = "bank"; c = ramp(R.grass, (ft < 0.10 ? 0.52 : 0.66) + 0.08 * (patch - 0.5)); } else if (ft > 0.93) c = ramp(R.grass, 1.12); } }   // (from the road a stepped hill is bands along its contours: a bank in its own shade, a lit lip of what is grown above it)
      if (pool && !face) { const st = fbm2(X / 9, q * 60, seed + 2202, 2), sky = mix(R.sky[1], R.sky[0], 0.35 + 0.4 * sm(0.15, 0.5, p)); face = snowy ? "ice" : "water"; c = snowy ? (st > 0.55 ? [214, 226, 240] : [188, 206, 228]) : ramp(sky, (st > 0.58 ? 1.04 : st < 0.40 ? 0.74 : 0.88) * (1 - 0.30 * sm(0.18, 0.46, p)))   /* (looked down into nearer by: less of the sky in it) */; if (f.kind !== "mere" && !film && brook >= 1 && hash2(wx, j, seed + 2204) > 0.72) c = [122, 186, 96]; }
      if (!pool && brook < 1.9) c = brook < 1.35 ? ramp(dirt, 0.72) : F.deep;                        // (its banks)
      if (S.crust && !pool && lane > 1.2 && !town) { mat = "salt"; c = ramp(F.g, crustTone(X, q, seed)); }
      if (S.seams && !snowy && p < 0.62) { const e = Math.abs(fbm2(X / 34 + q, q * 3.2, seed + 2206, 2) - 0.5), w = 0.034 * sm(0.50, 0.66, fbm2(X / 46, q * 1.8, seed + 2207, 2)); if (e < w) { face = "lava"; c = e < w * 0.45 ? [255, 196, 92] : [236, 96, 44]; } else if (e < w * 2.2) c = F.deep; }
      if (face) { const bank = face === "bank"; L.material(bank ? (snowy ? "snow" : "grass") : face, () => L.faced(bank ? [nx, -0.18] : [0, -0.85], () => L.px(i, j, c, face === "lava" ? true : undefined))); continue; }
      if (town && town.k > 0.4 && Math.hypot(sx, sz) > 0.9) { const bed = hash2(wx >> 2, Math.floor(H1[i + 1] / 0.7), seed + 2241), K0 = S.cliff || (S.rock && S.rock.rock) || [150, 142, 134]; L.material("stone", () => L.faced([nx, -0.12], () => L.px(i, j, ramp(K0, 0.72 + 0.34 * bed)))); continue; }   // (too steep for turf or paving: the rock it is cut in)
      if (town) { const on = PW.townGroundAt(town.P, town.x + (cl - 0.5) * 0.5, town.z); if (on && on !== "green" && town.k > 0.4) { const seam = hash2(Math.floor(town.x * 1.4 + Math.floor(town.z * 0.8) * 0.5), Math.floor(town.z * 0.8), seed + 2240), set = on === "lane" ? dirt : on === "boards" ? [150, 112, 76] : R.snow ? [186, 190, 202] : S.paving || [146, 138, 130];
          if (on === "canal") { const st = fbm2(X / 9, q * 60, seed + 2202, 2); L.material(snowy ? "ice" : "water", () => L.faced([0, -0.85], () => L.px(i, j, ramp(mix(R.sky[1], R.sky[0], 0.5), st > 0.56 ? 0.86 : 0.70)))); continue; }
          L.material(on === "lane" ? "earth" : on === "boards" ? "wood" : "paving", () => L.faced([nx, ny], () => L.px(i, j, ramp(set, on === "stair" ? (Math.floor(town.z / 0.9) % 2 ? 1.08 : 0.84) : 0.90 + 0.22 * seam)))); continue; } }
      if (lane < 1.05 + (cl - 0.5) * 0.4) { const mid = lane < 0.2 && cl > 0.3; if (!mid) { c = snowy ? [206, 212, 226] : lane > 0.42 && lane < 0.72 ? ramp(dirt, 0.84) : dirt; mat = snowy ? "trodden snow" : "earth"; } }
      L.material(mat, () => L.faced([nx, ny], () => L.px(i, j, c)));
    }
  } });
  const n0 = W * J, rl = L.rule || (L.rule = new Uint8Array(n0)); for (let i = 0; i < n0; i++) if (L.a[i] > 0.03 && !rl[i]) rl[i] = 9;
  const out = L.arrays(); out.rowOf = rowOf; out.lights = []; out.standers = []; out.living = [];
  // what stands on it; and what stands near enough to lay its shadow here
  const pad = 700, pp = 0.05;
  // (what is small - a hedge, a wood across the valley - is drawn together with all that stands within a few rings of it, one
  // picture at their one pace: a thousand pictures a frame otherwise. What is large stands alone, at its own.)
  const groups = new Map(), jOf = (p) => (p - B.p[0]) / (B.p[J - 1] - B.p[0]) * (J - 1);
  // (a landform runs across many pieces: each draws the columns over its own stretch, so they meet exactly and none is missed at the picture's edge)
  for (const [U, p, hm, kind, sd, w] of landformsIn(S, seed, b, k, vistas)) { const h = Math.round(hm * mPx(p)); const cut = (u) => Math.round((u - U) * p), a = Math.max(-w, cut(U0)), b = Math.min(w, cut(U0 + B.CW) + 1); if (b <= a) continue;   // (one column shared: at a pace of its own a piece may lie part of a pixel off its neighbour, and the sky show between)
    const row = Math.round(rowAt(S, seed, U, p)) + 2, up = PW.massifRows(kind, h, sd % 9973, region, R, S.rock), T = new Layer(b - a, up + 4); let hor = null; T.stand(up, (Q) => { hor = new Uint8Array(Q.W * Q.H * 2); PW.massif(Q, -a, up, kind, h, sd % 9973, region, R, S.rock, -1e9, 1e9, hor); hor.W = Q.W; }, 0); const st = T.standers && T.standers[0]; if (!st) continue;
{ const w = hor.W, n = new Uint8Array(st.w * st.h * 2); for (let y = 0; y < st.h; y++) n.set(hor.subarray(((y + st.y) * w + st.x) * 2, ((y + st.y) * w + st.x + st.w) * 2), y * st.w * 2); st.hor = n; }   // (the horizon beside each pixel, for its own shadows)
    st.cut = st.y <= 0 && kind; st.root = -(st.x + a); st.y += row - up; st.foot += row - up; st.U = U - U0; st.pace = p; st.ring = clamp(Math.floor(jOf(p)), 0, J - 2); out.standers.push(st); }
  for (const [U, p, hm, kind, sd, lot] of standing(S, seed, U0 - pad, U0 + B.CW + pad, B.p[0] - pp, B.p[J - 1] + pp)) {
    if (kind.startsWith("massif:")) continue;
    const h = hm * mPx(p), wd = lot ? PW.homeModel(lot.kind, lot.seed).r * lot.size / hm : kind.startsWith("own:") && PW.TREES[region] ? ownSize(kind.slice(4), sd, region, season, R).broad * 0.75 : formOf(kind)[0] + ((formOf(kind)[5] || {}).tiers ? 0.03 : formOf(kind)[3] * 0.8), bare = bareNow(kind, sd, season);
    if (U < U0 || U >= U0 + B.CW || p < B.p[0] || p >= B.p[J - 1] || (p > BOT && p >= joinAt(region, seed, U))) continue;
    if (beyond(U, p) || cleared(S, vistas, seed, U, p)) continue;
    const ring = clamp(Math.floor(jOf(p)), 0, J - 2), it = { U, p, h, wd, kind, sd, bare, ring, lot, row: Math.round(rowAt(S, seed, U, p)) + 1 };
    // (whoever lives here is no part of the picture: drawn as they go about, alive.js)
    if (h >= 3.5 && /^(folk|beast)/.test(kind)) { out.living.push({ kind, h, sd, U: U - U0, p, ring, y: it.row - 1 }); continue; }
    for (const [q, dx] of keepers(S, kind, sd)) out.living.push({ kind: q, h: 1.6 * mPx(p), sd: sd + Math.round(dx), U: U - U0 + dx, p, ring, y: it.row + 1 });
    const id = h >= CARD || lot ? "own" + U + "|" + p : "r" + (ring >> 2); if (!groups.has(id)) groups.set(id, []); groups.get(id).push(it);
  }
  const ground = { R, S, region, season, snowy };
  for (const [id, G] of groups) {
    const own = id.startsWith("own"), pc = own ? G[0].p : B.p[Math.min(J - 2, (G[0].ring >> 2) * 4 + 2)], x0 = Math.min(...G.map((o) => (o.U - U0) * pc - o.h * o.wd * 1.5)) - 4, x1 = Math.max(...G.map((o) => (o.U - U0) * pc + o.h * o.wd * 1.5)) + 4;
    const y0 = Math.min(...G.map((o) => o.row - o.h * (o.kind === "farm" || o.kind === "cottage" ? 3 : 1.25))) - 4, y1 = Math.max(...G.map((o) => o.row)) + 3, X0 = Math.floor(x0), Y0 = Math.floor(y0), T = new Layer(Math.ceil(x1) - X0, Math.ceil(y1) - Y0);
    G.sort((a, c) => a.row - c.row); const foot = G[G.length - 1].row - Y0;
    T.stand(foot, (Q) => { for (const o of G) raise(Q, Math.round((o.U - U0) * pc) - X0, o.row - Y0, o, ground); }, 0);
    const st = T.standers && T.standers[0]; if (!st) continue;
    st.cut = (st.x <= 0 || st.x + st.w >= T.W) && G.map((o) => [o.kind, o.lot && o.lot.kind, Math.round(o.h), +o.wd.toFixed(2)]).join(" ");   // (sliced by its own canvas: never, check 19)
    st.root = -(st.x + X0); st.y += Y0; st.foot += Y0; st.U = 0; st.pace = pc; st.ring = Math.max(...G.map((o) => o.ring)); st.bits = bitsOf(st); out.standers.push(st);
    if (G.some((o) => o.lot || o.kind === "farm" || o.kind === "cottage")) { st.sleeps = 1; st.pane = Math.max(3, Math.round(2.4 * mPx(pc))); st.emitListed = true; st.lit = PW.emitLights(st, 0, 0, 1 / mPx(pc), []); }   // (its windows, lights by night)
  }
  out.empty = false; out.guessed = 0;
  return out;
}
Object.assign(PW, { borderLine, borderKind, borderBreadth, landForm: (kind) => FORM[kind], landBare: bareNow, cottage, landSights: (region, seed, U0, U1) => sightsIn(LANDSCAPE[region], seed, U0, U1), landSites: (region, seed, U0, U1, kind) => LANDSCAPE[region] ? standing(LANDSCAPE[region], seed, U0, U1, 0.3, 0.84).filter((o) => o[3] === kind) : [], landKinds: Object.keys(FORM).filter((k) => k !== "farm" && k !== "cottage"), landscapeTrees: (region) => { const S = LANDSCAPE[region]; return S ? [...new Set([...S.trees, ...(S.high || []), ...(S.wet || [])])] : []; }, joinAt, roadBend, landHeight: heightAt, landRowAt: (region, seed, U, p) => rowAt(LANDSCAPE[region], seed, U, p), laneAt: (region, seed, U, p) => LANDSCAPE[region] ? laneAt(LANDSCAPE[region], seed, U, p) : 9, crown });
})(typeof self !== "undefined" ? self : this);
