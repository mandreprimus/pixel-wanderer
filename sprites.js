/* Pixel Wanderer: the eight travelers, the critters, the dragon and the colossus, pre-rendered
 * to RGBA with automatic selective outlines. A port of sprites.py, redrawn by the pixel-art skill.
 *
 * Walk cycles are 8 frames (Slynyrd, Pixelblog 50: "a solid balance between economy and fluidity"):
 * contact, down, pass, swing for each leg; the body is a pixel lower on contact and down, so the
 * head's path is a stepped triangle, not a sine. Legs are generated per frame; the art above them is
 * hand-drawn. Outlines are selective (Arne Jansson, Derek Yu): each edge pixel is a dark, cooler shade
 * of the colour it borders rather than one black, lighter along the top where the light falls,
 * coloured around things that glow, darkest under the feet. Shadow keys (a lowercase letter
 * under its capital) are re-derived along a hue-shifted ramp, so shade is cooler, not greyer. */
(function (G) {
"use strict";
const PW = G.PW;
const { Layer, ramp, rgb2hsv, inPoly, segDist, stampLine, blob, masonry } = PW;

const OUTLINE = [34, 26, 38];
const WALK_FRAMES = 8;

// Fill-only pixel art, facing right.
const CHARS = {
  wanderer: { home: ["greenmere", "bramblemoor", "tidewatch"], top: [
    "....CCCC....",
    "...CCCCCC...",
    "..CCSSSSC...",
    "..CHSSKSs...",
    "...SSSSS....",
    "..RRRRRRR...",
    ".PPCCCCCCC..",
    ".PPCCCCCCcS.",
    ".PpCCCCCCc..",
    ".PpCCCCCCc..",
    "..pCCCCCCc..",
    "...CCCCCCc..",
  ], pal: { C: [92, 112, 76], c: [66, 80, 56], S: [232, 182, 142], s: [196, 140, 108], K: [30, 24, 24],
    H: [62, 42, 32], R: [196, 70, 50], P: [142, 102, 62], p: [104, 74, 46] },
  legs: [[84, 74, 64], [70, 48, 38]], lantern: [7, -9] },
  pilgrim: { home: ["glimmerfen", "jadestep", "frostspire"], top: [
    "......HH......",
    ".....HHH......",
    ".....HHHH.....",
    "....HHHHH.....",
    "....HHHHHH....",
    "..hhhhhhhhhh..",
    ".....sSSK...t.",
    ".....SSSS...t.",
    "....CCCCC..yty",
    "...CCCCCCCSyYy",
    "...CCcCCCC.yyy",
    "...CCcCCCC..t.",
    "...CCcCCCC..t.",
    "...CCcCCCC..t.",
    "...CCCCCCC..t.",
  ], pal: { H: [58, 52, 92], h: [44, 38, 72], S: [236, 200, 170], s: [180, 140, 120], K: [30, 24, 24],
    C: [78, 70, 126], c: [58, 52, 98], t: [120, 86, 56], y: [255, 214, 120], Y: [255, 248, 210], _emit: "yY" },
  legs: [[60, 52, 80], [52, 40, 40]], alwaysLight: [5, -9], swing: "yY" },
  fox: { home: ["emberwood", "bramblemoor", "greenmere"], top: [
    "...O...O....",
    "...OO.OO....",
    "...OOOOOO...",
    "..OOOOKOW...",
    "..OOOOWWWN..",
    "...OOOWW....",
    "..GGGGGGG...",
    "TTGGGGGGGS..",
    "TTGGgGGGG...",
    ".TTGGgGGG...",
    ".TWGGGGGG...",
    "..WGGGGGG...",
  ], pal: { O: [226, 120, 48], W: [246, 236, 220], K: [30, 24, 24], N: [40, 30, 30], G: [70, 122, 84],
    g: [52, 92, 62], T: [214, 108, 40], S: [226, 120, 48] }, legs: [[96, 66, 46], [60, 40, 32]] },
  // a stone golem: a boulder of a body under a crown of moss with a flower in it, a heavy brow over
  // two glowing eyes, a crack for a mouth, a great fist hanging at each side
  golem: { home: ["frostspire", "rustfield", "skyreach", "cinderveil"], top: [
    "......mfm.......",
    "....mmMMMmm.....",
    "...mMMMMMMMm....",
    "...RRRRRRRRR....",
    "..RbbbbbbbbbR...",
    "..RRREERREERR...",
    "..RRRRRRRRRRR...",
    "..RRRrrrrRRRR...",
    ".ARRRRRRRRRRRA..",
    "AARRRRrRRRRRRAA.",
    "AA.RRRRRRRRR.AA.",
    "....RRRRRRR.....",
  ], pal: { m: [86, 140, 70], M: [110, 168, 84], f: [244, 206, 90], R: [138, 134, 128], r: [92, 88, 88], b: [96, 92, 90],
    E: [140, 250, 220], A: [120, 116, 112], _emit: "E" }, legs: [[112, 108, 104], [90, 86, 84]], stout: true, swing: "A" },
  // the moth: feathery antennae, big dark eyes, a fluffy white collar, and soft wings held open with eye-spots
  moth: { home: ["mycelium", "emberwood", "saltglass"], top: [
    "a.a.......a.a",
    ".a.a.....a.a.",
    "..a.a...a.a..",
    "....aFFFa....",
    "...FKKFKKF...",
    "...FFFFFFF...",
    "..CCCCCCCCC..",
    "WWWWWBBBWWWWW",
    "WEEWWBBBWWEEW",
    "WEEWWBBBWWEEW",
    "WWWWWBBBWWWWW",
    ".WwWWBBBWWwW.",
    "..WWWBBBWWW..",
  ], pal: { a: [214, 200, 164], F: [238, 228, 200], K: [24, 20, 26], C: [248, 242, 228], W: [160, 130, 100], w: [124, 98, 78],
    E: [228, 196, 120], B: [98, 78, 64] }, legs: [[120, 100, 84], [90, 72, 60]], swing: "a" },
  shroom: { home: ["mycelium", "glimmerfen", "jadestep"], top: [
    "...rrrrrr...",
    "..rrWrrrrr..",
    ".rrrrrrrWrr.",
    ".rWrrrrrrrr.",
    "..ssssssss..",
    "...PPPPPP...",
    "...PPKPPK...",
    "...PPPPPP...",
    "....bbbb....",
    "...bbbbbb...",
  ], pal: { r: [206, 58, 60], W: [248, 240, 230], s: [232, 206, 176], P: [240, 222, 196], K: [30, 24, 24],
    b: [110, 150, 120] }, legs: [[210, 190, 160], [120, 90, 70]], short: true },
  // the river otter: upright, cream-bellied, its tail swinging with each step
  otter: { home: ["reedwater", "glimmerfen", "tidewatch"], top: [
    "............",
    "....OOOO....",
    "...OOOOOO...",
    "...OOOKOWW..",
    "...OOOOWWN..",
    "....OOOWW...",
    "...OOOOOO...",
    "..OOOWWWOO..",
    "T.OOOWWWO...",
    "TTOoOWWWO...",
    ".TOoOWWOO...",
    "..OOOOOOO...",
  ], pal: { O: [134, 94, 62], o: [104, 72, 48], W: [228, 208, 172], K: [24, 20, 22], N: [44, 30, 28], T: [116, 80, 54] },
  legs: [[112, 78, 52], [82, 58, 40]], short: true, swing: "T" },
  // the lamplighter, in a yellow sou'wester, a lantern on a pole that sways as they go
  lamplighter: { home: ["emberwood", "jadestep", "greenmere", "reedwater"], top: [
    "....YYY...l.",
    "...YYYYY.lLl",
    "..YYYYYYY.l.",
    "....SSKS..p.",
    "....SSSS..p.",
    "...CCCCC..p.",
    "..CCCCCCCSp.",
    "..CCcCCCC.p.",
    "..CCcCCCC.p.",
    "..CCCCCCC.p.",
    "...CCCCC..p.",
  ], pal: { Y: [236, 192, 64], C: [228, 178, 58], c: [186, 136, 40], S: [232, 190, 150], K: [30, 24, 24], p: [112, 86, 62],
    l: [70, 60, 56], L: [255, 222, 140], _emit: "L" }, legs: [[70, 76, 96], [60, 44, 40]], alwaysLight: [5, -14], swing: "lL" },
};

/* The people met on the road, drawn at the travelers' scale and walked by the same legs. */
const NPCS = {
  peddler: { top: [
    "...HHHH.....",
    "..HHHHHH....",
    "HHHHHHHHHH..",
    "...SSKSs....",
    "...SSSSS....",
    "PPPCCCCCC...",
    "PPPCCCCCCcS.",
    "PpPCCBBCCc..",
    "PpPCCCCCCc..",
    "PPPCCCCCCc..",
    "..pCCCCCCc..",
    "...CCCCCCc..",
  ], pal: { H: [120, 84, 52], S: [226, 180, 140], s: [190, 140, 108], K: [30, 24, 24], C: [150, 100, 60], c: [116, 76, 46],
    B: [220, 190, 90], P: [170, 130, 80], p: [130, 96, 60] }, legs: [[90, 70, 56], [60, 44, 36]] },
  shepherd: { top: [
    "............",
    "...hhhhh....",
    ".hhhhhhhhh..",
    "...SSKSs....",
    "...SSSSS....",
    "..CCCCCCC...",
    ".CCCCCCCCcS.",
    ".CCCCBCCCc..",
    "..CCCCCCCc..",
    "..CCCCCCCc..",
    "..CCCCCCCc..",
    "...CCCCCCc..",
  ], pal: { h: [220, 196, 120], S: [228, 184, 146], s: [196, 146, 110], K: [30, 24, 24], C: [110, 140, 84], c: [84, 108, 64], B: [120, 90, 60] },
  legs: [[96, 84, 70], [70, 52, 40]], shape: ["tall", "staff"] },
  courier: { top: [
    "............",
    "...BBBBB....",
    "..BBBBBBBB..",
    "...SSKSs....",
    "...SSSSS....",
    "..CCCCCCC...",
    ".PCCCCCCCcS.",
    ".PPCCRCCCc..",
    ".PPCCCCCCc..",
    "..CCCCCCCc..",
    "..CCCCCCCc..",
    "...CCCCCCc..",
  ], pal: { B: [60, 90, 150], S: [214, 166, 126], s: [178, 130, 98], K: [30, 24, 24], C: [80, 120, 180], c: [60, 92, 140], R: [220, 190, 90],
    P: [150, 110, 70] }, legs: [[70, 70, 90], [50, 40, 36]] },
  musician: { top: [
    "............",
    "...RRRRR....",
    "..RRRRRRR...",
    "...SSKSs....",
    "...SSSSS....",
    "...WWWWW....",
    "..CCCCCCCS..",
    "..CCCCCCCc..",
    "..CCCBCCCc..",
    "..CCCCCCCc..",
    "..CCCCCCCc..",
    "...CCCCCC...",
  ], pal: { R: [190, 50, 60], S: [232, 190, 150], s: [196, 150, 116], K: [30, 24, 24], W: [240, 236, 226], C: [100, 70, 130], c: [76, 52, 100], B: [220, 190, 90] },
  legs: [[60, 50, 70], [44, 34, 40]], shape: ["hunch"] },
  painter: { top: [
    "............",
    "...BBBBB....",
    "..BBBBBBBB..",
    "...SSKSs....",
    "...SSSSS....",
    "..WWWWWWW...",
    ".WWRWWWYWWS.",
    ".WWWWBWWWw..",
    "..WWYWWWRw..",
    "..WWWWWWWw..",
    "..WWWWWWWw..",
    "...WWWWWWw..",
  ], pal: { B: [50, 70, 120], S: [236, 194, 156], s: [200, 156, 120], K: [30, 24, 24], W: [236, 232, 220], w: [200, 196, 186], R: [220, 70, 70], Y: [240, 200, 60], B2: [0, 0, 0] },
  legs: [[80, 76, 90], [60, 46, 40]], shape: ["robe"] },
  cartographer: { top: [
    "............",
    "...HHHH.....",
    ".HHHHHHHH...",
    "...SSKSs....",
    "...SSSSS....",
    "..CCWCCCC...",
    ".CCCWCCCCcS.",
    ".CCCCBCCCc..",
    ".CCCCCCCCc..",
    ".CCCCCCCCc..",
    ".CCCCCCCCc..",
    ".CCCCCCCCc..",
  ], pal: { H: [50, 44, 50], S: [222, 178, 140], s: [186, 138, 104], K: [30, 24, 24], W: [236, 230, 210], C: [120, 90, 70], c: [92, 68, 52], B: [200, 170, 80] },
  legs: [[70, 60, 56], [50, 40, 36]], shape: ["stout"] },
  woodcutter: { top: [
    "............",
    "...RRRRR....",
    "..RRRRRRRR..",
    "...SSKSs....",
    "...GGGGG....",
    "....GGG.....",
    "..CcCcCcC...",
    ".CcCcCcCcCS.",
    ".cCcCBcCc...",
    "..CcCcCcC...",
    "..cCcCcCc...",
    "...CcCcCc...",
  ], pal: { R: [180, 50, 44], S: [222, 170, 130], s: [186, 130, 96], K: [30, 24, 24], G: [110, 70, 44], C: [190, 60, 50], c: [120, 36, 34], B: [60, 50, 40] },
  legs: [[70, 76, 100], [50, 38, 32]], shape: ["stout"] },
  hermit: { top: [
    "....hhhh....",
    "...hhhhhh...",
    "..hhSSSShh..",
    "..hhSKSKh...",
    "...hGGGGh...",
    "..hhGGGGhh..",
    "..hhhGGhhhS.",
    "..hhhhGhhh..",
    "..hhhhhhhh..",
    "..hhhhhhhh..",
    "..hhhhhhhh..",
    "...hhhhhh...",
  ], pal: { h: [120, 114, 100], S: [222, 186, 156], K: [30, 24, 24], G: [236, 236, 230] }, legs: [[100, 94, 84], [70, 60, 50]] },
  stranger: { top: [
    "....hhhh....",
    "...hhhhhh...",
    "..hhKKKKh...",
    "..hhKYKYh...",
    "...hKKKKh...",
    "..hhhhhhhh..",
    "..hhhhhhhhS.",
    "..hhhhhhhh..",
    "..hhhhhhhh..",
    "..hhhhhhhh..",
    "..hhhhhhhh..",
    "...hhhhhh...",
  ], pal: { h: [64, 56, 74], K: [20, 16, 24], Y: [200, 190, 160], S: [200, 170, 150] }, legs: [[50, 44, 56], [36, 30, 40]] },
  tealady: { top: [
    "............",
    "...RRRRR....",
    "..RRRRRRR...",
    "..RSSKSsR...",
    "...SSSSS....",
    "..CCCCCCC...",
    ".CCWWWWWCCS.",
    ".CCWWWWWCc..",
    "..CWWWWWCc..",
    "..CWWWWWCc..",
    "..CCCCCCCc..",
    "...CCCCCCc..",
  ], pal: { R: [80, 120, 170], S: [230, 196, 166], s: [196, 156, 126], K: [30, 24, 24], W: [240, 236, 226], C: [110, 70, 110], c: [84, 52, 84] },
  legs: [[90, 70, 90], [60, 44, 40]], shape: ["robe"] },
  dancer: { top: [
    "....RR......",
    "...RRRR.....",
    "..WWWWWW....",
    "..WKWWKW....",
    "...WWWW.....",
    "..RRRRRRR...",
    ".RRRRRRRRRS.",
    "RRRRYRRRRRR.",
    ".RRRRRRRRR..",
    "..RRRRRRRR..",
    ".RRRRRRRRRR.",
    "RRRRRRRRRRRR",
  ], pal: { R: [160, 40, 70], W: [244, 238, 224], K: [30, 24, 24], Y: [240, 200, 80], S: [220, 170, 140] }, legs: [[120, 40, 60], [60, 30, 36]], short: true },
  child: { top: [
    "..HHHH..",
    ".HHHHHH.",
    "..SKSs..",
    "..SSSS..",
    ".CCCCCC.",
    ".CCCCCCS",
    ".CCCCCC.",
    "..CCCC..",
  ], pal: { H: [200, 120, 50], S: [236, 196, 160], s: [200, 156, 124], K: [30, 24, 24], C: [90, 160, 200] }, legs: [[80, 80, 110], [60, 46, 40]], short: true },
};

/* Their silhouettes: drawn on one body, thirteen people read as one person in thirteen coats. Each may take a shape -
 * stout (a column wider each side through the body), robe (a long coat or skirt widening to its hem), tall (a row
 * more of body), staff (a crook or stick held upright beside them), hunch (the head and shoulders a pixel forward) -
 * worked on its grid of keys before it is coloured, so the light and the outline follow it. */
const SHAPES = {
  stout: (t) => t.map((r, i) => { const row = "." + r + "."; if (i < 5) return row;   // the body rows a pixel wider each side, in their edge colours
    const a = row.search(/[^.]/), b = row.length - 1 - [...row].reverse().join("").search(/[^.]/); if (a < 0) return row;
    return row.slice(0, a - 1) + row[a] + row.slice(a, b + 1) + row[b] + row.slice(b + 2); }),
  robe: (t) => t.map((r, i) => { const n = t.length, k = i - (n - 4); if (k < 0) return r;   // the last four rows flaring out to the hem
    const a = r.search(/[^.]/), b = r.length - 1 - [...r].reverse().join("").search(/[^.]/), grow = k >= 2 ? 1 : 0; if (a < 0 || !grow) return r;
    const arr = [...r]; if (a > 0) arr[a - 1] = r[a]; if (b < r.length - 1) arr[b + 1] = r[b]; return arr.join(""); }),
  tall: (t) => t.slice(0, 8).concat([t[7]], t.slice(8)),
  staff: (t) => t.map((r, i) => (i === 0 ? r + "pp" : i === 1 ? r + ".p" : r + "p.")),   // a crook beside them, its hook at the top
  hunch: (t) => t.map((r, i) => (i < 5 ? "." + r.slice(0, -1) : r)),
};
for (const d of Object.values(NPCS)) if (d.shape) { for (const sh of d.shape) d.top = SHAPES[sh](d.top); if (d.shape.includes("stout")) d.stout = true;
  const w = Math.max(...d.top.map((r) => r.length)); d.top = d.top.map((r) => r.padEnd(w, ".")); if (d.shape.includes("staff") && !d.pal.p) d.pal.p = [120, 92, 62]; }

/* Leg rows for one frame and the body's drop: two 1-px legs with 2-px boots. */
function legs(w, frame, pose, short = false, stout = false) {
  const n = short ? 2 : 4, c = Math.floor(w / 2);
  const [hipA, hipB] = stout ? [c - 3, c + 1] : [c - 2, c];
  const blank = () => Array(w).fill(".");
  if (pose === "sit") {
    const row = blank();
    for (let x = c - 2; x < Math.min(w, c + 4); x++) row[x] = "L";
    if (c + 4 < w) row[c + 4] = "B";
    return [[row.join("")], 0];
  }
  if (pose === "stand" || pose === "breathe") {         // breathe: the body a pixel lower, the knees a touch bent
    const rows = Array.from({ length: n }, blank);
    for (let r = 0; r < n; r++) for (const hx of [hipA, hipB]) {
      rows[r][hx] = r >= n - (short ? 1 : 2) ? "B" : "L";
      if (r === n - 1 && hx + 1 < w) rows[r][hx + 1] = "B";
    }
    if (pose === "breathe") return [rows.slice(1).map((r) => r.join("")), 1];
    return [rows.map((r) => r.join("")), 0];
  }
  const phi = 2 * Math.PI * (frame % WALK_FRAMES) / WALK_FRAMES;
  const amp = stout || short ? 1.5 : 2.6;
  const dA = amp * Math.cos(phi), dB = -dA;
  const swingA = Math.sin(phi) < -0.1, swingB = Math.sin(phi) > 0.1;   // leg moving forward: foot lifted
  const drop = (frame % WALK_FRAMES) % (WALK_FRAMES / 2) < WALK_FRAMES / 4 ? 1 : 0;   // low on contact and down
  const nn = n - drop;
  const rows = Array.from({ length: nn }, blank);
  const ls = [[dA, hipA, swingA], [dB, hipB, swingB]].sort((p, q) => p[0] - q[0]);   // back leg first, darker
  ls.forEach(([d, hip, swing], depth) => {
    const [lc, bc] = depth === 0 ? ["l", "b"] : ["L", "B"];
    const lift = swing ? 1 : 0;
    for (let r = 0; r < nn - lift; r++) {
      const fr = r / Math.max(1, nn - 1);
      const x = Math.min(w - 1, Math.max(0, Math.round(hip + d * fr)));
      rows[r][x] = r >= nn - lift - (short ? 1 : 2) ? bc : lc;
      if (r === nn - lift - 1 && x + 1 < w) rows[r][x + 1] = bc;
    }
  });
  return [rows.map((r) => r.join("")), drop];
}

/* Shadow keys along the ramp: a lowercase key that is a darker shade of its capital keeps its value
 * but takes the ramp's cooler hue. Different materials that merely share a letter are left alone. */
function rampPalette(pal) {
  const out = Object.assign({}, pal), lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  for (const k of Object.keys(pal)) {
    const U = k.toUpperCase();
    if (k === U || !pal[U] || !Array.isArray(pal[k])) continue;
    const lo = pal[k], hi = pal[U], hl = rgb2hsv(lo[0] / 255, lo[1] / 255, lo[2] / 255), hh = rgb2hsv(hi[0] / 255, hi[1] / 255, hi[2] / 255);
    const dh = Math.abs(((hl[0] - hh[0] + 540) % 360) - 180);
    if (lum(lo) >= lum(hi) || (hh[1] > 0.1 && dh > 30)) continue;
    out[k] = ramp(hi, Math.max(0.35, lum(lo) / Math.max(1, lum(hi))));
  }
  return out;
}

/* A character grid to { w, h, rgba, emit }, with a one-pixel selective outline. */
function gridToRGBA(grid, pal, outline = true) {
  pal = rampPalette(pal);
  const h = grid.length, w = Math.max(...grid.map((r) => r.length));
  const pad = outline ? 1 : 0, W2 = w + 2 * pad, H2 = h + 2 * pad;
  const rgba = new Uint8ClampedArray(W2 * H2 * 4), emit = new Uint8Array(W2 * H2);
  const ek = pal._emit || "";
  const ch = (r, c) => (r >= 0 && r < h && c >= 0 && c < w ? grid[r][c] || "." : ".");
  const filled = (r, c) => { const k = ch(r, c); return k !== "." && k !== " "; };
  if (outline)
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
      const r = y - 1, c = x - 1;
      if (filled(r, c)) continue;
      // which neighbour it outlines: beside, below or above
      let nb = null, side = "";
      for (const [dr, dc, sd] of [[0, -1, "s"], [0, 1, "s"], [-1, 0, "b"], [1, 0, "t"]]) if (filled(r + dr, c + dc)) { nb = ch(r + dr, c + dc); side = sd; if (sd === "s") break; }
      if (!nb) continue;
      const col = pal[nb] || OUTLINE;
      let o = side === "t" ? ramp(col, 0.55) : ramp(col, 0.36);       // lighter along the top, toward the light
      if (ek.includes(nb)) o = ramp(col, 0.72);                         // glowing things get a coloured edge
      if (r >= h) o = OUTLINE;                                          // darkest under the feet: it sits on the ground
      const i = (y * W2 + x) * 4;
      rgba[i] = o[0]; rgba[i + 1] = o[1]; rgba[i + 2] = o[2]; rgba[i + 3] = 255;
    }
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const k = grid[r][c] || ".";
    if (k === "." || k === " ") continue;
    const p = (r + pad) * W2 + c + pad;
    let col = pal[k];
    // form: the edge toward the light (top, right) a touch lighter, the far edge (left, bottom) a touch
    // darker, on the big flat areas only (not eyes, glows or one-pixel details)
    if (!ek.includes(k) && k !== "K" && (filled(r, c - 1) || filled(r, c + 1)) && (filled(r - 1, c) || filled(r + 1, c))) {
      const same = (rr, cc) => (grid[rr] && grid[rr][cc]) === k;
      if ((!filled(r - 1, c) || !filled(r, c + 1)) && same(r + 1, c) && same(r, c - 1)) col = ramp(col, 1.12);
      else if ((!filled(r + 1, c) || !filled(r, c - 1)) && same(r - 1, c) && same(r, c + 1)) col = ramp(col, 0.86);
    }
    rgba[p * 4] = col[0]; rgba[p * 4 + 1] = col[1]; rgba[p * 4 + 2] = col[2]; rgba[p * 4 + 3] = 255;
    if (ek.includes(k)) emit[p] = 255;
  }
  return { w: W2, h: H2, rgba, emit };
}

