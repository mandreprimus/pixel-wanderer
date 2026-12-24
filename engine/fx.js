/* Pixel Wanderer: effects drawn over the pixel frame at twice its resolution (960x540): light
 * glows, rain, snow, region particles, lightning, shooting stars, sky lanterns, birds.
 * A port of fx.py, drawn with the canvas instead of pygame. */
(function (G) {
"use strict";
const PX = G.PX;
let UID = 0;   // (each glowing speck's name, so its light is followed from frame to frame: light.js)
const HW = 960, HH = 540;

/* Glows of the things that shine in the air (fireflies, embers, wisps, lightning, a sun dog): light, not a disc laid over
 * the picture (light changes the colour of the pixels it falls on). draw() only notes the glow; the engine
 * (engine.flushGlows) lights what is already drawn with it - right after the layer it belongs to, so nearer things still
 * cover it - in whole art pixels and three steps whose edges break in dashes: the glowing body at its middle gives its
 * own colour, the halo round it brightens each pixel by that pixel's own colour (matte), with only a little of the
 * light's tint. (x, y) in 960-space; area: the lit body in art px; col 0..255; strength up to 2; mat its material (emit.js emitK); z its pace - its halo is its light's reach. */
class Glows {
  constructor() { this.q = []; this.px = []; }
  draw(g, x, y, area, col, strength = 1, body = true, gives = true, mat = null, z = null, id = null) {   // body false: light with nothing shining at its middle (a flash in a cloud); gives false: the halo of pixels that give their light already (E.emit)
    if (strength > 0.02) { const s = Math.min(2, strength), n = area * s * (0.3 * col[0] + 0.59 * col[1] + 0.11 * col[2]) / 255 * PX.emitK(mat);
      this.q.push([x / 2, y / 2, Math.max(1, PX.emitReach(n, PX.CAM.dist(1) / PX.CAM.F) * (z ?? 1)), col, s, body]);   // (its halo as far as its light reaches: emit.js, the one rule for every source, seen at its depth)
      if (body && gives && this.onBody) this.onBody(x / 2, y / 2, col, Math.min(2, strength), mat, id, z); }   // (what shines lights what is round it: its body's light, the engine's emitLight)
  }
}

// kind: [rate per second, colours, motion, look]
/* The rain's streaks as one picture: for every step (dx, dy) in art pixels a drop's streak can span, the stepped line
 * from its head drawn exactly as aline does (2x2 blocks), in the rain's colour - a cell of (2R+1)^2 art pixels with the
 * head at its middle. Made once, the first time it rains. */
let RAIN_STREAKS = null;
function rainStreaks() {
  if (RAIN_STREAKS) return RAIN_STREAKS;
  const R = 11, C = 2 * R + 1, N = 2 * R + 1, cv = document.createElement("canvas"); cv.width = cv.height = N * C * 2;
  const g = cv.getContext("2d"); g.fillStyle = "rgba(170,185,205,0.55)";
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const ox = (dx + R) * C + R, oy = (dy + R) * C + R, n = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let k = 0; k <= n; k++) g.fillRect((ox + Math.round(dx * k / n)) * 2, (oy + Math.round(dy * k / n)) * 2, 2, 2);
  }
  return (RAIN_STREAKS = { cv, R, C });
}

const PLAIN = { mult: [1, 1, 1] };   // (a colour lit already)
const REGION_PARTICLES = {
  petals: [6, [[255, 214, 230], [255, 255, 240], [250, 180, 200]], "fall", "flake"],
  fireflies: [6, [[200, 255, 120]], "hover", "firefly"],
  wisps: [1, [[150, 236, 220], [176, 214, 255]], "wisp", "wisp"],   // marsh lights (a fen's own light when the fireflies are gone): few, low, slow
  spores: [10, [[255, 120, 220], [110, 240, 255]], "rise", "spore"],
  glitter: [12, [[255, 255, 255]], "twinkle", "glitter"],
  dust: [5, [[255, 236, 190]], "drift", "flake"],
  shimmer: [6, [[255, 230, 240]], "twinkle", "glitter"],
  mist: [0, [[220, 220, 230]], "none", "flake"],
  spray: [4, [[240, 250, 255]], "drift", "flake"],
  ash: [14, [[150, 140, 140], [255, 140, 60]], "fall", "flake"],
  sparks: [3, [[255, 200, 120]], "rise", "flake"],
  embers: [3, [[255, 190, 110], [255, 150, 80], [200, 160, 255]], "rise", "spore"],   // Cinderveil: sparks rising like fireflies, a few of them crystal-violet
};

/* Everything in the air is at a distance of its own: its pace z, from the far land (0.3) to the grass at the eye
 * (1.35), more of them near (rainZ); the row (in this 960-wide pass) where one at that pace meets the land's plane (landY:
 * the ground's rows, linear in pace, carried on past the near trees - where the land there stands higher, or something
 * nearer covers the spot, the G-buffer hides it: FX.hidden); and the rows a metre of height spans there (metre: the
 * camera, 15 art px a metre at the path's pace). Its fall, drift and the camera's passing all go by its pace; a near one is
 * a step bigger. */
const rainZ = (u) => 0.3 + 1.05 * Math.pow(u, 0.6);
function landY(z) {
  const a = PX.G0 + 2, P = PX.PAR, f = PX.FEET_Y;
  return 2 * (a + (z - P.near) / (P.ground - P.near) * (f - a));
}
const metre = (z) => 2 * PX.CAM.pxPerM(z);
class FX {
  constructor(seed, scale) {
    this.rng = new PX.Rng(seed + 11);
    this.glow = new Glows();
    this.rain = []; this.snow = []; this.amb = []; this.lanterns = []; this.splashes = [];
    this.bolts = []; this.nextStrike = 3; this.flash = 0;
    this.stars = []; this.birds = []; this.extras = []; this.fauna = [];
    this.t = 0;
  }
  u(a, b) { return this.rng.uniform(a, b); }

