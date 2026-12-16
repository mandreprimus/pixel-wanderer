/* A lava lake's surface (simulated, as the flows are, not painted).
 *
 * What a lava lake is (Erta Ale, Nyiragongo, Halema'uma'u; Harris et al. 2005 on Erta Ale's surface, Patrick et al. 2016 on
 * Halema'uma'u's crust motion): a pond of molten lava convecting from below. Its surface is a skin of black crust broken
 * into plates; hot lava wells up at a few places (and where new lava pours in), spreads, and its skin cools to crust
 * within seconds, so the plates are born at the upwellings, drift away from them at a few tenths of a metre a second and
 * go down again at the shores. Between the plates the core shows: bright cracks, wide and yellow where the plates are
 * young and tearing apart, hairlines of dull orange round old plates far from any upwelling. Big plates break.
 *
 * Here the plates are points (their middles) on the lake's plan - across (u, the picture's px) and away (z, the picture's
 * rows stretched by 1/squash: a level surface seen at a low angle is foreshortened). Each frame they move with the surface's
 * flow - every upwelling a source of it (2-D: speed Q / (2 pi r), outward) - and every pixel belongs to the nearest
 * plate (a Voronoi cell, as cooling crust does crack into polygons). A pixel whose neighbour is another plate's is on a
 * crack, and near an upwelling, where the plates pull apart, the crack is wider (the core's surface opened up).
 *   const L = new PX.LavaLake({ w, h, mask(u, v) -> bool, mpp (m a px), squash (0..1), seed, ups: [[u, v, Q]] })
 *   L.pour(u, Q)        new lava coming into the lake at column u this frame (m3/s; a fall's foot): an upwelling there
 *   L.step(dt)
 *   L.field(u0, u1)     -> { u0, u1, crack: Float32Array (0 crust .. 1 the core open), T: Float32Array (K, what shows), plate: Int32Array }
 *                          for the columns u0..u1 of every row: what to draw
 *   L.lights(n, B)      -> [[u, v, power (W), T]] the brightest stretches of crack, as lights */
