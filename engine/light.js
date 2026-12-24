/* Light from everything that shines: lamps, lit windows, fires, lava, the catalog's lights - every E.light and every
 * light a piece of land lists - each a point in the world, lit into the picture by the chip (gpass.js
 * FS_PL, then lamps): its place the one camera's (PX.CAM: its screen place and its depth, the pace of the layer it is on
 * or of what is drawn there), its light thinning as the square of the distance, turned by each pixel's facing, and kept
 * off by what stands between (the depth marched toward it). (Not radiance
 * cascades: a flat 2D solve on a grid thins light only as 1/r and lights a canopy right through.)
 * A light's reach (how far its pool spreads, as the catalog and the land give it: its radius in px at its own depth,
 * shrunk with its distance and by the air between) sets its size in metres R; its light at R is the faintest step drawn.
 * What glows is not lit. The light changes no faster than its source (EASE). */
(function (G) {
"use strict";
const PX = G.PX;
const { W, H, PAR } = PX;
const EASE = 0.35;
let nearest = 0; const nearestZ = () => nearest || (nearest = Math.max(...Object.values(PAR)) * 1.05);   // (nothing drawn is nearer the eye than the nearest layer: asked once the game has said its layers)
class Light {
  constructor(E) { this.E = E; this.list = []; this.busy = false; }
  close() { this.list = []; }
  /* For the TV's ten-minute log line (wanderer.js): the lights sent last, and whether the last apply laid any. */
  note() { return `light ${this.nSent || 0} lights sent, ${this.list.length} laid, laid ${this.laid ? "yes" : "no"} k ${(this.kLast ?? 0).toFixed(2)}`; }
  /* How fast a light's place moves with the camera: its layer's pace (a light in the air: the pace of what is drawn there). */
  zOf(name, x, y) {
    if (name !== "air" && name !== "ground" && PAR[name] != null) return PAR[name];
    const q = this.E.gbAsk(), j = Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)));
    return (q && q.z(j)) || this.E.groundPar(y);
  }
  /* The frame's lights as points: [{ x, y, z (pace), R (metres), col, k, own (its holder's box), box (the screen it can
   * reach) }], each eased from its last self (found again by its place on its own layer). */
  send(batches) {
    const E = this.E, gb = E.gbAsk(), cam = E.world.camXf, C = PX.CAM;
    const dt = Math.min(1, E.t - (this.sendT ?? E.t)), ea = Math.min(1, dt / EASE), was = this.str || new Map(), str = new Map(); this.sendT = E.t;
    const byId = new Map(); for (const c of was.values()) for (const o of c) if (o.id != null) byId.set(o.id, o);
    const air = E.lsLast && E.lsLast.air, airK = air ? Math.exp(-0.28 * air.beta) : 1;   // (beta 0.2 clear: 0.95; fog 2.3: 0.52)
    const out = [];
    // a light's reach in metres is its own, wherever it stands: its size in px is as it would be drawn where the travelers
    // walk (dRef), so the same lantern lights as much ground by the road, on the near line or on a far hill - and seen
    // further off its pool is smaller on the screen, as anything is (sized in px at its own depth, a lantern on the near
    // line reached nearly twice as far as the leader's and lit whole crowns). A lit window's comes from its
    // light, its area in square metres (regions.js lampSources). A light in the open sky (a firework's burst) is sized
    // where it hangs, over the far land.
    const dRef = C.dist(E.groundPar(E.feetY));
    const add = (x, y, z, reach, col, own, sky, set, id = null, far = false, full = reach, cell = null) => {   // full: its reach once eased in   // far: a great light sized where it stands (a lava flow, a burning town: l.far), not by the road
      if (reach < 0.5) return;
      // (R: the reach in metres, 1.8 of the px's size - its light falls to nothing 1.2 R out (gpass FS_PL's window): the
      // leader's lantern spreads its pool as far as it did, ~4.7 m)
      const d = C.dist(z), R = 1.8 * reach * (sky || far ? d : dRef) / C.F, front = set && set[4] ? 1 / Math.max(0.25, 1 - set[4] / C.F) : 1, box = boxOf(x, y, z * front, R);   // (front: how much nearer its glass is than the middle of what holds it - emit.js)
      if (box) out.push({ x: cell ?? x, y, z, front, R, R0: R * full / reach, px: reach, col, k: 1, own, box, set: set || null, id, wx: x + cam * z });
    };
    for (const [name, list] of batches) for (const l of list) { const [x, y, col, rad, a, beam] = l;
      // a light in the open sky (a firework's burst, a falling star; l.sky: noted while the sky was drawn, engine) hangs over
      // the far land and lights that, as far as it truly reaches: at the sky's own depth it lit nothing (no land is that far)
      const st = name === "air" && gb ? gb.s(Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) : 1;
      const sky = !!l.sky || (name === "air" && l.z == null && !st);   // (a light that knows its own depth - a speck in the air - is where it is, whatever lies behind it)
      // (a window on a far hillside lights its own sill, not a purple pool across the mountain round it: its reach in metres
      // is its own - add's dRef); and the air between swallows it (Koschmieder, as the land's haze: exp(-beta d), over the
      // light's own reach): in fog a lantern's pool shrinks while the air round it glows (the halo, engine): the lamp affected by the misty air
      const z = sky ? PAR.far : l.z ?? this.zOf(name, x, y);
      const reach = rad * 1.1 * Math.min(1.3, a) * (beam && a > 0.8 ? 2.2 : 1) * airK, wx = x + cam * z;   // (l.z: a held light's own depth, engine.held)
      // found again as the nearest of last time's lights within a few px of where it was, on its own layer (several can share
      // a place - a bank of crystals, a seam of lava: each kept and found on its own, or the crowded ones throbbed)
      // a light that says who it is (l.id: a piece's lamp, by its place in the world) is found by that; the rest by place
      const kx = Math.round(wx / 4), ky = Math.round(y / 4), zk = Math.round(z * 50); let p = l.id != null ? byId.get(l.id) : null, pd = 36;
      if (p && p.used) p = null;
      if (!p) for (let q = 0; q < 9; q++) { const c = was.get((kx + q % 3 - 1) + "," + (ky + (q / 3 | 0) - 1) + "," + zk); if (!c) continue;
        for (const o of c) { if (o.used || o.id != null) continue;   // (a light that says who it is is found only by that: a spark passing took a lamp's place and the lamp came on again from nothing)
          const dd = (o.wx - wx) ** 2 + (o.y - y) ** 2; if (dd < pd) { pd = dd; p = o; } } }
      if (p) p.used = true;
      // a light not there last frame eases in as one gone eases out - unless it has only now come in over the screen's edge
      // (where it stood last frame, by last frame's camera, off the screen or at its rim: P2 - a bonfire kindled, a lamp
      // listed by a piece built late, came on at full in one frame)
      const camWas = this.camWas ?? cam, xWas = wx - camWas * z, inside = xWas > 8 && xWas < W - 8 && y > 8 && y < H - 8;
      const re = p == null ? (inside && this.camWas != null ? reach * ea : reach) : p.reach + (reach - p.reach) * ea, key = kx + "," + ky + "," + zk;
      if (!str.has(key)) str.set(key, []); str.get(key).push({ reach: re, wx, y, z, col, sky, set: l.set || null, id: l.id ?? null, far: !!l.far });
      add(x, y, z, re, col, l.own || null, sky, l.set || null, l.id ?? null, !!l.far, reach, l.cell ?? null);   // (cell: where it is on its bearer's own cells - the picture it is part of lies on whole ones and steps a pixel at a time, and a window's light found a cell of its own would leave its window and come back; its glow is drawn where it truly is)
    }
    for (const c of was.values()) for (const p of c) if (!p.used) {   // a light gone out (or passed off the screen): its light eased out too
      const re = p.reach * (1 - ea), x = p.wx - cam * p.z; if (re < 1 || x < -60 || x > W + 60) continue;
      const key = Math.round(p.wx / 4) + "," + Math.round(p.y / 4) + "," + Math.round(p.z * 50);
      if (!str.has(key)) str.set(key, []); str.get(key).push({ reach: re, wx: p.wx, y: p.y, z: p.z, col: p.col, sky: p.sky, set: p.set, id: p.id, far: p.far }); add(x, p.y, p.z, re, p.col, null, p.sky, p.set, p.id, p.far);
    }
    this.str = str; this.camWas = cam; this.nSent = batches.reduce((n, b) => n + b[1].length, 0);
    // every light, however many: the chip draws them all in one call, each a quad over its own pool added into one
    // picture, so what they cost is the pixels their pools cover - a glow a few pixels across costs a few pixels - not how
    // many there are.
    this.list = asOne(out); this.cut = 0;
    this.power = out.reduce((a, l) => a + (l.sky ? 0 : l.R * l.R), 0);   // (how much light all of them throw on the land: what the cloud over them has to throw back, sky.js air.town)
  }
  /* A second moon up (sky.js lightSources moon2: the rose moon beside the moon), or null: its own light from its own direction, which is as the
   * glints take it (across, up, away); its shadows as the first one's (gpass FS_RAY). */
  moon2Of(LS) {
    const m = LS && LS.src && LS.src.P && LS.src.P.moon2; if (!m || m.el <= 2 || 0.2126 * m.D[0] + 0.7152 * m.D[1] + 0.0722 * m.D[2] <= 0.002) return null;
    const ray = PX.sunLight(m.el, m.az, 1); return { v: [ray.x, -ray.y, -ray.z], c: m.D.slice() };
  }
  /* The light lit into the picture (gpass lamps). k: how much the lamps show (night). */
  apply(LS, k) {
    const E = this.E, lamps = this.list.length > 0 && k >= 0.12 && !(PX.off && PX.off.has("src-lamps"));
    this.kLast = k; this.laid = !!lamps;
    const moon2 = this.moon2Of(LS);
    this.moon2 = moon2;
    if (!lamps && !moon2) return;
    // (kk: the lamps' light in the frame's own exposed linear light, added to each cell's own colour times it)
    E.gpass.lamps({ lights: lamps ? this.list : [], lamps: !!lamps, moon2, kk: Math.min(1.4, k) * LAMP_L, lampOn: E.lampOn || 0,
      camR: PX.camDither(E.world.camX) });
  }
}
/* Lights that stand closer together than any eye could tell by what they light are one: each is as bright all over its middle quarter (FS_PL's window), so those of one colour, about one size and set in one face within
 * some two thirds of their reach of each other are summed - its light theirs together, its place the middle of them. The cells they are gathered in are the world's own, and only what says who it is (a piece
 * of the land's: it stays where it is) is gathered, so none changes its company as the road goes by. A seam of lava is a few lights, not one every few pixels. */
