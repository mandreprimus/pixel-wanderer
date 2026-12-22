/* Pixel Wanderer: houses made in the round (engine solid.js), from their written brief (docs/briefs/houses.md). A home is
 * drawn by PW.home(L, x, gy, kind, { size, yaw, seed }): size is pixels to a metre where it stands, yaw how it is turned, so
 * no two in a village need face the same way. In metres; +z is the front. A kind is a function of its seed - which side
 * the chimney stands, what colour the door, how the rose has grown - giving { parts, r, h }. */
(function (root) {
"use strict";
const PW = root.PW, { hash2, hash01, C } = PW, { box, ell, cap, body, roof, both, above, join } = PW.solid, { abs, floor, max, min, sin } = Math, cl = (v, a, b) => (v < a ? a : v > b ? b : v);
const h3 = (a, b, c) => hash2(floor(a) * 57 + floor(c || 0), floor(b), 3301);
const STUFF = {
  lime: { mat: "stone", col: [222, 192, 146], dark: [92, 66, 78] }, wash: { mat: "plaster", col: [236, 226, 206], dark: [108, 92, 112] }, plaster: { mat: "plaster", col: [238, 216, 180], dark: [112, 86, 92] },
  slate: { mat: "slate", col: [142, 132, 138], dark: [50, 46, 68] }, thatch: { mat: "thatch", col: [206, 164, 92], dark: [84, 54, 50] }, tile: { mat: "tile", col: [204, 106, 70], dark: [80, 30, 44] },
  oak: { mat: "wood", col: [104, 72, 58], dark: [42, 28, 40] }, glass: { mat: "glass", col: [58, 88, 122], dark: [22, 30, 58] }, lit: { mat: "lamp glass", col: [255, 206, 130], dark: [22, 30, 58] },
  frame: { mat: "stone", col: [232, 218, 192], dark: [92, 76, 92] }, brick: { mat: "brick", col: [186, 106, 80], dark: [74, 32, 44] }, rock: { mat: "stone", col: [164, 154, 142], dark: [70, 62, 80] }, leaf: { mat: "leaf", col: [92, 142, 64], dark: [26, 50, 58] }, rose: { mat: "leaf", col: [226, 120, 134], dark: [110, 30, 64] },
  door: { mat: "wood", col: [66, 116, 98], dark: [22, 42, 54] }, red: { mat: "wood", col: [172, 70, 56], dark: [66, 22, 40] }, blue: { mat: "wood", col: [82, 112, 158], dark: [28, 36, 66] },
};
/* ---- what is on a wall: u along it, y up it */
const window_ = (u, y, wu, wy, w, h, d, o = {}) => { const a = u - wu, b = y - wy, e = 0.16, fr = o.frame || "frame", n = o.lights || 2;
  if (abs(a) < w / 2 && abs(b) < h / 2) { if (d && n > 1) { const t = ((a + w / 2) / w * n) % 1; if (min(t, 1 - t) < 0.055 * n / w && abs(abs(a) - w / 2) > 0.1) return [fr, -0.1]; } if (d > 1 && abs(b - h * 0.12) < 0.06) return [fr, -0.14];
    return o.lamp ? ["lit", 0, "lamp"] : ["glass", (a - b + 9) % 1.5 < 0.5 && b > -h * 0.2 ? 0.3 : 0]; }
  if (abs(a) < w / 2 + e && b > -h / 2 - e * 1.2 && b < h / 2 + e) return [fr, b < -h / 2 ? 0.08 : 0];
  if (o.shut && abs(a) >= w / 2 + e && abs(a) < w / 2 + e + 0.42 && abs(b) < h / 2 + 0.08) return [o.shut, d > 1 && floor(b / 0.2) % 2 ? -0.12 : 0];
  return null; };
const door = (u, y, du, w, h, d, mat, arch = true) => { const a = abs(u - du), top = arch ? h - (a / (w / 2)) ** 2 * 0.28 : h; if (a < w / 2 && y < top) return [mat, d && abs((u - du + 5) % 0.34 - 0.17) < 0.05 ? -0.14 : 0]; return a < w / 2 + 0.2 && y < top + 0.22 ? ["frame", 0] : null; };
const stone = (y, u, d, k = 0.34) => { if (!d) return 0; const r = floor(y / k), c = floor(u / (0.62 + 0.3 * h3(r, 5, 1)) + h3(r, 3, 2)), q = h3(r, c, 7); if (d === 1) return q > 0.86 ? 0.12 : q < 0.13 ? -0.13 : 0;
  return (q > 0.82 ? 0.12 : q < 0.16 ? -0.14 : 0) - ((y / k) % 1 < 0.3 && h3(r, u / 0.4, 9) > 0.45 ? 0.1 : 0); };
const tiles = (y, a, d, k = 0.42) => { const r = floor(y / k), f = (y / k) % 1, c = floor(a / 0.42 + 0.5 * (r % 2)), q = h3(r, c, 11); if (!d) return 0; return (f < 0.32 && q > (d > 1 ? 0.1 : 0.3) ? -0.16 : 0) + (q > 0.88 ? 0.1 : q < 0.1 ? -0.1 : 0); };
const straw = (y, a, d) => { if (!d) return 0; const c = floor(a / 0.22), l = h3(c, y / 1.1 + h3(c, 3, 1), 5); return l > 0.84 ? 0.12 : l < 0.16 ? -0.14 : 0; };
const climber = (u, y, d, cu, top, wide, sd) => { const w = wide * (0.35 + 0.65 * cl(y / top, 0, 1)); if (y > top || abs(u - cu - 0.25 * sin(y * 2)) > w * (0.55 + 0.6 * h3(u / 0.7, y / 0.7, sd + 1))) return null; const n = h3(u / 0.33, y / 0.33, sd); if (n < 0.16) return null; return d && h3(u / 0.24, y / 0.24, sd + 2) > 0.84 ? ["rose", 0] : ["leaf", 0.3 * (n - 0.5)]; };
const wallOf = (p, hx, hz, c = [0, 0, 0]) => { const x = p[0] - c[0], z = p[2] - c[2]; return abs(z - hz) < 0.14 ? ["F", x] : abs(x - hx) < 0.14 ? ["R", -z] : abs(x + hx) < 0.14 ? ["L", z] : ["B", -x]; };
const DOORS = ["door", "red", "blue"], lamps = (sd) => (k) => hash01(sd * 7 + k, 3307) > 0.42;   // (which windows have someone behind them)
const KIND = {
  /* honey limestone under stone slate: a long house and its gabled wing, mullioned windows, a rose by the door */
  limestone(sd) { const hx = 4.6, hz = 2.7, wl = 3.5, rs = 3.1, g = [2.4, 0, 1.6], gx = 1.9, gz = 2.5, gw = 3.7, gr = 2.7, dm = [-2.4, 0, 1.5], lit = lamps(sd), dc = DOORS[sd % 3], quoin = (a, h, y, d) => d && abs(abs(a) - h) < 0.4 && floor(y / 0.45) % 2 === 0;
    return { r: 7.2, h: 9.2, parts: [
      ["lime", body(hx, hz, wl, rs), (p, d) => { const [f, u] = wallOf(p, hx, hz), y = p[1]; let r = null; if (f === "F") r = window_(u, y, -3.1, 1.45, 1.25, 1.0, d, { lights: 3, lamp: lit(1) }) || door(u, y, -1.05, 0.95, 2.05, d, dc) || (d ? climber(u, y, d, -0.1, 3.4, 0.75, sd + 5) : null);
        else if (f === "B") r = window_(u, y, -2.6, 1.45, 1.1, 1.0, d, { lamp: lit(2) }) || window_(u, y, 2.4, 1.45, 1.1, 1.0, d, { lamp: lit(3) }) || door(u, y, 0, 0.95, 2.0, d, "oak"); else r = window_(u, y, 0, 1.4, 1.0, 1.0, d, { lamp: lit(4) }) || window_(u, y, 0, 4.1, 0.8, 0.8, d, { lamp: lit(5) });
        return r || (quoin(p[0], hx, y, d) ? 0.1 : stone(y, u + 20, d)); }],
      ["slate", roof(hx, hz, wl, rs), (p, d) => (p[1] > wl + rs - 0.05 ? 0.12 : tiles(p[1], p[0] + 20, d))],
      ["lime", body(gz, gx, gw, gr, "z", g), (p, d) => { const [f, u] = wallOf(p, gx, gz, g), y = p[1]; const r = f === "F" ? window_(u, y, 0, 1.4, 1.6, 1.05, d, { lights: 3, lamp: lit(6) }) || window_(u, y, 0, 3.75, 1.05, 0.9, d, { lamp: lit(7) }) : f === "R" ? window_(u, y, -0.6, 1.4, 1.0, 1.0, d, { lamp: lit(8) }) : null; return r || (d && abs(y - 2.55) < 0.1 ? 0.12 : quoin(p[0] - g[0], gx, y, d) ? 0.1 : stone(y, u + 9, d)); }],
      ["slate", roof(gz, gx, gw, gr, 0.45, 0.3, 0.34, "z", g), (p, d) => (p[1] > gw + gr - 0.05 ? 0.12 : tiles(p[1], p[2] + 20, d))],
      ["lime", box([-4.1, 7.0, 0], [0.42, 1.25, 0.5]), (p, d) => stone(p[1], p[0] + 9, d) + (p[1] > 8 ? 0.12 : 0)], ["lime", box([3.6, 7.0, -0.3], [0.42, 1.2, 0.5]), (p, d) => stone(p[1], p[0] + 9, d) + (p[1] > 7.95 ? 0.12 : 0)],
      ["brick", cap([-4.1, 8.2, 0], [-4.1, 8.8, 0], 0.2, 0.16)], ["brick", cap([3.6, 8.1, -0.3], [3.6, 8.7, -0.3], 0.2, 0.16)],
      ["lime", body(1.6, 0.75, 4.35, 0.8, "z", dm), (p, d) => (abs(p[2] - 3.1) < 0.14 ? window_(p[0] + 2.4, p[1], 0, 4.1, 0.8, 0.62, d, { lamp: lit(9) }) : null)], ["slate", roof(1.6, 0.75, 4.35, 0.8, 0.3, 0.18, 0.16, "z", dm), (p, d) => tiles(p[1], p[2] + 9, min(d, 1))]] }; },
  /* limewash under thatch, an eyebrow window lifting the straw */
  thatched(sd) { const hx = 4.3, hz = 2.6, wl = 2.5, rs = 3.0, lit = lamps(sd), dc = DOORS[(sd + 1) % 3], sh = DOORS[sd % 3], cx = hash01(sd, 3308) > 0.5 ? 2.9 : -2.9, wash = ["wash", "wash", "plaster"][sd % 3];
    return { r: 6.8, h: 7.4, parts: [
      [wash, body(hx, hz, wl, rs), (p, d) => { const [f, u] = wallOf(p, hx, hz), y = p[1]; let r = null; if (f === "F") r = window_(u, y, -2.7, 1.3, 0.95, 0.95, d, { shut: sh, lamp: lit(1) }) || window_(u, y, 2.5, 1.3, 0.95, 0.95, d, { shut: sh, lamp: lit(2) }) || door(u, y, 0, 0.95, 2.0, d, dc) || (d ? climber(u, y, d, 1.05, 2.5, 0.42, sd + 9) : null);
        else if (f === "B") r = window_(u, y, -1.6, 1.3, 0.95, 0.9, d, { lamp: lit(3) }) || window_(u, y, 1.9, 1.3, 0.95, 0.9, d, { lamp: lit(4) }); else r = window_(u, y, 0, 1.3, 0.85, 0.9, d, { lamp: lit(5) }) || window_(u, y, 0, 3.5, 0.6, 0.6, d, { lamp: lit(6) });
        return r || (y < 0.42 ? ["rock", h3(u / 0.5, y / 0.22, 3) > 0.5 ? -0.08 : 0.04] : d && h3(u / 1.3, y / 0.5, 17) > 0.88 ? -0.07 : 0); }],
      ["thatch", join(0.35, roof(hx, hz, wl, rs, 0.62, 0.42, 0.52), ell([-1.5, 3.2, 1.75], [1.75, 1.35, 1.45])), (p, d) => { const y = p[1] - wl, a = abs(p[0] + 1.5);
        if (p[2] > 2.55 && p[1] > 2.78 && a < 1.5) { if (p[1] < 3.62 - (a / 1.05) ** 2 * 0.5) return window_(p[0], p[1], -1.5, 3.16, 0.9, 0.5, d, { lamp: lit(7) }) || [wash, 0]; if (p[1] < 3.95 - (a / 1.4) ** 2 * 0.7) return -0.3; }
        if (y > rs - 0.25) return d && abs((p[0] + 20) % 0.9 - 0.45) < 0.16 ? -0.14 : 0.06; if (d && y > rs - 0.98 + 0.22 * abs(((p[0] + 20) / 0.9) % 1 * 2 - 1)) return -0.1; return straw(p[1], p[0] + 27, d) + (y < -0.35 ? -0.1 : 0); }],
      ["brick", box([cx, 6.0, -0.1], [0.45, 1.1, 0.5]), (p, d) => (p[1] > 6.85 ? 0.14 : d && floor(p[1] / 0.3) % 2 ? -0.1 : 0)], ["rock", box([0, 0.1, 3.1], [0.75, 0.12, 0.5], 0.05)]] }; },
  /* oak and plaster over a stone floor, the upper storey carried out over the street, a sign at the corner */
  timbered(sd) { const hx = 3.3, hz = 2.5, w1 = 2.6, w2 = 5.2, rs = 3.3, lit = lamps(sd), dc = DOORS[(sd + 2) % 3];
    return { r: 5.9, h: 10.2, parts: [
      ["lime", box([0, w1 / 2, 0], [hx, w1 / 2, hz]), (p, d) => { const [f, u] = wallOf(p, hx, hz), y = p[1]; return (f === "F" ? window_(u, y, -1.75, 1.45, 1.5, 1.0, d, { frame: "oak", lights: 3, lamp: lit(1) }) || door(u, y, 1.2, 1.0, 2.05, d, dc) : f === "B" ? door(u, y, -1, 0.95, 2.0, d, "oak") : window_(u, y, 0, 1.45, 0.9, 0.9, d, { frame: "oak", lamp: lit(2) })) || stone(y, u + 9, d); }],
      ["plaster", both(body(hx + 0.3, hz + 0.45, w2, rs), above(2.66)), (p, d) => { const [f, u] = wallOf(p, hx + 0.3, hz + 0.45), y = p[1], long = f === "F" || f === "B"; const r = long ? window_(u, y, -1.7, 3.95, 1.1, 1.0, d, { frame: "oak", lamp: lit(3) }) || window_(u, y, 1.7, 3.95, 1.1, 1.0, d, { frame: "oak", lamp: lit(4) }) : window_(u, y, 0, 3.95, 1.0, 1.0, d, { frame: "oak", lamp: lit(5) }) || window_(u, y, 0, 6.3, 0.75, 0.75, d, { frame: "oak", lamp: lit(6) }); if (r) return r;
        const post = min(...(long ? [-3.5, -0.65, 0.65, 3.5] : [-2.85, -1.05, 1.05, 2.85]).map((k) => abs(u - k))), beam = min(...[2.78, 3.2, 4.72, 5.25].map((k) => abs(y - k))); if (post < 0.14 || beam < 0.13) return ["oak", 0];
        if (d && long && abs(u) < 0.65 && abs(abs(u) - (y - 3.2) * 0.42) < 0.13) return ["oak", 0]; if (!long && y > 5.3 && d && abs(u) < 0.13) return ["oak", 0]; return d > 1 && h3(u / 0.7, y / 0.4, 31) > 0.88 ? -0.07 : 0; }],
      ["tile", roof(hx + 0.3, hz + 0.45, w2, rs), (p, d) => (p[1] > w2 + rs ? 0.12 : tiles(p[1], p[0] + 20, d))], ["oak", box([0, 2.68, hz + 0.25], [hx + 0.3, 0.12, 0.28]), (p, d) => (d && floor((p[0] + 9) / 0.42) % 2 ? 0.08 : -0.06)],
      ["brick", box([-2.4, 8.4, -0.4], [0.42, 1.3, 0.55]), (p, d) => (p[1] > 9.4 ? 0.14 : d && floor(p[1] / 0.3) % 2 ? -0.1 : 0)], ["oak", cap([3.75, 4.4, 2.95], [3.75, 4.4, 4.0], 0.07)], ["red", box([3.75, 3.85, 3.55], [0.07, 0.42, 0.4]), (p, d) => (d && (p[1] - 3.85) ** 2 + (p[2] - 3.55) ** 2 < 0.05 ? ["thatch", 0.2] : 0)]] }; },
  /* a stone barn, its great doors open or shut, no chimney */
  barn(sd) { const hx = 5.2, hz = 2.8, wl = 3.2, rs = 3.0; return { r: 7.4, h: 6.8, parts: [
      ["rock", body(hx, hz, wl, rs), (p, d) => { const [f, u] = wallOf(p, hx, hz), y = p[1]; if ((f === "F" || f === "B") && abs(u) < 1.3 && y < 2.9) return ["oak", d && abs((u + 9) % 0.5 - 0.25) < 0.06 ? -0.14 : abs(abs(u) - (2.9 - y) * 0.45) < 0.12 ? 0.12 : 0]; if ((f === "L" || f === "R") && abs(u) < 0.16 && abs(y - 3.9) < 0.5) return ["glass", -0.2]; return d && (abs(u) + 0.4) % 1.7 < 0.14 && abs(y - 2.1) < 0.4 && f === "F" ? ["glass", -0.2] : stone(y, u + 20, d); }],
      ["tile", roof(hx, hz, wl, rs), (p, d) => (p[1] > wl + rs ? 0.1 : tiles(p[1], p[0] + 20, d) - (h3(p[0] / 1.4, p[1] / 0.8, sd) > 0.86 ? 0.1 : 0))]] }; },
};
const made = new Map();
PW.homeKinds = Object.keys(KIND);
/* The kinds a people builds, by how many floors are asked for (null: theirs are not made in the round yet). */
PW.houseKinds = (region, floors) => region !== "greenmere" ? null : floors > 1 ? ["timbered", "limestone", "timbered"] : ["thatched", "limestone", "thatched"];
PW.homeModel = (kind, seed = 0) => { const k = kind + "|" + (seed % 97); let m = made.get(k); if (!m) { if (made.size > 60) made.clear(); made.set(k, m = Object.assign({ stuff: STUFF }, KIND[kind](seed % 97))); } return m; };
PW.home = (L, x, gy, kind, o = {}) => PW.drawSolid(L, x, gy, PW.homeModel(kind, o.seed || 0), { size: o.size, yaw: o.yaw || 0, line: o.line ?? (o.size > 3 ? 1 : 0), snow: o.snow ?? !!L.snowy });
})(typeof self !== "undefined" ? self : this);
