/* The engine's water that answers (simulation where things respond to each other).
 *
 * One small wave field over all the water in view - ponds, streams, the puddles in the road - the height of the surface
 * and how fast it is moving, a cell per art pixel of water, kept in the ground's own (flat, world) position so it holds
 * however the camera moves. Which cells are water is a mask: what is lake or stream (the land: kind 1) and what is
 * standing in the road's hollows just now (kind 2, remade as the puddles grow and shrink). A raindrop, a fish rising, a
 * duck paddling, a foot in a puddle, a skipped stone each push the surface down where they are; the push spreads as rings
 * (wide and flat, as rings look seen across water), the rings cross one another, come back off the shore, and die away.
 * Peaceful: stepped ten times a second, so a ring travels a few pixels a second and each step is small.
 * Rows are counted from the mirror line (G0 + 3) down. */
(function (G) {
"use strict";
const PX = G.PX;
const N = 2048, MASK = N - 1, RW = 80;
const CX = 0.24, CY = 0.24 * 0.16, DAMP = 0.972, LEVEL = 0.004;        // across, away (foreshortened: rings are ellipses about 0.4 as deep as wide), the loss per step, and the pull back to level

class WaveField {
  constructor() {
    this.h = new Float32Array(N * RW); this.v = new Float32Array(N * RW); this.w = new Uint8Array(N * RW);
    this.colX = new Int32Array(N).fill(-2147483648);
    this.energy = 0; this.acc = 0;
  }
  /* The slot for world column wx, emptied if it held another column. */
  col(wx) {
    const i = wx & MASK;
    if (this.colX[i] !== wx) { this.colX[i] = wx; const o = i * RW; this.h.fill(0, o, o + RW); this.v.fill(0, o, o + RW); this.w.fill(0, o, o + RW); }
    return i * RW;
  }
  /* Rows r0 (inclusive) to r1 (exclusive) of world column wx are water of the given kind (1 lake or stream, 2 puddle). */
  mark(wx, r0, r1, kind = 1) { const o = this.col(wx); for (let r = Math.max(0, r0); r < Math.min(RW, r1); r++) this.w[o + r] |= kind; }
  /* The water of a kind gone from a column (a puddle drying), its surface with it. */
  unmark(wx, kind) {
    const i = wx & MASK; if (this.colX[i] !== wx) return;
    for (let r = 0, o = i * RW; r < RW; r++) if (this.w[o + r] & kind) { this.w[o + r] &= ~kind; if (!this.w[o + r]) { this.h[o + r] = 0; this.v[o + r] = 0; } }
  }
  /* A kind of water redrawn in a column: rows for which want(r) is true are water of that kind, the others not; a cell
   * that stays water keeps its waves, one that dries loses them (the puddles, as they grow and shrink: lakes.surface). */
  setKind(wx, kind, want) {
    const o = this.col(wx);
    for (let r = 0; r < RW; r++) { const on = want(r); if (on) this.w[o + r] |= kind; else if (this.w[o + r] & kind) { this.w[o + r] &= ~kind;
        if (!this.w[o + r]) { this.h[o + r] = 0; this.v[o + r] = 0; } } }
  }
  /* (lakes.js, as before: the lake's rows of a column.) */
  setColumn(wx, top, bot) { if (bot > top) this.mark(wx, top, bot, 1); }
  wet(wx, r) { const i = wx & MASK; return r >= 0 && r < RW && this.colX[i] === wx && this.w[i * RW + r] !== 0; }
  /* Something touches the water: the surface pushed down (amt > 0) over a cell and, more gently, its neighbours. */
  poke(wx, r, amt) {
    wx = Math.floor(wx); r = Math.floor(r);
    if (!this.wet(wx, r)) return false;
    for (const [dx, dy, k] of [[0, 0, 1], [-1, 0, 0.3], [1, 0, 0.3], [-2, 0, -0.5], [2, 0, -0.5], [-3, 0, -0.3], [3, 0, -0.3]])   // down in the middle, heaped up round it: no water is added or lost
      if (this.wet(wx + dx, r + dy)) this.v[((wx + dx) & MASK) * RW + r + dy] -= amt * k;
    this.energy = Math.max(this.energy, Math.abs(amt));
    return true;
  }
  /* The height of the surface at a cell (0 level, + a crest, - a trough), and its slope across: what bends a reflection. */
  at(wx, r) { const i = wx & MASK; return this.colX[i] === wx && r >= 0 && r < RW ? this.h[i * RW + r] : 0; }
  slope(wx, r) { return this.wet(wx - 1, r) && this.wet(wx + 1, r) ? (this.at(wx + 1, r) - this.at(wx - 1, r)) / 2 : 0; }
  /* The same for n cells of row r at once, their world columns round(c0 + k * dc), each as the bend it gives a
   * reflection (reflect.js: -2, 0 or 2 columns, as 0..4), into out at o + k * step. Where it does not slope: left as it
   * was, or (all) set to no bend. (For the chip's mirrors, gpass.bends: a call a cell cost 2 ms a frame.) */
  bendRow(r, c0, dc, n, out, o, step, all = false) {
    if (r < 0 || r >= RW) return;
    const { h, w, colX } = this;
    for (let k = 0; k < n; k++) {
      const wx = Math.round(c0 + k * dc), a = (wx - 1) & MASK, b = (wx + 1) & MASK, ia = a * RW + r, ib = b * RW + r;
      const sl = colX[a] === wx - 1 && colX[b] === wx + 1 && w[ia] && w[ib] ? (h[ib] - h[ia]) / 2 : 0;
      if (sl) out[o + k * step] = 2 + Math.round(Math.max(-1, Math.min(1, sl * 3))) * 2; else if (all) out[o + k * step] = 2;
    }
  }
  /* One step of the surface between world columns a and b (the water in view). Land does not move: a wave meeting
   * the shore comes back. */
  step(a, b) {
    const { h, v, w, colX } = this; let e = 0;
    const hAt = (wx, y, c) => { const j = wx & MASK; return colX[j] === wx && w[j * RW + y] ? h[j * RW + y] : c; };
    for (let wx = a; wx <= b; wx++) {
      const i = wx & MASK; if (colX[i] !== wx) continue;
      const o = i * RW;
      for (let y = 0; y < RW; y++) {
        if (!w[o + y]) continue;
        const c = h[o + y], hl = hAt(wx - 1, y, c), hr = hAt(wx + 1, y, c), hu = y > 0 && w[o + y - 1] ? h[o + y - 1] : c, hd = y + 1 < RW && w[o + y + 1] ? h[o + y + 1] : c;
        v[o + y] = (v[o + y] + CX * (hl + hr - 2 * c) + CY * (hu + hd - 2 * c) - LEVEL * c) * DAMP;
      }
    }
    for (let wx = a; wx <= b; wx++) {
      const i = wx & MASK; if (colX[i] !== wx) continue;
      for (let y = 0, o = i * RW; y < RW; y++) { if (!w[o + y]) continue; h[o + y] += v[o + y]; const m = Math.abs(h[o + y]) + Math.abs(v[o + y]); if (m > e) e = m; }
    }
    this.energy = e;
  }
  /* Time passing: ten steps a second, none at all once the water lies still. */
  advance(dt, a, b) {
    this.acc += Math.min(dt, 0.3);
    while (this.acc >= 0.1) { this.acc -= 0.1; if (this.energy > 0.02) this.step(a, b); }
  }
  /* The surface as pixels: put(wx, row, level, kind) for every cell standing clear of the level water - 2 a crest
   * catching the sky, 1 a lesser one, -1 a trough; kind the water's (1 lake or stream, 2 puddle). */
  each(a, b, put) {
    if (this.energy <= 0.05) return;
    const { h, w, colX } = this;
    for (let wx = a; wx <= b; wx++) {
      const i = wx & MASK; if (colX[i] !== wx) continue;
      for (let y = 0, o = i * RW; y < RW; y++) { if (!w[o + y]) continue; const c = h[o + y]; if (c > 0.2) put(wx, y, c > 0.45 ? 2 : 1, w[o + y]); else if (c < -0.32) put(wx, y, -1, w[o + y]); }
    }
  }
}
/* Water lying on a plane beyond the ground's rows - the sea to the horizon, a fen's mere, flooded flats, a vista's lake -
 * on the same wave field as the ponds: rain rings, the wind's ruffle, a wake or a whale's back push it, the rings spread
 * and come back off the shore, and the mirror (reflect.js) is bent where it slopes. A screen pixel (x, y) is the field's
 * column x + the row's scroll, so neighbours on screen are neighbours on the water and each row slides at its own depth's
 * pace (rate(y): how fast that row moves with the camera; cam: how far the camera has come). Rows count from yW down.
 * The scroll is counted from a base set now and then (rows sliding at different paces would otherwise spread their
 * columns past the field's width); it is moved only while the water lies still, or when it must. */
class PlaneWater {
  constructor(seed = 1) { this.F = new WaveField(); this.seed = seed >>> 0; this.fr = 0; this.base = null; this.n = -1; }
  colOf(x, y) { return Math.round(x + (this.cam - this.base) * this.rate(y)); }
  /* Once a frame: the water's extent [x0, x1) x [yW, yB), its rows' pace and the camera; then the wind and rain on it
   * and time passing. o.ruffle: how much the wind roughens it (the sea: 1; a sheltered mere less; a mirror flat nearly 0). */
  frame(E, o) {
    if (this.n === E.profN) return this; this.n = E.profN;
    const F = this.F, step = E.dtLast || 0.033;
    this.x0 = Math.max(0, Math.floor(o.x0)); this.x1 = Math.min(PX.W, Math.ceil(o.x1)); this.yW = o.yW; this.rows = Math.min(RW, o.yB - o.yW); this.rate = o.rate; this.cam = o.cam;
    if (this.base === null) this.base = o.cam;
    const spread = Math.abs(o.cam - this.base) * Math.max(o.rate(o.yW), o.rate(o.yB - 1));
    if (spread > 1400 || (spread > 600 && F.energy < 0.05)) this.base = o.cam;   // (the columns start afresh: lying still, nothing is lost)
    for (let r = 0; r < this.rows; r++) { const y = this.yW + r; for (let x = this.x0; x < this.x1; x++) F.mark(this.colOf(x, y), r, r + 1, 1); }
    const ca = Math.min(this.colOf(this.x0, this.yW), this.colOf(this.x0, this.yW + this.rows - 1)) - 4, cb = Math.max(this.colOf(this.x1, this.yW), this.colOf(this.x1, this.yW + this.rows - 1)) + 4;
    F.advance(step, ca, cb);
    const fr = ++this.fr, rnd = (k) => PX.hash01(fr * 13 + k, this.seed % 9973), w = E.world;
        const rx = () => this.x0 + rnd(fr + 2) * (this.x1 - this.x0);
    // (rain: each drop rings the water where it lands, at its own distance - fx.js, engine.dropLands)
    const gust = E.windStrength ? Math.min(1.2, E.windStrength()) : 0.3, ruffle = (o.ruffle ?? 0.3) * (0.25 + gust);   // the wind: catspaws, more of them nearer (a row's cells are wider there)
    for (let n = Math.floor(ruffle * 20 * step * (this.x1 - this.x0) / 200 + rnd(7)); n > 0; n--) this.poke(this.x0 + rnd(40 + n) * (this.x1 - this.x0), this.yW + Math.floor(Math.sqrt(rnd(60 + n)) * this.rows), 0.45 + 0.4 * rnd(80 + n));
    if (o.fish && rnd(3) < 0.004 && E.lsLast && E.lsLast.night < 0.8) this.poke(rx(), this.yW + 3 + Math.floor(rnd(5) * (this.rows - 3)), 1.6);   // a fish rising
    return this;
  }
  /* Something touches the water at screen (x, y). */
  poke(x, y, amt) { if (this.base === null || y < this.yW || y >= this.yW + this.rows) return false; return this.F.poke(this.colOf(x, y), y - this.yW, amt); }
  /* The surface drawn over what the water shows (after the mirror): crests catching the sky, troughs a little darker, in
   * runs along each row, one fill a tone (the picture in the water is bent where it slopes by the mirror itself: reflect.js
   * asks the slope). skip(x, y): a pixel that is not this water (an island or a card in front of it). */
  surface(E, LS, x0 = this.x0, x1 = this.x1, skip = null) {
    const F = this.F; if (F.energy <= 0.05 || this.base === null) return;
    const { h, w, colX } = F, g = E.g, a = Math.max(0, Math.floor(Math.max(x0, this.x0))), b = Math.min(PX.W, Math.ceil(Math.min(x1, this.x1)));
    const paths = [[], [], []], any = [false, false, false];   // (runs as x, y, w: a Path2D handed to the chip's context was not read - it filled whatever path was left, a clip's full-height column: the critic's pale shafts and blocks)
    for (let r = 0; r < this.rows; r++) {
      const y = this.yW + r, sh = Math.round((this.cam - this.base) * this.rate(y));
      let run = -1, rk = -1;
      const flush = (end) => { if (rk >= 0) { paths[rk].push(run, y, end - run); any[rk] = true; } rk = -1; };
      for (let x = a; x < b; x++) {
        const c = x + sh, i = c & MASK, o = i * RW + r;
        let k = -1;
        if (colX[i] === c && w[o]) { const v = h[o]; k = v >= 0.2 ? (v > 0.45 ? 0 : 1) : v <= -0.32 ? 2 : -1; }
        if (k >= 0 && skip && skip(x, y)) k = -1;
        if (k !== rk) { flush(x); if (k >= 0) { run = x; rk = k; } }
      }
      flush(b);
    }
    const lc = (rgb, al) => `rgba(${rgb.map((v, i) => Math.round(v * LS.mult[i]))},${al})`, st = [lc([240, 246, 255], 0.5), lc([240, 246, 255], 0.26), lc([20, 30, 50], 0.2)];
    for (let q = 0; q < 3; q++) if (any[q]) { g.fillStyle = st[q]; const P = paths[q]; for (let i = 0; i < P.length; i += 3) g.fillRect(P[i], P[i + 1], P[i + 2], 1); }
  }
}
PX.WaveField = WaveField; PX.PlaneWater = PlaneWater; PX.WAVE_ROWS = RW;
})(typeof self !== "undefined" ? self : globalThis);