const FREE = [0, 0, -1, 0, 0];   // (set in nothing: it shines every way)
function asOne(L) {
  if (L.length < 2) return L; const C = PX.CAM, cells = new Map(), out = [];
  for (const l of L) { if (l.id == null || l.sky || l.own) { out.push(l); continue; }
    const size = Math.floor(Math.log2(l.R0)), c = Math.pow(2, size) / 1.4, d = C.dist(l.z), Y = C.worldOf(l.x, l.y, l.z)[1];
    const key = size + "|" + Math.floor((l.wx - W / 2) * d / C.F / c) + "|" + Math.floor(Y / c) + "|" + Math.floor(d / c) + "|" + l.col.map((v) => Math.round(v * 5)) + (l.set && l.set[3] > 0 ? "|" + l.set.slice(0, 4).map((v) => Math.round(v * 2)) : ""), g = cells.get(key); if (g) g.push(l); else cells.set(key, [l]); }
  for (const g of cells.values()) { if (g.length < 2) { out.push(g[0]); continue; }
    const R = Math.max(...g.map((l) => l.R)); let k = 0, x = 0, y = 0, z = 0, b = [W, H, 0, 0, 1e9, -1e9, 1e9, -1e9]; const col = [0, 0, 0], set = g.some((l) => l.set) ? [0, 0, 0, 0, 0] : null;
    for (const l of g) { const w = (l.R / R) ** 2; k += w; x += l.x * w; y += l.y * w; z += l.z * w; for (let i = 0; i < 3; i++) col[i] += l.col[i] * w; if (set) (l.set || FREE).forEach((v, i) => { set[i] += v * w; }); b = [Math.min(b[0], l.box[0]), Math.min(b[1], l.box[1]), Math.max(b[2], l.box[2]), Math.max(b[3], l.box[3]), Math.min(b[4], l.box[4]), Math.max(b[5], l.box[5]), Math.min(b[6], l.box[6]), Math.max(b[7], l.box[7])]; }
    out.push(Object.assign({}, g[0], { x: x / k, y: y / k, z: z / k, R, col: col.map((v) => v / k), k, box: b, set: set && set.map((v) => v / k) })); }
  return out;
}
/* The screen a light at (x, y) of pace z, R metres, can reach: its pool's box (its light falls to nothing 1.2 R out: gpass
 * FS_PL's window), clipped to the screen; null when none of it is on it. */
