/* Pixel Wanderer's game mode: the same world, walked by a player instead of by the clock.
 *
 * There is nothing to win or lose (play is touching a world that responds). The player walks the lead
 * traveler back and forth, jumps, and at a stop does what the travelers already do (camp, rest, lie down) or plays
 * (a snowman, a sandcastle, a dam, a paper boat, a kite, fishing). A touches what is in front. The weather is part of
 * the play: shelter under a tree in the rain, slide over a frozen ford, look for shells when the tide is out. What is
 * found goes in a journal beside the map. A quiet line in the top corner says where they are and what is still to find.
 *
 *   PW.game.attach(world, E, pins)  at open: resume a game left under way, or hand it back to the clock
 *   PW.game.setOn(on)               the switch in the settings window (remembered: PW.settings.mode)
 *   PW.game.key(k, down)            a key, pressed or let go, while it is on; true if it used it
 *   PW.game.drive(world, dt)        world.update: the player's walking, the borders, the forks
 *   PW.game.drawHud(g, now)         ui.draw: the corner line, a menu, a note
 *   PW.game.saw(id)                 events.js: a catalog entry began (the journal's "seen in passing" when watching)
 *
 * The clock and the player: while watched, the clock decides; when the player leaves game mode, where they
 * took the walk is kept as a branch (world.commitBranch) and the clock goes on from there. A game left under way (the
 * app closed in game mode) is kept here and picked up where it was; opened as the TV's screensaver instead, it is
 * handed back to the clock at the moment it was left. */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, NEIGHBORS, REG } = PW;
const { FEET_Y } = PW;   // (gen.js: the shared rows)
const SAVE = "wanderer-game", JOURNAL = "wanderer-journal";
const WALK = 26, RUN = 54;                 // ground px a second: a brisk walk (twice the clock's), and a run (Y held)
const LEN = 9000;                          // a country's length on foot, border to border (the walk-in takes ~7600: they never overlap)
const JUMP_T = 0.55, JUMP_H = 11;          // a hop: how long, how high (art px)
const FORK_NEAR = 1100;                    // how far before the border the fork is shown and chosen
const S = () => PW.settings || {};
const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
const store = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const nameOf = (r) => (REG[r] && REG[r].name) || r;
const short = (r) => nameOf(r).replace(/ (Meadows|Peaks|Ruins|Flats|Coast|Terraces|Reaches|Vale|Hollow)$/, "");

/* ------------------------------------------------------------ the journal */
/* Three pages: the countries, the play, the wonders (the catalog's entries past common). Each thing is unseen (drawn as a
 * silhouette), seen in passing (1: shown by the screensaver: drawn in
 * ink, no colour), or found (2: met in game mode, in full colour). The play can only be found by playing. */
const J = Object.assign({ c: {}, p: {}, w: {} }, load(JOURNAL) || {});
const keepJ = () => { const w = PW.game && PW.game.world; if (!(w && w.pins && (w.pins.preview || w.pins.bench))) store(JOURNAL, J); };   // a test page finds things too, but the real journal is not its to write
/* What there is to do, each with when it can be done here and now (so the corner line can say what to look for), where to
 * look when it can't, and its picture (11x11, letters keyed to INK below). */
