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
 *   e.add("mover", { mode: "platformer" | "topdown", size: [w, h, d], step, input: { x, y, jump, down, dash }, ...feel })
 *     whole steps a move (Maddy Thorson's actors and solids, Celeste / TowerFall: the box moved a step at a time along each
 *     axis, the step that would overlap closed to flush - never inside a solid, never a gap). The platformer's feel is
 *     PX.MOVER_FEEL's numbers (below): run accel / turn / decel and air control, a jump by speed and gravity
 *     (PX.jumpFrom(height, timeToTop) gives both), more gravity falling and after a let-go, half at the top while held,
 *     a held rise, coyote time, a buffered jump, corner correction, fast fall, wall slide and wall jump, air jumps, a dash,
 *     climbing (climb: its speed; climbable(box, side) which walls hold; input y up and down - pushing into a wall grabs it,
 *     up and down climb it, over the top it steps onto the lip, jump leaves), and stepping up (stepUp: the highest step
 *     walked or hopped onto without a climb - a stair, a kerb, a ledge the feet nearly clear; 0, the default, none).
 *     c.ground, c.wall, c.sliding, c.climbing (the wall's side or 0), c.face tell its state; c.events this step's "jump"
 *     "walljump" "airjump" "dash" "land" "corner" "grab" "mantle" "stepup"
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
/* The platformer's feel (ENGINE.md "Movement"): what well-made platformers do, as numbers - Celeste's source (Maddy Thorson
 * and Noel Berry, NoelFB/Celeste Player.cs: run accel and reduce, AirMult, half gravity at the apex while jump is held,
 * VarJumpTime, fast fall, wall slide and the wall jump's forced move, upward corner correction), Kyle Pittman's "Building a
 * Better Jump" (GDC 2016: a jump set by its height and time to the top, more gravity coming down and when let go early),
 * GMTK's Platformer Toolkit (acceleration, deceleration and turn speed apart, air control). Physical units: m, m/s, m/s^2. */
PX.MOVER_FEEL = { speed: 5, accel: 80, decel: 100, turn: 160, air: 0.65, jump: 9, gravity: 30, fall: 1.5, cutGravity: 3, hold: 0,
  hang: 0.5, hangBelow: 2, maxFall: 20, fastFall: 0, coyote: 0.1, buffer: 0.1, corner: 0.25, wallSlide: 0, wallJump: [0, 0], wallLock: 0.16,
  wallReach: 0.2, airJumps: 0, airJump: 0, dash: 0, dashTime: 0.15, dashCooldown: 0.2, dashes: 1, climb: 0, climbable: null, stepUp: 0 };
/* a jump set by how high and how long to the top (Pittman): the launch speed and the gravity that give it */
PX.jumpFrom = (height, apex) => ({ jump: 2 * height / apex, gravity: 2 * height / (apex * apex) });
const approach = (v, to, by) => v < to ? Math.min(to, v + by) : Math.max(to, v - by);
PX.defineComponent("mover", { system: "move", defaults: Object.assign({ mode: "platformer", size: [0.6, 1.6, 0.6], step: 1 / 15,
    vel: [0, 0, 0], input: { x: 0, y: 0, jump: false, down: false, dash: false }, ground: false, wall: false, face: 1, events: [] }, PX.MOVER_FEEL),
  update(c, e, dt, S) { const W = worldOf(S), sz = c.size, inp = c.input;
    if (c.mode === "topdown") { const l = Math.hypot(inp.x, inp.y) || 1, k = Math.min(1, Math.hypot(inp.x, inp.y));
      const dx = inp.x / l * k * c.speed * dt, dz = inp.y / l * k * c.speed * dt;
      const mx = moveAxis(W, e, sz, 0, dx, c.step), mz = moveAxis(W, e, sz, 2, dz, c.step); c.wall = Math.abs(mx - dx) > EPS || Math.abs(mz - dz) > EPS; return; }
    platformer(c, e, dt, W); } });
/* is there a wall on side s (+1 right, -1 left) within reach of the box's side */
function wallOn(W, e, sz, s, reach) { const p = e.pos, x = s > 0 ? p[0] + sz[0] / 2 : p[0] - sz[0] / 2 - reach;
  return W.solidAt([x, p[1] + 0.1, p[2] - sz[2] / 2, x + reach, p[1] + sz[1] - 0.1, p[2] + sz[2] / 2], e); }
/* the platformer: every clock and rule above, then the move (whole steps, moveAxis) by the step's mean velocity - exact
 * for steady gravity, so the jump is as high at 30 fps as at 120 */
function platformer(c, e, dt, W) { const sz = c.size, inp = c.input, ev = (c.events = []), v = c.vel;
  let x = Math.max(-1, Math.min(1, inp.x || 0));
  // the clocks: since on the ground, since jump was pressed (the buffer), the wall jump's forced move, the dash
  c.sinceGround = c.ground ? 0 : (c.sinceGround ?? 1) + dt; c.sinceAsk = inp.jump && !c.held ? 0 : (c.sinceAsk ?? 1) + dt; c.held = !!inp.jump;
  const dashAsk = inp.dash && !c.dashHeld; c.dashHeld = !!inp.dash;
  c.lock = Math.max(0, (c.lock || 0) - dt); c.holdLeft = Math.max(0, (c.holdLeft || 0) - dt); c.dashLeft = Math.max(0, (c.dashLeft || 0) - dt); c.dashWait = Math.max(0, (c.dashWait || 0) - dt);
  if (c.ground) { c.airLeft = c.airJumps; c.dashesLeft = c.dashes; }
  if (c.lock > 0) x = c.lockDir;
  if (x) c.face = Math.sign(x);
  // stepping up: walking (or hopping) into something no higher than stepUp above the feet lifts onto it, before a climb
  // could grab it as a wall (the step up a stair; the ledge a jump nearly cleared)
  if (c.stepUp > 0 && x && !c.climbing && stepUp(c, e, W, Math.sign(x))) { ev.push("stepup"); if (v[1] < 0) v[1] = 0; }
  const wallL = !c.ground && wallOn(W, e, sz, -1, c.wallReach), wallR = !c.ground && wallOn(W, e, sz, 1, c.wallReach);
  // climbing (climb > 0: its speed up and down): pushing into a wall that can be climbed (climbable(box), none = every
  // wall) holds on; on it, up and down move, no gravity; at the top it steps over the lip (a mantle); jump leaves it
  if (c.climb > 0 && climbing(c, e, dt, W, x, inp, ev)) return;
  if ((wallL || wallR) && c.wallJump[0]) { c.airLeft = c.airJumps; c.dashesLeft = c.dashes; }   // (a wall you can jump from is a place to stand: the air's jumps and dashes back)
  // jumping: from the ground (or coyote time), else off a wall, else in the air - each from a press up to `buffer` old
  if (c.sinceAsk <= c.buffer && c.dashLeft <= 0) {
    if (c.sinceGround <= c.coyote && !c.jumping) { v[1] = c.jump; ev.push("jump"); }
    else if ((wallL || wallR) && c.wallJump[0]) { const s = wallR ? -1 : 1; v[0] = s * c.wallJump[0]; v[1] = c.wallJump[1]; c.lock = c.wallLock; c.lockDir = s; c.face = s; x = s; ev.push("walljump"); }
    else if (!c.ground && c.airLeft > 0) { v[1] = c.airJump || c.jump; c.airLeft--; ev.push("airjump"); }
    if (ev.length) { c.jumping = true; c.cutting = false; c.holdLeft = c.hold; c.sinceGround = 1; c.sinceAsk = 1; } }
  // let go while rising: the rise held ends, more gravity (Pittman's short hop)
  if (c.jumping && !inp.jump && v[1] > 0) { c.cutting = true; c.holdLeft = 0; }
  // the dash: straight along the facing, no gravity, at its end back to running speed (Celeste's EndDashSpeed)
  if (dashAsk && c.dash && c.dashWait <= 0 && (c.dashesLeft ?? c.dashes) > 0) { c.dashLeft = c.dashTime; c.dashWait = c.dashTime + c.dashCooldown; c.dashDir = c.face; c.dashesLeft = (c.dashesLeft ?? c.dashes) - 1; c.jumping = false; ev.push("dash"); }
  const v0 = v.slice();
  if (c.dashLeft > 0) { v[0] = c.dashDir * c.dash; v[1] = 0; if (c.dashLeft - dt <= 0) v[0] = c.dashDir * c.speed; }
  else {
    // running: toward the stick's speed - accel, turn when against the way it goes, decel when let go or above the top speed
    const to = x * c.speed, k = c.ground ? 1 : c.air;
    const a = !x ? c.decel : v[0] && Math.sign(v[0]) !== Math.sign(x) ? c.turn : Math.abs(v[0]) > c.speed && Math.sign(v[0]) === Math.sign(x) ? c.decel : c.accel;
    v[0] = approach(v[0], to, a * k * dt);
    // falling: gravity, more coming down and after a let-go, half near the top while held; a cap, higher when down is held
    if (!c.ground || v[1] > 0) { let g = c.gravity;
      if (v[1] < 0) g *= c.fall; else if (c.cutting) g *= c.cutGravity;
      if (Math.abs(v[1]) < c.hangBelow && inp.jump && c.jumping) g = c.gravity * c.hang;
      if (c.holdLeft > 0 && inp.jump) g = 0;
      let cap = c.fastFall && inp.down ? c.fastFall : c.maxFall;
      if (c.wallSlide && v[1] < 0 && (x > 0 && wallOn(W, e, sz, 1, c.step) || x < 0 && wallOn(W, e, sz, -1, c.step))) { cap = c.wallSlide; c.sliding = true; } else c.sliding = false;
      v[1] = v[1] < -cap ? approach(v[1], -cap, c.gravity * 2 * dt) : Math.max(-cap, v[1] - g * dt); } }   // (faster than the cap - a wall met, down let go: eased back to it)
  // the move: the step's mean velocity; a head that meets a ceiling's corner slides past it (Celeste's corner correction)
  const want = (v0[0] + v[0]) / 2 * dt, gx = moveAxis(W, e, sz, 0, want, c.step); c.wall = Math.abs(gx - want) > EPS; if (c.wall) v[0] = 0;
  const wy = c.dashLeft > 0 ? 0 : (v0[1] + v[1]) / 2 * dt; let gy = moveAxis(W, e, sz, 1, wy, c.step);
  if (wy > 0 && gy < wy - EPS && c.corner > 0) { const n = Math.ceil(c.corner / c.step);
    for (let i = 1; i <= n; i++) { let done = false; for (const s of x ? [Math.sign(x), -Math.sign(x)] : [1, -1]) { const p = e.pos, d = s * i * c.step, b = [p[0] - sz[0] / 2 + d, p[1] + c.step, p[2] - sz[2] / 2, p[0] + sz[0] / 2 + d, p[1] + sz[1] + c.step, p[2] + sz[2] / 2];
        if (!W.solidAt(b, e) && Math.abs(moveAxis(W, e, sz, 0, d, c.step) - d) < EPS) { gy += moveAxis(W, e, sz, 1, wy - gy, c.step); done = true; ev.push("corner"); break; } } if (done) break; } }
  if (Math.abs(gy - wy) > EPS) { if (v[1] < 0) c.jumping = false; if (v[1] > 0) c.holdLeft = 0; v[1] = 0; }
  // on the ground: a step below is solid (asked every frame, so walking off a ledge is known at once)
  const p = e.pos, below = [p[0] - sz[0] / 2, p[1] - c.step, p[2] - sz[2] / 2, p[0] + sz[0] / 2, p[1], p[2] + sz[2] / 2], was = c.ground;
  c.ground = v[1] <= 0 && W.solidAt(below, e);
  if (c.ground) { if (!was) { c.landSpeed = -v0[1]; ev.push("land"); } c.jumping = false; c.cutting = false; c.sliding = false; } }
/* the step up: blocked a step along s, but free lifted by some h <= stepUp (and free straight above, so it never passes
 * through a ceiling) - lifted by the least such h; true when it lifted */
function stepUp(c, e, W, s) { const sz = c.size, p = e.pos, box = (dx, h) => [p[0] - sz[0] / 2 + dx, p[1] + h + EPS, p[2] - sz[2] / 2, p[0] + sz[0] / 2 + dx, p[1] + sz[1] + h, p[2] + sz[2] / 2];
  const d = s * c.step; if (!W.solidAt(box(d, 0), e)) return false;
  for (let h = c.step; h <= c.stepUp + EPS; h += c.step) if (!W.solidAt(box(0, h), e) && !W.solidAt(box(d, h), e)) { p[1] += h; return true; }
  return false; }
/* the climb: true when it moved the mover this step (the rest of the platformer skipped) */
function climbing(c, e, dt, W, x, inp, ev) { const sz = c.size, p = e.pos, v = c.vel, y = Math.max(-1, Math.min(1, inp.y || 0));
  const probe = (s) => { const X = s > 0 ? p[0] + sz[0] / 2 : p[0] - sz[0] / 2 - c.step; return [X, p[1] + 0.05, p[2] - sz[2] / 2, X + c.step, p[1] + sz[1] - 0.05, p[2] + sz[2] / 2]; };
  const can = (s) => { const b = probe(s); return W.solidAt(b, e) && (!c.climbable || c.climbable(b, s)); };
  const press = inp.jump && !c.climbHeld; c.climbHeld = !!inp.jump;
  if (!c.climbing) { const s = Math.sign(x); if (!s || !can(s) || (c.ground && y <= 0) || c.lock > 0) return false;   // (on the ground it takes up to grab: walking into a wall stays walking)
    c.climbing = s; c.jumping = false; c.cutting = false; v[0] = 0; v[1] = 0; ev.push("grab"); }
  const s = c.climbing; c.face = s; c.airLeft = c.airJumps; c.dashesLeft = c.dashes;
  if (press) { c.climbing = 0; const away = Math.sign(x) === -s;   // jump: off and away (a wall jump if it has one), else a hop up the wall
    v[0] = -s * (c.wallJump[0] || c.speed * 0.6); v[1] = c.wallJump[1] || c.jump * 0.8; c.lock = away ? 0 : c.wallLock; c.lockDir = -s; c.face = -s;
    c.jumping = true; c.holdLeft = c.hold; c.sinceGround = 1; c.sinceAsk = 1; ev.push("walljump"); return false; }
  if (Math.sign(x) === -s && !y) { c.climbing = 0; return false; }   // (pushed away: let go)
  const want = y * c.climb * dt, got = moveAxis(W, e, sz, 1, want, c.step); v[0] = 0; v[1] = y * c.climb;
  if (y < 0 && Math.abs(got - want) > EPS) { c.climbing = 0; c.ground = true; v[1] = 0; ev.push("land"); return true; }   // (down onto the ground)
  if (!can(s)) { c.climbing = 0;   // over the top: step onto the lip, else (the wall ended below) let go
    if (y > 0) { const lift = moveAxis(W, e, sz, 1, c.step * 2, c.step); moveAxis(W, e, sz, 0, s * sz[0] * 0.75, c.step); v[1] = 0; if (lift > 0) ev.push("mantle"); } }
  c.ground = false; c.sliding = false; return true; }
PX.platformerStep = platformer;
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
