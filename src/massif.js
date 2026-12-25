/* Pixel Wanderer: what is steep in the land - a peak, a karst tower, a mesa, a cinder cone - made as a true shape and seen from the road
 * (landscape.js stands them at their distances; docs/briefs/landforms.md says whose land has which). Each is a height over the ground it covers:
 * x along the road, z back from its front, both in its own heights. Seen, every pixel is a place on it with its true facing, so the scene's light
 * finds its faces; what it is made of there - rock, scree, turf, snow - follows from how steep it is and how high; and it is painted in strokes (look). */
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
        const cap = th * (1 - 0.30 * u ** 1.9 - 0.16 * fbm2(x * 7 + a, z * 7, sd + 7, 2)), led = 0.24 + 0.72 * fbm2(cx * 1.1 + a, cz * 1.1 + 5, sd + 8, 2); h = max(h, cap * sm(1.0, 0.84, u), th * led * sm(1.34 , 1.08, u), th * led * led * sm(1.62, 1.26, u), 0.15 * th * sm(2.5, 1.2, u)); }
      return h * sm(0, 0.12, z); }; } },
  /* a mesa: talus at its foot, a cliff, a ledge, a second cliff, a level top; its edge bitten back by gullies */
  mesa: { wide: 3.2, deep: 3.4, make(sd) { const r = (k) => hash01(sd, 5301 + k), W = 1.5 + 1.4 * r(0), step = r(1) > 0.4 ? (r(2) > 0.5 ? 1 : -1) : 0;
    return (x, z) => { const e = min((W - abs(x)) * 0.9, (z - 0.35) * 1.1, (3.3 - z)) + 0.62 * (fbm2(x * 1.3 + 7, z * 1.3, sd + 5, 3) - 0.5) + 0.12 * (fbm2(x * 6, z * 6, sd + 6, 2) - 0.5); if (e <= -0.25) return 0; const top = step ? 0.80 + 0.20 * sm(-0.05, 0.02, step * x + 0.3 * (r(4) - 0.5)) : 1;
      return min(top, 0.30 * sm(-0.25, 0.12, e) + 0.36 * sm(0.12, 0.17, e) + 0.06 * sm(0.17, 0.34, e) + 0.28 * sm(0.34, 0.39, e)); }; } },
  /* a cinder cone: straight slopes at the angle loose ash lies, a crater at its head breached on one side, old flows from its foot */
  cone: { wide: 1.9, deep: 3.2, make(sd) { const r = (k) => hash01(sd, 5401 + k), rim = 0.22 + 0.16 * r(0), br = (r(1) - 0.5) * 2.4;
    return (x, z) => { const dx = x, dz = z - 1.6, d = hypot(dx, dz), t = atan2(dx, -dz), g = 0.05 * (fbm1(t * 7 + 30, sd + 5, 2) - 0.5) * sm(rim, 1, d) * 2, out = 1 - (d - rim) / 1.42 + g, dip = d < rim ? 1 - 0.42 * (1 - d / rim) : 9; return max(0, min(out, dip, 1) * (1 - 0.16 * sm(0.5, 0, abs(t - br)) * sm(1.0, 0.1, d))); }; } },
  /* a volcano: a great cone built of its own flows and ash, steeper the higher, a narrow top */
  volcano: { wide: 1.85, deep: 3.6, make(sd) { return (x, z) => { const dz = z - 1.8, d = hypot(x, dz), t = atan2(x, -dz), y = 1 - (max(0, d - 0.05) / (1.75 + 0.16 * (fbm1(t * 3 + 30, sd + 5, 2) - 0.5))) ** 0.625; return max(0, y); }; } },
  /* a spoil heap: a long tipped bank, steep at the end where the last wagon stood */
  heap: { wide: 2.6, deep: 2.4, make(sd) { const s = hash01(sd, 5501) > 0.5 ? 1 : -1; return (x, z) => { const a = x * s, dz = abs(z - 1.2) / 1.15, L = a < 1.1 ? sm(-2.6, 0.9, a) : 1 - (a - 1.1) / 1.1; return dz > 1 || L < 0 ? 0 : max(0, min(L, 1) * (1 - dz * dz) + 0.10 * (fbm2(x * 2, z * 2, sd, 2) - 0.5) * sm(0, 0.2, L)); }; } },
  /* an old mountain, worn down: broad rounded heads one behind another, each long on one side and steeper on the other where the ice went over, no ridge sharp */
  worn: { wide: 2.5, deep: 3.4, make(sd) { const r = (k) => hash01(sd, 5701 + k), P = [[0, 1.5, 1, 0.95]]; for (let i = 0; i < 4; i++) P.push([(i % 2 ? 1 : -1) * (0.45 + 0.95 * r(i)), 0.7 + 1.4 * r(i + 4), 0.42 + 0.44 * r(i + 8), 0.78 + 0.5 * r(i + 12)]);
    const lean = r(20) > 0.5 ? 1 : -1; return (x, z) => { let h = 0; for (const [px, pz, ph, w] of P) { const dx = (x - px) * lean, d = hypot(dx * (dx > 0 ? 1.35 : 0.85), (z - pz) * 0.95) / w, q = ph / (1 + d * d * (0.9 + 0.5 * d)); h = h > q ? h + 0.12 * q * sm(0.25, 0, h - q) : q + 0.12 * h * sm(0.25, 0, q - h); }
      return max(0, min(1, h * 0.96 + 0.07 * (fbm2(x * 2.2 + 5, z * 2.2, sd + 3, 3) - 0.5) - 0.12)) * 1.1 * sm(2.5, 1.7, abs(x)) * sm(0, 0.5, z); }; } },
  /* a gritstone edge or a tor: a long low scarp, blocky, broken into buttresses */
  edge: { wide: 6.5, deep: 5, make(sd) { const r = (k) => hash01(sd, 5601 + k); return (x, z) => { const end = sm(6.5, 3.6, abs(x + (r(0) - 0.5) * 2)), front = 0.9 + 0.55 * fbm1(x * 0.8 + 20, sd + 3, 3) + 0.22 * hash01(floor(x * 2.4), sd + 4), h = end * (0.55 + 0.45 * fbm1(x * 0.5 + 40, sd + 6, 2)) * 1.25; return max(0, h * (0.34 * sm(front - 1.3, front, z) + 0.66 * sm(front, front + 0.10, z)) * sm(5, 1.6, z)); }; } },
};
/* What a place on it is made of: how steep (s), how high (y, 0..1), its colour. P { rock, dark, turf, scree, snow (its line, 0..1: above it snow lies), white } */
const MADE = {
  alp: (P, s, y, n, dip) => (y > P.snow - 0.5 * (n - 0.44) - 0.10 * dip && s < 1.5 + 1.2 * (y - P.snow) + 0.6 * dip ? ["snow", P.white] : y < 0.30 * (0.55 + n) ? (n > 0.42 ? ["foliage", P.wood] : ["grass", P.turf]) : s > 0.80 || y > P.snow ? ["stone", P.rock] : s > 0.62 || y > 0.5 ? ["stone", P.scree] : n > 0.45 ? ["foliage", P.wood] : ["grass", P.turf]),
  karst: (P, s, y, n) => (s < 1.4 || n > 0.60 - 0.10 * y ? ["foliage", n > 0.5 ? P.turf : ramp(P.turf, 0.84)] : ["stone", P.rock]),
  mesa: (P, s, y, n) => (s > 1.0 ? ["stone", P.rock] : y < 0.32 ? ["stone", n > 0.55 ? P.turf : P.scree] : ["grass", P.turf]),
  cone: (P, s, y, n) => ["ash", n > 0.62 && y > 0.55 ? P.scree : P.rock],
  volcano: (P, s, y, n) => (y < 0.97 && y > P.snow + 0.16 * (n - 0.5) ? ["snow", P.white] : ["ash", n > 0.60 ? P.scree : P.rock]),   // (its lip kept bare by the vent's heat)
  heap: (P, s, y, n) => (n > 0.66 ? ["earth", P.scree] : ["grass", P.turf]),
  worn: (P, s, y, n) => (y > P.snow - 0.4 * (n - 0.5) ? ["snow", P.white] : s > 1.05 && n > 0.5 ? ["stone", P.rock] : P.leaf ? ["foliage", n > 0.60 ? P.leaf2 : n > 0.34 ? P.leaf : P.wood] : n > 0.62 ? ["stone", P.scree] : ["grass", n > 0.45 ? P.turf : ramp(P.turf, 0.86)]),
  edge: (P, s, y, n) => (s > 0.9 ? ["stone", P.rock] : ["grass", n > 0.5 ? P.turf : ramp(P.turf, 0.9)]),
};
/* What water has done to it: gullies and the ribs between them, down the fall of the ground, great ones first and in them smaller (each size follows the slope the
 * last has left). CARVE: how many to a height, how deep (heights), how many sizes. */
