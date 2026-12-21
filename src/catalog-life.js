/* Pixel Wanderer catalog: creatures, and the people met on the road. See events.js for how an
 * entry works, props.js for prop() and person(). */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, HORIZON, G0, HW, HH, Rng, EV, prop, blitProp, person, npcOnto, mul } = PW;
const { day, night, dusk, dawn, is, season, warm, cold, snowLies, blooming, inLeaf, turning, insects, breeding, migrating, all, windy, walker, FEET_Y, fade, midday, fixed, ahead, backX, startBack } = EV;
const any = null;
const BACK_Y = G0 + 1;                        // standing on the near layer's ground line (feet at +3 sank into the ground layer drawn after)                       // the foot of things standing just behind the road
const VERGE_Y = Math.floor(H * 0.83);        // the far edge of the path

/* Something standing still in the world: e.x is its world x (ground parallax); false once passed. */
/* A thing at the near layer's depth (moves at 0.55 of the road). */

/* ---- the props */
const H4 = (L, x, gy, col) => L.madeOf("fur",()=>{   // a horse or mule, facing right, 16 wide: a lit back, a cool belly, legs lit on one side
  const hi = PW.ramp(col, 1.2), lo = PW.ramp(col, 0.72), dk = PW.ramp(col, 0.55);
  L.rect(x - 7, gy - 9, x + 6, gy - 4, col); L.rect(x - 6, gy - 9, x + 6, gy - 8, hi); L.rect(x - 7, gy - 5, x + 6, gy - 4, lo);
  L.rect(x + 4, gy - 13, x + 7, gy - 7, col); L.rect(x + 6, gy - 13, x + 9, gy - 10, col); L.rect(x + 5, gy - 13, x + 9, gy - 12, hi);
  L.px(x + 7, gy - 12, [24, 20, 20]); L.hang(x+4,gy-13,()=>L.panel("fur",1,()=>L.rect(x+3,gy-13,x+5,gy-8,dk)),"fur");                  // eye, mane
  for (const lx of [x - 6, x - 3, x + 2, x + 5]) { L.rect(lx, gy - 4, lx + 1, gy, lo); L.px(lx + 1, gy - 4, col); L.px(lx + 1, gy - 3, col); L.px(lx, gy - 1, dk); L.px(lx + 1, gy - 1, dk); }
  L.hang(x-8,gy-9,()=>L.panel("fur",1,()=>L.rect(x-9,gy-9,x-7,gy-3,dk)),"fur");
});
prop("mule", 30, 26, (L) => {
  H4(L, 14, 25, [120, 100, 84]);
  const packs = [[200, 80, 60], [90, 140, 180], [220, 190, 90], [140, 110, 80], [120, 160, 90]];
  L.madeOf("cloth",()=>{
  packs.forEach((c, k) => { const x0 = 5 + (k % 3) * 5, y0 = 13 - Math.floor(k / 3) * 5 - (k % 2) * 2, y1 = 17 - Math.floor(k / 3) * 5;   // bundles, lit on top, shaded below, tied
    L.rect(x0, y0, x0 + 6, y1, c); L.rect(x0, y0, x0 + 6, y0 + 1, PW.ramp(c, 1.25)); L.rect(x0, y1 - 1, x0 + 6, y1, PW.ramp(c, 0.7)); L.rect(x0 + 3, y0, x0 + 4, y1, PW.ramp(c, 0.6)); });
  });
  L.panel("rope",1,()=>L.line(3,6,24,8,[90,70,60]));
  L.material("unglazed pottery",()=>{
    for(let y=2;y<7;y++) {
      const r=[1,1,2,2,1][y-2];
      for(let dx=-r;dx<=r;dx++) {
        const nx=dx/(r+.5);
        L.hit(22+dx,y,r*Math.sqrt(1-nx*nx),nx,(y-4)*.24,[180,105,71]);
      }
    }
  });       // a pot, a ladder, a rolled rug...
});
prop("knight", 22, 24, (L) => { H4(L, 11, 23, [236, 232, 224]); person(L, 10, 15, { body: [170, 176, 190], head: [200, 204, 214], h: 9, arm: "out" });
  L.line(13, 8, 20, 2, [200, 200, 210]); L.rect(19, 1, 21, 3, [200, 60, 60]); });
prop("knight2", 22, 24, (L) => { H4(L, 11, 23, [236, 232, 224]); L.rect(3, 19, 4, 23, [200, 196, 190]);
  person(L, 10, 15, { body: [170, 176, 190], head: [200, 204, 214], h: 9, arm: "out" }); L.line(13, 8, 20, 2, [200, 200, 210]);
  L.rect(19, 1, 21, 3, [200, 60, 60]); });
prop("shepherd", 22, 24, (L) => { npcOnto(L, "shepherd", 8, 23); L.line(14, 23, 15, 4, [110, 80, 50]); L.line(15, 4, 17, 2, [110, 80, 50]); L.px(18, 3, [110, 80, 50]); });
prop("dog", 12, 8, (L) => { L.rect(2, 2, 9, 5, [60, 50, 40]); L.rect(8, 0, 11, 3, [60, 50, 40]); L.rect(2, 2, 6, 4, [240, 236, 226]);
  for (const x of [2, 4, 7, 9]) L.rect(x, 5, x + 1, 7, [60, 50, 40]); L.line(0, 0, 2, 2, [60, 50, 40]); });
prop("boat", 30, 24, (L) => {
  const hull = [[184, 138, 96], [146, 104, 70], [118, 82, 58], [86, 58, 42]];               // the rim lit, the planks darkening toward the keel
  for (let r = 0; r < 4; r++) { L.rect(2 + r, 19 + r, 28 - r, 20 + r, hull[r]); if (r === 2) for (let x = 6; x < 25; x += 5) L.px(x, 21, [96, 66, 48]); }
  L.rect(3, 23, 27, 24, [200, 226, 240]); for (let x = 4; x < 27; x += 4) L.px(x, 23, [240, 250, 255]);   // where it sits on the water
  person(L, 14, 19, { body: [80, 110, 150], hat: [200, 180, 120], sit: true, arm: "out" });
  L.line(18, 13, 28, 3, [120, 90, 60]); L.line(28, 3, 29, 20, [210, 210, 210]);
  L.material("lantern", () => L.rect(3, 15, 5, 18, [255, 220, 130], "lamp"));          // the bow lantern, lit after dusk
});
prop("painter", 30, 24, (L) => { npcOnto(L, "painter", 7, 23); L.line(17, 23, 19, 9, [120, 90, 60]); L.line(24, 23, 22, 9, [120, 90, 60]);
  L.rect(15, 6, 27, 15, [150, 116, 80]); L.rect(16, 7, 26, 14, [240, 236, 226]); });
