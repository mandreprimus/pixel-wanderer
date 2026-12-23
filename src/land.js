/* The land: each country's character as its inputs, and what follows from them by shared rules - not a table per
 * question. A country is what it is made of and shaped like (LAND below, with its climate: climate.js COUNTRY) and
 * those answers are worked out from it:
 *   - the soil from the rock, the water and the climate (soilOf): ash over hot ground, salt in a dry basin, sand on a
 *     coast, a fen's mud where it is wettest and flattest, peat on a cold or wet upland, mould under the fungi, leaf
 *     litter under a dense broadleaf wood, a terraced loam where steep wet land is farmed, loam elsewhere;
 *   - the water: a country has streams where enough rain falls on soil that holds it (none on salt, ash or in a dry
 *     land), ponds where its streams can pool - more on flat, wet, settled ground, none where a sea or a marsh already lies
 *     behind - and a river where a wet flat lowland gathers them all (the one network, regions.js: downhill, joining,
 *     never splitting); hot springs where the ground is hot, the water coloured by the rock it rises through;
 *   - the banks from the soil and the people: reeds on soft wet ground, stones where the land is rocky, jetties and a
 *     boathouse where people live and farm, roots under woods, sand on sandy ground;
 *   - building stuff from the land: slate where the rock splits, tile where there is clay, glazed tile where there is
 *     jade, thatch where reeds and straw grow;
 *   - the vista's subject from what stands out most: a caldera over the fire, a mirror on the salt, the drowned in the
 *     marsh, a harbour on the coast, ice in the cold, a cloud sea from the heights, a pithead on the ore, terraces on
 *     the farmed steeps, the great fungi, the river, the great tree, the moor's stones, mills on the windy farmland, and
 *     else the castle on its crag.
 * tests/checks.js 30 holds each country to its answers (each still recognisable). */
