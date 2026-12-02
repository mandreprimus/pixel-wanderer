/* A grid, its paths and ranges, and turns (TODO H14; ENGINE.md "Grid and turns"): the strategy RPG's core.
 *
 *   const g = new PX.Grid(w, h, { cost(i, j) (Infinity: never), height(i, j), climb (the most a step may rise or fall), diag })
 *   PX.Grid.fromLevel(level, layer?) - the level's terrains' cost and height (level.js terrains { cost, height }; none: 1, 0;
 *       a cost below 0: never entered)
 *   g.path(from, to, o) -> [[i, j], ...] | null       A* (Hart, Nilsson and Raphael 1968: the cost so far plus the
 *       Manhattan distance, which never overestimates when the least cost of a step is 1), each step's cost the cell
 *       entered; o.block(i, j) (a cell no one may enter: an enemy), o.max (a budget)
 *   g.reach(from, move, o) -> Map("i,j" -> { cost, prev })   every cell within move (Dijkstra's flood); o.block as above,
 *       o.pass(i, j) (a cell one may pass but not stop on: an ally) - such cells are in the flood's way but not kept
 *   g.attackFrom(cells, min, max) -> Set("i,j")       every cell at a Manhattan distance min..max of a cell one can stand
 *       on (Fire Emblem's red beyond the blue)
 *   g.walk(path) -> cost; PX.dist(a, b) Manhattan
 *   const T = new PX.Turns({ sides: ["player", "enemy"], units })   units: { side, pos: [i, j], move, range: [min, max],
 *       hp, atk, acted } - T.side (whose phase), T.turn, T.act(u) (it has moved and acted), T.ready() (those still to act),
 *       T.end() (the next side's phase; a new turn after the last; every unit of it ready again), T.on(fn) (phase events)
 *   PX.aiStep(T, g, u) -> { to, target }   the plainest enemy: toward the nearest foe it can reach, striking when in
 *       range (the least the strategy game needs; a project's scripts do better) */
