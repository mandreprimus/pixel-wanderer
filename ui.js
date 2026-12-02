/* Pixel Wanderer's own words on the screen: a hand-drawn pixel font, the clock, captions, and the
 * settings window, all drawn on the art's pixel grid like everything else (a 16-bit look: an outlined
 * 5x7 font, and a window in the manner of the SNES role-playing games, a dithered blue panel with a
 * bevelled light frame and a gold cursor that bobs).
 *
 *   PW.ui.draw(g, sc)      after each frame, on the engine's canvas (sc = canvas pixels per art pixel)
 *   PW.ui.say(lines, ms)   a caption, bottom left
 *   PW.ui.key(k)           a key while the window is open; true if it used it
 *   PW.settings            { clock, h24, captions, music, room, smooth, mode }, kept in localStorage (mode: "screensaver" or "game")
 *   PW.ui.showMap(info)    the map; left/right turns to the journal's pages beside it; showJournal() opens those
 */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H } = PW;
const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

/* ------------------------------------------------------------ the font, the window, the cursor */
/* The engine's own (pxui.js, TODO H12: moved there from here, the same drawing): the outlined 5x7 font, the SNES-style
 * window and the glove cursor. */
const { GL, glyph, measure, text, fit, wrap, windowBox, cursor, HAND, CREAM, GOLD, DIM, INK } = PW.pxui;

/* ------------------------------------------------------------ settings */
const KEY = "wanderer-settings", IDLE = "idle-screensaver";
const S = PW.settings = Object.assign({ clock: true, h24: false, captions: true, music: true, room: false, smooth: true, mode: "screensaver" }, (() => { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { return {}; } })());
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
const idleIs = () => { try { return localStorage.getItem(IDLE) === "wanderer"; } catch (e) { return false; } };

const gameOn = () => !!(PW.game && PW.game.world && PW.game.world.game);
const ALL_ROWS = [
  // the switch, at any time: leaving the game hands the journey back to the clock from where the player took it
  { label: "Mode", get: () => (gameOn() ? "Game" : "Screensaver"), flip: () => { if (PW.game) PW.game.setOn(!gameOn()); }, note: () => gameOn() ? (PW.keyboard ? "you walk them: arrows, Z jumps, X touches, S does" : "you walk them: left/right, B jumps, A touches, X does") : "watch them walk by the clock, or walk them yourself" },
  { label: "Map", get: () => "Open", flip: () => { if (G.Wanderer) G.Wanderer.map(); }, note: "where they are, and the way they came" },
  { label: "Journal", get: () => "Open", flip: () => ui.showJournal(), note: "what has been found, and what is left" },
  { label: "Clock", get: () => (S.clock ? "On" : "Off"), flip: () => { S.clock = !S.clock; } },
  { label: "Clock style", get: () => (S.h24 ? "24-hour" : "12-hour"), flip: () => { S.h24 = !S.h24; } },
  { label: "Captions", get: () => (S.captions ? "On" : "Off"), flip: () => { S.captions = !S.captions; }, note: "song titles and place names" },
  { label: "Dance to music", get: () => (S.music ? "On" : "Off"), flip: () => { S.music = !S.music; }, note: "step to the beat; the wind and the lights rise with it" },
  { label: "Play songs", get: () => "Choose", flip: () => { if (G.PWListen) G.PWListen.pick(); }, own: true, note: "or drop songs on the window: the world moves with them" },
  { label: "Listen to the room", get: () => (S.room ? "On" : "Off"), flip: () => { S.room = !S.room; if (G.PWListen) G.PWListen.room(S.room); }, own: true, note: "music playing nearby, by the microphone (heard here only)" },
  { label: "Smooth distance", get: () => (S.smooth ? "On" : "Off"), flip: () => { S.smooth = !S.smooth; }, note: "far hills glide instead of stepping" },
  { label: "When TV is idle", get: () => (idleIs() ? "Wanderer" : "Photos"), flip: () => { try { localStorage.setItem(IDLE, idleIs() ? "photos" : "wanderer"); } catch (e) {} }, tv: true },
  { label: "Leave", get: () => "Pixel Wanderer", flip: () => { if (G.Wanderer && G.Wanderer.onLeave) { ui.hide(); G.Wanderer.onLeave(); } }, leave: true, note: "back to the TV app" },
  { label: "Close", close: true },
];
// (the idle choice and Leave only where there is a TV app around it: Wanderer.inTV / onLeave)
const rowsNow = () => ALL_ROWS.filter((r) => (!r.tv || (G.Wanderer && G.Wanderer.inTV)) && (!r.leave || (G.Wanderer && G.Wanderer.onLeave)) && (!r.own || (G.PWListen && !(G.Wanderer && G.Wanderer.inTV))));
let ROWS = rowsNow();

/* ------------------------------------------------------------ the map */
/* The map as a picture in the world's own style: a sheet of parchment, each country's emblem where it lies (regions.js
 * MAP), the roads between them as worn tracks, the way the travelers came this past week traced over them in red ink,
 * and their marker where they are now, nodding. Drawn in whole art pixels, the paper in dithered bands like the window. */
