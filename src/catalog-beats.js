/* Pixel Wanderer catalog: the small everyday beats (the common, uncommon, rare and legendary lists, and the
 * stories). Each answers something already happening - the hour, the weather just past or coming, a town, water - so
 * the world reads as cause and effect. Each stands on the receding ground at its row
 * (EV.fixed / groundX), is sized by that row's depth (PW.personAt), and is drawn in the scene's light through the props
 * (blitProp) or litCss, so it is in the one light. The heron and the kingfisher live with the pond (lakes.js waders). */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, G0, HW, Rng, EV, prop, blitProp, mul, npcOnto } = PW;
const { day, night, dusk, dawn, is, season, warm, cold, snowLies, blooming, inLeaf, turning, insects, breeding, migrating, all, fade, ahead, fixed, FEET_Y, calm, midday } = EV;
const any = null;
const BACK_Y = G0 + 1, VERGE_Y = Math.floor(H * 0.83), HORIZON_Y = Math.round(PW.HORIZON), RAIL_Y = Math.round(H * (0.835 + 0.09 * 0.26)) + 1;   // (the old line's far rail: regions.js rails)
const ramp = PW.ramp;

/* What the weather was a while ago, or will be in a while: the same pure function of the clock as the weather itself
 * (world.weatherAt), kept from touching the world's own bookkeeping, and remembered for a minute. */
const weatherOff = (w, min) => {
  const key = Math.floor(w.now / 60e3) + ":" + min, c = w._wOff || (w._wOff = new Map());
  if (c.has(key)) return c.get(key);
  const keep = w.weatherEnd, r = w.weatherAt(w.now + min * 60e3); w.weatherEnd = keep;
  if (c.size > 16) c.clear(); c.set(key, r); return r;
};
const wetSky = (x) => x === "rain" || x === "storm";
const rainComing = (w) => !wetSky(w.weather) && (wetSky(weatherOff(w, 8)) || wetSky(weatherOff(w, 15)));
const afterRain = (w) => !wetSky(w.weather) && (wetSky(weatherOff(w, -10)) || wetSky(weatherOff(w, -30)));
const inTown = (w) => !!(PW.inTown && PW.inTown(w));
const FARMS = ["greenmere", "applewick", "bramblemoor", "reedwater", "emberwood", "jadestep"];

/* ---- the props, drawn in neutral light (the scene lights them) */
const STONE = [150, 144, 134];
for (let f = 0; f < 3; f++) prop("wallcat" + f, 30, 13, (L) => {          // a stretch of drystone wall, a cat sitting on its top
  for (let r = 0; r < 3; r++) for (let x = 1 + (r % 2) * 2; x < 29; x += 5) {   // coursed stones, each its own small shape: faces toward us, tops up
    const c = ramp(STONE, 0.85 + PW.hash01(x * 7 + r, 41) * 0.3), y = 12 - r * 2 - 1;
    L.faced([0, 0.1], () => L.rect(x, y - 1, Math.min(29, x + 4), y + 1, c)); L.faced([0, -0.75], () => L.rect(x, y - 1, Math.min(29, x + 4), y, ramp(c, 1.15))); }
  L.faced([0, -0.85], () => L.rect(1, 5, 29, 6, ramp(STONE, 1.1)));        // the cope along the top
  const k = [64, 60, 70], hi = [104, 100, 116], cx = 17;                   // the cat: sitting up, ears, its tail hung down the wall - a small round body
  L.faced([-0.45, -0.1], () => { L.rect(cx, 1, cx + 3, 5, k); L.px(cx, 0, k); L.px(cx + 2, 0, k); L.rect(cx - 1, 3, cx + 1, 5, k); });
  L.faced([0.55, -0.3], () => L.rect(cx + 2, 1, cx + 3, 4, hi));
  L.faced([0, 0], () => L.px(cx + 1, 2, [230, 210, 90]));
  const tail = [[[cx - 2, 5], [cx - 2, 6], [cx - 3, 7]], [[cx - 2, 5], [cx - 3, 6], [cx - 3, 7]], [[cx - 2, 5], [cx - 2, 6], [cx - 2, 7]]][f];
  L.faced([-0.3, 0.2], () => { for (const [x, y] of tail) L.px(x, y, k); });
});
const CLOTH = [[236, 232, 220], [190, 80, 70], [90, 130, 180], [220, 200, 120], [150, 170, 120]];
for (let f = 0; f < 3; f++) prop("washing" + f, 44, 20, (L) => {         // a line between two posts, the wash on it lifting in the wind
  const wood = [118, 88, 62];
  L.faced([0.2, -0.05], () => { L.rect(1, 2, 2, 20, wood); L.rect(41, 2, 42, 20, wood); });   // the posts, round and upright
  const sag = (x) => 3 + Math.round(Math.sin(Math.PI * (x - 2) / 39) * 2);
  L.faced([0, -0.5], () => { for (let x = 2; x < 41; x++) L.px(x, sag(x), [200, 196, 186]); });
  const lift = f;                                                           // 0 hanging, 1 and 2 lifting downwind
  let x = 5;
  for (let k = 0; k < 5; k++) {
    const c = CLOTH[(k * 3 + 1) % 5], wdt = k % 2 ? 4 : 6, ht = k % 2 ? 6 : 8, y0 = sag(x + 1) + 1;
    for (let r = 0; r < ht; r++) { const off = Math.round((r / ht) * lift * 1.5);   // the cloth hangs flat toward us, its fold over the line catching the sky, its hem turning under
      L.faced([0.1 * lift, r === 0 ? -0.6 : r === ht - 1 ? 0.45 : 0], () => L.rect(x + off, y0 + r, x + off + wdt, y0 + r + 1, r === 0 ? ramp(c, 1.15) : r === ht - 1 ? ramp(c, 0.8) : c)); }
    L.faced([0, -0.4], () => { L.px(x, y0 - 1, [150, 120, 90]); L.px(x + wdt - 1, y0 - 1, [150, 120, 90]); });   // the pegs
    x += wdt + 2;
  }
});
for (let f = 0; f < 2; f++) prop("hedgehog" + f, 9, 5, (L) => {           // a hedgehog trundling: a dome of spines, a pointed snout
  const sp = [110, 90, 70], tip = [180, 160, 130];
  L.rect(1, 1, 6, 4, sp); for (let x = 1; x < 6; x += 2) L.px(x + (f ? 1 : 0), 0, tip); L.rect(2, 1, 5, 2, ramp(sp, 1.2));
  L.rect(6, 2, 8, 4, [170, 140, 110]); L.px(8, 3, [30, 26, 24]);
  L.px(2 + f, 4, [90, 70, 56]); L.px(5 - f, 4, [90, 70, 56]);
}, false);
prop("snail", 5, 4, (L) => {                                                // a garden snail out after the rain
  const sh = [176, 130, 80]; L.rect(1, 0, 4, 3, sh); L.px(2, 1, ramp(sh, 0.7)); L.px(3, 0, ramp(sh, 1.2));
  L.rect(0, 3, 5, 4, [150, 140, 120]); L.px(4, 2, [150, 140, 120]); L.px(4, 1, [150, 140, 120]);
}, false);

