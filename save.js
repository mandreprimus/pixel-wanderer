/* Saving (TODO H15; ENGINE.md "Saving"): a project's state written and read back - its things (entities.js: every
 * thing, its place, its components' data, its scripts' state), its levels' changes (only what differs from the level's
 * file), its flags, its clock - versioned, checked, and never only one copy.
 *
 *   const SG = new PX.SaveGame({ game: "name", version: 2, migrate: { 1: (d) => d2 }, keep: 5, store })
 *     store: { get(key) -> text | null, set(key, text), remove(key), keys() -> [key] } - the browser's localStorage by
 *       default (PX.memoryStore() for tests and tools)
 *   SG.save(slot, { scene, level, levelFrom, flags, clock, title }) -> meta   the state made data (scene.toJSON, the
 *       level's difference from levelFrom - PX.levelDiff), stamped with the version, the time and a checksum; the slot's
 *       last saves kept behind it (keep: how many - a save is never written over the only copy)
 *   SG.load(slot, { back: 0 }) -> { data, meta }   read, checked (a checksum that does not hold refuses it, saying so),
 *       moved up through each migration from its version to the game's (migrate[n] takes version n to n + 1);
 *       back: 1 the save before it
 *   SG.restore(data, { scene, level, levelFrom }) - the scene emptied and filled from the save (scripts' state and all),
 *       the level set back to its file (levelFrom) and the save's changes laid on (PX.levelPatch) - the game then finds its
 *       own things again by name
 *   SG.list() -> [{ slot, title, time, version, versions }] · SG.remove(slot) · SG.export(slot) -> text · SG.import(slot, text)
 *   PX.levelDiff(from, now) -> { cells: [[layer, i, j, v]], things } · PX.levelPatch(level, diff) */
(function (G) {
"use strict";
const PX = G.PX;
const fnv = (s) => { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16); };
PX.memoryStore = () => { const m = new Map(); return { get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => { m.set(k, String(v)); }, remove: (k) => { m.delete(k); }, keys: () => [...m.keys()], m }; };
const webStore = () => ({ get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v), remove: (k) => localStorage.removeItem(k), keys: () => Object.keys(localStorage) });
/* a level's changes from its file: every cell of a terrain or tile layer that differs, and its things if they differ */
PX.levelDiff = function (from, now) { const A = from.toJSON ? from.toJSON() : from, B = now.toJSON ? now.toJSON() : now, cells = [];
  for (const L of B.layers) { const O = A.layers.find((l) => l.name === L.name); if (!L.data || !O || !O.data) continue; for (let k = 0; k < L.data.length; k++) if (L.data[k] !== O.data[k]) cells.push([L.name, k % B.w, Math.floor(k / B.w), L.data[k]]); }
  const tA = JSON.stringify(A.layers.filter((l) => l.kind === "entities")), tB = JSON.stringify(B.layers.filter((l) => l.kind === "entities"));
  return { cells, things: tA === tB ? null : B.layers.filter((l) => l.kind === "entities") }; };
PX.levelPatch = function (L, diff) { for (const [name, i, j, v] of diff.cells) L.set(name, i, j, v);
  if (diff.things) for (const T of diff.things) { const at = L.layers.findIndex((l) => l.name === T.name); if (at >= 0) L.layers[at] = JSON.parse(JSON.stringify(T)); else L.layers.push(JSON.parse(JSON.stringify(T))); }
  return L; };
class SaveGame {
  constructor(o) { this.game = o.game || "game"; this.version = o.version || 1; this.migrate = o.migrate || {}; this.keep = o.keep ?? 5; this.store = o.store || webStore(); }
  key(slot, n = 0) { return `pxsave:${this.game}:${slot}:${n}`; }
  save(slot, st) { const data = { scene: st.scene ? st.scene.toJSON() : st.sceneData || null, level: st.level && st.levelFrom ? PX.levelDiff(st.levelFrom, st.level) : st.levelDiff || null,
      flags: st.flags || {}, clock: st.clock ?? null };
    const meta = { game: this.game, version: this.version, time: Date.now(), title: st.title || slot }, body = JSON.stringify(data), text = JSON.stringify({ meta, sum: fnv(body), data: body });
    for (let n = this.keep - 1; n > 0; n--) { const prev = this.store.get(this.key(slot, n - 1)); if (prev != null) this.store.set(this.key(slot, n), prev); }   // (the older ones moved back, the oldest let go)
    this.store.set(this.key(slot, 0), text); return meta; }
  load(slot, o = {}) { const text = this.store.get(this.key(slot, o.back || 0)); if (text == null) throw new Error(`no save in "${slot}"` + (o.back ? ` ${o.back} back` : ""));
    let rec; try { rec = JSON.parse(text); } catch (e) { throw new Error(`the save in "${slot}" is not readable (broken)`); }
    if (fnv(rec.data) !== rec.sum) throw new Error(`the save in "${slot}" is damaged (its check does not hold) - load one further back`);
    if (rec.meta.game !== this.game) throw new Error(`the save in "${slot}" is ${rec.meta.game}'s, not ${this.game}'s`);
    if (rec.meta.version > this.version) throw new Error(`the save in "${slot}" is from a newer version (${rec.meta.version})`);
    let data = JSON.parse(rec.data), v = rec.meta.version;
    while (v < this.version) { const m = this.migrate[v]; if (!m) throw new Error(`no way from version ${v} to ${v + 1}`); data = m(data); v++; }
    return { data, meta: Object.assign({}, rec.meta, { version: v, from: rec.meta.version }) }; }
  restore(data, { scene, level, levelFrom }) {
    if (level && levelFrom) { const F = levelFrom.toJSON ? levelFrom.toJSON() : levelFrom;   // (the level as its file had it first, then the save's changes: not laid over today's)
      for (const Ln of level.layers) { const O = F.layers.find((l) => l.name === Ln.name); if (O && O.data && Ln.data) Ln.data.set(O.data); if (O && O.kind === "entities") Ln.things = JSON.parse(JSON.stringify(O.things)); }
      level.autotileAll(); }
    if (scene && data.scene) { for (const e of scene.ents.slice()) scene.destroy(e); scene.update(0); scene.started = false; scene.load(data.scene); }
    if (level && data.level) PX.levelPatch(level, data.level); return { scene, level }; }
  list() { const out = new Map(); const re = new RegExp(`^pxsave:${this.game}:(.*):(\\d+)$`);
    for (const k of this.store.keys()) { const m = k.match(re); if (!m) continue; const e = out.get(m[1]) || { slot: m[1], versions: 0 }; e.versions++;
      if (m[2] === "0") { try { const r = JSON.parse(this.store.get(k)); Object.assign(e, { title: r.meta.title, time: r.meta.time, version: r.meta.version }); } catch (x) { e.title = "(damaged)"; } } out.set(m[1], e); }
    return [...out.values()].sort((a, b) => (b.time || 0) - (a.time || 0)); }
  remove(slot) { for (let n = 0; n < this.keep; n++) this.store.remove(this.key(slot, n)); }
  export(slot) { return this.store.get(this.key(slot)); }
  import(slot, text) { const r = JSON.parse(text); if (fnv(r.data) !== r.sum) throw new Error("that file is damaged"); for (let n = this.keep - 1; n > 0; n--) { const p = this.store.get(this.key(slot, n - 1)); if (p != null) this.store.set(this.key(slot, n), p); } this.store.set(this.key(slot), text); }
}
PX.SaveGame = SaveGame;
})(typeof self !== "undefined" ? self : this);
