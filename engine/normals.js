/* Normal maps for sprites, so they take the light from where the sun really is.
 * The method is Hugo Duprez's spritefusion-sprite-normals (MIT), re-written here in JavaScript because the
 * sprites are drawn in the page as the world runs: height = the silhouette's distance from its edge, eased
 * (4 * 1.15 * ln(1 + d/4), blurred, sigma 1.15) plus the painted detail (lightness, centred, blurred at
 * sigma 0.6 and 1.2, weighted 0.7/0.3, times 6); a Sobel gradient gives the slope; normal = (-dx, -dy, 1)
 * scaled 1.5 and normalised (image axes: x right, y down, z toward the viewer).
 *   PX.normals(src) -> Float32Array w*h*3 (cached on src); PX.sunLight(sel, side, clear) -> LS.sunL */
(function (G) {
"use strict";
const PX = G.PX;
function gauss(a, w, h, s) {
  const r = Math.ceil(s * 3), k = [], out = new Float32Array(a.length), tmp = new Float32Array(a.length);
  let sum = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * s * s)); k.push(v); sum += v; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) { const xx = x + i; if (xx >= 0 && xx < w) v += a[y * w + xx] * k[i + r]; } tmp[y * w + x] = v; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) { const yy = y + i; if (yy >= 0 && yy < h) v += tmp[yy * w + x] * k[i + r]; } out[y * w + x] = v; }
  return out;
}
PX.normals = function (src, tile = false) {
  if (src.nrm) return src.nrm;
  const { w, h, rgba } = src, P = 7, W2 = w + 2 * P, H2 = h + 2 * P, N2 = W2 * H2;
  const op = new Float32Array(N2), lum = new Float32Array(N2), D = new Float32Array(N2);
  let lo = 1, hi = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, j = (y + P) * W2 + x + P;
    if (rgba[o + 3] / 255 > 0.03) { op[j] = 1; const l = (0.2126 * rgba[o] + 0.7152 * rgba[o + 1] + 0.0722 * rgba[o + 2]) / 255; lum[j] = l; lo = Math.min(lo, l); hi = Math.max(hi, l); }
  }
  // a terrain chunk is one piece of a continuous land: its left and right edges are not edges, so the padding
  // there repeats the edge columns (otherwise every chunk border would shade as a cliff)
  if (tile) for (let y = P; y < P + h; y++) for (let x = 0; x < P; x++) {
    const L0 = y * W2 + P, R0 = y * W2 + P + w - 1;
    op[y * W2 + x] = op[L0]; lum[y * W2 + x] = lum[L0]; op[y * W2 + P + w + x] = op[R0]; lum[y * W2 + P + w + x] = lum[R0];
  }
  if (tile) for (let y = P + h; y < H2; y++) for (let x = 0; x < W2; x++) { const j0 = (P + h - 1) * W2 + x; op[y * W2 + x] = op[j0]; lum[y * W2 + x] = lum[j0]; }   // nor is its bottom
  for (let j = 0; j < N2; j++) { D[j] = op[j] ? 1e9 : 0; if (op[j]) lum[j] -= (lo + hi) / 2; }
  // distance to the nearest clear pixel (chamfer, two passes)
  for (let y = 1; y < H2 - 1; y++) for (let x = 1; x < W2 - 1; x++) { const j = y * W2 + x;
    if (D[j]) D[j] = Math.min(D[j], D[j - 1] + 1, D[j - W2] + 1, D[j - W2 - 1] + 1.414, D[j - W2 + 1] + 1.414); }
  for (let y = H2 - 2; y > 0; y--) for (let x = W2 - 2; x > 0; x--) { const j = y * W2 + x;
    if (D[j]) D[j] = Math.min(D[j], D[j + 1] + 1, D[j + W2] + 1, D[j + W2 + 1] + 1.414, D[j + W2 - 1] + 1.414); }
  const shape = new Float32Array(N2);
  // land rounds only near its outline and is flat inside (a far-reaching distance drew streaks down the hills
  // under every tree); a sprite domes over its whole body
  for (let j = 0; j < N2; j++) { const inset = Math.min(tile ? 3 : 1e9, Math.max(0, D[j] - 0.5)); shape[j] = 1.15 * 4 * Math.log1p(inset / 4); }
  const sb = gauss(shape, W2, H2, 1.15), lw = lum.map((v, j) => v * op[j]);
  const f1 = gauss(lw, W2, H2, 0.6), o1 = gauss(op, W2, H2, 0.6), f2 = gauss(lw, W2, H2, 1.2), o2 = gauss(op, W2, H2, 1.2);
  const Hh = new Float32Array(N2);
  for (let j = 0; j < N2; j++) Hh[j] = sb[j] + 6 * (0.7 * f1[j] / Math.max(o1[j], 1e-8) + 0.3 * f2[j] / Math.max(o2[j], 1e-8)) * op[j];
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y + P) * W2 + x + P, a = (k) => Hh[j + k];
    const dx = (a(-W2 + 1) + 2 * a(1) + a(W2 + 1) - a(-W2 - 1) - 2 * a(-1) - a(W2 - 1)) * 0.125;
    const dy = (a(W2 - 1) + 2 * a(W2) + a(W2 + 1) - a(-W2 - 1) - 2 * a(-W2) - a(-W2 + 1)) * 0.125;
    const nx = -dx * 1.5, ny = -dy * 1.5, L = Math.sqrt(nx * nx + ny * ny + 1), i = (y * w + x) * 3;
    out[i] = nx / L; out[i + 1] = ny / L; out[i + 2] = 1 / L;
  }
  if (src.nhas) for (let i = 0; i < w * h; i++) if (src.nhas[i]) {   // where the drawing recorded the facing, it, not the guess
    const nx = src.nrec[i * 2], ny = src.nrec[i * 2 + 1]; out[i * 3] = nx; out[i * 3 + 1] = ny; out[i * 3 + 2] = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));
  }
  return (src.nrm = out);
};
/* A glow level (0-255, gen.js glowLevel) in the facing map's alpha: 255 all its own light, 254 a lamp lit after dusk,
 * 128-253 part its own light; and back. */
