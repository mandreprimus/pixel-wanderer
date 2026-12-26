/* Pixel Wanderer: its frame - the engine's stage (stage.js, PX.Stage) filled with this world's content: the countries'
 * layers and crossings, the ponds, the sea and the beaches, the travelers, critters and catalog, the vistas, the dragon and
 * the colossus, the clock in the world (docs/ARCHITECTURE.md says how a frame is made; engine/ENGINE.md where the line runs).
 *
 * Each frame: sky -> clouds -> seven parallax layers (pre-built chunks, lit on the chip: chiplight.js, with
 * glowing pixels left unlit) -> creatures and travelers -> foreground, every colour carrying the
 * contrast grade for fog and rain; then the effects (glows, weather, particles) at twice the art's resolution.
 *
 * The art is 480x270 and every art pixel stays a whole block on screen. The canvas is the art
 * times SCALE, which lets the layers move in steps of 1/SCALE of an art pixel: the Python version
 * moved whole art pixels (8 screen pixels on the TV), which read as a judder at walking pace. */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, HORIZON, G0, LAYERS, PAR, DEPTH, REG, HW, HH, WEATHER_CLOUDS, lerp, v3, sc3, clip3, clamp } = PW;
const TRANS_EDGE = PW.TRANS_EDGE || 60;          // world.js: where a new country's edge starts
const { FEET_Y } = PW;   // (gen.js: the shared rows)
const { REC, CW, mkCanvas, css, q, w32, grade, lightKey, dirKey } = PW.STAGE_KIT;   // (the stage's own: stage.js)
/* Blossom drifts in spring; the same meadows shed pollen in summer and leaves in autumn. */
// what is in the air by season: blossom in spring; fireflies only in summer (in winter they were a fault: one physics) -
// out of it a fen keeps its own light after dark, the marsh lights (wisps), and elsewhere nothing
// (from the air and the plants, climate.js: fireflies on a warm evening, petals while the blossom is out, leaves as they
// fall, pollen and seed in the summer's full leaf; out of it a fen keeps its own light after dark)
const seasonal = (kind, w) => { const L = w.land, T = w.temp;
  if (kind === "fireflies") return T >= 11 && !["rain", "storm", "snow"].includes(w.weather) ? kind : PW.soilOf(w.region) === "fen" ? "wisps" : null;
  if (kind !== "petals") return kind;
  // (a warm summer night in the meadows and orchards: their fireflies, as over every June field - each country's own light
  // after dark)
  const hr = w.hour ? w.hour() : 12; if (PW.isMeadow(w.region) && (hr >= 21.5 || hr < 3.5) && L.leaf >= 0.9 && T >= 12 && !["rain", "storm", "snow"].includes(w.weather)) return "fireflies";
  return L.leaf >= 0.9 && T >= 12 ? "dust" : null; };
// The countries with open water lying on a plane (engine.drawSea): in which layer it lies (drawn behind that layer's own
// pieces), its rows, how fast each row moves with the camera (the sea recedes to its horizon like the ground; a mere lies
// in its layer, at that layer's pace), its body's colour, how much of the sky it holds far and near, how the wind roughens it.
/* The sea alongside a coast (land.js): its colour its own water's (materials.js PX.waterBody), the wind's hold on it (ruffle) by its depth: a wave needs depth to grow. Still water
 * inland - a marsh's pools, a salt flat's film - is the receding land's own: landscape.js, S.mere. */
function planeOf(rg) {
  if (!(PW.LANDSCAPE[rg] || {}).sea) return null;
  return { layer: "far", top: () => Math.round(H * 0.60), bot: () => G0 + 24, mat: "seawater", body: () => PW.waterBody("seawater", [255, 255, 255]), ruffle: 1, fish: true, tidal: true, swell: { length: 32, amplitude: 0.14, angle: 0.28 },
    rate: (E, y, top) => y < G0 + 2 ? PAR.near * (y - top + 0.5) / (G0 + 2 - top) : E.groundPar(y), depth: (E, y, top) => y < G0 + 2 ? PAR.near * (y - top + 0.5) / (G0 + 2 - top) : E.groundPar(y) };
}
const PLANES = PW.ENGINE_PLANES = new Proxy({}, { get: (o, rg) => (rg in o ? o[rg] : (o[rg] = typeof rg === "string" ? planeOf(rg) : undefined)) });   // (by country)