/* ---- the stories' props */
const NEST_BUSH = (L, stage) => {                      // a hawthorn by the road (the world's own tree generator), the nest in a fork, open to us
  PW.genTree(L, 20, 39, 7331, [[86, 134, 70], [104, 150, 80]], 1, "summer", { kind: "bushy", size: 0.62 });
  if (stage >= 0) { L.rect(15, 21, 25, 24, [130, 104, 74]); L.rect(15, 21, 25, 22, [164, 134, 96]); L.rect(16, 24, 24, 25, [104, 82, 60]); }   // the nest, its rim lit
  if (stage === 0) for (const [x, y] of [[13, 20], [26, 19], [12, 23]]) L.px(x, y, [150, 120, 84]);       // twigs still being added
  if (stage === 1) { L.rect(17, 19, 24, 21, [110, 90, 70]); L.px(23, 18, [110, 90, 70]); L.px(24, 18, [230, 160, 60]); }   // the bird sitting
  if (stage === 2) for (const x of [17, 20, 23]) { L.px(x, 20, [236, 190, 90]); L.px(x + 1, 20, [236, 190, 90]); L.px(x, 19, [240, 120, 90]); }   // gapes up
  if (stage === 3) { L.rect(16, 19, 19, 21, [130, 110, 90]); L.rect(23, 17, 26, 19, [130, 110, 90]); L.px(26, 17, [60, 50, 40]); }   // fledglings on the rim, one on a twig
};
for (let s = 0; s < 5; s++) prop("story-nest" + s, 40, 40, (L) => NEST_BUSH(L, s === 4 ? -1 : s));
const BRIDGE = (L, stage) => {                         // a footbridge going up over a beck, stage by stage
  const wood = [150, 112, 76], dk = [104, 76, 52], stone = [150, 146, 138];
  // the beck: a wandering band of dark water between earth banks, grass on their lips, a glint or two - drawn as a straight
  // pale band between two square blocks it read as a grey bench on the verge (the)
  const bank = [118, 98, 70], lip = [104, 146, 70], lipD = [78, 112, 56];
  for (let x = 0; x < 64; x++) { const t0 = 19 + Math.round(Math.sin(x / 6.5) * 0.8 + (((x * 7) % 5) === 0 ? 0.5 : 0)), t1 = t0 + 3 + ((x * 3) % 7 === 0 ? 1 : 0);
    L.faced([0, -0.8], () => { L.px(x, t0 - 2, lip); L.px(x, t0 - 1, bank); L.px(x, t1 + 1, lipD); if ((x * 5) % 9 < 4) L.px(x, t1 + 2, lipD); });   // the banks
    L.material("water", () => L.faced([0, -1], () => { for (let y = t0; y <= t1; y++) L.px(x, y, y === t0 ? [70, 104, 126] : (x * 13 + y * 7) % 23 === 0 ? [150, 186, 204] : [52, 84, 104]); })); }
  for (const [a, b2, dir] of [[2, 12, 1], [52, 62, -1]]) for (let y = 14; y < 25; y++) {   // the abutments: dressed stone sloping into the banks
    const inset = Math.round((24 - y) / 4), x0 = dir > 0 ? a + inset : a, x1 = dir > 0 ? b2 : b2 - inset;
    L.faced([dir * -0.4, y === 14 ? -0.8 : 0], () => L.rect(x0, y, x1, y + 1, y === 14 ? ramp(stone, 1.15) : (y + x0) % 4 === 0 ? mul(stone, 0.85) : stone)); }
  if (stage === 0) for (let k = 0; k < 4; k++) L.rect(0, 26 - k, 18 - k * 2, 27 - k, k % 2 ? wood : ramp(wood, 1.15));   // timber stacked on the bank
  if (stage >= 1) { L.rect(8, 13, 56, 15, dk); }                                                        // the beams across
  if (stage >= 2) for (let x = 8; x < (stage === 2 ? 32 : 56); x += 3) L.rect(x, 12, x + 2, 13, x % 6 ? wood : ramp(wood, 1.2));   // the deck, plank by plank
  if (stage >= 3) { for (const x of [9, 20, 32, 44, 55]) L.rect(x, 5, x + 1, 12, dk); L.rect(9, 5, 56, 6, wood); }   // posts and rail
  if (stage === 4) { L.px(32, 4, [220, 80, 80]); L.px(33, 4, [230, 200, 80]); L.px(34, 5, [80, 140, 200]); }   // ribbons tied to the middle post: opened
};
for (let s = 0; s < 5; s++) prop("story-bridge" + s, 64, 28, (L) => BRIDGE(L, s));
/* The field through the year: one field, met again about once a week, in the state of its month - ploughed, sown,
 * green, tall, gold, in stooks, stubble, ploughed again - its scarecrow and gate always the same, so it is known. */
const FIELD = (L, m, snow) => {                         // seen across at the road's height: the field is a thin band lying on the land, its
  const soil = [126, 96, 70], dk = [96, 72, 52], G = 22;   // furrows as runs along it; what stands on it (stooks, the scarecrow, the gate) stands up
  const band = (c1, c2) => { for (let y = G - 5; y < G; y++) for (let x = 0; x < 110; x += 1) L.faced([0, -0.9], () => L.px(x, y, ((x * 3 + y * 7) % 11 < 5) === !!(y & 1) ? c1 : c2)); };
  if (snow) { band([224, 230, 240], [196, 206, 226]); for (let x = 4; x < 108; x += 9) L.px(x + (x * 5) % 4, G - 5, [150, 130, 100]); }   // snow in the furrows, blue in their hollows (never white: it was the brightest thing by day and by moonlight), a few dry stalks through it
  else if (m === 2 || m === 9) band(soil, dk);                                                      // ploughed
  else if (m === 3) { band(soil, dk); for (let x = 3; x < 110; x += 5) L.px(x, G - 3, [110, 150, 80]); }   // sown, first green
  else if (m === 4) band([110, 150, 80], soil);                                                     // shoots in rows
  else if (m === 5) { band([96, 150, 70], [80, 130, 60]); for (let x = 0; x < 110; x += 2) L.px(x, G - 6, [96, 150, 70]); }   // tall and green, a little standing up
  else if (m === 6) { band([220, 190, 100], [200, 166, 80]);
    for (let x = 0; x < 110; x++) L.faced([0, -0.6], () => L.px(x, G - 6 - ((x * 7) % 3 === 0 ? 1 : 0), [230, 200, 110])); }   // gold, standing
  else if (m === 7) { band([214, 196, 130], [190, 170, 110]);
    for (let x = 6; x < 104; x += 12) { L.facetRect(x, G - 10, x + 2, G - 3, [226, 196, 110], -0.5, 1.15, 0.85);
      L.facetRect(x + 2, G - 10, x + 4, G - 3, [226, 196, 110], 0.5, 1.15, 0.85); } }   // stooks
  else if (m === 8) band([204, 186, 130], [180, 160, 110]);                                         // stubble
  else band([140, 130, 100], [120, 112, 90]);                                                       // fallow
  for (const x of [112, 116, 120]) L.rect(x, G - 8, x + 1, G, [130, 100, 70]); L.rect(110, G - 7, 124, G - 6, [150, 116, 80]); L.rect(110, G - 4, 124, G - 3, [150, 116, 80]);   // the gate
  L.rect(54, 3, 55, G - 3, [110, 84, 60]); L.rect(50, 7, 59, 8, [110, 84, 60]); L.rect(52, 7, 57, 13, [170, 90, 70]); L.rect(53, 2, 56, 5, [220, 200, 140]);
  L.rect(52, 1, 57, 2, [90, 70, 50]);   // the scarecrow in its red coat
};
for (let m = 0; m < 12; m++) for (const s of [0, 1]) prop("story-field" + m + (s ? "s" : ""), 126, 23, (L) => FIELD(L, m, s));
// (a folded paper boat, its peak and its hull - at 5 x 4 a speck on the stream)
prop("paperboat", 7, 5, (L) => { const P = [246, 242, 234], S = [214, 208, 196]; L.px(3, 0, P); L.rect(2, 1, 4, 2, P); L.px(4, 1, S); L.rect(1, 2, 5, 3, P); L.px(5, 2, S);
  L.rect(0, 3, 7, 4, P); L.rect(1, 4, 6, 5, S); }, false);
