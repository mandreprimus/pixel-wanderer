/* Who stands in the sun. The shadows that are seen are the sun's ray's (gpass.js FS_RAY): asked of what is drawn, for every pixel. This is the same question asked by what
 * needs to know it without a picture - whether the dew has dried here, whether rain falls through the crowns, how strong a shaft of light is - of what stands still in the land
 * (reach); and the map of the crowns overhead, which the ray asks for the leaves that are off the picture (roof).
 *
 * Geometry (rows on the receding ground): row y has parallax par(y), straight from the near trees' (G0 + 2) to
 * the ground's at the travelers' feet. A caster standing at row F (parallax PF) shades ground row y at the point of it
 * h rows up (in its own pixels) with  h = PF (1 - PF / par(y)) / (ay * slope)  and offset ax * h sideways, as the sun's
 * slope (ay, ax: stage.js shadowDir) asks; a receiver ht of its own pixels above row y meets it ht * PF / par(y) higher
 * (a nearer thing is drawn bigger, so its height counts for less at the caster's depth).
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
class Shadow {
  constructor(E) { this.E = E; }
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
  reach(x, y, ht, sd = this.E.sdFrame) {   // (sd: another direction - straight down, for shelter from rain: life.js)
    const E = this.E, sun = sd === E.sdFrame; if (!sd || (sun && sd.alpha < 0.05) || (PX.off && PX.off.has("envshadows"))) return 1;
    const gx = this.gw(x, y), S = this.stillsNear(Math.floor(gx / CW)); let op = this.hitNear(S.nearAt, gx, y, ht, sd);
    if (op < 1) for (const c of S.list) { if (!this.side(c, y, sd, 2)) continue; const o = this.hit(c, gx, y, ht, sd); op += (1 - op) * o; if (op >= 1) break; }
    const cl = sun ? E.inCloudShade(x, y) * CLOUD : 0, past = sun ? E.sunPast(x, y - ht, E.groundPar(y)) : 1;   // (the land behind: stage.js sunPast)
    return 1 - PX.shadeLevel(1 - (1 - op) * (1 - cl) * past);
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
