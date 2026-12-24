/* Pixel Wanderer: the director. Where the road goes, who walks it, what the sky does, and what
 * happens next. A port of world.py.
 *
 * Randomness is seeded; the time of day, the sun and the moon are real (the viewer's sky: clock.js); the weather
 * is invented on purpose. The world's progress is kept in this browser's localStorage. */
(function (G) {
"use strict";
const standsIn = (kind) => !!(PW.PIECES && PW.PIECES[kind] && PW.PIECES[kind].stands);   // a moment whose prop is part of the landscape
const PW = G.PW;
const { W, REG, ORDER, NEIGHBORS, WEATHERS, WEATHER_ODDS, CHARS, Sky, worldSeason, Rng, strHash, dayOrdinal, DAY, clamp } = PW;

const CHAR_NAMES = { wanderer: "The wanderer", pilgrim: "The pilgrim", fox: "The fox", golem: "The stone golem", moth: "The moth",
  shroom: "The mushroom child", otter: "The otter", lamplighter: "The lamplighter" };
const WALK_SPEED = 13.0;                 // ground px per second (low-res)
// t.x already includes dx. Carry any flight between supports separately so
// one road pixel still advances one rig frame while the boot is planted.
function walkPath(t, dx, speed = WALK_SPEED, timed = false) {
  const flip = dx < 0, dir = flip ? -1 : 1;
  let left = Math.abs(dx);
  t.flight = 0;
  while (left > 0) {
    const { age, length } = PW.walkSupport(t.dist, t.kind);
    if (!t.airGap) {
      const rest = length - age;
      if (left < rest) { t.dist += left; break; }
      left -= rest;
      t.dist = Math.round(t.dist + rest);
      t.airGap = Math.max(0, Math.min(15, speed / 3.4) - STRIDE / 2);
      t.airSpeed = speed;
      t.airTravel = 0;
    }
    const remaining = t.airGap - t.airTravel;
    if (left < remaining) {
      t.airTravel += left;
      t.flight = 0.5 * PW.gravityAt() * t.airTravel * (t.airGap - t.airTravel) / (t.airSpeed * t.airSpeed);
      break;
    }
    left -= remaining;
    t.airGap = 0;
    if (!(t.lift > 0)) {
      const x = PW.plantedFoot(t.x - dir * left, t.dist, flip, t.kind);
      const contact=[x,PW.stepIndex(t.dist,t.kind)&1];
      if(timed)contact.push(1-left/Math.abs(dx));
      (t.contacts ||= []).push(contact);
    }
  }
}
PW.walkPath = walkPath;
// Mirror the remaining support about the ankle on a turn. Odd-length
// supports have a central frame. At the very end of one the nearest
// representable frame of the same foot can be one pixel away.
function walkCast(t,dx,speed){
  const flip=dx<0;
  if(t.walkFlip!=null && t.walkFlip!==flip && !t.airGap && !(t.lift>0)){
    const {length,age,contact}=PW.walkSupport(t.dist,t.kind);
    t.dist=t.dist-age+Math.min(length-1e-6,Math.max(0,age+2*contact));
  }
  t.walkFlip=flip;
  walkPath(t,dx,speed,true);
}
PW.walkCast=walkCast;
const STRIDE = 14.0;                     // px per walk cycle (sprites.js WALK_FRAMES frames)
// Peak nights of the major meteor showers (Star Walk's 2026 calendar); the same dates recur yearly.
const SHOWERS = [[1, 3], [1, 4], [4, 22], [4, 23], [5, 5], [5, 6], [8, 12], [8, 13], [10, 20], [10, 21], [11, 17], [11, 18],
  [12, 13], [12, 14], [12, 21], [12, 22]];
const CAST_COUNTS = [0, 1, 2, 3, 4], CAST_ODDS = [0.04, 0.58, 0.22, 0.11, 0.05];
const STATE_KEY = "wanderer-world";
const VISIT_MIN = 45, VISIT_MAX = 90;    // minutes in each region
/* The one world: the same land, weather and walk wherever and whenever it is opened - a picture taken here is of the place someone else is watching. SEED what it all grows
 * from; ROAD_FROM the moment its road is measured from. (What a player or a story leaves is each screen's own: load, save.) */
const SEED = 7, ROAD_FROM = Date.UTC(2026, 11, 1);
const sunKey = (t, dawn) => "s" + PW.dayOrdinal(t) + (dawn ? "d" : "e");   // (a sunrise's or a sunset's view place)
const WALK_EPOCH = 20758;                // the first day of the unbroken walk (a day number)
const falls = (w) => w === "rain" || w === "storm" || w === "snow";
const STEER = 3, STEER_NEW = 72 * 3600e3;   // the walk's lean toward the country left longest ago (dayVisits); one not yet seen counts as three days away
/* The travelers sleep where midnight finds them and wake at DAY_HOUR (rhythm.js), when the world's day begins: the road and the visits wait for them. */
const hourOf = (d, h) => { const u = new Date(d * DAY); return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), h).getTime(); };   // hour h of day number d, by the clock on the wall
const dayStart = (d) => hourOf(d, PW.DAY_HOUR), nightOf = (d) => hourOf(d + 1, 0), WAKING = (24 - PW.DAY_HOUR) * 3600e3;
const walkDayOf = (t) => { const d = dayOrdinal(t - PW.DAY_HOUR * 3600e3); return t < dayStart(d) ? d - 1 : t >= dayStart(d + 1) ? d + 1 : d; };
const JOURNEY_PACE = 11.5;               // ground px per second on average, the walking (13) less the stops
PW.TRANS_EDGE = 60; const TRANS_EDGE = 60;                    // a new country's edge starts this far off the right of the screen (art px)

/* Wonders: rate per hour, how long each lasts (s), and when it may happen. More come from the
 * catalog (events.js), which adds to this table. */
const EVENTS = {
  shooting: { rate: 3.0, dur: 1, when: (w) => w.night && w.weather === "clear",
    rateNow: (w) => (w.shower() ? 40 : 3) * (w.piece && w.piece.kind === "stargaze" ? 6 : 1) },
  dragon: { rate: 0.08, dur: 40, when: (w) => !w.night },
  colossus: { rate: 0.04, dur: 240, when: () => true },
  birds: { rate: 3.0, dur: 25, when: (w) => !w.night && w.weather !== "storm" && w.weather !== "rain" },
};

class Traveler {
  constructor(kind, x, state, rng) {
    this.kind = kind; this.x = x; this.state = state;
    this.pose = state === "waiting" ? "sit" : "walk";
    this.dist = rng.uniform(0, 30);
    this.flip = false;
    this.dy = rng.integers(-1, 3);
    this.prop = state === "waiting" ? "rock" : null;
  }
}
/* Christmas: the solstice to the Day. Its wreaths hang on the doors of the houses built then (landNow; homes.js doorOn). */
PW.christmas = (w) => { const d = w.date(); return d.getMonth() === 11 && d.getDate() >= 21 && d.getDate() <= 25; };