const AURORA = { step: 0.5, ease: 6 };   // the northern lights: seconds from one working out of them to the next (drawAurora), and how long they take to come
const TOWN_POWER = 2500;   // the lamps of a city's street in view, their reach squared (m2) and summed: light.js power
class Engine extends PW.Stage {
  constructor(canvas, world, opts = {}) {
    super(canvas, world, opts);
    this.lakes = new PW.Lakes(this); this.water = this.lakes;   // the ponds (lakes.js): the stage's water
    this.charFrames = PW.allCharFrames();
    this.critterImgs = {}; this.critters = []; this.critterLeft = 5;
    this.dragon = null; this.colossus = null;
    this.pieceAssets = null;
    this.events = new PW.Events(this);
    this.life = new PW.Life(this, opts.analyser, opts.playing); this.env = this.life;   // the air near the ground (life.js): the stage's env
  }
  /* ---------------------------------------------------------------- the stage's hooks (stage.js), in the frame's order */
  /* A carried lantern's reach: its lit glass (2 by 3 px, drawn with the party) as a lantern's flame behind glass, by the rule
   * for all that glows (emit.js) - the leader's lantern its ~100 lm. */
  lanternReach(feet) { const C = PW.CAM; return PW.fillReach(2, 3, [255, 214, 120], C.dist(this.zOf("ground", feet)) / C.F, 1, "lantern"); }
  beginFrame(dtReal, dtWorld) {
    const w = this.world;
    // what lies just ahead of the travelers, for the small moments that need a place (world.updatePiece)
    const fw = (w.facing || 1) < 0 ? -1 : 1, ahead = w.anchor + 10 * fw;   // (the way they face: a player may walk west)
    w.streamAhead = (fw > 0 ? PW.streamsIn(w.region, w.seed, ahead, ahead + 30)[0] : PW.streamsIn(w.region, w.seed, ahead - 30, ahead).pop()) ?? null;
    w.lakeAhead = !w.prev && !!this.lakes.at(w.scene, W * 0.42 + 34);
    PX.motionSteps(dtWorld, (dt, n) => w.update(dtReal / n, dt));
    this.prefetchCrossing();
  }
  lightBegin(dtReal, dtWorld) {
    const w = this.world;
    const [sel, saz] = w.sun(), moon = this.moonNow = w.sky.moon(w.now), rose = this.roseNow = w.sky.rose(w.now);
    // every moon in the sky, as drawn and as a light (clock.js moonList: the rose moon too, and what a catalog moment does to them)
    const moons = this.moonsNow = PW.moonList(moon, rose, "twin" in w.events, this.events.sky);
    const morning = this.morning = w.date().getHours() < 12;
    const dayp = PW.dayParams(w.now, w.seed);
    this.dayp = dayp;
    // the air now (climate.js airState: its humidity and wind kept for half a world minute, as the temperature is)
    const airOf = (region) => { const q = Math.floor(w.now / 30e3), c = this.clK || (this.clK = {}); if (c.q !== q || c.r !== region || c.wx !== w.weather) {
      const sky = w.skyAt || PW.skyOf(w.weather), T = PW.tempAt(region, w.now, w.seed, w.weather === "clear" ? 0.1 : 1);
      Object.assign(c, { q, r: region, wx: w.weather, cl: { rh: PW.relHumidity(T, PW.dewAt(region, w.now, w.seed, sky)), wind: PW.windAt(region, w.now, w.seed, sky) } }); }
      return PW.airState(region, c.r === region ? c.cl : null, sel, w.weather, PW.REG[region] && PW.REG[region].canopy ? 1 : 0, region === w.region ? w.ash || 0 : 0); };
    // (the ash an eruption put into the air settles out: half of it in about twenty minutes - and stays in its country)
    if (w.ash) { w.ash *= Math.exp(-dtWorld / 1800); if (w.ash < 0.005 || w.prev) w.ash = 0; }
    // a vent in view last frame (drawLayer): its glow in the air over it lights the land from the dome (eased: a vent coming
    // into view brightens the night over a few seconds, as the eye finds it)
    this.ventGlow = (this.ventGlow || 0) + (Math.min(1, this.ventNow || 0) - (this.ventGlow || 0)) * Math.min(1, dtReal * 0.5); this.ventNow = 0;
    // the lamps about us, thrown back by the cloud over them: as many as a city's street has, all of it (over some twenty seconds: a town's light is seen on the cloud before the town is come to)
    this.townGlow = (this.townGlow || 0) + (Math.min(1, (this.lamps.power || 0) / TOWN_POWER) - (this.townGlow || 0)) * Math.min(1, dtReal * 0.05);
    const land = PW.seasonReg(w.region, w.scene[1]), white = land.snow ? 1 : this.life.snow, air0 = airOf(w.region), airX = Object.assign({ sunAz: saz, ground: land.grass, cover: Math.round(8 * this.clouds.sheets.reduce((a, s) => a + s.cov * s.vis, 0)) / 8 }, air0, "aurora" in w.events ? { aurora: 10 ** (Math.round(16 * Math.log10(w.auroraNow().lux)) / 16) } : {}, this.ventGlow > 0.02 ? { glow: Math.round(this.ventGlow * 16) / 16 } : {}, this.townGlow > 0.03 ? { town: Math.round(this.townGlow * 16) / 16 } : {}, white > 0.05 ? { snow: Math.round(white * 8) / 8 } : {});   // (snow: how much of the ground it covers, which sends the light back up)
    const LS = PW.lightState(w.region, sel, w.weather, dayp, morning, moons, 0, w.weatherMix(), airX);
    this.fx.stormStep(dtWorld,w.weather === "storm");
    if (this.fx.flash) {
      for (let i=0;i<3;i++) LS.src.Hu[i] += this.fx.flash * [.35,.4,.55][i];
    }
    LS.wet = Math.round(this.life.wet * 4) / 4;
    LS.rainTilt = LS.wet ? Math.round(this.life.rainTilt * 4) / 4 : 0;   // the slant it came on (the light's: which faces are wet)
    LS.dry = LS.wet && !this.life.raining && LS.sunL ? Math.round((1 - this.life.wet) * LS.sunL.k * (1 - (LS.night || 0)) * 8) / 8 : 0;   // drying sun-first
    const rime = this.life.rimeLie(); LS.standLie = this.life.snowStands() || rime;   // the snow on what stands, else the night's rime
    LS.snowLie = this.life.snowLie() || this.life.groundRime(rime);   // the snow lying on the ground, else its rime: in its own colour (life.snowLie)
    LS.asleep = this.life.asleep();                      // how many have gone to bed
    LS.iceUnder = this.life.iceUnder();                  // and what lies on open ice
    this.lsLast = LS;
    this.sdFrame = this.shadowDir(LS); this.profBudget = 3;   // the sun's shadow this frame, for every shadow on the ground (groundShadow)
    // the scene's colour keys (lighting.js harmonize): the light (horizon), the land (the region's foliage), the shadow (sky overhead)
    if (PW.csK && !(PW.off && PW.off.has("colourscript"))) {   // off unless chosen (subtle)
      const hue = (c) => { const [r, g, b] = c.map((v) => v * 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx === mn) return 0;
        const h = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
        return Math.round((h * 60 + 360) % 360 / 10) * 10; };
      const sr = PW.seasonReg(w.region, w.scene[1]), land = (sr.fol && sr.fol[0]) || sr.grass || [120, 160, 90];
      LS.keys = { hues: [hue(LS.horizon), hue(land.map((v) => v / 255)), hue(LS.top)], shadow: hue(LS.top), k: PW.csK ?? 0.5 };
    }
    return LS;
  }
  lightBlend(LS) {
    const w = this.world, [sel] = w.sun();
    if (w.prev && w.fade < 1) {                         // blend toward the new region's palette
      const P = PW.lightState(w.prev[0], sel, w.weather, this.dayp, this.morning, this.moonsNow, 0, w.weatherMix(), PW.airState(w.prev[0], null, sel, w.weather, PW.REG[w.prev[0]] && PW.REG[w.prev[0]].canopy ? 1 : 0));
      for (const k of ["top", "mid", "bot", "mult", "haze", "horizon"]) LS[k] = v3(P[k], LS[k], w.fade);
      for (const k of ["D", "Hu", "Hd", "Hx", "Hz", "Hb"]) LS.src[k] = v3(P.src[k], LS.src[k], w.fade);
      LS.beta = P.beta + (LS.beta - P.beta) * w.fade; LS.hazeK = 1 - Math.exp(-LS.beta);
    }
  }
  lightSet(LS, dtWorld) { PX.motionSteps(dtWorld, dt => this.life.update(dt, LS)); this.life.dt = dtWorld; this.life.surfaced = false; }   // (the ground's surface drawn once this frame: life.surface)
  drawSky(LS) {
    const g = this.g, w = this.world;
    this.updateSky(LS, w.sun(), this.moonNow, this.roseNow);
    this.low();
    if (!PW.off || !PW.off.has("sky")) g.drawImage(this.sky, 0, 0);
    if (!PW.off || !PW.off.has("aurora")) this.drawAurora(this.dtLast || 0);
    if (this.life && (!PW.off || !PW.off.has("twinkle"))) this.life.twinkle(LS);   // over the sky, under the clouds and the land
  }
  drawAir(LS, dtWorld) {
    this.events.update(dtWorld);
    this.events.draw("space", LS, dtWorld); this.flushGlows();   // what is beyond the air (a comet): behind the clouds
    if (!PW.off || !PW.off.has("clouds")) this.drawClouds(LS, dtWorld);
    this.events.draw("sky", LS, dtWorld); this.flushGlows();
  }
  beforeLayers() {
    const w = this.world;
    this.beachGap = this.beachOpen();
    if (w.vistaPlaces && !this.events.active.some((a) => a.c && a.c.id === "vista")) {   // a vista's place coming near: open it
      // begun well ahead (VISTA.lead), so all of it comes in from the right; not where the region ends before it has gone by
      const u0 = w.camX * PAR.near, lead = PW.VISTA.lead, sp = w.vistaPlaces(u0 - 200, u0 + W + 120 + lead).find((v) => v.a - u0 <= W + 60 + lead && v.b - u0 > -20 && v.key !== this.vistaDone);
      if (sp) { this.vistaDone = sp.key; if (w.vistaOpens(sp)) { this.pendingVista = sp; this.events.force("vista"); } }
    }                 // (a vista's clearing and a beach's bay are in the land's own data: regions.js openingsOf)
  }
  recedes() { return true; }
  drawLayerNow(name, LS, dtWorld) {
    const w = this.world;
    if (name === "ground") this.gather();               // (all that stands by the road, in one order: standAll, in layerAfter)
    if (w.prev) this.drawWalkIn(name, LS);   // a new country coming in from the right
    else this.drawLayer(w.scene, name, 1, LS, true);
    if (name === "far") { this.drawBig(LS, dtWorld); this.events.draw("far", LS, dtWorld); }
    if (name === "skyfar") this.events.draw("skyfar", LS, dtWorld);   // (a vista: after the sky's islands at 2.4 km - nearly all of it stands nearer; drawn after the far layer, Skyreach's islands and their falls hung in front of its peaks: m12)
    // (the open shore's sea is the far layer's plane itself, showing where the land is cut away: drawn a second time over
    // the gap it hid the middle layer's fading edge, a straight line down the sea)
    if (name === "water" && this.beachGap) {
      // what is out on the sea (catalog-sea.js) drawn again on the open sea of a beach, which covers the far layer's
      const gg = this.g, [ga, gb2] = this.beachGap;
      for (const a of this.events.active) if (a.c && a.c.drawSea) { gg.save(); gg.beginPath();
        gg.rect(Math.max(0, ga - 40), 0, Math.min(W, gb2 + 40) - Math.max(0, ga - 40), H); gg.clip();
        try { a.c.drawSea(a, this, LS); } finally { gg.restore(); } } }
  }
  layerAfter(name, LS, dtWorld) {
    const w = this.world, g = this.g;
    this.life.after(name, LS);
    this.mark("after-" + name);
    if (name === "near") this.events.draw("back", LS, dtWorld);
    if (name === "ground") { if (this.beachGap) this.drawSurf(LS); this.cloudDiscs(LS); this.spawnCritters(dtWorld);
      if (PW.inTown && PW.inTown(w) && !this.events.active.some((a) => a.c && a.c.id === "townsfolk")) this.events.force("townsfolk");
      this.events.draw("road", LS, dtWorld); this.drawActors(LS); this.events.draw("ground", LS, dtWorld); this.standAll();
      if (this.life.air && !(PW.off && PW.off.has("air"))) { this.life.air.draw(g, LS); } this.shafts.draw(LS);
      this.mark("actors");   // (the shafts behind the grass in front, as the air there is)
    }
  }
  afterGround(LS) { if (PW.ui && PW.ui.drawWorld) { this.low(); PW.ui.drawWorld(this.g, LS); } }   // the clock, in the world, behind the foreground - after the ground's shadows are lit in, so none falls over it
  // the clock's digits over the tallest grass (its feet stay in it), once every pass that lays the picture again from the
  // G-buffer is done - the lamps', a second moon's, the air's: the clock is writing, not a surface the G-buffer knows, and
  // laid over it they put back the grass beneath (on a night with the rose moon up the time all but vanished)
  windStrength() { return this.life ? this.life.strength || 0 : 0; }   // (how hard the wind blows now, for the water's ruffle: water.js)
  afterLight() { if (PW.ui && PW.ui.drawWorldTop) { this.low(); PW.ui.drawWorldTop(this.g); } }
  effects() {
    const w = this.world;
    for (const k of Object.keys(w.events)) {
      if (k === "_new_shooting") { this.fx.shootingStar(w.shower()); delete w.events[k]; }
      else if (k === "_new_birds") { this.fx.flock(); delete w.events[k]; }
    }
  }
  envFx(LS) { if (!PW.off || !PW.off.has("lifefx")) this.life.fx(LS); }
  fxUpdate(LS, dtWorld) {
    const w = this.world, [sel] = w.sun(), flux = w.precipitation(this.events.mods?.forceRain);
    PX.motionSteps(dtWorld, dt => this.fx.update(dt, w.weather, 1, w.wind, seasonal(REG[w.region].particles, w), LS.night, new Set(Object.keys(w.events)), w.speed,
      Object.assign({}, this.events.mods, { flux, fauna: { fly: sel > 6 && w.temp >= 12 && !w.night && !PW.seasonReg(w.region, w.scene[1]).snow && ["clear", "overcast"].includes(w.weather) && this.life.strength < 0.6 && !["saltglass", "cinderveil", "frostspire"].includes(w.region),
        bats: sel < -1 && sel > -12 && w.weather !== "rain" && w.weather !== "storm" && w.date().getHours() > 12 }, gust: this.life.gust, airAt: (x) => this.life.airAt(x), airAt3: (x, z, h) => this.life.airAt3(x, z, h), airV3: (x, z, h) => this.life.airV3(x, z, h), landed: (x, y, z, speed) => this.dropLands(x, y, z, speed), spatter: (x, y) => this.rainHits(x, y), gustAt: (x, z, h) => this.life.gustAt(x, z, h), strength: this.life.strength, settle: (x, y, col) => this.settleAt(x, y, col), shed: () => this.shed(), shedAmount: () => this.shedAmount(), drips: flux.rain > 0 || flux.snow > 0 ? 0 : this.life.wet, dripAt: () => this.dripAt(), wetAt: (x, y) => this.wetAt(x, y), current: this.lakes?.field?.current || 0, canopy: !!LS.canopy, pulse: this.life.listen.active ? this.life.listen.pulse : 0, beat: this.life.listen.active && this.life.listen.beat })));
  }
  alive(o, x, p, LS) { PW.alive(this, o, x, p, LS); }   // (someone or something living on the land: alive.js)
  effectsAfter(LS, dtWorld) { this.events.draw("fx", LS, dtWorld); }
  /* inside drawLayer (stage.js) */
  layerUnder(scene, name, alpha, LS) {
    if (name === "ground") this.lakes.draw(scene, alpha, LS);   // lakes.js
    { const pp = PLANES[scene[0]]; if (pp && pp.layer === name && !(PW.off && PW.off.has("planes")) && this.planeOf(scene[0])) {   // open water lying in this layer: behind its pieces
      const r0 = this.drawSpan || [0, W], ga = this.g.globalAlpha; this.g.globalAlpha = alpha; this.drawSea(LS, [r0[0] + 40, r0[1] - 40], scene[0]); this.g.globalAlpha = ga; } }
  }
  glides(name) { return (name === "far" || name === "skyfar") && !!(PW.settings && PW.settings.smooth); }   // the farthest layers glide (setting)
  // the foreground grass comes in wind poses, each built whole (life.js picks one); until the wanted
  // pose has arrived, the nearest one built stands in
  /* The sky at sunrise and sunset (spectacular ones): what makes one is high cloud catching
   * the sun from below the horizon - a veil of cirrus or a mackerel field lit red and gold over the dark land. While the sun
   * is low (from 4 degrees under the horizon to 9 over it) a clear sky is two and a half times as likely to hold them (the
   * day's draw, its own the rest of the day: stage.js CloudField.setWeather). */
  // And over a view (a vista in sight: world.vistaMid), a painter's sky: a few great masses banked over the far land
  // (stage.js CloudField lean.grand).
  // A view seen in the low sun its painting faces (regions.js VISTA.sky: the castle at sunrise, the glass city at sunset):
  // Bierstadt's sky - the masses banked toward the sun and lit from it, the high cloud more likely still (glow).
  /* How high the land's skyline stands under a place across the view, in rows: fair-weather clouds form over the higher ground (stage.js CloudField.rises). */
  skylineAt(x) { const w = this.world; return -PW.landRowAt(w.region, w.seed, w.camXf + W / 2 + (x - W / 2) / 0.105, 0.105); }
  /* The air aloft, asked each half minute (climate.js airColumn): none where the weather is pinned, for then nothing is to come. */
  airAloft() { const w = this.world; if (w.pins.weather || w.game) return null; const q = w.region + Math.floor(w.now / 30e3), m = this.colK || (this.colK = {}); if (m.q !== q) { m.q = q; m.c = PW.airColumn(w.region, w.now, w.seed, w.weatherLean || null); m.t = w.now; }
    return Object.assign({}, m.c, { ahead: m.c.ahead - (w.now - m.t) / 1000 }); }
  skyLean() { const w = this.world, [el, az] = w.sun ? w.sun() : [30, 180], low = w.weather === "clear" && el > -4 && el < 9, grand = w.weather === "clear" && w.vistaMid != null;
    const glow = low && grand && (PW.VISTA.sky[w.vistaKind] || {}).faces === (az < 180 ? "dawn" : "dusk"), side = glow ? (az < 180 ? -1 : 1) : 0;
    return low || grand ? { key: (low ? "low" : "") + (grand ? "grand" : "") + (glow ? "glow" + side : ""), sheetK: glow ? 4 : low ? 2.5 : 1, grand, side } : null; }
  pieceName(name) { return name === "fg" ? "fg@" + this.life.fgPose : name; }
  pieceArgs(scene, key, name, lname, k) { return [scene[0], key.split("|")[1], lname, k, CW, this.world.seed, name === "far" ? this.world.stones : 0, this.opensOf(scene, name, k).list, this.opensOf(scene, name, k).border]; }   // (the land this piece is held to: key; the vistas opening it)
  standIn(scene, name, k, key, args, ok = null) {   // ok: what a stand-in must be (its base in: stage.js baseReady)
    if (name !== "fg") return null;
    if (!this.chunks.get(key)) this.request(key, args); let c = null;
    const fit = (q) => q && (!ok || ok(q)) ? q : null;
    for (let d = 1; d < 6 && !c; d++) c = fit(this.chunks.get(this.key(scene, "fg@" + (this.life.fgPose - d), k))) || fit(this.chunks.get(this.key(scene, "fg@" + (this.life.fgPose + d), k)));
    return c || null;
  }
  layerAlpha(name) { const ex = this.events.mods ? this.events.mods.engine : {};
    return name === "near" ? ex.nearAlpha : null; }   // the glass grove turns the near trees to glass
  chunkAnims(list,x,y,LS,h,alpha,flip=false,w=0,gnd=false) {
    // Keep the engine atlas on a stable list across frames.
    if (!list.splitMotion) {
      const moving=[], rest=[];
      for (const a of list)
        (a[0]==="flag" || a[0]==="banner" ? moving : rest).push(a);
      list.splitMotion={moving,rest:moving.length?rest:list};
    }
    const {moving,rest}=list.splitMotion;
    if(rest.length) super.chunkAnims(rest,x,y,LS,h,alpha,flip,w,gnd);
    for(const a of moving) {
      const anchor=a[0]==="flag"?a[6]:a[1], sy=y+a[2];
      let sx=x+(flip?w-1-anchor:anchor);
      if(gnd) sx=this.groundX(sx,sy);
      if(sx>=-32 && sx<W+32) PW.movingParts.draw(this,a,sx,sy,LS,h,alpha,flip);
    }
    this.g.globalAlpha=1;
  }
  drawPiece(c, x, name, key, LS) {
    const g = this.g, ex = this.events.mods ? this.events.mods.engine : {};
    if (name === "skyfar" && ex.flipSkyfar) {          // the inverted islands: the sky band turned over
      g.save(); g.translate(0, H * 0.56); g.scale(1, -1);
      g.drawImage(c.tinted, this.snap(x), 0);
      g.restore(); this.low(); return true;
    }
    if(name==="far" && c.branch){
      const rects=this.life.sway(c,x,PW.PAR[name]);
      if(rects){
        c.tinted.gnote=1;
        this.life.underlay(c.tinted,x,c);
        this.life.drawBoughs(c.tinted,x,0,rects);
        return true;
      }
    }
    if (name === "near") {
      this.life.drawNear(c.tinted, x, c.runs, c);                                   // treetops sway in the wind
      // the light behind the land: a low sun at the golden hour, or a low bright moon by night (a nocturne's cool rim on what
      // faces the moon - Grimshaw, Whistler: the land facing us is lit
      // from behind, so a silhouette is right, and its edge toward the moon is what catches the light)
      const md = LS.raw && LS.raw.moonDir, moonRim = LS.night > 0.6 && md && md.el > 0 && md.el < 60 ? Math.min(1, md.illum * 1.2) * (1 - md.el / 60) : 0;
      const rimK = LS.gold > 0.15 ? LS.gold * 0.55 : moonRim > 0.1 ? moonRim * 0.45 : 0;
      if (rimK > 0 && !(PW.off && PW.off.has("rims"))) {                   // the edges facing that light catch it, swaying with the trees
        const byMoon = !(LS.gold > 0.15), side = (byMoon ? md.az : this.world.sun()[1]) < 180 ? -1 : 1, ga = g.globalAlpha; g.globalAlpha = ga * rimK;
        // (by night the moon's own colour - the rose moon's rose - pale, as moonlight is to the eye)
        if (byMoon) { const D = LS.src.D, m = Math.max(...D) || 1; this.rimTint = D.map((v) => Math.round(150 + 90 * Math.pow(v / m, 0.6))).join(","); } else this.rimTint = null;
        // (the rim moves as what it lies on: on the leaves it sways with them, on a crystal, a wall, a trunk it stands still
        // - one rim swayed whole slid on and off what stands, and their edges flashed)
        if(c.windRects) this.life.drawBoughs(this.rimCanvas("chunk|"+key,c,false,side,null,this.rimTint),x,0,c.windRects);
        else this.blitRuns(this.rimCanvas("chunk|"+key,c,false,side,null,this.rimTint),c.runs,x);
        g.globalAlpha = ga;
      }
      return true;
    }
    if (name === "fg") { this.life.drawFg(c.tinted, x, c.runs); return true; }        // the tall grass leans
    return false;
  }
  groundPiece(c, x, LS) { if (c.flowers) { this.flowersClose(c, x, LS); (this.visFlowers || (this.visFlowers = [])).push([c, x]); } }
  pieceAfter(c, name, x, alpha) { this.life.snowOn(c, name, x, alpha); }
  groundSurface(LS) { if (this.life && !this.life.surfaced) this.life.surface(LS); }
  // the poses either side of the grass's present one, fetched and lit ahead, so a change of pose
  // never waits on a build or a re-tint
  layerAhead(scene, name, k0, k1, light) {
    if (name === "fg" && !(PW.off && PW.off.has("fgposes"))) for (const p of [this.life.fgPose - 1, this.life.fgPose + 1]) for (let k = k0; k <= k1; k++) {
      const key = this.key(scene, "fg@" + p, k), c = this.chunks.get(key);
      if (!c) { this.request(key, [scene[0], scene[1], "fg@" + p, k, CW, this.world.seed, 0]); continue; }
      c.used = this.t;
      if (!c.empty) light(c, k);   // (its base from a builder, not here: the page's frame never waits on it)
    }
  }
  depthMade() {
    PW.stopHidden = (sx) => this.stopHidden(sx);
    PW.standAt = (kind, x) => this.standAt(kind, x);
  }
  cloudShower(c, LS) { this.rainFrom("cloud" + c.seed, c.x + c.m.ox + c.m.w * 0.3, c.m.w * 0.4, c.y + c.m.oy + c.m.h * 0.9, c.Z, 0.75 * (c.vis ?? 1), LS); }
  /* ---------------------------------------------------------------- Pixel Wanderer's own */
  /* The same question for a camera still to come (a signpost or an inn is put up off the right edge, so the
   * depth map cannot see where it will stand). The only things nearer than the path that far up are the foreground
   * layer (fg 1.35: every other layer and every sprite is at or behind the ground's depth there), and they
   * are fixed in the world, so their built pieces say what will cover a screen span [a, b] when the camera is at cam.
   * The share of covered cells, or null while a piece is still being built (asked for here). */
  coverAt(cam, a, b) {
    // The grass is drawn in whole wind poses (life.fgPose, -5..2) and the stop is reached in whatever pose the wind has
    // then, not the one it has now: so the cover is the worst over every pose (a spot near the third flipped with the
    // pose, and a stop foretold clear stood behind the grass). Every pose's piece is asked for; null until all are built.
    const w = this.world, y0 = FEET_Y - 40, y1 = FEET_Y - 14, PAR_FG = PAR.fg, poses = PX.off && PX.off.has("fgposes") ? [0] : [-5, -4, -3, -2, -1, 0, 1, 2];
    const k0 = Math.floor((cam * PAR_FG + a) / CW), k1 = Math.floor((cam * PAR_FG + b) / CW);
    let ready = true;
    for (const p of poses) for (let k = k0; k <= k1; k++) {
      const key = this.key(w.scene, "fg@" + p, k);
      if (!this.chunks.get(key)) { this.request(key, [w.scene[0], w.scene[1], "fg@" + p, k, CW, w.seed, 0]); ready = false; }
    }
    if (!ready) return null;
    let worst = 0;
    for (const p of poses) {
      let n = 0, hid = 0;
      for (let y = y0; y <= y1; y++) for (let sx = Math.floor(a); sx <= Math.floor(b); sx++) {
        n++;
        const lx = Math.floor(cam * PAR_FG + sx), k = Math.floor(lx / CW), c = this.chunks.get(this.key(w.scene, "fg@" + p, k));
        if (!c || c.empty || !c.rgba || y >= c.h) continue;
        if (c.rgba[(y * c.w + lx - k * CW) * 4 + 3] >= 128) hid++;   // (a surface as the G-buffer counts one: chunkSpans)
      }
      if (n && hid / n > worst) worst = hid / n;
    }
    return worst;
  }
  /* Whether something nearer than the path covers a spot on it (screen x, art px): a third or more of the cells
   * around the travellers' height there belong to the foreground. */
  stopHidden(sx, dx0 = -12, dx1 = 12) {
    // asked of the last whole frame's records (what it drew, in order), laid into a box of a buffer of its own just
    // around the spot - not of the frame's G-buffer, which lives on the chip (gbgl.js) and is not read back
    const rec = this.gbLast; if (!rec) return false;
    const y0 = FEET_Y - 40, y1 = FEET_Y - 14, x0 = Math.max(0, Math.floor(sx + dx0)), x1 = Math.min(W - 1, Math.floor(sx + dx1)); if (x1 < x0) return false;   // above the grass tips: only a framing shape reaches up there
    const box = this.gbBox || (this.gbBox = new PX.GBuffer(W, H)); this.buildDepth(0, { x0, x1: x1 + 1, y0, y1: y1 + 1, gb: box, rec });
    const Z = box.Z, GW = W;
    let n = 0, hid = 0;
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      // nearer than the travelers themselves (they stand at the ground's depth at their feet): a tree out on the verge
      // behind the path is nearer than the ground at the row it covers but still behind them, and was counted as hiding
      if (cx < 0 || cx >= GW) continue; n++; if (Z[cy * GW + cx] > this.groundPar(FEET_Y) + 0.05) hid++;
    }
    return n > 0 && hid / n > 0.33;
  }
  /* One row of the sand the great ebb leaves (drawSea): wet sand that holds a sheen of the sky, ripple marks across it,
   * pools and runnels still full - the sky's colour in them - fixed on the sand as it passes at the row's own pace; and
   * along the new waterline the last of the sea, a pale band where it drains off. d: rows below the waterline. */
  ebbRow(d32, y, gy, x0, x1, f, P, top, LS, m, zz, d) {
    const sand = [198, 174, 126], sky = [0, 1, 2].map((i) => (LS.bot[i] * 0.7 + LS.mid[i] * 0.3) * 255), sheen = 0.34 - 0.22 * Math.pow(f, 0.5);
    const tone = (k, s) => { const c = [0, 1, 2].map((i) => Math.min(255, (sand[i] * k * m[i] + zz[i]) * (1 - s) + sky[i] * s));
      return 0xff000000 | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0]); };
    const base = tone(1, sheen), dark = tone(0.8, sheen * 0.6), lite = tone(1.08, sheen * 0.7), pool = tone(0.9, 0.82), edge = tone(1.05, 0.6);
    const off = this.world.camX * P.rate(this, gy, top), sc = 1 / Math.max(0.15, 0.15 + f * 0.85);   // (patterns shrink with distance)
    let rp = 0;
    for (let x = x0; x < x1; x++) {
      const wx = (x + off) * sc, c = d < 2 ? edge                                                 // the draining edge
        : PX.fbm1(wx / 40 + gy * 0.37, 6011, 2) > 0.68 ? pool                                    // pools and runnels
        : (rp = Math.sin(wx / 3.2 + PX.fbm1(wx / 26, 6013 + gy, 2) * 7 + gy * 1.9)) > 0.8 ? dark : rp < -0.85 ? lite : base;   // ripple marks: short ridges, lit and shaded
      d32[y * W + x] = c;
    }
  }
  /* The border the travelers are crossing (landscape.js: a straight line across the land, at every distance the same one): the countries either side and the place
   * along the road it starts from. Kept after the crossing until its farthest end has gone from view. */
  borderNow() {
    const w = this.world, B = this.border;
    if (w.prev) { const at = Math.round(w.transCam); if (!B || B.at !== at || B.to !== w.scene[0]) this.border = { from: w.prev[0], to: w.scene[0], at, scene: w.prev }; }
    else if (B && (B.to !== w.scene[0] || [0, 1, 2].every((b) => (Math.abs(w.camXf - B.at) - 2 * PW.landReach(B.from, b)) * PW.landBand(b).p[0] > 2 * W))) this.border = null;   // (its last mountain gone by, too)
    return this.border;
  }
  /* The country whose ground lies at x along the road (from the camera, the ground's own) on row y, as a scene: near a border whatever stands, floats or is planted there asks that one. */
  landUnder(x, y = FEET_Y) {
    const w = this.world, B = this.borderNow(); if (!B) return w.scene;
    return x < W / 2 + B.at - w.camXf + PW.borderLine(B.at, this.groundScale(y)) / this.groundScale(y) ? w.prev || [B.from, w.scene[1]] : w.scene;
  }
  /* The country left behind, as a scene, while any of its land may still be in view (landmesh.js draws it beside this one's). */
  landBeside() { const B = this.borderNow(); return B && this.world.scene[0] === B.to ? this.world.prev || B.scene : null; }
  borderX(p) { return W / 2 + (this.border.at - this.world.camXf) * p + PW.borderLine(this.border.at, p); }
  /* How a piece of the land lies to that border: 1 clear of it, 0 it runs through or near by, -1 all of the piece beyond it, in the other country. */
  landSide(scene, b, k) {
    const B = this.borderNow(); if (!B || (scene[0] !== B.from && scene[0] !== B.to)) return 1;
    const { p, CW: long } = PW.landBand(b), side = scene[0] === B.from ? -1 : 1, reach = PW.landReach(scene[0], b); let lo = Infinity, hi = -Infinity;   // (as far as what stands by the line may reach over it)
    for (const q of [p[0], p[p.length - 1]]) for (const U of [k * long, (k + 1) * long]) { const s = side * ((U - B.at) * q - PW.borderLine(B.at, q)), near = 300 + reach * q; lo = Math.min(lo, s - near); hi = Math.max(hi, s + near); }
    return hi < 0 ? -1 : lo > 0 ? 1 : 0;
  }
  landBefore(scene, lname, k) { const c = this.border && scene[0] === this.border.from && this.chunks.get(`${scene[0]}|${scene[1]}|${lname}|${k}`); return c && !c.empty ? c : null; }
  /* The vistas whose clearing opens this piece of the near or middle land (regions.js openingsOf builds it into the land):
   * their near-layer spans and whether each is the land itself (regions.js VISTA.within), and a suffix for the piece's key (a piece with a clearing is its own piece). Only the places the
   * world will open (world.vistaOpens). */
  opensOf(scene, name, k) {
    const band = name.startsWith("land@") ? PW.landBand(+name.slice(5)) : null;
    if (band && this.landSide(scene, +name.slice(5), k) === 0) { const B = this.border, own = scene[0] === B.from ? [B.to, B.at, -1] : [B.from, B.at, 1], V = this.viewsOf(scene, name, k, band); return { list: V.list, sfx: V.sfx + "~b" + own.join(","), border: own }; }
    return this.viewsOf(scene, name, k, band);
  }
  /* The views alone, a border or none; for a piece of the land, all that reach any mountain with a part of it here (PW.landReach): each piece it crosses decides alike whether it stands. */
  viewsOf(scene, name, k, band) {
    const none = { list: null, sfx: "" }, w = this.world;
    if ((name !== "near" && name !== "ground" && !band) || scene[0] !== w.region || !w.vistaPlaces) return none;   // (the ground: what stands on the verge keeps out of the near land's clearing - Deepwood's trunks)
    const C = this.opensC || (this.opensC = new Map()), day = PW.dayOrdinal(w.now), ck = `${w.region}|${name}|${k}|${day}`;
    let o = C.get(ck); if (o) return o;
    const V = PW.VISTA, Pn = PAR.near, len = V.len;
    const toN = (u) => W / 2 + (u - W / 2) * Pn / PAR.ground;   // (a ground position in the near layer's)
    let lo, hi, meets = (v) => v.b > lo && v.a < hi;
    if (band) { const n = +name.slice(5), reach = PW.landReach(scene[0], n), u0 = k * band.CW - reach, u1 = (k + 1) * band.CW + reach, [w0, w1] = PW.viewReach(0, len, n);   // (a view at the road's start: how far it opens this band to either side)
      lo = toN(u0 - w1); hi = toN(u1 - w0); meets = (v) => { const [a, b] = PW.viewReach(v.a, v.b, n); return b > u0 && a < u1; }; }
    else [lo, hi] = name === "near" ? [k * CW - 40, (k + 1) * CW + 40] : [toN(k * CW - 120), toN((k + 1) * CW + 120)];
    const list = w.vistaPlaces(lo - len, hi + len).filter((v) => meets(v) && w.vistaOpens(v));
    o = list.length ? { list: list.map((v) => [v.a, v.b, V.within(PW.vistaKind || v.kind)]), sfx: "~" + list.map((v) => v.key).join(",") } : none;
    if (C.size > 2000) C.clear(); C.set(ck, o); return o;
  }
  /* One layer while a new country comes in. The land and what is laid by the road meet it along one line (borderNow), each country made and drawn on its own side.
   * What lies behind the land (the far ranges, the sky's islands) and the grass at the eye come in from the right at their own pace: the far ones melting one
   * into the other across a stretch of air, the grass cut where neither country has anything standing. */
  drawWalkIn(name, LS) {
    const w = this.world, band = 120;
    this.borderNow();
    if (name === "land") {
      const P = PLANES[w.scene[0]]; if (P && this.planeOf(w.scene[0])) this.drawSea(LS, [40, W - 40], w.scene[0]);   // (the new country's sea, wherever its land leaves off; the old one's lies there already)
      this.landMesh.draw(w.scene, 1, LS); return;
    }
    if (name === "ground") { this.groundSeam(LS); return; }
    let bx = W + TRANS_EDGE - (w.camX - w.transCam) * PAR[name];
    const lname = name === "fg" ? "fg@" + this.life.fgPose : name, sxL = w.camX * PAR[name];
    const wanted = (a, b) => { let ready = true;         // the new country's scenery there, asked for ahead
      for (let k = Math.floor((sxL + a) / CW); k <= Math.floor((sxL + b) / CW); k++) { const key = this.key(w.scene, lname, k);
        if (!this.chunks.has(key)) { ready = false; this.request(key, [w.scene[0], w.scene[1], lname, k, CW, w.seed, name === "far" ? w.stones : 0]); } }
      return ready; };
    // the edge finds a gap just before it comes into view: it moves (within 80 px) to where both countries have least standing in that layer
    if (!w.transOff || w.transOff.cam !== w.transCam) w.transOff = { cam: w.transCam };
    if (w.transOff[name] === undefined && bx < W + 160 && (wanted(bx - 90, bx + 160) || bx < W + 10)) w.transOff[name] = this.seamGap(name, bx, band);
    bx += w.transOff[name] || 0;
    // The new country never comes in where its scenery is not built yet (that showed as pale blank blocks with
    // straight edges): until every piece it would uncover across the screen is here, its edge waits just off the right.
    if (!w.transOff["in|" + name] && bx < W + 4) {      // checked until it has come in (a seam-gap shift can jump past any window)
      const t0 = w.transOff["t|" + name] ?? (w.transOff["t|" + name] = this.t);
      if (!wanted(Math.max(0, bx - 8), W + 40) && this.t - t0 < 10) { w.transOff[name] = (w.transOff[name] || 0) + (W + 4 - bx); bx = W + 4; }   // never waits more than ten seconds
      else { w.transOff["in|" + name] = true; }
    }
    w.transLag = Math.max(w.transLag || 0, (w.transOff[name] || 0) / PAR[name]);   // how far behind its pace the slowest edge runs (world.js)
    if (bx >= W) { this.drawLayer(w.prev, name, 1, LS, true); return; }
    if (bx + band <= 0) { this.drawLayer(w.scene, name, 1, LS, true); return; }
    const edge = this.snap(bx);
    // the old country up to the zone, then in the zone each country only where the mask gives it (the old through
    // the inverse), so neither shows through the other's gaps
    this.clipped(w.prev, name, 1, LS, 0, edge);
    const S = this.S, tw = band * S, th = H * S, mask = this.transMask(name, band);
    const zone = (scene, op, slot) => {
      // one canvas per layer and side, re-rendered only when the zone has moved or the light changed: the far
      // layers creep a pixel a second, so for most of their long crossing a zone is the same from frame to frame
      this.zones = this.zones || {};
      const zk = name + "|" + slot, z = this.zones[zk] || (this.zones[zk] = { c: null, edge: null, t: -9 });
      z.c = this.g.target(tw, th, z.c);                  // (a picture of the chip's own, drawn into there)
      const tc = z.c;
      const animated = name!=="skyfar";   // swaying trees, grass, water cycling: always fresh
      if (!animated && z.edge === edge && this.t - z.t < 1.5) { const m = this.g.getTransform(); this.g.setTransform(1, 0, 0, 1, 0, 0);
        this.g.drawImage(tc, Math.round(edge * S), 0); this.g.setTransform(m); return; }
      z.edge = edge; z.t = this.t;
      {                                                 // the layer drawn into the zone's picture, the mask laid over it there
        const g = this.g, ox0 = this.ox, on = this.gbOn, span = this.drawSpan; this.gbOn = false;   // (only the pieces go into the G-buffer, drawLayer: what else is drawn into the zone is cut by its mask)
        g.beginTarget(tc); g.imageSmoothingEnabled = false; this.ox = -edge * S; this.low(); this.drawSpan = [edge - 2, edge + band + 2];
        try { this.drawLayer(scene, name, 1, LS, false); } finally { this.ox = ox0; this.drawSpan = span; this.gbOn = on; }
        g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = op; g.drawImage(mask, 0, 0); g.globalCompositeOperation = "source-over"; g.endTarget(); this.low();
        const m = g.getTransform(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(tc, Math.round(edge * S), 0); g.setTransform(m);
        return;
      }
    };
    zone(w.prev, "destination-out", 0);
    zone(w.scene, "destination-in", 1);
    this.clipped(w.scene, name, 1, LS, edge + band, W);
  }
  /* The ground's border (each layer's change drawn as a transition that has a reason): a line
   * across the land, running from the far fields to the near verge as a wall, hedge or stream would - so on the
   * receding ground it slants as it goes back, on into the land beyond (borderX). The old country lies
   * left of it, the new right, each cut along it in whole pixels; the boundary itself (seamLine) is drawn along it,
   * with a gap where the road goes through. No mask: the line is the reason the ground changes. */
  groundSeam(LS) {
    const w = this.world, L = new Int16Array(H + 1), s0 = this.groundScale(G0 + 2);
    for (let y = 0; y <= H; y++) L[y] = Math.round(this.borderX(this.groundScale(Math.max(G0 + 2, y) + 0.5)));
    const sx = w.camX; for (let k = Math.floor(sx / CW) + 1; k <= Math.floor((sx + W / 2 + (W / 2 + 40) / s0) / CW) + 1; k++) { const key = this.key(w.scene, "ground", k); if (!this.chunks.has(key)) this.request(key, this.pieceArgs(w.scene, key, "ground", "ground", k), true); }   // (asked for first, before the line comes into view)
    let lo = W, hi = 0; for (let y = 0; y < H; y++) { if (L[y] < lo) lo = L[y]; if (L[y] > hi) hi = L[y]; }
    if (lo >= W) { this.drawLayer(w.prev, "ground", 1, LS, true); return; }
    if (hi <= 0) { this.drawLayer(w.scene, "ground", 1, LS, true); this.seamLine(L, LS); return; }
    this.clippedRows(w.prev, "ground", LS, (y) => [-4, L[y]], 0, hi);
    this.clippedRows(w.scene, "ground", LS, (y) => [L[y], W + 4], lo, W);
    this.seamLine(L, LS);
  }
  /* The boundary along the ground's border line L (per row): by the pair of countries a drystone wall (rock), a hawthorn
   * hedge (farmland), a brook (wet country) or a stone wall, sized by its depth on every row (built far to near, so the
   * nearer covers the farther), lit on its side toward the sun, with gateposts - or the brook's planks - at the road. */
  /* A fork in the road at every border: the road splits there - a lane leaves it on the near country's side of
   * the boundary and runs back across the land beside the wall, hedge or brook, narrowing with distance (groundX at every
   * row, as the boundary is) - and a two-armed signpost stands in the angle, one arm along the road to the country the
   * travelers take today, the other up the lane to another neighbour. Decided here: the borders the map leaves
   * off (NEIGHBORS that are no map road) are where the lanes go - seen, never taken; where a country has none, the lane
   * goes to another neighbour. Each arm painted in its country's emblem colour (ui.js EMBLEM), so it reads at a glance. */
  forkLane(L, LS, from, to, css, PATH0, snowy) {
    const g = this.g, M = PW.MAP, onMap = (a, b) => M.roads.some(([p, q]) => (p === a && q === b) || (p === b && q === a));
    const nb = (PW.NEIGHBORS[from] || []).filter((r) => r !== to), off = nb.filter((r) => !onMap(from, r)), pool = off.length ? off : nb;
    if (!pool.length) return;
    const other = pool[Math.floor(PW.hash01(from.length * 31 + to.length, 991) * pool.length)];
    const dirt = snowy ? [214, 214, 224] : PW.seasonReg(from, this.world.season).dirt || [150, 120, 90];
    for (let y = G0 + 2; y < PATH0; y++) {             // the lane, two wheel-ruts and a grass crown, back to where the land ends
      const s = this.groundScale(y), x = L[y]; if (x == null || x < -20 || x > W + 20) continue;
      const lw = Math.max(1, Math.round(7 * s)), x0 = Math.round(x - 3 * s - lw);
      g.fillStyle = css(dirt, (y & 1) ? 0.96 : 1.02); g.fillRect(x0, y, lw, 1);
      if (lw >= 5) { g.fillStyle = css(snowy ? [236, 240, 248] : [110, 140, 80], 0.95); g.fillRect(x0 + (lw >> 1), y, 1, 1); }
    }
    const y = PATH0 - 1, s = this.groundScale(y), x = L[y]; if (x == null || x < -20 || x > W + 20) return;
    const px = Math.round(x - 3 * s - 9 * s), ph = Math.round(13 * s), wood = [118, 88, 62], arm = (rg) => (PW.REG[rg] && PW.REG[rg].fol && PW.REG[rg].fol[0]) || (PW.REG[rg] && PW.REG[rg].mid) || [200, 180, 140];
    g.fillStyle = css(wood, 0.9); g.fillRect(px, y - ph, Math.max(1, Math.round(s)), ph + 1);                  // the post
    const aw = Math.max(3, Math.round(6 * s));
    g.fillStyle = css(arm(to), 1.0); g.fillRect(px + 1, y - ph + 1, aw, Math.max(1, Math.round(1.6 * s)));     // an arm along the road, to today's country
    g.fillStyle = css(arm(to), 1.2); g.fillRect(px + aw, y - ph + 2, 1, 1);
    for (let k = 0; k < aw; k++) { g.fillStyle = css(arm(other), k ? 0.95 : 1.15);
      g.fillRect(px - k, y - ph + 4 + Math.round(k * 0.6), 1, Math.max(1, Math.round(1.4 * s))); }   // the other up the lane, slanting back
    // The fellow traveler's marks: once the travelers have met the hooded stranger (catalog-life.js "stranger"), every
    // fork shows that the stranger came this way first - a chalk arrow on the post, pointing down the road the travelers
    // take, and a strip of the stranger's dark cloak knotted to that arm, its tail stirring with the wind (slowly: a gust
    // swings it a pixel). Seen from the first meeting on, at every border, for good.
    const met = this.world.arcs && this.world.arcs.strangerDays;
    if (met) {
      const cy = y - Math.round(7 * s), chalk = css([226, 222, 206], 1.0), cloth = [70, 62, 84];
      g.fillStyle = chalk; g.fillRect(px, cy, 1, 1);
      if (s >= 0.8) { g.fillRect(px - 1, cy - 1, 1, 1); g.fillRect(px - 1, cy + 1, 1, 1); }   // (near enough to read: an arrowhead, as chalk would be scratched)
      const kx = px + aw - 1, ky = y - ph + 1 + Math.max(1, Math.round(1.6 * s)), sway = Math.round(PW.inWind(this, this.kerchief || (this.kerchief = {}), kx, 1, 1.5, 3).lean * 1.4);   // (cloth in the wind there: motion.js inWind)
      g.fillStyle = css(cloth, 1.05); g.fillRect(kx, ky - 1, 1, 1);                               // the knot
      g.fillStyle = css(cloth, 0.9); for (let q = 0; q < Math.max(2, Math.round(3 * s)); q++) g.fillRect(kx + (q >= 2 ? sway : 0), ky + q, 1, 1);   // its tail, hanging and stirring
    }
  }
  seamLine(L, LS) {
    const w = this.world; if (!w.prev) return;
    const from = w.prev[0], to = w.scene[0], kind = PW.borderKind(from, to);
    const A = PW.seasonReg(from, w.season), B = PW.seasonReg(to, w.season), snowy = !!(A.snow || B.snow), mix = (a, b) => a.map((v, i) => Math.round((v + b[i]) / 2));
    const fol = mix((A.fol && A.fol[0]) || A.mid, (B.fol && B.fol[0]) || B.mid), stone = snowy ? [176, 180, 192] : [150, 144, 132];
    const bank = mix(A.dirt, B.dirt), brook = B.sky[1].map((v, i) => Math.round(v * 0.25 + B.sky[0][i] * 0.75));
    const cache = this.seamCss || (this.seamCss = new Map()), lk = lightKey(LS, 0); if (cache.size > 64) cache.clear();
    const css = (c, k = 1) => { const key = c.join(",") + k + "|" + lk; let v = cache.get(key); if (!v) cache.set(key, v = PW.litCss(PW.ramp(c, k), LS)); return v; };
    const g = this.g, sunE = w.sun()[1] < 180, { PATH0, PATH1 } = PW;
    this.forkLane(L, LS, from, to, css, PATH0, snowy);
    for (let y = G0 + 2; y < H; y++) {
      const s = this.groundScale(y), on = y + 1 < H ? L[y + 1] : L[y], x = Math.min(L[y], on), run = Math.abs(on - L[y]); if (x + run < -8 || x > W + 8) continue;   // (run: how far along it goes before the next row takes it up: seen at a slant, a hedge is as unbroken as from before it)
      const tk = Math.max(1, Math.round(2 * s)), litSide = (x > W / 2) === sunE;   // the side we see is the one facing the middle; lit when the sun is on that side
      const road = y >= PATH0 && y < PATH1;
      if (kind === "brook") {                          // water across the land, as the land beyond has it (landscape.js borderBrook), its banks of earth; planks where the road crosses
        const ww = Math.max(1, Math.round(PW.borderBreadth(this.border.at, road ? this.groundScale(PATH0) : s))), rough = PW.hash01(y, 979);
        if (road) { g.fillStyle = css([150, 112, 76], (y & 1) ? 0.92 : 1.05); g.fillRect(x - ww - 3, y, ww * 2 + 7 + run, 1); continue; }   // (a step wider than the water)
        g.fillStyle = css(bank, 0.72); g.fillRect(x - ww - 1 - (rough > 0.6), y, 1 + (rough > 0.6), 1); g.fillRect(x + ww + run, y, 1 + (rough < 0.4), 1);
        this.gbFace = "water"; g.fillStyle = css(snowy ? [200, 214, 228] : brook, (snowy ? 1 : 0.62) + 0.05 * ((y >> 1) & 1)); g.fillRect(x - ww, y, ww * 2 + run, 1); this.gbFace = null;
        continue;
      }
      const post = (y === PATH0 - 1 || y === PATH1), hh = Math.max(1, Math.round((kind === "hedge" ? 8 : kind === "drystone" ? 5 : 6) * s * (post ? 1.6 : 1)));
      if (road) continue;
      const base = post ? stone : kind === "hedge" ? fol : stone, ptk = (post ? tk + 1 : tk) + run;
      g.fillStyle = css(base, 0.82); g.fillRect(x, y - hh + 1, ptk, hh);                    // its body
      g.fillStyle = css(base, litSide ? 1.12 : 0.9); g.fillRect(litSide ? x + ptk - 1 : x, y - hh + 1, 1, hh);   // the side toward the sun
      g.fillStyle = css(snowy ? [236, 240, 248] : base, snowy ? 1 : 1.18); g.fillRect(x, y - hh + 1, ptk, 1);   // its top catching the light (snow on it)
      if (kind === "hedge" && hh > 3 && PW.hash01(y, 977) > 0.6) { g.fillStyle = css(base, 1.06);
        g.fillRect(x, y - hh + 2 + Math.floor(PW.hash01(y, 978) * (hh - 3)), ptk, 1); }   // a few leafy clumps
      if (kind !== "hedge" && hh > 3 && (y % 3 === 0)) { g.fillStyle = css(base, 0.7); g.fillRect(x, y - Math.round(hh / 2), ptk, 1); }   // a course line
    }
  }
  seamGap(name, bx, band) {
    if (!["near", "mid", "fg", "ground"].includes(name)) return 0;
    // the zone goes where it cuts least: few things inside it (they would be broken up by the mask), and above all
    // nothing standing across its two straight edges - the new country is cut off at its left edge and the old at
    // its right, so a tree straddling either showed a flat side
    const w = this.world, lx0 = Math.floor(bx + w.camX * PAR[name]) - 80, n = 160 + band, cols = [new Float32Array(n), new Float32Array(n)];
    [w.prev, w.scene].forEach((scene, si) => { for (let i = 0; i < n; i++) {
      const lx = lx0 + i, k = Math.floor(lx / CW), c = this.chunks.get(this.key(scene, name === "fg" ? "fg@" + this.life.fgPose : name, k));
      if (!c || c.empty) continue;
      const cx = lx - k * CW;
      for (let y = 0; y < G0 + 4; y += 2) if (c.rgba[(y * c.w + cx) * 4 + 3] > 0) cols[si][i]++;
    } });
    const [old, nu] = cols, cut = (a, i) => (i >= 0 && i < n ? a[i] : 0) + (i > 0 ? a[i - 1] : 0) * 0.5 + (i + 1 < n ? a[i + 1] : 0) * 0.5;
    let best = 0, bc = Infinity, run = 0;
    for (let i = 0; i < band; i++) run += old[i] + nu[i];
    for (let d = 0; d <= 160; d++) {
      const mid = d + (band >> 1), cost = ["mid", "near", "fg"].includes(name) ? 6 * (cut(nu, mid) + cut(old, mid)) + Math.abs(d - 80) * 0.05   // (a clean cut: through a gap in both)
        : run + 6 * (cut(nu, d) + cut(old, d + band - 1)) + Math.abs(d - 80) * 0.05;   // other things equal, stay put
      if (cost < bc) { bc = cost; best = d - 80; }
      if (d + band < n) run += old[d + band] + nu[d + band] - old[d] - nu[d];
    }
    return best;
  }
  /* Where something that stands in the landscape (PIECES[kind].stands) is put up, at or beyond x: the first spot where,
   * once the travelers have walked up to it and stopped (anchor + 26 = x, world.js), neither their own spot nor the
   * prop's footprint (PIECES[kind].span, from the stop) is a third or more behind a framing shape. null while the
   * pieces to tell are being built; false if none clear within reach (the stop is let go). */
  standAt(kind, x) {
    const span = (PW.PIECES[kind] && PW.PIECES[kind].span) || [-8, 8], at = W * 0.42 + 26;
    for (let d = 0; d <= 240; d += 4) {
      if (!PW.dryVerge(this.landUnder(x + d - this.world.camX)[0], this.world.seed, x + d + (span[0] + span[1]) / 2, FEET_Y - 12, Math.max(8, (span[1] - span[0]) / 2))) continue;
      const cam = x + d - at, u = this.coverAt(cam, at - 12, at + 12), v = u === null ? null : this.coverAt(cam, at + span[0], at + span[1]);   // (the flat span: within ~2 px of where its things stand on the verge's receding row)
      if (u === null || v === null) return null;
      if (u <= 0.33 && v <= 0.33) return x + d;
    }
    return false;
  }
  /* The beach in view, as the screen span of the open shore (the near layer's position of regions.js beachSpan), or null. */
  beachOpen() {
    const w = this.world; if (w.prev || !PW.beachSpan) return null;
    const un0 = w.camX * PAR.near;
    for (let u = un0 - 700; u < un0 + W + 700; u += 100) { const t = PW.beachSpan(w.region, u, w.seed); if (t) return [t.a - un0 + 40, t.b - un0 - 40]; }
    return null;
  }
  /* Open water lying on a plane: the sea to the horizon (Tidewatch, behind its far layer's islands, and on down to the shore
   * where a beach opens), a fen's mere and flooded flats (in their water layer, at its pace). One surface for each, on the
   * one wave field (water.js PlaneWater: rain, the wind's ruffle, wakes; the mirror bent where it slopes), mirrored by the one
   * mirror (reflect.js: it is water to the G-buffer, each row at its depth). Its colour its own body; what it mirrors - the
   * sky nearly whole far off, at a grazing look - by the mirror's Fresnel; the sun's or moon's path glitters on it (the mirrors' glitter, gpass mirrorCol).
   * The layer above holds only what stands in it (islands, a lighthouse, lily pads). PLANES says which, and where. */
  planeOf(region) {
    const R = PW.seasonReg(region, this.world.season), p = PLANES[region];
    return p && (!p.when || p.when(R)) ? p : null;
  }
  plane(region) {                                       // its surface, made once and stepped once a frame
    const P = this.planeOf(region); if (!P) return null;
    const pw = (this.planeW || (this.planeW = {}))[region] || (this.planeW[region] = new PW.PlaneWater(this.world.seed + region.length * 977));
    const top = P.top(), bot = P.bot(), cam = this.world.camX;
    if (P.tidal) this.coast = PW.coastAt(this.world.now, this.events.mods?.ebb);
    this.notePlane(pw);
    return { P, pw: pw.frame(this, { x0: 0, x1: W, yW: top, yB: bot, cam, rate: (y) => P.rate(this, y, top), ruffle: P.ruffle, swell: P.swell, fish: P.fish, current: P.tidal ? this.coast.current : 0 }), top, bot };
  }
  /* How far the open water at (x, y) is displaced this frame (px down the screen, as lakes.js bobs its boats; 0 off the water): boats, buoys and floating
   * lanterns ride it, so they rise and roll with the very swell and wakes the water shows. */
  waterLift(x, y) { const pw = this.planeW && this.planeW[this.world.region]; return pw ? pw.heightAt(x, y) : 0; }
  drawSea(LS, gap, region = this.world.region, from = null) {   // from: the first row drawn (a beach's open shore: only below the far layer's own sea)
    const pl = this.plane(region); if (!pl) return;
    const { P, pw, bot } = pl, top0 = pl.top, top = from != null ? Math.max(top0, from) : top0, w = this.world, x0 = Math.max(0, Math.floor(gap[0] - 40)), x1 = Math.min(W, Math.ceil(gap[1] + 40)); if (x1 <= x0) return;
    const HH = bot - top, Buf = this.seaBuf || (this.seaBuf = { cv: mkCanvas(W, 96) }), ctx = Buf.cv.getContext("2d", { willReadFrequently: true });
    if (!Buf.img || Buf.img.height < HH) { Buf.cv.height = Math.max(96, HH); Buf.img = ctx.createImageData(W, Buf.cv.height); Buf.d32 = new Uint32Array(Buf.img.data.buffer); }
    const d32 = Buf.d32; d32.fill(0);
    const R = PW.seasonReg(region, w.season), body = P.body(R), Lp = PW.lightParams(LS, 0, false), m = Lp.m, zz = Lp.z;
    // the great ebb (catalog "great-ebb"): the sea drawn back from the shore out to the horizon and past it - below the
    // waterline the plane is wet sand, the far islands standing on it; it holds the sky in a sheen, in its pools and runnels
    const ebb = P.tidal && this.events.mods ? this.events.mods.ebb || 0 : 0, yW = ebb > 0 ? Math.round(HH - ebb * HH) : HH;
    // the sea is clear: over a beach it is shallow, and the sand shows through it, less the deeper it lies - the light down
    // to the sand and back up taken out by the water as its material says (materials.js seawater: absorb, Beer-Lambert,
    // red first), so the shallows go from the sand's colour through turquoise to the sea's own body. Over a beach of 8% the
    // water d metres out is 0.08 d deep, and the light's path through it at the look's angle about twice that.
    const shore = P.tidal && !ebb ? this.shoreRows(PW.coastAt(w.now, 0).level, PW.tideHigh(w.now)) : null, DT = shore && new Float32Array(W), KA = PW.material("seawater").absorb;
    const sandC = R.snow ? [214, 214, 222] : [226, 206, 160], bed = [0, 1, 2].map((i) => Math.min(255, sandC[i] * 0.72 * m[i] + zz[i]));
    if (shore) for (let x = x0; x < x1; x++) DT[x] = shore[x] ? PW.CAM.dist(P.depth(this, shore[x].yT, top)) : -1;
    this.seaLook = { base: [0, 1, 2].map((i) => Math.min(255, body[i] * m[i] + zz[i])), bed, KA, top: top0, P };   // (the surf's water is this same sea)
    for (let y = 0; y < HH; y++) {
      const gy = top + y, f = Math.min(1, (gy - top0) / Math.max(1, bot - top0 - 1));   // (by the whole plane's rows, wherever this drawing starts)
      if (y >= yW) { this.ebbRow(d32, y, gy, x0, x1, f, P, top, LS, m, zz, y - yW); continue; }
      // its own body, lit: what it mirrors - nearly all of it far off, at a grazing look - is the mirror's (gpass mirrorCol,
      // Fresnel's by the look's angle), laid over it once (painted in here too it would be
      // mirrored again over that: the sky twice, the water's own colour lost)
      const base = [0, 1, 2].map((i) => Math.min(255, body[i] * m[i] + zz[i]));
      const row = 0xff000000 | (Math.round(base[2]) << 16) | (Math.round(base[1]) << 8) | Math.round(base[0]);
      d32.fill(row, y * W + x0, y * W + x1);
      if (shore) { const D = PW.CAM.dist(P.depth(this, gy, top));
        for (let x = x0; x < x1; x++) { if (DT[x] < 0 || D <= DT[x]) continue; const path = 2 * 0.08 * (D - DT[x]); if (KA[2] * path > 5) continue;
          const c = [0, 1, 2].map((i) => { const T = Math.exp(-KA[i] * path); return Math.round(bed[i] * T + base[i] * (1 - T)); });
          d32[y * W + x] = 0xff000000 | (c[2] << 16) | (c[1] << 8) | c[0]; } }
    }
    ctx.putImageData(Buf.img, 0, 0);
    this.low(); const g = this.g, sm = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    Buf.cv.gnote = 1; g.drawImage(Buf.cv, x0, 0, x1 - x0, HH, x0, top, x1 - x0, HH); g.imageSmoothingEnabled = sm;
    // into the G-buffer: open water, facing the sky, glossy; each row at its depth (the sand the ebb leaves: wet, not water)
    if (yW > 0) this.gb.rec.push([REC.SURFACE, x0, top, x1, top + yW, (gy) => P.depth(this, gy, top), P.mat || "water", this.curLayer, Buf.d32, Buf.cv]);
    if (yW < HH) this.gb.rec.push([REC.SURFACE, x0, top + yW, x1, bot, (gy) => P.depth(this, gy, top), "wet sand", this.curLayer, Buf.d32, Buf.cv]);
    // (its waves are seen through the mirrors: the field's facets - gpass mirrorCol; no painted crests over it)
  }
  /* The moving shore and the wet film left by the last crest. */
  /* How open the shore is to the waves, 0 (rock) .. 1: how much of it the sea reaches for six metres to either side. A wave spends itself on a headland, so it comes in ever lower towards one. */
  shoreOpen(wx, p) {
    const w = this.world, at = Math.round(wx / 4), id = w.region + w.seed + "|" + at, kept = this.opens ||= new Map(); let v = kept.get(id);
    if (v === undefined) { if (kept.size > 4000) kept.clear(); let n = 0; for (let k = -6; k <= 6; k++) if (PW.seaReaches(w.region, w.seed, at * 4 + k * 15, p)) n++; v = Math.max(0, n / 6.5 - 1); kept.set(id, v); }
    return v;
  }
  /* The beach's shoreline across the screen, once a frame: for each column the shore's row on the ground (row, lo), the
   * water's edge at this tide (yT) and at the last high water (yH), and the column's place in the world (wx); dry where the land still stands there, a headland: no surf; null where
   * no sea meets the sand. The sea (drawSea: how deep it is over the sand) and the surf (drawSurf) read the one line. */
  shoreRows(tide, high) {
    const w = this.world, key = this.t + "|" + w.camX + "|" + tide + "|" + high;
    if (this.shoreKey === key) return this.shoreCache; this.shoreKey = key;
    const out = this.shoreCache || (this.shoreCache = new Array(W)); out.fill(null);
    for (let x = 0; x < W; x++) {
      let row = G0 + 10, wx = 0;
      for (let k = 0; k < 2; k++) { wx = W / 2 + (x + 0.5 - W / 2) / this.groundScale(row) + w.camX; const s = PW.beachShore(w.region, wx, w.seed); if (s == null) { row = -1; break; } row = s; }
      if (row < G0 - 3) continue;
      const lo = Math.round(row), span = 2 + (row - G0 - 2) * 0.55;            // the beach's depth here: the tide covers more of a broad beach
      const p = (row - PW.CAM.GV) / (PW.FEET_Y - PW.CAM.GV), open = PW.seaReaches ? this.shoreOpen(wx, p) : 1, yT = Math.round(lo + tide * span);
      out[x] = { row, wx, lo, open, dry: !!PW.seaReaches && !PW.seaReaches(w.region, w.seed, wx, p), yT, yH: Math.round(yT + (lo + high * span - yT) * open) };
    }
    return out;
  }
  drawSurf(LS) {
    const plane = this.planeW?.[this.world.region];
    if (!plane) return;
    const w = this.world, g = this.g, Lp = PW.lightParams(LS, 0, false), lit = (c) => c.map((v, i) => Math.min(255, Math.round(v * Lp.m[i] + Lp.z[i])));
    const R = PW.seasonReg(w.region, w.scene[1]), sea = R.sea || [44, 130, 170], sand = R.snow ? [214, 214, 222] : [226, 206, 160];
    // (the great ebb: the sea gone out past its low water, no swash on the beach - the sand beyond it the plane's, drawSea)
    const ebb = this.events.mods ? this.events.mods.ebb || 0 : 0, tide = PW.coastAt(w.now, ebb).level, high = PW.tideHigh(w.now), cs = (c) => `rgb(${c.map(Math.round)})`;
    const seaN = cs(lit(sea.map((v) => v * 0.9))), seaE = cs(lit(sea.map((v, i) => v * 0.8 + [200, 220, 230][i] * 0.2))), wetC = cs(lit(sand.map((v) => v * 0.78))), dampC = cs(lit(sand.map((v) => v * 0.88)));
    const wrack = [cs(lit([86, 78, 52])), cs(lit([118, 96, 64])), cs(lit([232, 222, 206]))], crabC = cs(lit([206, 92, 60])), crabD = cs(lit([150, 60, 44]));
    this.low();
    const froth = cs(lit([218, 235, 237]));
    const crabsAt = new Set(), face = this.gbFace;
    const cols=plane.shoreColumns ||= new Array(W);
    cols.fill(null);
    const shore = this.shoreRows(tide, high);
    for (let x = 0; x < W; x++) {
      const sh = shore[x]; if (!sh || sh.dry) continue;                                  // (no sea here: dunes, sand to their foot)
      const { row, wx, lo, yT, yH, open } = sh;
      // Intersect the incoming wave with an 8% beach. Convert its run
      // in metres to rows by the same perspective as the wave field.
      const waveRow = Math.min(plane.rows - 1, Math.max(0, yT - plane.yW));
      const wave = plane.F.train?.[waveRow];
      const scale = wave ? (yT - PW.CAM.GV) / wave.depth : 1;
      const height = wave ? open * plane.F.elevation(waveRow, plane.colOf(x, waveRow + plane.yW)) : 0;
      const surf = plane.F.swash(wx, this.t, height, scale, PLANES[w.region].swell.length, 1-ebb);
      const c=cols[x]=plane.F.shoreColumn(wx,this.t,scale,-.08*(row-G0)/scale);
      c.bore=surf; c.open=open; c.lo=lo; c.yT=yT; c.yH=yH;
    }
    plane.F.shoreStep(cols,this.t);
    const look = this.seaLook && this.seaLook.P === PLANES[w.region] ? this.seaLook : null, h0 = PLANES[w.region].swell.length / 2;
    const lace = plane.lace ||= { id: new Float64Array(512 * 24).fill(-1), air: new Float32Array(512 * 24), at: new Float32Array(512 * 24) };   // (the foam left on the water, by its place in the world and its row)
    for(let x=0;x<W;x++){
      const c=cols[x];
      if(!c) continue;
      const {lo,yT,yH,open}=c, wx=c.x;
      // (each band one fill down the column, not a fill a pixel)
      const band = (a, b, c) => { if (b > a) { g.fillStyle = c; g.fillRect(x, a, 1, b - a); } };
      this.gbFace="water";
      // the water over the beach is the sea's own (drawSea: its body over the sand by how deep it lies), and the surf is its
      // waves breaking: each crest of the one wave field shoals as the water shallows (Green's law, height as depth^-1/4 from
      // deep water at half a wavelength) and breaks where its height passes 0.78 of the depth - white on the crest there.
      if (look) { const DT = PW.CAM.dist(look.P.depth(this, yT, look.top));
        for (let gy = yT - 1; gy >= Math.max(look.top, lo - 12); gy--) {
          const D = PW.CAM.dist(look.P.depth(this, gy, look.top)), h = 0.08 * Math.max(0, D - DT), path = 2 * h;
          if (h > 2.5) break;
          if (gy >= lo) { const col = look.base.map((v, i) => { const T = Math.exp(-look.KA[i] * path); return Math.round(look.bed[i] * T + v * (1 - T)); });
            g.fillStyle = `rgb(${col})`; g.fillRect(x, gy, 1, 1); }
          const r = gy - plane.yW; if (r < 0 || r >= plane.rows || !plane.F.train?.[r]) continue;
          const a = open * plane.F.elevation(r, plane.colOf(x, gy)) * Math.pow(Math.max(1, h0 / Math.max(0.05, h)), 0.25), br = a - 0.39 * h;
          // the air beaten into it stays in the water where the crest broke, a few seconds, and tears into lace as it goes: whole where there is much of it, holes opening first where a slow noise of the water is high
          const wc = Math.floor(plane.colOf(x, gy)), slot = (wc & 511) * 24 + r % 24, id = wc * 1024 + r, was = lace.id[slot] === id ? lace.air[slot] * Math.exp(-Math.max(0, this.t - lace.at[slot]) / 2.6) : 0;
          const air = Math.max(was, br > 0 && a > 0 ? Math.min(1, 0.45 + br / Math.max(0.05, 0.2 * h)) : 0); lace.id[slot] = id; lace.air[slot] = air; lace.at[slot] = this.t; if (air < 0.08) continue;
          const hole = PW.clamp(0.5 + 1.9 * (PW.fbm2(wc / 5 + this.t * 0.05, gy / 1.6 - this.t * 0.09, 1537, 2) - 0.5), 0.06, 0.96);
          if (air > hole) { this.gbFace = "white water"; g.fillStyle = froth; g.globalAlpha = Math.min(1, 0.4 + 0.75 * air); g.fillRect(x, gy, 1, 1); g.globalAlpha = 1; this.gbFace = "water"; }
        } }
      else { band(lo,Math.max(lo,yT-2),seaN); band(Math.max(lo,yT-2),yT,seaE); }
      let filmEnd=yT;
      for(let j=0;j<8;j++){
        const a=yT+Math.round(.5*j*c.scale*open), b=yT+Math.round(.5*(j+1)*c.scale*open);
        if(b<=a || c.wet[j]<.12) continue;
        const flowing=c.h[j]>.002;
        const bubbles=flowing && c.air[j]>.35*c.h[j];
        this.gbFace=bubbles?"white water":flowing?"water":"wet sand";
        // (the water running up the sand: centimetres of the sea over wet sand, coloured by its depth as the shallows are)
        const run = flowing && !bubbles && look ? `rgb(${look.base.map((v, i) => { const T = Math.exp(-look.KA[i] * 2 * c.h[j]); return Math.round(look.bed[i] * T + v * (1 - T)); })})` : seaE;
        band(a,b,bubbles?froth:flowing?run:wetC);
        filmEnd=b;
      }
      this.gbFace = face;
      band(filmEnd, yH - 1, wetC);
      band(Math.max(filmEnd, yH - 1), yH + 1, dampC);
      const hw = PW.hash01(Math.floor(wx / 3), 1531);                          // the wrack at the last high water: weed in short runs, a shell
      if (yH > yT + 3 && hw > 0.45) { g.fillStyle = hw > 0.97 ? wrack[2] : hw > 0.7 ? wrack[1] : wrack[0]; g.fillRect(x, yH + 1, 1, 1); }
      // crabs: each with its burrow in the wet sand; out while the tide is low, scuttling sideways in starts and stops
      const cidx = Math.floor(wx / 40); if (crabsAt.has(cidx) || ((wx % 40) + 40) % 40 < 20) continue; crabsAt.add(cidx);   // (each crab once, at its burrow)
      if (tide < 0.55 && PW.hash01(cidx, 1532) > 0.55) {
        const cid = cidx, by = Math.round(Math.min(yH + 2, yT + 4 + PW.hash01(cid, 1533) * Math.max(1, yH - yT - 4))), cyc = (this.t * 0.12 + PW.hash01(cid, 1534)) % 1;
        const out = Math.min(1, (0.55 - tide) * 6) * Math.max(0, Math.min(1, Math.min(cyc, 1 - cyc) * 8));   // out of the burrow, and back
        g.fillStyle = crabD; g.fillRect(x, by + 1, 2, 1);                       // the burrow
        if (out > 0.3) { const step = Math.floor(this.t * 1.5 + cid) % 4 < 2 ? 0 : 1, dx = Math.round(Math.sin(this.t * 0.4 + cid) * 6 * out) + step;
          g.fillStyle = crabC; g.fillRect(x + dx - 1, by - 1, 3, 1); g.fillStyle = crabD; g.fillRect(x + dx - 2, by, 1, 1); g.fillRect(x + dx + 2, by, 1, 1); g.fillRect(x + dx, by - 2, 1, 1); }
      }
    }
  }
  /* Nothing appears out of nowhere: what a stop brings with it - a tent, a fire, a relic dug out, the props of
   * a small moment - is put up over its first seconds and packed away over its last, 0..1. Things that stand in the
   * landscape (PIECES .stands / .stays) were there all along: 1. */
  revealOf(p) {
    if (!p) return 1;
    const pd = PW.PIECES && PW.PIECES[p.kind];
    if (pd && (pd.stands || pd.stays)) return 1;
    const u = Math.min(1, (p.t || 0) / 4, (p.left ?? 9) / 4), e = Math.max(0, u);
    return e * e * (3 - 2 * e);
  }

  /* ---------------------------------------------------------------- sky */
  updateSky(LS, sun, moon, rose) {
    const w = this.world, hour = PW.starHour(w.now);
    LS.latitude = PW.LAT;
    const key = [w.region, w.weather, w.fade.toFixed(1), w.weatherT.toFixed(1), Math.round(sun[0] * 2) / 2, Math.round(sun[1]),
      ...this.moonsNow.flatMap(m => [Math.round(m.el*4), Math.round(m.az*4), Math.round(m.k*100)]), Math.floor(hour * 36), LS.air ? Math.round(LS.air.beta * 5) : 0, "twin" in w.events, LS.contrast.toFixed(2), JSON.stringify(this.events.sky),
      PW.off ? [...PW.off].filter((t) => t.startsWith("src-") || t === "painter").join(",") : ""].join("|");   // (pw ledger: a source switched off is a new sky)
    if ((key === this.skyKey && this.skyAge < 120) || this.skyBusy) return;
    // the stars through what lies over them: the clouds by the weather, and the air itself by how much thicker than a clear
    // night's it is (LS.air beta: up to ~0.6 on a clear damp night, ~1 in a mist, ~2.3 in fog: exp(-1.5 (beta - 0.6))) - a
    // fog hides them, a mist dims them, a clear night keeps every one (the stars shine down to the horizon).
      const beta = LS.air ? LS.air.beta : 0.2, clear = { clear: 1.0, fog: 1.0, overcast: 0.15, rain: 0.05, snow: 0.1, storm: 0.02 }[w.weather] * Math.exp(-1.5 * Math.max(0, beta - 0.6));
    this.skyKey = key; this.skyAge = 0; this.skyBusy = true;
    this.pool.run("sky", [LS, sun, this.moonsNow, hour, null, clear, [LS.gradeK, LS.gradeAdd]], (px) => {   // (the moons as the light has them: clock.js moonList)
      this.skyBusy = false;
      if (!px) return;
      this.starEpoch = hour;
      this.skyDim = clear * LS.gradeK; this.sky.getContext("2d").putImageData(new ImageData(px, W, H), 0, 0); this.sky.graw = px;
      // (the sky's own colour row by row, each channel's median along the row - the sun and moons left out: what a thing deep in
      // a fog or a mist fades to at that height on the screen, so a fogged ridge goes into the sky behind it: gpass FS_AIR)
      { const N = 48, R = new Float32Array(N * 3); for (let k = 0; k < N; k++) { const y = Math.round(k * (H - 1) / (N - 1)), row = [[], [], []];
          for (let x = 0; x < W; x += 3) { const i = (y * W + x) * 4; for (let j = 0; j < 3; j++) row[j].push(px[i + j]); }
          for (let j = 0; j < 3; j++) R[k * 3 + j] = row[j].sort((a, b) => a - b)[row[j].length >> 1] / 255; }
        this.skyRows = R; }
      this.skyReady = true;
    });
  }

  /* The northern lights (sky.js curtain), over the sky. How they hang is worked out off the page for every half second, a step ahead; each frame shows the two steps it lies between, the one fading into the other,
   * so they move at the picture's own pace however seldom they are worked out. They come and go over some seconds. Laid as light (added), and so seen by what mirrors the sky (gbSky). */
  drawAurora(dt) {
    const S = this.aurora || (this.aurora = { from: null, to: null, next: null, spare: [], busy: false, lit: 0, asked: 0 }), A = this.world.auroraNow(), t = this.world.now / 1000 % 1e6;
    S.lit = clamp(S.lit + (A ? 1 : -1) * dt / AURORA.ease, 0, 1);
    if (!A && !S.lit) { S.from = S.to = S.next = null; return; }
    if (S.to && Math.abs(t - S.to.t) > 4 * AURORA.step) S.from = S.to = S.next = null;   // (the clock was moved: begun again)
    if (S.next && (!S.to || t >= S.to.t)) { if (S.from) S.spare.push(S.from.cv); S.from = S.to; S.to = S.next; S.next = null; }
    if (A && !S.busy && !S.next) { S.busy = true; const at = S.to ? Math.max(t, S.to.t + AURORA.step) : t;
      this.pool.run("curtain", [{ ...A, t: at }], (px) => { S.busy = false; if (!px) return;
        const cv = S.spare.pop() || Object.assign(document.createElement("canvas"), { width: W, height: Math.ceil(HORIZON) }), d = px.subarray(0, W * cv.height * 4);
        cv.getContext("2d").putImageData(new ImageData(d, W, cv.height), 0, 0); cv.graw = d; S.next = { cv, t: at }; }); }
    if (!S.to) return;
    const g = this.g, k = Math.min(1, this.skyDim || 0) * S.lit, f = S.from ? clamp((t - S.from.t) / Math.max(1e-3, S.to.t - S.from.t), 0, 1) : 1;
    g.globalCompositeOperation = "lighter";
    for (const [c, a] of [[S.from, 1 - f], [S.to, f]]) if (c && a * k > 0.004) { g.globalAlpha = a * k; g.drawImage(c.cv, 0, 0); }
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
  }

  /* ---------------------------------------------------------------- actors */
  spawnCritters(dt) {
    const w = this.world;
    this.critterLeft -= dt;
    if (this.critterLeft <= 0) {
      this.critterLeft = w.rng.uniform(25, 90) / PW.stirring(w);   // more about in spring, fewer in the cold (ecology.js)
      // (one the land is home to, about at this hour and warm enough; none of the fox's prey while a fox is about: ecology.js)
      const foxNear = this.critters.some((c) => c.kind === "fox"), kind = PW.critterNow(w, w.rng, foxNear);
      if (!kind) return this.walkCritters(dt);
      if (!this.critterImgs[kind]) this.critterImgs[kind] = PW.critterFrames(kind);
      const vx = { fox: -18, crab: 6, beetle: 4, pony: 2, salamander: 3 }[kind] || 0;
      let y = Math.trunc(w.rng.uniform(G0 + 8, H * 0.83));
      // never on the water: below the tide's edge on a beach - a crab on the wet sand
      // the sea has just left - and below a pond's near shore
      const x0 = this.offRight(y, 30), sh = PW.beachShore(w.region, x0, w.seed);
      if (sh != null) { const yT = sh + PW.tideAt(w.now) * (2 + (sh - G0 - 2) * 0.55); y = Math.max(y, Math.ceil(yT) + 2);
        if (kind === "crab") y = Math.min(y, Math.round(sh + PW.tideHigh(w.now) * (2 + (sh - G0 - 2) * 0.55))); }
      // in a town the rows behind the street are behind the house fronts (regions.js townGround: their feet at the
      // pavement's far edge) - an animal there is hidden by them, and drawn over them it would stand on a house's ledge:
      // out in the street, then
      const town = PW.townSpan && PW.townSpan(w.region, x0 - w.camX + w.camX * PAR.near, w.seed); if (town && town.e > 0.2) y = Math.max(y, Math.round(H * 0.835));
      const pond = this.lakes.at(w.scene, x0 - w.camX); if (pond && y >= pond[0] - 1 && y <= pond[1] + 1) y = pond[1] + 2;   // (lakes.at takes the ground's own x from the camera, not the receding screen's: the frog sat on the river)
      if (kind === "sheep") {                          // sheep come as a herd: a few together, grazing, keeping near one another
        const n = 3 + w.rng.integers(4), herd = { x: this.offRight(y, 30) + 10, y, next: 0 };
        for (let k = 0; k < n; k++) { const yy = Math.round(Math.max(G0 + 8, Math.min(H * 0.83, y + w.rng.uniform(-5, 5))));
          this.critters.push({ kind, x: herd.x + w.rng.uniform(-14, 14), y: yy, vx: 0, flip: false, t: 0, herd }); }
      } else this.critters.push({ kind, x: this.offRight(y, 30), y, vx, flip: vx < 0, t: 0 });   // just past the edge at its own row (nothing appears out of nowhere)
    }
    this.walkCritters(dt);
  }
  walkCritters(dt) {
    const w = this.world;
    for (const c of this.critters) {
      if (c.herd) {                                    // a herd: each sheep grazes, then ambles toward the herd's place, keeping a little apart; the herd drifts on now
        const h = c.herd;                              // and then, and moves off from someone walking right by it (boids, slowly)
        if (h.t !== this.t) { h.t = this.t; if ((h.next -= dt) <= 0) { h.next = 15 + w.rng.uniform(0, 25); h.x += w.rng.uniform(-30, 30); }
          const near = w.cast.find((t) => Math.abs(t.x - h.x) < 26); if (near) h.x += Math.sign(h.x - near.x || 1) * 12 * dt; }
        let sep = 0; for (const o of this.critters) if (o !== c && o.herd === h) { const d = c.x - o.x; if (Math.abs(d) < 6 && Math.abs(o.y - c.y) < 3) sep += Math.sign(d || 1) * (6 - Math.abs(d)); }
        const want = (h.x - c.x) * 0.25 + sep * 1.5; c.vx = Math.abs(want) < 1.5 ? 0 : Math.max(-6, Math.min(6, want)); if (c.vx) c.flip = c.vx < 0;
      }
      // songbirds and rabbits scatter as the travelers come near
      // (and from a fox: the species answer each other, ecology.js)
      if (!c.fled && (c.kind === "songbird" || c.kind === "rabbit" || c.kind === "hare") && (w.cast.some((t) => Math.abs(t.x - c.x) < 26) || this.critters.some((f) => f.kind === "fox" && Math.abs(f.x - c.x) < 60 && Math.abs(f.y - c.y) < 20))) {
        c.fled = true; c.vx = c.kind === "songbird" ? 40 : 34; c.vy = c.kind === "songbird" ? -30 : 0; c.flip = false;
      }
      const px = c.x; c.x += c.vx * dt; c.y += (c.vy || 0) * dt; c.t += dt; c.dist = (c.dist || 0) + Math.abs(c.vx) * dt;
      // never onto the water: one walking into a pond or the river goes round it by its near shore (holding its x, it
      // steps down the bank), as the travelers keep to the road (pw artifacts "on water")
      if (!c.vy) { const pd = this.lakes.at(w.scene, c.x - w.camX); if (pd && c.y >= pd[0] - 1 && c.y <= pd[1] + 1) { c.x = px; c.y = Math.min(pd[1] + 2, c.y + 14 * dt); if (c.herd) c.herd.y = Math.max(c.herd.y, pd[1] + 2); } }
      const gr = this.life && this.life.ground, n = Math.floor(c.dist / 3);   // a critter crossing the road leaves its prints, small ones
      if (gr && gr.envNow && !c.vy && !c.fled && c.stepN != null && n !== c.stepN && c.y > G0 + 3) gr.footfall(Math.round(c.x), Math.round(c.y) + (n & 1), gr.envNow, c, 1);
      c.stepN = n;
    }
    this.critters = this.critters.filter((c) => { const sx = this.groundX(c.x - w.camX, c.y); return sx > -40 && sx < W + 60 && c.y > -20; });
  }

  pieceProps() {
    const p = this.world.piece, gr = this.life && this.life.ground;
    if (!p) {                                            // a stop over: what it leaves on the ground (ground.js marks)
      const lp = this.lastPiece; this.lastPiece = null;
      if (lp && gr) { const wx = lp.x - this.world.camX + this.world.camX; if (lp.kind === "camp") { gr.mark("fire", lp.x);
          gr.mark("tent", lp.x - 34); } else if (lp.kind === "cook") gr.mark("fire", lp.x);
        else if (["rest", "fish", "skip", "stargaze"].includes(lp.kind)) gr.mark("sit", lp.x); }
      this.pieceAssets = null; return null; }
    this.lastPiece = { kind: p.kind, x: p.x };
    if (!this.pieceAssets || this.pieceAssets.seed !== p.seed) {
      const pa = { seed: p.seed, kind: p.kind };
      if (p.kind === "camp" || p.kind === "cook") {
        const L = new PW.Layer(48, 40), r = PW.genFire(L, 24, 37, p.seed, 0, 1, { base: true, magic: false });   // the hearth drawn once; the flame is a heat automaton (air.js)
        pa.fire = [L.arrays()]; pa.fireCol = r.col; pa.flame = new PW.Flame(r.w, r.hmax, r.pal, p.seed); pa.flameBase = r.base;
      }
      if (p.kind === "camp") {
        const L = new PW.Layer(40, 24);
        // an A-frame of canvas: the face toward the fire (right) warm and lit, the far face in shadow,
        // seams down each face, a dark doorway, a pole above the ridge and guy lines pegged out
        // (one canvas colour, each face's facing recorded: the scene's light shades it from wherever the sun is - painted in
        // two fixed tones it was lit from the right at every hour)
        const canvas = [184, 160, 118], seam = PW.ramp(canvas, 0.86);
        for (let r = 0; r < 18; r++) {
          const ww = Math.trunc(r * 1.1);
          L.faced([-0.7, -0.35], () => { L.rect(20 - ww, 4 + r, 20, 5 + r, canvas); if (r > 3) L.px(20 - Math.trunc(ww / 2), 4 + r, seam); });
          L.faced([0.7, -0.35], () => { L.rect(20, 4 + r, 20 + ww + 1, 5 + r, canvas); if (r > 3) L.px(20 + Math.trunc(ww / 2), 4 + r, seam); });
        }
        L.faced([0.4, 0], () => { for (let r = 0; r < 9; r++) L.rect(21, 13 + r, 21 + Math.trunc(r * 0.7) + 1, 14 + r, [44, 34, 30]); });   // the doorway
        L.faced(PW.cylAt(20.5, 0.5), () => L.rect(20, 1, 21, 5, [110, 84, 60]));                                                    // the pole
        L.faced([0, 0], () => { L.line(2, 22, 20, 4, [150, 130, 100]); L.line(38, 22, 21, 4, [150, 130, 100]); });                  // the guy lines
        pa.tent = L.arrays();
      }
      if (p.kind === "relic") {
        const L = new PW.Layer(70, 70), r = PW.genRelic(L, 35, 68, p.seed);
        pa.relic = L.arrays(); pa.relicGlow = r.glow;
      }
      this.pieceAssets = pa;
    }
    return this.pieceAssets;
  }

  drawActors(LS) {
    if (PW.off && PW.off.has("actors")) return;
    const w = this.world, g = this.g, h = this.hazeOfRow(LS, FEET_Y), items = [];   // (the travelers and critters on the path)
    for (const c of this.critters) {
      const flying = c.kind === "songbird" && c.fled;
      if (flying) {                                                     // in the air: wings beating fast, its shadow left on the ground beneath it
        c.ground = c.ground ?? c.y;
        const fly = this.flyFrames || (this.flyFrames = PW.birdFlyFrames()), fi = Math.trunc(c.t * 12) % 2, sx = c.x - w.camX, up = c.ground - c.y;
        items.push([c.y, `fly|${c.kind}|${fi}`, fly[fi], sx, Math.round(c.y), c.flip, null, true]);
        continue;
      }
      const frames = this.critterImgs[c.kind];
      let fi = c.vx ? PW.beastStep(c.dist, frames.length) : 0, lift = 0;   // a frame a pixel covered: the feet stay put on the ground, never sliding
      if (!c.vx) {                                     // standing about: every few seconds a small action of its own - a hop, a peck or nibble, a turn
        if (c.next == null) { c.next = 1 + (c.x * 7.3 % 3); c.act = null; }
        if (!c.act && c.t > c.next) { const hops = ["songbird", "rabbit", "hare", "frog"].includes(c.kind), r = (c.x * 13.7 + c.t * 3.1) % 1;
          c.act = hops && r < 0.4 ? "hop" : r < 0.8 ? "peck" : "turn"; c.a0 = c.t; c.hx = (r < 0.2 ? -1 : 1) * 4; }
        if (c.act) {
          const u = (c.t - c.a0) / (c.act === "hop" ? 0.35 : c.act === "peck" ? 2.4 : 0.7);
          if (c.act === "hop") { lift = Math.round(Math.sin(Math.min(1, u) * Math.PI) * 3); fi = u < 1 ? frames.length - 1 : 0; if (u >= 1) { c.x += c.hx; c.flip = c.hx < 0; } }
          else if (c.act === "peck") { fi = u < 1 ? 1 : 0; }
          else if (c.act === "turn" && u >= 0.5 && !c.turned) { c.flip = !c.flip; c.turned = true; }
          if (u >= 1) { c.act = null; c.turned = false; c.next = c.t + 1.5 + ((c.x * 3.3 + c.t) % 4); }
        }
      }
      const shore = this.lakes.at(w.scene, c.x - w.camX), cy = shore && c.y >= shore[0] - 1 ? Math.max(c.y, shore[1] + 2) : c.y;   // around the water, not across it
      items.push([cy, `crit|${c.kind}|${fi}`, frames[fi], c.x - w.camX, cy - lift, c.flip]);
    }
    const pa = this.pieceProps(); let flameAt = null;
    if (pa) {
      const px = w.piece.x - w.camX, rv = this.revealOf(w.piece);   // pitched, dug out, kindled over the first seconds; packed away at the end
      if (pa.tent) items.push([FEET_Y - 6, `tent|${pa.seed}`, pa.tent, px - 34, FEET_Y - 6, false, null, false, rv]);
      if (pa.relic) {
        items.push([FEET_Y - 2, `relic|${pa.seed}`, pa.relic, px + 6, FEET_Y - 2, false, null, false, rv]);
        this.lights.push(this.held([px + 6, FEET_Y - 26, pa.relicGlow.map((v) => v / 255), 34, rv * (0.6 + 0.4 * Math.sin(this.t * 1.7))], FEET_Y - 2));
      }
      if (pa.fire) {
        items.push([FEET_Y - 4, `fire|${pa.seed}`, pa.fire[0], px, FEET_Y - 1, false, null, false, rv]);
        const wet = ["rain", "storm"].includes(w.weather), fuel = rv * (wet ? 0.6 : 1) * (w.piece.doused ? 0 : 1), dt = this.dtLast ?? 1 / 30, wind = this.life ? -this.life.airAt(px) : 0;
        pa.flame.step(dt, fuel, wind); flameAt = [pa.flame, px, FEET_Y - 40 + pa.flameBase];   // (the flame: air.js Flame; drawn over the hearth below)
        const heat = pa.flame.heat(), air = this.life && this.life.air;   // its smoke into the air over the road (air.js), and over a cooking pot its steam
        if (air && rv > 0.3 && !wet) { air.add("smoke", px + (Math.random() - 0.5) * 3, FEET_Y - 16, 14 * dt * rv * Math.min(1.3, heat + 0.3));
          if (w.piece.kind === "cook" || w.piece.cooking) air.add("steam", px + 2, FEET_Y - 14, 12 * dt * rv); }   // (a pot on a camp's fire too: game.js)
        this.lights.push(this.held([px, FEET_Y - 10, pa.fireCol, 44 * (0.4 + 0.6 * rv), Math.min(1, 0.85 * heat) * rv], FEET_Y - 1));   // the light is the fire's heat: it brightens and sinks as the flames do
      }
    }
    const lanterns = [];
    const lead = w.lead;
    for (const t of w.cast) {
      if (w.hideParty && t.state === "party") continue;
      // (what they do with themselves at a stop: PIECES[kind].pose(piece, who, whether they lead, who plays))
      { const pd = w.piece && t.state === "party" && t.pose !== "walk" && PW.PIECES[w.piece.kind], q = pd && pd.pose && pd.pose(w.piece, t, t === lead, w.cast.find((c) => c.state === "party" && PW.CHARS[c.kind].plays) || lead); if (q) t.pose = q; }
      const pose = t.waveUntil > this.t && this.charFrames[t.kind].wave ? { walk: "wave", stand: "up" }[t.pose] || t.pose : t.pose, list = this.charFrames[t.kind][pose];   // (a hand up to someone they pass: folk.js GESTURES)
      // Standing idle (after Sonic's waits): a steady breath in and out, a blink every few seconds, and once
      // they have stood a while, now and then a glance back over the shoulder or a little bounce on the toes.
      const ph = (t.kind.length * 1.37 + t.kind.charCodeAt(0) * 0.11) % 1;
      t.standT = t.pose === "stand" ? (t.standT || 0) + (this.dtLast ?? 1 / 60) : 0;
      let fi = t.pose === "walk" ? PW.walkFrame(t.dist, list.length) : 0;
      let idleFlip = null, bob = 0, blink = false;
      if (t.pose === "stand") {
        fi = Math.floor(this.t / 1.05 + ph * 2) % 2;                                   // in, out
        blink = (this.t + ph * 4.3) % 4.3 < 0.14;
        t.habit = 0;
        if (t.standT > 4) { const c = (this.t + ph * 9) % 9;
          if (c < 3) t.habit = c / 3;                                                   // their own habit, a few seconds in every nine (props.js decorate)
          else if (c > 5 && c < 6.4 && ph < 0.5) idleFlip = !t.flip;                   // a look back the way they came
          else if (c > 6 && c < 6.6 && ph >= 0.5) bob = (c - 6) < 0.15 || ((c - 6) > 0.3 && (c - 6) < 0.45) ? -1 : 0; }   // up on the toes, twice
      }
      let feet = FEET_Y + t.dy + bob; if (!w.prev) feet += Math.round(PW.roadBend(w.region, w.seed, t.x - (t.state === "party" ? w.camXf : w.camX) + w.camX)); const lift = Math.round(t.lift || (t.pose === "walk" && t.flight) || 0);   // (a jump, in game mode: drawn up off the ground, still sorted and placed by its feet's row)
      if (t.state === "waiting" || t.prop === "rock") {
        feet = Math.trunc(H * 0.86);
        items.push([feet - 1, "rock", null, t.x - (t.state === "party" ? w.camXf : w.camX), feet, false]);
        feet -= 3;
      }
      let frame=list[fi%list.length], cloth=0;
      if(PW.CHARS[t.kind]?.fringe && t.pose!=="lie"){
        const dir=(idleFlip??t.flip)?-1:1;
        const relative=(t.pose==="walk"?w.speed/PW.CAM.pxPerM(1):0)-dir*this.life.velocityAt(t.x-w.camXf,1,1.2);
        cloth=Math.round(2*relative*Math.abs(relative)/(20+relative*relative));
        if(cloth){
          const cache=frame.windFrames ||= {};
          frame=cache[cloth] ||= PW.charFrame(t.kind,pose,fi,cloth);
        }
      }
      const img=blink&&pose===t.pose?this.blinkFrame(t.kind+"|"+cloth,fi,frame):frame;
      items.push([feet, `char|${t.kind}|${pose}|${fi % list.length}|${cloth}|${blink ? "|blink" : ""}`, img, t.x - (t.state === "party" ? w.camXf : w.camX), feet - lift, idleFlip ?? t.flip, t]);
      const d = PW.CHARS[t.kind], hx = this.groundX(t.x - (t.state === "party" ? w.camXf : w.camX), feet);   // (where they are drawn: on the ground at their feet's row)
      if (d.alwaysLight) {
        const [ox, oy] = PW.carriedLight(list[fi % list.length]) || d.alwaysLight, s0 = img;
        this.lights.push(this.held([hx + ((idleFlip ?? t.flip) ? -ox : ox), feet - lift + oy, PW.lightCol("lantern"), this.lanternReach(feet), 0.9], feet, [hx - s0.w / 2 - 2, feet - s0.h, hx + s0.w / 2 + 2, feet + 1]));
      } else if (this.lampOn > 0 && (d.lantern || t === lead)) {   // (lit by the hour, as every lamp: E.lampOn)
        // the one who leads carries a lantern every night, whatever they are (held at their side, half way up): out in the dark
        // it is what one sees by - the road and the trunks within its pool, beyond it the silhouettes. At a stop
        // it is set down on the ground beside them, still lit (it went out at every stop: a night's sit by a vista had no light
        // at all - the TV's Skyreach tick that sent none)
        const s0 = list[0] || { w: 16, h: 24 }, down = !!w.piece;
        const [ox, oy] = down ? [11, -3] : d.lantern || [Math.round(s0.w * 0.3), -Math.round(s0.h * 0.45)], lx = hx + (t.flip ? -ox : ox);
        lanterns.push([lx, feet + oy]);
        // its flame's heat: settling toward a level that is nudged now and then, so the light breathes, never blinks
        if ((t.lampKick = (t.lampKick || 0) - (this.dtLast ?? 1 / 30)) <= 0) { t.lampKick = 0.08 + Math.random() * 0.25; t.lampWant = 0.8 + Math.random() * 0.2; }
        t.lampHeat = (t.lampHeat ?? 0.9) + ((t.lampWant ?? 0.9) - (t.lampHeat ?? 0.9)) * Math.min(1, (this.dtLast ?? 1 / 30) * 6);
        this.lights.push(this.held([lx, feet + oy, PW.lightCol("lantern"), this.lanternReach(feet), t.lampHeat * this.lampOn], feet, [hx - s0.w / 2 - 2, feet - s0.h, hx + s0.w / 2 + 2, feet + 1]));
      }
    }
    // the fireflies' own light, as they flash (fx.js: they answer each other), on what is near them
    items.sort((a, b) => a[0] - b[0]);
    for (const it of items) if (!it[7]) it[3] = this.groundX(it[3], it[0]);   // each stands on the receding ground at its feet's row (on the road: as it was)
    // shadows first, all of them, so none falls across someone standing in front
    for (const it of items) {
      const [, key, img, x, y, flip, who, airborne, rv] = it;
      if (!img || airborne || key.startsWith("fire") || key.startsWith("relic") || (rv ?? 1) < 0.99) continue;   // (a thing still going up casts its shadow once it stands)
      const f = who ? (this.life.facing(who, x) ?? flip) : flip;
      it[5] = f;
    }
    const last = items.reduce((m, it) => Math.max(m, it[0]), FEET_Y); this.partyRow = last;
    for (const [row, key, img, x, y, flip, who, , rv] of items) this.atRow(row, () => {
      this.reveal = rv ?? 1;
      if (key === "rock") {                            // the stone a waiting traveler sits on: a shaded boulder, lit from the right
        // a boulder of the country's own stone, rounded all round (a flat bar under it read as a grey slab under the
        // walker's feet in every country, the same grey everywhere), moss on its shoulder where it is green
        const rg = this.world.region, nm = "sit-rock|" + rg;
        // (small - narrower than the one sitting on it - and sat in the verge: the grass round its foot, a dark line where it
        // meets the ground; wider than the traveler it still read as a grey slab under them in every scene)
        const sn = !!PW.seasonReg(rg, this.world.scene[1]).snow, nm2 = nm + (sn ? "|w" : "");
        if (!PW.propReady(nm2)) PW.prop(nm2, 12, 8, (L) => { const st = PW.stoneOf(rg), R = PW.seasonReg(rg, sn ? "winter" : "summer"), gr = R.grass || [110, 140, 80];
          PW.blob(L, 6, 5, 4.2, 2.8, st, { seed: 5, rough: 0.3 });
          L.faced([0, 0.3], () => { for (let x = 2; x < 10; x++) L.px(x, 7, PW.mul(gr, 0.55)); });                     // where it meets the ground
          L.faced([0, -0.4], () => { for (const x of [1, 2, 4, 8, 10]) { L.px(x, 6, PW.mul(gr, 0.92)); if (x % 4 === 0) L.px(x, 5, PW.mul(gr, 1.04)); } });   // grass round its foot
          if (sn) L.faced([0, -0.8], () => { for (let x = 4; x < 9; x++) L.px(x, 2, [232, 238, 248]); }); });
        PW.blitProp(this, nm2, x, y + 1, LS); this.reveal = 1;
        return;
      }
      const s = this.sprite(key, img, LS, h, flip), sx0 = this.snap(x - s.width / 2), sy0 = y - s.height + 1;
      this.blit(s, sx0, sy0);
      if (key.startsWith("char") || key.startsWith("crit")) this.life.rim(key, img, this.snap(x - s.width / 2), y - s.height + 1, flip, LS);
      if (who && PW.decorate) PW.decorate(this, who, this.snap(x - s.width / 2), y - s.height + 1, s.width, LS, y);
      if (who && this.life.snow > 0.3 && (who.standT || 0) > 15 && img.rgba) {   // standing about in the snow, it settles on a hat and shoulders
        const cap = who.capTop || (who.capTop = new Map()); let tops = cap.get(key);
        if (!tops) { tops = [];
          for (let cx = 0; cx < img.w; cx++) for (let cy = 0; cy < img.h; cy++) if (img.rgba[(cy * img.w + cx) * 4 + 3] > 40) { tops.push([cx, cy]);
            break; } cap.set(key, tops); }
        g.fillStyle = PW.litCss([240, 244, 252], LS); const k = Math.min(1, ((who.standT || 0) - 15) / 40);
        for (const [cx, cy] of tops) if (PW.hash01(cx, 2203) < k) g.fillRect(sx0 + (flip ? img.w - 1 - cx : cx), sy0 + cy, 1, 1); }
      this.reveal = 1;
    });
    this.atRow(last + 0.2, () => {                        // what they hold and sit round: before them
      if (flameAt) { const [fl, fx, fb] = flameAt; fl.draw(g, this.groundX(fx, FEET_Y - 4), fb); }   // the flame and its embers over the hearth (own light: drawn as it is)
      g.fillStyle = css(grade(LS, [1, 214 / 255, 120 / 255]).map((v) => v * 255));
      // each a lantern you can read as one (not a bare coloured dot by the hand): a ring to hold it by, a
      // dark cap, the lit glass, a dark foot
      const lampGlass = g.fillStyle, lampIron = "rgb(118,84,54)";   // its frame, warm in its own light (dark iron could not be seen at night)
      for (const [lx, ly] of lanterns) { const x = this.snap(Math.trunc(lx) - 1), y = Math.trunc(ly) - 1;
        g.fillStyle = lampIron; g.fillRect(x, y - 2, 1, 1); g.fillRect(x + 1, y - 2, 1, 1); g.fillRect(x - 1, y - 1, 4, 1); g.fillRect(x, y + 3, 2, 1);
        g.fillStyle = lampGlass; g.fillRect(x, y, 2, 3); }
      if (w.piece && w.piece.kind === "fish") {
        const party = w.cast.find((t) => t.state === "party");
        if (party) {
          const fx = this.snap(party.x - w.camXf);
          this.pxLine(fx + 6, FEET_Y - 6, fx + 26, FEET_Y - 30, PW.litCss([110, 80, 56], LS));
          const pond = this.lakes.at(w.scene, fx + 34);      // the line goes into the pond in front, never the far water
          if (pond) {
            this.pxLine(fx + 26, FEET_Y - 30, fx + 34, pond[0] + 3, "rgb(210,210,210)");
            const tp = Math.floor(this.t * 0.6); if (tp !== this.fishDip) { this.fishDip = tp; this.pokeWater(fx + 34, pond[0] + 3, 0.5); }   // the float bobbing: its rings are the water's (water.js)
          }
        }
      }
      if (w.piece && w.piece.kind === "skip") this.skipStone(w, LS);
    });
  }
  settleAt(x, y, col) {
    const w = this.world, gr = this.life && this.life.ground; if (!gr || y < G0 + 3) return false;
    return gr.settle(Math.round(w.camX + W / 2 + (x - W / 2) / this.groundScale(y)), Math.round(y), col);
  }
  /* Flowers close at night: from dusk each flower head in the grass folds to a green bud, one here and one there
   * as the light goes, and opens again as the sun comes up; nothing drawn by day. */
  flowersClose(c, x, LS) {
    const el = this.world.sun()[0], k = el > 6 ? 0 : el < -6 ? 1 : (6 - el) / 12; if (k <= 0) return;
    const R = PW.seasonReg(this.world.region, this.world.scene[1]), bud = PW.litRgb((R.grass || [100, 140, 70]).map((v) => v * 0.8), LS);
    const g = this.g, f = c.flowers; g.fillStyle = `rgb(${bud})`;
    for (let j = 0; j < f.length; j += 2) { if (PW.hash01((f[j] >> 1) + c.k * 256, f[j + 1]) > k) continue; const y = f[j + 1];
      g.fillRect(this.groundX(x + f[j], y), y, 1, 1); }   // (both pixels of a head together)
  }
  /* Rain seen from far off: falling from a cloud's base (row top) Z metres away to the land, across wd px from x0. Its drops fall some 7 m/s through the wind under the cloud,
   * each carried downwind as it falls, so the curtain slants by that wind and its streaks run down it at the drops' own speed at that distance. Its picture is made once (key: whose it is) and
   * slid along itself; again when its colour, its slant or its size has moved a step. k: how hard it rains. */
  rainFrom(key, x0, wd, top, Z, k, LS) {
    const bot = Math.round(PW.HORIZON) + 8, hh = bot - Math.round(top), P = 24; if (hh < 6 || k <= 0.02 || x0 > W + hh || x0 + wd < -hh) return;
    const v = this.life ? this.life.velocityAt(Math.max(0, Math.min(W, x0 + wd / 2)), PW.PAR.far, 300) : 4, sl = Math.round(v / 7 * 20) / 20, lean = Math.max(-1.5, Math.min(1.5, sl)), w = Math.round(wd / 4) * 4, n = hh + P;
    const col = [0, 1, 2].map((i) => Math.round((LS.top[i] * 0.35 + LS.haze[i] * 0.55) * LS.gradeK * 64) * 4), ck = col + "|" + lean + "|" + w + "|" + hh, pad = Math.ceil(Math.abs(lean) * n) + 2, M = this.rainCv || (this.rainCv = new Map());
    let e = M.get(key); if (!e || e.k !== ck) {
      if (M.size > 24) M.clear(); const cv = mkCanvas(w + 2 * pad, n), cg = cv.getContext("2d"), sd = PW.strHash(String(key)); cv.gnote = 1;   // (translucent: not a surface)
      // (a grey veil over what lies behind it, thickest in its middle and thinning at its sides in ragged strands, the streaks a little heavier in it)
      const lay = (a, on) => { cg.fillStyle = `rgba(${col},${a})`; cg.beginPath(); on(); cg.fill(); };
      const heavy = (x) => Math.min(1, Math.min(x, w - x) / (0.35 * w)) * (0.6 + 0.8 * PW.fbm1((x + sd % 997) / 9, sd % 991, 2));
      for (const [a, least] of [[0.3, 0.2], [0.3, 0.5], [0.3, 0.75]]) lay(a, () => { for (let x = 0; x < w; x += 2) if (heavy(x) > least) for (let y = 0; y < n; y += 3) cg.rect(Math.round(pad + x + lean * y), y, 2, 3); });
      lay(0.35, () => { for (let x = 0; x < w; x += 2) if (heavy(x) > 0.3) for (let y = 0; y < n; y += 3) if (PW.hash01(sd + x * 31 + Math.floor((y % P) / 3), 1902) > 0.6) cg.rect(Math.round(pad + x + lean * y), y, 1, 3); });
      M.set(key, e = { cv, k: ck }); }
    const g = this.g, dy = P - Math.floor((this.t * 7 * PW.CAM.F / Z) % P), ga = g.globalAlpha; g.globalAlpha = ga * 0.7 * k;
    g.drawImage(e.cv, 0, dy, e.cv.width, hh, Math.round(x0 - pad - lean * dy), Math.round(top), e.cv.width, hh); g.globalAlpha = ga;
  }
  /* A footfall of something huge (the colossus, the moss turtle): k 0..1, how hard it lands here. The ponds in view ring
   * from their middles (the wave field), snow loosens on the near boughs (life.shake: clumps drop), and a heavy one now
   * and then puts the birds up (a skein off the fields). The cause shows: the world answers the step. */
  quake(k, source = W/2) {
    if (k <= 0.02) return;
    const w = this.world;
    for (let x = 20; x < W - 20; x += 36) { const p = this.lakes.at(w.scene, x); if (p) this.pokeWater(x, Math.round((p[0] + p[1]) / 2), 0.35 * k / (1 + ((x-source)/120)**2)); }
    if (this.life && k >= (this.life.shake || 0)) { this.life.shakeX = source; this.life.shake = k; }
    if (k > 0.5 && this.t - (this.birdsUpT ?? -1e9) > 90 && w.rng.random() < 0.35) { this.birdsUpT = this.t; w.events._new_birds = 1; }
  }
  /* A traveler skipping stones on the pond in front: every few seconds a flat stone goes out low over the
   * water and hops - each hop shorter and lower and quicker than the last - and at every touch the water rings (the wave
   * field: water.js), until it sinks with a last small ring. Speed vs degree: a small stone, a few pixels a hop. */
  skipStone(w, LS) {
    const party = w.cast.find((t) => t.state === "party"); if (!party) return;
    const fx = this.snap(party.x - w.camXf), pond = this.lakes.at(w.scene, fx + 30); if (!pond) return;
    const seed = (w.piece.seed || 1) + Math.floor(this.t / 7), n = 3 + Math.floor(PW.hash01(seed, 71) * 4), ph = this.t % 7;   // a throw every seven seconds
    const yw = Math.round(pond[0] + 2 + PW.hash01(seed, 72) * Math.max(0, pond[1] - pond[0] - 4)), hops = [];
    let x = fx + 6, t = 0.5, len = 12 + PW.hash01(seed, 73) * 6, ht = 3.5, dur = 0.45;
    hops.push([x, FEET_Y - 10, x + 14, yw, 0, t, 6]); x += 14; t += 0.45;   // out of the hand, down to the water
    for (let k = 0; k < n; k++) { hops.push([x, yw, x + len, yw, ht, dur, 0]); x += len; t += dur; len *= 0.68; ht *= 0.7; dur *= 0.78; }
    let at = 0.5; const g = this.g; g.fillStyle = PW.litCss([107, 102, 97], LS);
    this.skipped = this.skipped || {};
    for (let k = 0; k < hops.length; k++) {
      const [xa, ya, xb, yb, hh, d, arc] = hops[k], start = k === 0 ? 0.5 : at, end = start + (k === 0 ? 0.45 : d);
      if (ph >= start && ph < end) { const u = (ph - start) / (end - start), px = xa + (xb - xa) * u, py = ya + (yb - ya) * u - Math.sin(Math.PI * u) * (hh + arc);
        g.fillRect(this.snap(px), Math.round(py), 2, 1); }
      const key = seed + ":" + k;
      if (ph >= end && !this.skipped[key]) { this.skipped[key] = 1; this.pokeWater(xb, yb, k === hops.length - 1 ? 0.6 : 0.9);   // it touches the water (the last time, it sinks)
        // and throws up a crown of spray where it touches, the first touches the highest (a stone a pixel across was all there
        // was to see of a throw)
        if (this.fx && k < hops.length - 1) { const S = this.fx.splashes, up = Math.max(1, 3 - k); for (let j = 0; j < up; j++) S.push({ x: xb * 2, y: (yb - j) * 2, z: 1, life: 0.22 + 0.05 * j }); } }
      at = end;
    }
    if (ph < 0.2) this.skipped = {};
  }
  drawBig(LS, dt) {
    const w = this.world;
    if ("_new_dragon" in w.events && !this.dragon) {
      delete w.events._new_dragon;
      this.dragon = { x: W + 70, y: w.rng.uniform(H * 0.12, H * 0.3), vx: -w.rng.uniform(12, 20), t: 0 };
    }
    if ("_new_colossus" in w.events && !this.colossus) {
      delete w.events._new_colossus;
      const d = w.rng.random() < 0.5 ? 1 : -1;
      this.colossus = { x: d > 0 ? -40 : W + 40, vx: 1.6 * d, t: 0 };
    }
    const h = PW.CAM.lens.hazeOf(LS, 0.18);   // (the dragon: over the middle hills, about 600 m off by the lens)
    if (this.colossus) {
      const c = this.colossus; c.x += c.vx * dt; c.t += dt;
      // hazed as what stands between the far hills and the middle ones (it walks behind the middle hills), in the stone of
      // the country it walks in (a far colour of its own: it fits in)
      const R = PW.seasonReg(w.region, w.season), st = (R.far || [130, 150, 170]).map((v, i) => (v * 0.55 + [70, 80, 96][i] * 0.45) * 0.78);
      const fi = Math.trunc(c.t / 1.8) % 4, name = PW.dyed("colossus@" + fi, "stone", st), s = this.sprite(name, PW.madePic(name), LS, PW.CAM.lens.hazeOf(LS, PAR.skyfar), c.vx < 0);   // (2.4 km: past the middle hills, before the far ranges)
      if (fi !== c.fi && fi % 2 === 0 && c.fi != null) this.quake(0.75,c.x);   // a foot comes down (frames 0 and 2: the contacts of its stride)
      c.fi = fi;
      this.blit(s, c.x - s.width / 2, Math.trunc(HORIZON + 6 - s.height));
      if (c.x < -80 || c.x > W + 80) this.colossus = null;
    }
    if (this.dragon) {
      const d = this.dragon; d.x += d.vx * dt; d.t += dt; d.y += Math.sin(d.t * 0.8) * 3 * dt;
      // three beats, then a long glide on spread wings, sinking a little; then beat again to climb
      const cyc = d.t % 6.5, gliding = cyc > 2.4, fi = gliding ? 6 : Math.trunc(cyc * 7.5) % 6;
      if (gliding) d.y += 2.2 * dt; else d.y -= 2.4 * dt;
      const s = this.sprite(`dragon|${fi}`, PW.madePic("great-dragon@" + fi), LS, h, true);
      this.blit(s, d.x - s.width / 2, Math.trunc(d.y + 40 - s.height));   // (each frame from the same row up)
      if (d.x < -90) this.dragon = null;
    }
  }

  /* The next country's scenery, built ahead: in the last forty seconds before a crossing, the pieces of every
   * layer that its edge will uncover first are asked for, so it comes in drawn, not as blank blocks. */
  prefetchCrossing() {
    const w = this.world, gm = w.game;                  // (in a game, the player's border and the way chosen at the fork: game.js)
    if (w.prev || w.pins.region || this.t - (this.preT || 0) < 1) return;
    if (gm ? !gm.choice || gm.trigger - w.camXf > 700 : !w.visitEnd || w.visitEnd - w.now > 40e3) return;
    this.preT = this.t;
    const v = gm ? { region: gm.choice } : w.visitAt(w.visitEnd + 1), sc = [v.region, w.scene[1]];
    if (v.region === w.region) return;
    const cam = gm ? gm.trigger : w.camXf + w.speed * Math.max(0, (w.visitEnd - w.now) / 1000);   // where the camera will be when it starts
    for (const [name] of PW.LAYERS) {
      const lname = name === "fg" ? "fg@" + this.life.fgPose : name, x0 = cam * PAR[name] + W + TRANS_EDGE - 140;
      for (let k = Math.floor(x0 / CW); k <= Math.floor((x0 + W * Math.min(1, PAR[name]) + 300) / CW); k++)
        this.request(this.key(sc, lname, k), [sc[0], sc[1], lname, k, CW, w.seed, name === "far" ? w.stones : 0]);
    }
  }
}

Object.assign(PW, { Engine });
})(typeof self !== "undefined" ? self : this);