  /* ---------------------------------------------------------------- spawners */
  shootingStar(many = false) {
    const x = this.u(HW * 0.15, HW * 0.98), y = this.u(10, HH * 0.32);
    const ang = this.u(0.25, 0.65) * (this.rng.random() < 0.7 ? 1 : -1);
    const ln = many ? this.u(60, 170) : this.u(140, 300), life = this.u(0.5, 0.9);
    this.stars.push({ x, y, dx: -Math.cos(ang) * ln / life * Math.sign(ang), dy: Math.sin(Math.abs(ang)) * ln / life, life, max: life });
  }
  /* A flock of birds as boids (Reynolds' rules): each keeps a little apart from its neighbours, steers toward
   * their middle and along their heading, the whole flock bound the way it is going (from the right, across) and carried a
   * little by the wind; so the skein bends, stretches and reforms, never a rigid shape. */
  flock() {
    const n = this.rng.integers(5, 14), x0 = HW + 40, y0 = this.u(HH * 0.08, HH * 0.32), vx = -this.u(40, 80);
    this.birds.push({ vx, x: x0, b: Array.from({ length: n }, (_, k) => ({ x: x0 + k * 10 + this.u(-4, 4), y: y0 + Math.abs(k - n / 2) * 6 + this.u(-3, 3), vx, vy: this.u(-3, 3), ph: this.u(0, 6.28) })) });
  }
  stepFlock(f, dt, air) {
    const B = f.b, n = B.length; let cx = 0, cy = 0, ax = 0, ay = 0; for (const p of B) { cx += p.x; cy += p.y; ax += p.vx; ay += p.vy; } cx /= n; cy /= n; ax /= n; ay /= n;
    for (const p of B) {
      let sx = 0, sy = 0; for (const q of B) { if (q === p) continue; const dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy; if (d2 < 100 && d2 > 0) { sx += dx / d2; sy += dy / d2; } }
      p.vx += ((cx - p.x) * 0.15 + (ax - p.vx) * 0.6 + sx * 60 + (f.vx - p.vx) * 0.25) * dt;   // (its flight through the air: steering by its neighbours)
      p.vy += ((cy - p.y) * 0.15 + (ay - p.vy) * 0.6 + sy * 60 + Math.sin(this.t * 0.5 + p.ph) * 4 - p.vy * 0.4) * dt;
      p.x += (p.vx - air(p.x)) * dt; p.y += p.vy * dt; p.ph += dt * 6;   // (over the ground: its flight plus the air it flies in)
    }
    f.x = Math.max(...B.map((p) => p.x));
  }
  /* A bolt, its flash on everything (the sky's light, the ground lit, the halos) and the place it struck (pulseAt: what
   * scatters the birds and sends the townsfolk running): at [x, y] in art px from a storm cell's base, else anywhere in
   * the storm's sky. Every lightning goes through here. */
  strike(at = null, y0 = 0) {
    let x = at ? at[0] * 2 : this.u(HW * 0.05, HW * 0.95), y = y0 * 2;
    const yEnd = at ? at[1] * 2 : this.u(HH * 0.32, HH * 0.62), pts = [[x, y]], branches = [];
    while (y < yEnd) {
      // (the last step is cut short in both directions, so the bolt ends on its own line - it had kept its full sideways
      // step with the drop clamped, and ended in a flat hook; and a fork leaves from the bolt itself, to one side, going
      // down - they had started below the clamped end and wandered both ways: a box hanging off the foot)
      const dx = this.u(-34, 34), dy = this.u(18, 42), k = Math.min(1, (yEnd - y) / dy);
      x += dx * k; y += dy * k;
      pts.push([x, y]);
      if (y < yEnd - 20 && this.rng.random() < 0.3) {
        let bx = x, by = y;
        const bp = [[bx, by]], n = this.rng.integers(2, 5), side = this.rng.random() < 0.5 ? 1 : -1;
        for (let k = 0; k < n; k++) { bx += side * this.u(8, 30); by += this.u(14, 30); bp.push([bx, by]); }
        branches.push(bp);
      }
    }
    this.bolts.push({ pts, branches, life: 0.35 });
    this.pulseAt = [x/2,y/2];
    this.afterglow = this.u(.35,.8);
  }
  stormStep(dt, storm) {
    if (!(dt > 0)) return;
    if (storm && (this.nextStrike -= dt) <= 0) {
      this.strike();
      this.nextStrike = this.u(3,18);
    }
    // Average exponential afterglow over the exposure.
    const decay = -Math.expm1(-dt/.14);
    this.flash = (this.afterglow || 0) * decay * .14 / dt;
    this.afterglow = (this.afterglow || 0)*(1-decay);
    if (this.afterglow < .001) { this.pulseAt = null; this.afterglow = 0; }
  }
  spawn(list, cap, k, make) { for (let i = 0; i < k && list.length < cap; i++) list.push(make()); }

