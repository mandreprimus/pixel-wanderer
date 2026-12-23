/* One shadow (one shadow, lighting, shading system that's universal for everything).
 * A shadow is light that does not arrive. Everything that blocks the sun - the near trees, huts and walls (standing on
 * the road's far edge), whatever stands on the verge (trees stepped out, stones, a stop's things), every figure, creature
 * and prop drawn standing, and the low clouds - is one kind of thing here, a caster: a picture standing upright at its
 * foot's row of the receding ground. And there is one projection: the sun's ray from a receiver (a point of ground, or a
 * point of a traveler's body at a height above its feet) back to the plane the caster stands in. Through the ground's
 * perspective that plane meets the ray at a fixed place whatever the camera does (the camera cancels: so a shadow
 * belongs to the ground it falls on and scrolls with it, never glitters or pops in).
 *
 * Geometry (rows on the receding ground): row y has parallax par(y), straight from the near trees' (G0 + 2) to
 * the ground's at the travelers' feet. A caster standing at row F (parallax PF) shades ground row y at the point of it
 * h rows up (in its own pixels) with  h = PF (1 - PF / par(y)) / (ay * slope)  and offset ax * h sideways, as the sun's
 * slope (ay, ax: life.shadowDir) asks; a receiver ht of its own pixels above row y meets it ht * PF / par(y) higher
 * (a nearer thing is drawn bigger, so its height counts for less at the caster's depth).
 *
 * Asked two ways, the same arithmetic:
 *   - scatter (the bake): every caster's pixels laid along their rays onto a piece of ground - the still ones once per
 *     piece and sun (engine.groundShadow), the moving ones every frame onto the screen (castMoving) - each shadow pixel
 *     remembering how high above the ground its caster's pixel was, so the edge can soften with that height: sharp where
 *     a thing touches the ground, softer further off (the distance field below, after Quilez's soft shadows, k = SOFT_K)
 *   - gather (the question): reach(x, y, ht) - how much of the sun reaches the screen point (x, y) lifted ht pixels -
 *     for everything that receives light standing up (a traveler's head and feet apart: engine.shadeSprite)
 * Leaves let some light through (LEAF); a low cloud about a third (CLOUD: what it keeps off). */
