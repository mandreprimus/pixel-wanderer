/* Pixel Wanderer: what makes the picture breathe. Wind (gusts, treetops and grass swaying, waves
 * of wind across the meadow), weather that leaves marks (wet road and puddles that reflect the sky,
 * settling snow, footprints, splashes), light from the real sun (shadows that point away from it
 * and lengthen toward evening, rim light at golden hour, light shafts, pools of lantern light on the
 * road, glints on water), depth (haze between the far layers), and the music (audio.js): the walk
 * falls into the beat, glows breathe with the bass, stars twinkle with the treble.
 *
 * The engine calls: update(dt, LS), sway(...) when drawing the near and foreground layers,
 * after(layer, LS), shadow/rim around each traveler, and fx(LS) with the effects. */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, HORIZON, G0, HW, HH, clamp, hash01, hash2, v3 } = PW;
const { FEET_Y } = PW;   // (gen.js: the shared rows)
const { PATH0, PATH1 } = PW;
const mkCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const rgb = (c, a = 1) => `rgba(${c.map((v) => Math.round(clamp(v, 0, 1) * 255))},${a})`;

// catalog entries the travelers stop and look at
const WATCH = new Set(["vista", "fireworks", "comet", "double-rainbow", "fallen-star", "leviathan", "balloons", "paper-birds", "sky-ferry", "constellation",
  "light-bridge", "moon-occult", "moonbow", "floating-castle", "antlered-giant", "new-year", "aurora-eels", "cloud-grazers"]);

// what lifts off the ground on a dry wind: loose ground (the road's kind: sand, salt, ash, a dirt track a little), the
// ground's own colour a tone toward grey so it shows against it (climate.js: dry when the ground's wet is gone and the air
// is dry)
const LOOSE = { sand: 1, salt: 1, ash: 1, flag: 0.6, dirt: 0.25, rails: 0.2, peat: 0.1 };
class Life {
  constructor(E, analyser, playing) {
    this.E = E;
    this.listen = new PW.Listener(analyser, playing);
    this.t = 0; this.gust = 0; this.U = 0; this.airX = 0; this.strength = 0;
    this.wet = 0; this.snow = 0; this.ground = new PW.Ground(E);   // the road's memory: standing water, footprints (ground.js)
    this.air = PW.Air ? new PW.Air(W, H) : null;      // smoke and steam on the one wind (air.js)
    this.art = null;
    this.stars = null;
  }

