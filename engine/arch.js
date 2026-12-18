/* Pixel Wanderer: an architecture kit for the towns, castles and inns, drawn with the Layer API and
 * the pixel-art skill's rules. The default light comes from the upper right,
 * shades move along hue-shifted ramps (gen.js ramp/mul), flat planes stay flat, and detail sits at
 * edges and plane changes rather than spread evenly over every wall:
 *
 *   masonry(L, x0, y0, x1, y1, col, o)     stone in irregular courses, lit top edges, a few joints
 *   plaster(L, x0, y0, x1, y1, col, o)     a flat wall with quiet patches; o.timber adds framing
 *   planks(L, x0, y0, x1, y1, col)         weatherboard
 *   roof(L, cx, eave, half, h, col, kind)  a gable, thatch | tile | slate | shingle, with two hips
 *   windowAt / doorAt / chimney            the details, glazed windows emissive
 *   house(L, x, gy, w, o)                  all of it; returns { chimney: [x, y], windows: [[x, y]...] }
 *   tower(L, cx, gy, w, h, o)              a stone tower: crenellated or roofed, slits, a flag
 *   tent(L, cx, gy, w, h, a, b)            a striped round tent, shaded as a cone
 *
 * Seeds keep every building the same each time it is built. */
(function (G) {
"use strict";
const PX = G.PX;
const { mul, hash01, clamp } = PX;
const GLASS = [255, 206, 120], GLASS_HI = [255, 238, 196];
const h1 = (a, b, s) => hash01(a * 73856093 ^ b * 19349663, s);
/* What each piece faces, recorded as it is drawn (Layer.faced): a wall, a door, a window face us; sills, steps
 * and caps face up; corners, a chimney's sides and a tent's cone turn by their facets, so a low sun from the left lights
 * the left of a town as it should. */
const FRONT = [0, 0], UP = [0, -0.8];

/* Stone in courses of 3-4 rows; blocks 4-9 wide, each a slightly different stone, its top row
 * catching the light; joints only between some blocks; a lit right edge and a shaded left edge give
 * the wall its thickness. o.moss adds clusters of moss low down and on ledges; o.seed varies it. */
function masonry(L, x0, y0, x1, y1, col, o = {}) {
  return L.material("stone", () => {
  x0 = Math.round(x0); x1 = Math.round(x1); y0 = Math.round(y0); y1 = Math.round(y1);
  L.faced(FRONT, () => {
  const s = o.seed || 1, tones = [mul(col, 0.93), col, mul(col, 1.05)];
  const moss = o.moss ? [mul(o.moss, 0.9), o.moss, mul(o.moss, 1.15)] : null;
  let y = y0, course = 0;
  while (y < y1) {
    const ch = 3 + (h1(course, 7, s) > 0.6 ? 1 : 0), shift = Math.floor(h1(course, 3, s) * 6);
    let x = x0 - shift, b = 0;
    while (x < x1) {
      const bw = 4 + Math.floor(h1(course, b, s + 1) * 6), tone = tones[Math.floor(h1(course, b, s + 2) * 3)];
      for (let yy = y; yy < Math.min(y + ch, y1); yy++) for (let xx = Math.max(x, x0); xx < Math.min(x + bw, x1); xx++) {
        let joint = false;
        if (xx === x + bw - 1 && h1(course, b, s + 3) > 0.45) joint = true;             // some joints, not all
        if (yy === y + ch - 1 && h1(xx >> 2, course, s + 4) > 0.7) joint = true;
        const bevel=xx===x?-.52:xx===x+bw-1?.52:0, lip=yy===y?-.55:yy===y+ch-1?.67:0;
        L.hit(xx,yy,joint?1:bevel||lip?1.5:2,bevel,lip,tone);
      }
      x += bw; b++;
    }
    y += ch; course++;
  }
  if (moss) for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
    const low = (y1 - yy) / Math.max(1, y1 - y0), n = PX.fbm2(xx / 5, yy / 3, s + 9, 2);
    if (n + (1 - low) * 0.25 - 0.18 > 0.62) L.material("leaf",()=>L.hit(xx,yy,2.5,0,-.52,moss[n>.75?0:1]));
  }
  });
  });
}

/* A flat wall: one colour with broad quiet patches (no noise). o.timber: dark framing posts,
 * a rail and braces. o.dark: the wall is in shade (a gable end facing away from the light). */
function plaster(L, x0, y0, x1, y1, col, o = {}) {
  x0 = Math.round(x0); x1 = Math.round(x1); y0 = Math.round(y0); y1 = Math.round(y1);
  L.faced(FRONT, () => {
  const base = col, patch = mul(base, 0.95), s = o.seed || 1;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) L.px(x, y, PX.fbm2(x / 7, y / 5, s, 2) > 0.62 ? patch : base);
  if (o.timber) L.panel("wood",2,()=>{
    const tb = o.timber, tl = tb;
    for (const px of [x0, x1 - 2]) L.rect(px, y0, px + 2, y1, tb);
    const mid = Math.round((y0 + y1) / 2);
    L.rect(x0, y0, x1, y0 + 1, tb); L.rect(x0, mid, x1, mid + 1, tl);
    const n = Math.max(1, Math.round((x1 - x0) / 10));
    for (let k = 1; k < n; k++) { const px = Math.round(x0 + (x1 - x0) * k / n); L.rect(px, y0, px + 1, y1, tb); }
    if(x1-x0>14){
      const span=Math.min(Math.floor((x1-x0-5)/2),mid-y0-1);
      for(const yy of [mid,y1]){
        L.line(x0+2,yy-1,x0+2+span,yy-span,tb);
        L.line(x1-3,yy-1,x1-3-span,yy-span,tb);
      }
    }
  });
  for (let y = y0; y < y1; y++) L.hit(x1-1,y,.5,.7,0,base);   // the corner: a facet
  });
}

