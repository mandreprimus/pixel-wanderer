/* The editor (TODO H11; ENGINE.md "The editor"): in the page, over the world as it runs - select a thing, see and change
 * its components, move it, place new ones, paint the level's tiles, save the level; scripts and art go on reloading live
 * (H9, H6) while it is open; a profiler's overlay shows where the frame's time goes.
 *
 * Two parts, so the edits can be checked without a page:
 *   new PX.EditorCore(level, scene)   the edits, each kept for undo, each landing in the level (what is saved) and in the
 *       running scene at once: paint(layer, i, j, terrain) (0 erases; the autotiles and the collision follow), place(prefab,
 *       i, j) (a thing made, and written into the level's things), move(e, pos) (its level place follows), remove(e),
 *       set(e, path, value) (a component's field), undo(), save() -> the level's JSON text; pick(x, y) -> the thing
 *       there (a world point: its collider, mover or a half-metre box)
 *   new PX.Editor(core, { canvas, toWorld(cx, cy) -> [x, y], cell(x, y) -> [i, j], prefabs, terrains, onPause })
 *       the page's: a tool bar (select, paint, erase, place; pause; save; profile), an inspector of the selected thing
 *       (its place and every component's plain fields, editable), the mouse to pick, drag, paint and place; keys - F2
 *       (or `) open and close, Ctrl+Z undo, Delete remove. Saved: a download of the level file, and the browser keeps
 *       the last saved copy (localStorage "pxlevel:" + its name)
 *   PX.profileOverlay(g, prof, x, y)   bars of milliseconds by section (a scene's systems: scene.profile = true; or
 *       any { name: ms } a renderer keeps) */
