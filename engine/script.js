/* Scripting and hot reload (TODO H9; ENGINE.md "Scripts"): a project's game logic as small modules on entities, loaded
 * from its own files and loaded again when a file changes, the world going on as it was.
 *
 * A script is a module defined by name: `define("door", { state: () => ({ open: false }), start(e, s, api), update(e,
 * dt, s, api), on(event, e, s, data, api), reload(e, s, api) })`. An entity carries it as a component: e.add("script",
 * { name: "door" }) - the component keeps the state (s: plain data, saved with the scene), the code is looked up by name
 * every frame, so a file loaded again changes what the thing does and not what it is: the door stays open, the coins
 * counted stay counted (as Unity's and Godot's hot reload keep a scene's data). reload, if a script has one, runs once on
 * each thing using it after a change (to move old state to a new shape).
 * A scripted thing's trigger (collide.js) calls its script's on("enter" | "exit", e, s, other, api) - through the
 * script found by name each time, so it too takes new code.
 * Scripts see the engine through api, never its names (a project's code never touches the core): api.scene, api.spawn(
 * prefab, o), api.find(name), api.emit(event, data, to?), api.ray(o, d, max), api.overlaps(box), api.tween(e, path, to,
 * secs, ease), api.play(e, clip), api.input (the project's), api.t (seconds), api.log(...). Check 51 holds that a script
 * file names no PX.
 *   const host = new PX.ScriptHost(scene, { base, input }); await host.load(["door.js", ...]); host.watch(1000)
 *   a script file:  define("name", { ... });   (evaluated with define and api in scope: nothing else of the engine) */
(function (G) {
"use strict";
const PX = G.PX;
PX.SCRIPTS = PX.SCRIPTS || {};
PX.defineScript = (name, def) => { PX.SCRIPTS[name] = def; return def; };
/* the api a script is given: the engine through a few doors */
PX.scriptApi = function (S, o = {}) { const api = S.api || (S.api = {});
  return Object.assign(api, { scene: S, t: S.t, input: o.input || api.input || {}, log: (...a) => (api.logs = api.logs || []).push(a.join(" ")),
    spawn: (p, opts) => S.spawn(p, opts), find: (n) => S.find(n), create: (n, opts) => S.create(n, opts),
    emit: (ev, data, to = null) => PX.emitEvent(S, ev, data, to), ray: (oo, d, max) => S.collision && S.collision.ray(oo, d, max), overlaps: (b) => (S.collision ? S.collision.overlaps(b) : []),
    tween: (e, path, to, secs, how) => PX.tween(e, path, to, secs, how), play: (e, clip) => PX.play(e, clip) }); };
/* an event to every script (or to one thing's): their on(event, ...) */
PX.emitEvent = function (S, ev, data, to = null) { for (const e of to ? [to] : S.query("script")) { const c = e.comps.script; if (!c) continue; const d = PX.SCRIPTS[c.name]; if (d && d.on) d.on(ev, e, c.state, data, S.api || PX.scriptApi(S)); } };
PX.defineComponent("script", { system: "script", defaults: { name: null, state: null },
  start(c, e, S) { const d = PX.SCRIPTS[c.name]; if (!d) return;   // (its file not loaded yet: started on the first frame it is there)
    if (!c.state) c.state = d.state ? d.state(e) : {}; c.v = d._v; if (d.start) d.start(e, c.state, PX.scriptApi(S)); c.started = true; },
  update(c, e, dt, S) { const d = PX.SCRIPTS[c.name]; if (!d) return; const api = PX.scriptApi(S);
    if (!c.started) { if (!c.state) c.state = d.state ? d.state(e) : {}; c.v = d._v; if (d.start) d.start(e, c.state, api); c.started = true; }
    if (c.v !== d._v) { c.v = d._v; if (d.reload) d.reload(e, c.state, api); }   // (its code was loaded again: the state goes on)
    const col = e.comps.collider; if (col && col.trigger && !col._script) { col._script = true;   // its trigger's enter and exit to its script's on(), looked up each time (a closure made by
      col.on = (ev, who) => { const dd = PX.SCRIPTS[c.name]; if (dd && dd.on) dd.on(ev, e, c.state, who, PX.scriptApi(S)); }; }   // old code would keep running the old code after a reload)
    if (d.update) d.update(e, dt, c.state, api); },
  save: (c) => ({ name: c.name, state: c.state }) });

/* Script files: each fetched as text and run with define and api in scope (and nothing else of the engine), its
 * definitions taking their names' places; watched - a file whose text changed run again, its scripts' version up */
let V = 1;
class ScriptHost {
  constructor(scene, o = {}) { this.S = scene; this.base = o.base || ""; this.files = new Map(); this.timer = null; this.errors = []; PX.scriptApi(scene, o); }
  run(name, text) { const defs = [], define = (n, def) => { def._v = V++; def._file = name; PX.defineScript(n, def); defs.push(n); };
    try { new Function("define", "api", '"use strict";\n' + text + "\n//# sourceURL=" + this.base + name)(define, this.S.api); this.errors = this.errors.filter((e) => e.file !== name); }
    catch (e) { this.errors.push({ file: name, msg: e.message }); console.warn("script " + name + ": " + e.message); }   // (a broken file leaves the last good one running)
    return defs; }
  async load(names) { for (const n of [].concat(names)) { const text = await (await fetch(this.base + n, { cache: "no-store" })).text(); this.files.set(n, text); this.run(n, text); } return this; }
  async check() { let n = 0; for (const [name, old] of this.files) { const text = await (await fetch(this.base + name, { cache: "no-store" })).text(); if (text === old) continue; this.files.set(name, text); this.run(name, text); n++; } return n; }
  watch(ms = 1000) { this.stop(); const tick = async () => { try { await this.check(); } catch (e) { console.warn("scripts: " + e.message); } this.timer = setTimeout(tick, ms); }; this.timer = setTimeout(tick, ms); }
  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; }
}
PX.ScriptHost = ScriptHost;
})(typeof self !== "undefined" ? self : this);
