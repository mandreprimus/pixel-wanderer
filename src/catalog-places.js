/* Pixel Wanderer catalog: towns, castles and places on the road; the distant giants; the exotic
 * stretches where a region breaks its own rules; the anniversary. Fixed landmarks (milestones,
 * shrines, the giant's sword, ribs, aqueduct, carved faces, the sentinel, the ship on a hill, the
 * chess giants) are built into the terrain in regions.js. */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, HORIZON, G0, Rng, EV, prop, blitProp, hash01 } = PW;
const { day, night, dusk, dawn, is, season, warm, cold, snowLies, blooming, inLeaf, turning, insects, breeding, migrating, all, calm, windy, FEET_Y, fade, backX, farX, startFar } = EV;
const startBack = (E, m = 80) => EV.startBack(E, m);   // towns start a little further off
const any = null;
const BACK_Y = G0 + 1;                        // standing on the near layer's ground line (feet at +3 sank into the ground layer drawn after)

/* A place standing behind the road: built once, passes with the near layer, done once it's gone by. */
function place(id, name, tier, regions, when, w, h, draw, extra = {}) {
  prop(id, w, h, draw);
  return Object.assign({ id, name, tier, regions, when, dur: 900, layer: "back",
    init(e, E) { e.x = startBack(E); if (extra.init) extra.init(e, E); },
    draw(e, E, LS, dt) {
      const x = backX(E, e);
      blitProp(E, id, x, BACK_Y, LS);
      if (extra.anim) extra.anim(e, E, LS, x, w);
      giveTrinket(e, E, LS, x);
      return x > -w;
    } }, extra.entry || {});
}
/* The traded trinket: given to a child in the next town, a day or more after it was bought. */
function giveTrinket(e, E, LS, x) {
  const a = E.world.arcs;
  if (e.child == null) e.child = !!(a.trinket && E.world.now - (a.trinketAt || 0) > PW.DAY);
  if (!e.child) return;
  blitProp(E, "child0", x + 6, BACK_Y + 3, LS);
  const lead = E.world.lead;
  if (a.trinket && lead && Math.abs(lead.x - E.world.camX - x) < 30) { E.world.holdFor(5); delete a.trinket; }
}
/* Chimney smoke: puffs rise, swell and fade, and lean downwind as they climb into the moving air
 * (the same wind as everything else, life.js), each keeping the drift it has already made. */
const smoke = (e, E, x, y, id = 0) => E.chimneySmoke([[x, y, 1, id * 37 + 11]], 0, E.lsLast, 0.8);   // (every chimney's thread: engine chimneySmoke)

/* A place set out from solid models by the builders (settings.js PLACE), in its own country; its chimneys smoke. */
function placed(id, name, tier, regions, when, extra = {}) {
  const pics = extra.pics || [id], half = Math.max(...pics.map((q) => PW.placeSize(q)[0])) / 2, far = extra.far, back = BACK_Y;   // (pics: which of several it is this time; far: on the skyline, its foot so many rows down behind the crest)
  return Object.assign({ id, name, tier, regions, when, dur: 900, layer: far != null ? "far" : "back", variants: pics.length > 1 ? pics.length : undefined,
    init(e, E) { e.x = far != null ? startFar(E) : startBack(E, half + 20); e.pic = pics[new Rng(e.seed + 5).integers(pics.length)]; if (extra.init) extra.init(e, E); },
    draw(e, E, LS) {
      const spot = far != null && EV.onSkyline(E, e), x = far != null ? spot[0] : backX(E, e), foot = far != null ? spot[1] + far : back, r = E.world.region, se = E.world.season, key = `place-${e.pic}|${r}|${se}`;
      if (!PW.propLater(E, key, "place", e.pic, r, se)) { if (far == null) e.x = startBack(E, half + 20); return true; }   // (it waits beyond the edge until the builders have it)
      e.seen ??= e.t; const come = far != null ? Math.min(1, (e.t - e.seen) / 5) : 1;                                      // (one on the far hills comes clear of the haze)
      const a = PW.propCache.get(key);
      if (extra.under) extra.under(e, E, LS, x, foot);
      blitProp(E, key, x, foot, LS, far != null ? { par: PW.PAR.far, alpha: come < 1 ? come : undefined } : undefined);
      if (a.smokes.length) E.chimneySmoke(a.smokes.map(([dx, dy, k], i) => [x + dx, foot + dy, k, i * 37 + 11]), 0, LS, 0.8);
      if (extra.anim) extra.anim(e, E, LS, x, a);
      if (far == null) giveTrinket(e, E, LS, x);
      return x > -half;
    } }, extra.entry || {});
}
/* A model by itself, once the builders have it (settings.js model). */
const model = (E, x, y, LS, kind, size, seed, w, h, o) => { const key = `model-${kind}|${size}|${seed}`; if (PW.propLater(E, key, "model", kind, size, seed, w, h, 0)) blitProp(E, key, x, y, LS, o); };
const since = (e, E) => { const dt = Math.min(0.15, E.t - (e.lt ?? E.t)); e.lt = E.t; return dt; };

