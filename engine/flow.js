/* The land's surface and what flows on it (water that falls across a
 * simulated 3D surface, lava with heat, glow and viscosity that flows down a 3D surface and lights it - realistic
 * simulation, hydrology, geology, etc. as much as possible").
 *
 * The surface (step 1): a picture's own pixels placed in the world - each at its true X, Y, Z by the one camera
 * (the lens's true metres a pixel at its pace: camera.js lens.size), brought nearer by its relief (the facings integrated: normals.js reliefOf, the
 * G-buffer's depth the same, gbgl.js). So the cone, the falls' lip, the terraces' steps and the canyon's ledges are the
 * surface the flow runs on because they are the shapes that drew them; nothing is modelled twice.
 *   PX.surfaceOf(src, { x0, y0, par, win: [u0, v0, u1, v1], cell: [cx, cy] }) -> S { w, h, u0, v0, cx, cy, X, Y, Z (Float32,
 *     metres), solid, mid, still } - a cell cx by cy of its pixels (a wide fall's flow need not be solved pixel by pixel);
 *     o.relief(u, v): px toward the eye, from the shape that drew it, where its painter knows it (the facings' integral flattens
 *     a cone into a bas-relief, and on it the steepest way down was always straight down the picture); o.bed(u, v): px of
 *     carving down (gullies)
 *     src: a picture with rgba (and nrmPacked whose relief byte is laid in, or its facings to solve it from); x0, y0: where
 *     its corner lies on the screen (art px); par: its pace; win: the part of it (its pixels) to take
 *
 * The flow (step 2): one shallow-flow solver for water and lava - the virtual pipes of O'Brien and Hodgins (1995) as Mei,
 * Decaudin and Hu run them on the graphics chip (2007): each cell holds a depth, each pipe to a neighbour a flux,
 * accelerated by the difference of the water's surface heights across it (g dh / L) and limited so a cell never gives
 * more than it holds. Pipes run between the cells' true positions, so a pipe down a cliff is short and steep and one along
 * a ledge long and level; a cell whose lower neighbour is open air pours over the lip to the first surface below it in its
 * column (a fall: free fall, then a sheet), and off the picture's foot the flow leaves. On top of the inertial flux:
 *   - viscosity: a thin film moves at most u = rho g h^2 sin(theta) / (3 mu) (Jeffreys 1925), the flux capped there;
 *     water's mu is a thousandth of a pascal-second, so only inertia limits it; lava's rises steeply as it cools
 *     (Arrhenius: ~10^3 Pa s at 1400 K with its crystals, ~10^5 at 1100 K - Giordano, Russell and Dingwell 2008 give the melt's; the
 *     crystals carried raise it tenfold);
 *   - friction on the bed: running water's speed at most Manning's, u = h^(2/3) sqrt(S) / n (n 0.04, a rough mountain
 *     channel), so a sheet down a slope runs at a few metres a second, not in free fall;
 *   - yield strength (Bingham, Hulme 1974): lava moves only where rho g h sin(theta) exceeds its yield stress, which grows
 *     as it cools and as its crust thickens - so a flow stops on a gentle slope, fronts in lobes and piles up behind its
 *     crust until the pressure breaks it out;
 *   - heat: lava radiates (Stefan-Boltzmann, emissivity 0.95) from its surface, much less through a crust, loses a little
 *     to the ground, and carries its heat with it as it flows; a crust grows where it is slow and is torn where it is
 *     fast (the core stays bright, the top and edges go black); below its solidus (1000 K) and still it is rock - the
 *     land rises by its depth (a long eruption builds the cone);
 *   - water: soaks into the ground by the material's porosity, freezes where the air is below 0 C and it lies still;
 *     water and lava meeting: the water flashes to steam (reported, for the air) and the lava is quenched, solid where
 *     it falls below its solidus.
 *   const F = new PX.FlowGrid(S)
 *   F.source(i, j, rate (m3/s), "water" | "lava", T (K)) -> a source (change .rate as the supply changes; .rate 0 stops it)
 *   F.step(dt, { Tair (K) }) (substeps by the CFL condition, over the wet cells only: a cone's flows cost their own cells); F.steam -> [[i, j, m3]] this step; F.lights(n) -> [[i, j, power, T]]
 *   per cell: F.d (depth m), F.T (K, its core), F.Ts (K, its surface), F.k (0 dry, 1 water, 2 lava), F.u (speed m/s), F.crust (0..1), F.age (s since it
 *   left its source), F.ice (frozen), F.rock (new rock laid by the flow) */
