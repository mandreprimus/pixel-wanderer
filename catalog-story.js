/* Pixel Wanderer catalog: consequences. Things seen once come back changed, hours or days later and
 * somewhere else down the road, so the world seems to go on while you are not looking:
 *
 *   a storm brings a tree down by the road; next time the woodcutter is sawing it up; then there is
 *     only a stump and a stack of logs
 *   the painter's finished picture (catalog-life.js) turns up pinned to a board in a later town
 *   the courier who ran past (events.js) has delivered: someone at a cottage door reading a letter
 *   the stranger (catalog-life.js) camps a little nearer each day you meet: a spark on the far
 *     hills, then a fire on the middle slopes, then a fire just behind the road
 *   the season's chapters: bunting goes up in the last days of a season; on its first night the new
 *     season is welcomed with lanterns and fireworks (catalog-places.js)
 *
 * Each is an "arc" entry: it starts as soon as its state says it may, and moves its own state on. */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, G0, EV, prop, blitProp, npcOnto, mul } = PW;
const { day, fade, backX, startBack, ahead, fixed } = EV;
const any = null;
const BACK_Y = G0 + 1, VERGE_Y = Math.floor(H * 0.83), HOUR = 3600e3, DAY = 24 * HOUR;
const WOODED = ["deepwood", "greenmere", "emberwood", "bramblemoor", "applewick", "reedwater", "glimmerfen", "mycelium", "jadestep", "frostspire"];

/* ---- the fallen tree, in three states, drawn in the region's own bark and leaves */
function fallenProp(stage, region, season) {
  const id = `fallen${stage}|${region}|${season}`, R = PW.seasonReg(region, season);
  const bark = region === "emberwood" ? [86, 52, 44] : region === "frostspire" ? [70, 60, 58] : [104, 78, 58];
  const lk = PW.parseLand ? PW.parseLand(season).ph : null, fol = R.fol || [R.mid], bare = (lk ? lk.fall > 0.5 : season === "winter") || !!R.snow, earth = mul(R.dirt || [120, 96, 70], 0.75);
  const wood = [214, 182, 132], ring = [176, 140, 96];
  prop(id, 76, 26, (L) => {
    const gy = 25;
    if (stage < 2) {
      // the root plate, torn up on end, with the hole beside it
      PW.blob(L, 9, gy - 8, 6, 8, earth, { seed: 3, rough: 0.6 });
      for (const [dx, dy] of [[-5, 2], [-3, -6], [4, -5], [5, 3], [0, 7]]) L.line(9, gy - 8, 9 + dx * 1.6, gy - 8 + dy * 1.3, mul(bark, 0.8));
      L.rect(1, gy - 1, 18, gy + 1, mul(earth, 0.7));
    } else {
      // the stump, sawn flat, rings showing
      L.rect(6, gy - 6, 15, gy + 1, bark); L.rect(6, gy - 6, 8, gy + 1, mul(bark, 1.15));
      L.rect(6, gy - 7, 15, gy - 5, wood); L.px(10, gy - 6, ring); L.px(11, gy - 6, ring);
      for (const dx of [4, 16]) L.line(dx, gy, dx + (dx < 10 ? 2 : -2), gy - 3, mul(bark, 0.8));   // root flare
    }
    if (stage === 0) {
      // the trunk lying along the verge, lit along its top, with the crown spread at the far end
      PW.limb(L, 13, gy - 6, 54, gy - 4, 5, bark, 1);
      for (const [x, ex, ey] of [[30, 34, gy - 14], [40, 46, gy - 13], [48, 52, gy - 15], [44, 40, gy - 11]]) PW.limb(L, x, gy - 6, ex, ey, 2, bark, 1);
      if (bare) for (const [x, y] of [[58, gy - 12], [64, gy - 8], [54, gy - 16], [68, gy - 4]]) L.line(52, gy - 5, x, y, mul(bark, 0.9));
      else for (let k = 0; k < 7; k++) PW.blob(L, 50 + (k % 4) * 6, gy - 5 - (k > 3 ? 7 : 2) - (k % 2) * 3, 6, 4, fol[k % fol.length], { seed: 40 + k });
    } else if (stage === 1) {
      // sawn into rounds, the crown cut and piled for burning
      for (const [x0, x1] of [[14, 26], [29, 40], [43, 52]]) { L.rect(x0, gy - 8, x1, gy - 2, bark); L.rect(x0, gy - 8, x1, gy - 7, mul(bark, 1.2)); L.rect(x1 - 1, gy - 8, x1, gy - 2, wood); }
      for (let k = 0; k < 14; k++) L.line(56 + (k * 5) % 16, gy, 58 + (k * 7) % 16, gy - 3 - (k % 4), bare ? mul(bark, 0.9) : (k % 3 ? mul(fol[k % fol.length], 0.7) : mul(bark, 0.9)));
    } else {
      // the logs stacked to season, end grain out
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4 - r; c++) {
        const cx = 26 + c * 5 + r * 2.5, cy = gy - 2 - r * 4;
        L.rect(cx - 2, cy - 2, cx + 2, cy + 2, wood); L.px(cx, cy, ring); L.px(cx - 2, cy - 2, mul(bark, 0.9)); L.px(cx + 1, cy + 1, ring);
      }
      L.line(48, gy, 60, gy - 1, mul(bark, 0.8)); L.rect(52, gy - 2, 58, gy, [190, 170, 140]);   // a chopping block and chips
    }
  });
  return id;
}
prop("story-sawyer0", 14, 22, (L) => npcOnto(L, "woodcutter", 7, 21, { pose: "stand" }));

