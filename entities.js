/* Entities (TODO H4; ENGINE.md decision 4): a thing in the world is a place (a transform, with a parent) and its
 * components - plain objects, each of a type the engine or a project defines - run by systems in one order each frame.
 * Unity's GameObject and components, Godot's tree of nodes, not a data-oriented ECS: a scene holds thousands of things,
 * not millions, and plain objects read well (the hot paths - particles, the light's list - keep their own arrays).
 *
 *   const S = new PX.Scene()
 *   const e = S.create("walker", { pos: [x, y, z], yaw, scale, parent, tags: ["npc"] })   (world metres: x across, y up,
 *             z toward the eye at yaw 0 - the world's axes, as the camera's)
 *   e.add("light", { col: [1, 0.8, 0.5], reach: 6, at: [0, 1.2, 0.3] }) -> the component (c.e is its entity)
 *   e.get(type) / e.has(type) / e.remove(type) / e.attach(child) / e.world() -> { pos, yaw, scale } / e.at(local)
 *   S.query("light", "sprite") -> the entities with all of those components
 *   S.update(dt)      the systems, in order: PX.SYSTEMS - "input", "script", "animation", "move", "simulate", "gather";
 *                     each component type runs in its own (PX.defineComponent's system); destroyed things leave after
 *   S.gather() -> { lights: [[x, y, z, reach, r, g, b, strength]], ... }   the frame's lists, from the components
 *   PX.defineComponent(type, { system, defaults, start(c, e, S), update(c, e, dt, S), end(c, e, S), save(c) -> data })
 *   PX.prefab(name, { pos, tags, components: { type: data }, children: [prefab defs or names] }); S.spawn(name, overrides)
 *   S.toJSON() / S.load(json)   the scene as data (components saved by their save(), or their own fields not functions)
 * The types the engine gives: light (a point of light in the world: the stage's lights), sprite (a
 * drawing that stands in the world: draw(g, x, y, LS, stage) in a layer of the side view, or a picture), emitter (where
 * particles come from), sound (a source: data only - no audio engine yet), tag-like ones a project adds. Collider,
 * animation and script are given by their own files (collide.js, anim.js, script.js). */
