/* Reflection: one way for every mirror in the world - lakes, streams and the sea, ice, puddles on the road, wet
 * stone, metal and glass - by its gloss. A level mirror shows what its reflected ray meets, followed through the depth:
 * the ray from the eye turned about the level plane keeps its column, so it is followed up that column a row at a time
 * (its depth at each row exact) to the first surface it passes behind beyond the mirror, else the sky where it points
 * (the sky as drawn). The colour it takes is the one that surface was lit with this frame (the G-buffer's colour: one
 * bounce - what the mirror meets keeps its own light). The level is the land's plane (camera.js CAM's grade); open water
 * lying off - the sea, a mere - lies on it at its row. (Not a screen-space planar scatter after Remi Genin, where every
 * pixel above a mirror writes itself where the mirror shows it about its foot row - and a thing nearer than the water is
 * thrown into it too.)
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
      salt: (PX.PLACES[E.world.region] || {}).glint || 1, icy: !!(E.water && E.water.icy), sky: LS.src ? LS.src.Hu.reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i] * (LS.tint ? LS.tint[i] : 1), 0) : 0, glit: this.glitter(LS, calm) };
  }
  /* The light the water glitters with (gpass glitter): the sun, or by night the moon, as a direction toward it - across
   * where the sky is painted (sky.js skyXY: the glitter lies about the sun's own reflection), across and up,
   * away or back by its azimuth - its colour (the direct light's, through the weather), and the slopes' spread by the
   * wind (Cox and Munk: sigma^2 = 0.003 + 0.00512 U, U in m/s; the water's calm stands in for U, 0-8 m/s). */
  glitter(LS, calm) {
    if (PX.off && PX.off.has("glitter")) return null;
    const U = 8 * (1 - calm);
    const gl = PX.discLights(LS, this.E.world.sun(), PX.CAM.GV);
    if (!gl.length) return null;
    gl[0].sig2 = 0.003 + 0.00512 * U;
    gl[0].wavel = 0.08 * (1 + U / 3);
    if (gl[1]) gl[0].two = gl[1];
    return gl[0];
  }
}
PX.Reflect = Reflect;
})(typeof self !== "undefined" ? self : this);