// Staggered headers with recessed beds and a bevel at the corner.
function brick(L,x0,y0,x1,y1,col,o={}) {
  const seed=o.seed || 1;
  [x0,y0,x1,y1]=[x0,y0,x1,y1].map(Math.round);
  const tones=[mul(col,.94),col,mul(col,1.04)];
  L.material("brick",()=>{
    for(let y=y0;y<y1;y++){
      const course=(y-y0)>>1, bed=(y-y0)%2;
      for(let x=x0;x<x1;x++){
        const u=x-x0+2*(course%2), head=u%4===3;
        const tone=tones[Math.floor(h1(course,u>>2,seed+21)*3)];
        L.hit(x,y,2-.5*bed-.5*head,x===x1-1?.7:head?.53:0,bed?.43:-.24,tone);
      }
    }
  });
}
/* Ivy over a wall, climbing from its foot: a mass of small leaf clusters up one side (higher where it has had longer),
 * its lit leaves to the upper right, the dark of the mass below; it grows over what is there (windows half hidden). */
function ivy(L, x0, y0, x1, y1, o = {}) {
  const s = o.seed || 1, left = h1(s, 31, 7) > 0.5, span = Math.round((x1 - x0) * (0.35 + h1(s, 32, 7) * 0.45));
  const lv = [[52, 92, 46], [70, 118, 54], [104, 150, 66]];
  L.faced(FRONT, () => {
    for (let x = x0; x < x1; x++) { const d = left ? x - x0 : x1 - 1 - x; if (d >= span) continue;
      const top = y1 - (y1 - y0) * (1 - d / span) * (0.55 + 0.45 * PX.fbm1(x / 5, s + 33, 2));
      for (let y = Math.round(top); y < y1; y++) { const n = PX.fbm2(x / 3, y / 2, s + 34, 2); if (n < 0.42 - 0.2 * (y - top) / Math.max(1, y1 - top)) continue;
        L.px(x, y, lv[n > 0.72 ? 2 : n > 0.55 ? 1 : 0]); } } });
}

/* Weatherboard: horizontal boards two pixels deep, the lower row of each in its own shadow. */
function planks(L, x0, y0, x1, y1, col) {
  x0 = Math.round(x0); x1 = Math.round(x1); y0 = Math.round(y0); y1 = Math.round(y1);
  for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++){
    const step=(y-y0)%3;
    L.hit(x,y,1+step*.5,x===x0?-.6:x===x1-1?.6:0,step===2?.7:-.44,col);
  }
}

/* A gable roof seen side-on: eave line at `eave`, centred on cx, half-width `half` (including the
 * overhang), height h. The right slope faces the light. Kinds:
 *   thatch   rows of straw with lit tips; a ragged, hanging eave
 *   tile     scalloped courses, each lit along its top
 *   slate    straight courses with staggered joints
 *   shingle  small offset shingles */
/* ridge: the length of a ridge running along the front (eaves to the street): a plane facing us between hipped ends that
 * face left and right; 0 is a gable (a plain triangle). */
function roof(L, cx, eave, half, h, col, kind = "tile", seed = 1, ridge = 0) {
  return L.material(kind === "slate" || kind === "tile" ? kind : null, () => {   // slate and tile: wet in rain
  cx = Math.round(cx); eave = Math.round(eave);
  // Intersect the front pitch and two hips. Each plane rises
  // from the same eave. Individual courses stand proud of that plane.
  const rise=(half-ridge/2)/h;
  // Compress the roof under its own weight between the two end frames.
  // Use the same deflection at the ridge, on the courses and at the eave.
  const settle=Math.max(0,Math.min(2,Math.floor(half/12)*h1(seed,19,47)));
  const sag=dx=>Math.round(settle*Math.max(0,1-(dx/Math.max(1,half))**2));
  const roofing=kind==="slate" || kind==="tile"?kind:kind==="thatch"?"thatch":"wood";
  L.material(roofing,()=>{
  for (let r = 0; r < h; r++) {
    const rh2 = ridge / 2, w = Math.round(rh2 + (half - rh2) * (r + 1) / h), front = rh2 + (half - rh2) * (r + 1) / h * 0.35;
    for (let dx = -w; dx <= w; dx++) {
      const x = cx + dx, y=eave-h+r+sag(dx), side = Math.abs(dx) > front, depth = r;   // (with a ridge, only the hipped ends turn sideways)
      let pi = 0; // overlapping edge or recessed seam
      if (kind === "thatch") {
        const strand = h1(x, r >> 1, seed);
        if (r % 2 === 0 && strand > 0.55) pi = 1;
        if (r % 2 === 1 && strand > 0.8) pi = 2;
      } else if (kind === "tile") {
        const row = Math.floor(depth / 3), k = depth % 3, sc = Math.abs(((x + (row % 2) * 2) % 4 + 4) % 4 - 1.5);
        if (k === 0) pi = 1;
        else if (k === 2 && sc > 1) pi = 2;
      } else if (kind === "slate") {
        const row = Math.floor(depth / 2);
        if (depth % 2 === 1) pi = 2;
        else if (((x + row * 3) % 6 + 6) % 6 === 0) pi = 2;
      } else if (kind === "shingle") {
        const row = Math.floor(depth / 2);
        if (depth % 2 === 1 && ((x + row * 2) % 4 + 4) % 4 !== 0) pi = 2;
      }

      // snow lying on the pitch (L.roofSnow, house(): the land's snow): all of the slope but its lowest course, the steepest
      // hipped ends where it slides, and a few dark patches where the roof shows through (a line along the ridge alone read
      // as bare roofs under falling snow)
      // (the roof shows through in patches, more toward the eave where the snow slides and melts first - asked pixel by pixel
      // on x * 3 + r the dark specks lined up in a grid of dots)
      const sn = L.roofSnow && r < h - 2 && !(side && ridge && r > h * 0.6) && PX.fbm2((x + (L.x0 || 0)) / 4, r / 2.5, seed + 17, 2) > 0.3 + 0.22 * (r / h);
      const run=(r+1)*rise, across=Math.max(0,Math.abs(dx)-rh2);
      const hip=across>run*.35, slope=hip?Math.sign(dx)*.65:0;
      const pitch=rise*(hip?1+.35*.65:1);
      const lip=pi===2, bevel=slope+(lip && kind==="tile"?.34*Math.sign(dx):0);
      const gradient=lip?-.52:pi===1?pitch+.72:pitch;
      const d=Math.hypot(bevel,gradient,1);
      const z=3+run-rise*h-.65*Math.max(0,across-run*.35)+(pi===1?.5:pi===2?-.5:0);
      if(sn) L.material("snow",()=>L.hit(x,y,z+.5,bevel/d,-gradient/d,L.roofSnow));
      else L.hit(x,y,z,bevel/d,-gradient/d,col);
    }
  }
  for(let dx=-half;dx<=half;dx++) {
    const y=eave+sag(dx);
    L.hit(cx+dx,y,3,0,.76,col);
    if(kind==="thatch" && h1(dx,99,seed)>.45) L.hit(cx+dx,y+1,2.5,0,.52,col);
  }
  });
  });
}

