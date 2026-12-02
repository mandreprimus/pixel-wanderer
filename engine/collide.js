/* Collision (TODO H8; ENGINE.md "Collision"): solids from the art and the world, queries against them, triggers, a
 * character mover for a platformer and a top-down game, simple bodies.
 *
 * Every solid is a source with two questions - does this box overlap you, where does this ray first meet you - so the
 * mover and the queries never ask what a solid is made of:
 *   collider components (entities.js) - { shape: "box", size: [w, h, d], offset } or { shape: "sphere", r }, or
 *     { shape: "mask", art (an asset: its alpha), px (metres an art pixel) } (the picture's own pixels, as drawn);
 *     solid (true) or trigger (enter / exit told once each: c.on(event, other))
 *   PX.solidHeightfield(h(x, z))        the land: solid below its height
 *   PX.solidCells({ size, solid(i, j, k) })   a grid of cells in 3D (size metres a cell; solid says which are filled)
 *   PX.solidTiles({ w, h, size, solid(i, j), x0, y0, outside })   a tile grid in x and y (H10's levels give one); outside true:
 *                                       past its sides and below it is solid
 * Boxes are [x0, y0, z0, x1, y1, z1] (metres, the world's axes); a 2D game leaves z [-1, 1].
 *   const W = new PX.CollisionWorld(scene); W.add(source)   (the scene's colliders are asked each time)
 *   W.overlaps(box, except) -> sources/entities hit; W.ray(o, d, max) -> { t, point, normal, what } | null
 *   e.add("mover", { mode: "platformer" | "topdown", size: [w, h, d], speed, jump, gravity, step, input: { x, y, jump } })
 *     whole steps a move (Maddy Thorson's actors and solids, Celeste / TowerFall: the box moved a step at a time along each
 *     axis, the step that would overlap closed to flush - never inside a solid, never a gap); platformer: gravity, coyote
 *     time (0.1 s after leaving a ledge), a jump buffered 0.1 s before landing, a jump cut short when let go;
 *     c.ground, c.wall tell what it touches
 *   e.add("body", { size, vel, gravity, bounce (0.4), friction (0.8), material })   a thing thrown: falls, bounces, comes to rest
 *                                          (material: a name or id - materials.js - its bounce and friction then its own)
 * Its systems: "move" (movers and bodies); the triggers after every system (PX.AFTER_SYSTEMS). The scene's world: scene.collision (made on first use). */