/* ---------------------------------------------------------------- towns and places */
const TOWNS = [
  placed("hamlet", "Thatched hamlet", "uncommon", ["greenmere", "bramblemoor", "tidewatch"], day),
  placed("windmills", "Windmill village", "uncommon", ["greenmere"], () => true, { anim(e, E, LS, x, a) {   // each mill's sails at the one wind's pace, taking time to gather and to stop
    const stop = E.events.active.some((q) => q.c.id === "windmills-stop"), dt = since(e, E);
    a.hubs.forEach(([dx, dy, size], i) => { const m = (e.rotors ||= [])[i] ||= { rate: 0, angle: i * 0.6 }, v = E.life?.velocityAt(x + dx, PW.PAR.near, 12) || 0;
      m.rate = stop ? 0 : m.rate + (0.36 * v * v / (64 + v * v) - m.rate) * -Math.expm1(-dt / 8); m.angle += m.rate * dt;
      E.sails(x + dx, BACK_Y + dy, 5.6 * size, m.angle, (c) => PW.litCss(c, LS)); });
  } }),
  placed("treetop", "Treetop town", "uncommon", ["emberwood"], () => true),
  placed("stilt-village", "Stilt village", "uncommon", ["glimmerfen"], () => true),
  placed("mushroom-homes", "Mushroom homes", "uncommon", ["mycelium"], () => true),
  placed("hot-spring", "Hot-spring inn", "rare", ["frostspire"], cold(0), { anim(e, E, LS, x) {   // steam off the pool, in the one air
    E.chimneySmoke([[x + 40, BACK_Y - 5, 3, 5], [x + 60, BACK_Y - 5, 3, 9]], 0, LS, 0.9, "steam"); } }),
  placed("watchtower", "Ruined watchtower", "uncommon", ["greenmere", "emberwood", "bramblemoor"], () => true),
  placed("circus", "Traveling circus", "rare", ["greenmere"], warm(16)),
  placed("night-market", "Night market", "rare", ["emberwood", "mycelium"], night),
  placed("fort", "Abandoned fort", "uncommon", ["emberwood", "glimmerfen", "bramblemoor"], () => true),
  placed("market", "Market day", "uncommon", ["greenmere", "bramblemoor", "tidewatch", "jadestep", "emberwood", "glimmerfen"],
    (w) => day(w) && w.rhythm.day(w.now).theme.id === "market", { entry: { dur: 1200 } }),
  placed("watermill", "Watermill", "uncommon", ["reedwater"], () => true, { anim(e, E, LS, x, a) {   // the wheel, six drawings to a paddle's way round
    e.turn = (e.turn || 0) + since(e, E) * 0.35; const [dx, , size] = a.hubs[0], k = Math.floor(e.turn / (Math.PI / 8) * 6) % 6;
    for (let i = 0; i < 6; i++) PW.propLater(E, `mill-wheel-${i}`, "model", "millwheel", size, i, Math.round(5.4 * size), Math.round(5 * size), 0.12);
    if (PW.propReady(`mill-wheel-${k}`)) blitProp(E, `mill-wheel-${k}`, x + dx, BACK_Y, LS, { shadow: false });
  } }),
  placed("amphitheater", "Amphitheater ruins", "rare", ["skyreach"], windy),
];

/* The Old Tree: every morning, setting out from the week's home country, the road passes the same
 * great tree, with its swing, its bench and its lantern. Its crown follows the season. Seeing it is
 * how a day begins. */
const oldTree = { id: "old-tree", name: "The Old Tree", tier: "arc", regions: any, dur: 900, layer: "back",
  when: (w) => w.region === w.rhythm.home(w) && w.fade >= 1 && day(w) && w.arcs.oldTree !== PW.dayOrdinal(w.now),   // whenever the road comes through the week's home by day (once a day), once it has fully arrived
  init(e, E) { e.x = startBack(E, 100); E.world.arcs.oldTree = PW.dayOrdinal(E.world.now); e.sea = E.world.season; e.pathed = false; },
  draw(e, E, LS) {
    const x = backX(E, e);
    const pic = "old-tree-" + e.sea, key = "place-" + pic; if (!PW.propLater(E, key, "place", pic, "greenmere")) { e.x = startBack(E, 100); return true; } blitProp(E, key, x, BACK_Y + 2, LS);
    if (!e.pathed && E.life && E.life.ground) { e.pathed = true; E.life.ground.mark("path", E.world.camX + W / 2 + (x - W / 2) / E.groundScale(BACK_Y + 3)); }   // the path worn to it from the road, daily
    const lead = E.world.lead;                          // a habit: they stop a while in its shade before going on
    if (!e.rested && lead && !E.world.piece && Math.abs(lead.x - E.world.camXf - x) < 10) { e.rested = true; E.world.holdFor(30, true); }
    return x > -95;
  } };