(function (G) {
"use strict";
const PX = G.PX, SIGMA = 5.67e-8;
const hsh = (a, b) => { let h = (a * 374761393 + b * 668265263) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

const vn = (x, y, k) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), H = (a, b) => hsh(a + k * 7919, b) - 0.5;
  return (H(i, j) * (1 - sx) + H(i + 1, j) * sx) * (1 - sy) + (H(i, j + 1) * (1 - sx) + H(i + 1, j + 1) * sx) * sy; };

class LavaLake {
  constructor(o) {
    this.w = o.w; this.h = o.h; this.mask = o.mask; this.mpp = o.mpp || 1; this.sq = o.squash || 0.2; this.seed = o.seed >>> 0 || 1;
    this.T = o.T || 1420;                                   // the core (K): basalt near its liquidus
    this.plateM = o.plate || 18;                            // a plate's span (m) where it is born; big plates break past three times that
    this.cell = Math.max(6, Math.round(this.plateM / this.mpp));   // the buckets the plates are kept in, plan px
    this.zH = this.h / this.sq;                             // the lake's plan depth, plan px
    this.ups = (o.ups || []).map(([u, v, Q]) => ({ u, z: v / this.sq, Q })); this.fed = new Map(); this.received = this.spread = 0; this.t = 0; this.n = 0;
    this.P = [];                                            // plates: { u, z, age (s), id, k (its weight: plates are not all one size, and their seams bow) }
    // (each pixel's small offset, fixed: seams torn ragged at a pixel or two, not ruled straight between the middles)
    this.warp = new Float32Array(this.w * this.h * 2); for (let v = 0; v < this.h; v++) for (let u = 0; u < this.w; u++) { const i = (v * this.w + u) * 2;
      this.warp[i] = (vn(u / 5, v / 1.5, this.seed) + 0.5 * vn(u / 2, v / 0.7, this.seed + 3)) * 2.2; this.warp[i + 1] = (vn(u / 5, v / 1.5, this.seed + 5) + 0.5 * vn(u / 2, v / 0.7, this.seed + 6)) * 2.2 / this.sq * 0.5; }
    // the lake as it is when first seen: plates everywhere, older the farther from an upwelling
    const span = this.plateM / this.mpp;
    for (let z = span * 0.5; z < this.zH; z += span * 0.8) for (let u = 0; u < this.w; u += span * 0.9) {
      const pu = u + (hsh(this.n, this.seed) - 0.5) * span * 0.8, pz = z + (hsh(this.n, this.seed + 1) - 0.5) * span * 0.6;
      if (!this.inside(pu, pz)) { this.n++; continue; } this.P.push({ u: pu, z: pz, age: 60 + this.ageAt(pu, pz), id: this.n, k: this.kOf(this.n++) }); }
  }
  kOf(id) { const r = 0.75 + 0.5 * hsh(id, this.seed + 11); return 1 / (r * r); }
  inside(u, z) { const v = Math.floor(z * this.sq); return u >= 0 && u < this.w && v >= 0 && v < this.h && this.mask(Math.floor(u), v); }
  ageAt(u, z) { let a = 900; for (const s of this.ups) { const r = Math.hypot(u - s.u, z - s.z) * this.mpp; a = Math.min(a, r / 0.3); } return a; }   // (how long a plate this far out has been drifting at ~0.3 m/s)
  pour(u, Q) { const k = Math.round(u / this.cell); let s = this.fed.get(k);   // (a fall strikes the lake near its far side, at the cliff's foot)
    if (!s) this.fed.set(k, s = { u: (k + 0.5) * this.cell, z: this.zH * 0.15, Q: 0, in: 0, acc: 0 }); s.in += Q * 4; }   // (poured lava spreads as a layer a quarter metre deep: m3/s to m2/s of new surface)
  /* the surface's speed at a place (plan px a second): outward from every upwelling (a source in 2-D), less near the shores */
  vel(u, z, srcs) { let vu = 0, vz = 0; const r0 = this.cell * 0.6;
    for (const s of srcs) { const du = u - s.u, dz = z - s.z, r2 = du * du + dz * dz + r0 * r0, k = s.Q / (2 * Math.PI * r2 * this.mpp ** 2); vu += du * k; vz += dz * k; }
    return [vu, vz]; }
  step(dt) {
    if (!(dt > 0)) return;
    this.t += dt;
    // Exact integral of a three-second reservoir under constant supply.
    // 3Q is area still waiting to spread. Plate births use released area.
    for (const [k,s] of this.fed) {
      const old = s.Q;
      s.Q += (s.in - old) * -Math.expm1(-dt / 3);
      s.area = s.in * dt - 3 * (s.Q - old);
      this.received += s.in * dt / 4;
      this.spread += s.area / 4;
      if (!s.in && s.Q < 1e-10) { this.spread += 3 * s.Q / 4; this.fed.delete(k); }
      s.in = 0;
    }
    const srcs = this.ups.concat([...this.fed.values()]), span = this.plateM / this.mpp, P = this.P;
    // the plates drift with the surface; what reaches a shore goes down
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i], [vu, vz] = this.vel(p.u, p.z, srcs); p.u += vu * dt; p.z += vz * dt; p.age += dt;
      if (!this.inside(p.u, p.z)) { P[i] = P[P.length - 1]; P.pop(); } }
    // new crust at each upwelling: as much as the surface it spreads (Q m2/s of new surface, a plate's area each)
    for (const s of srcs) { s.acc = (s.acc || 0) + (s.area ?? s.Q * dt) / (this.plateM * this.plateM * 0.7);
      while (s.acc >= 1) { s.acc -= 1; const a = hsh(this.n, this.seed + 7) * 6.283, r = span * 0.3 * hsh(this.n, this.seed + 8);
        const u = s.u + Math.cos(a) * r, z = s.z + Math.sin(a) * r; if (this.inside(u, z)) P.push({ u, z, age: 0, id: this.n, k: this.kOf(this.n) }); this.n++; } }
    // big plates break: a place far from every plate's middle gets one, of the age of the plate it was part of
    // (a few tries a step, so the lake's plates stay the size crust breaks to)
    this.index();
    for (let k = 0; k < 6; k++) { const u = hsh(this.n * 3 + k, this.seed + 9) * this.w, z = hsh(this.n * 3 + k, this.seed + 10) * this.zH; if (!this.inside(u, z)) continue;
      const [a, d] = this.near(u, z); if (a && d > span * 1.6) { P.push({ u, z, age: a.age, id: this.n, k: this.kOf(this.n++) }); this.index(); } }
  }
  /* the plates in buckets of plan px */
  index() { const C = this.cell, bw = Math.ceil(this.w / C) + 1, bh = Math.ceil(this.zH / C) + 1, B = this.B = new Array(bw * bh); this.bw = bw; this.bh = bh;
    for (const p of this.P) { const i = Math.max(0, Math.min(bw - 1, Math.floor(p.u / C))) + Math.max(0, Math.min(bh - 1, Math.floor(p.z / C))) * bw; (B[i] || (B[i] = [])).push(p); } }
  near(u, z) { const C = this.cell, bi = Math.floor(u / C), bj = Math.floor(z / C); let best = null, d1 = Infinity;
    for (let j = bj - 2; j <= bj + 2; j++) for (let i = bi - 2; i <= bi + 2; i++) { if (i < 0 || j < 0 || i >= this.bw || j >= this.bh) continue; const L = this.B[i + j * this.bw]; if (!L) continue;
      for (const p of L) { const d = Math.hypot(p.u - u, p.z - z); if (d < d1) { d1 = d; best = p; } } }
    return [best, d1]; }
  field(u0, u1) {
    u0 = Math.max(0, Math.floor(u0)); u1 = Math.min(this.w, Math.ceil(u1)); const n = Math.max(0, u1 - u0), h = this.h, N = n * h;
    if (!this.B) this.index();
    const plate = new Int32Array(N).fill(-1), gap = new Float32Array(N), age = new Float32Array(N), crack = new Float32Array(N), T = new Float32Array(N);
    const C = this.cell;
    for (let v = 0; v < h; v++) { const z = (v + 0.5) / this.sq, bj = Math.floor(z / C);
      // the plates near this row, once
      const row = []; for (let j = bj - 2; j <= bj + 2; j++) { if (j < 0 || j >= this.bh) continue; for (let i = Math.floor(u0 / C) - 2; i <= Math.floor(u1 / C) + 2; i++) { if (i < 0 || i >= this.bw) continue; const L = this.B[i + j * this.bw]; if (L) for (const p of L) row.push(p); } }
      row.sort((a, b) => a.u - b.u);
      let lo = 0;
      for (let x = 0; x < n; x++) { const u = u0 + x + 0.5, q = v * n + x; if (!this.mask(u0 + x, v)) continue;
        const wq = (v * this.w + u0 + x) * 2, wu = this.warp[wq], wz = this.warp[wq + 1];   // (the seams ragged, as crust tears: a pixel's own small offset)
        while (lo < row.length && row[lo].u < u - C * 2.5) lo++;
        let d1 = Infinity, d2 = Infinity, a = null;
        for (let k = lo; k < row.length; k++) { const p = row[k]; if (p.u > u + C * 2.5) break; const du = p.u - u + wu, dz = p.z - z + wz, d = (du * du + dz * dz) * p.k; if (d < d1) { d2 = d1; d1 = d; a = p; } else if (d < d2) d2 = d; }
        if (!a) continue; plate[q] = a.id; age[q] = a.age; gap[q] = Math.sqrt(d2 / a.k) - Math.sqrt(d1 / a.k); } }
    // the cracks: where the next pixel is another plate's (a one-pixel seam however the plates lie), wider where young crust
    // is pulled apart (the core's own surface opened: the gap between the two nearest middles small against a young plate's
    // tear width)
    for (let v = 0; v < h; v++) for (let x = 0; x < n; x++) { const q = v * n + x; if (plate[q] < 0) continue;
      const pr = x + 1 < n ? plate[q + 1] : -1, pd = v + 1 < h ? plate[q + n] : -1, young = Math.exp(-age[q] / 40);
      const seam = (pr >= 0 && pr !== plate[q]) || (pd >= 0 && pd !== plate[q]);
      const tear = gap[q] < 0.4 + 3.5 * young;   // (plan px)
      if (seam || tear) { crack[q] = Math.min(1, (seam ? 0.55 : 0) + 0.45 * young + (tear ? 0.3 : 0)); T[q] = this.T - 260 * (1 - Math.exp(-age[q] / 240)) * (1 - young); }
      else { crack[q] = 0; T[q] = this.T - 460 * (1 - Math.exp(-age[q] / 8)); } }   // (the plate's own skin: glassy and dark within seconds of the core's surface meeting the air - a lake's upwelling is open only where it tears)
    return { u0, u1, n, h, plate, crack, T, age };
  }
  lights(f, n = 6, B = 24) { const out = [];
    for (let x0 = 0; x0 < f.n; x0 += B) { let P = 0, su = 0, sv = 0, sT = 0;
      for (let v = 0; v < f.h; v++) for (let x = x0; x < Math.min(f.n, x0 + B); x++) { const q = v * f.n + x, T = f.T[q]; if (f.plate[q] < 0 || T < 900) continue;
        const a = this.mpp * this.mpp / this.sq, p = 0.95 * SIGMA * T ** 4 * a * (f.crack[q] ? 0.25 : 0.03); P += p; su += x * p; sv += v * p; sT += T * p; }
      if (P > 0) out.push([f.u0 + su / P, sv / P, P, sT / P]); }
    return out.sort((a, b) => b[2] - a[2]).slice(0, n); }
}
PX.LavaLake = LavaLake;
})(typeof self !== "undefined" ? self : this);
