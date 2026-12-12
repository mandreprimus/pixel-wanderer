/* Pixel Wanderer: falling water (TODO C4, 28 Nov: "all water should be water").
 *
 * Water that leaves a lip - a floating island's edge, a notch in a far range, a catalog's fall - is not painted: its builder marks the lip
 * (Layer.fall: x, y, width, how far it may be seen to fall, in the picture's own pixels) and it falls here, every frame,
 * by the one set of rules:
 *   - it falls under gravity from the lip, the drops reaching their terminal speed (a sheet's about 9 m/s) after a few
 *     metres: how fast that crosses the screen is the camera's (the lens: CAM.lens.size, metres a pixel at its pace) - a
 *     fall of three hundred metres seen from two kilometres creeps, as it does;
 *   - what it looks like is the water moving: a pattern of streaks carried down each column at the water's own speed (a
 *     row's phase is the time the water took to get there), so it accelerates off the lip and runs steady below;
 *   - the wind bends it: each drop eases toward the wind's speed sideways as it falls (the air aloft, life.js U);
 *   - it holds together as a sheet only so far (80-200 m, more water further) and then breaks into spray, thinning and
 *     spreading into a veil the air takes;
 *   - where it lands on the land (a far range's fall down its face: { foot: 1 }) it breaks on the rock into a foot of
 *     churn and spray thrown back up, a mist rising off it and leaning with the wind;
 *   - the climate feeds it (climate.js groundWet: full after rain, a thread in a drought) and the cold stops it (a freeze:
 *     it stands as ice, the streaks still, the spray gone).
 * Drawn after its layer's pieces, lit as the land round it is (the light's colour on a surface, the air's haze by its
 * pace), not noted in the G-buffer (a thin moving veil: no mirror, no lamp lights it).
 * The streams' falls and rapids lie flat on the ground (a step of a metre at forty metres is a row): they are the
 * ground's water (regions.js stream, water.js), their churn by the same flow (engine.cycleOverlay). */