const PLAY = [
  { id: "snowman", name: "Build a snowman", hint: "where snow lies", can: (c) => c.snowy && !c.wet,
    icon: ["....kkk....", "....kkk....", "...WWWWW...", "...WyWyW...", "...WWWOO...", "..WWWWWWW.b", ".WWWWkWWWb.", ".WWWWWWWW..", "WWWWWkWWWWW", "WWWWWWWWWWW", ".WWWWWWWWW."] },
  { id: "sandcastle", name: "Build a sandcastle", hint: "on the sand by the sea", can: (c) => (c.beach || c.sand) && !c.wet,
    icon: ["....Rr.....", "....b......", "....b......", ".SS.SSS.SS.", ".SS.SSS.SS.", ".SSSSSSSSS.", ".SSSSdSSSS.", ".SSSdddSSS.", "SSSSdddSSSS", "SSSSSSSSSSS", "sssssssssss"] },
  { id: "dam", name: "Dam a stream", hint: "that is not frozen", can: (c) => c.stream && !c.frozen,
    icon: ["...........", "...........", "...........", "....GG.....", "...GgGG....", "BBBGGgG....", "BcBGgGGG...", "BBBGGGGgCcC", "BBBGGGgGCCC", "BBBBBBBBBBB", "..........."] },
  { id: "boat", name: "Sail a paper boat", hint: "on a stream, not in winter", can: (c) => c.stream && !c.frozen && !c.winter,
    icon: ["...........", ".....W.....", "....WWC....", "...WWWCC...", "W..WWWCC..C", "WWWWWWCCCCC", ".WWWWWCCCC.", "..WWWWCCC..", "BBBBBBBBBBB", "BCBBBBBBCBB", "BBBBCBBBBBB"] },
  { id: "kite", name: "Fly a kite", hint: "on a windy day", can: (c) => c.windy && c.day && !c.wet,
    icon: [".....R.....", "....RRr....", "...RRRrr...", "..RRRYrrr..", "...RRrrr...", "....Rrr....", ".....r.....", "......b....", ".......y...", "........b..", ".........y."] },
  { id: "fish", name: "Go fishing", hint: "by a pond", can: (c) => c.pond && !c.frozen,
    icon: ["b..........", ".b.........", "..b........", "...b.......", "....b......", ".....by....", "......by...", ".......y...", "BBBBBBBRBBB", "BCBBBBBBBCB", "BBBBCBBBBBB"] },
  { id: "skip", name: "Skip a stone", hint: "by a pond", can: (c) => c.pond && !c.frozen,
    icon: ["...........", "..........G", "...d....d..", "..d.d..d.d.", ".d...dd....", "d..........", "BCCBBBCCBBB", "CBBCBCBBCBB", "BCCBBBCCBBB", "BBBBBBBBBBB", "BBBBBBBBBBB"] },
  { id: "shake", name: "Shake a bough", hint: "under a tree", can: (c) => c.tree,
    icon: ["...ggggg...", "..ggGggggg.", ".ggggggGgg.", ".gGgggggggg", "..ggggGgg..", "....bbb....", ".r..bb..r..", "....bb.....", "..r.bb...r.", "....bb.....", "...bbbb...."] },
  { id: "seed", name: "Blow a seed", hint: "in spring or summer", can: (c) => c.blooming && !c.wet,
    icon: ["..W.W.W....", ".W.WWW.W...", "..WWWWW....", ".W.WWW.W...", "..W.W.W....", "....g......", "....g...W..", "....g.W....", "...gg......", "....g......", "...ggg....."] },
  { id: "bell", name: "Ring a bell", hint: "in a town", can: (c) => c.town,
    icon: ["....bbb....", ".....b.....", "....YYY....", "...YYYYY...", "...YYYYY...", "...YYYYY...", "..YYYYYYY..", ".YYYYYYYYY.", "YYYYYYYYYYY", ".....y.....", "....yyy...."] },
  { id: "camp", name: "Make camp", hint: "anywhere dry", can: (c) => !c.wet && !c.boards && !c.stream && !c.pond,   // (dry ground: not on a stream's plank bridge - a tent pitched over the water, playtest 2 Dec)
    icon: [".....b.....", ".....b.....", "....SSs....", "...SSSss...", "..SSSksss..", ".SSSSkksss.", "SSSSSkkssss", "...........", "....RYR....", "...RRYRR...", "...bbbbb..."] },
  { id: "douse", name: "Put out a fire", hint: "at a camp", can: (c) => c.fire,
    icon: ["...W..W....", "..W..W.W...", "...W..W....", "..W.W..W...", "...........", "..c..c..c..", "...........", "..bbbbbbb..", ".bbdbbbdbb.", "..rbbbbbr..", "..........."] },
  { id: "kindle", name: "Light a fire again", hint: "at a camp", can: (c) => c.doused,
    icon: [".....Y.....", "....YRY....", "....RYR....", "...RYYYR...", "...RYYYR...", "..RRYYYRR..", "..RYYYYYR..", "...RRRRR...", "...........", "...bbbbb...", "..bbbbbbb.."] },
  { id: "stargaze", name: "Lie under the stars", hint: "on a clear night", can: (c) => c.night && c.clear,
    icon: ["..Y.....YY.", ".YYY...YY..", "..Y....YY..", "......Y....", "Y..........", "....Y...Y..", "...........", "...........", "..PP.RRRRbb", "..PPRRRRRbb", "ggggggggggg"] },
  { id: "nap", name: "Nap in the sun", hint: "on a warm day", can: (c) => c.day && c.warm && !c.wet,
    icon: [".......YYY.", "......YYYYY", "..kk..YYYYY", "...k...YYY.", "..kk.......", "...........", "...........", "..RR.......", ".RRRRbbbbb.", ".PPSSSSSSb.", "ggggggggggg"] },
  { id: "shelter", name: "Shelter from the rain", hint: "under a tree", can: (c) => c.raining && c.tree,
    icon: ["..ggggggg..", ".ggggGgggg.", "ggggggggggg", ".C..bbb..C.", "....bbb....", ".C..bkb..C.", "....bkb....", "C...bbb...C", "...bbbbb...", "..C.....C..", "ggggggggggg"] },
  { id: "ice", name: "Slide over the ice", hint: "at a frozen stream", can: (c) => c.stream && c.frozen,
    icon: ["...........", ".....PP....", ".....PP....", "....RRRR...", "...RRRRRR..", "cc..RRRR...", "....b..b...", "...b....b..", "CCCCCCCCCCC", "cWccccWcccW", "CCCCCCCCCCC"] },
  { id: "shell", name: "Find a shell at low water", hint: "on a coast", can: (c) => c.lowTide,
    icon: ["...........", "...........", "...........", "....hhh....", "...hPPPh...", "..hPpPpPh..", "..PpPpPpP..", "...sppps...", "....sss....", "SSSSSSSSSSS", "sSsSsSsSsSs"] },
  { id: "puddle", name: "Jump in a puddle", hint: "on a road after rain", can: (c) => c.puddles,
    icon: ["...........", "..c.....c..", ".c...c...c.", "...c...c...", "....bbb....", "....bbb....", "...bbbb.c..", "c..bbbb..c.", ".BBBBBBBBB.", "BBCBBBBCBBB", ".BBBBBBBBB."] },
  { id: "ford", name: "Wade through a ford", hint: "where a stream runs over the road", can: (c) => c.stream && !c.frozen,
    icon: ["....PP.....", "....PP.....", "...RRRR....", "..R.RRRR...", "....RRR....", "....b.b....", ".C..b.b..C.", "BBBBbBbBBBB", "BCBBBBBBBCB", "BBBBCBBBBBB", "BBBBBBBBBBB"] },
  { id: "journal", name: "Write in the journal", hint: "whenever they stop, among the things to do", can: () => true,
    icon: ["...........", ".SSSSSSSSS.", ".SkkkSkkkS.", ".SSSSSSSSS.", ".SkkSkkkkS.", ".SSSSSSSSS.", ".SkkkkSkkS.", ".SSSSSSSSS.", ".SSSSSSSSSb", ".........b.", "........b.."] },
];
const PLAYBY = Object.fromEntries(PLAY.map((p) => [p.id, p]));
const INK = { k: [44, 40, 48], W: [240, 242, 248], y: [24, 24, 30], O: [240, 140, 40], b: [110, 80, 56], B: [70, 110, 160], R: [200, 60, 54], r: [150, 44, 40],
  S: [226, 204, 156], s: [176, 150, 110], d: [140, 110, 80], G: [140, 136, 144], g: [110, 160, 80], Y: [250, 220, 110], C: [170, 210, 240], c: [120, 170, 220],
  P: [240, 196, 186], p: [210, 150, 140], h: [252, 232, 222] };
const BOUGHS = new Set(["greenmere", "emberwood", "deepwood", "applewick", "reedwater", "bramblemoor", "jadestep", "frostspire", "mycelium"]);
function wonders() { return (PW.CATALOG || []).filter((c) => c.tier !== "common" && c.name); }

