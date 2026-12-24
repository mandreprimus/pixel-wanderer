/* Which of the catalog's moments emerge from the world's rules, and the rule each emerges from. An emergent entry
 * happens because the sky, the air, the land and the living things make it so -
 * a rainbow wherever the sun is low and behind and rain is in the air before it, fireflies on a warm damp still
 * evening, frost glittering in a low sun - so its `when` is made here from the physical rules (PHYS), never a hand-set
 * list of countries and hours; it can happen in any country where they hold. Every other entry is authored: a story, a
 * festival, a person, a place, a wonder of this world's own (the moss turtle, the floating castle) - their `when` stays
 * theirs. Each entry is marked c.nature = "emergent" | "authored" (tests/checks.js 32). Loaded after the catalog. */
(function (G) {
"use strict";
const PW = G.PW, EV = PW.EV;
const el = (w) => w.sun()[0], wet = (w) => ["rain", "storm"].includes(w.weather), raining = (w) => wet(w) || (["rain", "storm"].includes(w.weatherPrev) && w.weatherT < 1);
const LAND = (w) => (PW.LAND && PW.LAND[w.region]) || {}, CL = (w) => (PW.CLIMATE_IN && PW.CLIMATE_IN[w.region]) || {};
const hum = (w) => { const sky = w.skyAt || PW.skyOf(w.weather); return PW.relHumidity(w.temp, PW.dewAt(w.region, w.now, w.seed, sky)); };
const flatHorizon = (w) => !!(LAND(w).coast || LAND(w).basin || LAND(w).relief >= 0.95);   // (the sea, a marsh, the salt, the cloud sea below the heights)
const openWater = (w) => !!(LAND(w).coast || LAND(w).basin || (PW.hasRiver && PW.hasRiver(w.region)) || (PW.lakeThreshold && PW.lakeThreshold(w.region) != null));
const freshWater = (w) => !!(LAND(w).basin === "marsh" || (PW.hasRiver && PW.hasRiver(w.region)) || (PW.lakeThreshold && PW.lakeThreshold(w.region) != null && !(PW.hotSpring && PW.hotSpring(w.region))));
const shedding = (w) => ["broadleaf", "ember"].includes(LAND(w).woods);   // (trees that blossom and drop their leaves)
/* The physical rules wonders come from (each (w) => bool). */
const PHYS = {
  // light in the air: a bow is the sun's (or the moon's) light turned back 42 degrees from the point opposite it, by
  // drops in the air in front of the watcher - so the light low (under 42) and shining, and rain falling or just passed
  rainbow: (w) => el(w) > 0 && el(w) < 42 && w.weather === "clear" && w.precipitation().rain > 0,
  moonbow: (w) => { const m = w.sky.moon(w.now); return el(w) < -10 && m[0] > 5 && m[0] < 42 && Math.abs(m[2] - 14) < 4 && !wet(w) && raining(w); },
  // ice crystals in the cold air, the sun low through them: haloes and their bright spots either side
  sunDogs: (w) => w.weather === "clear" && el(w) > 3 && el(w) < 30 && w.temp <= -2,
  // the last of the sun bent green over a flat clear horizon
  greenFlash: (w) => w.weather === "clear" && flatHorizon(w) && el(w) < 3 && el(w) > -1,
  // the high summer's mesosphere ice lit from below the horizon (the real sky: the weeks round the June solstice)
  noctilucent: (w) => { const m = w.date().getMonth(); return m >= 4 && m <= 7 && el(w) < -5 && el(w) > -14 && w.weather === "clear"; },
  // a low moon reddened by the long path through the air
  lowMoon: (w) => { const m = w.sky.moon(w.now); return el(w) < -10 && m[0] > 0 && m[0] < 12 && w.weather === "clear"; },
  // the aurora: a clear, dark sky, as near the pole as the sun's wind now carries it (climate.js auroraAt)
  aurora: (w) => el(w) < -12 && w.weather === "clear" && PW.auroraAt(w.region, w.now, w.seed).k > 0.05,
  // far storms flickering on a warm humid night
  heatLightning: (w) => el(w) < -8 && w.temp >= 15 && hum(w) >= 0.6 && !wet(w),
  // hot flat ground under a high sun: the air above it bends the sky
  mirage: (w) => w.weather === "clear" && el(w) > 35 && w.temp >= 24 && flatHorizon(w),
  // the sun out while rain still falls
  sunshower: (w) => w.sunshower() > 0.5,
  // weather's own moments
  gale: (w) => w.wind >= 14 && !wet(w), squall: (w) => w.weather === "snow" && w.wind >= 9, thunder: (w) => w.weather === "storm" || (w.weatherPrev === "storm" && w.weatherT < 1),
  flood: (w) => w.weatherPrev === "storm" || w.weather === "storm", windy: (w) => w.wind > 11, calm: (w) => w.wind < 8,
  // fog lying in the low ground below the watcher: the valleys of the heights at dawn, the river's vale
  cloudSea: (w) => w.weather === "fog" && el(w) > -6 && el(w) < 12 && LAND(w).relief >= 0.6, fogRiver: (w) => w.weather === "fog" && el(w) > -6 && el(w) < 12 && openWater(w),
  // the frost on everything after a freezing fog, in the low sun
  hoarfrost: (w) => el(w) > -4 && el(w) < 10 && w.temp <= -1 && w.weatherPrev === "fog",
  // the air full of what the land puts in it: spores where the fungi are, in a fog
  sporeFog: (w) => w.weather === "fog" && LAND(w).woods === "fungal",
  // wind through the crystals
  crystalChime: (w) => w.wind > 10 && LAND(w).woods === "crystal",
  // living things at their hours, in their weather
  fireflies: (w) => el(w) < -6 && w.temp >= 12 && hum(w) >= 0.7 && w.wind < 8 && !wet(w),
  glowTide: (w) => el(w) < -10 && w.temp >= 13 && (LAND(w).coast || LAND(w).basin === "marsh") && !wet(w),
  dragonflies: (w) => el(w) > 2 && w.temp >= 18 && freshWater(w) && !wet(w),
  frogChoir: (w) => el(w) < 4 && el(w) > -10 && w.temp >= 11 && freshWater(w) && CL(w).damp >= 0.8,
  hawk: (w) => el(w) > 2 && !wet(w) && LAND(w).woods !== "fungal" && (LAND(w).relief >= 0.6 || LAND(w).woods === "none" || LAND(w).farmed >= 0.6),
  thermal: (w) => el(w) > 30 && w.temp >= 16 && w.weather === "clear" && LAND(w).woods !== "conifer",
  murmuration: (w) => el(w) < 4 && el(w) > -8 && ((!w.rising && w.land.turn > 0.3) || w.temp <= 6) && !wet(w) && (LAND(w).farmed >= 0.5 || openWater(w)),
  swallowsLow: (w) => el(w) > 2 && EV.insects(w) && (wet(w) ? false : hum(w) >= 0.75),
  thistledown: (w) => el(w) > 2 && !w.rising && w.land.leaf > 0.5 && w.wind > 6 && !wet(w) && LAND(w).farmed >= 0.2,
  finches: (w) => el(w) > 2 && !wet(w) && (LAND(w).farmed >= 0.2 || openWater(w)),
  hedgehog: (w) => el(w) < 4 && el(w) > -10 && w.temp >= 5 && ["broadleaf", "heath"].includes(LAND(w).woods),
  snailRain: (w) => !wet(w) && ["rain", "storm"].includes(w.weatherPrev) && w.temp >= 6 && CL(w).damp >= 0.45,
  leafWhirl: (w) => shedding(w) && w.land.turn > 0.3 && w.land.fall < 0.95 && w.wind > 11,
  petalStorm: (w) => shedding(w) && w.land.bloom > 0 && w.wind > 9 && !wet(w),
};
/* The emergent entries: the rule each emerges from (and, where its countries were a list restating where the rule holds,
 * every country: the rule decides). */
const EMERGENT = {
  "double-rainbow": ["rainbow"], moonbow: ["moonbow"], "sun-dogs": ["sunDogs", true], "green-flash": ["greenFlash", true], noctilucent: ["noctilucent", true],
  "red-moon": ["lowMoon"], "heat-lightning": ["heatLightning", true], mirage: ["mirage", true], sunshower: ["sunshower"], gale: ["gale", true],
  "snow-squall": ["squall", true], "ball-lightning": ["thunder"], "road-flooded": ["flood"], "cloud-sea": ["cloudSea", true], "fog-river": ["fogRiver", true],
  hoarfrost: ["hoarfrost", true], "spore-fog": ["sporeFog", true], "crystal-chime": ["crystalChime", true], "firefly-blizzard": ["fireflies"],
  "glow-tide": ["glowTide"], dragonflies: ["dragonflies", true], "frog-choir": ["frogChoir", true], hawk: ["hawk", true], "stork-thermal": ["thermal"],
  murmuration: ["murmuration", true], "swallows-low": ["swallowsLow", true], thistledown: ["thistledown", true], "finch-flock": ["finches", true],
  hedgehog: ["hedgehog", true], snail: ["snailRain", true], "leaf-whirl": ["leafWhirl"], "petal-storm": ["petalStorm", true], "windmills-stop": ["calm"], "hat-blown": ["windy"],
};
const ANY = PW.ORDER;
for (const c of PW.CATALOG) {
  const e = EMERGENT[c.id];
  if (!e) { c.nature = "authored"; continue; }
  const f = PHYS[e[0]]; if (!f) throw new Error("wonders.js: no rule " + e[0]);
  c.when = Object.assign((w) => f(w), { phys: e[0] }); c.nature = "emergent";
  if (e[1]) c.regions = ANY;
}
PW.PHYS = PHYS; PW.EMERGENT = EMERGENT;
// (the aurora on the world - its night's flag, world.js - by the same rule)
PW.auroraNight = PHYS.aurora;
})(typeof self !== "undefined" ? self : this);