(function (G) {
"use strict";
const PX = G.PX;
const g = 9.81, SIGMA = 5.67e-8, SOLIDUS = 1000, LIQUIDUS = 1400;
const FL = {   // the two fluids, by the same few numbers (materials.js lava and water: densities, heat capacities)
  1: { rho: 1000, c: 4186, mu: () => 1e-3, tau: () => 0 },
  2: { rho: 2600, c: 1200, mu: (T) => 1000 * Math.exp(Math.min(30, 20000 * (1 / Math.max(800, T) - 1 / LIQUIDUS))), tau: (T, cr) => 2000 + (T >= 1350 ? 0 : 1.5e4 * Math.min(1, (1350 - T) / 350) ** 2) + 4e3 * cr * cr },   // (its interior's yield, a few hundred Pa near the liquidus to ~10^4 cooler - Hulme 1974, Moore 1987 - and a little from its skin)
};
PX.FLUIDS = FL;

PX.surfaceOf = function (src, o = {}) {
  const C = PX.CAM, { w: W0, h: H0, rgba } = src, [u0, v0, u1, v1] = o.win || [0, 0, W0, H0], [cx, cy] = o.cell || [1, 1], w = Math.floor((u1 - u0) / cx), h = Math.floor((v1 - v0) / cy), N = w * h;
  let rel = null;
  if (src.nrmPacked && src.nrmV) { rel = new Float32Array(W0 * H0); for (let i = 0; i < W0 * H0; i++) rel[i] = (src.nrmPacked[i * 4 + 2] - 128) * 0.5; }   // (its relief laid in: normals.js)
  else rel = PX.reliefOf(src, PX.normals(src));
  // at its true scale: the lens's metres a pixel at its pace (camera.js lens.size: a cone a kilometre off is a kilometre's
  // cone, its lava as slow across the picture as it truly would be from here), its relief in the same metres toward the eye
  const s = C.lens ? C.lens.size(o.par) : C.dist(o.par) / C.F, D = C.lens ? C.lens.dOf(o.par) : C.dist(o.par), x0 = o.x0 || 0, y0 = o.y0 || 0;
  const S = { w, h, u0, v0, cx, cy, x0, y0, par: o.par, m: s, X: new Float32Array(N), Y: new Float32Array(N), Z: new Float32Array(N), solid: new Uint8Array(N), mid: new Uint8Array(N) };
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) { const i = v * w + u, pu = u0 + u * cx + (cx >> 1), pv = v0 + v * cy + (cy >> 1), q = pv * W0 + pu;   // (a cell cx by cy pixels: its middle pixel's place)
    const d = D - (o.relief ? o.relief(pu, pv) : rel[q]) * s;   /* (the shape's own depth where its painter knows it: a cone's round, not the facings' bas-relief) */ S.X[i] = (x0 + pu + 0.5 - PX.W / 2) * d / C.F; S.Y[i] = (C.HOR - (y0 + pv + 0.5)) * d / C.F; S.Z[i] = d;   // (height from the eye's level)
    S.solid[i] = rgba[q * 4 + 3] >= 128 ? 1 : 0; S.mid[i] = src.mid ? src.mid[q] : 0; }
  // the ground's roughness below what the picture draws: real land is rough at every scale (fractal - its relief in
  // proportion to the span, Mandelbrot 1983; a mountain flank's metre-scale hummocks, its ten-metre swells), and it is
  // that which turns a flow aside, braids it and pools it - on a drawn surface smooth below its pixels everything ran
  // straight down. Value noise in three octaves (a cell, four, sixteen), heights a fifth to a third of each span (a flank's swells of 5-20 m on a cone of hundreds).
  const seed = (o.seed ?? 1) >>> 0, hsh = (x, y, k) => { let h = (x * 374761393 + y * 668265263 + (seed + k) * 2147483647) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5; };
  const vn = (x, y, sc, k) => { const X = x / sc, Y = y / sc, i = Math.floor(X), j = Math.floor(Y), fx = X - i, fy = Y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (hsh(i, j, k) * (1 - sx) + hsh(i + 1, j, k) * sx) * (1 - sy) + (hsh(i, j + 1, k) * (1 - sx) + hsh(i + 1, j + 1, k) * sx) * sy; };
  const span = s * cx;
  // the shape's own carving where its painter knows it (a cone's gullies, a channel): o.bed(u, v) px of its picture, down
  if (o.bed) for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) S.Y[v * w + u] += o.bed(u0 + u * cx + (cx >> 1), v0 + v * cy + (cy >> 1)) * s;
  if (o.rough !== 0) for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) { const i = v * w + u; S.Y[i] += span * (0.2 * vn(u, v, 1, 1) + 0.6 * vn(u, v, 4, 2) * 2 + 1.2 * vn(u, v, 16, 3) * 4) * (o.rough ?? 1); }
  // still water lies level (a paddy, a pool, a lake's edge: water facing up - its facing is the painter's tilt toward us,
  // its surface is flat): each column's run of it at the height of its lowest cell; and the edge that holds it (the cell
  // below the run that is not water: a bund, a lip) stands a hand (0.15 m) above it - it is why the water stands there.
  // Where the water goes on down past the run (painted spilling over the bank: a notch) nothing holds it: it spills there.
  const wat = new Set((PX.materials ? PX.materials() : []).filter((m) => m && m.id && PX.liesLevel(m) === 2).map((m) => m.id)), nrm = src.nrmPacked || null, nf = nrm ? null : PX.normals(src);
  const nyAt = (q) => nrm ? nrm[q * 4 + 1] / 127.5 - 1 : nf[q * 3 + 1];
  S.still = new Uint8Array(N);
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) { const i = v * w + u, q = (v0 + v * cy + (cy >> 1)) * W0 + u0 + u * cx + (cx >> 1); if (S.solid[i] && wat.has(S.mid[i]) && nyAt(q) < -0.6) S.still[i] = 1; }
  // one sheet: each connected body of still water at one level (a paddy's contour bows round the hill only in the
  // picture - its water is level all along it), its lowest cell's; and the cell under each of its columns' runs (its bund,
  // its lip) a hand above that, unless water goes on down there (the notch it spills through)
  const seen = new Uint8Array(N), stack = [];
  for (let s0 = 0; s0 < N; s0++) { if (!S.still[s0] || seen[s0]) continue; const body = []; stack.push(s0); seen[s0] = 1; let lo = Infinity;
    while (stack.length) { const c = stack.pop(); body.push(c); if (S.Y[c] < lo) lo = S.Y[c]; const cu = c % w;
      for (const n of [cu + 1 < w ? c + 1 : -1, cu > 0 ? c - 1 : -1, c + w < N ? c + w : -1, c - w]) if (n >= 0 && S.still[n] && !seen[n]) { seen[n] = 1; stack.push(n); } }
    for (const c of body) { S.Y[c] = lo; const b = c + w; if (b < N && !S.still[b] && S.solid[b] && !wat.has(S.mid[b])) S.Y[b] = Math.max(S.Y[b], lo + 0.15); } }
  return S;
};