/* ------------------------------------------------------------ what is here and now */
/* One look at the world for everything that asks what can be done here (the menu, A, the corner line). */
function here(w, E) {
  const lead = w.lead, sx = lead ? lead.x - w.camXf : W * 0.42, sr = PW.seasonReg(w.region, w.scene[1]) || {};
  const ice = PW.iceCover(w.region, w.now, w.seed), el = w.sun()[0], wet = ["rain", "storm"].includes(w.weather);
  // a pond within a few paces ahead or behind (the one point 34 px ahead missed the pond the playtester stood beside, 2 Dec)
  const pond = !!(E && E.lakes && [-24, 0, 20, 40, 60].some((d) => E.lakes.at(w.scene, sx + d)));
  // (where they stand, as the picture shows it - the playtester stood in a stream and was told "by the sea", 25 Nov):
  // a stream within a few paces either way of them (where it crosses the road, by the world's own streams), and a crown
  // overhead - the verge's trees, or the near layer's crowns drawn over the space above their head (the G-buffer)
  const wx = lead ? lead.x : w.camXf + W * 0.42, stream = w.streamAhead != null || (PW.streamsIn(w.region, w.seed, wx - 60, wx + 60).length > 0);   // (±60: some five seconds at a walk - a second at ±30 was too brief to notice: playtest 2 Dec)
  const q = E && E.gbAsk && E.gbAsk(), SI = PW.GB_STAGE_ID; let crown = false;
  // (a crown is a mass over their head, most of the space from just above it to twice their height, and up to its top:
  // one near-layer cell there was enough, and the near layer's own strip of land behind the road, a few rows above their
  // head, read as a crown - "under a tree" on Frostspire's open road for a minute, playtest 2 Dec)
  if (q) { let n = 0, top = false, all = 0; for (let dy = 26; dy <= 54; dy += 4) for (const dx of [-3, 0, 3]) { const xx = Math.round(sx + dx), yy = FEET_Y - dy; if (xx < 0 || xx >= W || yy < 0) continue;
      all++; if (q.s(yy * W + xx) === SI.near) { n++; if (dy >= 42) top = true; } }
    crown = top && n >= all * 0.5; }   // (the near layer's crowns only: the far ground's rows above their head read as a crown - "under a tree" in the open, playtest 2 Dec)
  const inTown = !!(PW.inTown && PW.inTown(w));   // (in a town the near layer is its houses: a mass over their head there is a roof - "shake a bough" in a town with no tree near, playtest 2 Dec)
  const tree = BOUGHS.has(w.region) && ((crown && !inTown) || !!(E && (E.vergeTrees || []).some((x) => Math.abs(x - sx) < 16)));
  const gr = E && E.life && E.life.ground;
  return {
    sx, pond, stream, tree, frozen: ice > 0.6, wet, raining: wet, clear: w.weather === "clear", day: el > 2, night: el < -10,
    snowy: !!(gr && gr.envNow && gr.envNow.white) || !!sr.snow || !!(E && E.life && E.life.snow > 0.3), winter: w.temp <= 0,   // (the cold: a paper boat not sailed, the water near freezing)   // (the road's own answer: ground.js env)
    beach: !!(E && E.beachGap), town: inTown,   // (on the sand itself: not the clifftop above it)
    windy: w.wind > 10, warm: w.temp > 16 || (el > 25 && w.temp > 10 && w.weather === "clear"),   // (warm in the sun: a high sun on a mild clear day - a sunny summer afternoon never was, playtest 2 Dec)   // (the one wind: the same that bends the grass and streams the sky, climate.js)
    blooming: (w.land.bloom > 0 || (w.land.leaf >= 0.9 && w.land.turn < 0.5)) && !sr.snow && !["cinderveil", "saltglass", "rustfield"].includes(w.region),
    boards: ((REG[w.region] || {}).path === "boardwalk"),
    // (a coast's sand track: sand by the sea underfoot, if not the open beach - Tidewatch's pale sand read "on the road" and
    // no sandcastle was offered there, playtest 2 Dec)
    sand: !!(PW.LAND && PW.LAND[w.region] && PW.LAND[w.region].coast) && (REG[w.region] || {}).path === "sand" && !inTown,
    lowTide: !!(PW.LAND && PW.LAND[w.region] && PW.LAND[w.region].coast) && PW.tideAt(w.now) < 0.3, tide: PW.tideAt(w.now),
    puddles: !!(gr && gr.level > 0.25), fire: !!(w.piece && ["camp", "cook"].includes(w.piece.kind) && !w.piece.doused),
    doused: !!(w.piece && ["camp", "cook"].includes(w.piece.kind) && w.piece.doused),
  };
}

/* ------------------------------------------------------------ sound: one bell */
let ac = null;
function bell() {
  try {
    ac = ac || new (G.AudioContext || G.webkitAudioContext)();
    const t0 = ac.currentTime, out = ac.createGain(); out.gain.value = 0.07; out.connect(ac.destination);
    for (const [f, a, d] of [[523.25, 1, 2.6], [1444, 0.35, 1.4], [2826, 0.12, 0.7]]) {   // a small bell's partials (1, 2.76, 5.4), each dying away
      const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; o.type = "sine";
      g.gain.setValueAtTime(a, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + d); o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + d + 0.1);
    }
  } catch (e) {}
}