/* The same selective outline for any RGBA image (props, buildings): each edge pixel is a dark,
 * cooler shade of the colour it borders, lighter along the top, darkest along the base. */
function seloutRGBA(a) {
  const { w, h, rgba } = a, out = new Uint8ClampedArray(rgba);
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && rgba[(y * w + x) * 4 + 3] > 0;
  const col = (x, y) => { const i = (y * w + x) * 4; return [rgba[i], rgba[i + 1], rgba[i + 2]]; };
  let base = 0;
  for (let y = h - 1; y >= 0 && !base; y--) for (let x = 0; x < w; x++) if (on(x, y)) { base = y; break; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (on(x, y)) continue;
    let o = null;
    if (on(x - 1, y)) o = ramp(col(x - 1, y), 0.36);
    else if (on(x + 1, y)) o = ramp(col(x + 1, y), 0.36);
    else if (on(x, y - 1)) o = y > base ? OUTLINE : ramp(col(x, y - 1), 0.36);
    else if (on(x, y + 1)) o = ramp(col(x, y + 1), 0.55);
    if (!o) continue;
    const i = (y * w + x) * 4;
    out[i] = o[0]; out[i + 1] = o[1]; out[i + 2] = o[2]; out[i + 3] = 255;
  }
  return Object.assign({}, a, { rgba: out });
}