function windowAt(L, x, y, w, h, wall, o = {}) {
  x = Math.round(x); y = Math.round(y);
  L.faced(FRONT, () => {
  const frame = mul(wall, 0.55);
  L.rect(x - 1, y - 1, x + w + 1, y + h + 1, frame);
  L.panel("lamp glass",.5,()=>L.material("lamp glass",()=>L.rect(x,y,x+w,y+h,GLASS,"lamp")));                              // lit after dusk (gen.js glowLevel)
  if (w >= 3) L.rect(x + Math.floor(w / 2), y, x + Math.floor(w / 2) + 1, y + h, frame);
  if (h >= 4) L.rect(x, y + Math.floor(h / 2), x + w, y + Math.floor(h / 2) + 1, frame);
  L.material("lamp glass",()=>L.hit(x,y,.5,0,0,GLASS,"lamp"));
  L.faced(UP, () => L.rect(x - 1, y + h + 1, x + w + 1, y + h + 2, wall));   // the sill catches the light: it faces up
  if (o.shutters) { L.rect(x - 3, y - 1, x - 1, y + h + 1, o.shutters); L.rect(x + w + 1, y - 1, x + w + 3, y + h + 1, o.shutters); }
  if (o.box) { L.rect(x - 1, y + h + 2, x + w + 1, y + h + 4, mul([120, 80, 50], 0.9)); for (let k = 0; k < w + 2; k += 2) L.px(x - 1 + k, y + h + 1, o.box); }
  });
}

function doorAt(L, x, gy, w, h, col, wall) {
  x = Math.round(x);
  L.faced(FRONT, () => {
  L.rect(x - 1, gy - h - 1, x + w + 1, gy, mul(wall, 0.55));
  L.rect(x, gy - h, x + w, gy, col);
  for (let k = 1; k < w; k += 2) L.rect(x + k, gy - h, x + k + 1, gy, mul(col, 0.82));
  L.px(x + w - 2, gy - Math.round(h / 2), mul(col, 1.6));
  });
  L.faced(UP, () => L.rect(x - 1, gy, x + w + 1, gy + 1, mul(wall, 0.9)));   // the step
}

function chimney(L, x, top, bottom, col = [150, 130, 120]) {
  brick(L,x,top,x+3,bottom,col);
  L.material("brick",()=>{
    for(let dx=-1;dx<=3;dx++) L.hit(x+dx,top,2.5,0,-.83,col);
  });
  return [x + 1, top - 1];
}

const WALLS = [[226, 214, 186], [214, 200, 176], [232, 222, 200], [206, 188, 160], [220, 206, 184]];
const ROOFS = { thatch: [[196, 160, 90], [180, 146, 80], [170, 140, 92]], tile: [[176, 84, 62], [160, 74, 58], [150, 92, 70]],
  slate: [[96, 100, 118], [84, 90, 104]], shingle: [[120, 86, 64], [106, 80, 62]] };

/* A house standing on gy, w wide. o: wall, roof (colour), kind (roof), style ("plaster" | "timber" |
 * "stone" | "planks"), wallH, seed, chimney (bool), door (bool). */
/* A house; on snowy land (L.snowy, set by the land's builder; or o.snow) with snow lying on it: whatever of the house is
 * topmost in each column - the roof's slopes and ridge, a chimney's cap, a porch roof - takes two pixels of it, in the
 * land's own snow colour (every roof stood bare under falling snow). */
