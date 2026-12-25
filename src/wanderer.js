/* Pixel Wanderer as a mode of the TV app: an overlay on the same page as the music player, so
 * music or radio carries on underneath.
 *
 * app.js loads only this file, and only when the mode is first opened; this file loads the
 * rest. A fault in here can't stop the app from starting.
 *
 *   Wanderer.open(el, pins)   start in the element (pins: { region, season, weather, start, speed })
 *   Wanderer.close()          stop, save the world's progress, free the workers
 *   Wanderer.info()           show where the travelers are, the time and what's playing
 *   Wanderer.nowPlaying(t, s) the music changed: say so for a few seconds
 *   Wanderer.gameOn           game mode is on (game.js): the pad plays it as a game, keys held
 *   Wanderer.gameKey(k, down) a key pressed or let go, for game mode; true if it used it
 *   Wanderer.onLeave          set by whoever opened it (the TV app): the window's Leave row calls it
 *   Wanderer.inTV             set by the TV app: the window offers the TV's idle choice
 *
 * It is an app of its own (~/Apps/Pixel-Wanderer: index.html and its own server for the desktop window and the island),
 * and the TV app opens it as an overlay (pins.mode "screensaver" when the TV's idle timer opens it).
 */
(function () {
"use strict";
const BASE = (document.currentScript && document.currentScript.src.replace(/[^/]*$/, "")) || "wanderer/src/";   // this folder (src/)
const ROOT = BASE + "../";                                 // the app's folder: engine/, forge/, place.json
const SCALE = +(new URLSearchParams(location.search).get("scale") || 2);   // canvas = art x SCALE; see engine.js
const GBS = ((v) => v ? (v.includes("x") ? v.split("x").map(Number) : +v) : undefined)(new URLSearchParams(location.search).get("gbs"));   // the G-buffer's cells an art pixel: "2x1" across and down, or one number for both (default 1, the art's size: engine stage.js gbS; 2x1 the screen's columns)

let loaded = null;
function load() {
  if (loaded) return loaded;
  const one = (f) => new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = ROOT + f;
    s.onload = ok; s.onerror = () => fail(new Error("could not load " + f));
    document.head.appendChild(s);
  });
  loaded = one("engine/parts.js").then(() => one("src/parts.js")).then(() => window.PW_PARTS.reduce((p, f) => p.then(() => one(f)), Promise.resolve()));   // (the engine's list first: engine/ is the shared engine)
  loaded.catch(() => { loaded = null; });
  return loaded;
}

let el = null, canvas = null, engine = null, world = null, quiet = false, cap = 0, benchNote = "", pending = null;
let motion;
let raf = 0, last = 0, speed = 1, shown = false, shownAt = 0, warmStart = 0, skip = false, live = false, openPins = null;
let probed = false, lastSong = "", drawn = [], logged = false, lite = false, liteAt = 0, liteBack = 600000, liteMine = [], triedAt = -1e9, slowRun = 0, lastRate = 0, rates = [], lastTick = 0;
const FLOOR = 24;                                      // frames a second below which the picture gives something up (30 the aim)
const LITE = ["mist", "waves", "shafts", "dew"];   // what goes first when the Pi is pressed (names the code still asks for)

function timeOfDay(w) {
  const el = w.sun()[0], h = w.date().getHours();
  if (el < -12) return "night";
  if (el < 0) return h < 12 ? "dawn" : "dusk";
  if (el < 12) return h < 12 ? "morning" : "evening";
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
}

/* How evenly the frames came (the far layer judders): the gaps between the last 120 drawn frames.
 * At a steady 30 every gap is 33 ms; a judder shows as gaps of 50 (a frame missed) beside 16 (one shown early). */
/* With the G-buffer on the chip: how many frames since the last line found its read-back not yet back (gbgl.js poll),
 * so the processor asked a G-buffer two or more frames old. */