  /* ---------------------------------------------------------------- per frame */
  update(dt, LS) {
    const w = this.E.world, A = this.listen;
    this.t += dt; this.dt = dt;
    A.update(dt);
    // the wind: one air mass for everything. U is the air's speed at the ground in art px/s, blowing
    // toward -x; gusts are a pattern carried along with the air (gustAt), so a gust that bends the
    // grass reaches the trees, the snow and the scarf in turn, and every one of them agrees.
    const em = this.E.events.mods, target = (w.wind * (em ? em.windMul : 1) + ((em && em.windAdd) || 0)) * 1.2;   // (windMul: the day the wind stops)
    this.Uw = this.airX ? this.Uw + (target - this.Uw) * Math.min(1, dt / 20) : target;   // eases between weathers; starts settled
    // the music as a breeze: the song's swell (audio.js) lifts the air - a light air in a still hour, a little more in a
    // windy one - eased over a few seconds, so a chorus stirs the grass, the trees, the cloth, the water's glints and the
    // smoke together, each by its own material (the one air: nothing listens on its own)
    const breath = A.active ? A.swell * (5 + 0.15 * this.Uw) : 0;
    this.Um = (this.Um || 0) + (breath - (this.Um || 0)) * Math.min(1, dt / 4);
    this.U = this.Uw + this.Um;
    this.airX += this.U * dt;
    if (this.shake) this.shake = Math.max(0, this.shake - dt * 1.5);   // a footfall's tremor dying away (E.quake)
    this.strength = clamp(this.U / 36, 0, 1);
    this.gust = this.strength * (0.35 + 0.65 * this.gustAt(w.lead ? w.lead.x - w.camXf : W * 0.4));
    if (this.air) this.airStep(dt, LS);
    // the road gets wet in rain, dries over twenty minutes; snow settles and melts
    // the ground wet and the snow lying: the country's own, from what fell there and the warmth, sun and wind since
    // (climate.js groundWet, snowLying), eased toward (a crossing brings the next country's ground in over a minute); a
    // shower forced by a wonder wets it here and now
    const lean = w.weatherLean || null;
    const pin = w.pins && w.pins.weather, wetT = pin ? (pin === "rain" || pin === "storm" ? 1 : 0) : PW.groundWet(w.region, w.now, w.seed, lean), snowT = pin ? (pin === "snow" ? 1 : 0) : PW.snowLying(w.region, w.now, w.seed, lean);
    const ease = (v, t, up, down) => v + (t - v) * Math.min(1, dt / (t > v ? up : down));
    const forced = this.E.events.mods && this.E.events.mods.forceRain;
    this.wet = clamp(this.groundInit ? ease(this.wet, forced ? 1 : wetT, 150, 1200) : wetT, 0, 1);   // (opened: as it would be; then eased)
    this.snow = clamp(this.groundInit ? ease(this.snow, snowT, 480, 900) : snowT, 0, 1); this.groundInit = true;
    if (this.snow > 0 && w.weather !== "snow" && PW.tempAt(w.region, w.now, w.seed) > 0) this.wet = Math.max(this.wet, this.snow * 0.6);   // melt is wet
    // the music: walk in time with a steady beat; amble through quiet passages
    w.cruise = null;
    if (A.active && A.steady && A.bpm) w.cruise = clamp(PW.STRIDE * A.bpm / 120, 9, 17.5);
    if (A.active && A.quietFor > 6) w.cruise = 6;
    if (A.active && A.steady && w.speed > 3) {
      const half = PW.STRIDE / 2;
      for (const t of w.cast) {
        if (t.state !== "party" || t.pose !== "walk") continue;
        let err = A.beatPhase - (t.dist / half) % 1;
        err -= Math.round(err);
        t.dist += err * half * Math.min(1, dt * 3);       // nudge the footfalls onto the beat
      }
    }
    this.ground.update(dt, this);                       // footfalls, standing water, rings (ground.js)
    // the travelers stop to look at something wonderful
    for (const e of this.E.events.active) if (WATCH.has(e.c.id) && !e.watched && e.t > 1) { e.watched = true; this.lookAt(W * 0.6, 6); }
  }
  /* The air near the road (air.js): stepped on the one wind, scrolled with the ground; and what the cold adds
   * to it - breath, a puff every couple of seconds from each who walks or stands on the road, and on a cold still
   * morning a mist lifting off the water (more over a hot spring, always). */
  airStep(dt, LS) {
    const E = this.E, w = E.world, air = this.air, cam = w.camX;
    const shift = this.airCam == null ? 0 : -(cam - this.airCam) * E.groundScale(FEET_Y); this.airCam = cam;
    air.step(dt, (x) => -this.airAt(x), shift);
    const temp = PW.tempAt ? PW.tempAt(w.region, w.now, w.seed) : 10, hot = PW.hotSpring(w.region);
    if (temp < 4) for (const t of w.cast) {
      if (t.state !== "party" || (w.hideParty && t.state === "party")) continue;
      const ph = (this.t * 0.42 + (t.kind.charCodeAt(0) % 7) * 0.13) % 1, was = t.breathPh ?? ph; t.breathPh = ph;
      if (ph < was) { const sx = t.x - w.camXf, face = t.flip ? -1 : 1;
        for (let k = 0; k < 3; k++) air.add("steam", sx + face * (3 + k * 2), FEET_Y - 13 + (k & 1), 1.1 * Math.min(1, (4 - temp) / 4)); }
    }
    // mist in the low ground: on a calm evening that has it (and after rain) it gathers from dusk, settling into
    // the hollows (air.js: heavier than the air, lying on the floor), drifting slowly with the wind, and lies through the
    // night; as the sun climbs it lifts and burns off
    // (from the air: near its dew point - climate.js - after the evening's cooling, in a calm; not a chance per country)
    const el = w.sun()[0], calm = this.strength < 0.5 && !["rain", "storm", "snow"].includes(w.weather);
    const sky = w.skyAt || PW.skyOf(w.weather), Ta = PW.tempAt(w.region, w.now, w.seed, sky === "clear" ? 0.1 : 1), hum = PW.relHumidity(Ta, PW.dewAt(w.region, w.now, w.seed, sky));
    air.floor = (x) => G0 + 4 + 9 * PW.fbm1((x + cam) / 130, 940, 2);
    air.mistRise = el > 2 ? Math.min(6, (el - 2) * 0.7) : 0; air.mistLife = el > 2 ? Math.max(0.04, 1 - (el - 2) / 10) : 1;
    if (calm && el < 2 && el > -40 && !(PW.inTown && PW.inTown(w)) && (hum >= 0.86 || this.wet > 0.5)) {
      const m = Math.min(1, (2 - el) / 6) * (1 - this.strength * 1.6);
      for (let k = 0; k < 5; k++) { const x = Math.random() * W; air.add("mist", x, air.floor(x) - 1 - Math.random() * 3, 0.5 * m); }
    }
    // sand, salt and ash on the wind: lifted off the ground where the gust is strong, in the dry countries
    const R = PW.seasonReg(w.region, w.scene[1]), loose = (LOOSE[R.path] || 0) * (this.snow > 0.2 ? 0 : 1) * clamp((0.6 - hum) / 0.3, 0, 1) * (this.wet < 0.2 ? 1 : 0);
    air.dustCol = loose > 0 ? (R.grass || R.dirt).map((v) => Math.round(v + (128 - v) * 0.3)) : null;
    if (loose > 0 && !["rain", "storm", "snow"].includes(w.weather) && this.strength > 0.35)
      for (let k = Math.floor((this.strength - 0.35) * 24 * loose + Math.random()); k > 0; k--) { const x = Math.random() * W, g2 = this.gustAt(x);
        if (g2 > 0.45) air.add("dust", x, G0 + 6 + Math.random() * (H - G0 - 14), 0.5 * g2); }
    const F = E.lakes && E.lakes.field, misty = hot ? 1 : temp < 6 && LS && LS.night < 0.7 && this.strength < 0.45 ? Math.min(1, (6 - temp) / 6) * (1 - this.strength * 2) : 0;
    if (F && misty > 0) for (let k = 0; k < 6; k++) {
      const r = Math.floor(Math.random() * 40), y = G0 + 3 + r, wx = Math.floor(cam + W / 2 + (Math.random() - 0.5) * W / E.groundScale(y));
      if (F.wet(wx, r)) air.add("steam", E.groundX(wx - cam, y), y - 1, 0.8 * misty);
    }
  }
  /* How gusty the air is at screen x (art px), 0..1. The pattern lives in the air's own frame. */
  gustAt(sx) {
    const u = sx + this.E.world.camX + this.airX, t = this.t;
    const v = 0.5 + 0.5 * (0.55 * Math.sin(u * 0.009 + t * 0.05) + 0.3 * Math.sin(u * 0.023 + 1.7 - t * 0.03) + 0.15 * Math.sin(u * 0.051 + 4.1));
    return v * v * (3 - 2 * v);
  }
  /* The air's speed at screen x, art px/s, gusts included. */
  airAt(sx) { return this.U * (0.6 + 0.8 * this.gustAt(sx)); }
  /* The wind as a field in depth (TODO C5): at screen x of a thing at pace z, h metres above the land - the gusts where it
   * truly is (the pattern in the air's own frame, at the world place that pixel is at that distance), and stronger with
   * height by the log law (roughness 0.1 m: grass and crops; 1 at 2 m, where the walkers and the meadow feel it). Art px/s
   * at the path's pace (a thing at pace z is carried z times as many pixels). */
  airAt3(sx, z = 1, h = 2) {
    const prof = Math.max(0.3, Math.min(1.6, Math.log(Math.max(0.15, h) / 0.1) / Math.log(20)));
    return this.U * prof * (0.6 + 0.8 * this.gustAt(W / 2 + (sx - W / 2) / Math.max(0.05, z)));
  }
  lookAt(x, s) { const w = this.E.world; if (w.piece) return; w.holdFor(s); this.look = { x, until: this.t + s }; }
  facing(t, sx) { return this.look && this.look.until > this.t && t.state === "party" ? this.look.x < sx : null; }
  /* How much brighter glowing things are right now: they breathe with the song - mostly its slow swell, a small lift on
   * each beat (speed <-> degree: the beat's change is small and quick, the swell's larger and slow). */
  glowBoost() { const A = this.listen; return A.active ? 1 + 0.12 * A.pulse + 0.1 * A.bass + 0.3 * A.swell : 1; }
  /* The day's golden-hour palette, nudged toward the playing album's cover. */
  tintDay(dayp) {
    if (!this.art) return dayp;
    const mix = (p, c) => p.map((v, i) => Math.round(v + (c[i] - v) * 0.4));
    return Object.assign({}, dayp, { dawn: [mix(dayp.dawn[0], this.art[0]), mix(dayp.dawn[1], this.art[1])], dusk: [mix(dayp.dusk[0], this.art[0]), mix(dayp.dusk[1], this.art[1])] });
  }

