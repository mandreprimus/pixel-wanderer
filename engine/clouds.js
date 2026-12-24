/* The clouds' shapes and the light on them. No cloud is drawn from a pattern: each is grown by the air it stands in, then seen and lit.
 *  - grown (airOf, grow): warm air rises from the ground in plumes of very unlike strength, each leaving rounded masses of cloud as it climbs; it leans
 *    with the wind that strengthens with height, rolls up in what eddies there are, and where it meets a lid of warmer air it spreads out under it. A
 *    small heap, a tower and its shoulders, a long bank, an anvil, a curling wave, an arch are all the same few rules in different air;
 *  - seen (cloudForm): each mass swells with smaller billows, those with smaller ones, all true balls standing in depth, the nearest showing: so a cloud is made of
 *    a few great round shapes, big, middling and small, each lying over the one behind it along a scalloped edge;
 *  - lit: a billow shares the roundness of the mass it swells from. The sun (or the moon) reaches it through whatever cloud lies between, the dome lights it from above,
 *    the creases between masses are dark, a thin edge shines where the light is behind. Then a few flat tones, each a shape.
 * Made in the workers (builder.js), again when the light has moved (stage.js drawClouds). Reads only its arguments. */
(function (PX) {
"use strict";
const { clamp } = PX, { min, max, floor, round, hypot, sin, cos, sqrt, exp, pow, PI, abs } = Math;
const TONES = 10, VEILS = 7;                                       // the flat tones a cloud is painted in (1 the darkest .. TONES; 0: no cloud)
/* The tones stand as far apart as the eye sees them, not as the light does: closer together in the shade, where a little light is much. step: light 0..1 -> its place among the tones; lightAt: back. */
const EYE = 0.7, step = (v) => pow(v, EYE), lightAt = (f) => pow(f, 1 / EYE);
/* a small quick generator: every shape is its seed's */
const dice = (sd) => { const rnd = () => { sd = (sd + 0x6D2B79F5) | 0; let t = Math.imul(sd ^ sd >>> 15, 1 | sd); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; rnd.in = (a, b) => a + (b - a) * rnd(); for (let k = 0; k < 3; k++) rnd(); return rnd; };

/* The air one cloud grows in, thrown by its seed from the day's: heat 0..1 (how strongly the ground sends air up), wind 0..1 (how much faster it blows aloft),
 * wild 0..1 (how much it eddies: in this world more than in ours), dry 0..1 (the air about it: how far it is torn at its edges). All in shares of the cloud's own scale (1: some kilometres). */
function airOf(seed, { heat = 0.5, wind = 0.4, wild = 0.3, dry = 0.5 } = {}) {
  const R = dice(seed | 0), side = R() < 0.5 ? -1 : 1, rise = (0.14 + 0.86 * pow(heat, 1.3)) * R.in(0.55, 1.25), eddies = [];
  for (let k = 0, n = 1 + (R() * 3 | 0); k < n; k++) eddies.push({ x: R.in(-0.7, 0.7), y: rise * R.in(0.35, 1), s: (R() < 0.5 ? -1 : 1) * pow(R(), 3 - 1.6 * wild) * (0.6 + 2.6 * wild), r: R.in(0.18, 0.45) });   // (mostly slight, now and then one that turns the whole cloud over)
  return { rise, dry, heat, eddies, shear: side * wind * R.in(0, 1.1), lid: heat > 0.55 && R() < 0.6 ? rise * R.in(0.55, 0.95) : 9, plumes: 3 + (R() * 7 | 0), apart: R.in(0.38, 0.95), stout: R.in(0.75, 1.3), one: R.in(0.8, 2.4) };   // (one: how far one plume outdoes the rest)
}
/* The masses the air leaves: [{ x, y (its middle over the base), z (away from us), r }], in shares */
function grow(seed, air) {
  const R = dice(seed * 31 + 7), M = [], P = []; let x = 0;
  for (let k = 0; k < air.plumes; k++) { const s = k ? pow(R(), air.one) * 0.86 : 1; P.push({ s, r: air.stout * (0.045 + 0.05 * sqrt(s) + 0.19 * air.rise * s) * R.in(0.85, 1.15) }); }   // (what climbs high is broad)
  for (let k = P.length - 1; k > 0; k--) { const j = R() * (k + 1) | 0; [P[k], P[j]] = [P[j], P[k]]; }
  for (let k = 0; k < P.length; k++) { if (k) x += (P[k - 1].r + P[k].r) * air.apart * R.in(0.75, 1.15); P[k].x = x; } const mid = R.in(0.35, 0.65) * x;
  for (const p of P) { p.x -= mid; const near = P.reduce((a, q) => a + (q !== p ? q.s * exp(-pow((q.x - p.x) / 0.22, 2)) : 0), 0), h = air.rise * p.s * (0.7 + 0.3 * min(1, near)), z0 = R.in(-0.9, 0.4) * (0.10 + p.r) + (p.s - 0.5) * 0.10;   // (a plume rises the better with others about it: the air it draws in is cloud already)
    let X = p.x, Y = p.r * R.in(0.62, 0.9), gone = 0, out = 0;
    for (let n = 0; n < 60; n++) { const f = min(1, gone / max(1e-6, h)), r = p.r * (out ? 0.62 * (1 - 0.8 * out) : 1 - 0.42 * f * f) * R.in(0.70, 1.15); if (r < 0.012) break;
      M.push({ x: X + R.in(-0.42, 0.42) * r, y: Y, z: z0 + R.in(-0.55, 0.55) * r, r }); if (gone >= h || out >= 1) break;
      let u = air.shear * Y, v = 1; for (const e of air.eddies) { const dx = X - e.x, dy = Y - e.y, k = e.s * exp(-(dx * dx + dy * dy) / (e.r * e.r)) / e.r; u += -dy * k; v += dx * k; }
      if (Y > air.lid && v > 0) { v *= 0.08; u += (air.shear || 0.2) > 0 ? 1.1 : -1.1; out += 0.09; }                                                                             // (under the lid: spread, and thinning as it goes)
      const l = hypot(u, v) || 1, step = r * 0.72; X += u / l * step; Y = max(r * 0.6, Y + v / l * step); gone += step; } }
  return M;
}

/* Bright light rolls off, as on film: true in the shade, then ever gentler, and white only at the most a cloud can give (1.3), never cut off short of it. */
const KNEE = 0.25, MOST = 1.3, roll = (x) => 1 - exp(-(x - KNEE) / (1 - KNEE)), shoulder = (x) => x <= KNEE ? x : KNEE + (1 - KNEE) * roll(x) / roll(MOST);
/* A cloud's picture: a seed and its air (airOf's day), or { puffs: [across, up, radius] } a shape of its own; w: a share's size, px; sun: a unit vector to the light, [right, up, away from us].
 * -> { w, h, ox, oy (its corner from the middle of its base), t: its tone at each pixel (0 none, 1 the darkest .. TONES), g: the land's light there 0..255, a: how much of it is cloud to the eye there 0..255 } */
function cloudForm(day, seed, w, sun) {
  const own = day.puffs, air = own ? { shear: 1, dry: 0.5, heat: 0.5 } : airOf(seed, day), M = (own ? own.map(([x, y, r]) => ({ x, y, z: 0, r })) : grow(seed, air)).map((m) => ({ x: m.x * w, y: m.y * w, z: m.z * w, r: m.r * w }));
  let x0 = 1e9, x1 = -1e9, y0 = 0, y1 = 1; for (const m of M) { x0 = min(x0, m.x - 1.5 * m.r); x1 = max(x1, m.x + 1.5 * m.r); y0 = min(y0, m.y - 1.2 * m.r); y1 = max(y1, m.y + 1.5 * m.r); }
  if (own) { x0 = -0.65 * w; x1 = 0.65 * w; y0 = -0.35 * w; y1 = 0.35 * w; }   // (it moves as it goes: one size of picture, whatever its pose)
  x0 = floor(x0) - 1; x1 = floor(x1) + 2; y0 = floor(y0) - 1; y1 = floor(y1) + 2;
  const Wc = x1 - x0, Hc = y1 - y0, N = Wc * Hc, Z = new Float32Array(N).fill(-1e9), V = new Float32Array(N), t = new Uint8Array(N), g = new Uint8Array(N), a8 = new Uint8Array(N), C = new Float32Array(N), [sx, sy, sz] = sun;   // (C: how much cloud the eye looks through at each pixel, px)
  // how much cloud the light comes through to a place, px (the masses' own balls)
  const through = (x, y, z, [sx, sy, sz] = sun) => { let s = 0; for (const b of M) { const ax = b.x - x, ay = b.y - y, az = b.z - z, k = ax * sx + ay * sy + az * sz; if (k <= 0) continue; const d2 = ax * ax + ay * ay + az * az - k * k, r2 = b.r * b.r; if (d2 < r2) s += sqrt(r2 - d2) * min(1, k / b.r); } return s; };
  // (foot: how far a billow hangs below the base, of its radius: the height where the rising air clouds over is one for all of them)
  const UP = [0, 1, 0], foot = 0.34, ball = (x, y, z, r, on, [lit, dome]) => {              // (on: the masses it swells from, [middle, radius, share] outward: it faces as they do where it stands, the whole of it, and has its own roundness besides; lit: how much of the light comes to it)
    let ax = 0, ay = 0, az = 0; for (const [c, R, q] of on) { const a = (x - c.x) / R, b = (y - c.y) / R; ax += a * q; ay += b * q; az -= sqrt(max(0, 1 - a * a - b * b)) * q; }
    const under = 255 * round(4 * clamp((0.10 - ay) * 1.1, 0, 1) * exp(-max(0, y) / (0.14 * w + 6))) / 4;   // (the land's light on it from below, the whole of it one)
    const X = x - x0, Y = y1 - y; for (let j = max(0, floor(Y - r)), je = min(Hc - 1, Y + r); j <= je; j++) for (let i = max(0, floor(X - r)), ie = min(Wc - 1, X + r); i <= ie; i++) {
      const u = (i + 0.5 - X) / r, v = (Y - j - 0.5) / r, d = u * u + v * v; if (d >= 1 || !own && y + v * r < -foot * r * (1 - u * u)) continue; const q = sqrt(1 - d), front = -z + q * r, k = j * Wc + i; C[k] += (on.length ? 0.30 : 1.4) * q * r; if (front <= Z[k]) continue; Z[k] = front;   // (the nearest shows)
      const nx = u * 0.46 + ax, ny = v * 0.46 + ay, nz = -q * 0.46 + az;
      const l = hypot(nx, ny, nz) || 1, nl = (nx * fx + ny * fy + nz * fz) / l; V[k] = lit * max(0, 0.10 + 0.95 * nl) + dome * (0.10 + 0.13 * clamp(y / tall, 0, 1) + 0.13 * ny / l); g[k] = under; } };
  const tall = max(20, y1), reach = 0.85 * sqrt(w), [fx, fy, fz] = ((v) => { const l = hypot(...v); return v.map((q) => q / l); })([sx, sy + 0.20, sz > -0.45 ? sz * 0.45 - 0.32 - 0.45 * max(0, sy) : sz]),   // (what it shows us by its facing: the light has gone about inside it, and comes out toward us too)
     seen = (x, y, z) => { const s = through(x, y, z); return [0.90 * exp(-s / reach) + (sz > 0 ? 0.13 : 0.08) * exp(-s / (3 * reach)), 0.25 + 0.75 * exp(-through(x, y, z, UP) / (3.2 * reach))]; };   // (the sun's or the moon's light that comes to a place, and the dome's: from overhead, through what cloud stands above)
  M.forEach((m, at) => { const R = dice(seed + 7919 * (at + 1));                                                                                   // (each mass throws its own dice: one that moves leaves the rest as they are)
    ball(m.x, m.y, m.z, m.r * 0.94, [], seen(m.x + sx * m.r * 0.8, m.y + sy * m.r * 0.8, m.z + sz * m.r * 0.8));
    if (m.r < 2.6) return;
    const bud = (c, on, deep) => { const n = deep ? 7 : 44, a0 = R() * 2 * PI, laid = []; for (let k = 0; k < n; k++) {
      const up = R.in(deep ? -0.35 : -0.5, 1), a = a0 + k * 2.39996 + R.in(-0.4, 0.4), q = sqrt(max(0, 1 - up * up)), dx = cos(a) * q, dz = -abs(sin(a)) * q * (deep ? 1 : R() < 0.8 ? 1 : -1), r = c.r * (deep ? R.in(0.26, 0.46) : (0.60 - 0.30 * sqrt(k / n)) * R.in(0.8, 1.1) * (1 - 0.25 * (1 - abs(dz)))), s = 0.86;
      const b = { x: c.x + dx * c.r * s, y: c.y + up * c.r * s, z: c.z + dz * c.r * s, r }; if (r < 1.3) continue;
      // (they cover the mass, each with room enough to show round and not as a sliver between others)
      if (laid.some((o) => hypot(o.x - b.x, o.y - b.y, o.z - b.z) < 0.46 * (o.r + r))) continue; laid.push(b);
      ball(b.x, b.y, b.z, r, on, seen(b.x + (dx + sx) * r * 0.5, b.y + (up + sy) * r * 0.5, b.z + (dz + sz) * r * 0.5)); if (!deep && r > 5) bud(b, [[b, 1.3 * r, 0.40], [m, 1.5 * m.r, 0.42]], 1); } };
    bud(m, [[m, 1.4 * m.r, 0.62]], 0); });
  // the air it stands in stirs it: no billow keeps its round outline, each is drawn out and curled by the eddies about it, large and small
  if (!own) { const big = 0.038 * w, fine = min(2.2, 0.018 * w + 0.4), sd = (seed & 1023) + 70, src = [Z, V, C, g].map((A) => A.slice()), n = PX.vnoise2;
    for (let y = 0; y < Hc; y++) for (let x = 0; x < Wc; x++) { const u = (x + x0) / (0.13 * w), v = (y - y1) / (0.13 * w), p = (x + x0) / 4.5, q = (y - y1) / 4.5;
      const X = round(x + big * (2 * n(u, v, sd) - 1) + fine * (2 * n(p, q, sd + 1) - 1)), Y = round(y + 0.8 * big * (2 * n(u, v, sd + 2) - 1) + fine * (2 * n(p, q, sd + 3) - 1)), i = y * Wc + x;
      if (X < 0 || Y < 0 || X >= Wc || Y >= Hc) { Z[i] = -1e9; V[i] = C[i] = g[i] = 0; } else { const k = Y * Wc + X; Z[i] = src[0][k]; V[i] = src[1][k]; C[i] = src[2][k]; g[i] = src[3][k]; } } }
  // in the shade its billows are lit from all about, by each other most, and lose themselves in one body: the darker, the calmer
  { const n = clamp(round(0.030 * w), 1, 7), S = new Float32Array(N), B = new Float32Array(N), K = new Float32Array(N), k1 = (src, dst, cnt, dx, len, dy, rows) => { for (let r = 0; r < rows; r++) { let s = 0, m = 0; for (let q = -n; q < len + n; q++) { const a = q + n, b = q - n - 1; if (a < len) { const o = r * dy + a * dx; if (Z[o] > -1e8) { s += src[o]; m++; } } if (b >= 0) { const o = r * dy + b * dx; if (Z[o] > -1e8) { s -= src[o]; m--; } } if (q >= 0 && q < len) dst[r * dy + q * dx] = m > 0 ? s / m : 0; } } };
    k1(V, S, K, 1, Wc, Wc, Hc); k1(S, B, K, Wc, Hc, 1, Wc); for (let i = 0; i < N; i++) if (Z[i] > -1e8) { const q = clamp((B[i] - 0.16) / 0.34, 0, 1); V[i] = B[i] + (V[i] - B[i]) * (0.55 + 0.55 * q); } }
  // it can be seen into: the eye goes some way in before the cloud closes (deep: a tall one of warm damp air soon does, a slight or a dry one hardly), and it is thicker here and thinner
  // there, all through; so its heart is whole, its slighter parts let the sky behind them by, and it ends in veils. Seen thinly it is pale: no depth of it is there to be dark
  const deep = w * (own ? 0.05 : 0.022 + 0.085 * (1 - air.heat) + 0.045 * air.dry), sd0 = (seed & 1023) + 40, thick = (x, y) => { const u = (x + x0) / w, v = (y - y1) / w, n = 0.55 * PX.vnoise2(u * 5, v * 6.5, sd0) + 0.30 * PX.vnoise2(u * 13, v * 17, sd0 + 1) + 0.15 * PX.vnoise2((x + x0) / 3.4, (y - y1) / 2.6, sd0 + 2); return pow(clamp((n - 0.22) / 0.56, 0, 1), 1.6) * 2.4 + 0.10; };
  for (let y = 0; y < Hc; y++) for (let x = 0; x < Wc; x++) { const i = y * Wc + x; if (Z[i] < -1e8) continue; const a = 1 - exp(-pow(C[i] / deep, 1.35) * thick(x, y)); a8[i] = 255 * a; V[i] += (0.62 * (0.35 + 0.65 * max(0, sy)) + 0.10 - V[i]) * 0.55 * pow(1 - a, 1.2); }
  // it evaporates at its edges: at its foot and on the side the wind leaves behind they are torn into wisps, on the climbing side firm (its own whatever the light)
  { const lee = air.shear < 0 ? 1 : -1, far = clamp(round((0.030 + 0.050 * air.dry) * w), 2, 13), D = new Uint8Array(N).fill(255), sd = seed & 1023;
    for (let y = 0; y < Hc; y++) for (let x = 0; x < Wc; x++) { const i = y * Wc + x; if (Z[i] < -1e8) D[i] = 0; else D[i] = min(255, 1 + min(x ? D[i - 1] : 0, y ? D[i - Wc] : 0)); }
    for (let y = Hc - 1; y >= 0; y--) for (let x = Wc - 1; x >= 0; x--) { const i = y * Wc + x; if (D[i]) D[i] = min(D[i], 1 + min(x < Wc - 1 ? D[i + 1] : 0, y < Hc - 1 ? D[i + Wc] : 0)); }
    const at = (x, y) => (x < 0 || y < 0 || x >= Wc || y >= Hc ? 0 : D[y * Wc + x]);
    for (let y = 0; y < Hc; y++) for (let x = 0; x < Wc; x++) { const i = y * Wc + x, d = D[i]; if (!d || d > far) continue; const s = far * 0.7, side = (at(round(x - lee * s), y) - at(round(x + lee * s), y)) / far, under = (at(x, round(y - s)) - at(x, round(y + s))) / far, thin = clamp(0.12 + 0.55 * side + 0.40 * under, 0, 1);
      const q = 0.62 * PX.vnoise2((x + x0) / (far * 1.5), (y - y1) / (far * 0.75), sd) + 0.38 * PX.vnoise2((x + x0) / 3.1, (y - y1) / 2.0, sd + 9); const gone = thin * (1.15 - d / far) - q; a8[i] *= clamp((0.20 - gone) / 0.42, 0, 1); } }
  // (its thinness in a few painted steps; what is all but gone is gone)
  for (let i = 0; i < N; i++) { const s = floor(a8[i] / 255 * VEILS + 0.5); if (Z[i] < -1e8 || !s) { Z[i] = -1e9; a8[i] = 0; } else a8[i] = 255 * s / VEILS; }
  // the creases: a place is the darker the more stands before it close by
  const e = max(2, round(0.022 * w)), ring = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([a, b]) => [round(a * e), round(b * e)]);
  for (let y = 0; y < Hc; y++) for (let x = 0; x < Wc; x++) { const i = y * Wc + x; if (Z[i] < -1e8) continue; let c = 0; for (const [a, b] of ring) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= Wc || Y >= Hc) continue; const d = Z[Y * Wc + X] - Z[i]; if (d > 0) c += min(1, d / (4 * e)); }
    V[i] = clamp(shoulder(V[i] - 0.040 * c), 0, 1); }
  // the tones: the brightest is kept for each cloud's own brightest parts, as the eye and a painter do. Where most of it stands full in the light, a place is brought down toward its rank in the cloud, so its
  // roundness shows there too; nothing is made brighter than its light
  { const rank = new Float32Array(257); let all = 0; for (let i = 0; i < N; i++) if (Z[i] > -1e8) { rank[1 + floor(V[i] * 255)] += a8[i]; all += a8[i]; } for (let k = 1; k <= 256; k++) rank[k] += rank[k - 1];
    for (let i = 0; i < N; i++) if (Z[i] > -1e8) t[i] = 1 + min(TONES - 1, floor(step(max(0, V[i] + 0.35 * min(0, rank[floor(V[i] * 255)] / (all || 1) - V[i]))) * TONES)); }
  // tones into shapes: each pixel goes with most of those round it (within the cloud: its outline is its own, whatever the light)
  for (let pass = 0; pass < 2; pass++) { const O = t.slice(), n = new Uint8Array(TONES + 1); for (let y = 1; y < Hc - 1; y++) for (let x = 1; x < Wc - 1; x++) { const i = y * Wc + x; if (!t[i]) continue; n.fill(0); for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) n[t[i + b * Wc + a]]++; let best = t[i]; for (let k = 1; k <= TONES; k++) if (n[k] > n[best] && n[k] >= 4) best = k; O[i] = best; } t.set(O); }
  // the light behind it shines through its thin edge, where that faces it
  if (sz > 0.15) { const O = t.slice(), sl = hypot(sx, sy) || 1, dx = round(sx / sl), dy = -round(sy / sl), k = 1 + round((TONES - 3) * sz); for (let y = 1; y < Hc - 1; y++) for (let x = 1; x < Wc - 1; x++) { const i = y * Wc + x; if (O[i] && !(O[i + dx] && O[i + dy * Wc])) t[i] = min(TONES, O[i] + k); } }
  return { w: Wc, h: Hc, ox: x0, oy: -y1, t, g, a: a8 };
}
/* A great cloud for the sky as it stands, composed as a painter would: many are grown, each tried where it might stand among those there already, and the best is
 * kept - one mass leading, off the middle; the heads of unlike height; the two sides not each other's mirror; as much sky left open as this day wants (cover); the sun or the
 * moon beside it rather than behind; and unlike the skies seen lately. o: { day, seed, unit (a share's size, px, for a cloud of middling scale), W, H (the sky's size, px), at (null, or the
 * place it must stand), there: the others [{ x (px), sig: { x0, dx, top: [] } }], sun (its place in the picture, or null), cover, seen: [profiles] } -> { seed, size, x, sig, look } */
