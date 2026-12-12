/* Light from everything that shines: lamps, lit windows, fires, lava, the catalog's lights - every E.light and every
 * light a piece of land lists - each a point in the world (TODO C2, 28 Nov), lit into the picture by the chip (gpass.js
 * FS_PL, then lamps): its place the one camera's (PX.CAM: its screen place and its depth, the pace of the layer it is on
 * or of what is drawn there), its light thinning as the square of the distance, turned by each pixel's facing, and kept
 * off by what stands between (the depth marched toward it). Until 28 Nov it was carried over the picture by radiance
 * cascades (a flat 2D solve on a grid of 4 px, in three groups by depth, where light thinned only as 1/r and a canopy was
 * lit right through: git history before C2).
 * A light's reach (how far its pool spreads, as the catalog and the land give it: its radius in px at its own depth,
 * shrunk with its distance and by the air between) sets its size in metres R; its light at R is the faintest step drawn.
 * What glows is not lit. The light changes no faster than its source (EASE). */
(function (G) {
"use strict";
const PX = G.PX;
const { W, H, PAR } = PX;
const EASE = 0.35, MAXL = 160;   // (the most lights the chip is given: Cinderveil's lava ~135, a town at night ~100; 0.3 ms for 100 on the Pi)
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
    // line reached nearly twice as far as the leader's and lit whole crowns: critic 9 #5). A lit window's comes from its
    // light, its area in square metres (regions.js lampSources). A light in the open sky (a firework's burst) is sized
    // where it hangs, over the far land.
    const dRef = C.dist(E.groundPar(E.feetY));
    const add = (x, y, z, reach, col, own, sky, set, id = null, far = false) => {   // far: a great light sized where it stands (a lava flow, a burning town: l.far), not by the road
      if (reach < 0.5) return;
      // (R: the reach in metres, 1.8 of the px's size - its light falls to nothing 1.2 R out (gpass FS_PL's window): the
      // leader's lantern spreads its pool as far as it did, ~4.7 m)
      const d = C.dist(z), R = 1.8 * reach * (sky || far ? d : dRef) / C.F, box = boxOf(x, y, z, R);
      if (box) out.push({ x, y, z, R, col, k: 1, own, box, set: set || null, id, wx: x + cam * z });
    };
    for (const [name, list] of batches) for (const l of list) { const [x, y, col, rad, a, beam] = l;
      // a light in the open sky (a firework's burst, a falling star; l.sky: noted while the sky was drawn, engine) hangs over
      // the far land and lights that, as far as it truly reaches: at the sky's own depth it lit nothing (no land is that far)
      const st = name === "air" && gb ? gb.s(Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) : 1;
      const sky = !!l.sky || (name === "air" && !st);
      // (a window on a far hillside lights its own sill, not a purple pool across the mountain round it: its reach in metres
      // is its own - add's dRef); and the air between swallows it (Koschmieder, as the land's haze: exp(-beta d), over the
      // light's own reach): in fog a lantern's pool shrinks while the air round it glows (the halo, engine) - the maker, 28 Nov:
      // "the lamp affected by the misty air"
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
      add(x, y, z, re, col, l.own || null, sky, l.set || null, l.id ?? null, !!l.far);
    }
    for (const c of was.values()) for (const p of c) if (!p.used) {   // a light gone out (or passed off the screen): its light eased out too
      const re = p.reach * (1 - ea), x = p.wx - cam * p.z; if (re < 1 || x < -60 || x > W + 60) continue;
      const key = Math.round(p.wx / 4) + "," + Math.round(p.y / 4) + "," + Math.round(p.z * 50);
      if (!str.has(key)) str.set(key, []); str.get(key).push({ reach: re, wx: p.wx, y: p.y, z: p.z, col: p.col, sky: p.sky, set: p.set, id: p.id, far: p.far }); add(x, p.y, p.z, re, p.col, null, p.sky, p.set, p.id, p.far);
    }
    this.str = str; this.camWas = cam; this.nSent = batches.reduce((n, b) => n + b[1].length, 0);
    // more than the chip is given (a field of lava cracks, a town at night): the lights that reach furthest, and those
    // already chosen last frame kept unless one left out reaches half as far again - so the same ones are lit frame after
    // frame (taking the furthest-reaching afresh each frame chose a different few as they eased and scrolled: Cinderveil's
    // ground flickered, P2). (Not a budget of area: a pool's box grows and shrinks at the screen's edge, so what fits
    // changed frame to frame - the towns flickered.)
    this.list = this.choose(out);
  }
  choose(out) {
    const was = this.chosen || new Set(), keyOf = (l) => l.id ?? Math.round(l.wx / 4) + "," + Math.round(l.y / 4) + "," + Math.round(l.z * 50);
    this.cut = 0; if (out.length <= MAXL) { this.chosen = new Set(out.map(keyOf)); return out; }
    const pr = (l) => l.R / l.z * (was.has(keyOf(l)) ? 1.5 : 1), res = [], chosen = new Set();
    for (const l of out.sort((a, b) => pr(b) - pr(a)).slice(0, MAXL)) { res.push(l); chosen.add(keyOf(l)); }
    this.chosen = chosen; this.cut = out.length - res.length; return res;
  }
  /* The light lit into the picture (gpass lamps), and the one bounce. k: how much the lamps show (night). */
  apply(LS, k) {
    const E = this.E, lamps = this.list.length > 0 && k >= 0.12 && !(PX.off && PX.off.has("src-lamps")), sd = E.sdFrame, bounce = sd && sd.alpha > 0.05 && !(PX.off && PX.off.has("bounce"));
    this.kLast = k; this.laid = !!lamps;
    // a second moon up (sky.js lightSources moon2: the rose moon beside the moon): its own light from its own direction, with
    // its own shadows (gpass FS_LAMPS moon2At), the direction as the glints take it (across, up, away)
    const m2 = LS.src && LS.src.P && LS.src.P.moon2, m2L = m2 ? 0.2126 * m2.D[0] + 0.7152 * m2.D[1] + 0.0722 * m2.D[2] : 0;
    let moon2 = null;
    if (m2 && m2.el > 2 && m2L > 0.002) { const [xs] = PX.skyXY(m2.el, m2.az), phi = Math.atan((xs - W / 2) / PX.CAM.F), e = m2.el * Math.PI / 180, ahead = Math.cos(m2.az * Math.PI / 180) <= 0 ? 1 : -1;
      moon2 = { v: [Math.sin(phi) * Math.cos(e), Math.sin(e), Math.cos(phi) * Math.cos(e) * ahead], c: m2.D.slice() }; }
    this.moon2 = moon2;
    if (!lamps && !bounce && !moon2) return;
    const under = LS.under || 0;
    // (kk: the lamps' light in the frame's own exposed linear light, added to each cell's own colour times it; the bounce:
    // the sunlit ground lighting what faces it from above - the undersides of crowns, eaves, a hat's brim - with its colour)
    E.gpass.lamps({ lights: lamps ? this.list : [], lamps: !!lamps, bounce: !!bounce, moon2, kk: Math.min(1.4, k) * LAMP_L, lampOn: E.lampOn || 0,
      K: bounce ? 0.16 * Math.min(1, sd.alpha / 0.3) + 0.55 * under : 0, under, camR: PX.camDither(E.world.camX) });
  }
}
/* The screen a light at (x, y) of pace z, R metres, can reach: its pool's box (its light falls to nothing 1.2 R out: gpass
 * FS_PL's window), clipped to the screen; null when none of it is on it. */
function boxOf(x, y, z, R) {
  const C = PX.CAM, d = C.dist(z), [X, Y] = C.worldOf(x, y, z), e = 1.2 * R;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const dx of [-e, e]) for (const dy of [-e, e]) for (const dz of [-e, e]) { const Z = Math.max(0.5, d + dz), q = C.screenOf(X + dx, Y + dy, Z);
    x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
  return x1 <= x0 || y1 <= y0 ? null : [x0, y0, x1, y1];
}
/* The camera's place as the lamps' dither reads it (the dither keeps to the land it lies on): taken modulo a long way
 * (98304 px, 2.4 hours of the walk), so the chip's 32-bit floats hold it to a hundredth of a pixel. */
const LAMP_L = 1.1;   // a lamp's light at its fullest (exposed linear: a night's sky light is about 0.1 of it)
PX.camDither = (camX) => ((camX % 98304) + 98304) % 98304;
PX.Light = Light;
})(typeof self !== "undefined" ? self : this);
