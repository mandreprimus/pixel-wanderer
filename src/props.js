/* Pixel Wanderer: props for the catalog - buildings, people, boats, beasts - drawn once with the
 * Layer API, outlined like the travelers, cached, then lit by the scene like any sprite.
 *
 *   prop(name, w, h, draw, outline)   build (once) and return { w, h, rgba, emit }
 *   blitProp(E, name, x, y, LS, o)    draw it with its feet-centre at (x, y), low-res coords
 *   person(L, x, gy, o)               a small figure (arch.js), for the people on the road
 *   decorate(E, traveler, ...)        what a traveler carries: a new hat, a flower, a trinket */
(function (G) {
"use strict";
const PW = G.PW;
const { Layer, mul, hash01, G0 } = PW;
const cache = new Map(), poses = new Set();
PW.propCache = cache;

/* Small props drawn by hand as pixel grids : these replace the generated
 * drawing of the same name wherever it is defined. Light from the upper right; h highlight, s shade. */
const HAND = {
  stone: [["....hhhhh.....", "..hhGGGGGGh...", ".hGGGGGGGGGGh.", "hGGgGGGGGGGGGs", "GGGGGGGGgGGGss", "sGGGGGGGGGGsss", ".sssssssssss.."],
    { h: [178, 174, 180], G: [134, 130, 138], g: [104, 100, 110], s: [90, 88, 100] }],
  "cairn-base": [["....hhhhhhhh......", "..hhGGGGGGGGhh....", "hhGGGGGGgGGGGGGh..", "GGGGGGGGGGGGGGGGs.", "ssssssssssssssssss"],
    { h: [176, 170, 162], G: [134, 128, 120], g: [100, 96, 90], s: [88, 84, 80] }],
  // (the first stage the snowball rolled up for the bottom, round, its shade side and its rolled crust - a low heap read as
  // a dark lump on the road)
  snowman0: [["....hhhh....", "..hhWWWWh...", ".hWWWWWWWs..", ".hWWWWWWWWs.", "hWWWWWWWWWs.", "WWWWWWsWWWs.", "WWWWWWWWWss.", "sWWWWWWWsss.", ".sWWWWWsss..", "..sssssss..."],
    { h: [255, 255, 255], W: [234, 240, 248], s: [176, 190, 214] }],
  snowman1: [["....hhh.....", "...hWWWh....", "...WWWWs....", "...sWWss....", "...hhhhh....", "..hWWWWWh...", ".hWWWWWWWh..",
    "hWWWWWWWWWs.", "WWWWWWWWWss.", "sWWWWWWWsss.", ".sssssssss.."], { h: [255, 255, 255], W: [234, 240, 248], s: [176, 190, 214] }],
  snowman2: [[".....kkk........", "....kkkkk.......", ".....hhh........", "....hWyWyh......", "....WWWWOO......", "....sWWWs.......", "....RRRRRr......",
    "...hWWWWWh...b..", "..hWWWkWWWh.b...", "..WWWWWWWWsb....", "..sWWWkWWss.....", "...hhhhhhh......", "..hWWWWWWWh.....", ".hWWWWkWWWWh....",
    "hWWWWWWWWWWWs...", "WWWWWWWWWWWss...", "sWWWWWWWWWsss...", ".sssssssssss...."],
    { h: [255, 255, 255], W: [234, 240, 248], s: [176, 190, 214], y: [24, 24, 30], O: [240, 140, 40], k: [44, 40, 48], R: [200, 60, 54], r: [140, 40, 36], b: [110, 80, 56] }],
  /* the game's toys (game.js): a sandcastle patted up in three stages, a dam's stones, a diamond kite */
  // (its first stage a bucket's turret upturned and lifted off, the pail's ridges in it, the spade stuck in beside it - a
  // low heap read as a pale bun)
  sandcastle0: [["...hhhhh....", "...SSSSSs...", "...dddddsr..", "...SSSSSsr..", "..hSSSSSSsr.", "..SSdSSdSsr.", "..SSSSSSSsR.", ".hSSSSSSSSsR", ".sssssssssss"],  { h: [246, 230, 186], S: [224, 200, 150], s: [180, 152, 108], d: [140, 112, 80], R: [200, 60, 54], r: [150, 44, 40], b: [110, 80, 56] }],
  sandcastle1: [["..hh......hh....", "..SS......SS....", ".hSSh....hSSh...", ".SSSs....SSSs...", ".SSSShhhhSSSs...", ".SSSSSSSSSSSs...", "hSSSSSddSSSSSs..", "SSSSSdddSSSSss..", "sSSSSdddSSSsss..", ".sssssssssssss.."], { h: [246, 230, 186], S: [224, 200, 150], s: [180, 152, 108], d: [140, 112, 80], R: [200, 60, 54], r: [150, 44, 40], b: [110, 80, 56] }],
  sandcastle2: [["......Rr........", "......RRr.......", "......b.........", "......b.........", "..hh.hSSh..hh...", "..SS.SSSs..SS...", ".hSShSSSshhSSh..", ".SSSSSSSSSSSSs..", ".SSSSSdSSSSSSs..", ".SSSSSSSSSSSSs..", "hSSSSSddSSSSSSs.", "SSSSSdddSSSSSss.", "sSSSSdddSSSSsss.", ".ssssssssssssss."], { h: [246, 230, 186], S: [224, 200, 150], s: [180, 152, 108], d: [140, 112, 80], R: [200, 60, 54], r: [150, 44, 40], b: [110, 80, 56] }],
  "dam-stones": [["...hh....hhh..hh..", "..hGGh..hGGGhhGGh.", ".hGGGGhhGGgGGGGGGs", "hGGgGGGGGGGGGgGGss", "sssssssssssssssss."], { h: [178, 174, 180], G: [134, 130, 138], g: [104, 100, 110], s: [90, 88, 100] }],
  kite: [["...R...", "..RRr..", ".RRRrr.", "RRRYrrr", ".RRrrr.", "..Rrr..", "...r..."], { R: [220, 70, 60], r: [168, 48, 44], Y: [250, 220, 110] }],
  twig0: [["..gG..", "..Gg..", "..bB..", ".bbBy.", "b.bB.b", "..bB..", ".b..b.", ".b..b.", "b....b"],
    { g: [90, 150, 60], G: [140, 200, 90], b: [110, 80, 50], B: [164, 124, 78], y: [24, 20, 16] }],
  twig1: [["..gG..", "..Gg..", "..bB..", ".bbBy.", "b.bB.b", "..bB..", "..bb..", ".b..b.", ".b..b."],
    { g: [90, 150, 60], G: [140, 200, 90], b: [110, 80, 50], B: [164, 124, 78], y: [24, 20, 16] }],
  puff0: [["..hhh...", ".hWWWh..", "hWWWWWs.", "WWWdWWs.", "sWWWWss.", ".ssss..."], { h: [252, 244, 228], W: [226, 214, 190], d: [200, 186, 160], s: [168, 152, 126] }],
  puff1: [["........", "..d.d...", "...d....", "..dss...", ".sWWs...", ".ssss..."], { W: [214, 200, 172], d: [236, 226, 206], s: [160, 144, 118] }],
  crow: [["......hKK...", ".....KKKyY..", "..hhhKKK....", ".KKKKKKKK...", "KKKKKKKs....", ".KKKKss.....", "...ss.......", "...Y.Y......", "..YY.YY....."],
    { K: [40, 36, 48], h: [96, 92, 124], s: [22, 20, 28], y: [230, 230, 230], Y: [200, 170, 60] }],
  journal: [["hhhhhhh.", "RRRRRRRp", "RRRwRRRp", "RRRRRRRp", "sssssss."], { h: [210, 112, 92], R: [160, 62, 52], s: [100, 36, 30], w: [236, 210, 120], p: [240, 230, 210] }],
  sprite: [["..gGg..", ".gGGGg.", "gggggGg", ".SyySh.", ".SSSSS.", "..BBB..", ".BBBBB.", "..B.B..", "..b.b.."],
    { g: [60, 130, 60], G: [110, 190, 90], S: [236, 200, 160], h: [250, 226, 196], y: [20, 20, 20], B: [120, 200, 120], b: [60, 120, 70] }],
  dog: [["...........k..", "..........kkk.", "k.........kyWN", ".k.hhhhhhkWWW.", "..kkkkkkkkWW..", "..WWkkkkkkW...", "..kk....kk....", "..k.....k....."],
    { k: [52, 44, 40], h: [104, 94, 88], W: [240, 236, 226], y: [20, 16, 16], N: [20, 16, 16] }],
  "glass-deer": [["..........a..a..", "..........aa.a..", "...........aaa..", "...........hWW..", "...........WWyW.", "..hhhhhhhhWWW...", ".hWWWWWWWWWW....",
    ".WWWWWWWWWWs....", ".sWWWWWWWWss....", "..sssssssss.....", "..LL.....LL.....", "..L.L....L.L....", "..L.L....L.L....", "..L..L...L..L..."],
    { h: [250, 254, 255], W: [214, 232, 248], s: [150, 190, 224], a: [240, 250, 255], y: [60, 110, 160], L: [190, 214, 240] }],
};
/* Palette economy (claude-pxl's rule, and the 16-bit look): after a prop is drawn and shaded, near-identical
 * tones are merged into one palette, most-used colours first, each new colour kept only if it differs clearly
 * from every one already kept; the palette is capped by the prop's size. Pure white becomes a warm off-white
 * (shine is a light tone of the colour, not white). The sprite lint (tests/lint.js) watches the result. */
function economize(a) {
  const { w, h, rgba } = a, n = w * h, cnt = new Map();
  let area = 0;
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3] > 40) { area++; const k = (rgba[i * 4] << 16) | (rgba[i * 4 + 1] << 8) | rgba[i * 4 + 2]; cnt.set(k, (cnt.get(k) || 0) + 1); }
  const cap = Math.min(40, 10 + Math.floor(area / 120)), pal = [], map = new Map();
  const rgb = (k) => [k >> 16, (k >> 8) & 255, k & 255], dist = (p, q) => Math.hypot(p[0] - q[0], (p[1] - q[1]) * 1.2, p[2] - q[2]);
  for (const [k] of [...cnt].sort((x, y) => y[1] - x[1])) {
    const c = rgb(k);
    let best = -1, bd = 1e9;
    for (let j = 0; j < pal.length; j++) { const d = dist(c, pal[j]); if (d < bd) { bd = d; best = j; } }
    if (best < 0 || (bd > 16 && pal.length < cap)) { pal.push(c[0] > 248 && c[1] > 248 && c[2] > 248 ? [246, 242, 232] : c); best = pal.length - 1; }
    map.set(k, pal[best]);
  }
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3] > 40) { const c = map.get((rgba[i * 4] << 16) | (rgba[i * 4 + 1] << 8) | rgba[i * 4 + 2]); rgba[i * 4] = c[0];
    rgba[i * 4 + 1] = c[1]; rgba[i * 4 + 2] = c[2]; }
  return a;
}
/* The shape each prop is (every pixel's facing recorded by its drawing). Parts drawn with a shape of their own
 * (houses, masonry, limbs, leaves, facets, people) record it as they are drawn; whatever a prop paints flat takes the
 * shape it is declared here, over its own silhouette (shapeFacings): round - a body, a bundle, a mound, a boat, a
 * group of people (domed across and up and down); upright - something standing, round across (a post, a tower, a
 * tree, a pack); flat - a panel square to us (a sign, a wall, a book); low - lying on the ground, its top to the sky
 * (a rug, a blanket, a rock shelf). By name or the start of one (made names: "fallen2|...", "knoll|..."). */
