/* Pixel Wanderer: rhythm. The world should look a little different every time you glance at it,
 * a lot different from one day or week to the next, and still grow familiar, the way a place you
 * live in does. Variety comes from chance (events.js, the weather, the cast); familiarity comes
 * from cycles that repeat, built here from the calendar and the world's seed:
 *
 *   the week   a weekday rhythm of themes (Wednesday is market day, Friday evenings are festive,
 *              Sunday is still): each theme leans the catalog toward some kinds of things
 *   the week   a home country (where the Old Tree stands, what the painter paints)
 *   the day    a motif: one small thing that keeps turning up all day (a red kite, the cat)
 *   the week   a companion who is likelier to walk with you, and a visitor (the peddler, the
 *              painter...) whom you keep meeting
 *
 * Everything is a pure function of (seed, date), so it is the same all day on every screen. */
(function (G) {
"use strict";
const PW = G.PW;
const { Rng, strHash, NEIGHBORS, ORDER, CHARS } = PW;

// Kinds of catalog entry, by id. An id may be in more than one.
const KINDS = {
  people: ["fellow", "courier", "lantern-pilgrims", "peddler", "shepherd", "fisher", "painter", "cartographer", "kite-children",
    "woodcutter", "knight", "hermit", "masked-dancers", "sleeper", "stilt-walkers", "dragon-rider", "lost-sprite"],
  places: ["hamlet", "windmills", "treetop", "stilt-village", "mushroom-homes", "hot-spring", "watchtower", "circus", "night-market",
    "fort", "amphitheater", "monastery", "observatory", "lake-lighthouse", "bridge-town", "steam-tram", "giants-garden",
    "bell-forest", "castle-hill", "market", "watermill"],
  nature: ["hawk", "dragonflies", "puffballs", "glass-deer", "ember-salamander", "twig-sprites", "cloud-grazers", "two-headed-crow",
    "frog-choir", "moss-turtle", "cat", "rabbit-knights", "picnic", "snail-caravan", "jellies", "lantern-moths", "wisps",
    "leaf-whirl", "spore-fog", "hoarfrost"],
  sky: ["green-flash", "sun-dogs", "noctilucent", "heat-lightning", "double-rainbow", "kites", "balloons", "sky-ferry", "paper-birds",
    "moonbow", "sunshower", "cloud-sea", "fog-river", "mirage", "leviathan", "gale"],
  festival: ["ridge-lanterns", "fire-festival", "lake-lanterns", "night-market", "masked-dancers", "circus", "balloons", "kites",
    "lantern-pilgrims", "hamlet", "market", "festival-lanterns", "fireworks"],
};
const KIND_OF = {};
for (const [k, ids] of Object.entries(KINDS)) for (const id of ids) (KIND_OF[id] = KIND_OF[id] || []).push(k);

/* The week, Sunday first. lean: multipliers by kind; rare: on rare and legendary things; pace: the
 * walking speed; pieces: how often the travelers stop for a small moment; drama: stormier weather. */
const THEMES = [
  { id: "still", name: "a quiet day", lean: { people: 0.6, places: 0.7, nature: 1.3, sky: 1.2 }, pace: 0.85, pieces: 1.6 },
  { id: "road", name: "a day on the road", lean: { people: 1.6, places: 0.9 }, pace: 1.08, pieces: 0.8, company: [0.02, 0.3, 0.38, 0.22, 0.08] },
  { id: "wild", name: "a wild day", lean: { nature: 2.2, people: 0.7 }, critters: 2.5 },
  { id: "market", name: "market day", lean: { people: 1.8, places: 1.8, festival: 1.3 } },
  { id: "weather", name: "a day for weather", lean: { sky: 2.2 }, drama: true },
  { id: "festival", name: "festival day", lean: { festival: 1.6, people: 1.2 }, evening: { festival: 4 } },
  { id: "wonder", name: "a day of wonders", lean: { sky: 1.3, nature: 1.2 }, rare: 2.2 },
];

// Small things that can be the day's motif: existing catalog entries that read as "that again!"
const MOTIFS = ["cat", "kites", "hawk", "balloons", "two-headed-crow", "dragonflies", "paper-birds", "courier", "snail-caravan", "puffballs"];
/* The day's light: a small lean on the whole grade, so one day feels crisp and the next soft. */
const MOODS = [
  { id: "plain", w: 0.36 },
  { id: "golden", w: 0.16, mult: [1.08, 1.01, 0.87] },
  { id: "cool", w: 0.16, mult: [0.92, 0.98, 1.08] },
  { id: "crisp", w: 0.2, haze: 0.65 },
  { id: "soft", w: 0.08, haze: 1.2, contrast: 0.95 },
  { id: "hazy", w: 0.04, haze: 1.6, contrast: 0.9, mult: [1.02, 1.0, 0.97], pale: 0.3 },   // a washed-out day is lovely when rare
];
const VISITORS = ["peddler", "painter", "cartographer", "shepherd", "woodcutter", "fisher", "hermit", "knight"];

// the world's day runs from five in the morning to five the next (world.js), so Friday night stays Friday
const DAY_START = 5 * 3600e3, worldTime = (now) => now - DAY_START;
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
    const date = new Date(worldTime(now)), wk = weekNo(now);
    const wr = new Rng(strHash(`week:${this.seed}:${wk}`)), dr = new Rng(strHash(`day:${this.seed}:${d}`));
    const home = wr.choice(ORDER), companion = wr.choice(Object.keys(CHARS)), visitor = wr.choice(VISITORS);
    const theme = THEMES[date.getDay()];
    const mood = dr.choice(MOODS, MOODS.map((m) => m.w));
    const out = { d, theme, home, companion, visitor, motif: dr.choice(MOTIFS), mood };
    this.cache.clear(); this.cache.set(d, out);
    return out;
  }
  /* How much likelier a catalog entry is today (events.js multiplies its rate by this). */
  rate(c, w) {
    const D = this.day(w.now), th = D.theme;
    let k = 1;
    for (const kind of KIND_OF[c.id] || []) k *= (th.lean && th.lean[kind]) || 1;
    const hr = w.hour();
    if (th.evening && (hr >= 17 || hr < 5)) for (const kind of KIND_OF[c.id] || []) k *= th.evening[kind] || 1;
    if (th.rare && (c.tier === "rare" || c.tier === "legendary")) k *= th.rare;
    if (c.id === D.motif) k *= 8;
    if (c.id === D.visitor) k *= 3;
    return k;
  }
  /* Lean the scene's light by the day's mood (engine.js, after lightState). */
  grade(LS, w) {
    const m = this.day(w.now).mood;
    if (m.mult) {
      LS.mult = LS.mult.map((v, i) => v * m.mult[i]);
      for (const k of ["top", "mid", "bot"]) LS[k] = LS[k].map((v, i) => Math.min(1, v * (1 + (m.mult[i] - 1) * 0.6)));   // the sky leans too
    }
    if (m.pale) for (const k of ["top", "mid"]) LS[k] = LS[k].map((v, i) => v + (LS.bot[i] - v) * m.pale);
    if (m.haze) { LS.beta = Math.min(3, LS.beta * m.haze); LS.hazeK = 1 - Math.exp(-LS.beta); }   // (a hazier day's air: climate.js airState)
    if (m.contrast) LS.contrast = Math.min(1, LS.contrast * m.contrast);
  }
  /* The week's home country (the Old Tree's, the painter's subject). Where the travelers are is the road's: world.visitAt. */
  home(w) { return this.day(w.now).home; }
  pace(w) { return this.day(w.now).theme.pace || 1; }
  critters(w) { return this.day(w.now).theme.critters || 1; }
  castOdds(w, odds) { return this.day(w.now).theme.company || odds; }
  pieces(w) { return this.day(w.now).theme.pieces || 1; }
  drama(w) { return !!this.day(w.now).theme.drama; }
  companion(w) { return this.day(w.now).companion; }
  /* For the caption: "Wednesday · market day". */
  label(w) { const D = this.day(w.now); return new Date(worldTime(w.now)).toLocaleDateString([], { weekday: "long" }) + " · " + D.theme.name; }
  /* "This week from Emberwood, with the otter." */
  week(w) {
    const D = this.day(w.now), names = { wanderer: "the wanderer", pilgrim: "the pilgrim", fox: "the fox", golem: "the stone golem", moth: "the moth",
      shroom: "the mushroom child", otter: "the otter", lamplighter: "the lamplighter" };
    return `Home this week: ${PW.REG[D.home].name}; walking with ${names[D.companion] || "a friend"}`;
  }
}

Object.assign(PW, { Rhythm, ROAD_ODDS, RHYTHM_KINDS: KINDS, THEMES });
})(typeof self !== "undefined" ? self : this);
