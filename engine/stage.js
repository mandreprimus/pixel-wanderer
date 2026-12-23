/* The stage: the engine's frame (ENGINE.md decision 6). It streams the pieces of each layer from the builders,
 * draws the layers far to near lit on the chip, records the G-buffer from what is drawn (gbuffer.js, gbgl.js), runs the
 * passes over it (shadows and mirrors on the ground, the lamps, the low air, the halos: gpass.js, shadow.js, reflect.js,
 * light.js) and the effects (fx.js). It knows no content: a project makes its frame by extending it (Pixel Wanderer:
 * engine.js, class Engine extends PX.Stage) and filling the hooks below - each is called at its place in the frame, and
 * each has a default that does nothing (or the plainest thing), so a project fills only what it has.
 *
 * What the stage is lent by its project:
 *   world   the scene's state, the project's: camX / camXf (the camera's place along the way, the path's px, unrounded:
 *           each layer and each row of the ground puts its own scroll on the screen's grid once), scene ([place, land key]: which pieces), region (the place now: px.js places), seed, weather,
 *           now (ms), sun() -> [elevation, azimuth], date(), hour(), temp (C, optional), sky (optional: moon(now)).
 *   env     the air near the ground, the project's (Pixel Wanderer's life.js): U (the ten-metre wind in m/s), airX
 *           (how far the air has drifted), air (an air.js grid of smoke and steam, or null), airAt(x), gustAt(x, z, h),
 *           glowBoost() (lights brightened by music: 1). PX.STILL until it gives one: still air, no smoke.
 *   water   the ponds' state, optional (Pixel Wanderer's lakes.js): icy, deepWord (open water's colour word), field (the
 *           wave field: poke(x, y, amt)), calmNow().
 *   opts    { scale, workers, workerUrl (the project's builder: worker.js), analyser, playing }.
 *
 * The hooks, in the order a frame calls them (frame below):
 *   beginFrame(dtReal, dtWorld)      the project's world moves on
 *   (the entities, this.ents - PX.Scene: their systems run after beginFrame, and after each layer's layerAfter those set
 *   in it are drawn and their lights noted: entsLayer)
 *   lightBegin(dtReal, dtWorld) -> LS the light's state (sky.js lightState with the project's inputs), its wetness, the
 *                                    shadow's direction (sdFrame); the stage then lays on the sun or moon, the ranges'
 *                                    shade, the painter
 *   grade(LS)                        the day's mood on the light (the painter's: Pixel Wanderer's rhythm.js)
 *   lightSet(LS, dtWorld)            the light is known: what changes with it (the air near the ground, wetness)
 *   drawSky(LS, dtWorld)             the sky behind everything (default: the light state's three colours, banded)
 *   drawAir(LS, dtWorld)             what is in the sky (default: the clouds)
 *   beforeLayers(LS)                 before the first layer
 *   drawLayerNow(name, LS, dtWorld)  one layer (default: drawLayer of world.scene)
 *   layerAfter(name, LS, dtWorld)    after a layer, before its lights glow (default: the ground's cloud shadows and shafts)
 *   afterGround(LS)                  the ground's shadows and mirrors laid, before the nearer layers
 *   afterLight(LS)                   every pass that lays the picture again from the G-buffer done
 *   effects(LS, dtWorld)             on the effects' scale (twice the art's), before the particles
 *   fxUpdate(LS, dtWorld)            the particles moved (default: the world's weather falling in still air)
 *   effectsAfter(LS, dtWorld)        after the particles are drawn
 * and, inside drawLayer, for each layer's pieces: layerUnder, glides, pieceName, pieceArgs, standIn, layerAlpha,
 * drawPiece, groundPiece, pieceAfter, groundSurface, layerAhead; elsewhere opensOf (a piece's opening), depthFirst
 * (depths laid before the records: buildDepth), depthMade, cloudShower. Each is described where its default is. */
