/* Generated art in the game, on trial (the engine's IMAGEGEN.md; forge/ holds the pictures, tools/forge/forge.py makes
 * them). Off unless the page is opened with ?forge=KIND:NAME[,KIND:NAME] - then forge/clean/NAME.js (written by forge.py:
 * every pixel's colour, material and facing) is loaded, and the vista of that KIND is that picture instead of its
 * painters. The TV never asks for it.
 *   PW.forgeCard(kind, R?) -> { w, h, p?, fit?, smoke?, a: the card's arrays (rgba, emit, mid, mat, leaf, nrec, nhas, rule) }
 * Lit as the land is (11 Dec): every pixel rule 9 - looking as painted under the reference light (the upper right, the
 * light the paint-over was made in) and moved from there by the hour's sun on its facing; without a rule the sun's
 * direction never reached it, and its grass stood flat beside the meadow's. The living colours are the country's: grass
 * and leaf pixels (forge.py tone: each one's place on its material's ramp) take the country's grass and foliage of the
 * season R gives - snow lying, autumn turning - as the game's own painters do.
 * (fit: the id of the vista's own card this repaints, pixel for pixel in its box - it takes that card's place, its life kept) */
(function () {
"use strict";
const PW = self.PW;
PW.forgeUse = {};
// which vistas are generated art: forge/vistas.json ({ KIND: NAME }, the pieces the maker has passed - TODO 7.1), and on top
// of it ?forge=KIND:NAME[,..] for trials. Each piece's data (a few hundred KB) loaded at start: a vista composed before its
// data came is drawn by its painters for that visit.
if (typeof document !== "undefined" && document.createElement && typeof fetch !== "undefined") {
  const use = (kind, name) => { if (!kind || !/^[\w-]+$/.test(name || "")) return; PW.forgeUse[kind] = name;
    const s = document.createElement("script"); s.src = "forge/clean/" + name + ".js"; document.head.appendChild(s); };
  const q = typeof location !== "undefined" && location.search ? new URLSearchParams(location.search).get("forge") : null;
  const trial = q ? q.split(",").map((pair) => pair.split(":")) : [];
  fetch("forge/vistas.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((m) => {
    for (const [kind, name] of Object.entries(m || {})) if (!trial.some((t) => t[0] === kind)) use(kind, name);
    for (const [kind, name] of trial) use(kind, name); });
}
const bytes = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
// a material's ramp in a country's season: its tone 0..1 from deepest to lightest, as the land's own (regions.js ramp)
const RAMP = { grass: (R) => R.grass, leaf: (R) => (R.fol && R.fol[0]) || R.grass };
// a packed piece (forge.py pack: a run-length mask of its painted pixels, and for those its colour from a palette, material,
// tone, facing and light, each stream run-length coded) unpacked to the whole arrays, once (kept as base64 as the old form)
const unrle = (b64) => { const b = bytes(b64); let n = 0; for (let i = 1; i < b.length; i += 2) n += b[i]; const o = new Uint8Array(n);
  for (let i = 0, k = 0; i < b.length; i += 2) { o.fill(b[i], k, k + b[i + 1]); k += b[i + 1]; } return o; };
const b64of = (u) => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); };
function unpack(F) {
  const P = F.pk, n = F.w * F.h, mask = unrle(P.mask), ci = unrle(P.ci), mi = unrle(P.mi), tn = unrle(P.tone), nx = unrle(P.nx), ny = unrle(P.ny), em = P.emit ? unrle(P.emit) : null;
  const rgba = new Uint8Array(n * 4), MI = new Uint8Array(n), T = new Uint8Array(n), NR = new Uint8Array(n * 2), E = new Uint8Array(n);
  for (let i = 0, k = 0; i < n; i++) { if (!mask[i]) continue; const c = (ci[k] - 1) * 3;
    rgba[i * 4] = P.pal[c]; rgba[i * 4 + 1] = P.pal[c + 1]; rgba[i * 4 + 2] = P.pal[c + 2]; rgba[i * 4 + 3] = 255;
    MI[i] = mi[k]; T[i] = tn[k]; NR[i * 2] = nx[k]; NR[i * 2 + 1] = ny[k]; if (em) E[i] = em[k]; k++; }
  F.rgba = b64of(rgba); F.mi = b64of(MI); F.tone = b64of(T); F.nrec = b64of(NR); if (em) F.emit = b64of(E); F.nq = 1; delete F.pk;
}
// one card's arrays from its data (a single piece, or one band of a banded one), coloured for the country's season R
function decode(F, R) {
    if (F.pk && !F.rgba) unpack(F);
    const n = F.w * F.h, rgba = new Uint8ClampedArray(bytes(F.rgba).buffer), mi = bytes(F.mi), nb = bytes(F.nrec), tone = F.tone ? bytes(F.tone) : null;
    const nrec = F.nq ? Float32Array.from(new Int8Array(nb.buffer, 0, n * 2), (v) => v / 127) : new Float32Array(nb.buffer, 0, n * 2), mats = F.mats.map((m) => (R && R.snow && m === "grass" ? "snow" : m));
    const ids = mats.map((m) => PX.matId(m)), bytesOf = mats.map((m) => PX.materialByte(m));
    const emit = F.emit ? bytes(F.emit) : new Uint8Array(n);   // (its windows: lamps lit after dusk, 254)
    const mid = new Uint8Array(n), mat = new Uint8Array(n), leaf = new Uint8Array(n), nhas = new Uint8Array(n), rule = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const k = mi[i]; if (!k || rgba[i * 4 + 3] < 128) continue;
      mid[i] = ids[k - 1]; mat[i] = bytesOf[k - 1]; nhas[i] = 1; rule[i] = 9; if (mats[k - 1] === "leaf") leaf[i] = 1;
      // snow lying: on what faces the sky (the model's facing: up more than across) - roofs, ledges, the tops of walls  (rock sheds snow steeper than ~45 deg: -0.7 for stone, 11 Dec - the glacier's black mountains came out white)
      const roof = ["slate", "reed", "tile"].includes(F.mats[k - 1]);   // (a roof holds it at a steeper pitch than rock or a wall top)
      if (R && R.snow && !emit[i] && nrec[i * 2 + 1] < (roof ? -0.15 : F.mats[k - 1] === "stone" ? -0.7 : -0.45) && (roof || ["stone", "wood", "leaf" ].includes(F.mats[k - 1]))) {
        const c = PW.ramp(R.grass, 0.86 + 0.22 * (tone ? tone[i] / 255 : 0.5)); rgba[i * 4] = c[0]; rgba[i * 4 + 1] = c[1]; rgba[i * 4 + 2] = c[2];
        mid[i] = PX.matId("snow"); mat[i] = PX.materialByte("snow"); leaf[i] = 0; continue; }
      const rp = R && tone && RAMP[F.mats[k - 1]]; if (rp) { const c = PW.ramp(rp(R), 0.62 + 0.5 * tone[i] / 255); rgba[i * 4] = c[0]; rgba[i * 4 + 1] = c[1]; rgba[i * 4 + 2] = c[2]; } }
    // its distance in its colours, as the air does it: each colour a share of the way toward the country's far colour
    // (12%), its saturation held to the land's middle distance's (regions.js DEPTH_TONES mid: 0.62) and its values off black
    // and white (0.2-0.94), its clusters kept. (Turning its hue toward the far colour, as depthTones does, took warm stone
    // round the wheel through green: the castle went yellow-green, 11 Dec.) Without it the generated castle stood out
    // sharper than the hills beside it (Antigravity's review). The air's haze over it is the engine's, by its pace.
    // (by its pace: from the middle distance's at pace 0.25 a little further at 0.1 - 24% to the far colour, saturation
    // 0.45; the canyon's far walls stood at 1.2 km as vivid as the butte, 11 Dec)
    if (R) { const far = R.far || R.mid, ground = new Set([PX.matId("grass"), PX.matId("snow")]);   // (not its ground: the meadow's own, to meet its floor)
      const t = Math.max(0, Math.min(1, (0.25 - (F.p || 0.3)) / 0.15)) ** 1.5, mix = 0.08 + 0.08 * t, cap = 0.62 - 0.12 * t, v0 = 0.12 + 0.04 * t, vs = 0.82 - 0.06 * t;   // (7.2b, 13 Dec: at 0.12-0.24 and values off 0.2-0.26 the lavafall's basalt wall stood pale lilac at noon, the peaks washed - the haze by pace does the rest)   // (gently: the engine's haze by pace does the rest - done twice, the canyon's towers washed to flat pink)
      for (let i = 0; i < n; i++) { if (rgba[i * 4 + 3] < 128 || ground.has(mid[i]) || emit[i]) continue;
        const m = [0, 1, 2].map((k) => (rgba[i * 4 + k] * (1 - mix) + far[k] * mix) / 255); let [h, sat, v] = PW.rgb2hsv(...m);
        sat = Math.min(cap, sat); v = v0 + vs * v; const c = PW.hsv2rgb(h, sat, v);
        rgba[i * 4] = Math.round(c[0] * 255); rgba[i * 4 + 1] = Math.round(c[1] * 255); rgba[i * 4 + 2] = Math.round(c[2] * 255); } }
    return { w: F.w, h: F.h, rgba, emit, mid, mat, leaf, nrec, nhas, rule };
}
PW.forgeCard = function (kind, R) {
  const name = PW.forgeUse[kind], F = name && PW.FORGE && PW.FORGE[name]; if (!F) return null;
  const key = R ? JSON.stringify([R.grass, R.fol, R.snow, R.far]) : "";
  if (F.aKey !== key) { if (F.cards) for (const C of F.cards) C.a = decode(C, R); else F.a = decode(F, R); F.aKey = key; }
  return F;
};
})();