function lateNote() {
  const C = engine && engine.gbGL; if (!C || !C.polls) return "";
  const p = C.polls - (C.pollsSeen || 0), m = C.lateMiss - (C.missSeen || 0); C.pollsSeen = C.polls; C.missSeen = C.lateMiss;
  const f = (C.fetched || 0) - (C.fetchedSeen || 0), t = (C.stopped || 0) - (C.stoppedSeen || 0); C.fetchedSeen = C.fetched; C.stoppedSeen = C.stopped;
  return `, G-buffer read-back late ${m} of ${p} frames, ${t} of ${f} fetched from a busy chip`;
}
function gapNote() {
  const d = []; for (let i = 1; i < drawn.length; i++) d.push(drawn[i] - drawn[i - 1]); if (!d.length) return "";
  d.sort((a, b) => a - b); const n = (lo, hi) => d.filter((v) => v >= lo && v < hi).length;
  return `, gaps min ${d[0].toFixed(1)} median ${d[d.length >> 1].toFixed(1)} max ${d[d.length - 1].toFixed(1)} ms (${n(0, 25)} short, ${n(25, 42)} on time, ${n(42, 1e9)} late of ${d.length})`;
}

/* The water watch (a diagnostic for a flicker seen only on the TV: a pond and a band of ground below it dark for one
 * frame every ~2 s, never reproduced headless). On the TV, while
 * water is on screen, each frame is shrunk to 48 x 27 and its brightness kept; a frame darker than the frames either
 * side of it over 6 cells or more is logged with what that frame had (place, hour, weather, camera, its step, whether
 * the chip's G-buffer read-back was late, the extras) for `pw tv`. At most 40 lines a showing. Only when asked for
 * (bench.json: {"watch": true}): the shrink reads the frame back, so the processor waits every frame for the chip to
 * finish it and the two no longer work side by side. */