class World {
  constructor(now, pins = {}) {
    this.pins = pins;                    // region / season / weather pinned, for testing
    this.sky = new Sky();
    const st = this.load();
    this.seed = SEED;
    this.firstStart = st.firstStart ?? now;
    this.skies = Array.isArray(st.skies) ? st.skies : [];   // (how the skies lately seen were composed: the next is unlike them - clouds.js composeCloud)
    this.epoch = this.sky.worldEpoch(ROAD_FROM);
    PW.climateClock = { epoch: this.epoch, pin: pins.season ? { season: pins.season, part: pins.part } : null };   // (climate.js: the year whose temperatures these are)
    this.rhythm = new PW.Rhythm(this.seed);   // what is likelier now, and why (rhythm.js)
    // the world's day begins at five in the morning; kept with the rest, so a first look after five
    // (even if the screen was off all night) starts a new day
    this.dayNow = st.dayNow ?? dayOrdinal(now) - 1;           // never seen a day yet: today is a new one
    this.rng = new Rng([this.seed, Math.floor(now / 1000)]);
    this.now = this.opened = now;
    this.branches = st.seed === SEED && st.branches || [];   // where a player took the walk elsewhere (game.js): the clock goes on from each
    // The journey is a function of the clock, not of how long the screen has been on: opened at any
    // moment, the travelers are where they would be had it run all along (nothing runs while closed).
    this.camX = this.roadAt(now);
    this.speed = WALK_SPEED; this.targetSpeed = WALK_SPEED;
    const visit = this.visitAt(now);
    this.region = pins.region || visit.region;
    // a test pin (bench.json, preview): begin at the nearest town ahead (place: "town") - a scene to look at on the TV
    if (pins.place === "town" && PW.townSpan) { const W = PW.W, pn = PW.PAR.near;
      for (let un = this.camX * pn; un < this.camX * pn + 200000; un += 120) { const t = PW.townSpan(this.region, un + W / 2, this.seed); if (t && t.e > 0.9) { this.camX = un / pn; break; } } }
    this.prev = null;                    // [region, season] we are fading out of
    this.fade = 1.0;                     // progress of the crossfade into the current scene
    this.setVisit(visit);
    this.season = "summer";
    if (pins.weather === "shower") { pins.weather = "clear"; this.pinShower = true; }
    this.weather = pins.weather || this.weatherAt(now);
    this.weatherPrev = null; this.weatherT = 1.0;
    [this.season, this.stones] = this.seasonNow();
    this.scene = [this.region, this.landNow(this.season)];
    this.arcs = st.arcs || {};           // stories that outlast a session: the fallen star, the cairn, the stranger...
    this.cast = [];
    this.castTarget = 1;
    this.castLeft = this.rng.uniform(8, 25) * 60;
    this.addTraveler(true);
    this.piece = null;
    this.pieceLeft = this.rng.uniform(3, 7) * 60;
    this.events = {};                    // name -> seconds left; "_new_<name>" marks a fresh one for the engine
    this.nightFlags = new Map();
    this.saveLeft = 60;
    this.wind = 6.0;
    this.night = false;
    this.holdLeft = 0;                   // something on the road has stopped the travelers (a flock crossing)
    this.holdSit = false;
    this.hideParty = false;              // the travelers are indoors (the inn at night)
  }
  /* Stop the travelers for s seconds (sit: they sit down while they wait). */
  holdFor(s, sit = false) { this.holdLeft = Math.max(this.holdLeft, s); this.holdSit = sit; }
  get lead() { return this.cast.find((t) => t.state === "party"); }