const PROP_SHAPES = {
  round: ["mule", "turtle", "dragon-rider", "logcart", "harvest-wain", "sawyers", "charcoal-mound", "grazer", "glass-deer", "crow", "dog", "sprite", "stone", "cairn-base",
    "snowman", "puff", "handcart", "rider", "bicycle", "knight", "shepherd", "painter", "woodcutter", "ghost", "stranger", "dancer", "child", "story-sawyer",
    "story-stranger", "stranger-sit", "fiddler", "sleeper", "cartographer", "boat", "punt", "dinghy", "fairy-ring", "oldtree-", "leviathan", "giant-stag",
    "up-island", "moon-rock", "start-cairn", "sit-rock", "fallen", "knoll|", "hot-spring", "sandcastle", "dam-stones", "hedgehog", "snail", "paperboat",
    "handcar", "story-boatagain", "story-doghome", "story-nest"],
  upright: ["stilt", "bigpack", "postbox", "twig", "signpost", "mushroom-homes", "treetop", "hermit", "watchtower", "forest-shrine", "lighthouse", "windmills",
    "monastery", "observatory", "sky-castle", "hamlet", "circus", "watermill", "inn", "castle", "bridge-town", "viaduct", "stilt-village", "hammock", "story-bridge"],
  flat: ["kite", "journal", "tea-stall", "market", "night-market", "fort", "amphitheater", "story-gallery", "story-letter"],
  low: ["picnic", "story-field"],
};
const shapeOf = (name) => { for (const [k, list] of Object.entries(PROP_SHAPES)) if (list.some((p) => name === p || name.startsWith(p))) return k; return null; };
/* Facings for a prop's pixels that recorded none, from its declared shape over its silhouette: each pixel placed across the
 * run of the prop it lies in (its row) and up the run it lies in (its column). Written into nrec/nhas (size w * h). */