const WW = { on: false, cv: null, g: null, hist: [], n: 0 };
function waterWatch(dt) {
  if (!WW.on || !live || WW.n >= 40) { WW.hist.length = 0; return; }
  const q = engine.gbAsk && engine.gbAsk(), { W, H } = PW, GW = 48, GH = 27; if (!q) return;
  const wet = new Uint8Array(GW * GH); let nw = 0;
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    const x = Math.floor((gx + 0.5) * W / GW), y = Math.floor((gy + 0.5) * H / GH);
    if (PW.liquid(q.m(y * W + x))) { wet[gy * GW + gx] = 1; nw++; } }
  if (nw < 4) { WW.hist.length = 0; return; }
  if (!WW.cv) { WW.cv = document.createElement("canvas"); WW.cv.width = GW; WW.cv.height = GH; WW.g = WW.cv.getContext("2d", { willReadFrequently: true }); }
  WW.g.drawImage(engine.cv, 0, 0, GW, GH); const D = WW.g.getImageData(0, 0, GW, GH).data, L = new Float32Array(GW * GH);
  for (let i = 0; i < GW * GH; i++) L[i] = (D[i * 4] * 3 + D[i * 4 + 1] * 6 + D[i * 4 + 2]) / 10;
  const C = engine.gbGL, w = world;
  WW.hist.push({ L, wet, late: C ? C.lateMiss : 0, cam: +w.camXf || 0, dt: +dt || 0, ms: (engine.frameMs && +engine.frameMs[engine.frameMs.length - 1]) || 0, t: w.date ? w.date().toTimeString().slice(0, 5) : "" });
  if (WW.hist.length > 3) WW.hist.shift(); if (WW.hist.length < 3) return;
  const [A, B, Cn] = WW.hist; let k = 0, kw = 0, x0 = GW, x1 = -1, y0 = GH, y1 = -1, dd = 0;
  for (let i = 0; i < GW * GH; i++) { const d = Math.min(A.L[i] - B.L[i], Cn.L[i] - B.L[i]); if (d > 12) { k++; dd += d; if (B.wet[i]) kw++;
    const x = i % GW, y = (i / GW) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
  if (k < 6) return; WW.n++;
  fetch(ROOT + "../api/log", { method: "POST", body: `wanderer: water flash ${k} cells (${kw} water) dark by ${(dd / k).toFixed(0)}, box ${x0}-${x1} x ${y0}-${y1} of 48x27, ` +
    `${w.region} ${w.weather} ${B.t}, cam ${B.cam.toFixed(1)} step ${(B.cam - A.cam).toFixed(2)} then ${(Cn.cam - B.cam).toFixed(2)}, dt ${(B.dt * 1000).toFixed(0)} ms, frame ${(B.ms || 0).toFixed(1)} ms, ` +
    `read-back ${B.late > A.late ? "LATE" : "on time"}${lite ? ", extras off" : ""}, ${nw} water cells` }).catch(() => {});
}

/* Captions are drawn in the world's own pixel font (ui.js). */
function say(lines, ms = 8000) { if (window.PW && PW.ui) PW.ui.say(lines, ms); }

function loop(now) {
  raf = requestAnimationFrame(loop);
  const elapsed = Math.max(0, (now - last) / 1000 || 0), dt = Math.min(0.1, elapsed);
  // A steady 30: every other display frame (the animations are slower than 60, so 60 buys nothing;
  // the headroom goes to the picture). The world still moves by the clock, so motion keeps its speed.
  // by the time since the last drawn frame, not by flipping every display frame: after one slow frame the flip lost its
  // step and frames came 16, 50, 33 ms apart (the judder); this holds 33 and recovers on the next frame
  skip = !PW.noHalve && now - last < 25;      // PW.noHalve: the bench measures true capacity
  if (skip || engine.behind()) return;
  last = now;
  drawn.push(now);
  if (drawn.length > 120) drawn.shift();
  // The world keeps to the real clock: a stalled or hidden window gets no frames, and each frame's step is capped, so
  // the world fell behind and stayed behind. A short gap is walked off at up to three ticks per draw; a long one is
  // opened afresh (the travelers are then where the clock would have had them, as on any opening).
  let dtw = elapsed * speed;
  if (live) {
    const lag = (Date.now() - world.now) / 1000;
    if (lag > 120) { const c = el, p = openPins; Wanderer.close(); Wanderer.open(c, p); return; }
    if (Math.abs(lag - motion.debt - dtw) > 0.5) dtw = Math.max(0, lag - motion.debt);
  }
  engine.frame(dt, motion.take(dtw));
  PW.uiLight = engine.lsLast;
  PW.ui.draw(engine.g, engine.S);                         // the clock, captions, the settings window
  try { waterWatch(dt); } catch (err) { WW.n = 40; }   // (a tool: never the frame's undoing)
  const ms = engine.frameMs;
  // Once the scenery has settled (20 s in): is the screen holding its floor? If not, the optional extras go.
  if (shown && now - shownAt > 20000) {             // after the start-up rush of building scenery, not during it
    // Measured over separate two-second windows, and acted on only when the screen has fallen behind
    // for four in a row: one slow moment (a burst of new scenery, a texture upload) is not a slow
    // screen, and halving on a hiccup made the whole picture step at 30.
    if (drawn.length === 120) {
      cap = 119000 / (drawn[119] - drawn[0]);           // frames drawn per second (30 when all is well)
      lastRate = cap; drawn = []; rates.push(cap);
      slowRun = cap < FLOOR ? slowRun + 1 : 0;           // can't hold the floor: let the optional extras go
      if (slowRun >= 4 && !lite) { slowRun = 0; lite = true;
        liteBack = now - triedAt < 180000 ? Math.min(7200000, liteBack * 2) : 600000; liteAt = now;   // (back off when the try failed at once)
        const off = window.PW.off || new Set(); liteMine = LITE.filter((k) => !off.has(k)); window.PW.off = new Set([...off, ...liteMine]); }
    }
    // the extras are tried again after a while: a slow spell (a burst of building, another program on the Pi) is not
    // the screen's lot for the rest of the day; a try that fails at once waits twice as long the next time (up to 2 h)
    if (lite && now - liteAt > liteBack) { lite = false; triedAt = now; slowRun = 0; drawn = [];
      if (window.PW.off) for (const k of liteMine) window.PW.off.delete(k); liteMine = []; }
  }
  // every ten minutes, a short line to the journal: how the screen is keeping up, and whether a region change is
  // under way (for checking transitions and long overnight runs on the real TV)
  if (shownAt && !quiet && now - (lastTick || shownAt) > 600000 && rates.length) {
    lastTick = now;
    const md = rates.slice().sort((a, b) => a - b)[rates.length >> 1];
    fetch(ROOT + "../api/log", { method: "POST", body: `wanderer: tick fps median ${md.toFixed(1)} of ${rates.length}${lite ? " (extras off)" : ""}, crossing ${world.prev ? world.prev[0] + "->" + world.region : "no"}, ${world.region} ${world.weather}${lateNote()}${engine.lamps && engine.lamps.note ? ", " + engine.lamps.note() : ""}${(PX.failures || []).length ? ", not built " + PX.failures.length + ": " + PX.failures[PX.failures.length - 1].slice(0, 200) : ""}` }).catch(() => {});
    rates.length = 0;
  }
  if (!shown && (engine.ready() || now - warmStart > 15000)) { shown = true; canvas.classList.add("vis"); shownAt = now; }
  // One line of frame timings, half a minute in, to journalctl --user -u tv-server.
  if (shownAt && now - shownAt > 50000 && !logged && !quiet) {
    logged = true;
    const s = ms.slice().sort((a, b) => a - b), mean = s.reduce((a, b) => a + b, 0) / s.length;
    fetch(ROOT + "../api/log", { method: "POST", body: `wanderer: frame mean ${mean.toFixed(1)} ms, p95 ${s[Math.floor(s.length * 0.95)].toFixed(1)} ms, ` +
      `max ${s[s.length - 1].toFixed(1)} ms, ${lastRate.toFixed(1)} fps drawn, scale ${SCALE}, ${engine.chunks.size} chunks, ${engine.cv.width}x${engine.cv.height}, full-rate ${cap.toFixed(1)} fps (median ${rates.length ? rates.slice().sort((a, b) => a - b)[rates.length >> 1].toFixed(1) : "?"} of ${rates.length})${lite ? " (extras off)" : ""}, ms per frame by part: ` +
      Object.entries(engine.prof || {}).filter(([, v]) => v / engine.profN > 0.05).map(([k, v]) => k + " " + (v / engine.profN).toFixed(2)).join(", ") +
      ` (${world.region}, ${world.weather}, ${world.season}, ${engine.nLights} lights)` + gapNote() + benchNote }).catch(() => {});
  }
  // the graphics-chip probe (probe.js), on the TV itself, once, when probe.json is put next to this file
  if (shownAt && now - shownAt > 70000 && !probed && !quiet) {
    probed = true;
    fetch(ROOT + "probe.json", { cache: "no-store" }).then((r) => r.ok ? new Promise((ok) => { const s = document.createElement("script"); s.src = BASE + "probe.js"; s.onload = ok; document.head.appendChild(s); }) : Promise.reject())
      .then(() => PW.gpuProbe(30)).then((R) => fetch(ROOT + "../api/log", { method: "POST", body: "wanderer: gpu probe " + JSON.stringify(R) })).catch(() => {});
  }
}

const Wanderer = {
  get active() { return !!engine; },
  async open(container, pins = {}) {
    // test pages don't write to the TV's log, nor does a copy served from elsewhere (only this machine's own server keeps one)
    quiet = !!pins.preview || !/^(127\.|localhost$|10\.42\.)/.test(location.hostname);
    if (engine) return;
    el = container;
    el.innerHTML = '<canvas class="pw"></canvas>';
    canvas = el.querySelector("canvas");
    await load();
    if (el !== container) return;                       // closed while loading
    const PW = window.PW;
    PW.say = (lines, ms) => say(lines, ms);          // the world's own word on the screen (an old friend back)
    // A speed test only: if bench.json exists next to this file, it names effects to switch off
    // ({"off": [...]}) and the log line says so. Normally the file is absent and this does nothing.
    PW.off = null; WW.on = false; benchNote = "";
    try { const r = await fetch(ROOT + "bench.json", { cache: "no-store" }); if (r.ok) { const b = await r.json(); PW.off = new Set(b.off || []); WW.on = !!b.watch; benchNote = " [bench off: " + (b.off || []).join(",") + "]";
      if (b.pins) pins = Object.assign({}, pins, b.pins, { bench: true }); } } catch (e) {}   // pinned test scenes are never saved
    // whose sky: this install's own place, if it has one (place.json: {"lat": 43.2, "lon": -77.6}; not shipped - clock.js
    // takes the viewer's time zone otherwise)
    try { const r = await fetch(ROOT + "place.json", { cache: "no-store" }); if (r.ok) { const p = await r.json(); PW.setPlace(+p.lat, +p.lon); } } catch (e) {}
    const start = pins.start ? new Date(pins.start).getTime() : Date.now();
    world = new PW.World(start, pins);
    PW.game.attach(world, null, pins);                   // game mode, if it was left on (or a game handed back to the clock: game.js)
    try { engine = new PW.Engine(canvas, world, { scale: SCALE, gbScale: GBS, passLight: new URLSearchParams(location.search).get("plight") !== "0", workers: 2, workerUrl: BASE + "worker.js", analyser: pins.analyser, playing: pins.playing }); }
    catch (e) {                                          // the picture is made on the graphics chip (WebGL2): a screen without one is told so
      console.warn("pixel wanderer: " + e.message); world = null;
      el.innerHTML = '<div class="pw-nogl">Pixel Wanderer cannot draw on this screen: it needs the graphics chip (WebGL2), and ' + String(e.message).replace(/[<>&]/g, "") + '.</div>';
      throw e;
    }
    PW.game.E = engine;
    if (!pins.analyser && pending) engine.life.listen.attach(pending[0], pending[1]);   // (a source the page joined before this open)
    motion = new PX.MotionClock();
    speed = pins.speed ?? 1;
    openPins = pins; live = !pins.start && speed === 1 && !pins.bench;   // an unpinned world follows the real clock
    shown = false; shownAt = 0; if (lite && window.PW.off) for (const k of liteMine) window.PW.off.delete(k); lite = false; liteMine = []; liteBack = 600000; drawn = []; logged = false; cap = 0; slowRun = 0; lastRate = 0; rates = []; lastTick = 0; warmStart = last = performance.now();   // a fresh start on every open
    raf = requestAnimationFrame(loop);
  },
  close() {
    cancelAnimationFrame(raf);
    if (window.PW && PW.game) { PW.game.input = { left: false, right: false, run: false }; PW.game.menu = null; }
    if (world) world.save();
    if (engine) engine.close();
    if (window.PW && PW.ui) { PW.ui.hide(); PW.ui.cap = null; }
    engine = world = null;
    if (el) el.innerHTML = "";
    el = canvas = null;
  },
  /* OK: the window, headed by where the travelers are, what's happening and what's playing. */
  info(song) {
    if (!world) return;
    const PW = window.PW;
    PW.ui.show(() => {
      if (!world) return [];
      const weather = world.weather === "clear" ? "" : world.weather, now = engine.events.names();
      const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
      return [PW.REG[world.region].name, cap([world.season, timeOfDay(world), weather].filter(Boolean).join(" · ")),
        world.rhythm.label(world) + " — " + world.rhythm.week(world), now.length ? cap(now.join(", ")) : "", ...(now.length ? PW.font.wrap(engine.events.about(), 216) : []), song || lastSong ? "♪ " + (song || lastSong) : ""];
    });
  },
  /* The map: where they are, and the way they came over the past week - the countries of each day's visits,
   * in order, walked back from now (world.dayVisits, the same pure function of the clock as the walk itself). */
  map() {
    if (!world) return;
    const PW = window.PW, path = [], DAY = 86400e3;
    for (let t = world.now - 7 * DAY; t <= world.now; t += 1800e3) { const v = world.visitAt(t); if (v && v.region !== path[path.length - 1]) path.push(v.region); }
    if (world.region !== path[path.length - 1]) path.push(world.region);
    PW.ui.showMap(() => world ? ({ region: world.region, path, fork: world.game && world.game.choice ? { options: PW.game.forks(world), choice: world.game.choice } : null }) : {});
  },
  get gameOn() { return !!(world && world.game); },
  gameKey(k, down) { return !!(engine && world && world.game && window.PW && PW.game.key(k, down)); },
  onLeave: null, inTV: false,
  /* A music source joined after opening (the app's own page: listen.js - a dropped song, the room's microphone). */
  listenTo(analyser, playing) { if (engine) engine.life.listen.attach(analyser, playing); pending = [analyser, playing]; },
  /* A key while the window is open goes to it (true); otherwise false and the app handles it. */
  menuKey(k) { return !!(engine && window.PW && PW.ui && PW.ui.key(k)); },
  nowPlaying(title, sub, art) {
    if (engine) PW.coverColours(art, (c) => { if (engine) engine.life.art = c; });
    const line = [title, sub].filter(Boolean).join(" — ");
    if (!line || line === lastSong) return;
    lastSong = line;
    if (engine) say([title, sub], 7000);
  },
  /* For testing: the world and the renderer. */
  get debug() { return { world, engine, PW: window.PW, ww: WW }; },
};
window.Wanderer = Wanderer;
})();
