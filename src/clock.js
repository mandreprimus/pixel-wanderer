/* Pixel Wanderer: the real sky (sun and moon from astronomy) and the world's own calendar
 * (rose-moon months, regional seasons). A port of clock.py.
 *
 * The Python program used the astral library; the browser uses the formulas of SunCalc
 * (Vladimir Agafonkin, BSD-2-Clause, github.com/mourner/suncalc), which come from Astronomy
 * Answers' articles on the positions of the sun and moon. Approximate ephemerides. */
(function (G) {
"use strict";
const PW = G.PW;
const { CLIMATE, Rng, clamp } = PW;

/* Whose sky: the viewer's. The place set for this install (place.json beside the app, {"lat": .., "lon": ..}, read by
 * wanderer.js: PW.setPlace), else a city in the viewer's own time zone, else the time zone's middle at 40 N. Accurate to a
 * few hundred kilometres is enough: the sky looks the same, and the clock agrees with it. */
const ZONES = {
  "America/New_York": [40.71, -74.01], "America/Toronto": [43.65, -79.38], "America/Chicago": [41.88, -87.63], "America/Denver": [39.74, -104.99],
  "America/Phoenix": [33.45, -112.07], "America/Los_Angeles": [34.05, -118.24], "America/Vancouver": [49.28, -123.12], "America/Anchorage": [61.22, -149.9],
  "Pacific/Honolulu": [21.31, -157.86], "America/Halifax": [44.65, -63.57], "America/St_Johns": [47.56, -52.71], "America/Mexico_City": [19.43, -99.13],
  "America/Bogota": [4.71, -74.07], "America/Lima": [-12.05, -77.04], "America/Santiago": [-33.45, -70.67], "America/Sao_Paulo": [-23.55, -46.63],
  "America/Argentina/Buenos_Aires": [-34.6, -58.38], "Atlantic/Reykjavik": [64.15, -21.94], "Europe/London": [51.51, -0.13], "Europe/Dublin": [53.35, -6.26],
  "Europe/Lisbon": [38.72, -9.14], "Europe/Madrid": [40.42, -3.7], "Europe/Paris": [48.86, 2.35], "Europe/Brussels": [50.85, 4.35],
  "Europe/Amsterdam": [52.37, 4.9], "Europe/Berlin": [52.52, 13.4], "Europe/Zurich": [47.37, 8.54], "Europe/Rome": [41.9, 12.5],
  "Europe/Vienna": [48.21, 16.37], "Europe/Prague": [50.08, 14.44], "Europe/Warsaw": [52.23, 21.01], "Europe/Stockholm": [59.33, 18.07],
  "Europe/Oslo": [59.91, 10.75], "Europe/Copenhagen": [55.68, 12.57], "Europe/Helsinki": [60.17, 24.94], "Europe/Athens": [37.98, 23.73],
  "Europe/Istanbul": [41.01, 28.98], "Europe/Kiev": [50.45, 30.52], "Europe/Kyiv": [50.45, 30.52], "Europe/Moscow": [55.76, 37.62],
  "Africa/Cairo": [30.04, 31.24], "Africa/Lagos": [6.52, 3.38], "Africa/Nairobi": [-1.29, 36.82], "Africa/Johannesburg": [-26.2, 28.05],
  "Asia/Dubai": [25.2, 55.27], "Asia/Tehran": [35.69, 51.39], "Asia/Karachi": [24.86, 67.0], "Asia/Kolkata": [28.61, 77.21], "Asia/Calcutta": [28.61, 77.21],
  "Asia/Dhaka": [23.81, 90.41], "Asia/Bangkok": [13.76, 100.5], "Asia/Jakarta": [-6.2, 106.85], "Asia/Singapore": [1.35, 103.82],
  "Asia/Shanghai": [31.23, 121.47], "Asia/Hong_Kong": [22.32, 114.17], "Asia/Taipei": [25.03, 121.57], "Asia/Manila": [14.6, 120.98],
  "Asia/Seoul": [37.57, 126.98], "Asia/Tokyo": [35.68, 139.69], "Australia/Perth": [-31.95, 115.86], "Australia/Adelaide": [-34.93, 138.6],
  "Australia/Brisbane": [-27.47, 153.03], "Australia/Sydney": [-33.87, 151.21], "Australia/Melbourne": [-37.81, 144.96], "Pacific/Auckland": [-36.85, 174.76],
};
function zonePlace() {
  let z = ""; try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
  if (ZONES[z]) return ZONES[z];
  return [40, Math.max(-180, Math.min(180, -new Date().getTimezoneOffset() / 4))];   // (the zone's middle: 15 degrees an hour)
}
let [LAT, LON] = zonePlace();

/* ---------------------------------------------------------------- SunCalc's formulas */
const rad = Math.PI / 180, DAY = 864e5, J1970 = 2440588, J2000 = 2451545, OBL = rad * 23.4397;
const toDays = (ms) => ms / DAY - 0.5 + J1970 - J2000;
const rightAscension = (l, b) => Math.atan2(Math.sin(l) * Math.cos(OBL) - Math.tan(b) * Math.sin(OBL), Math.cos(l));
const declination = (l, b) => Math.asin(Math.sin(b) * Math.cos(OBL) + Math.cos(b) * Math.sin(OBL) * Math.sin(l));
const azimuth = (Hh, phi, dec) => Math.atan2(Math.sin(Hh), Math.cos(Hh) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
const altitude = (Hh, phi, dec) => Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(Hh));
const sidereal = (d, lw) => rad * (280.46061837 + 360.98564736629 * d) - lw;
function sunCoords(d) {
  const t = d / 36525, M = rad * (357.52911 + 35999.05029*t - .0001537*t*t);
  const centre = (1.914602 - .004817*t)*Math.sin(M) + .019993*Math.sin(2*M) + .000289*Math.sin(3*M);
  const L = rad * (280.46646 + 36000.76983*t + .0003032*t*t + centre - .00569 - .00478*Math.sin(rad*(125.04-1934.136*t)));
  return { L, dec: declination(L, 0), ra: rightAscension(L, 0) };
}
function moonCoords(d) {
  const L = rad * (218.316 + 13.176396 * d), M = rad * (134.963 + 13.064993 * d), F = rad * (93.272 + 13.229350 * d);
  const D = rad * (297.85 + 12.190749 * d), S = rad * (357.529 + .98560028 * d);
  const l = L + rad * (6.289 * Math.sin(M) + 1.274 * Math.sin(2*D-M) + .658 * Math.sin(2*D)
    + .214 * Math.sin(2*M) - .186 * Math.sin(S) - .114 * Math.sin(2*F));
  const b = rad * (5.128 * Math.sin(F) + .28 * Math.sin(M+F) + .277 * Math.sin(M-F) + .173 * Math.sin(2*D-F));
  return { ra: rightAscension(l, b), dec: declination(l, b),
    dist: 385001 - 20905 * Math.cos(M) - 3699 * Math.cos(2*D-M) - 2956 * Math.cos(2*D) - 570 * Math.cos(2*M) };
}
const refraction = (h) => { h = Math.max(h, 0); return 0.0002967 / Math.tan(h + 0.00312536 / (h + 0.08901179)); };

/* Degrees above the horizon and compass azimuth (from north, clockwise), as astral gave them. */
function sunPos(ms) {
  const d = toDays(ms), c = sunCoords(d), phi = rad * LAT, Hh = sidereal(d, rad * -LON) - c.ra;
  return [altitude(Hh, phi, c.dec) / rad, azimuth(Hh, phi, c.dec) / rad + 180];
}
/* Moon: elevation, azimuth and phase on astral's 0..28 scale (14 = full). */
function moonPos(ms) {
  const d = toDays(ms), c = moonCoords(d), phi = rad * LAT, Hh = sidereal(d, rad * -LON) - c.ra;
  let h = altitude(Hh, phi, c.dec);
  h = Math.atan2(Math.sin(h) - 6378 / c.dist, Math.cos(h));
  h += refraction(h);
  const s = sunCoords(d), sdist = 149598000;
  const ph = Math.acos(Math.sin(s.dec) * Math.sin(c.dec) + Math.cos(s.dec) * Math.cos(c.dec) * Math.cos(s.ra - c.ra));
  const inc = Math.atan2(sdist * Math.sin(ph), c.dist - sdist * Math.cos(ph));
  const angle = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - c.ra),
    Math.sin(s.dec) * Math.cos(c.dec) - Math.cos(s.dec) * Math.sin(c.dec) * Math.cos(s.ra - c.ra));
  const phase = 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / Math.PI;
  return [h / rad, azimuth(Hh, phi, c.dec) / rad + 180, phase * 28];
}