(function (G) {
"use strict";
const PX = G.PX;
const { W, H, G0, PAR } = PX;
/* A shadow's run a metre of height, in steps (n of them to a run of one, for the short ones) that widen as it lengthens: what is laid by it is laid again when the light has
 * moved enough to show, and a long shadow's end is as soft as it is far. shadowOf: a step's run again. */
PX.shadowStep = (v, n) => Math.round(Math.asinh(v) * n); PX.shadowOf = (k, n) => Math.sinh(k / n);
/* The one measure every shade comes in (one edge): the ground's baked field, a moving thing's shadow, a body's, a standing
 * thing's and a flat fill's - how much of the direct light is kept off, fading smoothly at a shadow's soft edge (in 32nds:
 * finer than the eye parts on a shade, coarse enough that a shaded sprite's light is not made again for every small
 * change). (Never dithered: in motion an ordered dither speckles and beats into moire.) */
PX.shadeLevel = (v) => Math.round(Math.max(0, Math.min(1, v)) * 32) / 32;
/* Where a picture's opaque and clear pixels alternate within a few pixels both along the row or the column (two changes or
 * more in five pixels), its coverage averaged over the 3x3 round it; elsewhere -1 (its own pixel decides). Made once a
 * picture. */
function fineOf(img) {
  if (img._fine) return img._fine;
  const { w, h, rgba } = img, on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && rgba[(y * w + x) * 4 + 3] > 60 ? 1 : 0, f = new Float32Array(w * h).fill(-1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let tx = 0, ty = 0; for (let d = -2; d < 2; d++) { if (on(x + d, y) !== on(x + d + 1, y)) tx++; if (on(x, y + d) !== on(x, y + d + 1)) ty++; }
    if (tx < 2 && ty < 2) continue;
    let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += on(x + dx, y + dy); f[y * w + x] = s / 9;
  }
  return (img._fine = f);
}
const ROOF = PX.ROOF;
const CW = 256, LEAF = 0.725, CLOUD = 0.7, SOFT_K = 6, NEAR_HW = 40;   // NEAR_HW: how deep a near-layer thing may be, px (half a run: nearOp)
   // CLOUD: what of the direct light a low cloud keeps off (a cumulus lets about a third through)
PX.CLOUD_KEEP = CLOUD;
/* The exact Euclidean distance transform (Felzenszwalb & Huttenlocher, "Distance Transforms of Sampled Functions", 2012):
 * the squared distance from each cell to the nearest seed, and which seed - the lower envelope of parabolas, a row pass
 * then a column pass. f: Float32 (0 at a seed, 1e20 elsewhere); idx: Int32 (the seed's cell, -1 none). In place. */
function edt1(f, idx, n, d, v, z, vi, fi) {
  let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const dq = q - v[k]; d[q] = dq * dq + f[v[k]]; vi[q] = fi[v[k]]; }
}
function edt(f, idx, w, h) {
  const n = Math.max(w, h), d = new Float32Array(n), v = new Int32Array(n), z = new Float32Array(n + 1), fi = new Int32Array(n), vi = new Int32Array(n), col = new Float32Array(n);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) { col[y] = f[y * w + x]; fi[y] = idx[y * w + x]; }
    edt1(col, null, h, d, v, z, vi, fi);
    for (let y = 0; y < h; y++) { f[y * w + x] = d[y]; idx[y * w + x] = vi[y]; }
  }
  const row = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) { row[x] = f[y * w + x]; fi[x] = idx[y * w + x]; }
    edt1(row, null, w, d, v, z, vi, fi);
    for (let x = 0; x < w; x++) { f[y * w + x] = d[x]; idx[y * w + x] = vi[x]; }
  }
}
class Shadow {
  constructor(E) { this.E = E; this.moving = []; this.frame = null; this.pending = []; this.pendingUp = []; }
  /* Screen pixel (x, y) of the ground kept from the sun this much (0..255) this frame: the most any shadow there keeps
   * stands (two shadows together, or one in a tree's baked shadow, never darken twice). Lit in at the frame's end
   * (engine.applyShadows), on whatever then lies on the ground there. */
  /* The sky shut out at screen pixel (x, y) of the ground this frame (0..255: a moving thing's contact), the most wins. */
  lay(x, y, v) {
    const F = this.frame || (this.frame = { A: new Uint8Array(W * H) }), i = y * W + x;
    if (v <= F.A[i]) return; F.A[i] = v; this.pending.push(x, y, v);
  }
  get a() { return G0 + 2; }
  slope() { const B = this.E.feetY; return (PAR.ground - PAR.near) / (B - this.a); }
  /* The one projection: for a caster at foot row F (parallax PF) and a receiver on ground row y lifted ht of its own
   * pixels, how many of the caster's pixels above its foot the sun's ray meets it (h), or -1 if it cannot. */
  height(F, PF, y, ht, sd) {
    // (the camera's own: a caster's pixel h above its foot at distance d = D0 / PF stands h d / F metres up; the sun's ray
    // from it reaches the ground ay times that nearer, at d' = d (1 - h ay / F) - the ground row whose pace is PF d / d')
    if (!sd.ay) return F === y && ht > 0 ? ht : -1;
    const par = this.E.groundPar(y + 0.5), h = (PX.CAM.F / sd.ay) * (1 - PF / par) + ht * PF / par;
    return h > 0 ? h : -1;
  }
  /* Whether caster c (its foot row) can shade a receiver on row y at all: the shadows fall toward the eye (ay > 0: c stands
   * further back, its foot above y) or away (behind it, its foot below y). m: rows of slack. */
  side(c, y, sd, m) { return sd.ay >= 0 ? c.F < y + m : c.F > y - m; }
  /* The ground's world column (the ground layer's own coordinates, camera-free) under screen x on row y, and back. */
  gw(x, y) { const E = this.E; return E.world.camX * PAR.ground + W / 2 + (x + 0.5 - W / 2) / E.groundScale(y); }
  /* Casters still in the land around ground piece k: the near layer (one long picture, standing on row a) and everything
   * standing on the ground (each at its foot's row, its picture's column found from its root). lacks: the pieces
   * that could cast and are not built (the bake is made again when one of them is). */
  stills(scene, k) {
    const E = this.E, Pn = PAR.near, Pg = PAR.ground, out = { near: new Map(), list: [], lacks: [] };
    const nearAt = (kn) => { let n = out.near.get(kn); if (n === undefined) { n = E.chunks.get(E.key(scene, "near", kn)) || null; if (!n) out.lacks.push(E.key(scene, "near", kn));
        else if (n.empty || !n.rgba) n = null; out.near.set(kn, n); } return n; };
    out.nearAt = nearAt;
    for (let kc = k - 3; kc <= k + 3; kc++) { const g2 = E.chunks.get(E.key(scene, "ground", kc)); if (!g2) { if (Math.abs(kc - k) <= 1) out.lacks.push(E.key(scene, "ground", kc)); continue; }
      if (g2.standers) for (const st of E.standing(scene, "ground", kc, g2)) out.list.push(this.caster(st, kc * CW + st.ax, st.foot, st.ax - st.x, st.y)); }
    const nw0 = W / 2 + ((k - 3) * CW - W / 2) * Pn / Pg, nw1 = W / 2 + ((k + 4) * CW - W / 2) * Pn / Pg;
    for (let kn = Math.floor(nw0 / CW); kn <= Math.floor(nw1 / CW); kn++) { const n = E.chunks.get(E.key(scene, "near", kn)); if (!n || !n.standers) continue;
      for (const st of E.standing(scene, "near", kn, n)) { const rootG = W / 2 + (kn * CW + st.ax - W / 2) * Pg / Pn, kg = Math.floor(rootG / CW), gc = E.chunks.get(E.key(scene, "ground", kg));
        if (gc && gc.lake) { const col = Math.floor(rootG - kg * CW); if (gc.lake[col * 2 + 1] && st.foot >= gc.lake[col * 2] - 3) continue; }   // (never standing in a pond: not drawn, so no shadow)
        out.list.push(this.caster(st, rootG, st.foot, st.ax - st.x, st.y)); } }
    return out;
  }
  /* A caster: picture img ({w, h, rgba, leaf?}) standing with its root column rc on ground world column rootG, foot row F,
   * its top drawn on screen row y0; flip: drawn mirrored. */
  caster(img, rootG, F, rc, y0, flip = false, key = null) {
    // up: its picture is cut by the top of the screen (a forest's trunk, a tower) - it goes on above, so a ray that passes
    // over the picture's top still meets it there (the top row stands for what is above). Without it every trunk shaded by
    // another was cut straight across where the rays began to pass over the other's picture.
    let up = false; if (y0 <= 0) { for (let x = 0; x < img.w && !up; x++) up = img.rgba[x * 4 + 3] > 60; }
    return { img, rootG, F, PF: this.E.groundPar(F), rc, y0, flip, key, w: img.w, h: img.h, up };
  }
  /* A caster picture's half-width at each row (half its opaque run's span, px) and the most of it - how deep the thing
   * is there, taken as deep as it is wide (bake). Kept on the picture. */
  halfW(img) {
    if (img.halfW) return img.halfW;
    const row = new Float32Array(img.h); let max = 0;
    for (let y = 0; y < img.h; y++) { let x0 = -1, x1 = -1; for (let x = 0; x < img.w; x++) if (img.rgba[(y * img.w + x) * 4 + 3] > 60) { if (x0 < 0) x0 = x; x1 = x; }
      row[y] = x0 < 0 ? 0 : (x1 - x0 + 1) / 2; if (row[y] > max) max = row[y]; }
    return (img.halfW = { row, max });
  }
  /* How opaque caster c is where the ray from ground world column gx, row y, lifted ht meets it (0, LEAF, 1). */
  hit(c, gx, y, ht, sd) {
    const h = this.height(c.F, c.PF, y, ht, sd); if (h < 0) return 0;
    let row = Math.floor(c.F - h) - c.y0; if (row < 0 && c.up) row = 0; if (row < 0 || row >= c.h) return 0;
    let col = Math.floor(c.rc + (gx - c.rootG) * c.PF / PAR.ground - sd.ax * h); if (col < 0 || col >= c.w) return 0;
    if (c.flip) col = c.w - 1 - col;
    return this.op(c, row, col);
  }
  /* What a leaf keeps off (LEAF with the sun 45 degrees up or higher): a lower sun's ray crosses more of a crown - its path
   * through the foliage 1 / sin(el), against 45 degrees' - so each pixel of crown keeps off more, 1 - (1 - LEAF)^m (Beer's
   * law). At a low sun a crown's shadow is near whole: a branch inside one draws no dark line of its own
   * across the tree it shaded. cot = |(ax, ay)| (life.js shadowDir). */
  leafOp(sd = this.E.sdFrame) {
    if (!sd) return LEAF;
    const m = Math.max(1, Math.hypot(1, sd.ax, sd.ay) / Math.SQRT2);
    return 1 - Math.pow(1 - LEAF, m);
  }
  /* How much of the sun caster c keeps off at its pixel (row, col): a leaf some, anything else all. */
  op(c, row, col) {
    // (detail finer than two pixels - a lattice, a railing, a fence's pickets - casts its average, not its pattern: the
    // sun's disc and the eye both blur it, and sampled pixel by pixel it aliases into a checkerboard on the ground)
    const i = row * c.w + col, f = fineOf(c.img), k = c.img.leaf && c.img.leaf[i] ? this.leafOp() : 1;
    if (f[i] >= 0) return f[i] * k;
    if (c.img.rgba[i * 4 + 3] <= 60) return 0;
    return k;
  }
  /* The near layer as a caster (one long picture across its pieces): opaque where the ray meets it. */
  // foot: how many of the picture's rows this receiver stands for (the bake's ground row up to the next one's ray): their
  // coverage averaged, as for a standing caster (bake) - one row of a lattice taken for many broke its shadow into dashes
  hitNear(nearAt, gx, y, ht, sd, foot = 0) { return this.nearOp(nearAt, gx, y, ht, sd, Math.abs(foot) >= 2 ? Math.min(9, Math.ceil(Math.abs(foot))) : 1); }
  /* The near layer cast with depth: its things are as deep as they are wide, as a standing caster's are
   * (bake: halfW) - each pixel as deep as half its row's opaque run (runHW, at most NEAR_HW px: a wood's long run is a wood,
   * not a wall kilometres deep). Five slices across that depth, each a card at its own distance; a ray from the receiver
   * is kept off where any slice is opaque and deep enough there (a ray passing over the card's crown meets the nearer
   * slices lower down, as it meets a crown's near side); the receiver's footprint (m points down its row, the ground row
   * up to the next row's ray) averaged - a member the ground can hold stays a clean line, a mesh finer than it an even pale
   * patch. As a flat card the footprint's average takes 59 rows for one at a high side sun and thins
   * the contact shadow to nothing; its one sample a row breaks a lattice into dashes. */
  nearOp(nearAt, gx, y, ht, sd, m = 1) {
    const a = this.a, Pn = PAR.near, Pg = PAR.ground, flat = PX.off && PX.off.has("neardepth"), SL = flat ? this.nearSlices().slice(0, 1) : this.nearSlices(); let sum = 0;   // (PX.off neardepth: the flat card, one sample a row)
    if (flat) m = 1;
    for (let j = 0; j < m; j++) { const yy = y + (m > 1 ? j / m : 0); let best = 0;
      for (const S of SL) { const hs = this.height(S.F, S.PF, yy, ht, sd); if (hs <= 0) continue; const h = hs * S.r;
        const r = Math.max(0, a - h), uw = W / 2 + (gx - W / 2) * Pn / Pg - sd.ax * h, kn = Math.floor(uw / CW), n = nearAt(kn); if (!n) continue;
        const i = Math.floor(r) * n.w + Math.floor(uw - kn * CW); if (n.rgba[i * 4 + 3] <= 60) continue;
        if (S.need > 0 && this.runHW(n)[i] < S.need) continue;
        const op = n.leaf && n.leaf[i] ? this.leafOp(sd) : 1; if (op > best) { best = op; if (best >= 1) break; } }
      sum += best; }
    return sum / m;
  }
  /* nearOp for a whole row of ground piece columns x0 .. x0 + CW (the bake): the slices' heights worked out once for the row
   * (they do not change along it), the pieces looked up once per slice, and a column passed over at once where every
   * slice's ray goes over the near layer's crest (open sky above the wood: most of the ground at a high sun). to(gx, op). */
  nearRow(nearAt, x0, y, sd, m, to) {
    const a = this.a, Pn = PAR.near, Pg = PAR.ground, flat = PX.off && PX.off.has("neardepth"), SL = flat ? this.nearSlices().slice(0, 1) : this.nearSlices(); if (flat) m = 1;
    const ns = SL.length, LO = this.leafOp(sd), ax = sd.ax, k = Pn / Pg;
    const best = this.nrBest || (this.nrBest = new Float32Array(CW)), sum = this.nrSum || (this.nrSum = new Float32Array(CW)); sum.fill(0);
    let any = false;
    for (let j = 0; j < m; j++) { best.fill(0); const yy = y + (m > 1 ? j / m : 0);
      for (let q = 0; q < ns; q++) { const S = SL[q], hs = this.height(S.F, S.PF, yy, 0, sd); if (hs <= 0) continue; const h = hs * S.r, need = S.need;
        const r = Math.floor(Math.max(0, a - h)), U = W / 2 + (x0 + 0.5 - W / 2) * k - ax * h;   // (column gx's card column: U + gx k)
        let kn = -1e9, n = null, A = null, R = null, Lf = null, base = 0;
        for (let gx = 0; gx < CW; gx++) { if (best[gx] >= 1) continue; const uw = U + gx * k, kk = Math.floor(uw / CW);
          if (kk !== kn) { kn = kk; n = nearAt(kk); if (n) { A = n.rgba; R = need > 0 ? (n.runHW || this.runHW(n)) : null; Lf = n.leaf; base = r * n.w; } }
          if (!n) continue; const i = base + Math.floor(uw - kk * CW); if (A[i * 4 + 3] <= 60 || (R && R[i] < need)) continue;
          const op = Lf && Lf[i] ? LO : 1; if (op > best[gx]) best[gx] = op; } }
      for (let gx = 0; gx < CW; gx++) if (best[gx] > 0) { sum[gx] += best[gx]; any = true; } }
    if (any) for (let gx = 0; gx < CW; gx++) if (sum[gx] > 0) to(gx, sum[gx] / m);
  }
  /* The near layer's slices: its card (need 0) and two either side, nearer and further by up to NEAR_HW px of depth at its
   * distance - each its pace (PF), its foot's row (F) and its pixels' scale against the card's (r), and the half-width a
   * pixel's run must have for the thing there to reach that slice (need). Made once. */
  nearSlices() {
    if (this.nearSl) return this.nearSl;
    const C = PX.CAM, E = this.E, a = this.a, Pn = PAR.near, Pg = PAR.ground, d0 = C.dist(Pn), T = NEAR_HW * d0 / C.F, out = [];
    for (const q of [0, -1, 1, -2, 2]) { const PF = C.par(Math.max(1, d0 + q / 2 * T)); out.push({ PF, F: a + (PF - Pn) / (Pg - Pn) * (E.feetY - a), r: Pn / PF, need: Math.abs(q) / 2 * NEAR_HW }); }
    return (this.nearSl = out);
  }
  /* A near piece's run half-width at each pixel: half the length of the opaque run along its row that holds it, at most
   * NEAR_HW (px). Kept on the piece. */
  runHW(n) {
    if (n.runHW) return n.runHW;
    const w = n.w, h = n.h || H, A = n.rgba, R = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) { let x = 0; while (x < w) { if (A[(y * w + x) * 4 + 3] <= 60) { x++; continue; }
        let e = x; while (e < w && A[(y * w + e) * 4 + 3] > 60) e++; const v = Math.min(NEAR_HW, (e - x) / 2); for (let u = x; u < e; u++) R[y * w + u] = v; x = e; } }
    return (n.runHW = R);
  }
  /* ---------------------------------------------------------------- the bake (scatter), for a piece of ground */
  /* The shadow on ground piece k for the sun sd: per pixel how much of the sun is kept from it (0..255) and how high
   * above the ground the thing that keeps it is (its height in rows), softened by that height - the field (EDT) gives
   * each lit pixel its nearest shadow pixel, and the light comes back over a width of h / SOFT_K - and darkened a
   * little where a thing meets the ground (contact). Returns { a: Uint8Array CW*H (0 lit .. 255 dark), done }. */
  bake(scene, k, sd) {
    const E = this.E, a = this.a, CH = H, N = CW * CH, A = new Uint8Array(N), HT = new Float32Array(N);
    const S = this.stills(scene, k), slope = this.slope();
    const put = (gx, y, op, h) => { const i = y * CW + gx, v = Math.round(op * 255); if (v > A[i]) { A[i] = v; HT[i] = h; } };
    // the near layer: every ground row's ray back to the plane at row a (gather is cheapest here: one plane)
    for (let y = a; y < CH; y++) {
      const h = this.height(a, PAR.near, y, 0, sd); if (h <= 0) continue;   // (over the picture's top: nearOp)
      // (its footprint averaged as a standing caster's is - the ground row up to the next one's ray - through its depth: nearOp)
      const h1 = this.height(a, PAR.near, y + 1, 0, sd), foot = h1 > 0 ? Math.abs(h1 - h) : 0, m = foot >= 2 ? Math.min(6, Math.ceil(foot)) : 1;
      this.nearRow(S.nearAt, k * CW, y, sd, m, (gx, op) => put(gx, y, op, h));
    }
    // a boardwalk's deck (regions.js L.walk): a couple of pixels over the bog, its shadow falls from its underside away from
    // the sun, as long as its height over the sun's slope
    { const g = E.chunks.get(E.key(scene, "ground", k)), wk = g && g.walk;
      if (wk) { const len = Math.max(1, Math.min(5, Math.round(2 * Math.abs(sd.ay)))); for (let x = 0; x < CW; x++) { const y0 = wk[x]; if (y0 < 0) continue;
        for (let d = 0; d < len; d++) { const xx = x + Math.round(sd.ax * d), y = y0 + d; if (xx >= 0 && xx < CW && y < CH) put(xx, y, 1, 2); } } } }
    // each standing thing, however small: its rows down the ground, the columns its ray can meet. A thing is solid, as deep
    // as it is wide (a crown, a trunk, a hut: drawn as a card, a crown under a high sun casts a sliver): it casts
    // from slices across its depth, each row of it only as far as its own half-width reaches (halfW), so a round crown
    // casts a round shadow and a trunk a narrow one
    const C = PX.CAM, Fc = C.F, st = sd.ay >= 0 ? 1 : -1;   // (toward the eye, or away behind it down to the near layer's row)
    const rowOf = (par) => a + (par - PAR.near) / (PAR.ground - PAR.near) * (E.feetY - a);
    // Slices through one solid describe the same occluder. Take their
    // union first, then multiply transmission across distinct casters.
    const coverage=new Uint8Array(N), touched=new Uint32Array(N);
    for (const c of S.list) {
      let count=0;
      const hw = this.halfW(c.img), d0 = C.dist(c.PF), T = hw.max * d0 / Fc, ns = Math.min(2, Math.round(T / 1.2));   // (at most five slices: the bake is made on the page)
      for (let q = -ns; q <= ns; q++) {
        const need = ns ? Math.abs(q) / ns * T : 0, PFs = C.par(Math.max(1, d0 + (ns ? q / ns * T : 0))), r = c.PF / PFs, Fs = Math.round(rowOf(PFs));
        for (let y = Fs + st; st > 0 ? y < CH : y >= a; y += st) {
          const hs = this.height(Fs, PFs, y, 0, sd); if (hs < 0) continue; const h = hs * r;
          let row = Math.floor(c.F - h) - c.y0; if (row < 0 && c.up) row = 0; if (row < 0) break; if (row >= c.h) continue;
          if (need > 0 && hw.row[row] * d0 / Fc < need) continue;
          // the caster's rows this ground row stands for (its footprint, up to the next row's ray): a sun that squeezes
          // several of them into one ground row took one and skipped the rest - a lattice's shadow broke into dashes
          // (Rustfield's tower). Their coverage averaged instead: a line the ground can hold stays a clean line, a mesh
          // finer than it an even pale patch, as the eye sees it
          const hn = this.height(Fs, PFs, y + st, 0, sd) * r, foot = Math.abs(hn - h), span = foot >= 2 ? Math.min(8, Math.ceil(foot) - 1) : 0, stp = span ? (foot - 1) / span : 0, rs = hn > h ? -1 : 1;   // (up to 8 more rows, spread evenly over the whole footprint)
          const g0 = Math.max(0, Math.floor(c.rootG + (0 - c.rc + sd.ax * h) * PAR.ground / c.PF - k * CW) - 1), g1 = Math.min(CW - 1, Math.ceil(c.rootG + (c.w - c.rc + sd.ax * h) * PAR.ground / c.PF - k * CW) + 1);
          for (let gx = g0; gx <= g1; gx++) { let col = Math.floor(c.rc + (k * CW + gx + 0.5 - c.rootG) * c.PF / PAR.ground - sd.ax * h); if (col < 0 || col >= c.w) continue;
            if (c.flip) col = c.w - 1 - col; let op = this.op(c, row, col);
            if (span) { let n = 1; for (let d = 1; d <= span; d++) { const rr = row + rs * Math.round(d * stp); if (rr < 0 || rr >= c.h) break; op += this.op(c, rr, col); n++; } op /= n; }
            if(op){
              const i=y*CW+gx, v=Math.round(op*255);
              if(v>coverage[i]){
                if(!coverage[i]) touched[count++]=i;
                coverage[i]=v;
                HT[i]=Math.max(HT[i],h);
              }
            }
          }
        }
      }
      for(let n=0;n<count;n++){
        const i=touched[n];
        A[i]+=Math.round((255-A[i])*coverage[i]/255);
        coverage[i]=0;
      }
    }
    this.soften(A, HT, CW, CH, a, sd.soft || 1);
    for (let i = 0; i < N; i++) if (A[i]) A[i] = Math.round(PX.shadeLevel(A[i] / 255) * 255);   // (in the one measure)
    return { a: A, lacks: S.lacks };   // (its contact - the sky's, not the sun's - is found from the depth: gpass FS_GROUND ssao)
  }
  /* The soft edge: each lit pixel near a shadow takes some of its darkness, by its distance to the nearest shadow pixel
   * against that shadow's height (penumbra = h / SOFT_K), fading smoothly to none, never in steps with hashed edges (they speckle in motion). Only below row y0 (the ground). */
  // Two bands of seeds, each its own field: the deep shadows (160 and over) and then the partial ones (16 and over: a mesh
  // or a crown's footprint averaged, a lattice's even pale patch) - a partial shade has its penumbra too, and seeded
  // together a weak shade nearer would have cut a deep one's (only 160 and over were seeds: a near tree's shadow whose
  // rows were averaged lost its soft mass)
  soften(A, HT, w, h, y0, soft = 1) {
    const N = w * h, f = new Float32Array(N), idx = new Int32Array(N), A0 = A.slice();
    for (const [lo, hi] of [[160, 256], [16, 160]]) {
      let any = false;
      for (let i = 0; i < N; i++) { if (A0[i] >= lo && A0[i] < hi) { f[i] = 0; idx[i] = i; any = true; } else { f[i] = 1e20; idx[i] = -1; } }
      if (!any) continue;
      edt(f, idx, w, h);
      for (let y = y0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x; if (A0[i] >= lo || idx[i] < 0) continue;
        const s = idx[i], pen = Math.max(1, HT[s] * soft / SOFT_K), d = Math.sqrt(f[i]) / pen, e = Math.max(0, 1 - d / 1.1);
        const v = A0[s] * 0.7 * e * e * (3 - 2 * e); if (v > A[i]) A[i] = Math.round(v);   // (smoothstep: no line where it ends)
      }
    }
  }
  /* ---------------------------------------------------------------- moving casters, every frame */
  /* Something drawn standing this frame (a traveler, a creature, a prop, a figure an entry draws: EV.stand, blitProp,
   * engine.drawActors): a caster for the frame's question, and its shadow laid on the ground now, under it (castMoving). */
  addMoving(key, src, x0, top, feet, flip, LS) {
    const sd = this.E.sdFrame; if (!src.rgba) return;
    if (/\|lie\|/.test(key)) { this.castLying(src, x0, top, feet); return; }   // (lying flat)
    if (!sd) return;
    const rc = src.w / 2, rootG = this.gw(x0 + rc - 0.5, feet), c = this.caster(src, rootG, feet, rc, top, flip, key);
    this.moving.push(c);
    // a thing off the ground (a bird, a hop, a balloon) casts where the sun's ray through it meets the ground (the picture's
    // rows stand at their real heights over its foot row); the sun is half a degree wide, so the edge is blurred by
    // height * 0.0093 / sin(elevation), and once that is as wide as the thing the shadow has faded out
    const lift = feet - (top + src.h - 1);
    this.castMoving(c, sd, lift > 1 ? Math.max(0, 1 - lift * 0.0093 * Math.sqrt(1 + sd.ax * sd.ax + sd.ay * sd.ay) / src.w) : 1);
  }
  /* A moving caster's shadow on the ground, in screen space, into the frame's shadow (kept so two shadows together, or a
   * shadow in a tree's, do not darken twice: what is already kept from the sun, here or baked in the piece, stays the
   * most that is). Lit in at the frame's end (engine.applyShadows). */
  castMoving(c, sd, lev = 1) {
    const E = this.E, cam = E.world.camX * PAR.ground;
    const k = c.PF / PAR.ground, st = sd.ay >= 0 ? 1 : -1;
    const lay = (x, y, v) => this.lay(x, y, Math.round(v * lev));
    for (let y = c.F + st; st > 0 ? y < H : y > G0; y += st) {
      const h = this.height(c.F, c.PF, y, 0, sd); if (h < 0) continue;
      let row = Math.floor(c.F - h) - c.y0; if (row < 0 && c.up) row = 0; if (row < 0) break; if (row >= c.h) continue;
      // the columns of the picture this row's ray meets, stepped along the screen row (gw is linear in x on a row)
      const sc = E.groundScale(y), g0 = cam + W / 2 + (0.5 - W / 2) / sc, col0 = c.rc + (g0 - c.rootG) * k - sd.ax * h, dc = k / sc;
      const xa = Math.max(0, Math.floor((0 - col0) / dc) - 1), xb = Math.min(W - 1, Math.ceil((c.w - col0) / dc) + 1);
      for (let x = xa; x <= xb; x++) { let col = Math.floor(col0 + x * dc); if (col < 0 || col >= c.w) continue; if (c.flip) col = c.w - 1 - col;
        const v = this.op(c, row, col); if (v) lay(x, y, PX.shadeLevel(v) * 255); }
    }
    // (where it meets the ground the sky is shut out: found from the depth by the ground pass, gpass FS_GROUND ssao)
  }
  /* A shadow cast by nobody (the ownerless shadow): a walker's shape standing at screen x on row feet, unseen, its shadow
   * cast as anyone's - by the sun, or after sunset as if by it from just below the western sky - k of its darkness. */
  castNobody(x, feet, k) {
    const sd = this.E.sdFrame || { ax: -1.1, ay: 1.2, alpha: 0.3 }, img = this.nobody || (this.nobody = (() => {
      const w = 7, h = 16, rgba = new Uint8ClampedArray(w * h * 4);   // a walker's outline: head, shoulders, a pack, legs apart
      const rows = ["..xxx..", ".xxxxx.", ".xxxxx.", "..xxx..", ".xxxxx.", "xxxxxxx", "xxxxxxx", "xxxxxxx", "xxxxxxx", ".xxxxx.", ".xxxxx.", ".xx.xx.", ".xx.xx.", ".xx..xx", "xx...xx", "xx...xx"];
      rows.forEach((r, y) => [...r].forEach((ch, xx) => { if (ch === "x") rgba[(y * w + xx) * 4 + 3] = 255; }));
      return { w, h, rgba };
    })());
    const c = this.caster(img, this.gw(x, feet), feet, img.w / 2, feet - img.h + 1, false, "nobody");
    this.castMoving(c, sd, k);
  }
  /* Something lying on the ground (a traveler on their back, looking at the sky): flat, not standing - its shadow is the
   * ground darkened right under its whole length, meeting it (projected as an upright thing it would fall away from the body, which
   * would seem to float). Two rows under each of its columns, the middle darker; whatever the sun, as contact is. */
  castLying(src, x0, top, feet) {
    const { w, h, rgba } = src, E = this.E;
    for (let x = 0; x < w; x++) { let lo = -1; for (let y = h - 1; y >= 0; y--) if (rgba[(y * w + x) * 4 + 3] > 60) { lo = y; break; } if (lo < 0) continue;
      const sx = Math.round(x0 + x), sy = top + lo; if (sx < 0 || sx >= W) continue;
      for (let dy = 0; dy <= 1; dy++) { const yy = sy + dy; if (yy > G0 && yy < H) this.lay(sx, yy, dy ? 120 : 190); } }
    void E;
  }
  beginFrame() { this.moving.length = 0; this.pending.length = 0; this.pendingUp.length = 0; if (this.frame) this.frame.A.fill(0); }
  /* ---------------------------------------------------------------- one edge */
  /* The ground's own field at screen (x, y): its piece's baked shade (the still things, softened by height) and the moving
   * things' and the clouds' (asked), in the one measure (PX.shadeLevel) - what anything standing or lying on the
   * ground at its foot takes, so a trunk's shadow over a traveler's feet, a prop and the grass lands on the same shade as
   * on the ground under them. null where the piece's shade is not baked yet. */
  groundAt(x, y, skip = null) {
    const E = this.E, sd = E.sdFrame; if (!sd || sd.alpha < 0.05 || (PX.off && PX.off.has("envshadows"))) return 0;
    const gx = this.gw(x, y), k = Math.floor(gx / CW), c = E.chunks.get(E.key(E.world.scene, "ground", k)), G = c && c.gShadow;
    if (!G || !G.a || y < 0 || y >= H) return null;
    let op = G.a[y * CW + Math.max(0, Math.min(CW - 1, Math.floor(gx - k * CW)))] / 255;
    if (op < 1) for (const m of this.moving) { if (m.key === skip || !this.side(m, y, sd, 0)) continue; const o = this.hit(m, gx, y, 0, sd); op+=(1-op)*o; if(op>=1) break; }
    const cl = E.inCloudShade(x, y) * CLOUD;
    return PX.shadeLevel(1 - (1 - op) * (1 - cl) * E.sunPast(x, y, E.groundPar(y)));   // (and the land behind: stage.js sunPast)
  }
  /* ---------------------------------------------------------------- the question (gather) */
  /* How much of the sun reaches screen point (x, y) lifted ht pixels (0 none .. 1 all): the near layer, the still things
   * of the ground pieces around it, the moving things (but not skip, the one asking), and the clouds overhead. */
  /* The roof: crowns that stand above the picture shade what is in it all the same. A map of the land from overhead, U (world px at the road's pace, RU a column, round and
   * round) by the log of the distance: how much of the sun the leaves hold at four heights (ROOF, m), asked by the sun's ray where it passes each (gpass.js FS_RAY). Drawn again when another piece's crowns come into view. */
  over(c) { (this.roofNow || (this.roofNow = [])).push(c); }
  roof() {
    const now = this.roofNow || []; this.roofNow = []; if (!now.length) return null;
    if (this.roofOf && now.length === this.roofOf.length && now.every((c, i) => c === this.roofOf[i])) return this.roofMap;
    this.roofOf = now; const { w, h, RU, d0, d1, tall } = ROOF, m = new Uint8Array(w * h * 4), seen = new Set(), L = PX.CAM.lens, F = PX.CAM.F, step = Math.log(d1 / d0) / h;
    for (const c of now) for (const [U, d, r, lo, hi, taper, holds] of c.crowns) { const id = U + "|" + d; if (seen.has(id)) continue; seen.add(id);
      for (let b = 0; b < 4; b++) { const t = (tall[b] - lo) / (hi - lo); if (t < -0.04 || t > 1) continue; const rr = r * (taper ? Math.pow(1 - t, 0.9) + 0.08 : Math.sqrt(Math.max(0.15, 1 - (2 * t - 1) ** 2)));
        for (let j = Math.max(0, Math.floor(Math.log(Math.max(d0, d - rr) / d0) / step - 0.5)); j < h; j++) { const e = d0 * Math.exp((j + 0.5) * step), z = (e - d) / rr; if (z > 1 && e > d + d * step) break;
          const half = rr * Math.sqrt(Math.max(0.05, 1 - z * z)) * F / d / L.parOf(d) / RU; for (let i = Math.floor(U / RU - half); i <= U / RU + half; i++) { const o = (j * w + ((i % w) + w) % w) * 4 + b, on = Math.min(1, half + 0.5 - Math.abs(i + 0.5 - U / RU)); if (on > 0) m[o] = Math.max(m[o], 255 * holds * on); } } } }
    return (this.roofMap = { data: m, id: (this.roofId = (this.roofId || 0) + 1) });
  }
  reach(x, y, ht, skip = null, list = null, sd = this.E.sdFrame) {   // (sd: another direction - straight down, for shelter from rain: life.js)
    const E = this.E, sun = sd === E.sdFrame; if (!sd || (sun && sd.alpha < 0.05) || (PX.off && PX.off.has("envshadows"))) return 1;
    if (sun && ht <= 1 && !list) { const g = this.groundAt(x, y, skip); if (g != null) return 1 - g; }   // (at the ground: the ground's own field)
    const gx = this.gw(x, y), k = Math.floor(gx / CW), S = this.stillsNear(k);
    let op = this.hitNear(S.nearAt, gx, y, ht, sd);
    if (op < 1) for (const c of list || S.list) { if (!this.side(c, y, sd, 2)) continue; const o = this.hit(c, gx, y, ht, sd); op+=(1-op)*o; if(op>=1) break; }
    if (op < 1 && !list) for (const c of this.moving) { if (c.key === skip || !this.side(c, y, sd, 0)) continue; const o = this.hit(c, gx, y, ht, sd); op+=(1-op)*o; if(op>=1) break; }
    const cl = sun ? E.inCloudShade(x, y) * CLOUD : 0, past = sun ? E.sunPast(x, y - ht, E.groundPar(y)) : 1;   // (the land behind: stage.js sunPast)
    return 1 - PX.shadeLevel(1 - (1 - op) * (1 - cl) * past);
  }
  /* Of the still and moving casters, those whose shadow can fall anywhere on a box of receivers (screen columns x0..x1
   * standing on row y, up to htMax high): so a body asking pixel by pixel tries only those (engine.shadeSprite). */
  around(x0, x1, y, htMax, skip = null, still = false) {   // still: only what stays (for a shade baked into a standing thing's light)
    const E = this.E, sd = E.sdFrame; if (!sd) return [];
    const g0 = this.gw(x0, y), g1 = this.gw(x1, y), S = this.stillsNear(Math.floor((g0 + g1) / 2 / CW)), out = [];
    for (const c of still ? S.list : [...S.list, ...this.moving]) {
      if (c.key === skip || c.img === skip || !this.side(c, y, sd, 2)) continue;
      const h0 = this.height(c.F, c.PF, y, 0, sd), h1 = this.height(c.F, c.PF, y, htMax, sd); if (h1 < 0) continue;
      const rTop = Math.floor(c.F - h1) - c.y0, rBot = Math.floor(c.F - Math.max(0, h0)) - c.y0; if ((rBot < 0 && !c.up) || rTop >= c.h) continue;
      const k = c.PF / PAR.ground, cA = c.rc + (g0 - c.rootG) * k - sd.ax * Math.max(h0, h1), cB = c.rc + (g1 - c.rootG) * k - sd.ax * Math.min(Math.max(0, h0), h1);
      if (Math.max(cA, cB) < -1 || Math.min(cA, cB) > c.w + 1) continue;
      out.push(c);
    }
    return out;
  }
  /* The question asked for a whole body at once (scatter, the same arithmetic as reach): an upright box of receivers -
   * screen columns x0..x0+w-1, rows top..feet, standing on row feet - and for each pixel how much of the sun is kept from
   * it (0..1, Float32 w*h), by the near layer, the casters that can reach it (around) and the clouds overhead. Row by row:
   * each caster's height for a row is worked out once and its columns stepped along. */
  bodyShade(x0, w, top, feet, skip, still = false) {
    const E = this.E, sd = E.sdFrame, hgt = feet - top + 1, out = new Float32Array(w * hgt);
    if (!sd || sd.alpha < 0.05 || (PX.off && PX.off.has("envshadows"))) return out;
    const list = this.around(x0, x0 + w, feet, hgt, skip, still), g0 = this.gw(x0, feet), dg = 1 / E.groundScale(feet), S = this.stillsNear(Math.floor(g0 / CW)), a = this.a;
    for (let j = 0; j < hgt; j++) {
      const ht = feet - (top + j), o = j * w;
      { const h = this.height(a, PAR.near, feet, ht, sd);   // the near layer, with its depth (nearOp's slices)
        // (as for the casters below: every near pixel between this row's ray and the next row's - a low sun drew a lacy
        // crown's shadow across a tree in thin streaks, one sample a row)
        const h1 = this.height(a, PAR.near, feet, ht + 1, sd), dh = h > 0 && h1 > h ? h1 - h : 0, nn = Math.min(6, Math.ceil(Math.max(Math.abs(sd.ax) * dh, dh)));
        const SL = PX.off && PX.off.has("neardepth") ? this.nearSlices().slice(0, 1) : this.nearSlices(), HH = [];
        if (h > 0) for (let s2 = 0; s2 <= nn; s2++) { const t = nn ? s2 / nn * 0.999 : 0; for (const S of SL) { const hs = this.height(S.F, S.PF, feet, ht + t, sd); if (hs > 0) HH.push(hs * S.r, S.need); } }
        if (h > 0) for (let i = 0; i < w; i++) { let best = 0; const u0 = W / 2 + (g0 + i * dg - W / 2) * PAR.near / PAR.ground;
          for (let e = 0; e < HH.length; e += 2) { const hh = HH[e], need = HH[e + 1], r = Math.max(0, a - hh);
            const uw = u0 - sd.ax * hh, kn = Math.floor(uw / CW), n = S.nearAt(kn); if (!n) continue;
            const q = Math.floor(r) * n.w + Math.floor(uw - kn * CW); if (n.rgba[q * 4 + 3] <= 60 || (need > 0 && (n.runHW || this.runHW(n))[q] < need)) continue;
            const v = n.leaf && n.leaf[q] ? this.leafOp(sd) : 1; if (v > best) { best = v; if (v >= 1) break; } }
          if (best > out[o + i]) out[o + i] = best; } }
      for (const c of list) {
        const h = this.height(c.F, c.PF, feet, ht, sd); if (h < 0) continue;
        let row = Math.floor(c.F - h) - c.y0; if (row < 0 && c.up) row = 0; if (row < 0 || row >= c.h) continue;
        // (a low sun: the next receiver row up meets the caster a little higher and several columns along - every caster
        // pixel between the two is on this row's way, so the most of them is taken; one sample a row read a lacy crown in
        // thin slices, streaks across the tree it shaded)
        const h1 = this.height(c.F, c.PF, feet, ht + 1, sd), dh = h1 > h ? h1 - h : 0, n = Math.min(6, Math.ceil(Math.max(Math.abs(sd.ax) * dh, dh)));
        const k = c.PF / PAR.ground, col0 = c.rc + (g0 - c.rootG) * k - sd.ax * h, dc = dg * k;
        for (let i = 0; i < w; i++) { let v = 0;
          for (let q = 0; q <= n; q++) { const t = n ? q / n * 0.999 : 0; let rq = Math.floor(c.F - h - t * dh) - c.y0; if (rq < 0 && c.up) rq = 0; if (rq < 0 || rq >= c.h) continue;
            let col = Math.floor(col0 + i * dc - sd.ax * t * dh); if (col < 0 || col >= c.w) continue; if (c.flip) col = c.w - 1 - col;
            const vq = this.op(c, rq, col); if (vq > v) { v = vq; if (v >= 1) break; } }
          if (v > out[o + i]) out[o + i] = v; }
      }
    }
    const cl = still ? 0 : E.inCloudShade(x0 + w / 2, feet) * CLOUD;   // a cloud's shadow is far bigger than a body: one value for it (and it moves: never baked)
    if (cl) for (let i = 0; i < out.length; i++) out[i] = 1 - (1 - out[i]) * (1 - cl);
    // the land behind, pixel by pixel (a near tree's shadow can take a body's legs and not its head: stage.js sunPast)
    { const par = E.groundPar(feet); for (let j = 0; j < hgt; j++) for (let i = 0; i < w; i++) { const v = E.sunPast(x0 + i, top + j, par); if (v < 1) out[j * w + i] = 1 - (1 - out[j * w + i]) * v; } }
    for (let i = 0; i < out.length; i++) out[i] = PX.shadeLevel(out[i]);
    // its foot's row takes the ground's own field there (one edge: groundAt), so where it touches the ground its shade
    // and the ground's meet on the same steps
    if (!still) { const j = hgt - 1; for (let i = 0; i < w; i++) { const g = this.groundAt(x0 + i, feet, skip); if (g != null) out[j * w + i] = g; } }
    return out;
  }
  /* The still casters around ground piece k, gathered once a frame (the question is asked for many pixels). */
  stillsNear(k) {
    const E = this.E, f = E.profN || 0, c = this.sn || (this.sn = { f: -1, m: new Map() });
    if (c.f !== f) { c.f = f; c.m.clear(); }
    let s = c.m.get(k); if (!s) { s = this.stills(E.world.scene, k); c.m.set(k, s); }
    return s;
  }
}
PX.Shadow = Shadow;
})(typeof self !== "undefined" ? self : this);