/* The near hand swings against the legs: a skin pixel at the front edge of the body (below the head)
 * moves a pixel forward, back to rest, then tucks behind the body, over the walk cycle. */
function swingArms(top, frame) {
  const ph = Math.sin(2 * Math.PI * (frame % WALK_FRAMES) / WALK_FRAMES + Math.PI), dx = ph > 0.5 ? 1 : ph < -0.5 ? -1 : 0;
  if (!dx) return top;
  const rows = top.map((r) => r.split(""));
  for (let r = 5; r < rows.length; r++) {
    const row = rows[r];
    for (let c = row.length - 1; c > 0; c--) {
      if (row[c] !== "S" && row[c] !== "s") continue;
      if (row[c + 1] && row[c + 1] !== ".") break;              // not at the front edge
      if (row[c - 1] === "." || row[c - 1] === "S") break;      // not a hand on a body
      if (dx > 0 && c + 1 < row.length) { row[c + 1] = row[c]; row[c] = "."; }
      else if (dx < 0) row[c] = ".";
      break;
    }
  }
  return rows.map((r) => r.join(""));
}

/* Something carried that swings with the step (the pilgrim's lantern): its pixels hang a pixel lower,
 * then a pixel forward, over the cycle, lagging the body. */
function swingKeys(top, keys, frame) {
  const f = (frame + 1) % WALK_FRAMES, dy = f % (WALK_FRAMES / 2) < WALK_FRAMES / 4 ? 1 : 0, dx = Math.sin(2 * Math.PI * f / WALK_FRAMES) > 0.6 ? 1 : 0;
  if (!dy && !dx) return top;
  const rows = top.map((r) => r.split("")), out = top.map((r) => r.split(""));
  for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) if (keys.includes(rows[r][c])) out[r][c] = ".";
  for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) {
    if (!keys.includes(rows[r][c])) continue;
    const rr = Math.min(rows.length - 1, r + dy), cc = Math.min(rows[r].length - 1, c + dx);
    if (out[rr][cc] === "." || keys.includes(rows[rr][cc])) out[rr][cc] = rows[r][c];
  }
  return out.map((r) => r.join(""));
}