  /* ---------------------------------------------------------------- wind on the layers */
  /* The near layer's treetops sway: its leaves drawn in strips, each shifted a little; the higher, the more. Only the
   * leaves: the rest of the piece - a house, a wall, a trunk - stands still under them (the whole strip moved, so the back
   * row of a town sheared in the wind, its rows sliding a pixel against each other: the motion critic, 3 Dec). */
  drawNear(img, x, runs, c, rigid = c && c.rigid) {
    img.gnote = 1;                                      // (in the G-buffer as its piece: engine.drawLayer)
    if (rigid || (c && !c.leaf)) { this.E.blitRuns(img, runs, x, 0, H); return; }   // stone and glass stand still (regions.js: a near layer with nothing that sways), and a piece with no leaves
    // trees sway at their own natural frequency; the wind sets how far, and bends them downwind
    const g = this.E.g, E = this.E, gN = this.gustAt(W * 0.5), s = this.strength, step = 6;
    const bend = s * (0.5 + 1.5 * gN), amp = 0.2 + s * (0.3 + 0.9 * gN), ph = this.t * 2 * Math.PI * 0.32;
    // strips moved by whole pixels (still in calm air, clean steps in wind); neighbouring strips that move
    // by the same amount are drawn as one, so calm air costs a single draw
    let y0 = 0, o0 = null;
    // leaves turning in the gusts (like wind, not blinking): single leaves on the near trees tilt
    // as a gust passes, and the light falls on them differently - a leaf turned up toward the sun catches it, one turned
    // away goes into its own shade. Nothing is drawn for it: each leaf's facing tilts and the leaf rule (lighting.js
    // leafTone) gives its tone with the real light. Six scattered sets of leaves turn in turn, so the tree shimmers; how
    // many and how fast follows the gust over this stretch of trees right now, and the pace is integrated, so it speeds
    // up and slows down smoothly. Whole pixels at full strength (no fades): small, so fast is allowed (speed vs degree).
    const fl = c && c.leaf && c.rform && !(PW.off && PW.off.has("flutter")) ? this.flicker(c) : null;
    let on = null;
    if (fl) {
      const gL = this.gustAt(Math.max(0, Math.min(W, x + c.w / 2))), fa = Math.min(1, s * gL * gL * 2.2);
      c.flPh = (c.flPh ?? PW.hash01(Math.round(x + this.E.world.camX), 913)) + (this.dt || 0) * (0.4 + 2.2 * s * gL);
      on = fl.map((cv, i) => cv && fa * (0.5 + 0.5 * Math.sin((c.flPh + i / fl.length) * Math.PI * 2)) > 0.45);
      if (!on.some(Boolean)) on = null;
    }
    const strips = [];                                  // [y0, y1, shift]: rows that move by the same whole pixels, as one
    for (let y = 0; y < G0; y += step) {
      const k = Math.pow(1 - y / G0, 1.6), o = Math.round(k * (amp * Math.sin(ph + y * 0.03) - bend) + 0.25 * amp * k * Math.sin(this.t * 2.2 + y * 0.2));
      if (o !== o0) { if (o0 !== null) strips.push([y0, y, o0]); y0 = y; o0 = o; }
    }
    strips.push([y0, G0, o0]);
    const parts = strips.some((s) => s[2] !== 0) ? this.swayParts(c, img) : null;   // (in calm air, or lit off the chip: the piece as it is)
    if (!parts) { for (const [a, b, o] of strips) E.blitRuns(img, runs, x, a, b, o); }
    else { E.blitRuns(parts.rigid, runs, x, 0, G0); for (const [a, b, o] of strips) E.blitRuns(parts.leaves, runs, x, a, b, o); }
    if (on) for (const [a, b, o] of strips) for (let i = 0; i < fl.length; i++) if (on[i]) E.blitRuns(fl[i], runs, x, a, b, o);   // (turning leaves go with the leaves)
    E.blitRuns(img, runs, x, G0, H);
  }
  /* A near piece as two pictures on the chip, made again when it is lit again: what stands still (everything but its
   * leaves) and its leaves - each pixel of the lit piece in one or the other (chip.flicker's subsets at their own tone). */
  swayParts(c, img) {
    if (!img.isLit || !c.leaf) return null;
    const chip = this.E.chip, key = c.tk + "|" + (img.v || 0);
    if (c.sway && c.sway.key === key && c.sway.rigid && c.sway.rigid.chip && c.sway.rigid.chip.t) return c.sway;
    let plane = c.sway && c.sway.plane;
    if (!plane) { const n = c.w * c.h, px = new Uint8Array(n * 2); for (let i = 0; i < n; i++) { px[i * 2] = c.leaf[i] ? 2 : 1; px[i * 2 + 1] = 10; }   // (set 0 still, set 1 leaves; tone 1 to 1)
      plane = { px, t: null }; }
    const was = c.sway || {};
    c.sway = { key, plane, rigid: chip.flicker(img, plane, 0, was.rigid), leaves: chip.flicker(img, plane, 1, was.leaves) };
    return c.sway;
  }
  /* A near chunk's six sets of turning leaves, as they look in this light: for each, the leaves of that set whose tone
   * changes when tilted (half the sets toward the light, half away), in that tone - the lit image's own colour moved
   * along its ramp by the ratio of the tones. Remade when the chunk is re-lit. */
  flicker(c) {
    const LS = this.E.lsLast, sl = LS && LS.sunL, key = c.tk + "|" + (sl ? sl.x + "," + sl.y : "-");
    if (c.flk && c.flk.key === key) return c.flk.sets;
    if (!sl || !c.tinted) { c.flk = { key, sets: [] }; return c.flk.sets; }
    const lh = Math.hypot(sl.x, sl.y), lx = sl.x / lh, ly = sl.y / lh, { w, h, leaf, rule, rform } = c;
    if (c.tinted.isLit) return this.flickerChip(c, key, lx, ly);
    const rd = this.flkCv || (this.flkCv = document.createElement("canvas")); rd.width = w; rd.height = h;
    const rg = rd.getContext("2d", { willReadFrequently: true }); rg.clearRect(0, 0, w, h); rg.drawImage(c.tinted, 0, 0);
    const lit = rg.getImageData(0, 0, w, h).data, sets = [];
    for (let s = 0; s < 6; s++) {
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      const cg = cv.getContext("2d"), img = cg.createImageData(w, h), d = img.data, toward = s % 2 === 0;
      let n = 0;
      for (let i = 0; i < w * h; i++) {
        const ru = rule[i], q = PW.hash2(i % w, (i / w) | 0, 900);
        if (!leaf[i] || !ru || ru > 11 || ru === 6 || ru === 7 || ru === 9 || !lit[i * 4 + 3] || q <= 0.88 || Math.floor((q - 0.88) / 0.02) !== s) continue;
        const fx = rform[i * 2] / 32000, fy = rform[i * 2 + 1] / 32000, t0 = PW.leafTone(fx * 1.2, fy * 1.2, lx, ly, ru);
        const k = toward ? 0.55 : -0.55, t1 = PW.leafTone((fx + lx * k) * 1.2, (fy + ly * k) * 1.2, lx, ly, ru);   // the leaf tilted toward the light, or away
        if (t1 === t0) continue;
        const cc = PW.ramp([lit[i * 4], lit[i * 4 + 1], lit[i * 4 + 2]], t1 / t0);
        d[i * 4] = cc[0]; d[i * 4 + 1] = cc[1]; d[i * 4 + 2] = cc[2]; d[i * 4 + 3] = 255; n++;
      }
      cg.putImageData(img, 0, 0); sets.push(n ? cv : null);
    }
    c.flk = { key, sets };
    return sets;
  }
  /* The same on the chip (chiplight.js flicker), from the piece's lit picture there: which set each leaf is in and its two
   * tones worked out here once for the light's direction (a plane of bytes), the six pictures made on the chip whenever
   * the piece is lit again. */
  flickerChip(c, key, lx, ly) {
    const chip = this.E.chip, { w, h, leaf, rule, rform } = c, dk = lx.toFixed(3) + "," + ly.toFixed(3), TI = { 0.58: 0, 0.72: 1, 1: 2, 1.2: 3 };
    let pl = c.flkPlane;
    if (!pl || pl.dk !== dk) {
      if (pl) chip.dropPlane(pl);
      const px = new Uint8Array(w * h * 2), has = [0, 0, 0, 0, 0, 0];
      for (let i = 0; i < w * h; i++) {
        const ru = rule[i], q = PW.hash2(i % w, (i / w) | 0, 900);
        if (!leaf[i] || !ru || ru > 11 || ru === 6 || ru === 7 || ru === 9 || q <= 0.88) continue;
        const s = Math.floor((q - 0.88) / 0.02); if (s > 5) continue;
        const fx = rform[i * 2] / 32000, fy = rform[i * 2 + 1] / 32000, t0 = PW.leafTone(fx * 1.2, fy * 1.2, lx, ly, ru);
        const k = s % 2 === 0 ? 0.55 : -0.55, t1 = PW.leafTone((fx + lx * k) * 1.2, (fy + ly * k) * 1.2, lx, ly, ru);   // the leaf tilted toward the light, or away
        if (t1 === t0) continue;
        px[i * 2] = s + 1; px[i * 2 + 1] = TI[t0] * 4 + TI[t1]; has[s]++;
      }
      pl = c.flkPlane = { dk, px, has, t: null };
    }
    const old = c.flk && c.flk.sets || [], sets = [];
    for (let s = 0; s < 6; s++) sets.push(pl.has[s] ? chip.flicker(c.tinted, pl, s, old[s]) : (old[s] && chip.drop(old[s]), null));
    c.flk = { key, sets };
    return sets;
  }
  /* The foreground: the tall grass is drawn in whole wind poses (regions.js fg, "fg@pose": the tip's
   * push in pixels), switched as the wind changes, so every blade stays in one piece; the leaves
   * overhanging the top drift as one mass. */
  get fgPose() {
    if (PW.off && PW.off.has("fgposes")) return 0;
    const gF = this.gustAt(W * 0.5), st = this.strength;
    const raw = 30 * (-(0.008 + st * (0.03 + 0.07 * gF)) + (0.006 + st * 0.02) * Math.sin(this.t * 2 * Math.PI * 0.7));
    if (this._pose === undefined || Math.abs(raw - this._pose) > 0.75) this._pose = Math.max(-5, Math.min(2, Math.round(raw)));
    return this._pose;
  }
  drawFg(img, x, runs) {
    img.gnote = 1;
    const E = this.E, top = 60, st = this.strength, gF = this.gustAt(W * 0.5);
    const leaf = -st * (0.4 + 1.2 * gF) + (0.3 + st * 0.5) * Math.sin(this.t * 2 * Math.PI * 0.25);
    E.blitRuns(img, runs, x, 0, top, Math.round(leaf));
    E.blitRuns(img, runs, x, top, H);
  }

