/* Pixel Wanderer: a place far off, drawn whole from its plan (towns.js AFAR): what a vista is of (vistas.js). Loaded by the page and by the builders, who draw it, for it takes seconds. */
(function (root) {
"use strict";
const PW = root.PW;
/* A plan (towns.js) and the ground it lies on, seen by the one lens: from its furthest metres to its nearest, each row of land where the eye - E metres up - sees it, the houses standing among the
 * rows, smaller the further off. x0: the column straight ahead, hy: the horizon's row; flip -1: the plan turned over, left for right. Ground too steep to hold turf is rock (rough: how steep that is); its last row is the shore's face.
 * What stands there: a solid (homes.js), a tree (landscape.js crown) or a landform (massif.js). grow(x, z, h): what else covers the ground, [stuff, colour]. */
function planCard(L, P, { x0, hy, E, flip }, { R, seed, region, season }) {
  const lots = P.lots.slice(), F = PW.CAM.F, rowOf = (h, z) => hy + (E - h) * F / z, snow = !!R.snow, rock = P.rock || [146, 138, 140], rough = P.rough || 1.15, quay = [168, 160, 150], paved = [196, 186, 170], stair = [186, 178, 168], path = snow ? [206, 206, 216] : [198, 182, 142], turf = snow ? R.grass : P.turf || R.grass;
  const rockAt = (q, h, z, on) => { if (on === "stair") return PW.ramp(stair, Math.floor(h / 0.5) & 1 ? 1.06 : 0.84); const b = PW.fbm2((q + z) / 6, h / 1.5, seed + 2302, 2), g = PW.fbm2((q + z) / 4, h / 3, seed + 2304, 2); return g > 0.64 ? PW.ramp(turf, 0.8) : PW.ramp(rock, b > 0.56 ? 1.1 : b < 0.4 ? 0.74 : 0.92); };   // (its beds, and what grows on its ledges)
  const dz = P.fine || 0.9;   // (metres from row to row of the ground)
  for (let z = P.deep; z >= P.front; z -= dz) { const k = F / z, k1 = F / (z - dz), last = z - dz < P.front;
    for (let x = 0; x < L.W; x++) { const q = (x + 0.5 - x0) / k * flip, out = P.sea ? P.sea(q, z) : -1; if (out > 0) continue; const hi = P.hill(q, z), y = Math.round(rowOf(hi, z)), q1 = (x + 0.5 - x0) / k1 * flip, shore = last || (P.sea ? P.sea(q1, z - dz) > 0 : false), y1 = Math.round(shore ? rowOf(0, z) : rowOf(P.hill(q1, z - dz), z - dz));
      const up = (hi - P.hill(q, z - dz)) / dz, side = (P.hill(q + 0.9, z) - hi) / 0.9 * flip, steep = Math.hypot(up, side) > rough, on = PW.townGroundAt(P, q, z), l = Math.hypot(side, 1, up), n = PW.hash2(x >> 1, y, seed + 2301), bed = PW.fbm2(q / 5 + z / 7, hi / 1.6, seed + 2302, 2);
      const grown = !on && !steep && !snow && P.grow ? P.grow(q, z, hi) : null;
      const c = grown ? PW.ramp(grown[1], 0.90 + 0.2 * bed) : on === "stair" ? PW.ramp(stair, (y & 1) ? 1.06 : 0.84) : steep ? rockAt(q, hi, z) : on === "lane" ? path : on ? paved : PW.ramp(turf, 0.84 + 0.32 * bed), mat = grown ? grown[0] : steep || (on && on !== "lane") ? "stone" : on ? "earth" : snow ? "snow" : "grass";
      L.material(mat, () => L.faced(steep ? [-side / l * 0.7, -0.45] : [-side / l, -0.82], () => { for (let yy = Math.max(0, y); yy <= (shore || steep ? y : Math.min(y1, y + 1)) && yy < L.H; yy++) L.px(x, yy, PW.ramp(c, 0.93 + 0.14 * n)); }));
      if (!shore && y1 > y + (steep ? 0 : 1)) L.material("stone", () => L.faced([-side / l * 0.7, -0.45], () => { for (let yy = Math.max(0, y + 1); yy <= y1 && yy < L.H; yy++) L.px(x, yy, rockAt(q, E - (yy - hy) * z / F, z, on)); }));   // (the cliff between two rows: bedded by its own height, whatever row of ground it is drawn from)
      if (shore && y1 > y) L.material("stone", () => L.faced([-side / l, -0.1], () => { for (let yy = Math.max(0, y + 1); yy <= y1 && yy < L.H; yy++) L.px(x, yy, PW.ramp(on ? quay : rock, 0.72 + 0.3 * PW.hash2(x >> 1, yy, seed + 2303))); })); }
    while (lots.length && lots[0].z >= z) { const o = lots.shift(), kk = F / o.z, at = x0 + o.x * kk * flip; if (at < -90 || at > L.W + 90) continue; const foot = Math.round(rowOf(P.hill(o.x, o.z), o.z)) + 1;
      if (o.tree) { PW.crown(L, Math.round(at), foot - Math.round((o.up || 0) * kk), Math.max(3, o.h * kk), o.tree, o.seed, R.fol, { snow, bare: PW.landBare(o.tree, o.seed, season), fruit: R.fruit, region, R, season }); continue; }
      PW.home(L, Math.round(at), foot, o.kind, { size: Math.round(kk * o.size * 5) / 5, yaw: o.yaw * flip, seed: o.kind === "light" ? 0 : o.seed % 16 }); }   // (this small, sixteen different houses are every house)
  }
}
PW.MAKERS.fartown = (name, plan, cell, eye, w, h, region, season, seed) => { const L = new PW.Layer(w, h), R = PW.seasonReg(region, season); L.x0 = 0; L.liveOK = true; if (R.snow) { L.snowy = true; L.snowCol = R.grass; }
  planCard(L, PW.planOf(plan, cell), eye, { R, seed, region, season }); const a = L.arrays(); if (L.smoke) a.smoke = L.smoke; if (L.anim) a.anim = L.anim; if (L.sheds) a.sheds = L.sheds; return a; };

/* The places themselves, in metres: x along from the subject's middle, z out from the eye; front: the nearest metre drawn, where the ground is level with the valley's floor. wide: the picture's breadth, px; birds: how high they wheel, m. */
const { max, min, abs, hypot, exp, sin } = Math, up = (a, b, v) => { const t = max(0, min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }, n1 = (v, s) => PW.fbm1(v, s, 3) - 0.5, n2 = (x, z, s) => PW.fbm2(x, z, s, 3) - 0.5;
/* Along a path of places [x, z, high]: how far off its middle a place is, and how high the path runs there. */
const along = (pts, x, z) => { let d = 1e9, h = 0; for (let i = 0; i + 1 < pts.length; i++) { const [a, b, p] = pts[i], [c, e, q] = pts[i + 1], t = max(0, min(1, ((x - a) * (c - a) + (z - b) * (e - b)) / ((c - a) ** 2 + (e - b) ** 2))), f = hypot(x - a - (c - a) * t, z - b - (e - b) * t); if (f < d) { d = f; h = p + (q - p) * t; } } return [d, h]; };
const road = (P, pts, w, of = "lane") => { for (let i = 0; i + 1 < pts.length; i++) P.way(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, of); };
const tree = (P, x, z, kind, h, up = 0) => P.lots.push({ x, z, tree: kind, h, up, seed: P.lots.length * 37 + 11 });
const trees = (P, n, id, kinds, h, at) => { for (let i = 0; i < n; i++) { const q = at(P.r(id + i * 3), P.r(id + i * 3 + 1), i); if (q) tree(P, q[0], q[1], kinds[Math.floor(P.r(id + i * 3 + 2) * kinds.length)], h * (0.7 + 0.6 * P.r(id + 500 + i))); } };
Object.assign(PW.AFAR, {
  /* a crag pushed up out of the meadows, the castle grown on it; the village at its foot, and the road that climbs from the one to the other in two legs */
  castle(P, cell) { P.front = 128; P.deep = 330; P.wide = 700; P.birds = 70; const legs = [[62, 190, 1], [46, 194, 6], [-36, 195, 21], [-40, 199, 23], [-30, 203, 25], [9, 214, 38]], CZ = 238, dist = (x, z) => hypot(x / 57, (z - CZ) / 40) + 0.30 * n2(x / 17, z / 17, cell + 3);
    P.hill = (x, z) => { const d = dist(x, z), [off, h] = along(legs, x, z), g = 7 * up(2.3, 1.05, d) * up(183, 194, z) + 15 * up(1.06, 0.98, d) + 17 * up(0.96, 0.85, d) + 1.6 * n2(x / 5, z / 5, cell + 4) * up(1.2, 1, d) * up(0.8, 0.9, d) + 5 * up(250, 330, z) * (1 + n1(x / 60, cell)); return off < 2.4 ? h : g; };
    P.put(0, CZ, 0.16, { kind: "castle" }); road(P, legs, 4); road(P, [[62, 190], [150, 186]], 4);
    for (const [x, z, k] of [[74, 196, "thatched"], [88, 200, "limestone"], [101, 195, "thatched"], [114, 202, "timbered"], [94, 212, "limestone"], [128, 196, "thatched"], [80, 210, "timbered"], [142, 204, "limestone"]]) P.put(x, z, (P.r(x) - 0.5) * 1.4, { kind: k }); P.put(112, 216, 0.4, { kind: "broach" });
    trees(P, 26, 100, ["oak", "beech", "birch", "lime"], 11, (a, b) => { const x = (a - 0.5) * 300, z = 190 + b * 90; return dist(x, z) > 1.12 && !(x > 56 && x < 150 && z < 220) ? [x, z] : null; }); trees(P, 14, 200, ["thorn", "bush"], 3.5, (a, b) => { const x = (a - 0.5) * 110, z = 198 + b * 14, d = dist(x, z); return d > 0.9 && d < 1.05 && along(legs, x, z)[0] > 4 ? [x, z] : null; }); },
  /* the great tree the wood is named for: a crown as wide as a hamlet on a trunk like a tower, on its own low mound; three cottages in its shade, a ring of small maples kept off by it, the path that comes to it */
  tree(P, cell) { P.front = 128; P.deep = 340; P.wide = 760; P.birds = 50; const lane = [[88, 184], [60, 194], [34, 204], [16, 214]];
    P.hill = (x, z) => 9 * up(1.3, 0.1, hypot(x / 95, (z - 232) / 48)) * up(183, 200, z) + 1.6 * n2(x / 14, z / 14, cell + 3) * up(184, 196, z) + 12 * up(270, 340, z) * (1 + n1(x / 50, cell + 4)); road(P, lane, 2.6);
    tree(P, 0, 232.2, "maple", 66); P.put(0, 232, 0.2, { kind: "oldtrunk", size: 3.5 }); for (const [x, y, h] of [[-15, 22, 21], [16, 23, 20], [1, 27, 25]]) tree(P, x, 231.6, "bush", h, y); for (const [x, z, k, y] of [[-34, 222, "thatched", 0.4], [30, 218, "gabled", -0.5], [46, 228, "thatched", -0.2]]) P.put(x, z, y, { kind: k });
    trees(P, 190, 100, ["maple", "maple", "maple", "chestnut"], 9, (a, b) => { const x = (a - 0.5) * 380, z = 190 + b * 130; return hypot(x / 1.5, z - 232) > 44 && along(lane, x, z)[0] > 5 ? [x, z] : null; }); trees(P, 24, 1400, ["bush", "rock", "bush"], 2, (a, b) => [(a - 0.5) * 300, 186 + b * 30]); },
  /* the ridge the wind lives on: five mills along its back, a house by each, fields and hedges and orchard rows down its side, a lane winding up */
  mills(P, cell) { P.front = 128; P.deep = 330; P.wide = 860; P.birds = 40; const lane = [[-40, 184], [-58, 200], [-30, 212], [4, 222], [-6, 236], [30, 246]], crest = (x) => 262 + 16 * n1(x / 70, cell + 1), high = (x) => (27 + 13 * n1(x / 85, cell + 2)) * up(-215, -120, x) * up(210, 90, x);
    P.hill = (x, z) => high(x) * (z < crest(x) ? up(186, crest(x), z) : 1 - 0.3 * up(crest(x), 330, z)) + 0.8 * n2(x / 12, z / 12, cell + 3) * up(184, 196, z);
    for (const [i, x] of [-128, -72, -14, 48, 112].entries()) { const X = x + 14 * (P.r(i) - 0.5); P.put(X, crest(X) - 2, 0.35, { kind: "windmill", size: 1.35 }); P.put(X + 15, crest(X) - 9, 0.5 - P.r(i + 9), { kind: i % 2 ? "timbered" : "gabled", size: 0.9 }); }
    P.put(-70, 196, 0.3, { kind: "gabled" }); P.put(-86, 200, -0.5, { kind: "barn" }); road(P, lane, 3);
    const cell2 = (x, z) => [Math.floor((x + 0.5 * (z - 183) + 300) / 34), Math.floor((z - 183) / 24)];
    P.grow = (x, z) => { const [i, j] = cell2(x, z), v = PW.hash2(i, j, cell + 5), row = Math.floor((x + 0.5 * z) / 1.6) & 1; return v < 0.34 ? ["grass", row ? [222, 190, 98] : [206, 170, 84]] : v < 0.46 ? ["grass", row ? [150, 176, 84] : [128, 158, 74]] : null; };
    for (let x = -190; x < 190; x += 34) for (let z = 190; z < 262; z += 4) if (P.r(x * 3 + z) > 0.35) tree(P, x - 0.5 * (z - 183) + 6, z, P.r(x + z * 5) > 0.93 ? "oak" : "bush", P.r(x + z * 5) > 0.93 ? 9 : 2.2);
    for (let j = 0; j < 6; j++) for (let i = 0; i < 9; i++) tree(P, 70 + i * 6.5 + j * 2, 200 + j * 7, "apple", 5); trees(P, 12, 300, ["lime", "oak", "chestnut"], 10, (a, b) => [(a - 0.5) * 380, 188 + b * 30]); },
  /* the bare top of the moor, broad and low, and the ring of old stones on its crown; heather up to their feet, a path worn to them, a thorn the wind has bent */
  stones(P, cell) { P.front = 128; P.deep = 320; P.wide = 860; P.birds = 30; P.rough = 0.9; const path = [[70, 184], [52, 196], [58, 208], [30, 218], [4, 224]];
    P.hill = (x, z) => 21 * up(1.5, 0.12, hypot(x / 150, (z - 236) / 62)) * up(181, 214, z) + 5 * up(1, 0.3, hypot((x + 120) / 60, (z - 262) / 40)) + (2.6 * n2(x / 26, z / 18, cell + 3) + 1.0 * n2(x / 6, z / 6, cell + 4)) * up(184, 200, z) * up(12, 26, hypot(x, (z - 236) * 1.4));
    P.put(0, 236, 0.1, { kind: "stonering", size: 1.75 }); road(P, path, 2.2);
    P.grow = (x, z) => { const v = PW.fbm2(x / 15, z / 9, cell + 6, 3), w = PW.hash2(Math.floor(x / 0.9), Math.floor(z / 1.4), cell); return v > 0.5 ? ["grass", w > 0.86 ? [184, 120, 172] : [150, 94, 146]] : v < 0.36 ? ["grass", w > 0.5 ? [196, 176, 104] : [168, 148, 92]] : null; };
    trees(P, 44, 100, ["rock", "rock", "bush"], 1.7, (a, b) => { const x = (a - 0.5) * 320, z = 187 + b * 70; return hypot(x, z - 236) > 26 ? [x, z] : null; }); tree(P, 34, 228, "gnarl", 7.5); tree(P, -52, 212, "thorn", 5); tree(P, -110, 222, "rowan", 6); },
  /* an isle in the broad lake: the old tower on its rock, willows and alders about it, reeds along its shore */
  lake(P, cell) { P.front = 190; P.deep = 262; P.wide = 420; P.birds = 40; const edge = (x, z) => hypot(x / 62, (z - 224) / 27) + 0.34 * n2(x / 15, z / 12, cell + 2); P.sea = (x, z) => (edge(x, z) - 1) * 26;
    P.hill = (x, z) => { const d = edge(x, z); return 0.5 + 3.2 * up(1, 0.55, d) + 5.5 * up(0.52, 0.34, d); }; P.put(-6, 226, 0.2, { kind: "laketower" }); P.put(20, 220, -0.4, { kind: "barn", size: 0.7 });
    trees(P, 20, 100, ["willow", "alder", "willow", "poplar"], 10, (a, b) => { const x = (a - 0.5) * 124, z = 206 + b * 38; return edge(x, z) < 0.86 && abs(x + 4) > 13 && !(x > 10 && x < 30 && z < 226) ? [x, z] : null; }); trees(P, 60, 300, ["reeds", "reeds", "bush"], 2, (a, b) => { const x = (a - 0.5) * 140, z = 198 + b * 30, d = edge(x, z); return d > 0.88 && d < 0.98 ? [x, z] : null; }); },
  /* the land round the great fall: a step of rock across the whole valley, the lake lying behind its lip between woods; the fall itself is water, before it (vistas.js) */
  cataract(P, cell) { P.front = 214; P.deep = 420; P.wide = 900; P.birds = 40; const half = 74, lipZ = (x) => 250 - 12 * min(2, (x / half) ** 2) + 5 * n1(x / 16, cell + 2);
    P.hill = (x, z) => { const out = abs(x) - half, shore = up(0, 26, out); return 24 * up(lipZ(x) - 3, lipZ(x) + 2, z) + shore * (7 * up(214, 240, z) + 11 * up(255, 330, z) * (1 + n1(x / 40, cell))) + 1.4 * n2(x / 8, z / 8, cell + 3) * shore; };
    P.grow = (x, z, h) => (abs(x) < half + 6 && z > lipZ(x) + 3 && z < 372 ? ["water", [96, 150, 168]] : null);
    trees(P, 130, 100, ["willow", "alder", "poplar", "oak", "lime"], 11, (a, b) => { const x = (a - 0.5) * 520, z = 218 + b * 200; return abs(x) > half + 12 || z > 378 ? [x, z] : null; }); },
  /* the hill of a thousand years' steps: paddies following its folds, each a ribbon of water with a green bund before it and a green bank below, up to the pagoda; farms on its shoulders, a stream falling from step to step */
  terraces(P, cell) { P.front = 128; P.deep = 330; P.wide = 860; P.birds = 60; P.fine = 0.4; P.rough = 6; P.rock = [84, 118, 78]; const STEP = 4.4, stream = (z) => 20 + 9 * sin(z / 11) + 5 * sin(z / 4.3);
    const body = (x, z0) => { const z = z0 + 13 * sin(x / 19 + 2 * n1(x / 60, cell)) + 22 * n1(x / 34, cell + 1); return (72 * up(1.12, 0, hypot((x + 20) / 150, (z - 276) / 92)) + 20 * up(1, 0, hypot((x - 128) / 70, (z - 240) / 46))) * up(180, 200, z0); };
    const step = (x, z) => { const t = body(x, z) / STEP; return [Math.floor(t), t - Math.floor(t)]; };
    P.hill = (x, z) => { const [n, f] = step(x, z); return STEP * (n + (f < 0.6 ? 0.42 * f / 0.6 : 0.42 + 0.58 * (f - 0.6) / 0.4)); };
    P.grow = (x, z) => { const [n, f] = step(x, z); if (n < 0 || z < 184) return null; if (n > 0 && abs(x - stream(z)) < (f < 0.6 ? 1.2 : 0.9)) return ["white water", f < 0.6 ? [176, 208, 206] : [232, 242, 238]];
      const kept = PW.hash2(Math.floor((x + 6 * n2(x / 30, n, cell)) / 46), n, cell + 9); return f > 0.10 && f < 0.6 && n < 13 ? (kept > 0.24 ? ["water", [150, 188, 186]] : ["grass", [168, 200, 84]]) : f >= 0.6 ? ["grass", PW.hash2(x >> 1, z >> 1, cell) > 0.5 ? [84, 138, 74] : [74, 124, 70]] : ["grass", [122, 172, 84]]; };
    let top = [0, 0, 0]; for (let x = -110; x < 60; x += 3) for (let z = 220; z < 300; z += 3) if (body(x, z) > top[2]) top = [x, z, body(x, z)]; P.put(top[0], top[1], 0.3, { kind: "pagoda" }); P.put(top[0] + 15, top[1] - 4, -0.3, { kind: "minka", size: 0.9 });
    for (const [x, z, y] of [[-118, 206, 0.5], [-104, 212, -0.2], [-126, 216, 0.1], [92, 204, -0.4], [108, 210, 0.3], [122, 206, 0.6], [100, 222, 0]]) P.put(x, z, y, { kind: "minka" });
    trees(P, 60, 100, ["bamboo", "bamboo", "maple", "pine"], 8, (a, b) => { const x = (a - 0.5) * 420, z = 188 + b * 80; return (abs(x) > 84 || b > 0.93) && !P.lots.some((o) => o.kind && hypot(o.x - x, o.z - z) < 11) ? [x, z] : null; }); for (const [q, r] of [[-9, 3], [-14, -3], [28, 4]]) tree(P, top[0] + q, top[1] + r, "pine", 11); },
  /* the pit nobody works: its headframe's great wheel standing still, sheds and a stack, a short train left on the line, birches come up through it all; green hills of spoil behind */
  pithead(P, cell) { P.front = 128; P.deep = 330; P.wide = 760; P.birds = 45; const heaps = [[78, 262, 46, 34], [132, 246, 34, 22], [-116, 270, 50, 26]];
    P.hill = (x, z) => { let h = 2.6 * up(186, 206, z) + 0.8 * n2(x / 9, z / 9, cell + 2) * up(184, 194, z); for (const [X, Z, r, hi] of heaps) { const d = hypot(x - X, (z - Z) * 1.1) * (1 + 0.12 * n1(Math.atan2(z - Z, x - X) * 3, cell + X)); h = max(h, 2 + hi * max(0, 1 - d / r) ** 0.92 - 1.6 * up(0.12, 0, d / r) * 1.2); } return h; };
    P.grow = (x, z, h) => (h > 6 && PW.fbm2(x / 9, h / 5, cell + 7, 3) > 0.52 ? ["earth", PW.hash2(Math.floor(x), Math.floor(h), cell) > 0.5 ? [142, 112, 92] : [120, 94, 82]] : null);
    P.put(-6, 226, 0.35, { kind: "headframe" }); P.put(18, 222, 0.2, { kind: "shed", size: 1.5 }); P.put(-32, 220, -0.3, { kind: "terrace", size: 1.2 }); P.put(-46, 226, 0, { kind: "stack", size: 1.9 }); P.put(34, 230, 0.5, { kind: "shed", size: 1.2 });
    P.way(-140, 199, 130, 199, 1.5, "street"); P.put(-24, 199, 0, { kind: "loco", size: 1.1 }); for (let i = 1; i < 5; i++) P.put(-24 - 7.6 * i, 199, 0, { kind: "coach", size: 1.1 }); for (const a of [-80, -92, -104, 64, 76, 88]) P.put(a, 210, 0.05, { kind: "terrace", size: 0.9 });
    trees(P, 40, 100, ["birch", "birch", "alder", "bush"], 9, (a, b) => { const x = (a - 0.5) * 320, z = 187 + b * 66; return abs(z - 199) > 4 && !(abs(x + 6) < 36 && z > 200) ? [x, z] : null; }); },
});
})(typeof self !== "undefined" ? self : this);