(function (G) {
"use strict";
const PX = G.PX;
const K = (i, j) => i + "," + j;
PX.dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
/* a binary heap of [priority, value] */
class Heap { constructor() { this.a = []; } get size() { return this.a.length; }
  push(p, v) { const a = this.a; a.push([p, v]); let i = a.length - 1; while (i > 0) { const q = (i - 1) >> 1; if (a[q][0] <= a[i][0]) break; [a[q], a[i]] = [a[i], a[q]]; i = q; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; } }
PX.Heap = Heap;
class Grid {
  constructor(w, h, o = {}) { this.w = w; this.h = h; this.costF = o.cost || (() => 1); this.heightF = o.height || (() => 0); this.climb = o.climb ?? Infinity; this.diag = !!o.diag; }
  static fromLevel(L, layer = null, o = {}) { const T = L.terrains || {}; return new Grid(L.w, L.h, Object.assign({ cost: (i, j) => { const d = T[L.terrain(i, j, layer)], c = d && d.cost; return c == null ? 1 : c < 0 ? Infinity : c; },   // (a cost below 0: never entered - deep water, a wall)
    height: (i, j) => { const d = T[L.terrain(i, j, layer)]; return (d && d.height) || 0; } }, o)); }
  in(i, j) { return i >= 0 && j >= 0 && i < this.w && j < this.h; }
  cost(i, j) { return this.in(i, j) ? this.costF(i, j) : Infinity; }
  /* the steps out of a cell: four ways (eight with diag), each within the climb */
  *next(i, j) { const D = this.diag ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]], h0 = this.heightF(i, j);
    for (const [di, dj] of D) { const a = i + di, b = j + dj; if (!this.in(a, b)) continue; if (Math.abs(this.heightF(a, b) - h0) > this.climb) continue; const c = this.cost(a, b); if (c === Infinity) continue; yield [a, b, c * (di && dj ? 1.4142 : 1)]; } }
  path(from, to, o = {}) { const goal = K(...to), open = new Heap(), g = new Map([[K(...from), 0]]), prev = new Map(), block = o.block || (() => false);
    const est = (p) => this.diag ? Math.max(Math.abs(p[0] - to[0]), Math.abs(p[1] - to[1])) + 0.4142 * Math.min(Math.abs(p[0] - to[0]), Math.abs(p[1] - to[1])) : PX.dist(p, to);   // (never more than the least cost: Manhattan, octile with diagonals)
    open.push(est(from), from);
    while (open.size) { const [, c] = open.pop(), ck = K(...c); if (ck === goal) { const out = [to]; let k = goal; while (prev.has(k)) { k = prev.get(k); out.unshift(k.split(",").map(Number)); } return out; }
      const gc = g.get(ck);
      for (const [a, b, step] of this.next(c[0], c[1])) { const nk = K(a, b); if (nk !== goal && block(a, b)) continue; if (block(a, b) && nk === goal && !o.toBlocked) continue;
        const ng = gc + step; if (o.max != null && ng > o.max) continue; if (!g.has(nk) || ng < g.get(nk)) { g.set(nk, ng); prev.set(nk, ck); open.push(ng + est([a, b]), [a, b]); } } }
    return null; }
  walk(p) { let c = 0; for (let k = 1; k < p.length; k++) c += this.cost(...p[k]); return c; }
  reach(from, move, o = {}) { const block = o.block || (() => false), pass = o.pass || (() => false), seen = new Map([[K(...from), { cost: 0, prev: null, at: from }]]), open = new Heap(); open.push(0, from);
    while (open.size) { const [c, at] = open.pop(), ak = K(...at); if (c > seen.get(ak).cost) continue;
      for (const [a, b, step] of this.next(at[0], at[1])) { if (block(a, b)) continue; const nc = c + step; if (nc > move) continue; const nk = K(a, b); const was = seen.get(nk);
        if (!was || nc < was.cost) { seen.set(nk, { cost: nc, prev: ak, at: [a, b] }); open.push(nc, [a, b]); } } }
    const out = new Map(); for (const [k, v] of seen) if (k === K(...from) || !pass(...v.at)) out.set(k, v); return out; }
  attackFrom(cells, min = 1, max = 1) { const out = new Set();
    for (const k of (cells instanceof Map ? cells.keys() : cells)) { const [i, j] = typeof k === "string" ? k.split(",").map(Number) : k;
      for (let dj = -max; dj <= max; dj++) for (let di = -max; di <= max; di++) { const d = Math.abs(di) + Math.abs(dj); if (d < min || d > max || !this.in(i + di, j + dj)) continue; out.add(K(i + di, j + dj)); } }
    return out; }
}
PX.Grid = Grid;
class Turns {
  constructor(o) { this.sides = o.sides || ["player", "enemy"]; this.units = o.units || []; this.turn = 1; this.k = 0; this.fns = []; for (const u of this.units) u.acted = false; }
  get side() { return this.sides[this.k]; }
  on(fn) { this.fns.push(fn); }
  alive(side = null) { return this.units.filter((u) => u.hp > 0 && (side == null || u.side === side)); }
  ready() { return this.alive(this.side).filter((u) => !u.acted); }
  act(u) { u.acted = true; if (!this.ready().length) this.end(); }
  end() { this.k = (this.k + 1) % this.sides.length; if (this.k === 0) this.turn++; for (const u of this.alive(this.side)) u.acted = false; for (const f of this.fns) f({ phase: this.side, turn: this.turn }); }
  at(i, j) { return this.alive().find((u) => u.pos[0] === i && u.pos[1] === j) || null; }
}
PX.Turns = Turns;
/* the plainest enemy: every foe's cell, the reachable cell nearest one (in range of it if it can), and that foe struck */
PX.aiStep = function (T, g, u) { const foes = T.alive().filter((v) => v.side !== u.side);
  const R = g.reach(u.pos, u.move, { block: (i, j) => { const v = T.at(i, j); return v && v.side !== u.side; }, pass: (i, j) => !!T.at(i, j) && !(T.at(i, j) === u) });
  let best = null; for (const { at } of R.values()) for (const f of foes) { const d = PX.dist(at, f.pos), inR = d >= u.range[0] && d <= u.range[1], score = (inR ? 0 : 1000) + d * 10 + R.get(K(...at)).cost;
    if (!best || score < best.score) best = { score, to: at, target: inR ? f : null }; }
  return best ? { to: best.to, target: best.target } : { to: u.pos, target: null }; };
})(typeof self !== "undefined" ? self : this);
