/* Pixel Wanderer: sky, light and clouds, driven continuously by the real sun's elevation, the
 * day's own character, the region and the weather. A port of sky.py.
 *
 * lightState runs on the page every frame (it is cheap); renderSky and renderSheet run
 * in the workers. */
(function (G) {
"use strict";
const PX = G.PX;
const { W, H, HORIZON, bayer, hash2, hash01, fbm1, fbm2, lerp, C, clamp, Layer } = PX;

const v3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sc3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const clip3 = (a, lo = 0, hi = 1) => a.map((v) => clamp(v, lo, hi));

function smooth(e0, e1, x) { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }

/* keys: [elevation, value]; piecewise linear in elevation. Values are numbers or 3-vectors. */
function interp(keys, el) {
  const mix = (a, b, t) => (Array.isArray(a) ? v3(a, b, t) : a + (b - a) * t);
  if (el <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [e0, a] = keys[i], [e1, b] = keys[i + 1];
    if (el <= e1) return mix(a, b, (el - e0) / (e1 - e0));
  }
  return keys[keys.length - 1][1];
}

// weather: [what of the direct light is left, the dome's gain (of the clear sky and the cloud-scattered sun), grey-out of the
// sky's colours]. An overcast noon's light about a third of a clear one's, all of it the sky's (no direct sun, no cast shadow)
const WEATHER_DIM = { clear: [1.0, 1.0, 0.0], overcast: [0.0, 0.7, 0.55], rain: [0.0, 0.45, 0.78],
  fog: [0.12, 0.8, 0.70], snow: [0.03, 0.75, 0.86], storm: [0.0, 0.22, 0.9] };   // a storm's sky is the cloud's colour nearly to the horizon
const CONTRAST = { clear: 1.0, overcast: 0.9, rain: 0.86, fog: 0.78, snow: 0.9, storm: 0.84 };

/* The sky as the eye has it, from the air's own sum (atmosphere.js): each height and bearing's light, exposed for how bright the whole sky is (an eye opens as
 * it darkens: what is a thousandth as bright looks about a third), its colour kept as it brightens. The only hand in it is a print's: every colour, at every
 * hour, a tenth stronger (GAIN). Kept for a tenth of a degree of the sun's height. */
const VIEW = [0.3, 1, 2.2, 4, 6.5, 10, 15, 22], ROUND = [0, 8, 20, 38, 60, 90, 125, 180], GAIN = 1.1, SHOWN = 0.80, HIGH = 21;          // HIGH: how high the picture's top looks, by the camera the land is seen through
const domes = new Map(), lumi = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; let NOONLIT = 0; const NOON = [];
function domeOf(A, el) {
  if (!NOONLIT) { const plain = PX.atmosphere({ haze: 0.08 }); NOONLIT = 1; NOONLIT = domeOf(plain, 50).whole; domes.clear(); const P = domeOf(plain, 50); NOON.push(P.at(0.8, 90), P.at(HIGH, 90)); }   // (a plain day's noon, which all else is held against)
  const key = Math.round(el * 10); let m = domes.get(A); if (!m) { if (domes.size > 6) domes.delete(domes.keys().next().value); domes.set(A, m = new Map()); } let d = m.get(key); if (d) return d; if (m.size > 60) m.clear();
  const G = VIEW.map((v) => ROUND.map((a) => A.sky(key / 10, v, a))); let w = 0, s = 0; G.forEach((r, j) => r.forEach((c, i) => { const k = (j < 2 ? 0.5 : 1) * (i < 4 ? 0.08 : 1); w += k; s += k * Math.min(lumi(c), 1); }));
  const whole = Math.max(1e-9, s / w), ev = SHOWN * Math.pow(whole / NOONLIT, 0.11) / whole * 0.72;
  const show = (c) => { const L = lumi(c), k = c.map((v) => Math.max(0, L + (v - L) * GAIN) * ev), t = Math.max(...k); return k.map((v) => 1.12 * v / (1 + 1.12 * t)); }, S = G.map((r) => r.map(show));
  const mean = [0, 1, 2].map((c) => G.reduce((a, r) => a + r[4][c] + r[6][c], 0) / G.length / 2);   // (the dome's light on what hangs in it)
  d = { whole, show, mean, form: (e) => formOf(A, m, e), sunAt: (off, km) => A.sun(key / 10 + off, km), up: A.sun(el, 5), at(v, a) { let j = 0; while (j < VIEW.length - 2 && VIEW[j + 1] < v) j++; let i = 0; while (i < ROUND.length - 2 && ROUND[i + 1] < a) i++; const y = clamp((v - VIEW[j]) / (VIEW[j + 1] - VIEW[j]), 0, 1), x = clamp((a - ROUND[i]) / (ROUND[i + 1] - ROUND[i]), 0, 1); return v3(v3(S[j][i], S[j][i + 1], x), v3(S[j + 1][i], S[j + 1][i + 1], x), y); } };
  m.set(key, d); return d;
}
/* Where in a clear sky its light comes from, the sun (or the moon) e degrees up: the whole dome's light added up for a level surface, and against that, channel by
 * channel, how much more a surface standing upright gets than half of it (belt: a sky brighter low down than overhead lights walls), and how much more again one turned to
 * the bright side (side; one turned from it loses as much) - the first two terms of the dome's sum over a facing's half of the sky, which is nearly all of it. */
function formOf(A, kept, e) {
  const k = "f" + Math.round(e * 4); let r = kept.get(k); if (r) return r;
  const h = [0, 0, 0], v = [0, 0, 0], f = [0, 0, 0];
  for (const [up, d] of [[4, 8], [13, 10], [25, 14], [40, 16], [56, 16], [77, 26]]) for (let az = 15; az < 180; az += 30) { const L = A.sky(Math.round(e * 4) / 4, up, az), c = Math.cos(up * Math.PI / 180), w = c * d;
    for (let i = 0; i < 3; i++) { h[i] += L[i] * w * Math.sin(up * Math.PI / 180); v[i] += L[i] * w * c / Math.PI; f[i] += L[i] * w * c * Math.cos(az * Math.PI / 180) / 2; } }
  r = { belt: h.map((q, i) => q > 1e-12 ? clamp(v[i] / q - 0.5, -0.25, 0.5) : 0), side: h.map((q, i) => q > 1e-12 ? clamp(f[i] / q, 0, 0.9 * (0.5 + clamp(v[i] / q - 0.5, -0.25, 0.5))) : 0) };
  kept.set(k, r); return r;
}
/* A cloud's own light: the sun as it stands from up there, km high and off degrees nearer the sunset (or farther from it) than we are, thrown back by
 * its lit side; the dome's on its shaded side, bluer than its lit one, with a little of the sun's come through. So one evening the low clouds go grey while the high still
 * burn, gold turning to red as the ground's edge comes up between them and the sun. The eye opens for the lit side, and the shaded one is as much darker as it is
 * (each opened for by itself, the two came out nearly alike). By night the dark cloud's own colour, and on its lit side the moon's (moon: its light against the night sky's, by
 * channel). -> { lit, shade }, as seen (display). */
function cloudsBy(D, el, tint, dfac, night, dark, about, moon = null) {   // about: the sky as drawn round it, which its shaded side faces
  const kept = new Map(), top = Math.max(...tint), soft = tint.map((v) => Math.pow(v / top, 0.25)), own = night[1].map(PX.srgb2lin), sky = about.map(PX.srgb2lin), skyL = Math.max(1e-6, lumi(sky));
  return (km, off = 0) => { const k = km + "|" + off; let r = kept.get(k); if (r) return r; const S = [-0.8, -0.4, 0, 0.4, 0.8].reduce((a, o, i) => { const c = D.sunAt(off + o, km * (1 + 0.06 * (i - 2))); return a.map((v, q) => v + c[q] / 5); }, [0, 0, 0]).map((v) => v * Math.max(0.15, dfac)), low = 1 - smooth(4, 14, el);   // (thin cloud near a low sun is lit through; a cloud is not one place: its light is taken over a little of the sun's way and of its own height)
    const lit = S.map((v, i) => v * (0.50 - 0.16 * low) + D.mean[i]), seen = D.show(lit), L = lumi(seen), dim = clamp(lumi(D.mean) * 1.15 / Math.max(1e-9, lumi(lit)), 0.24, 0.8), shade = sky.map((v, i) => L * dim * (0.88 * v / skyL + 0.12 * seen[i] / Math.max(1e-9, L)));
    r = { lit: clip3(seen.map((v, i) => v * soft[i] + own[i] * dark * (1 + (moon ? moon[i] : 0))).map(PX.lin2srgb)), shade: clip3(shade.map((v, i) => v + own[i] * dark * 0.6).map(PX.lin2srgb)) }; kept.set(k, r); return r; };
}
/* Everything a frame needs to colour itself. Continuous in sun elevation. */
function lightState(region, el, weather, dayp, morning, moonEl, moonIllum, weatherMix, air = null) {
  const R = PX.PLACES[region];                          // (its sky and night colours, its canopy: px.js places)
  // nights are a deep, saturated, readable blue (as in 16-bit games), each region keeping a trace of its own hue
  const blueN = (c, b) => C(c.map((v, i) => v * 0.4 + b[i] * 0.6));
  const dtop = C(R.sky[0]), dbot = C(R.sky[1]), ntop = blueN(R.night[0], [16, 30, 92]), nbot = blueN(R.night[1], [46, 78, 150]);
  // the air (climate.js airState), with what this day's holds (dayp: ozone, haze carried in from far off, haze above the weather), and the sky it makes
  air = air || PX.airState(region, null, el, weather, R && R.canopy ? 1 : 0);
  const pt = air.parts || {}, dust = clamp(((pt.dust || 0) + (pt.smoke || 0)) / Math.max(0.05, air.beta), 0, 1), q = (v, s) => Math.round(v / s) * s;
  const D = domeOf(PX.atmosphere({ haze: q(clamp((0.03 + air.tauA) * (dayp.load || 1), 0.02, 0.6), 0.02), dust: q(dust, 0.1), ozone: q(dayp.ozone || 300, 10), high: q(dayp.high || 0, 0.01) }), el);
  const from = air.sunAz ?? (morning ? 100 : 260), south = Math.abs(((180 - from) % 360 + 540) % 360 - 180);   // (we look south)
  const night = 1 - smooth(-15, -6, el), dark = 1 - smooth(-13, -5, el), own = 0.35 + 0.65 * smooth(0, 12, el);
  // each country's own air: its noon's colours against this world's plain noon, wholly by day and the less the lower the sun, when it is the sun's road through the air that tells
  const tint = (v) => { const t = clamp(v / HIGH, 0, 1); return [0, 1, 2].map((i) => { const mine = PX.srgb2lin(dbot[i]) * (1 - t) + PX.srgb2lin(dtop[i]) * t, plain = NOON[0][i] * (1 - t) + NOON[1][i] * t; return Math.pow(mine / plain, own); }); };
  const seenAt = (v, a) => { const c = D.at(v, a), f = tint(v), t = clamp(v / HIGH, 0, 1), n = v3(nbot, ntop, t); return clip3(c.map((x, i) => PX.lin2srgb(PX.srgb2lin(n[i]) * dark + x * f[i]))); };
  let top = seenAt(HIGH, south), mid = seenAt(9, south), bot = seenAt(0.8, south); const hz = seenAt(1.5, 6);
  let [dfac, afac, grey] = WEATHER_DIM[weather];
  if (weatherMix) {
    const b = WEATHER_DIM[weatherMix[0]], t = weatherMix[1];
    dfac += (b[0] - dfac) * t; afac += (b[1] - afac) * t; grey += (b[2] - grey) * t;
  }
  const gm = (top[0] + top[1] + top[2] + mid[0] + mid[1] + mid[2] + bot[0] + bot[1] + bot[2]) / 9;
  const gl = [gm, gm * 1.02, gm * 1.06].map((v) => v * (weather === "storm" ? 0.62 : weather === "rain" ? 0.74 : 1.05));   // the cloud's grey (no floor: a cloud at night is as dark as the night)
  top = v3(top, sc3(gl, 0.95), grey * 0.9); mid = v3(mid, gl, grey); bot = v3(bot, sc3(gl, 1.05), grey * 0.85);
  const gold = smooth(-6, -1, el) * (1 - smooth(5, 10, el)) * (1 - grey);     // golden hour: the last ~6 degrees and the first of twilight
  // the air (climate.js airState): how thick it is gives the haze by depth (Koschmieder: a layer d deep keeps exp(-beta d)
  // of its light, hazeAt) and a paler, whiter sky; its colour tints the airlight
  const beta = air.beta, clear3 = [top, mid, bot];
  bot = bot.map((v, i) => clamp(v * air.col[i], 0, 1));
  const hazeK = 1 - Math.exp(-beta);
  let contrast = CONTRAST[weather];
  if (night > 0.5) contrast *= 0.94;
  const off = PX.off, has = (t) => !!(off && off.has(t));
  const cover = clamp(air.cover || 0, 0, 1) * 0.28 * (1 - smooth(5, 14, el)) * smooth(-7, -3, el), under = v3(v3(top, mid, 0.4), cloudsBy(D, el, tint(12), dfac, [ntop, nbot], dark, v3(top, mid, 0.4))(5, 0).lit, cover);   // (a sky of lit cloud lights the land in its own colour)
  const S = PX.lightSources(el, moonEl, moonIllum, dfac, afac, under, sc3(v3(top, mid, 0.5), 1), air, D.form);
  // the light's books (pw ledger: PX.off src-sun, src-moon, src-sky): a source switched off gives nothing; the exposure is
  // the whole scene's whatever is off, so the sources' pictures add up to the whole
  const on = { sun: !has("src-sun"), moon: !has("src-moon"), sky: !has("src-sky") };
  const E = PX.exposeSources(S, on);
  // a cover by night is as bright as what lights it from over it and under it - the stars hardly, a moon well - against a clear sky's own stars (as the eye takes it: a fifth of the light looks half as bright)
  let nightCloud = nbot;
  if (dark > 0 && dfac < 1) { const k = 1 + (clamp(Math.pow(lumOf(S.sky.Hu) * 1e5 / STARS_LUX, 0.4), 0.4, 1.1) - 1) * dark * (1 - dfac); top = sc3(top, k); mid = sc3(mid, k); bot = sc3(bot, k); nightCloud = sc3(nbot, k); }
  // a town's lamps on the sky over it (air.town), as they light the land from there (lightSources): warm on the cloud, lowest brightest, a haze of it on a clear night
  if (air.town && dark > 0) { const k = air.town * dark * (0.08 + 0.92 * (1 - dfac)), lit = (c, q) => c.map((v, i) => PX.lin2srgb(PX.srgb2lin(v) + [0.032, 0.020, 0.0105][i] * k * q)); top = lit(top, 0.55); mid = lit(mid, 1); bot = lit(bot, 1.35); nightCloud = lit(nightCloud, 1); }
  const moonOn = dark > 0 ? E.D.map((v, i) => Math.min(3, 0.9 * v / Math.max(1e-6, E.Hu[i]))) : null;
  const cloudLight = cloudsBy(D, el, tint(12), dfac, [ntop, nightCloud], dark, v3(top, mid, 0.35), moonOn);
  if (!on.sky) { top = mid = bot = [0, 0, 0]; }   // (the sky's own light off: the dome and the haze it scatters are dark)
  if (!on.sky && !on.sun) bot = [0, 0, 0];
  const lin2s = PX.lin2srgb, mult = [0, 1, 2].map((i) => lin2s(E.D[i] + PX.skyOut(E, i)));   // the light on a surface facing out, in the sun (what every flat colour is lit by)
  const lightcol = (() => { const c = E.Dc, m = Math.max(c[0], c[1], c[2]) || 1; return c.map((v) => lin2s(v / m)); })();   // the sun's (or moon's) colour as it looks
  const out = { top: clip3(top), mid: clip3(mid), bot: clip3(bot), mult, haze: clip3(bot), hazeK, beta, air, gold, night, parts: E.parts, src: E, raw: S,
    horizon: hz, contrast, grey, light: lightcol, diffuse: E.sunShare,
    // the whole dome, for the sky's drawing (renderSky): its colours by height (VIEW) and round from the sun (ROUND), what weather and leaves do to the three above done to it all
    dome: (() => { const o = new Float32Array(VIEW.length * ROUND.length * 3), veil = clamp(grey * 0.92, 0, 1); VIEW.forEach((v, j) => { const t = clamp(v / HIGH, 0, 1), now = v3(bot, top, t); ROUND.forEach((a, i) => { const c = v3(seenAt(v, a), now, veil); for (let n = 0; n < 3; n++) o[(j * ROUND.length + i) * 3 + n] = clamp(c[n], 0, 1); }); }); return o; })(), sunAz: from,
    // the sun's light as it reaches the clouds some kilometres up, after it has left the ground: their glow at sunset and sunrise, in whatever colour the air has left it
    glow: (() => { const c = D.up, m = Math.max(...c, 1e-6); return c.map((v) => PX.lin2srgb(v / m)); })(), afterglow: (1 - smooth(1.5, 6, el)) * (1 - grey) * Math.min(1.1, Math.max(...D.up) * 7) };
  Object.defineProperty(out, "cloudLight", { value: cloudLight });   // (not for the workers: they are sent its colours)
  return out;
}

/* ---- The one light. Every pixel's light is a sum of sources, in linear light:
 *    sun x N.L x V_sun  +  moon x N.L x V_moon  +  sky(N) x V_sky
 * with sky(N) the hemisphere (the dome's light from above, the ground's bounce from below, blended by the facing:
 * Activision's hemispherical lighting), then one exposure. Lamps and glows add on top (light.js, gpass). The sources carry
 * real ratios (in units of 100,000 lux, a clear noon's sun on a surface facing it):
 *  - the sun: 1.27 above the air (the solar constant's 127 klux), through the air mass (Kasten and Young 1989) by its
 *    optical depth per channel (Rayleigh's lambda^-4 and Angstrom's aerosol from the air's state: so a low sun, and thick
 *    air, give a weaker and redder sun by themselves - golden hour), what the specks took given to the sky; on a surface
 *    facing out of the picture (N.L 0.6: the reference every drawing rule reproduces);
 *  - the sky dome's light on flat ground, clear: a table by the sun's height (CIE clear-sky diffuse illuminance, then
 *    twilight's: about 400 lux at sunset, 3 at -6 degrees, 0.008 at -12), so a clear noon's sky is about a sixth of its sun;
 *  - the moon: 0.27 lux full at the zenith (Jensen et al., "A Physically-Based Night Sky Model"), by its phase
 *    (Allen's phase law), through the air as the sun is; its sky about a fifth of it;
 *  - starlight, airglow and zodiacal light: 0.002 lux, about a hundredth of the full moon;
 *  - where in the dome the sky's light comes from (formOf): the clear part's from round its sun or its moon and from low down, the clouded part's from
 *    overhead and from no side (the CIE overcast sky, three times as bright overhead as at the horizon: an upright surface gets 0.40 of a level one's);
 *  - a town's or a city's lamps thrown back by the cloud over it (air.town): up to some 0.1 lux, warm; a clear sky throws back a twelfth of that;
 *  - weather: cloud takes the direct light and gives part of it back as the sky's (WEATHER_DIM: what is left direct, how
 *    much of the clear sky and of the cloud-scattered sun the dome gives);
 *  - the bounce: the ground's light back up, by the ground's own colour (air.ground, as the season has it): green off grass, near half of it off salt,
 *    little off basalt; up to 0.8, white, as snow covers it (air.snow, 0..1:
 *    Warren and Wiscombe 1980, a fresh snow's) - so what stands in snow is lit from below, and its shaded side is not dark. */
const SKY_LUX = [[-20, 0.0004], [-18, 0.0008], [-15, 0.002], [-12, 0.008], [-9, 0.3], [-6, 3.4], [-4, 15], [-2, 80], [0, 400], [2, 1500], [4, 3000],
  [6, 5000], [10, 8000], [20, 13000], [30, 16000], [45, 19000], [60, 21000], [90, 22000]];
/* How much of each colour the ground throws back: a palette's ground is painted for a picture, about twice as light as the thing itself (a painted grass 0.33, a meadow 0.18). */
const albedoOf = (ground, snow) => [0, 1, 2].map((i) => { const a = ground ? 0.55 * PX.srgb2lin(ground[i] / 255) : ALBEDO; return a + (SNOW_ALBEDO - a) * snow; });
const lerpLog = (keys, x) => { if (x <= keys[0][0]) return keys[0][1]; for (let i = 0; i < keys.length - 1; i++) { const [a, va] = keys[i], [b, vb] = keys[i + 1];
  if (x <= b) return Math.exp(Math.log(va) + (Math.log(vb) - Math.log(va)) * (x - a) / (b - a)); } return keys[keys.length - 1][1]; };
const LAMBDA = [0.68, 0.55, 0.45], RAYLEIGH = [0.042, 0.098, 0.22];   // red, green, blue (um), and the clean air's optical depth at the zenith
const airMass = (el) => { const e = Math.max(-1.5, el); return 1 / (Math.sin(e * Math.PI / 180) + 0.50572 * (e + 6.07995) ** -1.6364); };
const lumOf = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const NREF = 0.6, ALBEDO = 0.18, SNOW_ALBEDO = 0.8, STARS_LUX = 0.002, VENT_LUX = 0.03, TOWN_LUX = 0.1, OVERCAST_BELT = 7 / 9 - 0.5 - 0.3817;
/* The sources before exposure: D (direct, on the reference facing), Hu (the dome, on flat ground), Hd (the bounce), each by
 * where it comes from, linear RGB in units of 100 klux. skyHue, nightHue: the drawn sky's colours (display), whose hue
 * the dome's light takes (each country's own sky). */
PX.lightSources = function (el, moonEl, moonIllum, dfac, afac, skyHue, nightHue, air = null, form = null) {
  const s2l = PX.srgb2lin, hueOf = (c) => { const l = c.map(s2l), y = lumOf(l) || 1; return l.map((v) => v / y); };
  const up = (e) => smooth(-0.6, 0.6, e);                                   // the disc above the horizon
  // the air's specks (air.tauA, Angstrom's exponent 1.3) on top of the clean air's Rayleigh depth: thick air a weaker, redder sun
  const tauA = air ? air.tauA : 0.05, tau = RAYLEIGH.map((r, i) => r + tauA * (LAMBDA[i] / 0.55) ** -1.3);
  const T = (e) => { const m = airMass(e); return tau.map((t) => Math.exp(-t * m)); };
  const T0 = (e) => { const m = airMass(e); return RAYLEIGH.map((t) => Math.exp(-t * m)); };   // (through clean air: what the specks took is the sky's)
  const sunN = T(el).map((v) => 1.27 * v * up(el));                          // the sun's light on a surface facing it
  const sunH = sunN.map((v) => v * Math.max(0, Math.sin(el * Math.PI / 180)));   // on flat ground
  const dayHue = hueOf(skyHue), nHue = hueOf(nightHue);
  const skyClear = lerpLog(SKY_LUX, el) / 1e5;
  // weather: what of the direct light is left (dfac), the clear dome's share (afac) and the cloud-scattered sun's
  // thick air takes direct sun and gives part of it to the sky (its specks scatter mostly forward and down): the split
  // between the two moves toward the sky, so shadows grow weaker in haze (Gurney)
  const lost = Math.max(0, lumOf(T0(el)) - lumOf(T(el))) * 1.27 * up(el) * Math.max(0, Math.sin(el * Math.PI / 180));
  const thick = 1 - 0.75 * (1 - dfac) * (1 - smooth(-2, 20, el));             // (a low sun's light goes the long way through a cover: at sunset an overcast land has about a tenth of a clear one's light, at noon a fifth)
  const skyAmt = skyClear * afac * thick + lumOf(sunH) * (1 - dfac) * 0.3 * afac + lost * 0.55 * afac;
  const tw = smooth(-8, 2, el);                                             // twilight's dome by day's hue, the night's below
  const skyHueNow = dayHue.map((v, i) => v * tw + nHue[i] * (1 - tw));
  const sun = { D: sunN.map((v) => v * NREF * dfac), Hu: skyHueNow.map((v) => v * skyAmt), H: sunH.map((v) => v * dfac) };
  // the moons (the project's list, renderSky above - Pixel Wanderer's the moon and the rose moon: each by its own phase, size, colour and place): each by
  // Allen's phase law, magnitude 0.026 per degree of phase angle and 4e-9 by its fourth power, through the air as the sun
  // is, times its own brightness against the full moon (k: the rose moon's smaller disc) and its colour (the light a rose
  // moon gives is rose, a red moon's red). The brightest is "the moon" (its light by the one direct term and its shadows the
  // baked ones); a second up is moon2, laid by the chip by its own direction with its own shadows (gpass FS_LAMPS). Both
  // light the dome a little. (moonEl alone, a number: the one moon of the old callers.)
  const ml = Array.isArray(moonEl) ? moonEl : [{ el: moonEl, az: 180, illum: moonIllum, k: 1, col: null }];
  const one = (o) => { const ph = Math.acos(Math.max(-1, Math.min(1, 2 * o.illum - 1))) * 180 / Math.PI, fm = 10 ** (-0.4 * (0.026 * ph + 4e-9 * ph ** 4));
    const hu = o.col ? hueOf(o.col.map((v) => v / 255)) : [1, 1, 1], N = T(o.el).map((v, i) => 2.7e-6 * fm * v * up(o.el) * (o.k ?? 1) * hu[i]);
    return { o, N, H: N.map((v) => v * Math.max(0, Math.sin(o.el * Math.PI / 180))) }; };
  const ms = ml.map(one).sort((a, b) => lumOf(b.N) - lumOf(a.N)), m1 = ms[0], m2 = ms[1] && lumOf(ms[1].N) > 1e-13 ? ms[1] : null;
  const moonN = m1.N, moonH = m1.H, mH = ms.reduce((a, m) => a + lumOf(m.H), 0);
  const mAmt = mH * 0.2 * afac + mH * (1 - dfac) * 0.3 * afac;
  const moon = { D: moonN.map((v) => v * NREF * dfac), Hu: nHue.map((v) => v * mAmt), H: moonH.map((v) => v * dfac) };
  const moon2 = m2 ? { D: m2.N.map((v) => v * NREF * dfac), H: m2.H.map((v) => v * dfac), r: m2.o.r, el: m2.o.el, az: m2.o.az, id: m2.o.id } : null;
  const sky = { D: [0, 0, 0], Hu: nHue.map((v) => v * STARS_LUX / 1e5 * (0.2 + 0.8 * dfac)), H: [0, 0, 0] };   // starlight and airglow (a whole cover lets a fifth of it by: it comes from above the cloud, and there is no beam of it to scatter)
  // an aurora's curtains (air.aurora: the lux they cast, climate.js auroraAt) light the land from the dome, green
  const aur = air && air.aurora || 0; if (aur > 0) { const ah = hueOf([0.35, 1.0, 0.62]); sky.Hu = sky.Hu.map((v, i) => v + ah[i] * aur / 1e5 * afac); }
  // a volcano's vent in view (air.glow, engine): its glow on the ash and the air over it lights the land from the dome, red
  // (Wright's Vesuvius: the near land lit warm by the eruption, the moonlit sea cool beside it) - about as a quarter moon
  const vg = air && air.glow || 0; if (vg > 0) { const vh = hueOf([1.0, 0.42, 0.18]); sky.Hu = sky.Hu.map((v, i) => v + vh[i] * VENT_LUX / 1e5 * vg); }
  const town = air && air.town || 0; if (town > 0) { const th = hueOf([1.0, 0.74, 0.46]); sky.Hu = sky.Hu.map((v, i) => v + th[i] * TOWN_LUX / 1e5 * town * (0.08 + 0.92 * (1 - dfac))); }
  // where it comes from (formOf): across the picture (Hx: + from its right, the west), toward us (Hz) and on all that stands upright (Hb)
  sky.Hx = [0, 0, 0]; sky.Hz = [0, 0, 0]; sky.Hb = [0, 0, 0];
  if (form) { const from = (Hu, e, az) => { const f = form(e), x = -Math.sin(az * Math.PI / 180), z = Math.cos(az * Math.PI / 180); for (let i = 0; i < 3; i++) { const c = Hu[i] * dfac; sky.Hx[i] += c * f.side[i] * x; sky.Hz[i] += c * f.side[i] * z; sky.Hb[i] += c * f.belt[i]; } };
    from(sun.Hu, el, air && air.sunAz != null ? air.sunAz : 180); for (const m of ms) if (mH > 0 && lumOf(m.H) > 0) from(moon.Hu.map((v) => v * lumOf(m.H) / mH), m.o.el, m.o.az);
    for (let i = 0; i < 3; i++) sky.Hb[i] += (sky.Hu[i] + sun.Hu[i] + moon.Hu[i]) * (1 - dfac) * OVERCAST_BELT; }
  // the day's dome belongs to the sky (what the sky gives), the direct beams to the sun and the moon
  sky.Hu = sky.Hu.map((v, i) => v + sun.Hu[i] + moon.Hu[i]); sun.Hu = [0, 0, 0]; moon.Hu = [0, 0, 0];
  // under a roof of leaves most of the dome is shut out, and what comes down has come through them, greener; the sun strikes the floor in flecks, so little of it is thrown back up; and the eye opens to the shade it stands in (seen)
  const roof = air && air.roof || 0, through = [0.30, 0.42, 0.24].map((v) => 1 + (v - 1) * roof); sky.Hu = sky.Hu.map((v, i) => v * through[i]); for (const k of ["Hx", "Hz", "Hb"]) sky[k] = sky[k].map((v, i) => v * through[i] * (1 - roof)); for (const q of [sun, moon]) q.H = q.H.map((v) => v * (1 - 0.7 * roof));
  return { sun, moon, sky, moon2, albedo: albedoOf(air && air.ground, (air && air.snow) || 0), seen: 1 - 0.5 * roof, moonDir: { r: m1.o.r, el: m1.o.el, az: m1.o.az, illum: m1.o.illum, id: m1.o.id }, moonSun: lumOf(moonN) > lumOf(sunN) };
};
/* The bounce and the sum, the sources switched as asked (on: { sun, moon, sky }), and the exposure from the whole scene
 * (so a source's picture alone and the whole add up). The exposure: the eye adapting to the scene's key (the light on a
 * surface facing out, in the sun), by a curve set by hand (feedback_hand_weights) - a clear noon's key shown at 1.08, an
 * overcast noon's at 0.8, a sunset's at about 0.45, a full moon's at 0.27 (the lit land well clear of its shadows: Randall's moonlit landscapes), an overcast one's at 0.11, a moonless night's at 0.06, less again under cloud (never black, never
 * bright: Whistler's nocturnes) - and half of the key light's colour taken out (partial white balance: von Kries), so a
 * low sun stays warm and the moon a little cool. */
// (night is not lifted: a moonless land falls to a silhouette against its sky, a full moon shows it dim and
// blue, the last of twilight leaves black trees against a pale sky - what one sees by comes from sources: the lantern, the
// windows, fireflies, the moon; 0.3 at a moonless night made it a dim day)
// (the low sun: a sunset's key, ~3000 lux, is not shown near noon's - an eye adapting nearly
// all the way lights dawn and dusk as noon, and only the painted sky changes. Photographs and
// painters of a low sun (references: Claude's Sea Port at Sunset, Turner's Temeraire, Monet's Impression) keep the land
// well under the bright sky - darker and warmer, toward a silhouette at the sun's going - so the curve falls faster below
// about 20,000 lux: golden hour (5-10 klux) about 0.65, the sun at the horizon about 0.45, civil twilight's end 0.2: the blue hour, when windows are lit and the land can still be made out)
const KEY_SHOW = [[-3.6, 0.036], [-2.9, 0.064], [-2.5, 0.07], [-1.5, 0.105], [-0.8, 0.27], [0.5, 0.275], [1.3, 0.30], [2.3, 0.38], [3.0, 0.46], [3.5, 0.54], [4.0, 0.67], [4.3, 0.8], [4.9, 1.08], [5.3, 1.1]];
PX.exposeSources = function (S, on) {
  const sum = (f) => [0, 1, 2].map((i) => f("sun", i) + f("moon", i) + f("sky", i));
  const back = (s, i, a) => a * (S[s].H[i] + S[s].Hu[i]), bounce = (s, i) => back(s, i, S.albedo[i]);               // the ground's light back up: its own light from the sun's beam and the dome
  const m2 = S.moon2, key = sum((s, i) => S[s].D[i] * (S.seen ?? 1) + (S[s].Hu[i] + back(s, i, ALBEDO)) / 2 + (s === "moon" && m2 ? m2.D[i] + ALBEDO * m2.H[i] / 2 : 0)),   // (the key: the eye adapts to the light that falls, over common ground - snow dazzles)
    kl = Math.max(1e-12, lumOf(key));
  const show = PX.srgb2lin(interp(KEY_SHOW, Math.log10(kl * 1e5))), X = show / kl;
  const wb = key.map((v) => Math.pow(Math.max(1e-6, v / kl), -0.5));       // half the key's colour taken out
  const part = (s) => { const k = on[s] ? 1 : 0; return { D: S[s].D.map((v, i) => v * X * wb[i] * k), Hu: S[s].Hu.map((v, i) => v * X * wb[i] * k), Hd: [0, 1, 2].map((i) => bounce(s, i) * X * wb[i] * k) }; };
  const P = { sun: part("sun"), moon: part("moon"), sky: part("sky") };
  // (a second moon's direct light, exposed as the rest: laid by the chip by its own direction - gpass FS_LAMPS - with the moon's
  // switch in the light's books)
  P.moon2 = m2 && on.moon ? { D: m2.D.map((v, i) => v * X * wb[i]), r: m2.r, el: m2.el, az: m2.az, id: m2.id } : null;
  const tot = (f) => [0, 1, 2].map((i) => P.sun[f][i] + P.moon[f][i] + P.sky[f][i]);
  const D = tot("D"), Hu = tot("Hu"), Hd = tot("Hd"), [Hx, Hz, Hb] = ["Hx", "Hz", "Hb"].map((f) => S.sky[f].map((v, i) => on.sky ? v * X * wb[i] : 0));
  const Dd = S.moonSun ? S.moon.D : S.sun.D, Dc = lumOf(Dd) > 1e-12 ? Dd : S.sky.Hu, ref = (p) => p.D.map((v, i) => v + (p.Hu[i] + p.Hd[i]) / 2);   // (the light's colour: the direct source's, or with none the sky's)
  const sunL = lumOf(ref(P.sun)), allL = lumOf(ref({ D, Hu, Hd })) || 1;
  // (the ledger's "sky.js mult parts": each source's light on the reference facing, as it is shown)
  const parts = { sky: ref(P.sky).map(PX.lin2srgb), moon: ref(P.moon).map(PX.lin2srgb), sun: ref(P.sun).map(PX.lin2srgb) };
  return { D, Hu, Hd, Hx, Hz, Hb, X, wb, key: kl, Dc: Dc.map((v, i) => v * wb[i]), parts, P, sunShare: Math.min(0.84, 1.1 * lumOf(P.sun.D) / allL), dirShare: lumOf(D) / allL };
};
/* The sky's light on a surface facing out of the picture, one channel of it. */
PX.skyOut = (E, i) => Math.max(0, (E.Hu[i] + E.Hd[i]) / 2 + (E.Hb ? E.Hb[i] + E.Hz[i] : 0));
/* ---- The painter: what painters do that light does not, in one place, after the
 * physical sum, set by hand (feedback_hand_weights) - Gurney (Color and Light), Carlson's Guide to Landscape Painting,
 * Chevreul and the Impressionists, Kazuo Oga's warm light and cool shadow, Whistler's nocturnes. LS.paint, for lightBase:
 *  - fill: the shadow family kept within about two stops of the light (Gurney's lighting ratio: the sky's term raised where
 *    it falls below a fifth of the whole - under a canopy, at a low sun; physics sets the order, this the range; by moonlight a tenth, for the eye
 *    sees little into a night's shadows: they are deep and of one piece, and the lit land beside them is kept near the middle of the range);
 *  - warm, cool: the direct light's colour pushed a little further toward its own hue, the sky's light toward the light's
 *    complement and the sky (yellow sun, violet shadow), each on its own term, so the two families stay apart;
 *  - term: the most saturated band where the two meet (the terminator);
 *  - flatS, flatD: texture eased inside shadows and with distance (each pixel pulled toward its neighbours: Albala's masses);
 *  - scot, night: by night the rods' sight (Purkinje: bluer, greyer; Thompson, Shirley and Ferwerda) toward a nocturne's blue, and that as far toward the light's
 *    own hue as the light is coloured: green under the northern lights, rose under a rose moon, red by a volcano;
 *  - aerial: the distance pushed a little further toward the sky's hue than the air alone gives (Leonardo's perspective of
 *    colour; the Hudson River painters), warm near and cool far.
 * Off (pw ledger: painter), every one of these is nothing. */
const NIGHT_HUE = (() => { const c = [0.25, 0.5, 2.0], y = lumOf(c); return c.map((v) => v / y); })();   // (a nocturne's blue: 0.55/0.72/1.3 left the moonlit land grey)
PX.painterParams = function (LS, on) {
  const none = { fill: 1, warm: [1, 1, 1], cool: [1, 1, 1], term: 0, flatS: 0, flatD: 0, scot: 0, night: NIGHT_HUE, aerial: 0, sky: [1, 1, 1] };
  if (!on || !LS.src) return none;
  const E = LS.src, href = [0, 1, 2].map((i) => (E.Hu[i] + E.Hd[i]) / 2), Dl = lumOf(E.D), Hl = Math.max(1e-9, lumOf(href));
  const lk = Math.log10(Math.max(1e-12, E.key) * 1e5), FR = 0.22 - 0.12 * (1 - smooth(-1, 1.2, lk)) + 0.15 * (LS.grey || 0), fill = Math.min(4, Math.max(1, FR * (Dl + Hl) / Hl));
  const nrm = (c) => { const y = lumOf(c) || 1; return c.map((v) => v / y); };
  const Lh = nrm(E.Dc.map((v) => Math.max(1e-6, v))), sh = nrm(E.Hu.map((v) => Math.max(1e-6, v))), sp = LS.split || 0;
  const comp = nrm(Lh.map((v, i) => Math.max(0.25, 2 - v) * 0.5 + sh[i] * 0.5));
  const warm = nrm(Lh.map((v) => 1 + (v - 1) * 0.18 * sp)), cool = nrm(comp.map((v) => 1 + (v - 1) * 0.35 * sp));
  const scot = 0.85 * (1 - smooth(-1, 1.2, lk));
  const sky = nrm(LS.haze.map((v) => Math.max(0.02, PX.srgb2lin(v))));
  const own = nrm([0, 1, 2].map((i) => Math.max(1e-9, (E.D[i] + href[i]) / E.wb[i]))), hue = 0.7 * (1 - Math.min(...own) / Math.max(...own)), night = nrm(NIGHT_HUE.map((v, i) => v + (own[i] - v) * hue));
  return { fill, warm, cool, term: 0.3 * sp, flatS: 0.45, flatD: 0.3, scot, night, aerial: 0.2, sky };
};
/* The painter on a surface facing out in the direct light (what flat colours are lit by: LS.mult), shown. */
PX.paintedRef = function (LS) {
  const E = LS.src, pa = LS.paint || PX.painterParams(LS, false);
  let L = [0, 1, 2].map((i) => E.D[i] * pa.warm[i] + PX.skyOut(E, i) * pa.fill * pa.cool[i]);
  if (pa.scot) { const Ys = 0.05 * L[0] + 0.62 * L[1] + 0.33 * L[2]; L = L.map((v, c) => v + (Ys * pa.night[c] - v) * pa.scot); }
  return L.map((v) => PX.lin2srgb(Math.max(0, v)));
};
/* The air between the eye and a thing at distance d (1 - its layer's DEPTH): Koschmieder's 1 - exp(-beta d). */
// (a fog's own thickness is not in it: a fog thins light by the true distance, exp(-beta d) in metres - almost nothing at a
// few metres, everything a few hundred out - and the air pass lays it over every pixel by its own distance (gpass FS_AIR:
// FOG). Counted here by the picture's depth scale, which grows as the log of distance for the clear air's sake, the walker
// at the road was as fogged as the land behind him, and what is drawn after the layers - flags, mirrors, a glow - not at
// all)
PX.hazeAt = (LS, d) => { const fp = LS.air && LS.air.parts ? LS.air.parts.fog || 0 : 0;
  return Math.min(0.95, 1 - Math.exp(-Math.max(0, (LS.beta ?? -Math.log(1 - (LS.hazeK || 0))) - fp) * d)); };
PX.srgb2lin = (v) => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
PX.lin2srgb = (v) => v <= 0.0031308 ? 12.92 * Math.max(0, v) : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;

/* A real sky position on screen: we look south; east is left, west is right. */
function skyAngles(x, y) {
  return [(HORIZON - y) * 55 / (HORIZON - H * .05), 180 + (x - W / 2) * 200 / W];
}
function skyXY(el, az) {
  return [W * (0.05 + (az - 90.0) / 180.0 * 0.9), HORIZON - el / 55.0 * (HORIZON - H * 0.05)];
}

// Direction in the painted camera, relative to the receiver's horizon.
// Horizontal mirrors use the ground vanishing row, upright facets eye level.
PX.discLights = function (LS, sun, horizon = HORIZON) {
  const P = LS.src?.P;
  if (!P) return [];
  const sources = [{r: 7+3*(LS.gold??0), el: sun[0], az: sun[1], D: P.sun.D}, {...LS.raw.moonDir, D: P.moon.D}, P.moon2];
  return sources.filter(s => s && s.el > 0 && Math.max(...s.D) > 1e-6)
    .sort((a,b) => Math.max(...b.D) - Math.max(...a.D)).map(({el, az, D, r}) => {
      const [x, y] = skyXY(el, az), F = PX.CAM.F;
      const ray = [(x - W / 2) / F, (horizon - y) / F, Math.cos(az * Math.PI / 180) <= 0 ? 1 : -1];
      const n = Math.hypot(...ray);
      return {radius: (r??8)/F, v: ray.map(a => a / n), c: D.map(a => Math.min(1, a))};
    });
};

// Fixed equatorial catalogue. Rotate around the pole before projection.
// The worker and the twinkle overlay use the same identifiers and epoch.
let catalogue;
function projectStars(hour, latitude = 40, visit) {
  const rad = Math.PI / 180, angle = hour * 15 * rad;
  const sp = Math.sin(latitude * rad), cp = Math.cos(latitude * rad);
  catalogue ||= Array.from({length: 2400}, (_, i) => {
    const s = hash2(i,0,9091) * 2 - 1;
    return [s, Math.sqrt(1 - s*s), hash2(i,0,9092) * 2 * Math.PI];
  });
  for (let i = 0; i < catalogue.length; i++) {
    const [s,c,ra] = catalogue[i], h = angle - ra, z = c * Math.cos(h);
    const up = sp*s + cp*z;
    if (up <= 0) continue;
    const [x,y] = skyXY(Math.asin(up)/rad, 180 + Math.atan2(c*Math.sin(h), sp*z - cp*s)/rad);
    if (x >= 0 && x < W && y >= 0 && y < HORIZON) visit(i, Math.floor(x), Math.floor(y));
  }
}
// Cache one seamless turn at panorama pixel pitch, then shift by sidereal time (a whole pixel at a time: its grains are stars).
const bandWidth = Math.round(W * 360 / 200);
let band, STARS;
/* The Milky Way at a place on its panorama, light added in red, green and blue (into MILKY): a river of stars too small to tell apart, broad and warm toward its heart and thin and blue away from it, in bright
 * clouds, split along its length by dark lanes of dust, with here and there the rose of glowing gas; and grains of single stars, the closer the brighter it is. */
const MILKY = [0, 0, 0];
const roundFbm = (x, y, d, seed) => { const k = clamp((x - bandWidth + 90) / 90, 0, 1), a = fbm2(x / d, y / d, seed); return k > 0 ? lerp(a, fbm2((x - bandWidth) / d, y / d, seed), k * k * (3 - 2 * k)) : a; };   // (a field that joins itself once round)
function galaxy(x, y) {
  band ||= new Float32Array(bandWidth * H * 3).fill(-1);
  const i = (y * bandWidth + x) * 3;
  if (band[i] < 0) {
    const a = x * 2 * Math.PI / bandWidth, sa = Math.sin(a), heart = Math.exp(-(((a - 3.4) / 0.75) ** 2)), v = (y / H - .42 - .36 * sa) / (.1 + .06 * heart);
    let l = 0, rose = 0;
    if (Math.abs(v) < 2.8) {
      const cloud = roundFbm(x, y, 26, 9093), fine = roundFbm(x, y, 8, 9098), lane = v - 1.4 * (roundFbm(x, y, 70, 9099) - .5) - .7 * (fine - .5);
      const dust = Math.exp(-((lane / .3) ** 2)) * clamp((roundFbm(x, y, 17, 9100) - .3) / .22, 0, 1);
      l = Math.exp(-v * v) * (.25 + 1.5 * clamp((cloud - .25) / .5, 0, 1) * (.55 + .9 * fine)) * (.5 + .8 * heart) * (1 - .82 * dust);
      rose = Math.exp(-v * v * 1.6) * clamp((roundFbm(x, y, 13, 9101) - .62) / .12, 0, 1) * (1 - dust);
      l = Math.max(0, l); if (hash2(x, y, 9102) < l * .1) l += .9 + 1.4 * hash2(x, y, 9103);
    }
    band[i] = l * (.72 + .3 * heart) + rose * .6; band[i + 1] = l * (.8 + .08 * heart) + rose * .15; band[i + 2] = l * (1.05 - .25 * heart) + rose * .38;
  }
  MILKY[0] = band[i]; MILKY[1] = band[i + 1]; MILKY[2] = band[i + 2]; return MILKY;
}
/* The northern lights (A: climate.js auroraAt, and t, seconds, by which they move): curtains hanging along wandering lines far off, their feet some 100 km up, seen through the camera: where a line runs
 * toward the eye the look runs along the sheet and it is bright (its folds); its foot follows its distance, the far parts lower. Quiet, one still even bow; stirred, it folds and breaks into rays that
 * run along it, and a second hangs behind. Green, from the air's oxygen; its foot edged rose where it is hardest driven; its tops violet, and in a great storm deep red, all that is seen of one far away.
 * Into out (W x H RGBA, added). */
let STROKE;
const strokeAt = (x, y) => { const sl = 3 + (hash01(y, 7701) * 7 | 0), so = hash01(y, 7702) * 9 | 0; return 0.5 + (hash2(Math.floor((x + so) / sl), y, 7703) - 0.5) * 0.6 + (fbm1(x / 37 + y * 0.13, 7710, 2) - 0.5) * 0.45; };
function curtain(A, out = new Uint8ClampedArray(W * H * 4)) {
  if (!STROKE) { STROKE = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) STROKE[y * W + x] = strokeAt(x, y); }
  const F = PX.CAM.F, { k, act, storm = 0, far, t = 0 } = A, top = Math.ceil(HORIZON), run = t * (0.004 + 0.012 * act), sums = new Float32Array(3);
  const sheets = act > 0.4 ? [[1, 1, 0], [1.45, 0.75 * clamp((act - 0.4) / 0.2, 0, 1), 311]] : [[1, 1, 0]], cols = sheets.map(([d, w, o]) => Array.from({ length: W }, (_, x) => {
    const wander = 0.15 + 0.6 * act, Zof = (xx) => far * d * (1 + wander * (fbm1((xx + o) / 140 + run, 7071 + o, 3) - 0.5)), Z = Zof(x), s = (Zof(x + 1) - Zof(x - 1)) / 2 * F / Z;
    const fold = clamp(fbm1((x + o) / 60 - run * 1.7, 7072 + o, 3) * 2.2 - 0.6, 0, 1), ray = fbm1((x + o) / 3 + run * 9, 7073 + o, 2), long = fbm1((x + o) / 9 - run * 6, 7075 + o, 2);
    return { Z, foot: 100000 + 9000 * (fbm1((x + o) / 5 + run * 3, 7074 + o, 2) - 0.5), tall: (24000 + 50000 * act * long + 60000 * storm) * (0.7 + 0.6 * long),
      k: w * (0.5 + 0.5 * Math.min(3, Math.sqrt(1 + s * s))) * (1 - act * 0.75 + act * 0.9 * fold) * (1 - 0.65 * act + 1.1 * act * ray) * (0.45 + 0.65 * act) }; }));
  for (let y = 0; y < top; y++) for (let x = 0; x < W; x++) {
    const bay = STROKE[y * W + x]; sums[0] = sums[1] = sums[2] = 0;
    for (const C of cols) { const a = C[x], h = (HORIZON - y - 0.5) * a.Z / F + a.Z * a.Z / (2 * EARTH_R), dh = h - a.foot; if (dh < -14000 || dh > 4 * a.tall) continue;
      let g = (dh < 0 ? Math.exp(dh / 3500) : Math.exp(-dh / a.tall)) * a.k; g = Math.floor(g * 8 + bay) / 8 * k; if (!(g > 0)) continue;
      const up = clamp(dh / 90000, 0, 1), edge = act > 0.55 ? clamp(1 - Math.abs(dh + 1500) / 5000, 0, 1) * (act - 0.55) * 2 : 0;   // (green to violet with height; red above it all in a storm)
      sums[0] += g * (0.2 + 0.32 * up + 0.75 * storm * up + 0.8 * edge); sums[1] += g * (1 - 0.75 * up) * (1 - 0.6 * edge); sums[2] += g * (0.6 + 0.4 * up - 0.45 * storm * up + 0.1 * edge); }
    const o = (y * W + x) * 4, hz = clamp((HORIZON - y) / 26, 0.25, 1) * 0.62 * 255; out[o] = sums[0] * hz; out[o + 1] = sums[1] * hz; out[o + 2] = sums[2] * hz; out[o + 3] = 255; }
  return out;
}
function stars(hour, latitude) {
  const n = W*H;
  STARS ||= {s:new Uint8Array(n), b:new Float32Array(n)};
  const {s,b} = STARS;
  s.fill(0);
  projectStars(hour, latitude, (i,x,y) => {
    s[y*W+x] = hash2(i,0,9094) > .93 ? 2 : 1;
    b[y*W+x] = .4 + .6 * hash2(i,0,9093);
  });
  return STARS;
}

/* The moons are the project's (a list of them, made each frame: Pixel Wanderer's clock.js moonList), each { id, el, az,
 * p (0 new, 0.5 full), illum, r (px), col (its face's colour), k (its light against a full moon's), face (the name of
 * its face: px.js setup moonFaces, f(m, u, v, q) -> a factor on its colour at (u, v) on its disc, 1 its edge, q its
 * distance from the middle; a plain disc where none is given), halo (its glow's reach in radii, 3.5), twin (one of a
 * pair seen together: a ring of the air's ice round the two when they stand close), pass ({ of: id, t: 0..1 }: passing
 * behind that moon, left to right) }. The sky draws them and the light takes them (lightSources). */
const PLAIN = () => [1, 1, 1];
/* The whole sky as RGBA bytes: pixel-art bands, dithered, then glow, stars, sun, moons; and the northern lights where they are given (curtain's; the game lays them itself, moving). */
/* moonList: the project's moons (above). */
function renderSky(LS, sun, moonList, hour, aurora = null, clear = 1, grade = [1, [0, 0, 0]]) {
  const [gk, ga] = grade;
  const out = new Uint8ClampedArray(W * H * 4), sky = new Float32Array(3);
  const [sel, saz] = sun, [sx, sy] = skyXY(sel, saz);
  const offset = ((hour / 24 - 100 / 360) % 1 + 1) % 1 * bandWidth;
  const st = LS.night > 0.05 ? stars(hour, LS.latitude) : null, kStar = LS.night * clear;
  const sunCol = v3(C([255, 250, 228]), C([255, 190, 120]), LS.gold), sunR = 7 + 3 * LS.gold,
    DISC = v3(C([255, 254, 246]), C([255, 214, 150]), LS.gold);
  const moons = [];
  for (const o of moonList || []) {
    if (o.el < -2 || (LS.night < 0.15 && o.el < 10)) continue;
    const [mx, my] = skyXY(o.el, o.az);
    moons.push({ id: o.id, face: o.face, mx, my, r: o.r, p: o.p, ill: o.illum, k: o.k ?? 1, c2: Math.cos(2 * Math.PI * o.p), twin: !!o.twin,
      c: C(o.col), vis: Math.max(0.25, Math.min(1.0, LS.night + 0.3)) * clear, low: o.el, halo: o.halo || 3.5, pass: o.pass || null, face_: PX.MOON_FACES[o.face] || PLAIN });
  }
  // a moon passing behind another (pass.t 0..1, left to right): drawn beside it at the other's place, hidden by its disc
  for (const r of moons) { const m = r.pass && moons.find((q) => q.id === r.pass.of);
    if (m) r.behind = m; }
  // the twin-moon night: the two full together, a pale ring of the air's ice round the pair (a paraselenic halo - what one
  // sees round a bright moon through thin high cloud), the one thing that night has that no other does
  // (only where the two stand close enough to share one: a ring round a pair far apart is a circle drawn across the sky)
  const sep = moons.length === 2 ? Math.hypot(moons[0].mx - moons[1].mx, moons[0].my - moons[1].my) : 1e9;
  const pair = moons.length === 2 && moons[0].twin && sep < 70 ? { x: (moons[0].mx + moons[1].mx) / 2, y: (moons[0].my + moons[1].my) / 2, R: sep / 2 + 14 } : null;
  // the gradient in as many steps as its colours need (a step a few levels apart: at dawn the sky runs from deep blue to
  // peach, and fourteen steps showed as bands), each step's edge broken in strokes (below)
  const DM = LS.dome, NR = ROUND.length, cell = (j, i, c) => DM[(j * NR + i) * 3 + c], rnd = (a) => Math.abs(((a - (LS.sunAz ?? saz)) % 360 + 540) % 360 - 180);
  const span = Math.max(...[0, 1, 2].map((c) => { let v = 0; for (let j = 1; j < VIEW.length; j++) v += Math.abs(cell(j, 5, c) - cell(j - 1, 5, c)); return v; })), NB = Math.round(clamp(span * 255 / 6, 16, 44));
  // (the stars shine down to the horizon - a forest with stars between its trunks is a wood that does not
  // reach far enough, not a sky that should fade; the stars kept no fade by the air mass, the aurora none either)
  // (moonlight in the air drowns the Milky Way, and the faintest stars with it: only a moonless night has them all)
  const wash = moons.reduce((a, m) => a + m.ill * (m.k) * Math.max(0, Math.sin(m.low * Math.PI / 180) + 0.15), 0), dark = 1 / (1 + 5 * wash);
  const AU = aurora ? curtain(aurora) : null;
  for (let y = 0; y < H; y++) {
    const t = clamp(y / (H * 0.70), 0, 1);
    for (let x = 0; x < W; x++) {
      // each step's edge in brush strokes: horizontal dabs of their own lengths (3-9 px), each row's set off from the next,
      // the edge itself wandering a little across the sky - a gradient painted, textured,
      // painterly (an even checker there makes perfect bands)
      const bay = strokeAt(x, y);
      const tq = clamp(Math.floor(t * NB + bay) / NB, 0, 1), view = Math.max(0.3, Math.atan((HORIZON - tq * H * 0.70) / PX.CAM.F) * 180 / Math.PI);   // (as high as the land's own camera sees it)
      const near = Math.min(180, Math.hypot(rnd(180 + (x - W / 2) * 200 / W), sel > -8 ? (y - Math.min(sy, HORIZON)) * 0.42 * clamp(1.4 - Math.abs(x - sx) / (W * 0.35), 0, 1) : 0)), rs = near < 40 ? 4 : 9, round = clamp((Math.floor(near / rs + bay)) * rs, 0, 180);   // (the same strokes round from the sun, finer near it; its glow is as round as its disc)
      let j0 = 0; while (j0 < VIEW.length - 2 && VIEW[j0 + 1] < view) j0++; let i0 = 0; while (i0 < NR - 2 && ROUND[i0 + 1] < round) i0++;
      const ky = clamp((view - VIEW[j0]) / (VIEW[j0 + 1] - VIEW[j0]), 0, 1), kx = clamp((round - ROUND[i0]) / (ROUND[i0 + 1] - ROUND[i0]), 0, 1);
      for (let c = 0; c < 3; c++) sky[c] = (cell(j0, i0, c) * (1 - kx) + cell(j0, i0 + 1, c) * kx) * (1 - ky) + (cell(j0 + 1, i0, c) * (1 - kx) + cell(j0 + 1, i0 + 1, c) * kx) * ky;
      const b0 = sky[0], b1 = sky[1], b2 = sky[2];       // (the sky with no stars in it: what shows round a moon's dark side - no star shines through a moon)
      if (st) {
        const i = y * W + x;
        const u = (x + Math.floor(offset)) % bandWidth;
        const mw = galaxy(u, y), bd = 0.2 * kStar * dark; for (let j = 0; j < 3; j++) sky[j] += mw[j] * bd;
        if (st.s[i] && y < HORIZON) {
          const bb = (st.s[i] === 2 ? 1.2 : st.b[i] * (0.55 + 0.45 * dark)) * kStar;
          sky[0] = Math.min(1, sky[0] + bb * 0.85); sky[1] = Math.min(1, sky[1] + bb * 0.88); sky[2] = Math.min(1, sky[2] + bb);
        } else if (y < HORIZON && (st.s[i - 1] === 2 || st.s[i + 1] === 2 || st.s[i - W] === 2 || st.s[i + W] === 2)) {
          const bb = 0.38 * kStar;                       // its rays
          sky[0] = Math.min(1, sky[0] + bb * 0.85); sky[1] = Math.min(1, sky[1] + bb * 0.9); sky[2] = Math.min(1, sky[2] + bb);
        }
      }
      if (AU) for (let j = 0; j < 3; j++) sky[j] += AU[(y * W + x) * 4 + j] / 255 * clear;
      if (sel > -2 && clear > 0.15) {
        const d = Math.hypot(x - sx, y - sy);
        const halo = Math.floor(clamp(1 - d / (sunR * 4), 0, 1) * 4 + bay) / 4;
        for (let j = 0; j < 3; j++) sky[j] += halo * 0.25 * sunCol[j] * clear;
        if (d < sunR) for (let j = 0; j < 3; j++) sky[j] = Math.max(sky[j], lerp(sky[j], DISC[j], clear));   // (never darker than its own glare: high up it melts into the white of it)
      }
      for (const m of moons) {
        if (m.behind && Math.hypot(x - m.behind.mx, y - m.behind.my) < m.behind.r) continue;
        const d = Math.hypot(x - m.mx, y - m.my);
        if (d < m.r) {
          const u = (x - m.mx) / m.r, v = (y - m.my) / m.r, s = Math.sqrt(clamp(1 - v * v, 0, 1));
          const lit = m.p < 0.5 ? u > m.c2 * s : u < -m.c2 * s;
          const bs = [b0, b1, b2];
          // its dark side: earthshine, by night only (by day the unlit part of the moon is the sky's own colour - it was
          // painted in as a grey disc, a blot beside the lit crescent in every afternoon sky)
          for (let j = 0; j < 3; j++) sky[j] = lerp(st ? bs[j] : sky[j], m.c[j] * 0.28, m.vis * 0.5 * clamp((LS.night - 0.25) / 0.4, 0, 1));
          // the light falls off toward the terminator (a sphere lit from the side, not a disc cut in two: at a quarter the
          // line is straight, and drawn hard it read as a flat half-disc)
          const e = m.p < 0.5 ? u - m.c2 * s : -m.c2 * s - u, dim = e < 0.22 ? 0.72 : e < 0.45 ? 0.88 : 1;
          if (lit) { const f = m.face_(m, u, v, d / m.r); for (let j = 0; j < 3; j++) sky[j] = lerp(sky[j], m.c[j] * dim * f[j], m.vis); }
        }
        if (m.ill > 0.6) {
          const halo = clamp(1 - d / (m.r * m.halo), 0, 1) * 0.12 * m.vis * m.ill;
          for (let j = 0; j < 3; j++) sky[j] += halo * m.c[j];
        }
      }
      if (pair) { const dd = Math.abs(Math.hypot(x - pair.x, (y - pair.y) * 1.1) - pair.R);   // (the pair's ring: two pixels wide, its edge broken)
        if (dd < 1.2 + (bay - 0.5) * 1.6) for (let j = 0; j < 3; j++) sky[j] += 0.035 * moons[0].vis * [0.95, 0.9, 1.0][j]; }
      const o = (y * W + x) * 4;
      out[o] = (Math.min(1, sky[0]) * gk + ga[0]) * 255; out[o + 1] = (Math.min(1, sky[1]) * gk + ga[1]) * 255;
      out[o + 2] = (Math.min(1, sky[2]) * gk + ga[2]) * 255; out[o + 3] = 255;
    }
  }
  return out;
}

/* ---------------------------------------------------------------- the sky in depth
 * Every cloud is a thing in the world, seen through the one camera (camera.js PX.CAM): at an altitude A above the path
 * and a distance Z, its base stands at row HOR - F (A - HC) / Z, it spans F / Z pixels a metre, the wind moves it in
 * metres and the air hazes it by the air it is seen through. Two kinds:
 * - puffs (cumulus, congestus, the storm's towers, the scud under a deck): one shape each, placed at its distance
 *   (CloudField in engine.js);
 * - sheets (the overcast deck, altocumulus, cirrus): one layer of cloud over the whole sky at its altitude, a field in
 *   the world's own metres; each row of the screen sees the sheet at its own distance, so its shapes shrink and crowd
 *   toward the horizon as a ceiling does (not a flat slab with holes, a band drawn in screen space), and
 *   the puffs above or below it are covered or not by where each row meets it (engine drawClouds).
 * The camera's walk moves the sky by one pace in metres (SKY_WALK: the far ranges' own pace at their 4 km, so a cloud as
 * far as a range scrolls with it): the whole sky moves as one rigid world, nearer rows faster. */
const CLOUD_ALT = { cumulus: [1100, 1800], great: [1000, 1400], tower: [700, 1000], stratus: [300, 650] };   // the base, metres
const CLOUD_UNIT = { cumulus: [1300, 3200], great: [11500, 11500], tower: [10000, 14000], stratus: [900, 2200] };   // the scale it is grown at, metres (clouds.js: a share)
const SHEET_ALT = { overcast: 1100, snow: 900, rain: 700, storm: 600, mackerel: 5200, cirrus: 10500 };
const EARTH_R = 6.371e6, AIR_HS = 1200;            // the Earth's radius; the hazy air's scale height (metres)
let SKY_WALK = null;                                // metres the sky moves for each pixel the camera walks
const skyWalk = () => SKY_WALK ?? (SKY_WALK = PX.PAR.far * PX.CAM.lens.dFar / PX.CAM.F);
/* The row a point at altitude A, distance Z stands on (the Earth's curve taken off: far cloud sinks to the horizon). */
const skyRow = (A, Z) => PX.CAM.HOR - PX.CAM.F * (A - PX.CAM.HC - Z * Z / (2 * EARTH_R)) / Z;
/* The distance at which a cloud at altitude A stands on row y (its base there), or Infinity below the horizon. */
const skyDist = (A, y) => { const e = (PX.CAM.HOR - y) / PX.CAM.F; if (e <= 1e-4) return Infinity;
  let Z = (A - PX.CAM.HC) / e; Z = (A - PX.CAM.HC - Z * Z / (2 * EARTH_R)) / e; return Z > 0 ? Z : Infinity; };
/* How much of a cloud at altitude A, distance Z is the air's colour: Koschmieder (PX.hazeAt) over the air the ray
 * crosses - the haze lies low (scale height AIR_HS), so a ray climbing to A crosses only Hs / A (1 - e^-A/Hs) of its
 * length in it; that length through the lens's table of air by true distance (CAM.lens.air), as the land's is. A cumulus
 * as far as the far ranges is hazed as they are; cirrus at 8 km scarcely. */
const skyHaze = (LS, A, Z) => { const s = Math.hypot(Z, A), k = AIR_HS / Math.max(1, A) * (1 - Math.exp(-A / AIR_HS));
  return PX.hazeAt(LS, PX.CAM.lens.air(s * Math.min(1, k))); };

/* A periodic value noise: its lattice P cells round across and Q down (wraps), so a sheet's field tiles with no seam. */
function vnoiseP(x, y, P, Q, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, tx = xf * xf * (3 - 2 * xf), ty = yf * yf * (3 - 2 * yf);
  const w = (i, n) => ((i % n) + n) % n, x0 = w(xi, P), x1 = w(xi + 1, P), y0 = w(yi, Q), y1 = w(yi + 1, Q);
  return (hash2(x0, y0, seed) * (1 - tx) + hash2(x1, y0, seed) * tx) * (1 - ty) + (hash2(x0, y1, seed) * (1 - tx) + hash2(x1, y1, seed) * tx) * ty;
}
/* fbm over the N x N field, bx x by lattice cells across it at the first octave (integers: the field wraps). */
function fbmP(u, v, N, bx, by, seed, oct) {
  let s = 0, a = 1, n = 0;
  for (let k = 0; k < oct; k++) { const fx = bx << k, fy = by << k; s += a * vnoiseP(u * fx / N, v * fy / N, fx, fy, seed + k * 31) ; n += a; a *= 0.5; }
  return s / n;
}
/* A sheet's field: N x N cells of SHEET_CELL metres, wrapping (0..1, its density). The deck: rolls and lumps of stratus,
 * warped; cirrus: where its heads stand thick, in bands and patches (streaks draws the ice they shed);
 * altocumulus (mackerel): where its cells stand thick, in patches and bands (flock draws the cells). */
const SHEET_N = 512, SHEET_CELL = { deck: 80, cirrus: 150, mackerel: 40 };
const FIELDS = {};
function sheetField(kind) {
  if (FIELDS[kind]) return FIELDS[kind];
  const N = SHEET_N, f = new Float32Array(N * N), s = { deck: 4141, cirrus: 5151, mackerel: 6161 }[kind];
  for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) {
    let d;
    if (kind === "deck") {
      const wu = u + 22 * (fbmP(u, v, N, 8, 8, s + 1, 2) - 0.5), wv = v + 22 * (fbmP(u, v, N, 8, 8, s + 2, 2) - 0.5);
      d = fbmP(wu, wv, N, 12, 16, s, 5) + 0.25 * (fbmP(u, v, N, 64, 64, s + 3, 2) - 0.5);   // (its underside's lumps)
    } else if (kind === "cirrus") {
      const wv = v + 10 * (fbmP(u, v, N, 6, 6, s + 1, 2) - 0.5);   // (the streaks bend: hooks, mares' tails)
      const streak = fbmP(u, wv, N, 4, 40, s, 3), patch = fbmP(u, v, N, 6, 6, s + 2, 3);
      d = Math.pow(clamp(streak * 1.25 - 0.2, 0, 1), 1.6) * 0.8 + (patch - 0.5) * 0.9;
    } else {
      // how thickly its cells stand: in patches (fbm) and lying in bands
      const patch = fbmP(u, v, N, 4, 8, s + 2, 4), band = 0.5 + 0.5 * Math.sin((v / N) * 2 * Math.PI * 9 + 6 * (fbmP(u, v, N, 3, 3, s + 3, 2) - 0.5));
      d = clamp((patch - 0.38) * 3 + 0.25 * band, 0, 1);
    }
    f[v * N + u] = d;
  }
  return (FIELDS[kind] = f);
}
/* A sheet that is made of clouds, as the screen sees it (renderSheet's arguments and picture): one a cell of its field, each with a height of its own as well as a breadth, so round
 * to the eye however slantwise the sheet is seen; drawn far to near. FLOCKS, in shares of the sheet's height: cell: from one to the next; far: how far off they are told apart; heads: how many billows each has on its body; thin: whether they dwindle toward
 * there (altocumulus: nearer than the great clouds stand, CloudField) or run on to the horizon (a deck's); least, more: a cloud's radius in shares of a cell, where the field is thin and how
 * much more where it is thick; tall: its height to its breadth; thr: the field's value where clouds begin, from the cover. */