PX.packGlow = (e) => e >= 254 ? e : 127 + Math.max(1, Math.min(126, Math.round(e / 255 * 126)));
PX.unpackGlow = (a) => a >= 254 ? a : a >= 128 ? Math.round((a - 127) / 126 * 255) : 0;
/* The relief (TODO "One world in depth", step 2): each pixel's facing integrated into how far it stands out toward the eye,
 * in px of its own drawing - a crown a dome, a trunk a round, a wall flat, a hill whose face turns to the sky receding as
 * it rises. The facing's slope (dh/dx = -nx/nz across, dh/dy = -ny/nz down, nz floored at 0.2 so a face to the sky slopes
 * steeply but finitely) solved for h as a Poisson problem by over-relaxation (Frankot and Chellappa's least squares), over
 * the opaque pixels, h = 0 along each part's lower edge (where it stands). ground: a piece of the receding ground, whose
 * depth by row is its own already - only its bumps (each row's median slope taken out). Returns h (Float32, px). */
PX.reliefOf = function (src, n, ground = false, sweeps = 40, start = true) {   // (from the columns' integrals, 40 sweeps reach what 120 from flat did: a third of the time)
  const w = src.w, h0 = src.h, N = w * h0, a = src.rgba, h = new Float32Array(N), gx = new Float32Array(N), gy = new Float32Array(N), lk = new Uint8Array(N), free = new Uint8Array(N);
  const op = (i) => a[i * 4 + 3] >= 128;
  for (let y = 0; y < h0; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!op(i)) continue;
    const nz = Math.max(0.2, n[i * 3 + 2]); gx[i] = -n[i * 3] / nz; gy[i] = -n[i * 3 + 1] / nz;
    if (x + 1 < w && op(i + 1)) lk[i] |= 1; if (y + 1 < h0 && op(i + w)) { lk[i] |= 2; free[i] = 1; } }
  if (ground) for (let y = 0; y < h0; y++) { const v = []; for (let x = 0; x < w; x++) { const i = y * w + x; if (op(i)) v.push(gy[i]); }
    if (!v.length) continue; v.sort((p, q) => p - q); const m = v[v.length >> 1]; for (let x = 0; x < w; x++) { const i = y * w + x; if (op(i)) gy[i] -= m; } }
  if (start) for (let y = h0 - 2; y >= 0; y--) for (let x = 0; x < w; x++) { const i = y * w + x; if (free[i]) h[i] = h[i + w] - (gy[i] + gy[i + w]) * 0.5; }   // (from each column's own integral)
  for (let it = 0; it < sweeps; it++) for (let y = h0 - 1; y >= 0; y--) for (let x = 0; x < w; x++) { const i = y * w + x; if (!free[i]) continue;   // (upward from the anchors)
    let s = 0, c = 0;
    if (lk[i] & 1) { s += h[i + 1] - (gx[i] + gx[i + 1]) * 0.5; c++; }
    if (x > 0 && (lk[i - 1] & 1)) { s += h[i - 1] + (gx[i] + gx[i - 1]) * 0.5; c++; }
    s += h[i + w] - (gy[i] + gy[i + w]) * 0.5; c++;
    if (y > 0 && (lk[i - w] & 2)) { s += h[i - w] + (gy[i] + gy[i - w]) * 0.5; c++; }
    h[i] += 1.9 * (s / c - h[i]); }
  return h;
};
/* Pieces are solved one at a time, and a solve's answer depends on its piece's edges: a far range crossing a seam stood
 * 20-60 px higher on one side than the other (Frostspire's and Saltglass's far ridges, 28 Nov; solved as one, 1-4 px).
 * So a piece that comes in beside one already there takes its neighbour's edge: each row's step at the seam, taken out
 * over the RAMP columns nearest it (along the row's own run: a gap ends it - that is another thing), the step's share
 * falling linearly to none - the harmonic correction a joint solve would make, in its cheapest form. side: -1 the new
 * piece lies right of the old (its left edge meets old's right), 1 left of it. Both packed (normalsPacked). */