const COLS = 40;
function profileOf(M, w) { let a = 1e9, b = -1e9; for (const m of M) { a = min(a, (m.x - m.r) * w); b = max(b, (m.x + m.r) * w); } const n = 48, dx = (b - a) / n, top = new Array(n).fill(0);
  for (const m of M) for (let k = max(0, floor(((m.x - m.r) * w - a) / dx)); k < n && a + k * dx < (m.x + m.r) * w; k++) { const u = (a + (k + 0.5) * dx - m.x * w) / (m.r * w); if (abs(u) < 1) top[k] = max(top[k], m.y * w + sqrt(1 - u * u) * m.r * w); } return { x0: a, dx, top }; }
const lay = (P, x, sig, W) => { for (let k = 0; k < COLS; k++) { const q = ((k + 0.5) * W / COLS - x - sig.x0) / sig.dx; if (q >= 0 && q < sig.top.length) P[k] = max(P[k], sig.top[floor(q)]); } return P; };
function judge(P, { H, W, cover, sun, seen }) {
  const Q = P.map((v) => v / H), top = max(...Q), at = Q.indexOf(top) / (COLS - 1), mean = Q.reduce((a, v) => a + v, 0) / COLS, open = Q.filter((v) => v < 0.12).length / COLS;
  let s = -2.4 * abs(mean - cover) - 1.6 * min(abs(at - 0.33), abs(at - 0.67)) - (top > 0.97 ? 0.5 + 2 * (top - 0.97) : 0) + 0.6 * min(0.6, top);
  let even = 0; for (let k = 0; k < COLS / 2; k++) even += abs(Q[k] - Q[COLS - 1 - k]); s += min(0.5, 2.2 * even / COLS);                                       // (not its own mirror)
  const heads = []; for (let k = 1; k < COLS - 1; k++) if (Q[k] > 0.12 && Q[k] >= Q[k - 1] && Q[k] > Q[k + 1]) heads.push(Q[k]); heads.sort((a, b) => b - a);
  if (heads.length > 1) s += min(0.35, 1.4 * (heads[0] - heads[1])); s += 0.08 * min(4, heads.length); s -= 1.2 * max(0, 0.22 - open);
  if (sun && sun[0] > 0 && sun[0] < W) { const k = clamp(floor(sun[0] / W * COLS), 0, COLS - 1), h = 1 - sun[1] / H; if (Q[k] > h) s -= 0.55; else if (max(Q[max(0, k - 4)], Q[min(COLS - 1, k + 4)]) > h * 0.8) s += 0.25; }
  let far = 1; for (const o of seen) { let d = 0; for (let k = 0; k < COLS; k++) d += abs(o[k] - Q[k]); far = min(far, d / COLS / 0.16); } return [s + 0.7 * far, Q]; }
