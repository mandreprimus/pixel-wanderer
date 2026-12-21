/* Pixel Wanderer: the world catalog - the events, creatures, meetings and calendar
 * days layered over the base journey. Each entry says where it may happen, when, how rarely,
 * and how it draws itself; the Events manager rolls for them and draws the ones in progress.
 *
 * Fixed landmarks from the catalog (milestones, shrines, the giant's sword, buried bones,
 * aqueducts) are part of the terrain instead: regions.js builds them into the chunks.
 *
 * Rarity is per hour of the wanderer actually running. An entry's `when` narrows it further
 * (night only, autumn only...), so its real frequency is lower than its tier's rate. */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, HORIZON, G0, HW, HH, Rng, gridToRGBA, clamp } = PW;
const { FEET_Y } = PW;   // (gen.js: the shared rows)

const TIER = { common: 8, uncommon: 0.35, rare: 0.05, legendary: 0.004 };   // per hour

/* ---------------------------------------------------------------- small sprites */
const ART = {   // hand-drawn; light from the upper right, cool shade beneath 
  cat: [[
    "..k...k...........",
    "..kk.kk...........",
    "..kkhkk..........t",
    "..kYkYk.........tt",
    "...kpk.khhhhhhhtt.",
    "....kkkkkkkkkkk...",
    "....dkkkkkkkkkd...",
    "....kk.....kk.....",
    "....k.......k.....",
  ], { k: [62, 58, 68], h: [104, 100, 116], d: [36, 32, 40], Y: [236, 214, 90], p: [210, 140, 150], t: [62, 58, 68] }],
  cat2: [[
    "..k...k...........",
    "..kk.kk...........",
    "..kkhkk..........t",
    "..kYkYk.........tt",
    "...kpk.khhhhhhhtt.",
    "....kkkkkkkkkkk...",
    "....dkkkkkkkkkd...",
    ".....kk.....kk....",
    "......k......k....",
  ], { k: [62, 58, 68], h: [104, 100, 116], d: [36, 32, 40], Y: [236, 214, 90], p: [210, 140, 150], t: [62, 58, 68] }],
  chest: [["..hhhhhhhh..", ".GBBbBBbBBG.", ".GBBBBBBBBG.", ".GGGGYYGGGG.", ".GBBBYYBBBG.", ".GdBBBBBBdG.", ".GGGGGGGGGG.",
    "..l..l.l..l.", ".l..l...l..l"], { G: [200, 160, 60], h: [246, 214, 120], B: [126, 80, 42], b: [150, 100, 56], d: [86, 52, 30], Y: [255, 230, 120], l: [190, 170, 140] }],
  chest2: [["..hhhhhhhh..", ".GBBbBBbBBG.", ".GBBBBBBBBG.", ".GGGGYYGGGG.", ".GBBBYYBBBG.", ".GdBBBBBBdG.", ".GGGGGGGGGG.",
    ".l..l..l..l.", "..l..l.l..l."], { G: [200, 160, 60], h: [246, 214, 120], B: [126, 80, 42], b: [150, 100, 56], d: [86, 52, 30], Y: [255, 230, 120], l: [190, 170, 140] }],
  knight: [[
    ".....hS..f",
    "....SSSs.f",
    "....sSSS.f",
    "...RRRRr.f",
    ".hhWWWWWWW",
    "WWWWWWWWWWW",
    ".sWWWWWWs..",
    ".L.L...L.L.",
    ".L..L..L..L",
  ], { S: [196, 200, 212], h: [240, 244, 250], s: [120, 124, 140], f: [200, 60, 60], R: [184, 52, 50], r: [130, 36, 36], W: [232, 226, 214], L: [190, 184, 172] }],
  knight2: [[
    ".....hS..f",
    "....SSSs.f",
    "....sSSS.f",
    "...RRRRr.f",
    ".hhWWWWWWW",
    "WWWWWWWWWWW",
    ".sWWWWWWs..",
    "..L.L.L.L..",
    "...LL...LL.",
  ], { S: [196, 200, 212], h: [240, 244, 250], s: [120, 124, 140], f: [200, 60, 60], R: [184, 52, 50], r: [130, 36, 36], W: [232, 226, 214], L: [190, 184, 172] }],
  pumpkin: [["....g....", "..OhgOO..", ".OhOOOOO.", "OOYOOOYOd", "OOOOOOOOd", "OOYYYYYOd", ".dOYOYOd.", "..ddddd.."],
    { g: [70, 110, 50], O: [230, 120, 30], h: [255, 170, 80], d: [170, 76, 24], Y: [255, 220, 110], _emit: "Y" }],
  // Christmas (light from the upper right, as the rest): a little fir dressed with coloured lights and a star (the bulbs and star shine of themselves), and a big one
  fir: [["....S....", "....h....", "...gGh...", "..gGRGh..", "...gGh...", "..gBGGh..", ".gGGGYGh.", "..gGGGh..", ".gGGRGGh.",
    "gGYGGGBGh", "....t....", "...ttt..."],
    { S: [255, 230, 130], h: [92, 146, 96], G: [50, 104, 70], g: [34, 74, 54], R: [240, 70, 60], B: [90, 150, 250], Y: [255, 212, 90], t: [96, 66, 48], _emit: "SRBY" }],
  bigfir: [["......S......", ".....SWS.....", "......S......", "......G......", ".....gGh.....", "....gGRGh....", ".....gGh.....",
    "....gBGGh....", "...gGGGYGh...", "....gGGGh....", "...gGGRGGh...", "..gGYGGGBGh..", "...gGGGGGh...", "..gGBGGYGGh..",
    ".gGRGGGGGRGh.", "gGGGGYGBGGGGh", ".....ttt.....", "....ppppp....", "....ppppp...."],
    { S: [255, 230, 130], W: [255, 252, 236], h: [92, 146, 96], G: [50, 104, 70], g: [34, 74, 54], R: [240, 70, 60], B: [90, 150, 250],
      Y: [255, 212, 90], t: [96, 66, 48], p: [140, 84, 52], _emit: "SWRBY" }],
  balloon: [[".rrYYrr.", "rrYYYYhr", "rYYrrYYh", "rrYYYYrr", "drrYYrrr", ".drrrrr.", "..dddd..", "...ll...", "...ll...", "..bbbb..", "..dddd.."],
    { r: [200, 70, 60], h: [246, 130, 110], d: [140, 44, 40], Y: [240, 200, 90], l: [90, 70, 60], b: [130, 90, 60] }],
  balloon2: [["..wBBw..", ".wBBwwB.", "wwBBwwBB", "wwBBwwBB", "wwBBwwBB", ".wBBwwB.", ".wBBwwB.", "..wBBw..", "...dd...", "...ll...", "..bbbb..", "..dddd.."],   // tall, in vertical stripes
    { w: [240, 238, 230], B: [60, 110, 190], d: [40, 70, 130], l: [90, 70, 60], b: [130, 90, 60] }],
  balloon3: [["..GGGG..", ".GOOGOO.", "GOGGOGGO", "GGOOGOOG", "OGGOGGOG", ".OGOOGO.", "..dddd..", "...ll...", "..bbbb..", "..dddd.."],                 // round, in chevrons
    { G: [80, 160, 90], O: [236, 150, 50], d: [50, 100, 60], l: [90, 70, 60], b: [130, 90, 60] }],
  balloon4: [[".pYpRYp.", "YpRYpYRp", "RYpRYpRY", "pRYpRYpR", "YpRYpRYp", ".RYpRYp.", "..pddp..", "...ll...", "...ll...", "..bbbb.."],                 // patchwork
    { p: [170, 90, 170], Y: [240, 210, 100], R: [210, 80, 70], d: [110, 60, 110], l: [90, 70, 60], b: [130, 90, 60] }],
  ferry: [[
    ".....m......",
    "....hwm.....",
    "...hwwm.....",
    "..hwwwm.....",
    ".hwwwwm.....",
    "hwwwwsm..f..",
    ".....m...ff.",
    "hbbbbbbbbbbb",
    ".BbbbbbbbbB.",
    "..BBBBBBBB..",
    ".~~.~~.~~.~~",
  ], { w: [236, 232, 220], h: [255, 255, 250], s: [190, 186, 180], m: [96, 74, 60], f: [200, 60, 60], b: [140, 96, 66], B: [92, 60, 42], "~": [200, 226, 240] }],
  jelly: [[
    "..hhh..",
    ".hPPPp.",
    "pPPpPPp",
    "ppppppp",
    "p.t.t.p",
    "t..t..t",
    ".t..t..",
  ], { p: [190, 150, 250], P: [236, 210, 255], h: [255, 244, 255], t: [160, 120, 230], _emit: "pPht" }],
  snailhouse: [[
    "....h....",
    "...RRR...",
    "..hRRRr..",
    ".rRRRRRr.",
    ".WWWWWWs.",
    ".WYWWYWs.",
    ".WWWDWWs.",
    ".WWWDWWs.",
    "BBBBBBBBB",
  ], { R: [176, 64, 52], h: [226, 110, 90], r: [120, 40, 34], W: [232, 222, 194], s: [184, 172, 150], Y: [255, 220, 120], D: [90, 64, 48], B: [120, 110, 100], _emit: "Y" }],
  frog: [[".hh..hh.", "hyGhhyG.", "GGGGGGGG", "sGGGGGGs", ".ss..ss."], { h: [160, 226, 120], G: [104, 182, 84], s: [56, 120, 70], y: [20, 20, 20] }],
};
// the lights' second state: each bulb takes the next colour, so they twinkle slowly in turn (Christmas, below)
for (const k of ["fir", "bigfir"]) ART[k + "2"] = [ART[k][0].map((r) => r.replace(/[RBY]/g, (c) => ({ R: "B", B: "Y", Y: "R" })[c])), ART[k][1]];
const sprites = {};
const art = (name) => sprites[name] || (sprites[name] = gridToRGBA(ART[name][0], ART[name][1]));

/* The waking stag: stars as points on a 16x12 grid. */
const STAG = [[2, 0], [3, 2], [1, 2], [4, 3], [5, 4], [4, 5], [5, 6], [7, 6], [10, 6], [12, 6], [13, 5], [13, 8], [12, 11],
  [10, 8], [9, 11], [7, 8], [6, 11], [5, 8], [4, 11], [0, 1], [6, 2], [7, 1]];
const STAG_LINES = [[19, 0], [0, 1], [1, 3], [2, 3], [20, 1], [21, 20], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10],
  [10, 11], [11, 12], [9, 13], [13, 14], [8, 15], [15, 16], [6, 17], [17, 18]];

/* ---------------------------------------------------------------- helpers */
const any = null;
const day = (w) => w.sun()[0] > 2, night = (w) => w.sun()[0] < -10, dusk = (w) => { const e = w.sun()[0]; return e < 4 && e > -8 && w.date().getHours() >= 12; };
const dawn = (w) => { const e = w.sun()[0]; return e < 6 && e > -8 && w.date().getHours() < 12; };
const is = (...xs) => (w) => xs.includes(w.weather);
const season = (...xs) => (w) => xs.includes(w.season);   // (the season's name: for what is a date - a festival, a story's chapter - not for what the weather or the plants decide)
/* What follows from the climate (world.temp, land, rising: climate.js), for the catalog's `when` instead of a season's
 * name: warm(c)/cold(c) the air now; snowLies; blooming (blossom out); inLeaf (the trees in full leaf, not yet turning);
 * turning (autumn's colour, leaves coming down); insects (warm enough to fly: 12 C); breeding (the year rising, the first
 * leaves out: nests, birdsong); migrating (the year turning: the first leaves of spring or autumn's colour coming). */