function house(L, x, gy, w, o = {}) {
  if (!(o.snow ?? L.snowy)) return houseBody(L, x, gy, w, o);
  const x0 = Math.max(0, Math.floor(x) - 8), x1 = Math.min(L.W, Math.ceil(x + w) + 8), y1 = Math.min(L.H, Math.ceil(gy) + 1), bw = x1 - x0;
  if (bw <= 0 || y1 <= 0) return houseBody(L, x, gy, w, o);
  const was = new Float32Array(bw * y1 * 4);
  for (let y = 0; y < y1; y++) for (let xx = x0; xx < x1; xx++) { const i = y * L.W + xx, j = (y * bw + xx - x0) * 4;
    was[j] = L.a[i]; was[j + 1] = L.rgb[i * 3]; was[j + 2] = L.rgb[i * 3 + 1]; was[j + 3] = L.rgb[i * 3 + 2]; }
  const rs0 = L.roofSnow; L.roofSnow = L.snowCol || [232, 238, 246];
  let out; try { out = houseBody(L, x, gy, w, o); } finally { L.roofSnow = rs0; }
  const drawn = (xx, y) => { const i = y * L.W + xx, j = (y * bw + xx - x0) * 4; return L.a[i] > 0.5 && (was[j] !== L.a[i] || was[j + 1] !== L.rgb[i * 3] || was[j + 2] !== L.rgb[i * 3 + 1] || was[j + 3] !== L.rgb[i * 3 + 2]); };
  const sc = L.snowCol || [232, 238, 246];
  L.material("snow", () => { for (let xx = x0; xx < x1; xx++) { let y = 0; while (y < y1 && !drawn(xx, y)) y++;
    if (y >= y1 - 2) continue;
    L.hit(xx,y,((L.modelZ?.[y*L.W+xx]||128)-128)/2+.5,0,-.85,sc); if (drawn(xx, y + 1) && PX.hash01(xx * 7 + y, 4401) > 0.25) L.hit(xx,y+1,((L.modelZ?.[(y+1)*L.W+xx]||128)-128)/2+.5,0,-.85,sc); } });
  return out;
}
function houseBody(L, x, gy, w, o = {}) {
  const s = o.seed || 1, pick = (arr, k) => arr[Math.floor(h1(s, k, 5) * arr.length)];
  const kind = o.kind || pick(["thatch", "tile", "slate", "shingle"], 1);
  const wall = o.wall || pick(WALLS, 2), rc = o.roof || pick(ROOFS[kind], 3);
  const style = o.style || pick(["plaster", "timber", "plaster", "stone"], 4);
  // o.unit: a person's height where the house stands (px); then everything is measured from it, so a traveler could walk
  // in at the door: a storey 1.7 of it, the door 1.5 high and 0.6 wide, windows with sills half a person up
  const u = o.unit || 0, storeys = o.storeys || 1;
  const wh = u ? Math.round(storeys * 1.7 * u) : o.wallH || 12 + Math.round(h1(s, 6, 5) * 4), top = gy - wh;
  x = Math.round(x); w = Math.round(w);
  const form = o.form || "gable", sh0 = u ? Math.round(1.7 * u) : wh;
  if (form === "jetty" && storeys > 1) {                // the upper floors jut out over the street on their beams (Applewick)
    plaster(L, x - 2, top, x + w + 2, gy - sh0, wall, { seed: s, timber: [86, 60, 44] });
    plaster(L, x, gy - sh0, x + w, gy, wall, { seed: s + 1, timber: [86, 60, 44] });
    L.faced([0, 0.6], () => L.rect(x - 2, gy - sh0, x + w + 2, gy - sh0 + 1, [70, 50, 38]));   // the jetty's underside, in its own shade
  }
  else if (style === "stone") masonry(L, x, top, x + w, gy, mul(wall, 0.82), { seed: s });
  else if (style === "planks") planks(L, x, top, x + w, gy, wall);
  else if (style === "brick") brick(L, x, top, x + w, gy, wall, { seed: s });
  else plaster(L, x, top, x + w, gy, wall, { seed: s, timber: style === "timber" ? (o.timber || [86, 60, 44]) : null });
  if (form === "chalet") masonry(L, x, gy - sh0, x + w, gy, [150, 146, 140], { seed: s + 5 });   // a chalet: stone below, wood above
  else if (style !== "stone") masonry(L, x, gy - (u ? Math.max(2, Math.round(0.15 * u)) : 2), x + w, gy, [150, 144, 136], { seed: s + 5 });   // a stone footing
  // the roof and the shadow its eave throws on the wall
  // the roof: by a person, a storey or so high (a gable as wide as a long house made a pyramid); a longer house often turns
  // its eaves to the street, its ridge running along it
  const rh = o.roofH || (u ? Math.min(Math.round(w * 0.5), Math.round(u * (kind === "thatch" ? 1.6 : 1.3) * (0.85 + h1(s, 13, 5) * 0.3))) : Math.max(6, Math.round(w * (kind === "thatch" ? 0.5 : 0.42))));
  const half = Math.round(w / 2) + 2, cx = x + Math.round(w / 2) - (w % 2 ? 0 : 1), ridge = u && w > 3.4 * u && h1(s, 14, 5) > 0.35 ? Math.max(0, w - 2 * rh * 0.9) : 0;
  for(let yy=top;yy<top+2;yy++) for(let xx=x;xx<x+w;xx++)
    if(xx>=0 && xx<L.W && yy>=0) L.occlude(yy*L.W+xx,.48);
  // door and windows
  const out = { windows: [] };
  const shutters = h1(s, 8, 5) > 0.55 ? pick([[70, 110, 90], [150, 70, 60], [70, 90, 130]], 9) : null;
  if (u) {                                               // measured from a person
    const dw = Math.max(4, Math.round(0.6 * u)), dh = Math.round(1.5 * u), sh = 1.7 * u, ww = Math.max(3, Math.round(0.5 * u)), wwh = Math.max(3, Math.round(0.68 * u));
    const dx = x + Math.round(w * (0.3 + h1(s, 12, 5) * 0.4) - dw / 2);
    if (o.door !== false) doorAt(L, dx, gy, dw, dh, [104, 70, 50], wall);
    out.door = [dx, dw, dh];
    for (let f = 0; f < storeys; f++) {
      const n = Math.max(1, Math.floor((w - 2) / (1.7 * u))), wy = Math.round(gy - f * sh - 0.55 * u - wwh);
      for (let k = 0; k < n; k++) {
        const wx = x + Math.round((k + 0.5) * w / n - ww / 2);
        if (f === 0 && wx + ww + 1 > dx - 1 && wx - 1 < dx + dw + 1) continue;   // not over the door
        windowAt(L, wx, wy, ww, wwh, wall, { shutters: ww >= 4 ? shutters : null, box: f > 0 && h1(s, 11 + k + f * 7, 5) > 0.6 ? [230, 90, 110] : null });
        out.windows.push([wx + (ww >> 1), wy + 1]);
      }
    }
  } else {
    if (o.door !== false) doorAt(L, x + Math.round(w / 2) - 2, gy, 4, Math.min(8, wh - 3), [104, 70, 50], wall);
    const n = w >= 30 ? 2 : w >= 16 ? 1 : 0, wy = top + 4;
    for (let k = 0; k < n; k++) {
      const wx = n === 1 ? (h1(s, 10, 5) > 0.5 ? x + 3 : x + w - 6) : k === 0 ? x + 3 : x + w - 7;
      windowAt(L, wx, wy, 3, 3, wall, { shutters: w > 24 ? shutters : null, box: h1(s, 11 + k, 5) > 0.6 ? [230, 90, 110] : null });
      out.windows.push([wx + 1, wy + 1]);
    }
  }
  if (o.ivy && h1(s, 30, 5) < o.ivy) ivy(L, x, top + 2, x + w, gy, { seed: s });   // (Rustfield: ivy on everything built)
  const top2 = roofForm(L, form, { x, w, top, gy, u, storeys, cx, half, rh, ridge, rc, kind, s, wall, style });
  if(o.gableEnd && form==="gable"){
    // The exposed gable closes the section beneath the ridge. Leave a
    // two-pixel verge in the roofing material for the projecting pitch.
    out.rise=rh;
    const timber=o.timber || [86,60,44];
    for(let j=0;j<rh;j++){
      const r=Math.round(half*(j+1)/rh)-2, y=top-rh+j;
      for(let dx=-r;dx<=r;dx++){
        const frame=style==="timber" && (Math.abs(dx)===r || !dx || j===rh-1);
        const board=style==="planks", bed=board && j%3===0;
        L.material(frame||board?"wood":style==="stone"?"stone":"plaster",()=>
          L.hit(cx+dx,y,frame?2:bed?-.5:0,frame?.25*Math.sign(dx):0,bed?-.6:0,frame?timber:wall));
      }
    }
    if(rh>=10) windowAt(L,cx-1,top-5,3,4,wall);
  }
  if (top2 === null) return out;                        // (the form drew its own chimneys, or has none)
  if (o.chimney !== false) out.chimney = chimney(L, x + Math.round(w * 0.68), top - rh + Math.round(rh * 0.45) - 3, top - Math.round(rh * 0.3));
  return out;
}