function composeCloud(o) {
  const R = dice(o.seed), under = new Array(COLS).fill(0); for (const c of o.there) lay(under, c.x, c.sig, o.W); let best = null;
  for (let n = 0; n < 40; n++) { const seed = R() * 1e9 | 0, day = Object.assign({}, o.day, { heat: clamp(o.day.heat + R.in(-0.35, 0.25), 0, 1) }), size = o.unit * R.in(0.65, 1.35), sig = profileOf(grow(seed, airOf(seed, day)), size);
    const mid = sig.x0 + sig.dx * sig.top.length / 2, x = o.at != null ? o.at : R.in(0.08, 0.92) * o.W - mid, [s, look] = judge(lay(under.slice(), o.at != null ? o.W * 0.5 - mid : x, sig, o.W), o);
    if (!best || s > best.s) best = { s, seed, day, size, x, sig, look }; }
  return best;
}
/* The light a cloud's tone f (0 its shaded side .. 1 its lit one) gives back: from D, the sky's light on its shade, to S, the sun's or the moon's on its lit side (linear).
 * What light a middle tone has came by a longer way, through cloud and low air, which takes the blue first and then the green, never the red: gold on the lit side is rose toward the shade; white stays white, and a moon's blue
 * blue. That is the low air's doing, not the cloud's, whose drops send every colour on alike: it tells as the sun goes down and no more once it is well up (far), when a cloud goes from its light to its shade by grey. (low: how far the sun's light has been reddened already: the ozone and the haze it came through take of the green too.) */