(function (G) {
"use strict";
const PX = G.PX;
const GRAV = 9.81, VT = 9, TAU = 1.5;                     // gravity; the drops' terminal speed (m/s); how fast a drop takes up the wind (s)
/* The time water takes to fall s metres from rest (free fall, then at the terminal speed). */
const fallTime = (s) => { const s0 = VT * VT / (2 * GRAV); return s < s0 ? Math.sqrt(2 * s / GRAV) : VT / GRAV + (s - s0) / VT; };
class Falls {
  constructor(E) { this.E = E; this.list = []; this.stateAt = -1; this.st = { flow: 1, frozen: false, wind: 0 }; }
  /* A lip on screen this frame: its left (x, y) in art px, its width and the length it may be seen to fall (px), its pace.
   * o: { dir: -1 for water falling up (a wonder: the same rule turned over), still: time held (a frozen moment - water, not
   * ice), ice: frozen whatever the air }. */
  add(x, y, w, len, par, o = null) { if (x + w < -40 || x > PX.W + 40) return; this.list.push([x, y, w, len, par, o]); }
  /* What the climate does to falling water now: { flow 0.15..1, frozen, wind (m/s toward +x) }, asked a few times a minute. */
  state() {
    const E = this.E, w = E.world;
    if (E.t - this.stateAt > 5 || this.stateAt < 0) { this.stateAt = E.t;
      const wet = PX.groundWet ? PX.groundWet(w.region, w.now, w.seed) : 0.5, temp = w.temp;
      this.st.flow = Math.max(0.15, Math.min(1, 0.25 + 0.75 * wet + (w.weather === "rain" || w.weather === "storm" ? 0.3 : 0)));
      this.st.frozen = temp < -3; }
    this.st.wind = -((E.env && E.env.U) || 0) / 15 * 2;   // (the ground's wind in art px/s to m/s, twice as strong aloft; it blows toward -x)
    return this.st;
  }
  /* Every lip added since the last call, drawn (after its layer: engine.drawLayer). */
  draw(LS) {
    if (!this.list.length) return;
    if (PX.off && PX.off.has("falls")) { this.list.length = 0; return; }
    const E = this.E, g = E.g, S0 = this.state(), on = E.gbOn; E.gbOn = false;
    const lit = (c, k) => c.map((v, i) => Math.round(Math.min(255, v * Math.min(1.15, LS.mult[i]) * k)));
    for (const [x0, y0, w0, len, par, o] of this.list) {
      const S = o && o.ice ? Object.assign({}, S0, { frozen: true }) : S0, t = S.frozen || (o && o.still) ? 0 : E.t, dir = (o && o.dir) || 1;
      const mpp = PX.CAM.lens.size(par), hz = PX.CAM.lens.hazeOf(LS, par), haze = LS.haze.map((v) => v * 255);
      const tone = (c) => lit(c, 1).map((v, i) => Math.round(v + (haze[i] - v) * hz));
      const C0 = tone(S.frozen ? [206, 224, 238] : [176, 212, 240]), C1 = tone(S.frozen ? [232, 242, 250] : [222, 240, 255]), C2 = tone([240, 248, 255]);
      const flow = S.flow, wpx = o && o.wide ? w0 : Math.max(1, Math.round(w0 * (0.5 + 0.5 * flow)));   // (o.wide: a river's whole lip - its width the river's, only its water thinner when low)
      // (it holds together for about 80-200 m, more with more water - a tall fall goes to spray below that; frozen, it stands
      // as ice down a third of it)
      const SR = Math.max(0.3, Math.min(6, VT / (8 * mpp)));   // (streak phases a second: a streak ~8 px long)
      const sheet = Math.min(len, Math.round((S.frozen ? 40 : 80 + 120 * flow) / mpp)), end = S.frozen ? sheet : len;
      for (let r = 0; r < end; r++) {
        const T = fallTime((r + 0.5) * mpp), dx = S.wind * (T - TAU * (1 - Math.exp(-T / TAU))) / mpp;   // (the wind taken up as it falls)
        const out = r - sheet, y = y0 + dir * r;
        for (let k = 0; k < wpx + (out > 0 ? Math.floor(out * 0.12) : 0); k++) {
          // the streaks carried down at the water's speed, each some 8 px long at any distance (the water's time down a pixel is
          // mpp / its speed: at a fixed 6 a second a near fall's phase changed every row or two - a curtain of speckle, the
          // critic's "flat slab", 6 Dec)
          const ph = Math.floor((t - T) * SR + PX.hash01(k * 31 + x0 * 7, 81) * 3);
          const h = PX.hash2(k, ph, 82);
          let xx = x0 + k + dx, col;
          if (out <= 0) { if (S.frozen && r > sheet * (0.4 + 0.6 * PX.hash01(k, 84))) continue;   // (an icicle: its columns end raggedly)
            col = h > 0.72 ? C2 : h > 0.35 ? C1 : C0; }
          else {                                        // spray: the sheet broken into falling drops, spreading and thinning into a
            // veil that the air takes (a long fall's water reaches the ground as mist, if at all): streaks, not dots, fading
            // with the water (they ended in dotted dashes: critic 8 #25)
            const fa = Math.exp(-out / (14 + 26 * flow)); if (PX.hash2(k + r * 13, ph, 83) > fa * 0.9) continue;
            xx += (PX.hash2(k, ph, 85) - 0.5) * out * 0.3; col = C1;
            g.fillStyle = `rgba(${col},${(0.2 + 0.5 * fa).toFixed(2)})`; g.fillRect(E.snap(xx), y, 1, 2); continue; }
          g.fillStyle = `rgb(${col})`; g.fillRect(E.snap(xx), y, 1, 1);
        }
      }
      // its foot (o.foot: it lands on the land there): the water broken on the rock to white churn and spray thrown back up,
      // a mist rising off it and leaning with the wind - a dome some metres high (12 m at full flow), churning; frozen, none
      if (o && o.foot && !S.frozen && dir === 1) {
        const T = fallTime(len * mpp), dxe = S.wind * (T - TAU * (1 - Math.exp(-T / TAU))) / mpp, yf = y0 + len, cx = x0 + wpx / 2 + dxe;
        const R0 = Math.max(1.5, 12 * (0.5 + 0.5 * flow) / mpp), RH = R0 * 1.6, lean = S.wind * 0.6 / Math.max(0.5, mpp);
        for (let r = 0; r <= RH; r++) for (let k = -Math.ceil(R0); k <= Math.ceil(R0); k++) {
          const u = Math.abs(k) / R0, v = r / RH, dome = 1 - u * u - v; if (dome <= 0) continue;
          const ph = Math.floor(t * 4 + PX.hash01(k * 17 + r * 5, 86) * 4);
          if (PX.hash2(k + x0 * 3, r + ph * 7, 87) > dome * 1.1) continue;
          g.fillStyle = `rgba(${v < 0.3 ? C2 : C1},${(0.3 + 0.5 * dome).toFixed(2)})`; g.fillRect(E.snap(cx + k + lean * v), yf - r, 1, 1);
        }
      }
    }
    E.gbOn = on; this.list.length = 0;
  }
}
PX.Falls = Falls;
PX.fallTime = fallTime;
})(typeof self !== "undefined" ? self : this);
