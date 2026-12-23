/* The engine: one fluid solver for everything that flows - the wind, smoke and steam, water, falls, lava. What differs
 * between them is the material (its density and viscosity, from materials.js) and the sources a fluid's own file adds;
 * the grid, the advection, the viscosity, buoyancy, solids and the pressure are this one core.
 *
 * A grid of cells nx by ny by nz (nz 1: a plane), dx across, dy up, dz deep, in the world's metres, that scrolls a whole
 * cell at a time as the camera walks (the cells that come in filled by the caller's far field). Two kinds of fluid:
 *   - "volume" (air, smoke, steam, the water's body): incompressible, solved as Stam's "Stable Fluids" (SIGGRAPH 1999) -
 *     semi-Lagrangian advection of the velocity by itself and of whatever it carries, viscous diffusion (implicit), then a
 *     pressure projection (successive over-relaxation, warm-started) so it neither piles up nor thins: it goes round, over and between.
 *   - "surface" (a sea's or pond's waves, a fall's sheet, a lava flow): the shallow-water equations on a plan (x across,
 *     z away; nz rows) - a depth h over a bed b, its velocity advected, pushed by g grad(h + b) in place of the pressure
 *     (Saint-Venant), held back by the bed through the material's viscosity (a laminar film: 3 nu u / h^2, Jeffreys 1925),
 *     and h carried by the flux, so water's waves, a fall's sheet and lava's slow tongue are one law at three viscosities.
 * A carried quantity (smoke's density, heat) is a named field moved with the flow; buoyancy turns heat and density into
 * an upward force (Boussinesq). Solid cells (the land, a wall) let nothing through.
 *   new PX.Fluid({ nx, ny, nz, dx, dy, dz, kind, material, floor, carry: ["smoke", "heat"] })
 *   f.scroll(camM, fill(i0, i1))  f.advect(h)  f.diffuse(h)  f.buoy(h, o)  f.project()  f.surface(h, o)  f.at(F, x, y, z)
 * Each fluid's file (wind.js, air.js, water.js, flow.js, lavalake.js) keeps only its sources and how it is seen. */
