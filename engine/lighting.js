/* The one lighting function. Every image in the world - each piece of land in the background builders, each
 * sprite on the page - is lit by this, the same way:
 *   - the scene's light colour and haze by depth, the contrast grade, and the warm-light / cool-shadow split
 *     (Kazuo Oga's rule for Ghibli backgrounds)
 *   - the sun, or the moon by night, falling on the normal map (normals.js) from where it stands in the sky:
 *     the side toward it lifts, the far side drops, in a few steps so it stays pixel art
 *   - material: each pixel's gloss (0 matte .. 254 mirror-like; ice, glass, obsidian, wet stone, water) gives a
 *     specular highlight, a tight bright patch where the surface faces halfway between the light and the eye
 *     (Blinn-Phong), in three steps; matte ground and bark get none
 *   - glowing pixels are graded but not lit
 * The normal map is packed RGBA: xyz as (n * 0.5 + 0.5) * 255, alpha 255 = glowing, else the gloss.
 * (On the graphics chip: 17 ms an image against 2.8 here, all of it copying the result back into
 * the 2D canvas; on this Pi the processor's other cores are the fast path.)
 *   PX.lightParams(LS, h, lit) -> plain object (sent to the builders)
 *   PX.lightPixels(w, h, rgba, nrm, P, flip, ..., shade) -> Uint8ClampedArray
 * shade (optional, Uint8 a pixel, 0 .. 255): how much of the direct light is kept off each pixel (shadow.js, the one
 * shadow): there the light is the sky's alone - the sun's term, its lift on the facing toward it, the rule's lit side and
 * its shine all go with it - so a shadow is light that does not arrive, inside the lighting, never a darkening laid over it. */
(function (G) {
"use strict";
const PX = G.PX;
PX.airLum = 1;   // a multiplier on the air's own light, for studies : 1 the true one
PX.lightParams = function (LS, h, lit = true, relight = false) {
  const k = LS.gradeK, add = LS.gradeAdd.map((v) => v * 255), s = lit && LS.sunL, E = LS.src, tint = LS.tint || [1, 1, 1];
  let sun = null;
  if (s) {                                              // the half-vector for the highlight, between the light and the eye (0, 0, 1)
    const hx = s.x, hy = s.y, hz = s.z + 1, hn = Math.hypot(hx, hy, hz) || 1;
    sun = { x: s.x, y: s.y, z: s.z, kk: 0.8 * s.k, k: s.k, hx: hx / hn, hy: hy / hn, hz: hz / hn, col: E.D.map((v, i) => Math.min(0.92, PX.lin2srgb(v * tint[i]) * 0.95)) };
    // Compare incidence with the fixed upper-right light of the drawing.
    const n = Math.hypot(1, 0.7);
    sun.g = [s.x, s.y, s.z];
    sun.r = [Math.SQRT1_2 / n, -Math.SQRT1_2 / n, 0.7 / n];
  }
  const lampOn = PX.off && PX.off.has("src-lamps") ? 0 : Math.min(1, Math.max(0, LS.night * 1.6 - 0.15, dimOf(LS)) + (LS.grey > 0.6 ? 0.2 : 0));   // lamps lit by how dim it is out: from the sun's going, all of them by the time the first stars show (earlier under a dark sky)
  // the one light (sky.js): D the direct light (sun or moon) on a surface facing out, Hu / Hd the sky's from above and the
  // bounce from below, linear and exposed; mt what the air leaves of it and zl the air's own light (Koschmieder, in linear
  // light: seen = surface x (1 - h) + airlight x h), then the grade (k, add). m, z: the same light for a flat colour drawn
  // as v * m + z (a surface facing out, in the sun)
  // the air's own light: the horizon sky is about as bright as a white surface lit by the sky alone (a clear day's horizon
  // ~7 000 cd/m2 against 80 000 lx of sun and 20 000 of sky), so of the light on a white surface facing out it is the sky's
  // share - about 0.4 at a clear noon, 1 under overcast (no sun: the sky is all the light). Taken as the horizon's drawn colour
  // whole (as bright as a white surface in full sun) it would wash the far ranges to one pale value at every hour. PX.airLum: a multiplier, for studies.
  const lumS = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], sunOn = LS.sunL && E ? lumS(E.D) * LS.sunL.k * Math.max(0, LS.sunL.z) : 0, skyOn = E ? lumS(E.Hu) : 1;
  const AL = Math.max(0.25, Math.min(1, skyOn / Math.max(1e-4, skyOn + sunOn))) * PX.airLum;
  return { m: LS.mult.map((v) => v * (1 - h) * k), z: LS.haze.map((v, i) => v * h * 255 * k * AL + add[i]), add, k, sun, paint: LS.paint || PX.painterParams(LS, false), h, keys: LS.keys || null, relight, lampOn, wet: LS.wet || 0, tilt: LS.rainTilt || 0, dry: LS.dry || 0,
    D: E.D.map((v, i) => v * tint[i]), Hu: E.Hu.map((v, i) => v * tint[i]), Hd: E.Hd.map((v, i) => v * tint[i]), Hx: E.Hx.map((v, i) => v * tint[i]), Hz: E.Hz.map((v, i) => v * tint[i]), Hb: E.Hb.map((v, i) => v * tint[i]), mt: 1 - h, zl: LS.haze.map((v) => PX.srgb2lin(v) * h * AL) };
};
/* The sky shut out of a picture, as the chip keeps it (chiplight aux b): what its drawing marked and its contact, the most. */
PX.skyOcc = (occ, ao) => { if (!occ && !ao) return null; const n = (occ || ao).length, o = new Uint8Array(n); for (let i = 0; i < n; i++) o[i] = Math.max(occ ? occ[i] : 0, ao ? ao[i] : 0); return o; };
/* How far one lamp is lit, when all of them together are lit so far (on, 0..1): each has its own moment in the dusk (s, 0..1), and once its hand comes to it, it is soon alight. */
PX.lampAt = (on, s) => Math.min(1, Math.max(0, (on - 0.75 * s) / 0.25));
/* Whether the lamp at (x, y) of a picture is still up when so many have gone to bed (asleep, 0..1): each window (a cell pane px wide) has its own bedtime.
 * What people live in says how far it keeps such hours (a picture's sleeps, 0..1: a street lamp none, a city little, a farm wholly). */
PX.upLate = (x, y, asleep, pane = 4) => { if (!(asleep > 0)) return 1; const a = Math.floor(x / pane), b = Math.floor(y / pane); return ((a * 73 + b * 151 + a * b * 31) % 97 + 0.5) / 97 >= asleep ? 1 : 0; };
/* The light as drawn: the direct light 1 on the colours as they are, no sky, no air, no grade, no painter - what the
 * checks hold the drawing rules to (o: anything else in the params, sun among them). */
const dimOf = (LS) => { if (!LS.src || !(LS.src.key > 0)) return 0; const t = Math.min(1, Math.max(0, (2.9 - Math.log10(LS.src.key * 1e5)) / 2)); return t * t * (3 - 2 * t); };   // (0 in some 800 lux, 1 under 8)
PX.unitLight = (o = {}) => Object.assign({ m: [1, 1, 1], z: [0, 0, 0], add: [0, 0, 0], k: 1, sun: null, keys: null, relight: false, lampOn: 0, wet: 0,
  D: [1, 1, 1], Hu: [0, 0, 0], Hd: [0, 0, 0], Hx: [0, 0, 0], Hz: [0, 0, 0], Hb: [0, 0, 0], mt: 1, zl: [0, 0, 0], h: 0, paint: PX.painterParams(null, false) }, o);
/* The colour script (each scene in two or three colour families): every hue pulled part of
 * the way toward the nearest of the scene's keys (the light, the land, the shadow), the darks toward the shadow
 * key. Only hue moves, so the pixel clusters stay as drawn. */
function harmonize(r, g, b, keys) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx / 255, sat = mx ? (mx - mn) / mx : 0;
  if (sat < 0.06) return [r, g, b];
  let h = mx === mn ? 0 : mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
  h = (h * 60 + 360) % 360;
  let best = keys.hues[0], bd = 999;
  for (const kh of keys.hues) { const dd = Math.abs(((kh - h + 540) % 360) - 180); if (dd < bd) { bd = dd; best = kh; } }
  const pull = (t, to, amt) => { const dd = ((to - t + 540) % 360) - 180; return (t + Math.sign(dd) * Math.min(Math.abs(dd), amt) + 360) % 360; };
  h = pull(h, best, Math.min(bd, 32) * keys.k);
  if (v < 0.42) h = pull(h, keys.shadow, (0.42 - v) / 0.42 * 40 * keys.k);
  const c = v * sat, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), o = v - c, s6 = Math.floor(h / 60) % 6;
  const [rr, gg, bb] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][s6];
  return [(rr + o) * 255, (gg + o) * 255, (bb + o) * 255];
}
/* A leaf cluster's tone by its own rule (gen.js leafBundle), with the light (lx, ly) a unit vector in the picture, or
 * (0, 0) for no direction (overcast, neutral): 0.58 deep, 0.72 dark, 1 mid, 1.2 lit. dx, dy: the pixel's place in it. */