(function (G) {
"use strict";
const PX = G.PX;
const hit = (a, b) => a[0] < b[3] && b[0] < a[3] && a[1] < b[4] && b[1] < a[4] && a[2] < b[5] && b[2] < a[5];
const EPS = 1e-6;

/* a ray against a box (slabs: Kay and Kajiya) -> { t, normal } */
function rayBox(o, d, b, max) { let t0 = 0, t1 = max, n = null;
  for (let k = 0; k < 3; k++) { if (Math.abs(d[k]) < 1e-12) { if (o[k] < b[k] || o[k] > b[k + 3]) return null; continue; }
    let ta = (b[k] - o[k]) / d[k], tb = (b[k + 3] - o[k]) / d[k], s = -1; if (ta > tb) { [ta, tb] = [tb, ta]; s = 1; }
    if (ta > t0) { t0 = ta; n = [0, 0, 0]; n[k] = d[k] > 0 ? -1 : 1; } t1 = Math.min(t1, tb); if (t0 > t1) return null; }
  return n || t0 === 0 ? { t: t0, normal: n || [0, 0, 0] } : null; }
/* a ray through a grid of cells (Amanatides and Woo, 1987): each cell it passes in order until solid(i, j, k) */
function rayGrid(o, d, max, cell, solid, dims = 3) { const p = [0, 1, 2].map((k) => Math.floor(o[k] / cell)), st = [], tM = [], tD = [];
  for (let k = 0; k < 3; k++) { if (k >= dims) { st[k] = 0; tM[k] = Infinity; tD[k] = Infinity; continue; } st[k] = d[k] > 0 ? 1 : d[k] < 0 ? -1 : 0;
    tD[k] = st[k] ? Math.abs(cell / d[k]) : Infinity; tM[k] = st[k] ? ((st[k] > 0 ? (p[k] + 1) * cell : p[k] * cell) - o[k]) / d[k] : Infinity; }
  let t = 0, n = [0, 0, 0];
  for (let i = 0; i < 4096 && t <= max; i++) { if (solid(p[0], p[1], p[2])) return { t, normal: n, cell: p.slice() };
    const k = tM[0] < tM[1] ? (tM[0] < tM[2] ? 0 : 2) : (tM[1] < tM[2] ? 1 : 2); t = tM[k]; tM[k] += tD[k]; p[k] += st[k]; n = [0, 0, 0]; n[k] = -st[k]; }
  return null; }
PX.rayGrid = rayGrid;

PX.solidHeightfield = (h) => ({ kind: "heightfield",
  overlaps(b) { for (const x of [b[0], (b[0] + b[3]) / 2, b[3]]) for (const z of [b[2], (b[2] + b[5]) / 2, b[5]]) if (b[1] < h(x, z) - EPS) return true; return false; },
  ray(o, d, max) { let prev = 0; const step = 0.1; for (let t = step; t <= max; t += step) { const p = o.map((v, k) => v + d[k] * t); if (p[1] < h(p[0], p[2])) {
      let lo = prev, hi = t; for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2, q = o.map((v, k) => v + d[k] * m); if (q[1] < h(q[0], q[2])) hi = m; else lo = m; }
      const q = o.map((v, k) => v + d[k] * hi), e = 0.05, gx = (h(q[0] + e, q[2]) - h(q[0] - e, q[2])) / (2 * e), gz = (h(q[0], q[2] + e) - h(q[0], q[2] - e)) / (2 * e), l = Math.hypot(gx, 1, gz);
      return { t: hi, normal: [-gx / l, 1 / l, -gz / l] }; } prev = t; } return null; } });
PX.solidCells = (C) => { const s = C.size, solid = C.solid;
  return { kind: "cells",
    overlaps(b) { for (let k = Math.floor(b[2] / s); k <= Math.floor((b[5] - EPS) / s); k++) for (let j = Math.floor(b[1] / s); j <= Math.floor((b[4] - EPS) / s); j++) for (let i = Math.floor(b[0] / s); i <= Math.floor((b[3] - EPS) / s); i++) if (solid(i, j, k)) return true; return false; },
    ray(o, d, max) { return rayGrid(o, d, max, s, solid); } }; };
PX.solidTiles = (T) => { const sz = T.size, x0 = T.x0 || 0, y0 = T.y0 || 0, solid = (i, j) => i < 0 || j < 0 || i >= T.w ? !!T.outside : j < T.h && T.solid(i, j);   // (outside: past the sides and below solid - a level's walls)
  return { kind: "tiles", tiles: T,
    overlaps(b) { for (let j = Math.floor((b[1] - y0) / sz); j <= Math.floor((b[4] - y0 - EPS) / sz); j++) for (let i = Math.floor((b[0] - x0) / sz); i <= Math.floor((b[3] - x0 - EPS) / sz); i++) if (solid(i, j)) return true; return false; },
    ray(o, d, max) { const r = rayGrid([o[0] - x0, o[1] - y0, 0], [d[0], d[1], 0], max, sz, (i, j) => solid(i, j), 2); return r; } }; };

/* a collider component's box in the world (a mask: its picture's box, asked pixel by pixel after) */
function boxOf(e, c) { const p = e.at(c.offset || [0, 0, 0]);
  if (c.shape === "sphere") return [p[0] - c.r, p[1] - c.r, p[2] - c.r, p[0] + c.r, p[1] + c.r, p[2] + c.r];
  if (c.shape === "mask") { const w = c.art.w * c.px, h = c.art.h * c.px; return [p[0] - w / 2, p[1], p[2] - (c.depth || 0.5), p[0] + w / 2, p[1] + h, p[2] + (c.depth || 0.5)]; }
  const [w, h, d] = c.size || [1, 1, 1]; return [p[0] - w / 2, p[1], p[2] - d / 2, p[0] + w / 2, p[1] + h, p[2] + d / 2]; }   // (a box stands on its place: x and z centred, y up from the foot)
function colliderHits(e, c, b) { const B = boxOf(e, c); if (!hit(B, b)) return false;
  if (c.shape === "sphere") { const p = e.at(c.offset || [0, 0, 0]), q = [0, 1, 2].map((k) => Math.max(b[k], Math.min(p[k], b[k + 3]))); return Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < c.r; }
  if (c.shape === "mask") { const a = c.art, px = c.px; // the picture's own pixels (its alpha), the box's span of them
    const i0 = Math.max(0, Math.floor((b[0] - B[0]) / px)), i1 = Math.min(a.w - 1, Math.floor((b[3] - B[0] - EPS) / px)), j0 = Math.max(0, Math.floor((B[4] - b[4]) / px)), j1 = Math.min(a.h - 1, Math.floor((B[4] - b[1] - EPS) / px));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (a.rgba[(j * a.w + i) * 4 + 3] >= 128) return true; return false; }
  return true; }

class CollisionWorld {
  constructor(scene) { this.scene = scene; this.sources = []; }
  add(src) { this.sources.push(src); return src; }
  /* what overlaps a box: the sources, and the scene's solid colliders (but the one asking) */
  overlaps(b, except = null) { const out = [];
    for (const s of this.sources) if (s.overlaps(b)) out.push(s);
    if (this.scene) for (const e of this.scene.query("collider")) if (e !== except && colliderHits(e, e.comps.collider, b)) out.push(e);
    return out; }
  solidAt(b, except) { for (const s of this.sources) if (s.overlaps(b)) return true; if (this.scene) for (const e of this.scene.query("collider")) { if (e === except) continue; const c = e.comps.collider; if (c.trigger || c.solid === false) continue; if (colliderHits(e, c, b)) return true; } return false; }
  /* the first solid a ray meets: its distance, point, facing, and what it was */
  ray(o, d, max = 100, except = null) { const l = Math.hypot(...d), u = d.map((v) => v / l); let best = null;
    for (const s of this.sources) { const r = s.ray(o, u, max); if (r && (!best || r.t < best.t)) best = Object.assign(r, { what: s }); }
    if (this.scene) for (const e of this.scene.query("collider")) { if (e === except) continue; const c = e.comps.collider; if (c.trigger) continue; const r = rayBox(o, u, boxOf(e, c), max); if (r && (!best || r.t < best.t)) best = Object.assign(r, { what: e }); }
    if (best) best.point = o.map((v, k) => v + u[k] * best.t); return best; }
}
PX.CollisionWorld = CollisionWorld; PX.rayBox = rayBox; PX.boxHit = hit;
const worldOf = (S) => S.collision || (S.collision = new CollisionWorld(S));

/* a box moved along one axis by whole steps, stopped before the first that would overlap: returns how far it went */
function moveAxis(W, e, size, k, amount, step) { let moved = 0; const sgn = Math.sign(amount); let rest = Math.abs(amount);
  const box = () => { const p = e.pos; return [p[0] - size[0] / 2, p[1], p[2] - size[2] / 2, p[0] + size[0] / 2, p[1] + size[1], p[2] + size[2] / 2]; };
  while (rest > EPS) { const s = Math.min(step, rest), b = box(); b[k] += sgn * s; b[k + 3] += sgn * s;
    if (W.solidAt(b, e)) { let lo = 0, hi = s;   // (the gap closed: halved until flush, so it stops against what stopped it, not a step short)
      for (let i = 0; i < 30 && hi - lo > 1e-9; i++) { const m = (lo + hi) / 2, c = box(); c[k] += sgn * m; c[k + 3] += sgn * m; if (W.solidAt(c, e)) hi = m; else lo = m; }
      e.pos[k] += sgn * lo; moved += sgn * lo; break; }
    e.pos[k] += sgn * s; moved += sgn * s; rest -= s; }
  return moved; }
PX.moveAxis = moveAxis;
PX.defineComponent("collider", { system: "move", defaults: { shape: "box", size: [1, 1, 1], offset: [0, 0, 0], solid: true, trigger: false } });
PX.defineComponent("mover", { system: "move", defaults: { mode: "platformer", size: [0.6, 1.6, 0.6], speed: 5, jump: 9, gravity: 30, maxFall: 20, step: 1 / 15,
    vel: [0, 0, 0], input: { x: 0, y: 0, jump: false }, ground: false, coyote: 0.1, buffer: 0.1, cut: 0.5 },
  update(c, e, dt, S) { const W = worldOf(S), sz = c.size, inp = c.input;
    if (c.mode === "topdown") { const l = Math.hypot(inp.x, inp.y) || 1, k = Math.min(1, Math.hypot(inp.x, inp.y));
      const dx = inp.x / l * k * c.speed * dt, dz = inp.y / l * k * c.speed * dt;
      const mx = moveAxis(W, e, sz, 0, dx, c.step), mz = moveAxis(W, e, sz, 2, dz, c.step); c.wall = Math.abs(mx - dx) > EPS || Math.abs(mz - dz) > EPS; return; }
    // the platformer: coyote time and the buffered jump are clocks; a jump let go early is cut
    c.sinceGround = c.ground ? 0 : (c.sinceGround ?? 1) + dt; c.sinceAsk = inp.jump && !c.held ? 0 : (c.sinceAsk ?? 1) + dt; c.held = inp.jump;
    if (c.sinceAsk <= c.buffer && c.sinceGround <= c.coyote && !c.jumping) { c.vel[1] = c.jump; c.jumping = true; c.sinceGround = 1; c.sinceAsk = 1; }
    if (c.jumping && !inp.jump && c.vel[1] > 0) { c.vel[1] *= c.cut; c.jumping = false; }
    c.vel[0] = inp.x * c.speed; c.vel[1] = Math.max(-c.maxFall, c.vel[1] - c.gravity * dt);
    const want = c.vel[0] * dt, gx = moveAxis(W, e, sz, 0, want, c.step); c.wall = Math.abs(gx - want) > EPS;
    const wy = c.vel[1] * dt, gy = moveAxis(W, e, sz, 1, wy, c.step);
    if (Math.abs(gy - wy) > EPS) { if (c.vel[1] < 0) c.jumping = false; c.vel[1] = 0; }
    // on the ground: a step below is solid (asked every frame, so walking off a ledge is known at once)
    const p = e.pos, below = [p[0] - sz[0] / 2, p[1] - c.step, p[2] - sz[2] / 2, p[0] + sz[0] / 2, p[1], p[2] + sz[2] / 2]; c.ground = c.vel[1] <= 0 && W.solidAt(below, e);
    if (c.ground) c.jumping = false; } });
PX.defineComponent("body", { system: "move", defaults: { size: [0.3, 0.3, 0.3], vel: [0, 0, 0], gravity: 20, bounce: 0.4, friction: 0.8, step: 1 / 30, rest: false },
  update(c, e, dt, S) { if (c.rest) return; const W = worldOf(S); c.vel[1] -= c.gravity * dt;
    if (c.material != null && c._m !== c.material && PX.material) { const M = PX.material(PX.matId(c.material)); c.bounce = M.bounce; c.friction = 1 - M.friction * 0.35; c._m = c.material; }   // (its material's: materials.js - friction there a coefficient, here the speed a bounce keeps along the ground)
    for (const k of [0, 1, 2]) { const want = c.vel[k] * dt, got = moveAxis(W, e, c.size, k, want, c.step);
      if (Math.abs(got - want) > EPS) { c.hitSpeed = Math.max(c.hitSpeed || 0, Math.abs(c.vel[k])); c.vel[k] = -c.vel[k] * c.bounce;   // (hitSpeed: the hardest strike since it was last read - reactions.js breaks on it)
        if (k === 1) { c.vel[0] *= c.friction; c.vel[2] *= c.friction; } } }
    if (Math.hypot(...c.vel) < 0.15 && W.solidAt([e.pos[0] - c.size[0] / 2, e.pos[1] - c.step, e.pos[2] - c.size[2] / 2, e.pos[0] + c.size[0] / 2, e.pos[1], e.pos[2] + c.size[2] / 2], e)) { c.vel = [0, 0, 0]; c.rest = true; } } });
/* triggers: after things have moved, each trigger's overlaps against every mover and body; entering and leaving told once */
PX.triggersUpdate = function (S) { const W = worldOf(S);
  for (const t of S.query("collider")) { const c = t.comps.collider; if (!c.trigger) continue; const B = boxOf(t, c), now = new Set(), was = c._inside || new Set();   // (_inside: who is in it now - the frame's, not saved)
    for (const e of S.query("mover").concat(S.query("body"))) { const m = e.comps.mover || e.comps.body, sz = m.size, p = e.pos, b = [p[0] - sz[0] / 2, p[1], p[2] - sz[2] / 2, p[0] + sz[0] / 2, p[1] + sz[1], p[2] + sz[2] / 2]; if (hit(B, b) && colliderHits(t, c, b)) now.add(e); }
    for (const e of now) if (!was.has(e) && c.on) c.on("enter", e, t); for (const e of was) if (!now.has(e) && c.on) c.on("exit", e, t); c._inside = now; } };
PX.AFTER_SYSTEMS.push((S) => { const c = S.byType.get("collider"); if (c && c.size) PX.triggersUpdate(S); });   // (after every system: the movers have moved)
})(typeof self !== "undefined" ? self : this);
