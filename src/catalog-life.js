/* Pixel Wanderer catalog: creatures, and the people met on the road. See events.js for how an
 * entry works, props.js for prop() and person(). */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, HORIZON, G0, HW, HH, Rng, EV, prop, blitProp, person, npcOnto, mul } = PW;
const { day, night, dusk, dawn, is, season, warm, cold, snowLies, blooming, inLeaf, turning, insects, breeding, migrating, all, windy, walker, FEET_Y, fade, midday, fixed, ahead, backX, startBack, SET_Y } = EV;
const any = null;
const BACK_Y = G0 + 1;                        // standing on the near layer's ground line (feet at +3 sank into the ground layer drawn after)                       // the foot of things standing just behind the road
const VERGE_Y = Math.floor(H * 0.83);        // the far edge of the path
const WATER_Y = G0 - 3;                      // where a boat lies on the open water beyond the bank

/* Something standing still in the world: e.x is its world x (ground parallax); false once passed. */
/* A thing at the near layer's depth (moves at 0.55 of the road). */

/* ---- the props */
prop("dragon-rider", 80, 40, (L) => {
  PW.drawDragon(L, 44, 30, 0.95, "down", [90, 70, 64]);
  npcOnto(L, "hermit", 14, 39, { pose: "sit" });
});
prop("turtle", 120, 44, (L) => {
  // a shell of plates, each a little dome lit on its upper right, under a coat of moss and saplings
  const shell = [92, 128, 78];
  for (let x = 0; x < 100; x++) {
    const th = Math.sqrt(Math.max(0, 1 - ((x - 50) / 50) ** 2)) * 30;
    for (let y = Math.round(40 - th); y < 40; y++) {
      const px = Math.floor((x + (Math.floor(y / 8) % 2) * 6) / 12), py = Math.floor(y / 8);
      const lx = ((x + (Math.floor(y / 8) % 2) * 6) % 12) / 12, ly = (y % 8) / 8, edge = lx < 0.1 || ly > 0.86;
      const k = edge ? 0.66 : lx > 0.55 && ly < 0.45 ? 1.18 : lx < 0.3 || ly > 0.6 ? 0.86 : 1;
      L.put(y * 120 + x + 4, PW.mul(PW.hash01(px * 7 + py, 66) > 0.5 ? shell : PW.mul(shell, 0.92), y > 34 ? k * 0.8 : k));
    }
  }
  for (let r = 0; r < 9; r++) for (let dx = 0; dx < 13; dx++) { const f = dx / 12; L.px(104 + dx, 29 + r, PW.mul([116, 124, 94], r > 6 ? 0.72 : f > 0.5 && r < 4 ? 1.14 : 1)); }   // the old head
  L.px(113, 32, [20, 20, 20]); L.px(114, 32, [220, 220, 200]);
  for (const lx of [16, 80]) { L.rect(lx, 38, lx + 10, 44, [100, 110, 84]); L.rect(lx + 8, 38, lx + 10, 44, [124, 134, 104]); }
  for (let k = 0; k < 7; k++) PW.blob(L, 18 + k * 13, 13 + (k % 2) * 4, 5, 3, [74, 136, 62], { seed: k });
  for (const [tx, h] of [[34, 10], [62, 14]]) { PW.limb(L, tx, 14, tx, 14 - h, 2, [96, 72, 54], 1); PW.blob(L, tx, 14 - h - 4, 6, 5, [96, 156, 76], { seed: tx }); }
});
prop("ghost", 16, 20, (L) => npcOnto(L, "ghost", 8, 19), false);
prop("stranger", 16, 20, (L) => npcOnto(L, "stranger", 8, 19));
for (let f = 0; f < 2; f++) {
  prop("dancer" + f, 14, 18, (L) => npcOnto(L, "dancer", 7, 17, { pose: "walk", frame: f * 3, flip: !!f }));
  prop("child" + f, 10, 14, (L) => npcOnto(L, "child", 5, 13, { pose: f ? "walk" : "stand", frame: 3 }));   // standing, and leaning back on the line
}

/* The painter's picture on its canvas (12 x 9 with its frame), as far as it is done: stage 1 the sky, 2 the land, 3 trees, 4 the sun, 5 framed
 * (frame: "bars" along the top and foot, "full" all round). Painted once, in paper and a wood frame. */
PW.paintedPicture = (R, stage, frame) => (L) => { const land = R.grass || [120, 160, 90], fol = (R.fol && R.fol[0]) || mul(land, 0.8), gold = [196, 156, 80];
  if (stage >= 5 && frame === "full") L.panel("wood", 0, () => L.rect(0, 0, 12, 9, gold));
  L.panel("paper", 0, () => { L.rect(1, 1, 11, 3, R.sky[0]); L.rect(1, 3, 11, 5, R.sky[1]);
    if (stage >= 2) { L.rect(1, 5, 11, 8, land); L.rect(1, 7, 11, 8, mul(land, 0.8)); }
    if (stage >= 3) { L.rect(2, 3, 4, 5, fol); L.rect(7, 4, 10, 5, fol); L.px(3, 5, mul(fol, 0.7)); }
    if (stage >= 4) L.rect(8, 1, 10, 2, [252, 232, 160]); });
  if (stage >= 5 && frame === "bars") L.panel("wood", 0, () => { L.rect(0, 0, 12, 1, gold); L.rect(0, 8, 12, 9, gold); }); };
