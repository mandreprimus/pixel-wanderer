/* Pixel Wanderer: the ground remembers (simulation only where the world feels more alive -
 * where things answer each other).
 *
 * One state for the road, kept in world position (so it holds however the camera moves):
 *   hollows   the road's own unevenness, a height map (ruts along it, dips here and there), the same every time a
 *             stretch comes into view;
 *   level     how much water is standing: rain raises it, sun and wind lower it. A puddle is wherever a hollow lies
 *             under the level - so puddles grow from their middles, join as it rains on, and shrink back from their
 *             edges over the hour after;
 *   prints    every footfall of every walker, where the ground takes one: deep in snow (filled again as it snows),
 *             in sand, salt and ash (smoothed by the wind), in mud while the road is soft; and on any road, the wet
 *             prints of someone who has just stepped through a puddle, drying behind them;
 *   rings     where a raindrop or a foot meets standing water.
 * Speed <-> degree: rings are small and brief; levels and prints change over minutes. */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, G0, hash01, fbm1, fbm2 } = PW;
const { FEET_Y, PATH0, PATH1 } = PW, RH = PATH1 - PATH0;   // (gen.js: the shared rows)
const N = 2048, MASK = N - 1;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/* What a road is made of, for what it keeps: soft (takes a print dry), mud (takes one when wet), hard (only wet prints);
 * soak: how much of the standing water it holds (boards let it through, sand drinks most of it). */
const SURFACE = { snow: ["soft", 0], sand: ["soft", 0.45], salt: ["soft", 0.7], ash: ["soft", 0.6], dirt: ["mud", 1], peat: ["mud", 1.1], leaves: ["mud", 0.8], moss: ["mud", 0.8],
  flag: ["hard", 0.9], rails: ["mud", 0.7], steps: ["hard", 0.7], boardwalk: ["hard", 0] };
const PRINT = { snow: 0.62, soft: 0.8, mud: 0.66, wet: 0.74 };   // how far down the road's own ramp a print goes at its deepest (ground.draw)

