/* Pixel Wanderer: how each town lies on its land: one plan, in metres, that everything in the town is set out by (docs/world/CULTURES.md "Town plan").
 *   PW.townPlan(region, seed, U) -> the plan of the town at U along the road, or null. x: metres along the road from the town's middle;
 *   z: metres back from the edge of the road's own ground (ZERO m from the eye).
 *   { U, R (its half length), deep, lots: [{ x, z, kind, yaw, seed, size }], ways: [{ x0, z0, x1, z1, w, of }], open: [{ x, z, rx, rz, of }], trees: [[x, z, m high, kind]],
 *     hill(x, z) -> how high its ground stands, m; sea(x, z), on a coast -> how far out past its shore a place lies, m (under 0: land) }
 * Houses in a row stand side by side and touch; any others keep a yard between them (tests/settlements.js holds every plan to it). */
(function (root) {
"use strict";
const PW = root.PW, { hash01 } = PW, { abs, atan2, sin, cos, exp, hypot, max, min, round, PI, floor } = Math, ZERO = PW.CAM.lens.dNear;
/* Half a house's front and half its depth, m, walls and all that stands out of them. */
const FOOT = { canalhouse: [2.8, 4.4], warehouse: [5.8, 5.5], skyhouse: [5.0, 3.4], limestone: [5.6, 4.2], thatched: [5.1, 4.0], timbered: [3.9, 3.8], gabled: [3.4, 4.2], longhouse: [7.4, 3.6], minka: [5.9, 4.4], villa: [4.4, 4.1], tower: [3.1, 3.1], terrace: [6.1, 3.3], shed: [4.2, 3.0], stepgable: [2.8, 4.4],
  stilt: [4.6, 4.4], horsehead: [4.4, 4.2], harbour: [2.85, 3.6], rockhouse: [2.8, 3.6], skiff: [2.5, 1.2], saltdome: [5.8, 4.2], chalet: [5.2, 5.2], monastery: [5.2, 4.6], ashtower: [3.2, 3.2], caphouse: [5.6, 5.2], stump: [4.4, 4.2],
  spire: [5.8, 3.2], broach: [5.9, 3.2], square: [5.8, 3.2], onion: [5.8, 3.2], pagoda: [3.7, 3.7], whitepagoda: [3.7, 3.7], belfry: [2.4, 2.4], light: [5.0, 2.8], well: [1.8, 1.4], pump: [2.1, 0.7], bench: [1.1, 0.4], stall: [2.2, 1.6], stack: [2.4, 2.4], crystal: [3.0, 2.6] };
/* The corners of the ground a building stands on, m metres clear of it; and whether two such stand apart. */
const cornersOf = (o, m) => { const [w, d] = FOOT[o.kind].map((v) => v * o.size + m), c = cos(o.yaw), s = sin(o.yaw); return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([a, b]) => [o.x + a * c + b * s, o.z + a * s - b * c]); };
const apart = (A, B) => [A, B].some((P) => [0, 1].some((k) => { const n = [P[k][1] - P[k + 1][1], P[k + 1][0] - P[k][0]], on = (Q) => Q.map((q) => q[0] * n[0] + q[1] * n[1]), a = on(A), b = on(B); return max(...a) <= min(...b) || max(...b) <= min(...a); }));
PW.OVERLOOK = 10.6;   // (how high the eye is over a far place's ground and water where the road gives a view of it, unless its plan says otherwise, m)
/* A plan being drawn: lots, rows, streets. */
function drawing(rg, cell) {
  const P = { lots: [], ways: [], open: [], trees: [], deep: 60, eye: PW.OVERLOOK, hill: () => 0 }, r = (k) => hash01(cell * 31 + k, 1701 + rg.length * 7 + rg.charCodeAt(0));
  const kindOf = (k, floors = 2) => { const K = PW.houseKinds(rg, floors); return K[floor(r(900 + k) * K.length)]; }, U = PW.usesOf(rg), wide = (kind) => FOOT[kind][0]; if (U) for (const [use, foot] of [["shop", [3.8, 4.6]], ["hall", [7.1, 4.0]], ["work", [7.9, 3.8]]]) FOOT[U[use]] = FOOT[U[use]] || foot;
  /* What is built on a plot by where it lies: shops where the town is busiest, one hall among them, what needs room and makes smoke out at its edge, homes everywhere */
  const useAt = (x, z, k) => { if (!U) return null; const busy = max(0, 1 - hypot(x, z - P.deep * 0.3) / 62), q = r(1300 + k); return q < 0.4 * busy ? U.shop : busy > 0.35 && q > 0.9 && !P.lots.some((o) => o.kind === U.hall) ? U.hall : q > 0.76 + 0.24 * busy ? U.work : null; };
  /* the plots already laid out, each put to its use where the building fits: clear of its neighbours and of the ways */
  P.settle = () => { P.lots.forEach((o, k) => { if (!o.own) return; const kind = useAt(o.x, o.z, k); if (!kind) return; const at = cornersOf(Object.assign({}, o, { kind }), 0.6), clear = [...at, [o.x, o.z]].every(([x, z]) => !["street", "canal", "stair"].includes(PW.townGroundAt(P, x, z)) && abs(x) < 90 && z > -1); if (clear && P.lots.every((e) => e === o || apart(at, cornersOf(e, 0.6)))) o.kind = kind; }); };
  P.r = r;
  P.put = (x, z, yaw, o = {}) => { const n = P.lots.length; P.lots.push({ x, z, yaw, kind: o.kind || kindOf(n, o.floors), seed: (cell * 97 + n * 13 + 5) % 9973, size: o.size || 1, row: o.row, own: !o.kind }); };
  P.to = (x, z, tx, tz, o) => P.put(x, z, atan2(tx - x, z - tz), o);          // (its front toward a place)
  /* houses side by side from (x0, z0) toward (x1, z1), their fronts to the left of that line as one goes (side -1: to the right) */
  P.row = (x0, z0, x1, z1, side = 1, o = {}) => { const L = hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, yaw = atan2(-uz * side, ux * side), id = P.lots.length + 1; let s = 0; for (;;) { const last = P.lots[P.lots.length - 1], use = o.kind ? null : useAt(x0 + ux * s, z0 + uz * s, P.lots.length); let kind = o.kind || (use && !(last && last.row === id && last.kind === use) && use) || kindOf(P.lots.length, 2), w = wide(kind); if (s + 2 * w > L + 0.5 && !o.kind) { kind = kindOf(P.lots.length, 2); w = wide(kind); } if (s + 2 * w > L + 0.5) break; const c = s + w; P.put(x0 + ux * c, z0 + uz * c, yaw, { kind, row: id }); s += 2 * w; } };
  P.way = (x0, z0, x1, z1, w, of = "street") => P.ways.push({ x0, z0, x1, z1, w, of });
  return P;
}
const PLAN = {
  /* a loose village round a green: the church across it, cottages about its edge each facing it, lanes leaving its corners, orchards behind */
  greenmere(P) { const { r } = P, cx = 0, cz = 24; P.deep = 78; P.open.push({ x: cx, z: cz, rx: 33, rz: 17, of: "green" }); P.to(14, 57, 0, 20, { kind: "spire" });
    [[-13, 50], [-33, 47], [-48, 33], [36, 50], [50, 35], [-47, 13], [48, 15]].forEach(([x, z], i) => P.to(x + 3 * (r(i) - 0.5), z + 3 * (r(i + 9) - 0.5), cx + x * 0.25, cz - 6, { floors: 1 + (i % 3 === 1) }));
    P.put(-70, 8 + 4 * r(20), 0.35); P.put(71, 9 + 4 * r(21), -0.4); P.put(-66, 38, 0.8); P.put(68, 44, -0.7);
    P.way(-36, 14, -20, 41, 4, "lane"); P.way(-20, 41, 22, 43, 4, "lane"); P.way(22, 43, 38, 16, 4, "lane"); P.way(38, 16, 41, -8, 4, "lane"); P.way(-36, 14, -38, -8, 4, "lane"); P.way(2, 42, 4, 90, 3, "lane");
    P.trees.push([-20, 25, 11, "oak"], [16, 18, 9, "lime"], [-24, 62, 6, "apple"], [-40, 60, 6, "apple"], [-32, 66, 6, "apple"], [54, 58, 6, "apple"], [46, 62, 6, "apple"], [-58, 24, 9, "birch"], [60, 26, 10, "beech"]);
    P.put(5, 27, 0.3, { kind: "well" }); P.put(-13, 21, 0.5, { kind: "bench" }); P.put(22, 24, -0.6, { kind: "bench" }); },
  /* a walled market town: its high street running back from the road between unbroken rows, the church closing the view at its head */
  applewick(P) { P.deep = 100; P.way(0, -8, 0, 78, 11); P.row(-10.2, 5, -10.2, 68, -1); P.row(10.2, 5, 10.2, 68, 1); P.put(0, 92, 0.12, { kind: "broach" });
    for (const s of [-1, 1]) { P.row(s < 0 ? -72 : 20, 7, s < 0 ? -20 : 72, 7, 1); P.row(s < 0 ? -58 : 24, 36, s < 0 ? -24 : 58, 36, 1); P.way(s * 16, 21, s * 74, 21, 6); }
    P.trees.push([-78, 26, 7, "apple"], [78, 26, 7, "apple"], [-66, 50, 7, "apple"], [66, 52, 7, "chestnut"]);
    P.put(-11.5, 80, 0.4, { kind: "pump" }); for (const [x, z, w] of [[-14, 1, 0.3], [14.5, 0.5, -0.3]]) P.put(x, z, w, { kind: "stall" }); },
  /* made land, dead level: a canal before the houses and another running back at right angles, tall houses shoulder to shoulder on every quay, the belfry at the canal's head */
  reedwater(P) { P.deep = 92; P.way(0, -8, 0, 74, 9, "canal"); P.way(-8, 0, -8, 74, 5, "quay"); P.way(8, 0, 8, 74, 5, "quay"); P.row(-15, 8, -15, 68, -1); P.row(15, 8, 15, 68, 1); P.put(0, 84, 0.1, { kind: "belfry" });
    for (const s of [-1, 1]) { P.row(s < 0 ? -65 : 25, 5, s < 0 ? -25 : 65, 5, 1); P.row(s < 0 ? -60 : 28, 42, s < 0 ? -28 : 60, 42, 1); P.way(s * 20, 30, s * 70, 30, 8, "canal"); }
    P.trees.push([-72, 12, 13, "poplar"], [-76, 16, 14, "poplar"], [72, 12, 13, "poplar"], [77, 17, 14, "poplar"]);
    P.put(-20, 1, 0.2, { kind: "bench" }); P.put(21, 0.5, -0.25, { kind: "pump" }); },
  emberwood(P, cell) { const { r } = P;
    if (PW.forestValley("emberwood", cell)) { P.deep = 80;   /* a valley hamlet: farmhouses among their fields, all turned the same way to the wind; the pagoda up the slope among the maples */
      const w = 0.28 + 0.35 * r(32); P.hill = (x, z) => 9 * max(0, (z - 36) / 40); [[-62, 10], [-34, 22], [-8, 8], [20, 26], [44, 9], [68, 24], [4, 46], [38, 50], [-56, 44]].forEach(([x, z], i) => P.put(x + 5 * (r(i) - 0.5), z + 4 * (r(i + 9) - 0.5), w, { kind: i % 4 === 3 ? "villa" : "minka" })); P.put(-24, 66, 0.2, { kind: "pagoda" });
      P.way(-24, 60, -20, -8, 2.6, "lane"); P.way(-70, 32, 74, 38, 2.6, "lane"); P.trees.push([-44, 60, 10, "maple"], [-10, 68, 11, "maple"], [-34, 74, 9, "maple"], [22, 66, 10, "maple"], [56, 40, 9, "maple"], [-46, 8, 8, "maple"], [30, 6, 8, "maple"]); return; }
    /* a hill town: a crown on its hill - a ring of houses along the wall, a smaller ring above it, the old families' towers at the top */
    P.deep = 96; const cz = 50; P.hill = (x, z) => 17 * exp(-((x / 40) ** 2) - ((z - cz) / 27) ** 2); for (let i = 0; i < 8; i++) { const a = (i < 4 ? -1 : 1) * (0.25 + 0.35 * (i % 4)), x = 47 * sin(a), z = cz - 31 * cos(a); P.put(x, z, atan2(sin(a) * 0.9, cos(a))); }
    for (let i = 0; i <= 3; i++) { const a = -1.05 + 2.1 * i / 3, x = 24 * sin(a), z = cz - 13 * cos(a); P.put(x, z, atan2(sin(a) * 0.8, cos(a)), { kind: "villa" }); } P.put(-7, cz + 6, 0.3, { kind: "tower" }); P.put(6, cz + 9, -0.2, { kind: "tower", size: 0.86 });
    P.way(0, -8, 0, 31, 5); P.trees.push([-62, 20, 11, "cypress"], [-66, 26, 12, "cypress"], [62, 18, 11, "cypress"], [66, 25, 12, "cypress"], [-58, 44, 8, "maple"], [60, 46, 8, "maple"]); },
  /* chalets scattered up the meadow, each on its own patch at its own height, eaves to the valley; a small cluster round the church on the floor */
  frostspire(P) { const { r } = P; P.deep = 110; P.hill = (x, z) => 17 * max(0, (z - 22) / 88) ** 1.15; P.put(2, 24, 0.25, { kind: "onion" }); [[-21, 13], [25, 12], [-52, 20], [54, 30], [-30, 44], [22, 50], [-66, 58], [-4, 72], [44, 76], [74, 56]].forEach(([x, z], i) => P.put(x + 6 * (r(i) - 0.5), z + 5 * (r(i + 12) - 0.5), 0.5 * (r(i + 24) - 0.5)));
    P.way(4, -8, 4, 16, 4, "lane"); P.way(4, 16, -30, 36, 2.6, "lane"); P.way(4, 16, 22, 42, 2.6, "lane"); P.trees.push([-40, 30, 11, "spruce"], [36, 38, 12, "spruce"], [-14, 58, 10, "spruce"], [60, 14, 11, "larch"], [-76, 34, 12, "spruce"], [10, 90, 11, "spruce"]);
    P.put(10, 12, -0.3, { kind: "pump" }); P.put(-6, 11, 0.4, { kind: "bench" }); },
  /* a hamlet at a crossroads and hardly that: long low farms far apart, walls and tracks between them */
  bramblemoor(P) { const { r } = P; P.deep = 60; [[-46, 14], [-12, 34], [26, 10], [62, 30]].forEach(([x, z], i) => P.put(x + 5 * (r(i) - 0.5), z + 4 * (r(i + 7) - 0.5), (r(i + 14) - 0.5) * 0.9)); P.way(6, -8, -2, 80, 3, "lane"); P.way(-80, 24, 84, 20, 2.6, "lane"); P.trees.push([-26, 20, 6, "thorn"], [40, 26, 6, "rowan"], [10, 48, 6, "thorn"]);
    P.put(12, 24.5, 0.4, { kind: "well" }); },
  /* tower houses in knots of three and four about small yards, for warmth, on a knoll under the crystal; alleys between the knots */
  cinderveil(P) { const { r } = P; P.deep = 94; P.hill = (x, z) => 11 * exp(-((x / 52) ** 2) - ((z - 56) / 30) ** 2); P.put(0, 58, 0.2, { kind: "crystal" });
    [[-22, 15], [21, 16], [-54, 19], [54, 20], [-27, 53], [28, 55], [2, 81]].forEach(([x, z], g) => { const n = 3 + (r(g) > 0.5), a0 = r(g + 9) * 6; for (let i = 0; i < n; i++) { const a = a0 + i / n * 6.283; P.put(x + 7.4 * cos(a), z + 7.4 * sin(a), -0.25 * cos(a)); } P.open.push({ x, z, rx: 9, rz: 8, of: "yard" }); }); P.way(0, -8, 0, 50, 7); P.way(-66, 34, 66, 35, 5); },
  /* rows along the contours, back to the mountain and face to the river, stairs straight up through them, the pagoda over all */
  jadestep(P) { P.deep = 96; P.hill = (x, z) => 0.17 * max(0, z - 12); P.way(0, -8, 0, 84, 5.5, "stair");
    for (const [z, n, o] of [[6, 3, 0], [31, 3, 6], [57, 2, 0]]) for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const x = s * (11 + o * (s > 0 ? 1 : 0.3) + i * 15.5); P.put(x, z + 2.4 * cos(x / 24), 0.22 * sin(x / 22)); } P.put(9, 86, 0.2, { kind: "whitepagoda" });
    for (const z of [18, 44]) P.way(-66, z, 66, z, 3.5); P.trees.push([-56, 32, 9, "bamboo"], [58, 34, 9, "bamboo"], [-42, 60, 9, "bamboo"], [44, 60, 8, "maple"], [-22, 76, 9, "bamboo"]); },
  /* a little fishing town on a low shore, close by the road: painted houses in twos and threes along one quay, gable to the water, lanes and drying ground between them, a second loose row behind on the rise;
   * the quay opens in the middle on a small harbour, boats drawn up on its slip and moored beyond, a mole with the light, the sea past it */
  tidewatch(P) { const { r } = P, up = (a, b, v) => { const t = max(0, min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }, mole = (x, z) => { const t = max(0, min(1, (z - 20) / 34)); return 2.4 - hypot(x - 27 - 5 * t, z - 20 - 34 * t); }; P.deep = 70;
    P.sea = (x, z) => -max(13 + 3 * sin(x / 17) + 48 * (up(-9, -15, x) + up(29, 36, x)) - z, mole(x, z)); P.hill = (x, z) => 3.4 * up(20, 34, z) * (up(-14, -24, x) + up(36, 46, x)) + 1.1 * up(0, 1, mole(x, z));
    for (const [x0, n, z] of [[-70, 2, 9], [-53, 3, 7], [-31, 2, 8.5], [38, 3, 7], [60, 2, 9]]) for (let i = 0; i < n; i++) P.put(x0 + i * 7.1, z + 1.6 * r(x0 + i + 90), 0.12 * (r(x0 + i + 120) - 0.5));
    for (const [x, z] of [[-64, 27], [-46, 30], [-27, 26], [47, 28], [66, 31]]) P.put(x + 3 * (r(x + 150) - 0.5), z, 0.5 * (r(x + 170) - 0.5)); P.put(31.6, 52, -0.2, { kind: "light" });
    [[-5, 9, 0.5], [2, 8.4, 0.35], [9, 9.4, 0.55], [-2, 27, 0.2], [12, 36, -0.25], [18, 22, 0.3]].forEach(([x, z, yaw]) => P.put(x, z, yaw, { kind: "skiff" })); P.way(-76, 1, 76, 1, 5, "quay"); P.way(-8, 6, 24, 6, 8, "quay");
    P.way(-37, 2, -38, 34, 2.6, "lane"); P.way(57, 2, 58, 34, 2.6, "lane"); P.trees.push([-18, 40, 7, "thorn"], [-56, 42, 8, "pine"], [56, 44, 8, "pine"], [76, 22, 6, "thorn"]); },
  /* a grid: long straight terraces along the hillside, row above row, cross streets between the blocks, the old stack behind */
  rustfield(P) { P.deep = 100; P.hill = (x, z) => 0.10 * max(0, z - 10); for (const z of [7, 36, 65]) { for (const [a, b] of [[-71, -34], [-24, 13], [23, 60]]) P.row(a, z, b, z, 1); P.way(-80, z - 9, 76, z - 9, 7); } P.way(-29, -8, -29, 85, 7); P.way(18, -8, 18, 92, 7); P.put(-29, 92, 0.2, { kind: "stack" });
    P.trees.push([-50, 21, 6, "birch"], [-8, 22, 7, "birch"], [40, 21, 6, "thorn"], [42, 50, 7, "birch"], [-52, 50, 6, "birch"]); },
  /* a citadel: rounded houses in rings up to a peak, alleys between, palms about its foot */
  saltglass(P) { P.deep = 60; P.hill = (x, z) => 10 * exp(-((x / 30) ** 2) - ((z - 34) / 20) ** 2); [[-46, 8], [-31, 7], [-10, 5], [12, 6], [33, 8], [48, 10], [-22, 21], [1, 20], [24, 22], [-9, 35], [14, 36]].forEach(([x, z], i) => P.put(x, z, 0.4 * sin(i * 2.1))); P.way(-2, -8, 2, 12, 4); },
  /* on the ledges of a hillside, the largest at the top, stairs and terraces between */
  skyreach(P) { P.deep = 100; P.hill = (x, z) => 0.27 * max(0, z - 12) * exp(-((x / 62) ** 4)); [[-34, 8], [30, 9], [-20, 33], [21, 33], [44, 34], [-7, 57], [20, 58], [6, 82]].forEach(([x, z], i) => P.put(x, z, 0.24 * cos(i * 1.7), { size: i === 7 ? 1.25 : 1 })); P.way(6, -8, 6, 74, 4.5, "stair"); for (const z of [24, 48]) P.way(-46, z, 50, z, 3.5); },
  deepwood(P) { const { r } = P; P.deep = 40; for (let i = -3; i <= 3; i++) P.put(i * 21 + 5 * (r(i + 4) - 0.5), 6 + 14 * r(i + 14), (r(i + 24) - 0.5) * 0.9); },
  /* clusters on piles along winding boardwalks over open water, scattered, never in lines */
  glimmerfen(P) { const { r } = P; P.deep = 90; const C = [[-52, 14], [-10, 24], [38, 12], [-34, 52], [18, 56], [62, 44]]; C.forEach(([x, z], g) => { const n = 2 + (g % 2), a0 = r(g) * 6; for (let i = 0; i < n; i++) { const a = a0 + i / n * 6.283; P.to(x + 9.8 * cos(a), z + 9.2 * sin(a), x, z - 14, {}); } if (g) P.way(C[g - 1][0], C[g - 1][1], x, z, 1.8, "boards"); }); P.way(-10, 24, -6, -8, 2.2, "boards"); },
  /* one great cap and the small ones in a ring about its stem; another such ring further on */
  mycelium(P) { const { r } = P; P.deep = 80; for (const [x, z, n, big] of [[-6, 34, 7, 1.5], [56, 22, 5, 1.25], [-64, 26, 5, 1.2]]) { P.put(x, z, 0.1, { size: big }); for (let i = 0; i < n; i++) { const a = (i + 0.3 * r(i + n)) / n * 6.283; P.to(x + 21 * big / 1.4 * cos(a), z + 17 * big / 1.4 * sin(a), x, z, { size: 0.62 }); } P.open.push({ x, z, rx: 15, rz: 11, of: "yard" }); } P.way(-6, 20, -4, -8, 3, "lane"); P.way(8, 34, 44, 26, 2.4, "lane"); P.way(-20, 32, -52, 28, 2.4, "lane"); },
};
/* Towns seen only from afar (vistas.js planCard), their places in metres from the eye: x along, z straight out; front: the nearest metre drawn. */
const AFAR = PW.AFAR = {
  /* a headland running out from close on one side to far off on the other, the town on terraces that turn with it: four streets one above another, houses shoulder to shoulder along each, stairs between, green banks
   * and rock under them; at its foot a quay round a cove, a square with boat sheds at the near end, a mole reaching across; the light on the rock at the point, and the open sea beyond */
  rockharbour(P, cell) { const { r } = P, up = (a, b, v) => { const t = max(0, min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }, AX = -50, AZ = 127, c = 0.68, d = 0.733, LONG = 166, to = (s, n) => [AX + s * c - n * d, AZ + s * d + n * c];
    P.front = 112; P.deep = 300; P.wide = 920; P.mid = -170; const local = (x, z) => [(x - AX) * c + (z - AZ) * d, (z - AZ) * c - (x - AX) * d], TIERS = [12.5, 26.5, 40.5], seg = (s, n, s0, n0, s1, n1, w) => { const t = max(0, min(1, ((s - s0) * (s1 - s0) + (n - n0) * (n1 - n0)) / ((s1 - s0) ** 2 + (n1 - n0) ** 2))); return w - hypot(s - s0 - (s1 - s0) * t, n - n0 - (n1 - n0) * t); };
    const land = (s, n) => min(n + 1.5 * (PW.fbm1(s / 9, cell + 70, 2) - 0.5) * up(112, 126, s), LONG - s - 0.02 * (n - 14) ** 2, 72 - 0.2 * s - n), works = (s, n) => max(min(n + 15, 26 - s), seg(s, n, 104, 0, 122, -21, 2.6));
    P.sea = (x, z) => { const [s, n] = local(x, z); return -max(land(s, n), works(s, n)); };
    P.hill = (x, z) => { const [s, n] = local(x, z), l = land(s, n), k = (1 - 0.52 * up(0, LONG, s)) * up(-190, -80, s); if (l < 0) return 1.7; let h = 1.7 + 0.03 * n; for (const e of TIERS) { const w = 3 * (PW.fbm1(s / 17, cell + e, 2) - 0.5); h += 8.4 * k * up(e + w, e + w + 3, n); }
      return max(1.7, 1.7 + (h - 1.7) * up(0, 7, l)) + (s > 112 ? 5 * up(0, 5, l) * up(112, 128, s) * (1 - up(8, 20, n)) : 0); };
    const GREAT = [[48, 6, "palazzo", 9.5], [30, 20, "pieve", 8.5], [66, 34, "palazzo", 9.5], [8, 34, "pieve", 8.5]];   // (the merchants' house on the quay, the church above it, another of each higher up)
    const row = (n, s0, s1, full) => { let s = s0, i = 0; const id = P.lots.length + 1; while (s < s1) { if (((s + n * 2.3) % 31 + 31) % 31 < 3.6) { s += 1; continue; } if (r(++i + n * 40) > full) { s += 4 + 3 * r(i + n * 50); continue; } const big = GREAT.find((q) => q[1] === n && s >= q[0] && !q[4]); if (big) { big[4] = 1; const [x, z] = to(s + big[3] / 2, n + 1); P.put(x, z, atan2(-d, c), { kind: big[2], size: 0.7, row: id }); s += big[3]; continue; } const [x, z] = to(s + 1.95, n + 0.9 * (r(i + n * 60) - 0.5)); if (P.sea(x, z) > -1) { s += 4; continue; } P.put(x, z, atan2(-d, c), { kind: "rockhouse", size: 0.68, row: id }); const o = P.lots[P.lots.length - 1]; o.seed = o.seed - (o.seed % 16) + (n < 10 && r(i + n * 70) < 0.6 ? 10 + o.seed % 6 : o.seed % 10); s += 3.85; } };   // (boat stores on the quay, homes above)
    row(6, 28, 106, 0.88); row(20, 2, 124, 0.8); row(34, -26, 134, 0.74); row(48, -52, 126, 0.68); { const [x, z] = to(152, 15); P.put(x, z, -0.2, { kind: "light" }); } for (const [s, n] of [[7, -9], [17, -10]]) { const [x, z] = to(s, n); P.put(x, z, atan2(-d, c) + 0.25, { kind: "barn", size: 0.62 }); }
    const way = (s0, n0, s1, n1, w, of) => P.ways.push({ x0: to(s0, n0)[0], z0: to(s0, n0)[1], x1: to(s1, n1)[0], z1: to(s1, n1)[1], w, of }); way(-30, 1.2, 112, 1.2, 4.6, "quay"); way(-20, -7, 24, -7, 17, "quay"); way(104, 0, 122, -21, 5.4, "quay");
    for (const n of [14, 28, 42]) { way(-60, n + 2.4, 128, n + 2.4, 1.6, "lane"); for (let j = -2; j < 5; j++) { const s = j * 31 - (n - 8) * 2.3 + 62; if (s > -40 && s < 126) way(s + 1.8, n - 8, s + 1.8, n + 4, 2.4, "stair"); } } },
};
const plans = new Map();
PW.townPlan = (region, seed, U) => {
  const k = PW.PAR.near / PW.PAR.ground, W = PW.W, t = PW.townSpan(region, W / 2 + (U - W / 2) * k, seed); if (!t || !PLAN[region]) return null;
  const id = region + "|" + seed + "|" + t.c; let P = plans.get(id); if (P) return P; if (plans.size > 40) plans.clear();
  P = PW.planOf(region, t.c); P.U = W / 2 + ((t.a + t.b) / 2 - W / 2) / k; P.R = (t.b - t.a) / 2 / k / 15; P.t = t; plans.set(id, P); return P;
};
const LIP = 222;   // (the lowest row a view opens on: a far place's own ground runs down to it, but where water lies before it)
/* A far place's ground falls away at its two ends, as the land it lies in does before a view (landscape.js openIn): in banks BANK pixels long, so it never stops at a straight edge. half: how far to either side of its middle (mid) it is drawn, px; sink: how many rows below its foot the ends go down - none where water lies before it: there they come down to its shore. */
const BANK = 170, SINK = 60;
const banked = (hill, half, mid, cell, sink) => (x, z) => { const h = hill(x, z), k = PW.CAM.F / z, deep = half - abs(x * k - mid) - 16; if (deep >= BANK + 18) return h;   // (well inside, whatever the bank's own line does)
  const e = (deep + 36 * (PW.fbm1(x * k / 40, cell + 77, 2) - 0.5)) / BANK; if (e >= 1) return h; const t = 1 - max(0, e); return h - t * t * (3 - 2 * t) * (max(0, h) + sink / k); };
PW.planOf = (region, cell) => { const P = drawing(region, cell); (PLAN[region] || AFAR[region])(P, cell); if (PLAN[region]) P.settle(); else { P.near = P.sea ? P.front : Math.min(P.front, P.eye * PW.CAM.F / (LIP - PW.HORIZON)); if (P.wide) P.hill = banked(P.hill, P.wide / 2, P.mid || 0, cell, P.sea ? 0 : SINK); } P.lots.sort((a, b) => b.z - a.z); return P; };
/* What the ground is at a place in a town: "street", "lane", "canal", "quay", "stair", "boards", "green", "yard" - or null, its own grass. */
PW.townGroundAt = (P, x, z) => { let on = null; for (const o of P.open) if (((x - o.x) / o.rx) ** 2 + ((z - o.z) / o.rz) ** 2 < 1) on = o.of; for (const w of P.ways) { const dx = w.x1 - w.x0, dz = w.z1 - w.z0, t = max(0, min(1, ((x - w.x0) * dx + (z - w.z0) * dz) / (dx * dx + dz * dz))); if (hypot(x - w.x0 - dx * t, z - w.z0 - dz * t) < w.w / 2) { on = w.of; if (on === "canal") break; } } return on; };
PW.townFoot = FOOT; PW.townZero = ZERO; PW.townRegions = Object.keys(PLAN);
})(typeof self !== "undefined" ? self : this);
