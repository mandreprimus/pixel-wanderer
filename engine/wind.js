/* The engine: the air as a fluid - a coarse 3D grid of the wind, solved, that everything the wind moves reads.
 *
 * A box of air in the world's metres round the camera: x along the road (+x toward screen right), y up from the land
 * under it (terrain-following), z away from the eye (the distance). Cells DX metres across and deep, DY tall; the grid is
 * fixed in the world and scrolls a cell at a time as the camera walks, the new cells filled from the far field. Solved
 * as Stam's "Stable Fluids" (SIGGRAPH 1999): semi-Lagrangian advection of the velocity by itself, then a pressure
 * projection (Jacobi) so the air neither piles up nor thins - it goes round, over and between. Driven by:
 *   - the day's wind (the ten-metre speed U and its slow-turning direction) coming in at the upwind face, with the log
 *     profile of a wind over rough land (slow at the ground, faster with height) and gusts carried in on it;
 *   - eddies: whirls of the size of the cells shed into it as a wind over rough ground does (turbulence a fifth to a
 *     third of the mean near the ground), turned and carried by the flow itself;
 *   - the ground's drag on its lowest cells, and a slow pull of the whole toward the day's mean.
 * Outside the box (higher, further, beyond its ends) the same mean and gust pattern, unsolved, blending at its faces.
 * The grid has no viscosity of its own beyond what its coarseness makes (air's is tiny), and no colour: it is seen only
 * through what it moves. Pure: no drawing, no DOM. ~25k cells stepped ten times a second.
 *
 *   const wind = new PX.Wind3D({ nx, ny, nz, dx, dy, z0 })
 *   wind.step(dt, { U, dirZ, camM, t })   U: ten-metre wind m/s (toward -x positive, as the project's), dirZ: the share of
 *                                          it blowing away from the eye (-1..1), camM: the camera's place along the road (m)
 *   wind.at(X, H, Z, out?) -> [u, v, w]   m/s at world x X, H metres above the land, distance Z (u +: toward screen right)
 *   wind.mean(H) -> the day's mean speed at that height (m/s, >= 0) */
