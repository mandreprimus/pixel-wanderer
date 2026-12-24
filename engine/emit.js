/* What a picture gives off as light: every pixel drawn as its own light (its emit level - a lamp's glass, a flame, a lit
 * window, foxfire, an ember, lava's crust) lights what is round it, by one rule, wherever it is drawn - a piece of the
 * land, a thing standing on it, a sprite, a fill drawn in a glowing colour. Nothing lists a light by hand: a lamp's light
 * is its glass's, its place the glass's place, its colour the glass's colour, its reach its light.
 *
 * Its light: a glowing surface is an area source - pi L A lumens, about 125 a square metre at a lit room's ~40 cd/m2 -
 * each pixel by its share of its own light (emit) times its colour's luminance. Its reach against the leader's lantern's
 * (about 100 lm, rad 46: light.js) by the square root of the light: a window of a third of a square metre throws its
 * light about as far as the lantern, as a lit window does on a street at night.
 * Its shape: what is all its own light (a window's panes across their glazing bars, a flame) is one source, its pixels
 * joined where they lie within 2 px of each other - the reach is a light's own (gpass FS_PL cuts each pool at 1.2 R), so
 * a window cut in pieces lit only the wall round it; what glows in part of itself (moss, caps, a crystal, a crust) is
 * spread, one source an 8 px cell. */
(function (G) {
"use strict";
const PX = G.PX;
const AREA_LM = 125, LANTERN = [100, 46];
/* reach in px of a source of n lit pixels (each weighted by its light) at mpp metres a pixel */
PX.emitReach = (n, mpp) => LANTERN[1] * mpp * Math.sqrt(AREA_LM * n / LANTERN[0]);
const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
/* how much brighter than a lit window (40 cd/m2) its material is (materials.js luminanceOf): a lantern's flame behind
 * glass fifty times, a fire's seventy-five; what is drawn glowing in a material that does not glow, as a window */
const KM = new Map();
PX.emitK = (k) => { if (k == null || k === 0 || !PX.luminanceOf) return 1; let v = KM.get(k);
  if (v === undefined) { let L = 0; try { L = PX.luminanceOf(k); } catch (e) { L = 0; } KM.set(k, v = L > 0 ? L / 40 : 1); } return v; };
const CACHE = new WeakMap();
/* A picture's sources ({ x, y, col, n, set } in its own pixels), found once and kept with it. A picture: { w|W, h|H,
 * emit (levels, 0 none), rgba or rgb + a }, and for its setting nrec/nhas (its recorded facings); one: all its light one source (a flame). */
PX.emitters = (A) => {
  if (!A || !A.emit) return null;
  let out = CACHE.get(A); if (out) return out;
  const w = A.w ?? A.W, h = A.h ?? A.H, em = A.emit, rgb = A.rgba || null, f = A.rgb || null, mid = A.mid || null;
  const alphaAt = (i) => rgb ? rgb[i * 4 + 3] / 255 : A.a ? A.a[i] : 1;
  const at = new Map(), px = [], dim = new Map();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, e = em[i]; if (!e || alphaAt(i) < 0.5) continue;
    const r = rgb ? rgb[i * 4] / 255 : f[i * 3], g = rgb ? rgb[i * 4 + 1] / 255 : f[i * 3 + 1], b = rgb ? rgb[i * 4 + 2] / 255 : f[i * 3 + 2];
    const lv = (e >= 254 ? 1 : e / 255) * lum(r, g, b) * (mid ? PX.emitK(mid[i]) : 1);
    if (lv <= 0) continue;
    if (e < 254) { const k = Math.floor(x / 8) + "," + Math.floor(y / 8);
      let c = dim.get(k); if (!c) dim.set(k, c = { n: 0, x: 0, y: 0, r: 0, g: 0, b: 0 });
      c.n += lv; c.x += (x + 0.5) * lv; c.y += (y + 0.5) * lv; c.r += r * lv; c.g += g * lv; c.b += b * lv; continue; }
    at.set(i, px.length); px.push([x, y, r, g, b, lv, e === 254]); }
  out = [];
  for (const c of dim.values()) { const m = Math.max(c.r, c.g, c.b) || 1; out.push({ x: c.x / c.n, y: c.y / c.n, col: [c.r / m, c.g / m, c.b / m], n: c.n, set: null }); }
  const up = px.map((_, k) => k), root = (k) => { while (up[k] !== k) k = up[k] = up[up[k]]; return k; };
  for (let k = 0; k < px.length; k++) { const [x, y] = px[k];
    for (let dy = 0; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { if (dy === 0 && dx <= 0) continue; const xx = x + dx, yy = y + dy;
      if (xx < 0 || xx >= w || yy >= h) continue; const j = at.get(yy * w + xx); if (j !== undefined) up[root(j)] = root(k); } }
  if (A.one) for (let k = 1; k < px.length; k++) up[root(k)] = root(0);   // (one body of light however it breaks up as drawn: a flame's tongues)
  const cells = new Map(), mz = A.modelZ || null;
  for (let k = 0; k < px.length; k++) { const [x, y, r, g, b, lv, lamp] = px[k], key = root(k); let c = cells.get(key); if (!c) cells.set(key, c = { n: 0, m: 0, x: 0, y: 0, r: 0, g: 0, b: 0, out: 0, x0: x, x1: x, y0: y, y1: y, lamp: false });
    c.n += lv; if (lamp) c.lamp = true; c.m++; c.x += x + 0.5; c.y += y + 0.5; c.r += r; c.g += g; c.b += b; c.out += mz && mz[y * w + x] ? (mz[y * w + x] - 128) / 2 : 0; c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y); }
  // what each is set in (whatever stands in front of it on the screen): the band round its glass - how much of it is
  // opaque, not glowing (a wall round a window: an opening, its light out through it; open round a flame: every way), and
  // that surface's recorded facing (gpass VS_PL: set, the facing across, up, toward the eye's depth, how far it is set in); and how far
  // before the middle of what holds it the glass stands, px (modelZ): a window shines from its wall, not from the heart of its house
  const nrec = A.nrec || null, nhas = A.nhas || null;
  const setOf = (c) => { let wall = 0, all = 0, fx = 0, fy = 0, fn = 0;
    for (let y = c.y0 - 2; y <= c.y1 + 2; y++) for (let x = c.x0 - 2; x <= c.x1 + 2; x++) {
      if (x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1) continue; if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = y * w + x; all++; if (alphaAt(i) < 0.5 || em[i] >= 254) continue; wall++;
      if (nhas && nhas[i] && y >= c.y0 && y <= c.y1) { fx += nrec[i * 2]; fy += nrec[i * 2 + 1]; fn++; } }   // (its facing from the wall beside the glass, on its own rows)
    const fr = all ? wall / all : 0, nx = fn ? fx / fn : 0, ny = fn ? fy / fn : 0, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)), t = Math.max(0, Math.min(1, (fr - 0.45) / 0.45));
    return [+nx.toFixed(3), +(-ny).toFixed(3), +(-nz).toFixed(3), +(t * t * (3 - 2 * t)).toFixed(3), +(c.out / c.m).toFixed(2)]; };
  for (const c of cells.values()) { const m = Math.max(c.r, c.g, c.b) || 1;
    out.push({ x: c.x / c.m, y: c.y / c.m, col: [c.r / m, c.g / m, c.b / m], n: c.n, set: setOf(c), lamp: c.lamp }); }
  CACHE.set(A, out); return out;
};
/* Forget a picture's sources (it was drawn again in place). */
PX.emittersDrop = (A) => { if (A) CACHE.delete(A); };
/* The lights a picture gives, at (ox, oy), mpp metres a pixel: [x, y, col, rad, beam, foot, root, kind, set] (kind
 * "lamp": its glass lit by the hour, E.lampOn; beam: a beacon's flash period, where the picture marks one - A.beams,
 * [x, y, period] - a lighthouse's lamp). */