PX.leafTone = leafTone;   // (the leaves' flicker asks it too: life.js flicker)
function leafTone(dx, dy, lx, ly, rule) {
  const rr = Math.hypot(dx, dy), sdx = dx - 0.45 * lx, sdy = dy - 0.45 * ly;
  let t = Math.hypot(sdx, sdy) > 0.98 ? 0.72 : 1;
  if (Math.hypot(dx - 0.48 * lx, dy - 0.5 * ly) < 0.42) t = 1.2;
  const edge = rule === 2 || rule === 10 || rule === 11;
  if (edge && t === 0.72 && dy > 0.2 && dx * lx + dy * ly < 0.1) t = 0.58;   // the underside, deepest, only near the edge
  if (t === 1 && (rule === 3 || rule === 10)) t = 1.2; else if (t === 1 && (rule === 4 || rule === 11)) t = 0.72;   // the leaf accents, only on the middle tone
  return t;
}
/* A limb's tone by its own rule (gen.js limb): f = the pixel's facing across the limb (|f| = how far across); the
 * band toward the light lit, the far one dark, a mid shade on wide limbs; 1.22 lit, 0.66 dark, 0.84 mid2, 1 base. */
function limbTone(fx, fy, lx, ly, rule) {
  const fl = Math.hypot(fx, fy); if (fl < 1e-3 || (lx === 0 && ly === 0)) return 1;
  const fd = fx * lx + fy * ly, across = fl * (fd >= 0 ? 1 : -1), nl = Math.abs(fd) / fl;
  const tLit = 0.95 - 0.7 * nl, tDark = -0.95 + 0.57 * nl;
  return across > tLit ? 1.22 : across < tDark ? 0.66 : across < -0.1 && rule === 7 ? 0.84 : 1;
}
/* The shading rules - few and general (a cylinder is a cylinder): 1-4, 10, 11 a dome of leaves (leafTone),
 * 6-7 a cylinder - trunks, branches, anything long and round (limbTone), 12-14 a textured dome - rocks, bushes (blobTone),
 * 16 a facet - anything with faces: roofs, walls, ridges, stems, spires (facetTone), 9 lit by its facing alone. */