function shapeFacings(kind, w, h, alpha, nrec, nhas) {
  const op = (x, y) => alpha(y * w + x) > 0.03;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (nhas[i] || !op(x, y)) continue;
    let xa = x, xb = x, ya = y, yb = y;
    while (xa > 0 && op(xa - 1, y)) xa--; while (xb < w - 1 && op(xb + 1, y)) xb++;
    while (ya > 0 && op(x, ya - 1)) ya--; while (yb < h - 1 && op(x, yb + 1)) yb++;
    const u = Math.max(-1, Math.min(1, (x + 0.5 - (xa + xb + 1) / 2) / Math.max(1, (xb - xa + 1) / 2))), v = Math.max(-1, Math.min(1, (y + 0.5 - (ya + yb + 1) / 2) / Math.max(1, (yb - ya + 1) / 2)));
    const f = kind === "round" ? [u * 0.8, v * 0.65] : kind === "upright" ? [u * 0.8, -0.1] : kind === "low" ? [u * 0.3, -0.6] : [0, 0];
    nrec[i * 2] = f[0]; nrec[i * 2 + 1] = f[1]; nhas[i] = 1;
  }
}
PW.propShapeOf = shapeOf;
/* The selective outline's pixels (sprites.js seloutRGBA) take the facing of the pixel of the prop they border. */
function outlineFacings(a) {
  const { w, h, rgba, nrec, nhas } = a;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (nhas[i] || rgba[i * 4 + 3] < 8) continue;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const xx = x + dx, yy = y + dy, j = yy * w + xx;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h || !nhas[j]) continue;
      nrec[i * 2] = nrec[j * 2]; nrec[i * 2 + 1] = nrec[j * 2 + 1]; nhas[i] = 2; break;   // (2: taken from a neighbour, so it does not spread)
    }
  }
  for (let i = 0; i < w * h; i++) if (nhas[i] === 2) nhas[i] = 1;
}
function prop(name, w, h, draw, outline = true) {
  let a = cache.get(name);
  if (!a && HAND[name]) {                                // a hand-drawn grid: no drawing to record from, so all of it takes its declared shape
    a = PW.gridToRGBA(HAND[name][0], HAND[name][1]); const kind = shapeOf(name);
    if (kind) { a.nrec = new Float32Array(a.w * a.h * 2); a.nhas = new Uint8Array(a.w * a.h); shapeFacings(kind, a.w, a.h, (i) => a.rgba[i * 4 + 3] / 255, a.nrec, a.nhas); }
    if (a.nhas && PX.shadeFacings) PX.shadeFacings(a);
    cache.set(name, a); }
  if (!a) {
    const L = new Layer(w, h);
    L.liveOK = true;                                                     // its flags and pennants are drawn live (engine.chunkAnims)
    draw(L, w, h);
    const kind = shapeOf(name);
    if (kind) { if (!L.nrec) { L.nrec = new Float32Array(w * h * 2); L.nhas = new Uint8Array(w * h); } shapeFacings(kind, w, h, (i) => L.emit[i] >= 255 ? 0 : L.a[i], L.nrec, L.nhas); }
    if (!name.startsWith("giant-")) PW.shadeForms(L, 17, 0.9);           // flat walls, boards and stones get form (gen.js); the giant is shaded by hand
    a = economize(L.arrays());
    const falls = L.falls || null;                                      // (water leaving a lip: falls.js, drawn with it by blitProp)
    const mat = a.mat, nrec = a.nrec || L.nrec || null, nhas = a.nhas || L.nhas || null, rule = a.rule || L.rule || null, rq = a.rq || L.rq || null, rq2 = a.rq2 || L.rq2 || null;
    if (outline) a = PW.seloutRGBA(a);   // selective outline (sprites.js)
    if (outline) a = economize(a);       // the outline's own shades merged into the palette too
    if (mat && !a.mat) a.mat = mat;      // the gloss survives the outline
    if (nhas && !a.nhas && a.w * a.h === nhas.length) { a.nrec = nrec; a.nhas = nhas; }   // and so do the recorded facings
    if (a.nhas) outlineFacings(a);                      // the outline is the edge of what it touches, and faces as that does
    if (a.nhas && kind) shapeFacings(kind, a.w, a.h, (i) => a.emit && a.emit[i] >= 255 ? 0 : a.rgba[i * 4 + 3] / 255, a.nrec, a.nhas);   // (round a lamp, the frame it hangs in)
    if (rule && !a.rule && a.w * a.h === rule.length) { a.rule = rule; a.rq = rq; a.rq2 = rq2; }      // and the shading rules
    if (a.nhas && PX.shadeFacings) PX.shadeFacings(a);   // its facings carry its drawn shading too (shadeForms' rims, a painter's turns: check 72)
    if (L.anim) a.anim = L.anim;
    if (falls) a.falls = falls;
    // Bound the animated poses separately from the one-off catalog props.
    if (name.startsWith("custom-")) {
      if (poses.size >= 128) {
        const oldest = poses.values().next().value;
        poses.delete(oldest);
        cache.delete(oldest);
      }
      poses.add(name);
    } else if (cache.size - poses.size > 400) {
      cache.clear();
      poses.clear();
    }
    cache.set(name, a);
  }
  return a;
}