function boxOf(x, y, z, R) {
  const C = PX.CAM, d = C.dist(z), [X, Y] = C.worldOf(x, y, z), e = 1.2 * R, near = Math.max(d - e, C.dist(nearestZ())), far = d + e, N = 8;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, s0 = 1e9, s1 = -1e9, d0 = 1e9, d1 = -1e9; if (near >= far) return null;   // (s, d: the least and most of x + y and of x - y in it, which cut its corners: gpass lamps)
  for (let k = 0; k <= N; k++) { const Z = near + (far - near) * k / N, half = (far - near) / N, off = Math.max(0, Math.abs(Z - d) - half), r = Math.sqrt(Math.max(0, e * e - off * off)), a = C.screenOf(X - r, Y - r, Z), b = C.screenOf(X + r, Y + r, Z);   // (the ball it fills, a slice at a time from the nearest thing there is; each as wide as its slice is anywhere)
    x0 = Math.min(x0, a[0]); x1 = Math.max(x1, b[0]); y0 = Math.min(y0, b[1]); y1 = Math.max(y1, a[1]);
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, q = Math.max(b[0] - a[0], a[1] - b[1]) * 0.7072 + 2; s0 = Math.min(s0, mx + my - q); s1 = Math.max(s1, mx + my + q); d0 = Math.min(d0, mx - my - q); d1 = Math.max(d1, mx - my + q); }
  x0 = Math.max(0, Math.floor(x0) - 1); y0 = Math.max(0, Math.floor(y0) - 1); x1 = Math.min(W, Math.ceil(x1) + 1); y1 = Math.min(H, Math.ceil(y1) + 1);
  return x1 <= x0 || y1 <= y0 ? null : [x0, y0, x1, y1, s0, s1, d0, d1];
}
/* The camera's place as the lamps' dither reads it (the dither keeps to the land it lies on): taken modulo a long way
 * (98304 px, 2.4 hours of the walk), so the chip's 32-bit floats hold it to a hundredth of a pixel. */
const LAMP_L = 1.1;   // a lamp's light at its fullest (exposed linear: a night's sky light is about 0.1 of it)
PX.camDither = (camX) => ((camX % 98304) + 98304) % 98304;
PX.Light = Light; PX.lightsAsOne = asOne; PX.lightBox = boxOf;
})(typeof self !== "undefined" ? self : this);