const warm = (c) => (w) => w.temp >= c, cold = (c) => (w) => w.temp <= c;
const snowLies = (w) => w.land.snow > 0, blooming = (w) => w.land.bloom > 0, inLeaf = (w) => w.land.leaf >= 0.9 && w.land.turn < 0.5;
const turning = (w) => w.land.turn > 0.3 && w.land.fall < 0.95, insects = (w) => w.temp >= 12 && !["rain", "storm", "snow"].includes(w.weather);
const breeding = (w) => w.rising && w.land.leaf > 0.1, migrating = (w) => (w.rising && w.land.leaf > 0.1 && w.land.leaf < 0.95) || (!w.rising && w.land.turn > 0.2 && w.land.fall < 0.8);
const all = (...fs) => (w) => fs.every((f) => f(w));
const md = (w) => { const d = w.date(); return [d.getMonth() + 1, d.getDate()]; };
const xmas = (w) => { const [m, d] = md(w); return m === 12 && d >= 21 && d <= 25; };   // Christmas: the solstice to the Day
const windy = (w) => w.wind > 11;   // (the wind runs 4 to 12, and only a storm took it past 13: kites, which want a clear windy day, could never fly)
const calm = (w) => w.wind < 8;
const midday = (w) => { const h = w.date().getHours(); return h >= 11 && h < 15 && w.sun()[0] > 20; };
/* Shared by the catalog files: fade in and out over a life; positions on the near ("back") layer and
 * the far hills, locked to their layer's pixel grid so things there never wobble against it; a start
 * just beyond the right edge; a fixed prop on the road; a lit window at night. */
const fade = (e, a = 20, b = a) => Math.max(0, Math.min(1, e.t / a, (e.dur - e.t) / b));
/* A wash laid over the picture in flat bands (edges: the rows where they meet; style(b): band b's fill, or null for
 * none). Where two bands meet, their two rows are shared out in short strokes of uneven length, each stroke wholly
 * one band or the other: a ragged, painted edge, never a ruled or dashed line. shift slides the strokes (drift). */
const bandWash = (g, x1, edges, style, shift = 0) => {
  const other = (x, salt) => PW.hash01(Math.floor((x - shift) / 5), salt) < 0.22 || PW.hash01(Math.floor((x - shift + 2) / 9), salt + 7) < 0.18;
  const row = (y, mine, theirs, salt) => { for (let x = 0; x < x1;) { const o = other(x, salt); let e = x + 1; while (e < x1 && other(e, salt) === o) e++;
      const s = o ? theirs : mine; if (s) { g.fillStyle = s; g.fillRect(x, y, e - x, 1); } x = e; } };
  for (let b = 0, n = edges.length - 1; b < n; b++) { const ya = edges[b], yb = edges[b + 1], s = style(b), top = b > 0 ? 1 : 0, bot = b < n - 1 ? 1 : 0;
    if (s) { g.fillStyle = s; g.fillRect(0, ya + top, x1, yb - ya - top - bot); }
    if (top) row(ya, s, style(b - 1), 300 + b * 2); if (bot) row(yb - 1, s, style(b + 1), 301 + b * 2); } };
const backX = (E, e) => E.snap(e.x) + E.snap(-E.world.camX * 0.55);
const startBack = (E, m = 60) => E.snap(E.world.camX * 0.55 + W + m);
const farX = (E, e) => E.snap(e.x) + E.snap(-E.world.camX * 0.08);
const hsl = (h, s, l) => { const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; };
PW.hslRgb = hsl;   // (hue in degrees, s and l 0..1) as [r, g, b]
/* A candle's flame: a small fire automaton (air.js) per candle, its heat how bright it burns - it gutters and steadies as a
 * flame does, never on a timer. */
const CANDLES = new Map();
const candle = (E, key, x = W / 2) => { let f = CANDLES.get(key); if (!f) { if (CANDLES.size > 200) CANDLES.clear(); CANDLES.set(key, f = new PW.Flame(0, 6, [[255, 240, 190], [255, 196, 100], [240, 130, 50], [190, 74, 36]], key.length * 7919 + key.charCodeAt(key.length - 1))); }
  if (f.t !== E.t) { f.step(E.dtLast ?? 1 / 30, 1, E.life ? -E.life.airAt(Math.max(0, Math.min(W, x))) : 0); f.t = E.t; } return Math.min(1, 0.4 + f.heat()); };
const FAR_FIRE = [[255, 240, 190], [255, 196, 90], [238, 128, 46], [190, 70, 34]];   // a bonfire seen far off (air.js Flame: hottest first)
/* The far hills barely move (a pixel a second), so things there start in view, not beyond the edge. */
const startFar = (E) => E.snap(E.world.camX * 0.08 + W * (0.55 + 0.3 * E.world.rng.random()));
const ahead = (E, m = 40, y = FEET_Y) => E.offRight ? E.offRight(y, m) : E.world.camX + W + m;   // just past the edge at that row (the ground recedes)
const fixed = (E, e, name, y, LS, o) => { const sx = E.groundX(e.x - E.world.camX, y); PW.blitProp(E, name, sx, y, LS, o); return sx > -80; };   // on the receding ground at its foot's row

/* Something standing on the ground, drawn as the props are (props.js blitProp): its shadow (and a lamp's) first, lit by the
 * scene, shaded where a tree's shadow falls on it, and put into the depth and facing maps. src: {w, h, rgba, emit}; x, y
 * its feet (centre, on screen). Every figure and creature an entry draws goes through here or blitProp. */
function stand(E, key, src, x, y, LS, flip = false, par, ground, up, air = 1) {   // par: its pace, when it is not on the ground (hazed by the lens: engine.hazeOfRow); ground: the row under it when it is in the air (its shadow falls there); up: drawn at 2x in the 960-space fx layer; air: the share of the depth's haze it takes
  // (near the eye and against the sky there is nothing for the depth's haze to set it apart from, and the true air of a few dozen metres is clear:
  // it takes less of the haze the higher it is over the horizon)
  const aloft = ground != null && y < HORIZON ? Math.max(0, 1 - (HORIZON - y) / 40) : 1;
  const h = E.hazeOfRow(LS, y, par) * aloft * air, x0 = E.snap(x - src.w / 2), top = y - src.h + 1, gr = ground ?? y;
  if (gr > G0 && E.life) { if (E.shadow) E.shadow.addMoving(key, src, x0, top, gr, flip, LS); }   // (a lamp's shadow of it: the light's own, light.js)
  const s = E.sprite(key, src, LS, h, flip);
  if (up) { E.g.drawImage(s, x0 * 2, top * 2, s.width * 2, s.height * 2); return s; }
  const gp = E.gbPar; if (par != null) E.gbPar = par;   // (in the G-buffer at its own pace)
  E.blit(s, x0, top); E.gbPar = gp;
  if (ground == null && y > G0 && E.shadeStanding) E.shadeStanding(key, src, h, flip, s, x0, top, y, LS);
  return s;
}
/* A kite's cloth is bellied by the wind and leans well back, its face to the sky: turned out from its middle, toward the light on the lit side (facings, not painted tones). */
const kiteCloth = (L, cx, cy, rx, ry, draw) => L.material("silk", () => L.faced((xx, yy) => [(xx + 0.5 - cx) / rx * 0.3, (yy + 0.5 - cy) / ry * 0.12 - 0.8], draw));
const diamondKite = (c) => (L) => L.material("silk", () => { for (const [side, x0, x1] of [[-1, 0, 3], [1, 3, 5]]) L.faced([side * 0.4, side > 0 ? -0.85 : -0.6], () => { const k = side > 0 ? c : c.map((v) => v * 0.88 | 0); L.rect(Math.max(1, x0), 0, Math.min(4, x1), 5, k); L.rect(x0, 1, x1, 3, k); }); L.faced([0.1, -0.9], () => L.rect(2, 0, 3, 2, c.map((v) => Math.min(255, v * 1.2 + 24 | 0)))); });   // (its two halves bent back along the spine, one more to the light than the other, the far one in the shade of the spine)
/* A solid thing the entry paints itself (a kite, a balloon, a sail, a cart), made once as a picture (props.js drawnPic) and drawn as
 * a figure is: lit by its facings, in its material, hazed, in the G-buffer, shadowed. x its centre, y its bottom row on screen; the
 * key carries what changes its shape; paint(L, w, h) draws it unlit. o: { flip, par, ground (the row under it when it is in the air),
 * up (x, y in art pixels, drawn at 2x in the fx layer), air (the share of the depth's haze it takes: 1) }. */
function drawn(E, key, w, h, x, y, LS, paint, o = {}) { return stand(E, "dr|" + key, PW.drawnPic("dr|" + key, w, h, paint), x, y, LS, !!o.flip, o.par, o.ground, o.up, o.air); }
PW.drawn = drawn;
/* Draw a sprite tinted by the scene at low-res (x, y = feet, centre). */
function blitArt(E, name, x, y, LS, flip = false, par) { return stand(E, "ev|" + name, art(name), x, y, LS, flip, par); }

/* ---------------------------------------------------------------- the catalog */
/* layer: "space" (with the sky, before the clouds: what is beyond the air), "sky" (after clouds), "far" (after the far hills), "back" (just behind the road, moving
 * with the near layer: towns, shrines), "road" (on the road, under the travelers), "ground" (over
 * the travelers), "fx" (effects, 960-space). init(e, E) sets up an instance; draw(e, E, LS, dt) returns false when done. */