(function (G) {
"use strict";
const PX = G.PX;
const { W, H, HORIZON, G0, LAYERS, PAR, DEPTH, HW, HH, WEATHER_CLOUDS, lerp, v3, sc3, clip3, clamp } = PX;
const { FEET_Y } = PX;   // (gen.js: the shared rows)
/* What a frame drew, in the order drawn (this.gb.rec): the G-buffer is made from these records, on the processor
 * (buildDepth) and on the chip (gbChip). Each is an array led by its kind:
 *   [REC.PIECE, piece, x, layerName, clip]                         a layer's piece (its own runs, facings and depth)
 *   [REC.POND, piece, x, layerName, clip]                          the water in a piece of the ground, laid before what floats on it and before the ground round it
 *   [REC.IMAGE, src, x0, y0, flip, sy0, sy1, layerName, sx0, sx1, graw, img, par, xs, ys]   (par: its own pace when the drawing gave one, E.gbPar; xs, ys: x0, y0 on the screen's grid)   a lit image (a sprite, a prop): the rows
 *                                                                  sy0..sy1 and columns sx0..sx1 of src drawn at x0, y0
 *   [REC.FILL, glow, x0, y0, x1, y1, layerName, styleWord, face, shade, par, box, material]   (box: [x0, y0, x1, y1] on the screen's grid)   a rectangle filled (glow 255: a light's own fill;
 *                                                                  shade: the sun kept from it already in its colour, 0..255)
 *   [REC.SURFACE, x0, y0, x1, y1, zRow(gy), material, layerName, d32, canvas]   a surface given whole (the sea): flat, facing the sky, made of material
 * A light is an array too, of two shapes: a piece's own lights (c.lights, made with the land) are
 *   [x, y, col 0..1, radius, beam, footRow, rootX]  (beam: a lighthouse's period, or 0; foot and root: a light on a
 *   standing thing goes with it), and the frame's lights (this.lights, what light.js lights by) are
 *   [x, y, col 0..1, radius, strength, beam]  with .z set when a held light has its own depth (held()). */
const REC = PX.GB_REC = { PIECE: 0, IMAGE: 1, FILL: 2, SURFACE: 3, LAND: 4, POND: 5 };   // (LAND: a strip of the receding land, landmesh.js note)
const CW = 256;                                         // chunk width

const mkCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const css = (c) => `rgb(${clamp(Math.round(c[0]), 0, 255)},${clamp(Math.round(c[1]), 0, 255)},${clamp(Math.round(c[2]), 0, 255)})`;
const q = (arr, k) => arr.map((v) => Math.round(v * k)).join(",");

const w32 = (a) => a ? (a.w32 || (a.w32 = new Uint32Array(a.buffer, a.byteOffset, a.length >> 2))) : null;   // (colours, a word a pixel)
/* The grade applied to one colour (0..1). */
const grade = (LS, c) => c.map((v, i) => v * LS.gradeK + LS.gradeAdd[i]);
const lightKey = (LS, h) => Math.round(LS.night * 10) + "|" + (LS.asleep ? "z" + Math.round(LS.asleep * 24) + "|" : "") + (LS.keys ? LS.keys.hues.join(",") + "|" : "") + (LS.sunL ? q([LS.sunL.x, LS.sunL.y, LS.sunL.z, LS.sunL.k], 128) + "|" : "") + q(LS.mult, 48) + "|" + q(LS.haze, 48) + "|" + Math.round(h * 48) + "|" + Math.round(LS.gradeK * 64) + q(LS.gradeAdd, 255) + "|" + Math.round((LS.split || 0) * 16) + "|" + (LS.wet ? LS.wet + "," + (LS.rainTilt || 0) + "," + (LS.dry || 0) : 0) + "|" + (LS.shadeQ ? LS.shadeQ.join(",") : "-") + "|" + (LS.src ? q(LS.src.D, 64) + q(LS.src.Hu, 64) + q(LS.src.Hd, 64) : "") + (PX.airLum != null ? "|a" + PX.airLum : "");

/* The light's direction for the drawing rules (lighting.js ruleDir), as a key: a base made for it serves every light from it. */
const dirKey = (P) => q(PX.ruleDir(P),128)+"|"+Math.round((P.sun?.z || 0)*64);

/* The workers: least-busy dispatch, a callback per job; what is on the screen first (now). What takes seconds and nothing waits on ("make": a prop of many parts) goes one at a time, once no other work is asked for, and its worker
 * counts as full meanwhile: the land and the sky never stand in line behind it. */
/* How the wind moves a live thing of material m (gen.js Layer.bend's mat), against what the motion was made for - a reed
 * standing, a lantern hung: k scales its lean or swing (a stiff stem less, grass more, a steel sign hardly), fl how much
 * it flaps (reactions.js PX.windResponse: from its stiffness, density and thickness). None given: as made. */
function windOf(m, hang, ht) {
  if (m == null || !PX.windResponse) return { k: 1, fl: 0 };
  const L = Math.max(0.05, ht * 0.07), r = PX.windResponse(m, L, 8), ref = PX.windResponse(hang ? "lamp glass" : "reed", L, 8);
  const k = hang ? Math.tan(r.hang * Math.PI / 2) / Math.max(1e-6, Math.tan(ref.hang * Math.PI / 2)) : r.lean / Math.max(1e-6, ref.lean);
  return { k: Math.max(0, Math.min(2.5, k)), fl: r.flutter };
}
class Pool {
  constructor(n, url) {
    this.ws = []; this.load = []; this.cbs = new Map(); this.id = 0; this.first = []; this.then = []; this.slow = []; this.making = -1;
    for (let i = 0; i < n; i++) {
      const w = new Worker(url);
      w.onmessage = (e) => {
        const { id, out, err, tone } = e.data, cb = this.cbs.get(id);
        if (tone && out) out.tone = tone;                // (a base's rule tones ride beside it: lighting.js ruleBase)
        this.cbs.delete(id); this.load[i]--; if (this.making === id) { this.making = -1; this.load[i] -= 8; }
        if (err) { console.warn("wanderer worker:", err); const F = PX.failures || (PX.failures = []); if (F.length < 20) F.push(String(err).split("\n").slice(0, 3).join(" ")); }   // (a piece that could not be built leaves a hole in the world: the checks hold the page to none, tests/run)
        if (cb) cb(err ? null : out);
        this.next();
      };
      this.ws.push(w); this.load.push(0);
    }
  }
  run(job, args, cb, now = false) { (job === "make" ? this.slow : now ? this.first : this.then).push([job, args, cb]); this.next(); }
  /* Each worker holds two jobs at most, the one it does and the one after: the rest wait here, so what is on the screen goes before all that is made ahead. */
  next() { for (;;) { const q = this.first.length ? this.first : this.then; if (!q.length) break; let i = 0; for (let k = 1; k < this.ws.length; k++) if (this.load[k] < this.load[i]) i = k; if (this.load[i] >= 2) break; this.send(i, ...q.shift()); }
    if (this.slow.length && this.making < 0 && !this.cbs.size) { this.making = this.id + 1; this.send(0, ...this.slow.shift()); this.load[0] += 8; } }
  send(i, job, args, cb) { const id = ++this.id; this.cbs.set(id, cb); this.load[i]++; this.ws[i].postMessage({ id, job, args }); }
  get busy() { return this.cbs.size + this.first.length + this.then.length + this.slow.length; }
  close() { this.ws.forEach((w) => w.terminate()); this.cbs.clear(); this.first = []; this.then = []; this.slow = []; }
}

/* The clouds as things in the world (sky.js "the sky in depth"): each puff at its distance Z and altitude A,
 * moved by the wind aloft in metres and seen through the one camera; the sheets (a deck, altocumulus, cirrus) each one
 * plane of cloud at its altitude, drawn by the builders as the screen sees it (sky.js renderSheet). New shapes are built
 * in the workers. walk: how far the sky has moved with the camera, in metres (PX.skyWalk a camera pixel). */
const windAloft = (A, U) => U * 1.52 * (1 + A / 8000);   // m/s (U: the ten-metre wind in m/s: life.js)
class CloudField {
  constructor(seed, pool) {
    this.rng = new PX.Rng(seed + 5); this.pool = pool;
    this.clouds = []; this.pending = 0; this.target = 4; this.weather = "clear"; this.sheets = []; this.walk = 0; this.shadeWind = 0;
  }
  setWeather(weather, seed, lean = null) {   // lean: { sheetK, grand, side } - the sheets' chances times sheetK (a sunrise's high cloud); grand: a painter's sky (great masses)
    this.weather = weather; this.lean = lean;
    const r = new PX.Rng(seed), [lo, hi] = WEATHER_CLOUDS[weather][1], kinds = WEATHER_CLOUDS[weather][0];
    this.target = r.integers(lo, hi + 1);
    for (const c of this.clouds) if (!c.pose && !kinds.includes(c.kind) && !(c.kind === "congestus" && weather === "clear")) c.going = true;   // (the weather turned: what it does not hold evaporates)
    // its sheets: the deck at the weather's own height; on a clear day now and then a veil of cirrus or a field of altocumulus
    const want = [];
    for (const [kind, p, c0, c1] of PX.WEATHER_SHEETS[weather]) if (r.random() < Math.min(0.95, p * (lean && kind !== "deck" ? lean.sheetK || 1 : 1))) want.push({ kind: kind === "deck" ? "deck" : kind,
      A: PX.SHEET_ALT[kind === "deck" ? weather : kind], cov: r.uniform(c0, c1), theta: kind === "deck" ? 0 : r.uniform(-0.7, 0.7),
      ou: r.uniform(0, 512), ov: r.uniform(0, 512), dark: weather });
    for (const s of this.sheets) { const n = want.find((q) => q.kind === s.kind && q.A === s.A); if (n) { s.cov = n.cov; s.dark = n.dark; s.going = false; s.key = null; want.splice(want.indexOf(n), 1); } else s.going = true; }
    for (const n of want) this.sheets.push(Object.assign(n, { vis: this.sheets.length || this.clouds.length ? 0 : 1, wind: 0, img: null, key: null, pending: false }));
    this.sheets.sort((a, b) => b.A - a.A);              // (highest first: the farthest along any ray)
  }
  spawn(scatter, forming = false) {
    const r = this.rng, kinds = WEATHER_CLOUDS[this.weather][0], conv = this.conv || 0, { F, HOR } = PX.CAM;
    // a summer afternoon's convection: now and then a towering cloud, and some of those trail a shower
    // (a painter's sky over a view - Constable's and Bierstadt's: a few great masses, banked and towering over the far land,
    // not a scatter of small puffs: lean.grand, while a vista is in view)
    const grand = this.lean && this.lean.grand && this.weather === "clear";
    const kind = this.weather === "clear" && ((this.summer && conv > 0.75 && r.random() < 0.18) || (grand && r.random() < (this.lean.side ? 0.6 : 0.4))) ? "congestus" : kinds[r.integers(kinds.length)], shower = kind === "congestus" && !grand && r.random() < 0.5;
    const [a0, a1] = PX.CLOUD_ALT[kind], A = r.uniform(a0, a1);
    // where it stands: the storm's towers and the afternoon's congestus far off over the land; the rest anywhere from
    // overhead to the horizon - a base row taken evenly, so as many lie low and small, far off, as stand high and large
    const Z = kind === "tower" ? r.uniform(16000, 40000) : kind === "congestus" ? r.uniform(7000, 22000) : PX.skyDist(A, r.uniform(grand ? HOR * 0.35 : 6, HOR - 5));   // (grand: banked lower, toward the horizon)
    const [s0, s1] = PX.CLOUD_SPAN[kind];
    const span = r.uniform(s0, s1) * (grand ? 1.7 : 1) * (this.summer && this.weather === "clear" && kind === "cumulus" && r.random() < 0.4 ? 1.5 : 1) * (this.weather === "clear" && kind === "cumulus" ? 0.75 + 0.5 * conv : 1);   // bigger as the afternoon builds
    const size = clamp(F * span / Z / PX.CLOUD_REFW[kind], 0.2, 3.6);
    this.pending++;
    this.pool.run("cloud", [kind, r.integers(1 << 30), size], (m) => {
      this.pending--; if (!m) return;
      // along: across the view (a fresh sky, or forming where it is), or just past the right edge
      // (lean.side: a painter's sky at a low sun - the masses banked toward the sun's side of the view, lit from it)
      const sd = grand && this.lean.side || 0, x = scatter ? (sd ? r.uniform(sd < 0 ? -60 : W * 0.35, sd < 0 ? W * 0.65 : W) : this.rises(kind, m)) : this.rightward ? -20 - m.ox - m.w : W + 20 - m.ox, X = this.walk + (x - W / 2) * Z / F;
      this.clouds.push({ kind, X, Z, A, x, y: PX.skyRow(A, Z), depth: clamp(1 - (Z - 2500) / 10000, 0, 1), m, surf: null, tk: null, vis: forming ? 0 : 1, shower });   // forming: condensing where it is, over minutes
      this.clouds.sort((a, b) => b.Z - a.Z);            // (far to near)
    });
  }
  /* A cloud with a shape and a way of its own, among the rest and lit, hazed, drifting behind the sheets and throwing its shadow as they do.
   * pose(t): its puffs at that moment (gen.js genCloud's form), made again every beat seconds; span: across, m; A, Z: its height and
   * distance, m; speed: over the ground, m/s, the way the wind goes. Gone when it has left the view. */
  add({ pose, span, A, Z, speed, beat = 0.7, seed = 1 }) {
    const { F } = PX.CAM, size = F * span / Z, c = { kind: "form", pose, span, A, Z, speed, beat, seed, size, t: 0, at: 0, depth: clamp(1 - (Z - 2500) / 10000, 0, 1), y: PX.skyRow(A, Z), surf: null, tk: null, vis: 1, pending: true };
    this.pool.run("cloud", [{ puffs: pose(0) }, seed, size], (m) => { if (!m) { c.gone = true; return; }
      c.m = m; c.pending = false; c.X = this.walk + ((this.rightward ? -m.ox - m.w : W - m.ox) - W / 2) * Z / F; c.x = W / 2 + (c.X - this.walk) * F / Z;
      this.clouds.push(c); this.clouds.sort((a, b) => b.Z - a.Z); });
    return c;
  }
  repose(c, dt) {
    c.t += dt; if (c.pending || c.t - c.at < c.beat) return;
    c.pending = true; c.at = c.t; this.pool.run("cloud", [{ puffs: c.pose(c.t) }, c.seed, c.size], (m) => { c.pending = false; if (m) { c.m = m; c.tk = null; } });
  }
  /* Where one forms across the view: a heap of cloud over the higher ground, whose sunlit slopes send the air up first (of three places, the one
   * the project's land stands highest under: this.high(x), 0 where it has none to say); any other kind anywhere. */
  rises(kind, m) {
    const at = () => this.rng.uniform(-60, W); let x = at(); if (!this.high || (kind !== "cumulus" && kind !== "congestus")) return x;
    const over = (q) => this.high(clamp(q + m.ox + m.w / 2, 0, W)); for (let k = 0, h = over(x); k < 2; k++) { const q = at(), n = over(q); if (n > h) { x = q; h = n; } } return x;
  }
  /* hour: the time of day, for the fair-weather clouds' day: few and small in the morning, forming where they
   * are and growing through the late morning and afternoon, thinning away again toward evening - each cloud condenses
   * or evaporates over minutes, nothing switched. U: the wind at the ground (life.js); camX the camera's place. */
  update(dt, U, camX, hour = 12, env = null) {
    const flow = h => env?.velocityAt ? env.velocityAt(W/2,1,h) : -windAloft(h,U);
    this.rightward = flow(1500) > 0;
    const { F } = PX.CAM;
    this.walk = camX * PX.skyWalk();
    // the wind carries each cloud in metres; how fast that crosses the screen is the camera's business (F / Z): a cloud
    // a few kilometres off crawls, whatever the wind aloft (not sliding at the ground's pace)
    for (const c of this.clouds) { if (c.pose) this.repose(c, dt); c.X += dt * (c.pose ? c.speed * (this.rightward ? 1 : -1) : flow(c.A)); c.x = W / 2 + (c.X - this.walk) * F / c.Z; c.y = PX.skyRow(c.A, c.Z); }
    this.shadeWind += dt * flow(1500);   // (the overhead clouds whose shadows cross the ground: engine.cloudDiscs)
    for (const s of this.sheets) { s.wind += dt * flow(s.A); s.vis = clamp(s.vis + dt / (s.going ? -60 : 60), 0, 1); }
    this.dropped = this.sheets.filter((s) => s.going && s.vis <= 0); this.sheets = this.sheets.filter((s) => !s.going || s.vis > 0);   // (dropped: their pictures freed by the engine)
    for (const c of this.clouds) if (c.pose && (this.rightward ? c.x + c.m.ox > W + 20 : c.x + c.m.ox + c.m.w < -20)) c.gone = true;
    this.clouds = this.clouds.filter((c) => !c.gone && c.x + c.m.ox + c.m.w > (this.rightward ? -400 : -20) && c.x + c.m.ox < W + (this.rightward ? 20 : 400) && (c.vis ?? 1) > 0);
    const fair = this.weather === "clear", conv = this.conv = fair ? Math.max(0, Math.min(1, (hour - 9) / 5)) * Math.max(0.15, Math.min(1, (20 - hour) / 3)) : 1;
    const target = fair ? Math.max(this.lean && this.lean.side ? 4 : 1, Math.round(this.target * (0.4 + 0.9 * conv))) : this.target;   // (a painter's sky at a low sun: its masses, whatever the hour's convection)
    const first = !this.clouds.some((c) => !c.pose) && !this.pending;
    // on a fresh sky clouds are scattered across the view; afterwards they enter from the right, or on a building afternoon form in view
    for (let n = this.clouds.filter((c) => !c.going && !c.pose).length + this.pending; n < target; n++) { const form = fair && !first && (conv > 0.3 || (this.lean && this.lean.grand)) && (this.rng.random() < 0.6 || !!(this.lean && this.lean.side));   // (the low sun's masses condense where they stand, on its side)
      this.spawn(first || form, form); }
    let live = this.clouds.filter((c) => !c.going && !c.pose);    // more than the sky holds now (the evening, the weather clearing): the extras evaporate
    for (let k = live.length - 1; k >= target + (fair ? 0 : 3); k--) live[k].going = true;
    for (const c of this.clouds) c.vis = Math.max(0, Math.min(1, (c.vis ?? 1) + dt / (c.going ? -150 : 200)));
  }
}
/* Still air: the env a stage has until its project lends one (no wind, no smoke, lights as they are). */
PX.STILL = { U: 0, airX: 0, gust: 0, strength: 0, wet: 0, air: null, airAt: () => 0, gustAt: () => 0, airAt3: () => 0, glowBoost: () => 1 };

class Stage {
  constructor(canvas, world, opts = {}) {
    this.world = world; this.opts = opts;
    this.env = PX.STILL; this.water = null; this.under = 0;
    this.S = opts.scale || 2;
    this.cv = canvas;
    canvas.width = W * this.S; canvas.height = H * this.S;
    // the picture is made on the graphics chip (WebGL2): the scene's context (gl2d.js: the 2D canvas's calls, drawn as
    // batched quads), the G-buffer made from the same drawing (gbgl.js, gbChip), the passes over it (gpass.js) and the
    // light on everything lit (chiplight.js). There is no other way to draw it: a screen without WebGL2 says so.
    const need = (what, f) => { try { return f(); } catch (e) { throw new Error("the graphics chip could not make " + what + ": " + e.message); } };
    this.g = need("the picture", () => new PX.GL2D(canvas));
    // (the G-buffer's cells an art pixel, opts.gbScale: [gx, gy] or one number for both. At [S, 1] - the screen's own
    // columns, the art's rows (the camera moves only across) - what the passes repaint lands where it is drawn as the
    // picture scrolls by half pixels; but the Pi's chip, bound by the pixels it fills, takes 50-90% longer a frame
    // (ENGINE.md "Motion"), so by default the art's size, 1)
    this.gbS = opts.gbScale || 1;
    this.gbGL = need("the G-buffer", () => new PX.GBufGL(this.g, W, H, this.gbS));
    this.gpass = need("the passes", () => new PX.GPass(this));
    this.chip = need("the light", () => new PX.ChipLight(this.g));
    this.g.imageSmoothingEnabled = false;
    this.pool = new Pool(opts.workers || 2, opts.workerUrl);
    this.chunks = new Map(); this.pending = new Set();
    PX.reliefLater = (src, packed) => this.pool.run("relief", [src.w, src.h, src.rgba, packed], (z) => {   // (normals.js normalsPacked)
      if (!z || src.nrmPacked !== packed) return; for (let i = 0; i < z.length; i++) packed[i * 4 + 2] = src.modelZ && src.modelZ[i] || z[i]; src.nrmV = (src.nrmV || 0) + 1; });
    this.fx = new PX.FX(world.seed, this.S / 2);
    this.fx.glow.onBody = (x, y, col, s, mat, id, z) => this.emitLight(x - 0.5, y - 0.5, 1, 1, col, s, z, mat, id);   // (at its own pace when it has one: a speck in the air)   // a glow's body gives off its light (emit.js)
    this.clouds = new CloudField(world.seed, this.pool);
    this.cloudWeather = null;
    this.sky = mkCanvas(W, H); this.skyReady = false; this.skyKey = null; this.skyAge = 1e9; this.skyBusy = false;
    this.spriteCache = new Map();
    this.lights = [];
    this.ents = new PX.Scene();                         // the things in the world as entities (entities.js): run each frame, drawn in their layer
    this.t = 0; this.missing = 0; this.shedding = []; this.sheds = [];
    this.frameMs = [];
    this.rimCache = new Map();
    this.ox = 0; this.noted = new Set(); this.afterMirror = [];
    this.gb = new PX.GBuffer(W, H); this.curLayer = "sky";
    this.feetY = FEET_Y; this.lightSeen = new Set(); this.shadow = new PX.Shadow(this);   // the one shadow (shadow.js)
    this.reflect = new PX.Reflect(this); this.shafts = new PX.Shafts(this);                 // every mirror, one way (reflect.js)
    this.lamps = new PX.Light(this);   // the light of all that shines: points in the world (light.js)
    this.landMesh = PX.LandMesh ? new PX.LandMesh(this) : null;   // the land as one receding surface (landmesh.js)
    this.falls = new PX.Falls(this);   // water leaving a lip, falling (falls.js)
    this.installGB();
  }
  /* ---------------------------------------------------------------- the hooks' defaults */
  beginFrame() {}
  /* The light's state: by default the place's own sky under the world's sun, the day's palette plain, no moon up. */
  lightBegin() {
    const w = this.world, [sel] = w.sun(), DP = {};
    const LS = PX.lightState(w.region, sel, w.weather || "clear", w.dayp || DP, (w.hour ? w.hour() : 12) < 12,
      w.moons ? w.moons() : [{ id: "moon", el: -40, az: 180, illum: 0.5, k: 1, col: null }], 0, null, null);
    this.lsLast = LS; this.sdFrame = this.shadowDir(LS); this.shBudget = 2; this.profBudget = 3;
    return LS;
  }
  grade() {}
  lightSet() {}
  /* The sky: by default the light state's colours from the top of the frame to the horizon, in bands of two rows. */
  drawSky(LS) {
    const g = this.g; this.low();
    for (let y = 0; y < H; y += 2) { const t = Math.min(1, y / HORIZON), c = t < 0.5 ? v3(LS.top, LS.mid, t * 2) : v3(LS.mid, LS.bot, (t - 0.5) * 2);
      g.fillStyle = css(grade(LS, c).map((v) => v * 255)); g.fillRect(0, y, W, 2); }
    this.skyReady = true;
  }
  drawAir(LS, dtWorld) { if (!PX.off || !PX.off.has("clouds")) this.drawClouds(LS, dtWorld); }
  beforeLayers() {}
  drawLayerNow(name, LS) { this.drawLayer(this.world.scene, name, 1, LS, true); }
  layerAfter(name, LS) { if (name === "ground") { this.cloudDiscs(LS); this.shafts.draw(LS); } }
  afterGround() {}
  afterLight() {}
  effects() {}
  fxUpdate(LS, dtWorld) {   // (the world's weather falls - rain, snow, a storm - in still air; a world with precip() says its kind and strength, eased)
    const w = this.world, [pk, pi] = w.precip ? w.precip() : [w.weather, 1];
    this.fx.update(dtWorld, pk, pi, this.env.U, null, LS.night, new Set(), 0, { gust: 0, airAt: () => this.env.U || 0, airAt3: () => this.env.U || 0, gustAt: () => 0, strength: 0, canopy: !!LS.canopy, pulse: 0 }); }
  effectsAfter() {}
  /* inside drawLayer: what lies under a layer's pieces (open water), whether a layer glides between pixels, a piece's name
   * and its builder's arguments, a piece standing in until one is built, a layer's see-through share (null: whole), a
   * piece drawn the project's own way (true when it did), what is laid on a piece of ground as it is drawn, what is laid
   * after each piece, what lies on the ground before what stands on it, pieces fetched and lit ahead. */
  layerUnder() {}
  glides() { return false; }
  pieceName(name) { return name; }
  pieceArgs(scene, key, name, lname, k) { return [scene[0], key.split("|")[1], lname, k, CW, this.world.seed]; }
  standIn() { return null; }
  baseReady(c, dk) { return c.empty || !c.rule || !!c.rb || !!(c.rbNext && c.rbNext.k === dk); }   // (its own base in, or come for this light)
  layerAlpha() { return null; }
  drawPiece() { return false; }
  groundPiece() {}
  pieceAfter() {}
  groundSurface() {}
  layerAhead() {}
  /* A piece's opening (a clearing built into it): the spans, and a suffix for its key. None by default. */
  recedes() { return false; }                            // (whether a place's land is the receding surface: the project's)
  opensOf() { return { list: null, sfx: "" }; }
  /* Depths laid before the frame's records (buildDepth): none by default. */
  depthFirst() { return null; }
  cloudShower() {}
  /* Where shadows fall: away from the sun (or a bright moon), longer as it gets lower (shadow.js asks it as sd). */
  shadowDir(LS) {
    // The scene looks south: the sun crosses it from the left (east, morning) to the right (west,
    // evening), over the land at noon. A shadow is the sun's direction reversed, laid on the ground
    // plane: sideways by sin(azimuth), toward the viewer by -cos(azimuth) (foreshortened), each times
    // cot(elevation). A crown has depth too, so a shadow is never thinner than a squashed silhouette.
    const w = this.world, [el, az] = w.sun(), md = LS.raw && LS.raw.moonDir, moon = md ? [md.el, md.az] : w.sky ? w.sky.moon(w.now) : [-90, 0];   // (the brightest moon up: sky.js lightSources)
    // alpha: the direct light's share of the light on a surface facing out (sky.js one light: lum D / the whole) - how
    // much a shadow, which takes all of it, takes of what is there; the moon's as the sun's (before: a guessed 0.38 of the
    // sun's diffuse factor, and a quarter of that by the moon)
    let e = el, a = az; const k = LS.src ? LS.src.dirShare : 0;
    if (LS.raw && LS.raw.moonSun) [e, a] = moon;
    if (e <= 0) return null;
    // (the shadow from where the sun - or the moon - stands, alone: a shadow is the light's ray from the
    // source past the caster to the ground, and where the eye is changes nothing of it. In the world's own axes (the road
    // runs east-west, we look south along +Z): ay, how far a shadow runs north (toward the eye's side of the road) for each
    // unit of its caster's height, cot(el) (-cos az) - negative when the sun stands north of west-east (a summer morning or
    // evening: the shadows fall south, behind what casts them as we see it); ax: east-west, cot(el) sin(az), in the
    // caster's own pixels. The camera only turns that place in the world into a place on the screen (shadow.js height). A
    // hand-set slope makes a noon sun's shadows ten times too long. A low sun's shadows run long: four times a thing's height at most, the sun at 14 degrees - within the
    // casters a bake gathers (shadow.js stills: three pieces either side), and still read as the thing that casts them: at six,
    // another crown's lacy shadow is drawn out across a near tree in horizontal streaks, a barcode.)
    const COT = 4, cot = clamp(1 / Math.tan(Math.max(4, e) * Math.PI / 180), 0, COT), r = a * Math.PI / 180;
    const ax = clamp(Math.sin(r) * cot, -COT, COT), c = -Math.cos(r) * cot, ay = c;
    // soft: how much wider a shadow's penumbra is than in clean air - the air's specks scatter the sun forward round the
    // edge (climate.js airState beta: haze, mist, dust), in quarter steps so the bakes are made again only when it shows
    const soft = Math.round((1 + 0.6 * ((LS.air && LS.air.beta) || 0)) * 4) / 4;
    return { dir: ax >= 0 ? 1 : -1, len: Math.abs(ax), ax, ay, alpha: clamp(k, 0, 1), soft };
  }
  /* The G-buffer is filled by what is drawn (gbuffer.js): the scene's one 2D context is watched, so whatever puts a
   * surface on the screen - a lit image from a source, an opaque fill - is noted with its stage, in the order drawn, and
   * nothing reaches the picture outside it. Only axis-aligned, unscaled-or-art-scale draws are surfaces (a shadow's
   * sheared silhouette, a turned-over sky band, the effects at twice the size are not). */
  installGB() {
    const g = this.gMain = this.g, E = this, dI = g.drawImage, fR = g.fillRect;
    g.drawImage = function (img, a, b, c, d, e, f, h, i) {
      if (arguments.length === 3) dI.call(this, img, a, b); else if (arguments.length === 5) dI.call(this, img, a, b, c, d); else dI.call(this, img, a, b, c, d, e, f, h, i);
      if (!E.gbOn) { if (E.curLayer === "sky" && img.graw && arguments.length === 3) E.gbSky(img, a, b); return; }   // (the sky's own colours, for what mirrors it: reflect.js)
      if (img.gnote) return;
      if (img.gsrc) E.gbImage(img, arguments.length, a, b, c, d, e, f, h, i);
      else if (E.gbAudit && this.globalAlpha >= 0.5 && this.globalCompositeOperation === "source-over") {   // (tools/gbuffer.js: who draws a picture the G-buffer is not told of)
        const st = new Error().stack.split("\n"), at = ((/Engine\.blit /.test(st[2]) ? st[3] : st[2]) || "").trim().replace(/\(?http[^)]*\/([^/]+:\d+):\d+\)?/, "$1");
        E.gbAudit[at] = (E.gbAudit[at] || 0) + 1; }
    };
    g.fillRect = function (x, y, w, h) {
      const sh = E.gbOn && E.curLayer === "ground" && E.gbFace == null ? E.shadeFill(this, x, y, w, h) : null;   // (a matte thing on the ground, in the shade where it stands)
      if (sh) { const st0 = this.fillStyle; this.fillStyle = sh; fR.call(this, x, y, w, h); E.gbFill(x, y, w, h); E.gbShK = 0; this.fillStyle = st0; return; }
      fR.call(this, x, y, w, h); if (E.gbOn) E.gbFill(x, y, w, h); };
    // Every fill asks the context's transform and fill colour, and the browser builds a new matrix and a new string for each
    // asking (thousands of fills a frame, 10-20 ms headless). Both kept here, forgotten only when changed.
    const P = Object.getPrototypeOf(g);
    for (const k of ["setTransform", "resetTransform", "transform", "translate", "scale", "rotate", "save", "restore"]) { const f = P[k];
      g[k] = function (...a) { E.mt = null; E.fs = null; return f.apply(this, a); }; }   // (restore brings back an old fill colour too)
    const fd = Object.getOwnPropertyDescriptor(P, "fillStyle");
    Object.defineProperty(g, "fillStyle", { configurable: true, get() { return E.fs ?? (E.fs = fd.get.call(this)); }, set(v) { fd.set.call(this, v); E.fs = null; } });
  }
  /* The stage things are drawn in now: the G-buffer notes surfaces only in the world's own layers (not the sky, not the effects). */
  stage(name) { this.curLayer = name; this.gbOn = PX.GB_STAGE_ID[name] > 0; }
  gbArt() {                                             // the context's transform, as art pixels, or null when it is not a plain one
    const m = this.g !== this.gMain ? this.g.getTransform() : this.mt || (this.mt = this.g.getTransform());   // (the scene's own context's kept until its transform changes: installGB)
    if (m.b !== 0 || m.c !== 0 || m.a <= 0 || m.d <= 0) return null;
    return m;
  }
  gbImage(img, n, a, b, c, d, e, f, h, i) {
    const g = this.g; if (g.globalAlpha < 0.5 || g.globalCompositeOperation !== "source-over") return;
    const m = this.gbArt(); if (!m) return;
    const S = this.S, k = m.a / S; if (Math.abs(k - 1) > 1e-6 || Math.abs(m.d / S - 1) > 1e-6) return;   // drawn at the art's own size only
    let sx0 = 0, sx1 = img.width, sy0 = 0, sy1 = img.height, dx = a, dy = b;
    if (n === 5) { if (c !== img.width || d !== img.height) return; }
    else if (n === 9) { if (c !== h || d !== i) return; sx0 = a; sx1 = a + c; sy0 = b; sy1 = b + d; dx = e - a; dy = f - b; }   // a part of it: a band of rows (a thing being put up, revealOf), a box of an atlas
    const src = img.gsrc, xs = Math.round(dx * m.a + m.e - this.ox) / S, ys = Math.round(dy * m.d + m.f) / S, x = Math.round(xs), y = Math.round(ys);
    this.gb.rec.push([REC.IMAGE, src, x, y, !!img.gflip, sy0, sy1, this.curLayer, sx0, sx1, img.graw || null, img, this.gbPar ?? null, xs, ys]);   // (img: the lit picture itself, for the chip's copy: gbChip; gbPar: its own pace, when the drawing gives one)
  }
  gbSky(img, a, b) {
    const m = this.gbArt(); if (!m || Math.abs(m.a / this.S - 1) > 1e-6) return;
    this.gb.skyRec.push([img.graw, Math.round((a * m.a + m.e - this.ox) / this.S), Math.round((b * m.d + m.f) / this.S), img.width, img.height, this.g.globalAlpha, img]);
  }
  /* The shade on a thing drawn live on the ground by fills (a catalog creature, a person, a prop): a fill whose colour is
   * the sun's light alone (PX.litCss, no shade asked: PX.litOf) takes what of the light reaches the ground under it
   * (lightLeft at its lowest row), as the sprites do pixel by pixel (shadeSprite). Each fill is asked at its own foot: a
   * figure drawn of many fills is shaded part by part, a thin shadow crossing it as a band. The shade asked once a frame
   * per two-pixel cell; the shaded colours kept. PX.off "livelight": not shaded. Returns the shaded colour, or null. */
  shadeFill(g, x, y, w, h) {
    if (g.globalAlpha < 0.5 || g.globalCompositeOperation !== "source-over" || (PX.off && PX.off.has("livelight"))) return null;
    const st = g.fillStyle, v = PX.litOf(st); if (!v) return null;
    const LS = this.lsLast; if (!LS || !this.sdFrame) return null;
    const m = this.gbArt(); if (!m) return null;
    const S = this.S, cx = Math.round(((x + w / 2) * m.a + m.e - this.ox) / S), fy = Math.round(((y + h) * m.d + m.f) / S) - 1;
    if (fy <= G0 + 2 || fy >= H || cx < 0 || cx >= W) return null;
    // (each two-pixel cell's shade kept a fifth of a second: the shadows move slowly, and a wood full of small things asked
    // thousands a frame - 1.3 ms in the Deepwood)
    const C = this.shFill || (this.shFill = { at: new Map(), css: new Map() }); if (C.at.size > 6000) C.at.clear(); if (C.css.size > 6000) C.css.clear();
    const k = (cx >> 1) * 512 + fy; let e = C.at.get(k);
    if (!e || this.t - e.t > 0.2) { const sv = Math.round(this.inShade(cx, fy, this.sdFrame, 0) * 32), Q = LS.shadeQ;   // (lightLeft's, in 32 steps)
      C.at.set(k, e = { t: this.t, q: sv > 0 && Q ? [...Q.map((c) => Math.round(32 - sv * (1 - c))), sv] : null }); }
    const q = e.q;
    if (!q) return null;
    this.gbShK = Math.min(255, q[3] * 8);   // (into the G-buffer with it: the passes that shade what lies on the ground take it as shade already there)
    const key = st + q[3]; let out = C.css.get(key);
    if (!out) C.css.set(key, out = "#" + v.map((c, i) => { const n = Math.round(c * q[i] / 32); return (n < 16 ? "0" : "") + n.toString(16); }).join(""));
    return out;
  }
  gbFill(x, y, w, h) {
    const g = this.g; if (g.globalAlpha < 0.5 || g.globalCompositeOperation !== "source-over") return;
    const st = g.fillStyle, al = PX.styleAlpha(st); if (al < 0.5) return;
    const m = this.gbArt(); if (!m) return;
    const S = this.S, sx0 = Math.round(x * m.a + m.e - this.ox) / S, sx1 = Math.round((x + w) * m.a + m.e - this.ox) / S, sy0 = Math.round(y * m.d + m.f) / S, sy1 = Math.round((y + h) * m.d + m.f) / S;
    const x0 = Math.round(sx0), x1 = Math.round(sx1), y0 = Math.round(sy0), y1 = Math.round(sy1);
    if (sx1 <= sx0 || sy1 <= sy0) return;
    const glow = PX.isGlowStyle(st); this.gb.rec.push([REC.FILL, glow ? 255 : 0, x0, y0, x1, y1, this.curLayer, PX.styleWord(st), this.gbFace != null ? PX.skyFace(PX.matId(this.gbFace)) : null, this.gbShK, this.gbPar ?? null, [sx0, sy0, sx1, sy1], glow ? PX.glowMatOf(st) : this.gbFace != null ? PX.matId(this.gbFace) : null]);   // gbFace: the material the fills now are, flat to the sky, when the drawing says (a puddle: "water"); gbShK: the shade already in its colour (shadeFill)
  }

  // part: "leaf" or "still" - the rim on what sways (src.leaf) or on what stands, apart, so each moves as what it lies on
  // does (one rim moved with the leaves' strips slid on and off the crystals and walls under it: their edges flashed at a
  // golden hour)
  rimCanvas(key, src, flip, side, part = null, tint = null) {   // tint: "r,g,b" a light's own colour (the moon's), else the low sun's warm
    const k = key + (flip ? "|f" : "") + side + (part ? "|" + part : "") + (tint ? "|" + tint : ""), RC = tint ? tint.split(",").map(Number) : [255, 214, 150];
    let c = this.rimCache.get(k);
    if (!c) {
      const { w, h, rgba } = src, on = (x, y) => x >= 0 && x < w && y >= 0 && y < h && rgba[(y * w + (flip ? w - 1 - x : x)) * 4 + 3] > 0;
      c = mkCanvas(w, h);
      const img = c.getContext("2d").createImageData(w, h);
      // the sun-facing edge of a solid mass (three pixels thick at least: thin strands and twigs catch no rim), and
      // only where the edge curves: the middle of a long straight run (a trunk's side, a hanging strand) stays dark,
      // so the light sits on the rounded clumps instead of drawing yellow lines down everything
      const straight = (x, y) => !on(x + side, y - 2) && !on(x + side, y + 2) && on(x, y - 2) && on(x, y + 2) && !on(x + side, y - 1) && !on(x + side, y + 1);
      const lf = src.leaf, mine = (x, y) => !part || !lf ? true : (lf[y * w + (flip ? w - 1 - x : x)] ? part === "leaf" : part === "still");
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y) && mine(x, y) && !on(x + side, y) && on(x - side, y) && on(x - 2 * side, y) && !straight(x, y)) { const o = (y * w + x) * 4;
        img.data[o] = RC[0]; img.data[o + 1] = RC[1]; img.data[o + 2] = RC[2]; img.data[o + 3] = 255; }
      c.getContext("2d").putImageData(img, 0, 0);
      if (this.rimCache.size > 600) this.rimCache.clear();
      this.rimCache.set(k, c);
    }
    return c;
  }
  /* Colour cycling, after Mark Ferrari's Living Worlds: water glints travel, waterfalls fall, lava
   * seethes - by lighting one of eight phase groups of a chunk's marked pixels at a time. */
  cycleOverlay(c, x, LS, alpha, gnd = false) {
    if (PX.off && PX.off.has("cycle")) return;
    if (!c.cyc) return;
    if (!c.cycFrames) {
      const { w, h, cyc } = c, x0 = c.k * CW, frames = [];
      const kinds = new Set(cyc);
      for (let f = 0; f < 8; f++) {
        const cv = mkCanvas(w, h), cg = cv.getContext("2d"), img = cg.createImageData(w, h), d = img.data;
        for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
          const cls = cyc[y * w + xx];
          if (!cls || cls === 4 || cls === 3) continue;   // (lava is its own: lavaOverlay)
          const wx = xx + x0;
          const ph = cls === 1 ? (Math.floor(wx / 4 + y * 1.3 + PX.hash2(wx >> 3, y, 7) * 3) & 7)
            : cls === 2 ? ((800 - y) & 7) : Math.floor(PX.hash2(wx >> 1, y >> 1, 9) * 8);
          if (ph !== f) continue;
          const o = (y * w + xx) * 4;
          if (cls === 3) { d[o] = 255; d[o + 1] = 220; d[o + 2] = 120; d[o + 3] = 200; }
          else { d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = cls === 2 ? 200 : 110; }
        }
        cg.putImageData(img, 0, 0);
        frames.push(cv);
      }
      c.cycFrames = frames; c.cycLava = false; c.hasLava = kinds.has(3); c.hasWater = kinds.has(1) || kinds.has(2);
    }
    if (c.hasLava) this.lavaOverlay(c, x, LS, alpha, gnd);
    if (!c.hasWater) return;
    // speed <-> degree (fast changes small, big changes slow): lava is slow and glowing - under one step
    // a second, each step fading into the next, at half strength; water glints quicker but smaller
    // (the water's churn by its flow - full after rain, slow in a drought - and none once it has frozen: falls.js state, the
    // one water's; it runs on a phase of its own, so a change of flow speeds it without a jump)
    const S = this.falls.state(); if (!c.hasLava && S.frozen) return;
    const rate = c.cycLava ? 0.7 : 2.5 * (0.4 + 0.6 * S.flow); this.cycPh = this.cycPh ?? {}; const key = c.cycLava ? "l" : "w";
    if (this.cycT !== this.t) { for (const q in this.cycPh) this.cycPh[q].done = false; this.cycT = this.t; }
    const P = this.cycPh[key] || (this.cycPh[key] = { ph: 0, at: this.t, done: false }); if (!P.done) { P.ph += Math.max(0, this.t - P.at) * rate; P.at = this.t; P.done = true; }
    const ph = P.ph, f = Math.floor(ph) & 7, u = ph - Math.floor(ph);
    const A = alpha * (c.cycLava ? 0.5 : 0.6 * (0.9 - 0.82 * LS.night) * Math.min(1, LS.mult[1] + 0.2));   // water sparkles only as bright as the light on it
    const blit = (img) => gnd ? this.blitGround(img, c.cycRuns, x) : this.blitRuns(img, c.cycRuns, x);   // on the ground, receding with it
    this.g.globalAlpha = A * (1 - u); blit(c.cycFrames[f]);
    this.g.globalAlpha = A * u; blit(c.cycFrames[(f + 1) & 7]);
    if (!c.cycLava) { this.g.globalAlpha = A * (1 - u); blit(c.cycFrames[(f + 4) & 7]); this.g.globalAlpha = A * u; blit(c.cycFrames[(f + 5) & 7]); }
    this.g.globalAlpha = 1;
  }
  /* Lava that creeps and crusts (on the fire's heat automaton, in place of colour cycling): each piece's lava cells carry a
   * heat. At a thread's head (a cell with no lava above it) the heat comes in slow pulses, a couple of minutes apart; it
   * creeps down the thread a little at a time, and behind it the surface cools and crusts over - dark, cracks still
   * glowing - until the next pulse; the fire under the cooled plates glows and crusts in patches over minutes. Speed vs
   * degree: stepped twice a second, each step small. Its own light
   * where hot (drawn as it is), the crust lit as the scene is. */
  lavaOverlay(c, x, LS, alpha, gnd) {
    if (!c.lava) {
      const { w, h, cyc } = c, cells = [], up = [], idx = new Map(), x0 = c.k * CW;
      for (let i = 0; i < w * h; i++) if (cyc[i] === 3) { idx.set(i, cells.length); cells.push(i); }
      for (const i of cells) { const xx = i % w, y = (i / w) | 0; let u = -1; for (const dx of [0, -1, 1]) { const j = (y - 1) * w + xx + dx;
          if (y > 0 && idx.has(j)) { u = idx.get(j); break; } } up.push(u); }
      const heat = new Float32Array(cells.length).fill(0.6), cv = mkCanvas(w, h), runs = c.cycRuns;
      c.lava = { cells, up, heat, cv, img: cv.getContext("2d").createImageData(w, h), acc: 0, x0, tk: null };
    }
    const L = c.lava, w = c.w; L.acc += this.dtLast ?? 1 / 30;
    let changed = false;
    while (L.acc >= 0.5) {
      L.acc -= 0.5; changed = true; const t = this.t;
      for (let n = 0; n < L.cells.length; n++) {
        const i = L.cells[n], wx = (i % w) + L.x0, y = (i / w) | 0, u = L.up[n];
        const want = u < 0 ? 0.5 + 0.5 * Math.sin(t * 0.045 + PX.hash2(wx >> 3, y >> 3, 31) * 6.28) * (0.6 + 0.4 * PX.fbm2(wx / 30, y / 8, 33, 2))   // a head: slow pulses; under the plates: patches
          : L.heat[u] * 0.985;                                                                                            // down a thread: what is above it, a little cooler
        L.heat[n] += (want - L.heat[n]) * (u < 0 ? 0.06 : 0.12) - 0.004;                                                  // creeping toward it; always cooling a little
        if (L.heat[n] < 0) L.heat[n] = 0;
      }
    }
    const ck = changed || L.tk !== LS.mult.join();
    if (ck) {                                          // re-coloured only when it has stepped (or the light changed)
      L.tk = LS.mult.join();
      const d = L.img.data, crust = [62, 46, 50].map((v, q) => Math.round(v * LS.mult[q] + LS.haze[q] * 20)), dull = [130, 46, 34], red = [214, 84, 44], hot = [255, 150, 64], white = [255, 214, 120];
      for (let n = 0; n < L.cells.length; n++) {
        const i = L.cells[n], h = L.heat[n], crack = PX.hash2((i % w) + L.x0, (i / w) | 0, 35) < 0.3;
        const col = h > 0.82 ? white : h > 0.62 ? hot : h > 0.42 ? red : h > 0.26 ? (crack ? red : dull) : crack && h > 0.12 ? dull : crust;
        d[i * 4] = col[0]; d[i * 4 + 1] = col[1]; d[i * 4 + 2] = col[2]; d[i * 4 + 3] = 255;
      }
      L.cv.getContext("2d").putImageData(L.img, 0, 0);
    }
    const ga = this.g.globalAlpha; this.g.globalAlpha = alpha;
    if (gnd) this.blitGround(L.cv, c.cycRuns, x); else this.blitRuns(L.cv, c.cycRuns, x);
    this.g.globalAlpha = ga;
  }
  /* Runs of rows [y0, y1) holding at least one painted pixel, with small gaps closed. Drawing only these
   * matters on this Pi: the graphics chip pays for every pixel drawn, transparent or not, and most of a
   * chunk is empty sky. */
  static runs(data, w, h, on) {
    const out = [];
    let y0 = -1, last = -10;
    for (let y = 0; y < h; y++) {
      let any = false;
      for (let x = 0, i = y * w; x < w; x++, i++) if (on(data, i)) { any = true; break; }
      if (!any) continue;
      if (y0 < 0) y0 = y;
      else if (y - last > 6) { out.push([y0, last + 1]); y0 = y; }
      last = y;
    }
    if (y0 >= 0) out.push([y0, last + 1]);
    return out;
  }
  /* A slow layer drawn where it truly is, between the screen's pixels (setting "Smooth distance"; the far
   * hills jumped a pixel every second). Scaled up once with whole pixels (kept until its light changes), then laid at
   * its exact place with the screen's own blend across the one pixel it falls between: still it is exactly as before,
   * moving it glides. */
  blitSmooth(c, x) {
    const S = this.S, g = this.g;   // (a piece: in the G-buffer as its piece, drawLayer; its pictures marked noted)
    {                                                   // scaled up on the chip, into a picture of its own
      if (!c.big || c.big.src !== c.tinted || c.big.v !== c.tinted.v) {
        const T = g.target(c.w * S, c.h * S, c.big && c.big.cv && c.big.cv.fbo ? c.big.cv : null), on = this.gbOn; this.gbOn = false;
        g.beginTarget(T); g.imageSmoothingEnabled = false; g.drawImage(c.tinted, 0, 0, T.width, T.height); g.endTarget(); this.gbOn = on;
        c.big = { src: c.tinted, v: c.tinted.v, cv: T }; T.gnote = 1;
      }
    }
    const sm = g.imageSmoothingEnabled; g.setTransform(1, 0, 0, 1, this.ox, 0); g.imageSmoothingEnabled = true;
    for (const [a, b] of c.runs || [[0, c.h]]) g.drawImage(c.big.cv, 0, a * S, c.big.cv.width, (b - a) * S, x * S, a * S, c.big.cv.width, (b - a) * S);
    g.imageSmoothingEnabled = sm; this.low();
  }
  /* Draw only an image's painted rows (runs), optionally within [lo, hi), shifted by dx. */
  blitRuns(img, runs, x, lo = 0, hi = H, dx = 0) {
    img.gnote = 1;                                      // (a piece's picture: the piece itself is in the G-buffer, drawLayer)
    for (const [a, b] of runs || [[0, img.height]]) {
      const y0 = Math.max(a, lo), y1 = Math.min(b, hi);
      if (y1 > y0) this.g.drawImage(img, 0, y0, img.width, y1 - y0, this.snap(x) + dx, y0, img.width, y1 - y0);
    }
  }
  static rawCanvas(src) {
    const c = mkCanvas(src.w, src.h);
    c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(src.rgba), src.w, src.h), 0, 0);
    return c;
  }
  close() { PX.reliefLater = null; this.pool.close(); if (this.lamps) this.lamps.close(); this.chunks.clear(); this.spriteCache.clear(); this.chip.close(); this.g.close(); }
  snap(x) { return Math.round(x * this.S) / this.S; }
  /* The picture's two scales (art pixels; the effects' half pixels). this.ox is where the picture's left edge lies on
   * whatever is being drawn on (0 on the screen; a crossing's zone canvas starts at its edge): everything that sets a
   * transform outright goes through it, so a thing drawn into a zone lands where it would on the screen. */
  low() { this.g.setTransform(this.S, 0, 0, this.S, this.ox, 0); }
  hi() { this.g.setTransform(this.S / 2, 0, 0, this.S / 2, this.ox, 0); }

  /* ---------------------------------------------------------------- chunks */
  /* A piece's cache key. The land a piece is built for (scene[1]: climate.js landKey) changes as the climate does - a
   * quarter of the trees more in leaf, snow come to lie; a piece on the screen keeps the land it was drawn with until it
   * has gone from view (held), and takes the new one when it next comes in: the change comes in from the edges as they
   * walk, nothing on the screen changes in place, and there is no seam (a change of land walked in as a new country
   * did, a straight wall down the picture). */
  key(scene, name, k) {
    const id = scene[0] + "|" + name + "|" + k, H = this.heldLand || (this.heldLand = new Map()), h = H.get(id), sfx = this.opensOf(scene, name, k).sfx;
    let land = scene[1];
    if (h && h.land !== land) { if (this.t - h.t < 0.25 && this.chunks.has(`${scene[0]}|${h.land}|${name}|${k}${sfx}`)) land = h.land; else h.land = land; }
    else if (!h) { if (H.size > 4000) H.clear(); H.set(id, { land, t: -1 }); }
    return `${scene[0]}|${land}|${name}|${k}${sfx}`;
  }
  /* The one land under the layers (heightfield.js): its height Y at world (X, Z) - metres, in CAM.worldOf's space - and its
   * colour, from the pieces built (scene: this country's by default). null where no piece built would say. */
  landAt(X, Z, scene = this.world.scene) {
    const piece = (name, k) => { const h = this.heldLand && this.heldLand.get(scene[0] + "|" + name + "|" + k), c = this.chunks.get(`${scene[0]}|${h ? h.land : scene[1]}|${name}|${k}${this.opensOf(scene, name, k).sfx}`); return c && !c.empty ? c : null; };
    return PX.landAt(piece, X, Z);
  }
  /* (a piece drawn on the screen now: its land held while it stays in view, key) */
  shown(scene, name, k) { const h = this.heldLand && this.heldLand.get(scene[0] + "|" + name + "|" + k); if (h) h.t = this.t; }
  request(key, args, now = false) {   // now: a piece on the screen - asked past the cap on pieces wanted ahead
    if (this.chunks.has(key) || this.pending.has(key) || (!now && this.pending.size >= this.pool.ws.length * 4)) return;
    this.pending.add(key);
    this.pool.run("chunk", args, (c) => {
      this.pending.delete(key);
      if (!c) { this.chunks.set(key, { empty: true, used: this.t, k: args[3] }); return; }   // nothing there (or the build failed): known, so nothing waits on it
      c.used = this.t; c.tinted = null; c.tk = null; c.k = args[3];
      // its relief joined to the pieces already beside it (normals.js reliefSeam), before anything takes it to the chip
      if (c.nrmPacked && args[2] !== "ground") for (const side of [-1, 1]) { const nb = this.chunks.get(key.replace(/\|-?\d+$/, "|" + (args[3] + side))); if (nb && nb.nrmPacked && !nb.empty) PX.reliefSeam(c, nb, side); }
      c.runs = Stage.runs(c.rgba, c.w, c.h, (d, i) => d[i * 4 + 3] > 0);   // the rows that have anything in them
      if (c.cyc) c.cycRuns = Stage.runs(c.cyc, c.w, c.h, (d, i) => d[i] > 0 && d[i] < 4);
      this.chunks.set(key, c);
      if (this.chunks.size > 140) {                     // forget the longest unused - never one a layer asked for in the last second
        // (on screen or fetched ahead: at a crossing two countries' pieces pass 140, and the ones made ahead, counted
        // unused, must not be forgotten before they come in - the edge would be blank a frame or three)
        const old = [...this.chunks.entries()].filter((e) => e[1].used < this.t - 1).sort((a, b) => a[1].used - b[1].used).slice(0, 40);
        for (const [k, oc] of old) { this.forget(oc); this.chunks.delete(k); }
      }
    }, now);
  }
  lightKeyOf(LS, h) { return lightKey(LS, h); }
  dirKeyOf(P) { return dirKey(P); }
  drawLayer(scene, name, alpha, LS, collectLights) {
    if (name === "land") { if (this.landMesh && this.recedes(scene)) this.landMesh.draw(scene, alpha, LS); return; }
    if (PX.off && PX.off.has(name)) return;
    const sx = this.world.camX * PAR[name];
    // only the pieces under the part of the screen being drawn (a crossing's strips and clipped spans ask for less)
    let r = this.drawSpan;
    if (name === "ground") { const s0 = this.groundScale(G0 - 4), u = (v) => W / 2 + (v - W / 2) / s0; r = [u(r ? r[0] : 0), u(r ? r[1] : W)]; }   // its far rows show more of it
    const k0 = Math.floor((sx + (r ? r[0] : 0)) / CW), k1 = Math.floor((sx + (r ? r[1] : W)) / CW), gnd = name === "ground", standers = [];
    if (gnd && alpha >= 0.5) for (let k = k0; k <= k1; k++) { const c = this.chunks.get(this.key(scene, "ground", k)); if (c && c.lake) this.gb.rec.push([REC.POND, c, k * CW - sx, name, this.gbClip]); }
    this.layerUnder(scene, name, alpha, LS);            // (the project's: what lies under this layer's pieces - Pixel Wanderer's ponds and who is on them, open water)
    // (a span of the screen - a crossing's country, a clearing's strip - fetches ahead over the whole view, not its span: its
    // edge moves across the pieces as they walk, row by row on the ground, and the piece it reaches next was never asked
    // for - the old country's ground blank at its edge for a frame or three, 8% into a crossing: pw crossings)
    const fr = name === "ground" ? (() => { const s0 = this.groundScale(G0 - 4); return [W / 2 - W / 2 / s0, W / 2 + W / 2 / s0]; })() : [0, W];
    const kA = r ? Math.min(k0, Math.floor((sx + fr[0]) / CW)) : k0, kB = r ? Math.max(k1, Math.floor((sx + fr[1]) / CW)) : k1;
    // (snow lying, LS.snowLie { snow, snowRow, snowCol }: the project's, laid into the ground's own colour by its light -
    // chiplight.js snowAt - so its pieces are lit again when it changes)
    // (and what lies on what stands: LS.standLie { snow, snowCol, snowSide, thaw }, snow or rime, by the same light)
    const LL = name === "ground" ? LS.snowLie : name === "water" ? null : LS.standLie, SL = LL && LL.snow > 0 ? LL : null;
    const h = PX.CAM.lens.hazeOf(LS, PAR[name]), tk = lightKey(LS, h) + (SL ? "|sn" + SL.snow + "," + (SL.snowRow || "") + "," + (SL.thaw || 0) : "");   // (the shade of the ranges behind it is each pixel's: sunPast, gpass shadowAt)
    (this.layerView || (this.layerView = {}))[name] = { sx: this.world.camX * PAR[name], scene, lname: name === "fg" ? null : name, at: this.profN };   // (where it lay, for the next frame's crests)
    const g = this.g, vis = [], smooth = this.glides(name);   // a layer that glides between pixels (the project's: a setting)
    // the ground's pieces are lit with the shadow laid on them (shadow.js bake, inside the lighting: lightPixels' shade), so
    // each piece's light is the layer's and its own shadow's: a moved sun re-lights a piece when its shadow is baked again
    const sdG = gnd && this.sdFrame && this.sdFrame.alpha >= 0.03 && !(PX.off && PX.off.has("envshadows")) ? this.sdFrame : null;
    // a far layer's own shade (landShade): its crests on its vales at a low sun, the trees standing in it on its grass
    const sdL = this.sdFrame && this.sdFrame.alpha >= 0.05 && !(PX.off && PX.off.has("envshadows")) ? this.sdFrame : null;
    const land = !gnd && name !== "fg" && name !== "water", lkey = land ? (LS.prof ? LS.prof.key : "-") + "|" + (sdL ? PX.shadowStep(sdL.ax, 12) + "," + PX.shadowStep(sdL.ay, 12) : "-") : null;
    const lOk = (c) => land && c.lShade && c.lShade.key === lkey;
    const shKey = (c) => sdG && c.gShadow ? "|" + c.gShadow.key + "#" + c.gShadow.v : lOk(c) ? "|p" + c.lShade.key + "#" + c.lShade.v : "";
    const shOf = (c) => sdG && c.gShadow ? c.gShadow.a : lOk(c) ? c.lShade.a : c.shade || null;   // (a piece's own shade: the nearest things)
    const cur = (c) => tk + shKey(c);
    // the light now, for every piece in view, at once (chipPiece); a layer's bases for a new direction of the light
    // changed over together, once all in view have theirs (D) - the far and middle layers jumped at their seams otherwise
    const CL = this.chipL || (this.chipL = {}); let CP = CL[name + "|P"];
    if (!CP || CP.tk !== tk) { const P = PX.lightParams(LS, h, true, true); if (SL) Object.assign(P, SL, gnd ? null : { snowRow: null });
      if (LS.src && LS.src.D0) { const t = LS.tint || [1, 1, 1]; P.D = LS.src.D0.map((v, i) => v * t[i]); }
      // the last of the sun on high ground: after it has set for the eye it still lights what stands high enough to
      // see over the Earth's curve - h = R (dip)^2 / 2 above the eye, the sun's dip below the horizon less the air's bending
      // (0.57 degrees) - so a high peak keeps a rosy cap for minutes, a sea bluff a hundred metres up none: it lit Tidewatch's
      // bluffs before sunrise, warm and brighter than the land in front (the TV). The row above which the sun still
      // reaches, at this layer's true distance (the lens)
      if (LS.alpen && (name === "far" || name === "skyfar" || name === "mid")) { const dip = Math.max(0, -LS.sunEl - 0.57) * Math.PI / 180, hN = 6.371e6 * dip * dip / 2;
        P.alpen = LS.alpen; P.alpenY = PX.HORIZON - (hN - PX.CAM.HC) / PX.CAM.lens.size(PAR[name]); }
      // (where the land recedes from the verge on, the verge stands in the same air as it does: each row at its own distance)
      if (gnd && this.recedes(scene)) { const L = PX.CAM.lens, h0 = L.hazeOf(LS, PAR.near), h1 = L.hazeOf(LS, PAR.ground), s = (h1 - h0) / (FEET_Y - G0 - 2), e = Math.max(0.01, h1 + s * (H - 1 - FEET_Y));
        const Q = PX.lightParams(LS, e, true, true); P.h = e; P.zl = Q.zl; P.mt = Q.mt; P.hFar = Math.min(1, h0 - s * (G0 + 2)); }
      CP = CL[name + "|P"] = { tk, P }; }
    const dk = dirKey(CP.P); let D = CL[name]; if (!D || D.dk !== dk) D = CL[name] = { dk, done: false };
    const svOf = (c) => sdG && c.gShadow ? c.gShadow.v : lOk(c) ? c.lShade.v : -1;
    for (let k = kA; k <= kB + 2; k++) {
      // the foreground grass comes in wind poses, each built whole (life.js picks one); until the wanted
      // pose has arrived, the nearest one built stands in
      const lname = this.pieceName(name);                 // (the piece's own name: the project's, e.g. a pose of the grass)
      const key = this.key(scene, lname, k);
      const args = this.pieceArgs(scene, key, name, lname, k);   // (what its builder is asked: the project's)
      let c = this.chunks.get(key);
      if (!c) c = this.standIn(scene, name, k, key, args);   // (until it is built, one that may stand in: the project's)
      // (nor is a piece shown before its base has come from its builder, where one that has may stand in for it: shown at
      // once on a base made here, without its layer's passes, and a frame later on its own, a pose of the foreground's
      // cattails flashed dark round their stems each time the wind changed it)
      else if (k <= k1 && k >= k0 && !this.baseReady(c, dk) && !(PX.off && PX.off.has("baseready"))) { const s2 = this.standIn(scene, name, k, key, args, (q) => this.baseReady(q, dk));
        if (s2 && s2 !== c) { this.chipPiece(c, CP.P, cur(c), shOf(c), svOf(c), k * CW, D, false); c = s2; } }
      if(this.pieceTrace && k>=k0 && k<=k1)
        this.pieceTrace.piece(this,scene,name,k,key,c,tk,dk);
      if (!c) { this.request(key, args, k <= k1 && k >= k0); if (k <= k1 && k >= k0) { this.missing++;
          if (this.missLog) { this.missLog[scene[0] + "|" + name] = (this.missLog[scene[0] + "|" + name] || 0) + 1;
            if (!this.missStack) { const tail = "|" + lname + "|" + k, have = [...this.chunks.keys()].filter((q) => q.startsWith(scene[0] + "|") && q.includes(tail));   // (the same piece built under another land or opening: a key that changed)
              this.missStack = name + " " + scene[0] + " prev=" + (this.world.prev && this.world.prev[0]) + " key " + key + " have [" + have.slice(0, 4).join(" ; ") + "] pending " + this.pending.has(key) + "/" + this.pending.size + " k " + k + " of " + k0 + ".." + k1 + " " + new Error().stack.split("\n").slice(1, 4).join(" < "); } } } continue; }
      if (sdG && !c.empty && ((k <= k1 && k >= k0) || !c.gShadow)) this.groundShadow(c, k, scene, sdG);   // its shadow first (made once, again when the sun has moved: a couple a frame)
      // (the sky shut out at the feet of what stands on the ground is found from the depth, every frame: gpass FS_GROUND ssao)
      if (land && !c.empty && (LS.prof || (sdL && c.casters)) && !(lOk(c) && !c.lShade.lacks.some((q) => this.chunks.get(q)?.rgba)) && (this.profBudget = (this.profBudget ?? 3) - 1) >= 0) this.landShade(c, k, scene, lname, LS.prof, c.casters ? sdL : null, lkey);   // where the sky is shut out at the feet of what stands on it (whatever the sun: shadow.js)
      if (k > k1 || k < k0) { c.used = this.t; this.chipPiece(c, CP.P, cur(c), shOf(c), svOf(c), k * CW, D, false); continue; }   // a piece made ahead: its base (and its shadows laid) before it is needed
      c.used = this.t; this.shown(scene, lname, k);
      const x = k * CW - sx;
      if (c.crowns && name === "near") this.shadow.over(c);
      if (c.shafts && c.empty && name === "near" && !this.noted.has(c)) { this.noted.add(c); for (const [gx, gy, gw] of c.shafts) this.shafts.gap(x + gx, gy, gw, gx + k * CW); }   // (a piece with nothing drawn in it but its gaps)
      if (c.empty) continue;
      vis.push(c);
      this.chipPiece(c, CP.P, cur(c), shOf(c), svOf(c), k * CW, D);
      // A layer is drawn in several spans at a clearing (a vista, a beach: either side and five strips at each edge) and
      // at a crossing (the old country, two zones, the new): the same piece comes by in each. What it adds to the frame's
      // lists - its place in the depth map, its trees out on the verge, its shafts of sun - it adds once (a
      // pine at a clearing's edge listed six times would lay its shadow six times, solid black, and its
      // shafts shone six times over).
      const first = !this.noted.has(c); this.noted.add(c);
      if (c.shafts && name === "near" && first) for (const [gx, gy, gw] of c.shafts) this.shafts.gap(x + gx, gy, gw, gx + k * CW);   // gaps in a canopy: where its shafts come through (shafts.js)
      const ea = this.layerAlpha(name);                  // (a layer made see-through for a while: the project's)
      if (ea != null && ea < 0.02) continue;
      g.globalAlpha = alpha * (ea ?? 1);
      if (g.globalAlpha >= 0.5) this.gb.rec.push([REC.PIECE, c, x, name, this.gbClip]);   // into the G-buffer, in the order drawn, only the span drawn (a clearing's sides)
      if (this.drawPiece(c, x, name, key, LS)) {}         // (a layer the project draws its own way: Pixel Wanderer's trees that sway, its grass that leans)
      else if (gnd) { this.blitGround(c.tinted, c.runs, x);   // (its shadows lit into it)
        if (c.standers) standers.push([{ standers: this.standing(scene, name, k, c) }, x]);
        if (c.living && this.alive) standers.push([{ standers: c.living.filter((o) => { const i = Math.floor(o.ax) * 2; o.id ??= scene + "|" + k + "|" + o.ax; return !(c.lake && c.lake[i + 1] && o.foot >= c.lake[i] - 3); }) }, x]);   // (nobody stands in a pond)
        this.groundPiece(c, x, LS); }   // (what the project lays on a piece of ground as it is drawn: its flowers close up)
      else if (smooth) this.blitSmooth(c, k * CW - this.world.camXf * PAR[name]);
      else this.blitRuns(c.tinted, c.runs, x);
      if (name === "near" && c.standers && first) (this.nearSt || (this.nearSt = [])).push([c, x, scene]);   // its trees standing out on the verge (drawn with the ground's)
      g.globalAlpha = 1;
      this.cycleOverlay(c, x, LS, alpha, gnd);
      this.pieceAfter(c, name, x, alpha);                 // (the project's, after each piece: snow lying on it)
      // (each lamp once: a piece lists every lamp its builder drew, those standing in the margin it shares with its neighbour
      // too - the same lamp came two or three times and lit at that many times its strength; kept by its place in the world)
      if (collectLights) for (const [lx, ly, col, rad, beam, foot, ax, kind, set] of c.lights) {   // (a light on a standing thing goes with it: by its root, at its foot's row)
        const lk = name + "|" + Math.round(lx + k * CW) + "|" + Math.round(ly); if (this.lightSeen.has(lk)) continue; this.lightSeen.add(lk);
        const lxs = !gnd ? x + lx : foot == null ? this.groundX(x + lx, ly) : this.groundX(x + (ax ?? lx), foot) + lx - (ax ?? lx);
        const L0 = [lxs, ly, col, rad, alpha * (beam ? PX.beamFlash(this.t, beam, lx + k * CW) : 1) * (kind === "lamp" ? this.lampOn : 1)]; if (set) L0.set = set;   // (a lamp's glass: lit by the hour)   // (set: what it is set in, from its own picture - regions.js lampSources)
        // who it is (its place in the world: the same lamp every frame, so light.js eases it as one and never takes it for a
        // new one - P2) and how deep it stands (on the ground, the ground's pace at its foot - where it is drawn - not a
        // read-back of last frame's picture, which can be the heather beside it)
        L0.id = lk; L0.z = gnd ? this.zOf("ground", foot ?? ly) : this.gbPar ?? PAR[name];
        this.lights.push(L0);
      }
      // a volcano's vent in view (regions.js volcano): its glow lights the sky over it and the land from there (sky.js
      // lightSources air.glow), by how much of it shows - next frame's light
      if (c.vents && collectLights) for (const [vx] of c.vents) { const lxs = x + vx; if (lxs > -40 && lxs < W + 40) this.ventNow = (this.ventNow || 0) + alpha; }
      if (c.smoke && (gnd || name === "near") && this.env && this.env.air && !(PX.off && PX.off.has("smoke"))) {   // chimneys on the road: into the air there (air.js)
        if (!["rain", "storm"].includes(this.world.weather)) for (const [sx, sy, sz] of c.smoke) this.env.air.add("smoke", (gnd ? this.groundX(x + sx, sy) : x + sx) + (Math.random() - 0.5), sy - 1, 4 * (sz || 1) * (this.dtLast ?? 1 / 30));
      } else if (c.smoke && !(PX.off && PX.off.has("smoke"))) this.chimneySmoke(gnd ? c.smoke.map(([sx, sy, sz]) => [this.groundX(x + sx, sy) - x, sy, sz, sx]) : c.smoke, x, LS, alpha);   // (steam off the ground rises from its own row of the receding ground)
      if (c.falls && !gnd) for (const [fx, fy, fw, fl, fo] of c.falls) this.falls.add(x + fx, fy, fw, fl, PAR[name], fo);   // (drawn once the layer's pieces are: falls.js)
      if (c.glints && !gnd) this.glints(c.glints, x, k * CW, LS, alpha);
      if (c.anim) this.chunkAnims(c.anim, x, 0, LS, h, alpha, false, 0, gnd);
    }
    if (!D.done && vis.every((c) => !c.rule || (c.rb && c.rb.k === D.dk) || (c.rbNext && c.rbNext.k === D.dk))) {   // all in view have their base for the new direction: change over together
      D.done = true; for (const c of vis) if (c.rbNext && c.rbNext.k === D.dk) this.chipPiece(c, CP.P, cur(c), shOf(c), svOf(c), c.k * CW, D);
    }
    if (gnd && this.nearSt) {                           // the near layer's trees on the verge: each root from the near layer's place to the ground's
      const k = PAR.ground / PAR.near, sxN = this.world.camX * PAR.near, sxG = this.world.camX * PAR.ground;
      for (const [c, xn, sc] of this.nearSt) if (sc === scene) for (const st of this.standing(scene, "near", c.k, c)) {   // this country's (at a crossing each span of the ground draws its own, clipped to itself)
        const sx = xn + st.ax;
        const xu = W / 2 + (sx + sxN - W / 2) * k - sxG, ug = xu + sxG, kg = Math.floor(ug / CW), gc = this.chunks.get(this.key(scene, "ground", kg));
        if (gc && gc.lake) { const col = Math.floor(ug - kg * CW); if (gc.lake[col * 2 + 1] && st.foot >= gc.lake[col * 2] - 3) continue; }   // never standing in a pond
        standers.push([{ standers: [st] }, xu - st.ax]);
        if (scene === this.world.scene) (this.vergeTrees || (this.vergeTrees = [])).push(xu);   // where a tree stands on the verge this frame (game.js: a bough within reach, shelter)
      }
    }
    if (gnd && scene === this.world.scene) this.groundSurface(LS);   // (the project's: what lies on the ground - frost, snow, wet, puddles - before what stands on it)
    if (standers.length) { g.globalAlpha = alpha; this.drawStanders(standers, LS, h, tk); g.globalAlpha = 1; }   // after all the ground, so none is cut by the next piece
    this.falls.draw(LS);                               // the water falling off this layer's lips, over its pieces (falls.js)
    this.layerAhead(scene, name, k0, k1, (c, k) => this.chipPiece(c, CP.P, tk, null, -1, k * CW, D, false));   // (the project's pieces fetched and lit ahead: the grass's next poses)
  }

  /* A layer drawn only within a band [a(y), b(y)) on each row (in whole art pixels, so the cut has no soft edge), the
   * G-buffer told the same per row. */
  clippedRows(scene, name, LS, ab, x0, x1) {
    const g = this.g, n = this.lights.length, rows = []; for (let y = 0; y < H; y++) rows.push(ab(y));
    g.save(); g.beginPath();
    for (let y = 0; y < H; y++) { let y1 = y + 1; while (y1 < H && rows[y1][0] === rows[y][0] && rows[y1][1] === rows[y][1]) y1++; const [a, b] = rows[y];
      if (b > a) g.rect(a, y, b - a, y1 - y); y = y1 - 1; }
    g.clip();
    const span = this.drawSpan, clip = this.gbClip; this.drawSpan = [x0 - 2, x1 + 2]; this.gbClip = [Math.max(0, x0), Math.min(W, x1), (v) => rows[Math.max(0, Math.min(H - 1, v))]];
    try { this.drawLayer(scene, name, 1, LS, true); } finally { this.drawSpan = span; this.gbClip = clip; g.restore(); }
    if (this.lights.length > n) { const keep = this.lights.splice(n).filter((l) => { const r = rows[Math.max(0, Math.min(H - 1, Math.round(l[1])))];
        return l[0] >= r[0] - 2 && l[0] < r[1] + 2; }); this.lights.push(...keep); }
  }
  transMask(name, band) {
    const key = name + band; this.masks = this.masks || {};
    if (this.masks[key]) return this.masks[key];
    const S = this.S, c = mkCanvas(band * S, H * S), g = c.getContext("2d"), seed = name.length * 977 + name.charCodeAt(0) * 31;
    g.fillStyle = "#fff";
    // what is far off melts into the other through the air between; what is near is cut clean, the cut fixed in its own layer
    // and put where both countries have least standing (seamGap), so nothing is sliced as it passes; still water goes in clumps
    if (name === "far" || name === "skyfar") { for (let x = 0; x < band; x++) { const t = x / band; g.globalAlpha = t * t * (3 - 2 * t); g.fillRect(x * S, 0, S, H * S); } return (this.masks[key] = c); }
    if (["mid", "near", "fg"].includes(name)) { g.fillRect((band >> 1) * S, 0, (band - (band >> 1)) * S, H * S); return (this.masks[key] = c); }
    for (let y = 0; y < H; y++) for (let x = 0; x < band; x++) {
      const t = x / band, ramp = t * t * (3 - 2 * t);                                   // 0 at the old side, 1 at the new
      const raw = PX.fbm2(x / 16, y / 7, seed, 3) * 0.92 + PX.hash2(x >> 1, y >> 1, seed + 1) * 0.08;   // islands at the scenery's own scale, a little ragged at their rims
      const n = (raw - 0.25) / 0.53;                                                     // stretched to 0..1, so the ramp sweeps through every value
      if (n < ramp * 1.2 - 0.1) g.fillRect(x * S, y * S, S, S);
    }
    return (this.masks[key] = c);
  }
  clipped(scene, name, alpha, LS, x0, x1, lights = true) {
    x0 = Math.max(0, x0); x1 = Math.min(W, x1);
    if (x1 <= x0) return;
    const g = this.g, n = this.lights.length;
    g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, H); g.clip();
    const span = this.drawSpan, clip = this.gbClip; this.drawSpan = [x0 - 2, x1 + 2]; this.gbClip = [Math.round(x0), Math.round(x1)];
    try { this.drawLayer(scene, name, alpha, LS, lights); } finally { this.drawSpan = span; this.gbClip = clip; g.restore(); }   // (the clip never outlives the span)
    if (this.lights.length > n) { const keep = this.lights.splice(n).filter((l) => l[0] >= x0 - 2 && l[0] < x1 + 2); this.lights.push(...keep); }
  }

  /* Depth of a layer's pixels (its parallax: how fast it moves is how near it is), the ground's by row (groundPar). */
  zOf(name, y) { return name === "ground" ? this.groundPar(y) : PAR[name] ?? 0.5; }   // (a layer's depth is its pace: regions.js LAYERS)
  /* Per row, the spans [u0, u1) where a picture is a surface - at least half opaque (a blur at the eye's edge, a mist's
   * share, is not: what is behind it shows through, and the G-buffer must say so) - made once per picture. */
  chunkSpans(c) {
    if (c.spans) return c.spans;
    const rows = [];
    for (let y = 0; y < c.h; y++) { const r = []; let u0 = -1;
      for (let x = 0; x <= c.w; x++) { const on = x < c.w && c.rgba[(y * c.w + x) * 4 + 3] >= 128; if (on && u0 < 0) u0 = x; else if (!on && u0 >= 0) { r.push(u0, x); u0 = -1; } }
      rows.push(r); }
    return (c.spans = rows);
  }
  /* The G-buffer (gbuffer.js), made from what this frame drew, in the order it drew it: the terrain's depths first, then
   * each piece of each layer (its runs; the ground's at each row's scale, blitGround), each lit image and each opaque
   * fill (installGB) - so whatever is nearer, drawn later, covers what is behind, exactly as on the screen. Read by the
   * lights, the particles (fx.hidden) and the lighting after them; laid again into a small box for the stops
   * (stopHidden, from the last frame's records); made on the chip too when the picture is (gbChip). */
  buildDepth(from = 0, win = null) {                   // from: carry on from that record (the frame is built in two parts: see frame)
    // win { x0, x1, y0, y1, gb, rec }: only that box, into gb, from those records (stopHidden asks the last frame's records so)
    const gb = win ? win.gb : this.gb, rec = win ? win.rec : gb.rec, Z = gb.Z, N32 = gb.N32, MM = gb.M, SI = PX.GB_STAGE_ID, GW = W, GH = H;
    const X0 = win ? win.x0 : 0, X1 = win ? win.x1 : GW, Y0 = win ? win.y0 : 0, Y1 = win ? win.y1 : GH;
    const td = !from && this.depthFirst();               // (depths the project lays first: Pixel Wanderer's terrain)
    const rawOf = (p) => !win && p && p.raw && p.chip && p.chip.t ? p.raw() : null;   // a lit picture's colours, read back from the chip - only for the tools' whole copy (stopHidden's box asks depth alone)
    if (!win && !this.cpuGB()) { this.depthMade(from, td); return; }   // (the chip makes it, and nothing on the processor reads this copy)
    if (win) gb.clear(X0, X1, Y0, Y1); else if (!from) gb.clear();
    if (td) for (let y = 0; y < td.HH; y++) { const gy = td.y0 + y; if (gy >= Y1) break; if (gy < Y0) continue;
      for (let x = X0; x < X1; x++) { const z = td.zb[y * W + x]; if (z < 1e9) { Z[gy * GW + x] = PAR.near / z; gb.S[gy * GW + x] = SI.far; } } }   // the terrain's depths
    for (let ri = from; ri < rec.length; ri++) { const r = rec[ri];
      if (r[0] === REC.PIECE || r[0] === REC.POND) {                                  // a piece of a layer
        const [, c, x, name, clip] = r, st = SI[name] || 0, L0 = clip ? Math.max(X0, clip[0]) : X0, L1 = clip ? Math.min(X1, clip[1]) : X1; if (!c.rgba) continue;
        const rows = this.chunkSpans(c), nrm = c.nrmPacked, s32 = nrm ? (c.n32 || (c.n32 = new Uint32Array(nrm.buffer, nrm.byteOffset, nrm.length >> 2))) : null, col = w32(rawOf(c.tinted)), shu = c.trawShade || null, cm = c.mid || null;   // (lit on the chip: read back, for the tools that ask for this copy)
        if (name === "ground") {                         // the receding ground: each row's spans at that row's scale (blitGround)
          if (r[0] === REC.POND) {                       // its water: flat, facing the sky, glossy
            const wid = PX.matId(this.water && this.water.icy ? "ice" : "water"), wd = PX.skyFace(wid);   // (frozen across: ice, lakes.icy)
            for (let u = 0; u < c.w; u++) { const lb = c.lake[u * 2 + 1]; if (!lb) continue;
              for (let v = Math.max(Y0, c.lake[u * 2] - 1); v <= Math.min(Y1 - 1, lb); v++) { const cr = clip && clip[2] ? clip[2](v) : null, a0 = Math.max(cr ? Math.max(L0, cr[0]) : L0, this.groundX(x + u, v, 1)), a1 = Math.min(cr ? Math.min(L1, cr[1]) : L1, this.groundX(x + u + 1, v, 1));
                if (a1 > a0) { const o = v * GW; Z.fill(this.zOf("ground", v + 0.5), o + a0, o + a1); gb.S.fill(st, o + a0, o + a1);
                  N32.fill(wd, o + a0, o + a1); MM.fill(wid, o + a0, o + a1); gb.C.fill(this.water.deepWord || 0, o + a0, o + a1); gb.SH.fill(0, o + a0, o + a1); gb.FT.fill(-1, o + a0, o + a1); } } }
            continue; }
          for (let v = Y0; v < Math.min(rows.length, Y1); v++) { const rr = rows[v]; if (!rr.length) continue;
            const zr = this.zOf("ground", v + 0.5), o = v * GW, sc = this.groundScale(v), cr = clip && clip[2] ? clip[2](v) : null, R0 = cr ? Math.max(L0, cr[0]) : L0, R1 = cr ? Math.min(L1, cr[1]) : L1;   // (a border's cut, row by row: groundSeam)
            for (let q = 0; q < rr.length; q += 2) { const a0 = Math.max(R0, this.groundX(x + rr[q], v, 1)), a1 = Math.min(R1, this.groundX(x + rr[q + 1], v, 1));
              if (a1 <= a0) continue;
              const u0 = W / 2 + (a0 + 0.5 - W / 2) / sc - x, du = 1 / sc, rb = v * c.w, SS = gb.S;   // the source column steps 1/scale a pixel
              for (let gx = a0, u = u0; gx < a1; gx++, u += du) { const j = o + gx, q = rb + Math.min(c.w - 1, Math.max(0, Math.floor(u))); Z[j] = zr;
                SS[j] = st; N32[j] = s32 ? s32[q] : PX.GB_FACE_OUT; MM[j] = cm ? cm[q] : 0; gb.C[j] = col ? col[q] : 0; gb.SH[j] = shu ? shu[q] : 0; gb.FT[j] = v; } } }
          continue;
        }
        // (inlined, not gb.run per run: a dense layer - the Deepwood's - is thousands of runs of a few pixels a frame, and
        // a call and four typed fills per run cost more than the writes)
        const cx0 = Math.round(x), zc = this.zOf(name), S8 = gb.S, SH = gb.SH, FT = gb.FT, CC = gb.C, FO = PX.GB_FACE_OUT;
        const la = c.lShade ? c.lShade.a : c.shade, sha = la && la.length === c.w * c.h ? la : null;   // (its own shade, baked into its light: as gbChip)
        if(c.windRects){
          for(const [a,t,b,bot,dx] of c.windRects){
            const origin=cx0+dx;
            for(let v=Math.max(t,Y0);v<Math.min(bot,Y1);v++)
              for(let u=Math.max(a,L0-origin);u<Math.min(b,L1-origin);u++){
                const k=v*c.w+u, j=v*GW+origin+u;
                if(c.rgba[4*k+3]<128) continue;
                Z[j]=zc; S8[j]=st; SH[j]=sha?sha[k]:0; FT[j]=-1;
                N32[j]=s32?s32[k]:FO; MM[j]=cm?cm[k]:0; CC[j]=col?col[k]:0;
                if(s32) gb.relief(j,j+1,zc);
              }
          }
          continue;
        }
        for (let v = Y0; v < Math.min(rows.length, Y1); v++) { const rr = rows[v]; if (!rr.length) continue; const o = v * GW, sb = v * c.w - cx0;
          for (let q = 0; q < rr.length; q += 2) { const a0 = Math.max(L0, cx0 + rr[q]), a1 = Math.min(L1, cx0 + rr[q + 1]); if (a1 <= a0) continue;
            if (a1 - a0 > 24) { gb.run(o, a0, a1, zc, st, s32, sb, col, sb, -1, cm); if (sha) SH.set(sha.subarray(sb + a0, sb + a1), o + a0); continue; }
            for (let p = a0; p < a1; p++) { const j = o + p, k = sb + p; Z[j] = zc; S8[j] = st; SH[j] = sha ? sha[k] : 0; FT[j] = -1; N32[j] = s32 ? s32[k] : FO; MM[j] = cm ? cm[k] : 0; CC[j] = col ? col[k] : 0; }
            if (s32) gb.relief(o + a0, o + a1, zc); } }   // (each pixel at its relief's depth, as the chip's: gbuffer.js)
        continue;
      }
      if (r[0] === REC.LAND) continue;                           // (the chip's alone: landmesh.js)
      if (r[0] === REC.IMAGE) {                                  // a lit image: its own runs and facings, mirrored when drawn flipped
        const [, src, x0, y0, flip, sy0, sy1, name, sx0, sx1, graw, img, par] = r, st = SI[name] || 0, col = w32(graw || rawOf(img) || (img.isLit ? null : src.rgba)); if (!src.rgba) continue;   // (its colours as drawn: already turned over; a picture the scene draws itself holds its own)
        const C0 = Math.max(X0, x0 + (flip ? src.w - sx1 : sx0)), C1 = Math.min(X1, x0 + (flip ? src.w - sx0 : sx1));   // the columns of it drawn
        const { w, h } = src, foot = y0 + (src.gfootOff ?? h - 1), z = par != null ? par : name === "ground" ? this.zOf("ground", foot) + 0.01 : this.zOf(name);
        const nrm = src.nrmPacked || PX.normalsPacked(src), s32 = src.n32 || (src.n32 = new Uint32Array(nrm.buffer, nrm.byteOffset, nrm.length >> 2)), rows = this.chunkSpans(src);
        for (let y = Math.max(0, sy0); y < Math.min(h, sy1); y++) { const gy = y0 + y; if (gy < Y0 || gy >= Y1) continue; const rr = rows[y], o = gy * GW;
          for (let q = 0; q < rr.length; q += 2) {
            if (!flip) { const a0 = Math.max(C0, x0 + rr[q]), a1 = Math.min(C1, x0 + rr[q + 1]); if (a1 > a0) { gb.run(o, a0, a1, z, st, s32, y * w - x0, col, y * w - x0, foot, src.mid || null); if (src.farB) for (let p = a0; p < a1; p++) Z[o + p] = PX.CAM.par(src.farR[0]) * (src.farR[0] / src.farR[1]) ** (src.farB[y * w - x0 + p] / 255); } continue; }
            const a0 = Math.max(C0, x0 + w - rr[q + 1]), a1 = Math.min(C1, x0 + w - rr[q]); if (a1 <= a0) continue;   // the run as it lands, mirrored
            for (let p = a0; p < a1; p++) { const k = y * w + (w - 1 - (p - x0)), wd = s32[k], j = o + p; MM[j] = src.mid ? src.mid[k] : 0; Z[j] = z; gb.S[j] = st; gb.SH[j] = 0; gb.FT[j] = foot;
              N32[j] = (wd & 0xffffff00) | (255 - (wd & 255)); gb.C[j] = col ? col[y * w + p - x0] : 0; }   // its facing's x turned over too
            gb.relief(o + a0, o + a1, z); }
        }
        continue;
      }
      if (r[0] === REC.SURFACE) {                                  // a surface given whole (the sea): its box, its depth row by row, one facing
        const [, x0, y0, x1, y1, zRow, mat, name, col] = r, st = SI[name] || 0, a0 = Math.max(X0, x0), a1 = Math.min(X1, x1), mid = PX.matId(mat), word = PX.skyFace(mid); if (a1 <= a0) continue;
        for (let gy = Math.max(Y0, y0); gy < Math.min(Y1, y1); gy++) { const o = gy * GW; Z.fill(zRow(gy), o + a0, o + a1); gb.S.fill(st, o + a0, o + a1);
          N32.fill(word, o + a0, o + a1); MM.fill(mid, o + a0, o + a1); gb.SH.fill(0, o + a0, o + a1); gb.FT.fill(-1, o + a0, o + a1);
          if (col) gb.C.set(col.subarray((gy - y0) * W + a0, (gy - y0) * W + a1), o + a0); else gb.C.fill(0, o + a0, o + a1); }
        continue;
      }
      const [, mat, x0, y0, x1, y1, name, word, given, shK, par] = r, st = SI[name] || 0, face = given != null ? given : mat ? (PX.GB_FACE_OUT & 0x00ffffff) | (mat << 24) : PX.GB_FACE_OUT;   // an opaque fill: facing out, matte or its own light
      const z = par != null ? par : name === "ground" ? this.zOf("ground", y1 - 1) + 0.01 : this.zOf(name), a0 = Math.max(X0, x0), a1 = Math.min(X1, x1);
      if (a1 <= a0) continue;
      for (let gy = Math.max(Y0, y0); gy < Math.min(Y1, y1); gy++) { const o = gy * GW; Z.fill(z, o + a0, o + a1); gb.S.fill(st, o + a0, o + a1);
        N32.fill(face, o + a0, o + a1); MM.fill(r[12] || 0, o + a0, o + a1); gb.C.fill(word, o + a0, o + a1); gb.SH.fill(shK || 0, o + a0, o + a1);
        gb.FT.fill(given != null ? -1 : y1 - 1, o + a0, o + a1); }   // (a fill stands on its lowest row; one the drawing calls a surface, on none)
    }
    if (!win) this.depthMade(from, td);
  }
  depthMade(from, td) {
    if (!from) this.gbTd = td;                           // (the chip's copy is made in two parts too: gbChip)
  }
  /* Whether the processor's copy of the G-buffer is made (buildDepth, cell by cell: 3-8 ms a frame): when there is no
   * chip, when a pass that reads it is put back on the processor, or for a tool (gbCPU: pw compare gbuffer, pw artifacts). */
  cpuGB() { return !!this.gbCPU; }
  /* What the processor asks of the G-buffer - a cell's depth, stage and material (z, s, m of j = y * W + x) - asked of the
   * chip's when it makes one (the last frame's, read back late: gbgl.js), else of the processor's as made so far this
   * frame. null: nothing to ask yet (the chip's first read-back not back). PX.off "gbask": the processor's asked (and made). */
  gbAsk() {   // (the chip's, read back: reprojected to this frame by the camera's move since it was made - gbgl.js LateGB)
    if (this.gbCPU === "ask") return this.gb; const L = this.gbLate; if (L) L.dx = L.cam == null || PX.off && PX.off.has("reproject") ? 0 : (this.world.camXf || 0) - L.cam; return L; }
  /* The G-buffer on the chip (gbgl.js), from the same records in the same order as buildDepth, one quad a record or a
   * row: what buildDepth writes cell by cell, the chip writes by the quad. tools/gbchip.js holds the two to each other
   * (pw compare gbuffer). td: the terrain's depths, when buildDepth drew them. Made once a frame, whole, after the
   * picture: the Pi's chip draws in tiles, and each change of the target it draws into mid-frame stores the screen out
   * and loads it back (made in two parts it costs 10-30 ms a frame). */
  gbChip(td, from = 0, to = this.gb.rec.length, last = false) {   // from, to: the records this part makes (from 0: a new frame's, cleared first); last: the frame's whole now (packed for gbAsk)
    const C = this.gbGL, gb = this.gb, SI = PX.GB_STAGE_ID, K = PX.GBufGL.K, GW = W, GH = H, o = this.gbQ || (this.gbQ = {});
    const set = (kind, z, st, ft) => { o.kind = kind; o.z = z; o.st = st; o.ft = ft; o.ox = o.oy = o.cox = o.coy = o.nox = o.noy = o.gx = o.cw = o.sc = o.flipW = o.shK = 0; o.c = o.n = o.s = o.a = o.m = null; o.col = false; o.face = o.word = o.mid = undefined; return o; };
    // a source's facings: the chip light's own copy when it has one (in its atlas, at nox, noy), not a second upload of the same bytes
    // (and its own colour, albedo, the chip light's base beside its facings at the same place; none: worked out from its lit colour)
    const nrmOf = (src, w, h) => { const M = src.chipM; if (M && M.owner === this.chip && M.nrm) return [M.nrm, M.sx || 0, M.sy || 0, M.base || null, M.aux || null];
      const a = src.nrmPacked || (src.rgba ? PX.normalsPacked(src) : null); return a ? [C.array(a, w, h, src.nrmV || 0), 0, 0, null, null] : [null, 0, 0, null, null]; };
    C.mult = this.lsLast ? this.lsLast.mult : [1, 1, 1]; C.snow = this.lsLast && this.lsLast.snowLie && this.lsLast.snowLie.snow > 0 ? this.lsLast.snowLie : null;   // (the snow lying on the ground: in its albedo as in its light)
    // (each record where it is drawn: at the picture's size on the screen's grid, as blitRuns, blitGround and the images
    // put it; at the art's size, rounded to the art's grid as buildDepth does)
    const fx = C.GX > 1, fy = C.GY > 1, gq = 1 / C.GX, onGrid = (v) => Math.round(v * C.GX) / C.GX;   // (across on its columns, down on its rows)
    C.begin(!from);
    if (td && !from) { set(K.TERRAIN, PAR.near, SI.far, -1); o.c = C.depths(td.zb, W, td.HH); o.oy = td.y0; C.quad(0, td.y0, GW, Math.min(GH, td.y0 + td.HH), o); }
    for (let ri = from; ri < to; ri++) { const r = gb.rec[ri];
      if (r[0] === REC.PIECE || r[0] === REC.POND) {                                  // a piece of a layer
        const [, c, x, name, clip] = r, st = SI[name] || 0, L0 = clip ? Math.max(0, clip[0]) : 0, L1 = clip ? Math.min(GW, clip[1]) : GW; if (!c.rgba) continue;
        const pic = C.picture(c.tinted), [cox, coy] = C.picOff, [nt, nox, noy, at, mt] = c.nrmPacked ? nrmOf(c, c.w, c.h) : [null, 0, 0, null, null], has = !!c.tinted;   // (cox, coy: where the picture lies in its page - read from its own cell, not the page's corner)
        if (name === "ground") {
          if (r[0] === REC.POND) { const lr = this.lakeRows(c);   // its water, facing the sky (as buildDepth)
            for (let v = 0; v < Math.min(lr.length, GH); v++) { const rr = lr[v]; if (!rr.length) continue;
              const cr = clip && clip[2] ? clip[2](v) : null, R0 = cr ? Math.max(L0, cr[0]) : L0, R1 = cr ? Math.min(L1, cr[1]) : L1;
              set(K.FILL, this.zOf("ground", v + 0.5), st, -1); o.mid = PX.matId(this.water && this.water.icy ? "ice" : "water"); o.face = PX.skyFace(o.mid); o.word = this.water.deepWord || 0;   // (its own colour, as lakes.js painted it: what its mirror is tinted by)
              for (let q = 0; q < rr.length; q += 2) C.quad(Math.max(R0, this.groundX(x + rr[q], v, gq)), v, Math.min(R1, this.groundX(x + rr[q + 1], v, gq)), v + 1, o); }
            continue; }
          const rows = this.chunkSpans(c), sh = c.trawShade ? C.array(c.trawShade, c.w, c.h) : null;
          for (let v = 0; v < Math.min(rows.length, GH); v++) { const rr = rows[v]; if (!rr.length) continue;
            const cr = clip && clip[2] ? clip[2](v) : null, R0 = cr ? Math.max(L0, cr[0]) : L0, R1 = cr ? Math.min(L1, cr[1]) : L1;
            set(K.GROUND, this.zOf("ground", v + 0.5), st, v); o.c = pic; o.n = nt; o.a = at; o.m = mt; o.s = sh; o.col = has && pic; o.cox = cox; o.coy = coy; o.nox = nox;
            o.noy = noy; o.sc = this.groundScale(v); o.gx = x; o.cw = c.w;
            for (let q = 0; q < rr.length; q += 2) C.quad(Math.max(R0, this.groundX(x + rr[q], v, gq)), v, Math.min(R1, this.groundX(x + rr[q + 1], v, gq)), v + 1, o); }
          continue;
        }
        if (!pic) continue;
        const cx0 = onGrid(x); set(K.IMAGE, this.zOf(name), st, -1); o.c = pic; o.cox = cox; o.coy = coy; o.n = nt; o.a = at; o.m = mt; o.nox = nox; o.noy = noy; o.col = has; o.ox = cx0; o.oy = 0;
        // (its shade already in its light - its own crests' at a low sun, what stands in it: landShade - so the passes that
        // keep more of the sun off it, the land behind it, take only what is not kept off already: gpass shadowAt)
        { const la = c.lShade ? c.lShade.a : c.shade; if (la && la.length === c.w * c.h) o.s = C.array(la, c.w, c.h, c.lShade ? c.lShade.v : 0); }
        if(c.windRects){
          for(const [a,t,b,bot,dx] of c.windRects){
            o.ox=cx0+dx;
            C.quad(Math.max(L0,o.ox+a),t,Math.min(L1,o.ox+b),Math.min(bot,GH),o);
          }
        } else for (const [ra, rb] of c.runs || [[0, c.h]]) C.quad(Math.max(L0, cx0), ra, Math.min(L1, cx0 + c.w), Math.min(rb, c.h, GH), o);   // (its painted rows only, as it is drawn: blitRuns)
        continue;
      }
      if (r[0] === REC.LAND) { this.landMesh.note(r); continue; }
      if (r[0] === REC.IMAGE) {                                  // a lit image
        const [, src, xa, ya, flip, sy0, sy1, name, sx0, sx1, graw, img, par, xs, ys] = r, st = SI[name] || 0; if (!src.rgba) continue;
        const pic = C.picture(img), [cox, coy] = C.picOff; if (!pic) continue;
        const x0 = fx ? onGrid(xs) : xa, y0 = fy ? Math.round(ys * C.GY) / C.GY : ya;
        const { w, h } = src, foot = ya + (src.gfootOff ?? h - 1), z = par != null ? par : name === "ground" ? this.zOf("ground", foot) + 0.01 : this.zOf(name);
        set(K.IMAGE, z, st, foot); o.c = pic; o.cox = cox; o.coy = coy; [o.n, o.nox, o.noy, o.a, o.m] = nrmOf(src, w, h); o.col = true; o.flipW = flip ? w : 0; o.ox = x0; o.oy = y0;
        if (src.farB) { o.s = C.array(src.farB, w, h); o.z = PX.CAM.par(src.farR[0]); o.sc = src.farR[0] / src.farR[1]; }   // (a wide place: each pixel as far off as it is)
        C.quad(Math.max(0, x0 + (flip ? w - sx1 : sx0)), Math.max(0, y0 + Math.max(0, sy0)), Math.min(GW, x0 + (flip ? w - sx0 : sx1)), Math.min(GH, y0 + Math.min(h, sy1)), o);
        continue;
      }
      if (r[0] === REC.SURFACE) {                                  // a surface given whole (the sea): row by row at its depth
        const [, x0, y0, x1, y1, zRow, mat, name, col, cv] = r, mid = PX.matId(mat), word = PX.skyFace(mid), st = SI[name] || 0, pic = col && cv ? C.picture(cv) : null, [cox, coy] = pic ? C.picOff : [0, 0];
        for (let gy = Math.max(0, y0); gy < Math.min(GH, y1); gy++) { set(K.SEA, zRow(gy), st, -1); o.face = word; o.mid = mid; o.c = pic; o.cox = cox; o.coy = coy;
          o.col = !!pic; o.ox = 0; o.oy = y0; C.quad(Math.max(0, x0), gy, Math.min(GW, x1), gy + 1, o); }
        continue;
      }
      const [, mat, xa0, ya0, xa1, ya1, name, word, given, shK, par, fb] = r, st = SI[name] || 0;   // an opaque fill
      const x0 = fx && fb ? onGrid(fb[0]) : xa0, x1 = fx && fb ? onGrid(fb[2]) : xa1, y0 = fy && fb ? Math.round(fb[1] * C.GY) / C.GY : ya0, y1 = fy && fb ? Math.round(fb[3] * C.GY) / C.GY : ya1;
      set(K.FILL, par != null ? par : name === "ground" ? this.zOf("ground", ya1 - 1) + 0.01 : this.zOf(name), st, given != null ? -1 : ya1 - 1);
      o.face = given != null ? given : mat ? (PX.GB_FACE_OUT & 0x00ffffff) | (mat << 24) : PX.GB_FACE_OUT; o.word = word; o.shK = shK || 0; o.mid = r[12] || undefined;
      C.quad(Math.max(0, x0), Math.max(0, y0), Math.min(GW, x1), Math.min(GH, y1), o);
    }
    C.cam = this.world.camXf || 0; C.end(last);   // (the camera it is made under: gbAsk reprojects by the move since)
  }
  /* A ground piece's ponds as runs of columns by row (from c.lake: each column's top and bottom row), made once. */
  lakeRows(c) {
    if (c.lakeRows) return c.lakeRows;
    const rows = Array.from({ length: H }, () => []);   // (every row of the screen: buildDepth lays a pond down to its bottom row, wherever that is)
    for (let v = 0; v < H; v++) { const r = rows[v]; let u0 = -1;
      for (let u = 0; u <= c.w; u++) { const lb = u < c.w ? c.lake[u * 2 + 1] : 0, on = !!lb && v >= Math.max(0, c.lake[u * 2] - 1) && v <= lb;
        if (on && u0 < 0) u0 = u; else if (!on && u0 >= 0) { r.push(u0, u); u0 = -1; } } }
    return (c.lakeRows = rows);
  }
  /* Whether the chip still has `most` frames before it: the page's loop then waits a display frame rather than sending another. Sent faster than they are drawn,
   * frames pile up unseen, the world goes on in small steps and then, when something has to wait for the chip, in one great one. */
  behind(most = 3) {
    const gl = this.g.gl, F = this.sent || []; while (F.length && gl.clientWaitSync(F[0], 0, 0) !== gl.TIMEOUT_EXPIRED) gl.deleteSync(F.shift());
    return F.length >= most;
  }
  /* The G-buffer as last made: the chip's, read back, when it makes one (tools: slow), else the processor's. */
  gbRead() { return this.gbGL ? this.gbGL.read() : this.gb; }
  /* A light held by something standing on the ground (a traveler's lantern, the camp's fire): its depth is its holder's,
   * the depth of the row its feet stand on (as its sprite's, buildDepth), not whatever lies under the light's own pixel
   * (past a lantern held out at arm's length, the land beyond). light.js reads it as l.z. */
  held(l, foot, own = null) { l.z = this.zOf("ground", foot) + 0.01; if (own) l.own = own; return l; }   // (own: the holder's box, which does not shade its own light: light.js)
  /* Light falling on what is already drawn (a lamp's pool, a shaft of sun): each pixel's colour times (1 + L), L the
   * mask's alpha at that art pixel (one factor for all channels, so a colour gets brighter, not whiter: matte), plus
   * an optional tint added on top, by the chip's blend (colour x picture + picture). Light is not dimmed by the globalAlpha it finds,
   * and the drawing state (op, alpha, smoothing) is left as found: whatever draws next draws as it asked (pw compare glows). */
  brighten(mask, x0, y0, bw, bh, tint = null) {
    if (bw <= 0 || bh <= 0) return;
    const g = this.g, sm = g.imageSmoothingEnabled, op = g.globalCompositeOperation, ga = g.globalAlpha; this.low();
    g.brightenBy(mask, x0, y0, bw, bh, x0, y0, bw, bh);   // the blend does it (gl2d brightenBy): no copy of the screen
    if (tint) { g.globalCompositeOperation = "lighter"; g.globalAlpha = 1; g.imageSmoothingEnabled = false; g.drawImage(tint, x0, y0, bw, bh, x0, y0, bw, bh); }
    g.globalCompositeOperation = op; g.globalAlpha = ga; g.imageSmoothingEnabled = sm;
  }
  /* The entities that stand in a layer (entities.js: a sprite in that layer), each placed by the one camera (camera.js
   * screenOf: entity x along, y up from the path, z toward the eye - so its distance is -z) and drawn by its own draw(g,
   * x, y, LS, stage, e) after the layer; their lights (a light component - in its sprite's layer, or its own) noted as
   * the frame's lights, their reach turned to the art's pixels at their distance. */
  entsLayer(name, LS) {
    const C = PX.CAM, camX = this.world.camX || 0, at = (p) => C.screenOf(p[0], p[1], Math.max(0.5, -p[2]), camX);
    for (const e of this.ents.query("sprite")) { const c = e.comps.sprite; if (c.layer !== name || !c.draw) continue; const [x, y, par] = at(e.at([0, 0, 0])); this.low(); c.draw(this.g, x, y, LS, this, e, par); }
    for (const e of this.ents.query("light")) { const c = e.comps.light, lay = c.layer || (e.comps.sprite && e.comps.sprite.layer) || "ground"; if (lay !== name || c.on === false) continue;
      const [x, y, par] = at(e.at(c.at || [0, 0, 0])); this.light([x, y, c.col, Math.max(2, c.reach * C.pxPerM(par)), c.strength ?? 1, c.beam || 0]); }
  }
  /* A light that shines on what is around it ([x, y, col 0..1, radius, strength, beam?], art pixels; the shapes: REC above): every light goes
   * through here. Before the lighting of this frame is worked out it joins the lamps' light (light.js: points in the world, by depth,
   * facing and occlusion); after it (the effects' pass) it lights what is drawn as a glow (flushGlows). */
  light(l) {
    if (!this.litDone) { this.lights.push(l); return; }
    // noted after this frame's lighting (an effect: a spark, a flash): it lights the land from the next frame (the solve
    // answers a frame behind in any case) - before, it only glowed, and lit nothing round it
    (this.lateLights || (this.lateLights = [])).push(l);
    // (a light standing for a lit area - l.ext, its half-size in px: a block of a lava flow - glows by its own pixels already;
    // what it adds is the air's scattering over the whole area, as much as the air scatters (the halo's rule): as a point's glow
    // each block stood alone, a grid of dots in fog)
    if (l.ext) { const LS = this.lsLast, sc = LS && LS.air ? LS.air.scat : 0, r0 = l[3] * (0.25 + 0.3 * Math.min(1.5, sc)), r = Math.hypot(r0, l.ext), k = sc * Math.max(0.3, LS ? LS.night : 1);
      if (k > 0.05) this.fx.glow.q.push([l[0], l[1], r, l[2].map((v) => v * 255), Math.min(0.5, (l[4] ?? 1) * 0.22 * k), "air", l.z || 0]); return; }
    if (!l.noGlow) this.fx.glow.q.push([l[0], l[1], Math.max(1, l[3] * 0.5), l[2].map((v) => v * 255), Math.min(2, (l[4] ?? 1) * 0.6)]);   // (noGlow: pixels that glow already, E.emit)
  }
  /* The light of everything drawn live as its own light since record `from` (emit.js, the rule the land's pieces use): a
   * sprite's glowing pixels (its emit; a standing thing's are listed with its piece), a fill in a glowing colour (glowCss) -
   * fills lying within 2 px of each other one source, as a window's panes. Each at its own depth. Returns where it stopped. */
  emitOf(from) {
    const rec = this.gb.rec, C = PX.CAM, to = rec.length, fills = [];
    const zAt = (layer, par, foot) => par ?? (layer !== "ground" && PAR[layer] != null ? PAR[layer] : this.groundPar(foot));
    for (let i = from; i < to; i++) { const r = rec[i];
      if (r[0] === REC.IMAGE) { const src = r[1]; if (!src || !src.emit || src.emitListed) continue;
        const S = PX.emitters(src); if (!S || !S.length) continue;
        const w = src.w ?? src.W, h = src.h ?? src.H, foot = r[3] + (src.gfootOff != null ? src.gfootOff + (src.y || 0) : h), z = zAt(r[7], r[12], foot), mpp = C.dist(z) / C.F;
        for (const s of S) { if (s.y < r[5] || s.y > r[6] || s.x < r[8] || s.x > r[9]) continue;
          const rad = PX.emitReach(s.n, mpp); if (rad < 1) continue;
          const L = [r[2] + (r[4] ? w - s.x : s.x), r[3] + s.y, s.col, rad, s.lamp ? this.lampOn * PX.upLate(s.x, s.y, (this.lsLast.asleep || 0) * (src.sleeps || 0), src.pane) : 1]; if (!L[4]) continue; L.z = z; if (s.set) L.set = s.set; this.lights.push(L); } }
      else if (r[0] === REC.FILL && r[1] === 255) fills.push(r); }
    if (fills.length) {                                   // (fills of one glowing thing joined: within 2 px, on one layer)
      const up = fills.map((_, k) => k), root = (k) => { while (up[k] !== k) k = up[k] = up[up[k]]; return k; };
      for (let a = 0; a < fills.length; a++) for (let b = a + 1; b < fills.length; b++) { const p = fills[a], q = fills[b];
        if (p[6] === q[6] && p[2] <= q[4] + 2 && q[2] <= p[4] + 2 && p[3] <= q[5] + 2 && q[3] <= p[5] + 2) up[root(b)] = root(a); }
      const src = new Map();
      for (let k = 0; k < fills.length; k++) { const f = fills[k], key = root(k), wd = f[7], ar = (f[4] - f[2]) * (f[5] - f[3]);
        const cr = (wd & 255) / 255, cg = ((wd >> 8) & 255) / 255, cb = ((wd >> 16) & 255) / 255, lv = ar * (0.3 * cr + 0.59 * cg + 0.11 * cb) * PX.emitK(f[12]);
        let c = src.get(key); if (!c) src.set(key, c = { n: 0, x: 0, y: 0, r: 0, g: 0, b: 0, foot: -1, f });
        c.n += lv; c.x += (f[2] + f[4]) * 0.5 * lv; c.y += (f[3] + f[5]) * 0.5 * lv; c.r += cr * lv; c.g += cg * lv; c.b += cb * lv; c.foot = Math.max(c.foot, f[5]); }
      for (const c of src.values()) { if (c.n <= 0) continue;
        const z = zAt(c.f[6], c.f[10], c.foot), rad = PX.emitReach(c.n, C.dist(z) / C.F); if (rad < 1) continue;
        const m = Math.max(c.r, c.g, c.b) || 1, L = [c.x / c.n, c.y / c.n, [c.r / m, c.g / m, c.b / m], rad, 1]; L.z = z; this.lights.push(L); } }
    return to;
  }
  /* Pixels that are their own light at a level (a star's trail, a spark, a moonbow's band: glow is a level):
   * art pixels (x, y, w, h), col 0..255, level 0..1 - their colour added to what is behind them (light, not paint),
   * through the same flush as the glows, so they keep the layer order. */
  emit(x, y, w, h, col, level = 1, par = null, mat = null) {   // (mat: what it is - a flame, an ember: how bright, emit.js)
    this.emitLight(x, y, w, h, col, level, par, mat);
    level *= this.airKeeps(x + w / 2, y + h / 2, par); if (level > 0.02) this.fx.glow.px.push([Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), col, Math.min(1.5, level)]); }
  /* What pixels that are their own light give off (emit.js, the rule for all that glows): an area source of their size and
   * light, at their own depth (par, else what is being drawn; in the open sky over the far land, light.js). */
  emitLight(x, y, w, h, col, level = 1, par = null, mat = null, id = null) {   // id: who it is, if it moves (a spark, a firefly): its light followed from frame to frame (light.js)
    if (!(level > 0.02) || !PX.emitReach || (PX.off && PX.off.has("emitlight"))) return;
    // (its depth: what is being drawn - a layer's pace, a ground row's; drawn among the effects, what shows behind it: light.js)
    const C = PX.CAM, cl = this.curLayer, sky = par == null && (cl === "sky" || cl === "air"), known = par ?? this.gbPar ?? (cl === "ground" ? this.groundPar(y + h) : PAR[cl]);
    const z = sky ? PAR.far : known ?? this.zOf("air", y + h);
    const m = Math.max(col[0], col[1], col[2]) || 1, rad = PX.fillReach(Math.max(1, w), Math.max(1, h), col, C.dist(z) / C.F, Math.min(1.5, level), mat);
    if (rad < 1) return;
    const L = [x + w / 2, y + h / 2, [col[0] / m, col[1] / m, col[2] / m], rad, 1]; if (sky) L.sky = true; else if (known != null) L.z = z; if (id != null) L.id = id; L.noGlow = true; this.light(L); }
  /* The air lying low this frame (LS.air: climate.js airState): the mist's density a metre (low: what of its extinction is
   * not a fog's, by how much of it lies low) and a fog's own extinction a metre - gpass air's numbers (FS_AIR). */
  airLow(LS) { const a = LS && LS.air, fp = a && a.parts ? a.parts.fog || 0 : 0, low = a ? Math.max(0, a.beta - fp) * a.lie : 0, fog = fp > 0 ? fp / 1.9 * 3.912 / 300 : 0, HM = a && a.deep || 22, M = low * 2.0e-3 * Math.sqrt(22 / HM);   // (the same water in a thinner layer lies the denser)
    return { low, fog, M, HM, tau: (d) => M * Math.min(d, 600) * 0.5 * (Math.exp(-PX.CAM.HC / HM) + 1) + fog * d }; }
  /* What of a glow at screen (x, y) the air lets through to the eye, against what the air pass will take off the pixel it
   * lies on (gpass air thins each cell by its own depth, after the glows are laid: a spark in front of a wood took the
   * wood's fog, one over open sky none - the vista lava and the sparks shone undimmed through a fog). Its own depth: par,
   * else what is being drawn (its pace: gbPar, the layer's, a ground row's); the cell's from the G-buffer (gbAsk). The
   * mist's patches and the height above the land (FS_AIR's) taken at their mean: a ratio of two such, near one. */
  airKeeps(x, y, par = null) {
    const LS = this.lsLast, A = LS && LS.air; if (!A || PX.off && (PX.off.has("mist") || PX.off.has("haze") || PX.off.has("glowair"))) return 1;   // (PX.off glowair: without it)
    const { low, fog, tau: at } = this.airLow(LS); if (low <= 0.01 && fog <= 0) return 1;
    const nm = this.curLayer; if (par == null && nm === "sky") return 1;   // (the sky's own air is its own: sky.js)
    const tau = (p) => at(PX.CAM.lens.dOf(p));
    const own = par ?? this.gbPar ?? (nm === "ground" || nm === "fg" || PAR[nm] == null ? this.groundPar(Math.max(G0 + 2, y)) : PAR[nm]);
    const q = this.gbAsk(), xi = Math.round(x), yi = Math.round(y), zc = q && xi >= 0 && yi >= 0 && xi < W && yi < H ? q.z(yi * W + xi) : 0;
    return Math.min(3, Math.exp(-tau(own) + (zc > 0 ? tau(zc) : 0)));
  }
  /* The mist and fog before a thing at pace p and row y that is drawn after the air is laid (a leaf in the wind, a butterfly): { k its share, col the sky's colour at that row }, or null in
   * clear air. As gpass FS_AIR, its patches at their mean. */
  airOver(y, p) {
    const LS = this.lsLast, R = this.skyRows; if (!LS || !LS.air || !R || PX.off && (PX.off.has("mist") || PX.off.has("haze"))) return null;
    const { low, fog, tau } = this.airLow(LS); if (low <= 0.01 && fog <= 0) return null;
    const k = 1 - Math.exp(-tau(PX.CAM.lens.dOf(p))); if (k < 0.02) return null;
    const i = 3 * clamp(Math.round(y / H * 47), 0, 47); return { k, col: [R[i] * 255, R[i + 1] * 255, R[i + 2] * 255] };
  }
  /* The glows noted since the last flush (fx.js Glows), lit into what is drawn so far (brighten): the body at the middle
   * gives its own colour, the halo brightens each pixel by its own colour with a little of the light's tint. Called after
   * each layer and pass that may have noted one, so whatever is drawn later (nearer) covers it. */
  flushGlows() {
    const q = this.fx.glow.q, pq = this.fx.glow.px; if (!q.length && !pq.length) return;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (const [x, y, r] of q) { x0 = Math.min(x0, Math.floor(x - r - 1)); x1 = Math.max(x1, Math.ceil(x + r + 1)); y0 = Math.min(y0, Math.floor(y - r - 1)); y1 = Math.max(y1, Math.ceil(y + r + 1)); }
    for (const [x, y, w, h] of pq) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + w - 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + h - 1); }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W - 1, x1); y1 = Math.min(H - 1, y1);
    if (x1 < x0 || y1 < y0) { q.length = 0; pq.length = 0; return; }
    const tr = this.g.getTransform(); this.gpass.glows(q, pq, [x0, y0, x1, y1]); q.length = 0; pq.length = 0; this.g.setTransform(tr);   // (gpass.js)
  }
  notePlane(pw) { if (!this.planesNow) this.planesNow = new Set(); if (!this.planesNow.has(pw)) { this.planesNow.add(pw); pw.spans = []; } }
  /* The ground is a plane receding from the eye (no reason the road should not recede): each row's parallax
   * - how fast it moves, how near it is - runs straight from the near trees' at their foot (G0 + 2) to the ground's at
   * the travelers' feet (FEET_Y), and on, nearer still, below them. Drawn row by row at that scale (groundScale,
   * blitGround), so the road, the verge and everything on them recede together, as SNES Mode 7 drew its floors. */
  groundPar(y) { const a = G0 + 2; return y <= a ? PAR.near : PAR.near + (PAR.ground - PAR.near) * (y - a) / (FEET_Y - a); }
  /* The haze of a thing drawn at row y (its feet): through the lens (camera.js CAM.lens) from where it stands - on the
   * ground its row's pace, above the near layer's line the near layer's, or par when it says (a far or sky thing). */
  hazeOfRow(LS, y, par) { return PX.CAM.lens.hazeOf(LS, par ?? (y >= G0 + 1 ? this.groundPar(y) : PAR.near)); }
  groundScale(y) { return this.groundPar(y) / PAR.ground; }
  /* Where something on the ground at row y is just past the right edge of the screen, margin px beyond it (in the road's
   * world x): further rows are drawn narrower, so the road's own edge would be inside the screen there. */
  offRight(y, margin = 30) { return this.world.camX + W / 2 + (W / 2 + margin) / this.groundScale(y); }
  /* Where a point of the ground layer, drawn flat at x on row y (its place on the ground less the camera's), is on the
   * receding ground, on the screen's grid (q: the grid's step, 1/scale by default - the screen's own pixels; 1 for whole
   * art pixels, where a whole number is needed: the G-buffer, a lookup). One rounding per row: its place in its row,
   * which never changes, and the row's scroll, which does, are each put on the grid on their own, so everything on a
   * row steps on the same frame and the gaps between never change (rounding the sum per thing put neighbours a pixel
   * apart on alternate frames: a town's houses inchworming - the motion). */
  groundX(x, y, q) {
    const s = this.groundScale(y), c = (this.world.camX || 0) * PAR.ground, k = q ? 1 / q : this.S;
    return Math.round((W / 2 + (x + c - W / 2) * s) * k) / k - Math.round(c * s * k) / k;
  }
  /* A picture of the ground layer (a chunk, its water's shimmer, its snow) drawn row by row on the receding ground. Each
   * row's ends are put on whole screen pixels, the same for neighbouring chunks, so no seam opens between them. */
  blitGround(img, runs, x) {
    img.gnote = 1;                                      // (the ground's picture, its shadows and shimmer: in the G-buffer as the piece)
    const g = this.g, w = img.width;
    for (const [a, b] of runs || [[0, img.height]]) for (let y = a; y < b; y++) {
      const x0 = this.groundX(x, y), x1 = this.groundX(x + w, y);
      if (x0 > W || x1 < 0) continue;
      g.drawImage(img, 0, y, w, 1, x0, y, x1 - x0, 1);
    }
  }
  /* What of a piece's standing things is really there. A thing drawn across a piece's edge is made in both, each its own part; the piece its
   * root is in decides whether it stands (not on a pond, a stream, a street, where the land opens), and the other draws its part only if that
   * one kept it - so nothing is ever sliced. A piece not made yet says nothing: its neighbour's parts are drawn. */
  standing(scene, name, k, c) {
    return c.standers.filter((st) => { const d = Math.floor(st.ax / CW); if (!d) return true; const o = this.chunks.get(this.key(scene, name, k + d)); if (!o || o === c) return true;
      const ax = st.ax - d * CW; return !!o.standers && o.standers.some((t) => Math.abs(t.ax - ax) < 0.6 && t.foot === st.foot); });
  }
  /* One order for all that stands on the ground, whoever draws it: while a frame's standing things are being gathered (gather),
   * atRow(row, draw) keeps each with the row its feet are on, and standAll draws them, far to near, so what stands nearer hides
   * what goes behind it. With nothing being gathered it is drawn at once. */
  gather() { this.rowQ = []; }
  atRow(row, draw) { if (this.rowQ) this.rowQ.push([row, this.rowQ.length, draw]); else draw(); }
  standAll() { const Q = this.rowQ; this.rowQ = null; if (Q) for (const q of Q.sort((a, b) => a[0] - b[0] || a[1] - b[1])) q[2](); }
  /* The things standing on the ground (Layer.stand): each moves with the row its foot is on, lit as land is, and goes
   * into the depth map at its foot's depth, as a traveler does. */
  drawStanders(list, LS, h, tk) {
    const all = []; for (const [c, x] of list) for (const st of c.standers) all.push([st, x]);
    this.stBudget = 2;
    all.sort((p, q) => p[0].foot - q[0].foot);           // far to near: the nearer stands in front
    const now = this.gbClip || this.g.globalAlpha < 1;   // (one country's share of a crossing, or a layer fading: drawn within it, now)
    for (const [st, x] of all) { const draw = () => this.drawStander(st, x, LS, h, tk); if (now) draw(); else this.atRow(st.foot, draw); }
  }
  drawStander(st, x, LS, h, tk) {
    if (st.alive) { st.alive.key ??= st.id; this.alive(st.alive, this.groundX(x + st.ax, st.foot), this.groundPar(st.foot), LS); return; }   // (who lives there: the project's, drawn as they go)
    const left = this.groundX(x + st.ax, st.foot) - (st.ax - st.x);   // by its root (the halves of a thing cut by a piece's edge share it)
    if (left > W || left + st.w < 0) return;
    st.gfootOff = st.foot - st.y;                     // (its foot is its root's row, not its image's last: the G-buffer's depth)
    // lit with the shade of the still things around it baked in (the near trees', the other standing things': shadow.js,
    // not its own silhouette), so a verge tree under a bigger one stands in its shade; again when the sun has moved
    // A change of light is lit in at once, in the same frame as the land around it (a stander kept on its old light for a
    // few frames stands lit apart from the ground); only a new shade (the sun moved:
    // bodyShade, on the processor) waits its turn, a couple a frame, the old shade meanwhile.
    const sd = this.sdFrame && this.sdFrame.alpha >= 0.03 && !(PX.off && PX.off.has("envshadows")) ? this.sdFrame : null, sk = sd ? PX.shadowStep(sd.ax, 24) + "," + PX.shadowStep(sd.ay, 24) : "-";
    if (st.tinted && st.tinted.isLit && !st.tinted.chip.t) st.tk = null;   // (its picture let go on the chip: lit again)
    if (st.tk !== tk || st.sk !== sk) {
      let again = st.tk !== tk || !st.tinted;
      if (st.sk !== sk && (!st.tinted || this.stBudget-- > 0)) { again = true;
        let shade = null;
        if (sd && left > -st.w && left < W) { const b = this.shadow.bodyShade(Math.round(left), st.w, st.y, st.foot, st, true); shade = new Uint8Array(st.w * st.h);
          for (let j = 0; j < st.h; j++) for (let i = 0; i < st.w; i++) shade[j * st.w + i] = Math.round(PX.shadeLevel(b[j * st.w + i] || 0) * 255); }
        st.shade = shade; st.sk = sd && !shade ? null : sk;   // (in view only in part: its shade worked out again when it is)
      }
      if (again) { st.tinted = this.lit(st, LS, h, false, true, true, st.shade || null, 0, st.tinted, LS.standLie); st.tk = tk; } }
    // (its shadow is the ground's: baked with the piece it falls on, engine.groundShadow)
    const rects=st.branch && this.env.sway?.(st,left,this.groundScale(st.foot),st.y);
    if(rects) { if (!st.boughs.some((b) => b.wood)) this.g.drawImage(st.tinted, this.snap(left), st.y); this.env.drawBoughs(st.tinted,left,st.y,rects); }   // (a crown whose wood stands still swings over itself at rest)
    else this.g.drawImage(st.tinted, this.snap(left), st.y);
    if (st.glints) this.glints(st.glints, this.snap(left), st.foot * 131, LS, 1, st.y);
    if (st.smoke) this.hearthSmoke(st.smoke, left, st.y);
    if (st.sheds) this.letGo(st.sheds, left, st.y);
    if (st.anim) this.chunkAnims(st.anim, this.snap(left), st.y, LS, h, 1);   // what hangs or bends on it, live
  }
  /* Every shadow cast on the ground, baked into each piece of the ground in the ground's own coordinates:
   * through the ground's perspective a point on any row of the ground maps to the same place on whatever casts on it
   * whatever the camera does, so a shadow belongs to the piece of ground it falls on: baked once for the sun where it
   * stands (shadow.js bake: the near layer's trees, huts and walls, everything standing on the ground), it is lit into
   * the piece (lightPixels' shade: the sky's light alone there) and scrolls exactly as the grass does - no glitter, no
   * popping in. Baked again when the sun has moved enough to show, a couple of pieces a frame, the old one meanwhile.
   * Returns the piece's shadow { key, a (0 lit .. 255 kept from the sun), v (its version: a new one re-lights it) }. */
  groundShadow(c, k, scene, sd) {
    if (PX.off && PX.off.has("envshadows")) return null;
    const key = PX.shadowStep(sd.ax, 48) + "|" + PX.shadowStep(sd.ay, 48) + "|" + (sd.soft || 1), S0 = c.gShadow;
    if (S0 && S0.key === key && !S0.lacks.some((q) => this.chunks.has(q))) return S0;   // (incomplete for want of a piece nearby: made again when it is there)
    if (S0) { if (!(this.shBudget > 0)) return S0; this.shBudget--; }        // a re-bake for a moved sun waits its turn; a new piece is baked at once
    const ax = PX.shadowOf(PX.shadowStep(sd.ax, 48), 48), ay = PX.shadowOf(PX.shadowStep(sd.ay, 48), 48);
    const B = this.shadow.bake(scene, k, Object.assign({}, sd, { ax, ay }));   // (shadow.js: one caster model, one projection)
    const same = S0 && S0.a.length === B.a.length && S0.a.every((v, i) => v === B.a[i]);
    c.gShadow = { key, lacks: B.lacks, a: same ? S0.a : B.a, v: same ? S0.v : (S0 ? S0.v + 1 : 0) };
    return c.gShadow;
  }
  /* The clouds' shadows. The clouds in view are kilometres off: their shadows fall on far land, never on
   * the ground at our feet. What shades the ground in view is the clouds overhead, off the top of the screen, each a
   * kilometre or so across - so a cloud's shadow covers the whole of the ground in view or none of it, and its edge sweeps
   * across with the wind aloft, the sun's disc giving it a penumbra some metres wide. Those clouds are a field on the
   * cloud layer (cells of CELL metres, one fair-weather cumulus in as many of them as the sky's cover asks, each a disc of
   * its own size and ragged edge, all carried by the wind: CloudField.shadeWind), found where the sun's ray from the
   * ground in view meets the layer; the ground pass works out each pixel's shade on the chip (gpass FS_GROUND cloudAt), and
   * cloudShadeAt the same for what asks on the processor. Only in sunlight. */
  cloudDiscs(LS) {
    const CF = this.clouds, sd = this.sdFrame, C = PX.CAM;
    if (!LS.sunL || !sd || sd.alpha < 0.05 || (PX.off && PX.off.has("cloudshadows")) || !CF || CF.weather !== "clear") return (this.cdFrame = null);
    const A = 1500, CELL = 1600, cov = clamp(0.03 * CF.target * (0.4 + 0.9 * (CF.conv || 0)), 0.04, 0.45);
    // (the view's ground and near layer, from the path at the eye's feet out to the near layer, on the cloud layer)
    const camM = C.alongM(this.world.camXf), ax = sd.ax, ay = sd.ay, wind = CF.shadeWind;
    const pen = Math.max(4, 0.0093 * A * Math.hypot(1, ax, ay)), discs = [];
    const X0 = camM - 60 - A * ax, X1 = camM + 60 - A * ax, Z0 = 15 + A * ay, Z1 = 70 + A * ay;
    // (the clouds in view first, each where the sun's rays past it come down: slid along them from its own height to the layer's)
    for (const c of CF.clouds) { if ((c.vis ?? 1) < 0.5) continue; const up = c.A - A, mpp = c.Z / C.F, cz = c.Z - up * ay, parts = c.pose ? c.pose(c.t).filter((p) => p[2] > 0.07).map(([u, , r]) => [u * c.span, r * c.span]) : [[(c.m.ox + c.m.w / 2) * mpp, c.m.w * mpp * 0.45]];
      for (const [dx, r] of parts.length > 3 ? [0.15, 0.5, 0.85].map((q) => parts[Math.floor(q * parts.length)]) : parts) { const cx = camM + c.X - CF.walk + dx + up * ax;
        if (Math.hypot(Math.max(X0 - cx, 0, cx - X1), Math.max(Z0 - cz, 0, cz - Z1)) <= r * 1.2 + pen) discs.push([cx - camM, cz, r, 0]); } }
    for (let i = Math.floor((X0 - wind - 1200) / CELL); i <= Math.floor((X1 - wind + 1200) / CELL); i++)
      for (let j = Math.floor((Z0 - 1200) / CELL); j <= Math.floor((Z1 + 1200) / CELL); j++) {
        if (PX.hash2(i, j, 5301) >= cov) continue;
        const cx = (i + 0.2 + 0.6 * PX.hash2(i, j, 5302)) * CELL + wind, cz = (j + 0.2 + 0.6 * PX.hash2(i, j, 5303)) * CELL, r = 250 + 550 * PX.hash2(i, j, 5304);
        const ex = Math.max(X0 - cx, 0, cx - X1), ez = Math.max(Z0 - cz, 0, cz - Z1); if (Math.hypot(ex, ez) > r * 1.2 + pen) continue;
        discs.push([cx - camM, cz, r, PX.hash2(i, j, 5305) * 6.28]);
      }
    return (this.cdFrame = discs.length ? { A, ax, ay, pen, k: PX.CLOUD_KEEP, discs } : null);
  }
  /* How much of the sun a cloud overhead keeps from screen point (x, y) on the ground (0..1 of what a cloud keeps): as the
   * ground pass works it out (gpass cloudAt), at the ground's depth on that row (the near layer's above it). */
  inCloudShade(x, y) {
    const cd = this.cdFrame; if (!cd) return 0;
    const C = PX.CAM, par = y <= G0 + 2 ? PAR.near : this.groundPar(y + 0.5), [X, Y, d] = C.worldOf(x + 0.5, y + 0.5, par), h = Math.max(0, cd.A - Y);
    const px = X - h * cd.ax, pz = d + h * cd.ay; let s = 0;
    for (const [cx, cz, r0, k] of cd.discs) { const vx = px - cx, vz = pz - cz, an = Math.atan2(vz, vx), r = r0 * (1 + 0.1 * Math.sin(an * 3 + k) + 0.05 * Math.sin(an * 7 + 2.3 * k));
      s = Math.max(s, clamp((r - Math.hypot(vx, vz)) / cd.pen + 0.5, 0, 1)); }
    return s;
  }
  /* How much of the sun is kept from screen point (x, y) lifted ht pixels, 0..1 (a dew drop, a dry patch, a traveler's
   * head and feet apart: a thin shadow crosses a traveler as a thin band). sd: another direction may be asked. */
  inShade(x, y, sd, ht = 0) { return 1 - this.shadow.reach(x, y, ht, null, null, sd); }   // (shadow.js: the one question)
  /* The light that reaches screen point (x, y), ht pixels up, per channel: 1 in the sun; where the sun is kept off, the
   * sky's light alone (LS.shadeQ), as the moving shadows light the ground in (gpass ground). For things drawn live. */
  lightLeft(x, y, ht, LS) {
    const sd = this.shadowDir(LS), Q = LS.shadeQ; if (!sd || !Q) return null;
    const s = this.inShade(x, y, sd, ht); return s > 0.02 ? Q.map((q) => 1 - s * (1 - q)) : null;
  }
  /* The ground darker where it is wet (life.road, life.wetGround): k (0..255) of its colour taken away, on screen box
   * (x, y, w, h) - lit in with the moving shadows (applyShadows) on whatever lies on the ground there. Wet earth is a
   * darker earth: its own colour, not a dark wash over the picture. */
  wetLay(x, y, w, h, k) {
    if (k <= 0) return; const A = this.wetA || (this.wetA = new Uint8Array(W * H)), L = this.wetList || (this.wetList = []);
    for (let yy = Math.max(0, y); yy < Math.min(H, y + h); yy++) for (let xx = Math.max(0, Math.floor(x)); xx < Math.min(W, Math.ceil(x + w)); xx++) { const i = yy * W + xx;
      if (!A[i]) L.push(i); if (k > A[i]) A[i] = k; }
  }
  /* Whether a light at screen (x, y) is near enough that a moth round it is a pixel (small things are sized by their
   * depth - round a far lighthouse a one-pixel moth would be a bird): the G-buffer's depth there, the road's or nearer. */
  nearLight(x, y) { const xi = Math.round(x), yi = Math.round(y), q = this.gbAsk(); if (!q || xi < 0 || yi < 0 || xi >= W || yi >= H) return false; return q.z(yi * W + xi) >= 0.85; }
  /* What of the light is left with share of it (the sun's) kept off: the rest, coloured as the sky overhead is drawn. */
  /* ---- Mountains and the land shading themselves (horizon mapping, Max 1988, in the side view) */
  /* A piece's crest: the highest drawn row of each column (H where none), made once. */
  crestOf(c) {
    if (c.crest) return c.crest;
    const w = c.w || CW, h = c.h || H, a = c.rgba, cr = new Int16Array(w).fill(h);
    if (a) for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (a[(y * w + x) * 4 + 3] > 60) { cr[x] = y; break; }
    return (c.crest = cr);
  }
  /* Its foot: each column's lowest opaque row + 1 (0 where none) - what a card that does not reach the ground (a floating
   * island) leaves open under it. Made once a piece. */
  footOf(c) {
    if (c.foot) return c.foot;
    const w = c.w || CW, h = c.h || H, a = c.rgba, ft = new Int16Array(w);
    if (a) for (let x = 0; x < w; x++) for (let y = h - 1; y >= 0; y--) if (a[(y * w + x) * 4 + 3] > 60) { ft[x] = y + 1; break; }
    return (c.foot = ft);
  }
  /* A layer's crest at screen column x, where it lies this frame (its pieces as last drawn, at this frame's camera - at last frame's the sun past the land
   * behind would be a frame behind the land - null where no piece is built);
   * foot: its foot there instead. */
  crestAt(name, x, foot = false) {
    const v = this.layerView && this.layerView[name]; if (!v || !v.lname) return null;
    const gx = x + (this.world.camX || 0) * PAR[name], k = Math.floor(gx / CW), c = this.chunks.get(this.key(v.scene, v.lname, k)); if (!c || c.empty) return c && c.empty ? (foot ? 0 : H) : null;
    return (foot ? this.footOf(c) : this.crestOf(c))[Math.max(0, Math.min(CW - 1, Math.floor(gx - k * CW)))];
  }
  /* The sun (or moon) past the land behind: how much of its disc a point sees over the crests of the layers farther than
   * it - one rule for a range and for a wood. Each layer is a card at its own distance (the lens: its pace). Across, the
   * ray from a point toward the sun crosses a farther card where, on the screen, the point's place is moved toward the
   * sun's by f = 1 - (the card's pace / the point's) - the share of the way that lies behind the card: from a valley floor
   * a range four kilometres off is crossed at the sun itself for every point (f = 0.99: the valley goes into its shade
   * together), a wood 300 m off a quarter of the way short of it (f = 0.75: its shadow a strip four times its width as
   * drawn there - as wide as the wood, long toward the eye). Up, the sun stands where the sky shows it, and a point sees
   * the crest there as the eye does, raised by what its own place adds - lower than the eye, and nearer the card - worked
   * out by the camera and put in the sky's own rows (a road 4 m under the eye sees a range a degree higher: it goes into
   * the range's shade a few minutes before the eye sees the sun go; measured on the screen's rows, where the sky is drawn
   * three times flatter than the land, it goes in half an hour before). The disc's edge: r 7 rows, soft.
   * A card is solid from its crest down to its foot (a floating island has sky under it). The near layer is not asked:
   * what stands there casts its own shadows on the road and what is on it, in the sun's true direction and through its
   * leaves (shadow.js) - asked again here, its trees would shade twice, and as walls. (Not the crests
   * at the sun's own column only, for every point: then a tree in front of the sun shades every layer nearer than it
   * whole, which a tree cannot do; only a cloud's shadow, kilometres across, can.)
   * Asked of the crests as they lay last frame (crestTab: a crest and a foot a screen column, per land layer; H, 0 where
   * none), by the processor here (sunPast: what stands on the ground, shadow.js) and by the chip for every lit pixel
   * (gpass sunPast: the same arithmetic). */
  crestTable(sx, sy) {
    const T = this.crestTab || (this.crestTab = { L: [], sun: null });
    T.sun = sx == null ? null : { x: sx, y: sy, r: 7 }; T.L.length = 0; if (!T.sun) return T;
    // (a receding land is no row of cards: what stands high on it, its landforms as they lay last frame (landmesh.js stander), taken in three by distance, each at the pace of its nearest, so that none hides the sun from itself)
    if (this.recedes(this.world.scene)) { const M = this.landforms || [], bins = [["skyfar", 0, 0.16], ["far", 0.16, 0.27], ["mid", 0.27, 1]];
      for (const [name, p0, p1] of bins) { if (PX.GB_STAGE_ID[name] == null) continue; const G = M.filter((m) => m[2] >= p0 && m[2] < p1); if (!G.length) continue;
        const R = this.crestRows || (this.crestRows = {}), row = R[name] || (R[name] = new Float32Array(W)), foot = R[name + "|f"] || (R[name + "|f"] = new Float32Array(W)); row.fill(H); foot.fill(H); let par = 0;
        for (const [t, x, p] of G) { par = Math.max(par, p); const cr = this.crestOf(t), a = Math.max(0, Math.ceil(x)), b = Math.min(W, Math.floor(x + t.w) + 1); for (let q = a; q < b; q++) { const h = cr[Math.min(t.w - 1, Math.max(0, Math.floor(q - x)))]; if (h < t.h && t.y + h < row[q]) row[q] = t.y + h; } }
        T.L.push({ name, par, st: PX.GB_STAGE_ID[name], row, foot }); }
      return T; }
    for (const [name, par] of LAYERS) { if (name === "fg" || name === "water" || name === "ground" || name === "near" || PX.GB_STAGE_ID[name] == null) continue;
      const R = this.crestRows || (this.crestRows = {}), row = R[name] || (R[name] = new Float32Array(W)), foot = R[name + "|f"] || (R[name + "|f"] = new Float32Array(W));
      row.fill(H); foot.fill(0);                       // (a piece at a time: its columns on the screen; none built, none there)
      const v = this.layerView && this.layerView[name]; if (v && v.lname) { const cam = (this.world.camX || 0) * PAR[name];
        for (let k = Math.floor(cam / CW), k1 = Math.floor((W - 1 + cam) / CW); k <= k1; k++) { const c = this.chunks.get(this.key(v.scene, v.lname, k)); if (!c || c.empty) continue;
          const cr = this.crestOf(c), ft = this.footOf(c), x1 = Math.min(W, Math.ceil((k + 1) * CW - cam));
          for (let x = Math.max(0, Math.ceil(k * CW - cam)); x < x1; x++) { const i = Math.min(CW - 1, Math.floor(x + cam - k * CW)), h = cr[i]; row[x] = h; foot[x] = h >= H ? 0 : ft[i]; } } }
      T.L.push({ name, par, st: PX.GB_STAGE_ID[name], row, foot }); }
    return T;
  }
  /* What of the sun's disc screen point (x, y) of pace par sees past the farther layers' crests (1 all .. 0 none). */
  sunPast(x, y, par) {
    const T = this.crestTab, sun = T && T.sun; if (!sun) return 1;
    const C = PX.CAM, F = C.F, zp = C.D0 / par, yp = -(y - C.HOR) * zp / F, rows = (PX.HORIZON - H * 0.05) / 55 * 180 / Math.PI;   // (its height against the eye's, m; the sky's rows a radian: sky.js skyXY)
    // a card's row r seen from the point, in the sky's rows: the eye's row, raised by the angle the point's own place adds
    const seen = (r, zl) => { const yc = (C.HOR - r) * zl / F; return r - (Math.atan2(yc - yp, zl - zp) - Math.atan2(yc, zl)) * rows; };
    let acc = 1;
    for (const L of T.L) { if (L.par >= par - 0.005) continue;
      const f = 1 - L.par / par, xf = x + (sun.x - x) * f - 0.5, xi = Math.floor(xf); if (xi < 0 || xi >= W) continue;   // (read between its columns: gpass sunPast)
      let cr = L.row[xi], fo = L.foot[xi]; if (cr >= H) continue;
      if (xi + 1 < W) { const t = xf - xi, c2 = L.row[xi + 1], f2 = L.foot[xi + 1]; if (c2 < H) cr += (c2 - cr) * t; if (fo < H && f2 < H) fo += (f2 - fo) * t; }
      const zl = C.D0 / L.par, r = sun.r, top = seen(cr, zl), ft = fo >= H ? 1e9 : seen(fo, zl);
      acc *= 1 - clamp((sun.y + r - top) / (2 * r), 0, 1) * clamp((ft - sun.y + r) / (2 * r), 0, 1); if (acc <= 0) return 0; }
    return acc;
  }
  /* A land piece's own valleys in the shade of its crests at a low sun: a sweep along the row of columns from the sun keeps
   * the lowest line the crests' shadow reaches (each crest's top, falling by the sun's slope with distance), and whatever
   * lies below that line is out of the sun, its edge fading over a couple of rows. The crests of the pieces either side count. */
  landShade(c, k, scene, lname, prof, sd, key) {
    const w = CW, a = new Uint8Array(w * H), rgba = c.rgba;
    const lacks = prof ? this.horizonShade(c, k, scene, lname, prof, a) : [];   // (the pieces beside it not built yet: worked out again when they are, or their crests' shadow would begin at the seam)
    // what stands in it casts on it (the middle layer's woods, regions.js L.casters: foot and size): its crown's shadow a
    // flattened oval on the grass beside its foot, away from the sun (as the ground's are cast: shadow.js), its edge fading
    if (sd && c.casters) for (const [tx, gy, sz] of c.casters) {
      // (toward the eye or, the sun behind it, away: sd.ay's sign - life.js shadowDir)
      const rx = Math.max(2, sz * 0.42), ry = Math.max(1, Math.min(4, sz * 0.5 * Math.min(1, Math.abs(sd.ay) * 1.2))), cx = tx + sd.ax * sz * 0.55, cy = gy + Math.sign(sd.ay) * ry * 0.6;
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) { if ((sd.ay >= 0 ? y < gy - 1 : y > gy + 1) || y >= H) continue;
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) { if (x < 0 || x >= w) continue; const i = y * w + x; if (rgba[i * 4 + 3] <= 60) continue;
          const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2; if (d > 1) continue; const v = Math.round(255 * Math.min(1, (1 - d) / 0.4)); if (v > a[i]) a[i] = v; } } }
    if (c.shade) for (let i = 0; i < a.length; i++) if (c.shade[i] > a[i]) a[i] = c.shade[i];
    c.lShade = { key, a, lacks, v: (c.lShade ? c.lShade.v : 0) + 1 };
  }
  horizonShade(c, k, scene, lname, prof, a) {
    const w = CW, ext = 3 * w, cr = new Float32Array(ext).fill(H), lacks = [];
    for (let d = -1; d <= 1; d++) { const n = d ? this.chunks.get(this.key(scene, lname, k + d)) : c; if (!n || !n.rgba) { if (!n || !n.empty) lacks.push(this.key(scene, lname, k + d)); continue; } const q = this.crestOf(n); for (let x = 0; x < w; x++) cr[(d + 1) * w + x] = q[x]; }
    // (a crest shades only from some way off - PROF_D columns: in the side view what lies under a crest is its face, turned to
    // us, not the ground behind it, and a flat top shaded its own second row)
    const b = new Float32Array(ext), dir = prof.side, Dm = 8;   // dir -1: the sun on the left (east) - the sweep runs left to right
    let line = 1e9; const xs = []; for (let i = 0; i < ext; i++) xs.push(dir < 0 ? i : ext - 1 - i);
    for (let i = 0; i < ext; i++) { const x = xs[i]; if (i >= Dm) line = Math.min(line, cr[xs[i - Dm]] + Dm * prof.slope); b[x] = line; line += prof.slope; }
    const rgba = c.rgba;
    for (let x = 0; x < w; x++) { const bl = b[w + x]; if (bl >= H) continue;
      for (let y = Math.max(0, Math.ceil(bl)); y < H; y++) { const i = y * w + x; if (rgba[i * 4 + 3] <= 60) continue; a[i] = Math.round(255 * Math.min(1, (y - bl + 0.5) / 2.5)); } }
    return lacks;
  }
  /* The frame's moving shadows (shadow.js: the moving things', the clouds') and the wet ground, for the chip's pass
   * (gpass.ground: each cell the G-buffer says lies on the ground there lit again from its own colour with that much more
   * of the sun kept off - the sky's light alone in full shadow, LS.shadeQ, as the baked shadows are lit in), and the light
   * they are lit with; or null when there are none. The wet ground's list is let go as it is taken. */
  shadowLays(LS) {
    const px = this.shadow.pending, up = this.shadow.pendingUp, wl = this.wetList || [], wa = this.wetA, clouds = this.cdFrame;   // (always: the ground pass finds the sky shut out from the depth every frame)
    const Pg = PX.lightParams(LS, PX.CAM.lens.hazeOf(LS, PAR.ground), false), Pn = PX.lightParams(LS, PX.CAM.lens.hazeOf(LS, PAR.near), false);
    // (the air's own light by stage: the ground's, and each land layer's at its own distance - what a shadow leaves)
    const zs = new Float32Array(24); for (const n of PX.GB_STAGES) { const i = PX.GB_STAGE_ID[n], z = n === "ground" ? Pg.zl : n === "near" ? Pn.zl : PAR[n] != null ? PX.lightParams(LS, PX.CAM.lens.hazeOf(LS, PAR[n]), false).zl : Pg.zl; zs.set(z.slice(0, 3), i * 3); }
    const out = { px, up, clouds, wl: wl.slice(), wv: wl.map((i) => wa[i]), q: LS.shadeQlin || [1, 1, 1], qg: LS.shadeQlinGround || LS.shadeQlin || [1, 1, 1], qs: LS.skyQlin || [1, 1, 1], z: Pg.zl, zN: Pn.zl, zs, k: Pg.k, add: Pg.add.map((v) => v / 255) };
    if (wa) { for (const i of wl) wa[i] = 0; wl.length = 0; }
    return out;
  }
  /* The same for anything standing on the ground that is not a walker (a stop's signpost or inn, a stall: props.js
   * blitProp): the shade of the trees and clouds falls on it as on the travelers. */
  shadeStanding(key, img, h, flip, s, sx0, sy0, feet, LS) {
    const sd = this.shadowDir(LS); if (!sd) return;
    this.shadeSprite(key, img, h, flip, s, sx0, sy0, feet, sd, LS);
  }
  /* A sprite's pixels in shadow, each by the ray from it toward the sun (inShade at its height; a cloud's shadow, far
   * above, covers the body whole): the shaded versions laid over just those pixels, through a mask. */
  shadeSprite(key, img, h, flip, s, sx0, sy0, feet, sd, LS) {
    if (!LS.shadeQ) return;                              // (no sun to keep off)
    const sw = s.width, sh = s.height, sh0 = this.shadow.bodyShade(sx0, sw, sy0, feet, key);   // (shadow.js: the one question, for the whole body)
    // how much of the sun is kept off each pixel, in the one measure (PX.shadeLevel), and the sprite lit again on the chip with it -
    // the shade inside the light, as the ground's baked shadows are (lighting.js lightBase's shade), laid over the sprite
    // already drawn; lit again only when its shade or light has changed
    const C = this.shPics || (this.shPics = new Map()), ck = key + (flip ? "|f" : ""), e = C.get(ck) || { pic: null, shade: null, hash: -1, lk: null };
    if (!e.shade || e.shade.length !== sw * sh) e.shade = new Uint8Array(sw * sh);
    const shade = e.shade; let any = 0, hash = 0;
    for (let k = 0; k < sw * sh; k++) { const l = Math.round(PX.shadeLevel(sh0[k] || 0) * 255); shade[k] = l; any |= l; hash = (Math.imul(hash, 31) + l + k * (l ? 7 : 0)) | 0; }   // (the one measure: shadow.js)
    if (!any) return;
    const sl = PX.off && PX.off.has("normals") ? null : LS.sunL, lk = lightKey(LS, h);
    if (!e.pic || !e.pic.chip.t || e.hash !== hash || e.lk !== lk || e.src !== img) {
      const P = PX.lightParams(sl ? LS : Object.assign({}, LS, { sunL: null }), h, !!sl, false);
      e.pic = this.chip.light(img, P, { flip, shade, sv: hash, base: this.baseOf(img, P), into: e.pic, own: true }); e.hash = hash; e.lk = lk; e.src = img;
      if (C.size > 400) { for (const v of C.values()) this.chip.drop(v.pic); C.clear(); }
      C.set(ck, e);
    }
    const g = this.g, r = this.reveal ?? 1, vis = r >= 1 ? sh : Math.max(1, Math.round(sh * r)); if (r <= 0) return;
    e.pic.gnote = 1; this.low(); g.drawImage(e.pic, 0, sh - vis, sw, vis, this.snap(sx0), this.snap(sy0) + sh - vis, sw, vis);   // (as blit; the same sprite: already in the G-buffer)
  }
  /* Smoke rising from distant chimneys: a thread of puffs going up and leaning downwind with the one air
   * (life.airAt), thinning as it rises; paler by day, faint at night, none in rain. */
  /* The parts of a picture that move (gen.js Layer.live), listed by the land builders and props and drawn live
   * over it in its own light: windmill sails turning with the wind, banners rippling, flags streaming downwind
   * and hanging limp in a calm. (x, y0): the picture's top left; w its width, to mirror a flipped prop. */
  /* The bending things of one picture (gen.js Layer.bend) lit into one small canvas, laid side by side with their
   * roots on one row (base); rebuilt only when the light has changed. */
  bendAtlas(list, P, LS) {
    const sl = LS.sunL, lh = sl ? Math.hypot(sl.x, sl.y) : 0, rlx = lh > 0.05 ? sl.x / lh : 0;   // the light's side, for facets
    const key = P.m.map((v) => v.toFixed(3)).join() + P.z.map((v) => v.toFixed(1)).join() + P.k.toFixed(3) + "|" + (sl?[sl.x,sl.y,sl.z,sl.k].map(v=>Math.round(v*64)).join():"-") + "|" + (P.lampOn || 0).toFixed(1);
    if (list._atlas && list._atlas.key === key) return list._atlas;
    let wTot = 0, up = 0, dn = 0; const boxes = [];
    for (const a of list) {
      if (a[0] !== "bend" && a[0] !== "hang") continue;
      let x0 = 99, x1 = -99, top = 0, bot = 0;
      for (const p of a[3]) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); top = Math.min(top, p[1]); bot = Math.max(bot, p[1]); }
      boxes.push([a, wTot, x0, x1 - x0 + 1, top, bot]); wTot += x1 - x0 + 2; up = Math.max(up, -top); dn = Math.max(dn, bot);
    }
    const base = up, cv = (list._atlas && list._atlas.cv) || document.createElement("canvas");
    cv.width = Math.max(1, wTot); cv.height = up + dn + 1;
    const cg = cv.getContext("2d"), img = cg.createImageData(cv.width, cv.height), d = img.data, box = new Map();
    const mid=new Uint8Array(cv.width*cv.height);
    let raw,rule;
    for (const [a, ax, x0, bw, top, bot] of boxes) {
      box.set(a, [ax, x0, bw, top, bot]);
      for (const p of a[3]) {
        const y = base + p[1]; if (y < 0 || y >= cv.height) continue;
        const o = (y * cv.width + ax + p[0] - x0) * 4;
        if(p[10]!=null){
          raw ||= new Uint8ClampedArray(d.length);
          rule ||= new Uint8Array(mid.length);
          raw.set([p[2],p[3],p[4],255],o);
          rule[o/4]=8;
          continue;
        }
        let bc = [p[2], p[3], p[4]];
        if (p[7]) { const t = PX.facetTone(p[6], p[7], p[8], rlx); if (t !== 1) bc = PX.ramp(bc, t); }   // a facet: its tone by the light
        const lamp = p[5] === 254, gl = lamp ? P.lampOn || 0 : p[5] / 255, unlit = lamp ? [58, 68, 86] : bc;   // its own light, as a level (a lamp by the hour): that much self-lit, the rest lit by the scene
        for (let i = 0; i < 3; i++) d[o + i] = (p[2 + i] * P.k + P.add[i]) * gl + (unlit[i] * P.m[i] + P.z[i]) * (1 - gl);
        d[o + 3] = 255;
      }
    }
    const nr = new Uint8Array(cv.width * cv.height * 4), em = new Uint8Array(cv.width * cv.height);   // into the G-buffer: facing out, its glowing pixels their own light (and what they give off: emit.js)
    for (const [a, ax, x0] of boxes) for (const p of a[3]) { const y = base + p[1]; if (y < 0 || y >= cv.height) continue; const o = (y * cv.width + ax + p[0] - x0) * 4;
      mid[o/4]=p[11] || 0;
      nr[o]=Math.round(127.5*(1+(p[9]?.[0] ?? p[6] ?? 0)));
      nr[o+1]=Math.round(127.5*(1+(p[9]?.[1] ?? 0)));
      nr[o+2]=Math.max(1,Math.min(255,Math.round(128+2*(p[10]||0))));
      nr[o + 3] = p[5] >= 254 ? p[5] : p[5] > 0 ? PX.packGlow(p[5]) : 0; em[o / 4] = p[5] || 0; }
    if(raw){
      const lit=PX.lightBase(cv.width,cv.height,raw,nr,PX.lightParams(LS,P.h,true,true),false,rule,null,0,null,mid);
      for(let i=0;i<rule.length;i++) if(rule[i]) d.set(lit.subarray(i*4,i*4+4),i*4);
    }
    cg.putImageData(img,0,0);
    cv.gsrc = { w: cv.width, h: cv.height, rgba: d, mid, emit: em, nrmPacked: nr, atlas: true }; cv.gflip = false;   // (atlas: many things' moving parts, their feet the pieces' they belong to - tools/artifacts.js)
    return (list._atlas = { key, cv, base, box });
  }

  chunkAnims(list, x, y0, LS, h, alpha, flip = false, w = 0, gnd = false) {
    const g = this.g, P = PX.lightParams(LS, h, false);
    const lit = (c) => `rgb(${c.map((v, i) => Math.round(Math.min(255, Math.max(0, v * P.m[i] + P.z[i]))))})`;
    let atlas = null;
    const gb = new Map(), gustB = (sx, z, h) => { const x6 = Math.round(Math.max(0, Math.min(W, sx)) / 6) * 6, h2 = Math.round(h * 2) / 2, k = x6 + "/" + z + "/" + h2; let v = gb.get(k);
      if (v === undefined) gb.set(k, (v = this.env.gustAt(x6, z, h2))); return v; };   // the gust, looked up once per 6 px
    g.globalAlpha = alpha;
    for (const a of list) {
      let px = x + (flip ? w - 1 - a[1] : a[1]); const sy = y0 + a[2];
      if (gnd) px = this.groundX(px, sy);                // on the receding ground, with the row its root is on
      if (px < -30 || px > W + 30) continue;
      const pace=this.gbPar || PAR[this.curLayer] || 1;
      const hw=a[0]==="mill"?12:a[0]==="bend"?Math.max(.6,a[4]/PX.CAM.pxPerM(pace)):3, airR=this.env?.velocityAt?.(px,pace,hw) ?? -(this.env?.airAt(px)||0);
      const air=Math.abs(airR);
      if (a[0] === "bend" || a[0] === "hang") {        // [, root/pivot x, y, pixels [dx, dy, r, g, b, glow], height]
        // still in a calm. A reed leans downwind from its root as a gust passes over, the tip a pixel or two at most,
        // so reeds move in slow waves as the gust travels, never all at once; a hung thing sways a little from where
        // it hangs, at a pendulum's slow pace (peaceful, not busy). Drawn from a lit atlas of the picture's
        // moving things (bendAtlas), in slices of rows that share one shift.
        const at = atlas || (atlas = this.bendAtlas(list, P, LS)), b = at.box.get(a); if (!b) continue;
        const lf = this.env, s = air*air/(25+air*air), gl = lf ? gustB(px, pace, hw) : 0, ht = a[4], dir = Math.sign(airR), hang = a[0] === "hang";
        const wk = a.wk || (a.wk = windOf(a[5], hang, ht));   // (what it is made of: how far it leans and whether it flaps, against the reed and the lantern the motion was made for)
        // what it is made of (the material of its pixels, gen.js Layer.bend's mat) and its length in metres at its depth
        const mat = a.mat ?? (a.mat = (a[3].find((p) => p[11]) || [])[11] ?? (hang ? "lamp glass" : "reed")), lenM = Math.max(0.05, ht / PX.CAM.pxPerM(pace));
        let push;
        if (hang) {                                      // hung from its pivot: the one law for what hangs in the wind (reactions.js windOn) -
          const sw = a.sw || (a.sw = { t: this.t }), dt = Math.min(0.1, this.t - sw.t); sw.t = this.t;   // its pendulum's period by its length, pushed by the air at its
          PX.windOn(sw, mat, lenM, airR, dt);           // pivot (the gust passing, so a row of lanterns swings in turn), damped by the air
          push = (sw.lean || 0) * ht * 0.9;
        } else push = s * (0.25 + 0.75 * gl * gl) * ht / 7 * dir * wk.k;   // (the gust is the solved air's own, passing: no clock of its own)
        if (lf?.shakeAt) push += lf.shakeAt(px) * Math.sin(20*this.t) * ht * .08;
        const [ax, bx0, bw, top, bot] = b, up = hang ? bot : -top, down = hang ? -top : bot, sg = hang ? 1 : -1;
        // (what cannot hold its own shape flaps: a ripple running along it, a pixel at most - a fast change kept small)
        const fs = a.fs || (a.fs = { t: this.t }), fdt = Math.min(0.1, this.t - fs.t); fs.t = this.t; if (wk.fl > 0.05) PX.windOn(fs, mat, lenM, airR, fdt);   // (its flap's rate: the wind's, St ~ 0.2)
        const flap = wk.fl > 0.05 ? wk.fl * Math.min(1, s * (0.4 + gl)) : 0, ph = (fs.ph || 0) + a[1] * 0.37;
        const offAt = (r) => { const f = flap ? flap * Math.sin(ph - r * 0.8) * (r / ht) : 0; return hang ? Math.round(push * r / ht + f) : Math.round(push * (r / ht) * (r / ht) + f); };
        const bx = flip ? -(bx0 + bw - 1) : bx0;
        let r0 = 0;                                      // rows away from the fixed point, grouped by shift
        while (r0 <= up) {
          const o = offAt(r0); let r1 = r0; while (r1 + 1 <= up && offAt(r1 + 1) === o) r1++;
          const n = r1 - r0 + 1, y = sg > 0 ? r0 : -r1;
          g.drawImage(at.cv, ax, at.base + y, bw, n, this.snap(px + bx + o), sy + y, bw, n);
          r0 = r1 + 1;
        }
        if (down > 0) g.drawImage(at.cv, ax, at.base + (sg > 0 ? -down : 1), bw, down, this.snap(px + bx), sy + (sg > 0 ? -down : 1), bw, down);   // the fixed side
      } else if (a[0] === "mill") {
        // sails turn slowly and steadily: speed from a smoothed wind, eased toward over many seconds, never jumping
        // with each gust (never fast or erratic)
        const rotor = a.rotor || (a.rotor = { angle: 0, rate: 0 });
        if (rotor.frame !== this.profN) {
          const dt = this.dtLast ?? 0, target = 0.32 * Math.min(1, (air / 20) ** 2);
          rotor.rate += (target - rotor.rate) * -Math.expm1(-dt / 8);
          rotor.angle += rotor.rate * dt;
          rotor.frame = this.profN;
        }
        this.sails(px, sy, a[4], a[3] + rotor.angle, a[5] ? (c) => lit(c.map((v, i) => v * (1 - a[6]) + a[5][i] * a[6])) : lit);   // (a[5], a[6]: the colour of the air it stands behind, and how much of it)
      }
    }
    g.globalAlpha = 1;
  }

  /* A mill's four sails about (x, y), r long, turned by t: each its stock and, on its trailing side from a sixth of the way out, a lattice of bars with cloth between
   * (near, the bars stand apart and the hem shows; a few px long, a stock and a scrap of cloth). lit(colour) -> what it is in this light. */
  sails(x, y, r, t, lit) { const g = this.g, wide = Math.max(1, Math.round(r * 0.19)), cloth = lit([236, 228, 206]), shade = lit([206, 192, 168]), wood = lit([128, 98, 78]);
    for (let k = 0; k < 4; k++) { const an = t + k * Math.PI / 2, c = Math.cos(an), s = Math.sin(an), dot = (j, q) => g.fillRect(this.snap(x + c * j - s * q), Math.round(y + s * j + c * q), 1, 1);
      if (r >= 6) for (let j = Math.round(r * 0.17) * 2; j <= r * 2; j++) for (let q = 1; q <= wide * 2; q++) { const J = j >> 1, bar = r >= 16 && (J % 4 === 0 || q >= wide * 2 - 1); g.fillStyle = bar ? wood : r < 16 ? cloth : q < wide ? cloth : shade; dot(j / 2, q / 2 + 0.5); }
      g.fillStyle = r >= 6 ? wood : lit([210, 200, 180]); for (let j = 2; j <= r * 2; j++) { dot(j / 2, 0); if (r >= 24) dot(j / 2, -0.6); } }
    g.fillStyle = lit([112, 92, 78]); const hub = r >= 24 ? 3 : 1; g.fillRect(this.snap(x) - (hub >> 1), Math.round(y) - (hub >> 1), hub, hub); }
  /* Smoke from a standing thing's chimneys, into the one air over the road: list [x, y, size] in its picture, which lies at (x0, y0). */
  hearthSmoke(list, x0, y0) {
    if (!this.env || !this.env.air || (PX.off && PX.off.has("smoke")) || ["rain", "storm"].includes(this.world.weather)) return;
    for (const [sx, sy, sz] of list) { const x = x0 + sx; if (x > -20 && x < W + 20) this.env.air.add("smoke", x + Math.random() - 0.5, y0 + sy - 1, 4 * (sz || 1) * (this.dtLast ?? 1 / 30)); }
  }
  chimneySmoke(list, x, LS, alpha, kind = "smoke") {   // (kind: "steam" off a hot spring or a kettle)
    // size 1: a chimney's thread; 3: a vent's column; 6: a volcano's column of ash. Each puff rises, swells, leans with the
    // one air (life.airAt) and thins as it goes, drawn in the air field's own three steps (air.js shades), so the
    // smoke has no hard top and is never opaque, and reads as the same smoke as the road's.
    // (a volcano's column, size 6: ash, dark and dense - Church's Cotopaxi, Wright's Vesuvius - rising, then bent downwind
    // and spreading into a canopy, the whole of it in view; by night lit from below by its vent, orange near it and fading
    // with height, as in every painting and photograph of one (the vent's light falling off as 1 / (1 + (up / 22)^2)), its
    // steps the air's three)
    const w = this.world; if (["rain", "storm"].includes(w.weather)) return;
    // the cold: the water in a plume (a spring's steam, a fire's breath) condenses sooner and lasts longer in cold air - in a
    // warm land's winter its vents and springs stand in tall white plumes (Iceland's in January), on a summer noon a wisp
    // (one plume all year, Cinderveil's winter showed no winter at all)
    const cold = Math.max(0.4, Math.min(1.5, (24 - (w.temp ?? 12)) / 16));
    const g = this.g, base = PX.airShades(kind, LS), rects = [[], [], []], ashRects = [0, 1, 2].map(() => [[], [], []]);
    // (ash is near opaque by night as by day - it blots out the stars behind it; its colour the scene's light on dark ash, or
    // toward the vent's own colour where its glow reaches)
    const ashCol = (lit) => { const c = [96, 86, 84].map((v, i) => Math.round(Math.min(255, v * LS.mult[i] + LS.haze[i] * 30) * (1 - lit) + [255, 118, 50][i] * lit * Math.max(LS.night, 0.3)));
      return [0.4, 0.62, 0.84].map((al) => `rgba(${c},${al})`); };
    for (const [sx, sy, size = 1, ph = sx] of list) {
      const px = x + sx; if (px < -60 || px > W + 60) continue;
      const air = this.env ? this.env.airAt(Math.max(0, Math.min(W, px))) : 4;   // the air at this chimney: a gust passing leans each thread in turn
      const ash = size >= 6, n = 9 * size, rise = ash ? Math.max(24, Math.min(120, sy - 8)) : 22 * size * (size > 1 ? 1.6 : 1) * cold;   // (a column's height the sky above its crater: its canopy in view)
      for (let k = 0; k < n; k++) {
        const t = ((this.t * (0.18 / Math.sqrt(size)) + k / n + (ph * 0.013) % 1) % 1), up = rise * (ash ? 1 - (1 - t) * (1 - t) : t);   // (a column slows as it rises: it spreads at its top)
        const drift = ash ? Math.pow(Math.max(0, t - 0.3), 1.3) * (air + Math.sign(air || 1) * 3) * 18 : t * t * air * 1.6 * size;   // (bent over by the wind above, into a canopy)
        const l = PX.airStep(alpha * (1 - t) * (1 - t) * (size > 1 ? 0.75 : 1) * (ash ? 1 : Math.min(1.25, cold)) + (ash ? 0.35 * (1 - t) : 0)); if (l < 0) continue;
        const r = Math.max(1, Math.round((1 + t * (size > 2 ? 5 : 2)) * Math.sqrt(size) * (ash ? (1 + t * 0.8) * (0.6 + 0.8 * PX.hash01(k, 1627)) : 1)));   // big plumes billow out as they rise (a column's puffs each their own size: alike, they made a tube)
        // (a bent column thickens and breaks up downwind: each puff its own place across it and along it, growing as it goes -
        // all at one height they join into an even tube; each puff's own, so it moves smoothly)
        const sp = ash ? t * t : 0, X = this.snap(px + drift * (1 + (PX.hash01(k, 1629) - 0.5) * 0.5 * sp) + Math.sin(t * 7 + ph + k) * 0.8 * size - r / 2), Y = Math.round(sy - up - r / 2 + (PX.hash01(k, 1628) - 0.5) * r * 1.6 * sp);
        if (ash) {   // a round puff (stamped circles, as the clouds are), its underside lit by the vent below it, its top in the dark
          const lit = Math.max(0.15, LS.night) / (1 + (up / 26) ** 2), cx = X + r / 2, cy = Y + r / 2, R2 = r / 2 + 1;
          for (let dy = -Math.floor(R2); dy <= Math.floor(R2); dy++) { const hw = Math.round(Math.sqrt(Math.max(0, R2 * R2 - dy * dy))); if (!hw) continue;
            const lk = dy > 0 ? lit : lit * 0.25, q = lk > 0.55 ? 2 : lk > 0.18 ? 1 : 0; ashRects[q][l].push(Math.round(cx - hw), Math.round(cy + dy), hw * 2, 1); } }
        else rects[l].push(X, Y, r, k * 131 + Math.round(ph * 7));
      }
    }
    // (a puff is single pixels, never a square grown big: as it swells its pixels spread apart and more of them join it -
    // about two in three of its disc's cells - each pixel's place in the puff its own, so it moves with the puff unshimmering)
    for (let l = 0; l < 3; l++) { if (!rects[l].length) continue; g.fillStyle = base[l]; const R = rects[l];
      for (let i = 0; i < R.length; i += 4) { const r = R[i + 2], c = R[i] + r / 2, m = R[i + 1] + r / 2, sd = R[i + 3];
        if (r <= 1) { g.fillRect(R[i], R[i + 1], 1, 1); continue; }
        for (let j = 0, n = Math.round(r * r * 0.55); j < n; j++) { const a = PX.hash01(sd, j * 2 + 1) * 6.2832, d = Math.sqrt(PX.hash01(sd, j * 2 + 2)) * r * 0.6;
          g.fillRect(Math.floor(c + Math.cos(a) * d), Math.floor(m + Math.sin(a) * d), 1, 1); } } }
    for (let q = 0; q < 3; q++) { if (!ashRects[q].some((R) => R.length)) continue; const st = ashCol([0, 0.35, 0.7][q]);
      for (let l = 0; l < 3; l++) { const R = ashRects[q][l]; if (!R.length) continue; g.fillStyle = st[l]; for (let i = 0; i < R.length; i += 4) g.fillRect(R[i], R[i + 1], R[i + 2], R[i + 3]); } }
  }

  /* The light a facet can flash with now: the sun, else the brightest moon up - its direction (across, up, away) as the
   * sky is painted (sky.js skyXY: a flash comes from the sun the sky shows, as the water's glitter does: reflect.js) and
   * its colour; null in the dark or under cloud. Once a frame. */
  facetLight(LS) {
    if (this.flT === this.t) return this.fl; this.flT = this.t;
    const src = PX.discLights(LS, this.world.sun())[0];
    return (this.fl = src ? { L: src.v, c: src.c } : null);
  }
  /* How brightly a small facet at screen (px, py) flashes now, 0..1: it sends the light into the eye when its facing
   * bisects the way to the light and the way to the eye (the half-vector). Each facet faces its own way (seed: the same
   * facet every frame); walking past swings the way to the eye, so the flashes come and go as the view changes and stand
   * still when it does - geometry, not a clock. sharp: how tight (a hard crystal face flashes briefly, a rime of ice
   * needles more often). Only where the light reaches (shade: the shadows' one question). */
  facet(px, py, seed, LS, sharp = 300) {
    const fl = this.facetLight(LS); if (!fl) return 0;
    const F = PX.CAM.F, d = [(px - W / 2) / F, (HORIZON - py) / F, 1], dn = Math.hypot(...d), V = d.map((v) => -v / dn);
    const H = [fl.L[0] + V[0], fl.L[1] + V[1], fl.L[2] + V[2]], hn = Math.hypot(...H) || 1;
    // the facet: any way out of the surface toward the open air (up, or toward the eye) - uniform over that half
    const u = PX.hash2(seed, 1, 9312) * 2 - 1, ph = PX.hash2(seed, 2, 9313) * 6.2832, r = Math.sqrt(1 - u * u);
    const n = [r * Math.cos(ph), Math.abs(u), r * Math.sin(ph)];
    // A fixed face can turn out of view, never flip to follow the eye.
    if (n[0] * V[0] + n[1] * V[1] + n[2] * V[2] <= 0 ||
        n[0] * fl.L[0] + n[1] * fl.L[1] + n[2] * fl.L[2] <= 0) return 0;
    const c = (n[0] * H[0] + n[1] * H[1] + n[2] * H[2]) / hn; if (c <= 0.97) return 0;
    const a = Math.pow(c, sharp); if (a < 0.05) return 0;
    const sd = this.shadowDir ? this.shadowDir(LS) : null;
    return sd && this.inShade(px, py, sd) > 0.5 ? 0 : a;
  }
  /* Glints (sparkling; speed <-> degree: small and brief): each point a piece of land listed (Layer.glint:
   * a crystal's tip, a geode's teeth) flashes when its facet sends the light to the eye (facet): as you walk past, in the
   * light's colour, never in shadow and never in the dark - one pixel, a tiny cross at its brightest. */
  glints(list, x, wx0, LS, alpha, y0 = 0) {
    if (PX.off && PX.off.has("glints")) return;
    const g = this.g, fl = this.facetLight(LS); if (!fl) return;
    const lit = alpha * Math.min(1, Math.max(...fl.c) * 1.5);
    for (const [gx, gy, col] of list) {
      const px = this.snap(x + gx); if (px < 1 || px >= W - 1) continue;   // (on the screen's grid, with the thing it sparkles on)
      const a = this.facet(px, y0 + gy, PX.hash2(wx0 + gx, gy, 9311) * 1e6 | 0, LS, 400) * lit;
      if (a < 0.06) continue;
      const c = col.map((v) => Math.round(v + (255 - v) * 0.6));
      g.fillStyle = `rgba(${c},${a.toFixed(2)})`; g.fillRect(px, y0 + gy, 1, 1);
      if (a > 0.5) { g.fillStyle = `rgba(${c},${(a * 0.35).toFixed(2)})`; g.fillRect(px - 1, y0 + gy, 3, 1); g.fillRect(px, y0 + gy - 1, 1, 3); }
    }
  }

  /* ---------------------------------------------------------------- sprites */
  sprite(key, src, LS, h, flip = false, land = false) {   // land: painted land with its recorded facings (a vista's hills), lit as the layers are
    const sl = PX.off && PX.off.has("normals") ? null : LS.sunL;
    const ck = key + "|" + lightKey(LS, h) + (flip ? "|f" : "");
    let s = this.spriteCache.get(ck);
    if (!s || (s.isLit && !s.chip.t)) {                 // (on the chip, a picture let go is lit again)
      s = this.lit(src, sl ? LS : Object.assign({}, LS, { sunL: null }), h, flip, !!sl, land && !!sl);
      this.spriteCache.set(ck, s);
      // (each is of one light: once that has passed it is not asked for again. What none has asked for in ninety frames goes)
      const f = this.g.frameNo; if (this.spriteCache.size > 200 && !(f - this.spriteSwept < 60)) { this.spriteSwept = f; for (const [k, v] of this.spriteCache) if (!(v.asked >= f - 90) && v !== s) { if (this.chip) this.chip.drop(v); this.spriteCache.delete(k); } }
    }
    s.asked = this.g.frameNo; return s;
  }
  /* An image lit by the scene (lighting.js: light, haze, grade, split tone, the sun on its facings, gloss), on the chip
   * (chiplight.js), from its base for the light's direction, into its own picture there (into: the picture it had, lit
   * again in place). */
  lit(src, LS, h, flip = false, lit = false, relight = false, shade = null, ax = 0, into = null, lie = null) {   // lie: what lies on it (LS.standLie)
    const P = PX.lightParams(LS, h, lit, relight); if (lie && lie.snow > 0) Object.assign(P, lie, { snowRow: null });
    if (src.sleeps) { P.asleep = (LS.asleep || 0) * src.sleeps; P.pane = src.pane || 4; }   // (who lives in it goes to bed)
    if (src.lampS != null) P.lampOn = PX.lampAt(P.lampOn, src.lampS);   // (a house's windows, a street lamp: lit at its own moment)
    return this.chip.light(src, P, { flip, shade, ax, base: this.baseOf(src, P), into: into && into.isLit ? into : null });
  }
  baseOf(src, P) {   // made here, on the spot: small things (the land's pieces have theirs from a builder: chipPiece)
    if (!src.rule) return src.rgba;
    const dk = dirKey(P), b = src.rbs || (src.rbs = {});
    if (b.k !== dk) { b.k = dk; b.b = PX.ruleBase(src.w, src.h, src.rgba, src.nrmPacked || PX.normalsPacked(src), P, src.rule, null, src.rform || src.nrec || null, src.rq || null, src.rq2 || null); }
    return b.b;
  }
  /* A piece of a layer lit on the chip, whenever its light (or its shadow) has changed, at once - every piece in view
   * changes over in the same frame. Its base comes from a builder (its rules and the layer's passes for the light's
   * direction: lighting.js ruleBase); at first sight, before that, the rules alone made here. When the direction moves,
   * the layer's pieces in view change to their new bases together (D: the layer's). */
  chipPiece(c, P, key, shade, sv, ax, D, show = true) {
    const dk = D.dk, want = () => { if (!c.rule || c.rbWant === dk) return; c.rbWant = dk;
      this.pool.run("base", [c.w, c.h, c.rgba, c.nrmPacked, P, c.rule, c.post || null, c.rform || null, c.rq || null, c.rq2 || null], (b) => { if (b && c.rbWant === dk) c.rbNext = { k: dk, b }; }); };
    if (!c.rule) { if (!c.rb || c.rb.k !== dk) c.rb = { k: dk, b: c.rgba }; }
    else if (!c.rb && c.rbNext && c.rbNext.k === dk) { c.rb = c.rbNext; c.rbNext = null; }   // (made ahead, before it came into view)
    else if (!c.rb) { if (!show) { want();
        return; } if (c.post) this.quickShown = (this.quickShown || 0) + 1; c.rb = { k: c.post ? dk + "|quick" : dk, b: PX.ruleBase(c.w, c.h, c.rgba, c.nrmPacked, P, c.rule, null, c.rform || null, c.rq || null, c.rq2 || null) }; }
    if (c.rb.k !== dk) want();
    if (c.rbNext && c.rbNext.k === dk && (D.done || c.rb.k === dk + "|quick")) { c.rb = c.rbNext; c.rbNext = null; }   // (a quick base's own full one: on its own)
    if (!show) return;
    const pic = c.tinted;
    if (!pic || !pic.isLit || !pic.chip.t || c.tk !== key || c.lb !== c.rb.b || c.lsv !== sv || c.lao !== c.aoSky) {
      c.lao = c.aoSky;
      c.tinted = this.chip.light(c, P, { shade, sv, ax, base: c.rb.b, into: pic, ao: c.aoSky ? c.aoSky.a : null });
      c.tk = key; c.lb = c.rb.b; c.lsv = sv; c.trawShade = shade;
    }
  }
  /* A piece forgotten (the cache of pieces is full): what it holds on the chip let go. */
  forget(c) {
    if (!c) return;
    if (this.landMesh) this.landMesh.forget(c);
    this.chip.drop(c.tinted); this.chip.dropSrc(c); if (c.big && c.big.cv && c.big.cv.fbo) this.g.dropTarget(c.big.cv);
    if (c.flk) for (const f of c.flk.sets) if (f && f.isLit) this.chip.drop(f);
    if (c.standers) for (const st of c.standers) { this.chip.drop(st.tinted); this.chip.dropSrc(st); }
  }
  /* this.reveal < 1: only the lower part, as a thing being put up rises from the ground (revealOf) */
  blit(img, x, y) {
    const r = this.reveal ?? 1;
    if (r >= 1) { this.g.drawImage(img, this.snap(x), this.snap(y)); return; }
    if (r <= 0) return;
    const h = img.height, vis = Math.max(1, Math.round(h * r));
    this.g.drawImage(img, 0, h - vis, img.width, vis, this.snap(x), this.snap(y) + h - vis, img.width, vis);
  }
  drawClouds(LS, dt) {
    const w = this.world, g = this.g;
    const ln = this.skyLean ? this.skyLean() : null, ck = w.weather + (ln ? "|" + ln.key : "");   // (the project's lean on the sky: a sunrise's high cloud)
    if (this.cloudWeather !== ck) {
      const d = w.date();
      this.clouds.setWeather(w.weather, PX.strHash(`${d.toDateString()}${d.getHours()}${w.seed}`), ln);
      this.clouds.summer = w.temp >= 18;   // (fair-weather towers: warm air rising)
      this.cloudWeather = ck;
    }
    const CF = this.clouds; CF.high = this.skylineAt ? (x) => this.skylineAt(x) : null; CF.update(dt, this.env.U, w.camXf, w.hour(), this.env);   // the air aloft (life.js), seen from far off
    for (const S of CF.dropped) if (S.T) g.dropTarget(S.T);
    const night = LS.night;
    // each cloud in the light that reaches it, where it is (sky.js cloudsBy): toSun, a metre right and a metre away as metres toward the sun
    const [, saz] = this.world.sun(), toSun = [-Math.sin(saz * Math.PI / 180), -Math.cos(saz * Math.PI / 180)], lightOf = (A, off) => { const c = LS.cloudLight(Math.round(A / 500) / 2, off); return [grade(LS, c.lit), grade(LS, c.shade)]; };
    let { lit, shade } = LS.cloudLight(1.5, 0);
    lit = grade(LS, lit); shade = grade(LS, shade);
    // the clouds' shading blended between lit-from-the-right and lit-from-the-left by where the sun (or moon) is
    const sl = LS.sunL, side = sl ? Math.round(Math.max(-1, Math.min(1, sl.x / 0.6)) * 20) / 20 : 0, cu = Math.round((1 - side) / 2 * 10) / 10,
      front = Math.round(-toSun[1] * Math.cos(this.world.sun()[0] * Math.PI / 180) * 5) / 5 * (1 - night);   // (the sun behind us, or behind the cloud)
    // the deck's colours, by its weather: a lower, denser, darker deck in heavier weather (k: how opaque)
    const deck = CF.sheets.find((s) => s.kind === "deck" && !s.going), DK = { overcast: [0.92, 1.0], snow: [0.97, 0.95], rain: [1, 0.80], storm: [1, 0.62] };
    const [dk, dark] = DK[(deck && deck.dark) || w.weather] || DK.overcast, sh = sc3(shade, dark), hiC = lit.map((v, i) => v * (0.6 + 0.4 * dark) - sh[i] * 0.9);
    const hzG = grade(LS, LS.haze), tk = q(lit, 32) + q(shade, 32) + "|" + cu + "|" + side + "|" + front + (deck ? "|d" + q(sh, 32) : "") + "|" + (LS.beta ?? 0).toFixed(3);
    const drawOne = (c, y0 = -1e9, y1 = 1e9) => {
      const off = Math.round(((c.x + c.m.w / 2 - W / 2) * c.Z / PX.CAM.F * toSun[0] + c.Z * toSun[1]) / 111000 / 0.25) * 0.25, own = lightOf(c.A, off), ck = tk + q(own[0], 32) + q(own[1], 32);
      if (c.tk !== ck) {
        // under a deck the scud is the deck's own grey, a step darker, with no sunlit rim (it was lit as a fair-weather cloud
        // and read as blue-white fragments under the ceiling)
        const scud = c.kind === "stratus" && !!deck, hz = PX.skyHaze(LS, c.A, c.Z);
        const l0 = scud ? sh.map((v, i) => v * 0.9 + hiC[i] * 0.45) : own[0], s0 = scud ? sc3(sh, 0.85) : own[1];
        const l = v3(l0, hzG, hz), s = v3(s0, hzG, hz), m = c.m;
        const cv = c.surf || mkCanvas(m.w, m.h), cg = cv.getContext("2d"), img = cg.createImageData(m.w, m.h), d = img.data;
        for (let i = 0; i < m.w * m.h; i++) {
          if (!m.a[i]) continue;
          let t = m.geo && m.geo.on[i] ? PX.CLOUD_T[PX.cloudTone(m.geo.dx[i], m.geo.dy[i], m.geo.alt[i], side, front)] : m.gL ? m.g[i] * (1 - cu) + m.gL[i] * cu : m.g[i];   // (a puff lit by the light's side: gen.js cloudTone)
          // by night the moon's light is soft: the puffs' own lit rims inside the cloud pressed toward one middle tone
          // (at full contrast each puff's rim read as a ring - cratered boulders), only the top edge lit
          if (night > 0.05) t = 0.42 + (t - 0.42) * (1 - 0.7 * night);
          const x = i % m.w, thin = i < m.w || !m.a[i - m.w] ? 1 : front < 0 && (x === 0 || x === m.w - 1 || !m.a[i - 1] || !m.a[i + 1]) ? -front : 0;
          if (!scud && thin) t = Math.min(1.35, t + thin * (0.45 - 0.4 * Math.min(0, front)) * (1 - 0.4 * night));     // a bright rim along the top; and all round where the sun stands behind it and shines through its thin edge
          d[i * 4] = (s[0] + (l[0] - s[0]) * t) * 255; d[i * 4 + 1] = (s[1] + (l[1] - s[1]) * t) * 255;
          d[i * 4 + 2] = (s[2] + (l[2] - s[2]) * t) * 255; d[i * 4 + 3] = m.a[i] * 255;
        }
        cg.putImageData(img, 0, 0);
        c.surf = cv; c.tk = ck; cv.graw = d;
      }
      const top = Math.trunc(c.y + c.m.oy), r0 = clamp(Math.ceil(y0) - top, 0, c.m.h), r1 = clamp(Math.ceil(y1) - top, 0, c.m.h);
      if (r1 <= r0) return;
      if (c.shower && r1 >= c.m.h) this.cloudShower(c, LS);   // a shower trailing beneath it (with its base: the project's)
      const ga = g.globalAlpha; g.globalAlpha = ga * (c.vis ?? 1);   // condensing or evaporating, over minutes
      if (r0 === 0 && r1 === c.m.h) this.blit(c.surf, c.x + c.m.ox, top);
      else g.drawImage(c.surf, 0, r0, c.m.w, r1 - r0, this.snap(c.x + c.m.ox), top + r0, c.m.w, r1 - r0);
      g.globalAlpha = ga;
    };
    // the sheets: each made by the builders as the screen sees it then, MG columns wider each side; meanwhile every row
    // slides by its own pace (the plane moves rigidly in metres, the wind and the walk: a row at distance Z moves F / Z
    // pixels a metre, nearer rows faster), composed into a picture of the chip's own; made again before the nearest row
    // has used up its margin, or when its light changes
    const { F } = PX.CAM, MG = 48, HR = Math.ceil(PX.CAM.HOR);
    for (const S of CF.sheets) {
      if (!S.rowZ) S.rowZ = Float64Array.from({ length: HR }, (_, y) => PX.skyDist(S.A, y + 0.5));
      const P = { beta: LS.beta ?? -Math.log(1 - (LS.hazeK || 0)), night, side, hz: hzG,
        toSun, sh, hi: hiC }, T7 = [-1.5, -1, -0.5, 0, 0.5, 1, 1.5].map((o) => lightOf(S.A, o)); P.lits = T7.map((t) => t[0]); P.shades = T7.map((t) => t[1]);
      const key = tk + "|" + [1, 3, 5].map((i) => q(P.lits[i], 32) + q(P.shades[i], 32)).join() + q(sh, 32) + S.cov.toFixed(3) + "|" + P.beta.toFixed(3), m = S.wind + CF.walk;
      const lead = S.img ? Math.abs(m - S.m0) * F / S.rowZ[0] : 1e9;
      if (!S.pending && (S.key !== key || lead > MG / 2)) {
        S.pending = true; const k0 = key, m0 = m;
        this.pool.run("sheet", [S.kind, S.A, S.cov, CF.walk, S.wind, S.theta, S.ou, S.ov, P, MG], (px) => {
          S.pending = false; if (!px) return;
          const cv = S.img || mkCanvas(W + 2 * MG, HR); cv.getContext("2d").putImageData(new ImageData(px, W + 2 * MG, HR), 0, 0);
          S.img = cv; S.key = k0; S.m0 = m0; S.shifts = null; });
      }
      if (!S.img) continue;
      const sh2 = new Int16Array(HR); let same = !!S.shifts;
      for (let y = 0; y < HR; y++) { sh2[y] = clamp(Math.round((m - S.m0) * F / S.rowZ[y]), -MG, MG); if (same && sh2[y] !== S.shifts[y]) same = false; }
      if (!same || !S.T || !S.T.fbo) {
        S.T = g.target(W, HR, S.T); S.T.graw = true;      // (graw: the sky stage notes it for the mirrors, gbSky)
        g.beginTarget(S.T); for (let y = 0; y < HR; y++) g.drawImage(S.img, MG + sh2[y], y, W, 1, 0, y, W, 1); g.endTarget();
        S.shifts = sh2;
      }
    }
    // far to near along every ray: a puff is behind a sheet on the rows where the sheet is nearer than it (above the row
    // where the sheet stands at the puff's own distance, PX.skyRow), in front of it below. So the sheets (highest
    // first) and the puffs' parts between them are drawn in turn: a cumulus stands under a deck's far edge and is lost in
    // it overhead; the storm's towers stand where the deck has thinned to the horizon (not one ceiling)
    const shown = CF.sheets.filter((S) => S.T && S.T.fbo), cut = (c, k) => k < 0 ? -1e9 : k >= shown.length ? 1e9 : PX.skyRow(shown[k].A, c.Z);
    for (let k = -1; k < shown.length; k++) {
      for (const c of CF.clouds) drawOne(c, cut(c, k), cut(c, k + 1));
      const S = shown[k + 1]; if (!S) continue;
      const ga = g.globalAlpha; g.globalAlpha = ga * S.vis * (S.kind === "deck" ? dk : 1);
      g.drawImage(S.T, 0, 0); g.globalAlpha = ga;
      // (a sheet is broken, not a ceiling: what of a puff it covers shows again by how much of the sky it leaves open - its
      // cover and opacity; covered whole, a cumulus behind a deck's far edge would be cut along a ruled row by a deck the colour of
      // the sky)
      const thru = 1 - Math.min(1, S.vis * (S.kind === "deck" ? dk : 1) * Math.min(1, (S.cov ?? 1) * 1.1));
      if (thru > 0.05) { g.globalAlpha = ga * thru; for (const c of CF.clouds) drawOne(c, cut(c, k), cut(c, k + 1)); g.globalAlpha = ga; }
    }
  }

  /* A petal or leaf come down at a screen point (art px): on a traveler's pack if it lands on one, else on the ground in its
   * world place (ground.js settle). True if it was kept. */
  /* A drop at pace z reaching the land at screen (x, y) (fx.js): what it lands in - "water" (it rings the wave field
   * there: a pond, a puddle, a stream, the sea or a mere), "ground" (it splashes), or null (something nearer covers the
   * spot: it fell behind it). From the G-buffer read back. */
  dropLands(x, y, z, speed = 8) {
    const hitX=x, hitY=y;
    const q = this.gbAsk(); x = Math.round(x); y = Math.round(y); if (!q || x < 0 || y < 0 || x >= W || y >= H) return null;
    const j = y * W + x, zq = q.z(j); if (zq <= 0 || zq > z * 1.08 + 0.02) return null;
    if (PX.materialTable()[(6 * 256 + q.m(j)) * 4 + 2]) {   // (what a drop rings on: what flows, or has standing water on it)
      // With quadratic drag, terminal speed squared scales with diameter.
      // Wave amplitude scales as sqrt(impact energy) ~ d^1.5 v ~ v^4.
      // Cap the parcel at a large raindrop. Small rings fade below resolution.
      const impulse = 0.8 * Math.min(1, speed / 9) ** 4;
      if (q.s(j) === PX.GB_STAGE_ID.ground) {
        const scale=this.groundScale(y), wx=this.world.camX+W/2+(hitX-W/2)/scale;
        this.water?.field?.rainImpact(wx,hitY-(G0+3),impulse,PX.CAM.D0/PX.CAM.F,
          PX.CAM.D0/(scale*Math.max(1,y-PX.CAM.GV)));
      } else if (this.planesNow) for (const pw of this.planesNow) if (pw.rainImpact(hitX,hitY,impulse)) break;
      return "water";
    }
    return "ground";
  }
  /* What a drop coming down screen column x from row y (art px) meets first: the level ground or water it is already over, or
   * the top of whatever stands below it (a roof's ridge, a crown's rim, a wall's coping). { y, z, film }: film 0..1, how much of
   * the drop is thrown up again - a smooth dense face keeps a film that bursts under the next drop, a porous or rough one
   * (soil, moss, a lawn) swallows it (materials.js wetOf), and what is thin enough to give under it (a leaf, cloth) takes most of its blow. flat: level ground. null: nothing within reach, water (it rings), or past the near layer (a splash is a centimetre or two high: nothing of it shows there). */
  rainHits(x, y) {
    const q = this.gbAsk(); if (!q || x < 0 || y < 0 || x >= W || y >= H) return null;
    const MT = PX.materialTable(), gs = PX.GB_STAGE_ID.ground, end = Math.min(H, y + 40); let above = q.z(y * W + x);
    for (let r = y; r < end; r++) { const j = r * W + x, z = q.z(j);
      if (z >= PAR.near * 0.95 && (q.s(j) === gs || z > above + 0.03)) { const m = q.m(j);
        if (MT[(6 * 256 + m) * 4 + 2]) { this.dropLands(x, r, z, 8); return null; }
        return { y: r, z, film: MT[(4 * 256 + m) * 4 + 3] * (m && PX.material(m).thickness < 0.002 ? 0.3 : 1), flat: q.s(j) === gs }; }
      above = z; }
    return null;
  }
  /* The crowns of a standing thing at (x0, y0) that are letting go of leaves or petals, noted for this picture: [x, y, colour, half its width, half its height, how far down its foot is]. */
  letGo(list, x0, y0) { for (const [x, y, col, ex, ey, down] of list) if (x0 + x > -ex && x0 + x < W + ex) this.shedding.push({ x: x0 + x, y: y0 + y, col, ex, ey, foot: y0 + y + down }); }
  /* A leaf or petal let go by a crown on the screen (letGo): the more crown shows, the likelier; in its colour, at its distance. Null: none here, or something nearer hides that part of it. */
  shed() {
    const S = this.sheds, q = this.gbAsk(); if (!S.length || !q) return null; const area = (s) => s.ex * s.ey; let t = Math.random() * S.reduce((n, s) => n + area(s), 0), s = S[0];
    for (const c of S) { t -= area(c); if (t <= 0) { s = c; break; } }
    const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 0.9, x = Math.round(s.x + Math.cos(a) * r * s.ex), y = Math.round(s.y + Math.sin(a) * r * s.ey); if (x < 0 || y < 0 || x >= W || y >= H) return null;
    const j = y * W + x, z = q.z(j); if (z <= 0 || !(PX.materialTable()[(7 * 256 + q.m(j)) * 4] > 0)) return null;   // (that spot of the picture is leaf: the crown's own, not sky through it nor a wall before it)
    return { x, y, z: z + 0.004, col: s.col, foot: s.foot, clear: Math.min(s.foot - 1, s.y + s.ey) }; }
  /* Where a wet thing drips: a place on the screen, found at random, where something standing ends with open air below it - an eave, a bough, a bridge's edge. { x, y, z } or null. */
  dripAt() {
    const q = this.gbAsk(); if (!q) return null; const x = Math.floor(Math.random() * W), y0 = Math.floor(Math.random() * G0);
    for (let y = y0; y < Math.min(H - 1, y0 + 40); y++) { const j = y * W + x, z = q.z(j); if (z >= 0.22 && z > q.z(j + W) + 0.03 && this.groundPar(y + 3) < z) return { x, y: y + 1, z }; }
    return null; }
  /* How much crown on the screen is letting go, 0..1: a wood in autumn 1, one small tree far off next to nothing. */
  shedAmount() { let n = 0; for (const s of this.sheds) n += s.ex * s.ey; return Math.min(1, n / 5000); }
  /* Is it water that shows at this screen point? */
  wetAt(x, y) { const q = this.gbAsk(); x = Math.round(x); y = Math.round(y); return !!q && x >= 0 && y >= 0 && x < W && y < H && PX.materialTable()[(6 * 256 + q.m(y * W + x)) * 4 + 2] > 0; }
  /* Push the water at a screen point on the ground (x, y): the wave field takes it in its world place (water.js). */
  /* Where a layer's land tops out at screen column x (its built piece's first opaque row), the lowest over x-r..x+r (so a
   * thing set there stands on the ground between the trees, not on a crown), or null while the piece is not built. */
  topOf(name, x, r = 2) {
    const w = this.world; let best = null;
    for (let dx = -r; dx <= r; dx++) { const wx = w.camX * PAR[name] + x + dx, k = Math.floor(wx / CW), c = this.chunks.get(this.key(w.scene, name, k));
      if (!c || c.empty || !c.rgba) continue; const cx = Math.floor(wx - k * CW); if (cx < 0 || cx >= c.w) continue;
      for (let y = 0; y < c.h; y++) if (c.rgba[(y * c.w + cx) * 4 + 3] > 8) { best = Math.max(best ?? -1, y); break; } }
    return best;
  }
  pokeWater(x, y, amt) {
    const F = this.water && this.water.field; if (!F) return false;
    return F.poke(Math.round(this.world.camX + W / 2 + (x - W / 2) / this.groundScale(y)), y - (G0 + 3), amt);
  }
  /* The same frame with the eyes shut: its lids over them (src.lids: [x, y, colour]), or, where none are given, dark eye pixels in the head take
   * the colour of the lid above. */
  blinkFrame(kind, fi, src) {
    const key = kind + "|" + fi; this.blinks = this.blinks || new Map();
    let a = this.blinks.get(key);
    if (!a && src.lids) {
      a = {}; for (const k of ["w", "h", "rgba", "emit", "mid", "mat", "modelZ", "nrec", "nhas", "rule", "occ", "leaf", "cyc"]) if (src[k] != null) a[k] = src[k];
      a.rgba = new Uint8ClampedArray(src.rgba); a.emit = src.emit.slice(); for (const [x, y, c] of src.lids) { const i = y * src.w + x; a.rgba.set(c.map(Math.round), i * 4); a.emit[i] = 0; } this.blinks.set(key, a);
    }
    if (!a) {
      const { w, h } = src, rgba = new Uint8ClampedArray(src.rgba), top = Math.floor(h * 0.45);
      const dark = (o) => rgba[o + 3] && rgba[o] + rgba[o + 1] + rgba[o + 2] < 110;
      for (let y = 1; y < top; y++) for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4, u = ((y - 1) * w + x) * 4;
        if (dark(o) && src.rgba[u + 3] && !dark(u) && x > 0 && x < w - 1 && rgba[o - 4 + 3] && rgba[o + 4 + 3]) for (let c = 0; c < 3; c++) rgba[o + c] = src.rgba[u + c];
      }
      a = { w, h, rgba, emit: src.emit }; this.blinks.set(key, a);
    }
    return a;
  }
  /* An ellipse (or its top half) in whole pixel rows, with the current fillStyle: canvas ellipses are
   * antialiased and break the pixel grid. */
  pxEllipse(cx, cy, rx, ry, top = false, emit = null) {
    const fr = this.filler(emit), R = Math.max(1, Math.round(ry)), c = Math.round(cy);
    for (let dy = -R; dy <= (top ? 0 : R); dy++) { const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy / (R + 0.5)) ** 2))); if (hw > 0) fr(this.snap(cx - hw), c + dy, hw * 2, 1); }
  }
  /* What the pixel-shape helpers fill with: the current fillStyle, or (emit = [col, level]) light of that colour (emit). */
  filler(emit) { return emit ? (x, y, w, h) => this.emit(x, y, w, h, emit[0], emit[1]) : (x, y, w, h) => this.g.fillRect(x, y, w, h); }
  /* A band of a circle between radii r0 and r1 (art px), top half only if top, in whole pixel spans with
   * the current fillStyle: rainbows and halos without antialiased strokes. */
  pxArc(cx, cy, r1, r0, top = true, emit = null) {
    const g = { fillRect: this.filler(emit) }, x0 = Math.round(cx), y0 = Math.round(cy);
    for (let dy = -Math.ceil(r1); dy <= (top ? 0 : Math.ceil(r1)); dy++) {
      const o = Math.sqrt(Math.max(0, r1 * r1 - dy * dy)), i = Math.sqrt(Math.max(0, r0 * r0 - dy * dy)), a = Math.round(o), b = Math.round(i);
      if (a <= 0) continue;
      if (b <= 0) g.fillRect(x0 - a, y0 + dy, a * 2, 1);
      else if (a > b) { g.fillRect(x0 - a, y0 + dy, a - b, 1); g.fillRect(x0 + b, y0 + dy, a - b, 1); }
    }
  }
  /* A ring of single pixels round an ellipse, with the current fillStyle. */
  /* keep: the share of its pixels drawn (a ring breaking up as it spreads and thins: whole pixels gone, not faded). */
  pxRing(cx, cy, rx, ry, keep = 1, emit = null) {
    const g = { fillRect: this.filler(emit) }, n = Math.max(8, Math.round((rx + ry) * 2.2)), seen = new Set();
    for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, x = Math.round(cx + Math.cos(a) * rx), y = Math.round(cy + Math.sin(a) * ry), key = x * 9999 + y;
      if (!seen.has(key)) { seen.add(key); if (keep >= 1 || PX.hash01(k, 8117) < keep) g.fillRect(x, y, 1, 1); } }
  }
  /* A one-pixel line, pixel by pixel, so it stays crisp. */
  pxLine(x0, y0, x1, y1, style) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) | 0;
    this.g.fillStyle = style;
    for (let i = 0; i <= n; i++) this.g.fillRect(x0 + Math.round((x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), 1, 1);
  }

  /* ---------------------------------------------------------------- frame */
  /* Where the frame's time goes, by section (this.prof, read by the bench and the 30 s log); mark(k): the time since the
   * last mark, into section k (a hook marks its own sections). */
  lap(k, t) { const n = performance.now(), p = this.prof || (this.prof = {}); p[k] = (p[k] || 0) + n - t; return n; }
  mark(k) { this.tl = this.lap(k, this.tl); }
  /* The light now: the project's state of it (lightBegin), then the stage's own part - the sun or the moon on the facings,
   * the ranges' shade and the peaks' afterglow, the painter's grade, the contrast, what of it is the sky's. */
  lightNow(dtReal, dtWorld) {
    const w = this.world, LS = this.lightBegin(dtReal, dtWorld), [sel, saz] = w.sun();
    const clearK = { clear: 1, fog: 0.3, overcast: 0.35, rain: 0.2, snow: 0.3, storm: 0.1 }[w.weather] ?? 1;
    const offL = (t) => !!(PX.off && PX.off.has(t));   // (pw ledger: a source switched off)
    const md = LS.raw.moonDir;                         // (the brightest moon: its light the direct term's, its shadows the baked ones)
    LS.sunL = LS.raw.moonSun
      ? offL("src-moon") ? null : PX.sunLight(md.el, md.az, clearK * 0.6 * md.illum)
      : offL("src-sun") ? null : PX.sunLight(sel, saz, clearK);
    this.lastLS = LS;                                   // (the light's side for facets drawn live)
    this.lightBlend(LS);
    // the mountains (step 7): the sun past the land behind, pixel by pixel (crestTable, the crests where they lie this frame), the
    // land's own valleys at a low sun (LS.prof: horizonShade), the peaks' afterglow after sunset (LS.alpen)
    { const E = LS.src, byMoon = LS.raw && LS.raw.moonSun, [el, az] = byMoon ? [md.el, md.az] : [sel, saz], [px, py] = PX.skyXY(el, az);
      const noSh = PX.off && PX.off.has("envshadows");
      this.crestTable(noSh || LS.canopy || !(el > -1) ? null : px, py);   // (not under a closed canopy: the far ranks' leaves are its roof, not a hill's crest, and what comes through its gaps is its openness - sky.js; else the whole wood stands in a hill's shade and has no beams)
      E.D0 = E.D.slice();
      // Rise per projected horizontal pixel. A ray along the view
      // cannot reach the neighbouring column on either side.
      const east = -Math.sin(az * Math.PI / 180);
      const slope = Math.tan(el * Math.PI / 180) / Math.abs(east);
      LS.prof = !noSh && el > 0 && el < 24 && slope < H / 8
        ? { slope, side: Math.sign(east), key: Math.round(Math.sign(east)*Math.atan(slope)*180) } : null;
      LS.sunEl = sel; LS.alpen = sel < 0.5 && sel > -7 && LS.afterglow > 0.03 && !offL("src-sky") ? LS.glow.map((v) => PX.srgb2lin(v) * LS.afterglow * 0.3 * Math.max(...E.Hu)) : null; }
    const mult0 = LS.mult.slice();                     // (what the mood and the failing light do to it, below, as a tint on the sources: LS.tint)
    const painter = !offL("painter");                  // (pw ledger: the painter's part off - the day's mood, the contrast, the split, the colour script)
    if (painter) this.grade(LS);                        // the day's mood (the project's)
    else LS.keys = null;
    // fog, overcast and rain lower the contrast: folded into every colour drawn (see tint)
    LS.split = painter ? clamp(LS.diffuse * 1.4, 0, 1) * (1 - LS.grey) * 0.9 : 0;
    if (this.under) { LS.mult = LS.mult.map((v) => v * (1 - 0.5 * this.under)); LS.under = this.under; }   // (the light from above failing: this.under, the project's)
    LS.tint = LS.mult.map((v, i) => mult0[i] > 1e-6 ? v / mult0[i] : 1);
    this.lightSet(LS, dtWorld);
    if (!painter) LS.contrast = 1;
    LS.gradeK = LS.contrast;
    LS.gradeAdd = LS.contrast < 0.999 ? LS.haze.map((v) => clamp(v, 0.15, 1) * (1 - LS.contrast) * 0.42 * (1 - 0.6 * LS.night)) : [0, 0, 0];
    LS.paint = PX.painterParams(LS, painter);           // the painter (sky.js): after the physical sum, in one place
    { const m = PX.paintedRef(LS); LS.mult = m.map((v, i) => v * LS.tint[i]); }   // (flat colours lit as a surface facing out, painted the same way)
    // what of the light is left where the direct light is kept off (shadow.js), for what is lit again from its shown colour
    // (the moving shadows, a sprite's shaded pixels): the sky's light alone against the whole, on a surface facing out, as
    // shown (lighting.js lightBase is exact; this is its ratio). None when there is no direct light to keep off.
    { const E = LS.src, href = (i) => (E.Hu[i] + E.Hd[i]) / 2, dl = 0.2126 * E.D[0] + 0.7152 * E.D[1] + 0.0722 * E.D[2];
      LS.shadeQ = dl > 0.01 * Math.max(1e-9, 0.2126 * href(0) + 0.7152 * href(1) + 0.0722 * href(2) + dl)
        ? [0, 1, 2].map((i) => Math.round(clamp(PX.lin2srgb(href(i)) / Math.max(1e-6, PX.lin2srgb(E.D[i] + href(i))), 0, 1) * 64) / 64) : null;
      LS.shadeQlin = LS.shadeQ ? [0, 1, 2].map((i) => Math.round(clamp(href(i) / Math.max(1e-9, E.D[i] + href(i)), 0, 1) * 64) / 64) : null;
      // and on the level ground: the sun reaches it at its own height (sin el of its light: a grazing dawn sun lays a tenth of
      // it there), the sky from above (Hu) - so at dawn a shadow on the ground is faint and cool, as photographs show it; taken
      // against a surface facing out (the sun head on), a dawn's shadows would lie as deep violet slabs)
      const se = Math.max(0, Math.sin((LS.sunEl ?? 30) * Math.PI / 180));
      LS.shadeQlinGround = LS.shadeQ ? [0, 1, 2].map((i) => Math.round(clamp(E.Hu[i] / Math.max(1e-9, E.D[i] * se + E.Hu[i]), 0, 1) * 64) / 64) : null; }
    return LS;
  }
  /* The light blended toward another (a crossing into a new place): the project's, after the sun is laid on. */
  lightBlend() {}
  frame(dtReal, dtWorld) {
    this.gbLate = this.gbGL.poll();                     // (the chip's last G-buffer, if it is back: gbAsk)
    this.dtLast = dtWorld; this.gb.rec = []; this.gb.skyRec = []; this.afterMirror = []; this.stage("sky"); this.shadow.beginFrame();   // what is drawn this frame, for the G-buffer (buildDepth)
    const w = this.world, g = this.g, t0 = performance.now();
    this.tl = t0;
    this.profN = (this.profN || 0) + 1; this.planesNow = null;   // (the waters lying on a plane this frame: each notes itself as it is drawn)
    this.t += dtWorld; this.skyAge += dtWorld;
    this.beginFrame(dtReal, dtWorld);
    if (this.ents.n) this.ents.update(dtWorld);       // (the entities' systems: none in a scene without them)
    this.sheds = this.shedding; this.shedding = [];   // (the crowns letting go, as the last picture had them)
    this.lights = []; this.lightSeen = new Set(); this.missing = 0; this.litDone = false; this.late = this.lateLights || []; this.lateLights = [];
    const LS = this.lightNow(dtReal, dtWorld);
    this.mark("setup");
    this.drawSky(LS, dtWorld);
    this.mark("sky");
    this.drawAir(LS, dtWorld);
    for (const l of this.lights) l.sky = true;          // (what shines in the open sky - a firework's burst - lights the far land under it: light.js)
    this.mark("clouds");
    const names = LAYERS.map((l) => l[0]);
    // each depth's lights glow right after it is drawn, so the nearer layers cover them (a near tree passes in
    // front of a lamp, it does not shine through it); the list stays whole for the lamp shadows and pools
    const glowK = (0.05 + 0.95 * Math.max(LS.night, 0.6 * LS.gold)) * this.env.glowBoost();
    this.lampOn = PX.lightParams(LS, 0).lampOn;          // how lit the lamps are (windows, street lamps), for the pixel lights   // lamps barely bloom in full daylight
    let gn = 0;
    // each depth's lights and its own pixels are noted as it is drawn; all lighting is done once the layers are down
    // (light.js), so every layer is lit only where it shows and a nearer layer hides what is behind it
    const lightBatches = this.late.length ? [["air", this.late]] : [];   // (last frame's late lights, each by what shows where it is)
    let rn = 0;
    const glows = (name) => {
      rn = this.emitOf(rn);                              // what this layer drew glowing gives off its light (emit.js)
      if (this.lights.length > gn) lightBatches.push([name, this.lights.slice(gn)]);
      gn = this.lights.length; this.flushGlows();   // its glows lit now: what is nearer covers them
    };
    this.nearSt = null; this.vergeTrees = []; this.noted.clear();
    this.beforeLayers(LS);
    for (const name of names) {
      this.stage(name);                                  // the stage what is drawn now belongs to (the G-buffer)
      this.drawLayerNow(name, LS, dtWorld);
      this.mark(name);
      this.layerAfter(name, LS, dtWorld);
      if (this.ents.n) this.entsLayer(name, LS);
      if (name === "ground") {                          // the ground and all on it drawn: its moving shadows lit in and every mirror laid now,
        // before the grass and the blur nearest the eye are drawn over them (the G-buffer so far says what lies where)
        this.gbDone = this.gb.rec.length; this.buildDepth(); this.gbChip(this.gbTd, 0, this.gbDone); this.mark("gbuffer");
        this.gpass.ground(this.shadowLays(LS), this.reflect.chipArgs(LS), this.gb.skyRec);   // (both in one, gpass.js)
        if (this.leanField) { if (!(PX.off && PX.off.has("lean"))) this.gpass.lean(this.leanField); this.leanField = null; }   // (what grows on the ground leant by the wind: the project's field, by each pixel's material - gpass lean)
        this.gpass.lay(); this.mark("shadows");
        this.low(); for (const f of this.afterMirror) f(); this.afterMirror = [];   // what lies on a mirror's surface (crests, ripples), over what it shows
        this.afterGround(LS);
      }
      glows(name);
    }
    this.stage("fx"); this.buildDepth(this.gbDone || 0); this.gbChip(this.gbTd, this.gbDone || 0, undefined, true); this.gbDone = 0;
    this.fx.depth = this.gbAsk(); this.gbLast = this.gb.rec;   // the rest of the G-buffer: what was drawn nearer than the ground (the whole frame's records kept: stopHidden)
    // the lamps' light on what is around them (light.js: each a point in the world, gpass FS_PL) - its own source in the light's
    // books (src-lamps), not the glows' (a lamp's own glowing glass): so turning the glows off leaves the lamps lit)
    if ((!PX.off || !PX.off.has("src-lamps")) && glowK >= 0.12) this.lamps.send(lightBatches);
    this.lamps.apply(LS, glowK);   // (the lamps - switched off there by src-lamps - the bounce, a second moon: light.js)
    // the air lying low - a morning's mist, a fog's low part, the damp under a canopy (climate.js airState: beta, how much of
    // it lies low) - each pixel's own by its true distance and its height above the land (gpass air); its density
    // a metre M (at most 600 m of it crossed: gpass FS_AIR) - in a fog the far wood's feet half lost, the middle ones a third
    // and a fog's whole thickness by each pixel's true distance (a full fog ~300 m of seeing: Koschmieder's 3.9 / V a metre)
    { const { low, fog, M, HM } = this.airLow(LS);
      if ((low > 0.01 || fog > 0) && !(PX.off && PX.off.has("mist")) && !(PX.off && PX.off.has("haze"))) {
        // (its colour the sky's own at each row as drawn (the project's skyRows, graded already: gpass FS_AIR) - what a thing
        // deep in it fades to, so a fogged ridge goes into the sky behind it; without them the haze warmed by the light's hue only, by how much of the
        // light is the sun's. (Mixed 30% toward the light's colour at full brightness instead, at sunset
        // and after, the fogged land goes flat brown-orange, darker than the sky over it - cardboard cut-outs)
        const Lc = LS.light, lum = Math.max(0.05, 0.2126 * Lc[0] + 0.7152 * Lc[1] + 0.0722 * Lc[2]), wk = 0.3 * clamp((LS.diffuse || 0) * 3, 0, 1);
        const col = LS.haze.map((v, i) => clamp(v * (1 + (Lc[i] / lum - 1) * wk) * LS.gradeK + LS.gradeAdd[i], 0, 1));
        this.gpass.air({ M, HM, drift: PX.CAM.alongM(w.camXf + this.env.airX), col, rows: this.skyRows || null, fog, shade: 0.35 * clamp((LS.diffuse || 0) * 2, 0, 1) }); } }
    this.gpass.lay();                                   // (the light and the air laid in one visit to the screen)
    // a lamp's halo: its light scattered toward the eye by the air round it - in mist, rain or a damp night a soft round glow
    // (Van Gogh's lamps), in clear dry air almost none (climate.js airState scat)
    { const sc = LS.air ? LS.air.scat : 0, hk = sc * LS.night * glowK;
      const halo = hk > 0.08 ? this.lights.filter((l) => (l[4] ?? 1) >= 0.3 && l[3] >= 8 && !l.sky) : [];   // (every light's: each an additive quad, its cost its pixels)
      if (hk > 0.08 && !(PX.off && PX.off.has("glows"))) for (let i = 0; i < halo.length; i++) { const l = halo[i];
        // (as light added to the air, glow kind "air": a halo brightening what is behind it was nothing against the dark)
        if ((l[4] ?? 1) < 0.3 || l[3] < 8 || l.sky) continue; const at = l.far || !l.z ? 1 : Math.min(1.5, l.z / this.groundPar(this.feetY)), r0 = Math.max(2, l[3] * (0.25 + 0.3 * Math.min(1.5, sc)) * at), r = l.ext ? Math.hypot(r0, l.ext) : r0;   // (at: a light's size is given as it would be by the road - light.js send - and its halo is seen at its distance; a light standing for a lit area - a block of a lava flow, l.ext its half-size, px - scatters from all of it: its halo the area's, so neighbouring blocks' halos join into one glow, not a grid of dots)
          this.fx.glow.q.push([l[0], l[1], r, l[2].map((v) => v * 255), Math.min(0.5, (l[4] ?? 1) * 0.22 * hk * Math.min(1, r0 / r + 0.35)), "air", l.z || 0]); } }
    this.litDone = true; this.afterLight(LS);
    // effects, at twice the art's resolution
    this.hi();
    this.effects(LS, dtWorld);
    this.mark("misc");
    gn = this.lights.length;                            // (the effects' own lights come after the lighting; they shine as sprites)
    this.nLights = this.lights.length;
    this.mark("glows");
    this.envFx(LS);
    this.mark("lifefx");
    this.fxUpdate(LS, dtWorld);
    this.mark("fxupdate");
    if (!PX.off || !PX.off.has("fx")) this.fx.draw(g, LS.night, LS, this);
    this.effectsAfter(LS, dtWorld); this.flushGlows();
    this.mark("fxdraw");
    g.endFrame(); { const gl = g.gl, F = this.sent || (this.sent = []); F.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)); if (F.length > 4) gl.deleteSync(F.shift()); }   // (behind)
    this.chip.sweep();                    // (gl2d: the frame handed to the chip; the chip's lit pictures past their budget let go)
    if(this.pieceTrace) this.pieceTrace.end(this);
    // a method of the drawing context wrapped again every frame (patched over and "set back" with a bound copy: each repeat
    // one layer deeper, every draw slower frame on frame, down to 5 fps). Wrapping once is fine (the
    // G-buffer's watch below, the checks' own); one that is new at three frame ends running is put back to the last that
    // held still, and counted (PX.ctxPatched) so the checks fail on it.
    const seen = this.gSeen || (this.gSeen = new Map());
    for (const k of Object.keys(g)) { const f = g[k]; if (typeof f !== "function") continue; const s = seen.get(k);
      if (!s) seen.set(k, { f, base: f, n: 0 }); else if (s.f === f) { s.n = 0; s.base = f; }
      else if (++s.n >= 3) { g[k] = s.base; s.f = s.base; s.n = 0; PX.ctxPatched = (PX.ctxPatched || 0) + 1; console.error("pw: the context's " + k + " is wrapped anew every frame; put back"); }
      else s.f = f; }
    this.frameMs.push(performance.now() - t0);
    if (this.frameMs.length > 120) this.frameMs.shift();
  }
  /* What the air near the ground does on the effects' scale (the project's: Pixel Wanderer's life.fx - rain on the
   * road, breath, sparks). */
  envFx() {}
  /* Whether the picture is whole: the sky drawn and every visible chunk built. */
  ready() { return this.skyReady && this.missing === 0; }
}

Object.assign(PX, { Stage, STAGE_KIT: { REC, CW, mkCanvas, css, q, w32, grade, lightKey, dirKey, Pool, CloudField, windAloft } });
})(typeof self !== "undefined" ? self : this);