class Ground {
  constructor(E) {
    this.E = E; this.level = null; this.ice = 0; this.prints = []; this.rings = []; this.litter = [];   // litter: what has fallen and lies here
    this.marks = [];                                    // what the travelers' stops leave, and the path to the Old Tree
    this.hol = new Uint8Array(N * RH); this.colX = new Int32Array(N).fill(-2147483648); this.seed = 0;
  }
  /* The road's hollows at world column wx (0..255 per row): long shallow dips, and two ruts wandering along it. */
  column(wx) {
    const i = wx & MASK; if (this.colX[i] === wx) return i * RH;
    this.colX[i] = wx;
    const s = this.seed, r1 = RH * 0.36 + (fbm1(wx / 90, s + 1, 2) - 0.5) * 5, r2 = RH * 0.7 + (fbm1(wx / 110, s + 2, 2) - 0.5) * 5, deep = 0.5 + 0.5 * fbm1(wx / 60, s + 3, 2);
    for (let r = 0; r < RH; r++) {
      const rut = Math.max(Math.exp(-((r - r1) ** 2) / 9), Math.exp(-((r - r2) ** 2) / 9));
      this.hol[i * RH + r] = clamp(Math.round((fbm2(wx / 20, r / 3.4, s + 4, 2) * 0.9 + rut * 0.11 * deep) * 255), 0, 255)   // pools a few rows deep and some tens of pixels long, likelier along the ruts;
    }
    return i * RH;
  }
  /* The hollow depth above which water stands, 0..255 (256: nowhere). */
  shore(env) { const lv = this.level * env.soak; return lv <= 0.01 ? 256 : Math.round((0.9 - 0.27 * Math.min(1, lv)) * 255); }
  /* How far the streams stand over their ordinary water, 0..255 of a bank's height: by what the hills send down (climate.js riverAt, falls.js state). */
  rise() { const env = this.envNow; return env && !env.cold ? Math.round(clamp((this.E.falls.state().flow - 0.55) / 0.45, 0, 1) * 255) : 0; }
  /* The bank cells in view that the risen water covers: [world x, y]. */
  banks(rise) {
    const E = this.E, w = E.world, cx = w.camX + W / 2, half = W / (2 * E.groundScale(G0)), CW = PW.STAGE_KIT.CW, out = [];
    for (let k = Math.floor((cx - half) / CW); k <= Math.floor((cx + half) / CW); k++) { const c = E.chunks.get(E.key(w.scene, "ground", k)); if (!c || !c.bank) continue;
      for (let j = 0; j < c.bank.length; j += 3) if (c.bank[j + 2] < rise) out.push([k * CW + c.bank[j], c.bank[j + 1]]); }
    return out;
  }
  puddleAt(wx, r, shore) { return r >= 0 && r < RH && this.hol[this.column(Math.floor(wx)) + r] > shore; }
  /* What the weather and the place are doing to the ground just now. */
  env(life) {
    const w = this.E.world, R = PW.seasonReg(w.region, w.scene[1]), path = (PW.REG[w.region] || {}).path || "dirt";
    const white = !!R.snow || path === "snow" || (life.snow > 0.35 && !PW.bareGround(w.region)), [kind, soak] = SURFACE[white ? "snow" : path] || SURFACE.dirt;   // (falling snow does not lie on salt or the warm lava field: life.road)
    const flux = w.precipitation(this.E.events.mods?.forceRain);
    const cold = w.temp <= 1 || !!R.snow;   // (melt only when warm enough: climate.js)
    return { kind, soak, white, cold, temp:w.temp, wet: life.wet, wind: life.strength, sun: Math.max(0, Math.min(1, w.sun()[0] / 30)) * (w.weather === "clear" ? 1 : 0.3),
      rain: flux.rain, snowfall: flux.snow, melt: w.pins?.weather ? 0 : (life.history?.meltRate || 0) };
  }
  /* Time passing over the ground: water rising and going, prints filling in. */
  step(dt, env) {
    if (this.level == null) this.level = env.rain > 0.5 ? 0.6 : Math.min(0.6, env.wet * 0.7);   // (arriving in the rain, the puddles are already there)
    const drying = (0.6 + 0.9 * env.sun) * (1 + env.wind) / 3600;
    const balance = this.level + dt * (env.rain / 240 + (env.melt || 0) - drying);
    // A full shallow rut holds 3 kg/m² of water. Exchange sensible
    // heat with the air and sunlight at the melting point. Phase change
    // consumes 334 kJ/kg. Only the liquid share drains away.
    const heat=(env.temp??0)*12*(1+env.wind)+env.sun*65;
    const available=clamp(this.level+dt*(env.rain/240+(env.melt||0)),0,1);
    this.ice=clamp(this.ice-dt*heat/(334000*3),0,available);
    this.level = clamp(balance, this.ice, 1);
    const fl = this.E.events && this.E.events.mods && this.E.events.mods.flood;   // the road flooded: the water stands over it for a while, rising and going slowly
    if (fl) this.level = Math.max(this.level, Math.min(1, this.level + dt / 120, fl));
    for (const p of this.prints) {
      const k = p[3];
      p[2] -= dt * (k === "snow" ? 1 / 700 + env.snowfall / 70 + (env.cold ? 0 : 1 / 240) : k === "soft" ? 1 / 420 + env.wind / 45 + env.rain / 40
        : k === "mud" ? (env.wet > 0.25 ? 1 / 1200 + env.rain / 300 : 1 / 500) : (1 / 28) * (1 + env.sun) / (1 + 3 * env.wet));
    }
    if (this.prints.length && (this.prints[0][2] <= 0 || this.prints.length > 700)) this.prints = this.prints.filter((p) => p[2] > 0).slice(-700);
    for (const r of this.rings) r[2] += dt;
    if (this.rings.length && this.rings[0][2] > this.rings[0][3]) this.rings = this.rings.filter((r) => r[2] <= r[3]);
  }
  /* A foot comes down at world x, row y (a traveler, a companion, anyone walking the road). who: something that lasts
   * between steps, to carry the wet of a puddle onto the next few prints. */
  footfall(wx, y, env, who, size = 2) {   // size: the print's width (a person 2, a small animal 1)
    const r = y - PATH0, shore = this.ice > 0 && this.ice >= this.level*.5 ? 256 : this.shore(env);
    if (this.puddleAt(wx, r, shore)) {                  // a foot in a puddle: the water pushed down (its rings are the wave field's: water.js), a drop or two thrown
      const F = this.E.lakes && this.E.lakes.field; if (F) F.poke(wx, y - (PW.G0 + 3), 1.4);
      this.rings.push([wx, y, 0, 0.5, 3]); if (who) who.wetFeet = 7; return "splash"; }
    // (only where the road crosses through the water - a ford, stepping stones - not over a bridge: regions.js streamCross)
    const w = this.E.world, wet = w && PW.streamsIn && who && who.state === "party" ? PW.streamsIn(w.region, w.seed, wx - 4, wx + 4) : [];
    const ford = wet.length && PW.iceCover(w.region, w.now, w.seed) < 0.6 && ["ford", "stones"].includes(PW.streamCross(w.region, w.seed, wet[0], !!(PW.seasonReg(w.region, w.scene[1]) || {}).snow));
    if (ford) {                                         // wading a ford: the stream pushed aside (its rings are the wave field's), a wake behind, wet feet after
      const F = this.E.lakes && this.E.lakes.field; if (F) F.poke(wx, y - (PW.G0 + 3), 1.1);
      this.rings.push([wx, y, 0, 0.6, 3]); who.wetFeet = 7; if (PW.game && PW.game.waded) PW.game.waded(); return "splash"; }
    this.kick(wx, y, who);
    const kind = env.kind === "soft" ? (env.white ? "snow" : env.rain > 0.3 || env.wet > 0.6 ? null : "soft") : env.kind === "mud" && env.wet > 0.25 ? "mud" : null;
    if (kind) { this.prints.push([wx, y, 1, kind, size]); return kind; }
    if (who && who.wetFeet > 0 && env.wet < 0.6) { this.prints.push([wx, y, who.wetFeet-- / 7, "wet", size]); return "wet"; }   // (on a road already wet all over, nothing shows)
    return null;
  }
  update(dt, life) {
    const w = this.E.world, env = this.env(life); this.envNow = env; this.seed = (w.seed >>> 0) % 9973;
    if (this.region !== w.region) { this.region = w.region; this.ice=0; this.level=null; this.colX.fill(-2147483648); }       // another road: other hollows
    this.step(dt, env); this.stepLitter(dt);
    for (const t of w.cast) if (t.contacts?.length) {
      if (!(w.hideParty && t.state === "party")) for (const [x, foot, fraction=1] of t.contacts) {
        const before=this.rings.length;
        this.footfall(Math.round(x), FEET_Y + foot * 2 + (t.dy || 0), env, t);
        if(this.rings.length>before){
          const ring=this.rings[before];
          ring[2]=dt*(1-fraction);
          if(ring[2]>=ring[3])this.rings.pop();
        }
      }
      t.contacts.length = 0;
    }
    const cx = w.camX; if (this.prints.length && this.prints[0][0] < cx - 900) this.prints = this.prints.filter((p) => p[0] > cx - 900);
    // (rain on the standing water: its rings are the wave field's, pushed by lakes.surface with all the water in view)
  }
  /* A petal or leaf come to rest at world x, row y (engine.settleAt): it lies there in its world place; gusts nudge those on
   * the road to its edges, where they gather; they are gone when the season turns (they fade over its first hour). */
  settle(wx, y, col) {
    if (this.litter.length > 1600) this.litter.splice(0, 200);
    this.litter.push([wx, y, col, this.E.world.season, 1]); return true;
  }
  /* A foot through fallen leaves or petals kicks the nearest few on ahead, up off the road and down again. */
  kick(wx, y, who) {
    if (!who || !this.litter.length) return;
    const dir = who.flip ? -1 : 1; let n = 0;
    for (const p of this.litter) {
      if (Math.abs(p[0] - wx) > 2 || Math.abs(p[1] - y) > 2 || n >= 3) continue;
      p[0] += dir * (2 + Math.floor(hash01(p[0], p[1] + 3) * 4)); p[5] = 0.4; n++;   // (p[5]: its time in the air, drawn as a little arc)
    }
  }
  stepLitter(dt) {
    const E = this.E, w = E.world, life = E.life, cx = w.camX;
    if (this.litter.length && this.litter[0][0] < cx - 1200) this.litter = this.litter.filter((p) => p[0] > cx - 1200);   // (far behind: left there)
    for (const p of this.litter) {
      if (p[5] > 0) p[5] = Math.max(0, p[5] - dt);
      if (p[3] !== w.season) p[4] -= dt / 3600;          // a new season: the old one's leaves go
      const r = p[1] - PATH0; if (r < 0 || r >= RH || !life || life.strength * life.gustAt(E.groundX(p[0] - cx, p[1])) < 0.35 || Math.random() > dt * 0.5) continue;
      p[0] -= 1; if (Math.random() < 0.5) p[1] += r < RH / 2 ? -1 : 1;   // a gust nudges it downwind and toward the nearer edge of the road
    }
    if (this.litter.length && this.litter[0][4] <= 0) this.litter = this.litter.filter((p) => p[4] > 0);
  }
  /* A stop's marks left on the ground at world x: "fire" an ash ring, "tent" the ground pressed where it stood,
   * "sit" a scuffed patch, "path" a footpath worn from the road to something they go to every day. They fade over hours
   * (a path over a day), by the clock. */
  mark(kind, wx) { if (this.marks.length > 60) this.marks.shift(); this.marks.push([kind, Math.round(wx), this.E.world.now]); }
  drawMarks(LS, X) {
    const E = this.E, g = this.E.g, now = E.world.now, cx = E.world.camX, R = PW.seasonReg(E.world.region, E.world.scene[1]);
    const lit = (c, a = 1) => PW.litCss(c, LS, a), dirt = R.dirt || [120, 96, 70];
    this.marks = this.marks.filter((m) => now - m[2] < (m[0] === "path" ? 864e5 : 6 * 36e5));
    for (const [kind, wx, born] of this.marks) {
      const age = (now - born) / (kind === "path" ? 864e5 : 6 * 36e5), keep = (q) => hash01(q, 1801) > age;   // fading: fewer of its pixels, never a fade
      if (Math.abs(wx - cx - W / 2) > W) continue;
      if (kind === "fire") { const y0 = FEET_Y - 2; for (let k = -4; k <= 4; k++) for (let r = 0; r < 2; r++) { if (!keep(k * 7 + r)) continue;
          g.fillStyle = lit(Math.abs(k) > 2 ? [70, 62, 58] : [40, 34, 32]); g.fillRect(X(wx + k, y0 + r), y0 + r, 1, 1); }
        g.fillStyle = lit([120, 110, 104]); if (keep(99)) g.fillRect(X(wx - 1, y0), y0, 2, 1); }   // the ash ring, charcoal at its heart
      else if (kind === "tent" || kind === "sit") { const w2 = kind === "tent" ? 15 : 4, y0 = FEET_Y - (kind === "tent" ? 7 : 2);
        for (let k = -w2; k <= w2; k++) for (let r = 0; r < 2; r++) { if (!keep(k * 13 + r + 3) || hash01(wx + k, r + 5) < 0.3) continue;
          g.fillStyle = lit(PW.ramp(dirt, r ? 0.86 : 0.93)); g.fillRect(X(wx + k, y0 + r), y0 + r, 1, 1); }
        if (kind === "tent") for (const k of [-w2 - 2, w2 + 2]) if (keep(k)) { g.fillStyle = lit([60, 50, 44]); g.fillRect(X(wx + k, y0 + 1), y0 + 1, 1, 1); } }   // the pressed ground, the peg holes
      else if (kind === "path") for (let y = PW.G0 + 4; y < PATH0; y++) {   // a footpath worn to it from the road, wider as it comes near
        const hw = 1 + (y - PW.G0) * 0.08; for (let k = -Math.ceil(hw); k <= Math.ceil(hw); k++) { if (!keep(y * 5 + k) || hash01(y, k + 9) < 0.25) continue;
          g.fillStyle = lit(PW.ramp(dirt, 0.95 + hash01(k, y) * 0.1)); g.fillRect(X(wx, y) + k, y, 1, 1); } }
    }
  }
  /* (Someone standing in a puddle is mirrored in it as every mirror shows what is over it: reflect.js.) */
  /* Drawn on the road (after it, before those who walk it). Whole pixel rows; each row at its own depth's scale. */
  draw(LS, life) {
    const E = this.E, g = E.g, cx = E.world.camX, env = this.envNow; if (!env) return;
    const X = (wx, y) => E.groundX(wx - cx, y);
    const shore = this.shore(env);
    const rise = this.rise(), floods = rise > 0 ? this.banks(rise) : [];
    if (shore < 256 || floods.length) {
      // what is under the surface, lit as the ground is: a puddle's soaked road (wetting halves the light earth gives back: 0.72 in the screen's numbers) through a few fingers of water, less at its edge; a risen stream its own water. What they mirror is every mirror's (gpass
      // mirrorCol). Frozen over, pale and dull.
      const R = PW.seasonReg(E.world.region, E.world.scene[1]), wet = (R.dirt || [120, 96, 70]).map((v) => v * 0.72), frozen = this.ice / this.level, ice = PW.material("ice").colour;
      const over = (c) => PW.litCss(c.map((v, i) => v + frozen * (ice[i] - v)), LS), body = over(PW.waterBody("water", [255, 255, 255], 0.2, wet)), edge = over(PW.waterBody("water", [255, 255, 255], 0.03, wet));
      E.gbFace = frozen>=.5 ? null : "water";
      if (floods.length) g.fillStyle = PW.litCss(PW.streamWater(E.world.region)[2], LS); for (const [wx, y] of floods) { const x0 = X(wx, y), x1 = X(wx + 1, y); if (x1 > x0) g.fillRect(x0, y, x1 - x0, 1); }   // the streams over their banks
      if (shore < 256) for (let r = 0; r < RH; r++) {
        const y = PATH0 + r, k = E.groundScale(y), a = Math.floor(cx + W / 2 - W / (2 * k)) - 1, b = Math.ceil(cx + W / 2 + W / (2 * k)) + 1;
        let run = null, top = false;
        for (let wx = a; wx <= b + 1; wx++) {
          const o = this.column(wx), wet = wx <= b && this.hol[o + r] > shore, tp = wet && (r === 0 || this.hol[o + r - 1] <= shore);
          if (run != null && (!wet || tp !== top)) { const x0 = X(run, y), x1 = X(wx, y); if (x1 > x0) { g.fillStyle = top ? edge : body; g.fillRect(x0, y, x1 - x0, 1); } run = null; }
          if (wet && run == null) { run = wx; top = tp; }
        }
      }
      E.gbFace = null;
      g.fillStyle = "rgba(232,242,255,0.6)";
      for (const [wx, y, t, life2] of this.rings) {                                              // a foot's splash throws a drop or two (its rings: the wave field)
        const f = t / life2, x = X(wx, y); if (f >= 1) continue;
        g.fillRect(x - 2, y - 2 - Math.round(f * 4), 1, 1); g.fillRect(x + 2, y - 1 - Math.round(f * 6), 1, 1);
      }
    }
    this.drawMarks(LS, X);
    for (const [wx, y, col, , f, air] of this.litter) {      // what has fallen and lies here, lit as the ground is (a kicked one up in its arc)
      if (f < 1 && hash01(wx, y) > f) continue; const x = X(wx, y); if (x < -1 || x > W) continue;
      const up = air > 0 ? Math.round(Math.sin(Math.PI * air / 0.4) * 3) : 0;
      g.fillStyle = PW.litCss(col, LS); g.fillRect(x, y - up, 1, 1); }
    // a print is the road's own stuff pressed down (or wetted): its colour a step or two down the road's ramp, in the scene's
    // light, opaque - never a dark veil over the picture (one light; tests/canvas.js lightAudit). As it fills in
    // or dries it goes in three steps, shallower, then fewer of its pixels, as the stops' marks fade.
    const R = PW.seasonReg(E.world.region, E.world.scene[1]), road = env.white ? [222, 228, 244] : (R.dirt || [120, 96, 70]), styles = {};
    const style = (kind, lv) => styles[kind + lv] || (styles[kind + lv] = PW.litCss(PW.ramp(road, 1 - (1 - PRINT[kind]) * (0.4 + 0.2 * lv)), LS));
    for (const [wx, y, v, kind, size = 2] of this.prints) {
      const x = X(wx, y); if (x < -2 || x > W) continue;
      const lv = Math.ceil(Math.min(1, v) * 3); if (lv <= 0 || (lv === 1 && hash01(wx, y + 41) < 0.5)) continue;
      g.fillStyle = style(kind, lv); g.fillRect(x, y, size, 1);
    }
  }
}
PW.Ground = Ground; PW.GROUND_ROWS = RH; PW.GROUND_Y0 = PATH0;
})(typeof self !== "undefined" ? self : globalThis);