/* The roof and the shape above the walls, by the country's architecture (towns in their country's own forms,
 * not only its materials). Returns null when it has drawn its own chimneys (or the form has none), else the roof's top.
 *   gable     a plain pitched roof (or eaves to the street on a long house)
 *   cottage   deep thatch hipped all round, sweeping low, an eyebrow dormer in it (Greenmere)
 *   jetty     a steep gable to the street over jettied floors (Applewick; the walls above)
 *   long      one long low roof, a chimney at each end (Bramblemoor)
 *   eaves     a low roof with upturned eaves, a pent roof along each floor (Emberwood)
 *   horsehead white walls rising above the roof in stepped gables, each step capped dark with turned-up tips (Jadestep)
 *   fisher    a steep gable to the street on a narrow house (Tidewatch)
 *   canal     a stepped gable front standing above a hidden roof, a hoist beam at its top (Reedwater)
 *   chalet    a wide low roof far over the walls, a balcony along each upper floor (Frostspire)
 *   terrace   one long slate roof, chimney stacks along its ridge (Rustfield)
 *   sawtooth  a workshop's roof of north lights, glazed faces in a row (Rustfield)
 *   domed     a flat roof behind a parapet, a dome on it (Cinderveil) */
function roofForm(L, form, p) {
  const { x, w, top, gy, u, storeys, cx, half, rh, ridge, rc, kind, s, wall } = p, U = u || 10, cap = [52, 50, 58];
  // Rolled tile termination curls away from the eave.
  const tip=(tx,ty,dir)=>L.material("glazed tile",()=>{
    for(let j=0;j<4;j++) {
      const t=j/3;
      L.hit(tx+dir*Math.round(2*t),ty-j,3-2*t*t,dir*.52,-.7*t,rc);
    }
    L.hit(tx+dir,ty,2.5,dir*.68,.38,rc);
  });
  if (form === "cottage") {
    const h = Math.round(rh * 1.2); roof(L, cx, top + 2, half + 1, h, rc, "thatch", s, Math.max(0, w - 2 * h * 0.9));
    const ex = x + Math.round(w * (0.3 + h1(s, 40, 5) * 0.3)), ey = top - Math.round(h * 0.35);   // the eyebrow: the thatch lifted over a window
    for (let dx = -5; dx <= 5; dx++) { const hy = Math.round(Math.sqrt(Math.max(0, 25 - dx * dx)) * 0.5);
      L.material("grass",()=>{
        for(let k=0;k<=hy;k++){
          const a=dx/5.5,b=k/3,q=Math.sqrt(Math.max(.01,1-a*a-b*b));
          const d=Math.hypot(a,1.83*b,q);
          L.hit(ex+dx,ey-k,3+4*q,a/d,-1.83*b/d,rc);
        }
      }); }
    windowAt(L, ex - 1, ey - 1, 3, 2, wall);
    return 0;
  }
  if (form === "jetty") { roof(L, cx, top, half + 2, Math.min(Math.round(w * 0.62), Math.round(U * 2.3)), rc, kind, s, 0); return 0; }
  if (form === "fisher") { roof(L, cx, top, half, Math.min(Math.round(w * 0.7), Math.round(U * 2.2)), rc, kind, s, 0); return 0; }
  if (form === "long") {
    const h = Math.max(4, Math.round(Math.min(U * 0.9, w * 0.25)));
    roof(L, cx, top, half, h, rc, kind, s, Math.max(0, w - 4));
    chimney(L, x + 1, top - h - 3, top); chimney(L, x + w - 4, top - h - 3, top);
    return null;
  }
  if (form === "eaves") {
    // a curved roof: narrow down from the ridge, then flaring out wide at the eaves (concave, as temple roofs are), its
    // corners swept up; courses of tile across it
    const h = Math.max(5, Math.round(U * 1.2)), hf = half + 5, rl = Math.max(2, Math.round(w * 0.32));
    for (let r = 0; r < h; r++) { const t = (r + 1) / h, hw = Math.round(rl + (hf - rl) * t * t), y = top - h + r;
      L.material("barrel tile",()=>{
        const run=(hf-rl)*t*t, pitch=2*(hf-rl)*t/h;
        for(let dx=-hw;dx<=hw;dx++){
          const hip=Math.max(0,Math.abs(dx)-rl);
          const arc=(((dx%4)+4)%4-1.5)/2;
          const nx=(hip?.7*Math.sign(dx):0)+.58*arc;
          const lip=r%3===2, ny=lip?.55:-pitch, d=Math.hypot(nx,ny,1);
          L.hit(cx+dx,y,run-(hf-rl)-hip*.7+(lip?0:1)-.58*arc*arc,nx/d,ny/d,rc);
        }
      }); }
    tip(cx - hf - 1, top - 1, -1); tip(cx + hf + 1, top - 1, 1);
    L.faced([0, -0.8], () => L.rect(cx - rl - 1, top - h - 1, cx + rl + 2, top - h, mul(rc, 0.75))); tip(cx - rl - 2, top - h - 1, -1);
    tip(cx + rl + 2, top - h - 1, 1);   // the ridge, its ends turned up
    for (let f = 1; f < storeys; f++) { const y = Math.round(gy - f * 1.7 * U);   // a pent roof along the floor line, its ends turned up
      L.faced([0, -0.6], () => L.rect(x - 3, y - 2, x + w + 3, y, mul(rc, 1.05))); L.faced([0, 0.5], () => L.rect(x - 3, y, x + w + 3, y + 1, mul(rc, 0.62)));
      tip(x - 4, y - 1, -1); tip(x + w + 3, y - 1, 1); }
    return 0;
  }
  if (form === "horsehead") {
    roof(L, cx, top, half - 2, Math.max(3, Math.round(U * 0.6)), rc, kind, s, Math.max(0, w - 8));   // the roof, mostly hidden
    const steps = w > 2.7 * U ? 4 : 3, sw = w / (steps * 2 - 1), sh = Math.max(3, Math.round(U * 0.79));
    for (let k = 0; k < steps * 2 - 1; k++) {                   // the front wall's stepped top, highest in the middle
      const lvl = steps - 1 - Math.abs(k - (steps - 1)), xa = Math.round(x + k * sw), xb = Math.round(x + (k + 1) * sw), yt = top - sh * (lvl + 1);
      plaster(L, xa, yt, xb, top, wall, { seed: s + k });
      roof(L, Math.floor((xa+xb)/2), yt, Math.ceil(sw/2)+1, 3, rc, "tile", s+k, sw);
      L.material("tile",()=>{L.hit(xa-2,yt-3,2,-.6,-.6,cap); L.hit(xb+1,yt-3,2,.6,-.6,cap);});   // the caps' turned-up ends
    }
    return null;
  }
  if(form==="neck" || form==="bell"){
    // Dutch parapet above a narrow warehouse. The bell sweeps out
    // continuously, the neck has a projecting cornice on each shoulder.
    const h=Math.round(1.85*U), neck=Math.max(2,Math.round(.18*w));
    const cornice=[223,207,177];
    for(let j=0;j<h;j++){
      const t=j/h, flare=form==="bell"?t*t*(3-2*t):Math.max(0,2*t-1)**2;
      const r=Math.round(neck+(w/2-neck)*flare), y=top-h+j;
      for(let dx=-r;dx<=r;dx++){
        const rim=Math.abs(dx)===r, bed=j%3===2, seam=(dx+3*Math.floor(j/3))%7===0;
        L.material(rim?"stone":"brick",()=>L.hit(cx+dx,y,rim?2:seam||bed?-.5:0,
          rim?.53*Math.sign(dx):seam?.28:0,rim?-.56:bed?.32:0,rim?cornice:wall));
      }
    }
    L.panel("stone",3,()=>L.rect(cx-neck-2,top-h-2,cx+neck+3,top-h,cornice));
    L.panel("wood",4,()=>L.rect(cx,top-h+1,cx+5,top-h+3,[75,49,36]));
    windowAt(L,cx-1,top-Math.round(h*.56),3,Math.round(h*.38),wall);
    return null;
  }
  if (form === "canal") {
    roof(L, cx, top, half - 2, Math.max(3, Math.round(U * 0.5)), rc, kind, s, 0);
    const steps = 3, sh = Math.max(3, Math.round(U * 0.6)), stone = [226, 216, 196];
    for (let k = 0; k < steps; k++) {                           // the gable front standing above the eaves, stepped in toward its top
      const inset = Math.round((k + 1) * w / (2 * steps + 1)), xa = x + inset, xb = x + w - inset, yt = top - sh * (k + 1);
      if (xb - xa < 3) break;
      if (style0(p) === "brick") brick(L, xa, yt, xb, yt + sh, wall, { seed: s + k }); else plaster(L, xa, yt, xb, yt + sh, wall, { seed: s + k });
      L.faced([0, -0.8], () => { L.rect(xa - 1, yt - 1, xa + 2, yt, stone); L.rect(xb - 2, yt - 1, xb + 1, yt, stone); });   // a stone on each step
      if (k === steps - 1) { L.faced([0, -0.8], () => L.rect(xa - 1, yt - 1, xb + 1, yt, stone));
        L.faced(FRONT, () => L.rect(cx - 1, yt + 1, cx + 3, yt + 2, [70, 52, 40])); }   // its coping, the hoist beam
      if (k === 0 && xb - xa > 6) windowAt(L, cx - 1, yt + 1, 3, Math.max(2, sh - 3), wall);
    }
    return null;
  }
  if (form === "chalet") {
    const h = Math.max(4, Math.round(U * 0.95)), hf = half + 5;
    for (let f = 1; f < storeys; f++) { const y = Math.round(gy - f * 1.7 * U + U * 0.05), wood = [96, 66, 46];   // a balcony along the floor, on its brackets
      L.faced(FRONT, () => { L.rect(x - 3, y - Math.round(U * 0.5), x + w + 3, y - Math.round(U * 0.5) + 1, wood);
        for (let bx = x - 3; bx <= x + w + 2; bx += 2) L.rect(bx, y - Math.round(U * 0.5), bx + 1, y, wood); });
      L.faced([0, -0.8], () => L.rect(x - 3, y, x + w + 3, y + 1, mul(wood, 1.15))); }
    roof(L, cx, top, hf, h, rc, kind, s, Math.max(0, w - 2 * h * 2));
    L.occluded(0.55, () => L.faced([0, 0.6], () => L.rect(x, top, x + w, top + 2, wall)));   // the deep eave shuts the wall under it in from the sky
    return 0;
  }
  if (form === "terrace") {
    const h = Math.max(4, Math.round(U * 0.95));
    roof(L, cx, top, half, h, rc, kind, s, Math.max(0, w - 2 * h * 0.9));
    for (let cxk = x + Math.round(U * 0.8); cxk < x + w - 3; cxk += Math.round(U * 1.6)) chimney(L, cxk, top - h - 3, top - h + 2, [168, 92, 72]);   // the stacks along the ridge
    return null;
  }
  if (form === "sawtooth") {
    const n = Math.max(2, Math.round(w / (1.3 * U))), tw = w / n, th = Math.max(4, Math.round(U * 0.8));
    for (let i = 0; i < n; i++) { const xa = Math.round(x + i * tw), xb = Math.round(x + (i + 1) * tw);
      for (let xx = xa; xx < xb; xx++) { const hh = Math.round(th * (xx - xa + 1) / (xb - xa)); for (let yy = top - hh; yy < top; yy++) {
        if (xx >= xb - 2) L.faced(FRONT, () => { if (xx === xb - 1) L.px(xx, yy, mul(rc, 0.7)); else L.material("lamp glass", () => L.px(xx, yy, GLASS, true)); });   // the north light's glazing
        else {
          const slope=th/(xb-xa), d=Math.hypot(slope,1,1);
          L.material("slate",()=>L.hit(xx,yy,yy-top+slope*(xx-xb),-slope/d,-1/d,rc));
        } } } }
    return null;
  }
  if(form==="flat" || form==="windtower"){
    masonry(L,x-1,top-4,x+w+1,top,wall,{seed:s});
    L.material("stone",()=>{
      for(let px=x-2;px<x+w+2;px++) L.hit(px,top-5,2.5,0,-.8,wall);
    });
    return null;
  }
  if (form === "domed") {
    const lip = mul(wall, 1.1);
    L.faced([0, -0.8], () => L.rect(x - 1, top - 3, x + w + 1, top - 2, lip)); L.faced(FRONT, () => L.rect(x - 1, top - 2, x + w + 1, top, mul(wall, 0.92)));   // the parapet
    // each roof its own: a dome of its own size and place, two small ones, or a dome raised on a drum; none on some (one dome
    // of one size in the middle of every roof read as a row of copies)
    const pick = h1(s, 41, 5), dome = (dx0, r, base) => {   // a dome, its round lit toward the light, its finial
      L.material(kind==="tile"?"tile":"slate",()=>{
        for(let j=0;j<=r;j++) for(let i=-r;i<=r;i++){
          const d=r*r-i*i-j*j;
          if(d>=0) L.hit(dx0+i,base-j,Math.sqrt(d),i/r,-j/r,rc);
        }
      });
      L.panel("metal",0,()=>L.rect(dx0,base-r-2,dx0+1,base-r,rc));
    };
    const r0 = Math.max(3, Math.round(Math.min(w * 0.28, U * 1.1) * (0.65 + h1(s, 43, 5) * 0.6))), base = top - 3;
    if (pick > 0.75 && w > 4 * r0) { const r = Math.max(2, Math.round(r0 * 0.6)); dome(x + Math.round(w * 0.27), r, base); dome(x + Math.round(w * 0.73), r, base); }
    else if (pick > 0.55) { const dh = Math.max(2, Math.round(U * 0.5)), dx0 = x + Math.round(w * (0.3 + h1(s, 42, 5) * 0.4)), r = Math.max(3, Math.round(r0 * 0.8));   // a drum under it
      plaster(L, dx0 - r, base - dh, dx0 + r + 1, base + 1, wall, { seed: s + 9 }); dome(dx0, r, base - dh); }
    else if (pick > 0.2) dome(x + Math.round(w * (0.3 + h1(s, 42, 5) * 0.4)), r0, base);
    return null;
  }
  roof(L, cx, top, half, rh, rc, kind, s, ridge);
  return 0;
}
const style0 = (p) => p.style || "plaster";
/* A stone tower: masonry, crenellations whose tops catch the light, arrow slits, and either
 * battlements or a pointed roof. o: col, roof (colour or null), slits, flag, seed, ruin. */