/* One frame, feet on the last row (the outline row below). Pose: walk | stand | sit. */
function charFrame(kind, pose = "walk", frame = 0, outline = true) {
  const d = CHARS[kind] || NPCS[kind];
  const pal = Object.assign({}, d.pal);
  pal.L = d.legs[0]; pal.B = d.legs[1];
  pal.l = ramp(d.legs[0], 0.72); pal.b = ramp(d.legs[1], 0.72);   // the far leg, in shade
  const w = d.top[0].length;
  if (pose === "lie") return gridToRGBA(lieGrid(d, w), pal, outline);
  let [lg, drop] = legs(w, frame, pose, !!d.short, !!d.stout);
  if (d.float) {   // no legs: the robe's hem frays away into wisps that waver as it drifts (a ghost does not walk)
    const last = d.top[d.top.length - 1], key = last.replace(/\./g, "")[0] || "h";
    lg = [0, 1, 2].map((k) => [...last].map((c, x) => (c !== "." && ((x + frame + k) % (k + 2) === 0 || k === 0 && (x + frame) % 3)) ? key : ".").join("")); drop = 0; }
  let top = d.top;
  if (pose === "walk") { top = swingArms(top, frame); if (d.swing) top = swingKeys(top, d.swing, frame); }
  const grid = Array(drop).fill(".".repeat(w)).concat(top, lg);
  return gridToRGBA(grid, pal, outline);
}

/* Lying down (stargazing, a nap): on the back, head to the left, face to the sky, the near knee drawn up and the
 * far leg out straight. The body's grid of keys is turned a quarter before it is coloured, so its light, its form
 * shading and its outline are worked out for a body lying down - lit along the top, the dark contact line under its
 * whole length (gridToRGBA) - not a standing sprite's turned over with it (lit from the side, its foot line standing up). */
function lieGrid(d, w) {
  const top = d.top, th = top.length, n = d.short ? 2 : 4, c = Math.floor(w / 2);
  const [hipA, hipB] = d.stout ? [c - 3, c + 1] : [c - 2, c];
  const H2 = w, W2 = th + n + 4, g = Array.from({ length: H2 }, () => Array(W2).fill("."));
  for (let r = 0; r < H2; r++) for (let x = 0; x < th; x++) g[r][x] = (top[x][w - 1 - r] || ".");   // the body turned: head left, front up
  let gr = 0; for (let r = 0; r < H2; r++) if (g[r].slice(0, th).some((k) => k !== ".")) gr = r;   // its lowest row: what lies on the ground
  const put = (r, x, k) => { if (r >= 0 && r < H2 && x >= 0 && x < W2) g[r][x] = k; };
  const rA = Math.min(gr, H2 - 1 - hipA), rB = H2 - 1 - hipB;   // the far hip nearer the ground, the near one above it
  for (let i = 0; i < n; i++) put(rA, th + i, i >= n - 1 ? "b" : "l");   // the far leg out straight, in shade
  put(rA - 1, th + n - 1, "b");                                           // its boot's toe to the sky
  if (n < 4) { for (let i = 0; i < n; i++) put(rB, th + i, i >= n - 1 ? "B" : "L"); put(rB - 1, th + n - 1, "B"); }
  else {                                                                  // the near knee up: thigh rising from the hip, shin down to the boot flat on the ground,
    // two pixels thick (a one-pixel limb against the dark outline reads as a smudge, not a knee: Chunky Pixels Rule)
    const kx = th + 3, kr = Math.max(0, Math.min(rB, gr) - 3), fx = th + 5;
    const line = (r0, x0, r1, x1, k) => { const m = Math.max(Math.abs(r1 - r0), Math.abs(x1 - x0));
      for (let i = 0; i <= m; i++) { const r = Math.round(r0 + (r1 - r0) * i / m), x = Math.round(x0 + (x1 - x0) * i / m); put(r, x, k); put(r + 1, x, k); } };
    line(rB, th, kr, kx, "L"); line(kr, kx, gr - 2, fx, "L");
    put(gr - 1, fx, "B"); put(gr, fx, "B"); put(gr, fx + 1, "B"); put(gr - 1, fx + 1, "B");   // the boot, sole down
  }
  return g.map((r) => r.join("").replace(/\.+$/, ""));
}