/* Friday night, late: fireworks over the far hills. Shells climb with a spark trail and burst - a peony of sparks, a
 * ring, a willow whose gold falls slowly in long streamers - under gravity, slowed by the air and carried by the one
 * wind, cooling in steps (light, not paint: E.emit); each burst lights the land and the water for a moment (a light of
 * the world) and leaves its smoke hanging in the air, drifting off; the last minutes end in a finale. */
const fireworks = { id: "fireworks", name: "Fireworks", tier: "calendar", regions: ["emberwood","tidewatch","jadestep"], dur: 5400, layer: "sky",
  when: (w) => PW.festivalEvening(w) && w.hour() >= 21 && w.hour() < 22.5 && ["clear", "overcast"].includes(w.weather) && w.nightFlag("fireworks", 0.7),
  draw(e, E, LS, dt) {
    const cols = [[255, 120, 90], [255, 220, 120], [140, 220, 255], [200, 140, 255], [150, 255, 160], [255, 255, 240]];
    e.rk = e.rk || []; e.bits = e.bits || []; e.next = (e.next ?? 0) - dt;
    const rnd = e.rng || (e.rng = new Rng((e.seed >>> 0) + 17)), Math_random = () => rnd.random(), pace = .12;   // its own dice (the same show from the same start)
    const finale = e.t > e.dur - 240, show = e.t < e.dur - 60;
    if (show && e.next <= 0) { e.next = finale ? 0.25 + Math_random() * 0.6 : 0.8 + Math_random() * 2.2;
      const kind = Math_random();
      e.rk.push({ x: 80 + Math_random() * (W - 160), y: HORIZON, vy: -(70 + Math_random() * 30), top: H * (0.12 + Math_random() * 0.2), c: cols[Math.floor(Math_random() * cols.length)], kind: kind < 0.5 ? "peony" : kind < 0.75 ? "ring" : "willow" }); }
    for (const r of e.rk) {
      r.y += r.vy * dt;
      E.emit(E.snap(r.x), Math.round(r.y), 1, 2, [255, 230, 190], 0.8);
      if (Math_random() < 1 - .5 ** (30 * dt)) e.bits.push({ x: r.x, y: r.y + 2, vx: (Math_random() - 0.5) * 4, vy: 6, life: 0.5, max: 0.5, c: [255, 210, 150], drag: 0.8 });
      if (r.y <= r.top) {                               // the burst
        r.done = true;
        const willow = r.kind === "willow", ring = r.kind === "ring", n = willow ? 30 : 24 + Math.floor(Math_random() * 16), sp = willow ? 20 : 26 + Math_random() * 16, c = willow ? [255, 200, 110] : r.c;
        for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2 + (ring ? 0 : Math_random() * 0.2), v = sp * (ring ? 1 : 0.65 + Math_random() * 0.45);
          e.bits.push({ x: r.x, y: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: willow ? 3 + Math_random() : 1.4 + Math_random() * 0.8, max: willow ? 4 : 2.2, c, drag: willow ? 2.2 : 0.8 }); }
        // (over the far hills: it lights them, in its colour, for a moment - light.js sky - fading as its stars burn out)
        e.flash = { x: r.x, y: r.y, c, t: 0.4 };
        if (E.life && E.life.air) for (let k = 0; k < 5; k++) E.life.air.add("smoke", r.x + (k - 2) * 4, r.y + (k % 2) * 3, 1.1);   // its smoke, hanging where it burst
      }
    }
    e.rk = e.rk.filter((r) => !r.done);
    for (const b of e.bits) {
      const air = E.life ? E.life.velocityAt(b.x,pace,10) * PW.CAM.pxPerM(pace) : 0;
      b.vy += PW.gravityAt(pace) * dt; b.vx += (air - b.vx) * dt * b.drag; b.vy -= b.vy * dt * (b.drag - 0.8) * 0.5; b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      const f = Math.max(0, b.life / b.max), lv = f > 0.55 ? 1 : f > 0.3 ? 0.7 : f > 0.12 ? 0.4 : 0.2, big = f > 0.55 && b.max > 1 && b.max < 3;
      E.emit(E.snap(b.x), Math.round(b.y), big ? 2 : 1, big ? 2 : 1, b.c, lv);
      if (big) E.emit(E.snap(b.x), Math.round(b.y), 1, 1, [255, 255, 240], 0.6);   // a white-hot core while fresh
    }
    e.bits = e.bits.filter((b) => b.life > 0);
    if (e.flash && (e.flash.t -= dt) > 0) E.emit(E.snap(e.flash.x) - 1, Math.round(e.flash.y) - 1, 3, 3, e.flash.c, e.flash.t * 2.5);   // the burst's flash: its light over the far hills (emit.js)
    return true;
  } };

/* (The vistas are in vistas.js.) */

