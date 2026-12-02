/* Level authoring (TODO H10; ENGINE.md "Levels"): tilemaps that tile themselves, things placed by hand, generated land
 * and hand-made land in one level, in the engine's own file and read from LDtk's and Tiled's.
 *
 * The engine's level (JSON, version 1):
 *   { version: 1, name, w, h (cells), tile (metres a cell), px (art pixels a cell), layers: [
 *       { name, kind: "terrain", data: [w * h numbers, row 0 the top], autotile: "blob" | "wang", tiles: { terrain: first } }
 *                 a grid of terrains (0 none): drawn by autotiling - each cell's tile from its neighbours
 *       { name, kind: "tiles", data: [w * h tile numbers, -1 none] }       tiles laid by hand
 *       { name, kind: "generate", gen: name, args, box: [i0, j0, i1, j1], into: layer }   a generator fills a box of a
 *                 terrain layer where the hand has laid nothing (procedural and hand-made land in one level)
 *       { name, kind: "entities", things: [{ prefab, name, at: [i, j] cells (fractions allowed), fields }] } ],
 *     terrains: { n: { name, solid, cost, height } } }   what each terrain is (collision H8, the grid H14)
 *   const L = PX.Level.from(json, { generators })    the generated layers run, the terrain layers autotiled
 *   L.terrain(i, j, layer?) / L.tileAt(i, j, layer) / L.solidSource() (collide.js) / L.spawn(scene) / L.toJSON()
 *   L.set(layer, i, j, v) (the autotile of its neighbours redone)
 *   PX.blob47(mask8) -> 0..46, PX.wang16(corners4) -> 0..15      the autotile sets (the layout PX.BLOB47 lists)
 *   PX.levelFromLDtk(json, levelName?) / PX.levelFromTiled(json)  their files read as the engine's level
 * Coordinates: i across from the left, j down from the top as files have them; a level's world places (scenes,
 * collision) put row j at y = h - 1 - j (up). */
