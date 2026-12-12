/* Simple minds (VISTAS-LIFE.md step 0b; the maker, 4 Dec: simple AIs in the engine - "for enemies in the other games, and
 * here for animals and townsfolk"). The few things a creature in a game needs and no more, after the classics:
 * Reynolds' steering behaviours (1999: seek, arrive, flee, separate, wander, path following) and boids (1987: separation,
 * alignment, cohesion), a finite state machine for what it is doing, A* on a graph of paths (Hart, Nilsson and Raphael
 * 1968), perception as "what is within reach" through a spatial hash, and a day's schedule (The Sims' and Stardew's
 * townsfolk: where to be at each hour). Units are the caller's (art px of a card, metres of the world): speeds in units a
 * second. Cheap enough for a crowd - a town's hundred at a 1-px distance cost what ten did drawn one by one.
 *
 *   const G = new PX.PathGraph()
 *     G.node(x, y, tags = [])  -> id;  G.link(a, b);  G.polyline(pts, tags, joinR) -> ids (joined to nodes already within
 *     joinR: paths that touch become one network);  G.route(a, b) -> [ids] | null (A*, by length);  G.nearest(x, y, tag);
 *     G.tagged(tag) -> [ids];  G.hub() -> the best-linked node (a square, a market)
 *   const C = new PX.Crowd(G, { seed, sepR, sepK })
 *     C.add({ kind, speed, home (node), schedule: [[fromHour, toHour, activity], ...], tags }) -> agent
 *       activity: "sleep" (at home, hidden) | "wander" (along the paths) | { go: tag | node, then: "work" | "wander" |
 *       "sleep", stay: s } | "work" (where it is) | { route: [tags...] } (a round: the lamplighter's, the watch's)
 *     C.step(dt, { hour }) - each agent decides by its schedule and its state, then steers; C.alarm(x, y, r, s) - every
 *     agent within r flees from there for s seconds (an eruption, a crash); C.near(x, y, r) -> agents (perception)
 *     agent: { x, y, vx, vy, state ("idle" "goto" "work" "wander" "sleep" "flee"), hidden, facing (-1, 1), kind, carry }
 *   const F = new PX.Flock(n, { x, y, rx, ry, speed, seed })   boids about a home (an ellipse they keep to), each
 *     F.step(dt, { flee: [[x, y, r], ...], perch: [x, y] | null, wind }) ; F.birds [{ x, y, vx, vy }]
 *   PX.steer: seek, arrive, flee, separate, wander - each (agent, ...) -> [fx, fy], for a game's own minds */
