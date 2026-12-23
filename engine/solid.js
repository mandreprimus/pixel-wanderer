/* Things made as solids: a house, a cart, a traveler built in the round - boxes, roofs, rounded limbs, joined and cut - and
 * put into a layer as rich pixels from any side, at any size. The model is only shape and stuff: each pixel gets the stuff
 * most of it is, that stuff's own colour, its true facing and depth and how much of the sky it sees. The scene's one light does all the
 * shading, so a thing made here stands in the same sun, shade, haze, rain and lamplight as the land it stands on.
 *
 *   PX.solid.box(c, half, round) ell(c, r) cap(a, b, r1, r2) tor(c, R, r) roof(...) body(...)   shapes: functions of [x, y, z]
 *   PX.solid.cut(a, b) both(a, b) join(k, ...)
 *   PX.drawSolid(L, x, gy, model, { size, yaw, line })
 *     model: { parts: [[stuff, shape, paint, ball]], stuff: { name: { mat, col, dark } }, r: the ball round it (its half breadth), h: height }
 *     ball: [x, y, z, r] a part lies wholly within (a part is skipped where it cannot be; left out, its shape's own: S)
 *     x to the thing's left, y up, z the way it faces; in metres (or any unit: size is pixels to one). yaw: turned to its left.
 *     paint(p, detail) -> null (as it is), a number (its colour a step lighter or darker), or [stuff, step, emit]
 *     snow: whether it lies on it. line: 0 none, -1 only between its parts, 1 a line round it and between its parts in the stuff's own deep colour.
 *     grain: how fine its relief is against a house's (1): a person's 0.2. marks: [{ at, cells: [[dx, dy, stuff, emit]], lid }]
 * detail (0..2) follows from size: what cannot be a pixel or two is not drawn. */
