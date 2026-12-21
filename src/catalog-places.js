/* Pixel Wanderer catalog: towns, castles and places on the road; the distant giants; the exotic
 * stretches where a region breaks its own rules; the anniversary. Fixed landmarks (milestones,
 * shrines, the giant's sword, ribs, aqueduct, carved faces, the sentinel, the ship on a hill, the
 * chess giants) are built into the terrain in regions.js. */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, HORIZON, G0, HW, HH, Rng, EV, prop, blitProp, person, cottage, mul, hash01, house, tower, tent } = PW;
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
/* (the blades: lattice three pixels across, a line's width - fills, as ropes and strings are) */
const sails = (E, x, y, r, a, col) => { for (let k = 0; k < 4; k++) { const t = a + k * Math.PI / 2, ox = Math.cos(t + 0.25) * 2, oy = Math.sin(t + 0.25) * 2;
    for (const [dx, dy] of [[0, 0], [ox, oy], [ox * 2, oy * 2]]) E.pxLine(E.snap(x + dx * 0.5), Math.round(y + dy * 0.5), E.snap(x + Math.cos(t) * r + dx), Math.round(y + Math.sin(t) * r + dy), col); } };

/* ---------------------------------------------------------------- towns and places */
const TOWNS = [
  place("hamlet", "Thatched hamlet", "uncommon", ["greenmere", "bramblemoor", "tidewatch"], day, 150, 40, (L) => {
    house(L, 6, 39, 28, { seed: 1, kind: "thatch", style: "plaster" });
    house(L, 46, 39, 32, { seed: 2, kind: "thatch", style: "timber" });
    house(L, 102, 39, 26, { seed: 3, kind: "thatch", style: "stone" });
    L.panel("rope",1,()=>L.line(80, 24, 98, 25, [120, 104, 90]));                           // washing on the line
    [[240, 240, 230], [200, 80, 70], [90, 130, 190]].forEach((c, k) => L.hang(84 + k * 5, 25, () => L.panel("cloth",1,()=>{ L.rect(82 + k * 5, 25, 86 + k * 5, 30, c);
      L.rect(85 + k * 5, 25, 86 + k * 5, 30, mul(c, 0.8)); }), "cloth"));   // stirring on the line
    for (let fx = 136; fx < 150; fx += 4) { L.rect(fx, 33, fx + 1, 39, [120, 90, 64]); }  // a bit of fence
    L.rect(136, 35, 150, 36, [140, 108, 78]);
  }, { anim(e, E, LS, x) { for (const cx of [-50, -7, 45]) smoke(e, E, x + cx, BACK_Y - 28, cx); } }),
  place("windmills", "Windmill village", "uncommon", ["greenmere"], () => true, 140, 56, (L) => {
    for (const mx of [24, 104]) {                                   // tower mills: tapered, lit on the right, a capped head
      const body = [222, 216, 200];
      for (let r = 0; r < 34; r++) {
        const hw = 6 - r * 0.09, y = 55 - r;
        for (let dx = -Math.round(hw); dx <= Math.round(hw); dx++) { const f = dx / hw; L.px(mx + dx, y, mul(body, f < -0.4 ? 0.78 : f > 0.55 ? 1.1 : 1)); }
      }
      PW.masonry(L, mx - 7, 51, mx + 8, 56, [160, 152, 140], { seed: mx });
      PW.doorAt(L, mx - 1, 55, 3, 6, [104, 70, 50], body);
      PW.windowAt(L, mx, 34, 2, 2, body);
      PW.roof(L, mx, 22, 8, 7, [150, 70, 56], "shingle", mx);
    }
    house(L, 52, 55, 28, { seed: 7, kind: "thatch", style: "timber" });
  }, { anim(e, E, LS, x) {
    const stop = E.events.active.some((a) => a.c.id === "windmills-stop");
    const dt=Math.min(.15,E.t-(e.lt??E.t)); e.lt=E.t;
    for(const mx of [-46,34]){
      const rotor=(e.rotors ||= {})[mx] ||= {rate:0,angle:0};
      const v=E.life?.velocityAt(x+mx,PW.PAR.near,12)||0;
      rotor.rate=stop?0:rotor.rate+(.36*v*v/(64+v*v)-rotor.rate)*-Math.expm1(-dt/8);
      rotor.angle+=rotor.rate*dt;
      sails(E,x+mx,BACK_Y-37,16,rotor.angle,PW.litCss([236,228,210],LS));
    }
    if (!E.world.rising && E.world.land.turn > 0.2) { PW.drawn(E, "haycart", 14, 6, E.snap(x + 44) + 7, BACK_Y - 2, LS, (L) => L.material("hay", () => L.faced((xx, yy) => [(xx + 0.5 - 7) / 7 * 0.8, (yy + 0.5 - 6) / 6 * 0.65], () => L.rect(0, 0, 14, 6, [220, 190, 90]))), { par: E.groundPar(BACK_Y) }); }   // a hay cart, after the harvest
  } }),
  place("treetop", "Treetop town", "uncommon", ["emberwood"], () => true, 160, 80, (L) => {
    for (const [tx, ty] of [[20, 30], [80, 18], [140, 34]]) {
      PW.limb(L, tx, 80, tx, ty, 6, [84, 50, 42], 1);
      PW.blob(L, tx - 6, ty - 10, 14, 8, [190, 70, 40], { seed: tx }); PW.blob(L, tx + 8, ty - 12, 13, 8, [206, 92, 46], { seed: tx + 1 });
      L.rect(tx - 10, ty - 2, tx + 11, ty, [110, 80, 56]); L.rect(tx - 10, ty - 2, tx + 11, ty - 1, [140, 104, 74]);   // the platform
      house(L, tx - 7, ty - 2, 15, { seed: tx + 50, style: "planks", kind: "shingle", wall: [200, 170, 130], roof: [140, 60, 50], wallH: 9, chimney: false });
      PW.windowAt(L, tx - 1, ty - 7, 2, 2, [200, 170, 130]);                                     // its one window
    }
    for (const [a, b] of [[[30, 28], [70, 18]], [[90, 18], [130, 32]]]) {             // rope bridges, sagging, with planks
      for (let k = 0; k <= 20; k++) { const t = k / 20, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t + Math.sin(Math.PI * t) * 4;
        L.px(x, y, k % 2 ? [150, 116, 80] : [120, 90, 64]); L.px(x, y - 4, [100, 80, 60]); }
    }
  }),
  place("stilt-village", "Stilt village", "uncommon", ["glimmerfen"], () => true, 170, 44, (L) => {
    for (let k = 0; k < 4; k++) {
      const x = 10 + k * 42;
      for (const p of [0, 7, 14, 21]) { L.rect(x + p, 26, x + p + 2, 44, [70, 56, 44]); L.rect(x + p + 1, 26, x + p + 2, 44, [96, 78, 60]); }
      L.rect(x - 2, 25, x + 25, 27, [110, 86, 62]);
      house(L, x - 1, 25, 24, { seed: k + 20, style: "planks", kind: "thatch", wall: [130, 100, 70], roof: [120, 126, 76], wallH: 10 });
      for (let r = 0; r < 12; r += 2) L.rect(x + 27 + r * 0.6, 28 + r, x + 30 + r * 0.6, 29 + r, [170, 156, 120]);   // a ladder down to the water
    }
  }),
  place("mushroom-homes", "Mushroom homes", "uncommon", ["mycelium"], () => true, 150, 70, (L) => {
    for (const [mx, h, c] of [[24, 50, [200, 70, 150]], [80, 64, [70, 170, 180]], [128, 44, [230, 130, 60]]]) {
      const stem = [232, 220, 206], sw = 7;
      for (let y = 70 - h; y < 70; y++) for (let dx = -sw; dx <= sw; dx++) { const f = dx / sw; L.px(mx + dx, y, mul(stem, f < -0.5 ? 0.76 : f < 0 ? 0.9 : f > 0.6 ? 1.1 : 1)); }   // a cylinder
      for (let r = 0; r < 14; r++) {                               // the cap: a dome lit from the upper right, gills beneath
        const ww = 13 + Math.sqrt(r) * 4.2, y = 70 - h - 13 + r;
        for (let dx = -Math.round(ww); dx <= Math.round(ww); dx++) {
          const f = dx / ww, up = 1 - r / 14;
          let k = f > 0.15 && up > 0.25 ? 1.14 : f < -0.5 ? 0.76 : 1;
          if (f > 0.35 && up > 0.6) k = 1.3;
          if (r >= 12) k = 0.62;
          L.px(mx + dx, y, mul(c, k));
        }
      }
      for (let k = 0; k < 6; k++) { const sx = mx - 10 + Math.round(hash01(mx + k, 31) * 20), sy = 70 - h - 10 + Math.round(hash01(mx + k, 32) * 7);
        L.rect(sx, sy, sx + 2, sy + 2, [250, 240, 226]); L.px(sx + 1, sy + 1, [226, 214, 200]); }
      L.rect(mx - 3, 62, mx + 3, 70, [110, 70, 50]); L.rect(mx - 2, 61, mx + 2, 62, [110, 70, 50]); L.px(mx + 1, 66, [220, 180, 90]);   // a round door
      L.material("lamp glass", () => { L.rect(mx - 4, 70 - h + 6, mx, 70 - h + 10, [255, 214, 130], "lamp"); L.px(mx - 4, 70 - h + 6, [255, 240, 200], "lamp"); });   // its window
    }
  }),
  place("hot-spring", "Hot-spring inn", "rare", ["frostspire"], cold(0), 130, 40, (L) => {
    house(L, 8, 39, 44, { seed: 31, style: "timber", kind: "tile", wall: [206, 186, 156], roof: [72, 66, 78], wallH: 14 });
    for (const px of [66, 102]) {
      PW.masonry(L, px - 15, 34, px + 15, 39, [150, 146, 150], { seed: px });
      L.material("water", () => { for (let r = 0; r < 3; r++) L.rect(px - 13 + r, 35 + r, px + 13 - r, 36 + r, [100, 170, 196]); });   // the pool: open water, lit and mirrored by the engine (no painted rim)
    }
  }, { anim(e, E, LS, x) {                          // steam off both pools, in the one air (the threads' own steam)
    E.chimneySmoke([[x + 1, BACK_Y - 6, 3, 5], [x + 37, BACK_Y - 6, 3, 9]], 0, LS, 0.9, "steam");
  } }),
  place("watchtower", "Ruined watchtower", "uncommon", ["greenmere", "emberwood", "bramblemoor"], () => true, 50, 76, (L) => {
    tower(L, 24, 76, 20, 60, { ruin: true, moss: [90, 130, 70], seed: 41, slits: 2 });
    PW.limb(L, 20, 40, 18, 6, 3, [100, 76, 56], 1);                  // the tree that grew up through it
    PW.blob(L, 14, 8, 10, 6, [80, 140, 70], { seed: 41 }); PW.blob(L, 25, 5, 9, 6, [96, 156, 76], { seed: 42 });
    L.rect(22, 44, 26, 52, [40, 34, 30]);
  }),
  place("circus", "Traveling circus", "rare", ["greenmere"], warm(16), 150, 46, (L) => {
    L.madeOf("sailcloth",()=>{
    tent(L, 30, 46, 13, 32, [220, 60, 60], [244, 236, 220]);
    tent(L, 86, 46, 18, 42, [70, 110, 190], [244, 236, 220]);
    tent(L, 130, 46, 9, 24, [230, 170, 50], [244, 236, 220]);
    });
    for (let k = 0; k <= 20; k++) { const t = k / 20; L.px(43 + t * 25, 22 + Math.sin(Math.PI * t) * 4, k % 3 ? [240, 220, 120] : [230, 80, 80]); }   // bunting
    for (let k = 0; k < 8; k++) L.material("lantern", () => L.px(15 + k * 16, 16 + Math.round(Math.sin(k) * 4), [255, 214, 130], "lamp"));   // its string of lamps, lit after dusk
  }),
  place("night-market", "Night market", "rare", ["emberwood", "mycelium"], night, 160, 30, (L) => {
    for (let k = 0; k < 5; k++) {
      const x = 8 + k * 30, c = [[200, 80, 70], [80, 140, 180], [220, 180, 80], [140, 90, 170], [90, 160, 110]][k];
      L.rect(x, 14, x + 2, 30, [90, 66, 48]); L.rect(x + 20, 14, x + 22, 30, [90, 66, 48]);
      PW.planks(L, x, 22, x + 22, 30, [120, 88, 60]);
      L.hang(x+11,9,()=>L.panel("cloth",1,()=>{
      for (let r = 0; r < 6; r++) for (let dx = -2 + r; dx < 24 - r; dx++) L.px(x + dx, 9 + r, (Math.floor((dx + 2) / 3) % 2 ? mul(c, r < 2 ? 1.15 : 1) : [240, 232, 214]));   // a striped awning
      for (let dx = 0; dx < 22; dx++) if (dx % 3 !== 2) L.px(x + dx, 15, mul(c, 0.8));                       // its scalloped hem
      }),"cloth");
      for (let g = 0; g < 5; g++) { const gc = [[230, 90, 70], [240, 200, 80], [120, 180, 90], [200, 140, 220], [250, 240, 220]][(g + k) % 5]; L.rect(x + 2 + g * 4, 20, x + 4 + g * 4, 22, gc); }
      L.material("lantern", () => { L.px(x + 11, 17, [255, 214, 130], "lamp"); L.px(x + 11, 18, [255, 240, 200], "lamp"); });   // a lantern
    }
  }),
  place("fort", "Abandoned fort", "uncommon", ["emberwood", "glimmerfen", "bramblemoor"], () => true, 170, 40, (L) => {
    const stone = [140, 136, 130];
    PW.masonry(L, 0, 14, 72, 40, stone, { seed: 51, moss: [90, 130, 70] }); PW.masonry(L, 100, 14, 170, 40, stone, { seed: 52, moss: [90, 130, 70] });
    for (let x = 0; x < 170; x++) {                                  // battlements, and the bites time took out of them
      const bite = PW.fbm1(x / 9, 53, 2) > 0.62 ? Math.floor((PW.fbm1(x / 9, 53, 2) - 0.62) * 60) : 0;
      if (x > 72 && x < 100) continue;
      for (let y = 10; y < 14 + bite; y++) { if (y < 14 && ((x >> 2) % 2)) continue; if (y >= 14) { L.a[y * 170 + x] = 0; continue; } L.px(x, y, y === 10 ? mul(stone, 1.2) : stone); }
    }
    tower(L, 76, 40, 9, 36, { seed: 54, moss: [90, 130, 70] }); tower(L, 96, 40, 9, 36, { seed: 55, moss: [90, 130, 70] });   // a gate standing open on nothing
  }),
  // Wednesday is market day: stalls by the road in the farming country, keepers behind their counters.
  place("market", "Market day", "uncommon", ["greenmere", "bramblemoor", "tidewatch", "jadestep", "emberwood", "glimmerfen"],
    (w) => day(w) && w.rhythm.day(w.now).theme.id === "market", 176, 34, (L) => {
    const awn = [[200, 80, 70], [80, 140, 180], [220, 180, 80], [90, 160, 110], [150, 100, 170]];
    const keepers = ["peddler", "tealady", "musician", "shepherd", "child"];
    for (let k = 0; k < 5; k++) {
      const x = 6 + k * 34, c = awn[k];
      PW.npcOnto(L, keepers[k], x + 11, 25);                         // behind the counter
      L.rect(x, 12, x + 2, 34, [90, 66, 48]); L.rect(x + 22, 12, x + 24, 34, [90, 66, 48]); L.rect(x + 23, 12, x + 24, 34, [116, 88, 64]);
      PW.planks(L, x, 25, x + 24, 34, [126, 92, 62]);
      for (let r = 0; r < 6; r++) for (let dx = -2 + r; dx < 26 - r; dx++) L.px(x + dx, 6 + r, Math.floor((dx + 2) / 3) % 2 ? mul(c, r < 2 ? 1.15 : 1) : [240, 232, 214]);
      for (let dx = 0; dx < 24; dx++) if (dx % 3 !== 2) L.px(x + dx, 12, mul(c, 0.8));
      const goods = [[[230, 90, 70], [240, 200, 80], [120, 180, 90]], [[250, 240, 220], [200, 170, 120], [160, 120, 80]], [[230, 130, 60], [240, 220, 140], [200, 80, 90]]][k % 3];
      for (let g = 0; g < 6; g++) { const gc = goods[g % 3]; L.rect(x + 2 + g * 3.5, 23, x + 4 + g * 3.5, 25, gc); L.px(x + 3 + g * 3.5, 23, mul(gc, 1.2)); }
    }
  }, { entry: { dur: 1200 } }),
  // the river country's mill: a timber house over the water, its wheel turning in the current
  place("watermill", "Watermill", "uncommon", ["reedwater"], () => true, 96, 50, (L) => {
    PW.masonry(L, 10, 30, 62, 50, [150, 144, 136], { seed: 101, moss: [90, 130, 70] });                 // the stone foot in the water
    PW.house(L, 12, 31, 48, { seed: 102, kind: "thatch", style: "timber", wallH: 15 });
    PW.planks(L, 62, 36, 74, 46, [110, 84, 60]);                                                      // the wheel housing
    L.rect(64, 20, 66, 36, [96, 74, 56]);                                                              // the sluice post
  }, { anim(e, E, LS, x) {
    e.a = (e.a || 0) + (E.t - (e.lt ?? E.t)) * 0.35; e.lt = E.t;
    const cx = x + 30, cy = BACK_Y - 12, g = E.g, col = (c) => PW.litCss(c, LS);
    for (let k = 0; k < 8; k++) { const t = e.a + k * Math.PI / 4; E.pxLine(E.snap(cx), cy, E.snap(cx + Math.cos(t) * 10), Math.round(cy + Math.sin(t) * 10), col([120, 92, 66])); }
    g.fillStyle = col([96, 74, 56]); for (let k = 0; k < 16; k++) { const t = e.a + k * Math.PI / 8;
      g.fillRect(E.snap(cx + Math.cos(t) * 10), Math.round(cy + Math.sin(t) * 10), 2, 2); }   // the paddles
    g.fillStyle = col([222, 236, 246]); for (let k = 0; k < 3; k++) g.fillRect(E.snap(cx - 6 + k * 5 + Math.sin(E.t * 4 + k) * 1.5), cy + 9, 2, 1);   // spray where it dips
  } }),
  place("amphitheater", "Amphitheater ruins", "rare", ["skyreach"], windy, 160, 30, (L) => {
    const st = [214, 190, 146];
    for (let r = 0; r < 6; r++) {                                    // tiers: lit treads, risers in shade
      const x0 = 12 + r * 8, x1 = 148 - r * 8, y = 6 + r * 4;
      L.rect(x0, y, x1, y + 1, mul(st, 1.18)); L.rect(x0, y + 1, x1, y + 4, mul(st, 0.84));
      for (let x = x0; x < x1; x += 7) if (hash01(x + r * 31, 61) > 0.7) L.rect(x, y + 1, x + 1, y + 4, mul(st, 0.7));
    }
    for (const x of [4, 150]) { PW.masonry(L, x, 0, x + 6, 30, [232, 216, 180], { seed: x }); L.rect(x - 1, 0, x + 7, 2, mul([232, 216, 180], 1.15)); }
  }),
];