  /* ---------------------------------------------------------------- update */
  /* mods: what the catalog's weather events change (events.js): more wind, more or other
   * particles, faster or slower or upward rain, snow that stops in the air, extra kinds. */
  update(dt, weather, intensity, wind, regionKind, night, events, camSpeed, mods = {}) {
    const r = this.rng;
    this.t += dt;
    this.pulse = mods.pulse || 0; this.beat = !!mods.beat;
    // the air (life.js): every particle is carried by the same wind, gusts and all; K: art px to fx px
    // (the wind is a field in depth: mods.airAt3(art x, pace, metres up) - the gusts where the thing truly is, the wind
    // stronger with height; a thing at pace z is carried z times as many pixels by the same metres)
    const K = HW / 480, airAt = mods.airAt || (() => wind * 1.2), air3 = mods.airAt3 || ((x) => airAt(x)), cam = camSpeed * K;
    const air = (x, z = 1, h = 2) => air3(x / K, z, h) * K * z;
    // the air's rise and fall where a thing is (m/s, + up: mods.airV3, the solved wind's - wind.js), and each falling thing's
    // own settling speed (p.fall, m/s: reactions.js PX.settleSpeed) - so what is light hangs and wanders up and down on
    // the eddies and what is heavy comes down, each answering in its own time (tau = fall / g)
    const airV = mods.airV3 ? (x, z = 1, h = 2) => mods.airV3(x / K, z, h) : () => 0;
    const hOf = (p) => p.land != null ? Math.max(0.1, (p.land - p.y) / metre(p.z || 1)) : 2;
    // where a falling thing must start to be in view: the frame, widened upwind by how far it drifts on screen (its wind
    // less the camera's pace at its depth) in the time it takes to fall from y0 to the land (or across the frame)
    const fallH = (y0, land, z) => Math.max(0.1, ((land ?? HH) - y0) / metre(z) / 2);   // (the air at half its fall: stronger with height)
    const span = (vx, vy, z, y0, land) => { const T = Math.abs(((land ?? HH) - y0) / Math.max(1, Math.abs(vy))), d = Math.max(-1500, Math.min(1500, (vx - cam * z) * T));
      return [Math.min(-20, -20 - d), Math.max(HW + 20, HW + 20 - d)]; };
    const snowSpan = () => { const z = 0.6, s = span(-air(HW / 2, z, 8), 50 * z, z, -10, landY(z)); return s[1] - s[0]; };
    const reach = (vx, vy) => Math.min(1500, HW + 60 + (Math.abs(vx) + cam) * HH / Math.max(20, Math.abs(vy)));
    if (mods.particles) regionKind = mods.particles;
    const rs = mods.rainSpeed || 1, up = rs < 0;
    // A visible drop represents a parcel. Sample fewer parcels with longer
    // flight times, independently of the camera exposure used for the streak.
    const flux = mods.flux || { rain: weather === "rain" ? intensity : weather === "storm" ? intensity * 2 : weather === "shower" ? intensity * .25 : 0,
      shower: weather === "shower", snow: weather === "snow" ? intensity : 0 };
    if (flux.rain > 0) this.spawn(this.rain, 1400, Math.floor(210 * flux.rain * dt + r.random()), () => {
      const z = rainZ(this.u(0, 1)), sh = flux.shower > 0, vy = metre(z) * rs * (sh ? this.u(3, 5) : this.u(6, 9));
      const y0 = up ? HH + 10 : -20, land = up ? null : landY(z), vx = -air(HW / 2, z, up ? 20 : fallH(y0, land, z)), x = this.u(...span(vx, vy, z, y0, land));
      return { x, y: y0, vx, vy, drag: 3, follow: 1, dx: 0,
        life: (HH + 60) / Math.abs(vy), cam: z, z, land: up ? null : landY(z), drop: 1, sh, ph: this.u(0, 6.28) };
    });
    if (flux.snow > 0)
      // (each flake starts where the air will carry it into view: upwind of the frame by its own fall time times its drift,
      // so in a wind the flakes come in from the upwind edge and reach the ground in frame; as many a second over the
      // wider span as over the frame alone, so the snow is as thick)
      this.spawn(this.snow, 2400, Math.floor(160 * flux.snow * (mods.snowRate || 1) * dt * snowSpan() / (HW + 40) + r.random()), () => {
        const z = rainZ(this.u(0, 1)), vy = this.u(30, 70) * z, dx = this.u(-8, 8) * z, land = landY(z), vx = -air(HW / 2, z, fallH(-10, land, z)) + dx;
        return { x: this.u(...span(vx, vy, z, -10, land)), y: -10, vx, vy, fall: vy / metre(z), dx, drag: 1.5, follow: 1, cam: z, life: 40 / Math.max(0.3, z), ph: this.u(0, 6.28), z, land, settles: 1 };
      });
    // leaves and petals let go by the crowns in view, each in its tree's own colour, more of them on a gust (mods.shed: stage.js)
    if (mods.shed) for (let k = Math.floor(16 * mods.shedAmount() * (0.25 + 1.9 * Math.min(1, mods.gust ?? 0.3)) * dt + r.random()); k > 0 && this.amb.length < 500; k--) {
      const s = mods.shed(); if (!s) continue; const m = metre(s.z), vy = this.u(0.6, 1.6) * m, dx = this.u(-0.6, 0.6) * m;
      this.amb.push({ col: s.col, look: "flake", ph: this.u(0, 6.28), cam: s.z, z: s.z, finds: 1, x: s.x * K, y: s.y * K, vx: 0, vy: 0, fall: vy / m, dx, drag: 1, follow: 1, life: 40, settles: 1, clear: s.clear * K }); }
    // once the rain is over, what it wetted drips (mods.drips: how wet, 0..1): slower and slower, each drop gathering speed from rest
    if (mods.drips > 0) for (let k = Math.floor(70 * mods.drips * mods.drips * dt + r.random()); k > 0; k--) { const s = mods.dripAt(); if (!s) continue;
      this.rain.push({ x: s.x * K, y: s.y * K, vx: 0, vy: 0, fall: 7, dx: 0, drag: 0.5, follow: 1, cam: s.z, z: s.z + 0.002, land: landY(s.z), drop: 1, life: 4, ph: 0 }); }
    const P = REGION_PARTICLES[regionKind];
    if (P) {
      let [rate, cols, motion, look] = P;
      rate *= mods.particleRate || 1;
      if (regionKind === "petals") rate *= 0.3 + 1.8 * Math.min(1, mods.gust ?? 0.3);   // they come down with the gusts
      if (regionKind === "fireflies") rate *= (0.3 + 1.5 * night) * 0.11;
      if (regionKind === "wisps") rate *= Math.max(0, night - 0.3) * 0.25;   // only after dark, and only a handful about at once   // (each stays long: a handful about)
      if ((regionKind === "spores" || regionKind === "glitter") && night > 0.5) rate *= 1.4;
      const k = Math.floor(rate * dt + r.random());
      // (each at its own distance by the rain's rule: placed in metres above the land at its pace - leaves off the crowns
      // 3-12 m up, fireflies 0.3-2.5 m, wisps under a metre, sparks and spores rising from the ground, pollen and spray low -
      // its speeds in metres, so a far one creeps and a near one passes quickly, ending where it meets the land)
      this.spawn(this.amb, 500, k, () => {
        // (a tuft of thistledown or a clump of pollen, some 2.5 cm, is a third of a pixel at the path's pace and nothing further
        // off: drawn a whole pixel there, the far ones would be white specks in clear daylight. Only as near as it
        // can be seen; what glows is seen by its light, at any distance)
        const z = regionKind === "dust" ? 0.8 + this.u(0, 0.55) : rainZ(this.u(0, 1)), land = landY(z), m = metre(z), at = (h0, h1) => land - this.u(h0, h1) * m;
        const p = { col: cols[r.integers(cols.length)], look, ph: this.u(0, 6.28), cam: z, z, land };
        if (motion === "fall") {
          // petals and leaves come off the trees (the height the crowns are), not out of the sky; ash falls from above
          const fromTrees = regionKind === "petals", vy = (fromTrees ? this.u(0.6, 1.6) : this.u(1.2, 3.2)) * m, dx = this.u(-0.6, 0.6) * m, vx = -air(HW / 2, z, 6) + dx;
          Object.assign(p, { x: this.u(0, fromTrees ? HW : reach(vx, vy)), y: fromTrees ? at(3, 12) : -10, vx, vy, fall: vy / m, dx, drag: 1, follow: 1, life: 40, settles: 1 });
          p.vx = -air(Math.max(0, Math.min(HW, p.x)), z, 6) + dx;   // (moving with the air where it starts)
        }
        else if (motion === "rise") Object.assign(p, { x: this.u(0, HW), y: at(0, 3), vx: 0, dx: this.u(-0.5, 0.5) * m, drag: 0.6, follow: 0.4, vy: -this.u(0.5, 1.6) * m, life: this.u(4, 10), land: null });
        else if (motion === "wisp")                    // low over the wet ground, drifting a little with the air, breathing in and out over seconds
          Object.assign(p, { x: this.u(0, HW), y: at(0.2, 0.9), vx: 0, dx: this.u(-0.25, 0.25) * m, drag: 0.3, follow: 0.1, vy: this.u(-0.04, 0.04) * m, life: this.u(25, 45), per: this.u(5, 9) });
        else if (motion === "hover" || motion === "twinkle")
          Object.assign(p, { x: this.u(0, HW), y: motion === "twinkle" ? at(0.3, 6) : at(0.3, 2.5), vx: 0, dx: this.u(-0.6, 0.6) * m, drag: 0.5, follow: 0.15, vy: this.u(-0.35, 0.35) * m, life: look === "firefly" ? this.u(20, 40) : this.u(1.5, 5) });   // (fireflies stay long enough to answer each other)
        else { const dx = this.u(-0.4, 0.4) * m, vx = -air(HW / 2, z, 1) + dx;
          // (each its own weight: spray a drop of water a tenth of a millimetre, dust a grain of sand a sixteenth - they sink a
          // little in still air and ride the eddies up and down, settling where they come down)
          const fall = PX.settleSpeed ? PX.settleSpeed(regionKind === "spray" ? "water" : "sand", regionKind === "spray" ? 1e-4 : 6e-5) * this.u(0.6, 1.4) : 0.2;
          Object.assign(p, { x: this.u(0, reach(vx, 3)), y: at(0.2, 2.5), vx, dx, drag: 1.5, follow: 1, vy: fall * m, fall, life: this.u(8, 16), settles: 1 }); p.vx = -air(Math.max(0, Math.min(HW, p.x)), z, 1) + dx; }   // (pollen and spray drift low over the land and water they come off: single specks high in a clear sky read as dead pixels)
        return p;
      });
    }
    // where something meets what it falls onto: the G-buffer read back (this.depth) at its cell - a surface at
    // about its own distance there, whose top it is (the cell above it further off, or sky: it faces up), takes it - a flake
    // or a leaf settles on a roof, a crown, a wall's coping, and lies there a while; a drop that reaches the land at its
    // distance lands: in water it rings the wave field there, on the ground it splashes (mods.landed)
    const dm = this.depth, GW = dm ? dm.W : 0;
    const topAt = (p) => { if (!dm) return false; const cx = Math.floor(p.x / 2), cy = Math.floor(p.y / 2); if (cx < 0 || cy < 1 || cx >= GW || cy >= dm.H) return false;
      const zq = dm.z(cy * GW + cx); if (zq <= 0 || Math.abs(zq - p.z) > 0.06 * p.z) return 0; const za = dm.z((cy - 1) * GW + cx); return za <= 0 || za < zq * 0.92 ? zq : 0; };   // (about: by a share of how far off it is - a crest kilometres off is not beside a tree at one)
    // the land under a thing that falls from somewhere standing on it (p.finds): the first place it comes down past that is as near as it is and lies as ground does, nearer row by row;
    // ground much nearer is a rise before it: it has gone down behind (-1)
    const groundAt = (p) => { if (!dm) return 0; const cx = Math.floor(p.x / 2), cy = Math.floor(p.y / 2); if (cx < 0 || cy < 3 || cx >= GW || cy >= dm.H - 3) return 0;
      const j = cy * GW + cx, zq = dm.z(j); if (zq < p.z || PX.materialTable()[(7 * 256 + dm.m(j)) * 4] > 0 || dm.z(j - 3 * GW) > zq * 0.996 || dm.z(j + 3 * GW) < zq * 1.004) return 0; return zq > p.z * 1.25 ? -1 : zq; };
    const move = (list, sway) => {
      for (const p of list) {
        if (p.drag && !p.settled) p.vx += (-air(p.x, p.z || 1, hOf(p)) * p.follow + p.dx - p.vx) * Math.min(1, p.drag * dt);   // carried by the air
        if (p.fall != null && !p.settled) { const z = p.z || 1; p.vy += ((p.fall - airV(p.x, z, hOf(p))) * metre(z) - p.vy) * Math.min(1, dt * 9.81 / Math.max(0.1, p.fall)); }
        if (p.cam) p.x -= cam * p.cam * dt;                // in the world, so the walking camera passes them
        p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
        if (sway && !p.settled) { if (p.fall) p.ph += dt * 2 * Math.PI * 1.5 * p.fall; else p.ph += dt * 2;   // (a falling leaf or flake rocks side to side as fast as it falls; a flier's own wandering flight)
          p.x += Math.sin(p.ph) * sway * (p.z || 1) * dt; }
        let zt; if (p.settles && !p.settled && p.vy > 0 && !(p.y < p.clear) && (n++ & 3) === 0 && (zt = topAt(p))) { p.settled = true; p.vx = p.vy = 0; p.z = zt + 0.002; p.life = p.look ? this.u(20, 50) : this.u(4, 14); }   // (asked every fourth: a few hundred at once; it lies on that surface, in front of it)
        if (p.finds && !p.settled && p.vy > 0 && p.y > p.clear) { const zg = groundAt(p); if (zg < 0) p.life = 0; else if (zg) { p.settled = true; p.vx = p.vy = 0; p.z = zg + 0.002; p.life = this.u(30, 70); p.ground = 1; } }
        if (p.land != null && !p.settled && p.y > p.land) {   // it reaches the land at its distance
          if (p.settles && p.vy > 0) { p.settled = true; p.vx = p.vy = 0; p.y = p.land; p.z += 0.01; p.life = p.look ? this.u(30, 70) : this.u(3, 9); p.ground = 1; }
          else if (p.drop) { p.x -= (p.vx - cam * p.cam) * (p.y - p.land) / p.vy; p.life = 0; if (p.drop === 1 && mods.landed && dm) { const lk = mods.landed(p.x / K, p.land / K, p.z, p.vy / metre(p.z)); if (lk === "ground" && this.splashes.length < 300) this.splashes.push({ x: p.x, y: p.land, z: p.z, life: 0.18 }); } }
          else { p.y = p.land; p.vy = -Math.abs(p.vy); } }   // (what hovers keeps above the land)
      }
      return list.filter((p) => p.life > 0 && p.y < HH + 20 && p.y > -40 && p.x > -1600 && p.x < 1600);   // (either side: what the wind brings in from the left starts off the left edge)
    };
    let n = this.mvN = (this.mvN || 0) + 1;
    // the drops too many to draw falling (a steady rain is hundreds a square metre a second), seen only where they burst:
    // on whatever the rain meets, by what it is made of (mods.spatter: the engine's rainHits)
    if (flux.rain > 0 && mods.spatter && dm) for (let k = Math.min(140, Math.floor(2400 * Math.min(2, flux.rain) * dt + r.random())); k > 0; k--) {
      const x = Math.floor(r.random() * GW), q = mods.spatter(x, Math.floor(r.random() * dm.H)); if (!q || this.splashes.length >= 700 || q.flat && r.random() < 0.65) continue;   // (of level ground's, seen edge on, only the larger show)
      this.splashes.push({ x: x * 2 + Math.floor(r.random() * 2), y: q.y * 2, z: q.z + 0.01, film: q.film, life: 0.1 + 0.14 * q.film, life0: 0.1 + 0.14 * q.film }); }
    for (const q of this.splashes) { q.life -= dt; q.x -= cam * q.z * dt; } this.splashes = this.splashes.filter((q) => q.life > 0);
    this.rain = move(this.rain, 0);
    if (!mods.freezeSnow) this.snow = move(this.snow, 18);
    for (const x of mods.extra || []) this.extra(x, dt, air);
    this.extras = move(this.extras, 6);
    // fireflies answer each other (Mirollo and Strogatz's pulse-coupled flashing): each flashes when its own
    // slow clock comes round, and a flash seen nearby brings its neighbours' clocks a little forward - so flashes start
    // scattered and fall into step, in waves across the meadow
    const ff = this.amb.filter((p) => p.look === "firefly");
    for (const p of ff) { p.fp = (p.fp ?? Math.random()) + dt / (p.per || (p.per = 1.5 + Math.random() * 0.06)); p.fl = Math.max(0, (p.fl || 0) - dt); }
    for (let again = true; again;) { again = false;   // (one brought to its flash flashes at once, and may bring others: absorption, so they come into step)
      for (const p of ff) if (p.fp >= 1) { p.fp = -1e-9; p.fl = 0.8; again = true;
        for (const q of ff) if (q !== p && q.fp > 0 && Math.abs(q.x - p.x) + Math.abs(q.y - p.y) < 80 * K) q.fp = Math.min(1, q.fp + 0.03 + 0.03 * q.fp); } }
    for (const p of ff) if (p.fp < 0) p.fp = 0;
    // with music playing to a steady beat, the beat is a flash every one of them sees (as fireflies fall in with a
    // flashing lamp - Buck 1988): a smaller nudge than a neighbour's, so they come round to it over a few bars, still in
    // their own waves, and drift free again when the music stops
    if (this.beat) for (const q of ff) if (q.fp > 0.75) q.fp = 1; else if (q.fp > 0.4) q.fp += 0.04 + 0.04 * q.fp;   // (one nearly due flashes with it)
    for (const p of this.amb) {
      if (p.ground === 1 && p.settled) { p.ground = 2; if (mods.wetAt && mods.wetAt(p.x / K, p.y / K)) p.float = 1; else if (mods.settle && mods.settle(p.x / K, p.y / K, p.col)) p.life = 0; }   // a leaf on the ground: kept by the ground where it fell (or on a pack: engine.settleAt)
      // on water it floats: carried by the current and by a thirtieth of the wind, until it comes ashore
      if (p.float) { p.vx = (mods.current || 0) * K * p.z - air(p.x, p.z, 0.1) * 0.03; if (r.random() < dt * 3 && !mods.wetAt(p.x / K, p.y / K)) { p.float = 0; p.vx = 0; } }
      if (p.settled && !p.float && mods.gustAt && (mods.strength || 0) * mods.gustAt(p.x / K, p.z || 1, 0.1) > 0.4 && r.random() < dt * 0.6) { p.settled = false; p.vy = -0.8 * metre(p.z || 1);
        p.life = 8; }   // and a gust takes it on
    }
    this.amb = move(this.amb, 14);
    if (!mods.flux) this.stormStep(dt,weather === "storm" && intensity > .4);
    // small lives: butterflies over the meadow by day, bats over the trees at dusk
    const fa = mods.fauna || {};
    if (fa.fly) this.spawn(this.fauna, 6, Math.floor(0.25 * dt + r.random()), () => ({ kind: "fly", x: HW + 20, y: this.u(HH * 0.72, HH * 0.84), vx: 0, dx: -this.u(5, 20), drag: 0.8, follow: 0.35, cam: 1, vy: 0, life: 60, ph: this.u(0, 6.28),
      col: [[250, 230, 120], [250, 250, 250], [240, 150, 60], [150, 190, 250]][r.integers(4)] }));
    if (fa.bats) this.spawn(this.fauna, 8, Math.floor(0.6 * dt + r.random()), () => ({ kind: "bat", x: this.u(-20, HW + 20), y: this.u(HH * 0.35, HH * 0.6), vx: this.u(-60, 60), dx: 0, cam: 0.3, vy: 0, life: 20, ph: this.u(0, 6.28) }));
    for (const p of this.fauna) {
      p.ph += dt;
      // (each its own mind, not a curve: a butterfly's flight is a jinking random walk - each wingbeat a push in a new
      // direction, its speed relaxing between - kept to the meadow's band of air; a bat hunts, sharp turns after what it
      // hears, dips and climbs, kept to the air over the trees)
      if (p.kind === "fly") { p.vy += (r.random() - 0.5) * 260 * dt - p.vy * 3 * dt + (HH * 0.78 - p.y) * 0.6 * dt; p.dx += (r.random() - 0.5) * 160 * dt - (p.dx + 10) * 1.5 * dt; }
      else { if (r.random() < dt * 1.5) p.vx = this.u(-70, 70); p.vy += (r.random() - 0.5) * 900 * dt - p.vy * 4 * dt + (HH * 0.47 - p.y) * 1.5 * dt; }
    }
    this.fauna = move(this.fauna, 0);
    for (const b of this.bolts) b.life -= dt;
    this.bolts = this.bolts.filter((b) => b.life > 0);

    for (const s of this.stars) { s.x += s.dx * dt; s.y += s.dy * dt; s.life -= dt; }
    this.stars = this.stars.filter((s) => s.life > 0);
    for (const f of this.birds) this.stepFlock(f, dt, air);
    this.birds = this.birds.filter((f) => f.x > -60);
    if (events.has("lanterns"))
      this.spawn(this.lanterns, 120, Math.floor(3 * dt + r.random()), () => ({ x: this.u(0, HW), y: HH * 0.85, vx: 0, dx: this.u(-6, 6), drag: 0.3, follow: 0.4, cam: 0.5, vy: -this.u(10, 22), life: 60, ph: this.u(0, 6.28) }));
    this.lanterns = move(this.lanterns, 6);
  }