const fallenTree = { id: "fallen-tree", name: "The storm's fallen tree", tier: "arc", regions: WOODED, dur: 400, layer: "road",
  // stage 0 comes within two days of a storm; each later stage needs an hour and a half since the last
  when: (w) => {
    const f = w.arcs.fallen, a = w.arcs;
    if (!day(w) || w.piece || ["storm", "rain"].includes(w.weather)) return false;
    if (!f) return a.stormAt && w.now - a.stormAt < 2 * DAY && w.now - a.stormAt > 20 * 60e3 && a.stormAt !== a.fallenFrom;
    return w.now - f.at > 1.5 * HOUR;
  },
  init(e, E) {
    const w = E.world, a = w.arcs;
    if (!a.fallen) { a.fallen = { stage: 0, at: w.now }; a.fallenFrom = a.stormAt; }
    else { a.fallen.stage++; a.fallen.at = w.now; }
    e.stage = a.fallen.stage; e.x = ahead(E, 60);
    e.id = fallenProp(e.stage, w.region, w.scene[1]);
    if (e.stage >= 2) delete a.fallen;                    // the story is told
  },
  draw(e, E, LS) {
    const ok = fixed(E, e, e.id, VERGE_Y, LS);
    if (e.stage === 1) {                                  // the woodcutter at the saw, a rhythm of strokes
      const sx = E.groundX(e.x - E.world.camX, VERGE_Y), stroke = Math.sin(E.t * 4.5) * 3, g = E.g;
      blitProp(E, "story-sawyer0", sx + 6, VERGE_Y, LS);
      g.fillStyle = PW.litCss([170, 172, 180], LS); g.fillRect(E.snap(sx + 3 + stroke), VERGE_Y - 9, 8, 1);   // the saw blade, back and forth
      if (Math.sin(E.t * 4.5) > 0.9) { g.fillStyle = PW.litCss([226, 200, 150], LS); g.fillRect(E.snap(sx + 8), VERGE_Y - 5 + (E.t * 9 % 4), 1, 1); }   // sawdust
    }
    return ok;
  } };

