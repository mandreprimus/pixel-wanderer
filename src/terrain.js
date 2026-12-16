/* Pixel Wanderer: the land beyond the near trees as real terrain (the receding perspective
 * carried into the middle and far distance). A height map and a painted colour map in world coordinates, out to the
 * horizon, drawn column by column with true perspective (the voxel-space method of NovaLogic's Comanche, 1992), with
 * the trees standing on it as sprites at their depth. One landscape from the near trees to the horizon: hills recede
 * and turn as you pass, lit from their real slopes, with no planes and no seams.
 *
 * Geometry. Depth Z: 1 at the near trees' foot (G0 + 2); a point at depth Z moves at PAR.near / Z of the road's speed
 * (so it agrees with the near layer) and stands at row HORIZON + (CAM_H - height) / Z; across, x = W/2 + (X - Cn) / Z
 * with X in the near layer's pixels and Cn the camera's centre there. The camera only ever slides along X, so each
 * depth row is a strip along X: its heights and colours are made once in tiles and kept.
 *
 * PW.Terrain(E): .on(region) whether a region is drawn this way; .draw(LS) draws it (at the far stage). */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, G0, HORIZON, PAR, hash01, fbm2, fbm1, clamp, ramp, mul } = PW;
const A = G0 + 2, CAM_H = A - HORIZON;                    // the near trees' foot row; the eye's height over the land
const NZ = 112, ZMAX = 48, ZS = [], TILE = 256, FOC = 300; // depth rows from 1 to ZMAX; world depth = Z * FOC
for (let i = 0; i < NZ; i++) ZS.push(Math.pow(ZMAX, i / (NZ - 1)));
const TOP = 40;                                            // the highest row a peak may reach

/* A region's land: height (world px) and its colour at (X, D), D the world depth. Greenmere first (the side-by-side). */
const STYLES = {
  greenmere(R, seed) {
    const crops = [R.mid, ramp(R.mid, 1.1), ramp(R.mid, 0.88), ramp(R.grass, 1.06), R.wheat || [196, 170, 96]];
    return {
      height(X, D) {
        const roll = 260 * Math.pow(fbm2(X / 1100, D / 900, seed + 1, 4), 1.5) + 12 * fbm2(X / 220, D / 220, seed + 6, 2);   // rolling hills
        const far = 1900 * clamp((D - 2400) / 5000, 0, 1) * Math.pow(fbm2(X / 3200, D / 2600, seed + 2, 4), 1.6);             // the blue ranges far off
        const valley = Math.pow(clamp((D - 360) / 520, 0, 1), 1.5);   // our own valley floor behind the near trees, the hills rising beyond
        return roll * valley + far;
      },
      color(X, D, h) {
        if (h < 14 && fbm2(X / 600, D / 600, seed + 3, 2) < 0.3) return { c: [150, 186, 214], water: true };   // a lake in the low ground
        const wood = fbm2(X / 900, D / 900, seed + 5, 3) > 0.6;
        let c;
        if (wood) c = ramp(R.fol[1 % R.fol.length], 0.78);                                                  // a wood on the hill
        else if (D < 1100) c = R.grass;                                                                     // our own valley: meadow
        else {                                                                                              // further: fields and hedgerows
          const fx = Math.floor(X / 300), fz = Math.floor(D / 220), id = hash01(fx * 7919 + fz, seed + 4);
          const edge = Math.abs(X / 300 - Math.round(X / 300)) * 300 < Math.max(4, D / 300) || Math.abs(D / 220 - Math.round(D / 220)) * 220 < Math.max(6, D / 120);
          c = edge ? ramp(R.fol[0], 0.68) : crops[Math.floor(id * crops.length)];
        }
        // painted, not flat: big shapes of light and shade in short horizontal strokes (after Oga)
        const p = fbm2(X / 140, D / 45, seed + 8, 3) + (hash01(Math.floor(X / 9) * 31 + Math.floor(D / 7), seed + 9) - 0.5) * 0.12;
        const k = p > 0.6 ? 1.13 : p < 0.4 ? 0.86 : 1;
        return { c: k === 1 ? c : ramp(c, k), wood };
      },
      trees: 1,
    };
  },

};