/* The Old Tree: every morning, setting out from the week's home country, the road passes the same
 * great tree, with its swing, its bench and its lantern. Its crown follows the season. Seeing it is
 * how a day begins. */
const OLD_TREE = { spring: [[236, 170, 196], [250, 206, 220]], summer: [[86, 146, 70], [110, 168, 82]], autumn: [[214, 110, 50], [236, 160, 64]], winter: null };
for (const [sea, fol] of Object.entries(OLD_TREE)) prop("oldtree-" + sea, 120, 96, (L) => {
  const bark = [92, 68, 54];
  for (const [rx, rl] of [[-14, 12], [12, 14], [-6, 8], [6, 9]]) PW.limb(L, 60, 92, 60 + rx * 1.6, 96, 4, bark, 1);   // roots
  PW.limb(L, 60, 96, 58, 44, 14, bark, 1);                                        // the great trunk
  // boughs that taper in three steps out to twigs
  const tips = [];
  for (const [x1, y1, w] of [[22, 30, 7], [98, 26, 7], [42, 12, 6], [82, 10, 6], [10, 46, 4], [110, 42, 4], [60, 6, 5]]) {
    const x0 = 58 + (x1 - 60) * 0.15, y0 = 54, mx = x0 + (x1 - x0) * 0.55, my = y0 + (y1 - y0) * 0.6 - 3;
    PW.limb(L, x0, y0, mx, my, w, bark, 1); PW.limb(L, mx, my, x1, y1, Math.max(2, w * 0.55), bark, 1);
    for (const t of [-1, 1]) { const tx = x1 + t * 6 + (x1 - 60) * 0.08, ty = y1 - 5; if (!fol) L.line(x1, y1, tx, ty, bark); tips.push([tx, ty]); }   // twigs show in winter
    tips.push([x1, y1]);
  }
  if (fol) {                                          // the crown: a dome of leaf masses, painted low to high
    const masses = [];
    for (let k = 0; k < 30; k++) { const a = PW.hash01(k, 71) * Math.PI, d = Math.sqrt(PW.hash01(k, 72));
      masses.push([60 + Math.cos(a) * 52 * d, 34 - Math.sin(a) * 26 * d + 4, 9 + PW.hash01(k, 73) * 6]); }
    masses.sort((p, q) => q[1] - p[1]);
    masses.forEach(([x, y, r], k) => PW.blob(L, x, y, r, r * 0.78, fol[k % 2], { seed: k + 7 }));
  } else for (const [x, y] of tips) { L.px(x, y - 1, [236, 240, 248]); L.px(x + 1, y - 1, [236, 240, 248]); }   // snow along the twigs
  L.line(36, 32, 36, 70, [200, 190, 160]); L.line(46, 32, 46, 70, [200, 190, 160]); L.rect(34, 70, 49, 72, [140, 100, 66]);   // the swing
  PW.planks(L, 74, 86, 94, 89, [140, 104, 72]); L.rect(75, 89, 77, 94, [110, 80, 56]); L.rect(91, 89, 93, 94, [110, 80, 56]);   // the bench
  L.rect(98, 80, 100, 96, [80, 70, 64]); L.rect(96, 74, 102, 80, [60, 56, 54]); L.material("lantern", () => L.rect(97, 75, 101, 79, [255, 214, 130], "lamp"));   // its lantern
});
const oldTree = { id: "old-tree", name: "The Old Tree", tier: "arc", regions: any, dur: 900, layer: "back",
  when: (w) => w.region === w.rhythm.home(w) && w.fade >= 1 && day(w) && w.arcs.oldTree !== PW.dayOrdinal(w.now),   // whenever the road comes through the week's home by day (once a day), once it has fully arrived
  init(e, E) { e.x = startBack(E, 40); E.world.arcs.oldTree = PW.dayOrdinal(E.world.now); e.sea = E.world.season; e.pathed = false; },
  draw(e, E, LS) {
    const x = backX(E, e);
    blitProp(E, "oldtree-" + e.sea, x, BACK_Y + 2, LS);
    if (!e.pathed && E.life && E.life.ground) { e.pathed = true; E.life.ground.mark("path", E.world.camX + W / 2 + (x - W / 2) / E.groundScale(BACK_Y + 3)); }   // the path worn to it from the road, daily
    const lead = E.world.lead;                          // a habit: they stop a while in its shade before going on
    if (!e.rested && lead && !E.world.piece && Math.abs(lead.x - E.world.camXf - x) < 10) { e.rested = true; E.world.holdFor(30, true); }
    return x > -70;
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
        if (kind === 0) { g.fillRect(X - 1, Y, 3, 2); g.fillRect(X, Y + 2, 1, 1); }   // a paper globe
        else if (kind === 1) { g.fillRect(X, Y, 1, 3); g.fillStyle = PW.litCss([50, 44, 40], LS); g.fillRect(X - 1, Y - 1, 3, 1); }   // a tall glass lamp under its cap
        else if (kind === 2) g.fillRect(X, Y + 1, 1, 1);                         // a bulb
        else { g.fillRect(X, Y + 1, 2, 2); }                                     // a candle in a jar
      }
    }
    return true;
  } };