function cloudMix(S, D, f) {
  const low = clamp(1 - S[2] / max(1e-6, S[0]), 0, 1), L = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], k = f * (0.72 + 0.28 * f), rose = clamp((low - 0.35) / 0.4, 0, 1), far = rose * rose * (3 - 2 * rose);
  const by = (m) => { const n = m * far, c = S.map((v, i) => v * pow(clamp(v / max(1e-6, S[0]), 1e-3, 1), n * [0, 1.45, 0.8][i]) * (i === 1 ? 1 - 0.28 * low * min(1, n) : 1)), keep = pow(L(S) / max(1e-6, L(c)), 0.85); return c.map((v) => v * keep); };
  const Dl = L(D), dome = D.map((v, i) => (v * 0.62 + Dl * 0.38) * [1.05, 0.95, 1.08][i]), way = by(1.9 * (1 - f)), deep = by(2.2), c = way.map((v, i) => (dome[i] * (0.44 + 0.30 * min(1, f * 3.5)) + deep[i] * 0.03) * pow(1 - k, 1.25) + v * 1.34 * k), m = max(...c), over = m > 1 ? (1 - 1 / m) * 0.5 : 0;   // (dome: its shade sees the whole sky, the pale and the warm low down too: greyer than the blue overhead; deep: what comes right through to the shade; over: a light too strong for its colour goes paler, as film's does)
  return c.map((v) => { const q = m > 1 ? v / m : v; return q + (1 - q) * over; });
}
/* The colours a cloud's tones have (sky.js cloudsBy's lit and shade, as shown), then the air between (hz of it the colour hzc).
 * -> f(tone, glow 0..255): [r, g, b] 0..255; the glow: the land's own light on its foot */
function cloudRamp(lit, shade, hzc, hz, LS) {
  const S = lit.map(PX.srgb2lin), D = shade.map(PX.srgb2lin), memo = new Map(), up = LS.src ? LS.src.Hd.map((v) => v * 0.8) : [0, 0, 0];   // (up: what the land under it sends up, of the sun's and the sky's light by its own colour: sky.js albedoOf)
  return (t, g) => { const key = t * 256 + g; let c = memo.get(key); if (c) return c;
    c = cloudMix(S, D, lightAt((t - 1) / (TONES - 1))).map((v, i) => { const q = PX.lin2srgb(min(1, v + up[i] * g / 255)); return (q + (hzc[i] - q) * hz) * 255; }); memo.set(key, c); return c; };
}
Object.assign(PX, { CLOUD_TONES: TONES, cloudForm, cloudMix, cloudRamp, composeCloud, cloudMasses: (day, seed) => grow(seed, airOf(seed, day)) });
})(typeof PX !== "undefined" ? PX : self.PX);