class FlowGrid {
  constructor(S, o = {}) {
    const { w, h } = S, N = w * h; this.S = S; this.w = w; this.h = h; this.N = N;
    this.d = new Float32Array(N); this.T = new Float32Array(N).fill(288); this.k = new Uint8Array(N); this.f = new Float32Array(N * 8); this.u = new Float32Array(N);
    this.crust = new Float32Array(N); this.Ts = new Float32Array(N); this.age = new Float32Array(N); this.ice = new Uint8Array(N); this.rock = new Uint8Array(N); this.b = Float32Array.from(S.Y);
    this.to = new Int32Array(N * 8).fill(-1); this.L = new Float32Array(N * 8); this.A = new Float32Array(N); this.cw = new Float32Array(N);   // pipes: R, D, L, U and the four diagonals (D8: a flow can run slantwise down a flank) - the cell each leads to (-2: off the picture), its length; each cell's area and width
    this.flight = []; this.inFlight = this.absorbed = this.supplied = this.solidified = this.evaporated = this.debt = 0;
    this.visible = new Set();
    this.frost = new Float32Array(N);
    this.maxFall = o.maxFall ?? h; this.fallP = new Uint8Array(N * 8);
    this.mark = new Uint32Array(N); this.chg = new Float32Array(N).fill(1); this.stamp = 0; this.act = []; this.t = 0; this.umax = 0; this.dmax = 0; this.left = 0; this.outs = []; this.outHeat = []; this.Lmin = Infinity; this.Lc = new Float32Array(N).fill(Infinity); this.dtNext = 0.5;
    this.work = { vin: new Float32Array(N), vout: new Float32Array(N), hin: new Float32Array(N), ain: new Float32Array(N), kin: new Uint8Array(N) }; this.steam = []; this.sources = []; this.porous = new Float32Array(N);
    const P = (i) => [S.X[i], S.Y[i], S.Z[i]], dist = (a, b) => Math.hypot(S.X[a] - S.X[b], S.Y[a] - S.Y[b], S.Z[a] - S.Z[b]);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const c = j * w + i; if (!S.solid[c]) continue;
      const nb = [[i + 1, j], [i, j + 1], [i - 1, j], [i, j - 1], [i + 1, j + 1], [i - 1, j + 1], [i + 1, j - 1], [i - 1, j - 1]];
      for (let q = 0; q < 8; q++) { const [a, b] = nb[q];
        if (a < 0 || a >= w || b < 0) continue;
        if (b >= h) { if (q === 1) { this.to[c * 8 + 1] = -2; this.L[c * 8 + 1] = 1; } continue; }   // (off the foot: it leaves)
        let n = b * w + a;
        if (!S.solid[n]) { if (q !== 1) continue;   // (open air beside it: no way that way; below it, a lip - it pours to the first surface beneath)
          let bb = b; while (bb < h && bb - j <= this.maxFall && !S.solid[bb * w + a]) bb++; if (bb >= h || bb - j > this.maxFall) { this.to[c * 8 + 1] = -2; this.L[c * 8 + 1] = 1; continue; } n = bb * w + a; this.fallP[c * 8 + 1] = 1; }
        this.to[c * 8 + q] = n; this.L[c * 8 + q] = dist(c, n); }
      const r = this.to[c * 8] >= 0 ? this.L[c * 8] : this.to[c * 8 + 2] >= 0 ? this.L[c * 8 + 2] : null, dn = !this.fallP[c*8+1] && this.to[c * 8 + 1] >= 0 ? this.L[c * 8 + 1] : this.to[c * 8 + 3] >= 0 ? this.L[c * 8 + 3] : null;
      const px = Math.abs(S.X[c] - (i + 1 < w ? S.X[c + 1] : S.X[c] + 1)) || 1;   // (a pixel's width in metres here)
      this.cw[c] = r || px; this.A[c] = (r || px) * Math.min(dn || px, (r || px) * 4);
      let lc = Infinity; for (let q = 0; q < 8; q++) if (this.to[c * 8 + q] !== -1) { this.L[c * 8 + q] = Math.max(this.L[c * 8 + q], 0.25 * this.cw[c]); lc = Math.min(lc, this.L[c * 8 + q]); } this.Lc[c] = lc;   // (no pipe shorter than a quarter of its cell: pixels nearly on one another in depth are neighbours, not one place)
      if (PX.material && S.mid[c]) try { this.porous[c] = PX.material(S.mid[c]).porosity || 0; } catch (e) {} }
  }
  source(i, j, rate, kind = "water", T = null) { while (j < this.h - 1 && !this.A[j * this.w + i]) j++;   // (poured onto the picture: it lands on the surface below)
    if (!this.A[j * this.w + i]) return { rate: 0, dead: true };
    const s = { c: j * this.w + i, rate, k: kind === "lava" ? 2 : 1, T: T ?? (kind === "lava" ? 1420 : 285) }; this.sources.push(s); return s; }
  /* dt seconds: in substeps short enough that nothing crosses more than half a cell in one (the CFL condition: the
   * fastest of its flow or its shallow-water wave, sqrt(g h)), over the cells that are wet and the ones beside them */
  step(dt, env = {}, deadline = Infinity) {
    this.steam = []; this.outs = []; this.outHeat = [];
    let left = dt + this.debt;
    for (let i = 0; left > 1e-9 && i < 400; i++) {
      if (deadline !== Infinity && performance.now() >= deadline) break;
      let h = Math.min(left, this.dtNext);
      for (const s of this.sources) if (s.rate > 0) {
        const c = s.c, depth = this.d[c] + s.rate * h / this.A[c];
        h = Math.min(h, .45 * this.Lc[c] / (this.u[c] + Math.sqrt(g * depth) + .001));
      }
      this.sub(h, env);
      this.t += h;
      left -= h;
    }
    this.debt = left;
  }
  /* the cells to visit: those wet, a source's, and their neighbours */
  /* (a cell settled - nothing in or out, nothing cooling - sleeps until a neighbour changes: a full paddy costs nothing) */
  active() { const { d, to, chg, k, T } = this, mark = this.mark, st = ++this.stamp, out = []; const put = (c) => { if (c >= 0 && mark[c] !== st) { mark[c] = st; out.push(c); } };
    for (const s of this.sources) if (s.rate > 0) put(s.c);
    for (const c of this.act) if (d[c] > 1e-5 && (this.porous[c] || this.u[c] > 0 || this.frost[c] || this.cold || chg[c] > 1e-4 || (k[c] === 2 && T[c] > SOLIDUS))) { put(c); for (let q = 0; q < 8; q++) put(to[c * 8 + q]); }
    this.wet = out; return (this.act = out); }
  /* every wet cell, awake or asleep (to draw it) */
  wetCells() { const out = []; for (let c = 0; c < this.N; c++) if (this.d[c] > 1e-5) out.push(c); return out; }
  sub(dt, env) {
    const cold = env.Tair < 273.15;
    if (cold && !this.cold) this.act.push(...this.wetCells());
    this.cold = cold;
    const { d, T, k, f, to, L, A, cw, crust, age, ice, b, u } = this, Ta = env.Tair ?? 288, act = this.active(), W = this.work, { vin, vout, hin, ain, kin } = W;
    for (const c of act) { vin[c] = vout[c] = hin[c] = ain[c] = 0; kin[c] = 0; }
    for (const s of this.sources) if (s.rate > 0) { const c = s.c, v = s.rate * dt, V0 = d[c] * A[c]; this.supplied += v;
      if (k[c] && k[c] !== s.k && d[c] > 1e-4) this.meet(c, s.k, v, s.T); else { T[c] = (T[c] * V0 + s.T * v) / (V0 + v); d[c] += v / A[c]; k[c] = s.k; age[c] = age[c] * V0 / (V0 + v); } }
    // the pipes' fluxes, out of every wet cell
    let umax = 0, dmax = 0, dtn = 0.5;
    for (const c of act) { if (d[c] <= 1e-5 || !A[c]) { f.fill(0, c * 8, c * 8 + 8); u[c] = 0; continue; }
      const fl = FL[k[c]] || FL[1], mu = fl.mu(T[c]), ty = fl.tau(T[c], crust[c]), still = ice[c]; let out = 0, smax = 0;
      // (a flow goes the steepest ways down, not every way that is down: shared among every lower neighbour by its slope it
      // fans out a cell sideways each row - multiple-flow-direction routing's known over-dispersion - so only the pipes near
      // the steepest slope (within a fifth of it) carry it; on the level, where every slope is small alike, it spreads by its own depth)
      for (let q = 0; q < 8; q++) { const p = c * 8 + q, n = to[p]; if (n === -1) continue; const dh = n === -2 ? d[c] + L[p] : (b[c] + d[c]) - (b[n] + d[n]); if (dh / L[p] > smax) smax = dh / L[p]; }
      for (let q = 0; q < 8; q++) { const p = c * 8 + q, n = to[p]; if (n === -1 || still) { f[p] = 0; continue; }
        const dh = n === -2 ? d[c] + L[p] : (b[c] + d[c]) - (b[n] + d[n]); if (dh <= 0) { f[p] = 0; continue; }
        const ratio = Math.max(0, Math.min(1, (dh / L[p] / smax - .65) / .15));
        const weight = ratio * ratio * (3 - 2*ratio);
        const sin = Math.min(1, dh / L[p]), hm = n >= 0 ? Math.max(d[c], (d[c] + d[n]) / 2) : d[c];
        const wq = cw[c] * (q < 4 ? 0.5 : 0.35);   // (the cell's width shared among its pipes: a sheet down a slope leaves by three)
        let fq = Math.max(0, f[p] * Math.exp(-dt * 0.5) + dt * g * wq * hm * dh / L[p] * weight);   // (its momentum kept, a little lost each second: a pool's slosh dies away)
        const sheer = this.fallP[p] || sin > 0.94;   // (a face steeper than ~70 degrees: what comes over it falls clear of it, as a curtain - no film on it to hold or drag)
        const tauD = fl.rho * g * hm * sin; if (!sheer && tauD <= ty) fq = 0;   // (Bingham: below its yield it does not move)
        else if (!sheer) { const qv = wq * fl.rho * g * hm * hm * hm * sin * (1 - ty / tauD) / (3 * mu); if (fq > qv) fq = qv; }
        if (!this.fallP[p] && !sheer) { const qm = wq * hm * Math.pow(hm, 2 / 3) * Math.sqrt(sin) / 0.04; if (fq > qm) fq = qm; }   // (Manning: the bed's friction; a fall's pipe is through the air)
        // At a free lip the bed ends. Transport the approach momentum
        // into the falling sheet instead of accelerating a stagnant pipe.
        if (this.fallP[p]) {
          const up = to[c*8+3], approach = up < 0 ? 0 : u[up];
          fq = cw[c] * d[c] * Math.sqrt(approach*approach + g*d[c]);
        }
        f[p] = fq; out += fq; }
      const have = d[c] * A[c]; if (out * dt > have) { const K = have / (out * dt); for (let q = 0; q < 8; q++) f[c * 8 + q] *= K; out *= K; }
      u[c] = out / Math.max(1e-6, cw[c] * Math.max(0.02, d[c])); if (u[c] > umax) umax = u[c]; if (d[c] > dmax) dmax = d[c];
      const cfl = 0.45 * this.Lc[c] / (u[c] + Math.sqrt(g * d[c]) + 1e-3); if (cfl < dtn) dtn = cfl; }
    this.umax = Math.min(umax, 60); this.dmax = dmax; this.dtNext = Math.min(0.5, dtn);   // (the next step by the CFL condition where it flows)
    // Debit each donor once. Arrivals join only after all fluxes are fixed.
    const contacts = [];
    const receive = (n, v, kind, temp, a) => {
      if (this.mark[n] !== this.stamp) {
        this.mark[n] = this.stamp; act.push(n);
        vin[n] = vout[n] = hin[n] = ain[n] = kin[n] = 0;
      }
      if ((k[n] || kin[n]) !== 0 && (k[n] || kin[n]) !== kind) {
        contacts.push([n, kind, v, temp]); return;
      }
      vin[n] += v; hin[n] += v * temp; ain[n] += v * a; kin[n] = kind;
    };
    const count = act.length;
    for (let i = this.flight.length - 1; i >= 0; i--) {
      const p = this.flight[i];
      if (p.arrival > this.t + dt) continue;
      receive(p.n,p.v,p.kind,p.temp,p.age);
      this.inFlight -= p.v;
      this.flight[i] = this.flight.at(-1); this.flight.pop();
    }
    for (let i = 0; i < count; i++) {
      const c = act[i];
      if (d[c] <= 1e-5) continue;
      for (let q = 0; q < 8; q++) {
        const p = c * 8 + q, v = f[p] * dt, n = to[p];
        if (v <= 0) continue;
        vout[c] += v;
        if (n < 0) { this.left += v; this.outs.push(c,v,k[c]);
          this.outHeat.push(k[c] === 2 ? v * FL[2].rho * FL[2].c * Math.max(0,T[c]-373) : 0); continue; }
        if (this.fallP[p]) {
          // The lip has no air gap in its bed area. Leave it with the
          // downward component already acquired on the approach.
          const up = to[c*8+3];
          const down = up >= 0 ? u[c] * Math.max(0,(b[up]-b[c])/L[c*8+3]) : 0;
          const delay = (Math.sqrt(down*down + 2*g*Math.max(0,b[c]-b[n])) - down)/g;
          this.flight.push({n,v,kind:k[c],temp:T[c],age:age[c]+delay,arrival:this.t+dt*.5+delay});
          this.inFlight += v;
        } else receive(n,v,k[c],T[c],age[c]);
      }
    }
    for (const c of act) { if (!A[c]) continue; const kept = Math.max(0, d[c] * A[c] - vout[c]), V = kept + vin[c];
      if (vin[c] > 0) { T[c] = (T[c] * kept + hin[c]) / V; age[c] = (age[c] * kept + ain[c]) / V; if (!k[c] || kept <= 1e-6) k[c] = kin[c]; }
      const nd = V / A[c]; this.chg[c] = Math.abs(nd - d[c]) / dt; d[c] = nd; if (d[c] > 0) age[c] += dt; }
    for (const args of contacts) this.meet(...args);
    // heat, crust, rock; soaking in, freezing, drying
    for (const c of act) { if (!A[c]) continue; if (d[c] <= 0) { ice[c] = this.frost[c] = 0; if (k[c] === 1) k[c] = 0; u[c] = 0; continue; }
      if (k[c] === 2) { const fl = FL[2], q = 0.95 * SIGMA * (T[c] ** 4 - Ta ** 4) * (1 - 0.7 * crust[c]) + 40 * (T[c] - Ta);   // (a thin margin, slow and crusted, still loses enough to set: its levees hold the channel)
        T[c] = Math.max(Ta, T[c] - q * dt / (fl.rho * fl.c * Math.max(0.05, d[c])));
        // Treat the advected exposure as a heat deficit per kg of
        // surface material. Across the crystallisation interval some
        // of it pays for fusion instead of reducing the temperature.
        // 240 kJ/kg is the model's effective latent heat for this skin.
        const fast=Math.min(1,u[c]/.5), latent=240000/fl.c;
        const deficit=420*(-Math.expm1(-age[c]/70))*(1-.5*fast);
        const coreSolid=Math.max(0,Math.min(1,(1180-T[c])/260));
        const fraction=Math.max(0,Math.min(1,(1180-T[c]+deficit+latent*coreSolid)/(260+latent)));
        crust[c]=fraction;
        this.Ts[c]=T[c]-deficit+latent*(fraction-coreSolid);
        if (T[c] < SOLIDUS && u[c] < 0.01) { this.solidified += d[c] * A[c]; b[c] += d[c]; d[c] = 0; k[c] = 0; this.rock[c] = 1; crust[c] = 1; } }   // (still and below its solidus: rock, and the land is higher by it)
      else {
        const sink = Math.min(d[c], this.porous[c] * 2e-4 * dt * (1 - ice[c]));
        d[c] -= sink; this.absorbed += sink * A[c];
        // Surface heat loss opposed by warm water renewing the skin.
        T[c] += (Ta - T[c]) * -Math.expm1(-dt * .02);
        const cooling = (273.15 - Ta) - (T[c] - 273.15) * (.1 + 20 * u[c]);
        this.frost[c] = Math.max(0, Math.min(300, this.frost[c] + cooling * dt));
        ice[c] = d[c] > 0 && this.frost[c] > 30 ? 1 : 0;
      }
    }
    for (const c of act) {
      if (d[c] > 1e-5) this.visible.add(c);
      else this.visible.delete(c);
    }
  }
  meet(c, kin, v, Tin) {
    const {d,T,k,A} = this;
    const lava = kin === 2 ? v : d[c]*A[c], water = kin === 1 ? v : d[c]*A[c];
    const hot = kin === 2 ? Tin : T[c], cold = kin === 1 ? Tin : T[c];
    if (!lava || !water) {
      if (v > 0) { d[c] = v/A[c]; T[c] = Tin; k[c] = kin; }
      return;
    }
    // Charge each kg for heating from its actual temperature and vaporisation.
    // Quenched material joins the bed. Its residual sensible heat stays there.
    const capacity = 2600 * 1200 * lava;
    const cost = 1000 * (2260000 + 4186 * Math.max(0,373.15-cold));
    const vapour = Math.min(water, capacity * Math.max(0,hot - SOLIDUS) / cost);
    if (vapour) this.steam.push([c % this.w, Math.floor(c / this.w), vapour]);
    this.evaporated += vapour;
    const cooled = hot - vapour * cost / capacity;
    if (cooled <= SOLIDUS + 1e-6) {
      this.b[c] += lava / A[c]; this.solidified += lava; this.rock[c] = 1;
      this.rockHeat = (this.rockHeat || 0) + capacity * cooled;
      d[c] = (water - vapour)/A[c]; k[c] = d[c] ? 1 : 0; T[c] = cold;
    } else { d[c] = lava / A[c]; k[c] = 2; T[c] = cooled; }
    this.chg[c] = 1;
  }
  /* the brightest blocks of hot lava: [[i, j, power (W), T]] - each a light for the lamps pass (the flow lights the slope) */
  lights(n = 6, B = 8) { const { w, h, d, T, k, A, crust } = this, out = [];
    for (let j0 = 0; j0 < h; j0 += B) for (let i0 = 0; i0 < w; i0 += B) { let P = 0, si = 0, sj = 0, sT = 0;
      for (let j = j0; j < Math.min(h, j0 + B); j++) for (let i = i0; i < Math.min(w, i0 + B); i++) { const c = j * w + i; if (k[c] !== 2 || d[c] <= 0) continue;
        const skin = this.Ts[c] || T[c], p = 0.95 * SIGMA * A[c] * (skin ** 4 * crust[c] + T[c] ** 4 * (1 - crust[c])); P += p; si += i * p; sj += j * p; sT += (skin * crust[c] + T[c] * (1 - crust[c])) * p; }
      if (P > 0) out.push([si / P, sj / P, P, sT / P]); }
    return out.sort((a, b) => b[2] - a[2]).slice(0, n); }
  /* standing water filled to its rim (a paddy, a pool as drawn: full when the flow begins) */
  fillStill(depth = 0.12) { const S = this.S; if (!S.still) return; for (let c = 0; c < this.N; c++) if (S.still[c]) { this.d[c] = depth; this.k[c] = 1; this.visible.add(c); this.act.push(c); } }
  /* forward by sim seconds, within ms of the processor's time (a flow made as a view comes into sight is run on to where it
   * would be, a little each frame); returns true when it has caught up */
  catchUp(until, ms, env) {
    const end = performance.now() + ms;
    while (until - this.t > 1e-8 && performance.now() < end)
      this.step(Math.max(0, Math.min(5, until - this.t) - this.debt), env, end);
    return until - this.t <= 1e-8;
  }
  volume(kind = 0) { let V = 0; for (let c = 0; c < this.N; c++) if (!kind || this.k[c] === kind) V += this.d[c] * this.A[c]; return V; }
}
PX.FlowGrid = FlowGrid;
})(typeof self !== "undefined" ? self : this);