function tower(L, cx, gy, w, h, o = {}) {
  const col = o.col || [150, 146, 140], s = o.seed || 3, x0 = Math.round(cx - w / 2), x1 = x0 + w, top = gy - h;
  L.faced(FRONT, () => {                               // its face, the slits, the parapet's shadow, the flagpole face us
  masonry(L, x0, top, x1, gy, col, { seed: s, moss: o.moss });
  if (o.ruin) {
    for (let x = x0; x < x1; x++) { const bite = Math.floor(PX.fbm1(x / 4, s + 3, 2) * 9); for (let y = top; y < top + bite; y++) if (x >= 0 && x < L.W && y >= 0) L.a[y * L.W + x] = 0; }
  } else if (o.roof) {
    roof(L, cx, top, Math.round(w / 2) + 2, Math.round(w * 1.1 * (o.roofScale || 1)), o.roof, "slate", s);
  } else {
    const mw = 3, lit = col;
    for (let x = x0 - 1; x < x1 + 1; x += mw * 2) { masonry(L, x, top - 4, Math.min(x + mw, x1 + 1), top, col, { seed: s + x }); L.rect(x, top - 4, Math.min(x + mw, x1 + 1), top - 3, lit); }
    L.panel("stone",3,()=>L.rect(x0-1,top-1,x1+1,top+1,col));
  }
  const slits = o.slits ?? Math.max(1, Math.floor(h / 16));
  for (let k = 0; k < slits; k++) { const y = top + 8 + k * Math.floor((h - 12) / Math.max(1, slits)); L.panel(o.lit?"lamp glass":"glass",0,()=>L.rect(cx-.5,y,cx+.5,y+4,o.lit?GLASS:[40,34,34],o.lit?"lamp":false)); }
  if (o.flag) { const fy = top - (o.roof ? Math.round(w * 1.1) : 4); L.rect(cx, fy - 9, cx + 1, fy, [80, 70, 60]);
    L.live(["flag", cx + 1, fy - 9, 5, 4, o.flag, cx], () => { L.rect(cx + 1, fy - 9, cx + 6, fy - 5, o.flag);
      L.rect(cx + 1, fy - 6, cx + 6, fy - 5, mul(o.flag, 0.75)); }); }
  });
}