PX.reliefSeam = function (nu, old, side, RAMP = 64) {
  const w = nu.w, h = Math.min(nu.h, old.h), A = nu.nrmPacked, B = old.nrmPacked, a = nu.rgba, b = old.rgba; if (!A || !B || old.w < 1) return 0;
  const x0 = side < 0 ? 0 : w - 1, xo = side < 0 ? old.w - 1 : 0, dir = side < 0 ? 1 : -1; let n = 0;
  for (let y = 0; y < h; y++) { const i = y * w + x0, j = y * old.w + xo; if (a[i * 4 + 3] < 128 || b[j * 4 + 3] < 128) continue;
    const d = B[j * 4 + 2] - A[i * 4 + 2]; if (!d) continue; n++;
    for (let k = 0, x = x0; k < RAMP && x >= 0 && x < w; k++, x += dir) { const q = y * w + x; if (a[q * 4 + 3] < 128) break;
      A[q * 4 + 2] = Math.max(0, Math.min(255, Math.round(A[q * 4 + 2] + d * (1 - k / RAMP)))); } }
  return n;
};
/* A facing's z, from its x and y (every surface faces the eye: the models have a front only). The packed facings carry the
 * relief in the byte that held z (relief byte: 128 + 2 h, h in px of the drawing, -64..63.5); every reader takes z from this. */
PX.nzOf = (nx, ny) => Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
PX.RELIEF0 = 128;
/* Packed for the graphics chip: RGBA bytes, normal x, y as (n * 0.5 + 0.5) * 255, the relief (z's byte: PX.nzOf gives z),
 * alpha = its own light (128-255) or gloss. relief: integrate the facings into depth (PX.reliefOf; ground: a ground piece). */
