/* Pixel Wanderer: a town far off across water, drawn whole from its plan (towns.js AFAR): the harbour's vista (vistas.js). Loaded by the page and by the builders, who draw it, for it takes seconds. */
(function (root) {
"use strict";
const PW = root.PW;
/* A town's plan (towns.js) and the ground it lies on, seen across water by the one lens: from its furthest metres to its nearest, each row of land where the eye - E metres up - sees it, the houses standing among the
 * rows, smaller the further off. x0: the column straight ahead, hy: the horizon's row; flip -1: the plan turned over, left for right. Ground too steep to hold turf is rock; its last row is the shore's face. */
function planCard(L, P, { x0, hy, E, flip }, { R, seed }) {
  const lots = P.lots.slice(), F = PW.CAM.F, rowOf = (h, z) => hy + (E - h) * F / z, snow = !!R.snow, rock = [146, 138, 140], quay = [168, 160, 150], paved = [196, 186, 170], stair = [186, 178, 168], path = snow ? [206, 206, 216] : [198, 182, 142], turf = snow ? R.grass : [136, 162, 92];
  const rockAt = (q, h, z, on) => { if (on === "stair") return PW.ramp(stair, Math.floor(h / 0.5) & 1 ? 1.06 : 0.84); const b = PW.fbm2((q + z) / 6, h / 1.5, seed + 2302, 2), g = PW.fbm2((q + z) / 4, h / 3, seed + 2304, 2); return g > 0.64 ? PW.ramp(turf, 0.8) : PW.ramp(rock, b > 0.56 ? 1.1 : b < 0.4 ? 0.74 : 0.92); };   // (its beds, and what grows on its ledges)
  for (let z = P.deep; z >= P.front; z -= 0.9) { const k = F / z, k1 = F / (z - 0.9), last = z - 0.9 < P.front;
    for (let x = 0; x < L.W; x++) { const q = (x + 0.5 - x0) / k * flip, out = P.sea(q, z); if (out > 0) continue; const hi = P.hill(q, z), y = Math.round(rowOf(hi, z)), q1 = (x + 0.5 - x0) / k1 * flip, shore = last || P.sea(q1, z - 0.9) > 0, y1 = Math.round(shore ? rowOf(0, z) : rowOf(P.hill(q1, z - 0.9), z - 0.9));
      const up = (hi - P.hill(q, z - 0.9)) / 0.9, side = (P.hill(q + 0.9, z) - hi) / 0.9 * flip, steep = Math.hypot(up, side) > 1.15, on = PW.townGroundAt(P, q, z), l = Math.hypot(side, 1, up), n = PW.hash2(x >> 1, y, seed + 2301), bed = PW.fbm2(q / 5 + z / 7, hi / 1.6, seed + 2302, 2);
      const c = on === "stair" ? PW.ramp(stair, (y & 1) ? 1.06 : 0.84) : steep ? rockAt(q, hi, z) : on === "lane" ? path : on ? paved : PW.ramp(turf, 0.84 + 0.32 * bed), mat = steep || (on && on !== "lane") ? "stone" : on ? "earth" : snow ? "snow" : "grass";
      L.material(mat, () => L.faced(steep ? [-side / l * 0.7, -0.45] : [-side / l, -0.82], () => { for (let yy = Math.max(0, y); yy <= (shore || steep ? y : Math.min(y1, y + 1)) && yy < L.H; yy++) L.px(x, yy, PW.ramp(c, 0.93 + 0.14 * n)); }));
      if (!shore && y1 > y + (steep ? 0 : 1)) L.material("stone", () => L.faced([-side / l * 0.7, -0.45], () => { for (let yy = Math.max(0, y + 1); yy <= y1 && yy < L.H; yy++) L.px(x, yy, rockAt(q, E - (yy - hy) * z / F, z, on)); }));   // (the cliff between two rows: bedded by its own height, whatever row of ground it is drawn from)
      if (shore && y1 > y) L.material("stone", () => L.faced([-side / l, -0.1], () => { for (let yy = Math.max(0, y + 1); yy <= y1 && yy < L.H; yy++) L.px(x, yy, PW.ramp(on ? quay : rock, 0.72 + 0.3 * PW.hash2(x >> 1, yy, seed + 2303))); })); }
    while (lots.length && lots[0].z >= z) { const o = lots.shift(), kk = F / o.z, at = x0 + o.x * kk * flip; if (at < -30 || at > L.W + 30) continue; PW.home(L, Math.round(at), Math.round(rowOf(P.hill(o.x, o.z), o.z)) + 1, o.kind, { size: Math.round(kk * o.size * 5) / 5, yaw: o.yaw * flip, seed: o.kind === "light" ? 0 : o.seed % 16 }); }   // (this small, sixteen different houses are every house)
  }
}
PW.MAKERS.fartown = (name, plan, cell, eye, w, h, region, season, seed) => { const L = new PW.Layer(w, h), R = PW.seasonReg(region, season); L.x0 = 0; L.liveOK = true; if (R.snow) { L.snowy = true; L.snowCol = R.grass; }
  planCard(L, PW.planOf(plan, cell), eye, { R, seed }); const a = L.arrays(); if (L.smoke) a.smoke = L.smoke; return a; };
})(typeof self !== "undefined" ? self : this);