/* ---- the painter's finished picture, pinned up in a later town */
function picture(g, E, x0, y0, home, season, LS) {        // 10 x 7, framed: the painter's own composition
  const R = PW.seasonReg(home, season), c = (rgb) => PW.litCss(rgb, LS), land = R.grass || [120, 160, 90], fol = (R.fol && R.fol[0]) || mul(land, 0.8);
  g.fillStyle = c([196, 156, 80]); g.fillRect(x0 - 1, y0 - 1, 12, 9);
  g.fillStyle = c(R.sky[0]); g.fillRect(x0, y0, 10, 2); g.fillStyle = c(R.sky[1]); g.fillRect(x0, y0 + 2, 10, 2);
  g.fillStyle = c(land); g.fillRect(x0, y0 + 4, 10, 3); g.fillStyle = c(mul(land, 0.8)); g.fillRect(x0, y0 + 6, 10, 1);
  g.fillStyle = c(fol); g.fillRect(x0 + 1, y0 + 2, 2, 2); g.fillRect(x0 + 6, y0 + 3, 3, 1);
  g.fillStyle = c([252, 232, 160]); g.fillRect(x0 + 7, y0, 2, 1);
}
prop("story-gallery", 76, 46, (L) => {
  PW.house(L, 2, 45, 38, { seed: 11, kind: "tile", style: "timber" });
  const post = [110, 84, 60], board = [150, 118, 84];
  L.rect(48, 26, 50, 46, post); L.rect(64, 26, 66, 46, post);              // a notice board on two posts
  L.rect(46, 24, 68, 36, board); L.rect(46, 24, 68, 25, mul(board, 1.2)); L.rect(45, 23, 69, 24, mul(post, 0.9));
  for (const [x, y] of [[48, 27], [61, 31], [49, 33]]) L.rect(x, y, x + 3, y + 2, [236, 230, 214]);   // other notices
  npcOnto(L, "child", 72, 45, { flip: true });                            // someone stopped to look
});
const paintingHung = { id: "painting-hung", name: "The painter's picture, hung in a town", tier: "arc", regions: any, dur: 900, layer: "back",
  when: (w) => { const h = w.arcs.hang; return h && !h.shown && w.now - h.at > 6 * HOUR && w.region !== h.home && (day(w) || w.hour() < 22) && !w.piece; },
  init(e, E) { const w = E.world, h = w.arcs.hang || { home: w.rhythm.home(w), season: w.season }; h.shown = true; e.home = h.home; e.season = h.season; e.x = startBack(E, 80); },
  draw(e, E, LS) {
    const x = backX(E, e);
    blitProp(E, "story-gallery", x, BACK_Y, LS);
    picture(E.g, E, Math.round(x - 38 + 52), BACK_Y - 46 + 1 + 26, e.home, e.season, LS);
    if (LS.night > 0.25) E.light([x - 38 + 20, BACK_Y - 10, [1.0, 0.8, 0.45], 12, 0.8]);
    return x > -80;
  } };

/* ---- the letter the courier was carrying */
prop("story-letter", 60, 42, (L) => {
  PW.house(L, 2, 41, 34, { seed: 23, kind: "thatch", style: "plaster" });
  npcOnto(L, "tealady", 44, 41);
  L.rect(46, 30, 49, 33, [246, 244, 236]); L.px(47, 31, [150, 150, 170]); L.px(48, 32, [150, 150, 170]);   // the letter, held up, written on
  L.rect(50, 39, 53, 41, [226, 214, 190]);                                // its envelope, dropped at the step
});
const letterRead = { id: "letter-read", name: "A letter arrives", tier: "arc", regions: any, dur: 900, layer: "back",
  when: (w) => { const l = w.arcs.letter; return l && w.now - l.at > 40 * 60e3 && w.region !== l.region && w.hour() > 7 && w.hour() < 21 && !w.piece; },
  init(e, E) { delete E.world.arcs.letter; e.x = startBack(E, 80); },
  draw(e, E, LS) {
    const x = backX(E, e);
    blitProp(E, "story-letter", x, BACK_Y, LS);
    if (LS.night > 0.25) E.light([x - 12, BACK_Y - 10, [1.0, 0.8, 0.45], 12, 0.8]);
    return x > -70;
  } };

/* ---- the stranger's camp, nearer each day you have met: far hills, middle slopes, behind the road */
prop("story-stranger-sit", 16, 18, (L) => npcOnto(L, "stranger", 8, 17, { pose: "sit" }));
// one fire, drawn in the layer it stands in: the far hills and middle slopes, or just behind the road
const fireWhen = (near) => (w) => { const a = w.arcs, n = Math.min(3, a.strangerDays || 0);
  return n >= 1 && (n === 3) === near && a.fireDay !== PW.dayOrdinal(w.now) && w.night && !["rain", "storm", "snow"].includes(w.weather); };