/* A round striped tent seen side-on, shaded as a cone (the left half turned from the light), with
 * a scalloped valance, an open flap and a pennant. */
const tentTone = (f) => (f < -0.45 ? 0.72 : f < 0.1 ? 0.88 : f > 0.6 ? 1.1 : 1);
function tent(L, cx, gy, w, h, a = [220, 60, 60], b = [244, 236, 220]) {
  cx = Math.round(cx);
  const wallH = Math.round(h * 0.38), coneH = h - wallH;
  for (let r = 0; r < h; r++) {
    const y = gy - h + r, cone = r < coneH, ww = cone ? Math.max(0.5, w * (r + 1) / coneH) : w;
    for (let dx = -Math.round(ww); dx <= Math.round(ww); dx++) {
      const stripe = Math.floor((dx / Math.max(1, ww) + 1) * (cone ? 4 : 4) + 0.5) % 2;
      const c = stripe ? a : b, f = dx / Math.max(1, ww), af = Math.abs(f);
      // round, so each pixel faces out by where it is across (f): its tone facing the light, and facing away from it, as
      // the painted cone had them on its right and left (a facet, rule 16: the same tent under the reference light)
      L.facetPx(cx + dx, y, c, f, tentTone(af), tentTone(-af), cone ? -0.35 : -0.1);
    }
  }
  for (let dx = -w; dx <= w; dx++) if (((dx % 4) + 4) % 4 < 2) L.facetPx(cx + dx, gy - wallH, a, dx / w, 1, 0.75, -0.1, 0);   // valance
  L.faced(FRONT, () => { for (let r = 0; r < wallH - 1; r++) for (let dx = -Math.floor(r / 2); dx <= Math.floor(r / 2); dx++) L.px(cx + dx + 2, gy - wallH + 1 + r, [60, 40, 44]);   // the open flap
    L.rect(cx, gy - h - 5, cx + 1, gy - h, [120, 100, 80]); }); L.live(["flag", cx + 1, gy - h - 5, 4, 2, [240, 200, 60], cx], () => L.rect(cx + 1, gy - h - 5, cx + 5, gy - h - 3, [240, 200, 60]));
}