(function (G) {
"use strict";
const PW = G.PW;
/* The rocks: what each is like (its colour as stone; whether it splits into slates; clay weathered from it; the colour a
 * spring takes rising through it). */
const ROCK = {
  limestone: { col: [140, 138, 128] }, sandstone: { col: [128, 124, 120], clay: true }, mudstone: { col: [128, 124, 120], clay: true },
  redstone: { col: [128, 104, 96], clay: true }, peat: { col: [96, 100, 92] }, chalkmarl: { col: [110, 96, 120] },
  granite: { col: [130, 136, 150], slate: true }, gritstone: { col: [148, 140, 132], slate: true }, salt: { col: [196, 188, 176] },
  heights: { col: [150, 146, 156] }, chalk: { col: [176, 164, 140] }, basalt: { col: [92, 84, 96], spring: [84, 212, 204] },
  jade: { col: [150, 160, 150], glaze: [60, 110, 96] }, ironstone: { col: [150, 96, 72], clay: true },
};
/* Each country as its inputs: rock; relief (0 flat .. 1 the heights); coast (the sea alongside); basin (open water lying
 * behind the land: "marsh", "salt"); heat (the ground's own fire, 0..1); ore (worked for metal); woods (what stands as
 * its trees: broadleaf, ember (the red wood), conifer, fungal, heath, bamboo, crystal, none); farmed and settled (0..1). */
const LAND = {
  greenmere: { rock: "limestone", relief: 0.35, woods: "broadleaf", farmed: 0.7, settled: 0.8 },
  applewick: { rock: "sandstone", relief: 0.3, woods: "broadleaf", farmed: 0.9, settled: 0.6, sandy: true },
  reedwater: { rock: "mudstone", relief: 0.1, woods: "broadleaf", farmed: 0.5, settled: 0.65, sandy: true },
  emberwood: { rock: "redstone", relief: 0.4, woods: "ember", farmed: 0.1, settled: 0.35 },
  glimmerfen: { rock: "peat", relief: 0.05, basin: "marsh", woods: "broadleaf", farmed: 0.1, settled: 0.4 },
  mycelium: { rock: "chalkmarl", relief: 0.4, woods: "fungal", farmed: 0, settled: 0.15 },
  frostspire: { rock: "granite", relief: 0.9, woods: "conifer", farmed: 0, settled: 0.4 },
  skyreach: { rock: "heights", relief: 1, woods: "none", farmed: 0.1, settled: 0.2 },
  saltglass: { rock: "salt", relief: 0.05, basin: "salt", woods: "none", farmed: 0, settled: 0.1 },
  bramblemoor: { rock: "gritstone", relief: 0.5, woods: "heath", farmed: 0.2, settled: 0.3 },
  deepwood: { rock: "mudstone", relief: 0.4, woods: "conifer", dense: true, farmed: 0, settled: 0.1 },
  tidewatch: { rock: "chalk", relief: 0.4, coast: true, woods: "broadleaf", farmed: 0.3, settled: 0.7, trade: true },   // (trade: what the sea or the line brings - slate from elsewhere)
  cinderveil: { rock: "basalt", relief: 0.6, heat: 0.9, woods: "crystal", farmed: 0, settled: 0.15 },
  jadestep: { rock: "jade", relief: 0.7, woods: "bamboo", farmed: 0.8, settled: 0.5 },
  rustfield: { rock: "ironstone", relief: 0.3, ore: true, woods: "broadleaf", farmed: 0.2, settled: 0.5, trade: true },
};
const L0 = { rock: "limestone", relief: 0.4, woods: "broadleaf", farmed: 0.3, settled: 0.3 };
const landIn = (rg) => LAND[rg] || L0;
const climateIn = (rg) => (PW.CLIMATE_IN && PW.CLIMATE_IN[rg]) || { warm: 0, damp: 0.55, exposed: 0.5 };
const memo = new Map(), once = (k, f) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };

function soilOf(rg) { return once("soil" + rg, () => { const L = landIn(rg), C = climateIn(rg);
  if (L.heat >= 0.5) return "ash";
  if (L.basin === "salt") return "salt";
  if (L.coast) return "sand";
  if (L.woods === "fungal") return "mould";
  if (C.damp >= 0.9 && L.relief <= 0.2) return "fen";
  if (L.relief >= 0.6 && C.damp >= 0.8 && L.farmed >= 0.5) return "terrace";
  if (L.woods === "ember") return "litter";
  if ((C.damp >= 0.7 && L.relief >= 0.45) || (coldLand(rg) && L.relief >= 0.6)) return "peat";
  return "loam"; }); }
/* Land so cold the year round that its stone and its bark are ice-dark and its crystals are ice (the peat rule's cold). */
const coldLand = (rg) => climateIn(rg).warm <= -8;
/* Ground that holds no life and no snow: a salt crust, the warm ash of a lava field. */
/* What standing water takes up from the soil it lies in, as a material: a bog's brown, a fen's green, over earth the dark olive of a pond; ash, salt and sand give it nothing. */
const WATER_OF = { peat: "peat water", fen: "marsh water", ash: "water", salt: "water", sand: "water" };
const standingWater = (rg) => WATER_OF[soilOf(rg)] || "pond water";
const bareGround = (rg) => { const s = soilOf(rg); return s === "salt" || s === "ash"; };
/* Open farmed grassland between broadleaf trees: meadows and orchards. */
const isMeadow = (rg) => { const L = landIn(rg); return L.woods === "broadleaf" && L.farmed >= 0.6; };
/* Streams cross the road where rain falls on ground that holds it: none on salt or ash, none in a dry land. */
const hasStreams = (rg) => !bareGround(rg) && climateIn(rg).damp >= 0.4;
/* The kind of stream, by its soil (regions.js STREAM_LOOK: its bed, its stones, its plants and crossings). */
const STREAM_BY_SOIL = { loam: "meadow", peat: "moor", fen: "fen", litter: "ember", terrace: "terrace", mould: "glow", sand: "sand" };
const streamKind = (rg) => hasStreams(rg) ? STREAM_BY_SOIL[soilOf(rg)] || "meadow" : null;
/* A river: a wet flat lowland where the streams gather (no sea or marsh to take them first). */
const hasRiver = (rg) => { const L = landIn(rg), C = climateIn(rg); return C.damp >= 0.75 && L.relief <= 0.25 && !L.basin && !L.coast; };
/* Hot springs: hot ground; the water coloured by the rock it rises through. */
const hotSpring = (rg) => { const L = landIn(rg); return L.heat >= 0.5 ? (ROCK[L.rock].spring || [120, 200, 190]) : null; };
/* How often ponds lie beside the road: a threshold on slow noise (regions.js ground; lower is more often), or null for
 * none. A river's country: its river (low, so the water runs the whole way). None where open water lies behind or on the
 * coast, in a dense wood, or in a dry land without springs; more on flat, wet, settled ground; hot ground's springs. */
function lakeThreshold(rg) { return once("lake" + rg, () => { const L = landIn(rg), C = climateIn(rg);
  if (hasRiver(rg)) return 0.3;
  if (L.basin || L.coast || L.dense) return null;
  if (L.heat >= 0.5) return 0.66;
  if (C.damp < 0.35 || L.relief >= 0.95) return null;
  return Math.round((0.8 - 0.06 * C.damp - 0.05 * (1 - L.relief) - 0.05 * L.settled + 0.04 * (L.woods === "ember" || L.woods === "fungal" ? 0 : 0)) * 100) / 100; }); }
/* A pond's banks, the kinds a stretch of shore can be (more of a kind: more often). */
function pondBanks(rg) { return once("banks" + rg, () => { const L = landIn(rg), C = climateIn(rg), s = soilOf(rg), out = [];
  if (C.damp >= 0.5 && s !== "peat") out.push("reeds", "reeds"); else if (C.damp >= 0.5) out.push("reeds");
  if (L.relief >= 0.4 || ROCK[L.rock].slate) out.push("stones", "stones"); else if (L.relief >= 0.25 && !L.sandy) out.push("stones");
  if (L.settled >= 0.3 && L.woods !== "ember" && L.woods !== "fungal") out.push("jetty");
  if (L.settled >= 0.6 && L.farmed >= 0.5 && !L.sandy) out.push("boathouse"); else if (L.settled >= 0.6 && L.farmed >= 0.5 && C.damp >= 0.75) out.push("boathouse");
  if (L.woods === "ember" || L.woods === "fungal") out.push("roots", "roots");
  if (L.sandy) out.push("sand");
  return out.length ? out : ["reeds"]; }); }
/* The country's own stone (a pond's and a stream's stones, the rock a traveler sits on). */
const stoneOf = (rg) => ROCK[landIn(rg).rock].col;
/* A beach: on a coast, now and then the land falls away and the road runs along the sand (regions.js beachSpan). */
const beachOf = (rg) => landIn(rg).coast ? { cell: 7000, odds: 0.75, len: 2400 } : null;
/* Roofs, from what the land gives (vistas.js; a town's own: arch.js): glazed tile where there is jade, slate where the
 * rock splits, tile where it weathers to clay (and the clay's colour), thatch where reeds and straw grow on wet farmland;
 * null: the vista's own mix. */
function roofsOf(rg) { return once("roof" + rg, () => { const L = landIn(rg), R = ROCK[L.rock], C = climateIn(rg);
  if (R.glaze) return [R.glaze, [176, 58, 46]];
  if (R.slate) return L.farmed >= 0.2 && C.damp >= 0.7 ? [[110, 106, 116], [150, 130, 96]] : [[96, 100, 124], [120, 110, 120]];
  if (R.clay && (L.woods === "ember" || L.ore)) return L.ore ? [[150, 84, 52], [120, 76, 56]] : [[176, 58, 46], [150, 50, 44]];
  return null; }); }
/* What a house is built of here (regions.js townHouse: the country's own architecture - its forms, its heart, its paint -
 * built in what the land gives): walls of brick where there is clay, of stone where the rock is hard, timber-framed or
 * planked where there are woods, limewashed plaster on lime or over clay; roofs of slate (or stone slates) where the rock
 * splits or is a limestone, tile where there is clay or jade, thatch where reeds and straw grow on wet farmland, shingle
 * from the conifers. A trading place (the sea, the line) has whatever its builders choose. */
const HARD = new Set(["granite", "gritstone", "limestone", "basalt", "chalk", "jade", "heights"]);
function materialsOf(rg) { return once("mat" + rg, () => { const L = landIn(rg), R = ROCK[L.rock], C = climateIn(rg);
  if (L.trade) return null;
  const walls = new Set(), roofs = new Set();
  if (R.clay) { walls.add("brick"); roofs.add("tile"); walls.add("plaster"); }
  if (HARD.has(L.rock)) walls.add("stone");
  if (L.rock === "limestone" || L.rock === "chalk") { walls.add("plaster"); roofs.add("slate"); }
  if (R.slate) roofs.add("slate"); if (R.glaze) { roofs.add("tile"); walls.add("plaster"); }
  if (["broadleaf", "ember"].includes(L.woods)) walls.add("timber"); if (L.woods === "conifer") { walls.add("planks"); roofs.add("shingle"); }
  if (C.damp >= 0.5 && L.farmed >= 0.5) roofs.add("thatch");
  return { walls, roofs }; }); }
/* An authored list kept to what the land gives (all of it when none is given: the land then decides nothing). */
const ofLand = (list, given) => { if (!given) return list; const k = list.filter((x) => given.has(x)); return k.length ? k : list; };
/* The vista's subject: what stands out most in this land (vistas.js compose). */
function subjectOf(rg) { return once("subj" + rg, () => { const L = landIn(rg), C = climateIn(rg);
  if (L.heat >= 0.5) return "caldera";
  if (L.basin === "salt") return "mirror";
  if (L.basin === "marsh") return "drowned";
  if (L.coast) return "harbour";
  if (C.warm <= -8) return "ice";
  if (L.relief >= 0.95) return "cloudsea";
  if (L.ore) return "pithead";
  if (L.relief >= 0.6 && L.farmed >= 0.6) return "terraces";
  if (L.woods === "fungal") return "shroom";
  if (L.dense) return "glade";
  if (hasRiver(rg)) return "lake";
  if (L.woods === "ember") return "tree";
  if (L.woods === "heath") return "stones";
  if (L.farmed >= 0.85) return "mills";
  return "castle"; }); }
/* Each country's two vistas ): its subject, and a second view of the same
 * land, each after a master's picture of its kind - only those painted so far (PAINTED: vistas.js compose
 * draws each; check 14 holds it to that), so a place never opens on an empty card. A place takes one of the two by its
 * own cell (regions.js vistaSpan). Here, not in vistas.js: the land's builders (the workers) ask it too. */
const SECOND = { castle: "oxbow", tree: "hillcity", drowned: "canalcity", shroom: "grotto", ice: "glacier", cloudsea: "skycity",
  mirror: "glasscity", stones: "storm", harbour: "lighthouse", caldera: "lavafall", terraces: "karstcity", pithead: "canyon", mills: "orchard", lake: "cataract" };
const PAINTED = new Set(["castle", "tree", "shroom", "mills", "lake", "harbour", "stones", "drowned", "ice", "cloudsea", "mirror", "caldera", "terraces", "pithead",
  "glade", "oxbow", "hillcity", "canalcity", "grotto", "glacier", "skycity", "glasscity", "storm", "lighthouse", "lavafall", "karstcity", "canyon", "orchard", "cataract"]);
function subjectsOf(rg) { const a = subjectOf(rg); return [a, SECOND[a]].filter((k) => k && PAINTED.has(k)); }
/* The rows of open water lying behind the land (a marsh's, the salt's film, the flooded terraces), where its glints
 * travel (life.js glints): from the water layer as the land builds it (regions.js; engine.js PLANES). */
function waterRows(rg, R) { const L = landIn(rg), { H, G0 } = PW;
  if (L.basin === "marsh") return [H * 0.66, G0 + 2];
  if (L.basin === "salt") return [H * 0.70, G0 + 2];
  if (soilOf(rg) === "terrace" && R && R.flooded !== false) return [H * 0.715, G0 + 2];
  return null; }
/* The lie of the land along the road: one height field (0 low .. 1 high), the long swells of hill and vale (scaled by the
 * relief) with the small rises and hollows on them. Water runs down it: a stream crosses the road at the bottom of each
 * vale (the field's lowest point for 1300 px either way, where enough ground drains to it: deeper vales in a drier land),
 * and ponds lie in its hollows (regions.js ground: where the land lies lowest; a stream on a pond's way runs into it). */
const swell = (rg, wx, seed) => PW.fbm1(wx / 1300, seed + 530, 3);
function heightAt(rg, wx, seed) { const L = landIn(rg); return clamp01(0.5 + (swell(rg, wx, seed) - 0.5) * (0.5 + 0.6 * L.relief) + (PW.fbm1(wx / 240, seed + 500, 2) - 0.5) * 0.8); }
const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
/* How low the land lies here for a pond, 0..1 (1 - the height; its spread kept as the old pond noise's). */
const lowness = (rg, wx, seed) => 1 - heightAt(rg, wx, seed);
const STEP = 100, REACH = 13, bedMemo = new Map();
function streamsAlong(rg, seed, x0, x1) {
  if (!hasStreams(rg)) return [];
  const C = climateIn(rg), need = 0.07 + 0.1 * (1 - C.damp), out = [];
  // (on the whole field, a little smoothed - the bed a stream has worn - so it runs where the land is lowest, into the
  // hollows the ponds lie in; kept per grid point: streamsIn is asked by every piece and the walk)
  const hs = (g) => { const k = rg + g + ":" + seed; let v = bedMemo.get(k); if (v === undefined) { v = 0; for (let d = -2; d <= 2; d++) v += heightAt(rg, g * STEP + d * 40, seed) / 5;
    if (bedMemo.size > 20000) bedMemo.clear(); bedMemo.set(k, v); } return v; };
  for (let g = Math.floor((x0 - 80) / STEP); g <= Math.ceil(x1 / STEP); g++) { const x = g * STEP, h = hs(g);
    let low = true, rim = 0; for (let j = 1; j <= REACH && low; j++) { const a = hs(g - j), b = hs(g + j); if (a <= h || b < h) low = false; rim = Math.max(rim, Math.min(a, b)); }
    if (low && rim - h >= need) { const xs = x + (PW.hash01(g, seed + 641) - 0.5) * 60; if (xs >= x0 && xs < x1) out.push(xs); } }
  return out;
}
/* How far a stream falls on its way down to the road, 0 (a level meadow brook) .. 1 (a mountain torrent): the depth of its
 * vale in the height field and the country's relief. A steep stream breaks over rapids and falls in steps (a cascade);
 * a gentle one lingers in pools (regions.js stream). */
function streamDrop(rg, x, seed) { const L = landIn(rg), h = heightAt(rg, x, seed);
  let rim = h; for (const d of [-500, -300, 300, 500]) rim = Math.max(rim, heightAt(rg, x + d, seed));
  return clamp01((rim - h) * 1.6 * 1.4 * Math.pow(L.relief, 1.3)); }
Object.assign(PW, { streamDrop, materialsOf, ofLand, heightAt, lowness, streamsAlong, LAND, ROCK, soilOf, standingWater, bareGround, isMeadow, coldLand, hasStreams, streamKind, hasRiver, hotSpring, lakeThreshold, pondBanks, stoneOf, beachOf, roofsOf, subjectOf, subjectsOf, waterRows, VISTA_PAINTED: PAINTED });
})(typeof self !== "undefined" ? self : this);