const FLOCKS = {
  mackerel: { cell: 0.123, far: 8.4, heads: 5, thin: true, least: 0.34, more: 0.50, tall: 0.50, thr: (cov) => 0.28 + (1 - cov) * 0.8 },
  deck: { cell: 0.42, far: 38, heads: 9, thin: false, least: 0.55, more: 0.60, tall: 0.55, thr: (cov) => 0.16 + (1 - cov) * 0.9 } };
const ROLL = 4600;                                   // metres from one roll to the next, where the wind above a sheet outruns the wind below it and rolls it up across its way (P.shear, 0..1)
/* The mean of a picture's values about each pixel, over those there are (> -1), n(row) pixels each way: across, then down. */
function calm(V, w, h, n) {
  const pass = (src, len, rows, dx, dy, reach) => { const dst = new Float32Array(src.length).fill(-1), sum = new Float64Array(len + 1), cnt = new Int32Array(len + 1);
    for (let r = 0; r < rows; r++) { for (let q = 0; q < len; q++) { const v = src[r * dy + q * dx], on = v > -1; sum[q + 1] = sum[q] + (on ? v : 0); cnt[q + 1] = cnt[q] + (on ? 1 : 0); }
      for (let q = 0; q < len; q++) { if (!(src[r * dy + q * dx] > -1)) continue; const k = reach(r, q), a = Math.max(0, q - k), b = Math.min(len, q + k + 1); dst[r * dy + q * dx] = (sum[b] - sum[a]) / (cnt[b] - cnt[a]); } } return dst; };
  return pass(pass(V, w, h, 1, w, (r) => n(r)), h, w, w, 1, (r, q) => Math.ceil(n(q) * 0.6));
}
function flock(kind, A, cov, walk, wind, theta, ou, ov, P, MG) {
  const HR = Math.ceil(PX.CAM.HOR), F = PX.CAM.F, WR = W + 2 * MG, out = new Uint8ClampedArray(WR * HR * 4), K = FLOCKS[kind], deck = kind === "deck", f = sheetField(kind), N = SHEET_N, G = Math.round(N * SHEET_CELL[kind] / (K.cell * A)), C = N * SHEET_CELL[kind] / G;
  const ct = Math.cos(theta), st = Math.sin(theta), [sx, sy, sz] = P.sun, STEPS = 24, TN = deck ? 9 : 5, thr = K.thr(cov), w = (i, n) => ((i % n) + n) % n, ZMAX = K.far * A, Z0 = skyDist(A, -20), puffs = [], V = deck ? new Float32Array(WR * HR).fill(-1) : null, air = deck ? new Float32Array(WR * HR) : null, clear = new Float32Array(WR * HR).fill(1);   // (V, air: a deck's light at each pixel, and the haze before it; clear: how much of what is behind comes through there)
  // its tones: lit by the sun as far off as each cloud is; a deck's from what comes through the thick of it - little, and bluer, for water takes the red - to the light that comes round it
  const tones = deck ? null : Array.from({ length: STEPS + 1 }, (_, i) => { const v = Math.min(5.999, i / STEPS * 6), a = v | 0, S = v3(P.lits[a], P.lits[a + 1], v - a).map(PX.srgb2lin), D = v3(P.shades[a], P.shades[a + 1], v - a).map(PX.srgb2lin); return Array.from({ length: TN }, (_, t) => PX.cloudMix(S, D, t / (TN - 1)).map((c) => PX.lin2srgb(Math.min(1, c)))); });
  const greys = deck ? Array.from({ length: TN }, (_, t) => [0, 1, 2].map((j) => { const q = t / (TN - 1); return P.sh[j] * ([0.26, 0.30, 0.38][j] * (1 - q) + 0.84 * q) + P.hi[j] * 1.25 * q * (0.35 + 0.65 * q); })) : null;
  // a front's edge (P.front: the sheet's own X where it begins and where it ends, or null; which way it goes): past it the sheet breaks up and is gone; behind a leading edge it stands thickest, a shelf
  const [lead, trail, dir] = P.front || [null, null, 1], edge = (X) => { let q = 0; if (lead != null) { const e = (X - lead) * dir; q += e > 0 ? -e / 2200 : 0.22 * Math.max(0, 1 + e / 5000); } if (trail != null) { const e = (trail - X) * dir; if (e > 0) q -= e / 3200; } return q; }, wave = deck ? 0 : 0.55 * (P.shear || 0), veil = (c) => 255 * Math.round((1 - c) * 7) / 7;   // (a thinness in a few painted steps)
  // the cells within the view: its corners in the field's own turned cells (offset by the day's place: ou, ov, shares of the field)
  const half = (Z) => (WR / 2 + 40) * Z / F, base = walk + wind, turn = (X, Z) => [(X * ct + Z * st) / C + ou / N * G, (-X * st + Z * ct) / C + ov / N * G], corners = [Z0, ZMAX].flatMap((Z) => [turn(base - half(Z), Z), turn(base + half(Z), Z)]);
  const lo = [0, 1].map((k) => Math.floor(Math.min(...corners.map((c) => c[k]))) - 1), hi = [0, 1].map((k) => Math.ceil(Math.max(...corners.map((c) => c[k]))) + 1);
  for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) {
    const pi = w(i, G), pj = w(j, G), a = hash2(pi, pj, 71), b = hash2(pi, pj, 72), u = i + 0.15 + 0.7 * a, v = j + 0.15 + 0.7 * b, X0 = (u - ou / N * G) * C, Z1 = (v - ov / N * G) * C, X = X0 * ct - Z1 * st, Z = X0 * st + Z1 * ct;
    if (Z < Z0 || Z > ZMAX || Math.abs(X - base) > half(Z)) continue; const d = f[w(Math.floor(v / G * N), N) * N + w(Math.floor(u / G * N), N)] - 0.12 * hash2(pi, pj, 73) + wave * Math.sin(u * C / ROLL * 2 * Math.PI + 2.5 * f[w(pj * 7, N) * N]) + edge(X); if (d <= thr) continue;
    puffs.push([Z, X, C * (K.least + K.more * clamp((d - thr) / 0.4, 0, 1)) * (0.55 + 0.95 * Math.pow(hash2(pi, pj, 74), 1.6)), pi, pj, d]);
  }
  puffs.sort((a, b) => b[0] - a[0]);
  for (const [Z, X, r1, pi, pj, d] of puffs) {
    const s = F / Z, h0 = skyHaze({ beta: P.beta }, A, Z), hz = deck ? h0 + (1 - h0) * 0.85 * smooth(0.35, 1, Z / ZMAX) : h0, r0 = K.thin ? r1 * Math.sqrt(clamp((ZMAX - Z) / 15000, 0, 1)) : r1, cx = (X - base) * s + W / 2 + MG, cy = skyRow(A + r0 * 0.6, Z);
    if (r0 * s < 1.1) continue;                        // (the flock thins toward its far edge: smaller clouds, then none)
    const down = clamp(Math.log(Z / Z0) / Math.log(20), 0, 1), thin = 1 - clamp((d - thr) / 0.34, 0, 1), own = deck ? clamp(0.05 + 0.26 * down + 1.5 * (0.52 - d) + thin * thin * (0.30 + 0.45 * clamp(0.3 + (cx - WR / 2) / (WR / 2) * sx * 1.2, 0, 1)) , 0.02, 0.92) : 0.62 * clamp((d - thr - 0.10) / 0.35, 0, 1);   // (a deck: dark where it is thick, lighter far off, where its sides are seen; where it is thin the light comes through, most toward the sun; a flock: how much of the light its thick part keeps out)
    const T = deck ? null : (tones[Math.round(clamp((X * P.toSun[0] + Z * P.toSun[1]) / 111000 / 0.5 + 3, 0, 6) / 6 * STEPS)]).map((c) => c.map((q, i) => (q + (P.hz[i] - q) * hz) * 255));
    for (let n = 0; n <= K.heads; n++) {               // (its body, and the heads on it; a deck's hang about its underside, as many as there is room to tell apart)
      if (deck && n > 3 && r0 * s < 5) break;
      const h = hash2(pi, pj, 80 + n), h2 = hash2(pi, pj, 100 + n), R0 = r0 * s; let r = R0 * 0.8, x0 = cx, y0 = cy, ry = r * K.tall;
      if (n && deck) { const a = n * 2.39996 + 1.5 * h2, e = 0.35 + 0.5 * h; r = R0 * (0.24 + 0.26 * h2); x0 += Math.cos(a) * e * R0; y0 += Math.sin(a) * e * R0 * K.tall; ry = r * 0.72; }
      else if (n) { r = R0 * (0.45 + 0.25 * h); x0 += ((n - 3) * 0.42 + 0.5 * (h - 0.5)) * R0; y0 -= (0.10 + 0.45 * h * (n === 3 ? 1.3 : 0.7)) * R0; ry = r * 0.85; }
      for (let y = Math.max(0, Math.ceil(y0 - ry - 0.5)), ye = Math.min(HR - 1, Math.floor(y0 + ry - 0.5)); y <= ye; y++) for (let x = Math.max(0, Math.ceil(x0 - r - 0.5)), xe = Math.min(WR - 1, Math.floor(x0 + r - 0.5)); x <= xe; x++) {
        const nx = (x + 0.5 - x0) / r, ny = (y0 - y - 0.5) / ry, q = 1 - nx * nx - ny * ny; if (q < 0) continue; const nz = -Math.sqrt(q);
        const o = y * WR + x, a = 1 - Math.exp(-q * (0.5 + 2 * PX.vnoise2(x0 * 0.31 + nx * 3.1, y0 * 0.31 + ny * 2.6, 57)) * (deck ? 4.5 - 3.4 * thin : 2.6 - 1.7 * thin)), under = 1 - clear[o]; clear[o] *= 1 - a;   // (each is thin toward its edge and in places all through; the sheet the thinner where its field is)
        if (deck) { const v1 = own + 0.24 * (0.30 * nx * Math.sign(sx) + 0.62 * ny - 0.75 * nz - 0.42) + (n ? 0.10 * (h2 - 0.5) : 0); V[o] = V[o] > -1 ? V[o] + (v1 - V[o]) * smooth(0, 0.45, q) : v1; air[o] = hz; continue; }   // (one lump swells out of the next: no edge between them but toward the light)
        const t = clamp(Math.floor((0.62 - own + clamp(r / 11, 0.3, 1) * (0.42 * (nx * sx + ny * sy + nz * (sz * 0.45 - 0.2)) + 0.12 * ny) + 0.16 * (h2 - 0.5)) * TN), 0, TN - 1), c = T[t], k = a / Math.max(1e-6, a + under * (1 - a)); for (let i = 0; i < 3; i++) out[o * 4 + i] += (c[i] - out[o * 4 + i]) * k; out[o * 4 + 3] = veil(clear[o]); }
    }
  }
  // the air stirs it, as it does every cloud (clouds.js cloudForm): no lump keeps its round outline, each is drawn out and curled by the eddies about it, large and small, that go with the sheet (as deep on the screen as they are wide: v)
  if (deck) { const v0 = V.slice(), c0 = clear.slice(), a0 = air.slice(), n2 = PX.vnoise2;
    for (let y = 0; y < HR; y++) { const Zr = Math.max(skyDist(A, y + 0.5), 1), px = C * F / Zr, near = smooth(12, 75, px), big = Math.min(26, 0.32 * px) * near, fine = Math.min(4, 0.06 * px) * near; if (big < 0.5) continue;   // (near: far off the lumps are small and seen from the side, and stand as they are)
      for (let x = 0; x < WR; x++) { const u = (base + (x - W / 2 - MG) * Zr / F) / C, v = A / C * Math.log(Zr), X = Math.round(x + big * (2 * n2(u * 1.1, v * 1.1, 611) - 1) + fine * (2 * n2(u * 5, v * 5, 612) - 1)), Y = Math.round(y + 0.7 * big * (2 * n2(u * 1.1, v * 1.1, 613) - 1) + 0.8 * fine * (2 * n2(u * 5, v * 5, 614) - 1));
        const o = y * WR + x, k = clamp(Y, 0, HR - 1) * WR + clamp(X, 0, WR - 1); V[o] = v0[k]; clear[o] = c0[k]; air[o] = v0[k] > -1 ? a0[k] : air[o]; } } }
  // a deck is one body: its billows, lit from all about, melt into each other, the more the nearer (and the larger) they are
  if (deck) { const B = calm(V, WR, HR, (y) => clamp(Math.round(9 * Math.pow(1 - y / HR, 1.3)), 0, 9)); for (let o = 0; o < WR * HR; o++) if (V[o] > -1) { const t = clamp(Math.floor((B[o] + 0.42 * (V[o] - B[o])) * TN), 0, TN - 1), hz = air[o]; for (let i = 0; i < 3; i++) out[o * 4 + i] = (greys[t][i] + (P.hz[i] - greys[t][i]) * hz) * 255; out[o * 4 + 3] = veil(clear[o]); } }
  return out;
}
/* The value a sheet's field is over in this share of it. */
const RANKS = {}, overOf = (kind, share) => { const v = RANKS[kind] || (RANKS[kind] = sheetField(kind).filter((_, i) => i % 61 === 0).sort()); return v[clamp(Math.floor((1 - share) * v.length), 0, v.length - 1)]; };
/* Cirrus as the screen sees it (renderSheet's arguments and picture): ice falling. Each head, high up, sheds a tuft of strands that drop into slower wind and are left behind it,
 * long hooks combed one way (mares' tails); so thin that the sky shows through, thicker where strands lie over each other. Where the heads stand thick is the sheet's field. */