/* An NPC's frames, made when first wanted. */
const npcCache = {};
function npcFrames(kind) {
  return npcCache[kind] || (npcCache[kind] = { walk: Array.from({ length: WALK_FRAMES }, (_, f) => charFrame(kind, "walk", f)),
    stand: [charFrame(kind, "stand"), charFrame(kind, "breathe")], sit: [charFrame(kind, "sit")], lie: [charFrame(kind, "lie")] });
}

function allCharFrames() {
  const out = {};
  for (const k of Object.keys(CHARS))
    out[k] = { walk: Array.from({ length: WALK_FRAMES }, (_, f) => charFrame(k, "walk", f)),
      stand: [charFrame(k, "stand"), charFrame(k, "breathe")], sit: [charFrame(k, "sit")], lie: [charFrame(k, "lie")] };
  return out;
}

/* ---------------------------------------------------------------- critters (static or 2-frame) */
/* Hand-drawn (2026-10-31, second pass): light from the upper right like everything else, a highlight
 * along each back, cool shade beneath, legs two pixels wide, an eye with a catchlight where there is
 * room, and a second walking frame for whatever walks. Facing right; the engine flips them. */
const CRITTERS = {
  sheep: [[[
    "....hh.hhh.....",
    "..hhWWhWWWhh...",
    ".hWWWWWWWWWWKK.",
    "hWWWWWWWWWWKKyK",
    "WWWWWWWWWWWKKKk",
    "sWWWWWWWWWWs.k.",
    ".ssssssssss....",
    "..LL.....LL....",
    "..L......L.....",
  ], [
    "....hh.hhh.....",
    "..hhWWhWWWhh...",
    ".hWWWWWWWWWWKK.",
    "hWWWWWWWWWWKKyK",
    "WWWWWWWWWWWKKKk",
    "sWWWWWWWWWWs.k.",
    ".ssssssssss....",
    "...LL.....LL...",
    "....L......L...",
  ]], { h: [255, 255, 250], W: [232, 228, 218], s: [170, 170, 178], K: [62, 54, 56], k: [36, 30, 32], y: [200, 190, 150], L: [52, 44, 46] }],
  lamb: [[[                                             // small, big-headed, short-legged
    "...hhh....",
    "..hWWWh.KK",
    ".hWWWWWKKy",
    "sWWWWWWKKk",
    ".ssssss...",
    "..L...L...",
  ], [
    "...hhh....",
    "..hWWWh.KK",
    ".hWWWWWKKy",
    "sWWWWWWKKk",
    ".ssssss...",
    "...L.L....",
  ]], { h: [255, 255, 250], W: [240, 236, 228], s: [180, 178, 184], K: [230, 214, 200], k: [60, 46, 46], y: [40, 30, 30], L: [90, 76, 76] }],
  collie: [[[                                          // a sheepdog: black saddle, white blaze, ruff and forelegs
    "..........KK..",
    ".........KKKK.",
    "K........KyWWk",
    ".KKKKKKKKKKWW.",
    "..KKKKKKKKWW..",
    "..sKKKKKKKW...",
    "..K.K...W.W...",
    "..K..K..W..W..",
  ], [
    "..........KK..",
    ".........KKKK.",
    "K........KyWWk",
    ".KKKKKKKKKKWW.",
    "..KKKKKKKKWW..",
    "..sKKKKKKKW...",
    "...KK....WW...",
    "...K.....W....",
  ]], { K: [44, 40, 46], k: [20, 16, 18], W: [236, 232, 224], s: [130, 126, 130], y: [70, 50, 36] }],
  fox: [[[
    "............o.o.",
    "...........OOOO.",
    ".TT.......OOyOO.",
    "WTTT.hhhhhOOOWWK",
    ".TTOOOOOOOOOWW..",
    "..ddOOOOOOOdd...",
    "...dddddddddd...",
    "...kk.....kk....",
    "...k.......k....",
  ], [
    "............o.o.",
    "...........OOOO.",
    ".TT.......OOyOO.",
    "WTTT.hhhhhOOOWWK",
    ".TTOOOOOOOOOWW..",
    "..ddOOOOOOOdd...",
    "...dddddddddd...",
    "....kk.....kk...",
    ".....k......k...",
  ]], { O: [222, 118, 46], h: [248, 168, 88], d: [166, 76, 40], T: [204, 100, 40], W: [246, 238, 224], y: [30, 22, 20], K: [30, 22, 22], o: [120, 56, 30], k: [56, 36, 30] }],
  elk: [[[                                              // as tall as an animal may stand here (16 px, tests/checks.js 4): head up, deep chest, a ruff, antlers swept back
    "..............a..a.a",
    "...............aaaa.",
    "...............aa...",
    "..............WWh...",
    ".............WWyWW..",
    ".............WWWWs..",
    "............hWW.....",
    "..hhhhhhhhhhWWW.....",
    ".WWWWWWWWWWWWWW.....",
    "sWWWWWWWWWWWWW......",
    ".sssssWWsssss.......",
    "..LL......LL........",
    "..LL......LL........",
    "..L.L.....L.L.......",
  ], [
    "..............a..a.a",
    "...............aaaa.",
    "...............aa...",
    "..............WWh...",
    ".............WWyWW..",
    ".............WWWWs..",
    "............hWW.....",
    "..hhhhhhhhhhWWW.....",
    ".WWWWWWWWWWWWWW.....",
    "sWWWWWWWWWWWWW......",
    ".sssssWWsssss.......",
    "..LL......LL........",
    "..LL......LL........",
    "...L.......L........",
  ]], { a: [196, 176, 150], h: [250, 252, 255], W: [228, 232, 242], s: [170, 178, 200], y: [30, 30, 40], L: [150, 150, 170] }],
  frog: [[[
    ".hh..hh.",
    "hyGhhyG.",
    "GGGGGGGG",
    "sGGGGGGs",
    ".ss..ss.",
  ], [                                                  // its throat puffed, singing
    ".hh..hh.",
    "hyGhhyG.",
    "GGGGGGGG",
    "sGGGGGhh",
    ".ss..shh",
  ]], { h: [160, 226, 120], G: [104, 182, 84], s: [56, 120, 70], y: [20, 20, 20] }],
  snail: [[[                                           // small, as a snail is (it was drawn the size of a sheep)
    "..hPP...",
    ".hPpPP.a",
    ".PpPpP.a",
    "dPPPPdBy",
    "BBBBBBBB",
  ], [                                                  // its foot gathered up under the shell between two glides (a snail's wave)
    "..hPP...",
    ".hPpPP..",
    ".PpPpPa.",
    "dPPPPdy.",
    ".BBBBBB.",
  ]], { P: [218, 112, 168], h: [246, 170, 210], p: [150, 60, 116], d: [130, 50, 100], B: [224, 214, 184], b: [170, 160, 140], a: [200, 190, 160], y: [40, 30, 30] }],
  heron: [[[
    ".....KK..",
    "....hGyYY",
    "....GG...",
    "....G....",
    "...GG....",
    "..hhGG...",
    ".hGGGGG..",
    "GGGGGGs..",
    ".sGGGs...",
    "...gg....",
    "...g.....",
    "...g.....",
    "..gg.....",
  ], [                                                  // its head lowered, striking at the water
    ".........",
    "......KK.",
    ".....hGyY",
    "....G....",
    "...GG....",
    "..hhGG...",
    ".hGGGGG..",
    "GGGGGGs..",
    ".sGGGs...",
    "...gg....",
    "...g.....",
    "...g.....",
    "..gg.....",
  ]], { G: [150, 160, 172], h: [206, 214, 224], s: [104, 112, 130], K: [40, 40, 50], y: [20, 20, 24], Y: [230, 186, 80], g: [100, 86, 72] }],
  goat: [[[
    ".........a",
    "........aa",
    "......yWh.",
    ".hhhhhWWW.",
    "sWWWWWWW..",
    ".sWWWWWs..",
    ".LL..LL...",
    "..L...L...",
  ], [
    ".........a",
    "........aa",
    "......yWh.",
    ".hhhhhWWW.",
    "sWWWWWWW..",
    ".sWWWWWs..",
    "LL..LL....",
    ".L...L....",
  ]], { a: [150, 130, 110], h: [248, 242, 228], W: [226, 214, 194], s: [160, 150, 140], y: [30, 26, 24], L: [120, 104, 90] }],
  flamingo: [[[
    "...PP...",
    "..hPPyK.",
    "..P.....",
    "..P.....",
    ".PP.....",
    "hhPP....",
    "PPPPP...",
    "sPPPs...",
    "..k.....",
    "..k.....",
    "..kk....",
    "..k.....",
  ], [                                                  // on one leg, the other tucked up
    "...PP...",
    "..hPPyK.",
    "..P.....",
    "..P.....",
    ".PP.....",
    "hhPP....",
    "PPPPP...",
    "sPPPs...",
    "..kk....",
    "..k.....",
    "..k.....",
    "..k.....",
  ]], { P: [240, 150, 172], h: [255, 196, 210], s: [196, 100, 130], y: [250, 250, 250], K: [40, 30, 34], k: [200, 120, 132] }],
  pony: [[[                                             // a moor pony: neck up, a mane down it, a tail to the hocks, legs it can stand on
    "............MM....",
    "...........MBBh...",
    "...........MBByB..",
    "..........MMBBBBk.",
    ".M.hhhhhhhMBBB....",
    "MMBBBBBBBBBBBB....",
    "MMBBBBBBBBBBB.....",
    "M.sBBBBBBBBBs.....",
    "M..sss...sss......",
    "...LL.....LL......",
    "...LL.....LL......",
    "..L..L...L..L.....",
  ], [
    "............MM....",
    "...........MBBh...",
    "...........MBByB..",
    "..........MMBBBBk.",
    ".M.hhhhhhhMBBB....",
    "MMBBBBBBBBBBBB....",
    "MMBBBBBBBBBBB.....",
    "M.sBBBBBBBBBs.....",
    "M..sss...sss......",
    "...LL.....LL......",
    "....L.....L.......",
    "....L.....L.......",
  ]], { M: [60, 44, 36], B: [132, 96, 70], h: [176, 134, 96], s: [92, 64, 50], y: [20, 16, 14], k: [70, 50, 44], L: [80, 58, 46] }],
  crab: [[[
    "PP.......PP.",
    "P.P.y.y.P.P.",
    ".P.RhhhR.P..",
    "..RRRRRRR...",
    ".dRRRRRRRd..",
    "d.d.ddd.d.d.",
  ], [
    "PP.......PP.",
    "P.P.y.y.P.P.",
    ".P.RhhhR.P..",
    "..RRRRRRR...",
    ".dRRRRRRRd..",
    ".d.d.d.d.d..",
  ]], { R: [214, 86, 58], h: [248, 140, 100], d: [150, 52, 40], P: [190, 70, 50], y: [20, 16, 16] }],
  salamander: [[[
    "......hOy.",
    "hhhhhOOOOO",
    "OOOOOOOOd.",
    ".o.o..o.o.",
  ], [
    "......hOy.",
    "hhhhhOOOOO",
    "OOOOOOOOd.",
    "o.o..o.o..",
  ]], { O: [255, 146, 56], h: [255, 214, 120], d: [200, 90, 40], o: [190, 80, 36], y: [40, 20, 20], _emit: "Oh" }],
  crane: [[[
    ".....RK.",
    "....hWyY",
    "....W...",
    "....W...",
    "...WW...",
    "..hhWW..",
    ".hWWWWW.",
    "WWWWKKs.",
    ".sWWs...",
    "...k....",
    "...k....",
    "...k....",
    "..kk....",
  ], [                                                  // its head down to the grass, feeding
    "........",
    "........",
    "........",
    "........",
    "........",
    "..hhW...",
    ".hWWWW..",
    "WWWWKKW.",
    ".sWWsWRK",
    "...k..yY",
    "...k....",
    "...k....",
    "..kk....",
  ]], { W: [244, 244, 240], h: [255, 255, 255], s: [180, 186, 200], K: [40, 40, 44], R: [220, 50, 50], y: [20, 20, 24], Y: [200, 180, 120], k: [70, 66, 66] }],
  rabbit: [[[                                          // (smaller than the hare)
    "......ee.",
    "......eE.",
    "...hhhBBy",
    "..hBBBBBBK",
    "WBBBBBBBB.",
    ".sBBBBBs..",
    "..bb..bb..",
  ], [
    "......ee.",
    "......eE.",
    "...hhhBBy",
    "..hBBBBBBK",
    "WBBBBBBBB.",
    "sBBBBBBBs.",
    "bb.....bb.",
  ]], { e: [150, 120, 96], E: [228, 168, 160], h: [210, 182, 150], B: [166, 136, 106], y: [24, 20, 20], K: [70, 50, 46], W: [250, 246, 238], s: [118, 94, 78], b: [110, 88, 72] }],
  hare: [[[                                            // (below the fox's shoulder: it stood a head taller)
    ".......ee.",
    ".......eE.",
    ".......eE.",
    "....hhhWWy",
    "..hhWWWWWWK",
    "wWWWWWWWWW.",
    ".sWWWWWWs..",
    "..ww...ww..",
  ], [
    ".......ee.",
    ".......eE.",
    ".......eE.",
    "....hhhWWy",
    "..hhWWWWWWK",
    "wWWWWWWWWW.",
    "sWWWWWWWWs.",
    "ww......ww.",
  ]], { e: [190, 196, 214], E: [236, 196, 196], h: [255, 255, 255], W: [228, 232, 242], s: [170, 178, 200], y: [24, 20, 20], K: [70, 70, 80], w: [170, 178, 200] }],
  owl: [[[
    ".o....o.",
    ".OhhhhO.",
    "OOyOOyOO",
    "OOOKKOOO",
    "OccccOOd",
    "OcccccOd",
    ".dOOOOd.",
    "..YY.YY.",
  ], [                                                  // a slow blink
    ".o....o.",
    ".OhhhhO.",
    "OOdOOdOO",
    "OOOKKOOO",
    "OccccOOd",
    "OcccccOd",
    ".dOOOOd.",
    "..YY.YY.",
  ]], { O: [130, 100, 70], h: [176, 140, 100], o: [90, 68, 50], d: [90, 68, 50], c: [210, 192, 160], y: [250, 210, 80], K: [70, 46, 30], Y: [200, 160, 60] }],
  songbird: [[[
    "...hR.",
    "..RRyY",
    "hBBBB.",
    "BBBBs.",
    ".ss...",
    ".y.y..",
  ], [
    "...hR.",
    "..RRyY",
    "hBBBB.",
    "BBsBs.",
    "B.s...",
    ".y.y..",
  ]], { R: [200, 78, 58], h: [240, 140, 110], B: [116, 94, 84], s: [76, 60, 56], y: [20, 16, 16], Y: [236, 186, 70] }],
  beetle: [[[
    "...hhhh...",
    "..hTTtTT..",
    ".TTTTTTTTK",
    ".dTTTTTTdK",
    "k.k..k.k..",
  ], [
    "...hhhh...",
    "..hTTtTT..",
    ".TTTTTTTTK",
    ".dTTTTTTdK",
    ".k.k..k.k.",
  ]], { T: [64, 150, 142], h: [150, 220, 210], t: [200, 240, 232], d: [36, 90, 90], K: [30, 40, 40], k: [80, 66, 56] }],
};