const PAPER = [[236, 222, 186], [228, 212, 172], [218, 200, 158]], INKB = [96, 66, 44], RED = [176, 52, 40];
/* Each country's emblem, 11x11, in its own colours: the thing it is known by (told apart at a distance). */
const EMBLEM = {
  greenmere: ["..k.....k..", "...k...k...", "....k.k....", "....rRr....", "....k.k....", "...kwwWk...", "..k.wwW.k..", "....wwW....", "...wwwWW...", "ggggggggggg", "GGGGGGGGGGG"],   // a windmill: dark sails, a pale tower shaded down one side
  emberwood: ["....rr.....", "...rrrr....", "..rrRrrr...", ".rrrrrRrr..", "..rrrrrr...", "...rrrr....", "....bb.....", "....bb.....", "....bb.....", "ggggggggggg", "GGGGGGGGGGG"],
  glimmerfen: [".y.......y.", "...........", "..g..g..g..", "..g..g..g..", ".gg.gg.gg..", ".g..g..g...", "bbbbbbbbbbb", "BBBBBBBBBBB", "bbbbbbbbbbb", "...........", "..........."],
  mycelium: ["...ppppp...", "..ppPpppp..", ".ppppppPpp.", ".PPPPPPPPP.", ".....w.....", ".....w.....", "....ww.....", "....ww.....", "...www.....", "mmmmmmmmmmm", "MMMMMMMMMMM"],
  frostspire: [".....c.....", "....cCc....", "....cCc....", "...ccCcc...", "...cCCcc...", "..ccCCccc..", "..cCCCcc...", ".cccCCcccc.", ".ccCCCCccc.", "wwwwwwwwwww", "WWWWWWWWWWW"],
  skyreach: ["...........", "..ggggggg..", ".sssssssss.", "..sssssss..", "...sssss...", "....sss....", ".....s.....", "...........", "..k.....k..", "..k.....k..", "..k.....k.."],
  saltglass: ["....wW.....", "...wwwW....", "....pP.....", "...wwwW....", "....pP.....", "...wwwW....", "....wW.....", "...wwwW....", "..wwwwwW...", "ppppppppppp", "WWWWWWWWWWW"],
  deepwood: ["ddddddddddd", "dDdddddDddd", "dd.DD..DDd.", ".d.DD..DD..", "...DD..DD..", "...DD..DD..", "...DD..DD..", "...DD..DD..", "..DDDDDDDD.", "ggggggggggg", "GGGGGGGGGGG"],
  bramblemoor: ["...........", "........k..", ".......kkk.", "....hhhhkhh", "..hhhHhhhhh", ".hhHhhhhHhh", "hhhhhhHhhhh", "hhHhhhhhhhh", "hhhhhHhhhhh", "ggggggggggg", "GGGGGGGGGGG"],
  tidewatch: ["....yRy....", "....RRR....", "....wRw....", "....RRR....", "....www....", "....RRR....", "....www....", "...RRRRR...", "bbbbbbbbbbb", "BwBBBwBBBwB", "bbbbbbbbbbb"],
  cinderveil: ["....v......", "...vVv..v..", "...vVv.vVv.", "..vvVvvvVv.", "..vVVvvVVv.", "..vvVv.vVv.", "...vVv.vv..", "kkkkkkkkkkk", "kokkkkokkkk", "kkkkokkkkok", "KKKKKKKKKKK"],
  jadestep: ["....rrr....", "...rrrrr...", ".....w.....", "..rrrrrrr..", "....www....", "jjjjjjjjjjj", "JJJJJJJJJJJ", "..jjjjjjjjj", "..JJJJJJJJJ", "....jjjjjjj", "....JJJJJJJ"],
  rustfield: ["...ooooo...", "..oO...Oo..", ".oO.....Oo.", ".o...o...o.", ".o..ooo..o.", ".o...o...o.", ".oO.....Oo.", "..oO...Oo..", "...ooooo...", "ggggggggggg", "GGGGGGGGGGG"],
  applewick: [".....b.....", ".....bg....", "...rrrrr...", "..rRrrrrr..", "..rrrrrrr..", "..rrrrrrr..", "...rrrrr...", "....rrr....", "...........", "ggggggggggg", "GGGGGGGGGGG"],
  reedwater: [".d.....d...", ".dd...ddd..", ".dd...ddd..", "ddd...ddd..", "ddd...ddd..", ".d.....d...", ".d.....d...", "bbbbbbbbbbb", "BbbbwwwbbbB", "bbbbbbbbbbb", "..........."],
};
const EMC = { w: [244, 240, 228], W: [214, 220, 232], g: [110, 160, 80], G: [80, 126, 60], r: [214, 90, 60], R: [176, 52, 40], b: [80, 140, 196], B: [56, 104, 160],
  y: [250, 230, 120], p: [226, 170, 210], P: [190, 120, 180], m: [150, 110, 160], M: [110, 80, 130], c: [190, 226, 246], C: [130, 186, 226], s: [214, 200, 170],
  k: [90, 80, 80], K: [60, 52, 56], d: [40, 70, 50], D: [70, 52, 40], h: [176, 110, 180], H: [140, 80, 150], v: [180, 130, 240], V: [120, 80, 200], o: [200, 110, 60],
  O: [150, 80, 50], j: [120, 176, 120], J: [80, 130, 90] };
