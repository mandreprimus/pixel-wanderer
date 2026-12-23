/* Pixel Wanderer: the eight travelers, the critters, the dragon and the colossus, pre-rendered
 * to RGBA with automatic selective outlines. Travelers (travellers.js) take one frame per road pixel.
 * The road NPCs retain their eight-frame gait.
 * Outlines are selective (Arne Jansson, Derek Yu): each edge pixel is a dark, cooler shade
 * of the colour it borders rather than one black, lighter along the top where the light falls,
 * coloured around things that glow, darkest under the feet. Shadow keys (a lowercase letter
 * under its capital) are re-derived along a hue-shifted ramp, so shade is cooler, not greyer. */
(function (G) {
"use strict";
const PW = G.PW;
const { Layer, ramp, rgb2hsv, inPoly, segDist, stampLine, blob, masonry } = PW;

const OUTLINE = [34, 26, 38];
const WALK_FRAMES = 14;                                 // (the stride of what has none of its own)

/* The eight travellers: where each is at home, how many road pixels to a stride (their frames, one a pixel), where a lantern they are given
 * hangs, how high above the feet a hat sits (none: they have their own). How they look: made in the round in forge/travellers.js, their frames in travellers.js. */
const CHARS = {
  wanderer: { plays: true, crown: 20, home: ["greenmere", "bramblemoor", "tidewatch"], lantern: [6, -8], fringe: true },
  pilgrim: { home: ["glimmerfen", "jadestep", "frostspire"], alwaysLight: [9, -26] },
  fox: { plays: true, crown: 17, home: ["emberwood", "bramblemoor", "greenmere"], lantern: [6, -7] },
  golem: { crown: 22, home: ["frostspire", "rustfield", "skyreach", "cinderveil"], lantern: [11, -6] },
  moth: { plays: true, crown: 18, home: ["mycelium", "emberwood", "saltglass"], lantern: [6, -8] },
  shroom: { plays: true, crown: 15, home: ["mycelium", "glimmerfen", "jadestep"], lantern: [6, -5] },
  otter: { crown: 17, home: ["reedwater", "glimmerfen", "tidewatch"], lantern: [5, -8] },
  lamplighter: { home: ["emberwood", "jadestep", "greenmere", "reedwater"], alwaysLight: [9, -20], pole: true, look: "lamp" },
};
for (const k in CHARS) CHARS[k].cycle = PW.TRAVELLERS[CHARS[k].look || k].cycle;

// The same plant in sprite space and on the road (prints, puddles, kicked leaves).
// Split odd cycles on whole road pixels. The extra tick belongs to the near foot.
function support(distance, d) {
  const cycle = d?.cycle || WALK_FRAMES, half = Math.ceil(cycle / 2);
  const tick = distance % cycle, far = tick >= half;
  const length = far ? cycle - half : half, age = far ? tick - half : tick;
  return { index: 2 * Math.floor(distance / cycle) + Number(far), length, age,
    contact: Math.floor(length / 2) - age };
}
PW.walkSupport = (distance, kind) => support(distance, CHARS[kind] || NPCS[kind]);
PW.stepIndex = (distance, kind) => PW.walkSupport(distance, kind).index;
PW.plantedFoot = (x, distance, flip, kind) => {
  const foot = PW.walkSupport(distance, kind);
  return Math.round(x + (flip ? -1 : 1) * foot.contact);
};

const lightOffsets = new WeakMap();
PW.carriedLight = frame => lightOffsets.get(frame);
PW.walkFrame = (dist, n) => Math.floor(dist) % n;   // (which of n frames of the walk: one a road pixel)

/* A traveller's frame, unpacked once (travellers.js): each pixel its stuff, colour, facing, depth and the sky it is shut from. lids: where its eyes close. */
const unpacked = new Map();
function travelerFrame(kind, pose, frame, cloth = 0, small = false) {
  const T = PW.TRAVELLERS[CHARS[kind]?.look || kind], own = pose === "breathe" ? "stand" : pose, list = (small && T.frames[own + "@s"]) || (cloth && T.frames[own + "@" + Math.max(-2, Math.min(2, cloth))]) || T.frames[own], n = pose === "breathe" ? 1 : list[frame % list.length] ? frame % list.length : list.findIndex(Boolean);
  return unpack(list[n], T.inks);
}
function unpack(p, inks) {
  let out = unpacked.get(p); if (out) return out;
  const [w, h, light, lids, packed] = p, s = atob(packed), L = new Layer(w, h); L.x0 = 0; let q = -1, mat = null, run = [];
  const runs = [], flush = () => { if (run.length) { runs.push([mat, run]); L.material(mat, () => { for (const r of run) L.hit(...r); }); } run = []; };
  const shut = []; for (let i = 0; i < s.length;) { let g; do { g = s.charCodeAt(i++); q += g; } while (g === 255); q++; const [m, c, e] = inks[s.charCodeAt(i++)], nx = s.charCodeAt(i++) / 127 - 1, ny = s.charCodeAt(i++) / 127 - 1, z = (s.charCodeAt(i++) - 120) / 2, oc = s.charCodeAt(i++) / 255;
    if (m !== mat) { flush(); mat = m; } run.push([q % w, Math.floor(q / w), z, nx, ny, c, e ? true : false]); if (oc) shut.push([q, oc]); }
  flush(); for (const [i, oc] of shut) L.occlude(i, oc);
  out = L.arrays(); out.runs = runs; out.lids = lids.map(([x, y, k]) => [x, y, inks[k][1]]); if (light) lightOffsets.set(out, [light[0] - w / 2, light[1] - h + 1]);
  unpacked.set(p, out); return out;
}

/* The people of the road (src/folk.js), and how many road pixels to a stride of theirs. */
const NPCS = {}; for (const k in PW.TRAVELLERS) if (!CHARS[k] && k !== "lamp") NPCS[k] = { cycle: PW.TRAVELLERS[k].cycle };


/* Shadow keys along the ramp: a lowercase key that is a darker shade of its capital keeps its value
 * but takes the ramp's cooler hue. Different materials that merely share a letter are left alone. */
function rampPalette(pal) {
  const out = Object.assign({}, pal), lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  for (const k of Object.keys(pal)) {
    const U = k.toUpperCase();
    if (k === U || !pal[U] || !Array.isArray(pal[k])) continue;
    const lo = pal[k], hi = pal[U], hl = rgb2hsv(lo[0] / 255, lo[1] / 255, lo[2] / 255), hh = rgb2hsv(hi[0] / 255, hi[1] / 255, hi[2] / 255);
    const dh = Math.abs(((hl[0] - hh[0] + 540) % 360) - 180);
    if (lum(lo) >= lum(hi) || (hh[1] > 0.1 && dh > 30)) continue;
    out[k] = ramp(hi, Math.max(0.35, lum(lo) / Math.max(1, lum(hi))));
  }
  return out;
}


/* The same selective outline for any RGBA image (props, buildings): each edge pixel is a dark,
 * cooler shade of the colour it borders, lighter along the top, darkest along the base. */
function seloutRGBA(a) {
  const { w, h, rgba } = a, out = new Uint8ClampedArray(rgba), mid=a.mid?.slice();
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && rgba[(y * w + x) * 4 + 3] > 0;
  const col = (x, y) => { const i = (y * w + x) * 4; return [rgba[i], rgba[i + 1], rgba[i + 2]]; };
  let base = 0;
  for (let y = h - 1; y >= 0 && !base; y--) for (let x = 0; x < w; x++) if (on(x, y)) { base = y; break; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (on(x, y)) continue;
    let o = null;
    if (on(x - 1, y)) o = ramp(col(x - 1, y), 0.36);
    else if (on(x + 1, y)) o = ramp(col(x + 1, y), 0.36);
    else if (on(x, y - 1)) o = y > base ? OUTLINE : ramp(col(x, y - 1), 0.36);
    else if (on(x, y + 1)) o = ramp(col(x, y + 1), 0.55);
    if (!o) continue;
    const i = (y * w + x) * 4;
    if(mid) {
      const j=i/4;
      mid[j]=mid[on(x-1,y)?j-1:on(x+1,y)?j+1:on(x,y-1)?j-w:j+w];
    }
    out[i] = o[0]; out[i + 1] = o[1]; out[i + 2] = o[2]; out[i + 3] = 255;
  }
  return Object.assign({}, a, { rgba: out, mid });
}

/* One frame of anyone who walks the road, feet on the last row but one (the outline's below). Pose: walk | stand | breathe | sit | lie, and the travellers' gestures (folk.js GESTURES: bow, crouch, up, play); small: as they
 * stand in a scene set back from the road, without what they carry. */
const charFrame = (kind, pose = "walk", frame = 0, cloth = 0, small = false) => travelerFrame(kind, pose, frame, cloth, small);
const npcCache = {}, npcFrames = (kind) => npcCache[kind] || (npcCache[kind] = framesOf(kind));
/* Someone's frames by pose, each unpacked when it is first looked at. */
function framesOf(k) {
  const list = (n, of) => { const a = new Array(n); for (let i = 0; i < n; i++) Object.defineProperty(a, i, { enumerable: true, configurable: true, get: () => { const v = of(i); Object.defineProperty(a, i, { value: v, enumerable: true }); return v; } }); return a; };
  return { walk: list((CHARS[k] || NPCS[k]).cycle, (f) => charFrame(k, "walk", f)), stand: list(2, (f) => charFrame(k, f ? "breathe" : "stand")), sit: list(1, () => charFrame(k, "sit")), lie: list(1, () => charFrame(k, "lie")), ...(CHARS[k] ? Object.fromEntries(Object.keys(PW.GESTURES).map((g) => [g, list(1, () => charFrame(k, g))])) : {}) };
}
const allCharFrames = () => { const out = {}; for (const k of Object.keys(CHARS)) out[k] = framesOf(k); return out; };

/* ---------------------------------------------------------------- animals */
/* The animals (beasts.js, their frames in travellers.js): [0] standing, [1] its head down to eat or look, then its walk, one frame a road pixel. */
const CRITTERS = {}; for (const k in PW.WILDLIFE) CRITTERS[k] = { cycle: PW.WILDLIFE[k].cycle };
PW.beastStep = (dist, n) => 2 + Math.floor(Math.abs(dist)) % (n - 2);   // (which of its n frames, so far along)
/* A songbird in flight, facing right: two beats of its wings (tableaux.js). */
const birdFlyFrames = () => [0, 1].map((f) => PW.madePic("songbird-fly@" + f));
const critterFrames = (kind) => PW.WILDLIFE[kind].frames.all.map((p) => unpack(p, PW.WILDLIFE[kind].inks));

Object.assign(PW, { birdFlyFrames, seloutRGBA, NPCS, npcFrames, CHARS, WALK_FRAMES, CRITTERS, charFrame, allCharFrames, critterFrames, unpack });
})(typeof self !== "undefined" ? self : this);
