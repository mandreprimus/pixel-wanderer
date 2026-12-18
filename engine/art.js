/* Hand-made art (ENGINE.md decision 5, "Hand-made art"): pictures drawn by hand brought into the engine with
 * what the light needs of them, packed into atlases, and loaded again when their file changes.
 *
 *   await PX.readPNG(bytes) -> { w, h, rgba }            PNG (the format's own description, W3C): colour types 0, 2, 3, 4,
 *                                                       6 at 8 bits, palettes at 1-8 bits with tRNS; the five filters
 *   await PX.readAseprite(bytes) -> { w, h, layers: [{ name, visible, opacity }], frames: [{ dur, cels: { layer: { x, y,
 *       w, h, rgba, opacity } } }], tags: [{ name, from, to, dir }], slices: [{ name, keys: [{ frame, x, y, w, h, center,
 *       pivot }] }], palette }                         Aseprite's .ase/.aseprite (aseprite/docs/ase-file-specs.md):
 *                                                       RGBA, grey and indexed; raw, linked and compressed cels
 *   PX.frameOf(ase, i, layers?) -> { w, h, rgba }       a frame's visible layers laid one over another (normal blend)
 *   PX.artAsset({ w, h, rgba, normal?, height?, emit?, material? }, { green: "up", material?, materialKey? })
 *     -> asset   the light's contract (and the world's: a.mid each pixel's material, a.relief its height, a.materialFrom;
 *     PX.artComplete(a) -> { ok, why }: every opaque pixel made of something and faced from more than its shape):
 *     { w, h, rgba, nrmPacked (normals.js's packing: what stage.sprite lights), facingsFrom: "painted" | "height" |
 *       "shape", greenFlipped? }. Facings painted (a normal layer - green up, as Sprite Illuminator, Blender and the
 *       Siege's painters make them; { green: "down" } for DirectX's), or found from a painted height (Sobel), or - the
 *       labelled fallback - from the drawing's shape (normals.js: the silhouette's distance eased, with its painted detail;
 *       decision 5: colour alone invents false shapes, so it is said). The convention check: a painted map is held
 *       against the shape's own - a green channel the wrong way round reads as greenFlipped (a sprite lit upside down).
 *   PX.aseAssets(ase, o) -> [{ asset, dur }] a frame an asset: its "colour" layers (all but those named normal, height,
 *       emit, glow, material) laid together, its facings from its "normal" or "height" layer
 *   new PX.Atlas(w = 512, h = 512) .add(key, asset) -> { page, x, y, w, h }   shelves on pages, a pixel apart; the page's
 *       rgba and nrmPacked laid as the assets'
 *   new PX.ArtLibrary(base) .load(name) -> asset(s); .on(name, fn); .watch(ms)   hot reload: each file fetched again every
 *       ms, and when its bytes change it is read again into the same objects (version v++) and its listeners told */