prop("story-boatagain", 16, 18, (L) => { npcOnto(L, "child", 8, 17); L.rect(10, 9, 15, 11, [240, 236, 226]); L.rect(11, 7, 13, 9, [246, 242, 234]); }, false);
prop("story-doghome", 30, 18, (L) => { npcOnto(L, "child", 8, 17, { pose: "sit" }); L.rect(14, 12, 21, 15, [60, 50, 40]); L.rect(20, 10, 23, 13, [60, 50, 40]);
  L.rect(14, 12, 18, 14, [240, 236, 226]); for (const x of [14, 16, 19, 21]) L.rect(x, 15, x + 1, 17, [60, 50, 40]); L.line(12, 10, 14, 12, [60, 50, 40]); });

prop("handcar", 26, 16, (L) => {                         // a pump trolley on the old line, two at the see-saw handle
  const iron = [90, 80, 78], wood = [150, 112, 76];
  L.rect(2, 10, 24, 12, wood); L.rect(2, 10, 24, 11, ramp(wood, 1.2));
  for (const x of [6, 19]) { L.rect(x - 2, 12, x + 3, 15, iron); L.px(x, 13, [150, 140, 130]); }
  L.rect(12, 3, 13, 10, iron); L.line(6, 2, 20, 4, iron);
  npcOnto(L, "woodcutter", 7, 10); npcOnto(L, "shepherd", 19, 10, { flip: true });
});
prop("night-crystal", 14, 18, (L) => {                   // a lone crystal by the road, a column of amethyst
  PW.gemCluster(L, 7, 17, 7, "amethyst", 41, null, { n: 2, bare: true });
});