const CIRRUS = { cell: 8000, far: 150000 };           // metres: from one head to the next; how far off they are drawn
function streaks(A, cov, walk, wind, theta, ou, ov, P, MG) {
  const HR = Math.ceil(PX.CAM.HOR), F = PX.CAM.F, WR = W + 2 * MG, ice = new Float32Array(WR * HR), way = new Float32Array(WR * HR), out = new Uint8ClampedArray(WR * HR * 4), f = sheetField("cirrus"), N = SHEET_N, G = Math.round(N * SHEET_CELL.cirrus / CIRRUS.cell), C = N * SHEET_CELL.cirrus / G;
  const ct = Math.cos(theta), st = Math.sin(theta), w = (i, n) => ((i % n) + n) % n, Z0 = skyDist(A, 0) * 0.6, base = walk + wind, half = (Z) => (WR / 2) * Z / F + 26000, thr = overOf("cirrus", cov);
  const turn = (X, Z) => [(X * ct + Z * st) / C + ou / N * G, (-X * st + Z * ct) / C + ov / N * G], corners = [Z0, CIRRUS.far].flatMap((Z) => [turn(base - half(Z), Z), turn(base + half(Z), Z)]);
  const lo = [0, 1].map((k) => Math.floor(Math.min(...corners.map((c) => c[k]))) - 1), hi = [0, 1].map((k) => Math.ceil(Math.max(...corners.map((c) => c[k]))) + 1);
  const dab = (x, y, a, hz, v) => { const i = Math.floor(x), j = Math.floor(y); if (i < 0 || j < 0 || i >= WR || j >= HR) return; const o = j * WR + i; ice[o] += a; way[o] = hz + v * 4; };   // (way: the haze before it and the sun's share there, in one number)
  for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) {
    const pi = w(i, G), pj = w(j, G), h = (n) => hash2(pi, pj, n), u = i + h(41), v = j + h(42), d = f[w(Math.floor(v / G * N), N) * N + w(Math.floor(u / G * N), N)]; if (d <= thr) continue;
    const much = clamp((d - thr) / 0.2, 0.2, 1), long = C * (1.2 + 2.2 * h(43)) * (0.5 + 0.5 * much), fall = 600 + 1900 * h(44), curl = 0.5 + 0.9 * h(45), Zh = ((u - ou / N * G) * st + (v - ov / N * G) * ct) * C, size = C * F / Math.max(Z0, Zh);
    if (Zh > CIRRUS.far + 20000 || Math.abs(((u - ou / N * G) * ct - (v - ov / N * G) * st) * C - base) > half(Math.max(Z0, Zh))) continue;
    const strands = Math.round((5 + 11 * much) * clamp(size / 55, 0.35, 1.3)), M = size > 60 ? 22 : 12, soft = clamp((size - 40) / 60, 0, 1);   // (as many, and as finely bent, as can be told apart from here; the nearer the broader)

    for (let k = 0; k < strands; k++) { const q = (n) => hash2(pi * 31 + k, pj, n), a0 = (k / strands - 0.5) * C * 0.75 + (q(51) - 0.5) * 900, b0 = (q(52) - 0.5) * C * 0.6, l = long * (0.45 + 0.75 * q(53)), dr = fall * (0.6 + 0.7 * q(54)), thick = (0.35 + 0.5 * q(55)) * (0.5 + 0.5 * much);
      let px = null;
      for (let m = 0; m <= M; m++) { const t = m / M, U = (u - ou / N * G) * C + a0 * 0.5 - l * Math.pow(t, 1 + curl), V = (v - ov / N * G) * C + b0 + a0 * 0.7 * (1 - 0.35 * t), X = U * ct - V * st, Z = U * st + V * ct; if (Z < Z0 || Z > CIRRUS.far) { px = null; continue; }
        const alt = A - dr * Math.pow(t, 0.75), x = (X - base) * F / Z + W / 2 + MG, y = skyRow(alt, Z), a = thick * Math.min(1, t * 9 + 0.35) * Math.pow(1 - t, 0.8) * clamp((CIRRUS.far - Z) / 60000, 0, 1), hz = Math.min(0.99, skyHaze({ beta: P.beta }, alt, Z)), sun = Math.round(clamp((X * P.toSun[0] + Z * P.toSun[1]) / 111000 / 0.5 + 3, 0, 6) * 4);
        if (px) { const n = Math.min(60, Math.ceil(Math.max(Math.abs(x - px[0]), Math.abs(y - px[1])))); for (let e = 1; e <= n; e++) { const g = e / n; dab(px[0] + (x - px[0]) * g, px[1] + (y - px[1]) * g, a, hz, sun); const side = a * Math.max(soft * 0.7 * (1 - t), t < 0.3 ? 0.5 : 0); if (side > 0.03) { dab(px[0] + (x - px[0]) * g, px[1] + (y - px[1]) * g + 1, side, hz, sun); if (soft > 0) dab(px[0] + (x - px[0]) * g, px[1] + (y - px[1]) * g - 1, side * soft * 0.6, hz, sun); } } }
        px = [x, y]; } }
  }
  const most = 0.78 * (1 - 0.45 * P.night), memo = new Map();
  for (let o = 0; o < WR * HR; o++) { if (!(ice[o] > 0)) continue; const a = Math.floor((1 - Math.exp(-1.1 * ice[o])) * 5 + 0.5) / 5 * most; if (a <= 0) continue;   // (the light through it, in a few painted steps)
    const n = Math.floor(way[o] / 4), hz = way[o] - n * 4; let c = memo.get(n); if (!c) { const v = Math.min(5.999, n / 4), i = v | 0; memo.set(n, c = v3(P.lits[i], P.lits[i + 1], v - i)); }   // (the sun stands higher for what is nearer the sunset)
    for (let k = 0; k < 3; k++) out[o * 4 + k] = (c[k] + (P.hz[k] - c[k]) * hz) * 255; out[o * 4 + 3] = a * 255; }
  return out;
}
/* One sheet as the screen sees it now: RGBA, W + 2 MG wide (MG columns beyond each edge, for the page to slide each row
 * by its own pace until the next is made: engine drawClouds), down to the horizon's row. What it is made of stands in the world's own metres:
 * X along (the camera's walk, walk metres, and the wind's drift, wind metres, taken in) and its distance; the field turned by theta (the wind aloft) and
 * offset by the day's own place (ou, ov). cov: how much of the sky it covers (0..1). P: the colours, already graded - { sh, hi: a deck's; lits, shades: by how much
 * nearer the sun; hz: the haze's } - and the air's beta; night 0..1; sun: a unit vector to the light, as clouds.js cloudForm's. */
