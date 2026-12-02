/* Quality by the frame's time on the device (TODO H5): a ladder of levels, from all of it
 * down to the plainest, stepped by how long frames take. Q.frame(ms) after each frame (an average over the last ~20); a
 * step down after 20 frames over the budget, a step up after 150 frames under 0.7 of it - the gap between the two keeps
 * it from flickering between levels. Q.apply(opts) turns off on a frame's options what the level does not allow.
 *
 *   const Q = new PX.Quality({ budget: 33, levels, level, auto })
 *     levels: [{ name, <option>: false | true | number, ... }] plainest first (default PX.Quality.LEVELS: the pixel
 *             frame's passes - shadows, reflections, shafts, glows, air); a project gives its own ladder
 *   Q.frame(ms) -> level   Q.level (0 the plainest .. last all)   Q.force(level)   Q.settings   Q.apply(opts) -> opts
 *     apply: an option the level sets false is deleted from opts (so the pass is not asked for); a number or true is put on */
(function (G) {
"use strict";
const PX = G.PX;
const LEVELS = [
  { name: "plainest", shadows: false, reflect: false, shafts: false, glows: false, air: false },
  { name: "plain", shadows: false, reflect: false, shafts: false, glows: true, air: true },
  { name: "shadows", shadows: true, reflect: false, shafts: false, glows: true, air: true },
  { name: "fine", shadows: true, reflect: true, shafts: false, glows: true, air: true },
  { name: "all", shadows: true, reflect: true, shafts: true, glows: true, air: true }];
class Quality {
  constructor(o = {}) { this.levels = o.levels || LEVELS; this.budget = o.budget || 33; this.level = o.level ?? this.levels.length - 1;
    this.ema = 0; this.over = 0; this.under = 0; this.auto = o.auto !== false; this.changed = 0; }
  frame(ms) { this.ema = this.ema ? this.ema * 0.9 + ms * 0.1 : ms; if (!this.auto) return this.level;
    if (this.ema > this.budget) { this.over++; this.under = 0; } else if (this.ema < this.budget * 0.7) { this.under++; this.over = 0; } else { this.over = 0; this.under = 0; }
    if (this.over >= 20 && this.level > 0) { this.level--; this.over = 0; this.ema = 0; this.changed++; }
    else if (this.under >= 150 && this.level < this.levels.length - 1) { this.level++; this.under = 0; this.ema = 0; this.changed++; }
    return this.level; }
  force(l) { this.level = Math.max(0, Math.min(this.levels.length - 1, l)); }
  get settings() { return this.levels[this.level]; }
  apply(opts) { for (const [k, v] of Object.entries(this.settings)) { if (k === "name") continue; if (v === false) delete opts[k]; else if (v !== true || !(k in opts)) opts[k] = v; }
    return opts; }
}
Quality.LEVELS = LEVELS;
PX.Quality = Quality;
})(typeof self !== "undefined" ? self : this);