/* The Deepwood's own places: a fairy ring of pale caps that hold a little of their own light (pale by day,
 * glowing softly at night), and a forest shrine grown over with moss, a candle kept burning in it. */
const WOODS = [
  place("fairy-ring", "A fairy ring", "uncommon", ["deepwood", "mycelium", "greenmere"], () => true, 48, 14, (L) => {
    for (let k = 0; k < 15; k++) { const t = k / 15 * Math.PI * 2, x = 24 + Math.cos(t) * 20, y = 9 + Math.sin(t) * 3.4;
      PW.mushroom(L, x, y + 3, 2 + (k % 3), 2 + (k % 2), [236, 228, 210], [222, 216, 200], [250, 246, 232], 0.45, k); }
  }),
  place("forest-shrine", "A forest shrine", "uncommon", ["deepwood", "emberwood"], () => true, 26, 30, (L) => {
    const st = [128, 124, 116], moss = [86, 128, 60], roof = [70, 58, 50];
    L.rect(7, 12, 19, 30, st); L.facetRect(15, 12, 19, 30, st, 0.7, 1.15, 0.75);           // the stone
    L.rect(10, 16, 16, 24, [40, 36, 34]);                                                     // its niche
    L.material("flame", () => { L.px(13, 19, [255, 220, 140], true); L.px(13, 20, [255, 196, 110], true); }); L.rect(12, 21, 15, 24, [220, 214, 200]);   // a candle burning in it
    for (let r = 0; r < 5; r++) L.rect(4 + r, 7 + r, 22 - r, 8 + r, r === 0 ? PW.ramp(roof, 1.2) : roof);   // a little roof
    for (let k = 0; k < 26; k++) { const x = 4 + Math.floor(hash01(k, 71) * 18), y = 7 + Math.floor(hash01(k, 72) * 22); if (hash01(k, 73) > 0.4) L.px(x, y, moss); }   // grown over with moss
  }),
];
PW.CATALOG.push(...WOODS);
PW.CATALOG.push(festivalLanterns, oldTree, fireworks, ...TOWNS,
  { id: "monastery", variants: 3, name: "Cliff monastery", tier: "uncommon", regions: ["frostspire"], when: () => true, dur: 1500, layer: "far",
    init(e, E) {
      e.x = startFar(E); e.v = new Rng(e.seed + 5).integers(3);
      const crag = (L, x0, top, w, h) => { for (let y = top; y < top + h; y++) for (let x = Math.round(x0 - (y - top) * 0.4); x < x0 + w + (y - top) * 0.4; x++) {
        const f = (x - x0 - w / 2) / (w / 2 + (y - top) * 0.4); L.px(x, y, mul([150, 160, 186], f > 0.35 ? 1.14 : f < -0.4 ? 0.76 : (x * 7 + y * 3) % 11 === 0 ? 0.9 : 1)); } };
      prop("monastery2", 96, 50, (L) => {                // two crags, a hall on each, a rope bridge sagging between
        crag(L, 12, 22, 22, 28); crag(L, 60, 16, 22, 34);
        PW.plaster(L, 13, 12, 33, 22, [214, 196, 166], { seed: 81 }); PW.roof(L, 23, 12, 12, 6, [160, 60, 50], "tile", 82);
        PW.plaster(L, 62, 4, 80, 16, [214, 196, 166], { seed: 83 }); PW.roof(L, 71, 4, 11, 6, [160, 60, 50], "tile", 84);
        for (let x = 34; x < 61; x++) { const y = Math.round(18 + Math.sin(Math.PI * (x - 34) / 27) * 5); L.px(x, y, [110, 86, 60]); if (x % 3 === 0) L.px(x, y - 3, [110, 86, 60]); }
        for (let x = 34; x < 61; x++) L.px(x, Math.round(15 + Math.sin(Math.PI * (x - 34) / 27) * 5), [130, 104, 76]);   // the handrope
        PW.windowAt(L, 18, 15, 2, 3, [214, 196, 166]); PW.windowAt(L, 70, 8, 2, 3, [214, 196, 166]);
      });
      prop("monastery3", 70, 56, (L) => {                // a temple of three tiers on a ledge, each roof smaller
        crag(L, 18, 30, 34, 26);
        for (let t = 0; t < 3; t++) { const w = 24 - t * 6, y1 = 30 - t * 9, x0 = 35 - w / 2;
          PW.plaster(L, x0, y1 - 6, x0 + w, y1, [220, 200, 170], { seed: 90 + t }); PW.roof(L, 35, y1 - 6, w / 2 + 3, 4, [70, 110, 90], "tile", 93 + t); }
        L.line(35, 1, 35, 4, [200, 170, 90]); L.px(35, 0, [240, 210, 120]);
        for (let k = 0; k < 8; k++) L.px(47 + k * 2, 22 + k * 0.5, [[220, 60, 60], [240, 200, 60], [60, 140, 220], [240, 240, 240]][k % 4]);   // prayer flags
      });
      prop("monastery", 70, 50, (L) => {
        for (let y = 20; y < 50; y++) for (let x = Math.round(20 - (y - 20) * 0.4); x < 50 + (y - 20) * 0.4; x++) {   // the crag, lit on its right
          const f = (x - 35) / (15 + (y - 20) * 0.4); L.px(x, y, mul([150, 160, 186], f > 0.35 ? 1.14 : f < -0.4 ? 0.76 : (x * 7 + y * 3) % 11 === 0 ? 0.9 : 1));
        }
        PW.plaster(L, 24, 8, 46, 20, [214, 196, 166], { seed: 71 }); PW.roof(L, 35, 8, 14, 7, [160, 60, 50], "tile", 72);
        PW.windowAt(L, 29, 12, 3, 3, [214, 196, 166]); PW.windowAt(L, 39, 12, 3, 3, [214, 196, 166]);
        for (let k = 0; k < 10; k++) L.px(48 + k * 2, 10 + k * 0.6, [[220, 60, 60], [240, 200, 60], [60, 140, 220], [240, 240, 240], [80, 170, 90]][k % 5]);   // prayer flags
      });
    },
    // one hall on its crag; two crags joined by a rope bridge; or a tall tiered temple stepping up a ledge
    draw(e, E, LS) { const x = farX(E, e); blitProp(E, ["monastery", "monastery2", "monastery3"][e.v || 0], x, Math.round(HORIZON - 10), LS, { par: PW.PAR.far }); return x > -50; } },
  { id: "floating-castle", name: "Floating castle", tier: "rare", regions: ["skyreach"], when: () => true, dur: 3600, layer: "far",
    init(e, E) {
      e.x = W * 0.6;
      prop("sky-castle", 90, 80, (L) => {
        PW.floatingIsland(L, 45, 50, 38, 77);
        for (const [tx, h] of [[22, 22], [45, 34], [68, 22]]) { L.rect(tx - 5, 48 - h, tx + 5, 48, [226, 220, 210]);
          L.rect(tx - 6, 44 - h, tx + 6, 48 - h, [200, 60, 60]); L.rect(tx, 36 - h, tx + 1, 44 - h, [90, 80, 80]);
          L.rect(tx + 1, 36 - h, tx + 5, 39 - h, [240, 200, 70]); }
        L.rect(26, 34, 64, 48, [216, 210, 200]);
      });
    },
    // it drifts in on the high air from beyond the right edge, slow as a cloud, and on out past the left (nothing appears)
    draw(e, E, LS) { blitProp(E, "sky-castle", W + 50 - e.t * (W + 100) / e.dur, Math.round(H * 0.3 + Math.sin(E.t * 0.2) * 2), LS, { par: PW.PAR.skyfar }); } },
  { id: "observatory", name: "Observatory dome", tier: "rare", regions: ["skyreach"], when: night, dur: 900, layer: "back",
    init(e, E) { e.x = startBack(E); prop("observatory", 50, 40, (L) => {
      PW.masonry(L, 6, 22, 44, 40, [210, 196, 170], { seed: 81 });
      for (let y = 0; y < 18; y++) {                   // the copper-green dome, ribbed, lit on the right, its slot open
        const w = Math.sqrt(1 - ((18 - y) / 18) ** 2) * 19;
        for (let dx = -Math.round(w); dx <= Math.round(w); dx++) {
          const f = dx / Math.max(1, w), rib = Math.round(dx + 19) % 6 === 0;
          let c = mul([150, 186, 172], f > 0.35 ? 1.16 : f < -0.45 ? 0.74 : 1);
          if (rib) c = mul(c, 0.86);
          if (Math.abs(dx - 3) < 2 && y < 14) c = [40, 40, 56];
          L.px(25 + dx, 4 + y, c);
        }
      }
      L.rect(4, 21, 46, 23, mul([210, 196, 170], 1.15));
      PW.doorAt(L, 21, 40, 5, 9, [90, 64, 50], [210, 196, 170]); PW.windowAt(L, 10, 28, 3, 4, [210, 196, 170]); PW.windowAt(L, 37, 28, 3, 4, [210, 196, 170]);
    }); },
    draw(e, E, LS) {
      const x = backX(E, e); blitProp(E, "observatory", x, BACK_Y, LS);
      const a = -1.2 + Math.sin(E.t * 0.05) * 0.5;      // the telescope still turns
      E.pxLine(E.snap(x), BACK_Y - 30, E.snap(x + Math.cos(a) * 14), Math.round(BACK_Y - 30 + Math.sin(a) * 14), "rgb(90,90,100)");
      return x > -50;
    } },
  { id: "lake-lighthouse", variants: 3, name: "Lighthouse", tier: "uncommon", regions: ["glimmerfen"], when: night, dur: 900, layer: "back",
    // the red-and-white tower; a squat stone one; or a slim one on its rocky islet with the keeper's cottage
    init(e, E) { e.x = startBack(E); e.v = new Rng(e.seed + 5).integers(3);
      prop("lighthouse2", 20, 50, (L) => {
        for (let r = 0; r < 34; r++) { L.rect(4, 49 - r, 16, 50 - r, r % 5 ? [150, 150, 146] : [126, 126, 124]); L.px(15, 49 - r, [176, 176, 170]); L.px(4, 49 - r, [110, 110, 108]); }
        L.rect(2, 15, 18, 16, [70, 70, 76]); for (let x = 2; x <= 18; x += 2) L.px(x, 14, [70, 70, 76]);
        L.material("lantern", () => L.rect(6, 8, 14, 15, [255, 240, 180], true)); L.rect(5, 7, 15, 8, [60, 56, 60]); L.px(10, 6, [60, 56, 60]);
      });
      prop("lighthouse3", 40, 50, (L) => {
        for (let x = 0; x < 40; x++) { const top = 42 + Math.round(Math.abs(x - 16) * 0.35 + Math.sin(x) * 1);
          for (let y = top; y < 50; y++) L.px(x, y, (x * 3 + y) % 7 === 0 ? [96, 96, 100] : x > 18 ? [140, 140, 140] : [116, 116, 120]); }   // the islet
        for (let r = 0; r < 34; r++) { const hw = 2.6 - r * 0.03; L.rect(16 - hw, 42 - r, 16 + hw, 43 - r, [236, 236, 232]); L.px(16 + hw - 1, 42 - r, [252, 252, 248]); }
        L.rect(12, 7, 21, 8, [50, 50, 56]); L.material("lantern", () => L.rect(13, 2, 20, 7, [255, 240, 180], true)); L.rect(13, 1, 20, 2, [40, 40, 46]);
        L.rect(25, 36, 36, 43, [214, 200, 176]); L.rect(25, 36, 26, 43, [180, 166, 146]); for (let r = 0; r < 4; r++) L.rect(24 + r, 33 + r, 37 - r, 34 + r, [150, 64, 52]);   // the keeper's cottage
        L.material("lantern", () => L.px(31, 39, [255, 214, 130], true));
      });
      prop("lighthouse", 16, 50, (L) => {
      for (let r = 0; r < 44; r++) { const hw = 5 - r * 0.06;
        for (let dx = -Math.round(hw); dx <= Math.round(hw); dx++) { const f = dx / hw, c = Math.floor(r / 7) % 2 ? [200, 60, 60] : [240, 240, 236];
          L.px(8 + dx, 49 - r, mul(c, f > 0.4 ? 1.1 : f < -0.4 ? 0.78 : 1)); } }
      L.rect(3, 6, 13, 7, [60, 56, 60]); L.material("lantern", () => L.rect(5, 0, 11, 6, [255, 240, 180], true)); L.rect(4, -1, 12, 1, [60, 56, 60]); L.px(8, -2, [60, 56, 60]);   // the lantern room
      L.rect(2, 7, 14, 8, [90, 86, 90]);                                                                              // the gallery
    }); },
    draw(e, E, LS) {
      const x0 = backX(E, e), x = x0 - (e.v === 2 ? 4 : 0), y = BACK_Y - [47, 43, 49][e.v || 0], a = E.t * 0.8, g = E.g;   // the lantern room of each design
      blitProp(E, ["lighthouse", "lighthouse2", "lighthouse3"][e.v || 0], x0, BACK_Y - 4, LS);
      // the beam: a wedge of light in the air, in pixel columns, widening and fading in flat steps; short when it
      // swings toward or away from us, long across; faint by day
      const ca = Math.cos(a), len = Math.round(Math.abs(ca) * 160), sg = ca < 0 ? -1 : 1, bk = 0.25 + 0.75 * LS.night;
      for (let d = 3; d < len; d++) { const f = d / 160, hh = 0.5 + 3.5 * f, yc = y + Math.sin(a) * 18 * f;
        E.emit(Math.round(x) + sg * d, Math.round(yc - hh), 1, Math.max(1, Math.round(hh * 2)), [255, 240, 190], [0.32, 0.22, 0.13, 0.06][Math.floor(f * 4)] * bk); }   // light in the air
      E.emit(E.snap(x) - 1, y - 1, 2, 2, [255, 210, 128], PW.beamFlash(E.t, 1 / 0.8 * Math.PI * 2, 0, a));   // its lamp, flashing as the beam sweeps
      return x > -40;
    } },
  { id: "bridge-town", name: "Bridge town", tier: "rare", regions: ["frostspire", "skyreach"], when: () => true, dur: 1500, layer: "far",
    init(e, E) {
      e.x = startFar(E);
      prop("bridge-town", 160, 90, (L) => {
        const st = [170, 160, 150];
        for (let k = 0; k < 5; k++) {                  // piers and arches of coursed stone
          const ax = 6 + k * 32;
          PW.masonry(L, ax, 24, ax + 6, 90, st, { seed: 90 + k });
          for (let t = 0; t < 13; t++) L.rect(ax + 6 + t, 24, ax + 32 - t, 25 + (12 - t) * 0.6, t < 12 ? st : mul(st, 0.8));
          L.occluded(0.45, () => { for (let t = 0; t < 26; t++) L.px(ax + 6 + t, 25 + Math.round((Math.abs(t - 13) < 13 ? (13 - Math.abs(t - 13)) : 0) * 0.6), st); });   // the arch's soffit, shut in from the sky
        }
        PW.masonry(L, 0, 20, 160, 24, mul(st, 0.9), { seed: 99 }); L.rect(0, 20, 160, 21, mul(st, 1.15));
        for (let k = 0; k < 9; k++) PW.house(L, 3 + k * 17, 20, 14, { seed: 60 + k, kind: k % 3 ? "tile" : "slate", wallH: 9, chimney: k % 2 === 0 });
      });
    },
    draw(e, E, LS) { const x = farX(E, e); /* spanning a gorge, its piers going down into the valley where the middle hills hide their feet; painted at the far hills' detail */ PW.blitFar(E, "bridge-town", x, Math.round(HORIZON + 26), LS);
      return x > -90; } },

  /* ---------------------------------------------------------------- landmarks and distant giants */
  { id: "antlered-giant", name: "Antlered giant", tier: "legendary", regions: ["emberwood", "frostspire"], when: all(dawn, is("fog")), dur: 1500, layer: "far",
    init(e, E) {
      e.x = startFar(E, 100);
      // a stag the size of a hill, seen far off through the fog (drawn with far-off detail - two tones, no
      // fur - but a stag's own shape: a barrel of a body, a deep chest, slender jointed legs, a neck raised, the head
      // and ears, antlers branching in tines with a small forest of pines grown in them). Two poses: head up, grazing.
      for (const pose of [0, 1, 2]) prop("giant-stag" + pose, 150, 110, (L) => {
        const c = [74, 76, 90], lit = PW.ramp(c, 1.18), dk = PW.ramp(c, 0.78), gy = 109;
        L.faced((px, py) => [Math.max(-0.7, Math.min(0.7, (px - 70) / 50)), Math.max(-0.9, Math.min(0.9, (py - 64) / 16))], () => {   // the body, round both ways
          for (let x = 30; x <= 110; x++) { const u = (x - 72) / 40, top = Math.round(50 + u * u * 5 + (x > 96 ? (x - 96) * 0.25 : 0)), bot = Math.round(79 - u * u * 9 + (x > 92 ? 2 : 0));
            for (let y = top; y <= bot; y++) L.px(x, y, y < top + 2 ? lit : y > bot - 3 ? dk : c); } });
        const leg = (x0, y0, kx, ky, fx, w) => { PW.limb(L, x0, y0, kx, ky, w + 1, c, 1); PW.limb(L, kx, ky, fx, gy, w, c, 1); L.rect(fx - 1, gy - 1, fx + 2, gy + 1, dk); };   // thigh, shin, hoof
        leg(40, 70, 38, 92, 42, 3); leg(50, 72, 50, 92, 52, 3);                           // the hind legs, the hock behind
        leg(96, 74, 98, 92, 97, 3); leg(103, 74, 106, 92, 105, 3);                         // the forelegs, straight
        const hx = 122 + pose * 3, hy = 30 + pose * 23;                                     // the head: up, halfway, down to the grass
        PW.limb(L, 100, 56, hx - 6, hy + 6, 9, c, 1); PW.limb(L, 104, 54, hx - 4, hy + 4, 6, c, 1);   // the neck, thick at the shoulder
        L.faced([0.3, -0.1], () => { for (let k = 0; k < 14; k++) { const yy = hy + Math.round(k * 0.25), half = Math.round(4 - k * 0.2);
            L.rect(hx - 4 + k, yy - half, hx - 3 + k, yy + half, k < 3 ? dk : c); } });   // the long head, the muzzle at its end
        L.px(hx - 3, hy - 6, c); L.px(hx - 2, hy - 7, c); L.px(hx - 3, hy - 5, lit);       // an ear
        L.px(hx + 4, hy - 1, [40, 40, 50]);                                                // the eye
        PW.limb(L, 34, 52, 30, 60, 3, dk, 1);                                              // the tail
        for (const s of [0, 1]) {                                                          // the antlers: a beam each, swept up and back, tines off its front
          const bx = hx - 2 + s * 3, by = hy - 6, ex = bx - 22 + s * 6, ey = by - 34;
          PW.limb(L, bx, by, ex, ey, 2.4, c, 1);
          for (let t = 1; t <= 4; t++) { const f = t / 5, tx = bx + (ex - bx) * f, ty = by + (ey - by) * f; PW.limb(L, tx, ty, tx + 6 + t, ty - 5 - t, 1.6, c, 1); }
          for (let k = 0; k < 3; k++) PW.genTree(L, ex + 4 + k * 5, ey + 4 + k * 2, 500 + k + s * 7, [[70, 104, 72]], 1, "summer", { kind: "pine", size: 0.26 });   // a forest grown in its antlers
        }
      });
    },
    // it stands in the fog beyond the hills; now and then it lowers its head to graze, a while, and lifts it again (slowly:
    // speed vs degree - through the middle pose for a few seconds each way, each pose held half a minute or more)
    draw(e, E, LS) { const x = farX(E, e), gz = Math.sin(e.t * 0.035 + (e.seed % 7)), graze = gz > 0.6 ? 2 : gz > 0.45 ? 1 : 0;
      blitProp(E, "giant-stag" + graze, x, Math.round(HORIZON + 8), LS, { par: PW.PAR.far }); return x > -90; } },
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
        blitProp(E, name, x + 1, HORIZON + 1, LS, { par: PW.PAR.mid, shadow: false }); }   // (shadow: false - they are shadows already, cast by nothing that stands)
      return -30 + e.t * 6 - 80 < W;
    } },
  { id: "waterfall-up", name: "Waterfall falling up", tier: "rare", regions: ["skyreach"], when: () => true, dur: 900, layer: "far",
    // (its island's own water rises: the one rule of falling water turned over, falls.js - not a stripe pattern of its own)
    init(e, E) { e.x = startFar(E); prop("up-island", 70, 40, (L) => { PW.floatingIsland(L, 35, 10, 26, 91); L.falls = null; }); },
    draw(e, E, LS) {
      const x = farX(E, e), g = E.g;
      blitProp(E, "up-island", x, 70, LS, { par: PW.PAR.far });
      g.fillStyle = PW.litCss([120, 180, 220], LS); g.fillRect(E.snap(x - 2), HORIZON, 18, 2);   // the pool it rises from
      if (E.falls) { E.falls.add(x + 5, HORIZON - 1, 3, HORIZON - 72, PW.PAR.far, { dir: -1 }); E.falls.draw(LS); }
      return x > -50;
    } },
  { id: "steam-tram", variants: 9, name: "Steam tram on a viaduct", tier: "uncommon", regions: ["greenmere", "frostspire"], when: day, dur: 300, layer: "far",
    // passenger coaches or goods wagons, one to four of them, in green, red or blue
    init(e, E) { e.x = startFar(E); e.sm = []; const r = new Rng(e.seed + 5); e.n = 1 + r.integers(4); e.goods = r.random() < 0.4;
      e.liv = [[60, 110, 70], [150, 50, 46], [50, 80, 140]][r.integers(3)]; prop("viaduct", 220, 30, (L) => { L.rect(0, 0, 220, 4, [176, 166, 150]);
        for (let k = 0; k < 11; k++) { const ax = k * 20; L.rect(ax, 4, ax + 4, 30, [176, 166, 150]);
          for (let t = 0; t < 8; t++) L.rect(ax + 4 + t, 4, ax + 20 - t, 5 + (7 - t) * 0.8, [176, 166, 150]); } }); },
    draw(e, E, LS) {
      const x = farX(E, e), y = Math.round(HORIZON - 4), g = E.g;
      blitProp(E, "viaduct", x, y + 30, LS, { par: PW.PAR.far });
      const tx = x - 100 + ((e.t * 8) % 260);
      const O = { ground: 0 };   // (the far layer has no ground shadow)
      PW.drawn(E, "engine", 6, 7, E.snap(tx + 12) + 3, y - 1, LS, (L) => L.material("metal", () => L.faced((xx, yy) => [0, Math.max(-0.7, Math.min(0.7, (yy - 4.5) / 2.5 * 0.6))], () => { L.rect(0, 2, 6, 7, [60, 56, 56]); L.rect(3, 0, 5, 2, [60, 56, 56]); })), O);   // the engine, its stack
      for (let k = 0; k < e.n; k++) {                    // the train behind it
        const cx = tx + 11 - (k + 1) * 9, [mat, col] = e.goods ? (k % 2 ? ["wood", [120, 90, 60]] : ["metal", [100, 100, 104]]) : ["wood", e.liv], hh = e.goods ? 4 : 5;
        PW.drawn(E, "car|" + mat + "|" + col + "|" + hh, 8, hh, E.snap(cx) + 4, y - 1, LS, (L) => L.panel(mat, 0, () => L.rect(0, 0, 8, hh, col)), O);
        if (!e.goods) { g.fillStyle = PW.lampCss([255, 214, 140], [210, 220, 220], LS, E.lampOn || 0);
          for (let w = 1; w < 8; w += 3) g.fillRect(E.snap(cx + w), y - 4, 1, 1); }   // windows, lit at night
      }
      E.chimneySmoke([[tx + 16, y - 7, 1, e.seed % 89]], 0, LS, 0.9);   // its stack's smoke, a thread on the one air
      return x > -120;
    } },
  { id: "lake-lanterns", name: "Lake lanterns", tier: "rare", regions: ["glimmerfen"], when: night, dur: 900, layer: "fx",
    init(e) { const r = new Rng(e.seed); e.l = Array.from({ length: 16 }, () => [r.uniform(0, HW), r.uniform(H * 0.67 * 2, (G0 - 2) * 2), r.uniform(0, 6)]); },
    // (each floating, blown along by the wind where it is: a sail on a raft drifts at the leeway of air on water - the drag
    // balance of the two, sqrt(air density / water density x sail area / wetted area), its paper about as tall as its raft is
    // deep, so some 3% of the wind - rocking on the water's swell; 960-space, as the glows are)
    draw(e, E) { const dt = Math.min(0.1, E.dtLast ?? 1 / 30), lee = Math.sqrt(PW.material("air").density / PW.material("water").density * 1.5);
      for (const l of e.l) { const ax = Math.max(0, Math.min(W, l[0] / 2)), u = E.life ? E.life.driftAt(ax, E.groundPar(l[1] / 2), 0.2) : 0;
      l[0] += u * lee * 2 * dt; if (l[0] < -20) l[0] += HW + 40; if (l[0] > HW + 20) l[0] -= HW + 40;
      E.fx.glow.draw(E.g, l[0], l[1] + E.waterLift(l[0] / 2, l[1] / 2) * 2, 1, [255, 200, 120], 0.8 * fade(e, 30)); } } },
  { id: "moon-fragment", name: "Fallen moon fragment", tier: "legendary", regions: ["frostspire", "mycelium"], when: night, dur: 300, layer: "back",
    init(e, E) { e.x = startBack(E); prop("moon-rock", 40, 16, (L) => { for (let r = 0; r < 3; r++) L.rect(4 + r * 2, 13 + r, 36 - r * 2, 14 + r, [90, 86, 96]);
        PW.blob(L, 20, 9, 7, 5, [226, 230, 240], { seed: 4, rough: 0.3, emit: true });
        for (let k = 0; k < 8; k++) L.px(6 + k * 4, 13, [[240, 200, 230], [250, 240, 160]][k % 2]); }); },
    draw(e, E, LS) { const x = backX(E, e); blitProp(E, "moon-rock", x, BACK_Y, LS); return x > -30; } },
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
      e.caps = Array.from({ length: 8 }, () => [r.uniform(0, W), r.uniform(H * 0.3, H * 0.6), r.uniform(0, 6), [[240, 120, 200], [110, 230, 240], [240, 170, 80]][r.integers(3)]]); },
    draw(e, E, LS) {                                // they come loose from the ground and rise, and settle back down at the end
      const g = E.g, k = fade(e, 15), up = k * k * (3 - 2 * k);
      for (const cap of e.caps) { const [x0, y0, ph, c] = cap, dt = E.dtLast ?? 1 / 30;
        const x = ((x0 + (cap.wx || 0) - E.world.camX * 0.4) % (W + 40) + W + 40) % (W + 40) - 20, y = (G0 + 6) + (y0 - G0 - 6) * up + Math.sin(E.t * 0.8 + ph) * 5 * up;
        cap.wx = (cap.wx || 0) + (E.life ? E.life.driftAt(Math.max(0, Math.min(W, x)), 0.4, (G0 + 6 - y) / PW.CAM.pxPerM(0.4) + 0.5) : 0) * up * dt;   // (loose, carried by the wind at its height)
        g.fillStyle = PW.glowCss(c, LS); E.pxEllipse(x, y, 7, 3, true);
      }
    } },
  { id: "frozen-moment", name: "Frozen moment", tier: "rare", regions: ["frostspire"], when: () => true, dur: 400, layer: "far",
    init(e, E) { e.x = startFar(E); },
    draw(e, E, LS) {
      const x = farX(E, e), g = E.g;                  // a waterfall and its spray, hanging still and ice-clear: the one rule of
      if (E.falls) { E.falls.add(x, HORIZON - 60, 8, 64, PW.PAR.far, { still: true }); E.falls.draw(LS); }   // falling water with its time held (falls.js)
      g.fillStyle = PW.litCss([250, 252, 255], LS);
      for (let j = 0; j < 30; j++) g.fillRect(E.snap(x - 12 + hash01(j, 81) * 32), HORIZON - 6 + hash01(j, 82) * 8, 1, 1);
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
    draw(e, E, LS) {                                  // a ring passes through them as a wave: each bell swings and glints as it rings
      const g = E.g, wave = (E.t * 60) % (W + 100) - 50;
      for (let j = 0; j < 40; j++) {
        const x = ((hash01(j, 91) * 900 - E.world.camX * 0.55) % (W + 40) + W + 40) % (W + 40) - 20, y = G0 - 20 - hash01(j, 92) * 30;
        const lit = Math.abs(x - wave) < 10;
        const sw = lit ? Math.round(Math.sin((x - wave) * 0.6)) : 0;
        g.fillStyle = PW.litCss(lit ? [255, 236, 150] : [200, 160, 70], LS); g.fillRect(E.snap(x) + sw, Math.round(y), 2, 2);
        g.fillStyle = PW.litCss([120, 100, 70], LS); g.fillRect(E.snap(x), Math.round(y) - 3, 1, 3);
      }
    } },
  { id: "shadow-stretch", name: "Shadow-only stretch", tier: "legendary", regions: any, when: day, dur: 180, layer: "ground",
    // lit from below: the light from above fails and a warm light comes up off the ground, onto everything that faces it -
    // a light of the world's (the engine dims the scene's light; the one bounce, light.js, lights what faces down), never a wash
    draw(e, E) { if (E.events.mods) E.events.mods.engine.underlight = fade(e, 15); } },
  { id: "giants-garden", name: "Giant's garden", tier: "rare", regions: ["greenmere"], when: day, dur: 240, layer: "back",
    draw(e, E, LS) {                                  // ordinary flowers, ten times too large
      const g = E.g;
      for (let j = 0; j < 9; j++) {
        const x = ((hash01(j, 95) * 700 - E.world.camX * 0.55) % (W + 80) + W + 80) % (W + 80) - 40, h = 50 + hash01(j, 96) * 50;
        const petal = [[240, 200, 220], [250, 230, 120], [250, 250, 250]][j % 3], hh = Math.round(h), sx = E.snap(x);   // (drawn once: stem, six petals round a heart, as the flower's own parts)
        PW.drawn(E, "gflower|" + (j % 3) + "|" + hh, 26, hh + 12, sx + 1, G0 + 1, LS, (L) => {
          L.panel("leaf", 0, () => L.rect(12, 12, 15, 12 + hh, [70, 140, 60]));
          L.material("leaf", () => L.faced(() => [0, -0.9], () => { for (let a = 0; a < 6; a++) L.rect(12 + Math.round(Math.cos(a) * 8) - 3, 12 + Math.round(Math.sin(a) * 8) - 3, 12 + Math.round(Math.cos(a) * 8) + 4, 12 + Math.round(Math.sin(a) * 8) + 3, petal); }));   // (the heads are held up to the sky)
          L.material("leaf", () => L.faced(() => [0, -0.9], () => L.rect(10, 10, 16, 15, [240, 180, 60]))); }, { ground: G0 + 1 });
      }
    } },

  /* ---------------------------------------------------------------- the anniversary, and two arcs that end at a camp */
  { id: "anniversary", name: "Anniversary", tier: "calendar", regions: ["greenmere"],
    when: (w) => { const a = new Date(w.firstStart), d = w.date(); return d.getFullYear() > a.getFullYear() && d.getMonth() === a.getMonth() && d.getDate() === a.getDate(); },
    dur: 3600 * 24, layer: "road",
    // the cairn they built where the journey began, a year ago today, its flag flying on the one wind
    init(e, E) { e.x = E.world.camX + W + 30;
      prop("start-cairn", 16, 22, (L) => { for (let k = 0; k < 4; k++) L.rect(4 + k * 0.5, 20 - k * 3, 12 - k * 0.5, 22 - k * 3, [150, 146, 140]);
        L.rect(8, 0, 9, 12, [110, 80, 56]); }); },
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
      prop("stranger-sit", 16, 18, (L) => PW.npcOnto(L, "stranger", 8, 17, { pose: "sit" }));
      blitProp(E, "stranger-sit", w.piece.x - w.camX + 16, FEET_Y, LS, { flip: true });
    } },
);
})(typeof self !== "undefined" ? self : this);
