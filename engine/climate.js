/* The climate: one state per country, a pure function of the world's time, from which everything about the air follows.
 * Season, temperature and weather all follow from it, so they never disagree:
 *   - the season is the world's year for the country (clock.js worldSeason: eight rose moons, its own share of each season);
 *   - the temperature follows that year (coldest in the middle of its winter, warmest in the middle of its summer), the
 *     local hour (coldest before dawn, warmest mid-afternoon; a cloudy sky keeps the night warmer and the day cooler) and
 *     a spell of milder or colder days;
 *   - the air's moisture is a dew point: the day's mean temperature less a spread that is small in a damp country and on
 *     a wet day, large in a dry one; how near the air is to it is the humidity;
 *   - the wind is one field: the country's exposure, stronger in the afternoon, calmer at night, a gusty wet day, a storm,
 *     the still air a fog lies in (life.js turns it into the gusts that stir the grass, the trees and the water);
 *   - the weather is a spell's sky (world.weatherAt: clear, overcast, wet, fog or a storm, drawn from the country's odds)
 *     made real by the air: what falls is snow when it is cold enough and rain when it is not; a thunderstorm needs warm
 *     air; a fog needs the air at its dew point and no wind, and it forms on calm clear nights and mornings in a damp
 *     country and burns off as the day warms.
 * The country's character is its inputs (COUNTRY: how warm, how damp, how exposed), the rest is the rules. tests/checks.js
 * 28 sweeps a year of every country for anything that disagrees. */