PW.CATALOG.push(
  /* ---- creatures */
  { id: "hawk", gapH: 3, name: "Hawk", tier: "common", regions: ["skyreach", "saltglass"], when: day, dur: 120, layer: "fx",
    init(e) { const r = new Rng(e.seed); e.cx = r.uniform(200, 760); e.cy = r.uniform(70, 160); },
    draw(e, E, LS) {   // it comes in on the wind from off the right, circles, and goes off over the left (nothing appears)
      const g = E.g, a = E.t * 0.6, k = fade(e, 10), x = e.cx + Math.cos(a) * 60 + (e.t < 10 ? (1 - k) * (HW - e.cx + 160) : -(1 - k) * (e.cx + 160)), y = e.cy + Math.sin(a) * 16, f = Math.sin(E.t * 3) > 0.7 ? 3 : 0;
      const bx = Math.round(x / 2), by = Math.round(y / 2);   // a hawk in art pixels: body, and wings up or level (the fx layer is 960-space: x, y in half pixels)
      PW.drawn(E, "hawk|" + (f ? 1 : 0), 9, 4, bx + 0.5, by + 1, LS, (L) => L.material("feather", () => L.faced((xx, yy) => [(xx + 0.5 - 4.5) / 4.5 * 0.5, yy < 2 ? -0.5 : 0.1], () => {
        const px = (dx, dy) => L.rect(dx + 4, dy + 2, dx + 5, dy + 3, [50, 40, 40]);
        px(0, 1); px(-1, 0); px(1, 0); for (const d of [2, 3, 4]) { px(-d, f ? -Math.floor(d / 2) : 0); px(d, f ? -Math.floor(d / 2) : 0); } })), { up: true, ground: 0 });
    } },
  { id: "dragonflies", variants: 3, name: "Hawk-sized dragonflies", tier: "uncommon", regions: ["glimmerfen"], when: all(day, warm(18), (w) => !["rain", "storm"].includes(w.weather)), dur: 90, layer: "fx",
    // two weaving about; one that hovers, then darts to a new spot; or a pair flying joined, a third chasing them
    init(e) { e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      const g = E.g;
      for (let k = 0; k < (e.v === 1 ? 1 : e.v === 2 ? 3 : 2); k++) {
        let t = E.t * 0.7 + k * 3, x = HW * (0.3 + 0.4 * ((Math.sin(t * 0.5) + 1) / 2)) + Math.sin(t * 3) * 30, y = HH * 0.6 + Math.sin(t * 1.7) * 30;
        if (e.v === 1) { const slot = Math.floor(E.t / 3), u = Math.min(1, ((E.t / 3) % 1) * 6), p0 = [PW.hash01(slot, 61), PW.hash01(slot, 62)], p1 = [PW.hash01(slot + 1, 61), PW.hash01(slot + 1, 62)];
          const q = u < 1 ? u : 1; x = HW * (0.2 + 0.6 * (p0[0] + (p1[0] - p0[0]) * q)); y = HH * (0.45 + 0.25 * (p0[1] + (p1[1] - p0[1]) * q)) + Math.sin(E.t * 5) * 2; }
        if (e.v === 2) { const lead = E.t * 0.7;
          x = HW * (0.3 + 0.4 * ((Math.sin(lead * 0.5) + 1) / 2)) + Math.sin(lead * 3) * 30 + (k === 1 ? 16 : k === 2 ? -60 + Math.sin(E.t * 2) * 20 : 0);
          y = HH * 0.6 + Math.sin(lead * 1.7) * 30 + (k === 2 ? 14 : 0); }
        const hue = (k * 120 + 150 + Math.sin(E.t * 0.3 + k) * 12) % 360;   // each its own colour, shifting only a little, slowly (speed <-> degree)
        const hq = Math.round(hue / 6) * 6;   // (its colour in steps of six degrees: the pictures are few)
        PW.drawn(E, "dragonfly|" + hq, 7, 2, Math.round(x / 2) + 3.5, Math.round(y / 2) + 1, LS, (L) => L.material("horn", () => L.faced((xx, yy) => [0, yy ? 0.5 : -0.5], () => L.rect(0, 0, 7, 2, PW.hslRgb(hq, 0.7, 0.55)))), { up: true, ground: 0 });   // its body, its wings
        g.fillStyle = PW.litCss(PW.hslRgb(hue + 60, 0.8, 0.85), LS, 0.6); const fl = Math.sin(E.t * 40) > 0 ? 4 : 2;   // a blur of glassy wings (they are seen through)
        g.fillRect(Math.round(x + 2), Math.round(y - fl), 8, fl); g.fillRect(Math.round(x + 2), Math.round(y + 3), 8, fl);
      }
    } },
  { id: "puffballs", gapH: 3, name: "Puffballs", tier: "common", regions: ["mycelium"], when: () => true, dur: 200, layer: "road",
    init(e, E) { e.x = ahead(E); e.p = []; },
    draw(e, E, LS) {
      const sx = e.x - E.world.camX, lead = E.world.lead;
      if (!e.burst && lead && Math.abs(lead.x - e.x) < 10) {
        e.burst = true;
        for (let k = 0; k < 18; k++) E.fx.amb.push({ x: sx * 2, y: (FEET_Y - 4) * 2, vx: (PW.hash01(k, 41 + Math.floor(sx)) - 0.5) * 40, vy: -PW.hash01(k, 42 + Math.floor(sx)) * 30 - 10, life: 3, col: [240, 200, 230], look: "spore", ph: k });
      }
      blitProp(E, e.burst ? "puff1" : "puff0", sx, FEET_Y - 1, LS);
      return sx > -30;
    } },
  { id: "stilt-walkers", name: "Stilt-walkers", tier: "rare", regions: ["glimmerfen"], when: dusk, dur: 300, layer: "road",
    init(e, E) { e.x = ahead(E, 60, 204); e.dist = 0; },
    draw(e, E, LS) { const v = 6 * (E.dtLast ?? 1 / 30); e.x -= v; e.dist += v; const x = E.groundX(e.x - E.world.camX, 204);
      for (let k = 0; k < 3; k++) blitProp(E, PW.gait("stilt", e.dist / 13 + k * 0.33), x + k * 21, 203 + (k % 2) * 2, LS, { flip: true });
      return x > -60; } },
  { id: "glass-deer", name: "Glass deer", tier: "rare", regions: ["frostspire"], when: all(day, is("clear")), dur: 120, layer: "road",
    init(e, E) { e.x = ahead(E); },
    draw(e, E, LS) {
      const sx = E.groundX(e.x + e.t * 5 - E.world.camX, VERGE_Y - 4), a = 0.25 + 0.2 * Math.sin(E.t * 1.5);   // stepping slowly along the verge, a stride per 10 px
      blitProp(E, "glass-deer@" + PW.beastStep(e.t * 5, 10), sx, VERGE_Y - 4, LS, { alpha: a });
      return sx > -30;
    } },
  { id: "ember-salamander", variants: 3, name: "Ember salamander", tier: "uncommon", regions: any, when: (w) => night(w) && w.piece && (w.piece.kind === "camp" || w.piece.kind === "cook"), dur: 40, layer: "ground",
    // one climbing out of the fire and back; two of them; or one that comes out and scuttles off into the grass
    init(e) { e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      const w = E.world; if (!w.piece) return false;
      if (!E.critterImgs.salamander) E.critterImgs.salamander = PW.critterFrames("salamander");
      const px = w.piece.x - w.camX, u = e.t / e.dur, up = e.v === 2 ? Math.min(1, u * 4) : Math.sin(Math.PI * u);
      const run = e.v === 2 ? Math.max(0, u - 0.25) * 160 : 0, fi = PW.beastStep((up * 10 + run) / 2, E.critterImgs.salamander.length), src = E.critterImgs.salamander[fi];   // a step per 2 px it moves
      EV.stand(E, "crit|salamander|" + fi, src, px + up * 10 + run, Math.round(FEET_Y - 6 - up * 4 + (run ? 4 : 0)) - 1, LS);
      if (e.v === 1) { const up2 = Math.sin(Math.PI * Math.max(0, u - 0.15) / 0.85); EV.stand(E, "crit|salamander|" + fi, src, px - up2 * 9, Math.round(FEET_Y - 5 - up2 * 3) - 1, LS, true); }
      E.emit(Math.round(px + up * 10 + run) - 1, FEET_Y - 9, 2, 1, [255, 128, 51], 0.6);   // the glow along its back, its own light
    } },
  { id: "sleeping-stone", name: "Sleeping stone", tier: "rare", regions: any, when: () => true, dur: 200, layer: "road",
    init(e, E) { e.x = ahead(E); },
    draw(e, E, LS) {
      const sx = E.groundX(e.x - E.world.camX, VERGE_Y), lead = E.world.lead;
      blitProp(E, "sleeping-stone", sx, VERGE_Y, LS);
      if (lead && Math.abs(lead.x - e.x) < 22) { E.g.fillStyle = PW.litCss([250, 240, 190], LS); E.g.fillRect(E.snap(sx + 1), VERGE_Y - 7, 3, 1);
        E.g.fillStyle = PW.litCss([34, 28, 30], LS); E.g.fillRect(E.snap(sx + 2), VERGE_Y - 7, 1, 1); }   // an eye opens
      return sx > -30;
    } },
  { id: "twig-sprites", variants: 3, name: "Twig sprites", tier: "uncommon", regions: ["greenmere", "emberwood"], when: day, dur: 120, layer: "road",
    // three walking in a row; one carrying a leaf over its head like a parasol; or a line of five, the smallest last
    init(e, E) { e.x = ahead(E); e.mx = 0; e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      const moving = Math.sin(E.t * 1.3) > 0.4;           // they freeze whenever they're looked at
      if (moving) e.mx += 6 * (E.dtLast ?? 1 / 30) / 2;                      // (their steps by the distance walked: feet that stay put)
      const n = e.v === 2 ? 5 : 3;
      for (let k = 0; k < n; k++) {
        const y = VERGE_Y + (k % 2) + (e.v === 2 && k === 4 ? 2 : 0), x = E.groundX(e.x - E.world.camX + k * (e.v === 2 ? 7 : 9) + e.mx, y);
        blitProp(E, "twig@" + (moving ? PW.beastStep(e.mx + k * 0.7, 6) : 0), x, y, LS);
        if (e.v === 1 && k === 1) { const g = E.g; g.fillStyle = PW.litCss([110, 160, 70], LS); g.fillRect(E.snap(x - 4), y - 13, 9, 2);
          g.fillRect(E.snap(x - 2), y - 14, 5, 1); g.fillStyle = PW.litCss([110, 80, 50], LS); g.fillRect(E.snap(x), y - 11, 1, 3); }
      }
      return E.groundX(e.x - E.world.camX, VERGE_Y) > -50;
    } },
  { id: "cloud-grazers", name: "Cloud-grazers", tier: "rare", regions: ["skyreach"], when: day, dur: 400, layer: "far",
    init(e) { const r = new Rng(e.seed); e.y = r.uniform(40, 90); },
    draw(e, E, LS) { for (let k = 0; k < 3; k++) blitProp(E, "cloud-grazer@1", -40 + e.t * 1.4 + k * 30, e.y + k * 6 + Math.sin(E.t * 0.4 + k) * 2, LS, { par: PW.PAR.skyfar }); } },
  { id: "two-headed-crow", name: "Two-headed crow", tier: "rare", regions: ["emberwood", "bramblemoor"], when: () => true, dur: 200, layer: "road",
    init(e, E) { e.x = ahead(E); },
    draw(e, E, LS) { const sx = E.groundX(e.x - E.world.camX, VERGE_Y);
      blitProp(E, "two-headed-crow@" + (Math.sin(E.t * 0.9) > 0.3 ? 1 : 0), sx, VERGE_Y, LS); return sx > -30; } },
  { id: "shadow", name: "Ownerless shadow", tier: "legendary", regions: ["glimmerfen", "emberwood"], when: dusk, dur: 40, layer: "road",
    // a traveler's shadow with nobody casting it: walking beside the lead, then drifting off on its own. A shadow is light
    // that does not arrive, so it is cast as everyone's is (shadow.js), by someone who is not there; at dusk, from where
    // the sun has just gone (a long shadow away from the west)
    draw(e, E, LS) {
      const lead = E.world.lead; if (!lead || !E.shadow) return false;
      const sx = lead.x - E.world.camX + 10 + Math.max(0, e.t - 25) * 3, feet = Math.min(H - 2, FEET_Y + Math.round(Math.max(0, e.t - 25) * 1.2));
      E.shadow.castNobody(E.groundX(sx, feet), feet, fade(e, 5, 8));
    } },
  { id: "aurora-eels", name: "Aurora eels", tier: "legendary", regions: ["frostspire"], when: (w) => "aurora" in w.events, dur: 600, layer: "fx",
    draw(e, E) {
      const g = E.g;
      for (let k = 0; k < 3; k++) {
        const x0 = ((E.t * 30 + k * 300) % (HW + 300)) - 150, y0 = 90 + k * 40;
        for (let j = 0; j < 30; j++) {                  // a trail of art pixels (2x2 here), thinning behind it
          if (j > 8 && j % 2) continue;
          const x = x0 - j * 5, y = y0 + Math.sin(E.t * 2 + j * 0.4 + k) * 8;
          E.emit(Math.round(x / 2), Math.round(y / 2), 1, 1, [150, 255, 220], 0.6 * fade(e, 30) * (1 - j / 30));   // light, not paint
        }
        E.fx.glow.draw(g, x0, y0 + Math.sin(E.t * 2 + k) * 8, 3, [150, 255, 220], 0.9);
      }
    } },
  { id: "frog-choir", name: "Frog choir", tier: "rare", regions: ["glimmerfen"], when: all(dusk, warm(11)), dur: 240, layer: "back",
    init(e, E) { e.x = startBack(E, 20); e.notes = []; },
    draw(e, E, LS) {
      if (!E.critterImgs.frog) E.critterImgs.frog = PW.critterFrames("frog");
      const x0 = backX(E, e), s = E.sprite("crit|frog|0", E.critterImgs.frog[0], LS, E.hazeOfRow(LS, BACK_Y));
      // they answer each other: a call goes down the line from frog to frog and back, one croak a beat (the singer puffs up
      // a pixel), with a rest now and then; a note rises from each croak
      const beat = Math.floor(E.t * 2.4), cyc = beat % 8, singer = PW.hash01(beat >> 3, 33) < 0.2 ? -1 : cyc < 5 ? cyc : 8 - cyc;
      for (let k = 0; k < 5; k++) E.blit(s, Math.round(x0 + k * 12), G0 - 2 - (k === singer ? 1 : 0) - s.height);
      if (beat !== e.beat) { e.beat = beat; if (singer >= 0) e.notes.push([x0 + singer * 12 + 3, G0 - 8, 0]); }
      E.g.fillStyle = PW.litCss([250, 246, 226], LS);
      for (const n of e.notes) { n[2] += (E.dtLast ?? 1 / 30) / 2; E.g.fillRect(E.snap(n[0] + Math.sin(n[2] * 3) * 2), n[1] - n[2] * 8, 1, 2);
        E.g.fillRect(E.snap(n[0] + 1 + Math.sin(n[2] * 3) * 2), n[1] - n[2] * 8 - 2, 1, 2); }
      e.notes = e.notes.filter((n) => n[2] < 2.5);
      return x0 > -80;
    } },
  { id: "moss-turtle", name: "Moss turtle", tier: "legendary", regions: ["glimmerfen", "greenmere"], when: () => true, dur: 900, layer: "back",
    init(e, E) { e.x = startBack(E, 80); },
    draw(e, E, LS) { const x = backX(E, e) + e.t * 0.6, ph = e.t * 0.6 / 20, st = Math.floor(ph * 2);   // each slow step lands with a tremor (E.quake)
      if (st !== e.st && e.st != null && x > -60 && x < W + 60) E.quake(0.4); e.st = st;
      blitProp(E, PW.gait("turtle", ph, 0.2), x, G0 + 2, LS); return x > -140; } },

  /* ---- people on the road */
  { id: "peddler", variants: 3, name: "Peddler and mule", tier: "uncommon", regions: any, when: day, dur: 90, layer: "ground",
    // three ways of carrying the wares: a mule, a handcart, or a pack taller than the peddler
    init(e, E) { e.x = ahead(E); e.dist = 0; e.kind = "peddler"; e.carry = ["mule", "cart", "pack"][new Rng(e.seed + 5).integers(3)]; },
    draw(e, E, LS) {
      const px = e.x - E.world.camX;
      if (e.carry === "pack") blitProp(E, "bigpack", px + 4, FEET_Y - 3 + (Math.floor(e.dist / 3) % 2), LS);   // on his back, bobbing with the step
      const alive = walker(E, e, LS, -10, FEET_Y + 5);
      if (e.carry === "mule") blitProp(E, PW.gait("mule", e.dist / 10), px + 16, FEET_Y + 5, LS, { flip: true });
      else if (e.carry === "cart") blitProp(E, "handcart", px + 13, FEET_Y + 5 + (Math.floor(e.dist / 5) % 2 ? 0 : -1), LS);
      const lead = E.world.lead;
      if (!e.traded && lead && Math.abs(lead.x - e.x) < 20) {        // the traveler trades, and walks on with something new on the pack
        e.traded = true; E.world.holdFor(6);
        const r = new Rng(e.seed); E.world.arcs.trinket = [[230, 80, 80], [80, 170, 230], [240, 200, 80], [160, 110, 220]][r.integers(4)];
        E.world.arcs.trinketAt = E.world.now;
      }
      return alive;
    } },
  { id: "shepherd", variants: 20, name: "Shepherd", tier: "uncommon", regions: ["greenmere", "bramblemoor"], dur: 90, layer: "ground",
    when: (w) => day(w) && (!PW.hasRiver(w.region) || PW.fordsIn(w.region, w.seed, w.camX + W * 0.62, w.camX + W * 1.2).length > 0),   // (over a river: when a ford is coming up)
    // The flock crosses the road on a slant, back right to front left, every sheep stepping (two frames,
    // a bob on the step) at its own phase and pausing now and then to crop the verge; the collie runs out
    // and back along the flock's flank; the shepherd walks behind with the crook, in step.
    // no two flocks alike: how many sheep, a black one or not, lambs at heel or not, one dog, two or none,
    // and now and then a child minding them instead of the shepherd
    // It crosses where the land lets it: over a river at a ford (none coming up: no flock this time), and never through a
    // pond
    init(e, E) {
      const w = E.world; e.x = w.camX + W * 0.75; e.t0 = 0;
      if (PW.hasRiver(w.region)) { const f = PW.fordsIn(w.region, w.seed, w.camX + W * 0.62, w.camX + W * 1.3)[0]; if (f == null) { e.gone = true; return; } e.x = f; e.ford = true; }
      else for (let k = 0; k < 8 && [-34, -20, -6, 8].some((dx) => E.lakes.at(w.scene, e.x - w.camX + dx)); k++) e.x += 40;   // (its slant takes it ~25 px left as it comes)
      for (const k of ["sheep", "collie", "lamb", "black-sheep"]) if (!E.critterImgs[k]) E.critterImgs[k] = PW.critterFrames(k);
      const r = new Rng(e.seed);
      e.n = 4 + r.integers(8); e.black = r.random() < 0.4 ? r.integers(e.n) : -1; e.lambs = r.random() < 0.45 ? 2 : 0;
      e.dogs = [0, 1, 1, 2][r.integers(4)]; e.herder = r.random() < 0.25 ? "child" : "shepherd";
    },
    draw(e, E, LS) {
      if (e.gone) return false;
      const w = E.world, sx = e.x - w.camX, slant = 0.6;
      if (e.go == null) { if (sx > W * 0.85) return true; e.go = e.t; }   // (a ford still ahead: the flock waits beyond it till it comes into view)
      const t = e.t - e.go, p = t * 2.2;
      if (t < 32 + (e.n + e.lambs) * 2.4) w.holdFor(1);   // the traveler waits until the whole flock is across
      const items = [];
      for (let k = 0; k < e.n + e.lambs; k++) {
        const lamb = k >= e.n, kind = lamb ? "lamb" : k === e.black ? "black-sheep" : "sheep", fr = E.critterImgs[kind];
        const stop = Math.max(0, Math.sin(e.t * 0.5 + k * 2.3) - 0.75) * 4;   // a mouthful of grass now and then
        const q = p - k * 6 - stop, y = Math.round(G0 + 6 + q);
        if (y <= G0 + 4 || y >= H + 10) continue;
        const moving = stop < 0.05, fi = moving ? PW.beastStep(q * 1.17 + k * 1.7, fr.length) : 1;
        const s = E.sprite("crit|" + kind + "|" + fi + "|L", fr[fi], LS, E.hazeOfRow(LS, y), true);
        // (over a ford in file, each on the ford's own line as the ground recedes; else three abreast on a slant)
        const bx = e.ford ? E.groundX(e.x - w.camX, y) + (k % 2) * 5 - 2 - s.width / 2 : sx + (k % 3) * 13 - 14 - q * slant + Math.sin(k * 1.9) * 3;
        items.push([y, s, bx, y - s.height]);
      }
      for (let dg = 0; dg < e.dogs; dg++) {
      const dq = p - 22 - dg * 9 - (e.n - 7) * 2, dogX = sx + 14 - dq * slant + Math.sin(e.t * 0.9) * 16, dir = Math.cos(e.t * 0.9), dfi = PW.beastStep(e.t * 20, E.critterImgs.collie.length);
      const ds = E.sprite("crit|collie|" + dfi + (dir < 0 ? "|L" : ""), E.critterImgs.collie[dfi], LS, E.hazeOfRow(LS, G0 + 10 + dq), dir < 0), dy = Math.round(G0 + 10 + dq);
      if (dy > G0 + 4 && dy < H + 10) items.push([dy, ds, e.ford ? E.groundX(e.x - w.camX, dy) + 8 + dg * 6 - ds.width / 2 : dogX + dg * 14, dy - ds.height]);
      }
      const hq = p - 38 - (e.n - 7) * 4, hy = Math.round(G0 + 12 + hq), frames = (E.charFrames[e.herder] || PW.npcFrames(e.herder)).walk;
      const hfi = PW.walkFrame(Math.max(0, hq) * 1.17, frames.length), hs = E.sprite("char|" + e.herder + "|walk|" + hfi + "|L", frames[hfi], LS, E.hazeOfRow(LS, hy), true);
      const hx = e.ford ? E.groundX(e.x - w.camX, hy) - 2 : sx - 16 - hq * slant;
      if (hy > G0 + 4 && hy < H + 30) items.push([hy, hs, hx - hs.width / 2, hy - hs.height + 1, true]);
      items.sort((a, b) => a[0] - b[0]);                   // nearer ones over farther ones
      const g = E.g;
      for (const [, s, x, y, crook] of items) {
        E.blit(s, x, y);
        if (crook) {                                      // the crook, held out in front and swinging a little with the step
          const cx = E.snap(x - 2 + (hfi % 2)), top = y - 4;
          g.fillStyle = PW.litCss([112, 82, 52], LS); g.fillRect(cx, top + 2, 1, s.height + 1);
          g.fillRect(cx - 1, top, 2, 1); g.fillRect(cx - 2, top + 1, 1, 2);
          g.fillStyle = PW.litCss([150, 114, 76], LS); g.fillRect(cx, top, 1, 1);
        }
      }
      return sx > -40 || hx > -40;
    } },
  { id: "fisher", variants: 3, name: "Fisher in a boat", tier: "uncommon", regions: ["glimmerfen", "tidewatch"], when: (w) => dawn(w) || dusk(w), dur: 300, layer: "road",
    // a rowing boat with a bow lantern, a punt poled from the stern, or a little sailing dinghy
    init(e, E) { e.x = ahead(E, 60, WATER_Y); e.boat = ["boat", "punt", "dinghy"][new Rng(e.seed + 5).integers(3)]; },
    draw(e, E, LS) {
      const x = E.groundX(e.x - E.world.camX, WATER_Y), y0 = WATER_Y, dy = Math.round(E.waterLift(x, y0));   // (riding the open water's own swell: engine waterLift)
      blitProp(E, e.boat, x, y0 + dy, LS);
      return x > -40;
    } },
  { id: "painter", name: "Painter at an easel", tier: "rare", regions: ["greenmere", "skyreach", "jadestep"], when: day, dur: 200, layer: "road",
    // The same painter, all week, at the same picture: each time you pass, it has come on a little
    // (pencil, then the sky, the land, the trees and the sun, then finished). It is a picture of the
    // week's home country, in its colours. A new week, a new canvas.
    init(e, E) {
      e.x = ahead(E);
      const a = E.world.arcs, wk = Math.floor((PW.dayOrdinal(E.world.now) + 4) / 7);
      if (!a.painting || a.painting.wk !== wk) a.painting = { wk, n: 0, home: E.world.rhythm.home(E.world) };
      e.stage = Math.min(5, a.painting.n++); e.home = a.painting.home;
      if (e.stage === 5 && !a.painting.done) { a.painting.done = true; a.hang = { at: E.world.now, home: e.home, season: E.world.season }; }   // finished: it will turn up in a town (catalog-story.js)
    },
    draw(e, E, LS) {
      const ok = fixed(E, e, "painter", VERGE_Y, LS), x0 = E.groundX(e.x - E.world.camX, VERGE_Y) + 1, y0 = VERGE_Y - 23 + 7, g = E.g;
      const R = PW.seasonReg(e.home, E.world.season), c = (rgb) => PW.litCss(rgb, LS);
      const sky = R.sky[1], top = R.sky[0], land = R.grass || [120, 160, 90], fol = (R.fol && R.fol[0]) || mul(land, 0.8);
      g.fillStyle = c([150, 146, 140]);
      if (e.stage === 0) { for (const [dx, dy] of [[1, 4], [3, 3], [5, 4], [7, 3], [9, 4]]) g.fillRect(E.snap(x0 + dx), y0 + dy, 1, 1); return ok; }   // pencil
      PW.drawn(E, "painting|" + [top, sky, land, fol, e.stage].join("|"), 12, 9, E.snap(x0) + 5, y0 + 7, LS, PW.paintedPicture(R, e.stage, "bars"), { ground: 0 });
      return ok;
    } },
  // Sunday, a still day: a family out on the verge with a blanket and a basket
  { id: "picnic", variants: 3, name: "A Sunday picnic", tier: "uncommon", regions: ["greenmere", "reedwater", "bramblemoor", "emberwood", "jadestep", "tidewatch"],
    when: (w) => w.rhythm.day(w.now).theme.id === "still" && day(w) && is("clear", "overcast")(w) && !PW.seasonReg(w.region, w.scene[1]).snow, dur: 300, layer: "road",
    // the family on the checked blanket, a couple under a parasol, or someone reading with the dog asleep
    init(e, E) { e.x = ahead(E); e.p = ["picnic", "picnic2", "picnic3"][new Rng(e.seed + 5).integers(3)]; }, draw(e, E, LS) { return fixed(E, e, e.p, VERGE_Y - 2, LS); } },
  { id: "cartographer", name: "Cartographer", tier: "rare", regions: any, when: day, dur: 200, layer: "road",
    init(e, E) { e.x = ahead(E); }, draw(e, E, LS) { return fixed(E, e, "cartographer", VERGE_Y, LS); } },
  { id: "kite-children", variants: 3, name: "Kite-flying children", tier: "uncommon", regions: ["greenmere", "tidewatch"], when: all(day, windy), dur: 200, layer: "road",
    // two with a red diamond that breaks loose; two with a box kite that holds; or three with a long-tailed kite
    init(e, E) { e.x = ahead(E); e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      const sx = E.groundX(e.x - E.world.camX, VERGE_Y), f = Math.sin(E.t * 0.9) > 0.55 ? 1 : 0, loose = e.v === 0 && e.t > 25;   // they stand, leaning back on the line in a pull now and then
      blitProp(E, "child" + f, sx, VERGE_Y, LS); blitProp(E, "child" + (Math.sin(E.t * 0.9 + 2) > 0.55 ? 1 : 0), sx + 9, VERGE_Y, LS);
      if (e.v === 2) blitProp(E, "child" + f, sx - 9, VERGE_Y + 1, LS);
      const K = PW.kiteAt(E, e.kite || (e.kite = {}), sx + 10, VERGE_Y - 9, 48);   // (flown on the one wind: motion.js kiteAt; let go, it rides the wind away)
      if (loose) { const dt = E.dtLast ?? 1 / 30; e.lx = (e.lx ?? K.x - sx) + (E.life ? E.life.driftAt(Math.max(0, Math.min(W, sx + e.lx)), 1, 20) : 6) * dt; e.ly = (e.ly ?? K.y) - 3 * dt; }
      const kx = loose ? sx + e.lx : K.x, ky = loose ? e.ly : K.y;
      const g = E.g;
      if (e.v === 1) PW.aloft(E, "kite-box0", kx, Math.round(ky) + 7, LS, { ground: VERGE_Y });
      else PW.aloft(E, "kite-diamond" + (e.v === 2 ? 1 : 0), kx, Math.round(ky) + 6, LS, { ground: VERGE_Y });
      if (e.v === 2) for (let j = 1; j < 12; j++) { g.fillStyle = PW.litCss(j % 2 ? [240, 200, 70] : [230, 80, 80], LS);
        const [dx, dy] = K.tail(j); g.fillRect(E.snap(kx + dx), Math.round(ky + 2 + dy), 1, 1); }   // its tail of ribbons, in the wind
      if (!loose) E.pxLine(E.snap(sx + 10), VERGE_Y - 9, E.snap(kx), ky + 2, PW.litCss([226, 226, 222], LS));
      return sx > -60;
    } },
  { id: "woodcutter", variants: 3, name: "Woodcutter", tier: "uncommon", regions: ["emberwood"], when: day, dur: 200, layer: "road",
    // splitting logs by the charcoal mound, two at a crosscut saw, or the log cart loaded and the horse resting
    init(e, E) { e.x = ahead(E, 60, SET_Y); e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      if (e.v) return fixed(E, e, e.v === 2 ? "logcart" : Math.floor(E.t * 1.4) % 2 ? "sawyers" : "sawyers2", SET_Y, LS);
      const up = fixed(E, e, Math.floor(E.t * 0.8) % 2 ? "woodcutter" : "woodcutter2", SET_Y, LS), x = E.groundX(e.x - E.world.camX, SET_Y);
      blitProp(E, "charcoal-mound", x + 38, SET_Y - 2, LS);   // the charcoal mound
      E.chimneySmoke([[38, SET_Y - 16, 2]], x, LS, 1);                                // the charcoal mound's smoke, puffing and leaning downwind
      return up;
    } },
  { id: "knight", name: "Knight on a quest", tier: "rare", regions: any, when: day, dur: 90, layer: "ground",
    init(e, E) { e.back = !!E.world.arcs.knightBack; if (!e.back) E.world.arcs.knightBack = E.world.now + 3600e3; else delete E.world.arcs.knightBack; e.x = e.back ? ahead(E, 40, FEET_Y + 5) : E.world.camX - 40; e.dist = 0; },
    draw(e, E, LS) {                                  // at a walk: overtaking them on the way out, passing them on the way home
      const v = (e.back ? -13 : 24) * (E.dtLast ?? 1 / 30); e.x += v; e.dist += Math.abs(v); const x = E.groundX(e.x - E.world.camX, FEET_Y + 5);
      blitProp(E, PW.gait("knight", e.dist / 12), x, FEET_Y + 5, LS, { flip: e.back }); return e.back ? x > -40 : x < W + 40;
    } },
  { id: "knight-return", name: "Knight on a quest, riding back", tier: "arc", regions: any, when: (w) => w.arcs.knightBack && w.now > w.arcs.knightBack, dur: 1, layer: "none",
    init(e, E) { E.events.force("knight"); } },
  { id: "hermit", name: "Hermit", tier: "rare", regions: ["emberwood", "mycelium"], when: () => true, dur: 300, layer: "road",
    init(e, E) { e.x = ahead(E, 60, SET_Y); },
    draw(e, E, LS) { return fixed(E, e, "hermit", SET_Y, LS); } },
  { id: "lost-sprite", name: "Lost sprite", tier: "rare", regions: ["mycelium", "greenmere"], when: day, dur: 3 * 3600, layer: "ground",
    draw(e, E, LS) {                                  // walks with the traveler to the next village, where its family waits
      const w = E.world, lead = w.lead; if (!lead) return true;
      e.x = e.x == null ? w.camX + W + 10 : e.x + ((lead.x - 12) - e.x) * 0.03 + w.speed * (E.dtLast ?? 1 / 30) / 2;
      const home = e.t > e.dur - 120;
      if (home && e.fam == null) e.fam = w.camX + W + 20;
      if (home) e.x += 0.6;
      e.dist = (e.dist || 0) + Math.abs(e.x - (e.px ?? e.x)); e.px = e.x; const st = Math.floor(e.dist / 2) % 2;   // a step per 2 px it covers: feet that stay put
      blitProp(E, "sprite@" + (2 + st * 2), e.x - w.camX, FEET_Y + 3 + (st ? 0 : 1), LS);
      if (e.fam != null) for (let k = 0; k < 3; k++) blitProp(E, "sprite@" + (Math.sin(E.t * 5 + k) > 0.6 ? 4 : 0), e.fam - w.camX + k * 7, FEET_Y + 2 - (Math.sin(E.t * 5 + k) > 0.6 ? 2 : 0), LS);   // its family, jumping for joy
    } },
  { id: "dragon-rider", name: "Retired dragon-rider", tier: "legendary", regions: ["skyreach"], when: day, dur: 400, layer: "back",
    init(e, E) { e.x = startBack(E); },
    draw(e, E, LS) {
      const x = backX(E, e); blitProp(E, "dragon-rider", x, BACK_Y, LS);
      E.g.fillStyle = PW.litCss([240, 240, 250], LS); const z = (E.t * 0.5) % 1;   // two of them asleep
      for (const [dx, k] of [[-26, 0], [10, 0.5]]) { const zz = (z + k) % 1; E.g.fillRect(E.snap(x + dx + zz * 6), BACK_Y - 20 - zz * 14, 2, 1);
        E.g.fillRect(E.snap(x + dx + 1 + zz * 6), BACK_Y - 19 - zz * 14, 1, 1); }
      return x > -60;
    } },
  { id: "masked-dancers", name: "Masked dancers", tier: "rare", regions: ["emberwood"], when: night, dur: 300, layer: "back",
    init(e, E) { e.x = startBack(E); },
    draw(e, E, LS) {
      const x = backX(E, e), lead = E.world.lead, stare = lead && Math.abs((lead.x - E.world.camX) - x) < 40;   // they stop and stare, then carry on
      const fl = e.fl || (e.fl = new PW.Flame(3, 10, [[255, 240, 190], [255, 196, 100], [240, 130, 50], [190, 74, 36]], e.seed));   // the fire they dance round (air.js): its light its own
      fl.step(E.dtLast ?? 1 / 30, 1, E.life ? -E.life.airAt(Math.max(0, Math.min(W, x))) : 0); fl.draw(E.g, E.snap(x), BACK_Y - 1);
      for (let k = 0; k < 5; k++) { const a = (stare ? 0 : E.t * 0.8) + k * 1.256;
        blitProp(E, "dancer" + (stare ? 0 : Math.floor(E.t * 3 + k) % 2), x + Math.cos(a) * 16, BACK_Y + Math.round(Math.sin(a) * 2), LS, { flip: stare }); }
      return x > -60;
    } },
  { id: "ghost", name: "Ghost traveler", tier: "legendary", regions: ["glimmerfen", "frostspire"], when: (w) => { const h = w.date().getHours();
      return h >= 3 && h < 7 && w.sun()[0] < -6; }, dur: 3600, layer: "ground",
    draw(e, E, LS) {
      const w = E.world, lead = w.lead; if (!lead) return true;
      e.x = e.x == null ? w.camX - 20 : e.x + ((lead.x - 30) - e.x) * 0.02 + w.speed * (E.dtLast ?? 1 / 30) / 2;
      blitProp(E, "ghost", e.x - w.camX, FEET_Y + 1, LS, { alpha: 0.4 * Math.min(1, Math.max(0, (-6 - w.sun()[0]) / 3)) });   // fades at first light
      return w.sun()[0] < -6 || e.t < 5;
    } },
  { id: "sleeper", variants: 3, name: "Sleeping traveler", tier: "uncommon", regions: ["greenmere", "emberwood"], when: midday, dur: 200, layer: "road",
    // flat out with a hat over the face; dozing against a stump with a book; or asleep in a hammock between two trees
    init(e, E) { e.x = ahead(E); e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      const ok = fixed(E, e, ["sleeper", "sleeper2", "hammock"][e.v], VERGE_Y + (e.v === 2 ? 0 : 0), LS), z = (E.t * 0.4) % 1;
      E.g.fillStyle = PW.litCss([246, 246, 240], LS); E.g.fillRect(E.groundX(e.x - E.world.camX, VERGE_Y) + 8 + z * 4, VERGE_Y - 10 - z * 10, 2, 1);
      return ok;
    } },
  { id: "stranger", name: "The same stranger", tier: "legendary", regions: any, when: day, dur: 60, layer: "ground",
    init(e, E) { const a = E.world.arcs, today = PW.dayOrdinal(E.world.now);
      if (!a.stranger || a.stranger.day !== today) { a.stranger = { day: today, seen: 0, regions: [] };
        a.strangerDays = (a.strangerDays || 0) + 1; } e.x = E.world.camX - 24; e.dist = 0; e.kind = "stranger"; e.unique = true; },   // each day met, the stranger camps nearer (catalog-story.js)
    draw(e, E, LS) {                                  // overtakes them from behind and walks on ahead, away, never turning (walker: legs, prints)
      const w = E.world, s = w.arcs.stranger;
      walker(E, e, LS, w.speed + 12, FEET_Y + 2);
      if (e.t > e.dur - 1 && !e.counted) { e.counted = true; if (!s.regions.includes(w.region)) { s.regions.push(w.region); s.seen++; } }
    } },
  { id: "stranger-repeat", name: "The same stranger, again", tier: "arc", regions: any,
    when: (w) => { const s = w.arcs.stranger; return s && s.day === PW.dayOrdinal(w.now) && s.seen > 0 && s.seen < 3 && !s.regions.includes(w.region) && day(w); },
    dur: 1, layer: "none", init(e, E) { E.events.force("stranger"); } },
);