prop("picnic", 44, 20, (L) => {
  for (let y = 14; y < 20; y++) for (let x = 2; x < 38; x++) L.px(x + (19 - y), y, ((x >> 2) + (y >> 1)) % 2 ? (y === 19 ? [180, 56, 54] : [220, 70, 66]) : (y === 19 ? [210, 202, 190] : [244, 236, 222]));   // a checked blanket, foreshortened, its near edge in shade
  PW.npcOnto(L, "tealady", 12, 15, { pose: "sit" }); PW.npcOnto(L, "child", 26, 15, { pose: "sit", flip: true }); PW.npcOnto(L, "shepherd", 35, 15, { pose: "sit", flip: true });
  L.rect(17, 13, 22, 17, [170, 120, 70]); L.rect(17, 13, 22, 14, [200, 150, 90]); L.line(17, 13, 19, 10, [140, 100, 60]); L.line(19, 10, 22, 13, [140, 100, 60]);   // the basket
  L.px(26, 16, [250, 240, 200]); L.px(27, 16, [240, 90, 90]); L.px(8, 18, [250, 210, 80]);
});
/* The uncommon meetings seen most days, each in two or three shapes. */
prop("sleeper2", 30, 24, (L) => {                     // dozing against a stump, a book open face-down on the chest
  L.rect(20, 10, 28, 23, [110, 80, 56]); L.rect(20, 10, 28, 12, [176, 146, 104]); L.rect(26, 12, 28, 23, [136, 100, 70]); L.px(23, 11, [140, 110, 80]);   // the stump, its cut top pale
  PW.npcOnto(L, "painter", 15, 23, { pose: "sit" });
  L.rect(12, 15, 17, 17, [180, 60, 54]); L.px(14, 15, [230, 220, 200]);                       // the book
});
prop("hammock", 52, 30, (L) => {                     // a hammock slung between two trees, someone asleep in it
  for (const tx of [4, 46]) { L.rect(tx, 2, tx + 3, 30, [110, 80, 56]); L.rect(tx + 2, 2, tx + 3, 30, [140, 104, 72]); PW.leafBundle(L, tx + 1, 2, 6, 4, [90, 140, 70], { seed: tx }); }
  for (let x = 7; x < 46; x++) { const y = Math.round(12 + Math.sin(Math.PI * (x - 7) / 39) * 7); L.px(x, y, [200, 180, 140]); L.px(x, y + 1, [170, 150, 110]); }
  L.rect(18, 14, 34, 18, [80, 110, 150]); L.rect(32, 13, 36, 17, [232, 190, 150]); L.rect(31, 12, 37, 13, [200, 170, 110]);   // the sleeper, hat tipped
});
prop("kite-box", 6, 9, (L) => { L.rect(0, 0, 6, 3, [240, 200, 70]); L.rect(0, 6, 6, 9, [240, 200, 70]); L.line(0, 3, 0, 6, [120, 90, 60]);
  L.line(5, 3, 5, 6, [120, 90, 60]); L.rect(0, 0, 3, 3, [255, 230, 120]); });