(function (G) {
"use strict";
const PX = G.PX;
const { clamp } = PX;
const DAY = 864e5;                                     // (a day, ms)
/* Each place's climate, as inputs (px.js setup climate.of: the project's): warm - degrees above or below the temperate
 * lowland's mean (9 C); range - how far its year swings either side of that (11 C, a lakeside city's); damp - 0 a desert's air
 * .. 1 a fen's; exposed - 0 deep in a wood .. 1 a bare height or a coast, how hard its wind blows; smoke - ash always in
 * its air (a volcano's). A place not given takes the fallback. */
const CL = PX.CLIMATES, CAL = PX.CALENDAR;
const of = (region) => CL.of[region] || CL.fallback;
/* The world's clock for the climate: whose year it is (the world's epoch, world.js sets it) and a season pinned by a
 * preview or a test (the middle of that season). Without a world (node checks): the rose moon's epoch of 2026. */
const clockOf = () => PX.climateClock || { epoch: new Date(2026, 0, 1).getTime(), pin: null };
/* Where in its year a country is: 0 its coldest (a third into its winter, as the real year's coldest lags the solstice:
 * about 20 January) .. 0.5 its warmest (a third into its summer) .. 1 the next coldest, as a cosine's phase (so a long
 * winter is a long cold stretch, a short summer a short warm one). */
function yearPhase(region, t) { return yearPos(region, t).p; }
function yearPos(region, t) {   // { p: the phase, since: the share of the year since the last midwinter }
  const ck = clockOf(), fr = CL.seasons[region] || [0.25, 0.25, 0.25, 0.25], b = [0]; for (const f of fr) b.push(b[b.length - 1] + f);
  let d;
  if (ck.pin && ck.pin.season) { const i = CAL.seasons.indexOf(ck.pin.season); d = b[i] + (b[i + 1] - b[i]) * (ck.pin.part ?? 0.5); }   // (part: how far through the season)
  else { const days = (t - ck.epoch) / DAY, Y = CAL.year; d = ((days % Y) + Y) % Y / Y; }
  // (the coldest a third into winter and the warmest a third into summer, as the real year's lag after the solstices -
  // coldest about 20 January, warmest about 20 July; the winter before this year's start, less a year)
  const midW = b[3] + (b[4] - b[3]) / 3 - 1, midS = b[1] + (b[2] - b[1]) / 3;
  let u = d; if (u < midW) u += 1; if (u >= midW + 1) u -= 1;     // from the last midwinter
  const rise = midS - midW, fall = 1 - rise;
  return { p: u - midW < rise ? 0.5 * (u - midW) / rise : 0.5 + 0.5 * (u - midW - rise) / fall, since: u - midW };
}
/* The local hour (the viewer's own clock: their sky, clock.js). */
const localHour = (t) => { const d = new Date(t); return d.getHours() + d.getMinutes() / 60; };
/* The day's mean temperature (C), without the hour: the year, the country, the spell of milder or colder days. */
const usualAt = (region, t) => { const c = of(region); return 9 + c.warm - c.range * Math.cos(2 * Math.PI * yearPhase(region, t)); };   // (the day's mean as that time of year usually has it)
function meanAt(region, t, seed = 0) {
  const day = t / DAY;
  return usualAt(region, t) + 3 * Math.sin(day * 0.83 + (seed % 97)) + 1.5 * Math.sin(day * 2.1 + (seed % 31));
}
/* How warm the air is (C) at a moment: coldest just before the sun, warmest in mid afternoon (a quick rise by day, a slow fall
 * through the evening and the night), the day's mean between. cloud (0..1, optional): a cloudy sky keeps the night warmer and
 * the day cooler. */
const COLD_H = 5.5, WARM_H = 15, RISE = WARM_H - COLD_H;
function tempAt(region, t, seed = 0, cloud = 0) {
  const u = (localHour(t) - COLD_H + 24) % 24, p = u < RISE ? 0.5 * u / RISE : 0.5 + 0.5 * (u - RISE) / (24 - RISE);   // (the day's phase: 0 the coldest, 0.5 the warmest)
  return meanAt(region, t, seed) - 4.5 * (1 - 0.55 * cloud) * Math.cos(2 * Math.PI * p);
}
/* The air's dew point (C): the day's mean less a spread - small in a damp country and on a wet or foggy day, large in a
 * dry one and under a clear sky. */
const SPREAD = { clear: 1, overcast: 0.6, wet: 0.15, storm: 0.25, fog: 0.05 };
function dewAt(region, t, seed = 0, sky = "clear") { const c = of(region); return meanAt(region, t, seed) - (1.5 + 9 * (1 - c.damp)) * (SPREAD[sky] ?? 0.8) - 0.5; }
/* Relative humidity from the temperature and the dew point (Magnus). */
const rh = (T, Td) => clamp(Math.exp(17.62 * Td / (243.1 + Td) - 17.62 * T / (243.1 + T)), 0, 1);
/* The wind (m/s at ten metres; 4 is a breeze, 11 a kite's wind, 20 a gale): the country's exposure, the hour (the
 * air mixes down in the afternoon, settles at night), a slow wander, and the sky: a wet day gusty, a storm a gale, a
 * fog's air still. */
const WIND_SKY = { clear: 1, overcast: 1.05, wet: 1.25, storm: 1.6, fog: 0.3 };
function windAt(region, t, seed = 0, sky = "clear") {
  const c = of(region), lh = localHour(t), day = t / DAY;
  const v = (4 + 11 * c.exposed) * (0.75 + 0.35 * Math.sin(2 * Math.PI * (lh - 9) / 24)) * (0.85 + 0.2 * Math.sin(day * 5.3 + (seed % 13)) + 0.08 * Math.sin(day * 23 + (seed % 7)));
  return v * (WIND_SKY[sky] ?? 1) + (sky === "storm" ? 9 : 0);
}
/* What is falling, and whether the air holds a fog, at a moment, for a spell's sky - the weather as the world names it
 * (clear, overcast, rain, snow, storm, fog). Snow at 1.5 C and below (rain above: a wet flake melts on the way down);
 * thunder needs 8 C (cold air brings rain or snow, not a thunderstorm); a fog where the air is at its dew point and the
 * wind under a breeze; a clear or grey night in a damp country, calm and cooled well past its dew point, grows a fog of its own (and it
 * lifts as the morning warms the air from its dew point). */
const COLD_SNOW = 1.5, WARM_THUNDER = 8, FOG_WIND = 5.5, DEW_FIRST = 2;   // (the first degrees a night cools past its dew point go into dew on the grass; what cools further fogs)
const skyCloud = (sky) => sky === "clear" ? 0.1 : sky === "fog" ? 0.9 : 1;   // (how much of the sky is cloud: what keeps the night warm. A fog grown on a clear night came after its cooling)
function weatherOf(region, t, seed, sky) {
  const T = tempAt(region, t, seed, skyCloud(sky));
  if (sky === "wet" || sky === "storm") return T <= COLD_SNOW ? "snow" : sky === "storm" && T >= WARM_THUNDER ? "storm" : "rain";
  const wind = windAt(region, t, seed, sky), Td = dewAt(region, t, seed, sky), h = rh(T, Td);
  if (sky === "fog") return wind < FOG_WIND && h >= 0.9 ? "fog" : "overcast";
  if (wind < FOG_WIND * 0.5 && T <= Td - DEW_FIRST && of(region).damp >= 0.6 && CAL.sunPos && CAL.sunPos(t)[0] < 6) return "fog";
  return sky;
}
/* Whether a low is passing over at t, 1 or 0: they come through every three to eight days and take about a day each, over the whole land. */
function unsettled(t, seed = 0) {
  const span = 5.5 * 864e5, k = Math.floor(t / span);
  for (const i of [k - 1, k]) { const r = new PX.Rng([seed, i, 611]), from = i * span + r.uniform(0, 2.5) * 864e5, len = r.uniform(14, 34) * 3600e3; if (t >= from && t < from + len) return 1; }
  return 0;
}
/* A country's own sky, spell by spell, by the clock: { sky, start, end }. Every country has weather whether or not the
 * travelers are there (what fell on Reedwater yesterday lies there today: snowLying), in spells of 40-120 minutes (a
 * grey one 20-60, a wet one 12-35 and shorter the harder it falls, or 25-75 of snow, a storm 6-15), each drawn from the country's odds and, half the time, holding on from the one before;
 * but rain is always followed by a break in it (snow may go on). The spells run in blocks of eight hours, each block its own chain (so any moment is
 * worked out from its block alone). lean(t): 1 while a low passes over (unsettled), 2 stormier, 3 fairer while the sun is low - and no longer, or every day, having its
 * sunrise and its sunset, would be fair all through - 4 that and a low passing over. power: how hard a wet spell comes down, from a drizzle to a downpour (1 the usual). */
const BLOCK = 8 * 3600e3, SKIES = ["clear", "overcast", "wet", "fog", "storm"], skyMemo = new Map();
function skyAt(region, t, seed = 0, lean = null) {
  const b = Math.floor(t / BLOCK), key = region + b + ":" + seed + ":" + (lean ? lean(b * BLOCK) : ""); let ch = skyMemo.get(key);
  if (!ch) {
    const o = CL.odds[region] || CL.oddsFallback, base = [o[0], o[1], 2.5 * (o[2] + o[4]), o[3], 2.5 * o[5]];   // (the odds are of hours: what is over sooner comes oftener)
    const lv = lean ? lean(b * BLOCK) : 0;   // (1: a wetter day; 2: a stormy one - a place whose view is a storm passed in this block: Pixel Wanderer's chapel;
    // 3: a fair one - a sunrise or sunset view passed: its sky mostly clear, the low sun seen)
    const LOW = { clear: 0.8, overcast: 0.7, wet: 3, fog: 1, storm: 6 };   // (a low going over: showers, and the sun out between them, rather than a grey day)
    const FAIR = { clear: 2.5, overcast: 0.5, wet: 0.4, fog: 0.4, storm: 0.3 };
    const low = (a) => !CAL.sunPos || [0, 40, 80].some((m) => { const el = CAL.sunPos(a + m * 60e3)[0]; return el > -8 && el < 10; });
    const fair = base.map((v, i) => v * FAIR[SKIES[i]]), lw = lv >= 3 ? lv - 3 : lv, plain = lw ? base.map((v, i) => v * LOW[SKIES[i]] * (lw === 2 && SKIES[i] === "storm" ? 2 : 1)) : base;
    const r = new PX.Rng([seed, PX.strHash ? PX.strHash(region) : region.length, b, 93]); ch = []; let at = b * BLOCK, w = null, cold = false;
    while (at < (b + 1) * BLOCK) {
      const keep = w === "storm" ? "wet" : w, all = lv >= 3 && low(at) ? fair : plain, odds = keep === "wet" && !cold ? all.map((v, i) => SKIES[i] === "wet" || SKIES[i] === "storm" ? 0 : v) : all;   // (after rain, a break)
      w = keep && r.random() < 0.5 && odds[SKIES.indexOf(keep)] > 0 ? keep : r.choice(SKIES, odds);
      // (each spell's own make: how hard it comes down, how hard it blows, and whether its cloud is broken, the sun shining through the rain. A grey drizzle in still air, a driving
      // downpour, bright drops out of a blue sky: all of them these three)
      cold = w === "wet" && tempAt(region, at, seed, 1) <= COLD_SNOW;
      const own = new PX.Rng([seed, PX.strHash ? PX.strHash(region) : region.length, b, ch.length, 94]), power = Math.exp(own.uniform(-1.25, 0.85)), blow = Math.exp(own.uniform(-1.3, 0.8)), shower = w === "wet" && !cold && own.random() < 0.5 && !!CAL.sunPos && CAL.sunPos(at)[0] > 4;
      const len = (w === "storm" ? r.uniform(6, 15) : w === "wet" ? (cold ? r.uniform(25, 75) : r.uniform(12, 35) / Math.max(1, power)) : w === "overcast" ? r.uniform(20, 60) : r.uniform(40, 120)) * 60e3;   // (rain is showers: the harder it comes down, the sooner it is over; the cold brings long quiet snow)
      ch.push({ sky: shower ? "clear" : w, shower, power, blow: w === "wet" || w === "storm" ? blow : 1, start: at, end: Math.min(at + len, (b + 1) * BLOCK) }); at += len;
    }
    if (skyMemo.size > 400) skyMemo.clear(); skyMemo.set(key, ch);
  }
  for (const c of ch) if (t < c.end) return c;
  return ch[ch.length - 1];
}
/* How hard it comes down in a spell of weather wx (1 a steady rain, 2 a cloudburst; snow 0..1): the spell's own power, and its gusts - heavier and lighter by the minute, as the cells of a cloud go over. */
const RAIN_TOP = 2;
function fallIn(sp, wx, t) {
  const sunny = wx === "clear" && sp.shower; if (wx !== "rain" && wx !== "storm" && wx !== "snow" && !sunny) return 0;
  const q = t / 420e3, i = Math.floor(q), f = q - i, k = f * f * (3 - 2 * f), h = (n) => PX.hash01(n % 1e6, 9401), p = (sp.power ?? 1) * (0.7 + 0.6 * (h(i) * (1 - k) + h(i + 1) * k));
  return sunny ? clamp(0.4 * p, 0.12, 0.6) : wx === "snow" ? Math.min(1, 0.2 + 0.6 * p) : wx === "storm" ? clamp(2 * p, 1.4, RAIN_TOP) : clamp(p, 0.12, RAIN_TOP);
}
/* The wind in a spell: the country's own, as hard or as still as the spell blows (a storm never less than its gale; none past a gale's 17 m/s but where the country's own is). */
function windIn(sp, region, t, seed) { const v = windAt(region, t, seed, sp.sky), k = sp.sky === "storm" ? Math.max(1, sp.blow) : sp.blow ?? 1; return k > 1 ? Math.min(v * k, Math.max(v, 17)) : v * k; }
/* How stirred the sun's wind is at t (0 still .. 1 a storm on it, and past): fast streams that come round with the sun's own turn of 27 days, and now and then a burst, a day or two long, swelling fast and
 * dying slowly. And the northern lights a country sees of it: they stand over the far north, and reach the further from it the harder the sun blows - k how strongly they show, act how stirred they are just
 * now (they lie quiet and break out, over and over in a night), far how far off their curtains hang, m, lux what they cast on the land: ten times more at each class of brightness, from a
 * quiet bow's few thousandths to a great storm's, by which one reads as under a full moon. Cold is taken for north. */
function solarWind(t, seed = 0) {
  const d = t / DAY, span = 7 * DAY, i = Math.floor(t / span); let a = 0.36 + 0.2 * Math.sin(2 * Math.PI * d / 27 + seed) + 0.12 * Math.sin(2 * Math.PI * d / 9 + 2 * seed);
  for (const k of [i - 1, i]) { const r = new PX.Rng([seed, k, 633]), from = k * span + r.uniform(0, 5) * DAY, size = r.uniform(0.1, 0.75), u = (t - from) / DAY; if (u > 0) a += size * Math.min(1, u / 0.25) * Math.exp(-Math.max(0, u - 0.6) / 0.7); }
  return Math.max(0, a);
}
function auroraAt(region, t, seed = 0, asked = false) {   // asked: a scene or a view wants them, whatever the sun does
  const north = clamp((of(region).warm + 14) / 14, 0, 2), wind = solarWind(t, seed), own = clamp((wind - 0.24 - 0.5 * north) / 0.14, 0, 1), k = asked && own <= 0.05 ? 1 : own;
  const q = t / 1.1e6, i = Math.floor(q), f = q - i, e = f * f * (3 - 2 * f), h = (n) => PX.hash01(n % 1e6, 6331 + seed), sub = h(i) * (1 - e) + h(i + 1) * e;
  const act = clamp(0.15 + 0.75 * sub * (0.5 + wind), 0, 1), storm = clamp((wind - 0.7) / 0.4, 0, 1);
  return { k, act, storm, far: k === own ? 380000 + 330000 * Math.min(1, north) : 420000, lux: k * 0.0015 * 10 ** (2 * act + 0.5 * storm) };
}
/* The weather in a country at a moment, by its own sky and its air (world.weatherAt asks this). */
const countryWeather = (region, t, seed = 0, lean = null) => weatherOf(region, t, seed, skyAt(region, t, seed, lean).sky);
// Forcing is cached by eight-hour block. Split at both spell boundaries
// and half hours so even a six-minute cell contributes its actual duration.
const forcing = new Map(), stores = new Map();
function climateKey(region, seed) {
  const ck = clockOf();
  return [region, seed, ck.epoch, ck.pin?.season, ck.pin?.part].join(":");
}
function historyAt(region, t, seed = 0, lean = null) {
  const end = Math.floor(t / 300000) * 300000, start = end - 8*DAY;
  // Warm up the mobile layer before the eight-day accounting window.
  // Align to a forcing block so repeats within it share the same state.
  const origin=Math.floor(start/BLOCK)*BLOCK-12*DAY;
  const first = Math.floor(origin/BLOCK), last = Math.floor((end-1)/BLOCK);
  const prefix = climateKey(region,seed), levels = [];
  for (let b=first;b<=last;b++) levels.push(lean ? lean(b*BLOCK) : 0);
  const key = prefix + "/" + end + "/" + levels.join(",");
  if (stores.has(key)) return stores.get(key);
  let rainWind = 0, snow = 0, wet = 0, runoff = 0, melt = 0, meltRate = 0, input = 0, lost = 0;
  let carried=0;
  // Cache the opening balance of the first reporting block separately.
  // Five-minute samples inside it all share the same weather prehistory.
  const opening=Math.floor(start/BLOCK);
  const balanceKey=prefix+"/balance/"+origin+"/"+opening+"/"+levels.slice(0,opening-first).join(",");
  const balance=stores.get(balanceKey);
  if(balance)({snow,wet,rainWind}=balance);
  for (let b=balance?opening:first;b<=last;b++) {
    if(b===opening && !balance)stores.set(balanceKey,{snow,wet,rainWind});
    const tag = prefix + "/" + b + "/" + levels[b-first];
    let steps = forcing.get(tag);
    if (!steps) {
      steps = [];
      for (let a=b*BLOCK;a<(b+1)*BLOCK;) {
        const sp = skyAt(region,a,seed,lean);
        const z = Math.min(sp.end, (Math.floor(a/1800000)+1)*1800000);
        const mid = (a+z)/2, wx = weatherOf(region,mid,seed,sp.sky);
        const T = tempAt(region,mid,seed,skyCloud(sp.sky));
        const sun = wx === "clear" && CAL.sunPos ? Math.max(0,Math.sin(CAL.sunPos(mid)[0]*Math.PI/180)) : 0;
        const fall = fallIn(sp, wx, mid), rain = wx === "snow" ? 0 : fall;
        const thaw = Math.max(0,T + 3*sun) * (1 + 2*rain) / 96;
        const wind = windIn(sp,region,mid,seed);
        const dry = (.15 + Math.max(0,T)/25 + sun*.6 + wind/40) * (wx === "fog" ? .2 : 1);
        steps.push({a,z,rain:rain*.6, snow:wx==="snow"?.65*fall:0, thaw, dry, wind});
        a = z;
      }
      if (forcing.size > 500) forcing.clear();
      forcing.set(tag,steps);
    }
    for (const s of steps) {
      const a=Math.max(origin,s.a), z=Math.min(end,s.z);
      if(z<=a)continue;
      // A spell can straddle the five-minute accounting boundary.
      const split=a<start && start<z;
      for(let part=0;part<=(split?1:0);part++){
        const left=part?start:a,right=split&&!part?start:z;
        if(left===start){
          carried=snow+wet;
          input=carried; runoff=lost=melt=0;
        }
        const h=(right-left)/3600000;
        input += h*(s.rain+s.snow);
        if(s.rain) rainWind += (s.wind-rainWind)*(1-Math.exp(-2*h));   // the wind the rain came on: the last half hour or so of it says which walls it wet
        snow += h*s.snow;
        const water = Math.min(snow,h*s.thaw);
        meltRate = water / (h * 3600);
        melt += water; snow -= water;
        // Only the mobile layer remains on the exposed patch. Beyond
        // six cover depths, wind transports fresh excess into drifts.
        lost+=Math.max(0,snow-6);snow=Math.min(snow,6);
        wet += water + h*s.rain;
        const sink = Math.min(wet, h*(s.rain ? .04 : s.dry));
        wet -= sink; lost += sink;
        runoff += Math.max(0,wet-1); wet = Math.min(1,wet);
      }
    }
  }
  const state = {rainWind,snow,wet,runoff,melt,meltRate,input,lost,carried};
  if (stores.size>200) stores.clear();
  stores.set(key,state);
  return state;
}
/* What the country's running water carries: its uplands' snow, and the melt and the rain still draining out of them, by the same spells as the valley's (24 days of them,
 * 6.5 degrees colder up there; in bins of world time, so that whoever asks, whenever, hears the same). Every fall, stream and river asks this:
 * { snow, melt, rain (what is on its way down), cold (how long and hard it has frozen), flow: 0.2 a drought .. 1 in spate }. */
const rivers = new Map();
function riverAt(region, t, seed = 0) {
  const step = 6 * 36e5, bin = Math.floor(t / step), key = climateKey(region, seed) + "/" + bin; if (rivers.has(key)) return rivers.get(key);
  let snow = 0, melt = 0, rain = 0, cold = 0;
  for (let k = 95; k >= 0; k--) {
    const at = (bin - k) * step, wx = countryWeather(region, at, seed), T = tempAt(region, at, seed, wx === "clear" ? .1 : 1), upland = T - 6.5, wet = wx === "storm" ? 2 : wx === "rain" || wx === "snow" ? 1 : 0;
    if (upland <= 0) snow += wet;
    const thaw = Math.min(snow, .16 * Math.max(0, upland)), retain = Math.exp(-.055 - .008 * Math.max(0, T));
    snow -= thaw; melt = melt * retain + thaw; rain = rain * retain + (upland > 0 ? wet : 0); cold = Math.max(0, cold * .85 - T);
  }
  const flow = 1 - .8 * Math.exp(-rain - melt), out = { snow, melt, rain, cold, flow };
  if (rivers.size > 60) rivers.clear(); rivers.set(key, out); return out;
}
const snowLying = (...args) => Math.min(1,historyAt(...args).snow);
const groundWet = (...args) => historyAt(...args).wet;
/* The plants' year, from the warmth (the country's, not a date): { leaf, bloom, turn, fall } each 0..1 - how far through
 * the trees of the country it has gone (each tree has its own threshold: gen.js treeBare, the foliage's colours in
 * seasonReg, the blossom per tree). Leaves come out as warmth gathers after midwinter (growing degree-days over 5 C,
 * the world's 90-day year counted as a real year: the first trees at 50, all by 230); blossom opens with the first leaves
 * and goes (60..360), and a frost
 * takes it - none while any of the last three nights went cold enough for frost (the air under 4 C: a clear night's
 * grass is 4 under the air); after midsummer the cooling turns the leaves (degree-days under 12 C: the first at 20, all by
 * 200) and they fall (150..420). Midwinter starts the count again. */
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const phenMemo = new Map(), homeMemo = new Map();
/* What a country's own trees are fitted to: { warmth: the share of a mild land's warmth its usual year gathers (1 from 1200 degree-days up), cool: the air under which its leaves turn, C }. A tree breaks bud on
 * a share of its home's summer and turns when that summer goes, not at a mild land's sums: else a cold valley's larches would never leaf. */
function homeOf(region) {
  const key = climateKey(region, 0); let v = homeMemo.get(key); if (v) return v;
  const Y = CAL.year * DAY, t0 = clockOf().epoch, N = 120; let sum = 0, top = -99;
  for (let i = 0; i < N; i++) { const m = usualAt(region, t0 + (i + 0.5) / N * Y); sum += Math.max(0, m - 5) * 365.2422 / N; top = Math.max(top, m); }
  v = { warmth: clamp(sum / 1200, 0.02, 1), cool: Math.min(12, top - 4) }; homeMemo.set(key, v); return v;
}
function phenology(region, t, seed = 0, lean = null) {
  const dq = Math.floor(t / 3600e3), key = climateKey(region,seed) + "/" + dq + "/" + (lean ? Array.from({length:10},(_,i)=>lean((Math.floor(dq*3600e3/BLOCK)-i)*BLOCK)).join(",") : ""); let v = phenMemo.get(key); if (v) return v;
  // (a pinned season - a preview, a test - is the same day of an unpinned year: the warmth gathered as the year would have)
  const ck = clockOf(), Y = CAL.year * DAY; let t0 = dq * 3600e3, keep = null;
  if (ck.pin && ck.pin.season) { const yp0 = yearPos(region, t0); keep = PX.climateClock; PX.climateClock = { epoch: ck.epoch, pin: null };
    const yp1 = yearPos(region, t0); t0 += ((yp0.since - yp1.since) % 1) * Y; }
  try {
    const yp = yearPos(region, t0), p = yp.p, K = 365.2422 / CAL.year;   // (degree-days of the world's year, counted as a real year's: its 90 days are a year)
    const home = homeOf(region); let gdd = 0, cdd = 0, chill = 0;
    // Count cool days on both sides of midwinter. Deep frost contributes
    // less than a cool, unfrozen day. Use the same year scale as forcing.
    const winter=t0-yp.since*Y;
    for(let tt=winter-.12*Y;tt<Math.min(t0,winter+.12*Y);tt+=DAY/2){
      const span=Math.min(DAY/2,t0-tt,winter+.12*Y-tt);
      const m=meanAt(region,tt+span/2,seed);
      chill+=Math.max(0,1-Math.abs(m-4)/10)*span/DAY*K;
    }
    for (let tt=t0-yp.since*Y; tt<t0; tt+=DAY/2) {
      const span = Math.min(DAY/2,t0-tt), mid = tt+span/2, m = meanAt(region,mid,seed);
      gdd += Math.max(0,m-5)*span/DAY*K;
      if (yearPhase(region,mid)>=.5) cdd += Math.max(0,home.cool-m)*span/DAY*K;
    }
    gdd /= home.warmth;
    let frosty = false;
    for (let k=0;k<72 && !frosty;k++) {
      const tt = t0-k*3600e3, cloud = skyCloud(skyAt(region,tt,seed,lean).sky);
      const tissue = tempAt(region,tt,seed,cloud) - 4*(1-cloud);
      frosty = tissue < 0;
    }
    const fall = p >= .5 ? smooth(150,420,cdd) : 0;
    const leaf = smooth(50,230,gdd)*(1-fall);
    const bloom = p < 0.5 && !frosty ? Math.min(smooth(60, 110, gdd), 1 - smooth(260, 360, gdd)) : 0;
    // Two additional budbreak cohorts. A short winter raises the
    // warmth needed for budbreak, especially on late-flushing species.
    const early=smooth(22+Math.max(0,12-chill)*2,165,gdd)*(1-fall);
    const late=smooth(85+Math.max(0,30-chill)*2,285,gdd)*(1-fall);
    v = { early,late,chill,leaf, bloom, turn: p >= 0.5 ? smooth(20, 200, cdd) : 0, fall: 1 - leaf, gdd, cdd };
  } finally { if (keep) PX.climateClock = keep; }
  if (phenMemo.size > 200) phenMemo.clear(); phenMemo.set(key, v); return v;
}
/* The land's state as a key for the pieces built of it (world.js scene): the season's tables, and what the climate has
 * done to them - the share of trees in leaf, in blossom, turned and bare in quarters, and whether snow lies. "spring~l2b1t0f2s0". */
const q4 = (x) => Math.round(clamp(x, 0, 1) * 4);
// line: the freezing level over the valley in quarter-kilometres, 0-8 (9: above every range) - the day's mean temperature over
// the air's lapse, 6.5 C a km: snow lies on the ranges above it (gen.js fillRidge), whatever the valley does
const snowLineOf = (mean) => Math.max(0, Math.min(9, Math.floor(Math.max(0, mean) / 6.5 * 4)));
function landKey(season, ph, snow, line = 9) { return `${season}~l${q4(ph.leaf)}b${q4(ph.bloom)}t${q4(ph.turn)}f${q4(ph.fall)}s${snow >= 0.5 ? 1 : 0}z${line}${ph.early==null?"":`c${q4(ph.early)}${q4(ph.late)}`}${ph.feast ? "y" : ""}`; }   // (feast: the houses are dressed for one)
function parseLand(key) {
  const [season, code] = String(key).split("~"); if (!code) return { season, ph: null };
  const m = /l(\d)b(\d)t(\d)f(\d)s(\d)(?:z(\d))?/.exec(code); if (!m) return { season, ph: null };
  const cohorts=/c([0-4])([0-4])/.exec(code.split(":")[0]);
  return { season, ph: { ...(cohorts?{early:cohorts[1]/4,late:cohorts[2]/4}:{}), leaf: m[1] / 4, bloom: m[2] / 4, turn: m[3] / 4, fall: m[4] / 4, snow: +m[5], line: m[6] == null ? 9 : +m[6], ...(/y/.test(code.split(":")[0]) ? { feast: true } : {}) } };
}
/* The whole state at a moment for a spell's sky: { temp, mean, dew, rh, wind, cloud, weather, precip ("rain"|"snow"|null) }. */
function climateAt(region, t, seed, sky) {
  const weather = weatherOf(region, t, seed, sky), cloud = skyCloud(sky);
  const temp = tempAt(region, t, seed, cloud), dew = dewAt(region, t, seed, sky);
  return { temp, mean: meanAt(region, t, seed), dew, rh: rh(temp, dew), wind: windAt(region, t, seed, sky), cloud, weather,
    precip: weather === "snow" ? "snow" : weather === "rain" || weather === "storm" ? "rain" : null, sky };
}
/* ---- The air: one state a moment, from the climate and the place, from which the
 * haze, the sky's paleness, the sun's colour and strength through it, the split of the light between the sun and the sky,
 * the beams of light and a lamp's halo all follow (before, a hand-set hazeK by day, its own turbidity for the sky and
 * another for the beams). PX.airState(region, cl, el, weather, canopy) -> {
 *   beta  how thick it is: extinction per unit of the picture's depth (the far layer stands at about 1), so a layer at
 *         depth d keeps exp(-beta d) of its own light and takes the rest from the air (Koschmieder);
 *   T     Preetham's turbidity for the sky's light (2 clear .. 6+ murky);
 *   tauA  the aerosol's optical depth at the zenith (Angstrom), for the sun's colour and strength through it;
 *   lie   how much of it lies low (mist in still damp air at dawn, under a canopy, over a fen): it thickens toward the ground;
 *   col   its own colour, a tint on the light it scatters (green under leaves, warm in dust and ash, grey in rain);
 *   scat  how much of the sun it scatters toward the eye (the beams' and halos' strength);
 *   roof  how much of the sky is shut out by leaves overhead (0 open land, 1 a closed wood: sky.js lightSources) }.
 * The parts, each from a cause: the haze that damp air grows on its specks (humidity, Hanel's swelling: beta rises
 * steeply past 80%), a fog's droplets, rain and snow, dust lifted by a dry wind, a volcano's ash; mist lies low when
 * the air is still and near its dew point. Hand-set from tables (feedback_hand_weights): a clear dry day about 0.25, a
 * humid summer day 0.6, a fog 2 or more. PX.off "src-air": none at all (clear air: no haze, no beams, the clearest sky). */
function airState(region, cl, el = 30, weather = "clear", canopy = 0, ash = 0) {   // ash: what a volcano has put into the air now (the world's: an eruption loads it, it settles over half an hour)
  if (PX.off && PX.off.has("src-air")) return { beta: 0, T: 2, tauA: 0, lie: 0, col: [1, 1, 1], scat: 0, deep: 22, parts: {} };
  // (under a closed roof of leaves the air is the wood's own: a good part of the way to its dew point, all but still, and no sun to burn off its mist)
  const c = of(region), open = cl ? cl.rh : 0.6, rh0 = open + (1 - open) * 0.45 * canopy, wind = (cl ? cl.wind : 6) * (1 - 0.8 * canopy), wx = weather || (cl && cl.weather) || "clear";
  const parts = {};
  parts.haze = 0.18 + 0.4 * Math.pow(clamp((rh0 - 0.3) / 0.7, 0, 1), 2.2);      // the specks swelling with the damp
  parts.fog = wx === "fog" ? 1.9 : 0;
  // mist: the air near its dew point and still, most at dawn (the night's cooling), lying low (a damp wood: its humidity's)
  const dawn = Math.max(0.6 * canopy, el < 10 ? 1 - clamp(el / 10, 0, 1) : 0), still = clamp(1 - wind / 8, 0, 1);
  parts.mist = (wx !== "fog" ? 0.9 * clamp((rh0 - 0.85) / 0.15, 0, 1) * still * (0.25 + 0.75 * dawn) : 0);
  parts.precip = wx === "rain" ? 0.45 : wx === "snow" ? 0.75 : wx === "storm" ? 0.85 : 0;
  parts.dust = rh0 < 0.4 && wind > 9 ? Math.min(0.35, (0.4 - rh0) * (wind - 9) * 0.12) : 0;
  parts.smoke = (c.smoke || 0) + ash;   // (c.smoke: what the land gives off whatever happens - a quiet vent's fumes, a burning seam)
  const beta = parts.haze + parts.fog + parts.mist + parts.precip + parts.dust + parts.smoke;
  const lie = clamp((parts.mist + parts.fog * 0.3) / Math.max(0.3, beta), 0, 1);
  // its colour: the sky's light it scatters, tinted by what it is (white droplets, warm dust and ash, green under leaves)
  let col = [1, 1, 1]; const tint = (t, k) => { col = col.map((v, i) => v + (t[i] - v) * k); };
  if (parts.dust + parts.smoke > 0) tint([1.12, 1.0, 0.82], clamp((parts.dust + parts.smoke) / beta, 0, 1));
  if (parts.precip) tint([0.94, 0.97, 1.0], 0.5);
  if (canopy) tint([0.70, 1.0, 0.62], 0.7 * Math.pow(1 - (parts.precip + parts.fog) / beta, 2));   // (the light that came through the leaves, on the wood's own air: what falls or drifts in from outside is lit by the open sky)
  const T = clamp(2 + beta * 4.2, 2, 9), tauA = 0.03 + 0.16 * Math.max(0, beta - 0.15);
  const scat = Math.min(1.6, (parts.haze - 0.18) * 1.6 + parts.mist * 1.2 + parts.fog * 0.4 + parts.dust * 2.3 + parts.smoke * 1.5 + 0.3 * (beta > 0 ? 1 : 0));
  // how deep it lies, m: a still night's mist a few metres on the ground, the heads of the trees standing out of it; the climbing sun lifts it as it thins; a fog's low part and a damp wood's air deeper
  const low = parts.mist + parts.fog * 0.3, deep = canopy ? 40 : low > 0 ? (parts.mist * (6 + 1.6 * clamp(el, 0, 10)) + parts.fog * 0.3 * 22) / low : 22;
  return { beta, T, tauA, lie, deep, col, scat, parts, roof: canopy };
}
/* The air over a country now, as its clouds are made of it (stage.js CloudField):
 *  - base: the height where rising air clouds over, metres: some 125 for each degree between the temperature and the dew point; dry: how dry the air is that they mix with, and are torn by (0..1);
 *  - was, since: the last weather that was not fair, and how long it has been gone, s (washed, restless air behind a front: towers); next, ahead: the weather to come, and when, s (the high and
 *    middle cloud run before it; its edge comes over the land); storm: how far off in time a storm is, past or to come, s (its towers' heads spread out into a veil). */
const FRONT_FAR = 4 * 3600e3;
function airColumn(region, t, seed = 0, lean = null) {
  const at = (u) => { const s = skyAt(region, u, seed, lean); return { s, wx: weatherOf(region, u, seed, s.sky) }; }, now = at(t), T = tempAt(region, t, seed, skyCloud(now.s.sky)), Td = dewAt(region, t, seed, now.s.sky);
  const out = { base: clamp(125 * (T - Td), 450, 2400), dry: 1 - rh(T, Td), was: null, since: Infinity, next: null, ahead: Infinity, storm: Infinity };
  for (let u = now.s.end + 1000; u < t + FRONT_FAR;) { const q = at(u), d = (q.s.start - t) / 1000; if (out.next === null && q.wx !== now.wx) { out.next = q.wx; out.ahead = d; } if (q.wx === "storm") { out.storm = Math.min(out.storm, d); break; } u = q.s.end + 1000; }
  for (let u = now.s.start - 1000; u > t - FRONT_FAR;) { const q = at(u), d = (t - q.s.end) / 1000; if (out.was === null && q.wx !== "clear") { out.was = q.wx; out.since = d; } if (q.wx === "storm") { out.storm = Math.min(out.storm, d); break; } u = q.s.start - 1000; }
  return out;
}
/* A spell's sky from a weather name (a pinned weather, an old name): what the air then makes of it. */
const skyOf = (wx) => wx === "rain" || wx === "snow" || wx === "shower" ? "wet" : wx === "gale" ? "storm" : wx || "clear";
Object.assign(PX, { airState, airColumn, historyAt, phenology, landKey, parseLand, snowLineOf, skyAt, solarWind, auroraAt, fallIn, windIn, unsettled, countryWeather, snowLying, groundWet, riverAt, yearPhase, tempAt, meanAt, dewAt, relHumidity: rh, windAt, weatherOf, climateAt, skyOf, COLD_SNOW, FOG_WIND });
})(typeof self !== "undefined" ? self : this);