(function (G) {
"use strict";
const PX = G.PX;
const hyp = Math.hypot;
/* a small seeded random (mulberry32) so a crowd is the same each time it is made */
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
PX.rnd = rnd;

class PathGraph {
  constructor() { this.nodes = []; this.adj = []; }
  node(x, y, tags = []) { this.nodes.push({ x, y, tags: new Set(tags) }); this.adj.push([]); return this.nodes.length - 1; }
  link(a, b) { if (a === b || this.adj[a].some((e) => e[0] === b)) return; const d = hyp(this.nodes[a].x - this.nodes[b].x, this.nodes[a].y - this.nodes[b].y); this.adj[a].push([b, d]); this.adj[b].push([a, d]); }
  nearest(x, y, tag = null, maxR = Infinity) { let best = -1, bd = maxR; this.nodes.forEach((n, i) => { if (tag && !n.tags.has(tag)) return; const d = hyp(n.x - x, n.y - y); if (d < bd) { bd = d; best = i; } }); return best; }
  /* a path drawn as points; a point within joinR of a node already there is that node (two paths that meet are joined) */
  polyline(pts, tags = [], joinR = 2) { const ids = pts.map(([x, y], k) => { const j = this.nearest(x, y, null, joinR); const id = j >= 0 ? j : this.node(x, y, k === 0 || k === pts.length - 1 ? ["end", ...tags] : tags); for (const t of tags) this.nodes[id].tags.add(t); return id; });
    for (let k = 1; k < ids.length; k++) this.link(ids[k - 1], ids[k]); return ids; }
  tagged(tag) { const o = []; this.nodes.forEach((n, i) => { if (n.tags.has(tag)) o.push(i); }); return o; }
  hub() { let b = 0; this.adj.forEach((e, i) => { if (e.length > this.adj[b].length) b = i; }); return b; }
  route(a, b) { if (a < 0 || b < 0) return null; if (a === b) return [a];
    const N = this.nodes, est = (i) => hyp(N[i].x - N[b].x, N[i].y - N[b].y), g = new Map([[a, 0]]), prev = new Map(), open = new PX.Heap(); open.push(est(a), a);
    while (open.size) { const [, c] = open.pop(); if (c === b) { const out = [b]; let k = b; while (prev.has(k)) { k = prev.get(k); out.unshift(k); } return out; }
      for (const [n, d] of this.adj[c]) { const ng = g.get(c) + d; if (!g.has(n) || ng < g.get(n)) { g.set(n, ng); prev.set(n, c); open.push(ng + est(n), n); } } }
    return null; }
  length(ids) { let L = 0; for (let k = 1; k < ids.length; k++) L += hyp(this.nodes[ids[k]].x - this.nodes[ids[k - 1]].x, this.nodes[ids[k]].y - this.nodes[ids[k - 1]].y); return L; }
}
PX.PathGraph = PathGraph;

/* Steering (Reynolds 1999): each a force toward what the agent wants, capped by the caller */
const steer = PX.steer = {
  seek(a, x, y) { const dx = x - a.x, dy = y - a.y, d = hyp(dx, dy) || 1; return [dx / d * a.speed - a.vx, dy / d * a.speed - a.vy]; },
  arrive(a, x, y, slow = 4) { const dx = x - a.x, dy = y - a.y, d = hyp(dx, dy) || 1e-6, v = a.speed * Math.min(1, d / slow); return [dx / d * v - a.vx, dy / d * v - a.vy]; },
  flee(a, x, y) { const [fx, fy] = steer.seek(a, x, y); return [-fx - 2 * a.vx, -fy - 2 * a.vy]; },
  separate(a, others, r) { let fx = 0, fy = 0; for (const o of others) { if (o === a || o.hidden) continue; const dx = a.x - o.x, dy = a.y - o.y, d = hyp(dx, dy); if (d > 0 && d < r) { fx += dx / d * (r - d) / r; fy += dy / d * (r - d) / r; } } return [fx * a.speed, fy * a.speed]; },
  wander(a, r, jitter) { a.wa = (a.wa ?? r() * 6.28) + (r() - 0.5) * jitter; return [Math.cos(a.wa) * a.speed * 0.5, Math.sin(a.wa) * a.speed * 0.5]; },
};

/* A spatial hash for perception: who is within r */
class Hash { constructor(cell) { this.c = cell; this.m = new Map(); }
  clear() { this.m.clear(); } key(x, y) { return Math.floor(x / this.c) + "," + Math.floor(y / this.c); }
  add(o) { const k = this.key(o.x, o.y); let b = this.m.get(k); if (!b) this.m.set(k, (b = [])); b.push(o); }
  near(x, y, r) { const out = [], c = this.c, i0 = Math.floor((x - r) / c), i1 = Math.floor((x + r) / c), j0 = Math.floor((y - r) / c), j1 = Math.floor((y + r) / c);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const b = this.m.get(i + "," + j); if (b) for (const o of b) if (hyp(o.x - x, o.y - y) <= r) out.push(o); } return out; } }
PX.SpatialHash = Hash;

/* what an agent's schedule says now: the activity whose hours hold this hour (wrapping past midnight) */
const actOf = (sched, hour) => { for (const [a, b, act] of sched) if (a <= b ? hour >= a && hour < b : hour >= a || hour < b) return act; return "wander"; };

class Crowd {
  constructor(graph, o = {}) { this.G = graph; this.r = rnd(o.seed || 1); this.agents = []; this.sepR = o.sepR ?? 1.5; this.sepK = o.sepK ?? 1; this.hash = new Hash(Math.max(4, this.sepR * 4)); this.alarms = []; this.t = 0; }
  add(o) { const G = this.G, home = o.home ?? Math.floor(this.r() * G.nodes.length), n = G.nodes[home];
    const a = Object.assign({ kind: "person", speed: 1.3, schedule: [[0, 24, "wander"]], tags: [], carry: null }, o, { home, x: n.x, y: n.y, vx: 0, vy: 0, state: "idle", at: home, route: null, wait: this.r() * 4, hidden: false, facing: 1, act: null, fleeT: 0 });
    this.agents.push(a); return a; }
  near(x, y, r) { return this.hash.near(x, y, r); }
  alarm(x, y, r, s = 20) { this.alarms.push({ x, y, r, until: this.t + s }); }
  /* where an activity sends it: a node by tag (the nearest of them to where it is), a node given, or its home */
  goal(a, act) { const G = this.G, w = typeof act === "object" ? act.go : null; if (w == null) return a.home; if (typeof w === "number") return w;
    const ids = G.tagged(w); if (!ids.length) return G.hub(); let best = ids[0], bd = Infinity; for (const i of ids) { const d = hyp(G.nodes[i].x - a.x, G.nodes[i].y - a.y) + this.r() * 8; if (d < bd) { bd = d; best = i; } } return best; }
  go(a, to) { const r = this.G.route(a.at, to); a.route = r && r.length > 1 ? r.slice(1) : null; a.state = a.route ? "goto" : "idle"; a.dest = to; }
  decide(a, hour) { const act = actOf(a.schedule, hour), G = this.G; a.act = act;
    if (act === "sleep") { if (a.at !== a.home) this.go(a, a.home); else { a.state = "sleep"; a.hidden = true; a.wait = 30 + this.r() * 60; } return; }
    a.hidden = false;
    if (act === "work") { a.state = "work"; a.wait = 20 + this.r() * 40; return; }
    if (typeof act === "object" && act.route) { a.round = a.round || 0; const tag = act.route[a.round % act.route.length]; a.round++; this.go(a, this.goal(a, { go: tag })); a.then = "work"; a.stay = act.stay ?? 3; return; }
    if (typeof act === "object" && act.go != null) { const g = this.goal(a, act); if (g === a.at) { a.state = act.then === "sleep" ? "sleep" : act.then === "wander" ? "idle" : "work"; a.hidden = a.state === "sleep"; a.wait = act.stay ?? 30 + this.r() * 30; } else { this.go(a, g); a.then = act.then || "work"; a.stay = act.stay; } return; }
    // wander: to a neighbour, or now and then somewhere further along the paths
    const nb = G.adj[a.at]; if (!nb.length) { a.state = "idle"; a.wait = 5; return; }
    if (this.r() < 0.3) this.go(a, Math.floor(this.r() * G.nodes.length)); else { a.route = [nb[Math.floor(this.r() * nb.length)][0]]; a.state = "goto"; a.then = "idle"; a.stay = 1 + this.r() * 4; } }
  step(dt, ctx = {}) { const hour = ctx.hour ?? 12, G = this.G; this.t += dt; this.alarms = this.alarms.filter((q) => q.until > this.t);
    this.hash.clear(); for (const a of this.agents) if (!a.hidden) this.hash.add(a);
    for (const a of this.agents) {
      // perception: an alarm within reach - flee from it (a sleeper wakes and runs too)
      const al = this.alarms.find((q) => hyp(q.x - a.x, q.y - a.y) < q.r);
      if (al) { a.state = "flee"; a.hidden = false; a.fx = al.x; a.fy = al.y; }
      else if (a.state === "flee") { a.at = G.nearest(a.x, a.y); a.state = "idle"; a.wait = 2; }
      let fx = 0, fy = 0;
      if (a.state === "flee") { [fx, fy] = steer.flee(a, a.fx, a.fy); const n = G.nearest(a.x, a.y); if (n >= 0) { const [sx, sy] = steer.seek(a, G.nodes[n].x, G.nodes[n].y); fx += sx * 0.5; fy += sy * 0.5; } a.speed0 = a.speed0 || a.speed; }
      else if (a.state === "goto") { const n = G.nodes[a.route[0]], last = a.route.length === 1, d = hyp(n.x - a.x, n.y - a.y);
        if (d < Math.max(0.3, a.speed * dt * 1.5)) { a.at = a.route.shift(); if (!a.route.length) { a.route = null; const th = a.then || "idle"; a.state = th === "sleep" ? "sleep" : th === "work" ? "work" : "idle"; a.hidden = a.state === "sleep"; a.wait = a.stay ?? (3 + this.r() * 6); if (a.state === "idle") a.wait = Math.min(a.wait, 6); } }
        else [fx, fy] = last ? steer.arrive(a, n.x, n.y, 2) : steer.seek(a, n.x, n.y); }
      else { a.wait -= dt; fx = -a.vx * 4; fy = -a.vy * 4; if (a.wait <= 0) this.decide(a, hour); }
      if (!a.hidden && a.state !== "sleep") { const [sx, sy] = steer.separate(a, this.hash.near(a.x, a.y, this.sepR), this.sepR); fx += sx * this.sepK * 0.3; fy += sy * this.sepK * 0.3; }
      // steering: the force capped, the velocity capped at the agent's pace (a run when fleeing), moved
      const maxF = a.speed * 4, fl = hyp(fx, fy); if (fl > maxF) { fx *= maxF / fl; fy *= maxF / fl; }
      a.vx += fx * dt; a.vy += fy * dt; const top = a.state === "flee" ? a.speed * 2.2 : a.speed, v = hyp(a.vx, a.vy); if (v > top) { a.vx *= top / v; a.vy *= top / v; }
      if (a.state === "sleep" || a.state === "work") { a.vx = a.vy = 0; }
      a.x += a.vx * dt; a.y += a.vy * dt; if (Math.abs(a.vx) > 0.05) a.facing = Math.sign(a.vx);
      a.moving = hyp(a.vx, a.vy) > a.speed * 0.2; } }
}
PX.Crowd = Crowd;

/* Boids (Reynolds 1987) about a home: separation, alignment, cohesion, kept to an ellipse round the home (their range: a
 * flock over a valley, gulls over a harbour), turning away from a threat (an eruption, a hawk) and settling to a perch at
 * dusk if given one; the wind carries them. A murmuration is many with a strong alignment. */
class Flock {
  constructor(n, o = {}) { this.o = Object.assign({ x: 0, y: 0, rx: 40, ry: 10, speed: 12, sep: 2.5, view: 10, ali: 1, coh: 0.6, seed: 1 }, o); const r = this.r = rnd(this.o.seed); this.birds = [];
    for (let i = 0; i < n; i++) { const a = r() * 6.28, s = this.o.speed; this.birds.push({ x: this.o.x + (r() - 0.5) * this.o.rx, y: this.o.y + (r() - 0.5) * this.o.ry, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.3, ph: r() * 6.28 }); }
    this.hash = new Hash(this.o.view); }
  step(dt, ctx = {}) { const o = this.o, B = this.birds, H = this.hash; H.clear(); for (const b of B) H.add(b); const s = o.speed, flee = ctx.flee || [], perch = ctx.perch || null, wind = ctx.wind || 0;
    for (const b of B) { let cx = 0, cy = 0, ax = 0, ay = 0, sx = 0, sy = 0, n = 0;
      let near = H.near(b.x, b.y, o.view);
      if (o.topo) { const L = []; for (const q of near) if (q !== b) L.push([hyp(b.x - q.x, b.y - q.y), q]); L.sort((u, w) => u[0] - w[0]); near = L.slice(0, o.topo).map((u) => u[1]); }   // (topo: the k nearest whatever their distance - starlings track about seven (Ballerini et al. 2008); a radius split a flock into tight balls)
      for (const q of near) { if (q === b) continue; n++; cx += q.x; cy += q.y; ax += q.vx; ay += q.vy; const dx = b.x - q.x, dy = b.y - q.y, d = hyp(dx, dy) || 1e-3; if (d < o.sep) { sx += dx / d * (o.sep - d); sy += dy / d * (o.sep - d); } }
      let fx = 0, fy = 0; if (n) { fx += (cx / n - b.x) * o.coh + (ax / n - b.vx) * o.ali + sx * 4; fy += (cy / n - b.y) * o.coh + (ay / n - b.vy) * o.ali + sy * 4; }
      const tx = perch ? perch[0] : o.x, ty = perch ? perch[1] : o.y, ex = (b.x - tx) / o.rx, ey = (b.y - ty) / o.ry, e = hyp(ex, ey);
      if (perch) { fx += (tx - b.x) * 0.8; fy += (ty - b.y) * 0.8; } else if (e > 1) { fx -= ex / e * (e - 1) * s * 2; fy -= ey / e * (e - 1) * s * 2; }   // (back toward their range)
      for (const [x, y, r] of flee) { const dx = b.x - x, dy = b.y - y, d = hyp(dx, dy) || 1e-3; if (d < r) { fx += dx / d * s * 6 * (1 - d / r); fy += dy / d * s * 6 * (1 - d / r) - s * 2; } }
      b.vx += (fx + (this.r() - 0.5) * s) * dt; b.vy += (fy + (this.r() - 0.5) * s * 0.5) * dt;
      const v = hyp(b.vx, b.vy), top = flee.length ? s * 1.8 : s, lo = perch && e < 0.3 ? 0 : s * 0.5; if (v > top) { b.vx *= top / v; b.vy *= top / v; } else if (v < lo && v > 0) { b.vx *= lo / v; b.vy *= lo / v; }
      b.x += (b.vx + wind) * dt; b.y += b.vy * dt; b.ph += dt * (6 + v * 0.2); } }
}
PX.Flock = Flock;
})(typeof self !== "undefined" ? self : this);