(function (G) {
"use strict";
const PX = G.PX;
/* zlib's inflate: node's zlib, else the browser's DecompressionStream ("deflate" is zlib's format) */
PX.inflate = async function (bytes) {
  if (typeof require === "function" && typeof window === "undefined" && typeof importScripts === "undefined") { try { return new Uint8Array(require("zlib").inflateSync(bytes)); } catch (e) { if (!/Cannot find module/.test(e.message)) throw e; } }
  const ds = new DecompressionStream("deflate"), w = ds.writable.getWriter(); w.write(bytes); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
};
PX.readPNG = async function (bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b[0] !== 0x89 || b[1] !== 0x50) throw new Error("not a PNG");
  let o = 8, w = 0, h = 0, depth = 8, type = 6, pal = null, trns = null; const idat = [];
  while (o < b.length) { const n = dv.getUint32(o), t = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]), d = b.subarray(o + 8, o + 8 + n);
    if (t === "IHDR") { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); depth = d[8]; type = d[9]; if (d[12]) throw new Error("interlaced PNG not read"); }
    else if (t === "PLTE") pal = d; else if (t === "tRNS") trns = d; else if (t === "IDAT") idat.push(d); else if (t === "IEND") break;
    o += 12 + n; }
  const all = new Uint8Array(idat.reduce((a, d) => a + d.length, 0)); let k = 0; for (const d of idat) { all.set(d, k); k += d.length; }
  const raw = await PX.inflate(all), ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], bpp = Math.max(1, ch * depth / 8), stride = Math.ceil(w * ch * depth / 8);
  if (depth === 16) throw new Error("16-bit PNG not read");
  const px = new Uint8Array(h * stride); let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) { const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), cur = px.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) { const a = i >= bpp ? cur[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0, x = line[i];
      cur[i] = (f === 0 ? x : f === 1 ? x + a : f === 2 ? x + up : f === 3 ? x + ((a + up) >> 1) : x + paeth(a, up, c)) & 255; }
    prev = cur; }
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = y * stride, o2 = (y * w + x) * 4;
    if (depth < 8) { const per = 8 / depth, v = (px[r + Math.floor(x / per)] >> (depth * (per - 1 - x % per))) & ((1 << depth) - 1);
      if (type === 3) { rgba.set([pal[v * 3], pal[v * 3 + 1], pal[v * 3 + 2], trns && v < trns.length ? trns[v] : 255], o2); } else { const g = v * 255 / ((1 << depth) - 1); rgba.set([g, g, g, 255], o2); } continue; }
    const i = r + x * ch;
    if (type === 6) rgba.set(px.subarray(i, i + 4), o2); else if (type === 2) rgba.set([px[i], px[i + 1], px[i + 2], 255], o2);
    else if (type === 3) { const v = px[i]; rgba.set([pal[v * 3], pal[v * 3 + 1], pal[v * 3 + 2], trns && v < trns.length ? trns[v] : 255], o2); }
    else if (type === 0) rgba.set([px[i], px[i], px[i], 255], o2); else rgba.set([px[i], px[i], px[i], px[i + 1]], o2); }
  return { w, h, rgba };
};
const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };

PX.readAseprite = async function (bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u16 = (o) => dv.getUint16(o, true), i16 = (o) => dv.getInt16(o, true), u32 = (o) => dv.getUint32(o, true), i32 = (o) => dv.getInt32(o, true);
  const str = (o) => { const n = u16(o); return [new TextDecoder().decode(b.subarray(o + 2, o + 2 + n)), o + 2 + n]; };
  if (u16(4) !== 0xa5e0) throw new Error("not an Aseprite file");
  const nf = u16(6), w = u16(8), h = u16(10), depth = u16(12), tIdx = b[28];
  const ase = { w, h, depth, layers: [], frames: [], tags: [], slices: [], palette: [] };
  let o = 128;
  for (let f = 0; f < nf; f++) { const fsize = u32(o); if (u16(o + 4) !== 0xf1fa) throw new Error("a frame without its mark");
    const dur = u16(o + 8), nOld = u16(o + 6), nNew = u32(o + 12), n = nNew || nOld, frame = { dur, cels: {} }; let c = o + 16; let lastSlice = null;
    for (let k = 0; k < n; k++) { const cs = u32(c), ct = u16(c + 4), d = c + 6;
      if (ct === 0x2004) { const [name] = str(d + 16); ase.layers.push({ name, visible: !!(u16(d) & 1), opacity: b[d + 12], blend: u16(d + 10), type: u16(d + 2) }); }
      else if (ct === 0x2005) { const li = u16(d), x = i16(d + 2), y = i16(d + 4), op = b[d + 6], type = u16(d + 7); let cel = null;
        if (type === 1) { const from = u16(d + 16); cel = Object.assign({}, ase.frames[from].cels[ase.layers[li].name], { x, y, opacity: op, linked: from }); }
        else if (type === 0 || type === 2) { const cw = u16(d + 16), chh = u16(d + 18), data = b.subarray(d + 20, c + cs), pix = type === 2 ? await PX.inflate(data) : data, rgba = new Uint8ClampedArray(cw * chh * 4);
          for (let i = 0; i < cw * chh; i++) { if (depth === 32) rgba.set(pix.subarray(i * 4, i * 4 + 4), i * 4);
            else if (depth === 16) rgba.set([pix[i * 2], pix[i * 2], pix[i * 2], pix[i * 2 + 1]], i * 4);
            else { const v = pix[i], p = ase.palette[v]; rgba.set(v === tIdx || !p ? [0, 0, 0, 0] : p, i * 4); } }
          cel = { x, y, w: cw, h: chh, rgba, opacity: op }; }
        if (cel) frame.cels[ase.layers[li].name] = cel; }
      else if (ct === 0x2019) { const first = u32(d + 4), last = u32(d + 8); let q = d + 20;
        for (let i = first; i <= last; i++) { const fl = u16(q); ase.palette[i] = [b[q + 2], b[q + 3], b[q + 4], b[q + 5]]; q += 6; if (fl & 1) q = str(q)[1]; } }
      else if (ct === 0x2018) { const N = u16(d); let q = d + 10;
        for (let i = 0; i < N; i++) { const from = u16(q), to = u16(q + 2), dir = ["forward", "reverse", "pingpong", "pingpong-reverse"][b[q + 4]] || "forward", [name, q2] = str(q + 17); ase.tags.push({ name, from, to, dir }); q = q2; } }
      else if (ct === 0x2022) { const N = u32(d), fl = u32(d + 4), [name, q0] = str(d + 12); let q = q0; const s = { name, keys: [] };
        for (let i = 0; i < N; i++) { const key = { frame: u32(q), x: i32(q + 4), y: i32(q + 8), w: u32(q + 12), h: u32(q + 16) }; q += 20;
          if (fl & 1) { key.center = [i32(q), i32(q + 4), u32(q + 8), u32(q + 12)]; q += 16; } if (fl & 2) { key.pivot = [i32(q), i32(q + 4)]; q += 8; } s.keys.push(key); }
        ase.slices.push(s); }
      c += cs; }
    ase.frames.push(frame); o += fsize; }
  return ase;
};
/* a frame's layers laid one over another (normal blend, each layer's and cel's opacity); layers: a test on its name, or all visible */
PX.frameOf = function (ase, i, layers = null) {
  const { w, h } = ase, out = new Uint8ClampedArray(w * h * 4), fr = ase.frames[i];
  for (const L of ase.layers) { if (layers ? !layers(L.name) : !L.visible) continue; const c = fr.cels[L.name]; if (!c) continue; const lo = (L.opacity / 255) * (c.opacity / 255);
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) { const X = c.x + x, Y = c.y + y; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const s = (y * c.w + x) * 4, d = (Y * w + X) * 4, a = c.rgba[s + 3] / 255 * lo; if (!a) continue; const da = out[d + 3] / 255, oa = a + da * (1 - a);
      for (let k = 0; k < 3; k++) out[d + k] = (c.rgba[s + k] * a + out[d + k] * da * (1 - a)) / oa; out[d + 3] = oa * 255; } }
  return { w, h, rgba: out };
};
const AUX = /^(normals?|height|emit|glow|materials?)$/i;
PX.aseAssets = function (ase, o = {}) {
  const has = (re) => ase.layers.some((L) => re.test(L.name));
  return ase.frames.map((fr, i) => { const col = PX.frameOf(ase, i, (n) => !AUX.test(n) && ase.layers.find((L) => L.name === n).visible);
    const one = (re) => has(re) ? PX.frameOf(ase, i, (n) => re.test(n)).rgba : null;
    return { asset: PX.artAsset({ w: ase.w, h: ase.h, rgba: col.rgba, normal: one(/^normals?$/i), height: one(/^height$/i), emit: one(/^(emit|glow)$/i), material: one(/^materials?$/i) }, o), dur: fr.dur }; });
};
/* the light's contract (decision 5): colour, facings (painted, from a height, or from the shape - said which), own light,
 * material, packed as normals.js packs them (x, y as (n * 0.5 + 0.5) * 255 in image axes - y down - the relief byte, alpha
 * its own light 128-255 or its material's gloss) */