const CATALOG = [
  /* ---- sky and celestial */
  { id: "green-flash", variants: 3, name: "Green flash", tier: "uncommon", regions: ["skyreach", "glimmerfen", "tidewatch", "saltglass"],
    when: all(is("clear"), (w) => w.date().getHours() >= 12 && Math.abs(w.sun()[0] - 0.3) < 0.4), dur: 2.5, layer: "fx",
    // a green glow as the last of the sun goes; a thin green rim along its top edge; or a green spark lifting off it, twice
    init(e) { e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E) {
      const [x, y] = PW.skyXY(...E.world.sun()), k = Math.sin(Math.PI * e.t / e.dur), g = E.g;
      if (e.v === 1) { E.emit(Math.round(x - 4), Math.round(y - 1), 8, 1, [110, 255, 150], 0.9 * k);
        E.emit(Math.round(x - 2), Math.round(y - 2), 4, 1, [170, 255, 200], 0.6 * k); return; }   // light, not paint
      if (e.v === 2) { const blink = Math.sin(e.t / e.dur * Math.PI * 4) > 0 ? 1 : 0.2; E.fx.glow.draw(g, x * 2, (y - 3 - e.t) * 2, 1.5, [90, 255, 140], 1.4 * k * blink); return; }
      E.fx.glow.draw(g, x * 2, (y + 2) * 2, 4, [90, 255, 140], 1.2 * k);
    } },
  { id: "sun-dogs", name: "Sun dogs", tier: "uncommon", regions: ["frostspire"], when: all(is("clear"), (w) => { const e = w.sun()[0]; return e > 3 && e < 30; }, cold(-2)),   // (ice crystals in the cold air)
    dur: 600, layer: "fx", variants: 3,
    // both dogs and the whole halo; a single dog with the halo showing only above it; or both dogs, a pillar of light
    // through the sun and the upper tangent arc on the halo's crown
    init(e) { const r = new Rng(e.seed + 5); e.v = r.integers(3); e.side = r.random() < 0.5 ? -1 : 1; },
    draw(e, E) {
      const [x, y] = PW.skyXY(...E.world.sun()), k = Math.min(1, e.t / 30, (e.dur - e.t) / 30), g = E.g;
      for (const s of e.v === 1 ? [e.side] : [-1, 1]) E.fx.glow.draw(g, (x + s * 34) * 2, y * 2, 4, [255, 230, 200], 1.6 * k);
      E.pxArc(x, y, 35, 33.5, e.v === 1, [[255, 240, 220], 0.3 * k]);   // the 22-degree halo: light in whole art pixels
      if (e.v === 2) { E.emit(Math.round(x) - 1, Math.round(y) - 24, 2, 48, [255, 236, 210], 0.25 * k);   // the pillar
        E.pxArc(x, y - 47, 14, 12.5, false, [[255, 240, 220], 0.35 * k]); }   // the upper tangent arc, a wing on the halo's crown
    } },
  { id: "noctilucent", name: "Noctilucent clouds", tier: "rare", regions: ["frostspire", "skyreach"],
    when: all((w) => { const m = w.date().getMonth(); return m >= 4 && m <= 7; }, (w) => { const e = w.sun()[0]; return e < -5 && e > -14; }, is("clear")), dur: 1500,   // (the real sky's: the mesosphere's ice in the weeks round the June solstice) layer: "fx",
    init(e) { const r = new Rng(e.seed); e.wisps = Array.from({ length: 9 }, () => [r.uniform(-100, HW), r.uniform(40, 170), r.uniform(80, 200), r.uniform(0, 6)]); },
    draw(e, E) {
      const g = E.g, k = Math.min(1, e.t / 60, (e.dur - e.t) / 60);
      // rippled rows of thin cloud lit by the sun below the horizon (their own light against the night: emit), in art
      // pixels, broken into dashes, drifting on the high wind
      // each a band of feathery ripples: a few rows following one long slow wave, every row a run of short crests that
      // thins out toward the band's ends (no ruled lines), lit from below the horizon (their own light against the night)
      for (const [x0, y, ln, ph] of e.wisps) for (let j = 0; j < 3; j++) {
        const x = x0 - E.t * 2;
        for (let u = 0; u <= ln; u += 2) {
          const t = u / ln, env = Math.sin(Math.PI * t) * (1 - 0.25 * j), cy = y + j * 4 + Math.sin(t * 5 + ph + j * 0.7) * 6 + Math.sin(u * 0.21 + j) * 1.5;
          if (PW.hash01(Math.floor((u + j * 7) / 6), Math.floor(ph * 100) + j) > 0.35 + 0.6 * env) continue;   // broken into crests, sparser at the ends
          E.emit(Math.round((x + u) / 2), Math.round(cy / 2), 1, 1, [120, 200, 255], 0.5 * k * (0.35 + 0.65 * env));
        }
      }
    } },
  { id: "heat-lightning", variants: 3, name: "Heat lightning", tier: "uncommon", regions: ["greenmere", "skyreach", "saltglass"],
    when: all(warm(15), night), dur: 300, layer: "fx",   // (a warm night's far storms)
    // flickers anywhere in the sky; one far storm cell flickering in bursts in the same place; or sheets along the horizon
    draw(e, E) {
      const r = E.world.rng;
      if (e.v === 0 && r.random() < 0.02) e.flashes.push([r.uniform(40, HW - 40), r.uniform(60, 220), 0.4]);
      if (e.v === 1 && r.random() < 0.012) for (let j = 0; j < 2 + r.integers(3); j++) e.flashes.push([e.cx + r.uniform(-20, 20), e.cy + r.uniform(-12, 12), 0.25 + j * 0.12]);
      if (e.v === 2 && r.random() < 0.015) { const x0 = r.uniform(0, HW * 0.6); for (let j = 0; j < 5; j++) e.flashes.push([x0 + j * 70, HORIZON * 2 - 30 + r.uniform(-8, 8), 0.35]); }
      for (const f of e.flashes) { E.fx.glow.draw(E.g, f[0], f[1], e.v === 2 ? 50 : 100, [170, 120, 255], f[2] * 2.5, false); f[2] -= (E.dtLast ?? 1 / 30) / 2; }   // a flash inside a cloud: light, no body
      e.flashes = e.flashes.filter((f) => f[2] > 0);
    }, init(e) { const r = new Rng(e.seed + 5); e.flashes = []; e.v = r.integers(3); e.cx = r.uniform(120, HW - 120); e.cy = r.uniform(90, 180); } },
  { id: "double-rainbow", variants: 3, name: "Double rainbow", tier: "uncommon", regions: ["greenmere", "emberwood", "tidewatch", "bramblemoor"],
    when: (w) => day(w) && w.weather === "clear" && ((["rain", "storm"].includes(w.weatherPrev) && w.weatherT < 1) || w.sunshower() > 0.5), dur: 240, layer: "sky",
    // the double bow; a single bright one; or only one foot of it, standing on the land where the shower still falls
    init(e) { const r = new Rng(e.seed + 5); e.v = r.integers(3); e.side = r.random() < 0.5 ? -1 : 1; },
    draw(e, E) {
      const g = E.g, k = Math.min(1, e.t / 20, (e.dur - e.t) / 40), [sel, saz] = E.world.sun();
      // the bow rings the point opposite the sun - as far below the horizon as the sun is above it - at 42 degrees (the
      // second at 51), all through the painted sky's own map (skyXY): the higher the sun, the lower and smaller the arc
      // over the land, gone by 42 degrees; a morning bow stands in the west, an evening one in the east
      const {cx,cy,deg}=PW.antisolar(sel,saz);   // (px a degree up)
      const bands = [[255, 60, 60], [255, 150, 50], [255, 230, 80], [80, 200, 90], [70, 130, 255], [140, 80, 220]];
      if (e.v === 2) { g.save(); g.beginPath(); g.rect(e.side < 0 ? 0 : cx + 40, 0, e.side < 0 ? cx - 40 : W, H); g.clip(); }
      for (const [r0, a] of e.v === 0 ? [[42 * deg, 0.4], [51 * deg, 0.17]] : [[42 * deg, e.v === 1 ? 0.52 : 0.45]]) bands.forEach((c, i) => {   // the secondary bow's colours run the other way
        const r = Math.round(r0 - i * 2 * (r0 > 46 * deg ? -1 : 1));
        E.pxArc(cx, cy, r + 1, r - 1, true, [c, a * k]);   // light, not paint
      });
      if (e.v === 2) g.restore();
    } },
  { id: "comet", name: "Comet", tier: "legendary", regions: any, when: night, dur: 3600 * 8, layer: "space", nights: 5,
    // in art pixels, drawn with the sky before the clouds (it is out in space). A head of a few pixels; a
    // tail fanning up and to the right, away from the sun: seven rays, each a regular stair of pixels (2 across 1 up,
    // 3 across 1 up...), fading in four steps and breaking up toward its end. It does not move in an evening.
    draw(e, E) {
      const k = Math.min(1, e.t / 120, (e.dur - e.t) / 120), x = Math.round(e.x / 2), y = Math.round(e.y / 2), col = [225, 240, 255];   // its light, at four levels
      [[1, 4], [1, 3], [2, 5], [1, 2], [3, 5], [2, 3], [3, 4]].forEach(([up, across], j) => {
        const len = 62 + ((j * 37) % 5) * 9 - Math.abs(j - 3) * 6;
        for (let d = 2; d < len; d++) {
          const f = d / len; if (f > 0.45 && PW.hash2(d, j, 77) < (f - 0.45) * 1.6) continue;
          E.emit(x + d, y - Math.floor(d * up / across), 1, j === 3 && d < 14 ? 2 : 1, col, k * [0.5, 0.34, 0.2, 0.1][Math.min(3, Math.floor(f * 4))]);
        }
      });
      E.emit(x - 2, y - 1, 5, 3, col, k * 0.55); E.emit(x - 1, y - 2, 3, 1, col, k * 0.55); E.emit(x - 1, y + 2, 3, 1, col, k * 0.55);
      E.emit(x - 1, y - 1, 3, 3, col, k * 0.45); E.emit(x, y, 1, 1, [255, 255, 255], k * 0.6);
    }, init(e) { const r = new Rng(e.seed); e.x = r.uniform(HW * 0.2, HW * 0.6); e.y = r.uniform(70, 160); } },
  { id: "red-moon", name: "Red moon", tier: "rare", regions: any, when: (w) => { const m = w.sky.moon(w.now);
      return night(w) && m[0] > 0 && m[0] < 25 && m[1] > 100 && m[1] < 260; },   // low, and on screen
    dur: 3600, layer: "none", sky: { moonCol: [214, 104, 66], moonR: 9, moonK: 0.5, moonFace: "red" } },   // (its own face and its light: clock.js moonList, moonFace)
  { id: "harvest-moon", name: "Harvest moon", tier: "calendar", regions: any,
    when: (w) => { const [m, d] = md(w), p = w.sky.moon(w.now);
      return ((m === 9 && d >= 7) || (m === 10 && d <= 7)) && Math.abs(p[2] - 14) < 1.2 && p[0] > -2; },   // the full moon nearest the September equinox
    dur: 600, layer: "none", sky: { moonCol: [255, 186, 96], moonR: 10, moonFace: "harvest" } },
  { id: "constellation", name: "Waking constellation", tier: "legendary", regions: any, when: all(night, is("clear")), dur: 1800, layer: "fx",
    draw(e, E) {
      const g = E.g, k = Math.min(1, e.t / 90, (e.dur - e.t) / 90), x0 = e.x - e.t * 0.12, y0 = 36, s = 14;
      // its lines as a chart draws them: dots, an art pixel each, spaced along the way - faint light
      for (const [a, b] of STAG_LINES) { const ax = x0 + STAG[a][0] * s, ay = y0 + STAG[a][1] * s, bx = x0 + STAG[b][0] * s, by = y0 + STAG[b][1] * s, n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 8));
        for (let q = 1; q < n; q++) E.emit(Math.round((ax + (bx - ax) * q / n) / 2), Math.round((ay + (by - ay) * q / n) / 2), 1, 1, [190, 210, 255], 0.5 * k); }
      for (const [px, py] of STAG) {
        E.fx.glow.draw(g, x0 + px * s, y0 + py * s, 1, [230, 236, 255], 1.3 * k * (0.8 + 0.2 * Math.sin(E.t * 2 + px)));
        E.emit(Math.round((x0 + px * s - 1) / 2), Math.round((y0 + py * s - 1) / 2), 1, 1, [255, 255, 255], k);   // its core: the art pixel at the middle of its glow
      }
    }, init(e) { e.x = new Rng(e.seed).uniform(HW * 0.3, HW * 0.7); } },
  { id: "paper-birds", name: "Paper-bird migration", tier: "rare", regions: any, when: all(day, migrating, is("clear", "overcast")), dur: 40, layer: "fx",
    init(e) { const r = new Rng(e.seed); e.y = r.uniform(80, 170); e.n = r.integers(7, 13); e.dir = e.rising === false ? -1 : 1; },   // (south as the year falls: events.start notes rising)
    draw(e, E, LS) {
      const g = E.g, x0 = e.dir < 0 ? HW + 40 - e.t * 34 : -200 + e.t * 34;
      // a V behind its leader, one arm above and one below; each a folded bird in art pixels (two units of this pass),
      // far enough from the next that no two touch: a body
      // with a beak, two wings of two short strokes each, which beat up, level, down; paper white on the side the sun
      // is, a grey fold on the other
      const P = (x, y, w, h, c) => { g.fillStyle = c;
        g.fillRect(Math.round(x / 2) * 2, Math.round(y / 2) * 2, w * 2, h * 2); }, pale = PW.litCss([246, 242, 232], LS), fold = PW.litCss([196, 194, 200], LS);
      for (let k = 0; k < e.n; k++) {
        const x = x0 + Math.abs(k - e.n / 2) * 30 * -e.dir, y = e.y + (k - e.n / 2) * 9, b = Math.sin(E.t * 2.4 + k * 1.3), up = b > 0.4 ? -1 : b < -0.4 ? 1 : 0;
        P(x - 2, y, 2, 1, pale); P(x + (e.dir > 0 ? 2 : -4), y, 1, 1, fold);
        for (let q = 1; q <= 2; q++) { P(x - 2 - q * 4, y + up * q * 2, 2, 1, e.dir > 0 ? fold : pale); P(x - 2 + q * 4, y + up * q * 2, 2, 1, e.dir > 0 ? pale : fold); }
      }
      return x0 > -260 && x0 < HW + 260;
    } },
  { id: "kites", variants: 12, name: "Kites", tier: "uncommon", regions: ["greenmere", "tidewatch", "bramblemoor"], when: all(day, windy, is("clear", "overcast")), dur: 400, layer: "far",
    // (their colours the dye's own, the light comes after) four kinds of kite (diamond with bows, box kite, long snake, bird), each flown on a string from the ground
    init(e) { const r = new Rng(e.seed);
      e.kites = Array.from({ length: r.integers(1, 5) }, () => [r.uniform(60, W - 60), r.uniform(50, 110), [[224, 66, 60], [84, 138, 232], [250, 212, 92], [112, 206, 98], [214, 116, 208]][r.integers(5)], r.uniform(0, 6), r.integers(4)]); },
    draw(e, E, LS) {
      // each goes up from behind the hill where it is flown and is brought down again at the end (nothing appears out of
      // nowhere); it rides the one wind: pushed downwind and higher in a gust, sinking in a lull
      const g = E.g, k = Math.min(1, e.t / 30, (e.dur - e.t) / 30), up = k * k * (3 - 2 * k);
      for (let n = 0; n < e.kites.length; n++) { const [x0, y0, c, ph, kind] = e.kites[n];
        const hand = x0 - e.t * 0.02, K = PW.kiteAt(E, (e.ks || (e.ks = []))[n] || (e.ks[n] = {}), hand, G0 + 4, (G0 + 4 - y0) * 1.15, 0.55);   // (flown on the one wind: motion.js kiteAt)
        const x = E.snap(K.x), y = Math.round(G0 - 2 - (G0 - 2 - K.y) * up);
        if (y >= G0 - 1) continue;
        g.fillStyle = PW.litCss([210, 210, 206], LS);                              // the string, sagging down to someone out of sight: a broken line
        for (let j = 0; j < 24; j += 2) { const t = j / 24; g.fillRect(E.snap(x + (hand - x) * t), Math.round(y + 3 + t * (G0 - 4 - y) + Math.sin(t * Math.PI) * 6), 1, 1); }
        const near = E.groundPar(H * 0.83);   // (flown by someone at the verge of the road: as near, and through as little air, as what stands there)
        const bit = (col, w, h, bx, by) => PW.drawn(E, `kbit|${col}|${w}|${h}`, w, h, bx + w / 2, by + h - 1, LS, (L) => L.material("silk", () => L.faced([0, -0.8], () => L.rect(0, 0, w, h, col))), { ground: 0, par: near });   // (its tail and bows: of its own cloth, in its own light)
        const ck = c.join(","), O = { ground: G0 + 4, par: near };
        const cloth = kiteCloth;
        if (kind === 0) {                                                            // diamond, with bows down its tail
          PW.drawn(E, "kite0|" + ck, 5, 5, x, y + 2, LS, diamondKite(c), O);
          for (let j = 1; j < 7; j++) { const [dx, dy] = K.tail(j); bit([240, 240, 236], j % 2 ? 2 : 1, 1, E.snap(x + dx), Math.round(y + 2 + dy)); }
        } else if (kind === 1) {                                                     // box kite: two open cells on struts
          const wood = [190, 132, 66];   // split bamboo
          PW.drawn(E, "kite1|" + ck, 5, 8, x, y + 3, LS, (L) => { cloth(L, 2.5, 4, 2.5, 4, () => { L.rect(0, 0, 5, 3, c); L.rect(0, 5, 5, 8, c); });
            L.material("wood", () => L.faced([0, -0.8], () => { L.rect(0, 3, 1, 5, wood); L.rect(4, 3, 5, 5, wood); })); }, O);
        } else if (kind === 2) {                                                     // snake: a head and a long rippling body
          PW.drawn(E, "kite2|" + ck, 3, 3, x, y + 1, LS, (L) => cloth(L, 1.5, 1.5, 1.5, 1.5, () => L.rect(0, 0, 3, 3, c)), O);
          for (let j = 1; j < 14; j++) { const [dx, dy] = K.tail(j); bit(j % 2 ? c.map((v) => v * 0.6 | 0) : c, 2, 2, E.snap(x + dx * 1.2 - K.dir * j * 0.4), Math.round(y + dy * 0.3)); }
        } else {                                                                     // bird, wings out, the wingtips flexing
          const f = K.tailSt.flap * Math.sin(K.tailSt.ph + ph) > 0.2 ? 1 : 0;   // (its wingtips flexing as its cloth flaps in the wind)
          PW.drawn(E, "kite3|" + ck + "|" + f, 13, 5, x, y + 2, LS, (L) => L.material("silk", () => L.faced([0.1, -0.85], () => { L.rect(5, 1, 8, 3, c); L.rect(2, 1 - f, 5, 2 - f, c); L.rect(8, 1 - f, 11, 2 - f, c);
            L.rect(0, 2 - f * 2, 2, 3 - f * 2, c); L.rect(11, 2 - f * 2, 13, 3 - f * 2, c); })), O);
          bit(c.map((v) => v * 0.66 | 0), 1, 2, x, y + 1);   // its keel
        }
      }
    } },
  { id: "balloons", variants: 10, name: "Hot-air balloons", tier: "uncommon", regions: ["greenmere", "skyreach", "saltglass", "jadestep"], when: all(day, calm, is("clear")), dur: 900, layer: "far",
    init(e) { const r = new Rng(e.seed);
      e.b = Array.from({ length: r.integers(1, 5) }, () => [r.uniform(-40, W), r.uniform(40, 120), r.uniform(1, 3), ["balloon", "balloon2", "balloon3", "balloon4"][r.integers(4)]]); },
    draw(e, E, LS) { for (const [x0, y, v, kind] of e.b) blitArt(E, kind, x0 + e.t * (v * 0.15 - E.world.speed * 0.08), y + Math.sin(E.t * 0.3 + x0) * 2, LS, false, PW.PAR.far); } },
  { id: "sky-ferry", variants: 3, name: "Sky ferry", tier: "uncommon", regions: ["skyreach"], when: day, dur: 220, layer: "far",
    // one ferry crossing; two in convoy, the second higher and further off; or one crossing the other way, low
    init(e) { const r = new Rng(e.seed); e.y = r.uniform(50, 100); e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      if (e.v === 2) { blitArt(E, "ferry", -20 + e.t * 2.2, e.y + 20 + Math.sin(E.t * 0.7) * 1.5, LS, false, PW.PAR.skyfar); return; }
      blitArt(E, "ferry", W + 20 - e.t * 2.4, e.y + Math.sin(E.t * 0.8) * 1.5, LS, true, PW.PAR.skyfar);
      if (e.v === 1) blitArt(E, "ferry", W + 70 - e.t * 2.1, e.y - 16 + Math.sin(E.t * 0.8 + 1) * 1.5, LS, true, PW.PAR.far);
    } },
  { id: "ridge-lanterns", name: "Lantern procession on the ridge", tier: "rare", regions: any, when: night, dur: 500, layer: "fx",
    init(e) { e.y = new Rng(e.seed).uniform(HORIZON * 2 - 30, HORIZON * 2 - 6); },
    draw(e, E) { for (let k = 0; k < 9; k++) { const x = -60 + e.t * 2.2 - k * 12; E.fx.glow.draw(E.g, x, e.y + Math.sin(k * 1.7) * 2, 1, [255, 200, 120], candle(E, "proc" + k, Math.max(0, Math.min(W, x / 2)))); } } },   // (each its candle's own flame in the air there)
  { id: "fire-festival", name: "Distant fire festival", tier: "rare", regions: ["emberwood", "greenmere", "bramblemoor"], when: night, dur: 1200, layer: "far",
    // a bonfire on the far hills (it stands there and scrolls with them; nearer things hide it): a flame of the fire
    // automaton (air.js Flame) fed up over the first minutes and let burn down at the end, leaning with the one air, its
    // smoke rising in a thread, its light one of the world's lights; dancers going round it, dark against it
    init(e, E) { e.x = E.world.camX * 0.08 + new Rng(e.seed).uniform(W * 0.15, W * 0.85); e.fl = new PW.Flame(3, 12, FAR_FIRE, e.seed); },
    draw(e, E, LS) {
      const x = farX(E, e), y = (E.topOf("far", x) ?? Math.round(HORIZON) - 5) + 1, g = E.g, fuel = Math.min(1, e.t / 90, (e.dur - e.t) / 120), air = E.life ? -E.life.airAt(Math.max(0, Math.min(W, x))) : 0;
      e.fl.step(E.dtLast ?? 1 / 30, fuel, air); const heat = e.fl.heat();
      if (x < -20 || x > W + 20) return true;
      e.fl.draw(g, x, y);
      if (fuel > 0.3) E.chimneySmoke([[x, y - 12, 1, e.seed % 97]], 0, LS, fuel);
      g.fillStyle = PW.litCss([30, 20, 24], LS);
      for (let k = 0; k < 6; k++) { const a = E.t * 0.9 + k * Math.PI / 3, dx = Math.cos(a) * 6; if (Math.sin(a) < 0 || fuel < 0.4) continue;
        g.fillRect(Math.round(x + dx), y - 2, 1, 3); }   // those in front of the fire
      return true;
    } },
  { id: "star-fall", name: "Star-fall snow", tier: "legendary", regions: any, when: all(night, is("clear"), cold(0)), dur: 600, layer: "fx",
    init(e) { e.p = []; },
    // tiny stars coming down like snow, drifting on the one air; each lands where it falls (on the verge, the road, the
    // near hills: a height of its own) and lies there glowing, going out over some seconds
    draw(e, E) {
      const r = E.world.rng, dt = E.dtLast ?? 1 / 30;
      if (e.t < e.dur - 30 && r.random() < 0.5) e.p.push([r.uniform(0, HW), -5, r.uniform(8, 20), r.uniform(0, 6), r.uniform(HH * 0.62, HH * 0.92), 0]);
      for (const p of e.p) {
        if (p[5] > 0) { p[5] += dt; E.fx.glow.draw(E.g, p[0], p[1], 0.3, [255, 250, 220], 0.7 * Math.max(0, 1 - p[5] / 9)); continue; }   // lying: going out
        p[1] += p[2] * dt; p[0] += (E.life ? 2 * E.life.driftAt(Math.max(0, Math.min(W, p[0] / 2)), E.groundPar(p[4] / 2), Math.max(0.5, (p[4] - p[1]) / 2 / PW.CAM.pxPerM(1))) : 0) * dt;   // (on the air where it falls: life.driftAt)
        if (p[1] >= p[4]) p[5] = 0.01;
        E.fx.glow.draw(E.g, p[0], p[1], 0.4, [255, 250, 220], 0.8 + 0.2 * Math.sin(E.t * 2 + p[3]));
      }
      e.p = e.p.filter((p) => p[5] < 9);
    } },

  /* ---- strange weather */
  { id: "petal-storm", name: "Petal storm", tier: "rare", regions: ["greenmere", "emberwood", "jadestep"], when: all(blooming, is("clear", "overcast")), dur: 180, layer: "none",
    mods: { particles: "petals", particleRate: 9, windAdd: 14 } },
  { id: "ember-rain", variants: 3, name: "Ember rain", tier: "uncommon", regions: ["emberwood"], when: (w) => turning(w) && w.sun()[0] < 3, dur: 300, layer: "fx",
    mods: { extra: { kind: "embers", rate: 14 } },
    // a drizzle of sparks; the same with big slow flakes of glowing ash among them; or sparks coming down in gusts
    init(e) { e.v = new Rng(e.seed + 5).integers(3); },
    // (the sparks themselves are the particles: mods.extra) - big flakes of glowing ash carried on the one air, each
    // glowing and dimming slowly as it turns; or sparks coming down when a gust passes (life.gust), not on a timer
    draw(e, E) {
      const k = fade(e, 20), ax = E.life ? -E.life.airX : -E.t * 4.5;
      if (e.v === 1) for (let j = 0; j < 9; j++) { const x = ((PW.hash01(j, 21) * W + ax * 0.9) % W + W) % W, y = (PW.hash01(j, 22) * H + E.t * 3.5) % H, a = 0.55 + 0.3 * Math.sin(E.t * 0.8 + j);
        const c = [255, 130 + j * 8, 60]; E.emit(Math.round(x), Math.round(y), 2, 1, c, a * k); E.emit(Math.round(x) + 1, Math.round(y) - 1, 1, 1, c, a * k * 0.7);
      }   // (each flake its own light, lighting what it passes: E.emit)
      if (e.v === 2) { const gust = E.life ? Math.min(1, Math.max(0, (E.life.gust || 0) - 0.2) * 1.6) : 0;
        for (let j = 0; j < 40 * gust; j++) { const x = ((PW.hash01(j, 23) * W + ax * 2) % W + W) % W, y = (PW.hash01(j, 24) * H + E.t * 45 * (0.6 + PW.hash01(j, 25))) % H;
          E.emit(Math.round(x), Math.round(y), 1, 1, [255, 170, 70], 0.85 * k); } }
    } },
  { id: "firefly-blizzard", name: "Firefly blizzard", tier: "rare", regions: ["glimmerfen"], when: all(warm(12), night), dur: 600, layer: "none",
    mods: { particleRate: 7 } },
  { id: "frog-rain", name: "Frog rain", tier: "legendary", regions: ["glimmerfen"], when: is("rain"), dur: 25, layer: "fx",
    init(e) { e.p = []; },
    // frogs falling with the rain, lit by the scene; each comes down where it falls - into a pond (a ring on the water's
    // wave field) or onto the verge, where it stays as a frog of the place and hops off (the engine's critters)
    draw(e, E, LS) {
      const r = E.world.rng, w = E.world, dt = E.dtLast ?? 1 / 30;
      if (!E.critterImgs.frog) E.critterImgs.frog = PW.critterFrames("frog");
      if (e.t < e.dur - 4 && r.random() < 1.8 * dt) e.p.push([r.uniform(0, W), -6, r.uniform(80, 130), Math.round(r.uniform(PW.G0 + 8, H * 0.83))]);
      E.low(); const s = E.sprite("crit|frog|0", E.critterImgs.frog[0], LS, E.hazeOfRow(LS, FEET_Y));
      for (const p of e.p) { p[1] += p[2] * dt;
        if (p[1] >= p[3]) { const wx = E.groundX ? p[0] : p[0], pond = E.lakes.at(w.scene, wx);
          if (pond && p[3] >= pond[0] - 1 && p[3] <= pond[1] + 1) E.pokeWater(wx, p[3], 0.9);
          else E.critters.push({ kind: "frog", x: w.camX + p[0], y: p[3], vx: 0, flip: r.random() < 0.5, t: 0 });
          p[4] = 1; continue; }
        E.blit(s, E.snap(p[0] - s.width / 2), Math.round(p[1]) - s.height); }
      E.hi(); e.p = e.p.filter((p) => !p[4]);
    } },
  { id: "bubbles", name: "Bubble drift", tier: "rare", regions: ["greenmere", "jadestep"], when: all(blooming, is("clear"), day), dur: 120, layer: "fx",
    init(e) { e.p = []; },
    // carried up and along by the one air; each a ring in whole art pixels, its sheen (the film's colours, slowly turning)
    // a gloss lit by the scene, a bright glint on the side toward the light
    draw(e, E, LS) {
      const r = E.world.rng, g = E.g, dt = E.dtLast ?? 1 / 30;
      if (e.t < e.dur - 15 && r.random() < 0.15) e.p.push([r.uniform(0, HW), HH * 0.86, r.uniform(3, 7), r.uniform(0, 6), r.uniform(10, 22)]);
      E.low(); const L = LS.sunL, hn = L ? Math.hypot(L.x, L.y, L.z + 1) || 1 : 1, hx = L ? L.x / hn : 0, hy = L ? L.y / hn : -0.8;   // (the glint lies toward the half vector between the sun and the eye, on the sphere)
      for (const p of e.p) {
        p[1] -= p[4] * dt; p[0] += (E.life ? 2 * E.life.driftAt(Math.max(0, Math.min(W, p[0] / 2)), 1, Math.max(0.5, (HH * 0.86 - p[1]) / 2 / PW.CAM.pxPerM(1))) : 0) * dt; const x = p[0];   // (carried by the air at its height: life.driftAt)
        g.fillStyle = PW.litCss(hsl((p[3] * 50 + E.t * 6) % 360, 0.8, 0.85), LS); E.pxArc(x / 2, p[1] / 2, p[2] / 2 + 0.6, p[2] / 2 - 0.6, false);
        g.fillStyle = PW.litCss([255, 255, 255], LS); g.fillRect(Math.round((x + hx * p[2] * 0.6) / 2), Math.round((p[1] + hy * p[2] * 0.6) / 2), 1, 1);
      }
      E.hi(); e.p = e.p.filter((p) => p[1] > -20);
    } },
  { id: "still-snow", name: "Still snow", tier: "legendary", regions: ["frostspire", "greenmere"], when: is("snow"), dur: 4, layer: "none", mods: { freezeSnow: true } },
  { id: "gale", variants: 3, name: "Gale day", tier: "uncommon", regions: ["greenmere", "skyreach", "bramblemoor", "tidewatch"], when: is("clear", "overcast"), dur: 900, layer: "fx",
    mods: { windAdd: 18, particleRate: 2 },
    // only the wind; leaves and twigs tumbling past with it; or streaks of dust and spray blown low along the ground
    init(e) { e.v = new Rng(e.seed + 5).integers(3); },
    // only the wind; leaves and twigs tumbling past on it (carried at the air's own speed, faster in each gust as it
    // passes them); or dust and spray lifted off the ground into the air field (air.js) where the gust is strong
    draw(e, E, LS) {
      const g = E.g, k = fade(e, 30), L = E.life;
      if (e.v === 1) { const ax = L ? -L.airX : -E.t * 40;
        for (let j = 0; j < 7; j++) { if (PW.hash01(j, 37) > k) continue;
          const x = ((W + 20 + ax * (1.4 + 0.4 * PW.hash01(j, 31)) + PW.hash01(j, 33) * W) % (W + 60) + W + 60) % (W + 60) - 30, y = H * (0.35 + 0.4 * PW.hash01(j, 32)) + Math.sin(x / 9 + j) * 15;
          g.fillStyle = PW.litCss(j % 2 ? [150, 110, 60] : [120, 150, 70], LS); const flip = Math.sin(x / 3 + j) > 0; g.fillRect(Math.round(x), Math.round(y), flip ? 3 : 1, flip ? 1 : 2); } }
      if (e.v === 2 && L && L.air) for (let j = 0; j < 6; j++) { const x = PW.hash01(j, Math.floor(E.t * 3)) * W, gu = L.gustAt(x);
        if (gu > 0.4) L.air.add("dust", x, H * (0.82 + 0.15 * PW.hash01(j, 35)), 0.45 * gu * k); }
    } },
  { id: "snow-squall", variants: 3, name: "Snow squall", tier: "uncommon", regions: ["frostspire"], when: is("snow"), dur: 70, layer: "fx", mods: { snowRate: 7, windAdd: 10 },
    // a whiteout coming and going; a wall of snow sweeping across from one side; or two short bursts
    init(e) { e.v = new Rng(e.seed + 5).integers(3); },
    // the snow itself is the fx's (mods: snowRate); the air thick with it is a whiteout in the scene's light, in the air
    // field's own three steps of density, never a smooth wash: a wall of it sweeping across, or the whole view coming and going
    draw(e, E, LS) {
      const g = E.g, u = e.t / e.dur, st = PW.airShades("steam", LS), col = (a) => PW.airStep(a / 0.55);
      if (e.v === 1) { const cx = HW * (1.3 - u * 1.6);
        for (let x = 0; x < HW; x += 8) { const d = Math.abs(x - cx) / 220, l = col(Math.max(0, 1 - d * d) * 0.55); if (l >= 0) { g.fillStyle = st[l];
            g.fillRect(x, 0, 8, HH); } } return; }
      const k = e.v === 2 ? Math.max(0, Math.sin(u * Math.PI * 2)) ** 2 * 0.5 : Math.sin(Math.PI * u) * 0.45, l = col(k);
      if (l >= 0) bandWash(g, HW, [0, Math.round(HH * 0.3), HH], (b) => st[Math.max(0, l - (b ? 0 : 1))], Math.round(E.t * 6));
    } },
  { id: "crystal-hail", name: "Crystal hail", tier: "rare", regions: ["frostspire"], when: is("storm", "snow"), dur: 90, layer: "none", mods: { extra: { kind: "hail", rate: 40 } } },
  { id: "upward-rain", name: "Upward rain", tier: "rare", regions: ["skyreach"], when: is("rain"), dur: 240, layer: "none", mods: { rainSpeed: -0.35 } },
  { id: "slow-rain", name: "Slow rain", tier: "legendary", regions: ["glimmerfen", "skyreach"], when: is("rain"), dur: 200, layer: "none", mods: { rainSpeed: 0.1 } },
  { id: "glow-tide", name: "Glow tide", tier: "rare", regions: ["glimmerfen"], when: all(warm(13), night), dur: 900, layer: "fx",
    draw(e, E) {
      for (const t of E.world.cast) {
        const x = (t.x - E.world.camX) * 2;
        for (let j = 0; j < 4; j++) E.fx.glow.draw(E.g, x - j * 24 - (E.t * 30 % 24), (G0 - 6) * 2 + (j % 2) * 6, 4, [80, 170, 255], 0.9 - j * 0.2);
      }
    } },

  /* ---- creatures */
  { id: "wisps", variants: 3, name: "Will-o'-wisps", tier: "uncommon", regions: ["glimmerfen", "bramblemoor", "deepwood"], when: (w) => night(w) || w.weather === "fog", dur: 120, layer: "fx",
    // a few drifting about; a line of them leading off into the fen, lighting one after another; or one that goes out
    // and shows again somewhere else
    init(e) { const r = new Rng(e.seed);
      e.w = Array.from({ length: r.integers(2, 5) }, () => [r.uniform(HW * 0.5, HW), r.uniform(HH * 0.66, HH * 0.8), r.uniform(0, 6)]);
      e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E) {
      const k = Math.min(1, e.t / 6, (e.dur - e.t) / 10), g = E.g;
      if (e.v === 1) { for (let j = 0; j < 6; j++) { const on = Math.max(0, Math.sin(E.t * 1.2 - j * 0.8));
          E.fx.glow.draw(g, HW * 0.45 + j * 55, HH * 0.72 - j * 7, 2, [120, 190, 255], k * on, true, true, null, 1 - j * 0.07); } return; }
      if (e.v === 2) { const slot = Math.floor(E.t / 7), ph = (E.t / 7) % 1, x = HW * (0.3 + 0.6 * PW.hash01(slot, 41)), y = HH * (0.66 + 0.14 * PW.hash01(slot, 42));
        E.fx.glow.draw(g, x, y + Math.sin(E.t) * 6, 3, [120, 190, 255], k * Math.sin(Math.PI * ph)); return; }
      for (const [x, y, ph] of e.w) E.fx.glow.draw(g, x + e.t * 3 + Math.sin(E.t * 0.8 + ph) * 20, y + Math.sin(E.t * 1.3 + ph) * 8, 2.5, [120, 190, 255], k * (0.7 + 0.3 * Math.sin(E.t * 3 + ph)));
    } },
  { id: "jellies", variants: 3, name: "Drifting jellies", tier: "uncommon", regions: ["mycelium"], when: night, dur: 300, layer: "ground",
    // drifting about at their own pace; a school keeping together; or rising slowly out of the caps toward the sky
    init(e) { const r = new Rng(e.seed); e.j = Array.from({ length: r.integers(3, 7) }, () => [r.uniform(0, W), r.uniform(H * 0.35, H * 0.65), r.uniform(0, 6)]); e.v = new Rng(e.seed + 5).integers(3);
      if (e.v === 1) { const cx = r.uniform(W * 0.3, W), cy = r.uniform(H * 0.4, H * 0.55); e.j = e.j.map((j, n) => [cx + (n % 3) * 12 + (n > 2 ? 6 : 0), cy + Math.floor(n / 3) * 10, n * 0.4]); } },
    draw(e, E, LS) {
      for (const [x0, y0, ph] of e.j) {
        const rise = e.v === 2 ? e.t * 0.12 : 0;
        const x = (((x0 - e.t * (e.v === 2 ? 0.6 : 3) + Math.sin(E.t * 0.4 + ph) * (e.v === 1 ? 2 : 8)) % (W + 20)) + W + 20) % (W + 20) - 10, y = y0 + 30 * (e.v === 2 ? 1 : 0) - rise + Math.sin(E.t * 0.7 + ph) * (e.v === 1 ? 2 : 6);
        blitArt(E, "jelly", x, y, LS);
        E.emit(E.snap(x) - 1, Math.round(y) - 4, 2, 2, [204, 153, 255], 0.6);   // the glow in its bell, its own light
      }
    } },
  { id: "lantern-moths", variants: 3, name: "Lantern moths", tier: "uncommon", regions: ["emberwood", "mycelium", "glimmerfen"], when: night, dur: 240, layer: "fx",
    // small moths round every lamp; a cloud of them drifting along the road; or a few big ones, wings beating, circling
    init(e) { e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      const g = E.g; g.fillStyle = PW.litCss([240, 226, 190], LS);   // pale wings (lit by the lamps they fly round: light.js)
      if (e.v === 1) { const cx = HW * (1.1 - (e.t / e.dur) * 1.3), cy = (PW.EV.FEET_Y - 26) * 2;
        for (let j = 0; j < 26; j++) { const a = E.t * (1.5 + PW.hash01(j, 51)) + j, r = 10 + PW.hash01(j, 52) * 34;
          g.fillRect(Math.round((cx + Math.cos(a) * r) / 2) * 2, Math.round((cy + Math.sin(a * 1.3) * r * 0.5) / 2) * 2, 2, 2); } return; }
      if (e.v === 2) { for (const [x, y, , , a] of E.lights) { if (a < 0.5 || !E.nearLight(x, y)) continue;
          for (let j = 0; j < 2; j++) { const t = E.t * 1.4 + j * 3.1, mx = x * 2 + Math.cos(t) * 18, my = y * 2 + Math.sin(t * 1.2) * 10, up = Math.sin(E.t * 14 + j) > 0;
        g.fillRect(Math.round(mx / 2) * 2 - 4, Math.round(my / 2) * 2 - (up ? 2 : 0), 4, 2);
        g.fillRect(Math.round(mx / 2) * 2 + 2, Math.round(my / 2) * 2 - (up ? 2 : 0), 4, 2);
        g.fillRect(Math.round(mx / 2) * 2, Math.round(my / 2) * 2, 2, 2); } } return; }
      for (const [x, y, , , a] of E.lights) {
        if (a < 0.5 || !E.nearLight(x, y)) continue;   // (moths at a pixel's size: only round the near lights)
        for (let j = 0; j < 5; j++) { const t = E.t * (2 + j * 0.3) + j * 1.3; g.fillRect(Math.round(x * 2 + Math.cos(t) * (8 + j * 2)), Math.round(y * 2 + Math.sin(t * 1.3) * (6 + j)), 2, 2); }
      }
    } },
  { id: "cat", name: "A cat that follows", tier: "rare", regions: any, when: (w) => w.cast.some((t) => t.state === "party"), dur: 420, layer: "ground",
    init(e, E) { e.x = E.world.camX + W + 30; e.state = "coming"; },
    draw(e, E, LS) {
      const w = E.world, lead = w.cast.find((t) => t.state === "party");
      if (e.state === "coming" && lead) { if (e.x - lead.x < 30) e.state = "follow"; }
      if (e.state === "follow" && lead) e.x += (lead.x - 24 - e.x) * Math.min(1, 1.5 / 60) + w.speed * (E.dtLast ?? 1 / 30) / 2;
      if (e.t > e.dur - 60) e.state = "bored";
      const sx = e.x - w.camX, moving = e.state !== "coming" && w.speed > 1;
      e.dist = (e.dist || 0) + (moving ? w.speed * (E.dtLast ?? 1 / 30) / 2 : 0);   // a step per 3 px it covers: its feet stay put on the road
      blitArt(E, moving && Math.floor(e.dist / 3) % 2 ? "cat2" : "cat", sx, FEET_Y + 1, LS, e.state === "coming");
      return sx > -40;
    } },
  { id: "chest", name: "Scuttling chest", tier: "legendary", regions: any, when: () => true, dur: 120, layer: "road",
    init(e, E) { e.x = E.world.camX + W + 20; e.v = 0; },
    draw(e, E, LS) {
      const sx = e.x - E.world.camX;
      if (sx < W * 0.7) e.v = Math.min(60, e.v + 2);     // it has been seen
      e.x += e.v * (E.dtLast ?? 1 / 30) / 2; e.dist = (e.dist || 0) + e.v * (E.dtLast ?? 1 / 30) / 2;
      blitArt(E, e.v && Math.floor(e.dist / 2) % 2 ? "chest2" : "chest", sx, Math.floor(H * 0.8), LS);   // its little legs, a step per 2 px
      return sx < W + 60;
    } },
  { id: "rabbit-knights", name: "Rabbit knights", tier: "rare", regions: ["greenmere", "bramblemoor"], when: day, dur: 20, layer: "ground",
    draw(e, E, LS) {
      for (let k = 0; k < 3; k++) {
        const x = -20 + e.t * 40 - k * 14, f = Math.floor((e.t * 40 + k * 3) / 4) % 2;   // a bound per 4 px covered
        blitArt(E, f ? "knight2" : "knight", x, FEET_Y + 3 + (k % 2) * 2, LS);
      }
      return e.t * 40 < W + 80;
    } },
  { id: "snail-caravan", name: "Snail caravan", tier: "rare", regions: ["mycelium"], when: day, dur: 900, layer: "road",
    init(e, E) { e.x = E.world.camX + W + 20; if (!E.critterImgs.snail) E.critterImgs.snail = PW.critterFrames("snail"); },
    draw(e, E, LS) {
      e.x -= 2 * (E.dtLast ?? 1 / 30) / 2; e.dist = (e.dist || 0) + 2 * (E.dtLast ?? 1 / 30) / 2;
      for (let k = 0; k < 5; k++) {
        const y = Math.floor(H * 0.82), x = E.groundX(e.x + k * 20 - E.world.camX, y), fi = Math.floor(e.dist / 1.5 + k * 0.5) % 2;   // the foot's wave, a step per 1.5 px
        stand(E, "crit|snail|" + fi, E.critterImgs.snail[fi], x, y, LS, true);
        blitArt(E, "snailhouse", x + 1, y - 5, LS);
      }
      return E.groundX(e.x - E.world.camX, Math.floor(H * 0.82)) > -140;
    } },

  /* ---- town life: townsfolk walking along the far side of the street, both ways, while the travelers are in a
   * town (the engine starts it as they come in); they wave as they pass */
  { id: "townsfolk", name: "Townsfolk", tier: "common", regions: any, when: () => false, dur: 600, layer: "road",
    init(e) { e.folk = []; e.next = 0; e.n = 0; },
    draw(e, E, LS) {
      const w = E.world, here = PW.inTown(w);
      e.next -= (E.dtLast ?? 1 / 30) / 2;
      if (here && e.next <= 0 && e.folk.length < 4) {
        const r = new Rng(e.seed + e.n * 7919), ks = ["peddler", "courier", "musician", "painter", "cartographer", "woodcutter", "stranger", "tealady", "dancer", "child", "shepherd", "hermit"];
        // (each on their errand at this hour, fewer in the rain; going the way it takes them: ecology.js errand)
        const taken = new Set(e.folk.map((f) => f.kind)), free = ks.filter((k) => !taken.has(k) && PW.errand(k, w).out);
        if (free.length) { const kind = free[r.integers(free.length)], dir = PW.errand(kind, w).dir * (r.random() < 0.8 ? 1 : -1);
          e.folk.push({ kind, x: E.offRight(FEET_Y - 5, 30), dist: 0, vx: dir * (7 + r.random() * 5), unique: true, seed: e.seed + e.n }); }
        e.next = 3 + r.random() * 6 * (["rain", "storm", "snow"].includes(w.weather) ? 3 : 1); e.n++;
      }
      e.folk = e.folk.filter((f) => walker(E, f, LS, f.vx, FEET_Y - 5));
      return here || e.folk.length > 0;
    } },

  /* ---- chance meetings */
  { id: "fellow", variants: 12, name: "Fellow traveler", tier: "common", regions: any, when: day, dur: 60, layer: "ground",
    init(e, E) { const ks = Object.keys(PW.CHARS).filter((k) => PW.errand(k, E.world).out), all = Object.keys(PW.CHARS);   // (someone out on their errand at this hour: ecology.js)
      e.kind = (ks.length ? ks : all)[new Rng(e.seed).integers((ks.length ? ks : all).length)]; e.anyKind = true; e.x = E.world.camX + W + 20; e.dist = 0; },
    draw(e, E, LS) { return walker(E, e, LS, -13, FEET_Y + 4); } },
  { id: "courier", variants: 3, name: "Courier", tier: "uncommon", regions: ["greenmere", "skyreach", "jadestep", "tidewatch"], when: day, dur: 30, layer: "ground",
    // running with the bag, on a bicycle, or on horseback, overtaking the party
    init(e, E) { e.kind = "courier"; e.x = E.world.camX - 30; e.dist = 0; e.v = new Rng(e.seed + 5).integers(3); const w = E.world;
      if (!w.arcs.letter) w.arcs.letter = { at: w.now, region: w.region }; },   // the letter arrives later (catalog-story.js)
    draw(e, E, LS) {
      if (e.v === 0) return walker(E, e, LS, E.world.speed + 46, FEET_Y + 5, true);
      const vx = E.world.speed + (e.v === 1 ? 60 : 80); e.x += vx * (E.dtLast ?? 1 / 30) / 2; e.dist += vx * (E.dtLast ?? 1 / 30) / 2;
      const sx = e.x - E.world.camX;
      if (e.v === 1) PW.blitProp(E, "bicycle" + (Math.floor(e.dist / 6) % 2), sx, FEET_Y + 5, LS);
      else PW.blitProp(E, PW.gait("rider", e.dist / 16), sx, FEET_Y + 5, LS);
      return sx < W + 40;
    } },
  { id: "lantern-pilgrims", name: "Lantern pilgrims", tier: "rare", regions: any, when: night, dur: 160, layer: "ground",
    init(e, E) { e.x = E.world.camX + W + 20; e.dist = 0; e.kind = "pilgrim"; },
    draw(e, E, LS) {
      let alive = false;
      for (let k = 0; k < 5; k++) alive = walker(E, Object.assign({}, e, { x: e.x + k * 18, unique: true }), LS, 0, FEET_Y + 4) || alive;   // (one procession of pilgrims: not held to one of each person)
      e.x -= 9 * (E.dtLast ?? 1 / 30) / 2; e.dist += 9 * (E.dtLast ?? 1 / 30) / 2;
      return alive;
    } },

  /* ---- the real calendar */
  { id: "halloween", name: "Halloween", tier: "calendar", regions: any, when: (w) => { const [m, d] = md(w); return m === 10 && d === 31; },
    dur: 3600 * 24, layer: "road",
    draw(e, E, LS) {           // carved gourds along the road, every so often, lit after dark
      const w = E.world, sp = 70, i0 = Math.floor(w.camX / sp) - 1;
      for (let i = i0; i < i0 + W / sp + 3; i++) {
        if (PW.hash01(i, 3131) < 0.55) continue;
        const y = Math.floor(H * 0.83) + Math.floor(PW.hash01(i, 3133) * 3), x = E.groundX(i * sp + PW.hash01(i, 3132) * 30 - w.camX, y);
        blitArt(E, "pumpkin", x, y, LS);
        if (E.lampOn > 0) E.emit(E.snap(x), y - 4, 1, 1, [255, 153, 51], E.lampOn * candle(E, "gourd" + i, x), null, "flame");   // the candle in it, lit at dusk: its flame's heat (air.js)
      }
      return true;
    } },
  // Christmas, from the winter solstice through Christmas Day: dressed firs along the verges, their lights twinkling in
  // turn and their stars lit at dusk, more of them on the Eve and the Day; carollers on the road in the evenings; and on
  // the Eve's night one high bright star
  { id: "christmas", name: "Christmas", tier: "calendar", regions: any, when: xmas, dur: 3600 * 24 * 5, layer: "road",
    draw(e, E, LS) {
      const w = E.world, sp = 64, i0 = Math.floor(w.camX / sp) - 1, [, d] = md(w), keep = d >= 24 ? 0.5 : 0.62;
      const tw = Math.floor(E.t / 2.2) % 2 ? "2" : "";   // (slowly: a peaceful screen)
      for (let i = i0; i < i0 + W / sp + 3; i++) {
        if (PW.hash01(i, 5151) < keep) continue;
        const big = PW.hash01(i, 5152) > 0.86, y = Math.floor(H * 0.83) + Math.floor(PW.hash01(i, 5153) * 3), x = E.groundX(i * sp + PW.hash01(i, 5154) * 30 - w.camX, y);
        blitArt(E, (big ? "bigfir" : "fir") + ((i & 1) ? tw : tw ? "" : "2"), x, y, LS);
        if (E.lampOn > 0) E.emit(E.snap(x), y - (big ? 20 : 12), 1, 1, [255, 226, 140], E.lampOn * (big ? 0.9 : 0.6), null, "flame");   // the star's light at dusk
      }
      return true;
    } },
  { id: "carollers", name: "Carollers", tier: "common", regions: any, dur: 150, layer: "ground",
    when: (w) => xmas(w) && w.sun()[0] < 2 && w.date().getHours() >= 15 && w.date().getHours() < 22,
    init(e, E) { e.x = E.world.camX + W + 20; e.dist = 0; const r = new Rng(e.seed);
      e.kinds = ["lamplighter", "musician", "child", "tealady", "child", "musician"].slice(0, 4 + r.integers(3)); },
    draw(e, E, LS) {   // a few singers walking slowly together, the first with a lantern lit at dusk
      let alive = false;
      e.kinds.forEach((kind, k) => { alive = walker(E, Object.assign({}, e, { kind, x: e.x + k * 14, unique: true }), LS, 0, FEET_Y + 4) || alive; });
      if (E.lampOn > 0) { const y = FEET_Y - 8, x = E.groundX(e.x + 4 - E.world.camX, FEET_Y + 4);
        E.emit(E.snap(x), y, 1, 1, [255, 214, 130], E.lampOn * candle(E, "caroller" + e.seed, x), null, "flame"); }
      e.x -= 7 * (E.dtLast ?? 1 / 30) / 2; e.dist += 7 * (E.dtLast ?? 1 / 30) / 2;
      return alive;
    } },
  { id: "christmas-star", name: "The Christmas star", tier: "calendar", regions: any, layer: "sky", dur: 3600 * 14,
    when: (w) => { const [m, d] = md(w), hr = w.date().getHours(); return m === 12 && ((d === 24 && hr >= 12) || (d === 25 && hr < 7)) && w.sun()[0] < -6; },
    draw(e, E, LS) {   // high in the east of the picture, a bright star with a short cross of light, faint arms
      const g = E.g, x = Math.round(W * 0.72), y = Math.round(H * 0.11), k = fade(e, 60);
      g.fillStyle = PW.glowCss([255, 250, 230], LS, k); g.fillRect(x, y, 1, 1);
      g.fillStyle = PW.glowCss([255, 236, 190], LS, 0.7 * k); for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) g.fillRect(x + dx, y + dy, 1, 1);
      g.fillStyle = PW.glowCss([255, 226, 170], LS, 0.3 * k); for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [0, 3]]) g.fillRect(x + dx, y + dy, 1, 1);
      return true;
    } },
  { id: "new-year", name: "New Year", tier: "calendar", regions: any, when: (w) => { const d = w.date(); return d.getMonth() === 0 && d.getDate() === 1 && d.getHours() === 0 && d.getMinutes() < 20; },
    dur: 1200, layer: "sky" },   // (the sky lanterns: catalog-life.js, with the other calendar pieces)
  { id: "solstice-fires", name: "Summer solstice", tier: "calendar", regions: any,
    when: (w) => PW.isAstroDay(w.now, "june") && w.sun()[0] < -2 && w.date().getHours() >= 12,
    dur: 3600, layer: "far",
    // midsummer bonfires along the far hills, as the fire festival's: each a flame of the fire automaton kindled in turn,
    // its smoke a thread on the one air, its light a light of the world; hidden by whatever stands nearer
    init(e, E) { const r = new Rng(e.seed);
      e.f = Array.from({ length: 4 }, (_, k) => ({ x: E.world.camX * 0.08 + r.uniform(W * 0.1, W * 0.9), at: k * 40 + r.uniform(0, 30), fl: new PW.Flame(2, 9, FAR_FIRE, e.seed + k) })); },
    draw(e, E, LS) {
      const g = E.g, dt = E.dtLast ?? 1 / 30;
      for (const f of e.f) { const fuel = Math.max(0, Math.min(1, (e.t - f.at) / 60, (e.dur - e.t) / 120)), x = E.snap(f.x) + E.snap(-E.world.camX * 0.08), y = (E.topOf("far", x) ?? Math.round(HORIZON) - 4) + 1;
        f.fl.step(dt, fuel, E.life ? -E.life.airAt(Math.max(0, Math.min(W, x))) : 0); if (fuel <= 0 || x < -20 || x > W + 20) continue;
        f.fl.draw(g, x, y); if (fuel > 0.4) E.chimneySmoke([[x, y - 9, 1, f.at]], 0, LS, fuel); }
      return true;   // (each fire's light grows with it - 0.3 of it by its fuel - never on at once: P2)
    } },
];

