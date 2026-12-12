/* Pixel UI and text (TODO H12; ENGINE.md "Pixel UI"): words and windows drawn on the art's own pixel grid, as the rest of
 * the picture is - the outlined 5x7 font, the SNES-style window (a dithered blue panel, a bevelled light frame) and the
 * glove cursor that were Pixel Wanderer's (moved here from its ui.js, the same drawing: it reads them from here), and on
 * them what a game's screens are made of: menus, dialogue boxes that type their words out, cut-ins, an inventory - in
 * a stack, the top one taking the input, driven by a pad or keys (actions: up, down, left, right, confirm, cancel) or a
 * pointer in art pixels (point-and-click: hover chooses, a click confirms).
 *   PX.pxui.text(s, col, k, edge, mono) -> canvas of the words (kept) · measure(s, k) · fit(s, k, w) · wrap(s, w, k)
 *   PX.pxui.windowBox(g, x, y, w, h) · cursor(g, x, y) · CREAM, GOLD, DIM, INK
 *   const ui = new PX.UI(w, h); ui.push(new PX.Menu({ title, items: [{ label, on() }], x, y, w }))
 *     ui.update(dt, actions, pointer) (actions: edges this frame; pointer { x, y, down (pressed this frame) } art px)
 *     ui.draw(g) · ui.top · ui.pop() · ui.open (anything showing)
 *   new PX.Dialogue({ lines: ["..."], speaker, portrait (an art asset or canvas), cps (letters a second, 40), onDone })
 *     each line typed out; confirm shows the rest at once, then goes on; the last one closes it
 *   new PX.CutIn({ text, portrait, secs }) slides in from the side, holds, slides away (a strategy game's "attack!")
 *   new PX.Inventory({ items: [{ name, icon }], cols, rows, title, on(item) })  a grid of slots, the cursor a slot */