const CARVE = { alp: [1.9, 0.12, 4], karst: [4.4, 0.036, 3], mesa: [2.4, 0.05, 3], cone: [2.6, 0.042, 3], volcano: [3.4, 0.03, 3], worn: [1.5, 0.05, 3], edge: [3.2, 0.05, 2], heap: [2.6, 0.03, 2] };
function carve(A, W, N, h, dz, seed, [f, amp, sizes]) {
  let G = A; const dx = 1 / h, D = max(2, round(h * 0.03)); for (let k = 0; k < sizes; k++) { const B = new Float32Array(G), e = max(1, D - k);
    for (let j = 0; j < N; j++) for (let i = 0; i < W; i++) { const q = j * W + i, y = G[q]; if (y <= 0.01) continue; const i0 = max(0, i - e), i1 = min(W - 1, i + e), j0 = max(0, j - e), j1 = min(N - 1, j + e), sx = (G[j * W + i1] - G[j * W + i0]) / ((i1 - i0) * dx), sz = (G[j1 * W + i] - G[j0 * W + i]) / ((j1 - j0) * dz), s = hypot(sx, sz); if (s < 0.12) continue;
      const ux = sx / s, uz = sz / s, x = i * dx * f, z = j * dz * f, ci = floor(x), cj = floor(z); let v = 0, w = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ex = x - (ci + a + 0.15 + 0.7 * hash2(ci + a, cj + b, seed + k * 7 + 1)), ez = z - (cj + b + 0.15 + 0.7 * hash2(ci + a, cj + b, seed + k * 7 + 2)), g = 1 - (ex * ex + ez * ez) / 2.2; if (g <= 0) continue; const m = g * g * g; v += cos((ez * ux - ex * uz) * 5.97 + 2.2 * hash2(ci + a, cj + b, seed + k * 7 + 3)) * m; w += m; }
      v /= w || 1; const c = v > 0 ? v ** 1.25 : -((-v) ** 0.85); B[q] = max(0, y + 0.9 * amp * c * min(1, s * 1.1) * sm(0, 0.16, y) * (1 - 0.55 * sm(0.8, 1, y))); }
    // (no needles: where the fall turns over a crest a cell may stand alone)
    const C = new Float32Array(B); for (let j = 1; j < N - 1; j++) for (let i = 1; i < W - 1; i++) { const q = j * W + i, a = (B[q - 1] + B[q + 1] + B[q - W] + B[q + W]) / 4, t = 1.6 / h; if (B[q] > a + t) C[q] = a + t; else if (B[q] < a - t * 2) C[q] = a - t * 2; }
    G = C; f *= 2; amp *= 0.46; }
  return G;
}
/* How each is painted (docs/briefs/landforms.md, "Painted, not modelled"): grain - its strokes run down the fall of the slope, or along its beds; dab: what grows on it in round dabs */
const GRAIN = { mesa: "bed", edge: "bed" }, DABS = new Set(["foliage", "grass"]);
const seen = new Map();
/* One seen from the road, h pixels high: { w, px: [x, y up from its foot, facing x, y, relief, stuff, colour] }, kept for the pieces of land it runs across.
 * The shape is only underneath: which way the ground falls there, which of a few great planes it belongs to, what it is made of. What is seen is brush strokes laid
 * over it - a pixel thick, a few long, down the fall line (or along the beds), each one flat: one plane's facing, one colour. Near where two planes meet
 * strokes of either cross into the other. The scene's light then gives each plane its tone. */
