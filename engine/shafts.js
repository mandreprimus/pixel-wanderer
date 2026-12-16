/* Shafts of light: one effect for every beam - the sun through a gap in the Deepwood's canopy and through a
 * break between low clouds - drawn one way. What one sees of a shaft is the sun scattered toward the eye by the dust and
 * mist in the air (GPU Gems 3 ch. 13, Kenny Mitchell): light added to whatever is behind it, never a paint. Where a beam
 * can be is where the one shadow (shadow.js) lets the sun through what blocks it: the canopy's gaps are the near layer's
 * own (each near piece lists the gaps in its crowns, regions.js canopyBand: the caster's shape), the clouds' breaks are
 * the gaps between the low clouds standing before the sun. Each beam slants away from the sun as the sun's shadows do
 * (the same direction), from its gap down to where it meets the ground, where it ends in a pool - dimmer where the shadow
 * there says the sun does not reach its pool (shadow.reach). Drawn in whole art pixels, two steps with dithered edges, in
 * the sun's colour; it breathes slowly as the leaves and the clouds move (speed versus degree).
 * (The in-scattering summed along every pixel's look on a coarse grid - the air lit wherever reach said -
 * read as a striped haze over the trunks, not as beams: so the beams are found from the gaps and drawn whole. Their
 * strength is the in-scattering's: the air's density and its phase toward the sun, draw below.) */