/* o: { flip, haze (0..1, how far away), alpha } */
/* A building in the snow: every upward-facing edge (roof slopes, ledges, sills) carries a white cap,
 * blue-grey on its underside. Made once per prop. */
const snowCache = new Map();
function snowed(name, a) {
  let s = snowCache.get(name);
  if (s) return s;
  const { w, h, rgba } = a, out = new Uint8ClampedArray(rgba), on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && rgba[(y * w + x) * 4 + 3] > 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!on(x, y) || on(x, y - 1)) continue;          // a pixel open to the sky above
    const put = (yy, c) => { if (on(x, yy)) { const i = (yy * w + x) * 4; out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; } };
    put(y, [238, 242, 250]); if (on(x - 1, y) || on(x + 1, y)) { put(y + 1, [238, 242, 250]); put(y + 2, [204, 214, 232]); }   // a cap two deep
  }
  s = Object.assign({}, a, { rgba: out });
  snowCache.set(name, s);
  return s;
}

/* A walk cycle for a prop drawn standing (a mule, a deer, a stilt-walker): its legs (the bottom legFrac of it)
 * swung from the hip, the front half one way and the back half the other, more at the feet than at the hip,
 * and the body lifted a pixel on the passing frame. Returns the frame name for a phase (0..1 of a stride). */
