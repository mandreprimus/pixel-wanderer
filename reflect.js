/* Reflection: one way for every mirror in the world - lakes, streams and the sea, ice, puddles on the road, wet
 * stone, metal and glass - by its gloss. A level mirror shows what its reflected ray meets, followed through the depth:
 * the ray from the eye turned about the level plane keeps its column, so it is followed up that column a row at a time
 * (its depth at each row exact) to the first surface it passes behind beyond the mirror, else the sky where it points
 * (the sky as drawn). The colour it takes is the one that surface was lit with this frame (the G-buffer's colour: one
 * bounce - what the mirror meets keeps its own light). The level is the land's plane (camera.js CAM's grade); open water
 * lying off - the sea, a mere - lies on it at its row. (Until 28 Nov a screen-space planar scatter after Remi Genin: every
 * pixel above a mirror wrote itself where the mirror shows it about its foot row - and a thing nearer than the water was
 * thrown into it too, the critic's ladders.)
 *
 * Read through the one wave field's slope (water.js): a ring or a ruffle bends the picture sideways a pixel or two;
 * liquid water tips each row a little (a light in it drawn out into a broken streak: Kingdom, Sword & Sworcery), ruffled
 * water tips some rows far enough to catch the sky from higher up, and rain breaks it in short dashes. How much each
 * mirror gives: its gloss by Fresnel at the look's angle, less when ruffled; laid over what is drawn by the graphics
 * chip's own blend (the water's own colour under it, never read back). Upright gloss (a window, a metal sign) mirrors what
 * is behind the camera: the dome, a small picture round the camera made from the frame (gpass FS_ENV). The pass itself is a shader (gpass.js ground); here only what the processor decides. */
(function (G) {
"use strict";
const PX = G.PX;
class Reflect {
  constructor(E) { this.E = E; }
  /* What the chip's pass needs (gpass.ground: the same arithmetic, there), or null when the mirrors are off. */
  chipArgs(LS) {
    if (PX.off && PX.off.has("reflect")) return null;
    const E = this.E, calm = E.water ? E.water.calmNow() : 0.5;
    return { wg: Math.round((LS.wet || 0) * PX.GLOSS.wet), rain: ["rain", "storm"].includes(E.world.weather) ? Math.floor(E.t * 3) : -1, beat: (E.t * 1.6) % 2100, rough: 1 - calm, calm,
      salt: (PX.PLACES[E.world.region] || {}).glint || 1, icy: !!(E.water && E.water.icy), glit: this.glitter(LS, calm), glb: (E.t * 3) % 2100 };
  }
  /* The light the water glitters with (gpass glitter): the sun, or by night the moon, as a direction toward it - across
   * by its side as the sky is painted (sky.js skyXY: the glitter lies under the sun drawn there), up by its true height,
   * away or back by its azimuth - its colour (the direct light's, through the weather), and the slopes' spread by the
   * wind (Cox and Munk: sigma^2 = 0.003 + 0.00512 U, U in m/s; the water's calm stands in for U, 0-8 m/s). */
  glitter(LS, calm) {
    if (PX.off && PX.off.has("glitter")) return null;
    const w = this.E.world, [sel, saz] = w.sun(), clear = { clear: 1, fog: 0.2, overcast: 0.15, rain: 0.1, snow: 0.1, storm: 0 }[w.weather] ?? 1;
    const k = clear * (LS.canopy ? 0.3 : 1), sig2 = 0.003 + 0.00512 * 8 * (1 - calm);
    const of = (el, az, col) => { if (k < 0.15 || col.every((v) => v * k < 0.08)) return null;
      const [xs] = PX.skyXY(el, az), phi = Math.atan((xs - PX.W / 2) / PX.CAM.F), e = el * Math.PI / 180, ahead = Math.cos(az * Math.PI / 180) <= 0 ? 1 : -1;
      return { v: [Math.sin(phi) * Math.cos(e), Math.sin(e), Math.cos(phi) * Math.cos(e) * ahead], c: col.map((v) => Math.min(1, v * (0.6 + 0.4 * k))), sig2 }; };
    if (sel > 0) return of(sel, saz, (LS.light || [1, 1, 1]).map((v) => Math.min(1, v) * Math.min(1, (sel + 2) / 10)));
    if (LS.night <= 0.5) return null;
    // by night each moon up its own glint (TODO D1): its colour, by its phase and brightness against the full moon - the rose
    // moon's a small rose one beside the moon's path; the second rides along as g.two (gpass SUNV2)
    const ms = (this.E.moonsNow || []).filter((m) => m.el > 2).map((m) => ({ m, b: m.illum * (m.k ?? 1) })).sort((a, b) => b.b - a.b);
    const gl = ms.map(({ m, b }) => { const h = m.col.map((v) => v / 255), mx = Math.max(...h); return of(m.el, m.az, h.map((v) => v / mx * 0.75 * Math.min(1, b * 1.4))); }).filter(Boolean);
    if (!gl.length) return null;
    if (gl[1]) gl[0].two = gl[1];
    return gl[0];
  }
}
PX.Reflect = Reflect;
})(typeof self !== "undefined" ? self : this);
