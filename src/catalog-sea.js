/* Pixel Wanderer catalog: the open sea off Tidewatch. The sea there is a band of the far layer, flat glossy water to the
 * horizon (engine.drawSea: the live plane on the one wave field); what is out on it is drawn here at the far hills' pace,
 * on the rows that are sea, and only on the columns where the far layer leaves the sea open at its waterline - so a headland or
 * an island hides a boat that sails behind it, and nothing sits on the land. Each is drawn in the scene's light
 * (blitProp, litCss); the one mirror (reflect.js) shows them in the water. Sizes are a mile out: a boat ten rows tall.
 *   sea-sails   common: one to three boats under sail, crossing slowly, six rigs (PW.sailboat), riding lights after dusk
 *   whale       uncommon: a whale's back rolling up, its spout drifting downwind, at the last its flukes as it sounds
 *   sea-serpent legendary: humps in a line moving through the swell, and once the head on its long neck rising to look
 *   great-ebb   legendary: the sea goes out past the horizon and comes back; the islands' feet stand in wet sand */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, Rng, EV, prop, blitProp } = PW;
const { day, dusk, dawn, is, all, calm } = EV;
const PAR_FAR = 0.08, CW = PW.CHUNK_W || 256;

/* The open sea at screen column sx: [top, bottom] rows of the live sea (engine.drawSea, behind the far layer) that the far
 * layer leaves clear there, from the horizon down, or null (an island or a headland stands there, or the piece is not built). */
const ebbing = (E) => E.events.mods && E.events.mods.ebb > 0.02;   // the great ebb: no sea out there to sail on, only sand
function seaCol(E, sx) {
  if (ebbing(E)) return null;
  const w = E.world, wx = Math.floor(w.camX * PAR_FAR + sx), k = Math.floor(wx / CW), c = E.chunks.get(E.key(w.scene, "far", k));
  if (!c || c.empty || !c.rgba) return null;
  const cx = wx - k * CW, top = Math.round(H * 0.60);
  if (c.rgba[(top * c.w + cx) * 4 + 3] > 0) return null;
  let y = top; while (y + 1 < Math.min(c.h, PW.G0 + 2) && !c.rgba[((y + 1) * c.w + cx) * 4 + 3]) y++;
  return [top, y];
}
/* A touch on the sea at screen (x, y): the one wave field takes it (rings, a wake). */
const pokeSea = (E, x, y, amt) => { const pw = E.planeW && E.planeW[E.world.region]; if (pw && x >= 0 && x < W) pw.poke(Math.round(x), Math.round(y), amt); };
/* While a sea entry draws on a beach's open sea (engine: after drawSea, clipped to the beach), the whole column is sea
 * from the horizon to the shore: the plane's rows, not the far layer's. */
let PLANE = false;
const planeCol = () => [Math.round(H * 0.60), PW.G0 + 18];
/* Clip the drawing to the columns from a to b whose row y is open sea (the waterline of what is drawn). */
function clipSea(E, a, b, y) {
  const g = E.g; g.save(); g.beginPath(); let any = false;
  if (PLANE) { if (ebbing(E)) { g.rect(0, 0, 0, 0); g.clip(); return false; } g.rect(0, 0, W, H); g.clip(); return true; }
  for (let x = Math.max(0, Math.floor(a)); x <= Math.min(W - 1, Math.ceil(b)); x++) { const s = seaCol(E, x); if (s && y >= s[0] && y <= s[1] + 1) { g.rect(x, 0, 1, H); any = true; } }
  g.clip(); return any;
}
const seaRow = (E, sx, f) => { const s = PLANE ? (ebbing(E) ? null : planeCol()) : seaCol(E, Math.max(0, Math.min(W - 1, Math.round(sx))));
  return s ? Math.round(s[0] + 2 + (Math.min(s[1], Math.round(H * 0.60) + 40) - s[0] - 2) * f) : null; };