/* A blob's tone (gen.js blob): its place (dx, dy) and texture term q with the light, by the same thresholds. */
const BLOB_TONES = [[1.18, 1.0, 0.74], [1.0, 0.94, 0.86], [1.3, 1.0, 0.75]];
function blobTone(dx, dy, q, lx, ly, set) {
  const s = dx * lx * Math.SQRT2 * 0.7 + dy * ly * Math.SQRT2 * 0.9 + q, T = BLOB_TONES[set];
  return s > 0.42 ? T[0] : s > -0.3 ? T[1] : T[2];
}
/* A facet's tone factor (rule 16) for facing nx, its packed tones t and thresholds h2, and the light's side rlx. */
PX.facetTone = function (nx, t, h2, rlx) {
  const lk = (t >> 16) / 100, mk = ((t >> 8) & 255) / 100, dk = (t & 255) / 100;
  const tl = (h2 >> 8) / 100 - 1.28, td = (h2 & 255) / 100 - 1.28;
  const v = nx * Math.sign(rlx), target = v > tl ? lk : v < td ? dk : mk;
  const weight = Math.min(1,Math.abs(rlx)*Math.SQRT2);
  return Math.round(100*(mk+(target-mk)*weight))/100;
};
/* The pixel-art end: the light a pixel takes from the sun or moon by its facing is not a multiplier on its colour
 * but a step along its colour's own ramp (gen.js ramp: lighter steps warmer and paler, darker ones cooler and deeper - the
 * same ramps the drawing rules choose their tones from), in steps of STEP. Between two steps an ordered dither (Joel
 * Yliluoma's arbitrary-palette dither, algorithm 1: the two colours either side and the ratio between, against a Bayer
 * 4x4 threshold) decides which, only near the step's edge (a band EDGE of the step wide: hard steps with broken edges, not
 * dithered gradients), in cells two pixels wide (horizontal clusters, never a checkerboard) anchored at the world's x
 * (ax: the piece's place; Lucas Pope found screen-fixed dither crawls as the camera moves). */
const STEP = 0.07, EDGE = 0.36;
const EASE = 0.35;                                     // how much of the light past the drawing's own still shows (takes)
PX.LIGHT_EASE = EASE; PX.LIGHT_STEP = STEP; PX.LIGHT_EDGE = EDGE;   // (the chip's copy of the light: chiplight.js)
/* An image lit, in two stages: ruleBase, the tones its drawing rules choose for the light's direction (only the
 * direction: the sun's x and y in the picture - it changes a few times a day), and lightBase, the light itself on that
 * (its colour, haze, grade, split, the sun on the facings, gloss, wet, shade - everything that changes from minute to
 * minute). On the graphics chip lightBase is a shader (chiplight.js) and ruleBase is all the processor does. */
PX.lightPixels = function (w, ht, rgba, nrm, P, flip, rule = null, post = null, form = null, formQ = null, formQ2 = null, shade = null, ax = 0, occ = null, mid = null) {
  return PX.lightBase(w, ht, PX.ruleBase(w, ht, rgba, nrm, P, rule, post, form, formQ, formQ2), nrm, P, flip, rule, shade, ax, occ, mid);
};
/* The light's direction in the picture for the rules: the sun's (or moon's) x and y, made a unit vector ([0, 0] none). */
PX.ruleDir = function (P) { const sun = P.sun, lh = sun ? Math.hypot(sun.x, sun.y) : 0; return lh > 0.05 ? [sun.x / lh, sun.y / lh] : [0, 0]; };
/* How steeply it comes over a thing from beyond it: its rise toward us for each step along the picture (never less than a grazing one). */
PX.ruleRise = function (P) { const sun = P.sun, lh = sun ? Math.hypot(sun.x, sun.y) : 0; return lh > 0.05 ? Math.max(0.1, sun.z) / lh : 0; };
/* The tones the shading rules give (and the layer's form and clean-up passes, post, on those tones): rgba as it is
 * where there are no rules (the same array, not a copy). Depends on the light only through ruleDir(P) and ruleRise(P). */