/* A songbird in flight, facing right: wings up, then wings down (the beat), tail out behind. */
function birdFlyFrames() {
  const pal = { R: [200, 78, 58], h: [240, 140, 110], B: [116, 94, 84], b: [150, 126, 112], s: [76, 60, 56], y: [20, 16, 16], Y: [236, 186, 70] };
  return [
    gridToRGBA(["..bb...", "..Bb...", "...B.hR", "sBBBBRy", "..ss.Y."], pal),        // wings up
    gridToRGBA(["......hR.".slice(0, 7), "sBBBBRy", "..BbB.Y", "..bb...", "...b..."], pal),   // wings down
  ];
}
CRITTERS["black-sheep"] = [CRITTERS.sheep[0], { h: [96, 92, 100], W: [58, 54, 60], s: [40, 38, 44], K: [30, 26, 28], k: [18, 14, 16], y: [200, 190, 150], L: [30, 26, 28] }];
function critterFrames(kind) {
  const [frames, pal] = CRITTERS[kind];
  return frames.map((f) => gridToRGBA(f, pal));
}

/* The dragon (2 wing frames) and the colossus (2 stride frames). */
/* ---- The great creatures of this world (moved from the engine's kit, gen.js, 29 Nov: they are this world's). */
/* A dragon silhouette facing right. */
function drawDragon(L, x, y, s = 1.0, wing = "up", col = [120, 40, 46], belly = [220, 140, 80]) {
  // a body that swells and tapers along its spine (tail, body, neck, head), lit along its back with a
  // pale belly beneath; wings of membrane between finger bones, the leading edge catching the light
  const P = (px, py) => [x + px * s, y + py * s];
  const lit = ramp(col, 1.25), dark = ramp(col, 0.7), mem = ramp(col, 0.86), memL = ramp(col, 1.05), bone = ramp(col, 0.55), bel = belly, belD = ramp(belly, 0.8);
  // the near wing goes behind the body when it is down, in front when up: draw the wing first if down.
  // wing: "up", "down", or a number from -1 (down) through 0 (spread level, gliding) to 1 (up)
  const a = wing === "up" ? 1 : wing === "down" ? -1 : +wing, up = a >= -0.6;   // the near wing passes in front of the body until the bottom of the stroke
  // the wing as a wing: an arm out to a wrist, four fingers fanned from it, the membrane in panels between them (each
  // panel its own tone, so the folds read), sagging between the finger tips and running back to the hip
  const POSE = { up: { w: [3, -23], t: [[13, -43], [-5, -41], [-21, -31], [-31, -14]] }, level: { w: [9, -12], t: [[24, -21], [1, -23], [-20, -17], [-35, -6]] }, down: { w: [4, 14], t: [[14, 31], [-4, 31], [-20, 23], [-29, 10]] } };
  const t = Math.abs(a), e = t * t * (3 - 2 * t), to = a >= 0 ? POSE.up : POSE.down, mixP = (p, q) => P(p[0] + (q[0] - p[0]) * e, p[1] + (q[1] - p[1]) * e);
  const drawWing = () => {
    const sh = P(3, -3), wr = mixP(POSE.level.w, to.w), tips = POSE.level.t.map((p, k) => mixP(p, to.t[k])), root = P(-12, a >= 0 ? -1 : 2);
    const sag = (p, q, k = 0.36) => { const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; return [m[0] + (wr[0] - m[0]) * k, m[1] + (wr[1] - m[1]) * k]; };   // the membrane sags between fingers
    const base = up ? mem : ramp(belly, 0.72), tone = [1.08, 0.94, 1.0, 0.86, 0.78];
    const fill = (poly, c) => { const xa = Math.floor(Math.min(...poly.map((p) => p[0]))), xb = Math.ceil(Math.max(...poly.map((p) => p[0]))), ya = Math.floor(Math.min(...poly.map((p) => p[1]))), yb = Math.ceil(Math.max(...poly.map((p) => p[1])));
      for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) if (inPoly(xx + 0.5, yy + 0.5, poly)) L.px(xx, yy, c); };
    fill([sh, wr, tips[3], sag(tips[3], root, 0.2), root], ramp(base, tone[4]));          // the panel back to the body, in the wing's own shade
    for (let k = 2; k >= 0; k--) fill([wr, tips[k], sag(tips[k], tips[k + 1]), tips[k + 1]], ramp(base, tone[k]));
    for (let k = 3; k >= 1; k--) L.line(wr[0], wr[1], tips[k][0], tips[k][1], bone);       // the fingers
    stampLine(L, sh[0], sh[1], wr[0], wr[1], Math.max(2, Math.round(2 * s)), up ? col : dark);   // the arm, thick, and the leading finger
    L.line(wr[0], wr[1], tips[0][0], tips[0][1], up ? col : dark);
    if (up) { L.line(sh[0], sh[1] - 1, wr[0], wr[1] - 1, lit); L.line(wr[0] + 1, wr[1], tips[0][0] + 1, tips[0][1], lit); }   // the leading edge catches the light
    L.px(wr[0], wr[1] - (a >= 0 ? 1 : -1), ramp([230, 220, 200], 0.9));                   // the thumb claw at the wrist
  };
  if (!up) drawWing();
  const spine = [[-48, -1, 1], [-36, 3, 1.6], [-26, 4, 2.4], [-14, 0, 4.6], [0, 0, 6.4], [10, -2, 4.2], [18, -7, 2.8], [24, -9, 2.6], [29, -8, 3.2]];
  for (let k = 0; k < spine.length - 1; k++) {
    const [ax, ay, ar] = spine[k], [bx, by, br] = spine[k + 1];
    for (let t = 0; t <= 1; t += 0.08) {
      const [cx, cy] = P(ax + (bx - ax) * t, ay + (by - ay) * t), r = (ar + (br - ar) * t) * s;
      for (let yy = Math.floor(cy - r); yy <= cy + r; yy++) for (let xx = Math.floor(cx - r); xx <= cx + r; xx++) {
        const dy = (yy - cy) / Math.max(0.6, r), dx = (xx - cx) / Math.max(0.6, r);
        if (dx * dx + dy * dy > 1) continue;
        const bodyPart = k >= 2 && k <= 5;
        L.px(xx, yy, dy < -0.45 ? lit : dy > 0.4 && bodyPart ? (dy > 0.75 ? belD : bel) : dy > 0.55 ? dark : col);
      }
    }
  }
  const sp = P(-48, -1);
  for (const [dx, dy] of [[-1, -3], [-2, -2], [-3, -1], [-3, 1], [-2, 2], [-1, 1]]) L.px(sp[0] + dx * s, sp[1] + dy * s, dark);   // tail spade
  const hn = P(25, -11); L.line(hn[0], hn[1], hn[0] - 3 * s, hn[1] - 5 * s, ramp([230, 220, 200], 0.9));    // horn
  for (const [lx, ly] of [[-4, 5], [5, 4]]) { const lg = P(lx, ly); stampLine(L, lg[0], lg[1], lg[0] - 4 * s, lg[1] + 5 * s, 2, dark);
    L.px(lg[0] - 5 * s, lg[1] + 6 * s, ramp([230, 220, 200], 0.8)); }   // legs, tucked, claws
  if (up) drawWing();
  L.px(x + 28 * s, y - 9 * s, [255, 230, 120], true);   // eye
}