function gait(name, phase, legFrac = 0.3) {
  const f = Math.floor(phase * 4) & 3, key = name + "@" + f;
  if (cache.has(key)) return key;
  const a = cache.get(name);
  if (!a) return name;
  const { w, h, rgba, emit } = a, y0 = Math.floor(h * (1 - legFrac)), swing = [1, 0, -1, 0][f], bob = f % 2 ? 1 : 0;
  // Move the surface record with the colour, including both normal channels.
  const frame={w,h}, channels=[];
  for(const k of ["rgba","emit","mid","mat","modelZ","nrec","nhas","rule","rq","rq2","occ","leaf"]) {
    const src=a[k];
    if(src) channels.push([src,frame[k]=new src.constructor(src.length),src.length/(w*h)]);
  }
  const put=(x,y,o)=>{
    if(x<0 || y<0 || x>=w || y>=h) return;
    for(const [src,dst,n] of channels)
      for(let j=0;j<n;j++) dst[(y*w+x)*n+j]=src[o/4*n+j];
  };
  if(a.anim) frame.anim=a.anim.map(part=>{
    const moved=part.slice();
    moved[2]-=bob;
    return moved;
  });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    if (!rgba[o + 3]) continue;
    if (y < y0) { put(x, y - bob, o); if (bob && y === y0 - 1) put(x, y, o); continue; }   // the body, lifted on the passing step
    const half = x < w / 2 ? 1 : -1, s = Math.round(swing * half * (y - y0 + 1) / (h - y0) * 1.6);
    put(x + s, y, o);
  }
  cache.set(key, frame);
  return key;
}
function blitProp(E, name, x, y, LS, o = {}) {
  let a = cache.get(name);
  if (!a) return null;
  const w = E.world, snowy = a.w >= 30 && (PW.seasonReg(w.region, w.scene[1]).snow || (E.life && E.life.snow > 0.5));
  if (snowy) { a = snowed(name, a); name += "|snow"; }
  if (o.shadow !== false && y > G0 && E.shadow && o.alpha == null) E.shadow.addMoving("prop|" + name, a, x - a.w / 2, y - a.h + 1, y, !!o.flip, LS);   // standing things cast shadows too
  // what stands on the near line (G0 + 1: the story's places, the back layer) stands on the land there: a strip of the
  // country's own verge under its footprint, so it is grounded wherever it falls - in front of a mere or a pond the near
  // line is their bank (props stood in the water, on posts)
  if (y === G0 + 1 && o.alpha == null) {
    if (a.foot == null) { let f0 = a.w, f1 = -1; for (let yy = Math.max(0, a.h - 2); yy < a.h; yy++) for (let xx = 0; xx < a.w; xx++) if (a.rgba[(yy * a.w + xx) * 4 + 3]) { f0 = Math.min(f0, xx); f1 = Math.max(f1, xx); } a.foot = [f0, f1]; }
    if (a.foot[1] >= 0) { const gc = PW.seasonReg(w.region, w.scene[1]).grass || [110, 160, 90], fx = Math.round(x - a.w / 2 + (o.flip ? a.w - 1 - a.foot[1] : a.foot[0])) - 3, fw = a.foot[1] - a.foot[0] + 7;
      E.g.fillStyle = PW.litCss(gc.map((v) => v * 0.9), LS); E.g.fillRect(fx, y - 1, fw, 3);
      E.g.fillStyle = PW.litCss(gc.map((v) => v * 1.05), LS); E.g.fillRect(fx + 1, y - 2, fw - 2, 1); }
  }
  // hazed by where it stands (the lens: o.par its pace when it is not on the ground - a far monastery, a castle in the
  // sky; on the ground its row's), in the day's air - not a hand-set amount, the same in fog as in clear air
  const hz = E.hazeOfRow(LS, y, o.par);
  const s = E.sprite("prop|" + name, a, LS, hz, !!o.flip);
  if (o.alpha != null) E.g.globalAlpha = o.alpha;
  const gp = E.gbPar; if (o.par != null) E.gbPar = o.par;   // (in the G-buffer at its own pace, where it is - not its stage's)
  E.blit(s, E.snap(x - s.width / 2), y - s.height + 1); E.gbPar = gp;
  // A shallow bank on the prop plane. The bank clips the reflected
  // image at its near edge. Preserve scale and the lit sprite's facing.
  if (o.mirror) {
    const {rows,wind,phase}=o.mirror, g=E.g;
    const left=E.snap(x-s.width/2);
    g.save();
    for(let j=0;j<Math.min(rows,s.height);j++){
      g.globalAlpha=.58*(1-j/(rows+2));
      const ripple=Math.round((.55+.012*Math.abs(wind))*Math.sin(phase+j));
      g.drawImage(s,0,s.height-1-j,s.width,1,left+ripple,y+j+1,s.width,1);
    }
    g.restore();
  }
  if (y > G0 && o.alpha == null && E.shadeStanding) E.shadeStanding("prop|" + name, a, hz, !!o.flip, s, E.snap(x - s.width / 2), y - s.height + 1, y, LS);   // in a tree's shade, shaded
  if (a.anim) E.chunkAnims(a.anim, x - s.width / 2, y - s.height + 1, LS, hz, o.alpha ?? 1, !!o.flip, a.w);
  // water leaving its lips falls on the page (falls.js), at its pace (o.par, or its stage's)
  if (a.falls && E.falls && o.alpha == null) { const px0 = x - s.width / 2, py0 = y - s.height + 1, par = o.par ?? PW.PAR[E.curLayer] ?? 1;
    for (const [fx, fy, fw, fl] of a.falls) E.falls.add(px0 + (o.flip ? a.w - fx - fw : fx), py0 + fy, fw, fl, par);
    E.falls.draw(LS); }
  E.g.globalAlpha = 1;
  return s;
}

/* A small figure standing at (x, gy). o: body, head (skin), hat, hood, h (height), arm ("up" |
 * "out" | "down"), legs (0/1 stride), robe, mask, sit. */

/* An NPC (sprites.js NPCS) drawn into a prop's Layer, feet at (x, gy), without its own outline
 * (the prop's outline goes round the whole). */
function npcOnto(L, kind, x, gy, o = {}) {
  const f = PW.charFrame(kind, o.pose || "stand", o.frame || 0, false);
  const x0 = Math.round(x - f.w / 2), y0 = gy - f.h + 1;
  L.madeOf("cloth",()=>{
  L.faced((px) => [Math.max(-0.8, Math.min(0.8, (px + 0.5 - x) * 0.35)), -0.1], () => {   // a body, round across (as person() is)
  for (let y = 0; y < f.h; y++) for (let xx = 0; xx < f.w; xx++) {
    const sx = o.flip ? f.w - 1 - xx : xx, i = (y * f.w + sx) * 4;
    if (!f.rgba[i + 3]) continue;
    const tx = x0 + xx, ty = y0 + y;
    if (tx >= 0 && ty >= 0 && tx < L.W && ty < L.H) L.put(ty * L.W + tx, [f.rgba[i], f.rgba[i + 1], f.rgba[i + 2]], f.emit[y * f.w + sx] / 255);
  } });
  });
}

/* A cottage, w wide, with a pitched roof; windows glow (emissive). */
function cottage(L, x, gy, w, wall, roof, seed) {      // drawn as a proper house (arch.js)
  const kind = roof[1] > 130 && roof[0] > roof[2] + 60 ? "thatch" : roof[1] > roof[0] ? "shingle" : "tile";
  return PW.house(L, x, gy, w, { wall, roof, seed, kind, style: hash01(seed, 77) > 0.6 ? "timber" : "plaster" });
}