PX.normalsPacked = function (src, tile = false, relief = false, ground = false) {
  if (src.nrmPacked) return src.nrmPacked;
  const n = PX.normals(src, tile), N = src.w * src.h, out = new Uint8Array(N * 4), rel = relief && src.rgba ? PX.reliefOf(src, n, ground) : null;
  const MB = [], mb = (id) => MB[id] ?? (MB[id] = PX.materialByte ? PX.materialByte(id) : 0);
  for (let i = 0; i < N; i++) { out[i * 4] = (n[i * 3] * 0.5 + 0.5) * 255; out[i * 4 + 1] = (n[i * 3 + 1] * 0.5 + 0.5) * 255;
    out[i * 4 + 2] = rel ? Math.max(0, Math.min(255, Math.round(128 + 2 * rel[i]))) : 128;
    out[i * 4 + 3] = src.emit && src.emit[i] ? PX.packGlow(src.emit[i]) : src.mat && src.mat[i] ? src.mat[i] : src.mid && src.mid[i] ? mb(src.mid[i]) : 0; }   // alpha: its own light - a material's byte passed whole: its glow is 128-253 (clipped to 127 it was lost, and a glowing fungus went dark, 11 Dec) (128-255), else the gloss 0-127 - as drawn, else its material's (materials.js: a slate's shine, lava's heat, a lamp's glass)
  src.nrm = null;                                     // the floats are not kept: the packed bytes are what is used
  // packed flat here (a sprite on the page: solving it here took 220 ms a piece, four times the builder's) - its relief
  // asked of the builders and laid in when it comes back (PX.reliefLater, engine; src.nrmV counts the versions)
  if (!rel && !ground && src.rgba && PX.reliefLater && !(PX.off && PX.off.has("relief"))) PX.reliefLater(src, out);   // (PX.off "relief": sprites stay flat)
  return (src.nrmPacked = out);
};
/* The sun as a light for the normals: from its side of the sky (side -1 left, 1 right), as high as it stands,
 * stronger in clear weather and gone below the horizon. Quantised so lit sprites are re-made rarely. */
PX.sunLight = function (sel, side, clear) {
  const k = Math.max(0, Math.min(1, (sel + 2) / 10)) * clear;
  if (k < 0.1) return null;
  const e = Math.max(5, Math.min(70, sel)) * Math.PI / 180, q = (v) => Math.round(v * 4) / 4;
  const lx = side * Math.cos(e), ly = -Math.sin(e), lz = 0.7, n = Math.hypot(lx, ly, lz);
  return { x: q(lx / n), y: q(ly / n), z: lz / n, k: Math.round(k * 4) / 4, el: Math.round(Math.max(0.5, Math.min(45, sel)) * 2) / 2, side };   // (el: its true height, for how much of it each facing takes: lighting.js lightParams g)
};
/* Facings that carry the drawing's own shading (the maker, 12 Dec: "fix all the bad facings"): whatever drew a thing - a
 * drawer's shapes, shadeForms' lit rims and shaded sides, a painter's clumps - its recorded facings are its structure, and
 * each pixel is then turned toward the reference light (upper right) as far as it is drawn lighter than around it within
 * its own material, away as far as darker (shape from shading, as normal-map tools read a sprite). Drawn neutral, a thing
 * shows at the reference light just as drawn (rule 9), so nothing changes at noon: every turn the drawing shows now moves
 * when the light does, and the relief integrated from the facings has it. Once per pixel (src.sff marks those done).
 * src: a Layer (rgb 0..1, a) or a cut picture (rgba bytes); box: [x0, y0, x1, y1] to do only that part. Land is left be
 * (its form is its ridge's), what gives its own light, and what a shading rule of its own lights from its facing. */
