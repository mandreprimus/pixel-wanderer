/* Pixel Wanderer: rhythm. The world should look a little different every time you glance at it,
 * a lot different from one day or week to the next, and still grow familiar, the way a place you
 * live in does. Variety comes from chance (events.js, the weather, the cast); what is likelier now than at
 * another time is likelier for a reason in the world:
 *
 *   the people    a country's own holidays and market days (catalog-customs.js): crowds, lanterns, company on the road
 *   the season    animals by the time of year and the warmth (ecology.js stirring)
 *   the weather   fewer out on the road in the wet
 *
 * and a little of it is familiar by chance:
 *
 *   the week   a home country (where the Old Tree stands, what the painter paints), a companion who is likelier
 *              to walk with you, and a visitor (the peddler, the painter...) whom you keep meeting
 *   the day    a motif: one small thing that keeps turning up all day (a red kite, the cat)
 *
 * Everything is a pure function of (seed, date), so it is the same all day on every screen. */
(function (G) {
"use strict";
const PW = G.PW;
const { Rng, strHash, NEIGHBORS, ORDER, CHARS } = PW;

// Kinds of catalog entry, by id, whose likelihood the world moves (rate). An id may be in more than one.
const KINDS = {
  people: ["fellow", "courier", "lantern-pilgrims", "peddler", "shepherd", "fisher", "painter", "cartographer", "kite-children",
    "woodcutter", "knight", "hermit", "sleeper", "stilt-walkers", "picnic"],
  nature: ["hawk", "dragonflies", "puffballs", "glass-deer", "twig-sprites", "cloud-grazers", "two-headed-crow",
    "frog-choir", "moss-turtle", "rabbit-knights", "snail-caravan", "lantern-moths", "paper-birds"],
  festival: ["ridge-lanterns", "fire-festival", "lake-lanterns", "night-market", "masked-dancers", "circus", "lantern-pilgrims"],
  market: ["market", "peddler"],
};
const KIND_OF = {};
for (const [k, ids] of Object.entries(KINDS)) for (const id of ids) (KIND_OF[id] = KIND_OF[id] || []).push(k);
/* How much likelier each kind is here and now, and why. */
const LIKELIER = {
  people: (w) => (["rain", "storm", "snow"].includes(w.weather) ? 0.5 : 1) * (PW.marketDay(w) ? 1.6 : 1) * (1 + 0.6 * PW.festive(w)),
  nature: (w) => PW.stirring(w),
  festival: (w) => 0.4 + 9 * PW.festive(w),
  market: (w) => PW.marketDay(w) ? 6 : 1,
};

// Small things that can be the day's motif: existing catalog entries that read as "that again!"
const MOTIFS = ["cat", "kites", "hawk", "balloons", "two-headed-crow", "dragonflies", "paper-birds", "courier", "snail-caravan", "puffballs"];
const VISITORS = ["peddler", "painter", "cartographer", "shepherd", "woodcutter", "fisher", "hermit", "knight"];

// the world's day runs from when the travelers wake to when they wake next (world.js), so Friday night stays Friday
const DAY_HOUR = 6, DAY_START = DAY_HOUR * 3600e3, worldTime = (now) => now - DAY_START;
const dayNo = (now) => PW.dayOrdinal(worldTime(now));
const weekNo = (now) => Math.floor((dayNo(now) + 4) / 7);      // weeks start on Sunday

/* The road from each country to its neighbours, as odds (an equal chance of seeing any area at any
 * particular time). A walk that takes each border equally often spends longest in the countries with the most
 * borders (Greenmere 8, Skyreach 3). So the borders are weighted - one weight per country, a border's odds the
 * product of its two ends', scaled until every country's odds sum to one (Sinkhorn's iteration) - which makes the
 * walk's table symmetric: every country is then entered exactly as often as every other, at any hour. */
const ROAD_ODDS = (() => {
  let d = ORDER.map(() => 1);
  for (let it = 0; it < 400; it++) d = ORDER.map((a, i) => Math.sqrt(d[i] / NEIGHBORS[a].reduce((s, b) => s + d[ORDER.indexOf(b)], 0)));
  const out = {};
  ORDER.forEach((a, i) => { const row = NEIGHBORS[a].map((b) => d[i] * d[ORDER.indexOf(b)]), s = row.reduce((x, y) => x + y, 0); out[a] = row.map((v) => v / s); });
  return out;
})();

class Rhythm {
  constructor(seed) { this.seed = seed; this.cache = new Map(); }
  /* Everything about one day, made once. */
  day(now) {
    const d = dayNo(now);
    if (this.cache.has(d)) return this.cache.get(d);
    const wk = weekNo(now);
    const wr = new Rng(strHash(`week:${this.seed}:${wk}`)), dr = new Rng(strHash(`day:${this.seed}:${d}`));
    const home = wr.choice(ORDER), companion = wr.choice(Object.keys(CHARS)), visitor = wr.choice(VISITORS);
    const out = { d, home, companion, visitor, motif: dr.choice(MOTIFS) };
    this.cache.clear(); this.cache.set(d, out);
    return out;
  }
  /* How much likelier a catalog entry is today (events.js multiplies its rate by this). */
  rate(c, w) {
    const D = this.day(w.now);
    let k = 1;
    for (const kind of KIND_OF[c.id] || []) k *= LIKELIER[kind](w);
    if (c.id === D.motif) k *= 8;
    if (c.id === D.visitor) k *= 3;
    return k;
  }
  /* The week's home country (the Old Tree's, the painter's subject). Where the travelers are is the road's: world.visitAt. */
  home(w) { return this.day(w.now).home; }
  /* Company on the road: more when the people here have somewhere to be going. */
  castOdds(w, odds) { return PW.marketDay(w) || PW.festive(w) === 1 ? [0.02, 0.3, 0.38, 0.22, 0.08] : odds; }
  companion(w) { return this.day(w.now).companion; }
  /* For the caption: "Wednesday · market day", where the people here have one. */
  label(w) { const here = PW.festive(w) === 1 ? " · a festival" : PW.marketDay(w) ? " · market day" : "";
    return new Date(worldTime(w.now)).toLocaleDateString([], { weekday: "long" }) + here; }
  /* "This week from Emberwood, with the otter." */
  week(w) {
    const D = this.day(w.now), names = { wanderer: "the wanderer", pilgrim: "the pilgrim", fox: "the fox", golem: "the stone golem", moth: "the moth",
      shroom: "the mushroom child", otter: "the otter", lamplighter: "the lamplighter" };
    return `Home this week: ${PW.REG[D.home].name}; walking with ${names[D.companion] || "a friend"}`;
  }
}

Object.assign(PW, { Rhythm, ROAD_ODDS, RHYTHM_KINDS: KINDS, DAY_HOUR });
})(typeof self !== "undefined" ? self : this);