function emblem(g, region, cx, cy) {
  const e = EMBLEM[region]; if (!e) return;
  e.forEach((row, r) => { for (let c = 0; c < row.length; c++) { const k = row[c]; if (k === ".") continue; g.fillStyle = `rgb(${EMC[k]})`; g.fillRect(cx - 5 + c, cy - 5 + r, 1, 1); } });
}
function inkLine(g, x0, y0, x1, y1, col, dash = 0) {   // a line of whole pixels, Bresenham; dash: draw 2 of every 4
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx + dy, n = 0;
  g.fillStyle = `rgb(${col})`;
  for (;;) { if (!dash || (n++ % 4) < 2) g.fillRect(x0, y0, 1, 1); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy;
      x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
}
/* ------------------------------------------------------------ the journal */
/* Pages beside the map, on the same parchment: the countries (their emblems), the play (game.js PLAY icons), the wonders
 * (the catalog's names). Found: drawn in full colour; seen in passing (by the screensaver): drawn in ink alone, no colour;
 * not yet: a silhouette. */
const PARCH = new Map();                                // painted once per size: it was 64,000 one-pixel fills on every frame
function parchment(g, x, y, w, h) {
  const key = w + "x" + h; let cv = PARCH.get(key);
  if (!cv) { cv = mk(w, h); PARCH.set(key, cv); parchmentPaint(cv.getContext("2d"), 0, 0, w, h); }
  g.drawImage(cv, x, y);
}
function parchmentPaint(g, x, y, w, h) {
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c += 1) {
    const e = Math.min(r, h - 1 - r, c * 0.7, (w - 1 - c) * 0.7), f = e < 6 ? 2 : e < 16 ? 1 : 0, f2 = e < 5 ? 2 : e < 14 ? 1 : 0;
    const pick = ((r & 1) ^ (c & 1)) ? f2 : f;
    if (c === 0 || pick !== ((((r & 1) ^ ((c - 1) & 1)) ? f2 : f))) g.fillStyle = `rgb(${PAPER[pick]})`;
    g.fillRect(x + c, y + r, 1, 1);
  }
  g.fillStyle = `rgb(${INKB})`; g.fillRect(x + 3, y + 3, w - 6, 1); g.fillRect(x + 3, y + h - 4, w - 6, 1); g.fillRect(x + 3, y + 3, 1, h - 6); g.fillRect(x + w - 4, y + 3, 1, h - 6);
}
/* An 11x11 picture as found (its colours), seen in passing (outlined in ink), or not yet (a silhouette in faded ink). */
function picture(g, rows, pal, cx, cy, level) {
  const on = (r, c) => rows[r] && rows[r][c] && rows[r][c] !== ".";
  rows.forEach((row, r) => { for (let c = 0; c < row.length; c++) {
    if (!on(r, c)) continue;
    if (level === 2) g.fillStyle = `rgb(${pal[row[c]] || INKB})`;
    else if (level === 1) { const edge = !on(r - 1, c) || !on(r + 1, c) || !on(r, c - 1) || !on(r, c + 1); if (!edge) continue; g.fillStyle = `rgb(${INKB})`; }
    else { const edge = !on(r - 1, c) || !on(r + 1, c) || !on(r, c - 1) || !on(r, c + 1); g.fillStyle = edge ? "rgb(150,132,100)" : "rgb(178,160,124)"; }   // (a step darker than the parchment, its edge darker still: the faded ink was all but invisible)
    g.fillRect(cx - 5 + c, cy - 5 + r, 1, 1);
  } });
}
const JPAGES = ["map", "countries", "play", "wonders"];
/* A wonder not yet seen, as a riddle of where and when to look: an emergent one by the rule it comes from (wonders.js),
 * an authored one by its countries and its hours. */
const RULE_WORDS = { rainbow: "a low sun after rain", moonbow: "a bright moon after rain", sunDogs: "a low sun in a hard frost", greenFlash: "sunset over a flat horizon",
  noctilucent: "midsummer nights, late", lowMoon: "a moon just risen", heatLightning: "warm close nights", mirage: "a hot noon over flat ground", sunshower: "sun and rain at once",
  gale: "a gale", squall: "snow on a hard wind", thunder: "a thunderstorm", flood: "after a storm", windy: "a windy day", calm: "a still day", cloudSea: "foggy mornings up high",
  fogRiver: "foggy mornings by water", hoarfrost: "dawn after a freezing fog", sporeFog: "fog among the fungi", crystalChime: "wind among the crystals", fireflies: "warm still damp nights",
  glowTide: "warm nights by the sea or the marsh", dragonflies: "hot days by fresh water", frogChoir: "warm dusks by the water", hawk: "open country by day", thermal: "hot clear noons",
  murmuration: "dusk in the cold months", swallowsLow: "a close day before rain", thistledown: "late summer on a breeze", finches: "the fields by day", hedgehog: "mild dusks by the hedges",
  snailRain: "just after rain", leafWhirl: "autumn gusts", petalStorm: "blossom on a wind" };
/* (what to look for and where: "something in the sky, in Glimmerfen, by night"; "watch for a low sun after rain" -
 * "in anywhere" and "wherever there is midsummer nights" read wrong, playtest 2 Dec) */
const WHERE_SEEN = { sky: "something in the sky", far: "something out across the land", back: "something out across the land", vista: "something out across the land",
  mid: "something beside the way", road: "something on the road", ground: "something on the road", near: "something close by", sea: "something out at sea",
  fx: "something in the air", none: "something in the air or the light" };