/* A towering moss-backed giant striding through the far layer. */
function drawColossus(L, x, gy, h = 70, col = [70, 80, 96], eye = [170, 250, 230], phase = 0) {
  // a walking hill of stone, hunched, its head pushed forward low between the shoulders; legs of thigh and
  // shin swinging through a four-step stride (the lifted foot clear of the ground, the body dipping as a foot
  // lands), long arms swinging against the legs; stones missing from its shoulders, faint light in the cracks
  // of its chest, moss on every upper surface and trailing from its arms, small trees growing on its shoulders
  const w = h * 0.34, moss = [86, 122, 76], swing = Math.sin(phase * Math.PI * 2), lift = Math.max(0, Math.cos(phase * Math.PI * 2));
  const bob = Math.round(Math.abs(Math.sin(phase * Math.PI * 2)) * 1.5), top = gy - bob;
  // each part a block of masonry (arch.js: the stones are what make it), its corners knocked off so no part reads as a box
  const block = (x0, y0, x1, y1, seed) => {
    PX.masonry(L, x0, y0, x1, y1, col, { seed, moss });
    const a = Math.round(x0), b = Math.round(x1) - 1, t = Math.round(y0), u = Math.round(y1) - 1, rr = Math.min(2, Math.floor((b - a) / 4), Math.floor((u - t) / 4));
    for (let k = 0; k < rr; k++) for (let j = 0; j < rr - k; j++) for (const [xx, yy] of [[a + j, t + k], [b - j, t + k], [a + j, u - k], [b - j, u - k]])
      if (xx >= 0 && yy >= 0 && xx < L.W && yy < L.H) L.a[yy * L.W + xx] = 0;
  };
  const leg = (dx, raise, seed, side) => {              // thigh, knee, shin: the shin trails as the leg swings; hips apart
    const hip = top - h * 0.42, knee = gy - h * 0.2 - raise, hx = x + side * w * 0.05, kx = hx + dx * w * 0.42;
    block(hx + dx * w * 0.16 - w * 0.13, hip, hx + dx * w * 0.16 + w * 0.12, knee, seed);
    block(kx - w * 0.13, knee - 1, kx + w * 0.12, gy - raise, seed + 20);
    L.rect(kx - w * 0.16, gy - raise - 2, kx + w * 0.17, gy - raise, ramp(col, 0.7));   // the foot
  };
  leg(-swing, swing < 0 ? 0 : Math.round(lift * 2), 1, -1);   // the far leg, then the near one over it
  leg(swing, swing > 0 ? 0 : Math.round(lift * 2), 2, 1);
  const ty0 = top - h * 0.8, ty1 = top - h * 0.4;
  block(x - w * 0.56, ty0, x + w * 0.56, ty0 + (ty1 - ty0) * 0.55, 10);   // the torso, turned round like a barrel, broad at the chest
  block(x - w * 0.46, ty0 + (ty1 - ty0) * 0.5, x + w * 0.46, ty1, 11);       // and narrower to the hips
  for (let yy = Math.floor(ty0); yy < ty1; yy++) for (let dx = -Math.round(w * 0.56); dx <= Math.round(w * 0.56); dx++) {
    const i = yy * L.W + Math.round(x + dx); if (i < 0 || i >= L.W * L.H || !L.a[i]) continue;
    const t = dx / (w * 0.56), k = t > 0.55 ? 1.18 : t > 0.2 ? 1.06 : t < -0.6 ? 0.66 : t < -0.25 ? 0.82 : 0.95, wy = (yy - ty0) / (ty1 - ty0);
    for (let c = 0; c < 3; c++) L.rgb[i * 3 + c] = Math.min(1, L.rgb[i * 3 + c] * k * (1 - 0.15 * wy));
  }
  const glow = eye.map((v) => v * 0.7);                  // faint light in the cracks of its chest
  for (const [cx, cy, len] of [[-0.18, 0.5, 7], [0.22, 0.62, 5], [0.02, 0.7, 4]]) {
    let px = x + cx * w, py = ty0 + (ty1 - ty0) * cy - 6;
    for (let k = 0; k < len; k++) { L.px(px, py, glow, 0.5); py += 1; px += (k % 3 === 1 ? 1 : k % 3 === 2 ? -1 : 0); }
  }
  // shoulders, with stones broken off their tops
  block(x - w * 0.7, top - h * 0.84, x - w * 0.26, top - h * 0.68, 3); block(x + w * 0.26, top - h * 0.84, x + w * 0.7, top - h * 0.68, 4);
  for (const [bx, bw] of [[-0.62, 3], [-0.4, 2], [0.36, 3], [0.58, 2]]) for (let yy = Math.round(top - h * 0.84 - 1); yy < top - h * 0.84 + 2; yy++) for (let xx = Math.round(x + bx * w); xx < x + bx * w + bw; xx++) if (xx >= 0 && yy >= 0 && xx < L.W && yy < L.H) L.a[yy * L.W + xx] = 0;
  const arm = (side, sw, seed) => {                     // long arms, swinging against the legs, fists below the hips
    const ax = x + side * w * 0.6 + sw * w * 0.05;
    block(ax - w * 0.1, top - h * 0.7, ax + w * 0.1, top - h * 0.42, seed);
    block(ax - w * 0.09 + sw, top - h * 0.42, ax + w * 0.11 + sw, top - h * 0.26, seed + 30);
    block(ax - w * 0.14 + sw * 2, top - h * 0.28, ax + w * 0.16 + sw * 2, top - h * 0.2, seed + 40);    // the fist
    for (let k = 0; k < 3; k++) { const vx = ax - w * 0.08 + k * 3, vl = 3 + ((seed + k) % 4) * 2;
      L.line(vx, top - h * 0.66, vx + (k % 2), top - h * 0.66 + vl, k ? moss : ramp(moss, 0.8)); }   // moss trailing
  };
  arm(-1, swing, 5); arm(1, -swing, 6);
  const hx = x + w * 0.16;                               // the head, forward and low, under a heavy brow
  block(hx - w * 0.22, top - h * 0.9, hx + w * 0.24, top - h * 0.74, 9);
  L.rect(hx - w * 0.24, top - h * 0.85, hx + w * 0.26, top - h * 0.82, ramp(col, 0.55));
  L.px(hx + w * 0.04, top - h * 0.81, eye, true); L.px(hx + w * 0.15, top - h * 0.81, eye, true);
  for (let k = 0; k < 5; k++) {                          // trees on its shoulders
    if (k === 2) continue;
    const tx = x - w * 0.62 + k * w * 0.31, ty = top - h * 0.84;
    L.rect(tx, ty - 3 - (k % 2) * 2, tx + 1, ty, [80, 62, 50]);
    blob(L, tx, ty - 5 - (k % 2) * 2, 2.5, 2, [70, 110, 74], { seed: k + 3, rough: 0.2 });
  }
}

/* The dragon's wingbeat (6 frames: the slow upstroke, the fast powerful downstroke) and a glide (frame 6). */
const DRAGON_BEAT = [1, 0.6, 0.1, -0.5, -1, -0.35, 0.12];
function bigSprite(kind, frame = 0, col = [70, 80, 96]) {
  if (kind === "dragon") {
    const L = new Layer(124, 104);
    drawDragon(L, 64, 52, 1.15, DRAGON_BEAT[frame], [110, 36, 44]);
    return L.arrays();
  }
  const L = new Layer(80, 124);
  drawColossus(L, 40, 121, 110, col, undefined, frame / 4);   // four steps of its stride (col: its stone)
  return L.arrays();
}

Object.assign(PW, { drawDragon, drawColossus, birdFlyFrames, seloutRGBA, NPCS, npcFrames, CHARS, WALK_FRAMES, CRITTERS, charFrame, allCharFrames, critterFrames, bigSprite, gridToRGBA });
})(typeof self !== "undefined" ? self : this);
