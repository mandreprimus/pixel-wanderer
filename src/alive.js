/* Pixel Wanderer: whoever lives on the land beside the road - the farmers in their fields and gardens, the shepherd, the animals of a herd. The land's pieces say who belongs where
 * (landscape.js, out.living); here they are drawn each frame on the ground they stand on, at its distance (engine landmesh.js), going about: a few steps, a while at what they do, and back.
 * People are out by day in dry weather, and whoever is still out as it darkens carries a lantern; animals graze, look up, wander a little, and lie still with the night. */
(function (G) {
"use strict";
const PW = G.PW, { hash01, clamp } = PW, W = PW.W, seen = new Map(), STEP = 1.13;   // (seen: who was out when they came into view - they stay so until they have gone out of it)
const sizeOf = (s) => Math.pow(STEP, Math.round(Math.log(s) / Math.log(STEP)));
/* Where one is along a short beat, t seconds on: [metres from its place, walking, which way, metres walked]. far: how far it goes; pace m/s; stay: how long it stops at each end. */
function beat(t, far, pace, stay, seed) {
  const go = far / pace, T = 2 * (go + stay), n = Math.floor(t / T + hash01(seed, 4411)), u = (t / T + hash01(seed, 4411) - n) * T;
  if (u < go) return [u * pace, true, 1, u * pace]; if (u < go + stay) return [far, false, 1, u - go];
  if (u < 2 * go + stay) return [far - (u - go - stay) * pace, true, -1, (u - go - stay) * pace]; return [0, false, -1, u - 2 * go - stay]; }
/* Their pictures, made by the builders off the page (props.js propLater): spec, all that tells one from another. */
PW.MAKERS.alive = (name, kind, seed, h, f, look, region) => {
  if (kind.startsWith("folk")) return PW.prop(name, h + 8, h + 8, (L) => PW.townsperson(L, (h + 8) >> 1, h + 5, { h, region, seed, tool: kind.slice(5) || null, f: f < 0 ? undefined : f, turn: look }), false);
  const F = PW.BEASTS[kind.slice(6)], w = Math.ceil(F.h / 15 * h * 2.6) + 4, ht = Math.ceil(F.h / 15 * h * 1.5) + 5;   // (h: for an animal, pixels a metre)
  return PW.prop(name, w, ht, (L) => PW.drawSolid(L, w >> 1, ht - 3, PW.folkModel(F, f >= 0 ? { yaw: look, f, cycle: F.cycle } : { yaw: look, graze: f === -2 }), { size: h, yaw: Math.round(look * 5) / 5, line: h > 7 ? 1 : 0, detail: 2 }), false); };
/* The picture wanted now, or the last one of the same body that is here while it is made; null until there is any. */
function picture(E, s, kind, seed, h, f, look) {
  const r = kind.startsWith("folk") ? E.world.region : "", key = `custom-alive|${kind}|${seed}|${h}|${f}|${look.toFixed(2)}|${r}`; if (PW.propLater(E, key, "alive", kind, seed, h, f, look, r)) s.key = key;
  return s.key ? [s.key, PW.propCache.get(s.key)] : null; }
/* o: { kind ("folk", "folk:TOOL", "beast:KIND"), h pixels high, sd its number, y its foot's row, key }, its root at screen x, at pace p. */
PW.alive = function (E, o, x, p, LS) {
  const w = E.world, t = E.t, m = 15 * p, folk = o.kind.startsWith("folk"); if (o.h < 3.5) return;
  let s = seen.get(o.key); if (!s || Math.abs(E.t - s.at) > 4) { const wet = ["rain", "storm", "snow"].includes(w.weather); s = { out: !folk || (LS.night < 0.35 && !wet) || hash01(o.sd, 4412) < 0.12 }; if (seen.size > 300) seen.clear(); seen.set(o.key, s); } s.at = E.t; if (!s.out) return;
  const tool = folk && o.kind.length > 5, night = LS.night > 0.6, stay = folk ? (tool ? 14 : 6) + 10 * hash01(o.sd, 4414) : night ? 200 : 9 + 16 * hash01(o.sd, 4414);
  const [d, walks, dir, went] = beat(t, folk ? 2.5 + 5 * hash01(o.sd, 4413) : 1 + 3 * hash01(o.sd, 4413), folk ? 1.0 : 0.55, stay, o.sd), X = x + d * m; if (X < -30 || X > W + 30) return;
  let pic; if (folk) { const h = Math.max(4, Math.round(o.h)); pic = picture(E, s, o.kind, o.sd % 24, h, walks ? Math.floor(went * m / (h / 24)) % 10 : -1, walks ? 0.82 : tool ? (Math.sin(went * 1.9 + o.sd) > 0 ? 0.35 : 0.85) : 0.62); }
  else { const kind = o.kind.slice(6), F = PW.BEASTS[kind], size = +sizeOf(o.h / (F.h / 15)).toFixed(3), down = !walks && Math.floor(went / 5 + hash01(o.sd, 4415) * 3) % 3 !== 0;
    pic = picture(E, s, o.kind, 0, size, walks ? Math.floor(went * m / (size / 15)) % F.cycle : down ? -2 : -1, walks ? 1.15 : 0.8 + 0.3 * Math.round(2 * hash01(o.sd, 2209))); }
  if (!pic || !pic[1]) return;
  PW.EV.stand(E, pic[0], pic[1], X, o.y + 1, LS, dir < 0, p);
  if (folk && E.lampOn > 0.3) E.emit(E.snap(X + dir * o.h * 0.22), o.y - Math.round(o.h * 0.35), 1, 1, [255, 200, 120], 0.8 * E.lampOn, p, "lantern");
};
})(typeof self !== "undefined" ? self : this);