  /* ---------------------------------------------------------------- persistence */
  load() { try { return JSON.parse(localStorage.getItem(STATE_KEY) || "{}") || {}; } catch (e) { return {}; } }
  save() {
    if (this.pins.bench) return;                       // a pinned speed-test scene is not the real journey
    const met = this.arcs.met || (this.arcs.met = {});
    for (const t of this.cast) if (t.state === "party" && met[t.kind]) met[t.kind].at = this.now;   // last seen: now
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify({ seed: this.seed, firstStart: this.firstStart, arcs: this.arcs, dayNow: this.dayNow, branches: this.branches, skies: this.skies.slice(-24).map((q) => q.map((v) => Math.round(v * 100) / 100)) }));   // where they are comes from the clock (and the branches a player made)
    } catch (e) { /* private window or full storage: the world simply starts afresh next time */ }
    if (this.game && PW.game) PW.game.save(this);      // a game under way keeps its own place (game.js)
  }

  /* ---------------------------------------------------------------- helpers */
  /* ---------------------------------------------------------------- the journey, by the clock */
  /* How far along the road, in ground px: the walking pace (less the stops along the way) times the time awake
   * since this world began, from a starting point of its own. */
  roadAt(t) { let off = 0; for (const b of this.branches) if (b.t <= t) off = b.off; else break; return this.roadBase(t) + off; }
  roadBase(t) { const d = walkDayOf(t), awake = (d - walkDayOf(ROAD_FROM)) * WAKING + Math.min(t, nightOf(d)) - dayStart(d);
    return (this.seed % 1000003) + JOURNEY_PACE * awake / 1000; }
  /* Seconds until they wake, or 0 when they are not sleeping. */
  sleepLeft(t = this.now) { const d = walkDayOf(t); return t >= nightOf(d) ? (dayStart(d + 1) - t) / 1000 : 0; }
  /* The rule between the clock and a player ): the clock decides while it is watched; where a
   * player takes the walk is remembered, and the clock goes on from there. A branch is that moment - the time, the country
   * the player was in, and how far along the road they stood - and the walk is the clock's walk from each branch on: the
   * visits that day run on from the branch's country (walkDay), the road from where they stood (roadAt). Branches are
   * kept for good: dropping an old one would move every day after it. */
  commitBranch() {
    const t = Math.round(this.now);
    this.branches = this.branches.filter((b) => b.t < t);
    this.branches.push({ t, region: this.region, off: this.camXf - this.roadBase(t) });
    if (this.branches.length > 5000) this.branches.shift();
    this.visitDay = null; this.dayEnds = null; this.viewPlan = null;   // the walk is worked out again from the branches
    const v = this.visitAt(t); this.setVisit(v);
    this.weatherAt(t);                                   // (the sky goes on as it is until its spell ends, then eases into the clock's: nothing switched)
    this.save();
  }
  /* Put the travelers somewhere at once (a game resumed where it was left): no walk-in, as when the world is opened. */
  relocate(region, camXf) {
    this.camXf = camXf; if (!this.pins.region) this.region = region; this.prev = null; this.fade = 1;
    [this.season, this.stones] = this.seasonNow(); this.scene = [this.region, this.landNow(this.season)];
    for (const t of this.cast) if (t.state === "party") t.x = this.anchor;
  }
  /* The visits: one unbroken walk from country to neighbouring country along the map's roads, 45-90 minutes in each,
   * drawn from the world's seed and the day, so they are the same whenever they are looked at. The walk never
   * starts over (that would be the same country at the same hour every day):
   * each day goes on from where the last one ended. At each fork the travelers lean toward the country they have been
   * away from longest (STEER: each road's odds - rhythm.js ROAD_ODDS, which keep the corners as likely as the crossroads - times the hours since they were last there, cubed), so every country comes round about
   * as often as every other within days, not only over a year. (A random walk on the roads' odds alone is even over a year
   * but wanders in one corner for days.) Each visit has an id, so things
   * can happen once per visit (a vista). */
  dayVisits(d) {
    if (this.visitDay && this.visitDay.d === d) return this.visitDay;
    const out = this.walkDay(d, this.dayEnd(d - 1), true); out.d = d;
    return (this.visitDay = out);
  }
  dayEnd(k) {                                                    // where day k ends - the country, and when each was last seen: walked on from the last day known, back to the walk's first
    const ends = this.dayEnds || (this.dayEnds = new Map());
    if (k < WALK_EPOCH) return { at: new Rng([this.seed, 78, k]).choice(ORDER), seen: {} };          // (a day before the first is its own beginning)
    let j = k; while (j >= WALK_EPOCH && !ends.has(j)) j--;
    let st = j < WALK_EPOCH ? this.dayEnd(j) : ends.get(j);
    for (j++; j <= k; j++) { const o = this.walkDay(j, st); st = { at: o.last, seen: o.seen }; ends.set(j, st); }
    return st;
  }
  /* One day of the walk (waking to waking: 23 or 25 hours when the clocks change), from the country the day before
   * ended in: its visits and where it ends. The last visit runs on through the night rather than leave one shorter
   * than the shortest: they wake where they slept. */
  walkDay(d, st, keep) {
    let at = st.at; const seen = Object.assign({}, st.seen);   // (when each country was last left, and each of its views last passed: "country/view")
    // a branch in the day cuts the visit it falls in, and the walk goes on from the branch's country; a day with
    // none is drawn exactly as it always was
    const start = dayStart(d), end = dayStart(d + 1), night = nightOf(d), visits = [], brs = this.branches.filter((b) => b.t >= start && b.t < end);
    const cuts = brs.map((b) => b.t).concat([end]);
    let t = start, i = 0; const suns = this.sunTimes(start);
    for (let s = 0; s < cuts.length; s++) {
      const stop = cuts[s], last = s === cuts.length - 1;
      for (let first = s > 0; t < stop; i++, first = false) {
        const r = new Rng(s ? [this.seed, d, i, 77, s] : [this.seed, d, i, 77]);
        let n = r.uniform(VISIT_MIN, VISIT_MAX) * 60e3;
        if (last || stop > night ? night - (t + n) < VISIT_MIN * 60e3 : t + n > stop) n = stop - t;
        at = first ? brs[s - 1].region : r.choice(NEIGHBORS[at], NEIGHBORS[at].map((b, q) => PW.ROAD_ODDS[at][q] * ((t - (seen[b] ?? t - STEER_NEW)) / 3600e3 + 1) ** STEER));
        const v = { id: d * 1000 + i, region: at, start: t, end: t + n }; if (keep) visits.push(v); this.planViews(v, suns, seen);
        t += n; seen[at] = t;
      }
    }
    return { visits, last: at, seen, start, end };
  }
  /* What each view place of a visit opens on: of its country's views - at a sunrise or a sunset, those that face it - the one passed longest ago, so that they
   * come by turns however the road runs, and no view is met twice while another waits. */
  planViews(v, suns, seen) {
    const PN = PW.PAR.near, plan = this.viewPlan || (this.viewPlan = new Map()), rg = v.region, len = PW.VISTA.len, at = (t) => this.roadAt(t) * PN + W * 0.42;
    const u0 = at(v.start), u1 = at(v.end - 1), places = [];
    for (let c = Math.floor(u0 / PW.VISTA.cell); c <= Math.floor(u1 / PW.VISTA.cell); c++) { const p = PW.vistaIn(rg, c, this.seed); if (p && p.b > u0 && p.a < u1) places.push([p.a, p.key, PW.subjectsOf(rg)]); }
    if (!PW.VISTA.none.includes(rg)) for (const [t, dawn] of suns) if (t >= v.start && t < v.end) places.push([at(t) + 26 * PN - len / 2, sunKey(t, dawn), PW.VISTA.sunKinds(rg, dawn)]);
    for (const [u, key, kinds] of places.sort((a, b) => a[0] - b[0])) { let kind = null; const last = (k) => seen[rg + "/" + k] ?? 0;
      for (const k of kinds) if (kind == null || last(k) < last(kind)) kind = k;
      if (kind != null) { seen[rg + "/" + kind] = v.start + (u - u0) / Math.max(1, u1 - u0) * (v.end - v.start); plan.set(rg + "|" + key, kind); } }
  }
  /* The view a place on the walk opens on, or null off it. (What is coming near may be tomorrow's.) */
  viewAt(rg, key, t = this.now) { const id = rg + "|" + key, d = walkDayOf(t); this.dayVisits(d); if (!(this.viewPlan && this.viewPlan.has(id))) this.dayEnd(d + 1); return this.viewPlan.get(id) ?? null; }
  visitAt(t) {
    for (const v of this.dayVisits(walkDayOf(t)).visits) if (t < v.end) return Object.assign({}, v);
  }
  setVisit(v) {
    this.visit = v.id; this.visitEnd = v.end; this.visitTotal = (v.end - v.start) / 1000;
    this.regionLeft = (v.end - this.now) / 1000;
  }
  /* The weather by the clock too: spells of 40-120 minutes within each visit, each spell's weather drawn
   * from the visit and the spell (half the time it holds on from the spell before). */
  /* The weather by the clock: the country's own (climate.js skyAt, weatherOf) - a spell's sky drawn from its odds, made
   * real by the air (rain or snow, a fog or only grey; it can change within a spell, as rain turns to snow when the evening
   * cools). In a game, the country is the player's (game.js visit). Asked of the present, it sets when to ask again and
   * the spell's sky (this.skyAt: the wind's); asked of another time (the frost asks of past hours), only answers. */
  weatherAt(t, v = this.game ? this.game.visit : this.visitAt(t)) {
    const region = this.pins.region || v.region, lean = this.rhythm ? this.weatherLean || (this.weatherLean = (tt) => { const v = this.viewWeather(tt), low = PW.unsettled(tt, this.seed); return v === 3 ? 3 + low : v || low; }) : null;
    const sp = PW.skyAt(region, t, this.seed, lean);
    if (Math.abs(t - this.now) < 5e3) { this.weatherEnd = Math.min(sp.end, t + 10 * 60e3); this.skyAt = sp.sky; this.spell = sp; }   // (within ten minutes: the air changes within a spell)
    return PW.weatherOf(region, t, this.seed, sp.sky);
  }
  /* The weather the views passed in the eight hours from t lean the sky toward (climate.js skyAt lean): 2 stormy where a
   * view's painting is a storm (the chapel on its moor); 3 fair where a sunrise or sunset view faces its sun
   * (regions.js VISTA.sky), so the sky it was painted in is mostly there to be seen. The road is the clock's (roadAt), so
   * this is too; asked once a block. */
  viewWeather(t0) { const m = this.viewMemo || (this.viewMemo = new Map()); if (m.has(t0)) return m.get(t0); let lv = 0;
    try { const t1 = t0 + 8 * 3600e3, VS = PW.VISTA.sky;
      for (let t = t0; t < t1 && lv < 2; t += 4 * 60e3) { const v = this.visitAt(t); if (!v || PW.VISTA.none.includes(v.region)) continue;
        const sp = PW.vistaSpan(v.region, this.roadAt(t) * PW.PAR.near + W * 0.42, this.seed); if (sp && (VS[this.viewAt(v.region, sp.key, t) || sp.kind] || {}).wx === "storm") lv = 2; }
      for (let d = t0 - 86400e3; d < t1 && lv < 2; d += 86400e3) for (const [t, dawn] of this.sunTimes(d)) { if (t < t0 || t >= t1 || lv === 2) continue;
        const v = this.visitAt(t); if (!v || PW.VISTA.none.includes(v.region)) continue;
        const o = VS[this.viewAt(v.region, sunKey(t, dawn), t)] || {};
        if (o.wx === "storm") lv = 2; else if (o.faces === (dawn ? "dawn" : "dusk")) lv = 3; }
    } catch (e) { lv = 0; }
    if (m.size > 64) m.clear(); m.set(t0, lv); return lv; }
  /* The air and the land now, for what depends on them (climate.js): the temperature (C, kept for half a world minute),
   * the plants' state (leaf, bloom, turn, fall, snow: the land key's, as the pieces are built), whether the year is rising
   * (from its coldest to its warmest: buds, nests, the spring's migrations) or falling. */
  get temp() { const q = Math.floor(this.now / 30e3); if (this.tempQ !== q || this.tempR !== this.region) { this.tempQ = q; this.tempR = this.region;
    this.tempV = PW.tempAt(this.region, this.now, this.seed, this.weather === "clear" ? 0.1 : 1); } return this.tempV; }
  get land() { return (PW.parseLand(this.scene[1]).ph) || { leaf: 1, bloom: 0, turn: 0, fall: 0, snow: 0 }; }
  get rising() { return PW.yearPhase(this.region, this.now) < 0.5; }
  /* The land as the climate has left it, as the key its pieces are built for (climate.js landKey): the season, the
   * trees' leaf, blossom, colour and fall, and whether snow lies - a change of it is walked into from the right as a new
   * country is (the spring creeping in a tree at a time, the snow coming in over the land). Asked a few times a minute. */
  landNow(season) {
    const q = Math.floor(this.now / 15e3); if (this.landQ === q && this.landS === season && this.landR === this.region) return this.landK;
    const snow = this.pins.weather === "snow" ? 1 : PW.snowLying(this.region, this.now, this.seed, this.weatherLean);   // (a pinned snowfall: lying)
    this.landQ = q; this.landS = season; this.landR = this.region;
    // (snow lying in the valley lies on the ranges above it too - it is colder up there: a snowed valley under bare peaks breaks
    // the world's own rule; else the freezing level by the day's mean)
    const phase = !this.pins.season && worldSeason(this.now,this.region,this.epoch);
    const mix = phase && Math.round(phase.blend*8);
    const palette = mix && mix < 8 ? ":" + phase.from + ":" + phase.next + ":" + mix : "";
    return (this.landK = PW.landKey(season, { ...PW.phenology(this.region, this.now, this.seed, this.weatherLean), feast: PW.christmas(this) }, snow, snow >= 0.5 ? 0 : PW.snowLineOf(PW.meanAt(this.region, this.now, this.seed))) + palette);
  }
  seasonNow() {
    if (this.pins.season) { this.seasonLeft = this.pins.seasonLeft ?? 10; this.seasonSince = this.pins.seasonSince ?? 10; return [this.pins.season, 3]; }
    const s = worldSeason(this.now, this.region, this.epoch);
    this.seasonLeft = s.left; this.seasonSince = s.since;      // the season's chapters: getting ready, then the festival
    return [s.season, s.cycle + 1];
  }
  addTraveler(initial = false) {
    const present = new Set(this.cast.map((t) => t.kind));
    let cands = Object.keys(CHARS).filter((k) => !present.has(k));
    if (!cands.length) cands = Object.keys(CHARS);
    const fav = this.rhythm.companion(this);             // the week's companion is likelier to join
    // old friends are likelier than strangers: each meeting makes the next a little likelier
    const met = this.arcs.met || (this.arcs.met = {});
    const weights = cands.map((k) => (CHARS[k].home.includes(this.region) ? 3 : 1) * (k === fav ? 4 : 1) * (1 + 0.35 * Math.min(4, met[k] ? met[k].n : 0)));
    let kind = this.rng.choice(cands, weights), hat = false;
    // The companion's return: one who parted ways turns up weeks later, somewhere else, in a new hat.
    const p = this.arcs.parted;
    if (!initial && p && this.now - p.at > 14 * DAY && p.region !== this.region && !present.has(p.kind)) { kind = p.kind; hat = true; delete this.arcs.parted; }
    const t = initial ? new Traveler(kind, this.camX + W * 0.42, "party", this.rng) : new Traveler(kind, this.camX + W + 40, "waiting", this.rng);
    t.hat = hat;
    if (initial) { const met = this.arcs.met || (this.arcs.met = {}); met[kind] = { n: (met[kind] ? met[kind].n : 0) + (met[kind] ? 0 : 1), at: this.now }; }
    this.cast.push(t);
  }
  /* A traveler falls in with the party. A friend not seen for days gets a word on the screen. */
  greet(t) {
    const met = this.arcs.met || (this.arcs.met = {}), m = met[t.kind], away = m ? this.now - m.at : 0;
    met[t.kind] = { n: (m ? m.n : 0) + 1, at: this.now };
    if (m && away > 3 * DAY && PW.say && !this.pins.preview) PW.say([`${CHAR_NAMES[t.kind] || "an old friend"} is back`, `met ${m.n === 1 ? "once" : m.n === 2 ? "twice" : m.n + " times"} before`], 6000);
  }
  /* The camera where it truly is: each layer, and each row of the receding ground, puts its own scroll on the screen's
   * grid once (stage.js snap, groundX). A camera rounded first and each layer's scroll rounded again on top of it stepped
   * unevenly - at 0.71 px a frame, runs of five steps then two frames still (the motion). */
  get camX() { return this.camXf; }
  set camX(v) { this.camXf = v; }
  get anchor() { return this.camXf + W * 0.42; }      // the continuous camera: the party is drawn against it
  /* The vistas whose clearing falls between near-layer positions u0 and u1: the region's own places (regions.js
   * vistaSpan) and the day's sunrise and sunset ones - put exactly where the travelers will be when the sun meets the
   * horizon (the road is a function of the clock: roadAt), if the region there opens to views. */
  vistaPlaces(u0, u1) {
    const out = [], len = PW.VISTA.len;
    for (let u = u0; u < u1; u += 120) { const t = PW.vistaSpan(this.region, u, this.seed); if (t && !out.some((o) => o.key === t.key)) out.push({ ...t, kind: this.viewAt(this.region, t.key) || t.kind }); }
    const day = PW.dayOrdinal(this.now), sv = this.sunVistaCache && this.sunVistaCache.day === day ? this.sunVistaCache : (this.sunVistaCache = { day, list: this.sunTimes() });
    for (const [t, dawn] of sv.list) {
      const un = this.roadAt(t) * PW.PAR.near + W * 0.42 + 26 * PW.PAR.near, v = this.visitAt(t);
      if (!v || v.region !== this.region || PW.VISTA.none.includes(v.region)) continue;
      const key = sunKey(t, dawn), kind = this.viewAt(v.region, key, t) || PW.VISTA.sunKinds(v.region, dawn)[0]; if (!kind) continue;
      if (un + len / 2 > u0 && un - len / 2 < u1) out.push({ a: un - len / 2, b: un + len / 2, key, seed: (day * 31 + (dawn ? 1 : 2)) >>> 0, sun: true, kind });
    }
    return out;
  }
  /* Whether a vista's place opens (decided once for each place, so the land built for it and the view drawn agree): not
   * where the region ends before it has gone by, nor so near past a border
   * that it could not be begun its whole lead ahead (engine.js beforeLayers). */
  vistaOpens(sp) {
    const m = this.vistaYes || (this.vistaYes = new Map()), id = this.region + "|" + sp.key; if (m.has(id)) return m.get(id);
    const u0 = this.camX * PW.PAR.near, past = !this.prev || sp.a - this.transCam * PW.PAR.near >= W + 60 + PW.VISTA.lead,
      ok = past && (this.regionLeft == null || this.regionLeft > (sp.a - u0) / PW.PAR.near / 11 + 1500);
    if (m.size > 500) m.clear(); m.set(id, ok); return ok;
  }
  /* Today's sunrise and sunset, when the sun stands a degree above the horizon (each [time, dawn]). */
  sunTimes(t0 = this.now) {
    const d = new Date(t0); d.setHours(0, 0, 0, 0); const out = [];
    let prev = this.sky.sun(d.getTime())[0];
    for (let m = 5; m <= 1440; m += 5) { const t = d.getTime() + m * 60000, el = this.sky.sun(t)[0];
      if (prev < 1 && el >= 1) out.push([t, true]); else if (prev >= 1 && el < 1) out.push([t, false]); prev = el; }
    return out;
  }
  /* The sun: where the real one is (the viewer's sky), except its height above the horizon. At this latitude the winter sun
   * hangs low all day and noon looked like morning (at noon it should stand near its height, as day). So the day keeps its real sunrise, sunset and twilight - below the horizon nothing changes - and
   * above it the height is scaled so that each day's noon reaches 50 degrees at least, as from a lower latitude: plainly the middle of the day,
   * and still low enough that what stands throws a shadow one sees. */
  sun() {
    const s = this.sky.sun(this.now); if (s[0] <= 0) return s;
    const noon = 90 - Math.abs(PW.LAT - PW.solarDeclination(this.now)), k = Math.max(1, 50 / Math.max(1,noon));
    const out = s.slice(); out[0] = Math.min(88, s[0] * k); return out;
  }
  date() { return new Date(this.now); }
  hour() { const d = this.date(); return d.getHours() + d.getMinutes() / 60; }
  shower() {
    const md = (ms) => { const d = new Date(ms); return [d.getMonth() + 1, d.getDate()]; };
    const a = md(this.now), b = md(this.now - 12 * 3600e3);
    return SHOWERS.some(([m, d]) => (m === a[0] && d === a[1]) || (m === b[0] && d === b[1]));
  }

  /* ---------------------------------------------------------------- update */
  update(dtReal, dtw) {
    this.now += dtw * 1000;
    if (this.game) PW.game.drive(this, dtw);           // game mode: the player walks them (game.js)
    // movement, easing into stops (a player's step answers sooner)
    this.speed += (this.targetSpeed - this.speed) * Math.min(1, dtw * (this.game ? 5 : 0.8));
    if (Math.abs(this.speed) < 0.05) this.speed = 0;
    this.camXf += this.speed * dtw;
    // scene: region and season
    this.regionLeft = this.game ? (this.game.trigger - this.camXf) / JOURNEY_PACE : (this.visitEnd - this.now) / 1000;
    if (!this.game && (this.now >= this.visitEnd || this.skipVisit)) {   // (in a game the player crosses the borders: game.js)   // the next visit, by the clock (or N in preview.html: walk on now)
      const v = this.visitAt(this.skipVisit ? this.visitEnd + 1 : this.now);
      if (this.skipVisit) { v.start = this.now; v.end = Math.max(v.end, this.now + VISIT_MIN * 60e3); }
      this.skipVisit = false;
      this.setVisit(v);
      if (!this.pins.region) this.region = v.region;
      this.weatherPrev = this.weather; this.weatherT = 0;
      this.weather = this.pins.weather || this.weatherAt(this.now);
    }
    const [season, stones] = this.seasonNow();
    const land = this.landNow(season);
    if (this.region === this.scene[0] && land !== this.scene[1]) this.scene = [this.region, land];   // (the land changed, not the country: the pieces take it as they come into view, engine.key - no walk-in)
    if (this.region !== this.scene[0]) {
      // a new country is walked into, not faded to: its edge sits just off the right of the screen
      // in every layer and comes in at that layer's pace (engine.js), the road and the trees first,
      // the far hills last. fade is how far the trees' edge has come: the sky and light follow it.
      this.prev = this.scene; this.transCam = this.camXf; this.transLag = 0;
      this.fade = 0;
      this.scene = [this.region, land];
      if (PW.game && this.region !== this.prev[0]) PW.game.visited(this.region);   // the journal's countries (game.js)
    }
    this.season = season; this.stones = stones;
    if (this.prev) {
      const d = this.camXf - this.transCam;
      this.fade = clamp(d * 0.55 / (W + TRANS_EDGE + 60), 0, 1);
      if ((d - (this.transLag || 0)) * 0.08 > W + TRANS_EDGE + 60) this.prev = null;   // the farthest layer is across too (allowing for edges that waited on their scenery)
    }
    this.dayNow = dayOrdinal(this.now);                  // (a new day begins at home: the schedule starts each day there)
    // weather
    if (this.now >= this.weatherEnd && !this.pins.weather) {
      const nw = this.weatherAt(this.now);
      if (nw !== this.weather) { this.weatherPrev = this.weather; this.weatherT = 0; this.weather = nw; }
    }
    if (this.weatherT < 1) this.weatherT = Math.min(1, this.weatherT + dtw / 90);
    if (this.weather === "storm" || this.weather === "gale") this.arcs.stormAt = this.now;   // what a storm leaves behind (catalog-story.js)
    // how hard it comes down (climate.js fallIn), eased from spell to spell; as it stops, as hard as it last was
    const hard = this.pins.weather || !this.spell ? (this.weather === "storm" ? 2 : 1) : PW.fallIn(this.spell, this.weather, this.now);
    if (hard > 0) this.fall = this.fall == null || this.sunshower() < 0.05 && this.weather === "clear" || !falls(this.weatherPrev) && this.weatherT < 0.05 ? hard : this.fall + (hard - this.fall) * Math.min(1, dtw / 40);
    this.wind = this.pins.wind != null ? this.pins.wind : this.pins.weather || !this.spell ? PW.windAt(this.region, this.now, this.seed, PW.skyOf(this.pins.weather || "clear")) : PW.windIn(this.spell, this.region, this.now, this.seed);   // (climate.js: the one wind)
    this.night = this.sun()[0] < -10;
    this.updateCast(dtw);
    this.updatePiece(dtw);
    if (this.game) this.holdLeft = 0;                    // (the player decides when they stop)
    else if (this.holdLeft > 0) { this.holdLeft -= dtw; this.targetSpeed = 0; }
    else if (!this.piece) this.targetSpeed = this.cruise || WALK_SPEED;   // cruise: the music sets the pace (life.js)
    this.updateEvents(dtw);
    this.saveLeft -= dtReal;
    if (this.saveLeft <= 0) { this.saveLeft = 60; this.save(); }
  }
  /* The northern lights as they show now (climate.js auroraAt), or null: the sun's own doing, or as a scene or a view asks for them. */
  auroraNow() { if (!("aurora" in this.events)) return null; return PW.auroraAt(this.region, this.now, this.seed, true); }
  weatherMix() { return this.weatherPrev && this.weatherT < 1 ? [this.weatherPrev, 1 - this.weatherT] : null; }
  /* What is falling and how hard, [kind, 0..1]: rain, a storm or snow builds through a change of weather and eases
   * off through the change after it, never switching on or off at once. */
  precipitation(forced = 0) {
    const t = this.weatherT, k = t * t * (3 - 2 * t), prev = this.weatherPrev || this.weather;
    const fall = this.fall ?? 1, rate = (w) => w === "rain" || w === "storm" ? fall : 0, flakes = Math.min(1, fall);
    const shower = this.weather === "clear" ? this.sunshower() * k : 0;
    const rain = Math.max(forced, rate(prev) * (1 - k) + rate(this.weather) * k + shower * (this.pinShower ? 0.25 : fall));
    const snow = ((prev === "snow" ? 1 - k : 0) + (this.weather === "snow" ? k : 0)) * flakes;
    const pass = PW.REG[this.region]?.canopy ? 0.3 : 1;   // (the leaves of a closed wood hold the rest)
    return { rain: rain * pass, snow: snow * pass, shower, intercepted: (rain + snow) * (1 - pass) };
  }
  /* Rain with the sun out: a spell whose cloud is broken (climate.js skyAt shower), fine bright drops falling through the sunlight, easing in and out over a minute. 0..1 */
  sunshower() {
    if (this.pinShower) return 1;                        // preview: &weather=shower
    const sp = this.spell; if (this.pins.weather || !sp || !sp.shower || this.weather !== "clear") return 0;
    const e = clamp(Math.min(this.now - sp.start, sp.end - this.now) / 60e3, 0, 1); return e * e * (3 - 2 * e);
  }

  /* ---------------------------------------------------------------- the cast */
  updateCast(dtw) {
    this.castLeft -= dtw;
    if (this.castLeft <= 0) {
      this.castTarget = this.rng.choice(CAST_COUNTS, this.rhythm.castOdds(this, CAST_ODDS));   // more company on a market day or a holiday
      this.castLeft = this.rng.uniform(8, 25) * 60;
    }
    const party = this.cast.filter((t) => t.state === "party"), waiting = this.cast.filter((t) => t.state === "waiting");
    if (party.length + waiting.length < this.castTarget && !waiting.length && !this.piece) this.addTraveler();
    if (party.length > this.castTarget && !this.piece) {
      const t = party[this.rng.integers(party.length)];
      t.state = this.rng.random() < 0.5 ? "resting" : "ahead";
      t.pose = t.state === "resting" ? "sit" : "walk";
      if (!this.arcs.parted) this.arcs.parted = { kind: t.kind, at: this.now, region: this.region };
    }
    let slot = 0;
    for (const t of this.cast) {
      if (t.state === "party") {
        const target = this.anchor - slot * 17 * (this.facing || 1);   // the company falls in behind, whichever way they walk
        slot++;
        const v = this.speed + Math.max(-10, Math.min(22, (target - t.x) * 1.5));
        t.x += v * dtw;
        const moving = Math.abs(v) > 1e-6;
        t.pose = moving ? "walk" : this.piece && (this.piece.kind === "stargaze" || this.piece.kind === "nap") ? "lie"
          : (this.piece && this.piece.sit) || (this.holdLeft > 0 && this.holdSit) ? "sit" : "stand";
        if (t.gliding && moving) t.pose = "stand";        // over the ice, carried, not stepping (game.js)
        else if (moving && dtw) walkCast(t, v * dtw, Math.abs(v));
        t.flip = moving ? v < 0 : this.facing < 0;   // (a player who stops keeps facing their way)
        t.prop = null;
      } else if (t.state === "waiting") {
        if (t.x - this.camX < W * 0.42 + 40) { t.state = "party"; t.pose = "walk"; this.greet(t); }
      } else if (t.state === "ahead") {
        const dx = (this.speed * 1.6 + 8) * dtw; t.x += dx; if (dx) walkCast(t, dx, Math.abs(dx/dtw)); t.pose = "walk";
      }
      // "resting" stays put and scrolls off
    }
    this.cast = this.cast.filter((t) => t.x - this.camX > -40 && t.x - this.camX < W + 120);
  }

  /* ---------------------------------------------------------------- set pieces */
  updatePiece(dtw) {
    if (this.game) {                                     // game mode: only the stops the player chooses (game.js), until they move on
      this.piecesPast = (this.piecesPast || []).filter((p) => p.x - this.camX > -1500 && p.x - this.camX < W + 1500).slice(-24);   // (a player may walk back to what they made)
      if (this.piece) { this.piece.left -= dtw; this.piece.t = (this.piece.t || 0) + dtw;
        if (this.piece.left <= 0) { if (standsIn(this.piece.kind) || PW.PIECES[this.piece.kind]?.stays) this.piecesPast.push(this.piece); this.piece = null; this.hideParty = false; } }
      this.pieceNext = null; this.standWant = null; return;
    }
    const el = this.sun()[0], wet = ["rain", "storm", "snow"].includes(this.weather);
    // things that stand in the landscape (a signpost, a postbox, the inn: PIECES[kind].stands) are there before
    // the travelers reach them, scrolling in from the right, and stay as they walk on, until off the left edge
    this.piecesPast = (this.piecesPast || []).filter((p) => p.x - this.camX > -80);
    // a stop that stands in the landscape is put up only where, once they have walked up to it, no framing shape
    // stands in front of it (engine.standAt); it waits while the pieces that tell are built, and is let go if
    // none is clear within reach or nothing answers in ten seconds
    if (this.standWant && !this.pieceNext) {
      const want = this.standWant, x = PW.standAt ? PW.standAt(want.kind, this.camX + W + 60) : this.camX + W + 60;
      want.wait = (want.wait || 0) + dtw;
      if (x !== null || want.wait > 10) {
        this.standWant = null;
        if (typeof x === "number") { want.x = x; delete want.wait; this.pieceNext = want; } else this.pieceLeft = this.rng.uniform(20, 60);
      }
    }
    if (this.pieceNext && !this.piece && this.anchor + 26 + this.speed / 0.8 >= this.pieceNext.x) {
      this.piece = this.pieceNext; this.pieceNext = null; this.targetSpeed = 0; return;
    }
    if (this.piece) {
      this.piece.left -= dtw; this.piece.t = (this.piece.t || 0) + dtw;
      if (PW.PIECES[this.piece.kind]?.sleeps || this.piece.kind === "camp") this.piece.left = Math.max(this.piece.left, this.sleepLeft());   // (already in for the night when midnight comes)
      if (this.piece.left <= 0) { if (standsIn(this.piece.kind) || PW.PIECES[this.piece.kind]?.stays) this.piecesPast.push(this.piece); this.piece = null;
        this.hideParty = false; this.targetSpeed = WALK_SPEED; this.pieceLeft = this.rng.uniform(4, 9) * 60; }
      return;
    }
    this.pieceLeft -= dtw;
    // a stream across the road: now and then they stop at it to drink (once per stream)
    if (this.streamAhead !== null && this.streamAhead !== this.lastStream && this.holdLeft <= 0 && this.cast.some((t) => t.state === "party")) {
      this.lastStream = this.streamAhead;
      if (!wet && this.temp > 6 && this.sun()[0] > -2 && (this.pieceLeft < 120 || this.rng.random() < 0.3)) {
        this.piece = { kind: "drink", left: this.rng.uniform(10, 22), x: this.streamAhead, sit: true, seed: this.rng.integers(1 << 30) };
        this.targetSpeed = 0; return;
      }
    }
    // every sunrise and sunset, under an open sky, they stop and sit to watch it, as they stop for the stars
    // when a vista is opening for it (catalog-places vista), they walk on until its clearing is in front of them
    const sel = this.sun()[0], dawn = this.date().getHours() < 12, sunKey = PW.dayOrdinal(this.now) * 2 + (dawn ? 0 : 1);
    const at = this.anchor + 26 - this.camX, vHere = this.vistaMid != null && Math.abs(this.vistaMid - at) < 70, vComing = this.vistaMid != null && this.vistaMid > at + 70;
    const inWindow = dawn ? sel > -3.5 && sel < 4 : sel > -1 && sel < (vHere ? 7 : 4);
    // at a vista, they stop and sit with the view, five or ten minutes (once each); at sunrise or sunset, until it is over
    if (vHere && this.vistaKey && this.lastVista !== this.vistaKey && this.holdLeft <= 0 && this.cast.some((t) => t.state === "party")) {
      this.lastVista = this.vistaKey; if (inWindow) this.lastSunWatch = sunKey;
      if (this.pieceNext && this.pieceNext.x < this.anchor + 26 + 200) this.pieceNext = null;
      this.standWant = null;   // (something that was to stand right here gives way to the view; one further on waits its turn)
      this.piece = { kind: inWindow && !wet ? "sunset" : "vista", left: inWindow && !wet ? 900 : this.rng.uniform(300, 600), x: this.anchor + 26, sit: true, dawn, seed: this.rng.integers(1 << 30) };
      this.targetSpeed = 0; return;
    }
    if (this.lastSunWatch !== sunKey && inWindow && !vComing && !wet && this.weather === "clear" && this.holdLeft <= 0 && !this.pieceNext && this.cast.some((t) => t.state === "party")
        && !(PW.stopHidden && PW.stopHidden(this.anchor + 26 - this.camX))) {
      this.lastSunWatch = sunKey;
      this.piece = { kind: "sunset", left: 900, x: this.anchor + 26, sit: true, dawn, seed: this.rng.integers(1 << 30) };
      this.targetSpeed = 0; return;
    }
    if (this.sleepLeft() && this.bedDown(wet)) return;
    if (vComing && this.vistaKey !== this.lastVista) return;   // a view is opening ahead: no other stop begins until they have reached it (they sit where the picture is whole)
    if (this.pieceNext || this.standWant || this.pieceLeft > 0 || this.holdLeft > 0 || !this.cast.some((t) => t.state === "party")) return;
    const opts = [["rest", 2.0, [40, 110], true]];
    const wooden = ((PW.REG || {})[this.region] || {}).path === "boardwalk";   // never an open fire on a wooden deck
    const atWater = this.streamAhead != null;   // (a fire and a tent on dry ground, never pitched over a stream's crossing)
    if (el < 2 && !wet && !wooden && !atWater) opts.push(["camp", 3.0, [240, 600], true]);
    if (el > -4 && el < 25 && !wet && !wooden && !atWater) opts.push(["cook", 2.0, [90, 180], true]);
    if (!wet) opts.push(["relic", ["skyreach", "rustfield", "frostspire", "jadestep", "mycelium"].includes(this.region) ? 2.0 : 0.6, [50, 120], false]);
    const openWater = this.lakeAhead && !wet && iceCover(this.region, this.now, this.seed) < 0.5;   // (not on a frozen pond)
    if (openWater) opts.push(["fish", 2.5, [90, 200], true]);   // only with a pond right in front to fish in
    if (openWater) opts.push(["skip", 1.2, [40, 90], false]);   // or to skip stones on (engine: its hops ring the water)
    if (el < -10 && this.weather === "clear") opts.push(["stargaze", 2.5, [120, 300], true]);
    if (wet) opts.push(["shelter", 3.0, [60, 180], true]);
    for (const m of PW.MOMENTS || []) if ((!m.regions || m.regions.includes(this.region)) && m.when(this)) opts.push([m.kind, m.weight, m.dur, m.sit]);
    // never stop where something nearer stands in front of the spot (a camp behind a spire): walk on a
    // little and look again, asking the depth map (engine)
    if (PW.stopHidden && PW.stopHidden(this.anchor + 26 - this.camX)) return;
    const [kind, , [lo, hi], sit] = this.rng.choice(opts, opts.map((o) => o[1]));
    const p = { kind, left: this.rng.uniform(lo, hi), x: this.anchor + 26, sit, seed: this.rng.integers(1 << 30) };
    if (standsIn(kind)) { this.standWant = p; return; }       // placed ahead, off the right edge, where it will not be hidden (above)
    this.piece = p;
    this.targetSpeed = 0;
  }

  /* Midnight: the night's stop, until they wake. A tent and a fire where the ground is dry and theirs to pitch on; in a town,
   * in the wet or over water, the inn. True while it is seen to (else they walk on a little and look again). Opened in the
   * middle of the night, the camp has been there since midnight. */
  bedDown(wet) {
    if (this.pieceNext || this.standWant) return true;
    if (this.holdLeft > 0 || !this.cast.some((t) => t.state === "party")) return false;
    const deck = ((PW.REG || {})[this.region] || {}).path === "boardwalk", inn = wet || deck || !!(PW.inTown && PW.inTown(this));
    if (!inn && (this.streamAhead != null || (PW.stopHidden && PW.stopHidden(this.anchor + 26 - this.camX)))) return true;
    const left = this.sleepLeft(), p = { kind: inn ? "inn" : "camp", left, x: this.anchor + 26, sit: !inn, seed: this.rng.integers(1 << 30) };
    if (inn) { this.standWant = p; return true; }
    if (this.now - this.opened < 60e3) p.t = 60;
    this.piece = p; this.targetSpeed = 0; return true;
  }

  /* ---------------------------------------------------------------- wonders */
  /* Some things happen on some nights and not others, the same all night. */
  nightFlag(name, prob) {
    const key = name + ":" + (dayOrdinal(this.now) - (this.date().getHours() < 12 ? 1 : 0));
    if (!this.nightFlags.has(key)) this.nightFlags.set(key, new Rng([strHash(name), dayOrdinal(this.now), this.seed]).random() < prob);
    return this.nightFlags.get(key);
  }
  trigger(name, dur) {
    this.events[name] = dur;
    this.events["_new_" + name] = 0.2;
  }
  updateEvents(dtw) {
    for (const k of Object.keys(this.events)) { this.events[k] -= dtw; if (this.events[k] <= 0) delete this.events[k]; }
    for (const [name, e] of Object.entries(EVENTS)) {
      if (!e.when(this)) continue;
      const rate = e.rateNow ? e.rateNow(this) : e.rate;
      if (rate > 0 && !(name in this.events && e.dur > 5) && this.rng.random() < rate / 3600 * dtw) this.trigger(name, e.dur);
    }
    const clear = this.weather === "clear";
    if (PW.auroraNight && PW.auroraNight(this)) this.events.aurora = 5;   // (wonders.js PHYS.aurora)
    if (this.region === "emberwood" && this.night && (clear || this.weather === "overcast") && this.nightFlag("lanterns", 0.15)) this.events.lanterns = 5;
    const mp = this.sky.moon(this.now)[2], rp = this.sky.rosePhase(this.now);
    if (Math.abs(mp - 14) < 1 && Math.abs(rp - 0.5) < 0.06) this.events.twin = 5;
  }
}