  /* ---------------------------------------------------------------- after each layer */
  after(name, LS) {
    const w = this.E.world, g = this.E.g, E = this.E;
    // (the air between the layers and the fog lying low: each pixel's own, by its distance and height - gpass air, TODO C3)
    if (name === "far") {
      this.rainShafts(LS);
    }
    // (the sun's or moon's path on open water: the mirrors' glitter on the chip, gpass mirrorCol, from where it stands)
    if (name === "ground") { if (!this.surfaced) this.surface(LS); this.drawDrops(LS); this.insects(LS); }   // what is in the air over it: clumps of snow falling off the boughs, moths at the lights, bees at the flowers
  }
  /* What lies on the ground's own surface: drawn once a frame with the ground, after its pieces and before anything that
   * stands on it (engine.drawLayer, before the standers) - so a house, a tree or a walker in front of it hides it. Drawn
   * after everything, the rime lay over the town's walls and doors as a pale stone pattern, and the snow, the wet and the
   * grass's bands over whatever stood on those rows (25 Nov). (The clouds' shadows: engine.cloudShadows.) */
  surface(LS) {
    this.surfaced = true; this.grassWaves(LS); this.road(LS); this.dew(LS);
  }
  /* Rain in the distance: grey curtains hanging from the cloud base to the far hills, slanted by the
   * wind and carried along with the clouds (on rainy and stormy days, and in showers about to come). */
  rainShafts(LS) {
    if (PW.off && PW.off.has("shafts")) return;
    const w = this.E.world, g = this.E.g;
    const k = w.weather === "storm" ? 1 : w.weather === "rain" ? 0.75 : w.weather === "overcast" && w.nightFlag("showers", 0.35) ? 0.45 : 0;
    if (!k) return;
    const c = v3(LS.top, LS.haze, 0.5).map((v) => v * 0.8 * LS.gradeK), top = H * 0.2, bot = HORIZON + 12, slant = this.U * 0.04;
    const drift = w.camX * 0.1 + this.airX * 0.5, sp = 230;
    // each curtain drawn once into its own picture (its streaks, its fall-off down its height, its slant) and laid with its
    // slow breathing as the alpha: redrawn only when its colour or slant has moved a step (a path of rects
    // every two rows cost 3-7 ms a frame)
    const RC = this.rainCv || (this.rainCv = new Map()), sl = Math.round(slant * 40) / 40, ck = c.map((v) => v >> 2).join(",") + "|" + sl;
    if (RC.size > 24) RC.clear();
    for (let i = Math.floor(drift / sp) - 1; i < Math.floor(drift / sp) + W / sp + 2; i++) {
      if (hash01(i, 851) > 0.6) continue;
      const cx = i * sp + hash01(i, 852) * 120 - drift, wd = 30 + hash01(i, 853) * 50, hh = Math.ceil(bot - top), lean = sl * hh, pad = Math.ceil(Math.abs(lean)) + 2;
      let e = RC.get(i); if (!e || e.k !== ck) {
        const cv = (e && e.cv) || mkCanvas(Math.ceil(wd) + 2 * pad + 2, hh + 2), cg = cv.getContext("2d"); cv.gnote = 1;   // (translucent: not a surface)
        cg.clearRect(0, 0, cv.width, cv.height);
        for (let y = 0; y < hh; y += 2) { const f = y / (bot - top), a = 0.22 * Math.sin(Math.PI * Math.min(1, f * 1.4)), x0 = pad + wd / 2 - y * sl;
          cg.fillStyle = rgb(c, a); cg.beginPath();
          for (let x = 0; x < wd; x += 2) if (hash01(i * 97 + x, 854) > 0.25) cg.rect(Math.round(x0 + x - wd / 2), y, 1, 2);
          cg.fill(); }
        RC.set(i, e = { cv, k: ck });
      }
      const ga = g.globalAlpha; g.globalAlpha = ga * k * (0.7 + 0.3 * Math.sin(this.t * 0.7 + i));
      g.drawImage(e.cv, Math.round(cx - wd / 2 - pad), Math.round(top)); g.globalAlpha = ga;
    }
  }
  /* Dew on the meadow after a clear night: points of light in the grass, each catching the low sun
   * for a moment, gone by the time the sun is well up. Fixed in the world, so the camera passes them. */
  dew(LS) {
    if (PW.off && PW.off.has("dew")) return;
    const w = this.E.world, g = this.E.g, el = w.sun()[0];
    // (formed where the night took the grass to the air's dew point above freezing - frostState; seen only as the low sun
    // catches it)
    if (el < 0 || el > 14 || w.weather !== "clear" || this.snow > 0.2) return;
    const dw = this.frostState().dew; if (dw < 0.3) return;
    const sd = this.shadowDir(LS);                     // the sun takes the dew first where it reaches
    const k = Math.min(1, el / 3) * Math.min(1, (14 - el) / 6), sp = 7, i0 = Math.floor((w.camX - W) / sp) - 1;   // (the far verge shows more of the ground)
    for (let i = i0; i < i0 + 3 * W / sp + 2; i++) {
      const h = hash01(i, 861), tw = Math.sin(this.t * (2 + h * 3) + i * 1.7);
      if (h < 0.5 || tw < 0.75) continue;
      const y = G0 + 4 + Math.floor(hash01(i, 862) * (H * 0.835 - G0 - 6)), x = this.E.groundX(i * sp + h * 6 - w.camX, y);   // on the receding verge
      if (el > 5 && sd && this.E.inShade(x, y, sd, 0, [0]) < 0.3 && h < 0.5 + el / 28) continue;   // dried off already where the sun has been
      g.fillStyle = `rgba(255,252,236,${(k * (tw - 0.75) * 3.2).toFixed(3)})`;
      g.fillRect(Math.round(x * this.E.S) / this.E.S, y, 1, 1);
    }
  }
  /* The ground wet: darker where water has soaked it, in cells of the world (4 x 2 art px). It does not dry
   * evenly - the high spots and the sunlit ones first, the hollows and the shade last (where the puddles were) - and while
   * it rains the ground under the near trees' crowns stays dry (the crown's own footprint, straight below it: inShade with
   * the light overhead). Two steps of darkness, whole cells: never a smooth wash. */
  wetGround(LS) {
    const E = this.E, w = E.world, g = E.g; if (this.wet < 0.04 || this.snow > 0.4 || (PW.off && PW.off.has("wetground"))) return;
    const raining = ["rain", "storm"].includes(w.weather) || (E.events.mods && E.events.mods.forceRain), sd = this.shadowDir(LS), sun = sd ? Math.min(1, sd.alpha / 0.7) : 0;   // (how sunny: the direct light's share)
    const over = { dir: 1, len: 0, ax: 0, ay: 1.2, alpha: 1 }, cam = w.camX, P0 = PW.GROUND_Y0;
    const d1 = Math.round(255 * 0.14 * (1 - 0.5 * LS.night)), d2 = Math.round(255 * 0.24 * (1 - 0.5 * LS.night));   // how much darker the wet earth is (its own colour: engine.wetLay)
    // Each world cell's lie and shade looked up once and kept a while (the shade moves slowly, the lie never), in a ring
    // per row indexed by the cell's world column (a map cleared whole when full makes ~6000 shade questions
    // in one frame: 85 ms frames in the Deepwood's rain). Each frame asks at most 160 new cells (what comes in at the
    // edge is a few; a fresh start fills in over a second, an unasked cell taking its left neighbour's answer meanwhile)
    // and re-asks at most 48 stale ones, so no frame waits on the shade.
    const NR = 512, NY = H >> 1, R = this.wetR || (this.wetR = { tag: new Int32Array(NR * NY).fill(-2147483648), low: new Float32Array(NR * NY), sh: new Uint8Array(NR * NY), cr: new Uint8Array(NR * NY), t: new Float32Array(NR * NY) }), now = this.t;
    let fresh = 160, reask = 48;
    for (let y = G0 + 4; y < H - 1; y += 2) {
      const sc = E.groundScale(y), cw = 4, rb = (y >> 1) * NR; let run = -1, rl = 0, shade = 0, crown = 0;
      const flush = (end) => { if (run >= 0 && rl) E.wetLay(run, y, end - run, 2, rl === 2 ? d2 : d1); run = -1; rl = 0; };   // (a run of cells alike)
      for (let sx = 0; sx < W; sx += cw) {
        const wx = Math.floor((cam + W / 2 + (sx - W / 2) / sc) / 4), i = rb + (wx & (NR - 1));
        if (R.tag[i] !== wx) { R.tag[i] = wx; R.low[i] = PW.fbm2(wx / 9, y / 5, 1407, 2); R.t[i] = -1e9; }   // (the lie: cheap, at once)
        const unasked = R.t[i] < -1e8;
        if (now - R.t[i] > 3 + (wx % 7 + 7) % 7 * 0.4 && (unasked ? fresh-- > 0 : reask-- > 0)) {
          R.sh[i] = sd && E.inShade(sx + 2, y, sd, 0, [0]) > 0.3 ? 1 : 0; R.cr[i] = raining && y < P0 && E.inShade(sx + 2, y, over, 0, [0]) > 0.5 ? 1 : 0; R.t[i] = now; }
        if (R.t[i] > -1e8) { shade = R.sh[i]; crown = R.cr[i]; }   // (else the left neighbour's, kept from the last cell)
        const low = R.low[i];
        let v = this.wet * 1.5 - (0.25 + 0.5 * (1 - low)) * (1 - this.wet) - (1 - shade) * sun * 0.25 * (1 - this.wet);   // high and sunlit ground dries first
        if (raining && crown) v = Math.min(v, 0.05);   // under a crown, kept dry
        const lv = v < 0.25 ? 0 : v > 0.7 ? 2 : 1;
        if (lv !== rl) { flush(sx); if (lv) { run = sx; rl = lv; } }
      }
      flush(W);
    }
  }
  /* How cold last night was: the lowest of the hours before now since evening (world.js tempAt). */
  nightLow() {
    const w = this.E.world; if (this.nlT && Math.abs(w.now - this.nlT) < 60e3) return this.nl;
    let m = 99; for (let k = 0; k < 16; k++) m = Math.min(m, PW.tempAt(w.region, w.now - k * 3600e3, w.seed));
    this.nlT = w.now; return (this.nl = m);
  }
  /* Insects drawn to light and flowers: on a mild night two or three moths at every lamp, window and fire,
   * looping round it - pale, lit by the lamp itself; on a warm day bees going from flower to flower in the grass, a
   * curving flight and a hover at each. Small, and only where the thing that draws them is. */
  insects(LS) {
    const E = this.E, w = E.world, g = E.g, temp = PW.tempAt ? PW.tempAt(w.region, w.now, w.seed) : 15, wet = ["rain", "storm", "snow"].includes(w.weather);
    const fl = E.visFlowers || []; E.visFlowers = [];
    if (wet || (PW.off && PW.off.has("insects"))) return;
    if (LS.night > 0.4 && temp > 6) {
      g.fillStyle = PW.lampLitCss([236, 228, 206], LS); let n = 0;
      for (const [lx, ly, , rad, a] of E.lights) { if ((rad || 0) < 9 || (a ?? 1) < 0.3 || n > 40 || !E.nearLight(lx, ly)) continue;   // (only round near lights)
        // (each moth its own: flying with its back turned to the light, it is held in an orbit round it that keeps breaking -
        // stalls, loops, dives - Fabian et al. 2024, filming moths at lamps; a jinking random walk on top)
        const M = this.moths || (this.moths = new Map()), dt = Math.min(0.1, E.dtLast || 1 / 30);
        for (let k = 0; k < 3; k++) { const key = Math.round(lx) * 131 + Math.round(ly) * 7 + k; let m = M.get(key);
          if (!m) M.set(key, (m = { x: lx + (k - 1) * 4, y: ly - 3, vx: (k - 1) * 6, vy: 0, seen: 0 }));
          m.seen = this.t; m.x += lx - (m.lx ?? lx); m.y += ly - (m.ly ?? ly); m.lx = lx; m.ly = ly;   // (it goes with its lamp as the lamp scrolls)
          const dx = m.x - lx, dy = m.y - ly, d = Math.hypot(dx, dy) || 1, tx = -dy / d, ty = dx / d;   // (the tangent: its back to the light keeps it turning)
          m.vx += (tx * 30 - dx * 1.2 + (Math.random() - 0.5) * 220) * dt - m.vx * 1.5 * dt; m.vy += (ty * 30 - dy * 1.6 + (Math.random() - 0.5) * 220) * dt - m.vy * 1.5 * dt;
          m.x += m.vx * dt; m.y += m.vy * dt; g.fillRect(Math.round(m.x), Math.round(m.y), 1, 1); n++; } }
      if (this.moths && this.moths.size > 200) for (const [k2, m] of this.moths) if (this.t - m.seen > 5) this.moths.delete(k2);
    }
    if (LS.night < 0.3 && temp > 12 && (w.land.bloom > 0 || w.land.leaf >= 0.9) && fl.length) {
      const B = this.bees || (this.bees = []), pts = [];
      for (const [c, x] of fl) for (let j = 0; j < c.flowers.length; j += 4) { const fy = c.flowers[j + 1], sx = E.groundX(x + c.flowers[j], fy); if (sx > 4 && sx < W - 4) pts.push([sx, fy]); }
      if (!pts.length) return;
      while (B.length < Math.min(5, Math.floor(pts.length / 10))) B.push({ x: pts[0][0], y: pts[0][1] - 2, to: null, hov: 0 });
      const dt = this.dt || 1 / 30;
      for (const b of B) {
        if (!b.to || (b.hov -= dt) < -3) { const p = pts[Math.floor(Math.random() * pts.length)]; b.to = [p[0], p[1] - 1]; b.hov = 1.5 + Math.random() * 2; b.fly = 0; }
        const dx = b.to[0] - b.x, dy = b.to[1] - b.y, d = Math.hypot(dx, dy);
        if (d > 1) { b.fly += dt; const sp = Math.min(d, 26 * dt); b.x += dx / d * sp + Math.sin(b.fly * 9) * 0.4;
          b.y += dy / d * sp + Math.cos(b.fly * 7) * 0.4 - Math.sin(Math.min(1, b.fly) * Math.PI) * 0.3; b.hov = Math.max(b.hov, 0.01); }
        const left = E.lightLeft(Math.round(b.x), Math.round(b.y), 1, LS);   // (in a tree's shadow, the shade's light: not a fleck of sun)
        g.fillStyle = PW.litCss([236, 196, 60], LS, 1, left); g.fillRect(Math.round(b.x), Math.round(b.y), 1, 1); g.fillStyle = PW.litCss([50, 40, 30], LS, 1, left);
        g.fillRect(Math.round(b.x) + 1, Math.round(b.y), 1, 1);
      }
    }
  }
  /* Frost, as it forms and goes (25 Nov: it lay after any night below freezing, on the cobbles of a town's street and
   * beside the path but never on it, still at full on a 2-degree afternoon). Hoar frost is water vapour freezing onto a
   * surface colder than 0 degrees; a surface falls below the air by radiating its warmth to the sky, by about 4 degrees
   * under a clear still sky and hardly at all under cloud or in wind and rain. So it forms on clear nights with the air near
   * freezing, not on every cold one. It forms on what loses warmth fast and is cut off from the ground's - grass, leaves,
   * wood - less on bare trodden earth, and hardly on paving and stone, which hold the ground's warmth. It goes with the sun
   * that reaches it (an hour or so of morning sun) and, in the shade, as the air warms above freezing (a couple of
   * degree-hours); on a day that stays below freezing it lies in the shade all day. Rain since washes it off. An event can
   * lay it (frostForce: a hoarfrost dawn; set each frame it holds, 0..1) and make it glitter (frostGlitter). */
  frost(LS) {
    // (frost glitters wherever the sun is low and shining on it - a wonder of the rules, not only of a hoarfrost dawn's)
    const E = this.E, w = E.world, g = E.g, force = this.frostForce || 0, elg = w.sun()[0], glit = Math.max(this.frostGlitter || 0, elg > 0 && elg < 15 && w.weather === "clear" ? 0.5 : 0); this.frostForce = 0; this.frostGlitter = 0;
    if (this.snow > 0.3 || (PW.off && PW.off.has("frost")) || !PW.tempAt) return;
    const F0 = this.frostState(), k = Math.max(force, F0.formed); if (k <= 0.05) return;
    const sparks = [];
    const sd = this.shadowDir(LS), cam = w.camX, P0 = PW.GROUND_Y0, gb = E.gbAsk ? E.gbAsk() : null;
    const sunLeft = force ? 1 : F0.sun, shadeLeft = force ? 1 : F0.shade;   // what of it the sun and the warmed air have left, in the sun and in the shade
    // how readily each surface takes it: the road by what it is made of, elsewhere by the G-buffer's material (stone and
    // brick: paving, a street's cobbles, a wall's foot - none; anything glossy - water, ice, glass - none; the rest - grass,
    // earth, wood - takes it)
    const ROAD_TAKE = { dirt: 0.45, leaves: 0.9, moss: 0.8, peat: 0.5, sand: 0.35, ash: 0.3, boardwalk: 1, rails: 0.3, flag: 0, steps: 0, salt: 0, snow: 0 };
    const roadTake = ROAD_TAKE[(PW.REG[w.region] || {}).path] ?? 0.45;
    const take = (sx, y) => { if (y >= P0 && y < P0 + PW.GROUND_ROWS) return roadTake; if (!gb) return 1; const m = gb.m(y * W + sx); return m === 0 ? 1 : 0; };
    // Each world cell's lie and shade kept in a ring per row indexed by its world column, as wetGround's are (a Map keyed
    // by world cell grew by every cell ever walked past: hundreds of thousands after a morning, and the TV fell to 5 fps).
    // At most 160 new and 48 stale cells asked a frame, so no frame waits on the shade.
    const NR = 512, NY = H, R = this.frostR || (this.frostR = { tag: new Int32Array(NR * NY).fill(-2147483648), low: new Float32Array(NR * NY), sh: new Uint8Array(NR * NY), t: new Float32Array(NR * NY) }), t = this.t;
    let fresh = 160, reask = 48;
    const f1 = `rgba(226,234,246,${(0.3 * (1 - 0.4 * LS.night)).toFixed(2)})`, f2 = `rgba(232,238,248,${(0.5 * (1 - 0.4 * LS.night)).toFixed(2)})`;
    const F = E.lakes && E.lakes.field;
    for (let y = G0 + 4; y < H - 1; y++) {
      const sc = E.groundScale(y); let run = -1, rl = 0;
      const flush = (end) => { if (run >= 0 && rl) { g.fillStyle = rl === 2 ? f2 : f1; g.fillRect(run, y, end - run, 1); } run = -1; rl = 0; };
      for (let sx = 0; sx < W; sx += 2) {               // cells two pixels wide, one high, their edges ragged: rime on the grass, not a wash
        const wxp = Math.round(cam + W / 2 + (sx + 1 - W / 2) / sc), wx = Math.floor(wxp / 4), i = y * NR + (wx & (NR - 1));
        if (R.tag[i] !== wx) { R.tag[i] = wx; R.low[i] = PW.fbm2(wx / 9, (y & ~1) / 5, 1407, 2); R.t[i] = -1e9; R.sh[i] = i > 0 ? R.sh[i - 1] : 0; }
        if (t - R.t[i] > 3 + (wx % 7 + 7) % 7 * 0.4 && (R.t[i] < -1e8 ? fresh-- > 0 : reask-- > 0)) { R.sh[i] = sd && E.inShade(sx + 2, y, sd, 0, [0]) > 0.3 ? 1 : 0; R.t[i] = t; }
        const tk = take(sx, y), left = R.sh[i] ? shadeLeft : Math.min(sunLeft, shadeLeft);
        const v = tk <= 0 ? 0 : k * tk * left * (0.7 + 0.5 * R.low[i]) + (hash01(wxp >> 1, y) - 0.5) * 0.35;
        const lv = (F && F.wet(wxp, y - G0 - 3)) || v < 0.3 ? 0 : v > 0.75 ? 2 : 1;   // (never on the water)
        if (lv !== rl) { flush(sx); if (lv) { run = sx; rl = lv; } }
        if (glit && lv === 2) { const hs = hash01(wxp >> 1, y * 3 + 1), per = 4 + 8 * hs, a = Math.pow(Math.max(0, Math.sin(t * 6.283 / per + hs * 40)), 30) * glit;
          if (a > 0.3) sparks.push(sx + (wxp & 1), y, a); }
      }
      flush(W);
    }
    for (let i = 0; i < sparks.length; i += 3) E.emit(sparks[i], sparks[i + 1], 1, 1, [255, 255, 250], sparks[i + 2] * Math.min(1, LS.mult[1] + 0.3));   // sun (or moon) off the ice crystals
  }
  /* The night and the morning that made the frost now, from the world's own weather and temperatures (worked out again
   * once a world minute): formed - how much the night laid (0..1); sun - what of it is left where the sun has reached since
   * sunrise; shade - what is left where it has not (only the air's warmth takes it there). */
  frostState() {
    const w = this.E.world; if (this.fsT && Math.abs(w.now - this.fsT) < 60e3) return this.fs;
    const HR = 3600e3, now = w.now, DROP = { clear: 4, shower: 2.5, fog: 1, overcast: 1, snow: 0.5, rain: 0, storm: 0 };
    // (frost where the surface is below freezing and at or below the air's dew point - the frost point: in dry air a clear
    // cold night leaves none - and dew where it is at its dew point above freezing: climate.js dewAt)
    let formed = 0, at = -1, dew = 0;
    for (let h = 18; h >= 0; h--) {                     // the last eighteen hours, an hour at a time, oldest first
      const t = now - h * HR, el = w.sky.sun(t)[0], wx = w.weatherAt(t), air = PW.tempAt(w.region, t, w.seed, wx === "clear" ? 0.1 : 1);
      if (wx === "rain" || wx === "storm") { formed = 0; dew = 0; continue; }   // (rain melts and washes it)
      if (el > 2) { if (el > 14) dew = 0; continue; }    // (it forms at night and in the dawn; the risen sun dries the dew)
      const surf = air - (DROP[wx] ?? 2), Td = PW.dewAt(w.region, t, w.seed, PW.skyOf(wx)) + 1;
      if (surf < 0 && surf <= Td) { formed = Math.min(1, formed + Math.min(1, -surf / 2) * 0.4); at = t; }
      else if (surf >= 0 && surf <= Td) dew = Math.min(1, dew + 0.35);
    }
    let sunDose = 0, airDH = 0;
    if (formed > 0) for (let t = Math.max(at, now - 12 * HR); t <= now; t += 15 * 60e3) {   // since it last formed: the sun and the warmth that took it
      const el = w.sky.sun(t)[0], wx = w.weatherAt(t), air = PW.tempAt(w.region, t, w.seed);
      if (el > 0) sunDose += Math.sin(el * Math.PI / 180) * (wx === "clear" ? 1 : wx === "shower" ? 0.6 : 0.25) * 0.25;   // (a quarter hour of sun at its height)
      airDH += Math.max(0, air) * 0.25;
    }
    this.fsT = now;
    return (this.fs = { formed, dew, sun: Math.max(0, 1 - sunDose / 0.25), shade: Math.max(0, 1 - airDH / 2.5) });
  }
  /* Sand ripples on the open desert: rows of little crests across the verges, creeping downwind as the air
   * moves - a pixel every half minute or so in a wind (speed vs degree) - lit on the side toward the light. */
  ripples(LS) {
    const E = this.E, w = E.world, g = E.g; if (w.region !== "skyreach" || this.snow > 0.2 || (PW.off && PW.off.has("ripples"))) return;
    const R = PW.seasonReg(w.region, w.scene[1]), lit = (c) => `rgb(${c.map((v, i) => Math.round(Math.min(255, v * LS.mult[i] + LS.haze[i] * 30)))})`;
    const hi = lit(PW.ramp(R.grass, 1.1)), lo = lit(PW.ramp(R.grass, 0.88)), drift = -this.airX * 0.012, cam = w.camX, P0 = PW.GROUND_Y0;
    for (let y = G0 + 6; y < H - 3; y += 3) { if (y >= P0 - 1 && y <= P0 + PW.GROUND_ROWS + 1) continue;   // (not on the road)
      const sc = E.groundScale(y), a = Math.floor((cam + W / 2 - W / 2 / sc + drift) / 13) - 1, b = Math.ceil((cam + W / 2 + W / 2 / sc + drift) / 13) + 1;
      for (let k = a; k <= b; k++) { if (hash01(k, y) < 0.35) continue;
        const wx = k * 13 + Math.floor(hash01(k, y + 7) * 6) - drift, x = E.groundX(wx - cam, y), n = Math.max(2, Math.round(3 * sc));
        g.fillStyle = hi; g.fillRect(x, y, n, 1); g.fillStyle = lo; g.fillRect(x + 1, y + 1, n, 1); } }
  }
  /* Wind across the meadow: bands of brighter grass rolling downwind. */
  grassWaves(LS) {
    if (PW.off && PW.off.has("waves")) return;
    if (this.strength < 0.12) return;
    const w = this.E.world, g = this.E.g, E = this.E, levels = [[], [], [], []], u0 = w.camX + this.airX;
    for (let x = 0; x < W; x++) {                    // the gusts themselves, rippled, moving with the air
      const ga = this.gustAt(x), v = this.strength * ga * ga * (0.55 + 0.45 * Math.pow(Math.max(0, Math.sin((x + u0) * 0.06)), 2));
      const lvl = Math.min(3, Math.floor(v * 4));
      if (lvl > 0) levels[lvl].push(x);
    }
    const c = LS.light.map((v, i) => Math.min(1, v * 0.5 + LS.mult[i] * 0.3));
    levels.forEach((xs, lvl) => {
      if (!lvl || !xs.length) return;
      g.fillStyle = rgb(c, 0.08 * lvl);
      g.beginPath();
      for (const x of xs) { g.rect(x - E.world.camX % 1, G0 + 2, 1, PATH0 - G0 - 2); g.rect(x - E.world.camX % 1, PATH1, 1, H - PATH1); }
      g.fill();
    });
  }
  /* The road after weather: wet and dark, snow whitening it; what stands and stays on it is the ground's (ground.js). */
  road(LS) {
    const w = this.E.world, g = this.E.g, E = this.E;
    if (this.wet > 0.02) {
      E.wetLay(0, PATH0, W, PATH1 - PATH0, Math.round(255 * 0.22 * this.wet));   // the road darker wet: its own colour darkened (engine.wetLay), not a dark wash over it
    }
    // (the snow lying on the verges and the road is the ground's own colour, lit as the ground is: snowLie, engine.js)
    this.wetGround(LS);                              // the ground darker where it is wet, drying unevenly
    this.frost(LS);                                  // rime after a freezing night, going first where the sun reaches
    this.ripples(LS);                                // sand ripples creeping downwind
    this.ground.draw(LS, this);                      // puddles in the road's hollows, everyone's footprints
    if (this.E.lakes) this.E.lakes.surface(LS);       // all the water as one surface: lakes, streams, puddles (lakes.js)
  }