PX.ruleBase = function (w, ht, rgba, nrm, P, rule = null, post = null, form = null, formQ = null, formQ2 = null) {
  if (!rule || !nrm) return rgba;
  const [rlx, rly] = PX.ruleDir(P), rcache = new Map();
  // the pixel's recorded place in its shape: full precision when given (form: Int16 x32000 from the builders, or the
  // layer's own Float32 for props), else from the normal map's bytes
  const fs = form ? (form instanceof Float32Array ? 1 : 1 / 32000) : 0;
  const fx = (o) => form ? form[(o >> 2) * 2] * fs : nrm[o] / 127.5 - 1, fy = (o) => form ? form[(o >> 2) * 2 + 1] * fs : nrm[o + 1] / 127.5 - 1;
  const toneOf = (o, ru) => {
    if (ru === 6 || ru === 7) return limbTone(fx(o) / 0.9, fy(o) / 0.9, rlx, rly, ru);
    if (ru >= 12 && ru <= 14) return blobTone(fx(o) * 1.3, fy(o) * 1.3, formQ ? formQ[o >> 2] : 0, rlx, rly, ru - 12);
    if (ru === 16) return PX.facetTone(fx(o),formQ ? formQ[o >> 2] : 6579300,formQ2 ? formQ2[o >> 2] : 0,rlx);
    return leafTone(fx(o) * 1.2, fy(o) * 1.2, rlx, rly, ru);
  };
  const rampC = (r0, g0, b0, t) => { const key = (r0 << 16 | g0 << 8 | b0) + "|" + t; let c = rcache.get(key); if (!c) rcache.set(key, (c = PX.ramp([r0, g0, b0], t))); return c; };
  const base = new Uint8ClampedArray(rgba);           // a ruled pixel: its tone chosen by its own rule with the real light
  // (and the tone kept, x100, so the sky's light can take the pixel back to its neutral colour: the rule's lit and shaded
  // sides are the sun's, and in shadow, or under a sky alone, they go - lightBase)
  const tone = new Uint8Array(w * ht);
  for (let i = 0; i < w * ht; i++) { const ru = rule[i]; if (!ru || ru === 8 || ru === 9 || !base[i * 4 + 3]) continue; const o = i * 4, t = toneOf(o, ru);
    tone[i] = Math.max(10, Math.min(250, Math.round(t * 100)));
    if (t !== 1) { const c = rampC(base[o], base[o + 1], base[o + 2], t); base[o] = c[0]; base[o + 1] = c[1]; base[o + 2] = c[2]; } }
  // March from a measured surface toward the key light. Several
  // obstructed samples mean a thicker screen (a spray behind a spray).
  // Rule 8 has no painted tone, so its slot carries seven optical steps.
  const rise=PX.ruleRise(P);
  if(rise && rule.includes(8)){
    const steps=[2,4,6,8,11,14,18,23,29,36];
    const dx=steps.map(t=>Math.round(rlx*t)), dy=steps.map(t=>Math.round(rly*t));
    const dz=steps.map(t=>2*t*rise+1.5);   // (the sun beyond the thing: its light comes over the top, grazing the face we see)
    for(let i=0;i<w*ht;i++){
      if(rule[i]!==8 || !rgba[4*i+3]) continue;
      const x=i%w,y=(i/w)|0,z=nrm[4*i+2];
      let count=0;
      for(let k=0;k<steps.length;k++){
        const u=x+dx[k],v=y+dy[k];
        if(u<0 || u>=w || v<0 || v>=ht || z+dz[k]>255) break;
        const j=u+v*w;
        if(rule[j]===8 && rgba[4*j+3] && nrm[4*j+2]>z+dz[k]) count++;
      }
      tone[i]=Math.min(7,count*2);
    }
  }
  base.tone = tone;
  if (!post) return base;
  // then the layer's form and clean-up passes on the real tones
  const L = new PX.Layer(w, ht); L.x0 = post.x0; L.mid = post.mid; L.rule=rule; if (post.cyc) L.cyc = new Uint8Array(post.cyc); if (post.leaf) L.leaf = new Uint8Array(post.leaf);
  for (let i = 0; i < w * ht; i++) { L.rgb[i * 3] = base[i * 4] / 255; L.rgb[i * 3 + 1] = base[i * 4 + 1] / 255; L.rgb[i * 3 + 2] = base[i * 4 + 2] / 255;
    L.a[i] = base[i * 4 + 3] / 255; L.emit[i] = PX.unpackGlow(nrm[i * 4 + 3]); }
  // (the project's passes, in its order: px.js setup posts - Pixel Wanderer's brush strokes, the engine's forms, its depth's
  // tones and clean-up; side: where the light comes from, 1 right, -1 left, 0 no direct)
  const side = Math.max(-1, Math.min(1, rlx * Math.SQRT2));
  for (const [k, f] of PX.POSTS) if (post[k]) f(L, post, side);
  for (let i = 0; i < w * ht; i++) { base[i * 4] = L.rgb[i * 3] * 255; base[i * 4 + 1] = L.rgb[i * 3 + 1] * 255; base[i * 4 + 2] = L.rgb[i * 3 + 2] * 255; }
  return base;
};
/* The light on a base (ruleBase's): rule says which pixels are lit by their facing (rule 8 unlit model, rule 9 calibrated land; sprites:
 * those with no rule) - the ruled ones took their tone from their rule already (base.tone: which, x100).
 * The one light (sky.js): in linear light, the direct source (sun or moon) on the colour its facing or its rule gives it,
 * times what of it arrives (1 - shade), plus the sky on its neutral colour by where its facing looks (the dome's light from
 * above, the bounce from below: Hu, Hd); then shown (sRGB), the haze and grade laid on. A shadow is the direct light not
 * arriving, so in it the rule's lit side and the facing's lift go with the sun. */