function look(kind, h, seed, P, key) {
  const id = [kind, h, seed, key].join("|"), was = seen.get(id); if (was) { seen.delete(id); seen.set(id, was); return was; }
  const S = SHAPE[kind], f = S.make(seed), W = ceil(S.wide * h) * 2 + 2, N = ceil(S.deep * h * 0.7) + 2, dx = 1 / h, dz = S.deep / (N - 2), G = new Float32Array(W * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < W; i++) G[j * W + i] = f((i - W / 2 + 0.5) * dx, j * dz);
  if (CARVE[kind]) G.set(carve(G, W, N, h, dz, seed, CARVE[kind]));
  const up = (i, j) => (G[j * W + i] + 0.03 * j * dz) * h; let HH = 2; for (let j = 1; j < N - 1; j++) for (let i = 1; i < W - 1; i++) HH = max(HH, floor(up(i, j)) + 2);   // (as high as its highest place: a crag may stand over the height it was asked for)
  // (worn: the shape with its small forms smoothed off - what lies below it is a hollow)
  const R = max(2, round(h * 0.05)), soft = (A) => { const B = new Float32Array(W * N), C = new Float32Array(W * N); for (let j = 0; j < N; j++) for (let i = 0; i < W; i++) { let a = 0, n = 0; for (let k = -R; k <= R; k++) { const q = i + k; if (q >= 0 && q < W) { a += A[j * W + q]; n++; } } B[j * W + i] = a / n; } for (let i = 0; i < W; i++) for (let j = 0; j < N; j++) { let a = 0, n = 0; for (let k = -R; k <= R; k++) { const q = j + k; if (q >= 0 && q < N) { a += B[q * W + i]; n++; } } C[j * W + i] = a / n; } return C; }, F = soft(G);
  const at = new Int32Array(W * HH).fill(-1), out = [];   // (which place on it each pixel sees)
  for (let i = 1; i < W - 1; i++) { let top = 0; for (let j = 1; j < N - 1; j++) { if (G[j * W + i] <= 0.004) continue; const y1 = up(i, j); if (y1 > top) { for (let y = max(0, ceil(top)); y <= floor(y1) && y < HH; y++) at[y * W + i] = j * W + i; top = max(top, floor(y1) + 1); } } }
  const grad = (A, q) => [(A[q + 1] - A[q - 1]) / (2 * dx), (A[min(W * N - 1, q + W)] - A[max(0, q - W)]) / (2 * dz)], facing = (q) => { const [gx, gz] = grad(G, q), l = hypot(gx, gz, 1); return [max(-0.92, min(0.92, round(-gx / l * 1.15 * 3) / 3)), -round(1 / l * 4) / 4 * 0.92]; };   // (its true facing, in a few steps: every rib its own light)
  const col = new Array(W * HH), put = (x, y, v) => { if (x >= 0 && x < W && y >= 0 && y < HH && at[y * W + x] >= 0) col[y * W + x] = v; }, H = (a, b, k) => hash2(a, b, seed % 977 + k);
  const made = (x, y) => { const q = at[y * W + x], [gx, gz] = grad(G, q), s = hypot(gx, gz), n = fbm2((x + 300) / 9, (y + (q / W | 0) * 0.5) / 7, seed + 17, 2); return [MADE[kind](P, s, y / h, n, (F[q] - G[q]) * 12), q, gx, s, n]; };
  const seedAt = (x, y) => { x = max(0, min(W - 1, x)); y = max(0, min(HH - 1, y)); return at[y * W + x]; };
  const tone = (c, v) => ramp(c, v < 0.22 ? 0.88 : v > 0.80 ? 1.12 : 1);
  // the ground of the picture: each plane laid in flat
  for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) if (at[y * W + x] >= 0) { const [[m, c], q] = made(x, y), [nx, ny] = facing(q); put(x, y, [nx, ny, m, c]); }
  // the strokes: a place every couple of pixels, in no order the eye can find
  const big = h > 60 && kind !== "karst", cx = big ? 3 : 2, cy = kind === "mesa" || kind === "edge" ? 2 : big ? 4 : 3, list = []; for (let b = 0; b * cy < HH; b++) for (let a = 0; a * cx < W; a++) list.push([H(a, b, 9), a, b]); list.sort((p, q) => p[0] - q[0]);
  const long = 2.5 + 5.5 * sm(20, 130, h);
  for (const [, a, b] of list) { const x = floor((a + H(a, b, 1)) * cx), y = floor((b + H(a, b, 2)) * cy); if (x >= W || y >= HH || at[y * W + x] < 0) continue; const [[m, c], q, gx, s] = made(x, y), v = H(a, b, 3), rocky = m === "stone" || m === "ash" || m === "snow";
    const [nx, ny] = facing(q), t = tone(c, v);
    if (DABS.has(m)) { const r = h > 60 && H(a, b, 6) > 0.5 ? 3 : 2, lit = H(a, b, 7); if (lit < (m === "grass" ? 0.62 : 0.42)) continue; for (let e = 0; e < r; e++) for (let u = 0; u < r + (r === 3 ? 0 : (lit > 0.8 ? 1 : 0)); u++) if (!(r === 3 && (e === 0 || e === 2) && (u === 0 || u === 2) && H(a + u, b + e, 8) > 0.45)) put(x + u, y + e, [nx, e === r - 1 ? -0.88 : e === 0 ? 0.12 : -0.45, m, e === 0 ? ramp(c, 0.84) : t]); continue; }
    if (!rocky) { put(x, y, [nx, ny, m, t]); continue; }
    const crack = m !== "snow" && v > 0.5 && v < 0.535, L = max(2, round(long * (0.45 + 0.9 * H(a, b, 6)) * (m === "snow" ? 0.8 : 1))), bed = GRAIN[kind] === "bed" && s > 1 && !crack;
    let ux = bed ? 1 : s > 1e-3 ? -gx / s : 0, uy = bed ? 0 : -max(0.35, s); const l = hypot(ux, uy); ux /= l; uy /= l;   // (down the fall of the ground, as it is seen)
    const thick = big ? (H(a, b, 8) > 0.35 ? 2 : 1) : h > 70 && H(a, b, 8) > 0.72 ? 2 : 1, val = crack ? [nx, 0.2, m, ramp(c, 0.74)] : bed ? [nx, H(b, 3, 11) > 0.62 ? -0.62 : H(b, 3, 11) < 0.3 ? 0.28 : ny, m, t] : [nx, ny, m, t];
    for (let k = -L / 2; k <= L / 2; k++) for (let w = 0; w < thick; w++) put(round(x + ux * k) + w, round(y + uy * k), val); }
  // how high the ground stands beside each pixel, to the left and to the right (as a slope): below it the sun is hidden (landmesh.js); and how much of the sky a hollow is shut from
  const far = round(1.3 * h), side = (q, d) => { const i = q % W, r = q - i, y = G[q] + 0.014; let m = 0; for (let k = 2; k < far; k += k < 12 ? 1 : 3) { const a = i + d * k; if (a < 0 || a >= W) break; const t = (G[r + a] - y) * h / k; if (t > m) m = t; } return min(255, round(m * 64)); };
  for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) { const v = col[y * W + x]; if (v) out.push([x - (W >> 1), y, v[0], v[1], (1 - (at[y * W + x] / W | 0) / N) * 8, v[2], v[3], side(at[y * W + x], -1), side(at[y * W + x], 1), max(0, min(0.55, (F[at[y * W + x]] - G[at[y * W + x]]) * 7))]); }
  const v = { w: W, h: HH, px: out }; if (seen.size > 40) seen.delete(seen.keys().next().value); seen.set(id, v); return v;
}
const WOOD = 0.55;   // (a wood from far off is darker than its leaf: half of what is seen of it is the shade between its crowns)
/* Its colours in a country at a season; own.wooded: the country's own trees climb it to the top, in their leaf; own.air [colour, k]: seen through so much more air, every one of them k of the way to it. */
const tones = (region, R, own = {}) => { const cold = !!R.snow, P = { rock: own.rock || [150, 144, 142], scree: cold ? [206, 212, 226] : own.scree || ramp(own.rock || [150, 144, 142], 1.12), turf: cold ? [232, 238, 248] : own.turf || R.grass, wood: cold ? [150, 172, 184] : [58, 96, 78], white: [240, 244, 252], snow: cold ? 0.16 : own.snow ?? 2 }, A = own.air; if (own.wooded && !cold) { const f = R.fol[0], g = R.fol[1 % R.fol.length]; P.leaf = f.map((v) => v * WOOD); P.leaf2 = f.map((v, i) => (v + g[i]) / 2 * WOOD); } if (A) for (const k in P) if (k !== "snow") P[k] = P[k].map((v, i) => round(v + (A[0][i] - v) * A[1])); return P; };
const nameOf = (region, R, own) => region + !!R.snow + R.grass + (own && own.rock || "") + (own && own.wooded ? R.fol : "") + (own && own.air || "");
/* Drawn with its foot's middle at (x, gy), only its columns from x0 to x1. hor: a picture's worth of pairs to write the horizon beside each pixel into. */
PW.massif = (L, x, gy, kind, h, seed, region, R, own, x0 = -1e9, x1 = 1e9, hor = null) => {
  const v = look(kind, h, seed, tones(region, R, own), nameOf(region, R, own)); let mat = null, run = []; const flush = () => { if (run.length) L.material(mat, () => { for (const r of run) L.hit(...r); }); run = []; }, shut = [];
  for (const [px, y, nx, ny, z, m, c, hl, hr, oc] of v.px) { const X = x + px, Y = gy - y; if (X < x0 || X >= x1) continue; if (m !== mat) { flush(); mat = m; } run.push([X, Y, z, nx, ny, c]); if (X >= 0 && X < L.W && Y >= 0 && Y < L.H) { if (hor) { hor[(Y * L.W + X) * 2] = hl; hor[(Y * L.W + X) * 2 + 1] = hr; } if (oc > 0.05) shut.push([Y * L.W + X, oc]); } } flush();
  for (const [i, oc] of shut) L.occlude(i, oc);
};
/* How many rows its picture has: its highest place and one over. */
PW.massifRows = (kind, h, seed, region, R, own) => look(kind, h, seed, tones(region, R, own), nameOf(region, R, own)).h;
/* Where its highest point is: [x, y up from its foot]. */
PW.massifTop = (kind, h, seed, region, R, own) => { let t = [0, 0]; for (const p of look(kind, h, seed, tones(region, R, own), nameOf(region, R, own)).px) if (p[1] > t[1]) t = p; return [t[0], t[1]]; };
PW.massifWide = (kind, h) => ceil(SHAPE[kind].wide * h) + 2; PW.massifKinds = Object.keys(SHAPE);
})(typeof self !== "undefined" ? self : this);