  /* The snow lying on the ground, for the ground's light (engine LS.snowLie; the engine's chiplight.js snowAt lays it into
   * the ground's own colour where it faces the sky, by what each pixel is made of - none on the beach's wet sand, on salt or
   * water): how much at most, in eighths (each step lights the ground's pieces again), and the road's rows, trodden, keeping
   * under two thirds of it. Not on ground with its own fire (Cinderveil's warm field) nor on a salt basin's flats (salt melts
   * it: their ground is not drawn as salt pixel by pixel). Until 6 Dec a pale wash over the lit picture: a lantern's pool,
   * lit from the G-buffer's colour, stopped at its edge, and at night it glowed. */
  snowLie() {
    const L = (PW.LAND && PW.LAND[this.E.world.region]) || {}, k = L.basin === "salt" || (L.heat || 0) > 0.5 ? 0 : Math.round(this.snow * 0.55 * 8) / 8;
    return k > 0 ? { snow: k, snowRow: [PATH0, PATH1, 0.64] } : null;
  }

  /* ---------------------------------------------------------------- snow settling on everything */
  /* A chunk's tops, whitened: every opaque pixel with sky above it, two deep. Made once per chunk. */
  /* Snow building up on what stands in the snow: each piece's top surfaces - roofs, boughs, rails, walls - and
   * how much each can hold (a flat top four pixels, a steep roof one: it slides off); the snow drawn as whole pixels piled
   * above them, a pixel deeper at a time as it settles (life.snow), never faded in. Now and then in a gust a clump drops
   * off a bough (snowDrops) and that place starts again from bare. */
  capSurface(c) {
    if (c.capS) return c.capS;
    const { w, h, rgba } = c, top = new Int16Array(w).fill(-1), cap = new Uint8Array(w), rows = [];   // rows: every surface under open sky in each column
    for (let x = 0; x < w; x++) { let open = true; for (let y = 0; y < h; y++) { const on = rgba[(y * w + x) * 4 + 3] > 0;
        if (on && open && y > 0) rows.push([x, y]); if (on && open && top[x] < 0) top[x] = y; open = !on; } }
    for (let x = 0; x < w; x++) { if (top[x] < 0) continue;
      const l = top[Math.max(0, x - 1)], r = top[Math.min(w - 1, x + 1)], sl = Math.max(Math.abs((l < 0 ? top[x] : l) - top[x]), Math.abs((r < 0 ? top[x] : r) - top[x]));
      cap[x] = sl <= 0 ? 4 : sl <= 1 ? 2 : 1; }
    return (c.capS = { rows, cap, top, cut: new Float32Array(w).fill(-1e9) });
  }
  caps(c, level) {
    // lit as the scene is (it was drawn at full white whatever the hour: a glaring line along every ridge at night), and
    // the first of it a broken dusting, more of the top covered as it settles, never a whole outline at once
    const LS = this.E.lsLast, m = LS && LS.mult ? LS.mult.map((v) => Math.round(Math.min(1.05, v) * 12) / 12) : [1, 1, 1], cover = Math.min(4, Math.ceil(this.snow * 10));
    const S = this.capSurface(c), key = level + "|" + (c.capCutN || 0) + "|" + (c.capCutN && this.t - (c.capCutT || 0) < 200 ? Math.floor(this.t / 25) : 0) + "|" + m + "|" + cover;   // (regrowing: redrawn as it deepens)
    if (c.capK === key) return c.capCv;
    if (!S.rows.length || level <= 0) { c.capK = key; return (c.capCv = null); }
    const { w, h } = c, cv = c.capCv || mkCanvas(w, h), cg = cv.getContext("2d"), img = cg.createImageData(w, h), d = img.data, t = this.t;
    const TOP = [234, 240, 250].map((v, i) => Math.min(250, Math.round(v * m[i]))), BASE = [208, 220, 244].map((v, i) => Math.min(250, Math.round(v * m[i])));   // (its underside in the blue of snow's shade)
    for (const [x, y] of S.rows) {
      if (cover < 4 && PW.hash01(x >> 1, 4177 + (y >> 2)) > cover / 4) continue;
      const dep = Math.min(level, S.cap[x], Math.floor(Math.max(0, t - S.cut[x] - 30) / 25));   // (a bough that has shed starts again, a pixel every half minute or so)
      for (let k = 0; k <= dep; k++) { const yy = y - k + (k ? 0 : 0); if (yy < 0) break; const o = (yy * w + x) * 4;
        const cl = k === 0 && dep > 0 ? BASE : TOP; d[o] = cl[0]; d[o + 1] = cl[1]; d[o + 2] = cl[2]; d[o + 3] = 255; }
    }
    cg.putImageData(img, 0, 0); c.capK = key;
    return (c.capCv = cv);
  }
  snowOn(c, name, x, alpha) {
    if (this.snow < 0.03 || !["mid", "near", "fg"].includes(name)) return;
    const level = Math.min(name === "mid" ? 1 : 4, Math.ceil(this.snow * 4 - 0.2)), cv = this.caps(c, level);   // a pixel deeper as it settles (far off, one pixel at most: detail by distance)
    if (!cv) return;
    const g = this.E.g, ga = g.globalAlpha;
    g.globalAlpha = alpha * (name === "mid" ? 0.85 : 1);
    if (name === "near") this.drawNear(cv, x, c.runs, null, c.rigid); else this.E.blitRuns(cv, c.runs, x);   // (on the near trees it sways with them)
    g.globalAlpha = ga;
    const sh = this.shake || 0;                       // (a gust, or the ground shaken by a giant's footfall: E.quake)
    if (name === "near" && (this.strength * this.gustAt(Math.max(0, Math.min(W, x + c.w / 2))) > 0.4 || sh > 0.3) && Math.random() < (this.dtLast || 1 / 30) * (0.15 * this.snow + 2.5 * sh)) this.snowDrop(c, x);
  }
  /* A clump of snow slipping off a bough in a gust: a few pixels falling, and the bough bare there again. */
  snowDrop(c, x) {
    const S = this.capSurface(c); if (!S.rows.length) return;
    const [cx, cy] = S.rows[Math.floor(Math.random() * S.rows.length)]; if (cy > G0 - 4 || S.cap[cx] < 2) return;
    for (let k = -2; k <= 2; k++) if (cx + k >= 0 && cx + k < c.w) S.cut[cx + k] = this.t;
    c.capCutN = (c.capCutN || 0) + 1; c.capCutT = this.t;
    (this.drops || (this.drops = [])).push(...[0, 1, 2, 3, 4].map((k) => ({ x: x + cx + k - 2, y: cy - (k & 1), vy: 0, vx: (Math.random() - 0.5) * 6, stop: G0 + 4 + Math.random() * 6 })));
  }
  drawDrops(LS) {
    if (!this.drops || !this.drops.length) return;
    const g = this.E.g, dt = this.dtLast || 1 / 30; g.fillStyle = `rgb(${[244, 248, 255].map((v, i) => Math.round(Math.min(255, v * LS.mult[i])))})`;
    for (const p of this.drops) { p.vy += 140 * dt; p.y += p.vy * dt; p.x += (p.vx - this.airAt(Math.max(0, Math.min(W, p.x))) * 0.3) * dt;
      if (p.y < p.stop) g.fillRect(Math.round(p.x), Math.round(p.y), 1, 1); }
    this.drops = this.drops.filter((p) => p.y < p.stop);
  }

