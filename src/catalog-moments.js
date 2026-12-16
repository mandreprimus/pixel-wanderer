/* Pixel Wanderer catalog: the traveler's small moments - stops, from a pause of seconds to a
 * night at an inn. Each is a set piece (world.js piece) with its props drawn here:
 *   MOMENTS: { kind, weight, dur [lo, hi] s, sit, when(w), regions }
 *   PIECES[kind]: { layer, draw(piece, E, LS) }   piece.x is where it happens, piece.t its age
 *   stands: its prop stands in the landscape, put up ahead (engine.standAt); span [dx0, dx1]: the prop's footprint
 *   from piece.x, kept clear of framing shapes (checks.js holds every standing piece to having one) */
(function (G) {
"use strict";
const PW = G.PW;
const { W, H, HORIZON, G0, HW, HH, Rng, EV, prop, blitProp, person, cottage, hash01 } = PW;
const { day, night, dusk, dawn, is, season, warm, cold, snowLies, blooming, inLeaf, turning, insects, breeding, migrating, all, calm, windy, FEET_Y, midday } = EV;
const any = null;
const VERGE_Y = Math.floor(H * 0.83);
const sx = (E, p, dx = 0, y = VERGE_Y) => E.groundX(p.x - E.world.camX + dx, y);   // on the receding ground at the verge's row (where the stops' things stand)
/* A tune's notes rising from the player and drifting off: one on each beat the tune plays (a pure function of the stop's
 * own time, so a phrase, a rest, a run - never dice thrown each frame), in a pale ink lit by the scene. */
const notes = (E, p, x, y, LS) => {
  const beat = 0.45, b1 = Math.floor(p.t / beat), seed = (p.seed || 7) % 9973; E.g.fillStyle = PW.litCss([246, 240, 214], LS);
  for (let b = Math.max(0, b1 - 7); b <= b1; b++) { if (hash01(b, seed) < 0.55 || hash01(b >> 3, seed + 1) < 0.2) continue;   // its notes, and a bar's rest now and then
    const age = p.t - b * beat, nx = E.snap(x + Math.sin(age * 3 + b) * 2), ny = Math.round(y - age * 7); E.g.fillRect(nx, ny, 1, 2); E.g.fillRect(nx + 1, ny - 2, 1, 2); }
};

prop("fiddler", 20, 20, (L) => { L.rect(3, 14, 15, 19, [110, 80, 56]); L.rect(3, 14, 15, 15, [150, 116, 84]); PW.npcOnto(L, "musician", 9, 14, { pose: "sit" });
  L.line(11, 5, 17, 9, [160, 110, 60]); L.line(12, 3, 18, 6, [220, 210, 190]); });
prop("tea-stall", 40, 26, (L) => {                       // a striped awning over a plank counter, the kettle and cups out
  PW.npcOnto(L, "tealady", 28, 21);
  L.madeOf("wood",()=>{
  PW.planks(L, 4, 17, 36, 26, [140, 100, 70]); L.rect(4, 17, 36, 18, PW.mul([140, 100, 70], 1.2));
  L.rect(4, 6, 6, 26, [96, 70, 50]); L.rect(34, 6, 36, 26, [96, 70, 50]);
  });
  L.hang(20,2,()=>L.panel("cloth",1,()=>{
  for (let r = 0; r < 5; r++) for (let dx = -3 + r; dx < 43 - r; dx++) L.px(dx, 2 + r, Math.floor((dx + 3) / 4) % 2 ? PW.mul([190, 70, 60], r < 2 ? 1.15 : 1) : [244, 236, 220]);
  for (let dx = 0; dx < 40; dx++) if (dx % 4 !== 3) L.px(dx, 7, PW.mul([190, 70, 60], 0.8));
  }),"cloth");
  L.panel("metal",1,()=>{
  L.rect(10, 13, 15, 17, [150, 150, 160]); L.rect(14, 14, 16, 15, [150, 150, 160]); L.rect(11, 12, 13, 13, [110, 110, 120]);   // the kettle
  });
  L.panel("unglazed pottery",1,()=>{
  for (const cx of [18, 21]) { L.rect(cx, 15, cx + 2, 17, [240, 236, 226]); L.px(cx + 1, 15, [160, 110, 70]); }                   // cups of tea
  });
});
prop("signpost", 16, 20, (L) => {                         // two arms, planed and lit along their tops, on a post with a shaded side
  PW.limb(L, 8, 20, 8, 4, 3, [110, 80, 56], 1);
  for (const [x0, x1, y, tip] of [[2, 14, 4, 15], [1, 12, 9, 0]]) {
    PW.planks(L, x0, y, x1, y + 3, [176, 136, 94]); L.rect(x0, y, x1, y + 1, PW.mul([176, 136, 94], 1.15));
    L.px(tip, y + 1, [176, 136, 94]);
    for (let k = x0 + 2; k < x1 - 1; k += 3) L.px(k, y + 1, [120, 90, 64]);   // letters too small to read
  }
});
prop("journal", 6, 4, (L) => { L.rect(0, 0, 6, 4, [150, 60, 50]); L.rect(3, 0, 4, 4, [240, 230, 210]); }, false);
prop("snowman0", 12, 8, (L) => PW.blob(L, 6, 5, 5, 3, [240, 244, 250], { seed: 1, rough: 0.1 }));
prop("snowman1", 12, 14, (L) => { PW.blob(L, 6, 10, 5, 4, [240, 244, 250], { seed: 1, rough: 0.1 }); PW.blob(L, 6, 4, 3.5, 3.5, [240, 244, 250], { seed: 2, rough: 0.1 }); });
prop("snowman2", 16, 20, (L) => { PW.blob(L, 8, 15, 6, 5, [240, 244, 250], { seed: 1, rough: 0.1 });
  PW.blob(L, 8, 8, 4.5, 4, [240, 244, 250], { seed: 2, rough: 0.1 }); PW.blob(L, 8, 3, 3, 3, [240, 244, 250], { seed: 3, rough: 0.1 });
  L.px(7, 2, [20, 20, 20]); L.px(9, 2, [20, 20, 20]); L.px(10, 3, [240, 140, 40]); L.line(12, 8, 15, 5, [110, 80, 56]); });
prop("inn", 70, 46, (L) => {
  PW.house(L, 4, 45, 62, { seed: 99, style: "timber", kind: "tile", wall: [214, 196, 166], roof: [126, 74, 58], wallH: 18, door: true });
  L.rect(48, 4, 50, 18, [90, 70, 56]); L.rect(44, 6, 50, 7, [90, 70, 56]);                   // the sign on its bracket
  L.rect(50, 8, 60, 14, [200, 160, 80]); L.rect(50, 13, 60, 14, [160, 120, 60]); L.rect(53, 10, 57, 12, [120, 70, 50]);
  for (const wx of [12, 22, 40, 50]) PW.windowAt(L, wx, 31, 4, 4, [214, 196, 166], { box: wx % 20 ? [230, 90, 110] : null });
  L.rect(2, 44, 4, 46, [110, 80, 56]); L.rect(66, 40, 68, 46, [110, 80, 56]);                  // a bench and a barrel
});
/* The castle you sleep in once in a long while, and the one on the hill: towers of coursed stone with
 * lit battlements, curtain walls, lit windows at night, a gatehouse; the far towers drawn first and
 * a step darker, so the keep stands in front. */
prop("castle-l", 110, 80, (L) => {
  const st = [196, 190, 182], back = PW.mul(st, 0.86);
  PW.tower(L, 30, 70, 10, 50, { col: back, seed: 3, roof: [96, 100, 124], slits: 2 }); PW.tower(L, 80, 70, 10, 46, { col: back, seed: 4, roof: [96, 100, 124], slits: 2 });
  PW.masonry(L, 14, 40, 96, 80, PW.mul(st, 0.95), { seed: 5, moss: [100, 130, 80] });
  for (let x = 13; x < 97; x += 6) { PW.masonry(L, x, 35, x + 3, 40, st, { seed: x }); L.rect(x, 35, x + 3, 36, PW.mul(st, 1.2)); }
  PW.tower(L, 14, 80, 16, 60, { col: st, seed: 6, slits: 3 }); PW.tower(L, 96, 80, 16, 60, { col: st, seed: 7, slits: 3 });
  PW.tower(L, 55, 80, 18, 50, { col: st, seed: 8, slits: 0, roof: [86, 92, 118], flag: [60, 90, 170] });
  for (let r = 0; r < 20; r++) for (let dx = -7; dx <= 7; dx++) if (r > 6 || dx * dx + (6 - r) ** 2 < 50) L.px(55 + dx, 60 + r, r === 19 ? [50, 40, 34] : [70, 50, 40]);   // the gate's round arch
  for (let k = 0; k < 7; k++) L.rect(48 + k * 2, 66, 49 + k * 2, 80, [40, 36, 34]);                                     // portcullis
  for (const wx of [26, 38, 72, 84]) PW.windowAt(L, wx, 50, 3, 4, st);
  for (const wx of [52, 56]) PW.windowAt(L, wx, 40, 2, 4, st);
});
prop("castle-s", 30, 22, (L) => { const st = [150, 150, 160]; PW.masonry(L, 5, 11, 25, 22, PW.mul(st, 0.95), { seed: 1 });
  for (const [tx, h] of [[5, 16], [15, 22], [25, 16]]) PW.tower(L, tx, 22, 6, h - 2, { col: st, seed: tx, slits: 0 }); });
prop("castle-m", 60, 44, (L) => {
  const st = [176, 172, 168];
  PW.masonry(L, 8, 22, 52, 44, PW.mul(st, 0.95), { seed: 2 });
  for (const [tx, h] of [[8, 30], [52, 30]]) PW.tower(L, tx, 44, 10, h, { col: st, seed: tx, slits: 1 });
  PW.tower(L, 30, 44, 12, 26, { col: st, seed: 30, slits: 1, roof: [96, 100, 124] });
  L.rect(27, 36, 33, 44, [70, 50, 40]); L.rect(28, 35, 32, 36, [70, 50, 40]);
});
prop("cairn-base", 20, 4, (L) => L.rect(2, 0, 18, 4, [130, 126, 120]));

// Sample the same silhouette at all three distances. Keep its local
// pigments and facings until farProp groups the tones in the haze.
const innFixtures=new Map();
function hillPlace(region,size){
  if(region==="greenmere") return size;
  const key=region+"|"+size;
  if(PW.propReady(key))return key;
  const full=prop(region+"|castle-l",110,92,L=>{
    const fixtures=[];
    PW.hillInn(L,region,fixtures);
    innFixtures.set(region,fixtures);
  },false);
  if(size==="castle-l")return key;
  const scale=size==="castle-m"?2:4;
  prop(key,Math.ceil(full.w/scale),full.h/scale,L=>{
    for(let j=0;j<L.H;j++)for(let i=0;i<L.W;i++){
      const k=(j*scale+scale-1)*full.w+i*scale;
      if(!full.rgba[k*4+3])continue;
      L.matId=full.mid?.[k];
      L.hit(i,j,0,full.nrec?.[k*2]||0,full.nrec?.[k*2+1]||0,full.rgba.subarray(4*k,4*k+3),full.emit[k]);
    }
  },false);
  return key;
}
const lodge = (name, span) => ({                      // the inn (or the castle) at night: in they go, out at dawn
  layer: "road", stands: true, span,
  draw(p, E, LS) {
    const w = E.world, x = sx(E, p, 10);
    blitProp(E, name==="castle-l"?hillPlace(w.region,name):name, x, Math.floor(H * 0.835), LS);
    if (LS.night > .2) {
      const lamps=name==="castle-l" && innFixtures.get(w.region);
      const floor=Math.floor(H*.835);
      if(lamps?.length){
        for(const [dx,dy,colour,radius] of lamps) E.light([x-55+dx,floor-91+dy,colour,radius,1]);
      } else E.light([x,floor-14,[1,.75,.4],46,1]);
    }
    w.hideParty = p.t > 6 && p.left > 4;
    if (w.sun()[0] > -5 && p.t > 10 && p.left > 4) p.left = 4;      // morning: out they come
  } });

PW.MOMENTS.push(
  { kind: "listen", weight: 1.2, dur: [60, 120], sit: true, when: dusk },
  { kind: "tea", weight: 0.8, dur: [60, 120], sit: true, when: day, regions: ["frostspire"] },
  { kind: "post", weight: 0.3, dur: [8, 14], sit: false, when: () => true },
  { kind: "signpost", weight: 1.5, dur: [8, 20], sit: false, when: () => true },
  { kind: "map", weight: 1.5, dur: [10, 20], sit: false, when: (w) => !["rain", "storm"].includes(w.weather) },
  { kind: "pet", weight: 0.8, dur: [15, 30], sit: true, when: day },
  { kind: "snowman", weight: 0.6, dur: [70, 120], sit: false, when: (w) => snowLies(w) && day(w), regions: ["frostspire", "greenmere", "bramblemoor"] },
  { kind: "flower", weight: 0.8, dur: [6, 10], sit: true, when: (w) => day(w) && (blooming(w) || inLeaf(w)) && w.arcs.flowerDay !== PW.dayOrdinal(w.now), regions: ["greenmere", "jadestep", "bramblemoor"] },
  { kind: "skip", weight: 1.0, dur: [20, 40], sit: false, when: (w) => calm(w) && day(w), regions: ["glimmerfen", "tidewatch"] },
  { kind: "leaf", weight: 0.8, dur: [8, 14], sit: false, when: turning, regions: ["emberwood"] },
  { kind: "sneeze", weight: 0.5, dur: [3, 5], sit: false, when: (w) => cold(5)(w) || blooming(w) },
  { kind: "journal", weight: 0.8, dur: [60, 150], sit: true, when: dusk },
  { kind: "nap", weight: 0.5, dur: [120, 240], sit: true, when: (w) => midday(w) && warm(20)(w), regions: ["greenmere", "emberwood"] },
  { kind: "flute", weight: 0.4, dur: [40, 80], sit: true, when: dusk },
  { kind: "offering", weight: 1.0, dur: [12, 20], sit: false, when: () => true, regions: ["frostspire", "skyreach"] },
  { kind: "inn", weight: 1.5, dur: [12 * 3600, 12 * 3600], sit: false, when: (w) => { const h = w.date().getHours(); return h >= 0 && h < 4; } },
  { kind: "castle-night", weight: 50, dur: [12 * 3600, 12 * 3600], sit: false, when: (w) => w.arcs.castleNight === PW.dayOrdinal(w.now) && w.sun()[0] < -2 && w.date().getHours() >= 12 },
);

Object.assign(PW.PIECES, {
  listen: { layer: "road", stands: true, span: [4, 24], draw(p, E, LS) { const x = sx(E, p, 14); blitProp(E, "fiddler", x, VERGE_Y + 2, LS, { flip: true }); notes(E, p, x, VERGE_Y - 12, LS); } },
  tea: { layer: "road", stands: true, span: [-2, 38], draw(p, E, LS) {
    const x = sx(E, p, 18); blitProp(E, "tea-stall", x, VERGE_Y + 1, LS);
    if (E.life && E.life.air) E.life.air.add("steam", x - 6, VERGE_Y - 15, 7 * (E.dtLast ?? 1 / 30));   // the kettle's steam, into the one air
  } },
  post: { layer: "road", stands: true, span: [-1, 9], draw(p, E, LS) { blitProp(E, "postbox", sx(E, p, 4), VERGE_Y + 2, LS);
      if (p.t > 3 && p.t < 5) { E.g.fillStyle = PW.litCss([244, 240, 230], LS); E.g.fillRect(E.snap(sx(E, p, 1)), VERGE_Y - 10, 3, 2); } } },
  signpost: { layer: "road", stands: true, span: [-2, 14], draw(p, E, LS) { blitProp(E, "signpost", sx(E, p, 6), VERGE_Y + 2, LS); } },
  map: { layer: "ground", draw(p, E, LS) {
    const lead = E.world.lead; if (!lead) return;
    const x = lead.x - E.world.camXf + 3, flap = Math.sin(E.t * 9) > 0.3 ? 1 : 0;   // the wind fights back
    E.g.fillStyle = PW.litCss([236, 220, 176], LS); E.g.fillRect(E.snap(x), FEET_Y - 14 - flap, 8, 5 + flap);
    E.g.fillStyle = PW.litCss([150, 110, 80], LS); E.g.fillRect(E.snap(x + 3), FEET_Y - 13, 1, 3);
  } },
  drink: { layer: "road", draw() {} },               // the stream is part of the land (regions.js stream); they just stop at it
  pet: { layer: "road", draw(p, E, LS) {
    const hs = PW.homesOf(E.world.region).map((x) => x[0]), tame = hs.filter((k) => ["sheep", "pony", "goat", "rabbit", "crab", "snail", "frog", "salamander", "beetle"].includes(k)), kinds = tame.length ? tame : hs.length ? hs : ["rabbit"], kind = kinds[p.seed % kinds.length];   // (one of the land's own that will come to a hand: ecology.js)
    if (!E.critterImgs[kind]) E.critterImgs[kind] = PW.critterFrames(kind);
    EV.stand(E, `crit|${kind}|0`, E.critterImgs[kind][0], sx(E, p, 4, FEET_Y + 1), FEET_Y + 1, LS, true);
  } },
  snowman: { layer: "road", stays: true, draw(p, E, LS) { const stage = Math.min(2, Math.floor(p.t / (p.player ? 7 : 25))); /* (a player's: takes shape in a quarter minute, so it reads as what it is) */ blitProp(E, "snowman" + stage, sx(E, p, 10), FEET_Y + 1, LS); } },
  flower: { layer: "road", draw(p, E) { if (p.t > 3) E.world.arcs.flowerDay = PW.dayOrdinal(E.world.now); } },
  skip: { layer: "back", draw(p, E, LS) {                          // three skips, then five, on the open water behind
    const w = E.world, party = w.cast.find((t) => t.state === "party");
    if (party && E.lakes.at(w.scene, E.snap(party.x - w.camXf) + 30)) return;   // a pond at hand: the engine throws them there (skipStone: its wave field)
    const g = E.g, x0 = sx(E, p, 0) * 0.55 + W * 0.2, n = (Math.floor(p.t / 8) % 2) ? 5 : 3, t = p.t % 8;
    g.fillStyle = PW.litCss([214, 232, 244], LS);
    for (let k = 0; k < n; k++) {
      const tk = t - k * 0.5; if (tk < 0 || tk > 2.6) continue;
      const rx = x0 + k * 18 * (1 - k * 0.08), r = Math.min(6, tk * 4);
      E.pxRing(rx, G0 - 4, r, r * 0.3, 1 - tk / 2.8);   // each ring spreading and breaking up
    }
  } },
  leaf: { layer: "ground", draw(p, E, LS) {                          // reaches out; usually misses
    const lead = E.world.lead; if (!lead) return;
    const f = Math.min(1, p.t / (p.left + p.t)), x = lead.x - E.world.camXf + 4 + Math.sin(p.t * 3) * 6 + (p.seed % 3 ? f * 8 : 0), y = 40 + f * (FEET_Y - 52);
    E.g.fillStyle = PW.litCss([230, 110, 40], LS); E.g.fillRect(E.snap(x), Math.round(y), 2, 1);
  } },
  sneeze: { layer: "ground", draw(p, E, LS) {
    const lead = E.world.lead; if (!lead) return;
    if (p.t > 1.2 && !p.puffed && E.life && E.life.air) { p.puffed = true; E.life.air.add("steam", lead.x - E.world.camXf + 8, FEET_Y - 13, 1.6); }   // the sneeze: a puff into the one air
    if (p.t > 1.2) {                                              // and a startled bird
      const fly = E.flyFrames || (E.flyFrames = PW.birdFlyFrames()), fi = Math.trunc(p.t * 12) % 2, s = E.sprite("fly|songbird|" + fi, fly[fi], LS, E.hazeOfRow(LS, VERGE_Y));   // wings beating as it goes
      E.blit(s, E.snap(sx(E, p, 20 + (p.t - 1.2) * 40)), Math.round(VERGE_Y - (p.t - 1.2) * 30 - s.height));
    }
  } },
  journal: { layer: "ground", draw(p, E, LS) { const lead = E.world.lead; if (lead) blitProp(E, "journal", lead.x - E.world.camXf + 5, FEET_Y - 5, LS); } },
  vista: { layer: "road", draw() {} },                  // sitting with the view (world.js; the view itself is the vista)
  sunset: { layer: "road", draw(p, E) { const el = E.world.sun()[0]; if ((p.dawn ? el > 9 : el < -3) && p.left > 5) p.left = 5; } },   // until the sun is down, or well up
  nap: { layer: "ground", draw(p, E, LS) {                             // a butterfly lands on them
    const lead = E.world.lead; if (!lead) return;
    const land = Math.min(1, p.t / 20), x = lead.x - E.world.camXf + (1 - land) * 30 + Math.sin(E.t * 3) * 4 * (1 - land), y = FEET_Y - 10 - (1 - land) * 20;
    E.g.fillStyle = PW.litCss([250, 200, 80], LS); E.g.fillRect(E.snap(x), Math.round(y), Math.sin(E.t * 12) > 0 || land >= 1 ? 3 : 1, 2);
  } },
  flute: { layer: "ground", draw(p, E, LS) {
    const lead = E.world.lead; if (!lead) return;
    notes(E, p, lead.x - E.world.camXf + 6, FEET_Y - 12, LS);
    if (!p.called && p.t > 5) { p.called = true; E.critterLeft = 0; }   // the animals drift closer
  } },
  offering: { layer: "road", stands: true, span: [0, 20], draw(p, E, LS) {                    // a cairn that grows each time the traveler passes
    const a = E.world.arcs; if (!p.added && p.t > 6) { p.added = true; a.cairn = Math.min(30, (a.cairn || 3) + 1); }
    const n = a.cairn || 3, x = sx(E, p, 10), g = E.g;
    blitProp(E, "cairn-base", x, VERGE_Y + 1, LS);
    for (let k = 0; k < n; k++) {
      const w = Math.max(2, 12 - k * 0.6), y = VERGE_Y - 3 - k * 2;
      g.fillStyle = PW.litCss([150 - (k % 3) * 12, 146 - (k % 3) * 12, 140 - (k % 3) * 10], LS);
      g.fillRect(E.snap(x - w / 2 + (hash01(k, 7) - 0.5) * 2), y, Math.round(w), 2);
    }
  } },
  inn: lodge("inn", [-25, 45]),
  "castle-night": lodge("castle-l", [-45, 55]),
});

PW.CATALOG.push(
  { id: "hat-blown", name: "Hat blown off", tier: "rare", regions: ["greenmere", "skyreach", "tidewatch"], when: windy, dur: 12, layer: "ground",
    draw(e, E, LS) {
      const lead = E.world.lead; if (!lead) return false;
      const x = lead.x - E.world.camXf + 6 + Math.min(e.t, 6) * 12, y = FEET_Y - 16 - Math.sin(Math.min(e.t, 6) / 6 * Math.PI) * 18;
      E.g.fillStyle = PW.litCss([120, 70, 50], LS); E.g.fillRect(E.snap(x), Math.round(y), 5, 2);
      if (e.t > 6) lead.x += 22 * (E.dtLast ?? 1 / 30) / 2;                 // a short chase
    } },
  { id: "castle-hill", name: "The place on the hill", tier: "rare", regions: any, when: (w) => dawn(w) && w.arcs.castleNight !== PW.dayOrdinal(w.now), dur: 18 * 3600, layer: "far",
    init(e, E) { E.world.arcs.castleNight = PW.dayOrdinal(E.world.now); },
    draw(e, E, LS) {                                  // on the horizon at dawn, closer by noon, reached at dusk
      const h = E.world.hour();
      if (E.world.sun()[0] < -2 && h > 12) return;     // they've arrived: the inn moment takes over
      const big = h >= 15 ? "castle-m" : "castle-s", x = W * 0.78 - (h - 7) * 4;
      const R = PW.seasonReg(E.world.region, E.world.scene[1]), kn = "knoll|" + E.world.region + "|" + E.world.season, gy = Math.round(HORIZON - (big === "castle-m" ? 6 : 12));
      if (!PW.propReady(kn)) PW.prop(kn, 90, 26, (L) => { for (let x = 0; x < 90; x++) { const t = Math.abs(x - 45) / 45, top = 25 - 22 * Math.pow(Math.max(0, 1 - t * t), 0.8);   // a knoll in the far hills' own colour
        for (let y = Math.ceil(top); y < 26; y++) L.put(y * 90 + x, y < top + 1.5 ? PW.ramp(R.far, 1.1) : R.far); } }, false);
      PW.blitFar(E, kn, x, gy + 22, LS);                                                       // the hill it stands on, then the castle, both at the far hills' distance and detail
      PW.blitFar(E, hillPlace(E.world.region,big), x, gy, LS);
    } },
);

/* Reedwater Reaches (regions.js, the river country) shares what belongs by water and in farm country. */
for (const c of PW.CATALOG) if (Array.isArray(c.regions) && ["fisher", "frog-choir", "lake-lanterns", "fog-river", "dragonflies", "moss-turtle",
  "hamlet", "market", "kite-children", "painter", "shepherd", "glow-tide", "wisps", "jellies", "lantern-moths", "heat-lightning", "moonbow"].includes(c.id) && !c.regions.includes("reedwater")) c.regions.push("reedwater");
for (const k of ["wanderer", "pilgrim"]) if (PW.CHARS[k] && !PW.CHARS[k].home.includes("reedwater")) PW.CHARS[k].home.push("reedwater");
/* Applewick Vale, the farm country, shares the farmland's people, towns and days out. */
for (const c of PW.CATALOG) if (Array.isArray(c.regions) && ["hamlet", "windmills", "market", "picnic", "kite-children", "shepherd", "painter", "circus",
  "peddler", "kites", "balloons", "watchtower", "fellow", "courier", "woodcutter", "harvest-moon", "dragonflies", "frog-choir"].includes(c.id) && !c.regions.includes("applewick")) c.regions.push("applewick");
for (const k of ["wanderer", "fox", "lamplighter"]) if (PW.CHARS[k] && !PW.CHARS[k].home.includes("applewick")) PW.CHARS[k].home.push("applewick");
/* What belongs to the open country - a picnic on the grass, someone asleep under a tree, a painter at an easel, children
 * with a kite, things in the verge - is not met inside a town (its street is cobbles and doorsteps). */
const COUNTRY = ["picnic", "sleeper", "cartographer", "painter", "kite-children", "twig-sprites", "sleeping-stone", "puffballs", "fallen-tree",
  "shepherd", "glass-deer", "two-headed-crow", "fairy-ring", "forest-shrine", "old-tree", "hermit", "woodcutter", "giants-garden", "rabbit-knights",
  "paper-meadow", "bell-forest", "glass-grove"];
for (const c of PW.CATALOG) if (COUNTRY.includes(c.id)) { const w0 = c.when; c.when = (w) => !(PW.inTown && PW.inTown(w)) && (!w0 || w0(w)); }
})(typeof self !== "undefined" ? self : this);
