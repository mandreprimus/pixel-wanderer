/* Pixel Wanderer: the land as one heightfield (TODO B4). What the eye never sees but a moving camera would - the land
 * under each layer, running back to the next. The layers are cards at their distances (regions.js LAYERS, in the
 * parallax's own space: CAM.worldOf, d = D0 / pace); between and under them lies one land, its height Y (metres, up from
 * the path) over X (along the road) and Z (away from the eye), assembled from what is drawn:
 *   - from the grass at the eye to the near layer, the ground plane (CAM.groundY: the land rising gently away);
 *   - each land layer's line at its own distance: its lowest opaque row in that column, turned into a height by worldOf,
 *     but never above the row the ground begins (G0 + 1) - what lies behind the near line shows only above it, so its
 *     land lies on or under the ray through that row, hidden as the TV shows it (the far and middle ranges are drawn
 *     to the frame's bottom: their feet are hidden there);
 *   - between two lines, linear in Z (a column with no line on a layer - a gap in the near trees, a water layer with
 *     no water - takes the next line beyond).
 * Lines are made by the builders with each piece (landLine, worker.js), so the land reaches as far as the pieces do -
 * past the screen's edges, where what scrolls in is already there. The skyfar band (things hanging in the sky) and the
 * grass at the eye (fg) stand on this land, not part of it; the ground layer is the plane. Asked by the land's shadows,
 * the fog's floor, the water's flow, where rain lands, the plants' and critters' places (TODO C). */
(function (root) {
"use strict";
const PX = root.PX;
const LAND = PX.LAND_LAYERS;          // the layers whose land is a line in it, near to far
const NONE = -1, HIDDEN = -2;
/* A piece's line: per column its land's lowest row (NONE: nothing drawn there; HIDDEN: drawn to the frame's bottom), and
 * the colour there (RGBA bytes as one word: the colour the land shows at its foot). */
function landLine(c) {
  const w = c.w, h = c.h, a = c.rgba, foot = new Int16Array(w).fill(NONE), col = new Uint32Array(w);
  for (let x = 0; x < w; x++) { let y = h - 1; while (y >= 0 && a[(y * w + x) * 4 + 3] < 128) y--;
    if (y < 0) continue; foot[x] = y >= h - 1 ? HIDDEN : y; const o = (y * w + x) * 4; col[x] = (a[o] | (a[o + 1] << 8) | (a[o + 2] << 16) | (255 << 24)) >>> 0; }
  return { foot, col };
}
/* The land's height where a layer's line lies, at world X: { Y, Z, col } or null (no line there, or its piece not built).
 * piece(layer, k) -> the built piece (with .line) or null. */
function lineAt(piece, layer, X, CW = 256) {
  const C = PX.CAM, par = PX.PAR[layer], Z = C.dist(par), u = PX.W / 2 + X * C.pxPerM(par), k = Math.floor(u / CW), c = piece(layer, k);
  if (!c || !c.line) return null; const x = Math.min(CW - 1, Math.max(0, Math.floor(u - k * CW))), f = c.line.foot[x];
  if (f === NONE) return null;
  // (its lowest pixel's lower edge, where it stands - never above the row the ground begins (G0 + 1): whatever lies behind
  // the near line is seen only above that row, so its land lies on or under the ray through it, hidden as the TV shows
  // it. A lowest pixel higher up is a crown's underside, an overhang, a thing in the air; a drawing run to the frame's
  // bottom hides its foot. Taken from the ground plane's grade instead (28 Nov), the land rose in front of the middle
  // layer's fields and, from crowns, in wedges over the road (pw fly). Lower than that row only where something is
  // drawn down to it: a shore, a sea cliff.)
  const Y = C.worldOf(PX.W / 2, (f === HIDDEN ? PX.G0 : Math.max(PX.G0, f)) + 1, par)[1];
  return { Y, Z, col: c.line.col[x] };
}
/* The land at (X, Z): { Y, col }. Its height above the ground plane (CAM.groundY, linear in Z) is what the lines give:
 * none at the grass at the eye, each line's own at its distance, linear between, the far line's beyond it (the land
 * goes on). null where no piece is built that would say. */
function landAt(piece, X, Z, CW = 256) {
  const C = PX.CAM, g = C.groundY; let prev = null;
  for (const L of LAND) { const l = lineAt(piece, L, X, CW); if (!l) continue;
    if (Z <= l.Z) { const z0 = prev ? prev.Z : C.dist(PX.PAR.fg), o0 = prev ? prev.Y - g(prev.Z) : 0, t = Math.max(0, Math.min(1, (Z - z0) / Math.max(1e-6, l.Z - z0)));
      return { Y: g(Z) + o0 + (l.Y - g(l.Z) - o0) * t, col: t < 0.5 && prev ? prev.col : l.col }; }
    prev = l; }
  return prev ? { Y: g(Z) + prev.Y - g(prev.Z), col: prev.col } : null;
}
Object.assign(PX, { landLine, landLineAt: lineAt, landAt });
})(typeof self !== "undefined" ? self : this);