PX.shadeFacings = function (src, box) {
  const W = src.W || src.w, H = src.H || src.h, nr = src.nrec, has = src.nhas; if (!nr || !has) return;
  const x0 = Math.max(0, box ? box[0] : 0), y0 = Math.max(0, box ? box[1] : 0), x1 = Math.min(W - 1, box ? box[2] : W - 1), y1 = Math.min(H - 1, box ? box[3] : H - 1);
  if (x1 < x0 || y1 < y0) return;
  const done = src.sff || (src.sff = new Uint8Array(W * H)), mid = src.mid, em = src.emit, land = src.land, R = 2;
  const ru = src.rule, ok = (i) => (src.rgba ? src.rgba[i * 4 + 3] >= 128 : src.a[i] > 0.5) && has[i] && !(em && em[i] >= 255) && !(land && land[i]) && !(ru && ru[i] && ru[i] !== 9);   // (a pixel with a shading rule of its own is shaded from its facing by that rule: its colour is not its shading)
  const near = (i) => (src.rgba ? src.rgba[i * 4 + 3] >= 128 : src.a[i] > 0.5) && !(em && em[i] >= 255) && !(land && land[i]);   // (what it is seen against: its own material's pixels, whatever lights them - a crystal's lit edge against its facets)
  const lum = (i) => src.rgba ? (0.3 * src.rgba[i * 4] + 0.59 * src.rgba[i * 4 + 1] + 0.11 * src.rgba[i * 4 + 2]) / 255 : 0.3 * src.rgb[i * 3] + 0.59 * src.rgb[i * 3 + 1] + 0.11 * src.rgb[i * 3 + 2];
  const ws = x1 - x0 + 1, hs = y1 - y0 + 1, d = new Float32Array(ws * hs), on = new Uint8Array(ws * hs);
  let n = 0, s2 = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * W + x; if (!ok(i) || done[i]) continue;
    const m = mid ? mid[i] : 0; let acc = 0, k = 0;
    for (let b = Math.max(y0, y - R); b <= Math.min(y1, y + R); b++) for (let a = Math.max(x0, x - R); a <= Math.min(x1, x + R); a++) { const j = b * W + a; if (near(j) && (!mid || mid[j] === m)) { acc += lum(j); k++; } }
    if (k < 5) continue;                                                // (a thread, a lone pixel: no shading of its own to read)
    const q = (y - y0) * ws + (x - x0); d[q] = lum(i) - acc / k; on[q] = 1; n++; s2 += d[q] * d[q]; }
  if (!n) return;
  const sd = Math.max(0.02, Math.sqrt(s2 / n)), LX = 0.64 * 0.8, LY = -0.77 * 0.8, MAX = 0.95 * 0.8;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const q = (y - y0) * ws + (x - x0), i = y * W + x; if (!on[q]) continue;
    const t = Math.max(-2, Math.min(2, d[q] / sd)) * 0.45; let fx = nr[i * 2] + t * LX, fy = nr[i * 2 + 1] + t * LY; const mg = Math.hypot(fx, fy);
    if (mg > MAX) { fx *= MAX / mg; fy *= MAX / mg; } nr[i * 2] = fx; nr[i * 2 + 1] = fy; done[i] = 1; }
};
/* How much of a drawing's form its facings carry (the maker, 12 Dec: "prevent anything from being created without full depth
 * and facing detail" - a painted tree with one smooth dome of facings for its whole crown could not relight a clump; the
 * relief, the depth, is integrated from the facings, so it is only as detailed as they are). The drawing's form detail is
 * the changes of its tone at the scale of its forms (a little blurred against more); the facings' is the
 * same of the light they take under the reference light. Returns { r, n }: their correlation over the drawn pixels (1: the
 * facings explain every turn the drawing shows; ~0: smooth, flat or unrelated facings) and how many pixels were weighed.
 * src: a Layer (rgb 0..1, a, nrec, mid) or a cut picture (rgba bytes, nrec, mid) - only pixels drawn, not their own light. */
