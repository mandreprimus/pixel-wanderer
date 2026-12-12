/* Pixel Wanderer: lakes and rivers. regions.js ground leaves the water's pixels empty and reports
 * each column's top and bottom (out.lake); here their depths, with light dashes drifting downwind;
 * ice in the cold (what they mirror is laid over at the frame's end: reflect.js, the one way for every mirror). Then what lives there: ducks, boats on the river, fish
 * rising, rain rings, lights reflected as broken streaks at night. (After Kingdom and Sword & Sworcery.) */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, G0 } = PW;
const CW = 256;                                         // chunk width, as engine.js
const mkCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

class Lakes {
  constructor(E) { this.E = E; this.field = new PW.WaveField(); this.dabbed = {}; this.struck = {}; this.calm = -1; this.calmT = -1; }   // field: the surface's waves (water.js)
  /* How still the water is, 0 ruffled to 1 glass. Water goes still when the wind drops (and the wind
   * follows the hour, so calm comes back at its times of day), in spells of calm that come and go by
   * the clock; rain and storm always break it, falling snow mostly. A sheet of water on salt is almost
   * always a mirror. Eased, so a lake smooths over and roughens up again over half a minute. */
  calmNow() {
    const E = this.E, w = E.world;
    if (this.calmT === E.t) return this.calm;
    // the one wind on the water (life.strength, from climate.js windAt) and its lulls (the gust pattern carried with the
    // air: a lull over the water lets it go still); by the world's own time, so a pinned or sped-up world's water keeps it
    const lull = 1 - E.life.gustAt(W / 2), tw = w.now / 1000, spell = 0.5 + 0.3 * Math.sin(tw / 1310 + w.seed % 5) + 0.2 * Math.sin(tw / 487 + 1.7);
    let c = Math.min(1, Math.max(0, (0.36 - E.life.strength) / 0.2)) * Math.min(1, Math.max(0, (spell * 0.6 + lull * 0.4) * 1.7 - 0.35));
    if (["rain", "storm"].includes(w.weather) || (E.events.mods && E.events.mods.forceRain)) c = 0;   // (the drops break it)
    else if (w.weather === "snow") c *= 0.4;
    if (PW.REG[w.region] && PW.REG[w.region].mirror) c = Math.max(c, 0.8);   // a film of water on a flat (the salt): too shallow for the wind to raise a wave
    if (PW.calmOverride != null) c = PW.calmOverride;        // tests
    this.calm = this.calm < 0 || PW.calmOverride != null ? c : this.calm + (c - this.calm) * Math.min(1, (E.dtLast || 0.016) / 30);
    this.calmT = E.t;
    return this.calm;
  }
  /* A chunk's open water (cycle classes 1 and 4) as an alpha mask, with the rows it spans. */
  mask(c) {
    if (c.wMask !== undefined) return c.wMask;
    const { w, h, cyc } = c;
    let t = h, b = 0;
    const cv = mkCanvas(w, h), cg = cv.getContext("2d"), img = cg.createImageData(w, h), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = cyc[y * w + x]; if (v === 1 || v === 4) { d[(y * w + x) * 4 + 3] = 255; if (y < t) t = y; if (y + 1 > b) b = y + 1; } }
    if (!b) return (c.wMask = null);
    cg.putImageData(img, 0, 0);
    c.wTop = t; c.wBot = b;
    return (c.wMask = cv);
  }

  /* Lakes (regions.js ground leaves their pixels empty): the scene already drawn above the far shore,
   * mirrored at the shore line, darkened toward the sky's deep colour and broken by ripples that move
   * with the wind; light dashes drift downwind on the surface. In the cold they are ice. */
  /* The water's [top, bottom] rows at screen x, or null where there is none. */
  at(scene, sx) {
    const E = this.E, wx = Math.floor(sx + E.world.camX), k = Math.floor(wx / CW), c = E.chunks.get(E.key(scene, "ground", k));
    if (!c || !c.lake) return null;
    const i = wx - k * CW, b = c.lake[i * 2 + 1];
    return b ? [c.lake[i * 2], b] : null;
  }
  draw(scene, alpha, LS) {
    if (PW.off && PW.off.has("lakes")) return;
    const E = this.E;
    // the lakes lie on the receding ground (engine.groundX): its far rows show more of it, so more pieces are looked at
    const w = E.world, sx = w.camX, s0 = E.groundScale(G0), k0 = Math.floor((sx + W / 2 - W / 2 / s0) / CW), k1 = Math.floor((sx + W / 2 + W / 2 / s0) / CW), cols = [];
    let bot = 0;
    for (let k = k0; k <= k1; k++) {
      const c = E.chunks.get(E.key(scene, "ground", k));
      if (!c || !c.lake) continue;
      const x0 = E.snap(k * CW - sx);
      for (let x = 0; x < CW; x++) {
        const b = c.lake[x * 2 + 1], X = E.groundX(x0 + x, (c.lake[x * 2] + b) / 2);
        if (!b || X < -1 || X > W) continue;
        cols.push([X, c.lake[x * 2] - 1, b + 1, k * CW + x]); bot = Math.max(bot, b + 1);
      }
    }
    if (!cols.length) return;
    // ice: how far it has grown (world.js iceCover: the cold of the last day and a half), and where - from the
    // shore inward, lingering by the shaded near bank and going first by the far one the sun shines on (this camera looks
    // south: the far bank faces the sun); ragged at its edge. Frozen cells are not water to the wave field.
    const iceK = PW.iceCover(w.region, w.now, w.seed), iceOf = new Map();
    if (iceK > 0) {
      let r0 = 0;
      for (let j = 0; j <= cols.length; j++) if (j === cols.length || (j > 0 && cols[j][3] !== cols[j - 1][3] + 1)) {   // each pond: a run of columns
        let dmax = 1; for (let q = r0; q < j; q++) dmax = Math.max(dmax, Math.min(q - r0, j - 1 - q, (cols[q][2] - cols[q][1]) * 1.5));
        for (let q = r0; q < j; q++) { const [, t0, b0, wx] = cols[q], dh = Math.min(q - r0, j - 1 - q), cells = [];
          for (let y = t0; y < b0; y++) { const dv = Math.min(y - t0, b0 - 1 - y) * 3, v = Math.min(dh, dv) / dmax + 0.25 * (1 - (y - t0) / Math.max(1, b0 - t0)) + (PW.hash2(wx >> 1, y, 977) - 0.5) * 0.12;
            cells.push(v < iceK * 1.4); }
          iceOf.set(wx, cells); }
        r0 = j;
      }
    }
    const axisF = G0 + 3;
    for (const [, t0, b0, wx] of cols) { const ic = iceOf.get(wx); this.field.setKind(wx, 1, (r) => { const y = r + axisF; return y >= t0 && y < b0 && !(ic && ic[y - t0]); }); }
    const S = E.S, g = E.g, axis = G0 + 3, D = Math.min(60, bot - axis);
    if (D <= 0) return;
    const calm = this.calmNow(), rough = 1 - calm;
    let x0 = W, x1 = 0;
    for (const c of cols) { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0] + 1); }
    x0 = Math.max(0, Math.floor(x0) - 3); x1 = Math.min(W, Math.ceil(x1) + 3);       // only the span with water
    const hot = PW.hotSpring(w.region);               // a hot spring never freezes, and its water has its own colour
    const icy = !hot && iceK >= 0.98;   this.icy = icy;   // (reflect.js: frozen across, a dull mirror)                   // frozen right across (world.js iceCover; partly frozen: the ice drawn over the open water below)
    // The water is put together off screen (the mirrored rows, its depth, the light on it), cut to the
    // shore with each chunk's water mask, and drawn once. Drawing it piece by piece under a shoreline clip
    // (hundreds of little rectangles) cost the Pi's graphics chip a third of its frame.
    if (!this.lakeOut) { this.lakeOut = mkCanvas(W * S, 60 * S); this.lakeMask = mkCanvas(W, 60); }
    const lo = this.lakeOut.getContext("2d");
    lo.setTransform(1, 0, 0, 1, 0, 0); lo.globalCompositeOperation = "source-over"; lo.globalAlpha = 1; lo.imageSmoothingEnabled = false;
    lo.clearRect(0, 0, W * S, D * S);
    // the water's own body: what it mirrors is laid over it at the frame's end (reflect.js: the one way for every mirror,
    // with the ripples' bend and the rows a ruffle tips toward the sky), so here only its depth and the light on it
    lo.setTransform(S, 0, 0, S, 0, -axis * S);                // from here on, screen art coordinates
    // a sheet of water on salt is a near-perfect mirror: barely darkened at all
    const mirror = w.region === "saltglass", deep = LS.top.map((v) => Math.round(v * 255 * (mirror ? 0.8 : 0.6)));
    this.deepWord = ((255 << 24) | (deep[2] << 16) | (deep[1] << 8) | deep[0]) >>> 0;   // (the G-buffer's record of the water's own colour: engine.buildDepth, gbChip - what a mirror tints by)
    lo.fillStyle = `rgb(${deep})`; lo.fillRect(0, axis, W, D);   // its depths (the mirror over them: reflect.js)
    if (hot) { lo.fillStyle = `rgba(${hot.map((v, q) => Math.round(v * Math.min(1, LS.mult[q] + 0.15)))},0.45)`; lo.fillRect(0, axis, W, D); }   // as bright as the light on it
    if (icy) { lo.fillStyle = "rgba(220,232,246,0.42)"; lo.fillRect(0, axis, W, D); }
    else {                                              // light on the water, moving downwind
      const hi = LS.horizon.map((v) => Math.min(255, Math.round(v * 255 * 1.15))), drift = E.life.airX * 0.25, sp = 23;
      const i0 = Math.floor((sx + drift) / sp) - 1;
      for (let i = i0; i < i0 + W / sp + 3; i++) {
        const h1 = PW.hash01(i, 811), h2 = PW.hash01(i, 812), tw = 0.5 + 0.5 * Math.sin(E.t * (1 + h2 * 2) + i);
        if (h1 < 0.35 + 0.6 * calm || tw < 0.25) continue;     // glass has no glitter, only the sun's path
        lo.fillStyle = `rgba(${hi},${(0.25 + 0.45 * tw) * (1 - 0.7 * LS.night)})`;
        lo.fillRect(E.snap(i * sp + h1 * 12 - sx - drift), axis + 1 + Math.floor(h2 * (D - 2)), 2 + Math.floor(h1 * 5), 1);
      }
      // (the sun's or moon's path on the water: the mirrors' glitter on the chip, gpass mirrorCol)
    }
    // cut to the shore: the water masks of the chunks in view, laid side by side
    const mc = this.lakeMask.getContext("2d");
    mc.clearRect(0, 0, W, 60); mc.imageSmoothingEnabled = false;
    for (let k = k0; k <= k1; k++) {
      const c = E.chunks.get(E.key(scene, "ground", k));
      if (!c || !c.lake) continue;
      const m = this.chunkMask(c, axis), xk = k * CW - sx;
      for (let r = 0; r < 60; r++) { const a = E.groundX(xk, axis + r), b = E.groundX(xk + CW, axis + r); if (b < 0 || a > W) continue;
        mc.drawImage(m, 0, r, CW, 1, a, r, b - a, 1); }   // row by row, as the ground
    }
    lo.setTransform(1, 0, 0, 1, 0, 0); lo.globalCompositeOperation = "destination-in";
    lo.drawImage(this.lakeMask, 0, 0, W, D, 0, 0, W * S, D * S);
    lo.globalCompositeOperation = "source-over";
    g.globalAlpha = alpha;
    this.lakeOut.gnote = 1; g.drawImage(this.lakeOut, 0, 0, W * S, D * S, 0, axis, W, D);   // (the ponds are in the G-buffer with their ground: engine.buildDepth)
    if (icy) for (const a of E.events.active) if (a.c && a.c.ice) a.c.ice(a, { E, g, cols, sx, axis, LS });   // what is seen through the ice (the great fish)
    if (!icy && iceOf.size) {                           // the ice over part of it: pale, dull, a lighter rim where it meets the open water
      const ic = (c) => `rgb(${c.map((v, i) => Math.round(Math.min(255, v * LS.mult[i])))})`, body = ic([160, 180, 200]), rim = ic([196, 212, 228]);   // (grey-blue, dull: it holds the sky's light, it is not snow)
      // (in runs along each row, one fill a run of one tone: a fill a cell - and a G-buffer record each - cost Reedwater in
      // snow, its many ponds part-frozen, 25 ms a frame; down the columns the ground's perspective broke every run)
      const rows = new Map();
      for (const [, t0, b0, wx] of cols) { const cells = iceOf.get(wx); if (!cells) continue;
        for (let y = t0; y < b0; y++) { if (!cells[y - t0]) continue; const x = E.groundX(wx - sx, y); if (x < 0 || x >= W) continue;
          const edge = (y > t0 && !cells[y - t0 - 1]) || (y + 1 < b0 && !cells[y - t0 + 1]) || !(iceOf.get(wx - 1) || [])[y - t0] || !(iceOf.get(wx + 1) || [])[y - t0];
          let r = rows.get(y); if (!r) rows.set(y, r = []); r.push(x, edge ? rim : body); } }
      E.gbFace = E.gb && E.gb.ICE;                      // (ice to the G-buffer: flat and dull, not open water - nothing walks on water, frost may lie on it)
      for (const [y, r] of rows) { let x0 = r[0], x1 = r[0] + 1, c = r[1];
        for (let k = 2; k <= r.length; k += 2) { const x = r[k], ck = r[k + 1];
          if (k < r.length && ck === c && x >= x0 && x <= x1) { x1 = Math.max(x1, x + 1); continue; }
          g.fillStyle = c; g.fillRect(x0, y, x1 - x0, 1); if (k < r.length) { x0 = x; x1 = x + 1; c = ck; } } }
      E.gbFace = null;
    }
    g.globalAlpha = 1;
    const openCols = iceK > 0.5 ? cols.filter((c) => !(iceOf.get(c[3]) || [])[Math.floor((c[2] - c[1]) / 2)]) : cols;
    if (!icy && openCols.length) this.life(iceK > 0.5 ? cols.filter((c) => !(iceOf.get(c[3]) || [])[Math.floor((c[2] - c[1]) / 2)]) : cols, LS, sx, axis);   // ducks and fish where the water is open
  }
  /* A ground chunk's open water as an alpha mask, 60 rows from the mirror line down; made once. */
  chunkMask(c, axis) {
    if (c.lakeMask) return c.lakeMask;
    const cv = mkCanvas(CW, 60), cg = cv.getContext("2d"), img = cg.createImageData(CW, 60), d = img.data;
    for (let x = 0; x < CW; x++) {
      const b = c.lake[x * 2 + 1];
      if (!b) continue;
      for (let y = Math.max(0, c.lake[x * 2] - 1 - axis); y < Math.min(60, b + 1 - axis); y++) d[(y * CW + x) * 4 + 3] = 255;
    }
    cg.putImageData(img, 0, 0);
    return (c.lakeMask = cv);
  }
  /* What lives on a lake: ducks that keep to their stretch of water, paddling about with a wake and a
   * reflection (placed by world position, so the same ducks are there each time you pass), and now
   * and then a fish rising, its ring spreading on the water. */
  life(cols, LS, sx, axis) {
    const E = this.E;
    const g = E.g, at = new Map(), F = this.field;
    let wa = 1e9, wb = -1e9; for (const c of cols) { if (c[3] < wa) wa = c[3]; if (c[3] > wb) wb = c[3]; }
    const sim = this.stepped;                           // (a step of the surface was taken this frame: lakes.surface)
    for (const c of cols) at.set(Math.floor(c[0]), c);
    const lit = LS.mult, col = (rgb, a = 1) => `rgba(${rgb.map((v, i) => Math.round(v * lit[i]))},${a})`;
    // ducks: each keeps to one row of its pond - a place on the water in the world, not taken from whichever column
    // it is over (that made them leap up and down at the edges) - paddling along it and turning back where the water ends
    // (the wave field's own mask, as the shoals do); drawn only on water, so the near bank hides what is behind it
    const wetAt = (wx, r) => F.wet(Math.round(wx), Math.round(r)) && (F.w[(Math.round(wx) & 2047) * PW.WAVE_ROWS + Math.round(r)] & 1);
    // is screen pixel (px, py) open water: the spot of the world it shows (through the ground's perspective) asked of the
    // water itself. (A table of the columns by their floored screen x missed some columns each frame as the camera moved
    // and the ducks and boats blinked pixel by pixel: 25 Nov.)
    const onWater = (px, py) => py >= axis && wetAt(sx + W / 2 + (px + 0.5 - W / 2) / E.groundScale(py), py - axis);
    const D = this.ducks || (this.ducks = new Map()), dtD = E.dtLast || 1 / 30, sp = 70, i0 = Math.floor(sx / sp) - 1, seenD = new Set();
    if (LS.night < 0.6) for (let i = i0; i < i0 + W / sp + 3; i++) {
      if (PW.hash01(i, 821) > 0.45) continue;
      let d = D.get(i);
      if (!d) { const wx = i * sp + PW.hash01(i, 822) * 40, x0 = E.groundX(wx - sx, axis + 8, 1), c = at.get(x0) || at.get(x0 - 1); if (!c || c[2] - c[1] < 6) continue;
        const y0 = Math.round(c[1] + 2 + PW.hash01(i, 823) * (c[2] - c[1] - 5));
        let room = 0; for (let k = -8; k <= 8; k++) if (wetAt(wx + k, y0 - axis)) room++; if (room < 14) continue;   // only where its row has water to paddle along (a stranded duck would turn on the spot)
        d = { wx, r: y0 - axis, face: PW.hash01(i, 825) > 0.5 ? 1 : -1, pause: 0 }; D.set(i, d); }
      seenD.add(i);
      const sp2 = 1.6, nwx = d.wx + d.face * sp2 * dtD;   // a slow paddle; now and then it rests
      d.pause -= dtD; if (d.pause < -8 + PW.hash01(i, 826) * 4) d.pause = 2 + PW.hash01(i + Math.floor(E.t / 10), 827) * 4;
      if (d.pause <= 0) { if (wetAt(nwx + d.face * 3, d.r) && wetAt(nwx - d.face * 2, d.r)) d.wx = nwx;
        else if (wetAt(d.wx - d.face * 3, d.r)) d.face = -d.face; else d.pause = 3; }   // the shore turns it; hemmed in both ways (the water drawn back), it rests, never turning on the spot
      const y = axis + d.r, x = E.groundX(d.wx - sx, y); if (!onWater(x, y)) continue;
      const bob = Math.sin(E.t * 2 + i) > 0.7 ? 1 : 0, face = d.face;
      const drake = PW.hash01(i, 824) > 0.5, body = drake ? [236, 232, 220] : [150, 116, 84], head = drake ? [40, 110, 70] : [120, 92, 66];
      const fwx = d.wx, moving = d.pause <= 0;   // where it is on the water itself
      const put = (rx, ry, rw, rh) => { for (let yy = ry; yy < ry + rh; yy++) for (let xx = rx; xx < rx + rw; xx++) if (onWater(xx, Math.max(y - 4, Math.min(yy, y + 1)))) g.fillRect(xx, yy, 1, 1); };   // (only over its water: the bank in front hides it. Never by putting a function on g: binding the context's own fillRect and setting it back left a bound copy each duck, every frame, a layer deeper - every fill in the picture slowed for as long as ducks swam, Reedwater to 5 fps, 23 Nov)
      if (moving && sim) F.poke(fwx - face * 2, y + 1 - axis, 0.1);       // paddling: its wake is the water's own answer
      // now and then a duck dabbles: tips forward, head under, tail straight up, a ring spreading where it went in
      const dab = Math.sin(E.t * 0.23 + i * 3.7) > 0.93;
      if (dab && !this.dabbed[i]) F.poke(fwx + face * 2, y + 1 - axis, 1.4); this.dabbed[i] = dab;
      if (dab) {
        g.fillStyle = col(body); put(x - 1, y - 1, 3, 2); put(x - face * 2 + (face > 0 ? -1 : 0), y - 3, 1, 2);   // body tipped, tail up
        g.fillStyle = col(PW.mul(body, 0.7)); put(x - 1, y, 3, 1);
        g.fillStyle = col([240, 246, 255], 0.35); put(x + face * 2 - 1, y + 1, 3, 1);
      } else {
        g.fillStyle = col(body); put(x - 2, y - 1 + bob, 4, 2);
        g.fillStyle = col(PW.mul(body, 0.7)); put(x - 2, y + bob, 4, 1);
        g.fillStyle = col(head); put(x + face * 1 + (face > 0 ? 0 : -1), y - 3 + bob, 2, 2);
        g.fillStyle = col([230, 150, 50]); put(x + face * 3 - (face > 0 ? 0 : 1), y - 2 + bob, 1, 1);
      }
    }
    for (const k of D.keys()) if (!seenD.has(k) && D.size > 40) D.delete(k);
    // on the river, boats: a punt poled along, a little sail, drifting with the current; a lantern at night
    // each boat its own all the way: they drift with the current, so a boat's place is its lane in the moving water plus
    // how far the water has carried it (lane k: k * 260 + its offset + the drift) - it never wraps back (a boat jumped
    // 160 px back to where it had been every so often: 25 Nov); drawn where its spot is open water
    const drift = E.t * 2;
    if (E.world.region === "reedwater") for (let i = Math.floor((sx - drift) / 260) - 1; i < Math.floor((sx - drift) / 260) + W / 260 + 2; i++) {
      if (PW.hash01(i, 831) > 0.55) continue;
      const wx = i * 260 + PW.hash01(i, 832) * 120 + drift, x0 = E.groundX(wx - sx, axis + 8, 1), c = at.get(x0) || at.get(x0 - 1);
      if (!c || c[2] - c[1] < 10) continue;
      const y = Math.round(c[1] + (c[2] - c[1]) * (0.4 + 0.3 * PW.hash01(i, 833))), x = E.groundX(wx - sx, y); if (!onWater(x, y)) continue;
      const sail = PW.hash01(i, 834) > 0.5, bob = Math.sin(E.t * 1.5 + i) > 0.6 ? 1 : 0;
      g.fillStyle = col([96, 66, 46]); g.fillRect(x - 6, y - 1 + bob, 12, 2); g.fillRect(x - 5, y + 1 + bob, 10, 1);
      g.fillStyle = col([140, 104, 72]); g.fillRect(x - 6, y - 1 + bob, 12, 1);
      if (sail) { g.fillStyle = col([238, 232, 216]); for (let r = 0; r < 7; r++) g.fillRect(x - 1, y - 9 + r + bob, Math.max(1, Math.floor(r * 0.8)), 1);
        g.fillStyle = col([110, 90, 70]); g.fillRect(x - 2, y - 10 + bob, 1, 9); }
      else { g.fillStyle = col([120, 96, 70]); g.fillRect(x - 3, y - 7 + bob, 1, 7); }
      if (LS.night > 0.4) { g.fillStyle = "rgb(255,214,140)"; g.fillRect(x + 4, y - 4 + bob, 1, 2); E.light([x + 4.5, y - 3, [1.0, 0.8, 0.45], 10, 0.9]); }
    }
    // narrowboats moored along the far bank, people living on the river: a long low dark hull, a painted cabin (green, red
    // or blue) with cream trim, a stovepipe, windows lit after dusk. Fixed by where they are (moored, not drifting)
    if (E.world.region === "reedwater") for (let i = Math.floor(sx / 230) - 1; i < Math.floor(sx / 230) + W / 230 + 2; i++) {
      if (PW.hash01(i, 871) < 0.72) continue;
      const wx = i * 230 + PW.hash01(i, 872) * 150, x = E.groundX(wx - sx, axis + 2, 1), c = at.get(x) || at.get(x - 1);
      if (!c || c[2] - c[1] < 8) continue;
      const y = c[1] + 2, body = [[66, 104, 78], [146, 60, 52], [58, 78, 124]][Math.floor(PW.hash01(i, 873) * 3)], x0 = x - 8;
      g.fillStyle = col([44, 46, 52]); g.fillRect(x0, y - 1, 17, 2); g.fillRect(x0 + 1, y + 1, 15, 1);   // the hull, its ends raked
      g.fillStyle = col([222, 208, 172]); g.fillRect(x0 + 1, y - 2, 15, 1);                             // the gunwale's cream line
      g.fillStyle = col(body); g.fillRect(x0 + 3, y - 5, 11, 3);                                         // the cabin
      g.fillStyle = col(PW.mul(body, 1.25)); g.fillRect(x0 + 3, y - 5, 11, 1);                            // its roof, lit
      const dusk = LS.night > 0.35;
      g.fillStyle = dusk ? "rgb(255,214,140)" : col([40, 44, 56]); for (let k = 0; k < 3; k++) g.fillRect(x0 + 5 + k * 3, y - 4, 1, 1);   // the windows
      if (dusk) E.light([x0 + 8.5, y - 3.5, [1.0, 0.8, 0.45], 8, 0.7]);
      g.fillStyle = col([50, 46, 44]); g.fillRect(x0 + 12, y - 8, 1, 3);                                 // the stovepipe
    }
    // a rope ferry (uncommon: one crossing place in a long stretch of the river): a rope across the water from
    // bank to bank - across the river is toward and away from us, so it runs back over the receding rows - and a flat
    // ferry hauled along it, a ferryman at the rope, resting a while at each bank
    if (E.world.region === "reedwater") for (let i = Math.floor(sx / 1400) - 1; i < Math.floor(sx / 1400) + 2; i++) {
      if (PW.hash01(i, 861) > 0.4) continue;
      const wx = i * 1400 + 300 + PW.hash01(i, 862) * 600, x0 = E.groundX(wx - sx, axis + 8, 1), c = at.get(x0) || at.get(x0 - 1);
      if (!c || c[2] - c[1] < 12) continue;
      const rope = PW.litCss([170, 150, 110], LS);
      for (let y = c[1] - 2; y <= c[2] + 1; y++) { g.fillStyle = rope; g.fillRect(E.groundX(wx - sx, y), y - 3, 1, 1); }   // the rope, a little above the water all the way across
      for (const y of [c[1] - 2, c[2] + 1]) { g.fillStyle = col([110, 84, 60]); g.fillRect(E.groundX(wx - sx, y), y - 5, 1, 5); }   // a post on each bank
      const per = 160, ph = ((E.t + i * 37) % per) / per, u = ph < 0.3 ? 0 : ph < 0.5 ? (ph - 0.3) / 0.2 : ph < 0.8 ? 1 : 1 - (ph - 0.8) / 0.2;
      const s = u * u * (3 - 2 * u), y = Math.round(c[1] + 3 + s * (c[2] - c[1] - 5)), x = E.groundX(wx - sx, y), hw = Math.max(4, Math.round(PW.personAt(y) * 0.45));
      g.fillStyle = col([130, 96, 66]); g.fillRect(x - hw, y - 1, hw * 2, 2); g.fillStyle = col([160, 124, 88]); g.fillRect(x - hw, y - 1, hw * 2, 1);   // the deck, its boards lit
      const ph2 = PW.personAt(y), fh = Math.max(4, Math.round(ph2 * 0.55));
      g.fillStyle = col([80, 96, 120]); g.fillRect(x - 1, y - 1 - fh, 2, fh); g.fillStyle = col([220, 186, 150]); g.fillRect(x - 1, y - 2 - fh, 2, 1);   // the ferryman, hauling
      if (sim && u > 0 && u < 1) F.poke(wx + hw, y - axis, 0.15);
    }
    // a shoal under each pond's open water: boids kept to the water - apart from each other, toward their middle,
    // along their heading, wandering - seen as dark slips under the surface by day; now and then one rises (a ring on the
    // surface where it is: water.js)
    const dtL = E.dtLast || 1 / 30, sh = this.shoals || (this.shoals = new Map()), wetOpen = (wx, r) => F.wet(Math.round(wx), Math.round(r)) && (F.w[(Math.round(wx) & 2047) * PW.WAVE_ROWS + Math.round(r)] & 1);
    let r0 = 0; const seen = new Set();
    for (let j = 0; j <= cols.length; j++) if (j === cols.length || (j > 0 && cols[j][3] !== cols[j - 1][3] + 1)) {
      if (j - r0 > 12) { const a = cols[r0], key = a[3]; seen.add(key); let S = sh.get(key);
        if (!S) { const mid = cols[Math.floor((r0 + j) / 2)], rr = (mid[1] + mid[2]) / 2 - axis;
          S = Array.from({ length: 5 + (key & 3) }, (_, k) => ({ x: mid[3] + (k - 3) * 2, y: rr + (k & 1), vx: (k & 1 ? 1 : -1) * 3, vy: 0 }));
          sh.set(key, S); }
        let cx = 0, cy = 0, ax = 0, ay = 0; for (const f of S) { cx += f.x; cy += f.y; ax += f.vx; ay += f.vy; } cx /= S.length; cy /= S.length; ax /= S.length; ay /= S.length;
        for (const f of S) {
          let px = 0, py = 0; for (const q of S) { if (q === f) continue; const dx = f.x - q.x, dy = (f.y - q.y) * 3, d2 = dx * dx + dy * dy; if (d2 < 9 && d2 > 0) { px += dx / d2; py += dy / d2; } }
          f.vx += ((cx - f.x) * 0.2 + (ax - f.vx) * 0.5 + px * 8 + Math.sin(E.t * 0.3 + key) * 2) * dtL; f.vy += ((cy - f.y) * 0.2 + (ay - f.vy) * 0.5 + py * 3) * dtL;
          const sp = Math.hypot(f.vx, f.vy * 3); if (sp > 6) { f.vx *= 6 / sp; f.vy *= 6 / sp; }
          const nx = f.x + f.vx * dtL, ny = f.y + f.vy * dtL; if (wetOpen(nx, ny) && wetOpen(nx + Math.sign(f.vx) * 2, ny)) { f.x = nx;
            f.y = ny; } else { f.vx = -f.vx; f.vy = -f.vy * 0.5; }   // the shore turns them
          if (LS.night < 0.6) { const y = Math.round(axis + f.y), X = E.groundX(f.x - sx, y); g.fillStyle = `rgba(20,30,34,${0.3 * (1 - LS.night)})`; g.fillRect(X, y, 2, 1); }
        }
        if (Math.random() < 0.01 && LS.night < 0.8) { const f = S[Math.floor(Math.random() * S.length)]; F.poke(f.x, f.y, 1.8); }   // a fish rising
      }
      r0 = j;
    }
    for (const k of sh.keys()) if (!seen.has(k) && sh.size > 12) sh.delete(k);
    if (LS.night < 0.5) this.waders(cols, LS, sx, axis, col, onWater, wetAt);
    // catalog entries that live on the water (a `water(e, P)` hook: the stag swimming, the great fish under the ice) are drawn
    // here, on the pond's own columns, clipped as the ducks are
    for (const a of E.events.active) if (a.c && a.c.water) a.c.water(a, { E, g, cols, sx, axis, col, onWater, wetAt, F, sim, LS });
    // (lights above the far shore are drawn out on the water in broken streaks by the mirror itself: reflect.js)
  }
  /* The birds that fish a pond from its edge (common: the heron fishing, the kingfisher's dive). Each pond (a run
   * of columns, keyed by its first world column, as the shoals are) may have a heron standing in the shallows of its near
   * shore, or a kingfisher on a stick at its edge, chosen by world position so the same pond has the same bird each pass.
   * Sized by the depth of the row they stand on (a person there is personAt tall); drawn in the scene's light. The heron
   * stands for a long while, then strikes - a quick small move (speed versus degree), a ring on the water where its bill
   * went in; the kingfisher sits, drops in a straight blue line, and is back on its stick a moment later. */
  waders(cols, LS, sx, axis, col, onWater, wetAt) {
    const E = this.E, g = E.g, F = this.field, sim = this.stepped;
    const unit = PW.personAt;
    let r0 = 0;
    for (let j = 0; j <= cols.length; j++) if (j === cols.length || (j > 0 && cols[j][3] !== cols[j - 1][3] + 1)) {
      const n = j - r0, a = cols[r0], key = a ? a[3] : 0; const R0 = r0; r0 = j;
      if (n < 16) continue;
      const pick = PW.hash01(key, 851);
      if (pick > 0.6) continue;
      // its column: somewhere in the pond's middle half, by world position; it stands at the near shore of that column
      const c = cols[R0 + Math.floor(n * (0.25 + 0.5 * PW.hash01(key, 852)))], wx = c[3];
      if (pick < 0.38) {                                // a grey heron in the shallows, side-on, neck folded or out
        const y = c[2] - 2, u = unit(y), s = Math.max(5, Math.round(u * 0.55)), x = E.groundX(wx - sx, y), face = PW.hash01(key, 853) > 0.5 ? 1 : -1;
        if (!onWater(x, y)) continue;
        const per = 14 + PW.hash01(key, 854) * 10, ph = (E.t + key * 0.37) % per, strike = ph > per - 0.6, alert = ph > per - 3;
        const grey = [150, 158, 170], dk = PW.mul(grey, 0.66), white = [226, 228, 230], blk = [44, 42, 50], bill = [220, 184, 80];
        const legH = Math.max(1, Math.round(s * 0.25)), bodyY = y - legH, bw = Math.max(3, Math.round(s * 0.55)), neckH = alert ? Math.round(s * 0.45) : Math.round(s * 0.25);
        g.fillStyle = col(dk); g.fillRect(x, y - legH, 1, legH);                                   // the leg, the rest under the water
        g.fillStyle = col(grey); g.fillRect(x - Math.floor(bw / 2) - face, bodyY - 2, bw, 2);       // the folded wings, lit on top
        g.fillStyle = col(dk); g.fillRect(x - Math.floor(bw / 2) - face, bodyY - 1, bw, 1);
        g.fillRect(x - Math.floor(bw / 2) - face * 2 + (face > 0 ? 0 : bw), bodyY - 1, 1, 1);         // the tail's tip
        const nx = x + face * (strike ? 2 : 1), ny = bodyY - 2 - neckH;
        g.fillStyle = col(white); g.fillRect(Math.min(x, nx), ny + 1, 1, neckH + 1);                 // the white neck
        g.fillStyle = col(white); g.fillRect(nx, ny, 2, 1); g.fillStyle = col(blk); g.fillRect(nx - face, ny, 1, 1);   // the head, its black crest behind
        g.fillStyle = col(bill); if (strike) g.fillRect(nx + face * 2, y - 1, 1, 2); else g.fillRect(nx + (face > 0 ? 2 : -1), ny, 1, 1);
        if (strike && sim && !this.struck[key]) F.poke(wx + face * 3, y - axis, 1.2);
        this.struck[key] = strike;
      } else if (c[2] - c[1] >= 4) {                    // a kingfisher on a stick at the near edge; now and then a dive
        const y = c[2] - 1, u = unit(y), x = E.groundX(wx - sx, y), stick = Math.max(3, Math.round(u * 0.35)), face = PW.hash01(key, 855) > 0.5 ? 1 : -1;
        g.fillStyle = col([110, 84, 60]); g.fillRect(x, y - stick, 1, stick + 1); g.fillRect(x - face, y - stick, 1, 1);   // the stick, a twig off it
        const per = 18 + PW.hash01(key, 856) * 14, ph = (E.t + key * 0.53) % per, dive = ph > per - 1.2;
        const bx = dive ? x + face * Math.round(Math.sin((ph - per + 1.2) / 1.2 * Math.PI) * 4) : x, by = dive ? y - stick - 1 + Math.round(Math.sin((ph - per + 1.2) / 1.2 * Math.PI) * (stick + 1)) : y - stick - 1;
        if (by < y - 1 || !dive) {
          g.fillStyle = col([40, 140, 200]); g.fillRect(bx - (face > 0 ? 1 : 0), by - 1, 2, 1);      // the blue back
          g.fillStyle = col([220, 120, 50]); g.fillRect(bx - (face > 0 ? 1 : 0), by, 2, 1);         // the orange breast
          g.fillStyle = col([30, 30, 36]); g.fillRect(bx + (face > 0 ? 1 : -1), by - 1, 1, 1);     // the bill
        }
        const inW = dive && by >= y - 1;
        if (inW && sim && !this.struck[key]) F.poke(wx + face * 2, y - 1 - axis, 1.0);
        this.struck[key] = inW;
      }
    }
  }
  /* All the water in view as one surface (water.js): the lakes (marked as they are drawn), the streams in the
   * ground (their cells, from regions.js), the puddles standing in the road just now (ground.js); stepped, pushed by what
   * touches it - rain on all of it, the current breaking round the stones in a stream - and drawn: the crests catching
   * the sky, the troughs a little darker, and the picture in the water bent sideways where the surface slopes. Drawn
   * after the ground and the puddles, before those who walk the road (life.drawGround). */
  surface(LS) {
    if (PW.off && PW.off.has("lakes")) return;
    const E = this.E, w = E.world, F = this.field, sx = w.camX, axis = G0 + 3, scene = w.scene, gr = E.life && E.life.ground;
    const s0 = E.groundScale(G0), wa = Math.floor(sx + W / 2 - W / 2 / s0) - 2, wb = Math.ceil(sx + W / 2 + W / 2 / s0) + 2;
    for (let k = Math.floor(wa / CW); k <= Math.floor(wb / CW); k++) {   // the streams' cells
      const c = E.chunks.get(E.key(scene, "ground", k));
      if (!c || !c.water) continue;
      for (let j = 0; j < c.water.length; j += 2) F.mark(k * CW + c.water[j], c.water[j + 1] - axis, c.water[j + 1] - axis + 1, 1);   // (each frame: cheap, and a column taken over by another clears its marks)
    }
    const env = gr && gr.envNow, shore = gr && env && !env.cold ? gr.shore(env) : 256, R0 = PW.GROUND_Y0 - axis, RH = PW.GROUND_ROWS;
    if (gr) for (let wx = wa; wx <= wb; wx++)            // the puddles: what stands in the road's hollows now (cells that stay wet keep their waves)
      if (shore < 256) F.setKind(wx, 2, (r) => r >= R0 && r < R0 + RH && gr.puddleAt(wx, r - R0, shore)); else F.unmark(wx, 2);
    this.stepped = false; const a0 = F.acc; F.advance(E.dtLast || 0.033, wa, wb); this.stepped = F.acc < a0 || F.acc < 0.034;
    // (rain rings the water where each drop lands, at its own distance: fx.js, engine.dropLands) and the current pushes on
    // the stones in a stream, now and then
    if (this.stepped) for (let k = Math.floor(wa / CW); k <= Math.floor(wb / CW); k++) {
      const c = E.chunks.get(E.key(scene, "ground", k)); if (!c || !c.rocks) continue;
      for (let j = 0; j < c.rocks.length; j += 2) if (PW.hash01(Math.floor(E.t * 0.7) * 31 + j, k) < 0.08) F.poke(k * CW + c.rocks[j] - 2, c.rocks[j + 1] - axis, 0.5);
    }
    // the surface drawn: crests and troughs, and the reflection bent where the water slopes (each such pixel takes the
    // colour of its neighbour on the side the slope tips it toward: the mirrored picture wavers as a ring goes by)
    const g = E.g, lit = LS.mult, col = (rgb, a) => `rgba(${rgb.map((v, i) => Math.round(v * lit[i]))},${a})`;
    const light = col([240, 246, 255], 0.5), faint = col([240, 246, 255], 0.26), dark = "rgba(20,30,50,0.2)", S = E.S, RWp = PW.WAVE_ROWS;
    const marks = [[], [], []];
    F.each(wa, wb, (wx, r, lv) => {
      const y = axis + r, x = E.groundX(wx - sx, y); if (x < 1 || x >= W - 1) return;
      marks[lv === 2 ? 0 : lv === 1 ? 1 : 2].push(x, y);
    });
    // (the picture the water holds is bent where it slopes by the mirror itself: reflect.js reads this same field)
    // (the marks lie on the surface, over what it mirrors, and only where it is the water: the chip lays them in the
    // mirrors' pass, held to the G-buffer's water - gpass marked(). Painted over the screen they lay on whatever stood in
    // the water too, a dark pattern running over the stems and stilts with the waves: the maker's TV film, 5 Dec. Without the
    // chip, as before.)
    if (E.gpass) { const WM = E.waterMarks || (E.waterMarks = { buf: new Uint8Array(W * H), n: 0 }); WM.buf.fill(0); WM.n = 0; WM.used = false;
      const ml = (rgb, a) => [...rgb.map((v, i) => v * lit[i] / 255), a]; WM.cols = [ml([240, 246, 255], 0.5), ml([240, 246, 255], 0.26), [20 / 255, 30 / 255, 50 / 255, 0.2]];
      marks.forEach((m, q) => { for (let j = 0; j < m.length; j += 2) { WM.buf[m[j + 1] * W + m[j]] = q + 1; WM.n++; } });
      E.afterMirror.push(function waterMarksLeft() { if (WM.used || !WM.n) return; [light, faint, dark].forEach((st, q) => { g.fillStyle = st; const m = marks[q];
          for (let j = 0; j < m.length; j += 2) g.fillRect(m[j], m[j + 1], 1, 1); }); });   // (no mirrors this frame to take them: as before)
    } else E.afterMirror.push(function waterMarks() { [light, faint, dark].forEach((st, q) => { g.fillStyle = st; const m = marks[q];
        for (let j = 0; j < m.length; j += 2) g.fillRect(m[j], m[j + 1], 1, 1); }); });   // (crests and troughs: the water's own surface, not light or shade)
  }
}

PW.Lakes = Lakes;
})(typeof self !== "undefined" ? self : this);