  /* ---------------------------------------------------------------- shadows and rim light */
  /* Where shadows fall: away from the sun (or a bright moon), longer as it gets lower. */
  shadowDir(LS) { return this.E.shadowDir(LS); }   // (the light's own geometry: the stage's, stage.js)

  /* (Shadows - of the sun, the moon, a lamp - are the one shadow's and the light's now: shadow.js, light.js.) */
  /* Golden hour: a line of warm light along the edge that faces the sun. */
  rim(key, src, x0, top, flip, LS) {
    if (LS.gold < 0.15) return;
    const w = this.E.world, side = w.sun()[1] < 180 ? -1 : 1, E = this.E;
    const cv = E.rimCanvas(key, src, flip, side);
    E.g.globalAlpha = LS.gold * 0.85;
    E.g.drawImage(cv, E.snap(x0), top);
    E.g.globalAlpha = 1;
  }

  /* ---------------------------------------------------------------- the effects pass (960-space) */
  /* Stars twinkling gently: one in four, each in its own slow time, now and then brightening for a
   * moment and settling again; never all at once. With music playing, the treble makes the glints a little
   * brighter and more frequent. The stars are the sky's (sky.js stars(): same hash, drifting with the hour). */
  twinkle(LS) {
    const w = this.E.world, A = this.listen;
    if (LS.night < 0.3 || w.weather !== "clear") return;
    if (!this.stars) {
      this.stars = [];
      for (let y = 0; y < HORIZON; y++) for (let x = 0; x < W * 2; x++)
        if (hash2(x, y, 9091) > 0.9935 && hash2(x, y, 9094) <= 0.93 && hash2(x, y, 9095) < 0.25) this.stars.push([x, y, 2.5 + 5 * hash2(x, y, 9096), 6.28 * hash2(x, y, 9097)]);
    }
    const g = this.E.g, off = Math.trunc(w.hour() * 6) % W, k = (LS.night - 0.3) / 0.7, tr = A.active ? Math.min(1, A.treble * 4) : 0;
    for (const [sx, y, per, ph] of this.stars) {
      const x = sx - off; if (x < 0 || x >= W) continue;
      const v = Math.sin(this.t * 6.283 / per + ph), a = Math.pow(Math.max(0, v), 8 - 4 * tr) * k * (0.5 + 0.3 * tr);
      if (a < 0.04) continue;
      g.fillStyle = `rgba(255,252,240,${a.toFixed(2)})`; g.fillRect(x, y, 1, 1);
      if (a > 0.35) { g.fillStyle = `rgba(255,252,240,${(a * 0.3).toFixed(2)})`; g.fillRect(x - 1, y, 3, 1); g.fillRect(x, y - 1, 1, 3); }   // a moment's tiny cross
    }
  }
  fx(LS) {
    const E = this.E, g = E.g, A = this.listen, w = E.world;
    // (pools of light on the road are now the ground layer's own pixel lighting, engine.pixelLight, by distance)
  }
}

Object.assign(PW, { Life, WATCH });
})(typeof self !== "undefined" ? self : this);