class Terrain {
  constructor(E) { this.E = E; this.rows = Array.from({ length: NZ }, () => new Map()); this.key = ""; }
  on(region) { return !!PW.terrainOn && !!STYLES[region]; }
  /* A tile of row i: TILE samples, one per screen pixel at that depth (sample s at X = s * Z). */
  tile(i, t, style) {
    const m = this.rows[i]; let T = m.get(t);
    if (T) { T.used = this.E.t; return T; }
    const Z = ZS[i], D = Z * FOC, h = new Float32Array(TILE + 2), col = new Uint32Array(TILE), kind = new Uint8Array(TILE), trees = [];
    for (let j = -1; j <= TILE; j++) h[j + 1] = style.height((t * TILE + j) * Z, D);
    for (let j = 0; j < TILE; j++) {
      const X = (t * TILE + j) * Z, k = style.color(X, D, h[j + 1]), c = k.c;
      col[j] = (c[0] & 255) | ((c[1] & 255) << 8) | ((c[2] & 255) << 16);
      kind[j] = k.water ? 1 : k.wood ? 2 : 0;
      if (k.water) h[j + 1] = Math.min(h[j + 1], 5);
      if (k.wood && Z < 9 && hash01(t * TILE + j, 7000 + i) < 0.025 * style.trees * (3 / Z)) trees.push([X, j, hash01(t * TILE + j, 7100 + i)]);
    }
    T = { h, col, kind, trees, used: this.E.t };
    m.set(t, T);
    if (m.size > 12) for (const [k2, v] of m) if (v.used < this.E.t - 30) m.delete(k2);
    return T;
  }
  draw(LS) {
    const E = this.E, w = E.world, R = PW.seasonReg(w.region, w.scene[1]), key = w.region + w.season + w.seed;
    if (key !== this.key) { this.key = key; this.style = STYLES[w.region](R, w.seed); for (const m of this.rows) m.clear(); this.trees = null; }
    const st = this.style, y0 = TOP, HH = A + 1 - y0, Cn = w.camX * PAR.near + W / 2;
    const P = this.buf || (this.buf = { cv: PW.mkCanvasT(W, HH), d32: null, zb: new Float32Array(W * HH) });
    const ctx = P.cv.getContext("2d", { willReadFrequently: true });
    if (!P.img) { P.img = ctx.createImageData(W, HH); P.d32 = new Uint32Array(P.img.data.buffer); }
    const d32 = P.d32, zb = P.zb, ybuf = this.ybuf || (this.ybuf = new Int16Array(W));
    d32.fill(0); zb.fill(1e9); ybuf.fill(HH);
    // the light: the sun's side lights the slopes facing it; haze steps with depth (the land's grade, lightParams)
    const sl = LS.sunL, side = sl ? sl.x : 0, sk = sl ? sl.k : 0, bay = PW.bayer;
    const hazeAt = (Z) => Z < 1.6 ? 0.05 : Z < 2.6 ? 0.14 : Z < 4.5 ? 0.26 : Z < 8 ? 0.4 : Z < 15 ? 0.56 : Z < 28 ? 0.7 : 0.82;
    let lastH = -1, Pm = null;
    for (let i = 0; i < NZ; i++) {
      const Z = ZS[i], s0 = Math.floor((Cn - W / 2 * Z) / Z), hz = hazeAt(Z);
      if (hz !== lastH) { Pm = PW.lightParams(LS, hz, false); lastH = hz; }
      const m = Pm.m, zz = Pm.z;
      for (let x = 0; x < W; x++) {
        const s = s0 + x, t = Math.floor(s / TILE), j = s - t * TILE, T = this.tile(i, t, st);
        const hh = T.h[j + 1], yy = Math.max(0, Math.ceil(HORIZON + (CAM_H - hh) / Z - y0));
        if (yy >= ybuf[x]) continue;
        // the slope across: lit, mid or shade (three tones, the edges dithered), the water flat and pale
        const slope = (T.h[j + 2] - T.h[j]) / (2 * Z), kd = T.kind[j];
        let k = 1;
        if (kd !== 1 && sk) { const v = slope * side * 2.2 * sk; k = v > 0.18 ? 1.14 : v < -0.18 ? 0.8 : 1; }
        const c = T.col[j], r0 = (c & 255) * k, g0 = ((c >> 8) & 255) * k, b0 = ((c >> 16) & 255) * k;
        for (let y = yy; y < ybuf[x]; y++) {
          const dt = (bay(y, x) - 0.5) * 0.12, kk = 1 + dt * (kd === 1 ? 0 : 1);
          const r = Math.min(255, r0 * kk * m[0] + zz[0]), g = Math.min(255, g0 * kk * m[1] + zz[1]), b = Math.min(255, b0 * kk * m[2] + zz[2]);
          const o = y * W + x; d32[o] = 0xff000000 | (b << 16) | (g << 8) | r; zb[o] = Z;
        }
        ybuf[x] = yy;
      }
    }
    // the trees standing on it, far to near, each hidden where nearer land stands in front
    for (let i = NZ - 1; i >= 0; i--) {
      const Z = ZS[i]; if (Z >= 9) continue;
      const s0 = Math.floor((Cn - W / 2 * Z) / Z), t0 = Math.floor(s0 / TILE), t1 = Math.floor((s0 + W) / TILE);
      for (let t = t0; t <= t1; t++) for (const [X, j, r] of this.tile(i, t, st).trees) {
        const x = Math.round(W / 2 + (X - Cn) / Z); if (x < -10 || x > W + 10) continue;
        const hh = this.tile(i, t, st).h[j + 1], fy = Math.round(HORIZON + (CAM_H - hh) / Z - y0);
        this.blitTree(P, x, fy, Z, r, R, LS);
      }
    }
    // the tiles each row will need next (the camera only goes one way), made ahead in a little time each frame, so a
    // frame never stops to make one
    const tb = performance.now();
    for (let i = 0, n = 0; i < NZ && performance.now() - tb < 2; i++) {
      const Z = ZS[i], tn = Math.floor((Math.floor((Cn + W / 2 * Z) / Z) + 64) / TILE);
      if (!this.rows[i].has(tn)) { this.tile(i, tn, st); n++; }
    }
    ctx.putImageData(P.img, 0, 0);
    E.low(); const g = E.g, sm = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    g.drawImage(P.cv, 0, y0); g.imageSmoothingEnabled = sm;
    this.depthOut = { zb, y0, HH };
  }
  /* A tree at depth Z: from a few sizes made once (sprites keep whole pixels), lit as the land is, depth-tested. */
  blitTree(P, x, fy, Z, r, R, LS) {
    const size = Z < 1.6 ? 3 : Z < 2.4 ? 2 : Z < 4 ? 1 : 0, cache = this.treeCache || (this.treeCache = new Map()), key = size + "|" + Math.floor(r * 12);
    let spr = cache.get(key);
    if (!spr) {
      const hgt = [7, 11, 16, 24][size], L = new PW.Layer(hgt + 6, hgt + 4);
      PW.genTree(L, (hgt + 6) / 2, hgt + 2, Math.floor(r * 12) * 131 + 7, R.fol, 1, this.E.world.season, { size: hgt / 34 });
      spr = L.arrays(); cache.set(key, spr);
    }
    const tk = LS.mult.map((v) => v.toFixed(2)).join() + (LS.sunL ? LS.sunL.x.toFixed(2) + "," + LS.sunL.k.toFixed(2) : "") + Math.round(Z);
    if (spr.tk !== tk) { spr.lit = PW.lightPixels(spr.w, spr.h, spr.rgba, PW.normalsPacked(spr), PW.lightParams(LS, Math.min(0.6, 0.1 + Z * 0.06), true, true), false, spr.rule, null, spr.nrec, spr.rq, spr.rq2);
      spr.tk = tk; }
    const d = spr.lit, W2 = spr.w, x0 = x - (W2 >> 1), yb = fy - spr.h + 2, d32 = P.d32, zb = P.zb, HH = zb.length / W;
    for (let y = 0; y < spr.h; y++) { const yy = yb + y; if (yy < 0 || yy >= HH) continue;
      for (let xx = 0; xx < W2; xx++) { const sx = x0 + xx; if (sx < 0 || sx >= W) continue; const o = (y * W2 + xx) * 4; if (d[o + 3] < 128) continue;
        const q = yy * W + sx; if (zb[q] < Z) continue; d32[q] = 0xff000000 | (d[o + 2] << 16) | (d[o + 1] << 8) | d[o]; zb[q] = Z; } }
  }
}
PW.Terrain = Terrain;
PW.mkCanvasT = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
})(typeof self !== "undefined" ? self : this);