/* ---------------------------------------------------------------- the world's calendar */
const ROSE_CYCLE = 11.3;                 // days: the invented second moon
const YEAR = 8 * ROSE_CYCLE;             // a world year is 8 rose moons, 90.4 days
const SEASON_NAMES = ["spring", "summer", "autumn", "winter"];
const BLEND_DAYS = 3.0;
const ROSE_EPOCH = new Date(2026, 0, 1).getTime();   // a full rose moon

class Sky {
  constructor() { this.memo = new Map(); }
  sun(ms) { return sunPos(ms); }
  moon(ms) { return moonPos(ms); }
  rosePhase(ms) { return (((ms - ROSE_EPOCH) / DAY / ROSE_CYCLE + 0.5) % 1 + 1) % 1; }   // 0 new, 0.5 full
  /* The rose moon trails the sun across the sky by its phase, as a real moon does. */
  rose(ms) {
    const p = this.rosePhase(ms), d = toDays(ms), l = sunCoords(d).L + 2 * Math.PI * p;
    const b = rad * 4 * Math.sin(2 * Math.PI * p), dec = declination(l, b);
    const h = sidereal(d, -LON * rad) - rightAscension(l, b);
    return [altitude(h, LAT * rad, dec) / rad, azimuth(h, LAT * rad, dec) / rad + 180, p];
  }
  worldEpoch(firstStart) {
    const n = Math.floor((firstStart - ROSE_EPOCH) / DAY / ROSE_CYCLE);
    return ROSE_EPOCH + n * ROSE_CYCLE * DAY;
  }
}