const s2l = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const l2s = (v) => (v <= 0.0031308 ? 12.92 * Math.max(0, v) : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255, lum3 = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
PX.lightBase = function (w, ht, rgba, nrm, P, flip, rule = null, shade = null, ax = 0, occ = null, mid = null) {   // occ: the sky shut out, 0..255 a pixel (V_sky = 1 - occ / 255); mid: each pixel's material id (gen.js Layer.mid, materials.js)
  const MT = PX.materialTable ? PX.materialTable() : null;   // (the light's properties by id: what a cast shadow takes off it, the light it lets through, what rain does to it, how far round it the light wraps)
  // a pixel's material: its own, else the one its gloss stands for (a picture drawn before every pixel had one: 1 stone, 2 brick)
  const LEG = MT ? { 1: PX.matId("stone"), 2: PX.matId("brick") } : {};
  const midAt = (j, m) => (mid && mid[j]) || LEG[m] || 0;
  // how far round past the shade the light reaches (materials.js wrap): what scatters it - snow, a fungus's flesh, cloth -
  // is shaded less on the side turned away; a leaf's and a cloud's tones are their bands' own
  const wrapOf = (mi) => (mi && MT && MT[(256 + mi) * 4 + 2] < 2 ? MT[(256 + mi) * 4] : 0);
  // snow lying (P.snow: how much at most), laid into its own colour where it faces the sky, by what it is made of and the
  // sky it sees; the trodden rows keep a share (P.snowRow: y0, y1, share) - chiplight.js snowAt the same
  const SNT = P.snow ? PX.snowTable() : null, SNC = P.snowCol || (SNT ? PX.material("snow").colour : null), SNR = P.snowRow || [0, 0, 1], SNB = P.snowSide ?? 0.3, SNL = P.snowThin || 0;
  const snowAt = (j, yy) => { const q = j * 4, mj = nrm ? nrm[q + 3] : 0; if (mj >= 254) return 0;
    const ny = nrm ? nrm[q + 1] / 127.5 - 1 : 0, v = occ ? 1 - occ[j] / 255 : 1;
    const nx = nrm ? (nrm[q] / 127.5 - 1) * (flip ? -1 : 1) : 0, th = P.thaw && sun ? P.thaw * Math.max(0, nx * sun.x + ny * sun.y + PX.nzOf(nx, ny) * sun.z) : 0;   // (what the sun has taken off a face it stands on)
    const sb = SNL && MT ? Math.min(1, SNB + (MT[(7 * 256 + midAt(j, mj)) * 4] > 0 ? 0 : SNL * MT[(256 + midAt(j, mj)) * 4 + 1])) : SNB;
    return P.snow * SNT[midAt(j, mj)] * v * Math.max(0, Math.min(1, sb - (1 - sb) * ny)) * (yy >= SNR[0] && yy < SNR[1] ? SNR[2] : 1) * (1 - Math.min(1, th)); };
  const snowBy = (x, y) => (x < 0 || y < 0 || x >= w || y >= ht || rgba[(y * w + x) * 4 + 3] === 0 ? 0 : snowAt(y * w + x, y));   // (what a neighbour takes: rime bridges a gap a pixel wide, a tile's joint)
  const d = new Uint8ClampedArray(w * ht * 4), { mt, zl, add, k, sun, keys, relight, D, Hu, Hd, Hx, Hz, Hb } = P, pa = P.paint || PX.painterParams(null, false), rcache = new Map(), tone = rgba.tone || null;
  const rampC = (r0, g0, b0, t) => { const key = (r0 << 16 | g0 << 8 | b0) + "|" + t; let c = rcache.get(key); if (!c) rcache.set(key, (c = PX.ramp([r0, g0, b0], t))); return c; };
  // the tone a pixel's facing gives it (below), for asking a neighbour whether it falls on the same step; null where the
  // neighbour is not lit by its facing (a ruled pixel, a light source)
  // How much of the direct light a facing takes, against the one its drawing was made for; past that it eases off. The one
  // answer to how lit a pixel is: its step along its ramp and its brightness both come of it.
  const takes = (nx, ny, nz, ru, tr) => { const G = sun.g, R = sun.r, b0 = nx * R[0] + ny * R[1] + nz * R[2], b = ru >= 1 && ru <= 8 ? 0.579 : b0 + (0.579 - b0) * Math.min(1, 2 * tr);
    const m = Math.min(1.5, Math.max(0, nx * G[0] + ny * G[1] + nz * G[2]) / Math.max(0.2, b)); return m > 1 ? 1 + (m - 1) * EASE : m; };
  const stepOf = (nx, ny, nz, ru, tr, wr) => { let m = takes(nx, ny, nz, ru, tr) - 1; if (m < 0) m /= 1 + wr; return 1 + Math.max(relight ? -0.3 : -0.2, Math.min(0.2, m * sun.k)); };
  const tcAt = (j) => {
    const q = j * 4, mj = nrm[q + 3]; if (mj === 255 || mj === 254) return null; const wj = wrapOf(midAt(j, mj));
    const rj = rule ? rule[j] : 0; if (rj !== 8 && (relight ? rj !== 9 : rj)) return null;
    const nx = (nrm[q] / 127.5 - 1) * (flip ? -1 : 1), ny = nrm[q + 1] / 127.5 - 1, nz = PX.nzOf(nx, ny);   // (z's byte is the relief: normals.js)
    if (sun.g) { const mij = midAt(j, mj); return stepOf(nx, ny, nz, rj, mij && MT ? MT[(256 + mij) * 4 + 1] : 0, wj); }
    let dd = rj === 8 ? nx * sun.x + ny * sun.y + nz * sun.z - 0.32 : relight ? nx * sun.x + ny * sun.y + nz * sun.z - (nx * 0.585 - ny * 0.585 + nz * 0.579) : nx * sun.x + ny * sun.y + nz * sun.z - sun.z, cap = relight ? 0.3 : 0.2;
    if (dd < 0) dd /= 1 + wj;
    return 1 + Math.max(-cap, Math.min(cap, dd * sun.kk * (relight ? 1.3 : 1)));
  };
  for (let y = 0; y < ht; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = i * 4, a = rgba[o + 3];
    if (!a) continue;
    const t = (y * w + (flip ? w - 1 - x : x)) * 4, mat = nrm ? nrm[o + 3] : 0;
    if (mat === 255) { d[t] = rgba[o] * k + add[0]; d[t + 1] = rgba[o + 1] * k + add[1]; d[t + 2] = rgba[o + 2] * k + add[2]; d[t + 3] = a; continue; }   // all its own light: not lit
    const lamp = mat === 254, lampOn = lamp ? (P.lampOn || 0) * PX.upLate(x, y, P.asleep, P.pane) : 0, glow = lamp ? lampOn : mat >= 128 ? (mat - 127) / 126 : 0;   // part its own light: lit in proportion (an ember's crust, a dim cap); a lamp by the hour
    let r0 = lamp ? 58 : rgba[o], g0 = lamp ? 68 : rgba[o + 1], b0 = lamp ? 86 : rgba[o + 2];   // (an unlit lamp: dark glass, lit by the scene)
    // its material (materials.js): how much a cast shadow darkens it (a leaf in another's shadow still lets the light
    // through its neighbours - its own shadow share), how much of the direct light passes through it from behind, and what
    // rain does to it - darker by how porous, shining by the film on it (PX.wetOf) - where the rain reaches it (the sky it sees)
    const mi = MT ? midAt(i, mat) : 0, shK = mi ? MT[(4 * 256 + mi) * 4 + 1] : 1, tr = mi ? MT[(256 + mi) * 4 + 1] : 0;
    const vs = occ ? 1 - occ[i] / 255 : 1;              // the sky's visibility (contact, an eave, an arch's underside)
    if (SNT && !lamp) { let sn = snowAt(i, y); if (SNL) sn = Math.max(sn, Math.min(snowBy(x, y - 1), snowBy(x, y + 1)), Math.min(snowBy(x - 1, y), snowBy(x + 1, y))); if (sn > 0) { r0 += (SNC[0] - r0) * sn; g0 += (SNC[1] - g0) * sn; b0 += (SNC[2] - b0) * sn; } }   // (before the rain: snow lying is not wet ground)
    // (rain falls along its slant: level ground takes the same whatever the wind, a wall the more it is driven at, a lee or an overhang's underside little or none; and the sun dries first what it stands on)
    const wnx = nrm ? (nrm[o] / 127.5 - 1) * (flip ? -1 : 1) : 0, wny = nrm ? nrm[o + 1] / 127.5 - 1 : 0, wsun = P.dry && sun ? P.dry * Math.max(0, wnx * sun.x + wny * sun.y + PX.nzOf(wnx, wny) * sun.z) * (1 - (shade ? shade[i] / 255 : 0)) : 0;
    const wet = Math.max(0, (P.wet || 0) * vs * Math.max(0, Math.min(1, 0.3 + 0.7 * (wnx * (P.tilt || 0) - wny))) - wsun), wD = mi ? MT[(4 * 256 + mi) * 4 + 2] : 0, wG = mi ? MT[(4 * 256 + mi) * 4 + 3] : 0;
    // darker, and deeper in colour: the film takes away the white light the dry grains scattered off their surface
    if (wet > 0 && wD > 0) { const q = 1 - wD * wet, m = (r0 + g0 + b0) / 3, sa = 1 + 0.8 * wD * wet; r0 = (m + (r0 - m) * sa) * q; g0 = (m + (g0 - m) * sa) * q; b0 = (m + (b0 - m) * sa) * q * 1.03;
      r0 = Math.max(0, Math.min(255, r0)); g0 = Math.max(0, Math.min(255, g0)); b0 = Math.max(0, Math.min(255, b0)); }
    const ru = rule ? rule[i] : 0;
    let sh = shade ? shade[i] / 255 : 0;                  // how much of the direct light is kept off (shadow.js): V = 1 - sh
    const medium = mi && PX.material ? PX.material(mi) : null, volume = !!(medium && medium.extinction > 0);   // (a porous body the light goes into: a crown's leaves)
    const depth = ru===8 && tone ? tone[i] : 0;
    const V = (1 - sh * shK) * (volume ? Math.exp(-medium.extinction * depth) : 1-.12*depth);
    // the painter's masses: texture eased with distance (both terms) and inside a shadow (the sky's), each pixel pulled toward
    // its neighbours' mean
    const fd = pa.flatD * P.h, fs = Math.min(1, pa.flatS * sh + fd);
    let r1 = r0, g1 = g0, b1 = b0, r2 = r0, g2 = g0, b2 = b0;
    if (fs > 0) {
      let ar = 0, ag = 0, ab = 0, n = 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < ht - 1 ? i + w : -1]) if (j >= 0 && rgba[j * 4 + 3]) {
        let cr = rgba[j * 4], cg = rgba[j * 4 + 1], cb = rgba[j * 4 + 2];
        if (SNT) { const sn = snowAt(j, (j / w) | 0); if (sn > 0) { cr += (SNC[0] - cr) * sn; cg += (SNC[1] - cg) * sn; cb += (SNC[2] - cb) * sn; } }   // (its neighbours snowed as it is)
        ar += cr; ag += cg; ab += cb; n++; }
      if (n) { ar /= n; ag /= n; ab /= n; r1 += (ar - r0) * fd; g1 += (ag - g0) * fd; b1 += (ab - b0) * fd; r2 += (ar - r0) * fs; g2 += (ag - g0) * fs; b2 += (ab - b0) * fs; }
    }
    const tn = ru && ru !== 8 && ru !== 9 && tone ? tone[i] || 100 : 100;     // a ruled pixel's tone: its neutral colour, for the sky's light
    let sr = r1, sg = g1, sb = b1, nr = r2, ng = g2, nb = b2;
    if (tn !== 100) { const c = rampC(Math.max(1, r2 | 0), Math.max(1, g2 | 0), Math.max(1, b2 | 0), 100 / tn); nr = c[0]; ng = c[1]; nb = c[2]; }
    const ny = nrm ? nrm[o + 1] / 127.5 - 1 : 0, up = (1 - ny) / 2;   // the facing's share of the dome (image y down: up is -1)
    let nx = 0, nz = 1, lifted = false, stepped = 1;
    if (sun && nrm && (ru === 8 || (relight ? ru === 9 : !ru))) {     // model or neutral land; sprites: all (gentle lift)
      nx = (nrm[o] / 127.5 - 1) * (flip ? -1 : 1); nz = PX.nzOf(nx, nrm[o + 1] / 127.5 - 1); lifted = true;
      // how much more (or less) the pixel faces the light than a surface facing straight out, in steps. The land is drawn
      // in neutral light (gen.js NEUTRAL), so the sun or moon alone gives it a lit and a shaded side, a little
      // wider than the gentle lift the hand-lit sprites get; with no direct light (overcast) its term is nothing
      // land drawn by its facing (rule 9) is defined as looking exactly as drawn under the reference light (upper right,
      // the light every rule reproduces); any other light is measured from there. Sprites: from a surface facing out.
      let dd = ru === 8 ? nx * sun.x + ny * sun.y + nz * sun.z - 0.32 : relight ? nx * sun.x + ny * sun.y + nz * sun.z - (nx * 0.585 - ny * 0.585 + nz * 0.579) : nx * sun.x + ny * sun.y + nz * sun.z - sun.z, cap = relight ? 0.3 : 0.2;
      if (dd < 0) dd /= 1 + wrapOf(mi);                 // (a soft material's turned-away side lit round: materials.js wrap)
      const tc = sun.g ? stepOf(nx, nrm[o + 1] / 127.5 - 1, nz, ru, tr, wrapOf(mi)) : 1 + Math.max(-cap, Math.min(cap, dd * sun.kk * (relight ? 1.3 : 1)));   // the tone its facing gives it in the direct light
      // Where the facing is the same all round (a flat road, a wall facing us) the tone is the same over the whole surface:
      // there it takes the nearer step, whole. Dithered between a uniform surface's two steps it was a checkerboard over
      // the whole road, and the ground's perspective (blitGround: each row resampled at its own scale) beat that into
      // rings of crosshatch. Only where a neighbour falls on another step - the edge between two steps - is it broken
      // by the dither.
      const lo = 1 + Math.floor((tc - 1) / STEP + 1e-9) * STEP, fr = (tc - lo) / STEP, near = fr >= 0.5 ? lo + STEP : lo;
      let tt = near;
      if (fr > 0.5 - EDGE / 2 && fr < 0.5 + EDGE / 2) {
        const k0 = Math.round((tc - 1) / STEP);
        let edge = false;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < ht - 1 ? i + w : -1]) {
          if (j < 0 || !rgba[j * 4 + 3]) continue;
          const tj = tcAt(j); if (tj != null && Math.round((tj - 1) / STEP) !== k0) { edge = true; break; }
        }
        // across the edge each pixel takes its own tone between the two steps, by how far its facing has gone toward the
        // next (no dither: a pattern on a moving thing shimmers; single pixels, every frame)
        if (edge) { const e = Math.max(0, Math.min(1, (fr - 0.5) / EDGE + 0.5)); tt = lo + STEP * e * e * (3 - 2 * e); }
      }
      const tq = volume ? 1 : Math.round(tt * 100) / 100;
      if (tq !== 1) { const c = rampC(Math.max(1, r1 | 0), Math.max(1, g1 | 0), Math.max(1, b1 | 0), tq); sr = c[0]; sg = c[1]; sb = c[2]; stepped = tq; }
    }
    // the sum (linear): the direct light on its colour, the sky (raised by the painter's fill) on the neutral one, each
    // family tinted its own way (warm light, cool shadow)
    let gk = 1;                                          // (the share of the direct light its facing takes at the sun's height: lightParams g)
    if (sun && sun.g && nrm && !lamp) { const fx = (nrm[o] / 127.5 - 1) * (flip ? -1 : 1);
      gk = Math.round(takes(fx, ny, PX.nzOf(fx, ny), ru, tr) * 8) / 8 / Math.pow(stepped, 2.2); }   // (in eighths: painted steps; what the ramp's step has given is not given twice)
    // Chord length to the light grows continuously over the terminator.
    // Diffuse return plus a forward lobe for sunlight passing toward us.
    if (volume && sun) {
      const mu = nx*sun.x + ny*sun.y + nz*sun.z;
      const chord = Math.sqrt(mu*mu+.25)-mu;
      const half = .5+.5*mu;                            // (leaves scatter: the light goes round a crown, falling off softly)
      gk = medium.albedo * (.10+1.3*half*half)
         + tr * Math.exp(-chord) * (1-medium.forward*sun.z);
      const tv = 1 + Math.floor(Math.max(-.24, Math.min(.16, (gk * V - .45) * .55)) / STEP + .5) * STEP;   // (its colour a step along its ramp by how lit it is: warm where the sun strikes, cool in the crown)
      if (tv !== 1) { const c = rampC(Math.max(1, r1 | 0), Math.max(1, g1 | 0), Math.max(1, b1 | 0), tv); sr = c[0]; sg = c[1]; sb = c[2]; gk /= Math.pow(tv, 2.2); }
    }
    const su = [s2l(sr) * D[0] * V * gk, s2l(sg) * D[1] * V * gk, s2l(sb) * D[2] * V * gk], fl = pa.fill;
    if (!volume && tr > 0 && sun && nrm) {                          // light through it: a facing turned from the sun takes its share from behind (a leaf, paper, ice)
      const fx = (nrm[o] / 127.5 - 1) * (flip ? -1 : 1), bk = Math.min(1.5, Math.max(0, -(fx * sun.x + ny * sun.y + PX.nzOf(fx, ny) * sun.z)) / 0.579) * tr * V;   // (in the measure of the light on its face: gk is 1 at the drawing's own incidence, 0.579)
      if (bk > 0) { su[0] += s2l(nr) * D[0] * bk; su[1] += s2l(ng) * D[1] * bk; su[2] += s2l(nb) * D[2] * bk; } }
    const hx = nrm ? (nrm[o] / 127.5 - 1) * (flip ? -1 : 1) : 0, hz = PX.nzOf(hx, ny), dome = (c) => Math.max(0, Hd[c] + (Hu[c] - Hd[c]) * up + Hb[c] * (1 - ny * ny) + Hx[c] * hx + Hz[c] * hz) * fl * vs;
    const sk = [s2l(nr) * dome(0), s2l(ng) * dome(1), s2l(nb) * dome(2)];
    let L = [0, 1, 2].map((c) => su[c] * pa.warm[c] + sk[c] * pa.cool[c]);
    if (pa.term) {                                       // the terminator's band, most saturated
      const ls = lum3(su), lk = lum3(sk), wsh = lk / Math.max(1e-9, ls + lk), t = pa.term * (1 - Math.abs(2 * wsh - 1)), Y = lum3(L);
      L = L.map((v) => Y + (v - Y) * (1 + t));
    }
    if (P.alpen) { const wy = Math.max(0, Math.min(1, ((P.alpenY ?? PX.HORIZON - 70) - y) / 6 + 0.5)); if (wy > 0) L = L.map((v, c) => v + s2l([nr, ng, nb][c]) * P.alpen[c] * wy); }   // the last sun on what stands high enough to see it (engine: alpenY)
    if (pa.scot) { const Ys = 0.05 * L[0] + 0.62 * L[1] + 0.33 * L[2]; L = L.map((v, c) => v + (Ys * pa.night[c] - v) * pa.scot); }   // the rods' sight
    L = L.map((v, c) => Math.max(0, v) * mt + zl[c]);
    if (pa.aerial) { const Y = lum3(L), q = pa.aerial * P.h; L = L.map((v, c) => v + (Y * pa.sky[c] - v) * q); }   // the painter's distance
    let r = l2s(L[0]) * k + add[0], g = l2s(L[1]) * k + add[1], b = l2s(L[2]) * k + add[2];
    if (lifted) {
      // the gloss: its own, or the film rain leaves on its material while wet (P.wet: rain, then drying - stone, slate
      // and tile shine, brick and earth barely); a lamp's glass shines by day and gives way to its own light as the lamp is lit
      const gl = lamp ? Math.round(PX.GLOSS.glass * (1 - lampOn)) : Math.max(mat < 128 ? mat : 0, Math.round(wet * PX.GLOSS.wet * wG));   // (wet: its film's shine, PX.wetOf - a slate roof's glint after rain)
      if (gl > 0 && gl < 128) {                         // the shine: sharper and stronger the glossier the material
        const ndh = Math.max(0, nx * sun.hx + ny * sun.hy + nz * sun.hz), sp2 = Math.pow(ndh, 6 + gl / 6) * (gl / 254) * sun.k;
        const q = (sp2 > 0.5 ? 1 : sp2 > 0.25 ? 0.6 : sp2 > 0.1 ? 0.3 : 0) * V;
        if (q) { r += q * 150 * sun.col[0]; g += q * 150 * sun.col[1]; b += q * 150 * sun.col[2]; }
      }
    }
    // (open water holding the sky as it is now: reflect.js, the one way for every mirror)
    // matte: more light makes a colour brighter, never whiter - a green lit hard only gets greener. Past
    // the ceiling the whole colour stops together (hue and saturation kept), instead of each channel clipping, which
    // drained bright greens toward white. Only gloss (the shine above) and light sources go white.
    { const mx = Math.max(r, g, b); if (mx > 255) { const q = 255 / mx; r *= q; g *= q; b *= q; } }
    if (keys) [r, g, b] = harmonize(Math.min(255, Math.max(0, r)), Math.min(255, Math.max(0, g)), Math.min(255, Math.max(0, b)), keys);
    if (glow) { const q = 1 - glow; r = r * q + (rgba[o] * k + add[0]) * glow; g = g * q + (rgba[o + 1] * k + add[1]) * glow; b = b * q + (rgba[o + 2] * k + add[2]) * glow; }
    d[t] = r; d[t + 1] = g; d[t + 2] = b; d[t + 3] = a;
  }
  return d;
};
/* ---- Colours for what is drawn straight onto the canvas as fills (catalog creatures, people, effects): lit by the scene
 * as a matte surface facing out, or its own light (the G-buffer knows that by its colour: gbuffer.js noteGlowStyle). */
