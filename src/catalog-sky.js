/* Pixel Wanderer catalog: the rest of the sky, the strange weathers, and the calendar days that
 * belong to the sky. See events.js for how an entry works. */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, HORIZON, HW, HH, Rng, EV } = PW, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const { day, night, dusk, dawn, is, season, warm, cold, snowLies, blooming, inLeaf, turning, insects, breeding, migrating, all, md, windy, fade } = EV;
const any = null;

/* The leviathan's body at moment t, as puffs of cloud in shares of its length: strung nose to tail along a spine that bends as a
 * swimming whale's does, more toward the tail; blunt-headed, a long fin under the shoulder that sweeps down and back, two flukes. */
function leviathanPose(t, dir) {
  const P = [], put = (u, v, r) => P.push([dir * u, v, r]), sin = Math.sin, bend = (s) => 0.05 * s ** 1.6 * sin(2 * Math.PI * (0.85 * s - t / 26)), thick = (s) => 0.088 * sin(Math.PI * Math.min(1, 0.1 + 0.9 * s ** 0.62)) ** 0.8;
  for (let k = 0; k < 26; k++) { const s = k / 25 * 0.9, r = Math.max(0.016, thick(s)); put(0.5 - s, bend(s), r); if (k > 1 && k < 17) put(0.5 - s - 0.012, bend(s) + 0.035 * (k % 3 - 0.6), r * 0.72); }
  const beat = 0.5 + 0.5 * sin(2 * Math.PI * t / 26 + 0.8), at = bend(0.3);
  for (let k = 0; k < 8; k++) { const f = k / 7; put(0.2 - 0.17 * f ** 1.2, at - 0.05 - (0.07 + 0.1 * beat) * f, 0.04 * (1 - 0.6 * f)); }
  const tail = bend(0.92), lift = 0.03 * sin(2 * Math.PI * (0.8 - t / 26));
  for (const side of [-1, 1]) for (let k = 0; k < 6; k++) { const f = k / 5; put(-0.4 - 0.1 * f, tail + lift * f + side * 0.075 * f ** 0.8, 0.03 * (1 - 0.6 * f)); }
  return P;
}
PW.CATALOG.push(
  /* ---- sky */
  { id: "moon-occult", name: "Moon slips behind moon", tier: "legendary", regions: any,
    when: (w) => { const m = w.sky.moon(w.now), r = w.sky.rose(w.now); return night(w) && w.weather === "clear" && m[0] > 10 && r[0] > 10; },
    dur: 600, layer: "none", sky: (e) => ({ occult: Math.round(e.t / e.dur * 40) / 40 }) },
  { id: "fallen-star", name: "Fallen star", tier: "legendary", regions: any, when: all(night, is("clear")), dur: 3 * 3600, layer: "far",
    // it comes down far off, on the hills, and is drawn with them: whatever stands nearer hides it, and its light is one
    // of the world's lights (the pixel lights), not a glow laid over the picture
    init(e, E) { const r = new Rng(e.seed); e.x = E.snap(E.world.camX * 0.08 + r.uniform(W * 0.2, W * 0.6)); E.world.arcs.fallenStar = { at: E.world.now }; },
    draw(e, E) {
      const g = E.g, [x, foot] = EV.onSkyline(E, e), gy = foot - 1;
      if (e.t < 3) {                                    // the fall: down a clean diagonal, its trail a stair of single pixels fading in steps
        const d = Math.round((gy - 10) * (1 - e.t / 3)), hx = x + d, hy = gy - d;
        for (let q = 1; q < 16; q++) E.emit(hx + q, hy - q, 1, 1, [255, 250, 220], [0.8, 0.55, 0.35, 0.2][q >> 2]);
        E.emit(hx - 1, hy - 1, 2, 2, [255, 252, 232], 1);
      } else {                                          // where it lies: a bright grain and its pool of cold light, cooling over its first twenty minutes to a steady glow
        const cool = Math.min(1, (e.t - 3) / 1200), k = (0.88 + 0.12 * Math.sin(E.t * 0.6)) * fade(e, 1e-3, 300) * (1 - 0.35 * cool);
        E.emit(x - 1, gy - 1, 2, 2, [214, 236, 255], k); E.emit(x, gy - 1, 1, 1, [255 - 50 * cool, 255 - 30 * cool, 255], k);}
    } },
  { id: "starstone", name: "The starstone", tier: "arc", regions: any,
    when: (w) => w.arcs.fallenStar && !w.arcs.starstone && w.now - w.arcs.fallenStar.at > 2 * PW.DAY && day(w), dur: 600, layer: "road",
    init(e, E) { e.x = E.world.camX + W + 20; },
    draw(e, E, LS) {
      const w = E.world, y = Math.floor(H * 0.86), sx = E.groundX(e.x - w.camX, y);
      if (!e.got) {
        PW.blitProp(E, "starstone", sx, y, LS);
        const lead = w.lead;
        if (lead && Math.abs(lead.x - e.x) < 8) { w.holdFor(8, true); e.got = true; w.arcs.starstone = true; }
      }
      return !e.got || w.holdLeft > 0;
    } },
  // a cloud among the clouds (stage.js CloudField.add): its body puffs strung along a spine that swims, slow as weather
  { id: "leviathan", name: "Cloud leviathan", tier: "rare", regions: ["skyreach", "frostspire"], when: all(day, is("clear")), dur: 900, layer: "sky",
    init(e, E) {
      const r = new Rng(e.seed), sd = E.sdFrame, CF = E.clouds, dir = CF.rightward ? 1 : -1, A = r.uniform(2200, 2600);
      // (as far off as puts its shadow over the land here, when the sun is low enough for that to be in view)
      const rise = clamp(sd ? 1 / Math.max(0.1, sd.ay) : r.uniform(0.2, 0.3), 0.2, 0.31), Z = A / rise;
      e.cloud = CF.add({ A, Z, span: Z / PX.CAM.F * r.uniform(125, 150), speed: r.uniform(19, 24), beat: 0.7, seed: e.seed & 0xffff, pose: (t) => leviathanPose(t, dir) });
    },
    draw(e) { return !e.cloud.gone; } },
  { id: "moonbow", name: "Moonbow", tier: "rare", regions: ["glimmerfen", "greenmere", "bramblemoor"],
    when: (w) => night(w) && w.sky.moon(w.now)[0] > 5 && ["rain", "storm"].includes(w.weatherPrev) && w.weatherT < 1 && w.weather !== "rain", dur: 300, layer: "sky",
    draw(e, E) {
      const g = E.g, [mx] = PW.skyXY(...E.world.sky.moon(E.world.now)), k = fade(e, 30, 60);
      for (let i = 0; i < 4; i++) E.pxArc(W - mx, HORIZON + 10, 119 - i * 2, 117 - i * 2, true, [[225, 232, 255], 0.16 * k]);   // light, not paint
    } },
  { id: "aurora-water", name: "Aurora in the water", tier: "legendary", regions: ["glimmerfen"], when: all(night, is("clear"), (w) => !(PW.iceCover && PW.iceCover(w.region, w.now) > 0.5)), dur: 3600, layer: "fx",
    draw(e, E) {
      E.world.events.aurora = 5;                        // the aurora comes south for the night
      // its curtains' light in the still water, in columns that shimmer as the folds above move; each row broken a pixel
      // either way by the water's slow movement (as every reflection is), the nearer rows more
      const y0 = Math.round(H * 0.66) + 1, y1 = PW.G0 + 2;
      for (let x = 0; x < W; x += 2) {
        const inten = Math.max(0, Math.sin(x / 7 + E.t * 0.6)) ** 2 * fade(e, 60); if (inten < 0.05) continue;
        const yb = y0 + Math.round((y1 - y0) * (0.4 + 0.6 * inten));
        for (let y = y0; y < yb; y++) { const off = Math.round(Math.sin(E.t * 0.7 + y * 1.3) * Math.min(1, (y - y0) / 6));
          E.emit(x + off, y, 1, 1, [80, 255, 170], 0.28 * inten * (1 - 0.4 * (y - y0) / (y1 - y0))); }
      }
    } },
  { id: "light-bridge", name: "Bridge of light", tier: "rare", regions: ["skyreach"], when: (w) => { const e = w.sun()[0]; return e < 4 && e > -6 && w.date().getHours() >= 12; },
    dur: 50, layer: "far",
    // anchored: two Builder obelisks on the far mesas, and at dusk an arc of light springs between the crystals on
    // their tips. Part of the far landscape (it scrolls with the far hills and sits behind the nearer layers).
    init(e, E) { const r = new Rng(e.seed); e.span = r.uniform(110, 190); e.x0 = E.world.camX * 0.08 + r.uniform(40, W - 40 - e.span); e.h = Math.round(r.uniform(26, 40)); },
    draw(e, E, LS) {
      const g = E.g, k = Math.sin(Math.PI * Math.min(1, e.t / e.dur)), a = E.snap(e.x0 - E.world.camX * 0.08), b = a + Math.round(e.span), base = Math.round(HORIZON + 2), top = base - e.h;
      const st = (c) => PW.litCss(c, LS);
      for (const x of [a, b]) {                                                    // the obelisks: lit on the right, a capstone, a crystal on the tip
        g.fillStyle = st([150, 132, 104]); g.fillRect(x - 2, top, 4, e.h);
        g.fillStyle = st([196, 176, 140]); g.fillRect(x + 1, top, 1, e.h);
        g.fillStyle = st([120, 104, 82]); g.fillRect(x - 3, top - 1, 6, 2);
        E.emit(x - 1, top - 4, 2, 3, [255, 236, 190], 0.5 + 0.5 * k);   // the crystal, waking
      }
      const mid = (a + b) / 2, r = (b - a) / 2, y0 = top - 3;
      const seen = new Set();                                                    // the arc: light in stepped bands of whole pixels, brightest along its line
      for (let q = 0; q <= 160; q++) {
        const t = Math.PI + Math.PI * q / 160, ax = Math.round(mid + Math.cos(t) * r), ay = Math.round(y0 + Math.sin(t) * r * 0.45), key = ax * 999 + ay;
        if (seen.has(key)) continue; seen.add(key);
        for (const [w2, al] of [[3, 0.12], [2, 0.23], [1, 0.5]]) E.emit(ax - (w2 >> 1), ay - (w2 >> 1), w2, w2, [255, 236, 190], al * k);
      }
      return true;
    } },
  { id: "spore-fog", variants: 3, name: "Spore fog", tier: "uncommon", regions: ["mycelium"], when: is("fog"), dur: 900, layer: "back", mods: { particleRate: 3 },
    // one pink murk thickening downward; banks of it lying at three heights; or thinner, with spores rising in columns
    init(e) { const r = new Rng(e.seed + 5); e.v = r.integers(3); e.cols = Array.from({ length: 6 }, () => r.uniform(0, W)); },
    draw(e, E, LS) {                                  // drawn over the far layers, under the road: only the glowing caps show
      const g = E.g, k = fade(e, 40), drift = E.life ? -E.life.airDrift(PW.PAR.far, 40) : E.t * 4;   // carried by the one air (its banks at the far hills' depth and height)
      if (e.v === 1) {
        for (const [y0, a] of [[HORIZON - 20, 0.35], [HORIZON + 4, 0.5], [PW.G0 - 14, 0.6]]) {
          g.fillStyle = PW.litCss([236, 156, 214], LS, a * k);
          for (let x = 0; x < W; x += 3) { const top = y0 + Math.sin((x + drift + y0) / 29) * 3 + Math.sin(x / 11 - E.t * 0.3) * 1.5;
            g.fillRect(x, Math.round(top), 3, Math.round(10 + Math.sin(x / 17 + y0) * 3)); }
        }
        return;
      }
      // thicker toward the ground: in flat bands that meet in ragged strokes, drifting slowly (no smooth gradient, no ruled edge)
      { const n = 7, a1 = e.v === 2 ? 0.42 : 0.7;
        EV.bandWash(g, W, Array.from({ length: n + 1 }, (_, b) => Math.round((PW.G0 + 2) * b / n)), (b) => PW.litCss([230 + b, 150 + b, 210 + b], LS, (0.15 + (a1 - 0.15) * b / (n - 1)) * k), Math.round(drift * 0.2)); }
      if (e.v === 2)                                   // spores rising in columns, each its own small light, leaning downwind as they climb
        for (const cx of e.cols) for (let j = 0; j < 14; j++) { const t = (E.t * 0.06 + j / 14) % 1, y = PW.G0 - t * 90, lean = E.life ? E.life.driftAt(Math.max(0, Math.min(W, cx)), PW.PAR.near, 2 + t * 90 / PW.CAM.pxPerM(PW.PAR.near)) * t / 0.06 : 0;   // (as far as the wind has carried them on their climb)
          E.emit(Math.round(cx + lean + (PW.hash01(j, Math.round(cx)) - 0.5) * (4 + t * 12)), Math.round(y), 1, 1, [255, 214, 240], 0.8 * k * (1 - t * 0.5)); }
    } },
  { id: "sunshower", name: "Sunshower procession", tier: "rare", regions: ["greenmere", "emberwood"], when: all(day, is("clear")), dur: 240, layer: "fx",
    mods: { forceRain: 0.35 },
    draw(e, E) { for (let k = 0; k < 10; k++) E.fx.glow.draw(E.g, -50 + e.t * 2 - k * 11, HORIZON * 2 - 16 + Math.sin(k * 1.3) * 2, 0.6, [255, 210, 130], 0.7); } },
  { id: "cloud-sea", variants: 3, name: "Cloud sea", tier: "uncommon", regions: ["frostspire", "glimmerfen", "jadestep"], when: all(dawn, is("fog")), dur: 1500, layer: "far",
    // a level sea with small waves; the same with summits standing out of it like islands; or great slow billows
    init(e) { const r = new Rng(e.seed + 5); e.v = r.integers(3); e.isl = Array.from({ length: 3 + r.integers(3) }, () => [r.uniform(0, W), r.uniform(10, 26), r.uniform(5, 13)]); },
    draw(e, E, LS) {
      const g = E.g, k = fade(e, 60), top = HORIZON - 14, c = LS.haze.map((v) => Math.round(Math.min(1, v * 1.1 + 0.1) * 255)), rim = LS.haze.map((v) => Math.round(Math.min(1, v * 1.25 + 0.15) * 255));
      for (let x = 0; x < W; x += 2) {
        const y = e.v === 2 ? top + 4 - Math.abs(Math.sin((x + E.t * 1.5) / 31)) * 8 + Math.sin(x / 9) * 0.6 : top + Math.sin(x / 23 + E.t * 0.15) * 2 + Math.sin(x / 7 - E.t * 0.3);
        g.fillStyle = `rgba(${c},${0.85 * k})`; g.fillRect(x, y, 2, H - y);
        if (e.v === 2) { g.fillStyle = `rgba(${rim},${0.7 * k})`; g.fillRect(x, Math.round(y), 2, 1); }
      }
      if (e.v === 1) {                                 // summits out of the sea, the far range's colour, lit on the right
        const dark = LS.top.map((v, i) => Math.round((v * 0.5 + LS.haze[i] * 0.3) * 255));
        for (const [ix, ih, iw] of e.isl) for (let dx = -iw; dx <= iw; dx++) {
          const hgt = ih * (1 - Math.abs(dx) / iw) ** 0.8; if (hgt < 1) continue;
          g.fillStyle = `rgba(${dx > 0 ? dark.map((v) => Math.min(255, v + 18)) : dark},${k})`; g.fillRect(Math.round(ix + dx), Math.round(top + 2 - hgt), 1, Math.round(hgt));
        }
      }
    } },
  { id: "fog-river", name: "Fog river", tier: "rare", regions: ["frostspire"], when: all(dawn, is("fog")), dur: 900, layer: "far",
    init(e) { e.x = new Rng(e.seed).uniform(W * 0.2, W * 0.7); },
    draw(e, E, LS) {
      const g = E.g, k = fade(e, 60), x0 = e.x - e.t * E.world.speed * 0.08 + (E.life ? E.life.velocityAt(Math.max(0, Math.min(W, e.x)), PW.PAR.far, 20) * PW.CAM.pxPerM(PW.PAR.far) * 20 : 0);   // (leaning as far as the wind there carries it while it pours: some twenty seconds' fall)   // poured down the slope, leaning with the air
      g.fillStyle = PW.litCss([240, 244, 250], LS, 0.5 * k);
      for (let j = 0; j < 40; j++) {
        const f = ((j / 40 + E.t * 0.02) % 1), y = 70 + f * (HORIZON - 70), x = x0 - f * 40 + Math.sin(j * 3.1 + E.t) * 4;
        E.pxEllipse(x, y, 8 + f * 10, 3 + f * 3);
      }
    } },
  { id: "hoarfrost", variants: 3, name: "Hoarfrost dawn", tier: "uncommon", regions: ["frostspire", "glimmerfen", "greenmere"], when: (w) => dawn(w) && cold(-1)(w) && w.weatherPrev === "fog", dur: 1800, layer: "ground",
    // everything glittering; diamond dust - ice glints drifting down through the low sun; or a white rime lying over the ground
    init(e) { e.v = new Rng(e.seed + 5).integers(3); },
    // all three lie as rime on the ground (life.frost, laid by the event); everything glitters: the rimed cells catch the
    // light one by one; diamond dust: ice drifting down on the one air, glinting as it turns; rime: thick, no glitter
    draw(e, E, LS) {
      const k = fade(e, 60), L = E.life; if (L) { L.frostForce = Math.max(L.frostForce || 0, k * (e.v === 2 ? 1 : 0.8)); if (e.v !== 2) L.frostGlitter = k; }
      if (e.v !== 1) return;
      const g = E.g; g.fillStyle = PW.litCss([226, 234, 246], LS);   // (each mote carried by the air at its own depth: life.airDrift)
      for (let j = 0; j < 70; j++) { const x = ((PW.hash01(j, 11) * W - (L ? L.airDrift(0.4 + 0.6 * PW.hash01(j, 12), 3) : E.t * 6)) % W + W) % W, y = (PW.hash01(j, 13) * H + E.t * (4 + 5 * PW.hash01(j, 14))) % (H * 0.85);
        const hs = PW.hash01(j, 15), tw = Math.pow(Math.max(0, Math.sin(E.t * 6.283 / (2 + 3 * hs) + hs * 40)), 16);
        if (tw > 0.4) E.emit(Math.round(x), Math.round(y), 1, 1, [255, 255, 250], tw * k); else if (hs < 0.5) g.fillRect(Math.round(x), Math.round(y), 1, 1); }
    } },
  { id: "leaf-whirl", variants: 3, name: "Leaf whirlwind", tier: "uncommon", regions: ["emberwood"], when: all(turning, windy), dur: 14, layer: "fx",
    // a column round the traveller; a low swirl running along the road; or two small ones side by side
    init(e) { e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      const lead = E.world.lead; if (!lead) return false;
      const g = E.g, cols = [[230, 90, 40], [250, 159, 60], [200, 50, 40]].map((c) => PW.litCss(c, LS)), rise = Math.min(1, e.t / 3) * (e.t < e.dur - 3 ? 1 : (e.dur - e.t) / 3);
      const col = (cx, cy, n, sz) => { for (let j = 0; j < n; j++) { const a = E.t * 4 + j * 0.9; g.fillStyle = cols[j % 3];
          g.fillRect(Math.round(cx + Math.cos(a) * (sz + j) / 2) * 2, Math.round((cy - j * 2.2 * rise + Math.sin(a) * 5) / 2) * 2, 2, 2); } };
      const cx = (lead.x - E.world.camX) * 2, cy = (PW.EV.FEET_Y - 10) * 2;
      if (e.v === 1) { const sx = -40 + e.t / e.dur * (HW + 80); for (let j = 0; j < 26; j++) { const a = E.t * 5 + j * 0.7; g.fillStyle = cols[j % 3];
          g.fillRect(Math.round((sx + Math.cos(a) * (20 + j * 1.5)) / 2) * 2, Math.round((cy + 14 - Math.abs(Math.sin(a)) * 10 * rise) / 2) * 2, 2, 2); } return; }
      if (e.v === 2) { col(cx - 50, cy, 13, 8); col(cx + 46, cy + 4, 11, 6); return; }
      col(cx, cy, 22, 14);
    } },
  { id: "mirage", variants: 3, name: "Mirage lake", tier: "uncommon", regions: ["skyreach", "saltglass"], when: (w) => warm(24)(w) && w.weather === "clear" && w.sun()[0] > 35, dur: 600, layer: "far",
    // a lake of sky shimmering on the horizon; a floating city - the far hills drawn up into towers; or the lake holding
    // the hills upside down
    init(e) { const r = new Rng(e.seed + 5); e.v = r.integers(3); e.tw = Array.from({ length: 9 }, () => [r.uniform(0, W), r.uniform(3, 9), r.uniform(1, 3)]); },
    draw(e, E, LS) {
      const g = E.g, k = fade(e, 40), y = HORIZON - 3, sky = LS.top.map((v) => Math.round(v * 255)), dk = LS.haze.map((v, i) => Math.round((v * 0.55 + LS.top[i] * 0.2) * 255));
      for (let r = 0; r < 6; r++) {
        g.fillStyle = `rgba(${sky},${(0.55 - r * 0.07) * k})`;
        for (let x = (r * 7) % 9; x < W; x += 9) g.fillRect(x + Math.sin(E.t * 3 + r + x) * 2, y + r, 6 + (x % 4), 1);
      }
      if (e.v === 1) for (const [tx, th, tw] of e.tw) {   // towers that stretch and shrink in the heat
        const hh = Math.round(th * (0.8 + 0.3 * Math.sin(E.t * 0.9 + tx))); g.fillStyle = `rgba(${dk},${0.6 * k})`;
        g.fillRect(Math.round(tx), y - hh, Math.round(tw), hh); g.fillRect(Math.round(tx - 1), y - 1, Math.round(tw + 2), 1);
      }
      if (e.v === 2) { g.fillStyle = `rgba(${dk},${0.45 * k})`;   // the far hills hanging upside down in it
        for (let x = 0; x < W; x += 2) { const d = Math.round(2 + 3 * (0.5 + 0.5 * Math.sin(x / 19)) + Math.sin(E.t * 2 + x / 3)); g.fillRect(x, y + 1, 2, d); } }
    } },

  /* ---- the sky's calendar days */
  { id: "first-frost", name: "First frost", tier: "calendar", regions: ["greenmere", "emberwood", "bramblemoor"],
    when: (w) => { const s = PW.worldSeason(w.now, w.region, w.epoch); return s.season === "winter" && s.day - PW.YEAR * 0.75 < 1.5 && night(w); },
    dur: 3600, layer: "road",
    // the first rime of the year on the verges (life.frost, glittering), and a little ceremony on the verge ahead: five
    // candles set out in the frost, standing where they were put as the travelers pass
    init(e, E) { e.x = EV.ahead(E, 30, Math.floor(H * 0.835)); },
    draw(e, E, LS) {
      const k = fade(e, 120), L = E.life; if (L) { L.frostForce = Math.max(L.frostForce || 0, k); L.frostGlitter = k * 0.6; }
      for (let j = 0; j < 5; j++) { const y = Math.floor(H * 0.835) + 1 - (j % 2) * 2, x = E.groundX(e.x + j * 8 + (j % 2) * 3 - E.world.camX, y);
        PW.blitProp(E, "lantern-jar", x, y, LS); E.emit(E.snap(x), y - 3, 1, 1, [255, 206, 120], k * (0.8 + 0.2 * Math.sin(E.t * 5 + j * 2.4) * Math.sin(E.t * 3.1 + j)), null, "flame"); }   // (left behind as they walk on; the frost stays the hour)
    } },
  { id: "winter-solstice", name: "Winter solstice", tier: "calendar", regions: any, when: (w) => PW.isAstroDay(w.now, "december") && w.sun()[0] < -4, dur: 3600 * 16, layer: "road",
    draw(e, E, LS) {                                  // a candle in a jar every few paces along both verges, the longest night's road warm between them
      const w = E.world, sp = 52, i0 = Math.floor(w.camX / sp) - 1;
      for (const [row, off] of [[Math.floor(H * 0.835), 0], [Math.floor(H * 0.93), 26]]) for (let i = i0; i < i0 + W / sp + 4; i++) {
        const x = E.groundX(i * sp + off + PW.hash01(i, 4142 + off) * 12 - w.camX, row); if (x < -10 || x > W + 10) continue;
        PW.blitProp(E, "lantern-jar", x, row, LS); E.emit(E.snap(x), row - 3, 1, 1, [255, 206, 120], 0.8 + 0.2 * Math.sin(E.t * 5 + i * 2.4) * Math.sin(E.t * 3.1 + i), null, "flame"); }
    } },
  { id: "spring-equinox", name: "Spring equinox", tier: "calendar", regions: ["greenmere", "emberwood", "jadestep"], when: (w) => PW.isAstroDay(w.now, "march") && day(w), dur: 3600 * 12, layer: "none",
    mods: { particles: "petals", particleRate: 4 } },
);
})(typeof self !== "undefined" ? self : this);
