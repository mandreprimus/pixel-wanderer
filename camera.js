/* The one camera and its lens (ENGINE.md decision 2; made by PX.setup's camera, PX.CAM). Until H1 (29 Nov) it was
 * Pixel Wanderer's (regions.js); the numbers are still the project's, given to PX.makeCamera.
 *
 * The camera: the pinhole the parallax always implied. A thing's parallax (its pace) is how near it is: its distance
 * d = D0 / pace, D0 the path's (where the feet are, pace 1). The eye sits HC above the path, looking level: the horizon
 * (eye level) is the sky's, row HOR. The ground's rows (engine groundPar, linear in the row) vanish at row GV, above the
 * horizon: the land rises gently away from the path (a grade of (HOR - GV) / F) - as one camera, the two horizons agree.
 * World x in metres along the road (camera px * D0 / F at the path's pace). worldOf(x, y, par, camX) -> [X, Y, Z]
 * (metres: along, up from the path, away from the eye); screenOf the inverse. The one way anything turns a pixel into a
 * place (check 37: nothing else turns a parallax into metres).
 *
 * The lens: the parallax is the scroll, and the scroll is the art's - true optics would leave the far land all but
 * still. So the lens is a pinhole out to the near layer and compresses depth beyond it: the scroll's pace a power of true
 * distance, p = p_near (d / d_near)^-g, g fitted so the farthest layer's pace stands at farM metres. The parallax gives a
 * true distance (dOf), the true distance its air (air: the depth of air the haze reads, by the log of the distance
 * between the project's points) and from those the haze (hazeOf). The world's own space (worldOf, the light, the water)
 * stays the parallax's: the diorama the scroll shows; dOf is for what depends on true distance (the air, sizes, focus).
 *
 *   PX.makeCamera({ F, D0, horizon, feet, groundTop, pace: { near, feet, far }, farM, air(lens) -> [[metres, air], ...] })
 *     F the focal length in art px; D0 the path's distance (m); horizon, feet, groundTop: the rows of eye level, of the
 *     feet, and where the ground plane begins (the near layer's foot); pace: the near layer's, the feet's, the farthest
 *     layer's; air: the air's points by true distance, near to far (given the lens's dOf, dNear, dFar). */
(function (G) {
"use strict";
const PX = G.PX;
PX.makeCamera = function (o) {
  const { F, D0 } = o, HOR = o.horizon, FEET = o.feet, W = PX.W, a = o.groundTop, P = o.pace;
  const GV = a - P.near * (FEET - a) / (P.feet - P.near);
  const HC = (FEET - HOR) * D0 / F;
  const CAM = { F, D0, HC, HOR, GV, grade: (HOR - GV) / F,
    worldOf(x, y, par, camX = 0) { const d = D0 / Math.max(1e-4, par); return [(x - W / 2) * d / F + camX * D0 / F, HC - (y - HOR) * d / F, d]; },
    screenOf(X, Y, Z, camX = 0) { const p = D0 / Z; return [W / 2 + (X - camX * D0 / F) * F / Z, HOR + (HC - Y) * F / Z, p]; },
    groundY(Z) { return (HOR - GV) * (Z - D0) / F; },   // the land's height at distance Z (rising away: 0 at the path)
    dist(par) { return D0 / Math.max(1e-4, par); },     // a pace's distance, metres
    par(d) { return D0 / Math.max(1e-4, d); },          // the pace of a distance
    pxPerM(par) { return F * par / D0; },               // art px a metre spans at that pace
    rowAt(d) { return GV + (FEET - GV) * D0 / Math.max(1e-4, d); },   // the row the land's plane is at at distance d
    alongM(camPx) { return camPx * D0 / F; } };         // metres along the road of a camera offset in the path's px
  CAM.lens = (() => {
    const PN = P.near, DN = D0 / PN, DF = o.farM, g = Math.log(PN / P.far) / Math.log(DF / DN);
    const dOf = (p) => p >= PN ? D0 / Math.max(1e-4, p) : DN * Math.pow(PN / Math.max(1e-4, p), 1 / g);
    const parOf = (d) => d <= DN ? D0 / d : PN * Math.pow(d / DN, -g);
    const AIR = o.air({ dOf, dNear: DN, dFar: DF }).map(([d, v]) => [Math.log(d), v]);
    const air = (d) => { const l = Math.log(Math.max(1e-3, d)); if (l <= AIR[0][0]) return 0;
      for (let i = 1; i < AIR.length; i++) if (l <= AIR[i][0]) { const [l0, a0] = AIR[i - 1], [l1, a1] = AIR[i]; return a0 + (a1 - a0) * (l - l0) / (l1 - l0); }
      const [l0, a0] = AIR[AIR.length - 2], [l1, a1] = AIR[AIR.length - 1]; return Math.min(0.95, a1 + (a1 - a0) * (l - l1) / (l1 - l0)); };
    // The focus: a thin lens of the camera's view (F across the frame's W: 34 mm on a 36 mm frame at Pixel Wanderer's
    // 450 px), focused at the path (D0), at f-number N - the blur circle of a thing at pace p, in art pixels:
    // A f |d - s| / (d (s - f)) on the frame, A = f / N. coc is the one place a blur by depth would come from.
    const FL = 0.036 * F / W, coc = (p, N = 2.8, s = D0) => { const d = dOf(p); return (FL / N) * FL * Math.abs(d - s) / (d * (s - FL)) / 0.036 * W; };
    return { g, dNear: DN, dFar: DF, dOf, parOf, air, airOf: (p) => air(dOf(p)), hazeOf: (LS, p) => PX.hazeAt(LS, air(dOf(p))), coc,
      size: (p) => dOf(p) / F };                         // metres a pixel spans at that pace (true distance)
  })();
  return CAM;
};
})(typeof self !== "undefined" ? self : this);