(function (G) {
"use strict";
const PX = G.PX;
const GRAV = 9.81;
/* A material's kinematic viscosity (m^2/s): its dynamic viscosity (Pa s, materials.js "viscosity", a number or a function
 * of temperature in K) over its density. */
PX.kinematic = (name, T) => {
  const m = PX.material ? PX.material(name) : null, mu = m && m.viscosity != null ? (typeof m.viscosity === "function" ? m.viscosity(T ?? m.temperature ?? 293) : m.viscosity) : 1.8e-5;
  return mu / (m && m.density ? m.density : 1.2);
};
class Fluid {
  constructor(o = {}) {
    const nx = this.nx = o.nx || 32, ny = this.ny = o.ny || 1, nz = this.nz = o.nz || 1;
    this.dx = o.dx || 1; this.dy = o.dy || this.dx; this.dz = o.dz || this.dx;
    this.kind = o.kind || "volume"; this.material = o.material || "air"; this.floor = o.floor ?? (this.kind === "volume" && ny > 1);   // floor: a ground under row 0 (nothing goes down through it)
    this.sweeps = o.sweeps || 5; this.over = o.over || 1.5; this.warm = o.warm ?? 0.9;   // (over-relaxed: five sweeps at 1.5 leave less undone than ten plain ones)
    const n = this.n = nx * ny * nz, F = () => new Float32Array(n);
    this.u = F(); this.v = F(); this.w = F(); this.u2 = F(); this.v2 = F(); this.w2 = F(); this.p = F(); this.div = F();
    this.solid = o.solid ? new Uint8Array(n) : null;
    this.q = {}; this.q2 = {}; for (const c of o.carry || []) { this.q[c] = F(); this.q2[c] = F(); }
    if (this.kind === "surface") { this.h = F(); this.h2 = F(); this.b = F(); }
    this.i0 = null;
  }
  id(i, j, k) { return (k * this.ny + j) * this.nx + i; }
  /* Every field the grid holds that moves with it. */
  fields() { const out = [this.u, this.v, this.w]; for (const c in this.q) out.push(this.q[c]); if (this.h) out.push(this.h, this.b); return out; }
  /* Scroll with the camera (camM: metres along x): whole cells; fill(a, b) fills columns a..b-1 that came in (or all). */
  scroll(camM, fill) {
    const i0 = Math.floor(camM / this.dx) - (this.nx >> 1);
    if (this.i0 === null || Math.abs(i0 - this.i0) >= this.nx) { this.i0 = i0; fill(0, this.nx); return; }
    const s = i0 - this.i0; if (!s) return;
    const { nx, ny, nz } = this;
    for (const A of this.fields()) for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) {
      const r = (k * ny + j) * nx; if (s > 0) A.copyWithin(r, r + s, r + nx); else A.copyWithin(r - s, r, r + nx + s); }
    this.i0 = i0; if (s > 0) fill(nx - s, nx); else fill(0, -s);
  }
  /* A field's value at a fractional cell (trilinear, clamped to the grid). */
  lerp(A, x, y, z) {
    const { nx, ny, nz } = this;
    x = Math.max(0, Math.min(nx - 1.001, x)); y = ny > 1 ? Math.max(0, Math.min(ny - 1.001, y)) : 0; z = nz > 1 ? Math.max(0, Math.min(nz - 1.001, z)) : 0;
    const i = x | 0, j = y | 0, k = z | 0, fx = x - i, fy = y - j, fz = z - k, q = this.id(i, j, k), s = ny > 1 ? nx : 0, t = nz > 1 ? nx * ny : 0;
    const a = A[q] + (A[q + 1] - A[q]) * fx, b = A[q + s] + (A[q + s + 1] - A[q + s]) * fx, c = A[q + t] + (A[q + t + 1] - A[q + t]) * fx, d = A[q + t + s] + (A[q + t + s + 1] - A[q + t + s]) * fx;
    const e = a + (b - a) * fy, f = c + (d - c) * fy; return e + (f - e) * fz;
  }
  /* Semi-Lagrangian: each cell takes from where the fluid in it was a step ago - the velocity and every carried field (a
   * surface's depth is not: surface() moves it by the flux, so no water is made or lost). */
  advect(h) {
    const { nx, ny, nz, dx, dy, dz, u, v, w, u2, v2, w2, solid } = this, sx = h / dx, sy = h / dy, sz = h / dz, carried = Object.keys(this.q);
    const A = [u, v, w, ...carried.map((c) => this.q[c])], B = [u2, v2, w2, ...carried.map((c) => this.q2[c])], nA = A.length;
    const mx = nx - 1.001, my = ny - 1.001, mz = nz - 1.001, s = ny > 1 ? nx : 0, t = nz > 1 ? nx * ny : 0;
    for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) {
      if (solid && solid[q]) { for (let c = 0; c < nA; c++) B[c][q] = 0; continue; }
      // (lerp's place and weights, found once for every field of the cell)
      let x = i - u[q] * sx, y = j - v[q] * sy, z = k - w[q] * sz;
      x = x < mx ? x : mx; x = x > 0 ? x : 0; if (ny > 1) { y = y < my ? y : my; y = y > 0 ? y : 0; } else y = 0; if (nz > 1) { z = z < mz ? z : mz; z = z > 0 ? z : 0; } else z = 0;
      const xi = x | 0, yi = y | 0, zi = z | 0, fx = x - xi, fy = y - yi, fz = z - zi, p = (zi * ny + yi) * nx + xi;
      for (let n = 0; n < nA; n++) { const F = A[n];
        const a = F[p] + (F[p + 1] - F[p]) * fx, b = F[p + s] + (F[p + s + 1] - F[p + s]) * fx, c = F[p + t] + (F[p + t + 1] - F[p + t]) * fx, d = F[p + t + s] + (F[p + t + s + 1] - F[p + t + s]) * fx;
        const e = a + (b - a) * fy, f = c + (d - c) * fy; B[n][q] = e + (f - e) * fz; } }
    this.u = u2; this.u2 = u; this.v = v2; this.v2 = v; this.w = w2; this.w2 = w;
    for (const c of carried) { const t = this.q[c]; this.q[c] = this.q2[c]; this.q2[c] = t; }
  }
  /* Viscous diffusion of the velocity by the material's kinematic viscosity (implicit: Jacobi on (1 - nu h lap) u' = u),
   * skipped where it would move nothing (air's 1.5e-5 m^2/s over metre cells: the coarseness is viscosity enough). */
  diffuse(h, T) {
    const nu = PX.kinematic(this.material, T), a = nu * h / Math.min(this.dx * this.dx, this.dy * this.dy, this.dz * this.dz);
    if (a < 1e-4) return;
    const { nx, ny, nz } = this, den = 1 / (1 + 2 * a * ((nx > 1) + (ny > 1) + (nz > 1)));
    for (const A of [this.u, this.v, this.w]) { const B = A.slice();
      for (let it = 0; it < 8; it++) for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const q = this.id(i, j, k), xm = i > 0 ? q - 1 : q, xp = i < nx - 1 ? q + 1 : q, ym = j > 0 ? q - nx : q, yp = j < ny - 1 ? q + nx : q, zm = k > 0 ? q - nx * ny : q, zp = k < nz - 1 ? q + nx * ny : q;
        A[q] = (B[q] + a * ((nx > 1 ? A[xm] + A[xp] : 0) + (ny > 1 ? A[ym] + A[yp] : 0) + (nz > 1 ? A[zm] + A[zp] : 0))) * den; } }
  }
  /* Buoyancy (Boussinesq): o.heat (K above the air round it) rises by g T / T0; o.load (a carried density's name, kg/m^3 of
   * it, and its own density o.rho) sinks or rises by the difference from the air's. */
  buoy(h, o = {}) {
    const T0 = o.T0 || 288, heat = o.heat ? this.q[o.heat] : null, load = o.load ? this.q[o.load] : null, rho = o.rho ?? 1.2, air = 1.2;
    for (let q = 0; q < this.n; q++) { let f = 0; if (heat) f += GRAV * heat[q] / T0; if (load) f -= GRAV * load[q] * (rho - air) / (air * Math.max(rho, 1e-3)); this.v[q] += f * h; }
  }
  /* The pressure projection (volume): the divergence, a pressure that cancels it, its gradient taken off. A floor: row 0's
   * air cannot go down (its divergence counts no inflow from below), and solids let nothing through. */
  project() {
    const { nx, ny, nz, dx, dy, dz, u, v, w, p, div } = this, fl = this.floor, ax = 1 / (dx * dx), ay = ny > 1 ? 1 / (dy * dy) : 0, az = nz > 1 ? 1 / (dz * dz) : 0;
    const den = 1 / (2 * (nx > 1 ? ax : 0) + 2 * ay + 2 * az), S = this.solid;
    // (by rows: across, up and away each a fixed step; at the grid's faces the cell itself stands for its missing neighbour)
    const rows = (f) => { for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) f((k * ny + j) * nx, j, j > 0 ? -nx : 0, j < ny - 1 ? nx : 0, k > 0 ? -nx * ny : 0, k < nz - 1 ? nx * ny : 0); };
    const hx = 1 / (2 * dx), hy = ny > 1 ? 1 / (2 * dy) : 0, hz = nz > 1 ? 1 / (2 * dz) : 0, warm = this.warm;
    rows((q0, j, ym, yp, zm, zp) => { const low = fl && j === 0 && ny > 1; for (let i = 0; i < nx; i++) { const q = q0 + i;
      div[q] = (u[i < nx - 1 ? q + 1 : q] - u[i > 0 ? q - 1 : q]) * hx + (low ? v[q + yp] + v[q] : v[q + yp] - v[q + ym]) * hy + (w[q + zp] - w[q + zm]) * hz; p[q] *= warm; } });
    const over = this.over; for (let it = 0; it < this.sweeps; it++) for (let k = 0; k < nz; k++) { const zm = k > 0 ? -nx * ny : 0, zp = k < nz - 1 ? nx * ny : 0;   // (each neighbour a fixed step away along a row)
      for (let j = 0; j < ny; j++) { const ym = j > 0 ? -nx : 0, yp = j < ny - 1 ? nx : 0, q0 = (k * ny + j) * nx, q1 = q0 + nx - 1;
        let left = p[q0], here = left;                    // (the cell behind, as just solved, and this one: carried along the row, not read again)
        for (let q = q0; q <= q1; q++) { const next = q < q1 ? p[q + 1] : here;
          left = S !== null && S[q] ? 0 : here + over * (((left + next) * ax + (p[q + ym] + p[q + yp]) * ay + (p[q + zm] + p[q + zp]) * az - div[q]) * den - here);
          p[q] = left; here = next; } } }
    rows((q0, j, ym, yp, zm, zp) => { const low = fl && j === 0; for (let i = 0; i < nx; i++) { const q = q0 + i;
      u[q] -= (p[i < nx - 1 ? q + 1 : q] - p[i > 0 ? q - 1 : q]) * hx; w[q] -= (p[q + zp] - p[q + zm]) * hz; v[q] -= (p[q + yp] - p[q + ym]) * hy;
      if (low && v[q] < 0) v[q] = 0; if (S !== null && S[q]) u[q] = v[q] = w[q] = 0; } });
  }
  /* A free surface's step (surface): the depth h over the bed b on the plan (x across, z the rows), Saint-Venant -
   * velocity pushed down the slope of the surface (g grad(h + b)) and held by the bed (a laminar film, 3 nu u / h^2, by the
   * material's viscosity at o.T), then the depth moved by the flux, never below zero. o.stress(i, k) -> [tx, tz]: a force a
   * unit mass of the surface takes (the wind's drag on water: rho_air C_d U^2 / (rho h)). Explicit: the caller keeps
   * h sqrt(g depth) / dx under 1 (sub-steps). Advect first (advect(h)) so the velocity is carried. */
  surface(h, o = {}) {
    const { nx, nz, dx, dz, u, w } = this, H = this.h, B = this.b, H2 = this.h2, nu = PX.kinematic(this.material, o.T), S = this.solid, eta = (q) => H[q] + B[q];
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const q = this.id(i, 0, k); if (S && S[q]) { u[q] = w[q] = 0; continue; }
      const xm = i > 0 ? q - 1 : q, xp = i < nx - 1 ? q + 1 : q, zm = k > 0 ? q - nx : q, zp = k < nz - 1 ? q + nx : q, d = Math.max(1e-4, H[q]);
      let fu = -GRAV * (eta(xp) - eta(xm)) / (2 * dx), fw = nz > 1 ? -GRAV * (eta(zp) - eta(zm)) / (2 * dz) : 0;
      if (o.stress) { const t = o.stress(i, k); fu += t[0]; fw += t[1]; }
      const drag = 1 / (1 + h * 3 * nu / (d * d));   // (implicit: lava's film all but stopped, water's hardly slowed)
      u[q] = (u[q] + fu * h) * drag; w[q] = (w[q] + fw * h) * drag;
      if (H[q] <= 1e-4) { u[q] = w[q] = 0; } }
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {   // the flux through each face, upwind depth (wet and dry cells kept apart)
      const q = this.id(i, 0, k), xm = i > 0 ? q - 1 : q, xp = i < nx - 1 ? q + 1 : q, zm = k > 0 ? q - nx : q, zp = k < nz - 1 ? q + nx : q;
      const fx = (a, b) => { const s = 0.5 * (u[a] + u[b]); return s * (s > 0 ? H[a] : H[b]); }, fz = (a, b) => { const s = 0.5 * (w[a] + w[b]); return s * (s > 0 ? H[a] : H[b]); };
      const dh = -((i < nx - 1 ? fx(q, xp) : 0) - (i > 0 ? fx(xm, q) : 0)) / dx - (nz > 1 ? ((k < nz - 1 ? fz(q, zp) : 0) - (k > 0 ? fz(zm, q) : 0)) / dz : 0);
      H2[q] = Math.max(0, H[q] + dh * h); }
    this.h = H2; this.h2 = H;
  }
  /* A field's value at world metres (x along, y up, z away from the grid's own z0), or null outside the grid. */
  at(A, X, Y = 0, Z = 0, z0 = 0) {
    if (this.i0 === null) return null;
    const x = X / this.dx - this.i0 - 0.5, y = Y / this.dy - 0.5, z = (Z - z0) / this.dz - 0.5;
    if (x < -0.5 || x > this.nx - 0.5 || z < -0.5 || z > this.nz - 0.5) return null;
    return this.lerp(A, x, Math.max(0, y), z);
  }
}
PX.Fluid = Fluid;
})(typeof window !== "undefined" ? window : globalThis);