  /* Extra falling things from the catalog: glowing embers, chiming crystal hail. */
  extra(x, dt, air) {
    this.spawn(this.extras, 400, Math.floor(x.rate * dt + this.rng.random()), () => x.kind === "hail"
      ? (() => { const z = rainZ(this.u(0, 1)); return { kind: "hail", x: this.u(-40, HW + 80 + air(HW / 2, z, 20) * 3), y: -10, vx: -air(HW / 2, z, 20) * 3, vy: this.u(380, 520) * z, cam: z, z, land: landY(z), drop: 1, life: 3, ph: this.u(0, 6) }; })()
      : (() => { const z = rainZ(this.u(0, 1)); return { kind: "ember", x: this.u(0, Math.min(1500, HW + 60 + air(HW / 2, z, 20) * 25)), y: -10, vx: -air(HW / 2, z, 20), dx: this.u(-0.4, 0.4) * metre(z), drag: 1.2, follow: 1, cam: z, z, land: landY(z), drop: 2, life: 40, ph: this.u(0, 6) }; })());
  }

  /* ---------------------------------------------------------------- draw (context in 960-space) */
  /* Hidden behind something nearer (embers showed in front of the spires): each particle has its own
   * depth, kept with it, and is drawn only where the G-buffer holds nothing nearer (engine.gbAsk, set each frame). */
  hidden(p) {
    const dm = this.depth; if (!dm) return false;
    if (p.z === undefined) p.z = 0.1 + this.rng.random() * 1.3;
    const cx = Math.floor(p.x / 2), cy = Math.floor(p.y / 2);
    return cx >= 0 && cy >= 0 && cx < dm.W && cy < dm.H && dm.z(cy * dm.W + cx) > p.z;
  }
  draw(g, night, LS = null, E = null) {
    const t = this.t, rgb = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
    // a matte thing in the air (a butterfly, a leaf, a petal, seed down) is lit as everything else is: by the scene's light,
    // and over the ground by what of it reaches its spot (engine.lightLeft: in a tree's shadow, the shade's light) - drawn at
    // its own colour, a white or sky-blue butterfly flashed in the shade under the trees. The shade asked again
    // every eighth frame a speck (they drift slowly; a few hundred about at once)
    const G0 = PX.G0, n = (this.litN = (this.litN || 0) + 1);
    const airs = new Map(), throughAir = (h) => { let f = airs.get(h); if (!f) airs.set(h, f = PX.litAt(LS, h)); return f; };
    const lit = (p) => { if (!LS) return rgb(p.col);
      const ax = Math.round(p.x / 2), ay = Math.round(p.y / 2);
      if (E && ay > G0 + 2 && (p.lk === undefined || (n + (p.lkPh ??= (p.ph * 97) | 0)) % 8 === 0)) p.lk = E.lightLeft(ax, ay, 1, LS);
      const far = Math.round(PX.CAM.lens.hazeOf(LS, p.z || 1) * 32) / 32;   // (seen through as much air as it is far)
      return PX.litCss(far > 0 ? throughAir(far)(p.col) : p.col, far > 0 ? PLAIN : LS, 1, ay > G0 + 2 ? p.lk : null, E && E.airOver ? E.airOver(ay, p.z || 1) : null); };
    for (const p of this.lanterns) {
      g.fillStyle = "rgb(255,214,140)"; g.fillRect(Math.round(p.x), Math.round(p.y), 3, 4);
      this.glow.draw(g, p.x + 1, p.y + 2, 6, [255, 150, 60], 0.6, true, true, null, 1, p.uid ||= ++UID);
    }
    for (const p of this.amb) {
      if (this.hidden(p)) continue;
      const tw = 0.5 + 0.5 * Math.sin(t * 6 + p.ph);
      // (a flash swells and fades over most of a second, small: a third of a second at ten pixels read as a light popping in)
      if (p.look === "firefly") { const fl = p.fl > 0 ? Math.sin(Math.PI * p.fl / 0.8) : 0.08;
        this.glow.draw(g, p.x, p.y, 1, [180, 255, 100], fl * Math.max(0, night * 1.4 - 0.15) * (1 + this.pulse * 0.25), true, true, null, p.z || 1, p.uid ||= ++UID); }   // (only as it darkens: by day they were yellow dots in the rain)   // its flash (above)
      else if (p.look === "wisp") { const b = Math.pow(0.5 + 0.5 * Math.sin(t * 6.283 / p.per + p.ph), 2), fade = Math.min(1, p.life / 6);
        this.glow.draw(g, p.x, p.y, 2, p.col, b * fade * Math.min(1, night * 1.3) * 0.7, true, true, null, p.z || 1, p.uid ||= ++UID); }   // (fades as it goes: nothing switched off)
      else if (p.look === "glitter") { if (tw > 0.7) { g.fillStyle = "#fff"; g.fillRect(Math.round(p.x), Math.round(p.y), 2, 2); } }
      else if (p.look === "spore") { g.fillStyle = rgb(p.col); g.fillRect(Math.round(p.x), Math.round(p.y), 2, 2); const age = (p.life0 ??= p.life) - p.life; this.glow.draw(g, p.x + 1, p.y + 1, 0.3, p.col, (0.3 + 0.3 * tw) * Math.min(1, age / 0.6, p.life / 1.5), true, true, null, p.z || 1, p.uid ||= ++UID); }   // (brightening as it comes up, dimming as it cools: its light comes and goes with it)   // (a crisp point with a little light: a 7-px glow alone read as a fuzzy disc)
      else { g.fillStyle = lit(p); g.fillRect(Math.round(p.x), Math.round(p.y), (p.z || 1) > 1.1 ? 4 : (p.z || 1) < 0.5 ? 2 : 3, 2); }   // (by its distance: a near leaf a step bigger)
    }
    // a drop landing on the ground at its distance (fx update: mods.landed), a crown of three specks near, one far
    const drop = [0.15, 0.25, 0.4, 0.6].map((a) => LS ? PX.litCss([226, 236, 250], LS, a) : `rgba(220,232,250,${a})`);   // (fainter the less is thrown up and the further off)
    for (const q of this.splashes) { if (this.hidden(q)) continue; g.fillStyle = drop[q.film == null ? 3 : Math.min(3, (q.film > 0.2 ? 1 : 0) + (q.film > 0.5 ? 1 : 0) + (q.z > 0.9 ? 1 : 0))]; const X = Math.round(q.x), Y = Math.round(q.y);
      if (q.film != null) {                             // swallowed: a speck where it struck; thrown: two more flung up and out, falling back
        const t = 1 - q.life / q.life0, up = Math.round((2 + 8 * q.film) * q.z * 4 * t * (1 - t)), out = Math.round((2 + 5 * q.film * t) * q.z), s = q.z > 0.5 ? 2 : 1, th = q.z > 0.9 ? 2 : 1;
        if (t < 0.5 || q.film <= 0.2) g.fillRect(X, Y, s, th); if (q.film > 0.2) { g.fillRect(X - out, Y - up, s, th); g.fillRect(X + out, Y - up, s, th); } continue; }
      if (q.z > 0.9) { g.fillRect(X - 2, Y - 2, 1, 1); g.fillRect(X + 2, Y - 2, 1, 1); } g.fillRect(X, Y, 1, 1); }
    for (const p of this.fauna) {
      const X = Math.round(p.x), Y = Math.round(p.y), open = Math.sin(p.ph * (p.kind === "bat" ? 18 : 14)) > 0;
      if (p.kind === "fly") {
        g.fillStyle = LS ? lit(p) : rgb(p.col.map((v) => v * (1 - 0.6 * night)));
        if (open) { g.fillRect(X - 3, Y - 2, 2, 2); g.fillRect(X + 1, Y - 2, 2, 2); } else g.fillRect(X - 1, Y - 3, 2, 3);
        g.fillStyle = "rgb(60,44,40)"; g.fillRect(X - 1, Y - 1, 2, 2);
      } else {
        g.fillStyle = "rgb(26,22,30)"; g.fillRect(X - 1, Y - 1, 2, 2);
        if (open) { g.fillRect(X - 5, Y - 3, 4, 2); g.fillRect(X + 1, Y - 3, 4, 2); } else { g.fillRect(X - 4, Y, 3, 2); g.fillRect(X + 1, Y, 3, 2); }
      }
    }
    for (const p of this.extras) {
      if (this.hidden(p)) continue;
      if (p.kind === "ember") this.glow.draw(g, p.x, p.y, 1, [255, 150, 60], 0.6 + 0.4 * Math.sin(t * 5 + p.ph), true, true, null, p.z || 1, p.uid ||= ++UID);
      else { g.fillStyle = Math.sin(t * 20 + p.ph) > 0.6 ? "#fff" : "rgb(190,225,255)"; g.fillRect(Math.round(p.x), Math.round(p.y), 2, 3); }
    }
    if (this.snow.length) {
      g.fillStyle = "rgb(240,244,255)";
      for (const p of this.snow) { if (this.hidden(p)) continue; const sz = p.z > 1.1 ? 4 : 2;   // (near flakes a step bigger; far ones behind the land are hidden)
        g.fillRect(Math.round(p.x), Math.round(p.y), sz, sz); }
    }
    // Everything below is drawn on the art-pixel grid (2x2 blocks in this 960-wide pass): a canvas stroke
    // antialiases and breaks the pixel look. aline steps a line in art pixels, thickness w art pixels.
    const aline = (x0, y0, x1, y1, w = 1) => {
      const ax0 = Math.round(x0 / 2), ay0 = Math.round(y0 / 2), ax1 = Math.round(x1 / 2), ay1 = Math.round(y1 / 2), n = Math.max(Math.abs(ax1 - ax0), Math.abs(ay1 - ay0), 1);
      for (let k = 0; k <= n; k++) g.fillRect((Math.round(ax0 + (ax1 - ax0) * k / n) - (w >> 1)) * 2, (Math.round(ay0 + (ay1 - ay0) * k / n) - (w >> 1)) * 2, w * 2, w * 2);
    };
    if (this.rain.length) {                             // streaks along each drop's path
      // each streak one picture from a sheet of them made once (rainStreaks: the same stepped line aline draws, every
      // slant and length rain has): 1400 drops as ~14,000 one-pixel fills cost 5 ms a frame on the Pi; as one quad each
      // and all from one picture, one batch
      const RS = rainStreaks();
      g.fillStyle = "rgba(170,185,205,0.55)";
      for (const p of this.rain) if (!p.sh) {
        if (this.hidden(p)) continue;
        const ax0 = Math.round(p.x / 2), ay0 = Math.round(p.y / 2), dx = Math.round((p.x - p.vx * 0.075) / 2) - ax0, dy = Math.round((p.y - p.vy * 0.075) / 2) - ay0;
        if (dx < -RS.R || dx > RS.R || dy < -RS.R || dy > RS.R) { aline(p.x, p.y, p.x - p.vx * 0.075, p.y - p.vy * 0.075); continue; }   // (a rain no sheet holds: an event's)
        const c = RS.C * 2, sx = (dx + RS.R) * c, sy = (dy + RS.R) * c;
        g.drawImage(RS.cv, sx, sy, c, c, (ax0 - RS.R) * 2, (ay0 - RS.R) * 2, c, c);
      }
      for (const p of this.rain) if (p.sh) {            // sunshower drops: a short bright stroke, now and then a glint as one catches the sun
        const glint = Math.sin(this.t * 9 + p.ph) > 0.93;
        g.fillStyle = glint ? "rgba(255,252,236,0.95)" : "rgba(250,244,222,0.6)";
        aline(p.x, p.y, p.x - p.vx * 0.012, p.y - p.vy * 0.012);
      }
    }
    if (this.birds.length) {                            // a skein of birds, each a little pixel V, wings up or level
      g.fillStyle = "rgb(40,36,44)";
      for (const fl of this.birds) for (const p of fl.b) {
        const x = p.x, y = p.y, f = Math.sin(p.ph) > 0 ? 4 : 2;
        aline(x - 5, y - f, x, y); aline(x, y, x + 5, y - f);
      }
    }
    for (const s of this.stars) {                       // a shooting star: a bright head and a tail fading out
      const k = s.life / s.max;
      for (let j = 0; j < 10; j++) {
        const f = j / 10, c = Math.round(255 * (1 - f) * k);
        g.fillStyle = `rgb(${c},${c},${Math.min(255, c + 20)})`;
        aline(s.x - s.dx * 0.03 * f, s.y - s.dy * 0.03 * f, s.x - s.dx * 0.03 * (f + 0.1), s.y - s.dy * 0.03 * (f + 0.1));
      }
    }
    const poly = (pts, w) => { for (let i = 1; i < pts.length; i++) aline(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], w); };
    for (const b of this.bolts) {                       // lightning: pale branches, a violet glow round a white core, all in art pixels
      if ((b.life * 20) % 2 >= 1.4) continue;           // it flickers
      g.fillStyle = "rgb(200,210,255)"; b.branches.forEach((br) => poly(br, 1));
      g.fillStyle = "rgba(150,160,255,0.7)"; poly(b.pts, 3);
      g.fillStyle = "#fff"; poly(b.pts, 1);
    }
    if (this.flash > 0.01) {
      const v = Math.round(90 * this.flash);
      g.globalCompositeOperation = "lighter";            // the sky lights up; the land stays a silhouette
      const gr = g.createLinearGradient(0, 0, 0, HH);
      gr.addColorStop(0, `rgb(${v},${v},${Math.round(v * 1.15)})`); gr.addColorStop(0.62, `rgb(${Math.round(v * 0.7)},${Math.round(v * 0.7)},${Math.round(v * 0.8)})`);
      gr.addColorStop(0.75, `rgb(${Math.round(v * 0.12)},${Math.round(v * 0.12)},${Math.round(v * 0.15)})`); gr.addColorStop(1, "rgb(0,0,0)");
      g.fillStyle = gr; g.fillRect(0, 0, HW, HH);
      g.globalCompositeOperation = "source-over";
    }
  }
}

Object.assign(PX, { FX, Glows, HW, HH, REGION_PARTICLES });
})(typeof self !== "undefined" ? self : this);