const renderSheet = (kind, ...rest) => (kind === "cirrus" ? streaks : flock.bind(null, kind))(...rest);

/* The clouds each weather has (kinds, how many: by the day's seed; over a fair day's, the great masses far off: CloudField.compose) and its sheets: [kind, chance, cover lo, hi]. A deck is
 * the weather's own ceiling (its altitude SHEET_ALT[weather]); under it only scud (stratus) and, far off where the deck
 * has thinned to the horizon, the storm's towers. */
const WEATHER_CLOUDS = { clear: [["cumulus"], [3, 10]],
  overcast: [["stratus"], [2, 5]],
  rain: [["stratus", "stratus", "tower"], [3, 6]],
  storm: [["tower", "stratus"], [3, 5]],
  fog: [["stratus"], [0, 0]],                         // in fog the sky above is hidden: no clouds to see
  snow: [["stratus"], [2, 4]] };
const WEATHER_SHEETS = { clear: [["cirrus", 0.30, 0.3, 0.66], ["mackerel", 0.28, 0.3, 0.68]],
  overcast: [["deck", 1, 0.74, 0.86]], rain: [["deck", 1, 0.95, 0.98]], storm: [["deck", 1, 0.93, 0.97]], snow: [["deck", 1, 0.9, 0.96]], fog: [] };

Object.assign(PX, { smooth, lightState, skyXY, skyAngles, projectStars, renderSky, curtain, renderSheet, sheetField, SHEET_N, SHEET_CELL, skyRow, skyDist, skyHaze, skyWalk,
  CLOUD_ALT, CLOUD_UNIT, SHEET_ALT, WEATHER_CLOUDS, WEATHER_SHEETS, v3, sc3, add3, clip3 });
PX.antisolar = (el,az)=>{
  const [cx,cy]=PX.skyXY(-el,(az+180)%360);
  return {cx,cy,deg:PX.HORIZON-PX.skyXY(1,180)[1]};
};
})(typeof self !== "undefined" ? self : this);