/* A traveler from CHARS walking at speed vx (px/s, world), drawn at feet y. */
function walker(E, e, LS, vx, y, run = false) {
  // one of each person in the world at a time: never a passer-by who is already walking with the party or by
  if (!e.unique) {
    e.unique = true;
    const here = new Set(E.world.cast.map((t) => t.kind));
    for (const o of E.events.active) if (o !== e && o.kind) here.add(o.kind);
    if (here.has(e.kind)) {
      if (!e.anyKind) return false;
      const free = Object.keys(PW.CHARS).filter((k) => !here.has(k));
      if (!free.length) return false;
      e.kind = free[new Rng(e.seed + 1).integers(free.length)];
    }
  }
  const dx = vx * (E.dtLast ?? 1 / 30) / 2;
  e.x += dx;
  PW.walkPath(e, dx);
  if (e.contacts?.length) {
    const gr = E.life?.ground;
    if (gr?.envNow && y >= PW.GROUND_Y0 && y < PW.GROUND_Y0 + PW.GROUND_ROWS)
      for (const [foot, side] of e.contacts) gr.footfall(foot, y + side * 2 - 4, gr.envNow, e);
    e.contacts.length = 0;
  }
  const frames = (E.charFrames[e.kind] || PW.npcFrames(e.kind)).walk, fi = Math.floor(e.dist / (PW.STRIDE / frames.length)) % frames.length;
  const lead = E.world.lead;
  if (lead && Math.abs(lead.x - e.x) < 34) lead.waveUntil = E.t + 1.2;      // a wave as they pass
  const sx = E.groundX ? E.groundX(e.x - E.world.camX, y) : e.x - E.world.camX;   // on the receding ground at its feet's row
  stand(E, `char|${e.kind}|walk|${fi}`, frames[fi], sx, y, LS, vx <= 0);   // with its shadow, like everyone standing
  const light = PW.carriedLight(frames[fi]);
  if (light && E.lampOn > 0) E.light(E.held([sx + (vx <= 0 ? -light[0] : light[0]), y + light[1], PW.lightCol("lantern"), E.lanternReach(y), 0.8 * E.lampOn], y));   // (its lantern, lit by the hour)
  return sx > -40 && sx < W + (run ? 400 : 60);
}