/* A small figure, 9-12 px, for the people on the road and in the towns (here with the buildings, so the land builders
 * can draw them too). */
function person(L, x, gy, o = {}) {
  const h = o.h || 11, body = o.body || [90, 110, 140], skin = o.head || [232, 190, 150];
  const legC = o.legs === undefined ? mul(body, 0.6) : mul(body, 0.6);
  x = Math.round(x);
  L.faced((px) => [Math.max(-0.8, Math.min(0.8, (px + 0.5 - x) * 0.35)), -0.1], () => {   // round: facing out by where it is across
  if (o.sit) {
    L.rect(x - 2, gy - 2, x + 3, gy, legC);
    L.rect(x - 2, gy - 7, x + 2, gy - 2, body);
    L.rect(x - 2, gy - 10, x + 1, gy - 7, skin);
  } else {
    const stride = o.legs ? 1 : 0;
    if (o.robe) L.rect(x - 2, gy - 4, x + 2, gy, mul(body, 0.85));
    else { L.rect(x - 2 - stride, gy - 3, x - 1 - stride, gy, legC); L.rect(x + stride, gy - 3, x + 1 + stride, gy, legC); }
    // a body with shoulders and a coat's hem, a head with hair on it (a skin box on a box of colour read as a peg, not a
    // person)
    const hair = o.hair || [[58, 40, 30], [112, 74, 42], [196, 160, 104], [40, 36, 40], [150, 146, 140]][Math.floor(hash01(x * 7 + gy, 77) * 5)];
    L.rect(x - 2, gy - h + 4, x + 2, gy - 3, body); L.rect(x - 1, gy - h + 3, x + 1, gy - h + 4, body);   // (the shoulders' slope)
    if (h >= 10) L.rect(x - 2, gy - 4, x + 2, gy - 3, mul(body, 0.78));   // the coat's hem
    L.rect(x - 2, gy - h, x + 1, gy - h + 3, o.mask || skin);
    if (!o.mask && !o.hood && !o.hat) { L.rect(x - 2, gy - h, x + 1, gy - h + 1, hair); L.px(x - 2, gy - h + 1, hair); }   // hair, the back of the head
  }
  const top = o.sit ? gy - 10 : gy - h;
  if (o.hood) { L.rect(x - 3, top - 1, x + 2, top + 1, o.hood); L.rect(x - 3, top, x - 2, top + 3, o.hood); }
  if (o.hat) { L.rect(x - 3, top, x + 3, top + 1, o.hat); L.rect(x - 2, top - 2, x + 2, top, o.hat); }
  const ay = o.sit ? gy - 6 : gy - h + 4;
  if (o.arm === "up") L.rect(x + 2, ay - 4, x + 3, ay + 1, body);
  else if (o.arm === "out") L.rect(x + 2, ay, x + 5, ay + 1, body);
  else if (o.arm !== "none") L.rect(x + 2, ay, x + 3, ay + 4, body);
  });
}
// Construction depths measured from the recessed door and glazing.
const panel = (fn,material,z) => (L,...args)=>L.panel(material,z,()=>fn(L,...args));
house=panel(house,"plaster",1);
tower=panel(tower,"stone",1);
plaster=panel(plaster,"plaster",1);
planks=panel(planks,"wood",1);
windowAt=panel(windowAt,"wood",2);
doorAt=panel(doorAt,"wood",.5);
chimney=panel(chimney,"brick",0);
ivy=panel(ivy,"leaf",3);
Object.assign(PX, { masonry, brick, ivy, plaster, planks, roof, windowAt, doorAt, chimney, house, tower, tent, person, ARCH_WALLS: WALLS, ARCH_ROOFS: ROOFS });
})(typeof self !== "undefined" ? self : this);
