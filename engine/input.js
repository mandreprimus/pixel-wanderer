/* Input (TODO H13; ENGINE.md "Input"): one map from the devices to a game's actions, so a game asks "jump?" and never
 * "space or pad A?"; rebindable by the player, kept between visits; a pointer in art pixels for a point-and-click's
 * hotspots.
 *
 * Bindings are words: "key:arrowleft" (KeyboardEvent.key, lower case; "key: " the space bar), "pad:0" (a standard-mapping
 * button: 0 A, 1 B, 2 X, 3 Y, 4/5 shoulders, 6/7 triggers, 8 select, 9 start, 12-15 the d-pad up, down, left, right),
 * "axis:0-" / "axis:1+" (a stick's axis past the dead zone, one way: its strength is the action's value), "mouse:0"
 * (a mouse button over the target), "touch" (a finger on the target).
 *   const I = new PX.Input({ map: { left: ["key:arrowleft", "key:a", "pad:14", "axis:0-"], ... }, target: canvas, w, h,
 *       dead: 0.2, save: "mygame" })   (save: the bindings kept in localStorage under that name, the player's own)
 *   I.update()                      once a frame, before asking: the pads read, the presses and releases found
 *   I.held(a) · I.pressed(a) (this frame) · I.released(a) · I.value(a) (0..1; a stick's strength) · I.axis(neg, pos) (-1..1)
 *   I.pointer -> { x, y (art px), held, pressed, released, moved, inside }
 *   I.rebind(a, binding, i?) · I.listen(a, done) (the next thing pressed becomes its first binding) · I.describe(binding)
 *   I.feed({ key, down }) / I.feedPads([...]) / I.feedPointer(clientX, clientY, down, rect)   (what the page's events do;
 *       the checks and scripted players use them too)
 *   PX.INPUT_PRESETS.platformer, .menu, .wanderer (Pixel Wanderer's keys and pad today, as a map: game.js and the TV's
 *       bridge send them) */