/* Local celebrations bring strings of lanterns across the road's verge, swinging in the wind. */
const festivalLamps = {
  applewick:[3,[255,178,79]], emberwood:[0,[255,129,70]], jadestep:[0,[255,87,47]],
  glimmerfen:[1,[69,236,206]], mycelium:[3,[152,237,209]], tidewatch:[1,[255,214,129]],
  cinderveil:[1,[237,124,62]], skyreach:[3,[255,193,74]], rustfield:[2,[243,188,81]]
};
const festivalLanterns = { id: "festival-lanterns", name: "Festival lanterns", tier: "calendar",
  regions: Object.keys(festivalLamps), dur: 3600, layer: "back",
  when: w=>PW.festivalEvening(w) && (w.hour()>=17 || w.hour()<1.5) && !["rain","storm"].includes(w.weather),
  draw(e,E,LS){
    const w=E.world,g=E.g,off=-w.camX*.55;
    const [kind,countryLight]=festivalLamps[w.region],cols=[countryLight];
    const postAt = (i) => i * 68 + Math.round((PW.hash01(i, 943) - 0.5) * 48), i0 = Math.floor((-off - 120) / 68), i1 = i0 + Math.ceil(W / 44) + 4;
    const per = [6, 4, 11, 5][kind];
    for (let i = i0; i < i1; i++) {
      const xa = postAt(i), xb = postAt(i + 1), span = xb - xa; if (span < 20) continue;
      const ha = 18 + Math.round(PW.hash01(i, 944) * 8), hb = 18 + Math.round(PW.hash01(i + 1, 944) * 8);
      const x0 = E.snap(xa + off), y0 = BACK_Y - ha, y1 = BACK_Y - hb, depth = 2 + span * span / 900;   // (a hung line's sag grows as the span's square)
      g.fillStyle = PW.litCss([90, 70, 56], LS); g.fillRect(x0, y0, 1, ha);   // its post
      if (PW.hash01(i, 945) < 0.12) continue;                                  // (now and then a post with nothing strung from it)
      for (let k = 1; k < per * span / 64; k++) {
        const t = k / (per * span / 64), sag = Math.sin(Math.PI * t), xs = x0 + t * span;
        // the line swings on its posts as a hung rope does in the wind there (motion.js inWind): blown out sideways and lifted
        const ln = PW.inWind(E, (e.line || (e.line = {}))[i] || (e.line[i] = {}), x0 + span / 2, 0.55, ha / PW.CAM.pxPerM(0.55), depth, "rope");
        const x = xs + ln.lean * depth * sag, y = y0 + (y1 - y0) * t + 1 + sag * depth * Math.sqrt(1 - ln.lean * ln.lean);
        g.fillStyle = PW.litCss([60, 50, 46], LS); g.fillRect(E.snap(x), Math.round(y) - 1, 1, 1);
        if (kind === 2 && k % 2) continue;                                       // (small bulbs: every other point on the wire)
        const c = cols[(((i * 3 + k) % cols.length) + cols.length) % cols.length];
        g.fillStyle = PW.lampCss(c, c, LS, E.lampOn || 0, "lantern");                     // (lit by the hour; what it gives off is its own: emit.js)
        const X = E.snap(x), Y = Math.round(y);
        if (kind === 2) g.fillRect(X, Y + 1, 1, 1);                              // a bulb
        else { const name = ["lantern-globe", "lantern-tall", 0, "lantern-jar"][kind]; PW.aloft(E, name, X, Y + PW.madePic(name).h - 1, LS, { ground: BACK_Y, par: E.groundPar(BACK_Y) }); }   // a paper globe, a glass lamp under its cap, a candle in a jar
      }
    }
    return true;
  } };

/* The Deepwood's own places: a fairy ring of pale caps that hold a little of their own light (pale by day,
 * glowing softly at night), and a forest shrine grown over with moss, a candle kept burning in it. */