/* -> { season, next, blend 0..1, year, day, cycle } */
function worldSeason(ms, region, epoch) {
  const days = (ms - epoch) / DAY, year = Math.floor(days / YEAR) + 1, d = ((days % YEAR) + YEAR) % YEAR;
  const bounds = [0];
  for (const f of CLIMATE[region]) bounds.push(bounds[bounds.length - 1] + f * YEAR);
  let i = 0;
  while (i < 3 && d >= bounds[i + 1]) i++;
  const end = bounds[i + 1];
  const after = d - bounds[i] < BLEND_DAYS/2;
  const outgoing = after ? (i+3)%4 : i;
  let t = Math.max(0, .5 + (d - (after ? bounds[i] : end)) / BLEND_DAYS);
  t = t * t * (3 - 2 * t);
  return { season: SEASON_NAMES[i], from: SEASON_NAMES[outgoing], next: SEASON_NAMES[(outgoing + 1) % 4], blend: t, year, day: d, cycle: Math.floor(d / ROSE_CYCLE),
    left: end - d, since: d - bounds[i] };   // days to the next season, days into this one
}

/* The solstices and the March equinox for a year, worked out from the sun itself: the day
 * of the highest or lowest noon sun, or the day the noon sun stands at 90 - latitude. */
const astroCache = {};
function astroDays(year) {
  if (astroCache[year]) return astroCache[year];
  const crossing = (month, angle) => {
    let lo = Date.UTC(year, month - 1, 14), hi = lo + 14 * DAY;
    for (let n = 0; n < 26; n++) {
      const mid = (lo + hi) / 2;
      if (Math.sin(sunCoords(toDays(mid)).L - angle * rad) < 0) lo = mid;
      else hi = mid;
    }
    const date = new Date(hi);
    return [date.getMonth() + 1, date.getDate()];
  };
  return astroCache[year] = { march: crossing(3,0), june: crossing(6,90), september: crossing(9,180), december: crossing(12,270) };
}
/* Is ms on that day (june | december | march | september)? */
function isAstroDay(ms, which) { const d = new Date(ms), [m, day] = astroDays(d.getFullYear())[which]; return d.getMonth() + 1 === m && d.getDate() === day; }