/* Whether the travelers are in a town now (regions.js townSpan, by the near layer's position at the leader). */
/* In a town: the town's paving under their feet - the street, or the pavement beside it where the old road runs on down
 * the street (regions.js townPaved, the paving's own test) - at the ground layer's column where the leader stands. (Not the town's span by the near layer: that says "in a
 * town" past the last cobble, in a meadow with sheep.) */
PW.inTown = (w) => { const sx = w.lead ? w.lead.x - w.camX : W / 2, u = sx + w.camX * PW.PAR.ground, P0 = Math.round(PW.H * 0.835);
  return !!PW.townPaved && (PW.townPaved(w.region, u, PW.FEET_Y, w.seed) || PW.townPaved(w.region, u, P0 - 3, w.seed)); };

/* ---------------------------------------------------------------- frequency rules */
/* How likely someone is watching, 0..1, by the clock: evenings, weekend days and mornings by default; nights and
 * weekday working hours mostly not. Music playing means someone is there. The household's own week is learned, not
 * written in: every hour of the week in which a button was pressed on the remote or the controller (app.js sets
 * window.tvLastInput) is counted (localStorage "pw-watch": 168 counts and the first day seen), and once two weeks are
 * seen an hour pressed in most weeks counts as watched however the default has it (a home day, a late shift). */