/* ---- calendar days as hand-made pieces (seen once a year, each one of its own) */
const FARMS = ["greenmere", "applewick", "bramblemoor", "reedwater", "jadestep", "emberwood"];
// the harvest moon: the last wain of the harvest going home under it, along the lane behind the road - a horse stepping
// (gait), the load of sheaves, the carter up on it, a lantern swinging from a pole on the one wind
const harvest = PW.CATALOG.find((c) => c.id === "harvest-moon");
if (harvest) Object.assign(harvest, { layer: "road",
  init(e, E) { e.x = ahead(E, 60, SET_Y); e.dist = 0; e.on = FARMS.includes(E.world.region); },
  draw(e, E, LS) {
    if (!e.on) return true;                           // (the moon alone where nothing is harvested)
    const v = 7 * (E.dtLast ?? 1 / 30); e.x -= v; e.dist += v; const x = E.groundX(e.x - E.world.camX, SET_Y), ph = e.dist / 12;
    if (x < -60 || x > W + 60) return true;
    blitProp(E, PW.gait("harvest-wain", ph), x, SET_Y, LS, { flip: true });
    const sw = PW.inWind(E, e.lamp || (e.lamp = {}), x - 8, PW.PAR.near, 3, 3, "lamp glass"), lx = E.snap(x - 8 + sw.lean * 3), ly = SET_Y - 27;   // the lantern, hung from the pole's end, swinging in the wind (motion.js inWind)
    E.g.fillStyle = PW.litCss([60, 50, 40], LS); E.g.fillRect(lx, ly - 2, 1, 2);
    E.g.fillStyle = PW.lampCss([255, 214, 130], [150, 130, 100], LS, E.lampOn || 0, "lantern"); E.g.fillRect(lx - 1, ly, 2, 2);   // (lit by the hour: its light its own)
    return true;
  } });