const STRANGER_FIRE = [[255, 240, 190], [255, 196, 100], [240, 130, 50], [190, 74, 36]];   // (air.js Flame: hottest first)
const strangerFire = (near) => ({ id: near ? "stranger-fire-near" : "stranger-fire", name: "The stranger's campfire", tier: "arc", regions: any, dur: 1200, layer: near ? "back" : "far",
  when: fireWhen(near),
  init(e, E) {
    const w = E.world, a = w.arcs; a.fireDay = PW.dayOrdinal(w.now);
    e.n = near ? 3 : Math.max(1, Math.min(2, a.strangerDays || 1)); e.par = [0, 0.08, 0.25, 0.55][e.n];
    e.x = w.camX * e.par + (e.n === 1 ? W * 0.8 : W + 30);      // far off things start in view: they barely move
    e.y = [0, Math.round(H * 0.6), Math.round(H * 0.69), BACK_Y][e.n];
    e.fl = new PW.Flame([0, 0, 1, 2][e.n], [0, 4, 6, 9][e.n], STRANGER_FIRE, e.seed);   // the fire automaton (air.js), smaller the further off
  },
  draw(e, E, LS) {
    // kindled over the first seconds and let burn down at the end (the automaton's fuel), leaning with the one air; its
    // light is its heat; its smoke a thread on the air (a fire, not a window); nearer each night, the stranger beside it
    const g = E.g, x = E.snap(e.x - E.world.camX * e.par), y = e.y, k = fade(e, 6, 10), r = [0, 6, 10, 18][e.n];
    e.fl.step(E.dtLast || 1 / 30, k, E.life ? -E.life.airAt(Math.max(0, Math.min(W, x))) : 0); const heat = Math.min(1, e.fl.heat() + 0.25);
    if (x < -30 || x > W + 30) return x > -30;
    e.fl.draw(g, x, y - 1);
    if (k > 0.3) E.chimneySmoke([[x, y - 3 - [0, 3, 5, 8][e.n], 1, e.seed % 53]], 0, LS, k * (e.n === 3 ? 0.7 : 0.9));
    if (e.n === 2) { g.fillStyle = PW.litCss([20, 18, 24], LS); g.fillRect(x + 4, y - 5, 2, 5); g.fillRect(x + 4, y - 6, 1, 1); }   // someone sitting by it
    if (e.n === 3) blitProp(E, "story-stranger-sit", x + 10, y, LS, { flip: true });
    E.light([x, y - (e.n === 3 ? 3 : 1), [1.0, 0.62, 0.3], e.n === 3 ? 26 : r, k * heat]);
    return x > -30;
  } });

/* ---- the season's last days: bunting going up for the next one */
const BUNTING = { spring: [[250, 170, 190], [250, 250, 240], [140, 210, 120]], summer: [[250, 210, 80], [220, 70, 60], [80, 140, 220]],
  autumn: [[240, 140, 50], [200, 70, 50], [230, 190, 80]], winter: [[245, 248, 255], [120, 170, 230], [190, 200, 220]] };
const NEXT = { spring: "summer", summer: "autumn", autumn: "winter", winter: "spring" };
const bunting = { id: "bunting", name: "Bunting up for the new season", tier: "calendar", regions: any, dur: 3600, layer: "back",
  when: (w) => w.seasonLeft > 0 && w.seasonLeft < 2 && w.hour() > 7 && w.hour() < 20 && !["storm"].includes(w.weather) && !["saltglass", "cinderveil"].includes(w.region),
  draw(e, E, LS) {
    const w = E.world, g = E.g, sp = 72, off = -w.camX * 0.55, i0 = Math.floor(-off / sp) - 1, cols = BUNTING[NEXT[w.season]] || BUNTING.summer;
    // put up over its first minutes, a pennant at a time along each string, and taken down at the end (nothing appears or
    // fades); each pennant blown by the one air where it hangs, a gust passing along the string
    const k = fade(e, 120, 120);
    for (let i = i0; i < i0 + W / sp + 3; i++) {
      if (PW.hash01(i, 811) < 0.35) continue;             // not every span: here and there along the way
      const x0 = E.snap(i * sp + off), y0 = BACK_Y - 24;
      g.fillStyle = PW.litCss([96, 74, 58], LS); g.fillRect(x0, y0, 1, 24); g.fillRect(x0 + sp, y0, 1, 24);
      for (let j = 1; j < 18; j++) {
        const t = j / 18, x = x0 + t * sp, sag = Math.sin(Math.PI * t) * 7, y = Math.round(y0 + 1 + sag);
        g.fillStyle = PW.litCss([70, 60, 54], LS); g.fillRect(E.snap(x), y - 1, 1, 1);
        if (t > k) continue;                             // (not up yet)
        const ax = E.life ? E.life.airAt(Math.max(0, Math.min(W, x))) : 4, gu = E.life ? E.life.gustAt(Math.max(0, Math.min(W, x))) : 0;
        const flap = -ax * 0.2 * (0.7 + 0.3 * gu * Math.sin(E.t * 5 + j * 1.7 + i)), tip = Math.round(flap);   // a pennant, its tip blown downwind
        g.fillStyle = PW.litCss(cols[(((i + j) % cols.length) + cols.length) % cols.length], LS);
        const sx = E.snap(x) - 1; g.fillRect(sx, y, 3, 1); g.fillRect(sx + Math.round(flap / 2), y + 1, 2, 1); g.fillRect(sx + 1 + tip, y + 2, 1, 1);
      }
    }
    return true;
  } };

PW.CATALOG.push(fallenTree, paintingHung, letterRead, strangerFire(false), strangerFire(true), bunting);
PW.STORY = { NEXT };
})(typeof self !== "undefined" ? self : this);