prop("punt", 42, 30, (L) => {                         // a long flat punt, the fisher standing at the stern with the pole
  const hull = [[170, 128, 88], [128, 92, 62], [92, 64, 46]];
  for (let r = 0; r < 3; r++) L.rect(3 + r, 25 + r, 38 - r, 26 + r, hull[r]);
  L.rect(4, 28, 37, 29, [200, 226, 240]); for (let x = 5; x < 37; x += 4) L.px(x, 28, [240, 250, 255]);
  person(L, 33, 25, { body: [110, 90, 70], hat: [70, 60, 50], arm: "up" });
  L.line(36, 2, 28, 29, [140, 110, 76]); L.px(36, 1, [170, 140, 100]);
  L.rect(8, 21, 13, 25, [120, 150, 110]); L.rect(8, 21, 13, 22, [150, 180, 130]);     // a creel
  L.line(10, 21, 4, 12, [120, 90, 60]); L.line(4, 12, 1, 25, [210, 210, 210]);       // a rod propped at the bow
});
prop("dinghy", 30, 32, (L) => {                       // a little sailing dinghy, the sail lit on one side
  const hull = [[200, 200, 196], [150, 150, 150], [100, 104, 110]];
  for (let r = 0; r < 3; r++) L.rect(4 + r, 27 + r, 25 - r * 2, 28 + r, hull[r]);
  L.rect(5, 30, 24, 31, [200, 226, 240]);
  L.rect(14, 3, 15, 27, [110, 86, 60]);                                                 // the mast
  for (let y = 4; y < 25; y++) { const w = Math.round((y - 4) * 0.48); L.rect(15, y, 15 + w, y + 1, y > 20 ? [214, 206, 190] : [246, 240, 226]);
    if (w > 2) L.px(15 + w, y, [210, 200, 184]); }   // the mainsail
  for (let y = 9; y < 25; y++) { const w = Math.round((y - 9) * 0.3); if (w) L.rect(14 - w, y, 14, y + 1, [226, 120, 96]); }   // the jib
  person(L, 8, 27, { body: [200, 90, 70], hat: [230, 220, 180], sit: true });
});
prop("sawyers", 44, 24, (L) => sawyers(L, 0));
prop("sawyers2", 44, 24, (L) => sawyers(L, 2));
function sawyers(L, o) {                              // two at a crosscut saw over a log on its trestle
  for (const x of [12, 30]) { L.line(x - 3, 23, x, 15, [110, 80, 56]); L.line(x + 3, 23, x, 15, [110, 80, 56]); }
  L.rect(4, 12, 38, 16, [128, 92, 62]); L.rect(4, 12, 38, 13, [160, 120, 80]); L.rect(37, 12, 39, 16, [210, 180, 130]); L.px(38, 14, [170, 130, 90]);   // the log, its cut end pale
  npcOnto(L, "woodcutter", 7, 23); npcOnto(L, "hermit", 37, 23, { flip: true });
  L.rect(11 + o, 9, 33 + o, 10, [190, 190, 200]); L.rect(11 + o, 10, 33 + o, 11, [150, 150, 160]);   // the blade, drawn back and forth
  L.px(10 + o, 9, [120, 90, 60]); L.px(34 + o, 9, [120, 90, 60]);
  for (let k = 0; k < 4; k++) L.px(20 + k * 2 + (k & 1), 22, [220, 196, 150]);         // sawdust
}
prop("logcart", 48, 26, (L) => {                      // the horse resting in the shafts, the cart piled with logs
  H4(L, 38, 25, [110, 84, 64]);
  L.madeOf("wood",()=>{
  for (let a = 0; a < 20; a++) { const t = a / 20 * Math.PI * 2; L.px(14 + Math.cos(t) * 5, 20 + Math.sin(t) * 5, [80, 58, 42]); }
  L.line(14, 15, 14, 25, [120, 90, 60]); L.line(9, 20, 19, 20, [120, 90, 60]);
  L.rect(3, 14, 29, 16, [128, 92, 62]); L.line(29, 15, 32, 17, [96, 70, 50]);
  for (let r = 0; r < 3; r++) for (let k = 0; k < 4 - r; k++) { const lx = 5 + r * 3 + k * 6, ly = 10 - r * 3; L.rect(lx, ly, lx + 5, ly + 3, [150, 108, 70]);
    L.rect(lx + 4, ly, lx + 6, ly + 3, [214, 184, 132]); L.px(lx + 5, ly + 1, [176, 140, 96]); }   // logs, ends out
  });
  npcOnto(L, "woodcutter", 6, 25);
});
prop("picnic2", 44, 30, (L) => {                     // a couple under a parasol on a striped blanket
  for (let y = 24; y < 30; y++) for (let x = 2; x < 36; x++) L.px(x + (29 - y), y, (x >> 1) % 3 === 0 ? [70, 120, 190] : y === 29 ? [210, 210, 220] : [240, 240, 246]);
  L.line(22, 26, 22, 6, [120, 100, 80]);
  for (let r = 0; r < 6; r++) { const w = 3 + r * 2; for (let dx = -w; dx <= w; dx++) L.px(22 + dx, 4 + r, Math.floor((dx + 20) / 3) % 2 ? [240, 236, 226] : [220, 90, 100]); }   // the canopy, striped
  for (let dx = -13; dx <= 13; dx += 2) L.px(22 + dx, 10, [190, 70, 80]);               // its scalloped hem
  PW.npcOnto(L, "tealady", 15, 25, { pose: "sit" }); PW.npcOnto(L, "painter", 29, 25, { pose: "sit", flip: true });
  L.rect(20, 23, 24, 25, [250, 250, 250]); L.px(21, 22, [200, 60, 60]); L.px(23, 22, [240, 200, 80]);   // cups and a cake
});
prop("picnic3", 44, 20, (L) => {                     // someone reading on a tartan rug, the dog asleep, the hamper open
  for (let y = 14; y < 20; y++) for (let x = 2; x < 38; x++) L.px(x + (19 - y), y, (x % 6 < 2 || y % 3 === 0) ? (y === 19 ? [40, 80, 54] : [60, 110, 70]) : (y === 19 ? [150, 60, 50] : [180, 70, 60]));
  PW.npcOnto(L, "hermit", 13, 15, { pose: "sit" });
  L.rect(15, 9, 19, 11, [244, 240, 228]); L.px(17, 9, [150, 140, 130]);                  // the open book
  L.rect(24, 13, 30, 16, [96, 76, 60]); L.rect(24, 13, 30, 14, [130, 100, 80]); L.rect(27, 14, 29, 16, [240, 236, 226]);   // the dog asleep, curled
  L.rect(32, 11, 38, 15, [170, 120, 70]); L.rect(32, 11, 38, 12, [200, 150, 90]); L.rect(31, 8, 35, 11, [180, 130, 76]);    // the hamper, its lid up
  L.px(34, 10, [200, 60, 60]); L.px(36, 10, [240, 220, 120]);
});
for (let f = 0; f < 2; f++) prop("bicycle" + f, 20, 22, (L) => {   // the courier on a bicycle, pedals turning
  const Y = 4;
  for (const cx of [4, 15]) for (let a = 0; a < 18; a++) { const t = a / 18 * Math.PI * 2; L.px(cx + Math.cos(t) * 3.5, Y + 13 + Math.sin(t) * 3.5, [50, 46, 46]); }
  L.line(4, Y + 13, 9, Y + 13, [170, 60, 50]); L.line(9, Y + 13, 13, Y + 7, [170, 60, 50]); L.line(6, Y + 8, 13, Y + 8, [170, 60, 50]);
  L.line(6, Y + 8, 4, Y + 13, [170, 60, 50]); L.line(13, Y + 7, 15, Y + 13, [170, 60, 50]);
  L.rect(12, Y + 6, 15, Y + 7, [60, 56, 56]);                                            // the handlebar
  L.rect(5, Y + 1, 9, Y + 6, [60, 110, 170]); L.rect(6, Y - 2, 9, Y + 1, [232, 190, 150]); L.rect(5, Y - 3, 10, Y - 2, [200, 60, 60]);   // the rider, cap
  L.line(9, Y + 3, 12, Y + 6, [60, 110, 170]);
  const p = f ? 1 : -1; L.line(7, Y + 6, 9 + p, Y + 11, [40, 60, 100]); L.line(7, Y + 6, 9 - p, Y + 14, [40, 60, 100]);   // legs on the pedals
  L.rect(1, Y + 6, 5, Y + 9, [170, 130, 80]);                                            // the mailbag
});
prop("rider", 26, 26, (L) => {                        // the courier on horseback
  H4(L, 12, 25, [150, 110, 70]);
  L.rect(9, 7, 13, 13, [60, 110, 170]); L.rect(10, 4, 13, 7, [232, 190, 150]); L.rect(9, 3, 14, 4, [200, 60, 60]);
  L.rect(10, 13, 12, 18, [40, 60, 100]); L.line(13, 9, 17, 11, [60, 110, 170]); L.rect(5, 10, 9, 14, [170, 130, 80]);
});
/* A stack of split logs, end grain out: each a lit rim, a ring, bark at the shaded lower left. */
function logPile(L, x0, gy) {
  for (let r = 0; r < 3; r++) for (let k = 0; k < 4 - r; k++) {
    const cx = x0 + 2 + k * 4 + r * 2, cy = gy - 2 - r * 3;
    L.rect(cx - 2, cy - 1, cx + 2, cy + 2, [212, 178, 128]); L.rect(cx - 1, cy - 2, cx + 1, cy + 3, [212, 178, 128]);
    L.px(cx, cy, [170, 132, 88]); L.px(cx - 2, cy + 1, [96, 66, 46]); L.px(cx - 1, cy + 2, [96, 66, 46]); L.px(cx + 1, cy - 1, [236, 210, 160]);
  }
}
prop("cartographer", 30, 24, (L) => {                  // a surveyor's tripod: legs two pixels wide, lit on one side; a brass instrument
  npcOnto(L, "cartographer", 7, 23);
  for (const xb of [17, 22, 26]) for (let y = 11; y <= 23; y++) { const x = Math.round(22 + (xb - 22) * (y - 11) / 12); L.px(x, y, [86, 72, 60]); L.px(x + 1, y, [140, 118, 96]); }
  L.rect(19, 8, 27, 11, [176, 150, 60]); L.rect(19, 8, 27, 9, [230, 204, 110]); L.rect(19, 10, 27, 11, [120, 96, 40]); L.px(26, 9, [230, 236, 250]);
});
prop("charcoal-mound", 20, 9, (L) => {               // turf over the stack, smoking at the top: lit on the upper right, cool at its foot
  for (let y = 0; y < 8; y++) for (let x = 0; x < 20; x++) { const dx = (x - 10) / 9.5, dy = (8 - y) / 8; if (dx * dx + dy * dy > 1) continue;
    const lit = dx * 0.6 - (y - 4) * 0.12; L.put(y * 20 + x, lit > 0.35 ? [118, 106, 92] : lit < -0.3 ? [52, 46, 44] : [80, 70, 64]); }
  L.px(10, 0, [150, 140, 130]); L.px(12, 1, [100, 140, 70]); L.px(6, 3, [100, 140, 70]); L.rect(0, 8, 20, 9, [44, 38, 36]);
});
prop("woodcutter", 40, 24, (L) => { npcOnto(L, "woodcutter", 8, 23); L.line(12, 10, 16, 3, [120, 90, 60]); L.rect(15, 2, 19, 5, [170, 170, 180]); logPile(L, 21, 23); });
prop("woodcutter2", 40, 24, (L) => { npcOnto(L, "woodcutter", 8, 23); L.line(12, 12, 17, 17, [120, 90, 60]); L.rect(16, 16, 20, 19, [170, 170, 180]); logPile(L, 21, 23); });
prop("hermit", 40, 52, (L) => {                        // the hermit's tree: a great hollow trunk, round, flaring to its roots, bark in furrows, a door
  const bark = [96, 74, 56], hw = (y) => (y > 44 ? 11 + (y - 44) * 0.7 : y < 16 ? 10 + (16 - y) * 0.35 : 10 + Math.abs(y - 30) * 0.07);   // in the hollow, a lit window, leaves over
  for (let y = 8; y < 52; y++) { const w = Math.round(hw(y));
    for (let dx = -w; dx <= w; dx++) L.facet3Px(20 + dx, y, bark, dx / (w + 0.5), 1.16, 1.0, 0.72, 0.45, -0.4); }   // (it was a brown rectangle under a green slab)
  for (const fx of [-7, -3, 2, 6]) for (let y = 12 + ((fx * 5) & 3); y < 48; y++) if ((y * 7 + fx * 3) % 13 > 2) L.px(20 + fx + (y > 40 ? Math.sign(fx) : 0), y, PW.ramp(bark, 0.74));   // furrows, broken, following the flare
  for (const [rx, ry] of [[4, 51], [5, 50], [36, 51], [35, 50], [3, 51], [37, 51]]) L.px(rx, ry, PW.ramp(bark, rx < 20 ? 0.74 : 1.1));                                     // root toes
  for (let y = 33; y < 52; y++) { const w = y < 36 ? y - 32 : 4; L.rect(21 - w, y, 21 + w + 1, y + 1, [40, 28, 22]); }                                                   // the hollow, arched
  L.rect(16, 36, 17, 52, PW.ramp(bark, 0.6)); L.rect(26, 36, 27, 52, PW.ramp(bark, 1.2));                                                                               // its lips: one in shade, one lit
  L.rect(22, 19, 27, 24, PW.ramp(bark, 0.6)); L.material("lamp glass", () => L.rect(23, 20, 26, 23, [255, 214, 130], "lamp")); L.rect(24, 20, 25, 23, PW.ramp(bark, 0.6));                                // the window: a frame, a bar, lit
  for (const [cx, cy, rx, ry, k, sd] of [[9, 9, 9, 6, 0.86, 3], [31, 9, 9, 6, 0.92, 5], [20, 11, 10, 5, 0.9, 7], [14, 6, 9, 6, 1, 9], [27, 6, 9, 6, 1.06, 11], [20, 4, 9, 5, 1.1, 13]])   // the crown: bundles, back and low ones darker, the upper ones lit
    PW.leafBundle(L, cx, cy, rx, ry, PW.ramp([80, 124, 62], k), { seed: sd });
  npcOnto(L, "hermit", 21, 51);
});
prop("dragon-rider", 80, 40, (L) => {
  PW.drawDragon(L, 44, 30, 0.95, "down", [90, 70, 64]);
  npcOnto(L, "hermit", 14, 39, { pose: "sit" });
});
prop("sleeper", 26, 16, (L) => {                     // hat over the face: a brim lit along its top, the crown in shade
  npcOnto(L, "peddler", 12, 15, { pose: "lie" });
  L.rect(1, 10, 9, 12, [120, 84, 52]); L.rect(1, 10, 9, 11, [162, 120, 80]); L.rect(3, 6, 7, 10, [104, 72, 46]); L.rect(6, 6, 7, 10, [142, 104, 70]); L.rect(3, 9, 7, 10, [70, 46, 34]);
});
prop("glass-deer", 16, 14, (L) => {
  const c = [220, 236, 250];
  L.rect(3, 5, 13, 9, c); L.rect(11, 1, 14, 6, c); for (const x of [3, 5, 10, 12]) L.rect(x, 9, x + 1, 13, c);
  L.line(12, 1, 10, -2, c); L.line(13, 1, 15, -2, c);
}, false);
prop("stone", 18, 12, (L) => { PW.blob(L, 9, 7, 8, 5, [130, 126, 132], { seed: 3, rough: 0.2 }); });
prop("crow", 12, 9, (L) => { L.rect(2, 4, 9, 8, [40, 36, 44]); L.rect(7, 1, 10, 4, [40, 36, 44]); L.rect(3, 1, 6, 4, [40, 36, 44]); L.px(10, 2, [200, 170, 60]);
  L.px(2, 2, [200, 170, 60]); L.px(9, 2, [220, 220, 220]); L.px(4, 2, [220, 220, 220]); });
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
prop("stilt", 14, 44, (L) => {                         // a stilt-walker: a dancer up on two poles, two pixels wide and lit on one side
  for (const [x0, x1] of [[4, 3], [8, 9]]) for (let y = 21; y < 44; y++) { const x = Math.round(x0 + (x1 - x0) * (y - 21) / 22); L.px(x, y, [70, 54, 44]); L.px(x + 1, y, [130, 100, 74]); }
  L.rect(2, 42, 6, 44, [60, 46, 38]); L.rect(7, 42, 11, 44, [60, 46, 38]);
  npcOnto(L, "dancer", 7, 22);
});
prop("grazer", 30, 16, (L) => {
  PW.blob(L, 14, 8, 11, 6, [236, 230, 214], { seed: 5, rough: 0.4 }); L.rect(23, 6, 28, 10, [120, 100, 90]);
  L.line(24, 6, 22, 1, [210, 200, 180]); L.line(27, 6, 29, 1, [210, 200, 180]);
});
for (let f = 0; f < 2; f++) prop("sprite" + f, 7, 9, (L) => { L.rect(2, 4, 5, 7, [120, 200, 120]); L.rect(1, 1, 6, 4, [200, 160, 90]); L.px(2, 3, [34, 28, 30]);
  L.px(4, 3, [34, 28, 30]);   // a sprite on two short legs, stepping
  L.px(f ? 1 : 2, 7, [96, 168, 96]); L.px(f ? 1 : 2, 8, [80, 140, 80]); L.px(f ? 4 : 5, 7, [96, 168, 96]); L.px(f ? 4 : 5, 8, [80, 140, 80]); });
