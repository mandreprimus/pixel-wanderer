/* Pixel Wanderer: sky, light and clouds, driven continuously by the real sun's elevation, the
 * day's own character, the region and the weather. A port of sky.py.
 *
 * lightState runs on the page every frame (it is cheap); renderSky, cloudMask and renderSheet run
 * in the workers. */
(function (G) {
"use strict";
const PX = G.PX;
const { W, H, HORIZON, bayer, hash2, hash01, fbm1, fbm2, lerp, C, clamp, Layer, genCloud } = PX;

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

/* Everything a frame needs to colour itself. Continuous in sun elevation. */
function lightState(region, el, weather, dayp, morning, moonEl, moonIllum, weatherMix, air = null) {
  const R = PX.PLACES[region];                          // (its sky and night colours, its canopy: px.js places)
  // nights are a deep, saturated, readable blue (as in 16-bit games), each region keeping a trace of its own hue
  const blueN = (c, b) => C(c.map((v, i) => v * 0.4 + b[i] * 0.6));
  const dtop = C(R.sky[0]), dbot = C(R.sky[1]), ntop = blueN(R.night[0], [16, 30, 92]), nbot = blueN(R.night[1], [46, 78, 150]);
  const pal = morning ? dayp.dawn : dayp.dusk, k = dayp.intensity;
  let hz = v3(v3(dbot, C(pal[0]), k), dbot, 0.2);       // keep a little of the region's own horizon colour
  let up = v3(v3(dtop, C(pal[1]), k * 0.9), dtop, 0.15);
  // Keyed to the sun's elevation by the astronomers' stages (AMS glossary): full day down to ~10 deg;
  // golden light below ~6; sunset at 0 (~500 lux); civil twilight to -6, still light enough to work by
  // (~3 lux); nautical to -12, deep blue as the first stars show; astronomical to -18, then night.
  let top = interp([[-18, ntop], [-12, v3(ntop, C([30, 34, 84]), 0.5)], [-6, v3(ntop, C([52, 56, 120]), 0.55)], [0, v3(dtop, C([64, 62, 128]), 0.45)],
    [5, sc3(dtop, 0.96)], [10, dtop]], el);
  let mid = interp([[-18, v3(ntop, nbot, 0.5)], [-12, v3(v3(ntop, nbot, 0.5), C([60, 58, 112]), 0.4)], [-6, C([96, 78, 132])], [0, up],
    [5, v3(v3(dtop, dbot, 0.5), up, 0.3)], [10, v3(dtop, dbot, 0.5)]], el);
  let bot = interp([[-18, nbot], [-12, v3(nbot, C([70, 60, 110]), 0.35)], [-6, v3(hz, C([86, 66, 110]), 0.5)], [0, hz], [5, v3(dbot, hz, 0.4)], [10, dbot]], el);
  let [dfac, afac, grey] = WEATHER_DIM[weather];
  if (weatherMix) {
    const b = WEATHER_DIM[weatherMix[0]], t = weatherMix[1];
    dfac += (b[0] - dfac) * t; afac += (b[1] - afac) * t; grey += (b[2] - grey) * t;
  }
  const gm = (top[0] + top[1] + top[2] + mid[0] + mid[1] + mid[2] + bot[0] + bot[1] + bot[2]) / 9;
  const gl = [gm, gm * 1.02, gm * 1.06].map((v) => v * (weather === "storm" ? 0.62 : weather === "rain" ? 0.74 : 1.05));   // the cloud's grey (no floor: a cloud at night is as dark as the night)
  top = v3(top, sc3(gl, 0.95), grey * 0.9); mid = v3(mid, gl, grey); bot = v3(bot, sc3(gl, 1.05), grey * 0.85);
  // under a closed canopy (the Deepwood) the sun reaches the floor only through its gaps (the shafts, engine), the sky is
  // mostly shut out by the leaves and what comes through them is green, and the depths fade into green
  const canopy = R && R.canopy ? 1 : 0;
  const gold = smooth(-6, -1, el) * (1 - smooth(5, 10, el)) * (1 - grey);     // golden hour: the last ~6 degrees and the first of twilight
  const night = 1 - smooth(-15, -6, el);                                     // lamps and stars come with nautical twilight
  // the air (climate.js airState): how thick it is gives the haze by depth (Koschmieder: a layer d deep keeps exp(-beta d)
  // of its light, hazeAt) and a paler, whiter sky; its colour tints the airlight
  air = air || PX.airState(region, null, el, weather, canopy);
  const beta = air.beta, pale = clamp((beta - 0.35) * 0.3, 0, 0.4);
  top = v3(top, bot, pale * 0.6); mid = v3(mid, bot, pale);
  bot = bot.map((v, i) => clamp(v * air.col[i], 0, 1));
  if (canopy) { bot = [bot[0] * 0.8, bot[1] * 0.95, bot[2] * 0.78];
    // (the sky in the canopy's gaps is seen through the wood's own air: in fog or haze it takes the air's green, by how thick
    // the air is - grey gaps over green-fogged trunks were "a grey hole in the sky")
    const fk = clamp((beta - 0.3) * 0.9, 0, 0.85); top = v3(top, bot, fk); mid = v3(mid, bot, fk); }
  const hazeK = 1 - Math.exp(-beta);
  let contrast = CONTRAST[weather];
  if (night > 0.5) contrast *= 0.94;
  const off = PX.off, has = (t) => !!(off && off.has(t));
  const S = PX.lightSources(el, moonEl, moonIllum, dfac, afac, canopy, v3(top, mid, 0.4), sc3(v3(top, mid, 0.5), 1), air);
  // the light's books (pw ledger: PX.off src-sun, src-moon, src-sky): a source switched off gives nothing; the exposure is
  // the whole scene's whatever is off, so the sources' pictures add up to the whole
  const on = { sun: !has("src-sun"), moon: !has("src-moon"), sky: !has("src-sky") };
  const E = PX.exposeSources(S, on);
  if (!on.sky) { top = mid = bot = [0, 0, 0]; }   // (the sky's own light off: the dome and the haze it scatters are dark)
  if (!on.sky && !on.sun) bot = [0, 0, 0];
  const lin2s = PX.lin2srgb, mult = [0, 1, 2].map((i) => lin2s(E.D[i] + (E.Hu[i] + E.Hd[i]) / 2));   // the light on a surface facing out, in the sun (what every flat colour is lit by)
  const lightcol = (() => { const c = E.Dc, m = Math.max(c[0], c[1], c[2]) || 1; return c.map((v) => lin2s(v / m)); })();   // the sun's (or moon's) colour as it looks
  // (the air's own colour is that of the sky it stands against. We look south: with the sun low the glow lies off to one side,
  // and the hills go back into the violet above it. In the glow's orange, dimmed, they were brown.)
  return { top: clip3(top), mid: clip3(mid), bot: clip3(bot), mult, haze: clip3(v3(bot, mid, 0.62 * (1 - smooth(1, 9, el)) * (1 - canopy))), hazeK, beta, air, gold, night, parts: E.parts, src: E, raw: S,
    horizon: hz, contrast, grey, light: lightcol, diffuse: E.sunShare, canopy,
    // the afterglow: around sunset and sunrise, and most just after the sun is gone, the clouds lit from below in the
    // day's colours (spectacular sunrises and sunsets, reds, purples, pinks)
    glow: clip3(v3(C(pal[1]), C(pal[0]), 0.35)), afterglow: smooth(-6.5, -2, el) * (1 - smooth(1.5, 6, el)) * (1 - grey) * Math.min(1.15, k + 0.2) };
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
 *  - weather: cloud takes the direct light and gives part of it back as the sky's (WEATHER_DIM: what is left direct, how
 *    much of the clear sky and of the cloud-scattered sun the dome gives);
 *  - the bounce: the ground's light back up, its albedo 0.18.
 * Under a canopy the direct light is the gaps' (0.35, its openness) and the sky is mostly the leaves' (0.3, greened). */
const SKY_LUX = [[-20, 0.0004], [-18, 0.0008], [-15, 0.002], [-12, 0.008], [-9, 0.3], [-6, 3.4], [-4, 15], [-2, 80], [0, 400], [2, 1500], [4, 3000],
  [6, 5000], [10, 8000], [20, 13000], [30, 16000], [45, 19000], [60, 21000], [90, 22000]];
const lerpLog = (keys, x) => { if (x <= keys[0][0]) return keys[0][1]; for (let i = 0; i < keys.length - 1; i++) { const [a, va] = keys[i], [b, vb] = keys[i + 1];
  if (x <= b) return Math.exp(Math.log(va) + (Math.log(vb) - Math.log(va)) * (x - a) / (b - a)); } return keys[keys.length - 1][1]; };
const LAMBDA = [0.68, 0.55, 0.45], RAYLEIGH = [0.042, 0.098, 0.22];   // red, green, blue (um), and the clean air's optical depth at the zenith
const airMass = (el) => { const e = Math.max(-1.5, el); return 1 / (Math.sin(e * Math.PI / 180) + 0.50572 * (e + 6.07995) ** -1.6364); };
const lumOf = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const NREF = 0.6, ALBEDO = 0.18, STARS_LUX = 0.002, AURORA_LUX = 0.02, VENT_LUX = 0.03;
/* The sources before exposure: D (direct, on the reference facing), Hu (the dome, on flat ground), Hd (the bounce), each by
 * where it comes from, linear RGB in units of 100 klux. skyHue, nightHue: the drawn sky's colours (display), whose hue
 * the dome's light takes (each country's own sky; half Preetham's daylight by day). */
PX.lightSources = function (el, moonEl, moonIllum, dfac, afac, canopy, skyHue, nightHue, air = null) {
  const s2l = PX.srgb2lin, hueOf = (c) => { const l = c.map(s2l), y = lumOf(l) || 1; return l.map((v) => v / y); };
  const up = (e) => smooth(-0.6, 0.6, e);                                   // the disc above the horizon
  // the air's specks (air.tauA, Angstrom's exponent 1.3) on top of the clean air's Rayleigh depth: thick air a weaker, redder sun
  const tauA = air ? air.tauA : 0.05, tau = RAYLEIGH.map((r, i) => r + tauA * (LAMBDA[i] / 0.55) ** -1.3);
  const T = (e) => { const m = airMass(e); return tau.map((t) => Math.exp(-t * m)); };
  const T0 = (e) => { const m = airMass(e); return RAYLEIGH.map((t) => Math.exp(-t * m)); };   // (through clean air: what the specks took is the sky's)
  const sunN = T(el).map((v) => 1.27 * v * up(el));                          // the sun's light on a surface facing it
  const sunH = sunN.map((v) => v * Math.max(0, Math.sin(el * Math.PI / 180)));   // on flat ground
  const P = PX.skyLight && el > -2 ? PX.skyLight(el, air ? air.T : 2.2) : null, dh = hueOf(skyHue);
  const pl = P ? (() => { const y = lumOf(P) || 1; return P.map((v) => v / y); })() : dh;
  const dayHue = dh.map((v, i) => v * 0.5 + pl[i] * 0.5), nHue = hueOf(nightHue);
  const skyClear = lerpLog(SKY_LUX, el) / 1e5;
  // weather: what of the direct light is left (dfac), the clear dome's share (afac) and the cloud-scattered sun's
  // thick air takes direct sun and gives part of it to the sky (its specks scatter mostly forward and down): the split
  // between the two moves toward the sky, so shadows grow weaker in haze (Gurney)
  const lost = Math.max(0, lumOf(T0(el)) - lumOf(T(el))) * 1.27 * up(el) * Math.max(0, Math.sin(el * Math.PI / 180));
  const skyAmt = skyClear * afac + lumOf(sunH) * (1 - dfac) * 0.3 * afac + lost * 0.55 * afac;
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
  const sky = { D: [0, 0, 0], Hu: nHue.map((v) => v * STARS_LUX / 1e5 * afac), H: [0, 0, 0] };   // starlight and airglow
  // an aurora's curtains (air.aurora, engine: while one shows) light the land from the dome, green, about as a quarter moon
  // does - snow under one goes green (it coloured only the sky before)
  const aur = air && air.aurora || 0; if (aur > 0) { const ah = hueOf([0.35, 1.0, 0.62]); sky.Hu = sky.Hu.map((v, i) => v + ah[i] * AURORA_LUX / 1e5 * aur * afac); }
  // a volcano's vent in view (air.glow, engine): its glow on the ash and the air over it lights the land from the dome, red
  // (Wright's Vesuvius: the near land lit warm by the eruption, the moonlit sea cool beside it) - about as a quarter moon
  const vg = air && air.glow || 0; if (vg > 0) { const vh = hueOf([1.0, 0.42, 0.18]); sky.Hu = sky.Hu.map((v, i) => v + vh[i] * VENT_LUX / 1e5 * vg); }
  // the day's dome belongs to the sky (what the sky gives), the direct beams to the sun and the moon
  sky.Hu = sky.Hu.map((v, i) => v + sun.Hu[i] + moon.Hu[i]); sun.Hu = [0, 0, 0]; moon.Hu = [0, 0, 0];
  const cv = canopy ? { d: 0.35, s: 0.3, tint: [0.8, 1.0, 0.62] } : { d: 1, s: 1, tint: [1, 1, 1] };   // (the canopy's leaves: shadow.js canopy)
  for (const s of [sun, moon, sky]) { s.D = s.D.map((v) => v * cv.d); s.H = s.H.map((v) => v * cv.d); s.Hu = s.Hu.map((v, i) => v * cv.s * cv.tint[i]); }
  if (moon2) { moon2.D = moon2.D.map((v) => v * cv.d); moon2.H = moon2.H.map((v) => v * cv.d); }
  return { sun, moon, sky, moon2, moonDir: { r: m1.o.r, el: m1.o.el, az: m1.o.az, illum: m1.o.illum, id: m1.o.id }, moonSun: lumOf(moonN) > lumOf(sunN), canopy };
};
/* The bounce and the sum, the sources switched as asked (on: { sun, moon, sky }), and the exposure from the whole scene
 * (so a source's picture alone and the whole add up). The exposure: the eye adapting to the scene's key (the light on a
 * surface facing out, in the sun), by a curve set by hand (feedback_hand_weights) - a clear noon's key shown at 1.08, an
 * overcast noon's at 0.8, a sunset's at about 0.45, a full moon's at 0.36, a moonless night's at 0.28 (never black, never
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
const KEY_SHOW = [[-3.5, 0.06], [-2.5, 0.07], [-0.8, 0.155], [0.5, 0.205], [1.3, 0.28], [2.3, 0.38], [3.0, 0.46], [3.5, 0.54], [4.0, 0.67], [4.3, 0.8], [4.9, 1.08], [5.3, 1.1]];
PX.exposeSources = function (S, on) {
  const sum = (f) => [0, 1, 2].map((i) => f("sun", i) + f("moon", i) + f("sky", i));
  const bounce = (s, i) => ALBEDO * (S[s].H[i] + S[s].Hu[i]);               // the ground's light back up: its own light from the sun's beam and the dome
  const m2 = S.moon2, key = sum((s, i) => S[s].D[i] + (S[s].Hu[i] + bounce(s, i)) / 2 + (s === "moon" && m2 ? m2.D[i] + ALBEDO * m2.H[i] / 2 : 0)), kl = Math.max(1e-12, lumOf(key));
  const show = PX.srgb2lin(interp(KEY_SHOW, Math.log10(kl * 1e5))), X = show / kl;
  const wb = key.map((v) => Math.pow(Math.max(1e-6, v / kl), -0.5));       // half the key's colour taken out
  const part = (s) => { const k = on[s] ? 1 : 0; return { D: S[s].D.map((v, i) => v * X * wb[i] * k), Hu: S[s].Hu.map((v, i) => v * X * wb[i] * k), Hd: [0, 1, 2].map((i) => bounce(s, i) * X * wb[i] * k) }; };
  const P = { sun: part("sun"), moon: part("moon"), sky: part("sky") };
  // (a second moon's direct light, exposed as the rest: laid by the chip by its own direction - gpass FS_LAMPS - with the moon's
  // switch in the light's books)
  P.moon2 = m2 && on.moon ? { D: m2.D.map((v, i) => v * X * wb[i]), r: m2.r, el: m2.el, az: m2.az, id: m2.id } : null;
  const tot = (f) => [0, 1, 2].map((i) => P.sun[f][i] + P.moon[f][i] + P.sky[f][i]);
  const D = tot("D"), Hu = tot("Hu"), Hd = tot("Hd");
  const Dd = S.moonSun ? S.moon.D : S.sun.D, Dc = lumOf(Dd) > 1e-12 ? Dd : S.sky.Hu, ref = (p) => p.D.map((v, i) => v + (p.Hu[i] + p.Hd[i]) / 2);   // (the light's colour: the direct source's, or with none the sky's)
  const sunL = lumOf(ref(P.sun)), allL = lumOf(ref({ D, Hu, Hd })) || 1;
  // (the ledger's "sky.js mult parts": each source's light on the reference facing, as it is shown)
  const parts = { sky: ref(P.sky).map(PX.lin2srgb), moon: ref(P.moon).map(PX.lin2srgb), sun: ref(P.sun).map(PX.lin2srgb) };
  return { D, Hu, Hd, X, wb, key: kl, Dc: Dc.map((v, i) => v * wb[i]), parts, P, sunShare: Math.min(0.84, 1.1 * lumOf(P.sun.D) / allL), dirShare: lumOf(D) / allL };
};
/* ---- The painter: what painters do that light does not, in one place, after the
 * physical sum, set by hand (feedback_hand_weights) - Gurney (Color and Light), Carlson's Guide to Landscape Painting,
 * Chevreul and the Impressionists, Kazuo Oga's warm light and cool shadow, Whistler's nocturnes. LS.paint, for lightBase:
 *  - fill: the shadow family kept within about two stops of the light (Gurney's lighting ratio: the sky's term raised where
 *    it falls below a fifth of the whole - under a canopy, at a low sun; physics sets the order, this the range);
 *  - warm, cool: the direct light's colour pushed a little further toward its own hue, the sky's light toward the light's
 *    complement and the sky (yellow sun, violet shadow), each on its own term, so the two families stay apart;
 *  - term: the most saturated band where the two meet (the terminator);
 *  - flatS, flatD: texture eased inside shadows and with distance (each pixel pulled toward its neighbours: Albala's masses);
 *  - scot, night: by night the rods' sight (Purkinje: bluer, greyer; Thompson, Shirley and Ferwerda) toward a nocturne's blue;
 *  - aerial: the distance pushed a little further toward the sky's hue than the air alone gives (Leonardo's perspective of
 *    colour; the Hudson River painters), warm near and cool far.
 * Off (pw ledger: painter), every one of these is nothing. */
const NIGHT_HUE = (() => { const c = [0.25, 0.5, 2.0], y = lumOf(c); return c.map((v) => v / y); })();   // (a nocturne's blue: 0.55/0.72/1.3 left the moonlit land grey)
PX.painterParams = function (LS, on) {
  const none = { fill: 1, warm: [1, 1, 1], cool: [1, 1, 1], term: 0, flatS: 0, flatD: 0, scot: 0, night: NIGHT_HUE, aerial: 0, sky: [1, 1, 1] };
  if (!on || !LS.src) return none;
  const E = LS.src, href = [0, 1, 2].map((i) => (E.Hu[i] + E.Hd[i]) / 2), Dl = lumOf(E.D), Hl = Math.max(1e-9, lumOf(href));
  const FR = 0.22 + 0.15 * (LS.grey || 0), fill = Math.min(4, Math.max(1, FR * (Dl + Hl) / Hl));
  const nrm = (c) => { const y = lumOf(c) || 1; return c.map((v) => v / y); };
  const Lh = nrm(E.Dc.map((v) => Math.max(1e-6, v))), sh = nrm(E.Hu.map((v) => Math.max(1e-6, v))), sp = LS.split || 0;
  const comp = nrm(Lh.map((v, i) => Math.max(0.25, 2 - v) * 0.5 + sh[i] * 0.5));
  const warm = nrm(Lh.map((v) => 1 + (v - 1) * 0.18 * sp)), cool = nrm(comp.map((v) => 1 + (v - 1) * 0.35 * sp));
  const lk = Math.log10(Math.max(1e-12, E.key) * 1e5), scot = 0.85 * (1 - smooth(-1, 1.2, lk));
  const sky = nrm(LS.haze.map((v) => Math.max(0.02, PX.srgb2lin(v))));
  return { fill, warm, cool, term: 0.3 * sp, flatS: 0.45, flatD: 0.3, scot, night: NIGHT_HUE, aerial: 0.2, sky };
};
/* The painter on a surface facing out in the direct light (what flat colours are lit by: LS.mult), shown. */
PX.paintedRef = function (LS) {
  const E = LS.src, pa = LS.paint || PX.painterParams(LS, false);
  let L = [0, 1, 2].map((i) => E.D[i] * pa.warm[i] + (E.Hu[i] + E.Hd[i]) / 2 * pa.fill * pa.cool[i]);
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

/* The sky's own light from where the sun stands: A. J. Preetham, P. Shirley, B. Smits, "A Practical Analytic Model
 * for Daylight" (SIGGRAPH 1999) - the Perez sky's five coefficients as straight lines in the air's turbidity, the zenith's
 * brightness and colour as polynomials in the sun's angle. (The plan named Hosek-Wilkie; its fitted tables are a download,
 * so this, all in the paper's few numbers, stands in.) skyLight(el, T): the colour of the light the whole sky gives - the
 * mean of the zenith and four directions half way down - as a hue, its largest channel 1. Turbidity T: 2 clear, ~3 hazy,
 * 6+ murky. The sun below a couple of degrees: as at two. */
function skyLight(elDeg, T) {
  const ts = (90 - Math.max(2, elDeg)) * Math.PI / 180, L = (a, b) => a * T + b;
  const P = { Y: [L(0.1787, -1.4630), L(-0.3554, 0.4275), L(-0.0227, 5.3251), L(0.1206, -2.5771), L(-0.0670, 0.3703)],
    x: [L(-0.0193, -0.2592), L(-0.0665, 0.0008), L(-0.0004, 0.2125), L(-0.0641, -0.8989), L(-0.0033, 0.0452)],
    y: [L(-0.0167, -0.2608), L(-0.0950, 0.0092), L(-0.0079, 0.2102), L(-0.0441, -1.6537), L(-0.0109, 0.0529)] };
  const perez = (c, th, g) => (1 + c[0] * Math.exp(c[1] / Math.max(0.05, Math.cos(th)))) * (1 + c[2] * Math.exp(c[3] * g) + c[4] * Math.cos(g) ** 2);
  const chi = (4 / 9 - T / 120) * (Math.PI - 2 * ts), t2 = ts * ts, t3 = t2 * ts;
  const Yz = (4.0453 * T - 4.9710) * Math.tan(chi) - 0.2155 * T + 2.4192;
  const xz = T * T * (0.00166 * t3 - 0.00375 * t2 + 0.00209 * ts) + T * (-0.02903 * t3 + 0.06377 * t2 - 0.03202 * ts + 0.00394) + (0.11693 * t3 - 0.21196 * t2 + 0.06052 * ts + 0.25886);
  const yz = T * T * (0.00275 * t3 - 0.00610 * t2 + 0.00317 * ts) + T * (-0.04214 * t3 + 0.08970 * t2 - 0.04153 * ts + 0.00516) + (0.15346 * t3 - 0.26756 * t2 + 0.06670 * ts + 0.26688);
  let R = 0, G = 0, B = 0;
  for (const [th, az] of [[0, 0], [Math.PI / 4, 0], [Math.PI / 4, Math.PI / 2], [Math.PI / 4, Math.PI], [Math.PI / 4, -Math.PI / 2]]) {
    const g = Math.acos(Math.min(1, Math.max(-1, Math.cos(ts) * Math.cos(th) + Math.sin(ts) * Math.sin(th) * Math.cos(az))));   // the angle to the sun
    const Y = Yz * perez(P.Y, th, g) / perez(P.Y, 0, ts), x = xz * perez(P.x, th, g) / perez(P.x, 0, ts), y = yz * perez(P.y, th, g) / perez(P.y, 0, ts);
    const X = x / y * Y, Z = (1 - x - y) / y * Y;                     // xyY to XYZ, to linear sRGB
    R += 3.2406 * X - 1.5372 * Y - 0.4986 * Z; G += -0.9689 * X + 1.8758 * Y + 0.0415 * Z; B += 0.0557 * X - 0.2040 * Y + 1.0570 * Z;
  }
  const m = Math.max(R, G, B, 1e-6); return [Math.max(0, R / m), Math.max(0, G / m), Math.max(0, B / m)];
}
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
// Cache one seamless turn at panorama pixel pitch, then shift by sidereal time.
const bandWidth = Math.round(W * 360 / 200);
let band, STARS;
function galaxy(x, y) {
  band ||= new Float32Array(bandWidth * H).fill(-1);
  const i = y * bandWidth + x;
  if (band[i] < 0) {
    const a = x * 2 * Math.PI / bandWidth;
    const v = (y / H - .45 - .36 * Math.sin(a)) / .13;
    band[i] = Math.abs(v) < 2.6 ? Math.exp(-v*v) * fbm2(8*Math.cos(a), y/18 + 8*Math.sin(a), 9093) * .12 : 0;
  }
  return band[i];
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
/* The whole sky as RGBA bytes: pixel-art bands, dithered, then glow, stars, aurora, sun, moons. */
/* moonList: the project's moons (above). */
function renderSky(LS, sun, moonList, hour, aurora = 0, clear = 1, grade = [1, [0, 0, 0]]) {
  const [gk, ga] = grade;
  const out = new Uint8ClampedArray(W * H * 4), sky = new Float32Array(3);
  const [sel, saz] = sun, [sx, sy] = skyXY(sel, saz);
  const offset = ((hour / 24 - 100 / 360) % 1 + 1) % 1 * bandWidth;
  const st = LS.night > 0.05 ? stars(hour, LS.latitude) : null, kStar = LS.night * clear;
  const sunCol = v3(C([255, 250, 228]), C([255, 190, 120]), LS.gold), sunR = 7 + 3 * LS.gold;
  const moons = [];
  for (const o of moonList || []) {
    if (o.el < -2 || (LS.night < 0.15 && o.el < 10)) continue;
    const [mx, my] = skyXY(o.el, o.az);
    moons.push({ id: o.id, face: o.face, mx, my, r: o.r, p: o.p, ill: o.illum, c2: Math.cos(2 * Math.PI * o.p), twin: !!o.twin,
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
  const span = Math.max(...[0, 1, 2].map((j) => Math.abs(LS.top[j] - LS.mid[j]) + Math.abs(LS.mid[j] - LS.bot[j]))), NB = Math.round(clamp(span * 255 / 7, 14, 40));
  // the Earth's shadow (as high as the sun is low, a few degrees of it) and the Belt of Venus, opposite the sun, from just
  // before sunset into civil twilight (and the same at dawn)
  const tw = LS.grey > 0.5 ? 0 : smooth(-9, -5, sel) * (1 - smooth(-0.5, 1.5, sel)), anti = sx < W / 2 ? 1 : -1, eH = Math.round(clamp((-sel + 0.8) * 4.5, 1, 36));
  // (the stars shine down to the horizon - a forest with stars between its trunks is a wood that does not
  // reach far enough, not a sky that should fade; the stars kept no fade by the air mass, the aurora none either)
  const F_SKY = PX.CAM.F;
  // the aurora: a curtain hanging along a wandering line about 400 km off (its foot ~100 km up), seen through the camera:
  // where the line runs toward the eye the ray runs along the sheet and it is bright (its folds); its foot follows its
  // distance (the far parts lower), not a row of bars cut at one height
  const AU = aurora > 0 ? Array.from({ length: W }, (_, x) => {
    const Zof = (xx) => 400000 * (1 + 0.6 * (fbm1(xx / 140 + hour * 0.05, 7071, 3) - 0.5)), Z = Zof(x), s = (Zof(x + 1) - Zof(x - 1)) / 2 * F_SKY / Z;
    const fold = clamp(fbm1(x / 60 + hour * 0.3, 7072, 3) * 2.2 - 0.6, 0, 1), rays = 0.75 + 0.25 * fbm1(x / 3 + hour * 2, 7073, 2);
    return { Z, hb: 100000 + 9000 * (fbm1(x / 5 + hour * 0.9, 7074, 2) - 0.5), k: (0.5 + 0.5 * Math.min(3, Math.sqrt(1 + s * s))) * (0.3 + 0.7 * fold) * rays }; }) : null;
  for (let y = 0; y < H; y++) {
    const t = clamp(y / (H * 0.70), 0, 1);
    for (let x = 0; x < W; x++) {
      // each step's edge in brush strokes: horizontal dabs of their own lengths (3-9 px), each row's set off from the next,
      // the edge itself wandering a little across the sky - a gradient painted, textured,
      // painterly (an even checker there makes perfect bands)
      const sl = 3 + (hash01(y, 7701) * 7 | 0), so = hash01(y, 7702) * 9 | 0;
      const bay = 0.5 + (hash2(Math.floor((x + so) / sl), y, 7703) - 0.5) * 0.6 + (fbm1(x / 37 + y * 0.13, 7710, 2) - 0.5) * 0.45;
      const tq = clamp(Math.floor(t * NB + bay) / NB, 0, 1);
      const c = tq < 0.5 ? v3(LS.top, LS.mid, clamp(tq * 2, 0, 1)) : v3(LS.mid, LS.bot, clamp(tq * 2 - 1, 0, 1));
      sky[0] = c[0]; sky[1] = c[1]; sky[2] = c[2];
      if (LS.gold > 0.01) {                             // horizon glow toward the sun at golden hour
        const gx = (x - sx) / (W * 0.45), gy = (y - HORIZON) / (H * 0.32);
        const gl = Math.floor(Math.exp(-(gx * gx + gy * gy) * 2.2) * LS.gold * 6 + bay) / 6;
        for (let j = 0; j < 3; j++) sky[j] += gl * (LS.horizon[j] - sky[j]) * 0.85;
      }
      if (tw > 0 && y < HORIZON) {                       // twilight opposite the sun: the Earth's shadow rising, the Belt of Venus above it
        const ws = clamp(((x - W / 2) * anti) / (W * 0.4) + 0.35, 0, 1), d = HORIZON - y;
        if (ws > 0) { const top = eH + Math.floor((bay - 0.5) * 2);
          if (d <= top) for (let j = 0; j < 3; j++) sky[j] = lerp(sky[j], sky[j] * [0.62, 0.66, 0.84][j], 0.75 * ws * tw);   // the shadow: bluer and darker
          else if (d <= top + 9) { const l = (sky[0] + sky[1] + sky[2]) / 3; for (let j = 0; j < 3; j++) sky[j] = lerp(sky[j], l * [1.25, 0.92, 0.98][j] + 0.04, 0.4 * ws * tw); } }   // the belt: rosy
      }
      const b0 = sky[0], b1 = sky[1], b2 = sky[2];       // (the sky with no stars in it: what shows round a moon's dark side - no star shines through a moon)
      if (st) {
        const i = y * W + x;
        const u = (x + Math.floor(offset)) % bandWidth;
        const bd = lerp(galaxy(u,y), galaxy((u+1)%bandWidth,y), offset % 1) * kStar;
        sky[0] += bd * 0.8; sky[1] += bd * 0.8; sky[2] += bd;
        if (st.s[i] && y < HORIZON) {
          const bb = (st.s[i] === 2 ? 1.2 : st.b[i]) * kStar;
          sky[0] = Math.min(1, sky[0] + bb * 0.85); sky[1] = Math.min(1, sky[1] + bb * 0.88); sky[2] = Math.min(1, sky[2] + bb);
        } else if (y < HORIZON && (st.s[i - 1] === 2 || st.s[i + 1] === 2 || st.s[i - W] === 2 || st.s[i + W] === 2)) {
          const bb = 0.38 * kStar;                       // its rays
          sky[0] = Math.min(1, sky[0] + bb * 0.85); sky[1] = Math.min(1, sky[1] + bb * 0.9); sky[2] = Math.min(1, sky[2] + bb);
        }
      }
      if (aurora > 0 && y < HORIZON && AU[x].k > 0) {
        // the curtain at this column (AU, made once a sky, below): the height its ray meets it at; the light's own
        // profile in height - a soft foot a few kilometres deep (the green line's, about 100 km up), thinning slowly above
        // - times how much curtain the ray runs along (its folds) and its rays
        const a = AU[x], h = (HORIZON - y - 0.5) * a.Z / F_SKY + a.Z * a.Z / (2 * EARTH_R), dh = h - a.hb;
        let cur = (dh < 0 ? Math.exp(dh / 3500) : Math.exp(-dh / 45000)) * a.k;
        cur = Math.floor(cur * 5 + bay) / 5 * aurora;
        if (cur > 0) {
          const col = v3(C([70, 255, 170]), C([150, 90, 255]), clamp(dh / 110000, 0, 1));
          for (let j = 0; j < 3; j++) sky[j] += col[j] * cur * 0.7;
        }
      }
      if (sel > -2 && clear > 0.15) {
        const d = Math.hypot(x - sx, y - sy);
        const halo = Math.floor(clamp(1 - d / (sunR * 4), 0, 1) * 4 + bay) / 4;
        for (let j = 0; j < 3; j++) sky[j] += halo * 0.25 * sunCol[j] * clear;
        if (d < sunR) for (let j = 0; j < 3; j++) sky[j] = lerp(sky[j], sunCol[j], clear);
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

/* One cloud's grey shading mask (lit = 1, shade = 0) and coverage, trimmed to its bounds. */
function cloudMask(kind, seed, size) {
  // headroom, so tall puffs are never cut flat - grown with the cloud: a high-summer cumulus is drawn up to ~3.8 times the
  // size these were made for, and ran off its canvas (flat tops, a straight right edge)
  const tw = kind === "tower" || kind === "congestus", k = Math.max(1, size), [Wc, Hc] = (tw ? [180, 130] : [200, 84]).map((v) => Math.ceil(v * k));
  const base = Hc * (tw ? 0.93 : 0.7);
  const L = new Layer(Wc, Hc), N = Wc * Hc;
  L.cloudGeo = { dx: new Float32Array(N), dy: new Float32Array(N), alt: new Float32Array(N), on: new Uint8Array(N) };   // (each puff's shape, where it shows: engine drawClouds lights it by the light's true side)
  genCloud(L, Wc / 2, base, seed, [255, 255, 255], [0, 0, 0], size, kind);
  const LL = new Layer(Wc, Hc); genCloud(LL, Wc / 2, base, seed, [255, 255, 255], [0, 0, 0], size, kind, -1);   // the same cloud lit from the left
  let x0 = Wc, x1 = -1, y0 = Hc, y1 = -1;
  for (let y = 0; y < Hc; y++) for (let x = 0; x < Wc; x++)
    if (L.a[y * Wc + x] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return { g: new Float32Array(1), a: new Float32Array(1), ox: 0, oy: 0, w: 1, h: 1 };
  const w = x1 - x0 + 1, h = y1 - y0 + 1, g = new Float32Array(w * h), gL = new Float32Array(w * h), a = new Float32Array(w * h), G = L.cloudGeo;
  let geo = null; for (let i = 0; i < N && !geo; i++) if (G.on[i]) geo = { dx: new Float32Array(w * h), dy: new Float32Array(w * h), alt: new Float32Array(w * h), on: new Uint8Array(w * h) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y + y0) * Wc + x + x0, j = y * w + x;
    g[j] = L.rgb[i * 3]; gL[j] = LL.a[i] ? LL.rgb[i * 3] : L.rgb[i * 3]; a[j] = L.a[i];
    if (geo && G.on[i]) { geo.dx[j] = G.dx[i]; geo.dy[j] = G.dy[i]; geo.alt[j] = G.alt[i]; geo.on[j] = 1; }
  }
  // (geo: the puffs' shapes, lit at draw time by the light's side - PX.cloudTone. Lit from the right and from the left and
  // the two blended by where the sun stood, the two sets of terminators crossed in wedges of half-tone: a low-poly cloud
  // beside the round ones)
  return { g, gL, a, geo, ox: x0 - Wc / 2, oy: y0 - base + (tw ? 35 : 0), w, h };   // towers stand where they always did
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
const CLOUD_ALT = { cumulus: [1100, 1800], congestus: [1000, 1400], tower: [700, 1000], stratus: [300, 650] };   // the base, metres
const CLOUD_SPAN = { cumulus: [700, 1900], congestus: [1800, 3500], tower: [7000, 12000], stratus: [900, 2600] };   // across, metres
const CLOUD_REFW = { cumulus: 49, congestus: 55, tower: 64, stratus: 62 };   // a mask's width in px at size 1 (cloudMask, measured)
const SHEET_ALT = { overcast: 1100, snow: 900, rain: 700, storm: 600, mackerel: 4200, cirrus: 8000 };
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

/* A periodic value noise: lattice P cells round (wraps), so a sheet's field tiles with no seam. */
function vnoiseP(x, y, P, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, tx = xf * xf * (3 - 2 * xf), ty = yf * yf * (3 - 2 * yf);
  const w = (i) => ((i % P) + P) % P, x0 = w(xi), x1 = w(xi + 1), y0 = w(yi), y1 = w(yi + 1);
  return (hash2(x0, y0, seed) * (1 - tx) + hash2(x1, y0, seed) * tx) * (1 - ty) + (hash2(x0, y1, seed) * (1 - tx) + hash2(x1, y1, seed) * tx) * ty;
}
/* fbm over the N x N field, bx x by lattice cells across it at the first octave (integers: the field wraps). */
function fbmP(u, v, N, bx, by, seed, oct) {
  let s = 0, a = 1, n = 0;
  for (let k = 0; k < oct; k++) { const fx = bx << k, fy = by << k; s += a * vnoiseP(u * fx / N, v * fy / N, Math.max(fx, fy), seed + k * 31) ; n += a; a *= 0.5; }
  return s / n;
}
/* A sheet's field: N x N cells of SHEET_CELL metres, wrapping (0..1, its density). The deck: rolls and lumps of stratus,
 * warped; cirrus: long streaks (along the field's u; the wind aloft turns them, renderSheet's theta), hooked by a warp;
 * altocumulus (mackerel): small cells in patches and bands. */
const SHEET_N = 512, SHEET_CELL = { deck: 80, cirrus: 150, mackerel: 40 };
function sheetField(kind) {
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
      // cells: the nearest of a jittered point a cell (64 cells across), its bump; in patches (fbm) and lying in bands
      const G = 40, cu = u * G / N, cv = v * G / N, iu = Math.floor(cu), iv = Math.floor(cv); let best = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const pu = ((iu + i) % G + G) % G, pv = ((iv + j) % G + G) % G;
        const px = iu + i + 0.2 + 0.6 * hash2(pu, pv, s), py = iv + j + 0.2 + 0.6 * hash2(pu, pv, s + 1), dd = Math.hypot(cu - px, (cv - py) * 1.3); if (dd < best) best = dd; }
      const patch = fbmP(u, v, N, 4, 8, s + 2, 4), band = 0.5 + 0.5 * Math.sin((v / N) * 2 * Math.PI * 9 + 6 * (fbmP(u, v, N, 3, 3, s + 3, 2) - 0.5));
      d = clamp(1 - best / 0.75, 0, 1) * clamp((patch - 0.38) * 3 + 0.25 * band, 0, 1);
    }
    f[v * N + u] = d;
  }
  return f;
}
const FIELDS = {};
/* A field and its mip levels (each half the last, averaged): a far row's pixel spans many cells, and sampled from the
 * full field it aliased into specks and streaks toward the horizon. */
function sheetMips(key) {
  if (FIELDS[key]) return FIELDS[key];
  const L = [{ n: SHEET_N, f: sheetField(key) }];
  while (L[L.length - 1].n > 8) { const { n, f } = L[L.length - 1], m = n >> 1, g = new Float32Array(m * m);
    for (let v = 0; v < m; v++) for (let u = 0; u < m; u++) g[v * m + u] = (f[2 * v * n + 2 * u] + f[2 * v * n + 2 * u + 1] + f[(2 * v + 1) * n + 2 * u] + f[(2 * v + 1) * n + 2 * u + 1]) / 4;
    L.push({ n: m, f: g }); }
  return (FIELDS[key] = L);
}
/* One sheet as the screen sees it now: RGBA, W + 2 MG wide (MG columns beyond each edge, for the page to slide each row
 * by its own pace until the next is made: engine drawClouds), down to the horizon's row. Each row meets the sheet at its distance
 * (skyDist); each pixel's place in the world: X along (the camera's walk walk metres and the wind's drift wind metres
 * taken in) and that distance; the field turned by theta (the wind aloft) and offset by the day's own place (ou, ov),
 * read at the mip level of the pixel's footprint across, and a few times down the row's depth (far rows span
 * kilometres of it). cov: how much of the sky it covers (0..1). P: the colours, already graded - { sh, hi, lit, shade, hz }
 * and the air's beta; night 0..1; side: where the sun is (-1 left .. 1 right), for the cells' lit edge. */
function renderSheet(kind, A, cov, walk, wind, theta, ou, ov, P, MG = 0) {
  const key = kind === "cirrus" || kind === "mackerel" ? kind : "deck", M = sheetMips(key);
  const N = SHEET_N, cell = SHEET_CELL[key], HR = Math.ceil(PX.CAM.HOR), F = PX.CAM.F, WR = W + 2 * MG, out = new Uint8ClampedArray(WR * HR * 4);
  const ct = Math.cos(theta), st = Math.sin(theta), LS = { beta: P.beta }, thr = 1 - cov;
  const at1 = (lv, u, v) => { const { n, f } = M[lv], k = n / N; u = u * k - 0.5; v = v * k - 0.5; u -= Math.floor(u / n) * n; v -= Math.floor(v / n) * n;
    const iu = u | 0, iv = v | 0, fu = u - iu, fv = v - iv, u1 = (iu + 1) % n, v1 = (iv + 1) % n;
    return (f[iv * n + iu] * (1 - fu) + f[iv * n + u1] * fu) * (1 - fv) + (f[v1 * n + iu] * (1 - fu) + f[v1 * n + u1] * fu) * fv; };
  const at = (X, Z, lod) => { const u = (X * ct + Z * st) / cell + ou, v = (-X * st + Z * ct) / cell + ov;
    const l0 = Math.min(M.length - 1, Math.floor(lod)), l1 = Math.min(M.length - 1, l0 + 1), t = lod - Math.floor(lod);
    return t > 0 && l1 !== l0 ? at1(l0, u, v) * (1 - t) + at1(l1, u, v) * t : at1(l0, u, v); };
  const ZMAX = 160000, Ztop = skyDist(A, 0.5);
  for (let y = 0; y < HR; y++) {
    const Z = skyDist(A, y + 0.5); if (!(Z < ZMAX)) break;
    const Zn = skyDist(A, y), Zf = Math.min(ZMAX * 2, skyDist(A, y + 1)), dZ = Math.max(1, Zf - Zn);   // (the row's depth on the sheet: its top edge near, its foot far)
    const hz = skyHaze(LS, A, Z), fade = clamp((ZMAX - Z) / (ZMAX * 0.5), 0, 1), mpp = Z / F;   // (metres a pixel across)
    const ns = Math.max(1, Math.min(6, Math.round(dZ / Math.max(mpp, cell)))), lod = Math.max(0, Math.log2(Math.sqrt(mpp * dZ / ns) / cell));   // (the footprint: across a pixel, and down its share of the row)
    const down = clamp(Math.log(Z / Ztop) / Math.log(40), 0, 1);   // 0 overhead .. 1 far off (the base seen edge-on)
    for (let x = 0; x < WR; x++) {
      const X = (x - MG + 0.5 - W / 2) * mpp + walk + wind;
      let d = 0; for (let k = 0; k < ns; k++) d += at(X, Zn + dZ * (k + 0.5) / ns, lod); d /= ns;
      if (d <= thr) continue;
      const bay = (B4S[(y & 3) * 4 + (x & 3)] + 0.5) / 16, th = clamp((d - thr) / 0.3, 0, 1);
      // clean painted steps, dithered only in a narrow band at each step's edge
      const step = (t) => Math.min(3, Math.max(0, Math.floor(t * 3 + 0.5 + (bay - 0.5) * 0.2))) / 3;
      let c, a;
      if (key === "deck") {
        // its base: darker where thicker (less light comes through), lighter far off (its base seen edge-on, its sides lit),
        // its thin edges lighter (the light through them); four painted values
        const q = step(clamp(0.18 + 0.6 * down + 1.7 * (0.5 - d) + 0.5 * (1 - th) * (1 - th), 0, 1));
        c = [0, 1, 2].map((j) => P.sh[j] * 0.9 + P.hi[j] * q);
        a = th > 0.1 ? 1 : th > 0.035 ? 0.6 : 0;
      } else if (key === "cirrus") {
        // thin ice: the sun's light through it, as much as there is of it
        c = P.lit; a = Math.floor(Math.min(0.8, th * 1.2) * 4 + (bay - 0.5) * 0.6 + 0.5) / 4 * (1 - 0.45 * P.night);
      } else {
        // a cell lit on the sun's side: the field a little toward the sun against here
        const ds = at(X + P.side * Math.max(mpp, cell) * 1.5, Z, lod) - d, q = step(clamp(0.55 + 5 * ds + 0.3 * th, 0, 1));
        c = [0, 1, 2].map((j) => P.shade[j] + (P.lit[j] - P.shade[j]) * q); a = th > 0.12 ? 1 : 0.6;
      }
      a *= fade; if (a <= 0) continue;
      const o = (y * WR + x) * 4;
      out[o] = (c[0] + (P.hz[0] - c[0]) * hz) * 255; out[o + 1] = (c[1] + (P.hz[1] - c[1]) * hz) * 255; out[o + 2] = (c[2] + (P.hz[2] - c[2]) * hz) * 255; out[o + 3] = a * 255;
    }
  }
  return out;
}
const B4S = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/* The puffs each weather has (kinds, how many: by the day's seed) and its sheets: [kind, chance, cover lo, hi]. A deck is
 * the weather's own ceiling (its altitude SHEET_ALT[weather]); under it only scud (stratus) and, far off where the deck
 * has thinned to the horizon, the storm's towers. */
const WEATHER_CLOUDS = { clear: [["cumulus"], [3, 10]],
  overcast: [["stratus"], [2, 5]],
  rain: [["stratus", "stratus", "tower"], [3, 6]],
  storm: [["tower", "stratus"], [3, 5]],
  fog: [["stratus"], [0, 0]],                         // in fog the sky above is hidden: no clouds to see
  snow: [["stratus"], [2, 4]] };
const WEATHER_SHEETS = { clear: [["cirrus", 0.35, 0.3, 0.55], ["mackerel", 0.18, 0.35, 0.6]],
  overcast: [["deck", 1, 0.74, 0.86]], rain: [["deck", 1, 0.95, 0.98]], storm: [["deck", 1, 0.93, 0.97]], snow: [["deck", 1, 0.9, 0.96]], fog: [] };

Object.assign(PX, { smooth, lightState, skyXY, skyAngles, projectStars, skyLight, renderSky, cloudMask, renderSheet, sheetMips, SHEET_N, SHEET_CELL, skyRow, skyDist, skyHaze, skyWalk,
  CLOUD_ALT, CLOUD_SPAN, CLOUD_REFW, SHEET_ALT, WEATHER_CLOUDS, WEATHER_SHEETS, v3, sc3, add3, clip3 });
PX.antisolar = (el,az)=>{
  const [cx,cy]=PX.skyXY(-el,(az+180)%360);
  return {cx,cy,deg:PX.HORIZON-PX.skyXY(1,180)[1]};
};
})(typeof self !== "undefined" ? self : this);
