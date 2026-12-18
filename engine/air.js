/* Pixel Wanderer: the air near the road (coarse cells, simple rules).
 *
 * Smoke and steam as two densities on a coarse grid (a cell every two art pixels) over the screen at the road's depth,
 * moved by the one wind (life.airAt: the same air the grass and the clouds answer to), rising as warm air does - smoke
 * faster than steam - and turned a little by slow eddies, so a column of smoke leans, curls and thins the way it does.
 * The grid scrolls with the ground, so what has drifted stays where it is in the world. Sources add to it: a campfire,
 * the steam off a cooking pot, a chimney on the road, breath on a cold day, mist off water on a cold morning
 * (engine.js, life.js). Steam goes sooner than smoke. Peaceful: slow, small steps; a still, empty field costs nothing.
 *   air.add(kind, x, y, amt)  kind "smoke" | "steam", at screen art px
 *   air.step(dt, wind, shift)  wind(x) -> art px/s (air toward +x positive); shift: art px the ground moved this frame
 *   air.draw(g, LS) */
(function (G) {
"use strict";
const PX = G.PX;
const C = 2;                                            // art px a cell
const KIND = { smoke: { rise: 7, life: 9, col: [176, 172, 168] }, steam: { rise: 4.5, life: 3.2, col: [236, 240, 244] },
  dust: { rise: -2.5, life: 3.5, col: [214, 196, 150], al: [0.14, 0.26, 0.4] },   // sand, salt or ash lifted off the ground by the wind: it falls back
  mist: { rise: 0, life: 70, col: [222, 228, 236], al: [0.1, 0.18, 0.27] } };   // mist: as heavy as the air, it lies where it forms, on the low ground
const KINDS = Object.keys(KIND);

/* The three steps every smoke, steam, dust or mist is drawn in (the field here, and the far chimneys' threads: engine
 * chimneySmoke), lit by the scene: thin, half, thick. */
function shades(kind, LS, col0) {
  const col = (col0 || KIND[kind].col).map((v, i) => Math.round(Math.min(255, v * LS.mult[i] + LS.haze[i] * 40))), dark = 1 - 0.45 * LS.night;
  return (KIND[kind].al || [0.16, 0.3, 0.46]).map((al) => `rgba(${col},${(al * dark).toFixed(2)})`);
}
/* Which step a density (0..1 of thick) is drawn in, or -1 for none. */
const step = (v) => v > 0.9 ? 2 : v > 0.4 ? 1 : v > 0.12 ? 0 : -1;

class Air {
  constructor(W, H) {
    this.gw = Math.ceil(W / C) + 2; this.gh = Math.ceil(H / C); this.n = this.gw * this.gh;
    this.d = { smoke: new Float32Array(this.n), steam: new Float32Array(this.n), dust: new Float32Array(this.n), mist: new Float32Array(this.n) };
    this.dustCol = null; this.tmp = new Float32Array(this.n);   // the country's own dust (life.js): sand, salt, ash
    this.mistRise = 0; this.mistLife = 1; this.floor = null;   // the morning sun lifts the mist and burns it off (life.js); floor(x): the low ground it lies on
    this.acc = 0; this.live = false; this.t = 0;
  }
  add(kind, x, y, amt) {
    const cx = Math.floor(x / C), cy = Math.floor(y / C); if (cx < 1 || cy < 1 || cx >= this.gw - 1 || cy >= this.gh - 1) return;
    const a = this.d[kind]; a[cy * this.gw + cx] = Math.min(4, a[cy * this.gw + cx] + amt); this.live = true;
    const b = this.box || (this.box = [cx, cy, cx, cy]); b[0] = Math.min(b[0], cx); b[1] = Math.min(b[1], cy); b[2] = Math.max(b[2], cx); b[3] = Math.max(b[3], cy);
  }
  /* One step: only over the box where there is anything (and a margin it can move into). Slow eddies - a smooth pattern,
   * a few px/s either way - and the wind, per column (it varies along the road, not up it). */
  step(dt, wind, shift) {
    if (!this.live || !this.box) { this.acc = 0; this.box = null; return; }
    this.t += dt; const { gw, gh, tmp } = this, t = this.t;
    this.acc += shift; const sc = this.acc >= C ? Math.floor(this.acc / C) : this.acc <= -C ? -Math.floor(-this.acc / C) : 0; this.acc -= sc * C;   // the ground moved: so does what lies over it
    // A gale crosses several cells per tick: the active domain grows by the farthest the air carries anything in one.
    const ux=new Float32Array(gw);
    let reach=0;
    for(let x=1;x<gw-1;x++){
      ux[x]=wind(x*C);   // (the solved wind's own: its eddies are its own, wind.js)
      reach=Math.max(reach,Math.abs(ux[x]));
    }
    const b = this.box, m = 3 + Math.abs(sc)+Math.ceil((reach+1.6)*dt/C), x0b = Math.max(1, b[0] - m), x1b = Math.min(gw - 2, b[2] + m), y0b = Math.max(1, b[1] - m), y1b = Math.min(gh - 2, b[3] + 2);
    let any = false; const nb = [1e9, 1e9, -1, -1];
    for (const kind of KINDS) {
      const a = this.d[kind], K = KIND[kind], mist = kind === "mist", fade = Math.exp(-dt / (K.life * (mist ? this.mistLife : 1)));
      const rise = mist ? K.rise + this.mistRise : K.rise, fl = mist && this.floor ? this.floor : null, sp = mist ? 0.006 : 0.04;   // (mist hardly spreads: it lies)
      for (let y = y0b - 1; y <= y1b + 1; y++) tmp.fill(0, y * gw + x0b - 1, y * gw + x1b + 2);
      for (let y = y0b; y <= y1b; y++) for (let x = x0b; x <= x1b; x++) {
        let vy = -rise;
        if (fl) { const f = fl(x * C) / C; if (y > f) vy = -Math.min(6, (y - f) * 3); }   // mist settles on the ground and goes no lower: it pools in the hollows
        const sx = x - sc - ux[x] * dt / C, sy = y - vy * dt / C;   // where this cell's air was a moment ago (semi-Lagrangian)
        const xi = Math.floor(sx), yi = Math.floor(sy), fx = sx - xi, fy = sy - yi;
        if (xi < 0 || yi < 0 || xi + 1 >= gw || yi + 1 >= gh) continue;
        const i = yi * gw + xi, val = (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + gw] * (1 - fx) + a[i + gw + 1] * fx) * fy;
        if (val > 0.0005) tmp[y * gw + x] = val * fade;
      }
      for (let y = y0b - 1; y <= y1b + 1; y++) for (let x = x0b - 1; x <= x1b + 1; x++) a[y * gw + x] = 0;
      for (let y = y0b; y <= y1b; y++) for (let x = x0b; x <= x1b; x++) {   // a little spreading into the neighbours (it thins as it goes)
        const i = y * gw + x, v = tmp[i] * (1 - 4 * sp) + (tmp[i - 1] + tmp[i + 1] + tmp[i - gw] + tmp[i + gw]) * sp;
        if (v > 0.0005) { a[i] = v; any = true; if (x < nb[0]) nb[0] = x; if (y < nb[1]) nb[1] = y; if (x > nb[2]) nb[2] = x; if (y > nb[3]) nb[3] = y; }
      }
    }
    this.live = any; this.box = any ? nb : null;
  }
  /* Whole cells in a few steps of thickness, in the scene's light: never a smooth haze laid over the picture. */
  draw(g, LS) {
    if (!this.live || !this.box) return;
    const { gw } = this, [bx0, by0, bx1, by1] = this.box;
    for (const kind of KINDS) {
      const a = this.d[kind], st = shades(kind, LS, kind === "dust" && this.dustCol);
      for (let lv = 0; lv < 3; lv++) {
        g.fillStyle = st[lv];
        // (each art pixel its own step, from the field between the cells' centres: the smoke's edge ragged by single pixels,
        // never squares of the cells' size)
        for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) { const v0 = a[y * gw + x]; if (v0 <= 0.02 && !(x > 0 && a[y * gw + x - 1] > 0.12) && !(a[y * gw + x + 1] > 0.12) && !(y > 0 && a[(y - 1) * gw + x] > 0.12) && !(a[(y + 1) * gw + x] > 0.12)) continue;
          for (let sy = 0; sy < C; sy++) for (let sx = 0; sx < C; sx++) { const ox = sx ? 1 : -1, oy = sy ? 1 : -1, xn = Math.min(gw - 1, Math.max(0, x + ox)), yn = y + oy;
            const vy = yn >= 0 && yn * gw < a.length ? a[yn * gw + x] : v0, vxx = a[y * gw + xn], vd = yn >= 0 && yn * gw < a.length ? a[yn * gw + xn] : vxx;
            const v = v0 * 0.5625 + (vxx + vy) * 0.1875 + vd * 0.0625;
            if (step(v) === lv) g.fillRect(x * C + sx, y * C + sy, 1, 1); } }
      }
    }
  }
}
/* Fire that burns: a hearth's flame as a heat automaton, the way the Doom fire is made (Fabien Sanglard's
 * write-up of the PSX fire): heat fed in along the bottom row by the fuel, each cell above taking the heat of a cell below
 * it, cooled a little at random and carried a cell sideways by the wind, so tongues rise, lean, break off and die; drawn
 * through the fire's own palette (its own light: not lit). Embers fly from the hottest tips into the air and cool as they
 * ride it; the camp's light is the fire's heat, so it brightens and sinks as the flames do. Stepped fifteen times a second.
 *   new Flame(w, h, pal, seed); step(dt, fuel 0..1, wind px/s); draw(g, x, base); heat() 0..1; embers [{x, y, h}] */