(function (G) {
"use strict";
const PX = G.PX;
const { W, H, G0, HORIZON } = PX;
class Shafts {
  constructor(E) { this.E = E; this.list = []; }
  /* A canopy gap seen this frame (engine.drawLayer): screen x of its left, its row, its width, its world place. */
  gap(x, y, w, wx) { this.list.push([x, y, w, wx, 0]); }
  /* The breaks between the low clouds that stand before the sun: each a beam from the cloud bases down to the far land. */
  cloudGaps(LS) {
    const E = this.E, w = E.world, sl = LS.sunL; if (!sl || LS.night > 0.3 || (PX.off && PX.off.has("cloudshafts"))) return;
    const [el, az] = LS.raw.moonSun ? [LS.raw.moonDir.el,LS.raw.moonDir.az] : w.sun(); if (el < 6 || el > 60) return;
    const [sx, sy] = PX.skyXY(el, az), C = E.clouds.clouds.filter((c) => c.depth >= 0.45 && (c.vis ?? 1) > 0.6); if (C.length < 2) return;
    const edges = C.map((c) => [c.x + c.m.ox + c.m.w * 0.15, c.x + c.m.ox + c.m.w * 0.85, Math.trunc(c.y + c.m.oy + c.m.h * 0.75)]).sort((a, b) => a[0] - b[0]), bot = Math.round(HORIZON) + 14;
    for (let j = 0; j + 1 < edges.length; j++) {
      const a = edges[j][1], b = edges[j + 1][0], base = Math.max(edges[j][2], edges[j + 1][2]), gw = b - a;
      // how much of a beam the break gives, as a weight that comes and goes with the clouds, never a threshold it pops
      // across (else beams appear and vanish whole as the clouds drift): it shows between two clouds near each
      // other, fades as the gap closes or opens wide, as the sun comes out from behind them, as their bases near the land
      const sm = (e0, e1, v) => { const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
      const wgt = sm(2, 8, gw) * (1 - sm(36, 60, gw)) * (1 - sm(W * 0.55, W * 0.8, Math.abs((a + b) / 2 - sx))) * (1 - sm(base - 6, base + 2, sy)) * (1 - sm(bot - 12, bot - 2, base));
      if (wgt <= 0.01) continue;   // a break between two clouds: a narrow one (a beam shows only between two shadows; up to 160 px of open sky was lit as one flat-topped slab hanging in the air)
      this.list.push([a, base, gw, a, 1, sx, sy, bot, wgt]);
    }
  }
  draw(LS) {
    this.cloudGaps(LS);
    const list = this.list; this.list = [];
    const E = this.E, sl = LS.sunL; if (!list.length || !sl || (PX.off && PX.off.has("shafts"))) return;
    // How bright a beam is, is the light scattered toward the eye along it : the air's
    // scattering - its haze by how humid it is, a fog's droplets, the dust a dry wind lifts (climate.js) - times the phase
    // function of that haze (Henyey-Greenstein, g 0.65: most of it scattered on forward, so beams show looking toward the
    // sun and fade with it behind; this camera looks south, the sun's azimuth against that), times the sun's strength.
    const w = E.world, cosA = -sl.z, g = 0.65;
    const hg = (c) => (1 - g * g) / Math.pow(1 + g * g - 2 * g * c, 1.5), ph = hg(cosA) / hg(0);   // (relative to a sun off to the side)
    // (the air's scattering: climate.js airState, the one air - its haze, mist, fog, dust and ash; none in clear air)
    const sigma = (LS.air ? LS.air.scat : 0.6) + (E.env && E.env.air && E.env.air.dustCol ? E.env.strength * 0.8 : 0);
    const scat = Math.min(1.6, sigma * Math.min(2.5, ph) * 0.62);
    // on the chip (gpass.js beams): each beam a quad
    const sd = E.sdFrame, k = Math.min(1, sl.k * 2.2) * scat, lean = Math.max(-0.9, Math.min(0.9, -sl.x / Math.max(0.25, -sl.y))), amb = Math.max(0.3, (LS.mult[0] + LS.mult[1] + LS.mult[2]) / 3), out = [];
    for (const [gx, gy, gw, wx, kind, sx, sy, cbot, wgt = 1] of list) {
      if (kind === 0) { const end = Math.round(E.feetY), half = Math.max(2, gw * 0.32);
        const px = Math.max(0, Math.min(W - 1, Math.round(gx + lean * (end - gy))));
        // seen only against shade: a shaft is the sun on the dust in air that is otherwise in shadow, so under a canopy it
        // stands out and in the open it is lost in the daylight all round. As much as the ground either side of its pool
        // is kept from the sun (a willow in the open marsh at noon cast a pale column that belonged to nothing)
        const side = half + 5, around = sd && end > G0 ? 1 - (E.shadow.reach(Math.max(0, px - side), Math.min(H - 1, end), 0) + E.shadow.reach(Math.min(W - 1, px + side), Math.min(H - 1, end), 0)) / 2 : 0;
        if (around < 0.05) continue;   // (faded in with the shade round it, not switched on at a threshold: below, br)
        // Integrate visibility through the shaft. reach already includes
        // clouds, terrain horizons, leaves and moving bodies at that height.
        const optical=Math.max(0,sigma*(end-gy)/H);
        let exposure=0;
        for(let j=0;j<6;j++){
          const t=(j+.5)/6, h=(end-gy)*t;
          const x=Math.max(0,Math.min(W-1,Math.round(px-lean*h)));
          exposure+=Math.exp(-optical*t)*E.shadow.reach(x,Math.min(H-1,end),h)/6;
        }
        const br = k * amb * exposure * Math.min(1, around * 1.4) * Math.min(1, (around - 0.05) / 0.2), ya = Math.max(0, gy), yb = Math.min(H - 1, end + 2), reach = half * 1.6 + 2;
        const xa = Math.min(gx, gx + lean * (yb - gy)) - reach, xb = Math.max(gx, gx + lean * (yb - gy)) + reach;
        out.push([Math.max(0, Math.floor(xa)), ya, Math.min(W, Math.ceil(xb) + 1), yb + 1, gx, gy, end, half, lean, br, 0, 0]); }
      else { const kk = Math.min(1, Math.min(1, sl.k * 1.6) * scat) * (1 - LS.night) * wgt, f = (cbot - sy) / Math.max(1, gy - sy), xs = [gx, gx + gw, sx + (gx - sx) * f, sx + (gx + gw - sx) * f];
        out.push([Math.max(0, Math.floor(Math.min(...xs)) - 1), Math.max(0, gy), Math.min(W, Math.ceil(Math.max(...xs)) + 2), Math.min(H, cbot), gx, gy, gw, cbot, sx, sy, kk, 1]); }
    }
    E.gpass.beams(out, (LS.light || [1, 0.95, 0.85]).map((v) => Math.min(1, v)), Math.floor(E.t * 0.5));
  }
}
PX.Shafts = Shafts;
})(typeof self !== "undefined" ? self : this);