PX.emitLights = (A, ox, oy, mpp, out, foot, ax) => {
  const S = PX.emitters(A); if (!S) return out;
  for (const s of S) { const rad = PX.emitReach(s.n, mpp); if (rad < 1) continue;
    const bm = A.beams ? A.beams.find((b) => (b[0] - s.x) ** 2 + (b[1] - s.y) ** 2 < 25) : null;
    out.push([s.x + ox, s.y + oy, s.col, Math.round(rad * 10) / 10, bm ? bm[2] : 0, foot, ax, s.lamp ? "lamp" : undefined, s.set || undefined]); }
  return out;
};
/* A rectangle drawn in a glowing colour (rgb 0..255, its share of its own light e, its material): one source of its area. */
/* the colour of the light a material gives (0..1): its own colour, as its light is drawn (a flame's, a lantern's pane) */
const COL = new Map();
PX.lightCol = (mat) => { let c = COL.get(mat); if (!c) COL.set(mat, c = PX.material(mat).colour.map((v) => v / 255)); return c; };
PX.fillReach = (w, h, rgb, mpp, e = 1, mat = null) => PX.emitReach(w * h * e * lum(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255) * PX.emitK(mat), mpp);
Object.assign(PX, { AREA_LM, LANTERN });
})(typeof self !== "undefined" ? self : this);