(function (G) {
"use strict";
const PX = G.PX;
const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

/* ------------------------------------------------------------ the font */
/* Each glyph: rows from the cap line (row 0); the baseline is under row 6; rows 7-8 are descenders. */
const GL = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"],
  J: ["..###", "...#.", "...#.", "...#.", "#..#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  a: ["....", "....", ".###", "...#", ".###", "#..#", ".###"],
  b: ["#...", "#...", "###.", "#..#", "#..#", "#..#", "###."],
  c: ["...", "...", ".##", "#..", "#..", "#..", ".##"],
  d: ["...#", "...#", ".###", "#..#", "#..#", "#..#", ".###"],
  e: ["....", "....", ".##.", "#..#", "####", "#...", ".###"],
  f: ["..#", ".#.", "###", ".#.", ".#.", ".#.", ".#."],
  g: ["....", "....", ".###", "#..#", "#..#", "#..#", ".###", "...#", "###."],
  h: ["#...", "#...", "###.", "#..#", "#..#", "#..#", "#..#"],
  i: ["#", ".", "#", "#", "#", "#", "#"],
  j: [".#", "..", ".#", ".#", ".#", ".#", ".#", ".#", "#."],
  k: ["#...", "#...", "#..#", "#.#.", "##..", "#.#.", "#..#"],
  l: ["#.", "#.", "#.", "#.", "#.", "#.", ".#"],
  m: [".....", ".....", "##.#.", "#.#.#", "#.#.#", "#.#.#", "#.#.#"],
  n: ["....", "....", "###.", "#..#", "#..#", "#..#", "#..#"],
  o: ["....", "....", ".##.", "#..#", "#..#", "#..#", ".##."],
  p: ["....", "....", "###.", "#..#", "#..#", "#..#", "###.", "#...", "#..."],
  q: ["....", "....", ".###", "#..#", "#..#", "#..#", ".###", "...#", "...#"],
  r: ["...", "...", "#.#", "##.", "#..", "#..", "#.."],
  s: ["....", "....", ".###", "#...", ".##.", "...#", "###."],
  t: [".#.", ".#.", "###", ".#.", ".#.", ".#.", "..#"],
  u: ["....", "....", "#..#", "#..#", "#..#", "#..#", ".###"],
  v: [".....", ".....", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  w: [".....", ".....", "#...#", "#...#", "#.#.#", "#.#.#", ".#.#."],
  x: ["....", "....", "#..#", "#..#", ".##.", "#..#", "#..#"],
  y: ["....", "....", "#..#", "#..#", "#..#", "#..#", ".###", "...#", "###."],
  z: ["....", "....", "####", "...#", ".##.", "#...", "####"],
  0: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],   // (a clean oval: the slashed zero read as a 9 or an S on the clock)
  1: [".#.", "##.", ".#.", ".#.", ".#.", ".#.", "###"],
  2: [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  3: [".###.", "#...#", "....#", "..##.", "....#", "#...#", ".###."],
  4: ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  5: ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  6: ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
  7: ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  8: [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  9: [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
  " ": ["...", "..."],
  ".": [".", ".", ".", ".", ".", ".", "#"],
  ",": [".", ".", ".", ".", ".", ".", "#", "#"],
  ":": [".", ".", "#", ".", ".", "#", "."],
  ";": [".", ".", "#", ".", ".", "#", "#"],
  "'": ["#", "#"],
  '"': ["#.#", "#.#"],
  "!": ["#", "#", "#", "#", "#", ".", "#"],
  "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
  "-": ["...", "...", "...", "###"],
  "—": [".....", ".....", ".....", "#####"],
  "·": [".", ".", ".", "#"],
  "/": ["....#", "...#.", "...#.", "..#..", ".#...", ".#...", "#...."],
  "(": [".#", "#.", "#.", "#.", "#.", "#.", ".#"],
  ")": ["#.", ".#", ".#", ".#", ".#", ".#", "#."],
  "&": [".##..", "#..#.", ".##..", ".#...", "#.#.#", "#..#.", ".##.#"],
  "+": ["...", "...", ".#.", "###", ".#."],
  "%": ["##..#", "##.#.", "...#.", "..#..", ".#...", ".#.##", "#..##"],
  "#": [".#.#.", ".#.#.", "#####", ".#.#.", "#####", ".#.#.", ".#.#."],
  "<": ["...", "..#", ".#.", "#..", ".#.", "..#"],
  ">": ["...", "#..", ".#.", "..#", ".#.", "#.."],
};
GL["♪"] = ["..###", "..#.#", "..#..", "..#..", ".##..", "###..", ".#..."];
GL[":"] = [".", ".", "#", ".", ".", "#", "."]; GL["−"] = GL["-"]; GL["×"] = ["...", "...", "#.#", ".#.", "#.#"];
GL["’"] = GL["'"]; GL["‘"] = GL["'"]; GL["“"] = GL['"']; GL["”"] = GL['"']; GL["–"] = GL["-"]; GL["…"] = [".....", ".....", ".....", ".....", ".....", ".....", "#.#.#"];
const glyph = (ch) => GL[ch] || GL[ch.normalize("NFD").replace(/[̀-ͯ]/g, "")] || GL[ch.toUpperCase()] || GL["?"];
const gw = (ch) => glyph(ch)[0].length;
// mono: digits each in a cell of the widest digit's width, centred (the clock: in the hand-drawn font's own widths a "1"
// pulled every digit after it sideways as the minutes turned - the critic, 24 Nov)
const DIGW = Math.max(...[..."0123456789"].map((d) => (GL[d] || GL["?"])[0].length));
const cellW = (ch, mono) => mono && ch >= "0" && ch <= "9" ? DIGW : gw(ch);
const measure = (s, k = 1, mono = false) => [...s].reduce((a, ch) => a + (cellW(ch, mono) + 1) * k, 0) - k;

/* A line of text, outlined: drawn once to its own small canvas and kept (text rarely changes). */
const cache = new Map();
function text(s, col, k = 1, edge = [20, 18, 34], mono = false) {
  const key = s + "|" + col + "|" + k + "|" + edge + (mono ? "|m" : "");
  let c = cache.get(key);
  if (c) return c;
  if (cache.size > 120) cache.clear();
  const w = measure(s, k, mono) + 2, h = 9 * k + 2;
  c = mk(Math.max(1, w), h);
  const g = c.getContext("2d"), on = new Uint8Array(w * h);
  let x = 1;
  for (const ch of s) {
    const gl = glyph(ch), cw = cellW(ch, mono), ox = Math.floor((cw - gl[0].length) / 2) * k;
    gl.forEach((row, y) => { for (let i = 0; i < row.length; i++) if (row[i] === "#") for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) on[(1 + y * k + b) * w + x + ox + i * k + a] = 1; });
    x += (cw + 1) * k;
  }
  const img = g.createImageData(w, h), d = img.data, lo = col.map((v) => Math.round(v * 0.78));
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    const i = y * w + xx, o = i * 4;
    if (on[i]) {                                          // the letter, its lowest row a shade darker (a little weight)
      const c2 = k > 1 && (y + 1 >= h || !on[i + w]) ? lo : col;
      d[o] = c2[0]; d[o + 1] = c2[1]; d[o + 2] = c2[2]; d[o + 3] = 255;
    } else if ((xx > 0 && on[i - 1]) || (xx < w - 1 && on[i + 1]) || (y > 0 && on[i - w]) || (y < h - 1 && on[i + w])) {   // the outline
      d[o] = edge[0]; d[o + 1] = edge[1]; d[o + 2] = edge[2]; d[o + 3] = 235;
    }
  }
  g.putImageData(img, 0, 0);
  c.w = w;
  cache.set(key, c);                                      // (it was never kept: the clock made two canvases a frame, and the TV slowed over hours)
  return c;
}


/* ------------------------------------------------------------ the window */
const CREAM = [248, 242, 222], GOLD = [252, 214, 96], DIM = [168, 180, 214], INK = [20, 18, 34];
function windowBox(g, x, y, w, h) {
  // the panel: a deep blue, lighter at the top, in four bands joined by an ordered dither
  const bands = [[44, 64, 148], [34, 50, 124], [26, 38, 102], [18, 26, 78]];
  for (let r = 0; r < h; r++) {
    const f = r / h * (bands.length - 1), b = Math.floor(f), t = f - b;
    g.fillStyle = `rgb(${bands[Math.min(bands.length - 1, b)]})`; g.fillRect(x, y + r, w, 1);
    if (t > 0.5 && b + 1 < bands.length) {                  // checker the upper half of each join
      g.fillStyle = `rgb(${bands[b + 1]})`;
      for (let c = (r & 1); c < w; c += 2) g.fillRect(x + c, y + r, 1, 1);
    }
  }
  // the frame: dark outside, a light bevel, a grey inner line; corners cut
  g.fillStyle = `rgb(${INK})`;
  g.fillRect(x + 1, y - 1, w - 2, 1); g.fillRect(x + 1, y + h, w - 2, 1); g.fillRect(x - 1, y + 1, 1, h - 2); g.fillRect(x + w, y + 1, 1, h - 2);
  g.fillStyle = "rgb(236,238,246)";
  g.fillRect(x + 1, y, w - 2, 1); g.fillRect(x, y + 1, 1, h - 2);                         // lit top and left
  g.fillStyle = "rgb(150,158,190)";
  g.fillRect(x + 1, y + h - 1, w - 2, 1); g.fillRect(x + w - 1, y + 1, 1, h - 2);         // shaded bottom and right
  g.fillStyle = "rgba(255,255,255,0.18)"; g.fillRect(x + 2, y + 1, w - 4, 1);
}
/* The cursor: a small white glove pointing at the row, outlined, as the old role-playing games had. */
const HAND = [
  "..####......",
  ".#wwww#.....",
  "#wwwwww#####",
  "#wwwwwwwwwww#",
  "#wwwwww#####",
  "#wwwwwww#...",
  ".#wwwww#....",
  "..#####.....",
];
function cursor(g, x, y) {
  HAND.forEach((row, r) => { for (let c = 0; c < row.length; c++) {
    if (row[c] === "#") { g.fillStyle = `rgb(${INK})`; g.fillRect(x + c, y + r, 1, 1); }
    else if (row[c] === "w") { g.fillStyle = r > 4 || c === 1 ? "rgb(176,184,206)" : "rgb(250,250,252)"; g.fillRect(x + c, y + r, 1, 1); }
  } });
}


/* Shorten a line with an ellipsis to fit a width. */
function fit(s, k, wmax) {
  if (measure(s, k) <= wmax) return s;
  let t = s;
  while (t.length > 1 && measure(t + "…", k) > wmax) t = t.slice(0, -1);
  return t.trimEnd() + "…";
}
function wrap(s, wmax, k = 1) {                          // a sentence set in lines no wider than wmax
  const lines = [""];
  for (const wd of String(s || "").split(" ")) { const t = lines[lines.length - 1] ? lines[lines.length - 1] + " " + wd : wd;
    if (measure(t, k) > wmax && lines[lines.length - 1]) lines.push(wd); else lines[lines.length - 1] = t; }
  return lines.filter(Boolean);
}

/* ------------------------------------------------------------ the widgets */
const ART = { pad: 6, row: 11 };
class Menu {
  constructor(o) { Object.assign(this, { title: null, items: [], x: 8, y: 8, w: 120, sel: 0, scroll: 0, rows: 8, closable: true }, o); }
  get h() { return ART.pad * 2 + (this.title ? ART.row + 2 : 0) + Math.min(this.rows, this.items.length) * ART.row; }
  rowAt(px, py) { const top = this.y + ART.pad + (this.title ? ART.row + 2 : 0); if (px < this.x || px >= this.x + this.w || py < top) return -1; const r = Math.floor((py - top) / ART.row) + this.scroll; return r < this.items.length && r - this.scroll < this.rows ? r : -1; }
  update(dt, a, p, ui) { const n = this.items.length; if (!n) return;
    if (a.down) this.sel = (this.sel + 1) % n; if (a.up) this.sel = (this.sel + n - 1) % n;
    if (p && p.moved) { const r = this.rowAt(p.x, p.y); if (r >= 0) this.sel = r; }
    if (this.sel < this.scroll) this.scroll = this.sel; if (this.sel >= this.scroll + this.rows) this.scroll = this.sel - this.rows + 1;
    const clicked = p && p.down && this.rowAt(p.x, p.y) >= 0;
    if (a.confirm || clicked) { const it = this.items[this.sel]; if (it && it.on) it.on(it, ui); if (this.onPick) this.onPick(it, ui); }
    else if (a.cancel && this.closable) ui.pop(); }
  draw(g, t) { const { x, y, w } = this, h = this.h; PX.pxui.windowBox(g, x, y, w, h); let yy = y + ART.pad;
    if (this.title) { g.drawImage(PX.pxui.text(this.title, PX.pxui.GOLD), x + ART.pad, yy); yy += ART.row + 2; }
    for (let r = this.scroll; r < Math.min(this.items.length, this.scroll + this.rows); r++) { const it = this.items[r], sel = r === this.sel;
      g.drawImage(PX.pxui.text(PX.pxui.fit(it.label, 1, w - ART.pad * 2 - 14), it.disabled ? PX.pxui.DIM : sel ? PX.pxui.CREAM : PX.pxui.DIM), x + ART.pad + 12, yy);
      if (sel) PX.pxui.cursor(g, x + ART.pad - 4 + (Math.floor(t * 3) % 2), yy); yy += ART.row; } }
}
class Dialogue {
  constructor(o) { Object.assign(this, { lines: [], speaker: null, portrait: null, cps: 40, line: 0, shown: 0, x: 8, w: 0, h: 52 }, o); }
  update(dt, a, p, ui) { const full = this.lines[this.line] || ""; this.shown = Math.min(full.length, this.shown + dt * this.cps);
    if (a.confirm || (p && p.down)) { if (this.shown < full.length) this.shown = full.length; else if (++this.line >= this.lines.length) { ui.pop(); if (this.onDone) this.onDone(ui); } else this.shown = 0; } }
  draw(g, t, ui) { const w = this.w || ui.w - 16, h = this.h, x = this.x, y = ui.h - h - 6, pw = this.portrait ? 40 : 0; PX.pxui.windowBox(g, x, y, w, h);
    if (this.portrait) { PX.pxui.windowBox(g, x + 4, y + 4, 36, h - 8); const P = this.portrait; g.drawImage(P.canvas || P, x + 4 + Math.floor((36 - (P.w || P.width)) / 2), y + 4 + Math.floor((h - 8 - (P.h || P.height)) / 2)); }
    let yy = y + 5; if (this.speaker) { g.drawImage(PX.pxui.text(this.speaker, PX.pxui.GOLD), x + 8 + pw, yy); yy += 11; }
    const said = (this.lines[this.line] || "").slice(0, Math.floor(this.shown));
    for (const l of PX.pxui.wrap(said, w - 16 - pw).slice(0, 3)) { g.drawImage(PX.pxui.text(l, PX.pxui.CREAM), x + 8 + pw, yy); yy += 10; }
    if (this.shown >= (this.lines[this.line] || "").length && Math.floor(t * 2) % 2) { g.fillStyle = `rgb(${PX.pxui.GOLD})`; const bx = x + w - 10, by = y + h - 8; g.fillRect(bx, by, 5, 1); g.fillRect(bx + 1, by + 1, 3, 1); g.fillRect(bx + 2, by + 2, 1, 1); } }   // (the gold arrow: more to say)
}
class CutIn {
  constructor(o) { Object.assign(this, { text: "", portrait: null, secs: 1.4, t: 0, y: 40, h: 40, modal: false }, o); }
  update(dt, a, p, ui) { this.t += dt; if (this.t >= this.secs) ui.remove(this); }
  draw(g, t, ui) { const k = this.t / this.secs, inn = Math.min(1, k / 0.2), out = Math.max(0, (k - 0.8) / 0.2), off = Math.round((1 - inn) * ui.w - out * ui.w);   // (in a fifth, held, out a fifth)
    g.fillStyle = `rgb(${PX.pxui.INK})`; g.fillRect(off, this.y, ui.w, this.h); g.fillStyle = "rgb(44,64,148)"; g.fillRect(off, this.y + 2, ui.w, this.h - 4);
    for (let i = 0; i < ui.w; i += 6) { g.fillStyle = "rgb(60,84,176)"; g.fillRect(off + i + ((this.t * 60) | 0) % 6, this.y + 4, 2, this.h - 8); }   // (speed lines)
    if (this.portrait) { const P = this.portrait; g.drawImage(P.canvas || P, off + 12, this.y + this.h - (P.h || P.height) - 2); }
    g.drawImage(PX.pxui.text(this.text, PX.pxui.CREAM, 2), off + Math.round(ui.w / 2 - PX.pxui.measure(this.text, 2) / 2), this.y + Math.round(this.h / 2) - 9); }
}
class Inventory {
  constructor(o) { Object.assign(this, { items: [], cols: 4, rows: 2, title: "Things", x: 0, y: 0, sel: 0, slot: 20 }, o); }
  get w() { return this.cols * this.slot + 12; } get h() { return this.rows * this.slot + 12 + 13; }
  slotAt(px, py) { const i = Math.floor((px - this.x - 6) / this.slot), j = Math.floor((py - this.y - 19) / this.slot); return i >= 0 && j >= 0 && i < this.cols && j < this.rows ? j * this.cols + i : -1; }
  update(dt, a, p, ui) { const n = this.cols * this.rows;
    if (a.right) this.sel = (this.sel + 1) % n; if (a.left) this.sel = (this.sel + n - 1) % n; if (a.down) this.sel = (this.sel + this.cols) % n; if (a.up) this.sel = (this.sel + n - this.cols) % n;
    if (p && p.moved) { const s = this.slotAt(p.x, p.y); if (s >= 0) this.sel = s; }
    if ((a.confirm || (p && p.down && this.slotAt(p.x, p.y) >= 0)) && this.items[this.sel] && this.on) this.on(this.items[this.sel], ui); else if (a.cancel) ui.pop(); }
  draw(g, t, ui) { if (!this.x) { this.x = Math.round((ui.w - this.w) / 2); this.y = Math.round((ui.h - this.h) / 2); } PX.pxui.windowBox(g, this.x, this.y, this.w, this.h);
    g.drawImage(PX.pxui.text(this.title, PX.pxui.GOLD), this.x + 6, this.y + 5);
    for (let k = 0; k < this.cols * this.rows; k++) { const sx = this.x + 6 + (k % this.cols) * this.slot, sy = this.y + 19 + Math.floor(k / this.cols) * this.slot, it = this.items[k];
      g.fillStyle = k === this.sel ? "rgb(90,110,190)" : "rgb(20,30,80)"; g.fillRect(sx + 1, sy + 1, this.slot - 2, this.slot - 2);
      if (it && it.icon) { const I = it.icon; g.drawImage(I.canvas || I, sx + Math.floor((this.slot - (I.w || I.width)) / 2), sy + Math.floor((this.slot - (I.h || I.height)) / 2)); } }
    const it = this.items[this.sel]; if (it) g.drawImage(PX.pxui.text(it.name, PX.pxui.CREAM), this.x + this.w - 6 - PX.pxui.measure(it.name), this.y + 5); }
}
/* the stack: the top that is not passing (a cut-in lets input through) takes the input; all are drawn bottom first; a
 * pointer drawn as the glove where it last moved */
class UI {
  constructor(w, h) { this.w = w; this.h = h; this.stack = []; this.t = 0; this.pointer = null; }
  push(wd) { this.stack.push(wd); return wd; }
  pop() { return this.stack.pop(); }
  remove(wd) { this.stack = this.stack.filter((x) => x !== wd); }
  get top() { for (let i = this.stack.length - 1; i >= 0; i--) if (this.stack[i].modal !== false) return this.stack[i]; return null; }
  get open() { return this.stack.some((w) => w.modal !== false); }
  update(dt, actions = {}, pointer = null) { this.t += dt; if (pointer && pointer.moved) this.pointer = [pointer.x, pointer.y];
    const top = this.top; for (const w of this.stack.slice()) if (w.modal === false) w.update(dt, {}, null, this); if (top) top.update(dt, actions, pointer, this); }
  draw(g) { g.imageSmoothingEnabled = false; for (const w of this.stack) w.draw(g, this.t, this); if (this.pointer && this.open) PX.pxui.cursor(g, this.pointer[0] - 1, this.pointer[1] - 2); }
}
PX.pxui = { GL, glyph, measure, text, fit, wrap, windowBox, cursor, HAND, CREAM, GOLD, DIM, INK };
Object.assign(PX, { UI, Menu, Dialogue, CutIn, Inventory });
})(typeof self !== "undefined" ? self : this);