// the pace of a thing afloat at row y: the sea is a level plane, so its row says how far out it lies (never past the far layer)
const seaPar = (y) => Math.max(PAR_FAR, (y - PW.HORIZON) * PW.CAM.D0 / (PW.CAM.HC * PW.CAM.F));
// (the depth's haze is there to set one range of land off from the next; on open water the row tells the distance already, and a wet back a few hundred metres out is near black)
const SEA_AIR = 0.3;
/* A back breaking the water: an arch about column cx, half as wide as hw, its middle hh rows high over the picture's foot row, turned out as a round body is. */
function arcOf(L, cx, hw, foot, hh, c) {
  for (let i = 0; i < Math.round(hw * 2); i++) { const u = (i + 0.5 - hw) / hw, n = Math.max(1, Math.round(hh * Math.sqrt(1 - u * u))), x = Math.round(cx - hw + i);
    L.faced((xx, yy) => [u * 0.8, -Math.sqrt(1 - u * u) * (1 - (yy - (foot - n)) / Math.max(2, hh)) * 0.95], () => L.rect(x, foot - n, x + 1, foot, c)); }
}
/* Where on screen the sea was open water in the last frame (the G-buffer: water, in the far or water stage, not covered
 * by a dune or a cliff in front): a whale comes up there, not behind the land. */
function openSeaX(E, f, r) {
  const q = E.gbAsk(), SI = PW.GB_STAGE_ID;
  for (let k = 0; k < 24; k++) { const x = Math.round(W * (0.15 + 0.7 * r.random())), s = seaCol(E, x), y = s ? Math.round(s[0] + 2 + (Math.min(s[1], Math.round(H * 0.60) + 40) - s[0] - 2) * f) : Math.round(H * 0.60) + 6 + Math.round(30 * f);
    if (!q) return x; const j = y * W + x, st = q.s(j); if ((st === SI.far || st === SI.water) && PW.liquid(q.m(j))) return x; }
  return Math.round(W * (0.3 + 0.4 * r.random()));
}

// the boats, one picture per rig and heading, drawn in neutral light (the scene lights them); under 16 px: no outline
const MAST = {};                                        // each picture's masthead, in its own pixels (its riding light)
for (const rig of PW.RIGS) for (const dir of [1, -1]) { const name = `sea-${rig}${dir > 0 ? "" : "-l"}`; prop(name, 20, 18, (L) => { MAST[name] = PW.sailboat(L, 10, 16, rig, 1, dir); }, false); }

const ON_SEA = ["tidewatch"];
const notStorm = (w) => w.weather !== "storm" && w.weather !== "fog";

