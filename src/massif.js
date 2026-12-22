/* Pixel Wanderer: what is steep in the land - a peak, a karst tower, a mesa, a cinder cone - made as a true shape and seen from the road
 * (landscape.js stands them at their distances; docs/briefs/landforms.md says whose land has which). Each is a height over the ground it covers:
 * x along the road, z back from its front, both in its own heights. Seen, every pixel is a place on it with its true facing, so the scene's light
 * finds its faces; what it is made of there - rock, scree, turf, snow - follows from how steep it is and how high. */
(function (root) {
"use strict";
const PW = root.PW, { hash01, hash2, fbm1, fbm2, ramp, clamp } = PW, { abs, min, max, round, floor, ceil, hypot, atan2, cos, sin } = Math;
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, ridged = (x, y, s, o) => 1 - abs(2 * fbm2(x, y, s, o) - 1);
/* FORM: wide (half its breadth, in its heights), deep; make(seed) -> its height at (x, z), 0..1 */
const SHAPE = {
  /* an alpine peak: a horn and its shoulders, sharp ridges running down from each, gullies between */
  alp: { wide: 1.45, deep: 2.4, make(sd) { const r = (k) => hash01(sd, 5101 + k), P = [[0, 1.25, 1]]; for (let i = 0; i < 5; i++) { const ph = 0.30 + 0.48 * r(i + 10); P.push([(i % 2 ? 1 : -1) * (0.22 + 0.72 * r(i)), 0.25 + ph + 0.9 * r(i + 5), ph]); }
    const Q = P.map(([x, z, h], i) => [x, z, h, 3 + floor(2 * r(i + 15)), r(i + 20) * 6.3]);
    return (x, z) => { let h = 0; for (const [px, pz, ph, n, a] of Q) { const dx = x - px, dz = (z - pz) * 0.9, d = hypot(dx, dz), t = atan2(dx, dz); h = max(h, ph - d * (0.98 + 0.32 * cos(n * t + a) + 0.15 * cos(7 * t + a * 2))); }
      const e = h + 0.17 * (ridged(x * 2.6 + 9, z * 2.6, sd + 3, 3) - 0.62) * sm(0, 0.35, h); return max(0, e) * sm(1.45, 1.05, abs(x)) * sm(0, 0.45, z); }; } },
  /* tower karst: one to four towers with sheer fluted sides and round heads, a skirt of fallen rock and green */
  karst: { wide: 0.95, deep: 1.4, make(sd) { const r = (k) => hash01(sd, 5201 + k), n = 1 + floor(3.6 * r(0)), T = []; for (let i = 0; i < n; i++) T.push([i ? (i % 2 ? 1 : -1) * (0.26 + 0.3 * r(i)) : (r(9) - 0.5) * 0.2, 0.5 + 0.5 * r(i + 4), (0.16 + 0.10 * r(i + 8)) * (i ? 0.95 : 1.05), i ? 0.42 + 0.46 * r(i + 12) : 1, r(i + 16) * 40]);
    return (x, z) => { let h = 0; for (const [tx, tz, tr, th, a] of T) { const dx = x - tx, dz = z - tz, d = hypot(dx, dz), cx = d ? dx / d : 0, cz = d ? dz / d : 1, w = fbm2(cx * 1.5 + a, cz * 1.5 + 9, sd + 5, 3), u = d / (tr * (0.72 + 0.60 * w));
        const cap = th * (1 - 0.22 * u ** 2.4 - 0.10 * fbm2(x * 9 + a, z * 9, sd + 7, 2)), led = 0.42 + 0.34 * fbm1(a, sd + 8, 1); h = max(h, cap * sm(1.0, 0.84, u), th * led * sm(1.26, 1.12, u), th * led * 0.45 * sm(1.55, 1.36, u), 0.15 * th * sm(2.5, 1.2, u)); }
      return h * sm(0, 0.12, z); }; } },
  /* a mesa: talus at its foot, a cliff, a ledge, a second cliff, a level top; its edge bitten back by gullies */
  mesa: { wide: 3.2, deep: 3.4, make(sd) { const r = (k) => hash01(sd, 5301 + k), W = 1.5 + 1.4 * r(0), step = r(1) > 0.4 ? (r(2) > 0.5 ? 1 : -1) : 0;
    return (x, z) => { const e = min((W - abs(x)) * 0.9, (z - 0.35) * 1.1, (3.3 - z)) + 0.62 * (fbm2(x * 1.3 + 7, z * 1.3, sd + 5, 3) - 0.5) + 0.12 * (fbm2(x * 6, z * 6, sd + 6, 2) - 0.5); if (e <= -0.25) return 0; const top = step ? 0.80 + 0.20 * sm(-0.05, 0.02, step * x + 0.3 * (r(4) - 0.5)) : 1;
      return min(top, 0.30 * sm(-0.25, 0.12, e) + 0.36 * sm(0.12, 0.17, e) + 0.06 * sm(0.17, 0.34, e) + 0.28 * sm(0.34, 0.39, e)); }; } },
  /* a cinder cone: straight slopes at the angle loose ash lies, a crater at its head breached on one side, old flows from its foot */
  cone: { wide: 1.9, deep: 3.2, make(sd) { const r = (k) => hash01(sd, 5401 + k), rim = 0.22 + 0.16 * r(0), br = (r(1) - 0.5) * 2.4;
    return (x, z) => { const dx = x, dz = z - 1.6, d = hypot(dx, dz), t = atan2(dx, -dz), g = 0.05 * (fbm1(t * 7 + 30, sd + 5, 2) - 0.5) * sm(rim, 1, d) * 2, out = 1 - (d - rim) / 1.42 + g, dip = d < rim ? 1 - 0.42 * (1 - d / rim) : 9; return max(0, min(out, dip, 1) * (1 - 0.16 * sm(0.5, 0, abs(t - br)) * sm(1.0, 0.1, d))); }; } },
  /* a spoil heap: a long tipped bank, steep at the end where the last wagon stood */
  heap: { wide: 2.6, deep: 2.4, make(sd) { const s = hash01(sd, 5501) > 0.5 ? 1 : -1; return (x, z) => { const a = x * s, dz = abs(z - 1.2) / 1.15, L = a < 1.1 ? sm(-2.6, 0.9, a) : 1 - (a - 1.1) / 1.1; return dz > 1 || L < 0 ? 0 : max(0, min(L, 1) * (1 - dz * dz) + 0.10 * (fbm2(x * 2, z * 2, sd, 2) - 0.5) * sm(0, 0.2, L)); }; } },
  /* a gritstone edge or a tor: a long low scarp, blocky, broken into buttresses */
  edge: { wide: 6.5, deep: 5, make(sd) { const r = (k) => hash01(sd, 5601 + k); return (x, z) => { const end = sm(6.5, 3.6, abs(x + (r(0) - 0.5) * 2)), front = 0.9 + 0.55 * fbm1(x * 0.8 + 20, sd + 3, 3) + 0.22 * hash01(floor(x * 2.4), sd + 4), h = end * (0.55 + 0.45 * fbm1(x * 0.5 + 40, sd + 6, 2)) * 1.25; return max(0, h * (0.34 * sm(front - 1.3, front, z) + 0.66 * sm(front, front + 0.10, z)) * sm(5, 1.6, z)); }; } },
};
/* What a place on it is made of: how steep (s), how high (y, 0..1), its colour. P { rock, dark, turf, scree, snow (its line, 0..1: above it snow lies), white } */
const MADE = {
  alp: (P, s, y, n) => (y > P.snow - 0.16 * (n - 0.5) && s < 1.25 + 0.5 * (y - P.snow) + 0.5 * (n - 0.5) ? ["snow", P.white] : s > 0.92 || y > P.snow ? ["stone", P.rock] : s > 0.62 || y > 0.5 ? ["stone", P.scree] : n > 0.47 && y < 0.36 ? ["foliage", P.wood] : ["grass", P.turf]),
  karst: (P, s, y, n) => (s < 1.4 || n > 0.60 - 0.10 * y ? ["foliage", n > 0.5 ? P.turf : ramp(P.turf, 0.84)] : ["stone", P.rock]),
  mesa: (P, s, y, n) => (s > 1.0 ? ["stone", P.rock] : y < 0.32 ? ["stone", n > 0.55 ? P.turf : P.scree] : ["grass", P.turf]),
  cone: (P, s, y, n) => ["ash", n > 0.62 && y > 0.55 ? P.scree : P.rock],
  heap: (P, s, y, n) => (n > 0.66 ? ["earth", P.scree] : ["grass", P.turf]),
  edge: (P, s, y, n) => (s > 0.9 ? ["stone", P.rock] : ["grass", n > 0.5 ? P.turf : ramp(P.turf, 0.9)]),
};
const BEDS = { mesa: 5, edge: 4 };                      // (rock laid in beds: each a lip over the softer one below it, pixels)
const seen = new Map();
/* One seen from the road, h pixels high: { w, px: [x, y up from its foot, facing x, y, relief, stuff, colour] }, kept for the pieces of land it runs across. */
function look(kind, h, seed, P, key) {
  const id = [kind, h, seed, key].join("|"), was = seen.get(id); if (was) { seen.delete(id); seen.set(id, was); return was; }
  const S = SHAPE[kind], f = S.make(seed), W = ceil(S.wide * h) * 2 + 2, N = ceil(S.deep * h * 0.8) + 2, dx = 1 / h, dz = S.deep / (N - 2), G = new Float32Array(W * N), out = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < W; i++) G[j * W + i] = f((i - W / 2 + 0.5) * dx, j * dz);
  for (let i = 1; i < W - 1; i++) { let top = 0, y0 = 0; for (let j = 1; j < N - 1; j++) { const y1 = (G[j * W + i] + 0.03 * j * dz) * h; if (G[j * W + i] <= 0.004) { y0 = y1; continue; }
      if (y1 > top) { const a = max(0, ceil(top)), b = floor(y1), q = j * W + i, gx = (G[q + 1] - G[q - 1]) / (2 * dx), gz = (G[q + W] - G[q - W]) / (2 * dz), s = hypot(gx, gz), l = hypot(gx, gz, 1);
        for (let y = a; y <= b; y++) { const v = y / h, n = fbm2((i + 300) / 5.5 + j * 0.05, (y + j * 0.6) / 4.5, seed + 17, 3), chip = hash2(i >> 1, (y + (i >> 2)) >> 1, seed % 91 + 5) - 0.5, [mat, c] = MADE[kind](P, s, v, n), rocky = mat === "stone";
          const step = (u, k) => Math.round(u * k) / k, nx = step(-gx / l, rocky ? 5 : 7) + (rocky ? 0.22 * chip : 0.1 * chip), bed = rocky && BEDS[kind] ? ((y + round(3 * (fbm1(i / 40, seed + 21, 2) - 0.5) * 2)) % BEDS[kind] + BEDS[kind]) % BEDS[kind] : -1, ny = -step(1 / l, 6) * 0.9 + (rocky ? 0.10 * chip : 0) + (bed === BEDS[kind] - 1 ? -0.45 : bed === 0 ? 0.25 : 0);   // (rock breaks along planes: its facings in steps, chipped)
          out.push([i - (W >> 1), y, clamp(nx, -0.95, 0.95), clamp(ny, -0.95, 0.2), (1 - j / N) * 8, mat, ramp(c, 1 + 0.13 * chip + 0.12 * (n - 0.5))]); }
        top = max(top, b + 1); } y0 = y1; } }
  const v = { w: W, h: h + 4, px: out }; if (seen.size > 40) seen.delete(seen.keys().next().value); seen.set(id, v); return v;
}
/* Its colours in a country at a season. */
const tones = (region, R, own = {}) => { const cold = !!R.snow; return { rock: own.rock || [150, 144, 142], scree: cold ? [206, 212, 226] : own.scree || ramp(own.rock || [150, 144, 142], 1.12), turf: cold ? [232, 238, 248] : own.turf || R.grass, wood: cold ? [150, 172, 184] : [58, 96, 78], white: [240, 244, 252], snow: cold ? 0.16 : own.snow ?? 2 }; };
/* Drawn with its foot's middle at (x, gy), only its columns from x0 to x1. */
PW.massif = (L, x, gy, kind, h, seed, region, R, own, x0 = -1e9, x1 = 1e9) => {
  const v = look(kind, h, seed, tones(region, R, own), region + !!R.snow + R.grass + (own && own.rock || "")); let mat = null, run = []; const flush = () => { if (run.length) L.material(mat, () => { for (const r of run) L.hit(...r); }); run = []; };
  for (const [px, y, nx, ny, z, m, c] of v.px) { const X = x + px; if (X < x0 || X >= x1) continue; if (m !== mat) { flush(); mat = m; } run.push([X, gy - y, z, nx, ny, c]); } flush();
};
/* Where its highest point is: [x, y up from its foot]. */
PW.massifTop = (kind, h, seed, region, R, own) => { let t = [0, 0]; for (const p of look(kind, h, seed, tones(region, R, own), region + !!R.snow + R.grass + (own.rock || "")).px) if (p[1] > t[1]) t = p; return [t[0], t[1]]; };
PW.massifWide = (kind, h) => ceil(SHAPE[kind].wide * h) + 2; PW.massifKinds = Object.keys(SHAPE);
})(typeof self !== "undefined" ? self : this);