const WOODS = [
  { id: "fairy-ring", name: "A fairy ring", tier: "uncommon", regions: ["deepwood", "mycelium", "greenmere"], when: () => true, dur: 600, layer: "road",
    init(e, E) { e.x = E.world.camX + W + 40; },
    draw(e, E, LS) { const y = Math.floor(H * 0.82), x = E.groundX(e.x - E.world.camX, y); blitProp(E, "fairy-ring", x, y, LS); return x > -40; } },
  placed("forest-shrine", "A forest shrine", "uncommon", ["deepwood", "emberwood"], () => true),
];
PW.CATALOG.push(...WOODS);
PW.CATALOG.push(festivalLanterns, oldTree, fireworks, ...TOWNS,
  // one hall on its crag; two crags joined by a rope bridge; or a tiered temple
  placed("monastery", "Cliff monastery", "uncommon", ["frostspire"], () => true, { far: 0, pics: ["monastery", "monastery-two", "monastery-tiers"], entry: { dur: 1500 } }),
  // it drifts in on the high air from beyond the right edge, slow as a cloud, and on out past the left
  { id: "floating-castle", name: "Floating castle", tier: "rare", regions: ["skyreach"], when: () => true, dur: 3600, layer: "far",
    draw(e, E, LS) { const key = "place-floating-castle|skyreach"; if (PW.propLater(E, key, "place", "floating-castle", "skyreach")) blitProp(E, key, W + 50 - e.t * (W + 100) / e.dur, Math.round(H * 0.38 + Math.sin(E.t * 0.2) * 2), LS, { par: PW.PAR.skyfar }); } },
  placed("observatory", "Observatory dome", "rare", ["skyreach"], night),
  placed("lake-lighthouse", "Lighthouse", "uncommon", ["glimmerfen"], night, { anim(e, E, LS, x0, pic) {
    // the beam: a wedge of light in the air, in pixel columns, widening and fading in flat steps; short when it swings toward or away from us, long across; faint by day
    if (!pic.beams.length) return; const x = x0 + pic.beams[0][0], y = BACK_Y + pic.beams[0][1], a = E.t * 0.8, ca = Math.cos(a), len = Math.round(Math.abs(ca) * 160), sg = ca < 0 ? -1 : 1, bk = 0.25 + 0.75 * LS.night;
    for (let d = 3; d < len; d++) { const f = d / 160, hh = 0.5 + 3.5 * f, yc = y + Math.sin(a) * 18 * f;
      E.emit(Math.round(x) + sg * d, Math.round(yc - hh), 1, Math.max(1, Math.round(hh * 2)), [255, 240, 190], [0.32, 0.22, 0.13, 0.06][Math.floor(f * 4)] * bk); }
    E.emit(E.snap(x) - 1, y - 1, 2, 2, [255, 210, 128], PW.beamFlash(E.t, 1 / 0.8 * Math.PI * 2, 0, a));   // its lamp, flashing as the beam sweeps
  } }),
  // spanning a gorge, its piers going down into the valley where the middle hills hide their feet
  placed("bridge-town", "Bridge town", "rare", ["frostspire", "skyreach"], () => true, { far: 6, entry: { dur: 1500 } }),

  /* ---------------------------------------------------------------- landmarks and distant giants */
  { id: "antlered-giant", name: "Antlered giant", tier: "legendary", regions: ["emberwood", "frostspire"], when: all(dawn, is("fog")), dur: 1500, layer: "far",
    init(e, E) {
      e.x = startFar(E, 100);
    },
    // it stands in the fog beyond the hills; now and then it lowers its head to graze, a while, and lifts it again (slowly:
    // speed vs degree - through the middle pose for a few seconds each way, each pose held half a minute or more)
    draw(e, E, LS) { const [x, foot] = EV.onSkyline(E, e), gz = Math.sin(e.t * 0.035 + (e.seed % 7)), graze = gz > 0.6 ? 2 : gz > 0.45 ? 1 : 0;
      blitProp(E, "giant-stag@" + graze, x, foot + 6, LS, { par: PW.PAR.far }); return x > -90; } },
  { id: "shadow-folk", name: "Tall shadow folk", tier: "legendary", regions: ["glimmerfen", "emberwood"], when: (w) => dusk(w) && w.weather === "fog", dur: 90, layer: "far",
    // dark tall figures half seen in the fog, walking in a line: legs that step (a stride per 8 px walked), the body
    // lifted a pixel as the legs pass
    draw(e, E, LS) {
      // each figure a prop in its stride (the swing -2..2), seen through the fog by the far layer's haze: a figure is light
      // that does not arrive, so it is drawn opaque in the one light and fogged like the land, never a veil over it
      for (let k = 0; k < 6; k++) { const d = e.t * 6 + k * 3, x = E.snap(-30 + e.t * 6 - k * 14), ph = (d / 8) % 1, sw = Math.round(Math.sin(ph * 6.283) * 2);
        const name = "shadow-folk" + sw;
        prop(name, 10, 40, (L) => { const up = Math.abs(sw) < 1 ? 1 : 0, c = [20, 18, 28];
          L.rect(4, 6 - up, 6, 30 - up, c); L.rect(3, 2 - up, 7, 7 - up, c);                    // body, head
          L.rect(4 + sw, 30 - up, 5 + sw, 40, c); L.rect(5 - sw, 30 - up, 6 - sw, 40, c); }, false);   // the two legs, swinging
        blitProp(E, name, x + 1, PW.landRowAt(E.world.region, E.world.seed, E.world.camXf + W / 2 + (x - W / 2) / PW.PAR.mid, PW.PAR.mid) + 1, LS, { par: PW.PAR.mid, shadow: false }); }   // (shadow: false - they are shadows already, cast by nothing that stands)
      return -30 + e.t * 6 - 80 < W;
    } },
  { id: "waterfall-up", name: "Waterfall falling up", tier: "rare", regions: ["skyreach"], when: () => true, dur: 900, layer: "far",
    // (its island's own water rises: the one rule of falling water turned over, falls.js - not a stripe pattern of its own)
    init(e, E) { e.x = startFar(E); prop("up-island", 70, 48, (L) => { PW.skyIsland(L, 35, 18, 26, 91, PW.seasonReg(E.world.region, E.world.scene[1]), E.world.scene[1]); L.falls = null; }); },
    draw(e, E, LS) {
      const [x, foot] = EV.onSkyline(E, e);
      blitProp(E, "up-island", x, 70, LS, { par: PW.PAR.far });
      if (E.falls) { E.falls.add(x + 5, foot - 1, 3, foot - 72, PW.PAR.far, { dir: -1 }); E.falls.draw(LS); }
      return x > -50;
    } },
  // coaches or goods wagons, one to four of them, behind its little engine: they cross behind the viaduct's parapet, once over and gone
  placed("steam-tram", "Steam tram on a viaduct", "uncommon", ["greenmere", "frostspire"], day, { far: 6, pics: ["viaduct"], entry: { dur: 300, variants: 9 },
    init(e) { const r = new Rng(e.seed + 7); e.n = 1 + r.integers(4); e.goods = r.random() < 0.4; e.coat = r.integers(3); },
    under(e, E, LS, x, foot) { const size = 2.7, deck = foot - Math.round(13 * size), run = e.t * 8 - 100, O = { par: PW.PAR.far, shadow: false };   // (hidden before one end of it and after the other)
      const on = (dx) => dx > -78 && dx < 78, at = (dx, kind, seed) => { if (on(dx)) model(E, x + dx, deck, LS, kind, size, seed, 20, 12, O); };
      for (let k = e.n; k > 0; k--) at(run - k * 17, "coach", e.goods ? 51 + (k + e.coat) % 3 : e.coat); at(run, "loco", 0);
      if (on(run)) E.chimneySmoke([[x + run + 6, deck - 11, 1, e.seed % 89]], 0, LS, 0.9); } }),
  { id: "lake-lanterns", name: "Lake lanterns", tier: "rare", regions: ["glimmerfen"], when: night, dur: 900, layer: "fx",
    init(e, E) { const r = new Rng(e.seed); e.l = Array.from({ length: 26 }, () => ({ x: E.world.camX + r.uniform(-W * 0.3, W * 1.6), f: r.uniform(0.12, 0.9), ph: r.uniform(0, 6) })).sort((a, b) => a.f - b.f); },
    // (each floating on the water there is, blown along by the wind where it is: a sail on a raft drifts at the leeway of air on water - the drag
    // balance of the two, sqrt(air density / water density x sail area / wetted area), its paper about as tall as its raft is
    // deep, so some 3% of the wind - rocking on the water's swell)
    draw(e, E, LS) { const dt = Math.min(0.1, E.dtLast ?? 1 / 30), lee = Math.sqrt(PW.material("air").density / PW.material("water").density * 1.5);
      for (const l of e.l) { const sx = l.x - E.world.camX; if (sx < -20 || sx > W + 20) continue;
        const q = E.lakes.at(E.world.scene, sx); if (!q || q[1] - q[0] < 4) continue;
        const y = q[0] + (q[1] - q[0]) * l.f, par = E.groundPar(y); l.x += (E.life ? E.life.driftAt(Math.max(0, Math.min(W, sx)), par, 0.2) : 0) * lee * dt;
        const Y = Math.round(y + E.waterLift(sx, y)); PW.aloft(E, "lantern-afloat" + (par > 0.5 ? 0 : 1), sx, Y, LS, { ground: Y, par }); } } },
  { id: "moon-fragment", name: "Fallen moon fragment", tier: "legendary", regions: ["frostspire", "mycelium"], when: night, dur: 300, layer: "back",
    init(e, E) { e.x = startBack(E, 50); },
    draw(e, E, LS) { const x = backX(E, e); blitProp(E, "moon-piece", x, BACK_Y + 4, LS); return x > -50; } },
  { id: "windmills-stop", name: "Turning windmills that stop", tier: "rare", regions: ["greenmere"], when: calm, dur: 60, layer: "none",
    init(e, E) { if (!E.events.active.some((a) => a.c.id === "windmills")) E.events.force("windmills"); } },

  /* ---------------------------------------------------------------- exotic stretches */
  { id: "glass-grove", name: "Glass grove", tier: "legendary", regions: ["emberwood"], when: day, dur: 240, layer: "road", engine: { nearAlpha: 0.35 },
    draw(e, E) {                                      // the trees are clear glass: coloured light on the path (light added, not paint)
      const k = fade(e, 15);
      for (let j = 0; j < 7; j++) {
        const x = ((j * 83 - E.world.camX * 0.55) % (W + 60) + W + 60) % (W + 60) - 30;
        E.pxEllipse(x + 11, Math.floor(H * 0.84) + 4, 11, 4, false, [PW.hslRgb(j * 50, 0.9, 0.7), 0.22 * k]);
      }
    } },
  { id: "other-sky", name: "Other-sky water", tier: "legendary", regions: ["glimmerfen"], when: () => true, dur: 240, layer: "back",
    draw(e, E, LS) {                                  // the marsh shows a sky that isn't overhead
      const g = E.g, k = fade(e, 15), y0 = Math.ceil(H * 0.66), y1 = G0 + 2, dayNow = LS.night < 0.5;
      const yk = y0 + Math.round((y1 - y0) * k); if (yk <= y0) return;     // it comes and goes by spreading down the water from the far bank (opaque: no veil)
      g.fillStyle = PW.glowCss(dayNow ? [10, 14, 40] : [140, 190, 240], LS); g.fillRect(0, y0, W, yk - y0);   // a sky's own light, not this scene's
      g.fillStyle = PW.glowCss(dayNow ? [255, 255, 240] : [255, 250, 220], LS, k);
      if (dayNow) for (let j = 0; j < 60; j++) { const sy = y0 + Math.floor(hash01(j, 72) * (y1 - y0)); if (sy < yk) g.fillRect(Math.floor(hash01(j, 71) * W), sy, 1, 1); }
      else if (yk >= y0 + 10) E.pxEllipse(W * 0.6, y0 + 6, 4, 4);
    } },
  { id: "unmoored-caps", name: "Unmoored caps", tier: "rare", regions: ["mycelium"], when: () => true, dur: 240, layer: "ground",
    init(e) { const r = new Rng(e.seed);
      e.caps = Array.from({ length: 8 }, () => [r.uniform(0, W), r.uniform(H * 0.3, H * 0.6), r.uniform(0, 6), r.integers(3)]); },
    draw(e, E, LS) {                                // they come loose from the ground and rise, and settle back down at the end
      const k = fade(e, 15), up = k * k * (3 - 2 * k);
      for (const cap of e.caps) { const [x0, y0, ph, c] = cap, dt = E.dtLast ?? 1 / 30;
        const x = ((x0 + (cap.wx || 0) - E.world.camX * 0.4) % (W + 40) + W + 40) % (W + 40) - 20, y = (G0 + 6) + (y0 - G0 - 6) * up + Math.sin(E.t * 0.8 + ph) * 5 * up;
        cap.wx = (cap.wx || 0) + (E.life ? E.life.driftAt(Math.max(0, Math.min(W, x)), 0.4, (G0 + 6 - y) / PW.CAM.pxPerM(0.4) + 0.5) : 0) * up * dt;   // (loose, carried by the wind at its height)
        if (y < G0 + 5) PW.aloft(E, "loose-cap" + c, Math.round(x), Math.round(y) + 10, LS, { par: 0.55, ground: G0 + 6 });
      }
    } },
  { id: "frozen-moment", name: "Frozen moment", tier: "rare", regions: ["frostspire"], when: () => true, dur: 400, layer: "far",
    init(e, E) { e.x = startFar(E); },
    draw(e, E, LS) {
      const [x, foot] = EV.onSkyline(E, e), g = E.g, w = E.world, crag = `crag|${w.region}|${w.season}|${e.seed % 5}`;   // a waterfall off its crag, its spray hanging still and ice-clear:
      if (!PW.propLater(E, crag, "crag", "karst", 58, e.seed % 5, w.region, w.season)) return true;                        // the one rule of falling water with its time held (falls.js)
      blitProp(E, crag, x, foot + 3, LS, { par: PW.PAR.far });
      if (E.falls) { E.falls.add(x - 3, foot - 52, 7, 52, PW.PAR.far, { still: true }); E.falls.draw(LS); }
      g.fillStyle = PW.litCss([250, 252, 255], LS);
      for (let j = 0; j < 30; j++) g.fillRect(E.snap(x - 14 + hash01(j, 81) * 30), foot - 7 + hash01(j, 82) * 8, 1, 1);
      return x > -20;
    } },
  { id: "inverted-islands", name: "Inverted islands", tier: "legendary", regions: ["skyreach"], when: () => true, dur: 240, layer: "none", engine: { flipSkyfar: true } },
  { id: "paper-meadow", name: "Paper meadow", tier: "legendary", regions: ["greenmere"], when: day, dur: 240, layer: "road", under: true,
    draw(e, E) {                                      // the meadow as a sheet of paper folded in pleats (under the travelers, who walk on it)
      // each pleat a leaning strip, one face to the light and the next in its shade, a pale crease where the lit
      // face turns over; the strips lean the same way down the sheet, in steps of a pixel (rows of one lean drawn as one)
      const g = E.g, k = fade(e, 15), pleat = 18, cam = Math.round(E.world.camX), j0 = Math.floor(cam / pleat), rows = H - G0, lean = 14;
      const lit = PW.litCss([250, 245, 232], E.lsLast, 0.5 * k), shade = PW.litCss([206, 198, 190], E.lsLast, 0.42 * k), crease = PW.litCss([255, 253, 246], E.lsLast, 0.55 * k);
      for (let s = 0; s <= lean; s++) { const ya = G0 + Math.ceil((s - 0.5) * rows / lean), yb = Math.min(H, G0 + Math.ceil((s + 0.5) * rows / lean)), y0 = Math.max(G0, ya); if (yb <= y0) continue;
        for (let j = j0 - 2; (j - j0) * pleat < W + pleat; j++) { const x = j * pleat - cam + s;
          g.fillStyle = j & 1 ? shade : lit; g.fillRect(x, y0, pleat, yb - y0);
          if (!(j & 1)) { g.fillStyle = crease; g.fillRect(x, y0, 1, yb - y0); } } }
    } },
  { id: "bell-forest", name: "Bell forest", tier: "rare", regions: ["emberwood", "greenmere"], when: () => true, dur: 240, layer: "back",
    // a ring passes through the wood as a wave: each tree's bells swing as it comes to them, and hang still again
    init(e, E) { e.x = startBack(E, 30); e.t0 = E.t; },
    draw(e, E, LS) { let on = false; const fol = PW.seasonReg(E.world.region, E.world.scene[1]).fol || [[112, 168, 72]], wave = (E.t * 40) % (W + 160) - 60;
      for (let j = 0; j < 9; j++) { const x = backX(E, e) + j * 44 + hash01(j, 91) * 18, y = BACK_Y - Math.round(hash01(j, 92) * 5), near = Math.max(0, 1 - Math.abs(x - wave) / 60); if (x > -40) on = true; if (x < -40 || x > W + 40) continue;
        blitProp(E, PW.dyed(`bell-tree${Math.floor(hash01(j, 93) * 3)}@${near > 0.05 ? [1, 0, 2, 0][Math.floor(E.t * 5 + j) % 4] : 0}`, "leaf", fol[j % fol.length]), x, y, LS); }   // (in the wood's own leaf)
      return on;
    } },
  { id: "shadow-stretch", name: "Shadow-only stretch", tier: "legendary", regions: any, when: day, dur: 180, layer: "ground",
    // lit from below: the light from above fails and a warm light comes up off the ground, onto everything that faces it -
    // a light of the world's (the engine dims the scene's light; the one bounce, light.js, lights what faces down), never a wash
    draw(e, E) { if (E.events.mods) E.events.mods.engine.underlight = fade(e, 15); } },
  { id: "giants-garden", name: "Giant's garden", tier: "rare", regions: ["greenmere"], when: day, dur: 240, layer: "back",
    draw(e, E, LS) {                                  // daisies as high as houses
      for (let j = 0; j < 9; j++) { const x = ((hash01(j, 95) * 700 - E.world.camX * 0.55) % (W + 80) + W + 80) % (W + 80) - 40; model(E, x, BACK_Y, LS, "giantdaisy", 7, j % 6, 60, 116); }
    } },

  /* ---------------------------------------------------------------- the anniversary, and two arcs that end at a camp */
  { id: "anniversary", name: "Anniversary", tier: "calendar", regions: ["greenmere"],
    when: (w) => { const a = new Date(w.firstStart), d = w.date(); return d.getFullYear() > a.getFullYear() && d.getMonth() === a.getMonth() && d.getDate() === a.getDate(); },
    dur: 3600 * 24, layer: "road",
    // the cairn they built where the journey began, a year ago today, its flag flying on the one wind
    init(e, E) { e.x = E.world.camX + W + 30; },
    draw(e, E, LS) {
      const y = Math.floor(H * 0.83), sx = E.groundX(e.x - E.world.camX, y); if (sx < -30 || sx > W + 30) return true;
      blitProp(E, "start-cairn", sx, y, LS);
      const c = PW.inWind(E, e.flag || (e.flag = {}), sx, 1, 2.5, 6), dir = c.lean < 0 ? -1 : 1, g = E.g;
      const cl = [];   // the flag: out from the pole downwind as far as the wind holds it, flapping at the cloth's own rate in it
      for (let k = 0; k < 6; k++) cl.push([E.snap(sx + 1 + dir * (k + 1) * Math.max(0.35, Math.abs(c.lean))), Math.round(-21 + y + (k / 6) * 6 * (1 - Math.abs(c.lean)) + c.flap * Math.sin(c.ph - k * 0.9) * (k / 6) * 1.2), 4 - (k > 3 ? 1 : 0)]);
      const x0 = Math.min(...cl.map((q) => q[0])), y0 = Math.min(...cl.map((q) => q[1])), w = Math.max(...cl.map((q) => q[0])) - x0 + 1, h = Math.max(...cl.map((q) => q[1] + q[2])) - y0;
      PW.drawn(E, "flag|" + cl.map((q) => (q[0] - x0) + "," + (q[1] - y0) + "," + q[2]).join(";"), w, h, x0 + w / 2, y0 + h - 1, LS, (L) => L.panel("silk", 0, () => { for (const q of cl) L.rect(q[0] - x0, q[1] - y0, q[0] - x0 + 1, q[1] - y0 + q[2], [220, 70, 60]); }), { ground: 0 });
      return true;
    } },
  { id: "stranger-camp", name: "The patient stranger", tier: "arc", regions: any,
    when: (w) => w.arcs.stranger && w.arcs.stranger.seen >= 3 && w.arcs.stranger.day === PW.dayOrdinal(w.now) && w.piece && w.piece.kind === "camp", dur: 600, layer: "ground",
    draw(e, E, LS) {                                  // finally met at a campfire, where they share a meal
      const w = E.world; if (!w.piece) { if (w.arcs.stranger) w.arcs.stranger.seen = 99; return false; }
      blitProp(E, "stranger-sit", w.piece.x - w.camX + 16, FEET_Y, LS, { flip: true });
    } },
);
})(typeof self !== "undefined" ? self : this);