(function (G) {
"use strict";
const PX = G.PX;
PX.INPUT_PRESETS = {
  platformer: { left: ["key:arrowleft", "key:a", "pad:14", "axis:0-"], right: ["key:arrowright", "key:d", "pad:15", "axis:0+"], up: ["key:arrowup", "key:w", "pad:12", "axis:1-"], down: ["key:arrowdown", "key:s", "pad:13", "axis:1+"],
    jump: ["key: ", "key:w", "pad:0"], dash: ["key:c", "key:shift", "pad:5", "pad:7"], act: ["key:x", "pad:2"], menu: ["key:escape", "pad:9"], confirm: ["key:enter", "key:z", "key: ", "pad:0", "mouse:0", "touch"], cancel: ["key:escape", "key:backspace", "pad:1"], mode: ["key:t", "pad:3"] },
  menu: { up: ["key:arrowup", "pad:12", "axis:1-"], down: ["key:arrowdown", "pad:13", "axis:1+"], left: ["key:arrowleft", "pad:14", "axis:0-"], right: ["key:arrowright", "pad:15", "axis:0+"],
    confirm: ["key:enter", "key:z", "pad:0", "mouse:0", "touch"], cancel: ["key:escape", "key:x", "pad:1"] },
  // Pixel Wanderer's (project_pixel_wanderer: the 8BitDo Lite 2 has no star or Home - + is settings; the game's keys as
  // game.js holds them: A x, B z, X s, Y a, + Enter, - Shift; the left stick's click play/pause)
  wanderer: { left: ["key:arrowleft", "pad:14", "axis:0-"], right: ["key:arrowright", "pad:15", "axis:0+"], up: ["key:arrowup", "pad:12"], down: ["key:arrowdown", "pad:13"],
    touch: ["key:x", "pad:0"], jump: ["key:z", "pad:1"], does: ["key:s", "pad:2"], use: ["key:a", "pad:3"], settings: ["key:f10", "key:enter", "pad:9"], back: ["key:shift", "pad:8"], playPause: ["pad:10"] } };
const NAMES = { " ": "Space", arrowleft: "Left", arrowright: "Right", arrowup: "Up", arrowdown: "Down", escape: "Esc", enter: "Enter", backspace: "Backspace", shift: "Shift" };
const PADN = { 0: "A", 1: "B", 2: "X", 3: "Y", 4: "L", 5: "R", 6: "ZL", 7: "ZR", 8: "Select", 9: "Start", 10: "L stick", 11: "R stick", 12: "D-pad up", 13: "D-pad down", 14: "D-pad left", 15: "D-pad right" };
class Input {
  constructor(o = {}) {
    this.dead = o.dead ?? 0.2; this.w = o.w || 320; this.h = o.h || 180; this.saveAs = o.save || null; this.target = o.target || null;
    this.map = JSON.parse(JSON.stringify(o.map || PX.INPUT_PRESETS.platformer)); this.defaults = JSON.parse(JSON.stringify(this.map));
    if (this.saveAs) { try { const s = JSON.parse(localStorage.getItem("pxinput:" + this.saveAs) || "null"); if (s) Object.assign(this.map, s); } catch (e) { /* (none kept, or no storage) */ } }
    this.keys = new Set(); this.mouse = new Set(); this.touch = 0; this.pads = []; this.now = {}; this.was = {}; this.listening = null; this.padsFn = o.pads || null;
    this.pointer = { x: 0, y: 0, held: false, pressed: false, released: false, moved: false, inside: false }; this.pq = [];
    if (o.attach !== false && typeof addEventListener === "function") this.attach(); }
  attach() { addEventListener("keydown", (e) => { this.feed({ key: e.key, down: true }); if (this.listening || [" ", "arrowup", "arrowdown"].includes(e.key.toLowerCase())) e.preventDefault(); });
    addEventListener("keyup", (e) => this.feed({ key: e.key, down: false })); addEventListener("blur", () => this.keys.clear());
    const t = this.target; if (!t) return;
    t.addEventListener("pointermove", (e) => this.feedPointer(e.clientX, e.clientY, null)); t.addEventListener("pointerleave", () => { this.pointer.inside = false; });
    t.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") this.touch++; else this.mouse.add(e.button); this.feedPointer(e.clientX, e.clientY, true); });
    addEventListener("pointerup", (e) => { if (e.pointerType === "touch") this.touch = Math.max(0, this.touch - 1); else this.mouse.delete(e.button); this.feedPointer(e.clientX, e.clientY, false); }); }
  feed(ev) { const k = (ev.key || "").toLowerCase(); if (ev.down) { if (this.listening) return this.bindListened("key:" + k); this.keys.add(k); } else this.keys.delete(k); }
  feedPads(pads) { this.padsFn = () => pads; }
  feedPointer(cx, cy, down, rect = null) { const r = rect || (this.target && this.target.getBoundingClientRect ? this.target.getBoundingClientRect() : { left: 0, top: 0, width: this.w, height: this.h });
    const x = Math.floor((cx - r.left) / r.width * this.w), y = Math.floor((cy - r.top) / r.height * this.h); this.pq.push({ x, y, down }); }
  /* one binding's strength now (0..1) */
  strength(b) { const [kind, v] = [b.slice(0, b.indexOf(":") < 0 ? b.length : b.indexOf(":")), b.slice(b.indexOf(":") + 1)];
    if (kind === "key") return this.keys.has(v) ? 1 : 0;
    if (kind === "mouse") return this.mouse.has(+v) && this.pointer.inside ? 1 : 0;
    if (kind === "touch") return this.touch > 0 ? 1 : 0;
    let s = 0; for (const p of this.pads) { if (!p) continue;
      if (kind === "pad") { const bt = p.buttons[+v]; if (bt && (bt.pressed || bt.value > 0.5)) s = 1; }
      if (kind === "axis") { const a = p.axes[parseInt(v, 10)] || 0, sg = v.endsWith("-") ? -1 : 1, q = a * sg; if (q > this.dead) s = Math.max(s, (q - this.dead) / (1 - this.dead)); } }
    return s; }
  update() { this.pads = this.padsFn ? this.padsFn() : typeof navigator !== "undefined" && navigator.getGamepads ? [...navigator.getGamepads()] : [];
    if (this.listening) { for (const p of this.pads) { if (!p) continue; const i = p.buttons.findIndex((b) => b && b.pressed); if (i >= 0 && !(this.padWas || {})[i]) return this.bindListened("pad:" + i); this.padWas = Object.fromEntries(p.buttons.map((b, k) => [k, b && b.pressed])); } }
    // the pointer: its moves and presses since last frame, in art pixels
    const P = this.pointer; P.moved = false; P.pressed = false; P.released = false;
    for (const q of this.pq.splice(0)) { if (q.x !== P.x || q.y !== P.y) P.moved = true; P.x = q.x; P.y = q.y; P.inside = q.x >= 0 && q.y >= 0 && q.x < this.w && q.y < this.h;
      if (q.down === true && !P.held) { P.held = true; P.pressed = true; } if (q.down === false && P.held) { P.held = false; P.released = true; } }
    this.was = this.now; this.now = {}; for (const [a, bs] of Object.entries(this.map)) { let v = 0; for (const b of bs) v = Math.max(v, this.strength(b)); this.now[a] = v; } }
  held(a) { return (this.now[a] || 0) > 0; }
  pressed(a) { return (this.now[a] || 0) > 0 && !((this.was[a] || 0) > 0); }
  released(a) { return !((this.now[a] || 0) > 0) && (this.was[a] || 0) > 0; }
  value(a) { return this.now[a] || 0; }
  axis(neg, pos) { return (this.now[pos] || 0) - (this.now[neg] || 0); }
  /* the presses of a list of actions this frame (a UI's actions: pxui.js) */
  presses(names) { return Object.fromEntries(names.map((n) => [n, this.pressed(n)])); }
  rebind(a, b, i = 0) { const bs = this.map[a] || (this.map[a] = []); bs.splice(i, i < bs.length ? 1 : 0, b); this.keep(); }
  listen(a, done) { this.listening = { a, done }; this.padWas = null; }
  bindListened(b) { const L = this.listening; this.listening = null; this.rebind(L.a, b, 0); if (L.done) L.done(b); }
  reset() { this.map = JSON.parse(JSON.stringify(this.defaults)); this.keep(); }
  keep() { if (!this.saveAs) return; try { localStorage.setItem("pxinput:" + this.saveAs, JSON.stringify(this.map)); } catch (e) { /* (no storage: the bindings live for this visit) */ } }
  describe(b) { const [kind, v] = [b.split(":")[0], b.slice(b.indexOf(":") + 1)];
    return kind === "key" ? NAMES[v] || (v.length === 1 ? v.toUpperCase() : v[0].toUpperCase() + v.slice(1)) : kind === "pad" ? "Pad " + (PADN[v] || v) : kind === "axis" ? "Stick " + (v.startsWith("0") ? (v.endsWith("-") ? "left" : "right") : v.endsWith("-") ? "up" : "down") : kind === "mouse" ? "Click" : "Touch"; }
}
PX.Input = Input;
})(typeof self !== "undefined" ? self : this);