class Flame {
  constructor(hw, h, pal, seed) {
    this.w = hw * 2 + 1; this.h = Math.max(6, Math.round(h)); this.pal = pal; this.c = new Float32Array(this.w * this.h); this.acc = 0; this.s = (seed >>> 0) || 1;
    this.cool = 1.1 / this.h; this.embers = []; this.cv = null; this.dirty = true;
  }
  rnd() { this.s = (this.s * 1103515245 + 12345) >>> 0; return (this.s >>> 8) / 16777216; }
  step(dt, fuel, wind) {
    this.acc += dt;
    while (this.acc >= 1 / 15) { this.acc -= 1 / 15; this.tick(fuel, wind); }
    for (const e of this.embers) { e.x += (wind * 0.8 + (this.rnd() - 0.5) * 6) * dt; e.y -= (10 + e.h * 14) * dt; e.h -= dt * 0.7; }   // riding the air up, cooling
    if (this.embers.length) this.embers = this.embers.filter((e) => e.h > 0);
  }
  tick(fuel, wind) {
    const { w, h, c } = this, pl = Math.min(0.45, Math.abs(wind) / 40), dir = Math.sign(wind);   // the wind leans it: a chance per cell to come from a cell upwind
    for (let x = 0; x < w; x++) { const f = Math.pow(Math.max(0, 1 - ((x - (w - 1) / 2) / ((w + 1) / 2)) ** 2), 1.5);
      c[(h - 1) * w + x] = fuel * f * (0.55 + 0.45 * this.rnd()); }   // the fuel along the bottom, hottest in the middle, uneven: tongues
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w; x++) {
      const r = Math.floor(this.rnd() * 3), lean = this.rnd() < pl ? dir : 0, sx = Math.min(w - 1, Math.max(0, x + r - 1 - lean));   // from a cell below, a cell either way, now and then from upwind
      c[y * w + x] = Math.max(0, c[(y + 1) * w + sx] - this.rnd() * this.cool * 2);
    }
    for (let x = 0; x < w; x++) for (let y = 0; y < h - 2; y++) if (c[y * w + x] > 0.45 && (y === 0 || c[(y - 1) * w + x] < 0.15) && this.rnd() < 0.004 * fuel) {   // a spark off a tongue's tip
      if (this.embers.length < 12) this.embers.push({ x: x - (w - 1) / 2, y: y - h, h: 0.7 + this.rnd() * 0.3 });
    }
    this.dirty = true;
  }
  heat() { let s = 0; for (const v of this.c) s += v; return s / (this.w * this.h * 0.35); }
  draw(g, x, base) {
    const { w, h, c, pal } = this;
    if (!this.cv) { this.cv = document.createElement("canvas"); this.cv.width = w; this.cv.height = h; this.img = this.cv.getContext("2d").createImageData(w, h); }
    if (this.dirty) { const d = this.img.data;
      for (let i = 0; i < w * h; i++) { const v = c[i], k = v > 0.82 ? 0 : v > 0.58 ? 1 : v > 0.34 ? 2 : v > 0.12 ? 3 : -1;
        if (k < 0) { d[i * 4 + 3] = 0; continue; } d[i * 4] = pal[k][0]; d[i * 4 + 1] = pal[k][1]; d[i * 4 + 2] = pal[k][2]; d[i * 4 + 3] = 255; }
      this.cv.getContext("2d").putImageData(this.img, 0, 0); this.dirty = false;
      // into the G-buffer as a light of its own (engine.buildDepth): its tongues, all its own light
      const gs = this.cv.gsrc || (this.cv.gsrc = { w, h, rgba: d, one: true, nrmPacked: new Uint8Array(w * h * 4), emit: new Uint8Array(w * h), mid: new Uint8Array(w * h).fill(PX.matId ? PX.matId("flame") : 0) }), nr = gs.nrmPacked; gs.spans = null;
      for (let i = 0; i < w * h; i++) { nr[i * 4] = 128; nr[i * 4 + 1] = 128; nr[i * 4 + 2] = 128; nr[i * 4 + 3] = 255; gs.emit[i] = d[i * 4 + 3] ? 255 : 0; }
      if (PX.emittersDrop) PX.emittersDrop(gs); }   // (its light, its tongues' as they are now: emit.js)
    g.drawImage(this.cv, Math.round(x - (w - 1) / 2), Math.round(base - h + 1));
    for (const e of this.embers) { const k = e.h > 0.6 ? 1 : e.h > 0.3 ? 2 : 3, c = pal[k]; g.fillStyle = PX.noteGlowStyle ? PX.noteGlowStyle("#" + c.map((v) => (v < 16 ? "0" : "") + v.toString(16)).join(""), "ember") : `rgb(${c})`; g.fillRect(Math.round(x + e.x), Math.round(base + 1 + e.y), 1, 1); }   // (each its own light)
  }
}
PX.Air = Air; PX.Flame = Flame; PX.airShades = shades; PX.airStep = step;
})(typeof self !== "undefined" ? self : globalThis);