/* How far ice has grown over still water, 0 none .. 1 frozen right across: the cold of the last day and a half (the
 * nearer hours counting most), so it grows through a cold night and goes over a mild day, never jumps. */
function iceCover(region, t, seed = 0) {
  if (PW.iceOverride != null) return PW.iceOverride;   // (tests and pictures)
  if (PW.hotSpring && PW.hotSpring(region)) return 0;
  let s = 0, ws = 0;
  for (let k = 0; k < 18; k++) { const wgt = Math.exp(-k / 6); s += PW.tempAt(region, t - k * 2 * 36e5, seed) * wgt; ws += wgt; }
  return clamp(-(s / ws) / 5, 0, 1);
}
/* The tide, 0 low water .. 1 high: twice a day (a lunar half-day, 12 h 25 min), higher and lower at the springs
 * by the new and full moon than at the neaps between; a pure function of the clock. tideHigh: the last high water's
 * height, where the wrack lies. */
const TIDE = 12.4206 * 36e5, LUNA = 29.5306 * 864e5;
function tideAt(t) { const spring = 0.72 + 0.28 * Math.cos(4 * Math.PI * (t - 947182440000) / LUNA); return 0.5 + 0.5 * Math.cos(2 * Math.PI * t / TIDE) * spring; }
PW.coastAt = (ms, ebb = 0) => {
  const level = tideAt(ms) * (1 - ebb);
  // Alongshore flow follows the rising and falling boundary, in m/s.
  const current = (tideAt(ms + 30000) - tideAt(ms - 30000)) * TIDE / (60000 * Math.PI) * .35 * (1 - ebb);
  return {level, current};
};
function tideHigh(t) { let m = 0; for (let k = 0; k <= 24; k++) m = Math.max(m, tideAt(t - k * TIDE / 24)); return m; }
Object.assign(PW, { World, Traveler, EVENTS, WALK_SPEED, STRIDE, SHOWERS, iceCover, tideAt, tideHigh });
})(typeof self !== "undefined" ? self : this);