PX.artAsset = function (L, o = {}) {
  const { w, h, rgba } = L, N = w * h, out = new Uint8Array(N * 4), a = { w, h, rgba: rgba instanceof Uint8ClampedArray ? rgba : new Uint8ClampedArray(rgba), v: 1 };
  const shape = PX.normals({ w, h, rgba: a.rgba });   // (the shape's own facings: the fallback, and what a painted map is held to)
  let from = "shape", flipCorr = 0, nSeen = 0;
  for (let i = 0; i < N; i++) { let nx, ny; const op = a.rgba[i * 4 + 3] >= 128;
    if (L.normal && L.normal[i * 4 + 3] >= 128) { from = "painted"; nx = L.normal[i * 4] / 127.5 - 1; const g = L.normal[i * 4 + 1] / 127.5 - 1; ny = o.green === "down" ? g : -g;   // (green up: image y down is its negative)
      if (op) { flipCorr += ny * shape[i * 3 + 1]; nSeen++; } }
    else if (L.height) { from = "height"; const H = (x, y) => L.height[(Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))) * 4] / 255 * (o.heightScale ?? 4), x = i % w, y = (i / w) | 0;
      const gx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) / 8, gy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) / 8, l = Math.hypot(gx, gy, 1);
      nx = -gx / l; ny = -gy / l; }
    else { nx = shape[i * 3]; ny = shape[i * 3 + 1]; }
    out[i * 4] = Math.round((nx * 0.5 + 0.5) * 255); out[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255); out[i * 4 + 2] = 128;
    out[i * 4 + 3] = L.emit && L.emit[i * 4 + 3] ? Math.max(128, Math.round(128 + L.emit[i * 4] / 255 * 127)) : 0; }
  a.nrmPacked = out; a.facingsFrom = from; if (from === "painted" && nSeen > 8) a.greenFlipped = flipCorr / nSeen < -0.02;
  // what each pixel is made of and how far it stands out (every pixel a material and a place) - a
  // material layer (ids, Uint8Array; or a painted layer whose colours o.materialKey names, "#rrggbb": "stone"), else one
  // material for the whole drawing (o.material), else none, said: a.materialFrom; its relief toward the eye from the
  // height layer (0..1, near 1: a.relief). PX.artComplete(a) is what may go into a world: every opaque pixel made of
  // something and faced from more than its shape (generated art: tools/forge/forge.py gives both)
  const mid = new Uint8Array(N); let mFrom = "none";
  if (L.material && L.material.length === N) { mFrom = "painted"; for (let i = 0; i < N; i++) mid[i] = L.material[i]; }
  else if (L.material && o.materialKey) { mFrom = "painted"; const key = {};
    for (const [hex, name] of Object.entries(o.materialKey)) key[parseInt(hex.replace("#", ""), 16)] = PX.matId(name);
    for (let i = 0; i < N; i++) if (L.material[i * 4 + 3] >= 128) mid[i] = key[(L.material[i * 4] << 16) | (L.material[i * 4 + 1] << 8) | L.material[i * 4 + 2]] || 0; }
  else if (o.material) { mFrom = "whole"; const id = PX.matId(o.material); for (let i = 0; i < N; i++) if (a.rgba[i * 4 + 3] >= 128) mid[i] = id; }
  a.mid = mid; a.materialFrom = mFrom;
  for (let i = 0; i < N; i++) if (out[i * 4 + 3] < 128 && mid[i]) out[i * 4 + 3] = PX.glossOf(mid[i]);   // (its shine: its material's)
  if (L.height) { a.relief = new Float32Array(N); for (let i = 0; i < N; i++) a.relief[i] = L.height[i * 4] / 255; }
  return a;
};
PX.artComplete = function (a) {
  let n = 0, m = 0; for (let i = 0; i < a.w * a.h; i++) if (a.rgba[i * 4 + 3] >= 128) { n++; if (a.mid && a.mid[i]) m++; }
  const why = []; if (m < n) why.push(`${n - m} of ${n} px with no material`); if (a.facingsFrom === "shape") why.push("facings guessed from the shape");
  return { ok: !why.length, why };
};