/* What a traveler carries: the companion's new hat, today's picked flower, the peddler's trinket. */
/* Each companion's own idle habit, a small piece of character while they wait (different idles from each
 * character is a storytelling opportunity). p runs 0..1 over the three seconds. */
function habit(E, t, fx, top, w, LS, c, feet) {
  const g = E.g, p = t.habit, k = t.kind, mid = Math.floor(w / 2), hand = mid + 5, low = feet - top, on = (a, b) => p > a && p < b;
  const px = (dx, dy, rgb) => { g.fillStyle = c(rgb); g.fillRect(fx(dx), top + dy, 1, 1); };
  if (k === "wanderer" && on(0.1, 0.9)) {                                    // unfolds the map, studies it
    const open = Math.min(1, (p - 0.1) * 6, (0.9 - p) * 6);
    g.fillStyle = c([236, 220, 176]); for (let i = 0; i < Math.round(2 + open * 4); i++) g.fillRect(fx(hand + i), feet - 12, 1, 5);
    if (open > 0.8) { px(hand + 2, low - 11, [150, 110, 80]); px(hand + 4, low - 10, [190, 70, 60]); }
  } else if (k === "fox" && on(0.2, 0.7)) {                                  // a hind paw flicks at an ear
    const up = Math.sin(p * 40) > 0 ? 0 : 1; px(mid + 3, 2 + up, [214, 108, 40]); px(mid + 3, 3 + up, [214, 108, 40]);
  } else if (k === "golem") {                                                // a little bird lands on its head and hops off again
    const land = on(0.15, 0.85), y = land ? -2 : -2 - Math.round((p < 0.15 ? 0.15 - p : p - 0.85) * 60), bx = mid + (p < 0.15 ? Math.round((0.15 - p) * 60) : p > 0.85 ? -Math.round((p - 0.85) * 60) : 0);
    px(bx, y, [200, 78, 58]); px(bx + 1, y, [200, 78, 58]); px(bx - 1, y + 1, [116, 94, 84]); px(bx, y + 1, [116, 94, 84]); px(bx + 1, y - 1, [236, 186, 70]);
  } else if (k === "moth") {                                                 // dust sparkles drift off the wings as they fan
    for (let i = 0; i < 4; i++) { const q = (p * 3 + i / 4) % 1; g.fillStyle = `rgba(255,248,220,${(1 - q) * 0.8})`; g.fillRect(fx((i * 5) % w), top + 6 + Math.round(q * 10), 1, 1); }
  } else if (k === "shroom" && on(0.3, 0.8)) {                               // a puff of spores from the cap
    for (let i = 0; i < 5; i++) { const q = (p - 0.3) * 2, a = i * 1.26; g.fillStyle = `rgba(255,230,200,${(1 - q) * 0.7})`;
      g.fillRect(fx(mid + Math.round(Math.cos(a) * q * 6)), top - Math.round(q * 4 + Math.abs(Math.sin(a)) * q * 3), 1, 1); }
  } else if (k === "otter") {                                                // tosses a pebble and catches it
    const q = (p * 2) % 1, y = Math.round(-Math.sin(q * Math.PI) * 6); px(hand, low - 10 + y, [150, 146, 150]);
  } else if (PW.CHARS[k]?.alwaysLight && on(0.2, 0.8)) {
    const [ox, oy] = PW.carriedLight(E.charFrames[k].stand[0]);
    const dx = mid + ox, y = feet + oy;
    const polish = PW.CHARS[k].pole;
    if (polish && Math.sin(p * 30) > 0.6) {
      px(dx, Math.round(y - top), [255, 255, 240]);
      px(dx + 1, Math.round(y - top) - 1, [255, 255, 240]);
    }
    // (its lantern's light, as every lantern's: polished, steady; else its wick turned up as the fidget goes on)
    E.light(E.held([fx(dx) + 0.5, y, PW.lightCol("lantern"), E.lanternReach(feet), polish ? 0.9 : 0.4 + 0.5 * (p - 0.2) / 0.6], feet));
  }
}
function decorate(E, t, x, top, w, LS, feet) {
  const g = E.g, arcs = E.world.arcs, lead = E.world.lead === t, c = (rgb) => PW.litCss(rgb, LS);
  const fx = (dx) => E.snap(x + (t.flip ? w - 1 - dx : dx));
  if (t.pose === "stand" && t.habit > 0) habit(E, t, fx, top, w, LS, c, feet);
  if (t.waveUntil > E.t && t.pose !== "lie") { g.fillStyle = c([226, 180, 140]); const wv = Math.sin(E.t * 12) > 0 ? 1 : 0; g.fillRect(fx(Math.floor(w / 2) + 6 + wv), feet - 16, 1, 4); }
  const crown = PW.CHARS[t.kind]?.crown; if (t.hat && crown && t.pose !== "lie") { const y = feet - crown + (t.pose === "sit" ? 3 : 0), m = Math.floor(w / 2) + 1; g.fillStyle = c([170, 60, 50]); for (let i = -4; i < 5; i++) g.fillRect(fx(m + i), y, 1, 1); for (let i = -2; i < 3; i++) g.fillRect(fx(m + i), y - 2, 1, 2); }   // (on whoever has no hat of their own)
  // (the flower of a flower day, the peddler's trinket and the starstone are carried in the pack, not drawn on the body:
  // as loose pixels laid over the sprite they read as spots, not things. Their stories still run.)
}

/* A prop seen at the distance of a terrain layer (pixel-art skill 7c: detail falls off with depth): its outline
 * and fine detail go, its colours collapse to three tones of its own hue, and it takes the same haze as the layer,
 * so a castle on the far hills is painted the way the hills are. */