const WATCH_KEY = "pw-watch";
let watchLog = null;
const watchLoad = () => { if (watchLog) return watchLog;
  try { const o = JSON.parse(localStorage.getItem(WATCH_KEY) || "null"); if (o && Array.isArray(o.n) && o.n.length === 168) return (watchLog = o); } catch (e) {}
  return (watchLog = { since: 0, n: new Array(168).fill(0), last: -1 }); };
PW.watched = function (w, E) {
  const d = w.date(), h = d.getHours() + d.getMinutes() / 60, day = d.getDay(), weekend = day === 0 || day === 6;
  let p = h < 6.5 ? 0.04 : h < 9 ? (weekend ? 0.5 : 0.45) : h < 17 ? (weekend ? 0.7 : 0.12) : h < 23.5 ? 0.9 : 0.25;
  if (E && E.life && E.life.listen && E.life.listen.playing && E.life.listen.playing()) p = Math.max(p, 0.9);
  // live: a button pressed lately means someone is there, fading over two hours
  const last = typeof window !== "undefined" && window.tvLastInput, since = last ? (Date.now() - last) / 60000 : 1e9;
  if (since < 20) p = 1; else if (since < 140) p = Math.max(p, 1 - (since - 20) / 120);
  const L = watchLoad(), slot = day * 24 + Math.floor(h);
  if (last && since < 60) { const at = new Date(last), hourId = Math.floor(last / 3600e3), s = at.getDay() * 24 + at.getHours();   // count the hour it was pressed in, once
    if (L.last !== hourId) { L.last = hourId; L.n[s]++; if (!L.since) L.since = last; try { localStorage.setItem(WATCH_KEY, JSON.stringify(L)); } catch (e) {} } }
  const weeks = L.since ? (Date.now() - L.since) / (7 * 864e5) : 0;
  if (weeks >= 2) p = Math.max(p, Math.min(0.9, 1.5 * L.n[slot] / weeks));   // pressed in most weeks at this hour: someone is usually here then
  return p;
};
/* The least time between two showings of an entry, by tier, divided among its perceptibly different versions:
 * a memorable thing is seen at most about once a day per version; rare at most every few days; legendary monthly. */