PW.NPCS.ghost = Object.assign({}, PW.NPCS.stranger, { float: true, pal: { h: [200, 214, 240], K: [150, 170, 210], Y: [240, 246, 255], S: [220, 230, 250] }, legs: [[190, 204, 236], [170, 186, 220]] });
prop("ghost", 16, 20, (L) => npcOnto(L, "ghost", 8, 19), false);
prop("stranger", 16, 20, (L) => npcOnto(L, "stranger", 8, 19));
prop("handcart", 22, 14, (L) => {                      // a peddler's handcart: one big wheel, a plank bed, goods piled high, the shafts
  const wood = [128, 92, 62], dk = [86, 60, 42];
  L.rect(3, 6, 19, 9, wood); L.rect(3, 6, 19, 7, [156, 116, 80]); L.rect(3, 8, 19, 9, dk);           // the bed
  L.rect(4, 3, 8, 6, [196, 170, 120]); L.rect(8, 2, 12, 6, [140, 110, 160]); L.rect(12, 3, 17, 6, [170, 90, 70]);   // sacks and bundles
  L.px(9, 1, [230, 210, 120]); L.px(14, 2, [120, 170, 200]); L.px(5, 2, [210, 80, 70]);                 // pots and bright things on top
  L.line(19, 7, 21, 10, dk);                                                                         // the shafts
  for (let a = 0; a < 16; a++) { const t = a / 16 * Math.PI * 2; L.px(11 + Math.cos(t) * 3.5, 10 + Math.sin(t) * 3.5, dk); }   // the wheel's rim
  L.line(11, 7, 11, 13, wood); L.line(8, 10, 14, 10, wood); L.px(11, 10, [200, 180, 140]);
});
prop("bigpack", 13, 20, (L) => {                         // a pack taller than its carrier: frame, rolls, pots swinging from it
  const can = [150, 120, 84];
  L.rect(2, 2, 11, 18, can); L.rect(2, 2, 4, 18, [118, 92, 64]); L.rect(9, 2, 11, 18, [176, 146, 104]);
  L.rect(1, 0, 12, 3, [110, 140, 90]); L.rect(1, 0, 12, 1, [140, 170, 110]);                         // a bedroll on top
  L.rect(0, 8, 2, 11, [190, 120, 60]); L.rect(11, 11, 13, 14, [120, 120, 130]); L.px(0, 7, [90, 70, 50]); L.px(12, 10, [90, 70, 50]);   // a pot and a kettle hanging
  L.line(6, 3, 6, 17, [96, 74, 52]);
});
prop("postbox", 10, 16, (L) => {                         // a red box on a post: lit on the right, a rounded lid, the slot
  L.rect(4, 8, 6, 16, [60, 50, 50]); L.rect(5, 8, 6, 16, [84, 72, 70]);
  L.rect(1, 2, 9, 9, [190, 40, 40]); L.rect(7, 2, 9, 9, [220, 70, 60]); L.rect(1, 2, 2, 9, [150, 30, 34]);
  L.rect(2, 1, 8, 2, [200, 50, 46]); L.rect(3, 4, 7, 5, [40, 20, 20]);
});
for (let f = 0; f < 2; f++) {
  prop("twig" + f, 6, 9, (L) => { L.line(3, 2, 3, 6, [110, 80, 50]); L.line(3, 6, 2 - f, 8, [110, 80, 50]); L.line(3, 6, 4 + f, 8, [110, 80, 50]);
    L.line(3, 4, 1, 3 + f, [110, 80, 50]); L.line(3, 4, 5, 5 - f, [110, 80, 50]); L.rect(2, 0, 5, 2, [160, 110, 60]); });
  prop("dancer" + f, 14, 18, (L) => npcOnto(L, "dancer", 7, 17, { pose: "walk", frame: f * 3, flip: !!f }));
  prop("child" + f, 10, 14, (L) => npcOnto(L, "child", 5, 13, { pose: f ? "walk" : "stand", frame: 3 }));   // standing, and leaning back on the line
  prop("puff" + f, 8, 6, (L) => { if (!f) PW.blob(L, 4, 3, 3, 2.5, [226, 214, 190], { seed: 1, rough: 0.1 }); else L.rect(3, 4, 5, 6, [200, 180, 150]); });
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
  { id: "stilt-walkers", name: "Stilt-walkers", tier: "rare", regions: ["glimmerfen"], when: dusk, dur: 300, layer: "back",
    init(e, E) { e.x = startBack(E); },
    draw(e, E, LS) { const x = backX(E, e) - e.t * 2;
      for (let k = 0; k < 3; k++) blitProp(E, PW.gait("stilt", e.t * 2 / 16 + k * 0.33, 0.55), x + k * 20, G0 - 2 + (k % 2), LS);
      return x > -60; } },
  { id: "glass-deer", name: "Glass deer", tier: "rare", regions: ["frostspire"], when: all(day, is("clear")), dur: 120, layer: "road",
    init(e, E) { e.x = ahead(E); },
    draw(e, E, LS) {
      const sx = E.groundX(e.x + e.t * 5 - E.world.camX, VERGE_Y - 4), a = 0.25 + 0.2 * Math.sin(E.t * 1.5);   // stepping slowly along the verge, a stride per 10 px
      blitProp(E, PW.gait("glass-deer", e.t * 5 / 10), sx, VERGE_Y - 4, LS, { alpha: a });
      return sx > -30;
    } },
  { id: "ember-salamander", variants: 3, name: "Ember salamander", tier: "uncommon", regions: any, when: (w) => night(w) && w.piece && (w.piece.kind === "camp" || w.piece.kind === "cook"), dur: 40, layer: "ground",
    // one climbing out of the fire and back; two of them; or one that comes out and scuttles off into the grass
    init(e) { e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      const w = E.world; if (!w.piece) return false;
      if (!E.critterImgs.salamander) E.critterImgs.salamander = PW.critterFrames("salamander");
      const px = w.piece.x - w.camX, u = e.t / e.dur, up = e.v === 2 ? Math.min(1, u * 4) : Math.sin(Math.PI * u);
      const run = e.v === 2 ? Math.max(0, u - 0.25) * 160 : 0, fi = Math.floor((up * 10 + run) / 2) % 2, src = E.critterImgs.salamander[fi];   // a step per 2 px it moves
      EV.stand(E, "crit|salamander|" + fi, src, px + up * 10 + run, Math.round(FEET_Y - 6 - up * 4 + (run ? 4 : 0)) - 1, LS);
      if (e.v === 1) { const up2 = Math.sin(Math.PI * Math.max(0, u - 0.15) / 0.85); EV.stand(E, "crit|salamander|" + fi, src, px - up2 * 9, Math.round(FEET_Y - 5 - up2 * 3) - 1, LS, true); }
      E.emit(Math.round(px + up * 10 + run) - 1, FEET_Y - 9, 2, 1, [255, 128, 51], 0.6);   // the glow along its back, its own light
    } },
  { id: "sleeping-stone", name: "Sleeping stone", tier: "rare", regions: any, when: () => true, dur: 200, layer: "road",
    init(e, E) { e.x = ahead(E); },
    draw(e, E, LS) {
      const sx = E.groundX(e.x - E.world.camX, VERGE_Y), lead = E.world.lead;
      blitProp(E, "stone", sx, VERGE_Y, LS);
      if (lead && Math.abs(lead.x - e.x) < 22) { E.g.fillStyle = PW.litCss([250, 240, 190], LS); E.g.fillRect(E.snap(sx + 2), VERGE_Y - 7, 2, 1);
        E.g.fillStyle = PW.litCss([34, 28, 30], LS); E.g.fillRect(E.snap(sx + 3), VERGE_Y - 7, 1, 1); }   // an eye opens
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
        blitProp(E, "twig" + (moving ? Math.floor((e.mx + k * 0.7) / 1.5) % 2 : 0), x, y, LS);
        if (e.v === 1 && k === 1) { const g = E.g; g.fillStyle = PW.litCss([110, 160, 70], LS); g.fillRect(E.snap(x - 4), y - 13, 9, 2);
          g.fillRect(E.snap(x - 2), y - 14, 5, 1); g.fillStyle = PW.litCss([110, 80, 50], LS); g.fillRect(E.snap(x), y - 11, 1, 3); }
      }
      return E.groundX(e.x - E.world.camX, VERGE_Y) > -50;
    } },
  { id: "cloud-grazers", name: "Cloud-grazers", tier: "rare", regions: ["skyreach"], when: day, dur: 400, layer: "far",
    init(e) { const r = new Rng(e.seed); e.y = r.uniform(40, 90); },
    draw(e, E, LS) { for (let k = 0; k < 3; k++) blitProp(E, "grazer", -40 + e.t * 1.4 + k * 30, e.y + k * 6 + Math.sin(E.t * 0.4 + k) * 2, LS, { par: PW.PAR.skyfar }); } },
  { id: "two-headed-crow", name: "Two-headed crow", tier: "rare", regions: ["emberwood", "bramblemoor"], when: () => true, dur: 200, layer: "road",
    init(e, E) { e.x = ahead(E); },
    draw(e, E, LS) { const sx = E.groundX(e.x - E.world.camX, VERGE_Y);
      blitProp(E, "crow", sx, VERGE_Y + (Math.sin(E.t * 4) > 0 ? 0 : -1), LS, { flip: Math.sin(E.t * 1.7) > 0 }); return sx > -30; } },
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
  { id: "frog-choir", name: "Frog choir", tier: "rare", regions: ["glimmerfen"], when: all(dusk, warm(14)), dur: 240, layer: "back",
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
      if (e.carry === "mule") blitProp(E, PW.gait("mule", e.dist / 14), px + 16, FEET_Y + 5, LS, { flip: true });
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
        const q = p - k * 5 - stop, y = Math.round(G0 + 6 + q);
        if (y <= G0 + 4 || y >= H + 10) continue;
        const moving = stop < 0.05, fi = moving ? Math.floor((q * 1.17 + k * 1.7) / 3) & 1 : 0;
        const s = E.sprite("crit|" + kind + "|" + fi + "|L", fr[fi], LS, E.hazeOfRow(LS, y), true);
        // (over a ford in file, each on the ford's own line as the ground recedes; else three abreast on a slant)
        const bx = e.ford ? E.groundX(e.x - w.camX, y) + (k % 2) * 5 - 2 - s.width / 2 : sx + (k % 3) * 9 - 10 - q * slant + Math.sin(k * 1.9) * 3;
        items.push([y, s, bx, y - s.height + (moving && fi ? -1 : 0)]);
      }
      for (let dg = 0; dg < e.dogs; dg++) {
      const dq = p - 22 - dg * 9 - (e.n - 7) * 2, dogX = sx + 14 - dq * slant + Math.sin(e.t * 0.9) * 16, dir = Math.cos(e.t * 0.9), dfi = Math.floor(e.t * 7) & 1;
      const ds = E.sprite("crit|collie|" + dfi + (dir < 0 ? "|L" : ""), E.critterImgs.collie[dfi], LS, E.hazeOfRow(LS, G0 + 10 + dq), dir < 0), dy = Math.round(G0 + 10 + dq);
      if (dy > G0 + 4 && dy < H + 10) items.push([dy, ds, e.ford ? E.groundX(e.x - w.camX, dy) + 8 + dg * 6 - ds.width / 2 : dogX + dg * 14, dy - ds.height + (dfi ? -1 : 0)]);
      }
      const hq = p - 38 - (e.n - 7) * 4, hy = Math.round(G0 + 12 + hq), frames = (E.charFrames[e.herder] || PW.npcFrames(e.herder)).walk;
      const hfi = Math.floor(Math.max(0, hq) * 1.17 / (PW.STRIDE / frames.length)) % frames.length, hs = E.sprite("char|" + e.herder + "|walk|" + hfi + "|L", frames[hfi], LS, E.hazeOfRow(LS, hy), true);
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
  { id: "fisher", variants: 3, name: "Fisher in a boat", tier: "uncommon", regions: ["glimmerfen", "tidewatch"], when: (w) => dawn(w) || dusk(w), dur: 300, layer: "back",
    // a rowing boat with a bow lantern, a punt poled from the stern, or a little sailing dinghy
    init(e, E) { e.x = startBack(E); e.boat = ["boat", "punt", "dinghy"][new Rng(e.seed + 5).integers(3)]; },
    draw(e, E, LS) {
      const x = backX(E, e), y0 = G0 + (e.boat === "punt" ? 4 : e.boat === "dinghy" ? 6 : 0), dy = Math.round(E.waterLift(x, y0));   // (riding the open water's own swell: engine waterLift)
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
      if (e.v === 1) blitProp(E, "kite-box", kx, ky + 5, LS);
      else { const kc = e.v === 2 ? [84, 138, 232] : [224, 66, 60]; PW.drawn(E, "kite0|" + kc.join(","), 5, 5, E.snap(kx), Math.round(ky) + 2, LS, EV.diamondKite(kc), { ground: VERGE_Y }); }
      if (e.v === 2) for (let j = 1; j < 12; j++) { g.fillStyle = PW.litCss(j % 2 ? [240, 200, 70] : [230, 80, 80], LS);
        const [dx, dy] = K.tail(j); g.fillRect(E.snap(kx + dx), Math.round(ky + 2 + dy), 1, 1); }   // its tail of ribbons, in the wind
      if (!loose) E.pxLine(E.snap(sx + 10), VERGE_Y - 9, E.snap(kx), ky + 2, PW.litCss([226, 226, 222], LS));
      return sx > -60;
    } },
  { id: "woodcutter", variants: 3, name: "Woodcutter", tier: "uncommon", regions: ["emberwood"], when: day, dur: 200, layer: "back",
    // splitting logs by the charcoal mound, two at a crosscut saw, or the log cart loaded and the horse resting
    init(e, E) { e.x = startBack(E); e.smoke = []; e.v = new Rng(e.seed + 5).integers(3); },
    draw(e, E, LS) {
      const x = backX(E, e);
      if (e.v === 1) { blitProp(E, Math.floor(E.t * 1.4) % 2 ? "sawyers" : "sawyers2", x, BACK_Y, LS); return x > -60; }
      if (e.v === 2) { blitProp(E, "logcart", x, BACK_Y, LS); return x > -60; }
      blitProp(E, Math.floor(E.t * 1.6) % 2 ? "woodcutter" : "woodcutter2", x, BACK_Y, LS);
      blitProp(E, "charcoal-mound", x + 34, BACK_Y, LS);   // the charcoal mound
      E.chimneySmoke([[34, BACK_Y - 8, 2]], x, LS, 1);                                // the charcoal mound's smoke, puffing and leaning downwind
      return x > -60;
    } },
  { id: "knight", name: "Knight on a quest", tier: "rare", regions: any, when: day, dur: 20, layer: "ground",
    init(e, E) { e.back = !!E.world.arcs.knightBack; if (!e.back) E.world.arcs.knightBack = E.world.now + 3600e3; else delete E.world.arcs.knightBack; },
    draw(e, E, LS) {
      const x = e.back ? W + 30 - e.t * 60 : -30 + e.t * 60, f = PW.gait("knight", e.t * 60 / 18);   // the horse's legs, a stride per 18 px ridden
      blitProp(E, f, x, FEET_Y + 6, LS, { flip: e.back }); return x > -40 && x < W + 40;
    } },
  { id: "knight-return", name: "Knight on a quest, riding back", tier: "arc", regions: any, when: (w) => w.arcs.knightBack && w.now > w.arcs.knightBack, dur: 1, layer: "none",
    init(e, E) { E.events.force("knight"); } },
  { id: "hermit", name: "Hermit", tier: "rare", regions: ["emberwood", "mycelium"], when: () => true, dur: 300, layer: "back",
    init(e, E) { e.x = startBack(E); },
    draw(e, E, LS) { const x = backX(E, e); blitProp(E, "hermit", x, BACK_Y, LS); return x > -50; } },
  { id: "lost-sprite", name: "Lost sprite", tier: "rare", regions: ["mycelium", "greenmere"], when: day, dur: 3 * 3600, layer: "ground",
    draw(e, E, LS) {                                  // walks with the traveler to the next village, where its family waits
      const w = E.world, lead = w.lead; if (!lead) return true;
      e.x = e.x == null ? w.camX + W + 10 : e.x + ((lead.x - 12) - e.x) * 0.03 + w.speed * (E.dtLast ?? 1 / 30) / 2;
      const home = e.t > e.dur - 120;
      if (home && e.fam == null) e.fam = w.camX + W + 20;
      if (home) e.x += 0.6;
      e.dist = (e.dist || 0) + Math.abs(e.x - (e.px ?? e.x)); e.px = e.x; const st = Math.floor(e.dist / 2) % 2;   // a step per 2 px it covers: feet that stay put
      blitProp(E, "sprite" + st, e.x - w.camX, FEET_Y + 3 + (st ? 0 : 1), LS);
      if (e.fam != null) for (let k = 0; k < 3; k++) blitProp(E, "sprite" + (Math.sin(E.t * 5 + k) > 0.6 ? 1 : 0), e.fam - w.camX + k * 7, FEET_Y + 2 - (Math.sin(E.t * 5 + k) > 0.6 ? 2 : 0), LS);   // its family, jumping for joy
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
prop("harvest-wain", 46, 30, (L) => {
  const gy = 29, wood = [124, 92, 64], sheaf = [222, 186, 102];
  L.material("hay", () => { for (let r = 0; r < 4; r++) for (let c = 0; c < 6 - (r & 1); c++) { const x0 = 3 + c * 4 + (r & 1) * 2, y0 = gy - 12 - r * 3;   // sheaves stacked crosswise, ears out
    L.rect(x0, y0, x0 + 4, y0 + 3, sheaf); L.rect(x0, y0, x0 + 4, y0 + 1, PW.ramp(sheaf, 1.18)); L.px(x0 + 3, y0 + 2, PW.ramp(sheaf, 0.72)); } });
  L.madeOf("wood", () => {
  L.rect(1, gy - 8, 28, gy - 5, wood); L.rect(1, gy - 8, 28, gy - 7, PW.ramp(wood, 1.2));                                // the bed
  for (const wx of [6, 22]) { PW.blob(L, wx, gy - 3, 3.2, 3.2, [92, 70, 52], { seed: wx, rough: 0 }); L.px(wx, gy - 3, [150, 120, 90]); }   // the wheels
  L.line(28, gy - 6, 32, gy - 6, wood);                                                                                     // the shafts
  L.madeOf("cloth",()=>person(L, 14, gy - 21, { body: [110, 100, 80], head: [214, 176, 146], hat: [170, 140, 90], sit: true, arm: "out" }));       // the carter on top
  L.rect(30, gy - 24, 31, gy - 8, mul(wood, 0.9));                                                                          // the lantern pole
  });
  H4(L, 38, gy, [132, 104, 80]);
});
const harvest = PW.CATALOG.find((c) => c.id === "harvest-moon");
if (harvest) Object.assign(harvest, { layer: "back",
  init(e, E) { e.x = startBack(E, 60); e.on = FARMS.includes(E.world.region); },
  draw(e, E, LS) {
    if (!e.on) return true;                           // (the moon alone where nothing is harvested)
    const x = backX(E, e) - e.t * 3, ph = e.t * 3 / 18;
    if (x < -60 || x > W + 60) return true;
    blitProp(E, PW.gait("harvest-wain", ph, 0.15), x, BACK_Y, LS, { flip: true });
    const sw = PW.inWind(E, e.lamp || (e.lamp = {}), x - 8, PW.PAR.near, 3, 3, "lamp glass"), lx = E.snap(x - 8 + sw.lean * 3), ly = BACK_Y - 27;   // the lantern, hung from the pole's end, swinging in the wind (motion.js inWind)
    E.g.fillStyle = PW.litCss([60, 50, 40], LS); E.g.fillRect(lx, ly - 2, 1, 2);
    E.g.fillStyle = PW.lampCss([255, 214, 130], [150, 130, 100], LS, E.lampOn || 0, "lantern"); E.g.fillRect(lx - 1, ly, 2, 2);   // (lit by the hour: its light its own)
    return true;
  } });

// the spring equinox: in the meadow behind the road a blossom tree hung with ribbons, the ribbons streaming out on the
// one wind, and a ring of dancers going round it hand in hand (walking frames, a step by the distance they go)
prop("equinox-tree", 40, 44, (L) => {
  PW.limb(L, 20, 43, 20, 18, 3, [104, 80, 62], 1);
  for (const [x, y, ex, ey] of [[20, 26, 10, 16], [20, 24, 31, 14], [20, 20, 16, 8], [20, 20, 25, 7]]) PW.limb(L, x, y, ex, ey, 1.5, [104, 80, 62], 1);
  for (let k = 0; k < 9; k++) PW.blob(L, 8 + (k % 5) * 6, 8 + Math.floor(k / 5) * 7 + (k % 2) * 2, 6, 4.5, k % 3 ? [250, 214, 226] : [255, 236, 240], { seed: 60 + k, rough: 0.35 });
});
const equinox = PW.CATALOG.find((c) => c.id === "spring-equinox");
const RIBBON = [[230, 80, 90], [250, 200, 80], [110, 170, 230], [140, 200, 110], [250, 250, 240]];
if (equinox) Object.assign(equinox, { layer: "back",
  init(e, E) { e.x = startBack(E, 40); },
  draw(e, E, LS) {
    const x = backX(E, e), g = E.g; if (x < -70 || x > W + 70) return x > -70;
    const ring = (front) => { for (let k = 0; k < 8; k++) { const a = e.t * 0.35 + k * Math.PI / 4, s = Math.sin(a); if ((s >= 0) !== front) continue;   // the far half behind the tree, the near half before it
      const dx = Math.cos(a) * 18, f = Math.floor((e.t * 0.35 * 18 + k * 3) / 2) % PW.NPC_FRAMES, kind = ["dancer", "child", "tealady", "musician"][k % 4];
      const fr = (E.charFrames[kind] || PW.npcFrames(kind)).walk[f];
      EV.stand(E, `char|${kind}|walk|${f}`, fr, x + dx, BACK_Y + Math.round(s * 2), LS, Math.cos(a + Math.PI / 2) < 0); } };
    ring(false);
    blitProp(E, "equinox-tree", x, BACK_Y, LS);
    for (let r = 0; r < 5; r++) { const ox = x - 8 + r * 4, oy = BACK_Y - 32 + (r % 2) * 3; g.fillStyle = PW.litCss(RIBBON[r], LS);   // ribbons off the boughs, blown downwind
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
    if ((e.next -= dt) <= 0 && e.t < e.dur - 300) { e.next = r.uniform(4, 14); const n = 1 + r.integers(3);
      for (let k = 0; k < n; k++) e.p.push({ x: e.src + r.uniform(-40, 40), y: HORIZON - 1, v: r.uniform(2.2, 3.6), ph: r.uniform(0, 6), t: 0 }); }
    for (const p of e.p) { p.t += dt; p.y -= p.v * dt; p.x += (E.life ? E.life.driftAt(Math.max(0, Math.min(W, p.x)), PW.PAR.far, Math.max(2, (HORIZON - p.y) / PW.CAM.pxPerM(PW.PAR.far))) : 0) * dt;   // (carried by the air at its height, out over the far land: life.driftAt)
      const up = Math.max(0, Math.min(1, (HORIZON - p.y) / HORIZON)), lv = 1 - 0.6 * up, x = E.snap(p.x), y = Math.round(p.y);
      if (up < 0.5) E.emit(x, y - 1, 2, 2, [255, 196, 110], lv); else E.emit(x, y, 1, 1, [255, 196, 110], lv);   // smaller with height (detail by distance)
      E.fx.glow.draw(E.g, x * 2 + 1, y * 2, 1, [255, 180, 100], 0.6 * lv, true, false, null, 1 - 0.5 * up); }   // (its halo; its light is its pixels', E.emit)
    e.p = e.p.filter((p) => p.y > 4);
    return true;
  } });
})(typeof self !== "undefined" ? self : this);