/* The name as an I Spy clue: each word's first letter, the rest blanks ("P______ and m___") - small words kept whole. */
const spy = (name) => String(name || "").split(" ").map((wd) => wd.length <= 3 ? wd : wd[0] + "_".repeat(Math.min(6, wd.length - 1))).join(" ");
function riddle(c) {
  if (c.nature === "emergent" && c.when && c.when.phys) return "watch for " + (RULE_WORDS[c.when.phys] || "the right weather") + (c.name ? ": " + spy(c.name) : "");
  const rs = c.regions || [], names = rs.length && rs.length < 6 ? "in " + rs.map((r) => (PW.REG[r] && PW.REG[r].name || r).split(" ")[0]).join(", ") : "in any country";
  const src = String(c.when || ""), hrs = /< -10|night\(/.test(src) ? "by night" : /dusk|dawn/.test(src) ? "at dusk or dawn" : /> 2|day\(/.test(src) ? "by day" : "";
  return [WHERE_SEEN[c.layer] || "something", names, hrs].filter(Boolean).join(", ") + (c.name ? ": " + spy(c.name) : "");
}
function drawJournal(g, now, page, sel) {
  const w = 300, h = 214, x = Math.round((W - w) / 2), y = Math.round((H - h) / 2), J = PW.game ? PW.game.journal() : { c: {}, p: {}, w: {} };
  parchment(g, x, y, w, h);
  const ink = (s, col = INKB) => text(s, col, 1, PAPER[0]);
  const title = { countries: "The Journal: Countries", play: "The Journal: Things Done", wonders: "The Journal: Wonders Seen" }[page];
  const head = ink(title); g.drawImage(head, x + Math.round((w - head.w) / 2), y + 8);
  let count = 0, total = 0;
  if (page === "countries") {
    const rs = Object.keys(EMBLEM); total = rs.length;
    rs.forEach((rg, i) => { const lv = J.c[rg] || 0; if (lv) count++;
      const cx = x + 34 + (i % 5) * 58, cy = y + 40 + Math.floor(i / 5) * 52;
      if (lv === 2) emblem(g, rg, cx, cy); else picture(g, EMBLEM[rg], EMC, cx, cy, lv);
      const nm = lv ? (PW.REG[rg] && PW.REG[rg].name || rg).replace(/ (Meadows|Peaks|Ruins|Flats|Coast|Terraces|Reaches|Vale|Hollow)$/, "") : "?";
      const t = ink(nm, lv === 2 ? INKB : [150, 120, 90]); g.drawImage(t, Math.round(cx - t.w / 2), cy + 8); });
  } else if (page === "play") {
    const P = PW.game ? PW.game.PLAY : []; total = P.length;
    P.forEach((p, i) => { const lv = J.p[p.id] || 0; if (lv) count++;
      const col = i % 7, row = Math.floor(i / 7), cx = x + 30 + col * 40, cy = y + 38 + row * 44;
      picture(g, p.icon, PW.game.INK, cx, cy, lv);
      if (i === sel) { g.fillStyle = `rgb(${RED})`; g.fillRect(cx - 7, cy + 7, 15, 1); } });
    const p = P[Math.min(sel, P.length - 1)];
    if (p) { const lv = J.p[p.id] || 0, t = ink(lv ? p.name : p.name + " - " + p.hint, lv ? INKB : [150, 120, 90]); g.drawImage(t, x + Math.round((w - t.w) / 2), y + h - 30); }
  } else {
    const all = PW.game ? PW.game.wonders() : [], list = all.filter((c) => J.w[c.id]).concat(all.filter((c) => !J.w[c.id])); total = list.length;   // (what they hold first, so it can be found)
    // up/down picks one (the page follows it); under the list, what the picked one is (about.js) - once it has been seen
    const per = 13, cols = 3, pick = Math.min(sel, list.length - 1), top = Math.min(Math.max(0, Math.floor(pick / cols) - 6), Math.max(0, Math.ceil(list.length / cols) - per));
    list.forEach((c) => { if (J.w[c.id]) count++; });
    for (let r = 0; r < per; r++) for (let k = 0; k < cols; k++) {
      const c = list[(top + r) * cols + k]; if (!c) continue;
      const lv = J.w[c.id] || 0, tx = x + 12 + k * 96, ty = y + 22 + r * 10;
      if (lv) g.drawImage(ink(fit(c.name, 1, 92), lv === 2 ? INKB : [150, 120, 90]), tx, ty);
      else { g.fillStyle = "rgb(204,186,148)"; g.fillRect(tx + 1, ty + 3, Math.min(88, 18 + (c.name.length * 3) % 60), 3); }   // a silhouette of a name
      if ((top + r) * cols + k === pick) { g.fillStyle = `rgb(${RED})`; g.fillRect(tx - 5, ty + 3, 3, 3); }
    }
    const pc = list[pick];
    if (pc) { const lv = J.w[pc.id] || 0, TIER = { uncommon: "uncommon", rare: "rare", legendary: "legendary", calendar: "on its day of the year", arc: "part of a story" }[pc.tier] || pc.tier;
      const lines = lv ? wrap((PW.ABOUT && PW.ABOUT[pc.id]) || pc.name, w - 28) : wrap("Not yet seen (" + TIER + "): " + riddle(pc), w - 28);
      lines.slice(0, 3).forEach((l, i) => { const t = ink(l, lv ? INKB : [150, 120, 90]); g.drawImage(t, x + Math.round((w - t.w) / 2), y + 158 + i * 10); }); }
  }
  const sum = ink(`${count} of ${total}` + (page === "wonders" ? " · up/down picks" : page === "play" ? " · up/down picks" : "") + " · arrows move, a row's end turns the page · " + (PW.keyboard ? "Z" : "B") + " closes", [140, 110, 80]);
  g.drawImage(sum, x + Math.round((w - sum.w) / 2), y + h - 15);
}
/* The map as a picture (it was emblems joined by dotted straight lines: a diagram, not a map). One island on the
 * parchment, tinted by hand: each country its own ground colour washed into the paper, their borders wandering, a dark
 * inked coast with the sea pale round it and a few wave strokes; each country's land marked with small signs of what
 * grows or stands there (trees, peaks, mushrooms, crystals, columns, reeds, terraces); the roads winding tracks between
 * them. Painted once into its own canvas (it never changes) and laid down each frame. */
const MAP_SIGN = {                                      // [rows of EMC keys] scattered over a country's land
  greenmere: [".g.", "gGg", ".D."], applewick: [".g.", "grg", ".D."], emberwood: [".r.", "rRr", ".D."], deepwood: [".d.", "ddd", ".D."],
  reedwater: ["d.d", "ddd", "bbb"], glimmerfen: ["g.g", "g.g", "bbb"], mycelium: ["ppp", "PpP", ".w."], frostspire: ["..w..", ".wwC.", "ccCCC"],
  bramblemoor: [".hh.", "hhHH"], cinderveil: [".v.", ".V.", "vVV"], skyreach: ["sss", ".s.", ".s."], saltglass: ["w.w", ".p."],
  jadestep: ["jjj.", ".JJJ"], rustfield: [".o.", "oOo", "o.o"], tidewatch: [".ss.", "ssss"] };
const mapBend = (a, b) => (PW.hash01((a.charCodeAt(0) * 31 + a.charCodeAt(2)) ^ (b.charCodeAt(0) * 17 + b.charCodeAt(2)), 411) - 0.5) * 16;
function mapRoad(g, pa, pb, bend, col, dash, dy = 0) {  // a road as a track that wanders: a bowed line between the two places, in short straight runs
  const [ax, ay] = pa, [bx, by] = pb, len = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / len, ny = (bx - ax) / len; let lx = ax, ly = ay;
  for (let i = 1; i <= 8; i++) { const t = i / 8, k = Math.sin(Math.PI * t) * bend + Math.sin(Math.PI * 3 * t) * bend * 0.25, qx = ax + (bx - ax) * t + nx * k, qy = ay + (by - ay) * t + ny * k;
    inkLine(g, lx, ly + dy, qx, qy + dy, col, dash); lx = qx; ly = qy; }
}
let MAPCV = null;
function mapBase(w, h) {
  if (MAPCV) return MAPCV;
  const c = mk(w, h), g = c.getContext("2d"), M = PW.MAP, ids = Object.keys(M.at), at = ids.map((r) => [22 + M.at[r][0] * 2.56, 26 + M.at[r][1] * 1.66]);
  for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) {          // the parchment, darker toward its edges, joined by an ordered dither
    const e = Math.min(r, h - 1 - r, q * 0.7, (w - 1 - q) * 0.7), f = e < 6 ? 2 : e < 16 ? 1 : 0, f2 = e < 5 ? 2 : e < 14 ? 1 : 0;
    g.fillStyle = `rgb(${PAPER[((r & 1) ^ (q & 1)) ? f2 : f]})`; g.fillRect(q, r, 1, 1); }
  g.fillStyle = `rgb(${INKB})`; g.fillRect(3, 3, w - 6, 1); g.fillRect(3, h - 4, w - 6, 1); g.fillRect(3, 3, 1, h - 6); g.fillRect(w - 4, 3, 1, h - 6);   // the ruled border
  const X0 = 8, Y0 = 20, X1 = w - 8, Y1 = h - 32, mw = X1 - X0, mh = Y1 - Y0, own = new Int8Array(mw * mh).fill(-1);
  for (let yy = 0; yy < mh; yy++) for (let xx = 0; xx < mw; xx++) {   // whose land each point is: the nearest country, the borders and the coast wandering (noise)
    const mx = X0 + xx, my = Y0 + yy, wob = (PW.fbm2(mx / 16, my / 16, 77, 3) - 0.5) * 22, wb2 = (PW.fbm2(mx / 9, my / 9, 78, 2) - 0.5) * 10;
    let best = 1e9, bi = -1; for (let i = 0; i < at.length; i++) { const d = Math.hypot(mx + wb2 - at[i][0], (my - wb2 - at[i][1]) * 1.15); if (d < best) { best = d; bi = i; } }
    const edge = Math.min(xx, yy, mw - 1 - xx, mh - 1 - yy);
    if (best < 27 + wob && edge > 2) own[yy * mw + xx] = bi;
  }
  const o = (xx, yy) => (xx < 0 || yy < 0 || xx >= mw || yy >= mh ? -1 : own[yy * mw + xx]), mix = (c, d, k) => c.map((v, j) => Math.round(v + (d[j] - v) * k));
  const SEA = [188, 206, 202], SEA2 = [206, 220, 212], COAST = [112, 84, 60];
  for (let yy = 0; yy < mh; yy++) for (let xx = 0; xx < mw; xx++) {
    const mx = X0 + xx, my = Y0 + yy, i = o(xx, yy); let col;
    if (i < 0) {                                         // the sea: pale, a lighter band along the shore, wave strokes in rows further out
      let near = false; for (let d = 1; d <= 3 && !near; d++) if (o(xx - d, yy) >= 0 || o(xx + d, yy) >= 0 || o(xx, yy - d) >= 0 || o(xx, yy + d) >= 0) near = true;
      col = near ? SEA2 : (my % 7 === 3 && PW.hash2(Math.floor((mx + (my % 14 ? 0 : 5)) / 10), my, 81) > 0.45 && (mx + (my % 14 ? 0 : 5)) % 10 < 4) ? SEA2 : SEA;
    } else {
      const coast = o(xx - 1, yy) < 0 || o(xx + 1, yy) < 0 || o(xx, yy - 1) < 0 || o(xx, yy + 1) < 0;
      const R = PW.REG[ids[i]], wash = mix(R.grass, PAPER[0], 0.42), tone = PW.fbm2(mx / 11, my / 6, 79 + i, 2);
      col = coast ? COAST : o(xx, yy + 1) !== i && o(xx, yy + 1) >= 0 && ((mx >> 1) & 1) ? mix(wash, COAST, 0.45)     // a border: a dotted line where two countries meet
        : o(xx + 1, yy) !== i && o(xx + 1, yy) >= 0 && ((my >> 1) & 1) ? mix(wash, COAST, 0.45) : tone > 0.62 ? mix(wash, PAPER[0], 0.3) : tone < 0.36 ? mix(wash, COAST, 0.12) : wash;
    }
    g.fillStyle = `rgb(${col})`; g.fillRect(mx, my, 1, 1);
  }
  for (const [a, b] of M.roads) mapRoad(g, at[ids.indexOf(a)], at[ids.indexOf(b)], mapBend(a, b), [124, 96, 70], 1);   // the roads, worn tracks
  ids.forEach((rg, i) => { const sg = MAP_SIGN[rg]; if (!sg) return;   // each country's signs, scattered on its own land clear of its emblem, its name and the roads' ends
    for (let k = 0, n = 0; k < 60 && n < 13; k++) { const sx = Math.round(at[i][0] + (PW.hash01(i * 53 + k, 91) - 0.5) * 62), sy = Math.round(at[i][1] + (PW.hash01(i * 53 + k, 92) - 0.5) * 50);
      if (Math.abs(sx - at[i][0]) < 9 && sy > at[i][1] - 9 && sy < at[i][1] + 9) continue;                      // the emblem
      if (Math.abs(sx - at[i][0]) < 30 && sy > at[i][1] + 3 && sy < at[i][1] + 19) continue;                    // its name
      let ok = true; for (let r = -1; r <= sg.length && ok; r++) for (let q = -1; q <= sg[0].length && ok; q++) if (o(sx + q - X0, sy + r - Y0) !== i) ok = false;
      if (!ok) continue; n++;
      sg.forEach((row, r) => { for (let q = 0; q < row.length; q++) if (row[q] !== ".") { g.fillStyle = `rgb(${mix(EMC[row[q]], COAST, 0.12)})`; g.fillRect(sx + q, sy + r, 1, 1); } }); } });
  return (MAPCV = c);
}
function drawMap(g, now, info) {
  const w = 300, h = 214, x = Math.round((W - w) / 2), y = Math.round((H - h) / 2);
  g.drawImage(mapBase(w, h), x, y);
  const M = PW.MAP, px = (rg) => [x + 22 + M.at[rg][0] * 2.56, y + 26 + M.at[rg][1] * 1.66];
  const path = info.path || [];
  // this week's way, in red ink: a fine line along each road they took, bolder for the last day's (most recent last)
  const bendOf = (a, b) => { const fw = M.roads.some(([p, q]) => p === a && q === b); return fw ? mapBend(a, b) : -mapBend(b, a); };   // (the same bow whichever way it is walked)
  for (let i = 1; i < path.length; i++) { const pa = px(path[i - 1]), pb = px(path[i]), recent = i > path.length - 4, bd = bendOf(path[i - 1], path[i]);
    mapRoad(g, pa, pb, bd, recent ? RED : [200, 110, 90], recent ? 0 : 1); if (recent) mapRoad(g, pa, pb, bd, RED, 0, 1); }
  for (const rg of Object.keys(M.at)) {
    const [cx, cy] = px(rg), here = rg === info.region;
    emblem(g, rg, Math.round(cx), Math.round(cy));
    const name = (PW.REG[rg] && PW.REG[rg].name || rg).replace(/ (Meadows|Peaks|Ruins|Flats|Coast|Terraces|Reaches|Vale|Hollow)$/, "");
    const tc = text(name, here ? [120, 30, 24] : INKB, 1, PAPER[0]);
    g.drawImage(tc, Math.round(cx - tc.w / 2), Math.round(cy + 7));
  }
  if (info.region && M.at[info.region]) {               // the travelers' marker: a red pin over where they are, bobbing slowly
    const [cx, cy] = px(info.region), bob = Math.floor(now / 700) % 2;
    g.fillStyle = `rgb(${INK})`; g.fillRect(Math.round(cx) - 2, Math.round(cy) - 14 - bob, 5, 5); g.fillRect(Math.round(cx), Math.round(cy) - 9 - bob, 1, 3);
    g.fillStyle = `rgb(${RED})`; g.fillRect(Math.round(cx) - 1, Math.round(cy) - 13 - bob, 3, 3); g.fillStyle = "rgb(240,150,130)"; g.fillRect(Math.round(cx), Math.round(cy) - 13 - bob, 1, 1);
  }
  const head = text("The Wanderers' Map", INKB, 1, PAPER[0]); g.drawImage(head, x + Math.round((w - head.w) / 2), y + 8);
  if (info.fork && M.at[info.region]) {                  // in a game, at a fork: what lies each way, the way chosen in gold
    const [ax, ay] = px(info.region);
    for (const r of info.fork.options) { if (!M.at[r]) continue; const on = r === info.fork.choice, bd = bendOf(info.region, r);
      mapRoad(g, [ax, ay], px(r), bd, on ? [214, 160, 40] : [150, 120, 90], on ? 0 : 1, -1); if (on) mapRoad(g, [ax, ay], px(r), bd, [214, 160, 40], 0); }
    const nm = (PW.REG[info.fork.choice] && PW.REG[info.fork.choice].name) || info.fork.choice, t = text("Ahead: " + nm + (info.fork.options.length > 1 ? " (up/down on the road changes it)" : ""), [150, 100, 20], 1, PAPER[0]);
    g.drawImage(t, x + Math.round((w - t.w) / 2), y + h - 26);
  }
  const foot = text("red: their way this week · left/right: the journal · " + (PW.keyboard ? "Z" : "B") + " closes", [140, 110, 80], 1, PAPER[0]);
  g.drawImage(foot, x + Math.round((w - foot.w) / 2), y + h - 15);
}

const ui = PW.ui = {
  open: false, sel: 0, openedAt: 0, lastKey: 0, cap: null, header: () => [],
  say(lines, ms = 8000) { if (!S.captions) return; this.cap = { lines: lines.filter(Boolean), t0: performance.now(), ms }; },
  show(header) { ROWS = rowsNow(); this.header = header; this.open = true; this.sel = 0; this.lastKey = performance.now(); },
  showMap(info) { this.open = false; this.mapOpen = true; this.page = 0; this.jsel = 0; this.mapAt = performance.now(); if (info) this.mapInfo = info; },
  showJournal() { this.showMap(null); this.page = 1; },
  hide() { this.open = false; },
  box: (g, x, y, w, h) => windowBox(g, x, y, w, h), cursor: (g, x, y) => cursor(g, x, y), picture: (g, rows, pal, cx, cy, lv) => picture(g, rows, pal, cx, cy, lv),
  key(k) {
    if (this.open || this.mapOpen) k = { x: "Enter", X: "Enter", z: "Escape", Z: "Escape" }[k] || k;   // (in a game the pad's A and B are x and z)
    if (this.mapOpen) {                                   // the map and the journal's pages beside it
      this.mapAt = performance.now();
      // (a page of pictures is a grid: up/down a row (round from the bottom to the top), left/right along it - at the row's
      // end the page turns; A picks, never closes - each of these was a wrong guess first: playtest 25 Nov)
      const pg = JPAGES[this.page], n = !PW.game ? 0 : pg === "play" ? PW.game.PLAY.length : pg === "wonders" ? PW.game.wonders().length : pg === "countries" ? 15 : 0, cols = { play: 7, wonders: 3, countries: 5 }[pg] || 1;
      const turn = (d) => { this.page = (this.page + d + JPAGES.length) % JPAGES.length; this.jsel = 0; };
      if (k === "ArrowLeft" || k === "ArrowRight") { const d = k === "ArrowRight" ? 1 : -1, col = this.jsel % cols;
        if (n && ((d > 0 && col < cols - 1 && this.jsel + 1 < n) || (d < 0 && col > 0))) this.jsel += d; else turn(d); }
      else if (k === "ArrowUp" || k === "ArrowDown") { if (n) { const rows = Math.ceil(n / cols), col = this.jsel % cols; let r = Math.floor(this.jsel / cols) + (k === "ArrowDown" ? 1 : -1);
        r = (r + rows) % rows; this.jsel = Math.min(n - 1, r * cols + col); } }
      else if (k === "Enter") {}
      else if (k === "Shift" || k === "Escape" || k === "Backspace" || k === "F10") this.mapOpen = false;
      else if (!/^[a-zA-Z ]$/.test(k)) this.mapOpen = false;
      return true;
    }
    if (!this.open) return false;
    this.lastKey = performance.now();
    const r = ROWS[this.sel];
    switch (k) {
      case "ArrowUp": this.sel = (this.sel + ROWS.length - 1) % ROWS.length; break;
      case "ArrowDown": this.sel = (this.sel + 1) % ROWS.length; break;
      case "ArrowLeft": case "ArrowRight": case "Enter": case " ":
        if (r.close) { if (k === "Enter" || k === " ") this.hide(); }
        else { r.flip(); save(); if (!this.open) return true; ROWS = rowsNow(); this.sel = Math.min(this.sel, ROWS.length - 1); }
        break;
      case "Escape": case "Backspace": case "F10": this.hide(); break;
      default: return true;                               // the window has the remote while it's up
    }
    return true;
  },
  /* The clock as a thing in the world: bottom right, drawn after the path and before the foreground, so
   * the grasses and spires stand in front of it; in the scene's light, then lit by its lamps like everything else.
   * Called by the engine in art pixels. */
  drawWorld(g, LS) {
    if (!S.clock) return;
    const d = new Date();
    let h = d.getHours(); const m = String(d.getMinutes()).padStart(2, "0"), pm = h >= 12;
    if (!S.h24) h = h % 12 || 12;
    // (never too dark to read: in the dark a floor of three quarters, and an ink edge round the digits - grey digits all but
    // vanished into the night ground: critic 26 Nov)
    const dark = LS ? LS.night || 0 : 0, lc = LS ? CREAM.map((v, i) => Math.round(Math.min(255, v * Math.max(0.5 + 0.25 * dark, Math.min(1.05, LS.mult[i] * 1.1))) / 6) * 6) : CREAM, edge = dark > 0.4 ? [24, 22, 34] : undefined;
    const big = text((S.h24 ? String(h).padStart(2, "0") : String(h)) + ":" + m, lc, 2, edge, true), small = S.h24 ? null : text(pm ? "pm" : "am", lc, 1, edge);
    const x = W - 12 - big.w - (small ? small.w + 1 : 0), y = H - 12 - big.height + 2;
    const sm = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    big.gnote = 1; if (small) small.gnote = 1;   // (the clock: writing on the picture, not a surface in the world)
    g.drawImage(big, x, y); if (small) g.drawImage(small, x + big.w + 1, y + big.height - small.height - 1);
    g.imageSmoothingEnabled = sm; this.clk = { big, small, x, y };
  },
  /* After the foreground: the clock's upper part again, over the grass. It stands in the grass (the stalks cross its
   * feet: the maker's design, the clock a thing in the world), but the tallest ones no longer cross the digits where they
   * are read (the critic, 24 Nov: cattails and bamboo over the time). */
  drawWorldTop(g) {   // (all but its feet over the grass: with the lower 40% standing in it, the tall blades crossed the digits and the hour was
    // hard to read - critic 8 #22)
    const c = this.clk; this.clk = null; if (!S.clock || !c) return;
    const sm = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    const th = Math.round(c.big.height * 0.85); g.drawImage(c.big, 0, 0, c.big.width, th, c.x, c.y, c.big.width, th);
    if (c.small) { const sy = c.y + c.big.height - c.small.height - 1, st = Math.max(0, Math.min(c.small.height, c.y + th - sy)); if (st > 0) g.drawImage(c.small, 0, 0, c.small.width, st, c.x + c.big.w + 1, sy, c.small.width, st); }
    g.imageSmoothingEnabled = sm;
  },
  draw(g, sc) {
    const now = performance.now();
    if (this.open && now - this.lastKey > 45000) this.hide();   // left open: it closes itself
    g.save(); g.setTransform(sc, 0, 0, sc, 0, 0); g.globalAlpha = 1; g.imageSmoothingEnabled = false; g.globalCompositeOperation = "source-over";
    // (the clock is part of the world now: PW.drawWorldClock, drawn by the engine between the path and the foreground)
    // a caption, bottom left: the first line in big letters, the rest small; fades in and out
    if (this.cap && S.captions) {
      const age = now - this.cap.t0, a = Math.min(1, age / 600, (this.cap.ms - age) / 900);
      if (a <= 0) this.cap = null;
      else {
        g.globalAlpha = a * 0.95;
        const ls = this.cap.lines;
        let y = H - 10;
        for (let i = ls.length - 1; i >= 0; i--) {
          const c = text(fit(ls[i], i ? 1 : 2, W * 0.62), i ? DIM : CREAM, i ? 1 : 2);
          y -= c.height - (i ? 0 : 1); g.drawImage(c, 10, y); y -= 1;
        }
        g.globalAlpha = 1;
      }
    }
    if (this.open) this.drawWindow(g, now);
    if (!this.open && !this.mapOpen && PW.game) PW.game.drawHud(g, now);   // game mode's corner line, its menu, its notes
    if (this.mapOpen) { if (now - this.mapAt > 60000) this.mapOpen = false; else if (this.page) drawJournal(g, now, JPAGES[this.page], this.jsel);
      else drawMap(g, now, this.mapInfo ? this.mapInfo() : {}); }
    g.restore();
  },
  drawWindow(g, now) {
    const w = 236, head = this.header().filter(Boolean).flatMap((s, i) => (PW.font.wrap ? PW.font.wrap(s, w - 20) : [s]).map((l) => [l, i])), rowH = 12, x = Math.round((W - w) / 2);   // (each line wrapped, never cut off: playtest 25 Nov)
    const h = 12 + head.length * 10 + 6 + ROWS.length * rowH + 14, y = Math.round((H - h) / 2);
    windowBox(g, x, y, w, h);
    let yy = y + 7;
    head.forEach(([s, i]) => { g.drawImage(text(s, i ? DIM : GOLD, 1, INK), x + 10, yy); yy += 10; });
    g.fillStyle = "rgba(10,14,40,0.6)"; g.fillRect(x + 8, yy + 2, w - 16, 1);
    g.fillStyle = "rgba(255,255,255,0.22)"; g.fillRect(x + 8, yy + 3, w - 16, 1);
    yy += 8;
    ROWS.forEach((r, i) => {
      const on = i === this.sel;
      g.drawImage(text(r.label, on ? CREAM : DIM, 1, INK), x + 22, yy);
      if (!r.close) {
        const vc = text(r.get(), on ? GOLD : CREAM, 1, INK), L = text("<", GOLD, 1, INK), R = text(">", GOLD, 1, INK), vx = x + w - 12 - R.w - vc.w;
        g.drawImage(vc, vx, yy);
        if (on && Math.floor(now / 500) % 2 === 0) { g.drawImage(L, vx - L.w, yy); g.drawImage(R, vx + vc.w, yy); }   // the arrows blink, as in the old menus
      }
      if (on) cursor(g, x + 6 + (Math.floor(now / 400) % 2), yy);
      yy += rowH;
    });
    const nt = ROWS[this.sel].note, note = (typeof nt === "function" ? nt() : nt) || (ROWS[this.sel].close ? "B or + closes this too" : "A or left/right changes it");
    g.drawImage(text(note, DIM, 1, INK), x + Math.round((w - measure(note)) / 2) - 1, y + h - 12);
  },
};
PW.font = { text, measure, fit, wrap, GL };
PW.uiArt = { EMBLEM, EMC, HAND };                        // (the map's emblems and the cursor, for tools/sheets.js)
})(typeof self !== "undefined" ? self : this);