const CAT = [
  { id: "sea-sails", variants: 6, name: "Sails on the sea", tier: "common", regions: ON_SEA, when: (w) => (day(w) || dusk(w) || dawn(w)) && notStorm(w), dur: 240, layer: "far",
    // one to three boats crossing at their own speeds (a pixel or two a second: as slow as the clouds), on their own
    // lines out to sea (further out, smaller steps up the band), coming in past the edge of the view
    init(e, E) { const r = new Rng(e.seed + 3), n = 1 + r.integers(3), w = E.world;
      e.boats = []; for (let k = 0; k < n; k++) { const dir = r.random() < 0.5 ? 1 : -1;
        e.boats.push({ rig: PW.RIGS[(e.seed + k * 7 + r.integers(6)) % 6], dir, f: 0.05 + r.random() * 0.4, trim: .4 + r.random() * .35, v: 0,
          x0: w.camX * PAR_FAR + (dir > 0 ? -24 - k * 70 - r.random() * 40 : W + 24 + k * 70 + r.random() * 40) }); } },
    draw(e, E, LS) {
      const w = E.world, t = e.t; let alive = false;
      for (const b of e.boats) {
        const pw = E.planeW?.[w.region], scale = PW.CAM.pxPerM(PAR_FAR);
        if (b.frame !== E.profN) {
          const dt = E.dtLast ?? 0, current = E.coast?.current || 0;
          const air = E.life?.velocityAt(b.x0 - w.camX * PAR_FAR, PAR_FAR) || 0;
          const relative = air - b.v, trim = relative * b.dir > 0 ? b.trim : .25 * b.trim;
          const drive = b.dir * trim * Math.abs(relative);
          b.v += (current + drive - b.v) * -Math.expm1(-dt / 3);
          b.x0 += b.v * scale * dt;
          b.frame = E.profN;
        }
        const x = E.snap(b.x0 - w.camX * PAR_FAR);
        if (x < -30 || x > W + 30) { if (b.dir > 0 ? x < W : x > 0) alive = true; continue; }
        alive = true;
        const y = seaRow(E, x, b.f); if (y == null) continue;
        const bob = pw ? Math.round(pw.F.at(pw.colOf(x,y),y-pw.yW)) : 0, name = `sea-${b.rig}${b.dir > 0 ? "" : "-l"}`;
        if (!clipSea(E, x - 10, x + 10, y)) { E.g.restore(); continue; }
        blitProp(E, name, x, y + 2 + bob, LS, { par: PAR_FAR, shadow: false });   // (afloat: the sea shows its mirror and takes no clean shadow, and the far layer has no ground shadow)
        if (pw && b.wake !== pw.F.tick) {
          pokeSea(E, x - b.dir * 5, y + 3, Math.min(.5, .25 * Math.abs(b.v - (E.coast?.current || 0))));
          pw.F.wake(pw.colOf(x - b.dir*5, y+3), Math.round(y+3)-pw.yW, b.v - (E.coast?.current || 0));
          b.wake = pw.F.tick;
        }
        E.g.restore();
        const hd = MAST[name]; if (hd) { E.g.fillStyle = PW.lampCss([255, 222, 150], [150, 140, 120], LS, E.lampOn || 0, "lantern");
          E.g.fillRect(E.snap(x - 10) + hd[0], y + 2 + bob - 17 + hd[1] - 1, 1, 1); }   // its riding light
      }
      return alive && e.t < 600;
    } },
  { id: "whale", variants: 2, name: "A whale blowing", tier: "uncommon", regions: ON_SEA, when: (w) => day(w) && notStorm(w), dur: 200, layer: "far",
    // a whale travelling slowly along the coast: every twenty seconds or so its back rolls up and over, and as it
    // breaks the surface it blows - a column of spray that rises, opens and drifts downwind, thinning (speed <-> degree:
    // all of it over seconds). At the end its flukes lift clear as it sounds. A humpback (bushy blow) or a fin whale (tall).
    init(e, E) { const r = new Rng(e.seed + 5); e.kind = e.v ?? r.integers(2); e.f = 0.25 + r.random() * 0.3; e.x0 = E.world.camX * PAR_FAR + openSeaX(E, e.f, r); e.dir = r.random() < 0.5 ? 1 : -1; },
    draw(e, E, LS) {
      const g = E.g, w = E.world, t = e.t, x = E.snap(e.x0 + e.dir * t * 0.6 - w.camX * PAR_FAR), y = seaRow(E, x, e.f); if (y == null) return t < e.dur;
      const per = 22, ph = (t % per) / per, last = t > e.dur - per, back = [50, 58, 72], spray = [250, 252, 255];
      if (!clipSea(E, x - 14, x + 14, y)) { g.restore(); return t < e.dur; }
      g.restore();
      if (!PLANE && ph < 0.3 && PW.hash01(Math.floor(t * 4), e.seed % 997) < 0.5) pokeSea(E, x + e.dir * (PW.hash01(Math.floor(t * 4), e.seed % 997 + 5) * 10 - 5), y + 1, 0.8);   // its back breaking the surface
      // the back: up over 0.05..0.35 of each breath, a low dark arc (its dorsal fin on its last third) that rolls along
      if (ph < 0.35) { const k = Math.sin(Math.PI * Math.min(1, ph / 0.35)), len = Math.round(5 + 11 * k);
        const fin = k > 0.6 ? 1 : 0;
        PW.drawn(E, `whale|${len}|${fin}`, len, 5, x, y, LS, (L) => L.material("wet hide", () => {   // (drawn heading right)
          arcOf(L, len / 2, len / 2, 5, 3, back); if (fin) L.faced([0, -0.3], () => { L.rect(4, 0, 5, 3, back); L.px(3, 1, back); }); }), { flip: e.dir < 0, par: seaPar(y), ground: 0, air: SEA_AIR }); }   // its dorsal fin on its last third
      // the blow: rising for the first second and a half, then hanging and drifting with the wind as it thins
      if (ph < 0.4) { const age = ph * per, hgt = e.kind ? 16 : 11, wd = e.kind ? 1 : 4, rise = Math.min(1, age / 1.5), drift = (E.life?.driftAt(x,PAR_FAR,6) || 0) * Math.max(0, age - 1);
        const a = Math.max(0, 1 - Math.max(0, age - 2) / 6) * 0.95;
        if (a > 0.05) for (let r = 0; r < Math.round(hgt * rise); r++) { const yy = y - 2 - r, spread = Math.round(r > hgt * 0.6 ? wd + (r - hgt * 0.6) * 0.7 : wd * 0.4), dx = drift * (r / hgt);
          // spray is a thin medium, not a surface (each layer under half: the G-buffer leaves it out, as it does mist);
          // its dense core laid twice
          g.fillStyle = PW.litCss(spray, LS, 0.45 * a * (0.7 + 0.3 * PW.hash01(r, Math.floor(age * 2)))); g.fillRect(Math.round(x + dx - spread), yy, spread * 2 + 1, 1);
          if (r < hgt * 0.7) g.fillRect(Math.round(x + dx - Math.max(0, spread - 1)), yy, Math.max(0, spread - 1) * 2 + 1, 1); } }
      // the flukes as it sounds, at the end of the last breath
      if (last && ph > 0.4 && ph < 0.8) { const k = Math.sin(Math.PI * (ph - 0.4) / 0.4), fx = x - e.dir * 5, hh = Math.round(8 * k);
        if (hh > 0) PW.drawn(E, `flukes|${hh}`, 12, hh + 2, fx + 1, y, LS, (L) => L.material("wet hide", () => { L.faced((xx) => [xx < 6 ? -0.4 : 0.4, 0], () => L.rect(5, 2, 7, hh + 2, back));
          if (hh >= 5) L.faced([0, -0.6], () => { L.rect(2, 1, 5, 3, back); L.rect(7, 1, 10, 3, back); L.rect(0, 0, 2, 1, back); L.rect(10, 0, 12, 1, back); }); }), { par: seaPar(y), ground: 0, air: SEA_AIR }); }   // the flukes
      return t < e.dur;
    } },
  { id: "sea-serpent", name: "The sea serpent", tier: "legendary", regions: ON_SEA, when: (w) => (day(w) || dusk(w)) && calm(w) && is("clear", "overcast")(w), dur: 260, layer: "far",
    // humps in a line, each a dark arc rising and falling as the swell of its body runs along it, the whole of it moving
    // slowly up the coast; halfway through the head comes up on its long neck, holds still and looks toward the shore,
    // and goes back under. It comes up out of the water and goes back into it: nothing appears or vanishes.
    init(e, E) { const r = new Rng(e.seed + 9); e.f = 0.3 + r.random() * 0.25; e.x0 = E.world.camX * PAR_FAR + openSeaX(E, e.f, r) + 20; e.dir = r.random() < 0.5 ? 1 : -1; },
    draw(e, E, LS) {
      const g = E.g, w = E.world, t = e.t, x = E.snap(e.x0 + e.dir * t * 0.4 - w.camX * PAR_FAR), y = seaRow(E, x, e.f); if (y == null) return t < e.dur;
      const up = Math.min(1, t / 20, (e.dur - t) / 20), body = [52, 88, 84], belly = [98, 132, 112], n = 4;
      if (!clipSea(E, x - 60, x + 40, y)) { g.restore(); return t < e.dur; }
      g.restore();
      if (!PLANE && PW.hash01(Math.floor(t * 3), e.seed % 991) < 0.6) pokeSea(E, x - e.dir * (Math.floor(PW.hash01(Math.floor(t * 3), e.seed % 991 + 5) * n) * 14 + 6), y + 1, 0.7 * up);   // the humps stir the water
      for (let k = 0; k < n; k++) {                      // the humps, the swell running back along them
        const s = Math.sin(t * 0.5 - k * 1.1), hh = Math.round((3 + 3 * Math.max(0, s)) * up), hx = x - e.dir * (k * 14 + 6), hw = 5 + (k === 0 ? 1 : 0) - (k === n - 1 ? 2 : 0);
        if (hh < 1) continue;
        for (let i = -hw; i <= hw; i++) { const c = Math.round(hh * Math.sqrt(Math.max(0, 1 - (i / (hw + 0.5)) ** 2))); if (c < 1) continue;
          g.fillStyle = PW.litCss(body, LS); g.fillRect(hx + i, y - c + 1, 1, c); }
        g.fillStyle = PW.litCss(belly, LS); g.fillRect(hx - 2, y - hh + 1, 4, 1);   // the light along its back
      }
      const nk = Math.max(0, Math.min(1, (t - e.dur * 0.4) / 8, (e.dur * 0.62 - t) / 8));   // the neck up for a while in the middle
      if (nk > 0) { const nh = Math.round(24 * nk), hx = x + e.dir * 10;
        g.fillStyle = PW.litCss(body, LS);
        for (let r = 0; r < nh; r++) { const lean = Math.round(e.dir * Math.sin(r / 24 * 1.4) * 4); g.fillRect(hx + lean, y - r, r < nh * 0.5 ? 3 : 2, 1); }
        if (nh > 16) { const top = y - nh, hx2 = hx + Math.round(e.dir * Math.sin(1.4) * 4), sx0 = e.dir > 0 ? hx2 : hx2 - 4;
          g.fillRect(sx0, top - 2, 6, 3); g.fillRect(e.dir > 0 ? hx2 + 6 : hx2 - 6, top - 1, 2, 2);   // the head, its snout toward the way it looks
          g.fillStyle = PW.litCss(belly, LS); g.fillRect(sx0, top - 2, 5, 1); g.fillStyle = PW.litCss([20, 24, 28], LS); g.fillRect(e.dir > 0 ? hx2 + 3 : hx2 - 2, top - 1, 1, 1); } }   // its eye
      return t < e.dur;
    } },
  // the great ebb: once in a long while the sea goes out past its lowest water and on, past the horizon - over a few
  // minutes the sand comes up from the shore outward, wet and holding the sky, pools and runnels left in it, the islands
  // standing on their own feet in it; it holds a while and then the sea comes back in, as slowly. (engine.drawSea draws
  // the sand; nothing sails while it is out, and the beach's swash goes still.)
  { id: "great-ebb", name: "The sea gone out past the horizon", tier: "legendary", regions: ON_SEA, when: (w) => day(w) || dusk(w), dur: 720, layer: "far",
    mods: { ebb: (e) => { const u = Math.min(e.t / 240, (e.dur - e.t) / 240, 1); return Math.max(0, u) ** 2 * (3 - 2 * Math.max(0, u)); } },   // out over four minutes, held, back over four
    draw(e) { return e.t < e.dur; } },
];
for (const c of CAT) { c.drawSea = (e, E, LS) => { PLANE = true; try { c.draw(e, E, LS); } finally { PLANE = false; } }; PW.CATALOG.push(c); }
PW.seaCol = seaCol;
})(typeof self !== "undefined" ? self : this);