(function (G) {
"use strict";
const PX = G.PX;
const Z0M = 0.1;
let EDDIES = 8, EDDY_K = 1.5;                             // (whirls shed a tick and their strength: set from the measured turbulence, see the test in history)                                        // the land's roughness length (m): grass, scattered trees
const prof = (h) => Math.max(0.15, Math.min(1.6, Math.log(Math.max(0.15, h) / Z0M) / Math.log(10 / Z0M)));   // the log profile, 1 at ten metres
class Wind3D {
  constructor(o = {}) {
    // the air: the one fluid core (fluid.js), a volume of air over a floor - this file adds only its far field and its sources
    const f = this.f = new PX.Fluid({ nx: o.nx || 64, ny: o.ny || 10, nz: o.nz || 40, dx: o.dx || 4, dy: o.dy || 3, dz: o.dx || 4, kind: "volume", material: "air", floor: true });
    this.nx = f.nx; this.ny = f.ny; this.nz = f.nz; this.dx = f.dx; this.dy = f.dy; this.z0 = o.z0 ?? 14;
    this.acc = 0; this.T = 0; this.U = 0; this.dirZ = 0; this.seed = o.seed || 1; this.k = 0; this.H = 1 / 10; this.drift = 0; this.dZ = 0;
  }
  get i0() { return this.f.i0; }
  get u() { return this.f.u; } get v() { return this.f.v; } get w() { return this.f.w; }
  id(i, j, k) { return this.f.id(i, j, k); }
  lerp(A, x, y, z) { return this.f.lerp(A, x, y, z); }
  mean(h) { return Math.abs(this.U) * prof(h); }
  /* The far field: the mean wind at (X, H, Z) with the gust pattern carried on it (the same pattern the inflow brings in). */
  far(X, H, Z, out) {
    const s = -this.U * prof(H), c = Math.sqrt(Math.max(0, 1 - this.dirZ * this.dirZ)), a = (X + this.drift) * 0.012, b = Z * 0.02 + this.dZ * 0.02;
    const g = 1 + 0.4 * (0.55 * Math.sin(a + this.T * 0.05 + Math.sin(b) * 1.3) + 0.3 * Math.sin(a * 2.3 + 1.7 + b * 1.7) + 0.15 * Math.sin(a * 5.1 + b * 3.1 - this.T * 0.04));
    out[0] = s * c * g; out[1] = 0; out[2] = Math.abs(s) * this.dirZ * g; return out;
  }
  /* Scroll the box with the camera: whole cells, the cells come into it from the far field. */
  scroll(camM) { this.f.scroll(camM, (a, b) => this.fill(a, b)); }
  fill(a, b) { const o = [0, 0, 0], { u, v, w } = this;
    for (let k = 0; k < this.nz; k++) for (let j = 0; j < this.ny; j++) for (let i = a; i < b; i++) {
      const q = this.id(i, j, k); this.far((this.i0 + i + 0.5) * this.dx, (j + 0.5) * this.dy, this.z0 + (k + 0.5) * this.dx, o); u[q] = o[0]; v[q] = o[1]; w[q] = o[2]; } }
  step(dt, o) {
    this.U = o.U; this.dirZ = Math.max(-0.6, Math.min(0.6, o.dirZ || 0)); this.T = o.t ?? this.T + dt;
    this.drift = (this.drift || 0) - this.U * dt * 0.9; this.dZ = (this.dZ || 0) + Math.abs(this.U) * this.dirZ * dt * 0.9;   // (the gust pattern carried at about the mean)
    this.scroll(o.camM || 0);
    this.acc = Math.min(this.acc + dt, 0.5);
    while (this.acc >= this.H) { this.acc -= this.H; this.tick(this.H); }
  }
  tick(h) {
    const { nx, ny, nz, dx, dy, u, v, w } = this, o = [0, 0, 0], U = Math.abs(this.U);
    // the inflow: the upwind face (and the two ends of depth) held to the far field, gusts and all
    const up = this.U >= 0 ? nx - 1 : 0;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (const i of [up, up === 0 ? 1 : nx - 2]) {
      const q = this.id(i, j, k); this.far((this.i0 + i + 0.5) * dx, (j + 0.5) * dy, this.z0 + (k + 0.5) * dx, o); u[q] = o[0]; v[q] = o[1]; w[q] = o[2]; }
    // eddies shed off the rough land: a few whirls a tick, each a smooth swirl two cells round about a random axis,
    // stronger near the ground (turbulence intensity ~0.25 there, less aloft), so gusts and lulls arise in the flow itself
    const rnd = () => (this.k = (Math.imul(this.k ^ 0x9e3779b9, 0x85ebca6b) + 0x632be5ab) >>> 0) / 4294967296;
    const ne = U < 0.3 ? 0 : EDDIES;
    for (let e = 0; e < ne; e++) {
      const ci = rnd() * nx, cj = Math.pow(rnd(), 1.6) * ny, ck = rnd() * nz, R = 1.6 + rnd() * 1.4;
      const ax = rnd() - 0.5, ay = (rnd() - 0.5) * 1.0, az = rnd() - 0.5, al = Math.hypot(ax, ay, az) || 1;
      const str = U * EDDY_K * prof((cj + 0.5) * dy) * (0.5 + rnd()) * h * 4 / al;
      for (let k = Math.max(0, Math.floor(ck - R * 2)); k <= Math.min(nz - 1, Math.ceil(ck + R * 2)); k++)
        for (let j = Math.max(0, Math.floor(cj - R)); j <= Math.min(ny - 1, Math.ceil(cj + R)); j++)
          for (let i = Math.max(0, Math.floor(ci - R * 2)); i <= Math.min(nx - 1, Math.ceil(ci + R * 2)); i++) {
            const rx = (i + 0.5 - ci) * dx, ry = (j + 0.5 - cj) * dy, rz = (k + 0.5 - ck) * dx, f = Math.exp(-(rx * rx + ry * ry + rz * rz) / (R * R * dx * dx)) / (R * dx);
            const q = this.id(i, j, k);   // the swirl: axis x r
            u[q] += str * f * (ay * rz - az * ry); v[q] += str * f * (az * rx - ax * rz) * 2.5; w[q] += str * f * (ax * ry - ay * rx);
          }
    }
    // the slow pull toward the day's mean (a few seconds); nothing through the ground
    const c = Math.sqrt(Math.max(0, 1 - this.dirZ * this.dirZ)), pull = h / 8;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { const s = -this.U * prof((j + 0.5) * dy), mu = s * c, mw = Math.abs(s) * this.dirZ;
      for (let i = 0; i < nx; i++) { const q = this.id(i, j, k); u[q] += (mu - u[q]) * pull; w[q] += (mw - w[q]) * pull; v[q] -= v[q] * pull;
        if (j === 0) v[q] = Math.max(0, v[q]) * 0.5; } }   // (the ground's friction is in the profile the pull holds it to)
    this.f.advect(h); this.f.project();
  }
  /* The wind at a point: the grid's, blended into the far field over the box's last two cells (and above its top). */
  at(X, H, Z, out = [0, 0, 0]) {
    this.far(X, H, Z, out); if (this.i0 === null) return out;
    const x = X / this.dx - this.i0 - 0.5, y = H / this.dy - 0.5, z = (Z - this.z0) / this.dx - 0.5, { nx, ny, nz } = this;
    const edge = Math.min(x + 0.5, nx - 0.5 - x, z + 0.5, nz - 0.5 - z, ny - 0.5 - y); if (edge <= 0) return out;
    const k = Math.min(1, edge / 2), yy = Math.max(0, y);
    const a = this.lerp(this.u, x, yy, z), b = this.lerp(this.v, x, yy, z), c = this.lerp(this.w, x, yy, z), sh = H < this.dy * 0.5 ? prof(H) / prof(this.dy * 0.5) : 1;   // (below the first cell's middle: the log profile down to the ground)
    out[0] += (a * sh - out[0]) * k; out[1] += (b * sh - out[1]) * k; out[2] += (c * sh - out[2]) * k; return out;
  }
}
PX.Wind3D = Wind3D;
PX.windProfile = prof;
PX.windEddies = (n, k) => { EDDIES = n; EDDY_K = k; };   // (for tuning only)
})(typeof window !== "undefined" ? window : globalThis);