PW.CATALOG.push(
  /* Common: a cat on a wall, washing on a line - things of a lived-in place, so only in towns and on farm country */
  { id: "cat-on-wall", gapH: 2, variants: 3, name: "Cat on a wall", tier: "common", regions: FARMS.concat(["tidewatch"]), when: (w) => day(w) && !wetSky(w.weather), dur: 200, layer: "road",
    // it sits and watches the road; flicks its tail now and then (a small, slow change); one variant turns its head as they pass
    init(e, E) { e.x = ahead(E, 50, VERGE_Y - 2); e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      const lead = E.world.lead, near = lead && Math.abs(lead.x - e.x) < 30, f = near && e.v === 2 ? 2 : Math.sin(E.t * 0.5 + e.seed) > 0.85 ? 1 : 0;
      return fixed(E, e, "wallcat" + f, VERGE_Y - 2, LS, { flip: e.v === 1 });
    } },
  { id: "washing-line", gapH: 2, name: "Washing on a line", tier: "common", regions: FARMS.concat(["tidewatch", "frostspire"]),
    when: (w) => day(w) && !wetSky(w.weather) && w.date().getHours() < 17, dur: 300, layer: "road",
    // the wash lifts as gusts go by: the frame follows the wind field's strength, so it moves with the grass
    init(e, E) { e.x = ahead(E, 60, VERGE_Y - 3); },
    draw(e, E, LS) {
      const sx=E.groundX(e.x-E.world.camX,VERGE_Y-3);
      const wind=Math.abs(E.life?.velocityAt(sx,E.groundScale(VERGE_Y-3),1.8)||0);
      const f=wind>8?2:wind>4?1:0;
      return fixed(E, e, "washing" + f, VERGE_Y - 3, LS);
    } },
  /* Common: swallows low before rain (they follow the insects down as the air thickens) */
  { id: "swallows-low", gapH: 1, name: "Swallows low before rain", tier: "common", regions: ["greenmere", "applewick", "bramblemoor", "reedwater", "glimmerfen", "tidewatch", "emberwood", "jadestep"],
    when: (w) => day(w) && insects(w) && rainComing(w), dur: 60, layer: "road",
    init(e) { const r = new Rng(e.seed); e.b = Array.from({ length: 3 + r.integers(3) }, (_, k) => ({ ph: r.uniform(0, 6.3), y: r.uniform(G0 + 6, G0 + 26), sp: r.uniform(0.7, 1.1) })); },
    draw(e, E, LS) {   // skimming the meadow in long arcs, in from the right, out over the left: a fork-tailed dark V, two art px wide
      const g = E.g, k = fade(e, 6), col = PW.litCss([34, 36, 56], LS);
      for (const b of e.b) {
        const u = (e.t * b.sp * 0.08 + b.ph / 6.3) % 1.4 - 0.2, x0 = W - u * W * 1.2 + Math.sin(e.t * 1.3 + b.ph) * 30 + (b.wx || 0), y = b.y + Math.sin(e.t * 2 + b.ph) * 4;
        b.wx = (b.wx || 0) + (E.life ? E.life.driftAt(Math.max(0, Math.min(W, x0)), 1, 2) : 0) * (E.dtLast ?? 1 / 30);   // (its own arcs through the air, carried by the air as it moves: the wind where it flies)
        const x = x0;
        if (k <= 0 || x < -4 || x > W + 4) continue;
        const X = Math.round(x), Y = Math.round(y), up = Math.sin(e.t * 9 + b.ph) > 0 ? 1 : 0;
        g.fillStyle = col; g.fillRect(X, Y, 2, 1); g.fillRect(X - 2, Y - up, 2, 1); g.fillRect(X + 2, Y - up, 2, 1); g.fillRect(X + 2, Y + 1, 1, 1);   // body, wings, forked tail
      }
    } },
  /* Common: a hedgehog at dusk, out along the verge */
  { id: "hedgehog", gapH: 2, name: "Hedgehog at dusk", tier: "common", regions: FARMS.concat(["deepwood", "tidewatch"]), when: (w) => dusk(w) && warm(5)(w), dur: 240, layer: "road",
    init(e, E) { e.x = ahead(E, 30, VERGE_Y + 1); e.dir = new Rng(e.seed).integers(2) ? 1 : -1; },
    draw(e, E, LS) {   // trundling along the verge at a few pixels a second, stopping to snuffle
      const stop = Math.sin(e.t * 0.4 + e.seed) > 0.6, step = stop ? 0 : 3 * (E.dtLast ?? 1 / 30);
      e.x += e.dir * step; const f = stop ? 0 : Math.floor(e.t * 4) % 2;
      return fixed(E, e, "hedgehog" + f, VERGE_Y + 1, LS, { flip: e.dir < 0 });
    } },
  /* Common: a snail after rain, crossing the path, its trail drying behind it */
  { id: "snail", gapH: 2, name: "Snail after rain", tier: "common", regions: any, when: (w) => afterRain(w) && warm(6)(w) && PW.homesOf && PW.CLIMATE_IN[w.region] && PW.CLIMATE_IN[w.region].damp >= 0.45, dur: 300, layer: "road",
    init(e, E) { const r = new Rng(e.seed); e.x = ahead(E, 30, FEET_Y - 2); e.row = Math.round(VERGE_Y + 2 + r.uniform(0, 8)); e.trail = []; },
    draw(e, E, LS) {
      const dt = E.dtLast ?? 1 / 30; e.x += 0.25 * dt;                         // a quarter of a pixel a second
      if (!e.trail.length || e.x - e.trail[e.trail.length - 1][0] >= 1) e.trail.push([e.x, e.t]);
      if (e.trail.length > 24) e.trail.shift();
      const g = E.g;
      for (const [tx, tt] of e.trail) { const a = Math.max(0, 1 - (e.t - tt) / 200); if (a <= 0) continue;     // the silver trail catches the sky, then dries off
        g.fillStyle = PW.litCss([200, 206, 216], LS, 0.6 * a); g.fillRect(E.groundX(tx - 3 - E.world.camX, e.row), e.row, 1, 1); }
      return fixed(E, e, "snail", e.row, LS);
    } },
  /* ---- Uncommon */
  /* Thistledown through a valley: late summer and autumn, on a breeze, a drift of seeds crossing on the one wind, in a
   * wave (the gust passes over), each a slow white tuft, lit by the scene, a few near and larger, most far and small. */
  { id: "thistledown", name: "Thistledown through a valley", tier: "uncommon", regions: ["greenmere", "bramblemoor", "applewick", "reedwater", "tidewatch", "jadestep"],
    when: (w) => day(w) && !w.rising && w.land.leaf > 0.5 && w.wind > 6 && !wetSky(w.weather), dur: 150, layer: "road",
    init(e) { const r = new Rng(e.seed);
      e.s = Array.from({ length: 60 }, () => ({ x0: r.uniform(0, W * 1.6), y: r.uniform(HORIZON_Y + 6, FEET_Y - 4), ph: r.uniform(0, 6.3), sp: r.uniform(0.6, 1.4) })); },
    draw(e, E, LS) {
      const g = E.g, k = fade(e, 30), air = E.world.wind || 8, col = PW.litCss([240, 238, 228], LS), dk = PW.litCss([200, 196, 186], LS);
      for (const s of e.s) {
        // (carried by the wind where it is, gust by gust - life.js airAt - each seed's own drag; lifted and dropped by the air's eddies)
        const near = (s.y - HORIZON_Y) / (FEET_Y - HORIZON_Y), dt = Math.min(0.1, E.dtLast ?? 1 / 30), sx0 = (((s.x ?? s.x0) % (W * 1.6)) + W * 1.6) % (W * 1.6) - W * 0.3;
        const z = E.groundPar(s.yy ?? s.y), L = E.life, ax = Math.max(0, Math.min(W, sx0));   // (a seed rides the air where it is: along and up, at its depth - life.driftAt, airV3)
        s.x = (s.x ?? s.x0) + (L ? L.driftAt(ax, z, 1.5) : air) * dt; s.vy = (s.vy || 0) + ((L ? -L.airV3(ax, z, 1.5) * PW.CAM.pxPerM(z) : 0) - (s.vy || 0)) * Math.min(1, dt * 2); s.yy = (s.yy ?? s.y) + s.vy * dt;
        const x = s.x, y = Math.max(HORIZON_Y + 2, Math.min(FEET_Y, s.yy));
        const X = Math.round(((x % (W * 1.6)) + W * 1.6) % (W * 1.6) - W * 0.3), Y = Math.round(y);
        if (X < 0 || X >= W || PW.hash01(s.ph * 100 | 0, 3) > k) continue;
        g.fillStyle = col; g.fillRect(X, Y, near > 0.6 ? 2 : 1, 1); if (near > 0.6) { g.fillStyle = dk; g.fillRect(X, Y + 1, 1, 1); }
      }
    } },
  /* A flock flushed across the road: finches feeding in the verge go up as the travelers come, bound across the road in
   * their dipping flight and drop into the far side. Answers the travelers (they are what put them up). */
  { id: "finch-flock", name: "A flock across the road", tier: "uncommon", regions: FARMS.concat(["glimmerfen", "tidewatch", "rustfield"]), when: (w) => day(w) && !wetSky(w.weather), dur: 120, layer: "road",
    init(e, E) { e.x = ahead(E, 40, VERGE_Y); const r = new Rng(e.seed);
      e.b = Array.from({ length: 9 + r.integers(6) }, (_, k) => ({ dx: r.uniform(-14, 14), dy: r.uniform(-3, 2), ph: r.uniform(0, 6.3), d: r.uniform(0, 0.6) }));
      e.up = -1; },
    draw(e, E, LS) {
      // (boids, engine agents.js: feeding in the verge; the travelers coming put them up - they flee from the lead and
      // settle again on the far side, a flock that keeps together; their own wingbeats)
      const g = E.g, lead = E.world.lead, sx = E.groundX(e.x - E.world.camX, VERGE_Y), n = e.b.length;
      if (e.up < 0 && lead && lead.x > e.x - 26) e.up = e.t;
      const flushed = e.up >= 0, home = flushed ? [sx + 40, FEET_Y + 6] : [sx, VERGE_Y - 1], ls = lead ? E.groundX(lead.x - E.world.camX, FEET_Y) : -999;
      const F = PW.flockOn(e, "finches", n, home, { rx: 16, ry: 3, speed: 22, sep: 2.5, view: 12, ali: 1, coh: 0.8 }, E, { perch: flushed && e.t - e.up > 2.5 ? home : !flushed ? home : null, flee: flushed && e.t - e.up < 2.5 ? [[ls, FEET_Y - 4, 60]] : [] });
      const col = PW.litCss([120, 96, 70], LS), wing = PW.litCss([200, 180, 120], LS);
      for (const b of F.birds) { const X = Math.round(b.x), Y = Math.round(b.y), flying = Math.hypot(b.vx, b.vy) > 4; if (Y > H) continue;
        g.fillStyle = col; g.fillRect(X, Y, 2, 1);
        if (flying) { g.fillStyle = wing; const up = Math.sin(b.ph * 3) > 0 ? 1 : 0; g.fillRect(X - 1, Y - up, 1, 1); g.fillRect(X + 2, Y - up, 1, 1); }
        else if (Math.sin(e.t * 2 + b.ph) > 0.6) { g.fillStyle = col; g.fillRect(X + 1, Y + 1, 1, 1); } }   // pecking
      return sx > -40;
    } },
  /* A murmuration at dusk: starlings over the reeds, one cloud of a few hundred, its shape folding slowly (each bird near
   * its neighbours, the whole drifting and turning: an analytic flock, the shape a slow sum of turning lobes, so it costs
   * nothing to step) until it pours down into the reed beds as the light goes. */
  { id: "murmuration", name: "Murmuration", tier: "uncommon", regions: ["reedwater", "glimmerfen", "greenmere", "applewick"], when: (w) => dusk(w) && ((!w.rising && w.land.turn > 0.3) || cold(6)(w)) && !wetSky(w.weather), dur: 420, layer: "sky",
    init(e) { const r = new Rng(e.seed); e.cx = r.uniform(W * 0.3, W * 0.7); e.b = Array.from({ length: 320 }, () => [r.uniform(0, 6.283), Math.sqrt(r.random()), r.uniform(-1, 1)]); },
    draw(e, E, LS) {
      // (boids: each bird answering its nearest few - a strong alignment and a short view make the waves that run through a
      // murmuration, Ballerini et al. 2008 - wheeling over the reeds, pouring down into them to roost as the light goes)
      const g = E.g, t = e.t, k = fade(e, 40, 60), roost = e.t > e.dur - 70, cx = e.cx + Math.sin(t * 0.03) * 70, cy = HORIZON_Y - 46 + Math.sin(t * 0.05) * 10;
      const F = PW.flockOn(e, "starlings", e.b.length, [cx, cy], { rx: 70, ry: 16, speed: 16, sep: 1.5, view: 6, ali: 2, coh: 1, from: -200 }, E, { perch: roost ? [e.cx, HORIZON_Y + 4] : null });
      g.fillStyle = PW.litCss([28, 26, 36], LS);
      F.birds.forEach((b, i) => { if (PW.hash01(i, 9) > k) return; const X = Math.round(b.x), Y = Math.round(b.y); if (Y > HORIZON_Y + 4) return; g.fillRect(X, Y, 1, 1); });
    } },
  /* The charcoal burner's smoke: in wooded country, a thread of blue-grey smoke going up from the far woods all the
   * afternoon (a burn takes days), leaning with the one wind; at dusk the clamp's glow shows at its foot. */
  { id: "charcoal-smoke", name: "Charcoal burner's smoke", tier: "uncommon", regions: ["emberwood", "deepwood", "greenmere", "bramblemoor", "applewick"], when: (w) => !wetSky(w.weather), dur: 1500, layer: "far",
    init(e, E) { e.x = E.world.camX * 0.08 + new Rng(e.seed).uniform(W * 0.2, W * 0.9); },
    draw(e, E, LS) {
      const x = EV.farX(E, e), y = (E.topOf("far", x) ?? Math.round(HORIZON_Y) - 5) + 1, k = fade(e, 120);
      if (x < -30 || x > W + 30) return true;
      E.chimneySmoke([[x, y - 2, 2, e.seed % 97]], 0, LS, k);
      E.emit(Math.round(x), y - 1, 2, 1, [255, 140, 60], 0.6 * k);   // the clamp's glow through the turf (seen as the day darkens round it)
      return true;
    } },
  /* Far church bells, birds rising: on the hour by day a far town's bell rings the hour (the clock is the cause), and the
   * jackdaws round its tower go up at the first stroke, wheel, and settle back over the next minute. */
  { id: "far-bells", name: "Far bells, birds rising", tier: "uncommon", regions: ["greenmere", "applewick", "bramblemoor", "reedwater", "emberwood", "tidewatch"],
    when: (w) => day(w) && w.date().getMinutes() === 0 && !(PW.inTown && PW.inTown(w)), dur: 80, layer: "far",
    init(e, E) { const r = new Rng(e.seed); e.x = E.world.camX * 0.08 + r.uniform(W * 0.25, W * 0.8);
      e.b = Array.from({ length: 14 }, () => [r.uniform(0, 6.3), r.uniform(4, 14), r.uniform(0.5, 1.2)]); },
    draw(e, E, LS) {
      const x = EV.farX(E, e), y = (E.topOf("far", x) ?? Math.round(HORIZON_Y) - 5) + 1, g = E.g;
      const up = Math.min(1, e.t / 4) * Math.max(0, Math.min(1, (e.dur - e.t) / 30));
      // (startled up by the bells: a flock wheeling over their wood and settling back into it as the ringing ends - boids)
      const F = PW.flockOn(e, "rooks", e.b.length, [x, y - 10], { rx: 14, ry: 5, speed: 6, sep: 2, view: 8, fromY: 8 }, E, { perch: e.t > e.dur - 30 ? [x, y] : null });
      g.fillStyle = PW.litCss([40, 38, 46], LS); if (up > 0.05) for (const b of F.birds) g.fillRect(Math.round(b.x), Math.round(b.y), 1, 1);
      return true;
    } },

  /* ---- Rare */
  /* A stag swimming a lake: only its head, neck and antlers above the water, a V of ripples spreading behind (the wave
   * field's own answer), crossing the pond along one row in a minute and a half, climbing out at the far end. */
  { id: "stag-swim", name: "Stag swimming a lake", tier: "rare", regions: ["frostspire", "deepwood", "glimmerfen", "bramblemoor", "greenmere", "emberwood", "reedwater"],
    when: (w) => (day(w) || dawn(w) || dusk(w)) && !wetSky(w.weather) && !(PW.iceCover && PW.iceCover(w.region, w.now) > 0.3), dur: 200, layer: "none",
    water(e, P) {
      const { E, g, cols, sx, axis, col, F, sim } = P; if (cols.length < 40) return;
      if (e.wx == null) { const c = cols[Math.floor(cols.length * 0.15)]; e.wx = c[3]; e.r = Math.round((c[1] + c[2]) / 2) - axis; e.end = cols[Math.floor(cols.length * 0.85)][3]; }
      e.wx = Math.min(e.end, e.wx + 0.9 * (E.dtLast ?? 1 / 30));
      const y = axis + e.r, x = E.groundX(e.wx - sx, y), u = PW.personAt(y), s = Math.max(1, Math.round(u / 9));
      if (!P.onWater(x, y)) return;
      const fur = [140, 100, 70], ant = [200, 180, 140];
      g.fillStyle = col(fur); g.fillRect(x, y - 2 * s, s * 2, 2 * s); g.fillRect(x + 2 * s, y - 3 * s, s * 2, s);   // the neck and the head stretched forward
      g.fillStyle = col(PW.mul(fur, 0.7)); g.fillRect(x, y - s, s * 2, s);
      g.fillStyle = col(ant); for (const [ax, ay] of [[1, -4], [0, -5], [2, -5], [1, -6], [3, -5], [3, -6], [4, -7]]) g.fillRect(x + ax * s, y + ay * s, s, s);   // the antlers, branching
      if (sim) { F.poke(e.wx + 3, e.r, 0.25); F.poke(e.wx - 2, e.r - 1, 0.12); F.poke(e.wx - 2, e.r + 1, 0.12); }
    } },
  /* A balloon landing: one comes down over the next field, the basket touching and bumping, the envelope sinking slowly
   * on its side as the crew spill the air, then folded on the grass. Calm mornings only (as balloons fly). */
  { id: "balloon-landing", name: "Balloon landing", tier: "rare", regions: ["greenmere", "applewick", "jadestep", "saltglass", "reedwater"], when: (w) => dawn(w) || (day(w) && w.date().getHours() < 10) && w.wind < 9 && w.weather === "clear", dur: 400, layer: "back",
    init(e, E) { e.x = EV.startBack(E, -W * 0.25); e.col = [[200, 70, 60], [240, 200, 90], [60, 110, 190], [80, 160, 90]][new Rng(e.seed).integers(4)]; },
    draw(e, E, LS) {
      const x = EV.backX(E, e), g = E.g, t = e.t, down = Math.min(1, t / 120), sag = Math.max(0, Math.min(1, (t - 170) / 120));
      const by = Math.round(BACK_Y - 2 - (1 - down) * (1 - down) * 80 + (down >= 1 && t < 170 ? -Math.abs(Math.sin(t * 0.8)) * Math.max(0, 1 - (t - 120) / 30) * 2 : 0));
      const c = e.col, rope = PW.litCss([90, 70, 60], LS), sg = Math.round(sag * 10) / 10, par = E.groundPar(BACK_Y), O = { ground: BACK_Y, par };   // (its sag in tenths: the pictures it makes are few)
      const rx = 7, ry = Math.round(9 - sg * 5), cx = x + Math.round(sag * 9), cy = by - 6 - ry - Math.round((1 - sag) * 3), ew = Math.round(rx * (1 + sg * 0.6)) + 1;
      PW.drawn(E, "balloon|" + c + "|" + sg, ew * 2, ry * 2 + 1, cx, cy + ry, LS, (L) => L.material("envelope", () => {   // the envelope: round, lit by its facings
        for (let yy = -ry; yy <= ry; yy++) { const u = yy / (ry + 0.5), slack = 1 - sg;   // round over the crown, drawn in to the throat below; the throat gives as it sags
          const half = Math.max(1, Math.round(rx * (u < 0.15 ? Math.sqrt(1 - ((u - 0.15) / 1.15) ** 2) : 1 - (0.35 + 0.4 * slack) * ((u - 0.15) / 0.85) ** 1.6) * (1 + sg * 0.6)));
          L.faced((xx, y2) => [(xx + 0.5 - ew) / (half + 0.5) * 0.92, (y2 - ry) / (ry + 1) * 0.8], () => { for (let q = -half; q < half; q++) {   // sewn of upright gores, their seams closing on the crown: every other one undyed
            const gore = Math.floor((Math.asin(Math.max(-1, Math.min(1, (q + 0.5) / half))) / Math.PI + 0.5) * 6.999); L.px(ew + q, ry + yy, gore % 2 ? [228, 208, 174] : c); } }); } }), O);
      if (sag < 0.8) { g.fillStyle = rope; g.fillRect(x - 2, cy + ry, 1, by - 3 - cy - ry); g.fillRect(x + 2, cy + ry, 1, by - 3 - cy - ry); }
      PW.drawn(E, "basket", 5, 3, x, by - 1, LS, (L) => L.material("thatch", () => { L.faced((xx) => [(xx - 2) / 2 * 0.5, -0.5], () => L.rect(0, 1, 5, 3, [140, 100, 60])); L.faced([0, -0.85], () => L.rect(0, 0, 5, 1, [176, 130, 80])); }), O);   // the basket
      if (down >= 1) { g.fillStyle = PW.litCss([70, 80, 110], LS); for (const dx of [-6, 6]) g.fillRect(x + dx, BACK_Y - 5, 1, 4); }   // two of the crew, holding the lines
      return x > -40;
    } },
  /* Ball lightning: in a storm's last minutes, a slow pale-violet orb drifts along the far side of the road at walking
   * height, lighting the verge round it, and goes out with a soft flash. A wonder, never a threat. */
  { id: "ball-lightning", name: "Ball lightning", tier: "rare", regions: any, when: (w) => w.weather === "storm" || (w.weatherPrev === "storm" && w.weatherT < 1), dur: 25, layer: "road",
    init(e, E) { e.x = E.world.camX + W * new Rng(e.seed).uniform(0.4, 0.8); },
    draw(e, E, LS) {
      const y = VERGE_Y - 8 + Math.sin(e.t * 0.7) * 2, sx = E.groundX(e.x + e.t * 2 - E.world.camX, VERGE_Y) , k = Math.min(1, e.t / 3) * (e.t > e.dur - 1 ? 1.6 * (e.dur - e.t) : 1);
      E.emit(Math.round(sx) - 1, Math.round(y) - 1, 3, 3, [220, 200, 255], 0.7 * k); E.emit(Math.round(sx), Math.round(y), 1, 1, [255, 250, 255], k);
      return true;
    } },
  /* A procession on the far side of the road: a wedding (a fiddler first, the couple, the guests in their best, ribbons)
   * or a quiet one with flowers carried after a cart (a funeral: slow, dignified, at rest - never gloom). Toward the
   * travelers, who stop and stand aside. */
  { id: "procession", variants: 2, name: "Wedding or funeral procession", tier: "rare", regions: FARMS.concat(["tidewatch", "frostspire"]), when: (w) => day(w) && !wetSky(w.weather), dur: 160, layer: "back",
    init(e, E) { e.x = EV.startBack(E, 30); e.v = new Rng(e.seed + 5).integers(2); const r = new Rng(e.seed);
      e.p = Array.from({ length: 9 }, (_, k) => ({ kind: ["tealady", "shepherd", "child", "painter", "dancer"][r.integers(5)], gap: 9 + r.integers(4) })); },
    draw(e, E, LS) {
      const x0 = EV.backX(E, e) - e.t * 6, g = E.g;
      let x = x0;
      for (const [k, p] of e.p.entries()) {
        const kind = e.v === 0 && k === 0 ? "musician" : p.kind, steps = (E.charFrames[kind] || PW.npcFrames(kind)).walk, fi = PW.walkFrame(e.t * 6 + k * 5, steps.length);   // a step per 2 px walked
        EV.stand(E, `char|${kind}|walk|${fi}`, steps[fi], x, BACK_Y, LS, true);
        if (e.v === 0 && (k === 2 || k === 3)) { const O = { ground: BACK_Y, par: E.groundPar(BACK_Y) }, cc = k === 2 ? [244, 242, 236] : [50, 54, 70];
          PW.drawn(E, "couple|" + cc, 4, 5, Math.round(x), BACK_Y - 2, LS, (L) => L.material("cloth", () => L.faced((xx) => [(xx + 0.5 - 2) / 2 * 0.5, -0.1], () => L.rect(0, 0, 4, 5, cc))), O); }   // the couple: her white, his dark
        if (e.v === 0 && k > 3) { g.fillStyle = PW.litCss([[230, 90, 110], [250, 210, 90], [120, 170, 230]][k % 3], LS); g.fillRect(Math.round(x) + 2, BACK_Y - 11, 1, 3); }   // a ribbon held up
        if (e.v === 1 && k === 1) { PW.drawn(E, "flowercart", 12, 5, Math.round(x) - 2, BACK_Y - 3, LS, (L) => { L.panel("wood", 0, () => L.rect(0, 2, 12, 5, [110, 84, 60])); L.panel("cloth", 0, () => L.rect(1, 0, 11, 2, [230, 220, 200])); }, { ground: BACK_Y, par: E.groundPar(BACK_Y) });   // the cart with its flowers
          for (let f = 0; f < 5; f++) { g.fillStyle = PW.litCss([[230, 120, 140], [250, 230, 160], [200, 160, 230]][f % 3], LS); g.fillRect(Math.round(x) - 6 + f * 2, BACK_Y - 8, 1, 1); } x += 10; }
        if (e.v === 1 && k > 2 && k % 2) { g.fillStyle = PW.litCss([240, 220, 230], LS); g.fillRect(Math.round(x) + 2, BACK_Y - 8, 1, 2); }   // flowers carried
        x += p.gap;
      }
      return x > -20;
    } },
  /* The northern lights in the ice: is the aurora over frozen water - the ice is a mirror (reflect.js takes the sky
   * into anything glossy), so it needs no drawing of its own; this only brings the aurora where the ice is. */
  { id: "aurora-ice", name: "Northern lights in ice", tier: "rare", regions: ["frostspire", "glimmerfen", "bramblemoor"], when: (w) => night(w) && w.weather === "clear" && PW.iceCover && PW.iceCover(w.region, w.now) > 0.5, dur: 1200, layer: "sky",
    draw(e, E) { E.world.events.aurora = 5; return true; } },   // (the aurora is a night's flag on the world: world.js)

  /* ---- Legendary */
  /* Petals from a clear sky: no tree in sight, no wind to speak of, and petals coming down slowly out of the blue for a
   * few minutes - the world's one unexplained kindness. The particle system's own petals, falling straight. */
  { id: "sky-petals", name: "Petals from a clear sky", tier: "legendary", regions: any, when: (w) => day(w) && w.weather === "clear" && warm(5)(w), dur: 240, layer: "none",
    mods: { particles: "petals", particleRate: 4, windMul: 0.2 } },
  /* The day the wind stops: for an hour everything is still - the grass upright, smoke going straight up, the water a
   * mirror, the clouds holding where they are. Eased in and out over minutes (the air's own easing, life.js). */
  { id: "wind-stops", name: "The day the wind stops", tier: "legendary", regions: any, when: (w) => day(w) && !wetSky(w.weather), dur: 3600, layer: "none",
    mods: { windMul: (e) => 1 - fade(e, 300) } },
  /* The road flooded: after a long storm the brook comes over the road for a while; the water stands on it, the
   * travelers wade, it goes down over the next hour (the road's own water level, ground.js). */
  { id: "road-flooded", name: "The road flooded", tier: "rare", regions: ["greenmere", "applewick", "reedwater", "glimmerfen", "bramblemoor", "emberwood", "jadestep"],
    when: (w) => w.weatherPrev === "storm" || w.weather === "storm", dur: 1800, layer: "none",
    mods: { flood: (e) => 1 - Math.max(0, (e.t - 600) / 1200) } },

  /* The great fish under the ice: on a frozen pond, a shape longer than three people glides slowly beneath, dark through
   * the pale ice, its back's spots catching what light comes through; it turns at the shore and goes back down. Seen
   * through the ice as a thin medium (litCss with its share), never painted over it. */
  { id: "great-fish", name: "Great fish under the ice", tier: "legendary", regions: ["frostspire", "glimmerfen", "bramblemoor", "reedwater", "greenmere"],
    when: (w) => PW.iceCover && PW.iceCover(w.region, w.now) > 0.8, dur: 240, layer: "none",
    ice(e, P) {
      const { E, g, cols, sx, axis, LS } = P; if (cols.length < 50) return;
      if (e.wx == null) { e.a = cols[Math.floor(cols.length * 0.1)][3]; e.b = cols[Math.floor(cols.length * 0.9)][3];
        const c = cols[Math.floor(cols.length / 2)]; e.r = Math.round((c[1] + c[2]) / 2); e.wx = e.a; }
      const span = e.b - e.a, u = (e.t * 0.6 % (span * 2)) / span, along = u < 1 ? u : 2 - u, wx = e.a + along * span, face = u < 1 ? 1 : -1;
      const y = e.r, x = E.groundX(wx - sx, y), len = Math.round(PW.personAt(y) * 3), k = fade(e, 30) * 0.32;
      for (let i = 0; i < len; i++) { const q = i / len, th = Math.max(1, Math.round(3 * Math.sin(Math.PI * Math.min(1, q * 1.2)))), xx = x - face * Math.round(i - len / 2);
        g.fillStyle = PW.litCss([30, 40, 52], LS, k); g.fillRect(xx, y - Math.floor(th / 2), 1, th);
        if (i % 5 === 2 && q < 0.8) { g.fillStyle = PW.litCss([120, 140, 120], LS, k * 0.8); g.fillRect(xx, y - Math.floor(th / 2), 1, 1); } }
      const tx = x - face * Math.round(len / 2 + 1), sw = Math.round(Math.sin(e.t * 1.2) * 1.5);   // the tail, sweeping slowly
      g.fillStyle = PW.litCss([30, 40, 52], LS, k); g.fillRect(tx - face, y - 2 + sw, 1, 2); g.fillRect(tx - face * 2, y - 3 + sw, 1, 2); g.fillRect(tx - face * 2, y + sw, 1, 2);
    } },

  /* ---- Common: a paper boat down a stream - folded by someone upstream, carried down past the road on the current */
  { id: "paper-boat", gapH: 3, name: "Paper boat down a stream", tier: "common", regions: any, when: (w) => w.streamAhead != null && warm(3)(w) && w.hour() > 8 && w.hour() < 19, dur: 90, layer: "road",
    init(e, E) { e.sx = E.world.streamAhead; const a = E.world.arcs, pc = E.world.piece; e.player = !!(pc && pc.kind === "boat" && pc.player); if (!a.paperBoat) a.paperBoat = { at: E.world.now, region: E.world.region }; },
    draw(e, E, LS) {
      if (!e.path) {   // the stream's cells near its crossing, row by row: its middle at each row, far to near
        const rows = new Map(), CW = PW.CHUNK_W || 256, w = E.world;
        for (let k = Math.floor((e.sx - 120) / CW); k <= Math.floor((e.sx + 120) / CW); k++) { const c = E.chunks.get(E.key(w.scene, "ground", k)); if (!c || !c.water) continue;
          for (let j = 0; j < c.water.length; j += 2) { const wx = k * CW + c.water[j]; if (Math.abs(wx - e.sx) > 120) continue;
            const r = c.water[j + 1], q = rows.get(r) || [0, 0]; q[0] += wx; q[1]++; rows.set(r, q); } }
        e.path = [...rows.entries()].sort((p, q) => p[0] - q[0]).map(([r, [s, n]]) => [s / n, r]);
        // (one the travelers set going themselves: put in where they stand at the road's edge and carried on toward the eye -
        // from the stream's far end it was a speck a long way off)
        if (e.player) { const k = e.path.findIndex(([, r]) => r >= VERGE_Y - 2); if (k > 0 && e.path.length - k >= 4) e.path = e.path.slice(k); }
        if (e.path.length < 4) return false;
      }
      const p = Math.min(e.path.length - 1, e.t * 0.12 * e.path.length / 10), i = Math.floor(p), [wx, r] = e.path[i];
      const sx = E.groundX(wx - E.world.camX, r);
      blitProp(E, "paperboat", sx, r, LS, { shadow: false });   // (carried down the stream's own line by its current; on water, which shows its mirror and takes no clean shadow, so none is laid)
      return sx > -10 && i < e.path.length - 1;
    } },
  /* ---- Stories (each moves its own state on: w.arcs) */
  /* The paper boat met again: days later, somewhere else, a child holding a paper boat just like it, dried out. */
  { id: "paper-boat-again", name: "The paper boat met again", tier: "arc", regions: any, dur: 300, layer: "road",
    when: (w) => { const b = w.arcs.paperBoat; return b && !b.met && w.now - b.at > 2 * 86400e3 && w.region !== b.region && day(w) && !w.piece; },
    init(e, E) { E.world.arcs.paperBoat.met = true; e.x = ahead(E, 40, VERGE_Y); },
    draw(e, E, LS) { return fixed(E, e, "story-boatagain", VERGE_Y, LS); } },
  /* A nest through the weeks: in spring a pair building in a hawthorn by the road; met again a couple of days on,
   * sitting; then gapes; then fledglings on the rim; then the empty nest. Starts again the next spring. */
  { id: "nest", name: "A nest through the weeks", tier: "arc", regions: FARMS.concat(["deepwood", "tidewatch"]), dur: 400, layer: "back",
    when: (w) => { const n = w.arcs.nest, yr = new Date(w.now).getFullYear(); if (!day(w) || w.piece || wetSky(w.weather)) return false;
      if (!n || n.year !== yr) return breeding(w); return n.stage < 4 && w.now - n.at > 1.5 * 86400e3; },
    init(e, E) { const w = E.world, yr = new Date(w.now).getFullYear(), a = w.arcs; if (!a.nest || a.nest.year !== yr) a.nest = { year: yr, stage: -1, at: 0 };
      a.nest.stage++; a.nest.at = w.now; e.stage = a.nest.stage; e.x = EV.startBack(E, 40); },
    draw(e, E, LS) { const x = EV.backX(E, e); blitProp(E, "story-nest" + e.stage, x, BACK_Y, LS); return x > -40; } },
  /* A bridge built over a week: met about once a day, the footbridge over a beck goes up - timber stacked, beams across,
   * the deck laid, the rail on, ribbons on the day it opens; then it stands (the last stage stays in the world). */
  { id: "bridge-build", name: "A bridge built over a week", tier: "arc", regions: ["greenmere", "applewick", "bramblemoor", "reedwater", "emberwood", "glimmerfen"], dur: 400, layer: "back",
    when: (w) => { const b = w.arcs.bridge; if (!day(w) || w.piece) return false; if (!b) return !w.arcs.bridgeDone; return b.stage < 4 && w.now - b.at > 20 * 3600e3 && w.region === b.region; },
    init(e, E) { const a = E.world.arcs; if (!a.bridge) a.bridge = { stage: -1, at: 0, region: E.world.region }; a.bridge.stage++; a.bridge.at = E.world.now;
      e.stage = a.bridge.stage; if (e.stage >= 4) { a.bridgeDone = E.world.now; delete a.bridge; } e.x = EV.startBack(E, 40); },
    draw(e, E, LS) { const x = EV.backX(E, e); blitProp(E, "story-bridge" + e.stage, x, BACK_Y, LS);   // (on its own bit of verge: props.js blitProp, as everything on the near line)
      if (e.stage < 4 && e.t < e.dur) { const f = Math.floor(e.t * 2) % 2; E.g.fillStyle = PW.litCss([80, 96, 120], LS);
        E.g.fillRect(Math.round(x) - 10 + f, BACK_Y - 18, 2, 6); }   // someone at work on it
      return x > -40; } },
  /* A field through the year: the same field, met about once a week in farm country, in its month's state. */
  { id: "year-field", name: "A field through the year", tier: "arc", regions: FARMS, dur: 400, layer: "back",
    when: (w) => { const f = w.arcs.field; return day(w) && !w.piece && !(PW.inTown && PW.inTown(w)) && (!f || w.now - f.at > 5 * 86400e3); },
    init(e, E) { const w = E.world; w.arcs.field = { at: w.now }; e.m = new Date(w.now).getMonth();
      e.snow = !!PW.seasonReg(w.region, w.scene[1]).snow || !!(E.life && E.life.snow > 0.5); e.x = EV.startBack(E, 70); },
    draw(e, E, LS) { const x = EV.backX(E, e); blitProp(E, "story-field" + e.m + (e.snow ? "s" : ""), x, BACK_Y, LS); return x > -70; } },
  /* The lost dog: a dog comes out of the verge and goes along with the travelers for a while (stopping to sniff, catching
   * up); hours later, in another place, it is home - sitting with a child on a doorstep as they pass. */
  { id: "lost-dog", name: "The lost dog", tier: "arc", regions: any, dur: 600, layer: "road",
    when: (w) => { const d = w.arcs.lostDog; return day(w) && !w.piece && !wetSky(w.weather) && (!d || (d.home && w.now - d.home > 60 * 86400e3)); },
    init(e, E) { const w = E.world; w.arcs.lostDog = { at: w.now, region: w.region }; e.x = ahead(E, 20, FEET_Y); e.join = -1; },
    draw(e, E, LS) {
      const w = E.world, lead = w.lead, dt = E.dtLast ?? 1 / 30; if (!lead) return true;
      const leaving = e.t > e.dur - 40, target = leaving ? e.x + 40 : lead.x - 16 + Math.sin(e.t * 0.2) * 6;
      if (e.join < 0 && Math.abs(lead.x - e.x) < 30) e.join = e.t;
      if (e.join >= 0) { const sniff = !leaving && Math.sin(e.t * 0.13) > 0.8; if (!sniff) e.x += Math.max(-30, Math.min(30, (target - e.x) * 0.8)) * dt; }
      const sx = E.groundX(e.x - w.camX, FEET_Y), go = Math.abs(e.x - (e.was ?? e.x)) > 0.01; e.was = e.x;
      blitProp(E, "collie@" + (go ? PW.beastStep(e.x, 8) : e.join < 0 ? 0 : 1), sx, FEET_Y, LS, { flip: target < e.x });
      return !leaving || sx > -20 && sx < W + 20;
    } },
  { id: "lost-dog-home", name: "The lost dog, home", tier: "arc", regions: any, dur: 300, layer: "back",
    when: (w) => { const d = w.arcs.lostDog; return d && !d.home && w.now - d.at > 3 * 3600e3 && w.region !== d.region && day(w) && !w.piece; },
    init(e, E) { E.world.arcs.lostDog.home = E.world.now; e.x = EV.startBack(E, 40); },
    draw(e, E, LS) { const x = EV.backX(E, e); blitProp(E, "story-doghome", x, BACK_Y, LS); return x > -40; } },

  /* ---- Rustfield's own */
  /* The handcar: two of the line's keepers pumping a trolley along the far rail of the old line, past the travelers,
   * the handle see-sawing; a wave as they go by (the old line is kept: the signals are theirs). */
  { id: "handcar", variants: 2, name: "Handcar on the old line", tier: "uncommon", regions: ["rustfield"], when: (w) => day(w) && !wetSky(w.weather), dur: 120, layer: "road",
    init(e, E) { e.x = ahead(E, 40, RAIL_Y); },
    draw(e, E, LS) { e.x -= 9 * (E.dtLast ?? 1 / 30); return fixed(E, e, "handcar", RAIL_Y, LS); } },
  /* Storks on a thermal: on a warm still noon the storks from the stacks rise in a slow spiral over the works, white and
   * black, a turn every half minute, drifting downwind, until they are specks. */
  { id: "stork-thermal", name: "Storks on a thermal", tier: "uncommon", regions: ["rustfield"], when: (w) => midday(w) && warm(16)(w) && w.weather === "clear", dur: 240, layer: "sky",
    init(e) { const r = new Rng(e.seed); e.cx = r.uniform(W * 0.3, W * 0.7); e.b = Array.from({ length: 6 }, (_, k) => [k * 1.05 + r.uniform(0, 0.4), r.uniform(10, 22)]); },
    draw(e, E, LS) {
      // (soaring in the thermal's column: it rises and drifts downwind, they wheel in it - boids kept to the column, which
      // moves; no wingbeats, they ride it)
      e.cx += (E.dtLast ?? 0) * (E.life ? E.life.driftAt(e.cx,.12) : 0);
      const g = E.g, cx = e.cx, base = HORIZON_Y - 20 - e.t * 0.3, k = fade(e, 20, 40);
      const F = PW.flockOn(e, "storks", e.b.length, [cx, base], { p: 0.12, rx: 22, ry: 7, speed: 7, sep: 6, view: 20, ali: 0.2, coh: 0.1 }, E);
      for (const b of F.birds) { const x = Math.round(b.x), y = Math.round(b.y);
        g.fillStyle = PW.litCss([240, 238, 232], LS); g.fillRect(x - 1, y, 3, 1); g.fillStyle = PW.litCss([40, 36, 40], LS); g.fillRect(x - 3, y, 2, 1);
        g.fillRect(x + 2, y, 2, 1);   // white body, black flight feathers
      }
    } },
  /* ---- Cinderveil's own */
  /* The crystals ringing: a gust goes down the country and the crystals answer it in turn - a wave of small glints
   * running across with the wind, each a pixel of its own light on a crystal (what the G-buffer says is a clear, smooth solid). */
  { id: "crystal-chime", name: "The crystals ringing", tier: "uncommon", regions: ["cinderveil"], when: (w) => w.wind > 10, dur: 30, layer: "fx",
    draw(e, E) {
      const q = E.gbAsk(); if (!q) return;
      const band = Math.round(W - (e.t / e.dur) * (W + 60));
      for (let y = 40; y < G0 + 30; y++) for (let x = Math.max(0, band); x < Math.min(W, band + 24); x++) {
        const M = PW.material(q.m(y * W + x)); if (M.state !== "solid" || M.opacity >= 1 || M.gloss < 0.6) continue;   // a clear, smooth solid: ice, a crystal, a gem, a shard
        if (PW.hash01(x * 131 + y, Math.floor(e.t * 3)) > 0.06) continue;
        E.emit(x, y, 1, 1, [250, 236, 255], 0.9 * Math.min(1, (band + 24 - x) / 10));
      }
    } },
  /* A crystal blooming at night: a lone amethyst by the road fills slowly with its own light over a few minutes, lights
   * the verge round it, and slowly goes out again (speed versus degree: a swell, never a flash). */
  { id: "night-crystal", name: "A crystal blooming", tier: "rare", regions: ["cinderveil"], when: night, dur: 300, layer: "road",
    init(e, E) { e.x = ahead(E, 30, VERGE_Y); },
    draw(e, E, LS) {
      const ok = fixed(E, e, "night-crystal", VERGE_Y, LS), sx = E.groundX(e.x - E.world.camX, VERGE_Y), k = Math.sin(Math.PI * Math.min(1, e.t / e.dur));
      E.emit(Math.round(sx) - 1, VERGE_Y - 12, 3, 8, [200, 160, 255], 0.8 * k);
      return ok;
    } },

);
})(typeof self !== "undefined" ? self : this);