// the spring equinox: in the meadow behind the road a blossom tree hung with ribbons, the ribbons streaming out on the
// one wind, and a ring of dancers going round it hand in hand (walking frames, a step by the distance they go)
const equinox = PW.CATALOG.find((c) => c.id === "spring-equinox");
const RIBBON = [[230, 80, 90], [250, 200, 80], [110, 170, 230], [140, 200, 110], [250, 250, 240]];
if (equinox) Object.assign(equinox, { layer: "road",
  init(e, E) { e.x = ahead(E, 60, SET_Y); },
  draw(e, E, LS) {
    const x = E.groundX(e.x - E.world.camX, SET_Y), g = E.g; if (x < -70 || x > W + 70) return x > -70;
    const ring = (front) => { for (let k = 0; k < 8; k++) { const a = e.t * 0.35 + k * Math.PI / 4, s = Math.sin(a); if ((s >= 0) !== front) continue;   // the far half behind the tree, the near half before it
      const dx = Math.cos(a) * 24, kind = ["dancer", "child", "tealady", "musician"][k % 4], steps = PW.npcFrames(kind).walk, f = PW.walkFrame(e.t * 0.35 * 18 + k * 3, steps.length);
      const fr = steps[f];
      EV.stand(E, `char|${kind}|walk|${f}`, fr, x + dx, SET_Y + Math.round(s * 4), LS, Math.cos(a + Math.PI / 2) < 0); } };
    ring(false);
    blitProp(E, "equinox-tree", x, SET_Y, LS);
    for (let r = 0; r < 5; r++) { const ox = x - 8 + r * 4, oy = SET_Y - 34 + (r % 2) * 3; g.fillStyle = PW.litCss(RIBBON[r], LS);   // ribbons off the boughs, blown downwind
      const c = PW.inWind(E, (e.rib || (e.rib = []))[r] || (e.rib[r] = {}), ox, PW.PAR.near, 4, 12);   // (cloth in the wind where it hangs: motion.js inWind)
      for (let j = 0; j < 9; j++) g.fillRect(E.snap(ox + c.lean * 1.3 * j + c.flap * Math.sin(c.ph - j * 0.8) * 0.8 * j / 9), Math.round(oy + j * (1.4 - Math.abs(c.lean) * 0.9)), 1, 1); }
    ring(true);
    return true;
  } });