PX.formDetail = function (src) {
  const W = src.W || src.w, H = src.H || src.h, N = W * H, nr = src.nrec, has = src.nhas, mid = src.mid, em = src.emit;
  if (!nr) return { r: 0, n: 0 };
  const V = new Float32Array(N), S = new Float32Array(N), on = new Uint8Array(N), rl = new Uint8Array(N), L = [0.5, -0.6, 0.62], LL = Math.hypot(0.5, -0.6, 0.62);
  for (let i = 0; i < N; i++) {
    const a = src.rgba ? src.rgba[i * 4 + 3] / 255 : src.a[i]; if (a < 0.5 || (has && !has[i]) || (em && em[i] >= 255)) continue;
    const own = src.rule && src.rule[i] && src.rule[i] !== 9;   // (a rule of its own: its look at the reference light is its facing's light - the plain pixels beside it must agree)
    const r = src.rgba ? src.rgba[i * 4] / 255 : src.rgb[i * 3], g = src.rgba ? src.rgba[i * 4 + 1] / 255 : src.rgb[i * 3 + 1], b = src.rgba ? src.rgba[i * 4 + 2] / 255 : src.rgb[i * 3 + 2];
    const nx = nr[i * 2] / 0.8, ny = nr[i * 2 + 1] / 0.8, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    on[i] = 1; S[i] = Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / LL); V[i] = own ? null : 0.3 * r + 0.59 * g + 0.11 * b; if (own) rl[i] = 1; }
  // at the scale of form, not of texture (a leaf's speckle is its surface, a clump's light and shade its shape): each
  // pixel's tone blurred a little against blurred more, over the drawn pixels only (normalised: the sky not mixed in)
  const blur = (F, r) => { const t = new Float32Array(N), w = new Float32Array(N), o = new Float32Array(N), ow = new Float32Array(N);
    for (let y = 0; y < H; y++) { let acc = 0, aw = 0; const row = y * W;
      for (let x = -r; x < W + r; x++) { const ia = x + r, ib = x - r - 1; if (ia < W && ia >= 0 && on[row + ia]) { acc += F[row + ia]; aw++; } if (ib >= 0 && ib < W && on[row + ib]) { acc -= F[row + ib]; aw--; } if (x >= 0 && x < W) { t[row + x] = acc; w[row + x] = aw; } } }
    for (let x = 0; x < W; x++) { let acc = 0, aw = 0;
      for (let y = -r; y < H + r; y++) { const ia = y + r, ib = y - r - 1; if (ia < H && ia >= 0) { acc += t[ia * W + x]; aw += w[ia * W + x]; } if (ib >= 0 && ib < H) { acc -= t[ib * W + x]; aw -= w[ib * W + x]; } if (y >= 0 && y < H) { o[y * W + x] = acc; ow[y * W + x] = aw; } } }
    for (let i = 0; i < N; i++) o[i] = ow[i] ? o[i] / ow[i] : 0; return o; };
  // (each tone against its own material's: a dark coat beside a pale face is what they are made of, not a turn of form -
  // shading multiplies a material's own colour)
  if (mid) { const sum = new Float64Array(256), cnt = new Float64Array(256); for (let i = 0; i < N; i++) if (on[i] && !rl[i]) { sum[mid[i]] += V[i]; cnt[mid[i]]++; }
    for (let i = 0; i < N; i++) if (on[i] && !rl[i]) V[i] = V[i] / Math.max(0.02, sum[mid[i]] / cnt[mid[i]]) * 0.5; }
  { let ms = 0, k = 0; for (let i = 0; i < N; i++) if (on[i]) { ms += S[i]; k++; } ms = Math.max(0.05, ms / Math.max(1, k)); for (let i = 0; i < N; i++) if (rl[i]) V[i] = S[i] / ms * 0.5; }
  let cnt = 0; for (let i = 0; i < N; i++) cnt += on[i];
  const r2 = Math.max(2, Math.min(4, Math.round(Math.sqrt(cnt) / 12))), r1 = r2 > 2 ? 1 : 0;   // (the scale of form by the thing's size: a dog 16 px long has its forms two pixels across)
  const V1 = r1 ? blur(V, r1) : V, V3 = blur(V, r2), S1 = r1 ? blur(S, r1) : S, S3 = blur(S, r2);
  let n = 0, sv = 0, ss = 0, svv = 0, sss = 0, svs = 0;
  for (let i = 0; i < N; i++) { if (!on[i]) continue;
    const dv = V1[i] - V3[i], ds = S1[i] - S3[i]; n++; sv += dv; ss += ds; svv += dv * dv; sss += ds * ds; svs += dv * ds; }
  if (n < 20) return { r: 0, n };
  const cv0 = svv / n - (sv / n) ** 2; if (cv0 < 1e-4) return { r: 1, n, flat: true };   // (drawn in flat tones: no turn of form for the facings to explain)
  const cv = svv / n - (sv / n) ** 2, cs = sss / n - (ss / n) ** 2, c = svs / n - (sv / n) * (ss / n);
  return { r: cv > 1e-9 && cs > 1e-9 ? c / Math.sqrt(cv * cs) : 0, n };
};
})(typeof self !== "undefined" ? self : this);
