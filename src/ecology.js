/* The animals and the passers-by: who is where, by habitat and the hour, not by a list per country: each species has
 * its needs - where it lives (the land: land.js and climate.js inputs), when it is about (by
 * day, at dusk, by night), how warm it must be - and a country holds what its land gives a home to, as often as that
 * suits it. Species answer each other: where a fox is about, the rabbits run and the songbirds go quiet (engine.js
 * spawnCritters). The people met on the road have somewhere to go: each their errand by the hour (to market in the
 * morning, home at dusk, the fields, the woods, the inn of an evening), fewer out in the rain (events.js townsfolk). */
(function (G) {
"use strict";
const PW = G.PW;
const L = (rg) => (PW.LAND && PW.LAND[rg]) || {}, C = (rg) => (PW.CLIMATE_IN && PW.CLIMATE_IN[rg]) || { warm: 0, damp: 0.55 };
const soil = (rg) => PW.soilOf ? PW.soilOf(rg) : "loam";
const woody = (rg) => ["broadleaf", "ember", "conifer"].includes(L(rg).woods);
/* Each species: home(rg) 0..1 how well the land suits it; when: "day" | "dusk" | "night" | "any" (the hours it is
 * about: dusk is dawn and dusk); warm: the least air temperature it is about in (C; the cold-blooded and the insects
 * sleep through the cold); spring: how many times likelier while the year's young are raised (flies: and while the birds
 * are passing through). */
const SPECIES = {
  sheep: { home: (rg) => L(rg).farmed >= 0.6 && L(rg).relief < 0.6 && soil(rg) === "loam" ? L(rg).farmed * 2 : 0, when: "day", warm: -15 },
  pony: { home: (rg) => soil(rg) === "peat" && L(rg).woods === "heath" ? 1 : L(rg).farmed >= 0.85 ? 0.5 : 0, when: "day", warm: -15 },
  fox: { home: (rg) => woody(rg) && !L(rg).coast && L(rg).relief < 0.8 && C(rg).warm > -8 && (L(rg).farmed > 0.15 || L(rg).dense || L(rg).ore || L(rg).woods === "ember") && soil(rg) !== "fen" ? 0.6 : 0, when: "any", warm: -20 },
  rabbit: { home: (rg) => ["loam", "peat"].includes(soil(rg)) && L(rg).relief < 0.6 && !L(rg).basin ? 0.6 : 0, when: "dusk", warm: -15, spring: 2 },
  songbird: { home: (rg) => ["broadleaf", "heath"].includes(L(rg).woods) && C(rg).warm > -5 && !L(rg).coast && soil(rg) !== "fen" ? 1 : L(rg).woods === "ember" || (L(rg).woods === "conifer" && C(rg).warm > -5) ? 0.6 : 0, when: "day", warm: -10, spring: 3, flies: true },
  owl: { home: (rg) => L(rg).woods === "ember" || (L(rg).woods === "conifer" && L(rg).dense) ? 0.8 : 0, when: "night", warm: -25 },
  heron: { home: (rg) => (PW.hasRiver && PW.hasRiver(rg)) || L(rg).basin === "marsh" ? 1 : 0, when: "day", warm: -5, spring: 1.5, flies: true },
  frog: { home: (rg) => C(rg).damp >= 0.8 && L(rg).relief <= 0.2 && !L(rg).coast ? 1 : 0, when: "dusk", warm: 8, spring: 3 },
  crane: { home: (rg) => C(rg).damp >= 0.8 && (soil(rg) === "terrace" || (PW.hasRiver && PW.hasRiver(rg))) ? 1 : 0, when: "day", warm: 0, spring: 2.5, flies: true },
  snail: { home: (rg) => soil(rg) === "mould" ? 1 : 0, when: "any", warm: 4 },
  elk: { home: (rg) => L(rg).woods === "conifer" && C(rg).warm <= -5 ? 1 : 0, when: "any", warm: -40 },
  hare: { home: (rg) => C(rg).warm <= -5 && L(rg).relief >= 0.5 && L(rg).woods !== "none" ? 2 : 0, when: "dusk", warm: -40, spring: 2 },
  goat: { home: (rg) => L(rg).relief >= 0.9 && L(rg).woods === "none" ? 1 : 0, when: "day", warm: -25 },
  flamingo: { home: (rg) => L(rg).basin === "salt" ? 1 : 0, when: "day", warm: 5 },
  crab: { home: (rg) => L(rg).coast ? 1 : 0, when: "any", warm: 2 },
  salamander: { home: (rg) => (L(rg).heat || 0) >= 0.5 ? 1 : 0, when: "any", warm: -10 },
  beetle: { home: (rg) => L(rg).ore || (C(rg).damp < 0.45 && soil(rg) === "loam") ? 0.5 : 0, when: "day", warm: 10 },
};
/* Who is about at this hour: el the sun's elevation (degrees). */
const about = (when, el) => when === "any" || (when === "day" ? el > 2 : when === "night" ? el < -6 : el > -12 && el < 10);
/* The species a country's land holds, with how well it suits each: [[kind, weight], ...] (kept: the land never changes). */
const homeMemo = new Map();
function homesOf(rg) { if (!homeMemo.has(rg)) homeMemo.set(rg, Object.entries(SPECIES).map(([k, s]) => [k, s.home(rg)]).filter(([, v]) => v > 0)); return homeMemo.get(rg); }
/* One to meet now, or null: weighted by the land, among those about at this hour and warm enough; where a fox is about,
 * no rabbit or songbird comes out. rng: the world's. */
function critterNow(w, rng, foxNear = false) {
  const el = w.sun()[0], T = w.temp, list = homesOf(w.region).filter(([k]) => { const s = SPECIES[k]; return about(s.when, el) && T >= s.warm && !(foxNear && (k === "rabbit" || k === "songbird")); });
  if (!list.length) return null;
  return rng.choice(list.map((x) => x[0]), list.map(([k, v]) => v * (SPECIES[k].spring && (PW.EV.breeding(w) || (SPECIES[k].flies && PW.EV.migrating(w))) ? SPECIES[k].spring : 1)));
}
/* How much is stirring now, about 1: most in spring, when animals pair and the birds come through, and again as they leave; least in the cold. */
const stirring = (w) => PW.EV.breeding(w) ? 2 : PW.EV.migrating(w) ? 1.5 : Math.max(0.5, Math.min(1.2, 0.6 + w.temp / 30));
/* The people met on the road, their errands by the hour (local), and how much the weather keeps them in (0 any weather
 * .. 1 only in fair): out(kind, w) - whether they are about; dir: which way they go then (+1 the way the road runs,
 * from home toward the market and the fields in the morning, back of an evening). */
const ERRANDS = {
  peddler: { hours: [8, 17], fair: 0.6, to: "market" }, courier: { hours: [6, 21], fair: 0 , to: "post" }, musician: { hours: [17, 23], fair: 0.5, to: "inn" },
  painter: { hours: [9, 17], fair: 0.9, to: "view" }, cartographer: { hours: [7, 18], fair: 0.4, to: "road" }, woodcutter: { hours: [7, 16], fair: 0.5, to: "woods" },
  stranger: { hours: [0, 24], fair: 0, to: "road" }, tealady: { hours: [10, 18], fair: 0.7, to: "inn" }, dancer: { hours: [18, 24], fair: 0.6, to: "inn" },
  child: { hours: [8, 18], fair: 0.6, to: "play" }, shepherd: { hours: [6, 19], fair: 0.3, to: "fields" }, hermit: { hours: [5, 9], fair: 0.5, to: "woods" },
};
function errand(kind, w) {
  const e = ERRANDS[kind]; if (!e) return { out: true, dir: 1 };
  const d = w.date(), h = d.getHours() + d.getMinutes() / 60, wet = ["rain", "storm", "snow"].includes(w.weather) ? 1 : w.weather === "fog" ? 0.4 : 0;
  const out = h >= e.hours[0] && h < e.hours[1] && !(wet && PW.hash01(Math.floor(w.now / 600e3), kind.length * 31) < e.fair * wet);
  return { out, dir: h < (e.hours[0] + e.hours[1]) / 2 ? 1 : -1, to: e.to };
}
Object.assign(PW, { SPECIES, homesOf, critterNow, stirring, ERRANDS, errand });
})(typeof self !== "undefined" ? self : this);