(function (G) {
"use strict";
const PX = G.PX, { hypot, abs, max, min, sqrt, sin, cos, floor, round, ceil } = Math, cl = (v, a, b) => (v < a ? a : v > b ? b : v);
/* A shape knows the ball it lies within (f.ball: [x, y, z, r]), worked out as it is made; what is joined, cut or crossed takes its own from what it is made of. */
const within = (f, c, r) => { f.ball = [c[0], c[1], c[2], r]; return f; }, keep = (f, b) => { if (b) f.ball = b; return f; };
const around = (a, b) => { if (!a || !b) return null; const d = hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); if (d + b[3] <= a[3]) return a; if (d + a[3] <= b[3]) return b; const r = (d + a[3] + b[3]) / 2, t = (r - a[3]) / d; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, r]; };
const S = PX.solid = {
  ell: ([cx, cy, cz], [a, b, c]) => within((x, y, z) => { x -= cx; y -= cy; z -= cz; const k = hypot(x / a, y / b, z / c), q = hypot(x / (a * a), y / (b * b), z / (c * c)); return k * (k - 1) / max(q, 1e-6); }, [cx, cy, cz], max(a, b, c)),
  cap: ([ax, ay, az], [bx, by, bz], r1, r2 = r1) => { const ux = bx - ax, uy = by - ay, uz = bz - az, l = ux * ux + uy * uy + uz * uz; return within((x, y, z) => { const t = cl(((x - ax) * ux + (y - ay) * uy + (z - az) * uz) / l, 0, 1); return hypot(x - ax - t * ux, y - ay - t * uy, z - az - t * uz) - (r1 + (r2 - r1) * t); }, [(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2], sqrt(l) / 2 + max(r1, r2)); },
  box: ([cx, cy, cz], [a, b, c], r = 0.02) => within((x, y, z) => { const p = abs(x - cx) - a + r, q = abs(y - cy) - b + r, s = abs(z - cz) - c + r; return hypot(max(p, 0), max(q, 0), max(s, 0)) + min(max(p, q, s), 0) - r; }, [cx, cy, cz], hypot(a, b, c)),
  tor: ([cx, cy, cz], R, r) => within((x, y, z) => hypot(hypot(x - cx, z - cz) - R, y - cy) - r, [cx, cy, cz], R + r),
  /* a house's body under its gables, and its roof of two slopes: hx by hz (half), walls to wall, the ridge rise above them, along x or z */
  body: (hx, hz, wall, rise, ax = "x", c = [0, 0, 0]) => { const l = hypot(hz, rise), s = rise / l, k = hz / l; return (x, y, z) => { x -= c[0]; z -= c[2]; const a = ax === "x" ? x : z, b = abs(ax === "x" ? z : x); return max(abs(a) - hx, b - hz, -y, b * s + (y - wall) * k - hz * s); }; },
  roof: (hx, hz, wall, rise, over = 0.45, gable = 0.3, th = 0.34, ax = "x", c = [0, 0, 0]) => { const l = hypot(hz, rise), s = rise / l, k = hz / l; return (x, y, z) => { x -= c[0]; z -= c[2]; const a = ax === "x" ? x : z, b = abs(ax === "x" ? z : x), v = y - wall, pl = b * s + v * k - hz * s; return max(pl - th, -pl - 0.02, abs(a) - hx - gable, -(v + over * rise / hz)); }; },
  cut: (a, b) => keep((x, y, z) => max(a(x, y, z), -b(x, y, z)), a.ball), both: (a, b) => keep((x, y, z) => max(a(x, y, z), b(x, y, z)), a.ball && b.ball ? (a.ball[3] < b.ball[3] ? a.ball : b.ball) : a.ball || b.ball), above: (h) => (x, y) => h - y,
  join: (k, f, ...gs) => { const b = gs.reduce((a, g) => around(a, g.ball), f.ball); return keep((x, y, z) => { let d = f(x, y, z); for (const g of gs) { const e = g(x, y, z), h = cl(0.5 + 0.5 * (e - d) / k, 0, 1); d = e + (d - e) * h - k * h * (1 - h); } return d; }, b && [b[0], b[1], b[2], b[3] + k * 0.25 * gs.length]); },
};
const SNOW = { mat: "snow", col: [236, 240, 248], dark: [120, 134, 170] };
/* What a model looks like from one side at one size: a list of pixels, each [x, y from its foot's middle, depth, facing x, y, stuff, colour,
 * emit, how much sky it is shut from, where on the model it is (what snow lies by)]. Worked out once for each side and size asked, and kept (o.key). */
const seen = new Map(), KEEP = 160;
function look(model, size, yaw, line, detail, key, ss) {
  const name = key ? [key, size.toFixed(2), yaw.toFixed(2), line, detail].join("|") : ""; if (name && seen.has(name)) { const v = seen.get(name); seen.delete(name); seen.set(name, v); return v; }
  const P = model.parts.map((q) => (q[3] || !q[1].ball ? q : [q[0], q[1], q[2], q[1].ball])), n = P.length, R = model.r, H = model.h, sn = sin(yaw), cs = cos(yaw), K = model.grain || 1, SS = ss || (size > 5 ? 2 : 3), W = ceil(R * size) * 2 + 2, Ht = ceil(H * size) + 3, who = new Int16Array(W * Ht).fill(-1), dep = new Float32Array(W * Ht), out = new Array(W * Ht), px_ = [];
  // the eye's (X, Y, Z) to the model's own
  const F = (i, X, Y, Z) => P[i][1](X * cs - Z * sn, Y, X * sn + Z * cs); let near = 0;   // (near: which part all() found nearest)
  const all = (X, Y, Z) => { const x = X * cs - Z * sn, z = X * sn + Z * cs; let d = 1e9; for (let i = 0; i < n; i++) { const q = P[i], c = q[3]; if (c) { const r = d + c[3], a = x - c[0], b = Y - c[1], e = z - c[2]; if (r > 0 && a * a + b * b + e * e > r * r) continue; } const e = q[1](x, Y, z); if (e < d) { d = e; near = i; } } return d; };
  // Only the parts whose ball a bundle of rays passes through can be met on it: worked out for a tile of pixels, then among those for each pixel
  const zFar = R * 1.5, balls = P.map(([, , , c]) => c && [c[0] * cs + c[2] * sn, c[1], c[3] + 0.02]), every = Int16Array.from(P, (_, i) => i), tile = new Int16Array(n), pixel = new Int16Array(n); let some = every, few = 0;
  const met = (X, Y, wide, from, m, to) => { few = 0; for (let j = 0; j < m; j++) { const i = from[j], c = balls[i]; if (!c || (X - c[0]) ** 2 + (Y - c[1]) ** 2 < (c[2] + wide) ** 2) to[few++] = i; } some = to; return few; };
  const onRay = (X, Y, Z) => { const x = X * cs - Z * sn, z = X * sn + Z * cs; let d = 1e9; for (let j = 0; j < few; j++) { const i = some[j], q = P[i], c = q[3]; if (c) { const r = d + c[3], a = x - c[0], b = Y - c[1], e = z - c[2]; if (r > 0 && a * a + b * b + e * e > r * r) continue; } const e = q[1](x, Y, z); if (e < d) { d = e; near = i; } } return d; };
  // how far a bundle of rays, wide about (X, Y), goes from Z before anything can touch it: one march through the empty air for all of them
  const clear = (X, Y, Z, wide) => { for (let i = 0; i < 60 && Z > -zFar; i++) { const go = (few ? onRay(X, Y, Z) : 1e9) * 0.88 - wide; if (go < 0.03) break; Z -= go; } return Z; };
  const T = 6, half = 0.7072 / size, xOf = (px) => (px - W / 2) / size, yOf = (py) => (Ht - 1 - py) / size;
  for (let ty = 0; ty < Ht; ty += T) for (let tx = 0; tx < W; tx += T) { const X0 = xOf(tx + T / 2), Y0 = yOf(ty + T / 2), m = met(X0, Y0, half * T, every, n, tile), Z0 = clear(X0, Y0, zFar, half * T); if (Z0 <= -zFar) continue;
   for (let py = ty; py < min(ty + T, Ht); py++) for (let px = tx; px < min(tx + T, W); px++) {
    met(xOf(px + 0.5), yOf(py + 0.5), half, tile, m, pixel); const Z1 = clear(xOf(px + 0.5), yOf(py + 0.5), Z0, half); if (Z1 <= -zFar) continue;
    let best = -1, cnt = 0; const tally = new Map(); let hits = 0;
    for (let a = 0; a < SS; a++) for (let b = 0; b < SS; b++) {
      const X = (px + (a + 0.5) / SS - W / 2) / size, Y = (Ht - 1 - py - (b + 0.5) / SS + 0) / size; let Z = Z1, i = 0; if (Y < 0) continue;
      let d = 1; for (; i < 60 && Z > -zFar; i++) { d = onRay(X, Y, Z); if (d < 0.02) break; Z -= max(d * 0.88, 0.012); }
      if (d >= 0.05 || Z <= -zFar) continue; const w = near;
      hits++; const t = tally.get(w) || [0, 0, 0, 0, []]; t[0]++; t[1] += X; t[2] += Y; t[3] += Z; if (!detail) t[4].push(X, Y, Z); tally.set(w, t);
    }
    if (hits * 2 < SS * SS) continue; for (const [w, t] of tally) if (t[0] > cnt) { cnt = t[0]; best = w; }
    const t = tally.get(best), X = t[1] / cnt, Y = t[2] / cnt, Z = t[3] / cnt, q = py * W + px; who[q] = best; dep[q] = Z; out[q] = [X, Y, Z, t[4]];
   } }
  let xa = W, xb = -1; for (let px = 0; px < W; px++) for (let py = Ht - 5; py < Ht; py++) if (py >= 0 && who[py * W + px] >= 0) { xa = min(xa, px); xb = max(xb, px); }   // (where it meets the ground)
  // far off, a pixel holds many stones or tufts: the stuff most of it is, the mean of their lightness; a light in it shows if a fifth of it burns
  const blend = (paint, own, at) => { const got = new Map(); let most = null, m = at.length / 3, lamp = null; for (let i = 0; i < at.length; i += 3) { const X = at[i], Z = at[i + 2], v = paint([X * cs - Z * sn, at[i + 1], X * sn + Z * cs], 0), a = Array.isArray(v) ? v : [own, v || 0], g = got.get(a[0]) || [0, 0, a]; g[0]++; g[1] += a[1] || 0; got.set(a[0], g); if (!most || g[0] > most[0]) most = g; if (a[2]) (lamp ||= [0, a])[0]++; }
    return lamp && lamp[0] >= m / 5 ? lamp[1] : [most[2][0], most[1] / most[0], most[2][2]]; };
  const e = cl(0.42 / size, 0.03, 0.14), col0 = (s) => model.stuff[s];
  for (let py = 0; py < Ht; py++) for (let px = 0; px < W; px++) { const q = py * W + px, w = who[q]; if (w < 0) {
      // the line round it
      if (!(line > 0)) continue; let nb = -1; for (const [dx, dy] of [[0, 1], [0, -1], [-1, 0], [1, 0]]) { const a = px + dx, b = py + dy; if (a >= 0 && b >= 0 && a < W && b < Ht && who[b * W + a] >= 0) { nb = b * W + a; break; } }
      if (nb < 0 || py > Ht - (line > 1 ? 1 : 2)) continue; const s = col0(P[who[nb]][0]); px_.push([px, py, dep[nb] * size - 1, (px - W / 2) / W, -0.2, s.mat, s.dark, false, 0, null]); continue; }
    const [X, Y, Z, all9] = out[q], f = (a, b, c) => F(w, a, b, c); let nx = f(X + e, Y, Z) - f(X - e, Y, Z), ny = f(X, Y + e, Z) - f(X, Y - e, Z), nz = f(X, Y, Z + e) - f(X, Y, Z - e); const l = hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (nz < 0) { nz = 0; }
    let s = P[w][0], step = 0, emit = false; const mp = [X * cs - Z * sn, Y, X * sn + Z * cs]; if (P[w][2]) { const r = detail ? P[w][2](mp, detail) : blend(P[w][2], P[w][0], all9); if (Array.isArray(r)) { s = r[0]; step = r[1]; emit = r[2] || false; } else if (r) step = r; }
    const C = col0(s); if (!emit && step > -0.2 && PX.material(C.mat).glow > 0.7) emit = true;   // (a stuff that burns of itself shines wherever it shows; its ribs do not)
    let c = step ? PX.ramp(C.col, 1 + cl(step, -0.4, 0.35)) : C.col;
    // where one part stands before another
    if (line) for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) { const a = px + dx, b = py + dy, k = b * W + a; if (a >= 0 && b >= 0 && a < W && b < Ht && who[k] >= 0 && who[k] !== w && dep[k] - Z > 0.35 * K + 0.6 / size) { c = PX.mix3(C.col, C.dark, 0.72); emit = false; break; } }
    // the sky shut out by what stands over and round it
    let oc = 0; for (const h of [0.35 * K, 0.9 * K]) oc += cl(1 - all(X + nx * h, Y + ny * h, Z + nz * h) / h, 0, 1) * 0.42; const over = all(X + nx * 0.25 * K, Y + 0.7 * K, Z + (nz * 0.25 + 0.15) * K); if (over < 0.12 * K) oc += 0.3;
    px_.push([px, py, cl(Z * size, -60, 60), nx, -ny, C.mat, c, emit, oc > 0.06 ? min(0.8, oc) : 0, ny > 0.5 && !emit && PX.hash2(floor(mp[0] * 2.2 + 90), floor(mp[2] * 2.2 + mp[1] * 1.4 + 90), 41) < 0.35 + ny * 0.9 ? step : null]); }
  // small marks laid on whole pixels where a point of the model comes out - an eye, a clasp - unless something stands before it
  const at = (x, y, z) => [(x * cs + z * sn) * size + W / 2, Ht - 1 - y * size, z * cs - x * sn], mark = [];
  for (const m of model.marks || []) { const [mx, my, mz] = at(...m.at), bx = floor(mx), by = floor(my); for (const [dx, dy, s, emit] of m.cells) { const x = bx + dx, y = by + dy, q = y * W + x; if (x < 0 || y < 0 || x >= W || y >= Ht || who[q] < 0 || dep[q] > mz + (m.deep || 0.12)) continue;
    const i = px_.findIndex((p) => p[0] === x && p[1] === y), S = col0(s); if (i < 0) continue; const p = px_[i]; if (m.lid) mark.push([x, y, m.lid]); px_[i] = [x, y, p[2], p[3], p[4], S.mat, S.col, emit || false, 0, null]; } }
  const v = { W, Ht, px: px_, xa, xb, lids: mark, light: model.light ? at(...model.light) : null }; if (name) { if (seen.size >= KEEP) seen.delete(seen.keys().next().value); seen.set(name, v); } return v;
}
PX.drawSolid = function (L, x0, gy, model, o = {}) {
  const size = o.size || 1, v = look(model, size, o.yaw || 0, o.line || 0, o.detail ?? (size > 7 ? 2 : size > 3.4 ? 1 : 0), o.key, o.ss), X0 = round(x0) - (v.W >> 1), Y0 = round(gy) - v.Ht + 2; let mat = null, run = [];
  const flush = () => { if (run.length) L.material(mat, () => { for (const [x, y, z, nx, ny, c, e] of run) L.hit(x, y, z, nx, ny, c, e); }); run = []; };
  for (const [x, y, z, nx, ny, m, c, e, , snow] of v.px) { const lies = o.snow && snow !== null, M = lies ? SNOW.mat : m; if (M !== mat) { flush(); mat = M; } run.push([X0 + x, Y0 + y, z, nx, ny, lies ? SNOW.col : c, e]); }   // (snow lying: on whatever looks up enough to hold it, to a broken edge)
  flush(); for (const p of v.px) if (p[8]) { const x = X0 + p[0], y = Y0 + p[1]; if (x >= 0 && x < L.W && y >= 0 && y < L.H) L.occlude(y * L.W + x, p[8]); }
  return { x0: X0 + v.xa, x1: X0 + v.xb, y: Y0 + v.Ht - 2 };
};
PX.solidLook = look;
PX.mix3 = PX.mix3 || ((a, b, t) => a.map((v, i) => v + (b[i] - v) * t));
})(typeof self !== "undefined" ? self : this);