(function (G) {
"use strict";
const PX = G.PX;
const getP = (o, path) => path.split(".").reduce((a, k) => (a == null ? a : a[k]), o), setP = (o, path, v) => { const ks = path.split("."), last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };

class EditorCore {
  constructor(level, scene, o = {}) { this.L = level; this.S = scene; this.undoes = []; this.sel = null; this.things = level.layers.find((l) => l.kind === "entities") || (level.layers.push({ name: "things", kind: "entities", things: [] }), level.layers[level.layers.length - 1]);
    this.byEnt = new Map(); this.link(); this.onChange = o.onChange || null; }
  /* each thing the level placed, tied to the entity made from it (so moving one moves the other) */
  link() { for (const e of this.S.ents) if (e.levelThing) this.byEnt.set(e, e.levelThing); }   // (level.js spawn ties them)
  cellOf(pos) { return [Math.floor(pos[0] / this.L.tile), this.L.h - 1 - Math.floor(pos[1] / this.L.tile + 1e-6)]; }
  posOf(i, j) { return [(i + 0.5) * this.L.tile, (this.L.h - 1 - j) * this.L.tile, 0]; }
  changed() { if (this.onChange) this.onChange(this); }
  paint(layer, i, j, v) { const L = this.L.layer(layer); if (!L || i < 0 || j < 0 || i >= this.L.w || j >= this.L.h) return false; const was = L.data[j * this.L.w + i]; if (was === v) return false;
    this.L.set(layer, i, j, v); this.undoes.push(() => this.L.set(layer, i, j, was)); this.changed(); return true; }
  place(prefab, i, j) { const t = { prefab, at: [i, j], fields: {} }; this.things.things.push(t); const e = this.S.spawn(prefab, { pos: this.posOf(i, j), name: prefab }); e.fields = {}; e.levelThing = t; this.byEnt.set(e, t);
    this.undoes.push(() => { this.things.things = this.things.things.filter((x) => x !== t); e.destroy(); }); this.changed(); return e; }
  move(e, pos) { const was = e.pos.slice(), t = this.byEnt.get(e), wasAt = t && t.at.slice(); e.pos = pos.slice(); if (t) t.at = [pos[0] / this.L.tile - 0.5, this.L.h - 1 - pos[1] / this.L.tile];
    this.undoes.push(() => { e.pos = was; if (t) t.at = wasAt; }); this.changed(); }
  remove(e) { const t = this.byEnt.get(e); if (t) this.things.things = this.things.things.filter((x) => x !== t); e.destroy(); if (this.sel === e) this.sel = null;
    this.undoes.push(() => { if (t) { this.things.things.push(t); const n = this.S.spawn(t.prefab, { pos: this.posOf(...t.at), name: e.name }); n.fields = t.fields; n.levelThing = t; this.byEnt.set(n, t); } }); this.changed(); }
  set(e, path, v) { const was = getP(e, path); setP(e, path, v); const t = this.byEnt.get(e); if (t && path.startsWith("fields.")) t.fields[path.slice(7)] = v; this.undoes.push(() => setP(e, path, was)); this.changed(); }
  undo() { const f = this.undoes.pop(); if (f) { f(); this.changed(); return true; } return false; }
  save() { return JSON.stringify(this.L.toJSON()); }
  /* the thing at a world point: the nearest whose box (its collider, its mover, else half a metre round its place) holds it */
  pick(x, y) { let best = null, bd = 1e9;
    for (const e of this.S.query()) { const c = e.comps.collider || e.comps.mover || e.comps.body, size = c && (c.size || (c.r ? [c.r * 2, c.r * 2] : null)) || [0.6, 0.6], off = (e.comps.collider && e.comps.collider.offset) || [0, 0, 0];
      const p = e.at(off), x0 = p[0] - size[0] / 2, x1 = p[0] + size[0] / 2, y0 = p[1], y1 = p[1] + size[1];
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) { const d = Math.hypot(x - p[0], y - (y0 + y1) / 2); if (d < bd) { bd = d; best = e; } } }
    return (this.sel = best); }
}
PX.EditorCore = EditorCore;

/* bars of milliseconds by section (a profile: { name: ms }), drawn on a 2D context */
PX.profileOverlay = function (g, prof, x = 4, y = 20) { const ks = Object.keys(prof); if (!ks.length) return; const mx = Math.max(16.7, ...ks.map((k) => prof[k]));
  g.fillStyle = "rgba(8,10,16,0.78)"; g.fillRect(x, y, 120, ks.length * 9 + 4); g.font = "7px monospace";
  ks.forEach((k, i) => { const v = prof[k], yy = y + 3 + i * 9; g.fillStyle = v > 8 ? "#e87050" : v > 3 ? "#e8c050" : "#70c080"; g.fillRect(x + 50, yy + 1, Math.max(1, v / mx * 66), 6);
    g.fillStyle = "#dfe4ee"; g.fillText(k.slice(0, 8), x + 3, yy + 7); g.fillText(v.toFixed(1), x + 31, yy + 7); }); };

/* The page's editor: DOM over the page (it is a tool, not the game's own picture: the game's UI is H12's) */
class Editor {
  constructor(core, o) { this.core = core; this.o = o; this.open = false; this.tool = "select"; this.terrain = 1; this.prefab = (o.prefabs || [])[0]; this.profile = false;
    const css = "position:fixed;z-index:9;font:12px system-ui,sans-serif;color:#e8eaf0;background:rgba(14,16,24,0.9);border:1px solid #3a4054;border-radius:6px;padding:6px;";
    this.bar = document.createElement("div"); this.bar.style.cssText = css + "left:8px;top:8px;display:none;gap:4px;flex-wrap:wrap;max-width:60vw";
    this.ins = document.createElement("div"); this.ins.style.cssText = css + "right:8px;top:8px;width:260px;max-height:80vh;overflow:auto;display:none";
    document.body.append(this.bar, this.ins); this.buildBar();
    addEventListener("keydown", (e) => { if (e.key === "F2" || e.key === "`") { this.toggle(); e.preventDefault(); } if (!this.open) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { core.undo(); this.inspect(); e.preventDefault(); } if (e.key === "Delete" && core.sel) { core.remove(core.sel); this.inspect(); } });
    const cv = o.canvas; let drag = null;
    cv.addEventListener("pointerdown", (e) => { if (!this.open) return; const [x, y] = o.toWorld(e.clientX, e.clientY), [i, j] = o.cell(x, y);
      if (this.tool === "select") { const s = core.pick(x, y); this.inspect(); if (s) drag = { e: s, dx: s.pos[0] - x, dy: s.pos[1] - y }; }
      else if (this.tool === "place") { core.sel = core.place(this.prefab, i, j); this.inspect(); }
      else { core.paint(o.layer, i, j, this.tool === "erase" ? 0 : this.terrain); drag = { paint: true }; } });
    addEventListener("pointermove", (e) => { if (!this.open || !drag) return; const [x, y] = o.toWorld(e.clientX, e.clientY);
      if (drag.paint) { const [i, j] = o.cell(x, y); core.paint(o.layer, i, j, this.tool === "erase" ? 0 : this.terrain); }
      else { const sn = 1 / 16; drag.e.pos = [Math.round((x + drag.dx) / sn) * sn, Math.round((y + drag.dy) / sn) * sn, drag.e.pos[2]]; drag.moved = true; } });
    addEventListener("pointerup", () => { if (drag && drag.e && drag.moved) { const p = drag.e.pos.slice(); drag.e.pos = p; core.move(drag.e, p); this.inspect(); } drag = null; });
  }
  toggle() { this.open = !this.open; this.bar.style.display = this.open ? "flex" : "none"; this.ins.style.display = this.open ? "block" : "none"; if (this.o.onPause) this.o.onPause(this.open && this.paused); this.inspect(); }
  button(label, fn, on) { const b = document.createElement("button"); b.textContent = label; b.style.cssText = "font:12px system-ui;padding:3px 7px;border-radius:4px;border:1px solid #4a5068;background:" + (on ? "#4a6aa8" : "#22283a") + ";color:#e8eaf0;cursor:pointer"; b.onclick = fn; this.bar.appendChild(b); return b; }
  buildBar() { this.bar.textContent = "";
    for (const t of ["select", "paint", "erase", "place"]) this.button(t, () => { this.tool = t; this.buildBar(); }, this.tool === t);
    if (this.tool === "paint") for (const [n, name] of Object.entries(this.o.terrains || { 1: "ground" })) this.button(name, () => { this.terrain = +n; this.buildBar(); }, this.terrain === +n);
    if (this.tool === "place") for (const p of this.o.prefabs || []) this.button(p, () => { this.prefab = p; this.buildBar(); }, this.prefab === p);
    this.button(this.paused ? "play" : "pause", () => { this.paused = !this.paused; if (this.o.onPause) this.o.onPause(this.paused); this.buildBar(); });
    this.button("undo", () => { this.core.undo(); this.inspect(); });
    this.button("save", () => this.save());
    this.button("profile", () => { this.profile = !this.profile; this.core.S.profile = this.profile; this.buildBar(); }, this.profile); }
  save() { const text = this.core.save(), name = this.core.L.name || "level"; try { localStorage.setItem("pxlevel:" + name, text); } catch (e) { /* (a private window: the download is enough) */ }
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "application/json" })); a.download = name + ".json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); return text; }
  /* the inspector: the selected thing's name and place, each component's plain fields as inputs (numbers, words, yes/no,
   * lists of numbers); a change goes through the core (undoable, saved with the level when it is a placed thing's field) */
  inspect() { const e = this.core.sel, el = this.ins; el.textContent = ""; if (!this.open) return;
    const row = (label, value, path) => { const r = document.createElement("label"); r.style.cssText = "display:flex;gap:6px;align-items:center;margin:2px 0"; const s = document.createElement("span"); s.textContent = label; s.style.cssText = "flex:0 0 96px;color:#aab2c8;overflow:hidden;text-overflow:ellipsis";
      const inp = document.createElement("input"); inp.style.cssText = "flex:1;min-width:0;font:12px monospace;background:#1a1f2c;color:#e8eaf0;border:1px solid #3a4054;border-radius:3px;padding:1px 4px";
      if (typeof value === "boolean") { inp.type = "checkbox"; inp.checked = value; inp.onchange = () => this.core.set(e, path, inp.checked); }
      else { inp.value = Array.isArray(value) ? value.map((v) => +(+v).toFixed(3)).join(", ") : value; inp.onchange = () => { const v = Array.isArray(value) ? inp.value.split(",").map(Number) : typeof value === "number" ? +inp.value : inp.value; this.core.set(e, path, v); }; }
      r.append(s, inp); el.appendChild(r); };
    if (!e) { el.textContent = "Nothing selected. Click a thing (select), or paint, erase and place with the tools above. F2 closes."; return; }
    const h = document.createElement("div"); h.textContent = e.name + " (#" + e.id + ")"; h.style.cssText = "font-weight:600;margin-bottom:4px;color:#ffd98e"; el.appendChild(h);
    row("place", e.pos, "pos"); row("turn", e.yaw, "yaw");
    for (const [type, c] of Object.entries(e.comps)) { const t = document.createElement("div"); t.textContent = type; t.style.cssText = "margin-top:6px;color:#9fd0ff"; el.appendChild(t);
      for (const [k, v] of Object.entries(c)) { if (k === "e" || k === "type" || k[0] === "_" || typeof v === "function" || v === null) continue;
        if (typeof v === "number" || typeof v === "string" || typeof v === "boolean" || (Array.isArray(v) && v.length <= 4 && v.every((x) => typeof x === "number"))) row(k, v, "comps." + type + "." + k); } }
    for (const [k, v] of Object.entries(e.fields || {})) row("field " + k, v, "fields." + k); }
}
PX.Editor = Editor;
})(typeof self !== "undefined" ? self : this);