/* Shelves on pages: each asset where it fits on the current shelf, else a new shelf, else a new page; a pixel between */
class Atlas {
  constructor(w = 512, h = 512) { this.w = w; this.h = h; this.pages = []; this.at = new Map(); this.page(); }
  page() { const p = { w: this.w, h: this.h, rgba: new Uint8ClampedArray(this.w * this.h * 4), nrmPacked: new Uint8Array(this.w * this.h * 4), x: 1, y: 1, shelf: 0 }; this.pages.push(p); return p; }
  add(key, a) { if (this.at.has(key)) return this.at.get(key); if (a.w + 2 > this.w || a.h + 2 > this.h) throw new Error(`${key} (${a.w}x${a.h}) larger than a page`);
    let p = this.pages[this.pages.length - 1];
    if (p.x + a.w + 1 > this.w) { p.y += p.shelf + 1; p.x = 1; p.shelf = 0; }
    if (p.y + a.h + 1 > this.h) p = this.page();
    const r = { page: this.pages.length - 1, x: p.x, y: p.y, w: a.w, h: a.h };
    for (let y = 0; y < a.h; y++) { const s = y * a.w * 4, d = ((p.y + y) * this.w + p.x) * 4; p.rgba.set(a.rgba.subarray(s, s + a.w * 4), d); if (a.nrmPacked) p.nrmPacked.set(a.nrmPacked.subarray(s, s + a.w * 4), d); }
    p.x += a.w + 1; p.shelf = Math.max(p.shelf, a.h); this.at.set(key, r); return r; }
}
PX.Atlas = Atlas;

/* Files loaded by name and kept; watched for changes (each fetched again every ms - no-store - and read again when its
 * bytes change: the same objects, refilled, their version v up by one, the stage's caches keyed by it), listeners told */
class ArtLibrary {
  constructor(base = "") { this.base = base; this.items = new Map(); this.fns = new Map(); this.timer = null; }
  async read(name, bytes) { const ext = name.split(".").pop().toLowerCase();
    if (ext === "png") return PX.artAsset(await PX.readPNG(bytes));
    if (ext === "ase" || ext === "aseprite") { const ase = await PX.readAseprite(bytes); return { ase, frames: PX.aseAssets(ase), tags: ase.tags, slices: ase.slices, w: ase.w, h: ase.h }; }
    throw new Error("no reader for ." + ext); }
  async load(name) { const it = this.items.get(name); if (it) return it.value;
    const bytes = new Uint8Array(await (await fetch(this.base + name, { cache: "no-store" })).arrayBuffer()), value = await this.read(name, bytes);
    value.v = 1; this.items.set(name, { value, hash: hashOf(bytes) }); return value; }
  on(name, fn) { (this.fns.get(name) || this.fns.set(name, []).get(name)).push(fn); }
  async check() { let n = 0;
    for (const [name, it] of this.items) { const bytes = new Uint8Array(await (await fetch(this.base + name, { cache: "no-store" })).arrayBuffer()), hs = hashOf(bytes); if (hs === it.hash) continue;
      const fresh = await this.read(name, bytes), v = it.value.v + 1; for (const k of Object.keys(it.value)) delete it.value[k]; Object.assign(it.value, fresh, { v }); it.hash = hs; n++;
      for (const fn of this.fns.get(name) || []) fn(it.value); }
    return n; }
  watch(ms = 1000) { this.stop(); const tick = async () => { try { await this.check(); } catch (e) { console.warn("art reload: " + e.message); } this.timer = setTimeout(tick, ms); }; this.timer = setTimeout(tick, ms); }
  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; }
}
const hashOf = (b) => { let h = 2166136261 >>> 0; for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 16777619) >>> 0; } return h + ":" + b.length; };
PX.ArtLibrary = ArtLibrary;
})(typeof self !== "undefined" ? self : this);