const farCache = new Map();
function farProp(name) {
  const src = cache.get(name); if (!src) return null;
  let a = farCache.get(name);
  if (!a) {
    const { w, h } = src, rgba = new Uint8ClampedArray(src.rgba), lum = (i) => rgba[i] * 0.3 + rgba[i + 1] * 0.59 + rgba[i + 2] * 0.11;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3] && !src.emit[i / 4]) { r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; n++; }
    const mean = [r / n, g / n, b / n], ml = mean[0] * 0.3 + mean[1] * 0.59 + mean[2] * 0.11;
    for (let i = 0; i < rgba.length; i += 4) {
      if (!rgba[i + 3] || src.emit[i / 4]) continue;
      const l = lum(i), k = l < ml * 0.7 ? 0.72 : l > ml * 1.15 ? 1.18 : 1.0;          // three tones: shade, body, lit
      for (let c = 0; c < 3; c++) rgba[i + c] = Math.min(255, (mean[c] * 0.55 + rgba[i + c] * 0.45) * k);
    }
    a = {...src, rgba, chipM:null}; farCache.set(name, a);
  }
  return a;
}
function blitFar(E, name, x, y, LS, layer = "far", o = {}) {
  const a = farProp(name); if (!a) return;
  const haze = PW.CAM.lens.hazeOf(LS, PW.PAR[layer]);
  const s = E.sprite("far|" + name, a, LS, haze, !!o.flip);
  E.blit(s, E.snap(x - s.width / 2), y - s.height + 1);
}

/* A sailing boat drawn into a layer, its waterline at row gy, bow toward dir (1 right, -1 left), at size s (1: about ten
 * rows tall, as a boat a mile out). Six rigs, different in outline, not in colour only (a common sight wants many):
 * sloop (one tall mainsail, a jib), lugger (a dark red lug sail, a mizzen), schooner (two gaff sails), smack (tan gaff
 * sails and a topsail, a black hull), brig (square sails stacked on two masts), yawl (a blue hull, a mizzen behind).
 * Returns the masthead [x, y] (its riding light after dusk). Sails are cloth facing us; the hull's side faces us, its
 * deck the sky. */
const RIGS = ["sloop", "lugger", "schooner", "smack", "brig", "yawl"];
function sailboat(L, x, gy, rig, s = 1, dir = 1, furled = false) {   // furled: moored, its sails stowed along the booms
  const S = (v) => Math.max(1, Math.round(v * s)), X = (dx) => Math.round(x + dx * s * dir);
  const hullC = { lugger: [96, 70, 52], smack: [44, 40, 42], brig: [58, 44, 40], yawl: [60, 92, 140] }[rig] || [236, 232, 222];
  const sail = { lugger: [170, 78, 52], smack: [186, 140, 92] }[rig] || [242, 238, 226], spar = [96, 76, 58];
  const len = { schooner: 13, brig: 14, smack: 10 }[rig] || 9, half = len / 2, sparD = [62, 50, 42];
  // A section of the hull is elliptical. Cloth between the spars
  // billows in a shallow parabola across its changing chord.
  const row=(y,a,b,c)=>{
    const p=X(a),q=X(b),cx=(p+q)/2,r=(Math.abs(q-p)+1)/2;
    const hull=y>=gy-S(2), deck=y===gy-S(2);
    L.material(hull?"wood":"sailcloth",()=>{
      for(let i=Math.min(p,q);i<=Math.max(p,q);i++){
        const u=(i-cx)/r,f=Math.sqrt(1-u*u);
        const dx=hull?.34*u/Math.max(.01,f):.58*u, dy=deck?-1.7:hull?.38:0;
        const z=hull?.34*r*f:.29*r*f*f, d=Math.hypot(dx,dy,1);
        L.hit(i,y,z,dx/d,dy/d,c);
      }
    });
  };
  L.faced([0, 0.15], () => {                            // the hull: its side, the bow raked forward, the stern square
    for (let r = 0; r < S(2); r++) row(gy - r, -half + (r === 0 ? 1 : 0), half - (r === 0 ? 1.5 : 0), hullC);
    if (rig === "brig") row(gy - S(2) + 1, -half + 1, half - 1, [226, 220, 204]);   // the painted band
  });
  L.faced([0, -0.9], () => row(gy - S(2), -half + 1, half, hullC));   // the deck's edge catching the sky
  const mast=(mx,h)=>{
    const top=gy-S(2)-S(h);
    L.material("wood",()=>{
      for(let y=top;y<gy-S(2);y++) L.hit(X(mx),y,.5,0,0,sparD);
    });
    return [X(mx),top];
  };
  const tri = (mx, top, h, w, back, c = sail) => L.faced([0, 0], () => { for (let r = 0; r < S(h); r++) { const k = (r + 1) / S(h), ww = Math.max(1, Math.round(w * s * k));
      row(top + r, back ? mx - 0.5 - ww / s + 1 : mx + 0.5, back ? mx - 0.5 : mx - 0.5 + ww / s, c); } });
  const quad = (mx, top, h, wTop, wBot, c = sail) => L.faced([0, 0], () => { for (let r = 0; r < S(h); r++) { const ww = wTop + (wBot - wTop) * r / Math.max(1, S(h) - 1);
      row(top + r, mx - 0.5 - ww, mx - 0.5, c); } });
  const deck = gy - S(2);
  if (furled) {                                         // moored: bare masts, each sail a pale roll along its boom
    const masts = { schooner: [[-2.5, 8], [2.5, 9]], brig: [[-3, 10], [2.5, 11]], yawl: [[1.5, 8], [-3.5, 4]], lugger: [[1, 7], [-3.5, 4]], smack: [[1, 10]] }[rig] || [[1, 9]];
    let hd = null; for (const [mx, h] of masts) { const at=mast(mx,h); hd=hd||at; L.faced([0, -0.4], () => row(deck - S(2), mx - 0.5 - 3.5, mx - 0.5, PW.ramp(sail, 0.92))); }
    return hd;
  }
  let head;
  if (rig === "sloop") { head = mast(1, 9); tri(1, deck - S(9) + 1, 8, 4.5, true); tri(1, deck - S(7), 6, 3, false, PW.ramp(sail, 0.94)); }
  else if (rig === "yawl") { head = mast(1.5, 8); tri(1.5, deck - S(8) + 1, 7, 4, true); tri(1.5, deck - S(6), 5, 3, false, PW.ramp(sail, 0.94)); mast(-3.5, 4);
    tri(-3.5, deck - S(4) + 1, 3, 1.5, true); }
  else if (rig === "lugger") { head = mast(1, 7); quad(2, deck - S(7) + 1, 6, 3, 5); mast(-3.5, 4); quad(-3, deck - S(4) + 1, 3, 1, 2); }
  else if (rig === "schooner") { mast(-2.5, 8); head = mast(2.5, 9); quad(-2.5, deck - S(8) + 2, 6, 2.5, 4); quad(2.5, deck - S(9) + 2, 7, 3, 4.5);
    tri(2.5, deck - S(6), 5, 3.5, false, PW.ramp(sail, 0.94)); }
  else if (rig === "smack") { head = mast(1, 10); quad(1, deck - S(7) + 1, 6, 3, 5); tri(1, deck - S(10) + 1, 3, 2.5, true, PW.ramp(sail, 1.06)); tri(1, deck - S(6), 5, 3.5, false); }
  else {                                                // brig: square sails, three to a mast, smaller going up
    for (const mx of [-3, 2.5]) { const h = mx > 0 ? 11 : 10; const hd = mast(mx, h); if (mx > 0) head = hd;
      L.faced([0, 0], () => { for (const [y0, hh, w] of [[2, 3, 2.5], [5, 3, 3.5], [8, 2, 4]]) for (let r = 0; r < S(hh); r++) row(deck - S(h) + S(y0) + r, mx - w, mx + w, sail); }); }
    tri(5, deck - S(6), 5, 3, false, PW.ramp(sail, 0.94));
  }
  return head;
}
/* A houseboat moored in a harbour: a long flat hull, a cabin with lit windows after dusk, a stovepipe, pots on the roof.
 * Returns where its chimney smokes. */