/* Each day's sky character: every sunrise and sunset differs, like real ones. */
const dayOrdinal = (ms) => { const t = new Date(ms); return Math.round(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY); };
const dayCache = new Map();
function dayParams(ms, worldSeed) {
  const ord = dayOrdinal(ms), key = ord + ":" + worldSeed;
  if (dayCache.has(key)) return dayCache.get(key);
  const r = new Rng([ord, worldSeed]);
  const palettes = [                     // (horizon, upper glow) for golden hour
    [[255, 150, 70], [250, 110, 120]],   // fire
    [[255, 180, 120], [240, 140, 180]],  // rose
    [[255, 200, 120], [200, 140, 210]],  // violet
    [[255, 210, 140], [255, 170, 90]],   // gold
    [[240, 170, 150], [170, 150, 200]],  // muted lilac
    [[255, 120, 60], [200, 70, 90]],     // deep red
  ];
  const p = { dawn: palettes[r.integers(6)], dusk: palettes[r.integers(6)], glowHeight: r.uniform(0.18, 0.45),
    intensity: r.uniform(0.6, 1.15), hueJitter: r.uniform(-0.08, 0.08), horizonClouds: r.uniform(0, 1), starSeed: r.integers(1 << 30) };
  if (dayCache.size > 8) dayCache.clear();
  dayCache.set(key, p);
  return p;
}

/* ---- The moons of this world (the engine's sky draws any list of moons: sky.js renderSky). */
const MARIA = [[-0.38, -0.3, 0.3], [0.08, -0.48, 0.22], [-0.12, 0.18, 0.27], [0.42, 0.3, 0.17], [-0.5, 0.42, 0.14]];   // the moon's seas: [u, v, radius] on its disc (1 = its edge)
/* The moons in the sky now, one list for the sky's drawing (renderSky) and the light (lightSources, the glints): from the
 * moon's and the rose moon's [elevation, azimuth, phase] (clock.js: the moon's phase in days of 28, the rose moon's 0..1)
 * and what a catalog moment does to them (look: the red moon, the harvest moon - { moonCol, moonR, moonK, moonFace };
 * occult: the rose moon slipping behind the moon; twin: the twin-moon night, both full and larger, paired). Each: { id, el,
 * az, p (0 new, 0.5 full), illum, r (px), col (its face's colour), k (its light against the full moon's: the rose moon's
 * disc is smaller), face (how it is drawn) }.
 * The rose moon: an invented moon, a third the moon's width in the sky's own scale - drawn 4 px to the
 * moon's 6 - so its light is that much less (its disc's area, 0.44) and rose, as its face is. */