/* ------------------------------------------------------------ the game */
const game = PW.game = {
  world: null, E: null, forcedSaver: false, input: { left: false, right: false, run: false }, menu: null, note: null, hintUntil: 0,
  get on() { return S().mode === "game" && !this.forcedSaver; },

  /* At open: the mode it was left in. A game left under way is picked up where it stood; opened as the screensaver, it is
   * handed back to the clock at the moment it was left. */
  attach(world, E, pins = {}) {
    this.world = world; this.E = E; this.menu = null; this.note = null; this.input = { left: false, right: false, run: false };
    this.forcedSaver = pins.mode === "screensaver" || (!!pins.preview && !pins.game);
    if (pins.game) S().mode = "game";
    const sv = load(SAVE);
    if (this.on) return this.start(world, sv && sv.seed === world.seed ? sv : null);
    if (sv && sv.seed === world.seed && !pins.preview) {        // the game was left under way: the clock takes it from there, then
      const now = world.now; world.now = sv.t; world.region = sv.region; world.camXf = sv.camX; world.commitBranch(); world.now = now;
      const v = world.visitAt(now); world.setVisit(v); world.relocate(v.region, world.roadAt(now));
      world.weather = world.pins.weather || world.weatherAt(now); store(SAVE, null);
    }
  },
  setOn(on) {
    const w = this.world; S().mode = on ? "game" : "screensaver"; this.forcedSaver = false;
    if (!w) return;
    if (on && !w.game) { this.start(w, null); this.explainNow(); }
    if (!on && w.game) this.stop(w);
  },
  start(w, sv) {
    const nb = (r, from) => (NEIGHBORS[r] || []).filter((x) => x !== from);
    const g = w.game = { from: null, west: 0, trigger: 0, choice: null, since: w.now, vid: 1, visit: null };
    if (sv) { w.relocate(sv.region, sv.camX); Object.assign(g, { from: sv.from, west: sv.west, trigger: sv.trigger, choice: sv.choice, since: sv.since || w.now, vid: sv.vid || 1 }); }
    else {
      const left = Math.max(0, w.regionLeft || 0), done = Math.max(0, (w.now - (w.visitEnd - w.visitTotal * 1000)) / 1000);
      g.west = w.camXf - Math.min(1500, done * 11.5); g.trigger = w.camXf + Math.max(2500, Math.min(LEN, left * 11.5));
      const next = w.visitAt(w.visitEnd + 1); g.choice = next && nb(w.region).includes(next.region) ? next.region : null;
    }
    const opts = nb(w.region, g.from); if (!opts.includes(g.choice)) g.choice = opts[0] || null;
    g.visit = { id: "g" + g.vid + ":" + Math.round(g.since / 1000), region: w.region, start: g.since, end: g.since + 6 * 3600e3 };
    w.piece = w.piece && w.piece.player ? w.piece : null; w.pieceNext = null; w.standWant = null; w.holdLeft = 0; w.hideParty = false;
    w.facing = 1; this.hintUntil = performance.now() + 12000;
    this.found("c", w.region);
    this.save(w);
  },
  /* Back to the screensaver: where the player took them is kept, and the clock goes on from here. */
  stop(w) {
    w.game = null; w.facing = 1; this.input = { left: false, right: false, run: false }; this.menu = null;
    if (w.piece && w.piece.player) { w.piece.left = Math.min(w.piece.left, 4); }
    w.targetSpeed = PW.WALK_SPEED; w.commitBranch(); store(SAVE, null);
  },
  save(w) {
    const g = w.game; if (!g || w.pins.preview || w.pins.bench) return;
    store(SAVE, { seed: w.seed, t: Math.round(w.now), region: w.region, camX: w.camXf, from: g.from, west: g.west, trigger: g.trigger, choice: g.choice, since: g.since, vid: g.vid });
  },
  // the ways on at the next border: every neighbour, the one they came from last (going back is a way on too)
  forks(w) { const g = w.game, n = NEIGHBORS[w.region] || []; return [...n.filter((x) => x !== g.from), ...n.filter((x) => x === g.from)]; },

  /* ---------------------------------------------------------- each frame (world.update) */
  drive(w, dt) {
    const g = w.game, inp = this.input, lead = w.lead, E = this.E;
    let dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    if (this.menu || (PW.ui && (PW.ui.open || PW.ui.mapOpen))) dir = 0;
    if (w.piece) {                                       // a stop under way: walking on packs it up first (nothing vanishes)
      if (dir && w.piece.left > 4) { w.piece.left = 4; if (w.piece.kind === "skip" || w.piece.kind === "shell") w.piece.left = 0.5; }
      dir = 0;
    }
    const c = this.c = here(w, E);
    this.watchWonders(dt);
    // on a frozen ford they glide: no step of their own, the way they were going carries them over
    const onIce = c.stream && c.frozen && Math.abs(w.speed) > 4;
    let target = dir * (inp.run ? RUN : WALK);
    if (onIce) { target = w.speed; if (lead) lead.gliding = true; this.found("p", "ice"); } else if (lead) lead.gliding = false;
    if (w.camXf <= g.west && target < 0) { target = 0; if (!this.westSaid) { this.westSaid = true; this.tell("The way back is at the next fork"); } }
    else if (w.camXf > g.west + 200) this.westSaid = false;
    if (w.camXf < g.west) { w.camXf = g.west; w.speed = Math.max(0, w.speed); }
    w.targetSpeed = target;
    if (Math.abs(w.speed) > 2) w.facing = w.speed > 0 ? 1 : -1; else if (dir) w.facing = dir;
    // the jump (B): the lead goes up and comes down where they were going; landing answers in the ground (ground.js)
    if (lead && lead.jumpT != null) {
      lead.jumpT += dt; const u = lead.jumpT / JUMP_T;
      if (u >= 1) { lead.jumpT = null; lead.lift = 0; this.land(w, lead); }
      else lead.lift = Math.sin(u * Math.PI) * JUMP_H;
    }
    // a stop's find is credited once it is under way, in front of them (the stone skipping, the castle rising)
    if (w.piece && w.piece.credit && w.piece.t >= (w.piece.creditAt ?? 1.5)) { this.found("p", w.piece.credit); w.piece.credit = null; }
    // sheltering: standing still under a tree while it rains (the ground under a crown is kept dry: life.js)
    if (c.raining && c.tree && Math.abs(w.speed) < 1 && !w.piece) { this.still = (this.still || 0) + dt; if (this.still > 2) this.found("p", "shelter"); }
    else this.still = 0;
    // the border: the walk-in begins the screen's width before it, so the country changes where the wall stands (engine.groundSeam)
    if (w.camXf >= g.trigger && !w.prev && g.choice) {
      const from = w.region, to = g.choice;
      w.region = to; g.from = from; g.west = w.camXf; g.trigger = w.camXf + LEN; g.since = w.now; g.vid++;
      g.visit = { id: "g" + g.vid + ":" + Math.round(g.since / 1000), region: to, start: g.since, end: g.since + 6 * 3600e3 };
      const opts = this.forks(w), on = opts.filter((x) => x !== g.from), pick = on.length ? on : opts;   // (the way offered first is a new one; back is there to choose)
      g.choice = pick[Math.floor(PW.hash01(g.vid, w.seed % 997) * pick.length)] || null;
      this.found("c", to); this.tell(nameOf(to));
      w.commitBranch();                                   // (the map's week shows the way the player went)
      this.save(w);
    }
  },
  /* Coming down from a jump: both feet at once, into whatever lies there - a puddle splashes, snow takes a deep print. */
  land(w, lead) {
    const gr = this.E && this.E.life && this.E.life.ground; if (!gr || !gr.envNow) return;
    let splash = false;
    for (const dx of [-2, 1]) if (gr.footfall(Math.round(lead.x + dx), FEET_Y + (lead.dy || 0), gr.envNow, lead) === "splash") splash = true;
    if (splash) { this.found("p", "puddle"); if (this.E.pokeWater) this.E.pokeWater(lead.x - w.camXf, FEET_Y, 1.2); }
  },
  /* The ford's wake (ground.js tells this when a foot comes down in a stream). */
  waded() { if (this.world && this.world.game) this.found("p", "ford"); },

  /* ---------------------------------------------------------- keys */
  key(k, down) {
    const w = this.world; if (!w || !w.game) return false;
    if (!down) {
      if (k === "ArrowLeft") this.input.left = false; else if (k === "ArrowRight") this.input.right = false;
      else if (k === "a" || k === "A") this.input.run = false;
      else return false;
      return true;
    }
    if (this.menu) return this.menuKey(k);
    switch (k) {
      case "ArrowLeft": this.input.left = true; return true;
      case "ArrowRight": this.input.right = true; return true;
      case "ArrowUp": case "ArrowDown": {                // at a fork: which way
        const g = w.game, opts = this.forks(w);
        if (g.trigger - w.camXf < FORK_NEAR && opts.length > 1) { const i = opts.indexOf(g.choice); g.choice = opts[(i + (k === "ArrowUp" ? opts.length - 1 : 1)) % opts.length]; }
        return true;
      }
      // the pad's printed letters, as the TV's pad bridge types them by position (bin/pad-remote.py PLAYER_KEYS):
      // A (right) x, B (bottom) z, X (top) s, Y (left) a, + Enter, - Shift
      case "a": case "A": this.input.run = true; return true;
      case "z": case "Z": case " ": this.jump(w); return true;
      case "x": case "X": this.act(w); return true;
      case "s": case "S": this.openMenu(w); return true;
      case "Shift": if (PW.ui) PW.ui.showJournal(); return true;
      default: return false;
    }
  },
  jump(w) {
    const lead = w.lead; if (!lead || lead.jumpT != null || w.piece) return;
    lead.jumpT = 0;
  },
  /* A: touch what is in front. The nearest thing that answers, in this order. */
  act(w) {
    const E = this.E, lead = w.lead, c = here(w, E), p = w.piece; if (!lead || !E) return;
    const sx = lead.x - w.camXf;
    if (p && ["camp", "cook"].includes(p.kind)) {        // the fire: put out (a hiss of steam), or lit again
      p.doused = !p.doused;
      if (p.doused && E.life && E.life.air) for (let i = 0; i < 6; i++) E.life.air.add("steam", sx + 26 + (i - 3), FEET_Y - 6, 8);
      this.found("p", p.doused ? "douse" : "kindle"); return;
    }
    if (p) { this.tell("Their hands are full just now"); return; }
    // what is in front answers first (a creature, someone on the way), then the place: the water, a bough overhead, a town's
    // bell, a seed head (A meant for a dog shook a bough, A at a tree blew a seed: playtest 2 Dec)
    const near = (E.critters || []).find((k) => Math.abs(E.groundX(k.x - w.camX, k.y) - sx) < 40);
    if (near) { near.fled = true; near.vx = (near.x > lead.x ? 1 : -1) * 30; near.flip = near.vx < 0; this.tell("It startles and is off"); return; }
    const ev = E.events && E.events.active.find((e) => e.c && e.x != null && !e.gone && ["road", "ground"].includes(e.c.layer) && Math.abs(e.x - lead.x) < 56);
    if (ev) { const nm = ev.c.name || "Someone", animal = /dog|cat|fox|goat|mule|deer|crab|hare|bird|owl|sheep|horse|cow|pony|snail|salamander|hedgehog|frog|duck|goose|swan/i.test(nm);
      this.tell(nm + (animal ? ": it looks up at them, and comes a step closer" : ": a nod, and a word about the road ahead"));
      if (ev.c.tier !== "common") this.found("w", ev.c.id); return; }
    if (c.pond && !c.frozen) { w.piece = { kind: "skip", left: 9, x: w.anchor + 26, sit: false, seed: (Math.random() * 1e9) | 0, t: 0, player: true, credit: "skip" }; this.tell("A flat stone, sent skipping"); return; }   // (credited as the stone skips: drive)
    if (c.lowTide) { this.found("p", "shell"); this.tell("A shell, left by the tide"); return; }
    if (c.tree && !(c.town && (this.bellNext = !this.bellNext))) { this.shake(w, E, sx); this.found("p", "shake"); return; }   // (a tree in a town: the bough and the bell by turns)
    if (c.town) { bell(); if (E.fx) E.fx.flock();
      if (!w.piece) { w.piece = { kind: "handbell", left: 2.8, x: w.anchor + 26, sit: false, seed: 0, t: 0, player: true }; w.targetSpeed = 0; }   // (a bell in the hand, rung: seen as well as heard - playtest 2 Dec)
      this.found("p", "bell"); this.tell("The bell rings out over the roofs, and the pigeons go up"); return; }
    if (c.blooming && !c.snowy && !c.beach && !c.sand) { this.seeds(E, sx); this.found("p", "seed"); this.tell("A seed head, blown: the down drifts off on the air"); return; }
    const gr = E.life && E.life.ground, col = c.snowy ? [236, 240, 248] : c.beach || c.sand ? [226, 206, 160] : (PW.seasonReg(w.region, w.scene[1]).grass || [120, 150, 90]);
    if (E.fx) for (let i = 0; i < 8; i++) E.fx.amb.push({ col, look: "flake", ph: Math.random() * 6.28, cam: 1, x: (sx + 6 + (Math.random() - 0.5) * 6) * 2, y: (FEET_Y - 1) * 2,
      vx: (Math.random() - 0.3) * 16, vy: -(6 + Math.random() * 10), dx: 0, drag: 1, follow: 0.3, life: 1.2, ground: (FEET_Y + 1) * 2 });
    if (gr && gr.envNow) gr.footfall(Math.round(lead.x + 6), FEET_Y, gr.envNow, lead);
    const under = c.snowy ? ["Snow, soft and cold", "A handful of snow, packed and let fall", "Their mittens come away white"] : c.beach || c.sand ? ["Warm sand, running out between the fingers", "Sand, and a piece of sea-glass - no, a pebble"]
      : c.stream ? ["Cold water over the stones"] : c.town ? ["The cobbles, worn smooth", "A door, shut - no one in"] : ["Grass and earth - nothing stirs", "A stone turned over: a beetle hurries off", "Clover, and a bee that moves on"];
    this.tell(under[(this.touchN = (this.touchN || 0) + 1) % under.length]);
  },
  /* A bough shaken: what it holds comes down over them - leaves, blossom, snow, or a few green leaves and the birds in it. */
  shake(w, E, sx) {
    const K = 2, s = w.season, sr = PW.seasonReg(w.region, w.scene[1]) || {};
    const cols = w.region === "mycelium" ? [[255, 120, 220], [110, 240, 255]] : sr.snow || s === "winter" ? [[240, 244, 252], [220, 228, 244]] : s === "autumn" ? [[230, 90, 40], [250, 160, 60], [200, 50, 40]]
      : s === "spring" ? [[255, 214, 230], [255, 255, 240], [250, 180, 200]] : (sr.fol || [[110, 160, 80]]).slice(0, 2);
    const fx = E.fx; if (!fx) return;
    for (let i = 0; i < 18; i++) fx.amb.push({ col: cols[i % cols.length], look: "flake", ph: Math.random() * 6.28, cam: 1,
      x: (sx + (Math.random() - 0.5) * 30) * K, y: (FEET_Y - 70 + Math.random() * 30) * K, vx: (Math.random() - 0.5) * 20, vy: 10 + Math.random() * 18, dx: (Math.random() - 0.5) * 10,
      drag: 1, follow: 0.6, life: 30, ground: (FEET_Y - 4 + Math.random() * 10) * K });
    if (s === "summer" && fx.birds.length < 2) fx.flock();
  },
  /* A seed head blown: the down drifts off on the wind, rising a little. */
  seeds(E, sx) {
    const fx = E.fx; if (!fx) return;
    for (let i = 0; i < 12; i++) fx.amb.push({ col: [246, 244, 236], look: "flake", ph: Math.random() * 6.28, cam: 1, x: (sx + 8) * 2, y: (FEET_Y - 14) * 2,
      vx: 0, dx: 6 + Math.random() * 14, drag: 0.7, follow: 0.8, vy: -(4 + Math.random() * 10), life: 6 + Math.random() * 6 });
  },

  /* ---------------------------------------------------------- X: what they can do here */
  options(w) {
    const c = here(w, this.E), out = [];
    const add = (kind, label, id, sit, extra) => out.push({ kind, label, id, sit, extra });
    add("rest", "Rest a while", null, true);   // (no find: resting is not on the journal's page - it was counted, "rest", and shown as found)
    if (!c.wet && !c.boards && !c.stream && !c.pond) add("camp", "Make camp", "camp", true);
    if (!c.wet && !c.boards && !c.night) add("cook", "Cook something", "camp", true);
    if (c.night && c.clear) add("stargaze", "Lie under the stars", "stargaze", true);
    else if (!c.wet) add("nap", "Lie down", c.day && c.warm ? "nap" : null, true);   // (a nap in the sun only on a warm day: the journal keeps to the rule)
    if (c.snowy && !c.wet) add("snowman", "Build a snowman", "snowman", false);
    if ((c.beach || c.sand) && !c.wet) add("sandcastle", "Build a sandcastle", "sandcastle", false);
    if (c.stream && !c.frozen) { add("dam", "Dam the stream", "dam", false); if (!c.winter) add("boat", "Sail a paper boat", "boat", true); }
    if (c.windy && c.day && !c.wet) add("kite", "Fly a kite", "kite", false);
    if (c.pond && !c.frozen) { add("fish", "Go fishing", "fish", true); add("skip", "Skip stones", "skip", false); }
    if (c.fire) add("douse", "Put the fire out", "douse", true); else if (c.doused) add("kindle", "Light the fire again", "kindle", true);   // (A does it too: the menu says so)
    add("flute", "Play the flute", null, true);
    add("journal", "Write in the journal", "journal", true);
    return out;
  },
  openMenu(w) { if (w.piece && w.piece.left <= 4) return; this.menu = { sel: 0, list: this.options(w), at: performance.now() }; },
  menuKey(k) {
    const m = this.menu, w = this.world;
    switch (k) {
      case "ArrowUp": m.sel = (m.sel + m.list.length - 1) % m.list.length; break;
      case "ArrowDown": m.sel = (m.sel + 1) % m.list.length; break;
      case "x": case "X": case "Enter": case "s": case "S": this.choose(w, m.list[m.sel]); this.menu = null; break;
      case "z": case "Z": case "Escape": case "Backspace": case "F10": this.menu = null; break;
      case "ArrowLeft": case "ArrowRight": break;
      default: return true;
    }
    return true;
  },
  choose(w, o) {
    if (!o) return;
    if (o.kind === "douse" || o.kind === "kindle") { this.act(w); return; }   // (the fire is touched: act)
    // at a camp, sitting by it - resting, cooking, the flute, the journal, lying down - keeps the camp: the tent stays, the fire
    // burns on (they vanished, playtest 2 Dec); only something else made or done elsewhere packs it up
    const camp = w.piece && ["camp", "cook"].includes(w.piece.kind) ? w.piece : null;
    if (camp && ["rest", "cook", "flute", "journal", "nap", "stargaze"].includes(o.kind)) {
      if (o.kind === "cook") camp.cooking = true;
      if (o.id) { camp.credit = o.id; camp.creditAt = camp.t + 1.5; }   // (credited a moment later, under way: drive)
      if (o.kind === "journal" && PW.ui) setTimeout(() => PW.ui.showJournal(), 1500);
      this.tell(o.kind === "cook" ? "Something on the fire" : o.kind === "flute" ? "A tune by the fire" : o.kind === "journal" ? "Writing by the fire" : "Resting by the fire");
      return;
    }
    if (w.piece) { const old = w.piece; old.left = 0;     // (a new stop replaces the one under way: the menu only opens before its packing)
      const pd = PW.PIECES[old.kind] || {}; if (pd.stands || pd.stays) w.piecesPast.push(old); }   // what was made stays where it was made (a sandcastle, a dam)
    const p = { kind: o.kind, left: 1e9, x: w.anchor + 26, sit: o.sit, seed: (Math.random() * 1e9) | 0, t: 0, player: true };
    if (o.kind === "dam" && w.streamAhead != null) p.x = w.streamAhead;
    if (o.kind === "skip") p.left = 12;
    w.piece = p; w.targetSpeed = 0;
    if (o.kind === "boat" && this.E && this.E.events) this.E.events.force("paper-boat");   // the boat goes down the stream (catalog-beats)
    if (o.id) p.credit = o.id;   // (credited once it is under way and seen: drive)
    if (o.kind === "journal" && PW.ui) setTimeout(() => PW.ui.showJournal(), 1500);
  },

  /* ---------------------------------------------------------- the journal */
  found(page, id, passing = false) {
    const book = J[page]; if (!book || !id) return;
    const lv = passing ? 1 : 2; if ((book[id] || 0) >= lv) return;
    const was = book[id] || 0; book[id] = lv; keepJ();
    if (lv === 2 && this.world && this.world.game) {
      const what = page === "c" ? "Walked in " + short(id) : page === "p" ? (PLAYBY[id] ? PLAYBY[id].name : id) : ((PW.CATALOG || []).find((c) => c.id === id) || {}).name || id;
      this.note = { text: (was ? "" : "New in the journal: ") + what, at: performance.now(), find: true, icon: page === "p" && PLAYBY[id] ? PLAYBY[id].icon : null };
      bell();   // (a find is marked as it happens: the bell, the line in gold with its picture, a glint where they stand)
      const E = this.E, lead = this.world.lead; if (E && E.fx && lead) { const sx = lead.x - this.world.camXf;
        for (let i = 0; i < 10; i++) E.fx.amb.push({ col: [252, 226, 130], look: "flake", ph: Math.random() * 6.28, cam: 1, x: (sx + (Math.random() - 0.5) * 14) * 2, y: (FEET_Y - 20) * 2,
          vx: (Math.random() - 0.5) * 14, vy: -(8 + Math.random() * 12), dx: 0, drag: 1, follow: 0, life: 1.4 }); }
    }
  },
  /* A catalog entry began (events.js): found if they are playing, seen in passing if the clock is walking. */
  /* (credited found only once it can be seen: playing, the window and the journal closed, still there a few seconds after it
   * began - it was credited at the first frame and with the journal open, playtest 2 Dec; seen in passing otherwise) */
  saw(id, c) { if (c && c.tier === "common") return; const playing = !!(this.world && this.world.game);
    if (!playing) { this.found("w", id, true); return; }
    this.explain = { id, at: performance.now() }; (this.pendingW || (this.pendingW = [])).push({ id, at: performance.now(), seen: 0 }); },
  /* each frame: a wonder begun while playing is found after three seconds of it in view */
  watchWonders(dt) {
    if (!this.pendingW || !this.pendingW.length) return;
    const busy = !!(this.menu || (PW.ui && (PW.ui.open || PW.ui.mapOpen))), act = this.E && this.E.events ? this.E.events.active : [];
    this.pendingW = this.pendingW.filter((p) => { const on = act.some((e) => e.c && e.c.id === p.id);
      if (!on) { this.found("w", p.id, true); return false; }   // (gone before it was looked at: in passing)
      if (!busy) p.seen += dt; if (p.seen < 3) return true; this.found("w", p.id); return false; });
  },
  /* What it is: the thing's name and a line or two about it (about.js), in the corner for half a minute - when it begins
   * while they play, and when they take over from the screensaver to look at something that is already there. */
  explainNow() {
    const a = this.E && this.E.events && this.E.events.active.filter((e) => e.c && e.c.tier !== "common" && PW.ABOUT && PW.ABOUT[e.c.id]);
    if (a && a.length) this.explain = { id: a[a.length - 1].c.id, at: performance.now() };
  },
  visited(region) { this.found("c", region, !(this.world && this.world.game)); },
  journal() { return J; },
  PLAY, INK, wonders, tell(text) { this.note = { text, at: performance.now() }; },

  /* ---------------------------------------------------------- the corner line (and the menu, and a note) */
  /* What the player is looking for: the first things not yet found that can be done here and now, then the country ahead;
   * when nothing can be done here, where the next ones are to be found. */
  /* (a clue, not an instruction: what is still to find and roughly where or when - never "here", so noticing the spot in the
   * picture and working out what to do there is the player's; two at a time, turning over every twenty seconds) */
  lookingFor(w) {
    const left = PLAY.filter((p) => !J.p[p.id]), out = [];
    const turn = Math.floor(performance.now() / 20000);
    for (let k = 0; k < Math.min(2, left.length); k++) { const p = left[(turn * 2 + k) % left.length]; out.push(p.name.toLowerCase() + " " + p.hint); }
    if (out.length < 2 && w.game && w.game.choice) out.push(short(w.game.choice) + " ahead" + (J.c[w.game.choice] === 2 ? "" : " (new)"));
    return out;
  },
  where(w) {
    const c = this.c || {}; const bits = [nameOf(w.region)];
    bits.push(c.town ? "in a town" : c.stream ? (c.frozen ? "at a frozen stream" : "at a stream") : c.pond ? "by a pond" : c.tree ? "under a tree" : c.beach ? "by the sea" : c.sand ? "on the sand" : "on the road");
    // what the gates depend on, as it is now: the tide on a coast, the wind, the weather
    const coast = PW.LAND && PW.LAND[w.region] && PW.LAND[w.region].coast, extra = [];
    if (coast && c.tide != null) extra.push(c.tide < 0.3 ? "the tide out" : c.tide > 0.7 ? "high tide" : PW.tideAt(w.now + 600e3) < c.tide ? "the tide going out" : "the tide coming in");
    extra.push(w.wind > 10 ? "windy" : w.wind > 6 ? "a breeze" : "still");
    if (c.warm) extra.push("warm"); else if (w.temp <= 0) extra.push("freezing");   // (the nap's gate shown: playtest 2 Dec)
    if (c.raining) extra.push("raining");
    return bits.join(", ") + " · " + extra.join(", ");
  },
  drawHud(g, now) {
    const w = this.world; if (!w || !w.game || !PW.font) return;
    const { text, fit } = PW.font, CREAM = [248, 242, 222], DIM = [190, 198, 222], GOLD = [252, 214, 96], INKC = [20, 18, 34];
    const x = 8; let y = 7;
    g.globalAlpha = 0.78;
    for (const l of PW.font.wrap(this.where(w), 300).slice(0, 2)) { g.drawImage(text(l, CREAM, 1, INKC), x, y); y += 10; }   // (wrapped, never cut: a cut hid "windy", playtest 2 Dec)
    const lf = this.lookingFor(w);
    lf.forEach((clue, i) => { for (const l of PW.font.wrap((i ? "  and " : "Looking for: ") + clue, 300).slice(0, 2)) { g.drawImage(text(l, DIM, 1, INKC), x, y); y += 10; } });   // (a clue to a line: never broken across two)
    const gm = w.game, opts = this.forks(w);
    if (gm.trigger - w.camXf < FORK_NEAR && opts.length) {          // the fork: which way the road goes on (up/down to change)
      let xx = x; const head = text("The road forks: on to ", DIM, 1, INKC); g.drawImage(head, xx, y); xx += head.w;
      const t = text(short(gm.choice), GOLD, 1, INKC); g.drawImage(t, xx, y); xx += t.w + 4;
      if (opts.length > 1) g.drawImage(text(`(up/down: ${opts.length - 1} other way${opts.length > 2 ? "s" : ""}; the map shows them)`, DIM, 1, INKC), xx, y);
      y += 10;
    }
    const ex = this.explain, EXMS = 30000;
    if (ex && now - ex.at < EXMS && PW.ABOUT && PW.ABOUT[ex.id] && this.E && this.E.events.active.some((e) => e.c && e.c.id === ex.id)) {
      const c = (PW.CATALOG || []).find((q) => q.id === ex.id), lines = PW.font.wrap(PW.ABOUT[ex.id], 300);
      g.globalAlpha = 0.9 * Math.min(1, (now - ex.at) / 600, (EXMS - (now - ex.at)) / 1500); y += 2;
      if (c) { g.drawImage(text(c.name, GOLD, 1, INKC), x, y); y += 10; }
      for (const l of lines) { g.drawImage(text(l, CREAM, 1, INKC), x, y); y += 10; }
      g.globalAlpha = 0.78; y += 2;
    }
    const NT = this.note && this.note.find ? 9000 : 6000;
    if (this.note && now - this.note.at < NT) { g.globalAlpha = 0.9 * Math.min(1, (NT - (now - this.note.at)) / 800);
      let xx = x; if (this.note.icon && PW.ui && PW.ui.picture) { PW.ui.picture(g, this.note.icon, INK, x + 6, y + 4, 2); xx += 15; }
      for (const l of PW.font.wrap(this.note.text, 290).slice(0, 2)) { g.drawImage(text(l, GOLD, 1, INKC), xx, y); y += 10; } g.globalAlpha = 0.85; }
    if (now < this.hintUntil) { g.globalAlpha = 0.85 * Math.min(1, (this.hintUntil - now) / 1500);
      const hint = PW.keyboard ? "arrows walk · A run · Z jump · X touch · S do · Enter settings · Shift journal" : "left/right walk · Y run · B jump · A touch · X do · + settings and the journal";
      g.drawImage(text(hint, DIM, 1, INKC), Math.round((W - PW.font.measure(hint)) / 2), H - 22); }
    // a find, also large in the middle for its first seconds: its picture and its name, over the place it happened (a corner
    // icon alone went unnoticed, playtest 2 Dec)
    const nt = this.note; if (nt && nt.find && now - nt.at < 4500 && PW.ui && PW.ui.box) {
      const a = Math.min(1, (now - nt.at) / 300, (4500 - (now - nt.at)) / 700), t = text(nt.text, GOLD, 1, INKC), bw = t.w + (nt.icon ? 44 : 20), bh = nt.icon ? 40 : 20;
      const bx = Math.round((W - bw) / 2), by = Math.round(H * 0.2);
      g.globalAlpha = 0.92 * a; PW.ui.box(g, bx, by, bw, bh);
      if (nt.icon && PW.ui.picture) PW.ui.picture(g, nt.icon, INK, bx + 20, by + bh / 2, 2);
      g.drawImage(t, bx + (nt.icon ? 36 : 10), Math.round(by + bh / 2 - 4));
    }
    g.globalAlpha = 1;
    if (this.menu) this.drawMenu(g, now);
  },
  drawMenu(g, now) {
    const m = this.menu, { text } = PW.font, CREAM = [248, 242, 222], DIM = [168, 180, 214], INKC = [20, 18, 34];
    const rowH = 11, w = 132, h = 18 + m.list.length * rowH, x = W - w - 14, y = Math.max(14, Math.round(H * 0.5 - h / 2));
    PW.ui.box(g, x, y, w, h);
    g.drawImage(text("What to do here", [252, 214, 96], 1, INKC), x + 10, y + 5);
    m.list.forEach((o, i) => { const on = i === m.sel; g.drawImage(text(o.label, on ? CREAM : DIM, 1, INKC), x + 22, y + 16 + i * rowH);
      if (on) PW.ui.cursor(g, x + 6 + (Math.floor(now / 400) % 2), y + 16 + i * rowH); });
  },
};