(function (G) {
"use strict";
const PX = G.PX;
/* The blob set (47 tiles; "blob tileset", cr31's description): a cell's 8 neighbours as bits - N 1, NE 2, E 4, SE 8,
 * S 16, SW 32, W 64, NW 128 - a corner counting only when both its sides are there (a corner without both sides looks
 * the same as none), leaving 47 different shapes; PX.BLOB47 the 47 masks in order, index = the tile. */
const reduce = (m) => { let r = m & (1 | 4 | 16 | 64); if ((m & 2) && (m & 1) && (m & 4)) r |= 2; if ((m & 8) && (m & 4) && (m & 16)) r |= 8; if ((m & 32) && (m & 16) && (m & 64)) r |= 32; if ((m & 128) && (m & 64) && (m & 1)) r |= 128; return r; };
const BLOB47 = [...new Set(Array.from({ length: 256 }, (_, m) => reduce(m)))].sort((a, b) => a - b), BLOBI = new Map(BLOB47.map((m, i) => [m, i]));
PX.BLOB47 = BLOB47;
PX.blob47 = (mask) => BLOBI.get(reduce(mask & 255));
/* The Wang corner set (16 tiles): each corner of the cell (NW 1, NE 2, SE 4, SW 8) of the terrain or not */
PX.wang16 = (c) => c & 15;
const NB = [[0, -1, 1], [1, -1, 2], [1, 0, 4], [1, 1, 8], [0, 1, 16], [-1, 1, 32], [-1, 0, 64], [-1, -1, 128]];

class Level {
  constructor(j) { Object.assign(this, { version: 1, name: "level", tile: 1, px: 16, terrains: {} }, j); this.layers = (j.layers || []).map((L) => Object.assign({}, L, L.data ? { data: Int32Array.from(L.data) } : {})); this.auto = {}; }
  static from(json, o = {}) { const L = new Level(json); L.generate(o.generators || PX.LEVEL_GENERATORS); L.autotileAll(); return L; }
  layer(name) { return this.layers.find((l) => l.name === name); }
  at(L, i, j) { return i < 0 || j < 0 || i >= this.w || j >= this.h ? 0 : L.data[j * this.w + i]; }
  terrain(i, j, name = null) { const L = name ? this.layer(name) : this.layers.find((l) => l.kind === "terrain"); return L ? this.at(L, i, j) : 0; }
  tileAt(i, j, name) { const L = this.layer(name); if (!L) return -1; return L.kind === "terrain" ? (this.auto[name] ? this.auto[name][j * this.w + i] : -1) : this.at(L, i, j); }
  /* the generated boxes: a generator fills a terrain layer's box where the hand laid nothing (0) - hand-made wins */
  generate(gens = {}) { for (const g of this.layers.filter((l) => l.kind === "generate")) { const f = gens[g.gen]; if (!f) throw new Error("no level generator " + g.gen);
    const T = this.layer(g.into), [i0, j0, i1, j1] = g.box; f((i, j, v) => { if (i >= i0 && i <= i1 && j >= j0 && j <= j1 && i >= 0 && j >= 0 && i < this.w && j < this.h && !T.data[j * this.w + i]) T.data[j * this.w + i] = v; }, g.box, g.args || {}, this); } }
  /* each terrain layer's tiles from each cell's neighbours: the blob set's 47 (or Wang's 16), offset by the terrain's
   * first tile in its tileset (layer.tiles) */
  autotileAll() { for (const L of this.layers) if (L.kind === "terrain") this.autotile(L); }
  autotile(L, box = null) { const w = this.w, out = this.auto[L.name] || (this.auto[L.name] = new Int32Array(w * this.h).fill(-1)), [i0, j0, i1, j1] = box || [0, 0, w - 1, this.h - 1];
    for (let j = Math.max(0, j0); j <= Math.min(this.h - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(w - 1, i1); i++) { const t = this.at(L, i, j); if (!t) { out[j * w + i] = -1; continue; }
      const same = (di, dj) => { const ii = i + di, jj = j + dj; return ii < 0 || ii >= w || jj >= this.h ? true : jj < 0 ? false : this.at(L, ii, jj) === t; };   // (past the sides and below: more of it; above: open sky)
      const first = (L.tiles && L.tiles[t]) || 0;
      if (L.autotile === "wang") { const c = (same(-1, -1) && same(0, -1) && same(-1, 0) ? 1 : 0) | (same(1, -1) && same(0, -1) && same(1, 0) ? 2 : 0) | (same(1, 1) && same(0, 1) && same(1, 0) ? 4 : 0) | (same(-1, 1) && same(0, 1) && same(-1, 0) ? 8 : 0); out[j * w + i] = first + c; }
      else { let m = 0; for (const [di, dj, bit] of NB) if (same(di, dj)) m |= bit; out[j * w + i] = first + PX.blob47(m); } }
    return out; }
  set(name, i, j, v) { const L = this.layer(name); if (!L || i < 0 || j < 0 || i >= this.w || j >= this.h) return; L.data[j * this.w + i] = v; if (L.kind === "terrain") this.autotile(L, [i - 1, j - 1, i + 1, j + 1]); }
  /* collision (collide.js): the cells whose terrain is solid, in the world's frame (row j at y h - 1 - j), walls outside */
  solidSource(name = null) { const L = name ? this.layer(name) : this.layers.find((l) => l.kind === "terrain"), T = this.terrains;
    return PX.solidTiles({ w: this.w, h: this.h, size: this.tile, outside: true, solid: (i, jy) => { const v = this.at(L, i, this.h - 1 - jy); return !!(v && (!T[v] || T[v].solid !== false)); } }); }
  /* the things placed by hand, made in a scene (their prefabs, their fields), at their places in the world */
  spawn(S) { const out = []; for (const L of this.layers.filter((l) => l.kind === "entities")) for (const t of L.things) {
      const pos = [(t.at[0] + 0.5) * this.tile, (this.h - 1 - t.at[1]) * this.tile, 0], e = PX.PREFABS[t.prefab] ? S.spawn(t.prefab, { pos, name: t.name || t.prefab }) : S.create(t.name || t.prefab, { pos });
      e.fields = Object.assign({}, t.fields); e.levelThing = t; out.push(e); } return out; }   // (levelThing: where it is in the file - the editor moves both)
  toJSON() { return { version: 1, name: this.name, w: this.w, h: this.h, tile: this.tile, px: this.px, terrains: this.terrains,
    layers: this.layers.map((L) => Object.assign({}, L, L.data ? { data: Array.from(L.data) } : {})) }; }
}
PX.Level = Level;
PX.LEVEL_GENERATORS = PX.LEVEL_GENERATORS || {
  /* hills: a ground of the terrain t whose top wanders a cell at a time (never more: walkable and jumpable), from the box's bottom */
  hills(put, [i0, j0, i1, j1], a, L) { let top = a.start ?? Math.round((j0 + j1) / 2); const t = a.terrain || 1;   // (end: the top it comes back to by the box's right side, a cell a column, held there for the last hold columns - where hand-placed things stand)
    for (let i = i0; i <= i1; i++) { const r = Math.sin(i * 12.9898 + (a.seed || 1) * 78.233) * 43758.5453, f = r - Math.floor(r); if (f < 0.25) top--; else if (f > 0.75) top++; top = Math.max(j0 + 1, Math.min(j1, top));
      if (a.end != null) { const left = Math.max(0, i1 - i - (a.hold || 0)); if (Math.abs(top - a.end) > left) top = a.end + Math.sign(top - a.end) * left; }   // (never further from it than the columns left; held for the last hold)
      for (let j = top; j <= j1; j++) put(i, j, t); } } };

/* LDtk (its JSON, ldtk.io/docs): a level's layers - IntGrid (intGridCsv: terrains; autotiled here), Tiles and AutoLayer
 * (gridTiles / autoLayerTiles: tiles laid, the tileset's tile number), Entities (entityInstances: __identifier the
 * prefab, __grid the cell, fieldInstances the fields). Layers top first in the file: kept bottom first here. */
PX.levelFromLDtk = function (json, name = null) {
  const lv = name ? json.levels.find((l) => l.identifier === name) : json.levels[0], layers = [], grid = json.defaultGridSize || 16;
  let w = 0, h = 0;
  for (const li of [...(lv.layerInstances || [])].reverse()) { w = Math.max(w, li.__cWid); h = Math.max(h, li.__cHei); const gs = li.__gridSize || grid;
    if (li.__type === "IntGrid") layers.push({ name: li.__identifier, kind: "terrain", autotile: "blob", data: li.intGridCsv.slice() });
    if (li.__type === "IntGrid" && li.autoLayerTiles && li.autoLayerTiles.length || li.__type === "Tiles" || li.__type === "AutoLayer") { const tiles = li.__type === "Tiles" ? li.gridTiles : li.autoLayerTiles, d = new Array(li.__cWid * li.__cHei).fill(-1);
      for (const t of tiles) d[Math.floor(t.px[1] / gs) * li.__cWid + Math.floor(t.px[0] / gs)] = t.t; layers.push({ name: li.__identifier + (li.__type === "IntGrid" ? " tiles" : ""), kind: "tiles", data: d }); }
    if (li.__type === "Entities") layers.push({ name: li.__identifier, kind: "entities", things: li.entityInstances.map((e) => ({ prefab: e.__identifier, at: e.__grid.slice(), fields: Object.fromEntries((e.fieldInstances || []).map((f) => [f.__identifier, f.__value])) })) }); }
  return { version: 1, name: lv.identifier, w, h, tile: 1, px: grid, layers };
};
/* Tiled (its JSON map format, .tmj): tile layers (data: tile numbers, 0 none, the first tileset's firstgid taken off),
 * object groups (each object a thing: its type or class the prefab, its place in cells). */
PX.levelFromTiled = function (json) { const fg = (json.tilesets && json.tilesets[0] && json.tilesets[0].firstgid) || 1, layers = [];
  for (const L of json.layers) {
    if (L.type === "tilelayer") layers.push({ name: L.name, kind: "tiles", data: L.data.map((v) => (v ? (v & 0x1fffffff) - fg : -1)) });
    if (L.type === "objectgroup") layers.push({ name: L.name, kind: "entities", things: L.objects.map((o) => ({ prefab: o.type || o.class || o.name, name: o.name, at: [o.x / json.tilewidth, o.y / json.tileheight - (o.gid ? 1 : 0)], fields: Object.fromEntries((o.properties || []).map((p) => [p.name, p.value])) })) }); }
  return { version: 1, name: "tiled", w: json.width, h: json.height, tile: 1, px: json.tilewidth, layers };
};
})(typeof self !== "undefined" ? self : this);