/* A colour lit by the scene (0..255 in), as CSS, for things drawn straight onto the canvas. left: the light that reaches
 * it, per channel (engine.lightLeft: 1 in the sun, the sky's light alone in full shade) - a thing in a tree's shadow is
 * lit by what is left there, as the ground under it is (a bee lit as if in the sun would flash in the shade). */
PX.litRgb = (c, LS, left = null) => c.map((x, i) => Math.round(Math.min(255, x * LS.mult[i] * (left ? left[i] : 1))));   // (the same, [r, g, b])
PX.litCss = (c, LS, a = 1, left = null, air = null) => { let v = PX.litRgb(c, LS, left); if (air) v = v.map((x, i) => Math.round(x + (air.col[i] - x) * air.k));   // (air: the mist and fog before it, stage.airOver)
  if (a < 1) { const s = `rgba(${v},${Math.max(0, a).toFixed(2)})`; return PX.noteThinStyle ? PX.noteThinStyle(s) : s; }   // (a thin medium, lit: gbuffer.js)
  return "#" + v.map((x) => (x < 16 ? "0" : "") + Math.max(0, x).toString(16)).join(""); };   // a matte colour in the scene's light (a: a thin medium's share - mist, fog)
/* The same through the air: what lights a colour that stands where the haze is h (the lens's hazeOf), as a function of the colour, 0..255 in and out; k: how much more or less light its face takes. */
PX.litAt = (LS, h) => { const P = PX.lightParams(LS, h, false); return (c, k = 1) => c.map((v, i) => Math.round(Math.max(0, Math.min(255, v * P.m[i] * k + P.z[i])))); };
/* A lamp's glass as the hour has it (on: E.lampOn, the one answer to whether the lamps are lit - night, a grey
 * sky): unlit, the glass lit by the scene; lit, its own light (what it gives off: emit.js), in between both. */
PX.lampCss = (lit, unlit, LS, on, mat = "lamp glass") => on < 0.02 ? PX.litCss(unlit, LS) : PX.glowCss(lit.map((v, i) => unlit[i] * Math.min(1, LS.mult[i]) * (1 - on) + v * on), LS, 1, mat);
/* A colour that is its own light (a flame, a star, a spark, a glowing wisp): not lit (what glows is not lit),
 * only the weather's grade (fog and rain lowering the contrast) touches it. a: its share of the pixel, as a level. */
PX.glowCss = (c, LS, a = 1, mat = null) => { const k = LS.gradeK ?? 1, ad = LS.gradeAdd || [0, 0, 0], v = c.map((x, i) => Math.round(Math.min(255, x * k + ad[i] * 255)));
  if (a < 1) return `rgba(${v},${Math.max(0, a).toFixed(2)})`;
  const hex = "#" + v.map((x) => (x < 16 ? "0" : "") + Math.max(0, x).toString(16)).join("");   // (the form the canvas hands back: so the G-buffer knows it as light)
  return PX.noteGlowStyle ? PX.noteGlowStyle(hex, mat) : hex; };   // (mat: what it is, when not a window's light - a flame, a lantern: emit.js)
})(typeof self !== "undefined" ? self : this);