// New Year: at midnight, sky lanterns let go from somewhere beyond the hills, one after another, each a small warm body
// (its own light) rising on the warm air, drifting on the one wind, swaying a little, going dim and small as it climbs
const newYear = PW.CATALOG.find((c) => c.id === "new-year");
if (newYear) Object.assign(newYear, { regions: ["jadestep","applewick"], layer: "sky",
  init(e) { e.p = []; e.next = 0; e.src = new Rng(e.seed).uniform(W * 0.2, W * 0.8); },
  draw(e, E) {
    const r = E.world.rng, dt = E.dtLast ?? 1 / 30;
    if ((e.next -= dt) <= 0 && e.t < e.dur - 300) { e.next = e.t < 60 ? r.uniform(0.3, 1.6) : r.uniform(3, 10); const n = 1 + r.integers(4);   // (most let go together at the stroke, then the latecomers)
      for (let k = 0; k < n; k++) e.p.push({ x: e.src + r.uniform(-40, 40), y: HORIZON - 1, v: r.uniform(2.2, 3.6), ph: r.uniform(0, 6), t: 0 }); }
    for (const p of e.p) { p.t += dt; p.y -= p.v * dt; p.x += (E.life ? E.life.driftAt(Math.max(0, Math.min(W, p.x)), PW.PAR.far, Math.max(2, (HORIZON - p.y) / PW.CAM.pxPerM(PW.PAR.far))) : 0) * dt;   // (carried by the air at its height, out over the far land: life.driftAt)
      const up = Math.max(0, Math.min(1, (HORIZON - p.y) / HORIZON)), lv = 1 - 0.6 * up, x = E.snap(p.x), y = Math.round(p.y);
      if (up < 0.5) E.emit(x, y - 2, 2, 3, [255, 196, 110], lv); else E.emit(x, y - 1, 1, 2, [255, 196, 110], lv);   // taller than wide, smaller with height (detail by distance)
      E.fx.glow.draw(E.g, x * 2 + 1, y * 2, 1, [255, 180, 100], 0.6 * lv, true, false, null, 1 - 0.5 * up); }   // (its halo; its light is its pixels', E.emit)
    e.p = e.p.filter((p) => p.y > 4);
    return true;
  } });
})(typeof self !== "undefined" ? self : this);