function houseboat(L, x, gy, s = 1, seed = 1) {
  const S = (v) => Math.max(1, Math.round(v * s)), hull = [[70, 96, 82], [140, 60, 52], [62, 74, 112]][seed % 3], wall = [[226, 214, 186], [214, 196, 160], [236, 226, 206]][(seed >> 2) % 3];
  const w = S(22), cw = S(13), x0 = Math.round(x - w / 2);
  const cx=x0+S(4), top=gy-S(2)-S(5);
  L.material("wood",()=>PW.lathe(L,x0+w/2,gy-S(2)+1,S(2),j=>[0,w/2-j*.4],
    (px,py,z,nx,ny)=>{
      const d=Math.hypot(nx,ny,3*Math.sqrt(Math.max(0,1-nx*nx-ny*ny)));
      L.hit(px,py,z/3,nx/d,ny/d,hull);
    }));
  PW.planks(L,cx,top+1,cx+cw,gy-S(2)+1,wall);
  L.panel("lamp glass",.5,()=>{
    for(let k=0;k<3;k++) L.rect(cx+S(2)+k*S(4),top+S(2),cx+S(2)+k*S(4)+S(2),top+S(3)+1,[255,210,130],"lamp");
  });
  L.panel("wood",2.5,()=>L.faced([0,-.8],()=>L.rect(cx-1,top,cx+cw+1,top+1,hull)));
  L.panel("metal",0,()=>L.rect(cx+cw-S(2),top-S(3),cx+cw-S(2)+1,top,[60,56,58]));
  L.material("leaf",()=>{
    L.hit(cx+S(3),top-1,1,-.38,-.47,[180,90,60]);
    L.hit(cx+S(5),top-1,1,.38,-.47,[80,130,70]);
  });
  return [cx + cw - S(2), top - S(3) - 1];
}
/* A thing the catalog paints once, the picture kept by key (the key carries whatever changes its shape: a pose, a size, its own
 * colours): paint(L, w, h) draws it unlit on a Layer with materials and facings, as prop does; events.js drawn() puts it up. */
const drawnCache = new Map();
function drawnPic(key, w, h, paint) {
  let a = drawnCache.get(key); if (a) return a;
  const L = new Layer(w, h); paint(L, w, h); a = L.arrays(); PW.drawnMade = (PW.drawnMade || 0) + 1;   // (counted: tools see how few pictures a moving thing makes)
  if (a.nhas && PX.shadeFacings) PX.shadeFacings(a);
  if (drawnCache.size >= 400) drawnCache.clear();
  drawnCache.set(key, a); return a;
}
Object.assign(PW, { drawnPic, sailboat, houseboat, RIGS, economize, gait, blitFar, farProp, propReady: (n) => cache.has(n), propCache: cache, prop, blitProp, npcOnto, cottage, decorate, outlineArrays: (a) => PW.seloutRGBA(a) });
})(typeof self !== "undefined" ? self : this);