const moonList = function (moon, rose, twin = false, look = null) {
  const L = look || {}, wrap = (p) => ((p % 1) + 1) % 1;
  const out = [{ id: "moon", el: moon[0], az: moon[1], p: wrap(moon[2] / 28), r: L.moonR || 6, col: L.moonCol || [238, 236, 218], k: L.moonK ?? 1, face: L.moonFace || "moon" },
    { id: "rose", el: rose[0], az: rose[1], p: wrap(rose[2]), r: 4, col: [246, 188, 196], k: 0.44, face: "rose" }];
  for (const o of out) { if (twin) { o.p = 0.5; o.r += 2; o.twin = true; } o.illum = (1 - Math.cos(2 * Math.PI * o.p)) / 2; }
  if (L.occult != null) {                                 // (the rose moon behind the moon: its light by how much of its disc shows)
    const [m, r] = out, dx = (L.occult * 2 - 1) * (m.r + r.r + 4);
    const [x,y] = PW.skyXY(m.el,m.az);
    [r.el,r.az] = PW.skyAngles(x + dx, y - 1);
    const d = Math.hypot(dx,1), a = m.r, b = r.r;
    const segment = (u,v) => {
      const angle = Math.acos(clamp((d*d + u*u - v*v)/(2*d*u),-1,1));
      return u*u*(angle - Math.sin(angle)*Math.cos(angle));
    };
    r.k *= clamp(1 - (segment(a,b)+segment(b,a))/(Math.PI*b*b),0,1);
    r.occult = L.occult; r.pass = { of: "moon", t: L.occult };
  }
  for (const o of out) if (o.face === "harvest" || o.face === "red") o.halo = 4.5;   // (a moon low through a long path of air: a broader glow)
  return out;
};
/* Each moon its own face as a factor on its colour at (u, v) on its disc (1 its edge), q its distance
 * from the middle:
 *  - the moon: its seas, a few grey patches fixed on its face, cooler and a step darker than the highlands;
 *  - the harvest moon: the full moon low in September's long dusk, amber through a long path of air, broad - its seas warm
 *    brown, the lower limb a shade deeper (more air under it);
 *  - the red moon: the moon low through smoke or dust, dark copper - its seas nearly lost, darker toward the limb all round
 *    (the photographs: a dim, even, reddened disc, no bright edge);
 *  - the rose moon: not a copy of the moon in pink - a small icy moon, one great bright crater high on its left with its
 *    rays, a darker rose band across its lower half, a pale cap. */
function moonFace(m, u, v, q) {
  const sea = MARIA.some(([a, b, r]) => (u - a) * (u - a) + (v - b) * (v - b) < r * r);
  if (m.face === "rose") {
    const cr = Math.hypot(u + 0.3, v + 0.28);
    if (cr < 0.24) return [1.14, 1.12, 1.1];                                   // the crater's floor, bright ice
    if (cr < 0.42) return [0.86, 0.8, 0.84];                                   // its rim's shadowed ring
    if (v > 0.18 && v < 0.55) return [0.84, 0.76, 0.82];                       // the band
    if (v < -0.62) return [1.08, 1.08, 1.1];                                   // the cap
    return [1, 1, 1];
  }
  if (m.face === "red") { const l = q > 0.7 ? 0.8 : 1; return sea ? [0.82 * l, 0.74 * l, 0.76 * l] : [l, l, l]; }
  if (m.face === "harvest") { const l = v > 0.45 ? 0.9 : 1; return sea && m.r >= 5 ? [0.84 * l, 0.76 * l, 0.7 * l] : [l, l * 0.98, l * 0.94]; }
  return sea && m.r >= 5 ? [0.8, 0.82, 0.88] : [1, 1, 1];
}
PW.setup({ moonFaces: { moon: moonFace, rose: moonFace, red: moonFace, harvest: moonFace } });   // (each moon's face, by its name: sky.js draws it)
PW.setup({ calendar: { year: YEAR, seasons: SEASON_NAMES, sunPos } });   // (the world's year and the real sun, for the climate: climate.js)
/* The sky over a given place (place.json): before a world is made from it. */
function setPlace(lat, lon) {
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return;
  LAT = lat; LON = lon; PW.LAT = lat; PW.LON = lon;
  for (const k of Object.keys(astroCache)) delete astroCache[k];
}
PW.solarDeclination = ms => sunCoords(toDays(ms)).dec / rad;
const starHour = ms => sidereal(toDays(ms), -LON * rad) / (15 * rad);
Object.assign(PW, { starHour, setPlace, moonList, astroDays, isAstroDay, LAT, LON, DAY, sunPos, moonPos, Sky, worldSeason, dayParams, dayOrdinal, ROSE_CYCLE, YEAR, SEASON_NAMES });
})(typeof self !== "undefined" ? self : this);