(function (G) {
"use strict";
const PX = G.PX;
const D2R = Math.PI / 180;
/* a deep copy that keeps functions (a prefab's sprite draws itself) */
const copy = (v) => Array.isArray(v) ? v.map(copy) : v && typeof v === "object" && v.constructor === Object ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v;
PX.SYSTEMS = ["input", "script", "animation", "move", "simulate", "gather"];
PX.AFTER_SYSTEMS = PX.AFTER_SYSTEMS || [];   // (what runs over the whole scene after every system, each given it: collide.js's triggers)
PX.COMPONENTS = PX.COMPONENTS || {};
PX.defineComponent = function (type, def = {}) { PX.COMPONENTS[type] = Object.assign({ system: "simulate", defaults: {} }, def); return PX.COMPONENTS[type]; };
PX.PREFABS = PX.PREFABS || {};
PX.prefab = function (name, def) { PX.PREFABS[name] = def; return def; };

let NEXT = 1;
class Entity {
  constructor(scene, name, o = {}) {
    this.id = o.id || NEXT++; if (this.id >= NEXT) NEXT = this.id + 1;
    this.scene = scene; this.name = name || "thing"; this.parent = null; this.children = []; this.comps = {}; this.alive = true;
    this.pos = (o.pos || [0, 0, 0]).slice(); this.yaw = o.yaw || 0; this.scale = o.scale ?? 1; this.tags = new Set(o.tags || []); this.prefab = o.prefab || null;
    if (o.parent) o.parent.attach(this);
  }
  add(type, data = {}) { const def = PX.COMPONENTS[type] || { system: "simulate", defaults: {} };
    const c = Object.assign({}, copy(def.defaults || {}), copy(data), { type, e: this });
    this.comps[type] = c; this.scene && this.scene.index(this, type, true); if (def.start && this.scene && this.scene.started) def.start(c, this, this.scene); else if (def.start) c._start = true; return c; }
  get(type) { return this.comps[type] || null; }
  has(type) { return !!this.comps[type]; }
  remove(type) { const c = this.comps[type]; if (!c) return; const def = PX.COMPONENTS[type]; if (def && def.end) def.end(c, this, this.scene); delete this.comps[type]; this.scene && this.scene.index(this, type, false); }
  attach(child) { if (child.parent) child.detach(); child.parent = this; this.children.push(child); return child; }
  detach() { if (!this.parent) return; const p = this.parent; p.children = p.children.filter((c) => c !== this); this.parent = null; }
  /* where it is in the world: its parent's place, turned by the parent's yaw and scaled, plus its own */
  world() { if (!this.parent) return { pos: this.pos.slice(), yaw: this.yaw, scale: this.scale };
    const P = this.parent.world(); return { pos: P.pos.map((v, i) => v + rot(this.pos, P.yaw)[i] * P.scale), yaw: P.yaw + this.yaw, scale: P.scale * this.scale }; }
  /* a point given in its own frame, in the world's */
  at(local = [0, 0, 0]) { const W = this.world(), r = rot(local, W.yaw); return W.pos.map((v, i) => v + r[i] * W.scale); }
  destroy() { this.scene.destroy(this); }
}
/* turned about the vertical by yaw (degrees), as the camera turns (camera3d.js: yaw 0 looks along -z) */
const rot = (p, yaw) => { const a = yaw * D2R, c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]; };

class Scene {
  constructor() { this.ents = []; this.byId = new Map(); this.byType = new Map(); this.doomed = []; this.t = 0; this.started = false; }
  get n() { return this.ents.length; }
  index(e, type, on) { let s = this.byType.get(type); if (!s) this.byType.set(type, (s = new Set())); if (on) s.add(e); else s.delete(e); }
  create(name, o = {}) { const e = new Entity(this, name, o); this.ents.push(e); this.byId.set(e.id, e);
    for (const [type, data] of Object.entries(o.components || {})) e.add(type, data); return e; }
  /* a prefab made a thing (and its children), its fields overridden by o's */
  spawn(name, o = {}) { const def = typeof name === "string" ? PX.PREFABS[name] : name; if (!def) throw new Error("no prefab " + name);
    const comps = copy(def.components || {}); for (const [k, v] of Object.entries(o.components || {})) comps[k] = Object.assign(comps[k] || {}, v);
    const e = this.create(o.name || def.name || (typeof name === "string" ? name : "thing"), Object.assign({}, def, o, { components: comps, prefab: typeof name === "string" ? name : null }));
    for (const ch of def.children || []) this.spawn(typeof ch === "string" ? ch : ch.prefab || ch, Object.assign({}, typeof ch === "object" && ch.prefab ? ch : {}, { parent: e }));   // (a name, a def, or { prefab, overrides })
    return e; }
  find(name) { return this.ents.find((e) => e.name === name && e.alive) || null; }
  query(...types) { if (!types.length) return this.ents.filter((e) => e.alive); const sets = types.map((t) => this.byType.get(t) || new Set());
    sets.sort((a, b) => a.size - b.size); return [...sets[0]].filter((e) => e.alive && sets.every((s) => s.has(e))); }
  destroy(e) { if (!e.alive) return; e.alive = false; this.doomed.push(e); for (const c of e.children) this.destroy(c); }
  /* the systems, in their order; each runs the update of every component of its types; then the destroyed leave */
  update(dt) { this.t += dt;
    if (!this.started) { this.started = true; for (const e of this.ents) for (const c of Object.values(e.comps)) if (c._start) { delete c._start; const d = PX.COMPONENTS[c.type]; d && d.start && d.start(c, e, this); } }
    const prof = this.profile ? (this.prof = {}) : null; let t0 = prof ? performance.now() : 0;   // (scene.profile: the time each system took, this.prof - the editor's overlay)
    for (const sys of PX.SYSTEMS) { for (const [type, def] of Object.entries(PX.COMPONENTS)) { if (def.system !== sys || !def.update) continue;
        for (const e of this.byType.get(type) || []) if (e.alive) def.update(e.comps[type], e, dt, this); }
      if (prof) { const t1 = performance.now(); prof[sys] = t1 - t0; t0 = t1; } }
    for (const f of PX.AFTER_SYSTEMS) f(this); if (prof) prof.after = performance.now() - t0;
    if (this.doomed.length) { for (const e of this.doomed) { for (const t of Object.keys(e.comps)) e.remove(t); e.detach(); this.byId.delete(e.id); }
      const d = new Set(this.doomed); this.ents = this.ents.filter((e) => !d.has(e)); this.doomed = []; }
  }
  /* the frame's lists, gathered from the components (what the picture needs: decision 4's last system) */
  gather() { const lights = [];
    for (const e of this.byType.get("light") || []) { if (!e.alive) continue; const c = e.comps.light; if (c.on === false) continue; const p = e.at(c.at || [0, 0, 0]), k = c.strength ?? 1;
      lights.push([p[0], p[1], p[2], c.reach, c.col[0] * k, c.col[1] * k, c.col[2] * k, k, e]); }
    return { lights }; }
  /* the scene as data: each thing, its place, its parent, its components (their save(), or their own plain fields) */
  toJSON() { return { ents: this.ents.filter((e) => e.alive).map((e) => ({ id: e.id, name: e.name, prefab: e.prefab, pos: e.pos, yaw: e.yaw, scale: e.scale, tags: [...e.tags],
    parent: e.parent ? e.parent.id : null, comps: Object.fromEntries(Object.entries(e.comps).map(([t, c]) => { const d = PX.COMPONENTS[t];
      return [t, d && d.save ? d.save(c) : Object.fromEntries(Object.entries(c).filter(([k, v]) => k !== "e" && k !== "type" && k[0] !== "_" && typeof v !== "function"))]; })) })) }; }
  load(json) { const made = new Map();
    for (const d of json.ents) { const e = this.create(d.name, { id: d.id, pos: d.pos, yaw: d.yaw, scale: d.scale, tags: d.tags, prefab: d.prefab }); made.set(d.id, e);
      const P = d.prefab && PX.PREFABS[d.prefab]; for (const [t, c] of Object.entries(d.comps)) e.add(t, Object.assign({}, P && P.components && P.components[t] ? P.components[t] : {}, c)); }   // (functions come back from the prefab)
    for (const d of json.ents) if (d.parent != null && made.has(d.parent)) made.get(d.parent).attach(made.get(d.id));
    return this; }
}
// the engine's own component types (collider, animation, script: their files)
PX.defineComponent("light", { system: "gather", defaults: { col: [1, 0.85, 0.6], reach: 6, strength: 1, beam: 0, at: [0, 0, 0] } });
PX.defineComponent("sprite", { system: "gather", defaults: { layer: "ground", anchor: [0.5, 1] } });
PX.defineComponent("emitter", { system: "simulate", defaults: { rate: 0, kind: "spark", at: [0, 0, 0] } });
PX.defineComponent("sound", { system: "gather", defaults: { src: null, volume: 1, loop: false } });
PX.defineComponent("velocity", { system: "move", defaults: { v: [0, 0, 0] },   // (plain motion; collide.js's mover replaces it where things collide)
  update(c, e, dt) { for (let i = 0; i < 3; i++) e.pos[i] += c.v[i] * dt; } });
Object.assign(PX, { Entity, Scene });
})(typeof self !== "undefined" ? self : this);