const GAP_H = { common: 0, uncommon: 24, rare: 96, legendary: 720 };
PW.GAP_H = GAP_H;
PW.eventGapMs = (c) => (c.gapH ?? GAP_H[c.tier] ?? 0) * 3600e3 / (c.variants || 1);   // an entry may set its own gapH
PW.watchLean = (p) => 0.1 + 1.6 * p;   // rates leaned toward the hours someone is likely watching (mean ~1 over a week)

/* ---------------------------------------------------------------- the manager */
class Events {
  constructor(E) { this.E = E; this.active = []; this.forced = []; }
  eligible(c, w) { return (!c.regions || c.regions.includes(w.region)) && c.when(w); }
  /* A catalog entry by id, started now whatever its odds (preview.html?event=...). */
  force(id) { const c = CATALOG.find((x) => x.id === id); if (c) this.start(c, true); }
  start(c, forced = false) {
    const w = this.E.world;
    if (this.active.some((e) => e.c === c)) return;
    const e = { c, t: 0, dur: c.dur, seed: w.rng.integers(1 << 30), season: w.season, rising: w.rising, forced };
    if (!forced) (w.arcs.seen || (w.arcs.seen = {}))[c.id] = w.now;   // remembered across runs (world.save), for the gaps
    if (!forced && c.tier === "arc") w.arcs.lastBeat = w.now;
    if (c.init) c.init(e, this.E);
    if (e.c !== c || e.t !== 0) throw new Error(c.id + ": its init wrote over the entry's own fields (e.c, e.t): keep its state in names of its own");
    this.active.push(e);
    // (the journal's wonders are credited once it has been in the picture a moment - drawn into the scene for a second and
    // a half, credit), not as it begins: a pair nesting in a hawthorn was credited on a beach with no hawthorn in view)
  }
  /* A wonder in the picture long enough to have been seen: into the journal (found in a game, seen in passing while
   * watching: game.js). Drawn for 45 frames of something in the scene (a record of the picture made while it drew), or,
   * what draws only in the air (the effects, the sky) or only changes the world (the wind stopping), after two seconds. */
  credit(e, drew) {
    if (e.credited) return; e.shown = (e.shown || 0) + (drew ? 1 : 0);
    if (e.shown >= 45 || (drew === null && e.t >= 2)) { e.credited = true; if (PW.game && PW.game.saw) PW.game.saw(e.c.id, e.c); }
  }
  update(dt) {
    const w = this.E.world;
    for (const c of CATALOG) {
      if (this.active.some((e) => e.c === c) || !this.eligible(c, w)) continue;
      if (c.tier === "arc" && PW.watched(w, this.E) < 0.5) continue;   // a story beat waits until someone is likely watching
      if (c.tier === "arc" && w.arcs.lastBeat && w.now - w.arcs.lastBeat < 2 * 3600e3) continue;   // and story beats are spaced, never two in one sitting
      const seen = w.arcs.seen && w.arcs.seen[c.id], gap = PW.eventGapMs(c);
      if (gap && seen != null && w.now - seen < gap) continue;
      if (c.tier === "calendar" || c.tier === "arc") { this.start(c); continue; }
      const lean = c.tier === "common" ? 1 : PW.watchLean(PW.watched(w, this.E));
      if (w.rng.random() < TIER[c.tier] * w.rhythm.rate(c, w) * lean / 3600 * dt) this.start(c);   // leaned by the day (rhythm.js) and by who is likely watching
    }
    for (const e of this.active) e.t += dt;
    // an event ends when its time is up, or when it stops being possible (except a forced one)
    // (things already walking or flying across finish their crossing; calendar days end on time)
    this.active = this.active.filter((e) => e.t < e.dur && !e.done && (e.forced || this.eligible(e.c, w) ||
      (e.c.tier === "arc" || (e.c.tier !== "calendar" && (e.c.layer !== "fx" && e.c.layer !== "none" && e.c.layer !== "sky" || e.t < 30)))));
    // modifiers for the weather and particles
    const m = { windAdd: 0, windMul: 1, flood: 0, ebb: 0, particleRate: 1, snowRate: 1, rainSpeed: 1, freezeSnow: false, particles: null, extra: [], forceRain: 0, engine: {} };
    for (const e of this.active) {
      if (e.c.engine) Object.assign(m.engine, e.c.engine);
      const x = e.mods || e.c.mods;
      if (!x) continue;
      m.windAdd += x.windAdd || 0; if (x.windMul != null) m.windMul *= typeof x.windMul === "function" ? x.windMul(e) : x.windMul;
      if (x.flood) m.flood = Math.max(m.flood, typeof x.flood === "function" ? x.flood(e) : x.flood);
      if (x.ebb) m.ebb = Math.max(m.ebb, typeof x.ebb === "function" ? x.ebb(e) : x.ebb);   // the great ebb: how far the sea has drawn back (engine.drawSea)
      m.particleRate *= x.particleRate || 1; m.snowRate *= x.snowRate || 1;
      if (x.rainSpeed) m.rainSpeed = x.rainSpeed;
      if (x.freezeSnow) m.freezeSnow = true;
      if (x.particles) m.particles = x.particles;
      if (x.extra) m.extra.push(x.extra);
      if (x.forceRain) m.forceRain = Math.max(m.forceRain, x.forceRain);
    }
    this.mods = m;
    // the sky's own changes (a red moon)
    this.sky = null;
    for (const e of this.active) if (e.c.sky) this.sky = typeof e.c.sky === "function" ? e.c.sky(e) : e.c.sky;
  }
  draw(layer, LS, dt) {
    const w = this.E.world, p = w.piece, pd = p && PW.PIECES[p.kind];     // a small moment's props
    if (pd && (pd.layer || "road") === layer) {        // its props put up and packed away with the stop (engine.revealOf), their lights with them
      const E = this.E, rv = E.revealOf(p), n0 = E.lights.length;
      E.reveal = rv; pd.draw(p, E, LS, dt); E.reveal = 1;
      for (let i = n0; i < E.lights.length; i++) E.lights[i] = E.lights[i].slice(0, 4).concat([(E.lights[i][4] ?? 1) * rv], E.lights[i].slice(5));
    }
    for (const q of [w.pieceNext, ...(w.piecesPast || [])]) {          // the ones standing in the landscape, ahead of them or left behind
      const qd = q && PW.PIECES[q.kind];
      if (qd && (qd.stands || qd.stays) && (qd.layer || "road") === layer) qd.draw(q, this.E, LS, dt);
    }
    for (const under of [true, false]) for (const e of this.active) {   // what lies on the land itself (under: a wash over the ground) before what stands on it
      if (e.c.layer !== layer || !e.c.draw || !!e.c.under !== under) continue;
      const n0 = this.E.gb.rec.length, air = layer === "fx" || layer === "sky" || layer === "space";
      if (e.c.draw(e, this.E, LS, dt) === false) e.done = true;
      this.credit(e, air ? null : this.E.gb.rec.length > n0);
    }
    for (const e of this.active) if (!e.c.draw || e.c.layer === "none") this.credit(e, null);
  }
  /* What's happening now, by name, for Wanderer.info(). */
  about() { const e = this.active.filter((q) => q.c.tier !== "common").pop(); return (e && PW.ABOUT && PW.ABOUT[e.c.id]) || ""; }   // the line about what is there (about.js)
  names() { return this.active.filter((e) => e.c.tier !== "common").map((e) => e.c.name); }
}

PW.MOMENTS = PW.MOMENTS || []; PW.PIECES = PW.PIECES || {};
PW.EV = { candle, art, blitArt, stand, drawn, diamondKite, walker, ART, day, night, dusk, dawn, is, season, warm, cold, snowLies, blooming, inLeaf, turning, insects, breeding, migrating, all, md, windy, calm, midday, fade, bandWash, backX, startBack, farX, startFar, ahead, fixed, FEET_Y, STAG };
Object.assign(PW, { CATALOG, Events, TIER });
})(typeof self !== "undefined" ? self : this);