/* ------------------------------------------------------------ the toys: their stops */
const { blitProp, prop } = PW;
const VERGE_Y = Math.floor(H * 0.83);
const sxOf = (E, p, dx = 0, y = VERGE_Y) => E.groundX(p.x - E.world.camX + dx, y);
prop("sandcastle0", 12, 6, () => {}); prop("sandcastle1", 16, 10, () => {}); prop("sandcastle2", 16, 14, () => {}); prop("dam-stones", 18, 5, () => {}); prop("kite", 7, 7, () => {});
Object.assign(PW.PIECES, {
  // dug and patted up over a minute: a heap, then two towers, then the keep and its flag; left standing when they go
  sandcastle: { layer: "road", stays: true, draw(p, E, LS) { const stage = Math.min(2, Math.floor(p.t / (p.player ? 6 : 20))); /* (a player's: takes shape in a quarter minute, so it reads as what it is: playtest 25 Nov) */ blitProp(E, "sandcastle" + stage, sxOf(E, p, 10), FEET_Y + 1, LS); } },
  // stones laid across the stream where it meets the road's edge, a few at a time; the water stays behind them
  dam: { layer: "road", stays: true, draw(p, E, LS) { if (p.t > 3 || p.player === false) blitProp(E, "dam-stones", sxOf(E, p, 0, VERGE_Y + 1), VERGE_Y + 2, LS); } },
  boat: { layer: "road", draw() {} },
  // a hand bell held up and rung: swinging on its handle, the sound going out from it in rings, dying away with the note
  handbell: { layer: "ground", draw(p, E, LS) {
    const w = E.world, lead = w.lead; if (!lead) return;
    const hx = E.snap(lead.x - w.camXf + 5), hy = FEET_Y - 19, die = Math.max(0, 1 - p.t / 2.6), sw = Math.round(Math.sin(p.t * 11) * 1.4 * die);
    const g = E.g, gold = PW.litCss([236, 192, 76], LS), dark = PW.litCss([164, 116, 40], LS), wood = PW.litCss([120, 84, 52], LS);
    g.fillStyle = wood; g.fillRect(hx, hy, 1, 3);                                                 // the handle, in the hand
    g.fillStyle = gold; g.fillRect(hx - 1 + sw, hy + 3, 3, 1); g.fillRect(hx - 2 + sw, hy + 4, 5, 2);   // the bell, swinging
    g.fillStyle = dark; g.fillRect(hx - 2 + sw, hy + 6, 5, 1); g.fillRect(hx + 1 + sw, hy + 4, 1, 2);
    g.fillStyle = PW.litCss([252, 236, 180], LS);
    for (let k = 0; k < 2; k++) { const u = (p.t * 1.6 + k * 0.5) % 1; if (die <= 0) break;     // the rings of its sound going out
      E.pxRing(hx + sw + 0.5, hy + 5, 3 + u * 9, 2 + u * 6, (1 - u) * 0.8 * die); }
  } },                // the boat itself is the catalog's (paper-boat), set going down the stream
  // a kite on a string from the lead's hand, climbing over its first seconds and leaning with the wind (the gusts move it)
  kite: { layer: "ground", draw(p, E, LS) {
    const w = E.world, lead = w.lead; if (!lead) return;
    const hx = lead.x - w.camXf + 4, hy = FEET_Y - 13, up = Math.min(1, p.t / 8), wind = E.life ? E.life.strength : 0.5;
    const kx = hx + 18 + 22 * up + Math.sin(E.t * 0.6) * 3 * wind, ky = hy - (10 + 60 * up) + Math.sin(E.t * 0.9 + 1) * 2 * wind;
    E.pxLine(hx, hy, kx, ky, PW.litCss([236, 232, 220], LS));
    blitProp(E, "kite", kx, ky + 7, LS);
    E.g.fillStyle = PW.litCss([200, 60, 54], LS);
    for (let i = 1; i <= 4; i++) E.g.fillRect(E.snap(kx - i * 3 + Math.round(Math.sin(E.t * 2 + i) * 1.5)), Math.round(ky + 7 + i * 2), 2, 1);   // its tail of bows
  } },
});
})(typeof self !== "undefined" ? self : this);
