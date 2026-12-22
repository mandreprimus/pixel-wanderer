/* Pixel Wanderer: fifteen regions. Each owns a palette, silhouettes, path surface, props,
 * critters, particles, climate and weather. A port of regions.py.
 *
 * A region is drawn as seven parallax layers. Every layer is built in 256-px chunks from world
 * coordinates (buildLayer, run in the workers), so chunks join seamlessly forever. */
(function (G) {
"use strict";
// the game's namespace, PW: its prototype the engine's (px.js), so every engine name reads through it; Pixel Wanderer's
// own names are its own (ENGINE.md decision 6). This is the game's first script (parts.js).
const PW = (G.PW = Object.setPrototypeOf(G.PW || {}, G.PX));
const { H, G0, hash01, hash2, fbm1, fbm2, bayer, lerp, C, mul, ramp, posmod, clamp, Layer, Ctx, scatter,
  fillRidge, leafyTree, farTree, mushroom, crystal, willow, floatingIsland, genTree, genMushroom, blob, stampLine, moundAt, cylAt, capAt } = PW;
const trunc = Math.trunc;

// name, parallax factor (its haze depth, DEPTH: 0 far .. 1 near, from where it truly stands - CAM.lens below)
// In the order drawn, far to near by the lens: the floating islands (skyfar) scroll faster than the far ranges, so they are
// nearer (2.4 km against 4) and drawn over them - the G-buffer
// gives them a depth just nearer than the ranges'; on screen 0.07% of the islands' pixels were behind a range
// (their chains' tips, measured over Skyreach's walk), so depth, scroll, haze and cover agree.
// land: the receding land (landscape.js), every distance from the verge to the far ranges in one; a country has it or the
// cards of the middle distance, and what is drawn at mid and water stands on it.
const LAYERS = [["far", 0.08], ["skyfar", 0.10], ["land", 0.33], ["mid", 0.25], ["water", 0.40],
  ["near", 0.55], ["ground", 1.0], ["fg", 1.35]];   // (no layer of blurred or transparent things at the eye)
/* The one camera (camera.js, the engine's): F 450 px (a view about 56 degrees across the 480 px of art), D0 30 m: a
 * traveler's 24 px are 1.6 m, the eye (FEET_Y - HORIZON) * D0 / F = 4.3 m up. Its lens,
 * measured from each layer's drawn heights in every country:
 * the near layer's trees stand 10-13 m at the parallax's own 55 m - true; but the far ranges rise 75-105 px, which at
 * the parallax's 375 m makes 70-90 m hills, where ranges that size (about 800 m) stand about 4 km off. So the far layer
 * (0.08) is 4 km: the middle hills (0.25) are then 316 m (their 60-80 px: hills of 45-60 m), the water (0.40) 111 m,
 * Skyreach's floating islands (skyfar, 0.10) 2.4 km. The air by true distance: the grass at the eye none, the path 0.15,
 * the near trees 0.38, the water 0.5, the middle hills 0.64, the far ranges 0.86 (the layers' depths as they were set by
 * eye, kept as one table by true distance, so the TV's picture holds). Whatever is drawn - a layer, a prop, a far
 * monastery - is hazed by where it stands through this one curve, in the day's air. At f/2.8 the focus's blur circle is
 * 0.07 px for the grass at the eye and 0.18 px for the far ranges: at the world's true scale no lens blurs anything here
 * (HD-2D's tilt-shift blur is the look of a miniature, so the TV's picture takes none - the world is not a model). */
const PAR0 = Object.fromEntries(LAYERS);
PW.setup({ layers: LAYERS,
  stages: ["sky", "skyfar", "far", "mid", "water", "near", "ground", "fg"],
  land: ["near", "water", "mid", "far"],                  // the layers whose land is a line in the one heightfield, near to far
  camera: { F: 450, D0: 30, horizon: PW.HORIZON, feet: PW.FEET_Y, groundTop: PW.G0 + 2, farM: 4000,
    pace: { near: PAR0.near, feet: PAR0.ground, far: PAR0.far },
    air: (L) => [[30 / PAR0.fg, 0], [30, 0.15], [L.dNear, 0.38], [L.dOf(PAR0.water), 0.5], [L.dOf(PAR0.mid), 0.64], [L.dFar, 0.86]] } });
const { PAR, DEPTH, CAM } = PW;

const REG = {
  greenmere: { name: "Greenmere Meadows", sky: [[84, 156, 228], [204, 234, 248]], night: [[8, 16, 40], [28, 46, 84]],
    far: [130, 170, 200], mid: [110, 156, 78], fol: [[88, 136, 54], [124, 158, 62], [76, 124, 60]],   // (olive and yellow greens: never a toy green)
    grass: [128, 168, 74], dirt: [196, 166, 116], fg: [46, 92, 38], path: "dirt",
    dress: [[240, 230, 120], [236, 150, 170], [244, 240, 226]],
    particles: "petals", lantern: [255, 214, 140] },
  // (a clear autumn blue, not a red-brown that makes the whole picture one hue; far hills take the sky's blue)
  emberwood: { name: "Emberwood", sky: [[74, 124, 204], [238, 216, 176]], night: [[22, 8, 24], [66, 26, 36]],
    far: [100, 100, 148], mid: [150, 60, 52], fol: [[212, 70, 40], [236, 128, 46], [182, 40, 42], [244, 168, 58]],
    grass: [146, 96, 50], dirt: [104, 66, 50], fg: [58, 18, 18], path: "leaves", patch: [[190, 126, 54], [112, 106, 58]],   // (leaf-fall lying gold, moss between)
   
    dress: [[220, 70, 40], [246, 150, 50], [190, 50, 40]], particles: "leaves",
    lantern: [255, 150, 90] },
  glimmerfen: { name: "Glimmerfen", sky: [[84, 160, 196], [216, 236, 212]], night: [[2, 14, 20], [10, 42, 48]],   // (a clear water-meadow by day, not grey-teal murk)
    far: [120, 168, 170], mid: [72, 134, 104], fol: [[84, 158, 104], [62, 134, 96]],
    grass: [92, 154, 96], dirt: [150, 112, 74], fg: [26, 70, 54], path: "boardwalk",
    dress: [[120, 240, 210], [246, 176, 204], [250, 244, 236]], particles: "fireflies",
    lantern: [150, 255, 230] },
  mycelium: { name: "Mycelium Hollow", sky: [[150, 112, 192], [250, 208, 228]], night: [[14, 6, 30], [48, 20, 62]],
    far: [130, 98, 168], mid: [122, 90, 150], fol: [[196, 64, 150], [64, 172, 184], [236, 136, 56], [150, 88, 206]],
    grass: [130, 100, 150], dirt: [190, 164, 180], fg: [40, 20, 54], path: "moss",
    dress: [[240, 120, 200], [110, 230, 240]], particles: "spores",
    lantern: [240, 140, 220] },
  frostspire: { name: "Frostspire Peaks", sky: [[118, 168, 222], [228, 240, 250]], night: [[4, 12, 34], [20, 40, 80]],
    far: [196, 212, 238], mid: [120, 168, 214], fol: [[56, 92, 100]],
    grass: [214, 226, 244], dirt: [164, 178, 204], fg: [92, 116, 156], path: "snow",
    dress: [[236, 242, 252], [190, 230, 250]], particles: "glitter",
    lantern: [255, 220, 150] },
  skyreach: { name: "Skyreach Ruins", sky: [[50, 106, 218], [252, 228, 172]], night: [[8, 12, 40], [44, 36, 80]],
    far: [222, 184, 128], mid: [214, 164, 104], fol: [[150, 170, 70], [124, 150, 60]],
    grass: [200, 188, 110], dirt: [228, 214, 178], fg: [110, 100, 44], path: "flag",
    dress: [[240, 220, 150], [210, 200, 120]], particles: "dust",
    lantern: [255, 230, 160] },
  saltglass: { name: "Saltglass Flats", sky: [[118, 110, 202], [252, 226, 228]], night: [[10, 14, 40], [40, 36, 70]],
    far: [126, 100, 116], mid: [196, 176, 180], fol: [[214, 206, 222]],   /* (the far and middle lands a few steps below the salt: all within a narrow pale band, nothing read) */
    /* (A salt flat's crust is white (the photographs:
       references/photos/salt-flat--*), and what keeps it from washing out is the rest: the dry high air's sky a deep blue at
       the zenith, far darker than the salt, and the ranges round it dark, brown-violet - three masses, sky, ranges, salt.
       Here: the zenith deep (a lavender blue), the far range and the middle
       swell dark and warm, brown-mauve against the cool sky as the photographs' ranges are; measured against them: the
       land as bright (p50 0.8-0.9 there), the sky darker than it) */
    grass: [240, 236, 238], dirt: [206, 196, 212], fg: [124, 106, 142], path: "salt",   // (the nearest plane dark - the one dark mass a white land has)
    dress: [[250, 196, 214], [246, 238, 240]], particles: "shimmer",
    lantern: [255, 200, 220] },
  deepwood: { name: "The Deepwood", sky: [[110, 150, 120], [186, 206, 160]], night: [[4, 10, 12], [14, 28, 26]],   // an old wood: trunks
    far: [84, 112, 98], mid: [56, 88, 64], fol: [[46, 96, 56], [60, 114, 62], [38, 82, 54]],                      // right up to the path,
    grass: [74, 112, 62], dirt: [98, 76, 54], fg: [22, 44, 28], path: "dirt", canopy: true,                        // the canopy closing
    dress: [[226, 236, 206], [196, 214, 250], [244, 206, 130]],   // overhead, shafts of
    particles: "fireflies", lantern: [255, 214, 150] },                                                           // light, things that glow
  bramblemoor: { name: "Bramblemoor", sky: [[110, 108, 180], [222, 206, 228]], night: [[8, 10, 26], [30, 32, 56]],   // a big clear sky over
    far: [106, 108, 176], mid: [150, 96, 146], fol: [[84, 118, 58], [106, 132, 62]],                              // heather hills gone blue
    grass: [140, 96, 130], dirt: [96, 72, 58], fg: [72, 46, 70], path: "peat",                                    // with distance
    patch: [[112, 146, 76], [196, 178, 104]],                                                                      // among the heather: bracken, pale moor grass
    dress: [[176, 110, 150], [240, 200, 60]], particles: "mist",
    lantern: [255, 210, 150] },
  tidewatch: { name: "Tidewatch Coast", sky: [[60, 160, 226], [196, 236, 246]], night: [[4, 16, 40], [14, 44, 74]],
    far: [80, 130, 160], mid: [232, 226, 210], fol: [[150, 176, 120], [170, 186, 132]],
    grass: [200, 198, 152], dirt: [234, 222, 184], fg: [110, 120, 70], path: "sand",
    dress: [[250, 240, 230], [240, 180, 170]], particles: "spray",
    lantern: [255, 240, 200] },
  cinderveil: { name: "Cinderveil", sky: [[50, 58, 128], [252, 168, 118]], night: [[10, 8, 26], [64, 30, 56]],
    far: [112, 98, 142], mid: [92, 82, 118], fol: [[96, 84, 124]],
    grass: [88, 80, 106], dirt: [70, 64, 84], fg: [44, 38, 62], path: "ash",
    dress: [[255, 170, 96], [176, 124, 236], [110, 214, 204]], particles: "embers",
    lantern: [255, 190, 130] },
  jadestep: { name: "Jadestep Terraces", sky: [[130, 186, 180], [232, 240, 222]], night: [[6, 18, 22], [24, 48, 50]],
    far: [120, 160, 150], mid: [96, 160, 110], fol: [[100, 168, 96], [120, 186, 104]],
    grass: [96, 166, 116], dirt: [184, 180, 164], fg: [40, 90, 56], path: "steps",
    dress: [[250, 250, 240], [240, 200, 210]], particles: "petals",
    lantern: [255, 236, 170] },
  // Rustfield: the old works long since given back to nature - meadow between the rails, machines
  // grown over, still wheels and gantries as monuments, copper-green pools that hold the sky; brick red, verdigris,
  // gold grass, blue sky
  rustfield: { name: "Rustfield", sky: [[78, 132, 206], [218, 230, 236]], night: [[10, 16, 38], [40, 46, 76]],
    far: [192, 108, 84], mid: [168, 158, 104], fol: [[96, 152, 80], [128, 172, 88], [112, 160, 72]],
    grass: [150, 150, 92], dirt: [150, 118, 92], fg: [50, 88, 46], path: "rails",
    dress: [[236, 92, 70], [250, 214, 96], [250, 248, 236]],
    particles: "petals", lantern: [255, 220, 150] },
  applewick: { name: "Applewick Vale", sky: [[128, 170, 210], [250, 220, 168]], night: [[8, 16, 38], [30, 44, 76]],
    far: [140, 146, 178], mid: [178, 170, 92], fol: [[66, 118, 50], [84, 134, 56], [58, 106, 46]],
    grass: [160, 176, 78], dirt: [190, 160, 112], fg: [70, 110, 46], path: "dirt", fruit: [214, 58, 48], wheat: [222, 196, 112],
    dress: [[250, 250, 240], [240, 200, 80], [230, 120, 150]],
    particles: "petals", lantern: [255, 214, 140] },
  reedwater: { name: "Reedwater Reaches", sky: [[140, 158, 192], [232, 228, 234]], night: [[6, 16, 30], [24, 44, 60]],
    far: [150, 164, 184], mid: [126, 150, 122], fol: [[120, 150, 110], [146, 170, 128], [104, 136, 100]],
    grass: [128, 158, 112], dirt: [176, 158, 118], fg: [40, 80, 54], path: "dirt",
    dress: [[250, 250, 240], [196, 170, 232], [250, 226, 120]],
    particles: "fireflies", lantern: [255, 214, 150] },
};
const ORDER = Object.keys(REG);

const SNOWG = [226, 232, 244];
// how often each region has lakes beside the road (a threshold on slow noise: lower is more often)
// (none where open water already lies behind: a pond would only mirror the marsh or the sea, and there
// are seldom ponds beside big water; Reedwater's "lakes" are its river, below the far bank)
/* The water is one network (the rules procedural rivers keep: water runs downhill; rivers join and never split; a stream
 * ends in a river or a lake, a lake has its outlet). Where a country's "lakes" are its river, it runs the whole way along
 * the far side of the ground, swelling and narrowing, never ending in a pond's rounded tip; a stream crossing the road is
 * its tributary and runs into its near bank; whatever crosses it from the far fields crosses at a ford. (Without this a
 * country's water is a chain of ponds with streams running up between them into nothing, and flocks walk across it.)
 * Elsewhere a pond on a stream's way is fed by it (the stream runs in at the far shore and out at the near one). */
/* The fords on a river, in ground-layer (= world) x: a shallow place where it runs wide and thin over gravel, stepping
 * stones across - where the flock and the far fields' people cross (catalog-life shepherd). Clear of the streams. */
function fordsIn(region, seed, x0, x1) {
  if (!PW.hasRiver(region)) return [];
  const out = [], sp = 1300, st = streamsIn(region, seed, x0 - 400, x1 + 400);
  for (let i = Math.floor(x0 / sp) - 1; i <= Math.ceil(x1 / sp); i++) {
    if (hash01(i, seed + 660) < 0.2) continue;
    const x = Math.round(i * sp + 200 + hash01(i, seed + 661) * sp * 0.6);
    if (x >= x0 && x < x1 && !st.some((sx) => Math.abs(sx + 12 - x) < 160)) out.push(x);
  }
  return out;
}
const FORD_HALF = 22;                                   // how far either side of its middle a ford runs shallow
/* Streams crossing the road, part of the land like everything else: where they are, in ground-layer
 * (= world) x. The travelers stop at one now and then to drink (world.js). */
function streamsIn(region, seed, x0, x1) { return PW.streamsAlong(region, seed, x0, x1); }   // (land.js: at the bottom of each vale)
const SEASONS = {
  applewick: { spring: { fol: [[230, 236, 220], [246, 214, 226], [150, 200, 110]], grass: [124, 190, 88], fruit: null },
    summer: { fruit: [120, 176, 70] },
    autumn: { fol: [[150, 156, 64], [196, 150, 60], [120, 140, 60]], grass: [170, 162, 90], mid: [196, 170, 96], fg: [190, 160, 90], fruit: [214, 52, 44] },
    winter: { grass: [236, 232, 226], mid: [214, 210, 206], far: [188, 194, 206], snow: true, dirt: [178, 164, 146], fg: [164, 146, 98], fruit: null } },   // (each winter its own: Applewick a low gold sun on cream snow, the orchard grass and the gravel showing)
  reedwater: { spring: { fol: [[130, 190, 100], [160, 204, 110]], grass: [124, 180, 96], blossom: [250, 236, 210] },
    autumn: { fol: [[200, 160, 70], [214, 120, 60], [170, 150, 70]], grass: [150, 150, 90], mid: [140, 146, 96] },
    winter: { grass: [214, 226, 236], mid: [180, 198, 210], far: [168, 188, 206], snow: true, dirt: [140, 138, 146], fg: [176, 148, 96] } },   // (Reedwater: a cold damp blue, the reed beds tawny, the track frozen mud)
  greenmere: { spring: { fol: [[136, 180, 80], [166, 196, 96], [112, 162, 74]], grass: [136, 180, 82], blossom: [248, 206, 222] },
    autumn: { fol: [[214, 140, 52], [232, 190, 70], [190, 96, 46]], grass: [168, 160, 82], mid: [150, 150, 84] },
    winter: { grass: [228, 234, 240], mid: [200, 212, 216], far: [178, 196, 212], snow: true, dirt: [150, 132, 112], fg: [176, 160, 112] } },   // (Greenmere: fields under snow, last year's straw standing through it, the cart track churned to mud)
  emberwood: { spring: { fol: [[242, 140, 152], [250, 190, 172], [226, 112, 124]], grass: [124, 112, 66], mid: [170, 80, 90], blossom: [255, 230, 236] },
    summer: { fol: [[150, 30, 52], [182, 58, 60], [124, 24, 44]], grass: [112, 62, 42], mid: [110, 30, 40] },
    winter: { grass: [214, 206, 214], mid: [120, 92, 104], snow: true, dirt: [170, 160, 170], fg: [90, 70, 80] } },
  glimmerfen: { spring: { fol: [[80, 150, 92], [102, 172, 102]], grass: [70, 130, 86] },
    autumn: { fol: [[180, 160, 64], [150, 128, 52]], grass: [150, 144, 74], reed: [140, 110, 60] },
    winter: { fol: [[150, 160, 166], [130, 140, 146]], grass: [208, 218, 228], mid: [190, 202, 210], snow: true, frozen: true, reed: [150, 140, 120], fg: [90, 110, 120] } },   // (mid: the fen's meadows under snow - left out, they stayed summer green)
  mycelium: { spring: { fol: [[240, 156, 206], [156, 224, 232], [250, 204, 146], [204, 174, 242]] },
    autumn: { fol: [[204, 112, 52], [164, 82, 44], [224, 162, 72], [142, 92, 122]], grass: [120, 80, 92] },
    winter: { grass: [222, 212, 234], snow: true, frost: true, dirt: [200, 190, 214] } },
  frostspire: { spring: { grass: [116, 164, 110], pine: [46, 92, 84], pinesnow: true, dirt: [146, 128, 104],   // snowmelt: a deep new green, the road thawed
      patch: [[222, 230, 242], [150, 176, 120]] },                                                // last snow lying in patches, and the old pale grass
    summer: { grass: [112, 172, 92], pine: [40, 86, 70], pinesnow: false, dirt: [150, 130, 100], mid: [120, 160, 110] },
    autumn: { grass: [170, 152, 92], pine: [204, 162, 60], pinesnow: false, dirt: [150, 130, 100], mid: [150, 150, 120] },
    winter: { pinesnow: true } },
  skyreach: { spring: { grass: [144, 192, 92], fol: [[120, 176, 70], [100, 160, 60]] },
    autumn: { grass: [196, 146, 84], fol: [[180, 96, 50], [200, 130, 60]] },
    winter: { grass: [232, 228, 222], snow: true } },
  saltglass: { spring: { mirror: true, mid: [240, 222, 232] },
    autumn: { grass: [242, 226, 226], mid: [236, 214, 218] },
    winter: { mirror: true, grass: [228, 234, 244], mid: [220, 230, 240] } },
  deepwood: { spring: { fol: [[70, 128, 64], [92, 146, 70], [52, 104, 58]], grass: [86, 128, 66] },
    autumn: { fol: [[150, 120, 50], [120, 96, 44], [70, 96, 54]], grass: [110, 100, 60], dirt: [110, 80, 52] },
    winter: { fol: [[40, 70, 56], [52, 80, 60]], grass: [200, 210, 214], snow: true, fg: [40, 56, 50] } },
  bramblemoor: { spring: { grass: [120, 150, 80], mid: [114, 138, 88], fg: [56, 76, 46], gorse: true, blossom: [250, 246, 240],   // new grass, gorse and may blossom;
      patch: [[96, 110, 72], [182, 172, 108]] },                                                    // the heather still dark, last year's grass pale
    summer: {},                                                                                    // the heather in flower (REG)
    autumn: { grass: [200, 160, 80], mid: [188, 146, 80], fg: [104, 64, 40], fol: [[190, 120, 50], [170, 88, 44]],     // gold moor grass,
      patch: [[176, 104, 54], [134, 92, 122]] },                                                   // copper bracken, the heather faded
    winter: { grass: [224, 226, 236], mid: [176, 170, 190], snow: true, fg: [126, 84, 112],   // (the heather's stalks purple-brown through it)
      thin: true, patch: [[92, 68, 88], [118, 102, 90]] } },                                        // a windswept moor: the snow lies thin, dark heather and peat through it
  tidewatch: { spring: { grass: [150, 190, 110] },
    autumn: { grass: [196, 170, 110], fol: [[170, 130, 70]] },
    winter: { grass: [196, 200, 196], far: [90, 112, 130], sea: [70, 100, 120], dirt: [214, 210, 196] } },
  cinderveil: { spring: { shoots: true },
    autumn: { sky: [[84, 84, 150], [250, 176, 132]] },
    winter: { grass: [206, 204, 222], snow: true, fg: [70, 64, 86] } },
  jadestep: { spring: { blossom: [250, 200, 220], flooded: true },
    autumn: { mid: [200, 172, 84], grass: [170, 160, 90] },
    winter: { mid: [214, 222, 228], grass: [220, 228, 236], snow: true } },
  rustfield: { spring: { grass: [134, 184, 86], mid: [150, 176, 92], fol: [[124, 184, 92], [150, 200, 104], [244, 214, 222]], blossom: [250, 226, 232] },
    autumn: { grass: [190, 160, 84], mid: [200, 164, 84], fol: [[206, 150, 56], [190, 96, 52], [150, 150, 70]] },
    winter: { grass: [230, 226, 228], mid: [206, 200, 206], far: [184, 170, 182], snow: true, dirt: [176, 140, 122], fg: [150, 96, 70] } },   // (Rustfield: the snow stained by the iron in the ground, dock stalks rust-red, the road rusty slush)
};

// share of the world year each season takes (spring, summer, autumn, winter)
const CLIMATE = {
  applewick: [0.25, 0.25, 0.30, 0.20],
  reedwater: [0.25, 0.30, 0.25, 0.20],
  greenmere: [0.25, 0.25, 0.25, 0.25], emberwood: [0.20, 0.20, 0.40, 0.20],
  glimmerfen: [0.25, 0.30, 0.25, 0.20], mycelium: [0.25, 0.25, 0.25, 0.25],
  frostspire: [0.18, 0.14, 0.18, 0.50], skyreach: [0.30, 0.35, 0.22, 0.13],
  saltglass: [0.20, 0.40, 0.25, 0.15], bramblemoor: [0.22, 0.18, 0.30, 0.30], deepwood: [0.25, 0.30, 0.25, 0.20],
  tidewatch: [0.25, 0.30, 0.25, 0.20], cinderveil: [0.25, 0.30, 0.30, 0.15],
  jadestep: [0.28, 0.28, 0.24, 0.20], rustfield: [0.25, 0.25, 0.30, 0.20],
};

// base weather odds: clear, overcast, rain, fog, snow, storm
const WEATHERS = ["clear", "overcast", "rain", "fog", "snow", "storm"];
// Odds per weather spell, near real life for a temperate place (it rains about 6-8% of hours; thunder about 30
// days a year, an hour or so each, under 1% of hours), each region keeping its character: the fen and moor wetter
// and foggier, the deserts dry. Storms cut to a third (they're dreary; keep them rare).
// Order: clear, overcast, rain, fog, snow, storm.
const WEATHER_ODDS = {
  applewick: [0.56, 0.30, 0.07, 0.05, 0, 0.006],
  reedwater: [0.48, 0.32, 0.08, 0.10, 0, 0.006],
  greenmere: [0.55, 0.30, 0.08, 0.05, 0, 0.006], emberwood: [0.50, 0.33, 0.08, 0.07, 0, 0.006],
  glimmerfen: [0.38, 0.32, 0.10, 0.18, 0, 0.006], mycelium: [0.45, 0.30, 0.08, 0.15, 0, 0.006],
  frostspire: [0.50, 0.28, 0.04, 0.08, 0.09, 0.003], skyreach: [0.68, 0.22, 0.04, 0.04, 0, 0.006],
  saltglass: [0.78, 0.14, 0.03, 0.03, 0, 0.006], bramblemoor: [0.46, 0.32, 0.10, 0.11, 0, 0.006], deepwood: [0.46, 0.28, 0.09, 0.17, 0, 0.003],
  tidewatch: [0.50, 0.30, 0.08, 0.10, 0, 0.006], cinderveil: [0.60, 0.26, 0.05, 0.08, 0, 0.006],
  jadestep: [0.42, 0.30, 0.10, 0.17, 0, 0.003], rustfield: [0.56, 0.32, 0.05, 0.05, 0, 0.006],
};

/* Each country's climate, as inputs (climate.js, the engine's model, reads them): warm - degrees above or below the
 * temperate lowland's mean (9 C); range - how far its year swings either side of that (11 C, a lakeside city's); damp - 0 a
 * desert's air .. 1 a fen's; exposed - 0 deep in a wood .. 1 a bare height or a coast, how hard its wind blows; smoke - a
 * volcano's ash always in its air (beta, climate.js airState). */
const CLIMATE_IN = {
  applewick: { warm: 0, range: 11, damp: 0.55, exposed: 0.45 },
  reedwater: { warm: 0, range: 10, damp: 0.8, exposed: 0.5 },
  greenmere: { warm: 0, range: 11, damp: 0.55, exposed: 0.5 },
  emberwood: { warm: 2, range: 11, damp: 0.55, exposed: 0.35 },
  glimmerfen: { warm: 0, range: 9, damp: 0.95, exposed: 0.3 },
  mycelium: { warm: 0, range: 8, damp: 0.85, exposed: 0.2 },
  frostspire: { warm: -14, range: 9, damp: 0.5, exposed: 0.8 },
  skyreach: { warm: -3, range: 12, damp: 0.3, exposed: 0.95 },
  saltglass: { warm: 6, range: 12, damp: 0.12, exposed: 0.65 },
  bramblemoor: { warm: -1.5, range: 10, damp: 0.75, exposed: 0.75 },
  deepwood: { warm: -1, range: 9, damp: 0.8, exposed: 0.15 },
  tidewatch: { warm: 1.5, range: 8, damp: 0.72, exposed: 0.85 },
  cinderveil: { warm: 10, range: 9, damp: 0.25, exposed: 0.55, smoke: 0.04 },   // (smoke: a quiet volcano's fumes - dry volcanic country is clear; an eruption loads the air: world.ash)
  jadestep: { warm: 1, range: 10, damp: 0.85, exposed: 0.3 },
  rustfield: { warm: 0, range: 12, damp: 0.38, exposed: 0.6 },
};

const NEIGHBORS = {
  applewick: ["greenmere", "bramblemoor", "reedwater", "emberwood"],
  reedwater: ["greenmere", "glimmerfen", "tidewatch", "jadestep", "applewick"],
  greenmere: ["emberwood", "glimmerfen", "bramblemoor", "tidewatch", "jadestep", "reedwater", "applewick", "deepwood"],
  emberwood: ["greenmere", "mycelium", "bramblemoor", "cinderveil", "applewick", "deepwood"],
  glimmerfen: ["greenmere", "mycelium", "jadestep", "tidewatch", "saltglass", "reedwater", "deepwood"],
  mycelium: ["emberwood", "glimmerfen", "jadestep", "deepwood"],
  deepwood: ["greenmere", "emberwood", "mycelium", "glimmerfen"],
  frostspire: ["bramblemoor", "skyreach", "cinderveil", "jadestep"],
  skyreach: ["frostspire", "saltglass", "rustfield"],
  saltglass: ["glimmerfen", "skyreach", "rustfield", "tidewatch"],
  bramblemoor: ["greenmere", "emberwood", "frostspire", "tidewatch", "applewick"],
  tidewatch: ["greenmere", "glimmerfen", "bramblemoor", "saltglass", "reedwater"],
  cinderveil: ["emberwood", "frostspire", "rustfield"],
  jadestep: ["greenmere", "glimmerfen", "mycelium", "frostspire", "reedwater"],
  rustfield: ["skyreach", "saltglass", "cinderveil"],
};

/* A country's palette and land for a season - or for a land key (climate.js landKey: "autumn~l4b0t2f1s0"), the season's
 * tables as the climate has left them: the foliage of the trees that have turned (an autumn colour for that share of the
 * trees, the summer's for the rest: each tree takes its colour by its own index, so they turn one by one), no blossom
 * where none is out, and the snow - lying in any season if it fell and has not gone (the winter's snow cover), gone in a
 * winter that has thawed (the ground as the autumn left it, wet and dulled). */
const SEASON_REG = new Map();
// where what stands as the trees keeps its crown all year (fungi, crystal, pine, bamboo, the deep wood's conifers): their
// foliage colours do not go to bare twigs
const EVERGREEN = new Set(["mycelium", "cinderveil", "frostspire", "jadestep", "deepwood", "saltglass"]);
const mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
function seasonReg(region, season) {
  const k = region + "|" + season; let R = SEASON_REG.get(k); if (R) return Object.assign({}, R);
  const { season: s0, ph } = PW.parseLand ? PW.parseLand(season) : { season, ph: null };
  R = Object.assign({}, REG[region], (SEASONS[region] || {})[s0] || {});
  if (ph) {
    const S = SEASONS[region] || {}, summer = Object.assign({}, REG[region], S.summer || {}), autumn = Object.assign({}, REG[region], S.autumn || {}), winter = Object.assign({}, REG[region], S.winter || {});
    // the foliage a tree at a time (each takes R.fol by its own index): bare twigs for the share that has none (a crown
    // drawn as a mass far off - a blob, a bundle - reads then as a bare crown's haze of twigs, as the near trees draw their
    // branches: gen.js treeBare), autumn's colour for the share turned, the season's own green for the rest
    if (R.fol && R.fol.length && !EVERGREEN.has(region)) { const own = (s0 === "autumn" ? summer.fol : R.fol) || R.fol, aut = autumn.fol || own, twig = mixc(mixc([108, 90, 80], R.mid || R.far || [120, 120, 110], 0.3), R.fol[0], 0.12);
      R.fol = Array.from({ length: 16 }, (_, j) => hash01(j, 7719) < ph.fall - 0.01 ? twig : hash01(j, 7717) < ph.turn ? aut[j % aut.length] : own[j % own.length]); }
    if (s0 === "spring" && !ph.bloom) R.blossom = null;
    if (ph.snow && !R.snow && s0 !== "winter") for (const key of ["grass", "mid", "far", "dirt", "fg", "snow", "frozen"]) if (winter[key] !== undefined) R[key] = winter[key];
    if (ph.snow && !R.snow) R.snow = true;
    if (!ph.snow && s0 === "winter" && R.snow) {        // a thaw: the ground as the autumn left it, wet and dulled
      const dull = (c) => c && c.map((v, q) => Math.round((v * 0.55 + [116, 122, 130][q] * 0.45) * 0.86));   // (cold and wet: toward a cool grey - toward a warm one a thawed winter read as a sunny beach)
      for (const key of ["grass", "mid", "far", "fg"]) R[key] = dull(autumn[key] || summer[key] || R[key]);
      R.snow = false; R.frozen = false; R.thaw = true;
    }
  }
  const [,from,to,mix] = String(season).split(":");
  if (mix) {
    const suffix = season.slice(season.indexOf("~")).split(":")[0];
    const a = seasonReg(region,from+suffix), b = seasonReg(region,to+suffix);
    for (const key of ["grass","mid","far","dirt","fg"]) if (a[key] && b[key]) R[key] = mixc(a[key],b[key],mix/8);
  }
  if (SEASON_REG.size > 400) SEASON_REG.clear(); SEASON_REG.set(k, R);
  return Object.assign({}, R);
}

/* A crossing's seam landform (engine.seamLandform): drawn from both countries, so the change happens behind
 * something that belongs to each. { w, h, rgba, emit, y } with y the screen row of its top. */
PW.seamForm = function (kind, from, to, season, seed) {
  const A = seasonReg(from, season), B = seasonReg(to, season), mix = (a, b, t = 0.5) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const r = (k) => hash01(seed * 7 + k, 990), snowy = !!(A.snow || B.snow);
  const colOf = (R, k) => R[k] || R.mid || R.far || [120, 140, 110], folOf = (R) => (R.fol && R.fol.length ? R.fol : [R.mid || [90, 130, 80]]);
  if (kind === "shoulder" || kind === "ridge") {
    const Wd = kind === "shoulder" ? 300 : 280, Hh = kind === "shoulder" ? 64 : 52, L = new Layer(Wd, Hh);
    const base = mix(colOf(A, kind === "shoulder" ? "far" : "mid"), colOf(B, kind === "shoulder" ? "far" : "mid")), lit = ramp(base, 1.12);
    const tops = [];
    for (let x = 0; x < Wd; x++) {                      // a broad hump, its flanks running down into both countries' land
      const t = x / (Wd - 1), top = Math.round(Hh - 6 - (Hh - 14) * Math.pow(Math.sin(Math.PI * t), 0.75) - (fbm1(x / 23, seed + 11, 2) - 0.5) * 8);
      tops.push(top);
      for (let y = Math.max(0, top); y < Hh; y++) L.put(y * Wd + x, y < top + 2 ? lit : y > Hh - 8 ? ramp(base, 0.94) : base);
    }
    const treeN = kind === "shoulder" ? 14 : 22;         // a line of trees along the crest, each country's kind toward its own side
    for (let k = 0; k < treeN; k++) {
      const x = Math.round(20 + (Wd - 40) * (k + r(k)) / treeN), side = x < Wd / 2 ? A : B, fol = folOf(side)[k % folOf(side).length];
      const rad = kind === "shoulder" ? 2.2 + r(40 + k) : 3 + r(40 + k) * 2;
      leafyTree(L, x, tops[x] + 2, rad, [mix(fol, base, kind === "shoulder" ? 0.55 : 0.3)], 1, seed + k, "round", snowy ? "winter" : "summer");
    }
    const a = L.arrays(); a.y = kind === "shoulder" ? Math.round(G0 - Hh + 2) : Math.round(G0 + 2 - Hh); return a;
  }
  if (kind === "copse") {                                // a copse behind the road: both countries' trees grown together, thick undergrowth at the foot
    const Wd = 220, Hh = 110, L = new Layer(Wd, Hh);
    for (let k = 0; k < 9; k++) {
      const x = Math.round(16 + k * 24 + (r(60 + k) - 0.5) * 10), side = (k + r(70 + k)) < 4.5 ? A : B, fols = folOf(side);
      genTree(L, x, Hh - 2, seed * 31 + k, fols, 1, snowy ? "winter" : season, {});
    }
    for (let k = 0; k < 16; k++) { const x = 6 + k * 13 + r(90 + k) * 6, side = x < Wd / 2 ? A : B;
      blob(L, x, Hh - 6, 9 + r(100 + k) * 6, 6, ramp(folOf(side)[0], 0.8), { seed: seed + k, rough: 0.3 }); }
    const a = L.arrays(); a.y = Math.round(G0 + 3 - Hh); return a;
  }
  if (kind === "boundary") {                             // at the roadside, chosen by the pair of countries
    const Wd = 130, Hh = 30, L = new Layer(Wd, Hh), st = snowy ? [190, 196, 210] : [150, 146, 138];
    const WET = ["reedwater", "glimmerfen", "tidewatch"], FARM = ["greenmere", "applewick", "bramblemoor", "emberwood", "jadestep"],
      ROCK = ["frostspire", "skyreach", "cinderveil", "saltglass"];
    const either = (set) => set.includes(from) || set.includes(to), both = (set) => set.includes(from) && set.includes(to);
    const pool = either(WET) ? ["bridge", "bridge", "gate"] : either(ROCK) ? ["cairn", "cairn", "waymark"] : both(FARM) ? ["gate", "grid", "waymark"] : ["waymark", "gate"];
    const pick = pool[Math.floor(r(1) * pool.length)], gate = pick === "gate";
    if (pick === "bridge") {                            // a brook under the road's edge, a plank footbridge with a rail
      const water = [[70, 120, 150], [110, 160, 186], [180, 214, 226]];
      for (let y = 20; y < Hh; y++) for (let x = 30; x < 100; x++) { const e = Math.abs(x - 65) - (Hh - y) * 0.9;
        if (e < 26) L.put(y * Wd + x, e > 22 ? ramp([110, 100, 80], 0.9) : water[(y + Math.floor(x / 5)) % 7 === 0 ? 2 : y < 23 ? 0 : 1]); }
      for (let x = 34; x < 96; x++) { L.px(x, 19, [150, 112, 76]); L.px(x, 20, [110, 80, 56]); if (x % 5 === 0) L.px(x, 19, [120, 88, 60]); }   // the planks
      for (const px of [36, 64, 92]) { L.rect(px, 10, px + 2, 21, [110, 80, 56]); L.px(px + 1, 10, [150, 112, 76]); }
      L.rect(36, 11, 94, 12, [140, 104, 70]); L.rect(36, 12, 94, 13, [104, 76, 52]);                   // the rail
      for (const [x0, x1] of [[18, 34], [96, 114]]) for (let x = x0; x < x1; x++) L.px(x, 21 + (x % 3 === 0 ? 1 : 0), ramp([110, 140, 80], 0.9));   // grass to the banks
    } else if (pick === "cairn") {                      // a cairn of stacked stones, a ribbon tied to its top stick
      for (let k = 0; k < 7; k++) { const row = k < 3 ? 0 : k < 5 ? 1 : k < 6 ? 2 : 3, n = [3, 2, 1, 1][row], j = k - [0, 3, 5, 6][row];
        const cx = 65 + (j - (n - 1) / 2) * 9 + (hash01(k, seed) - 0.5) * 2, cy = Hh - 4 - row * 6;
        L.material("stone", () => blob(L, cx, cy, 5 - row * 0.7, 3.4 - row * 0.3, ramp(st, 0.9 + 0.08 * row), { seed: seed + k, rough: 0.2 })); }   // (stone: wet in rain)
      L.line(66, 4, 66, 9, [110, 84, 60]); L.rect(67, 4, 72, 6, [200, 70, 70]); L.px(72, 6, [170, 50, 50]);
      if (snowy) for (let x = 58; x < 72; x++) L.px(x, 9 + Math.abs(x - 65) * 0.6, [236, 240, 248]);
    } else if (pick === "grid") {                       // a cattle grid between two wall ends, its bars lit
      for (const [x0, x1] of [[10, 44], [86, 120]]) for (let x = x0; x < x1; x++) {
        const top = 18 + Math.round(Math.sin(x / 6 + seed) * 1.2);
        for (let y = top; y < Hh; y++) L.put(y * Wd + x, (y - top) % 3 === 2 || (x + Math.floor((y - top) / 3) * 2) % 5 === 0 ? ramp(st, 0.7) : ramp(st, 0.95));
      }
      L.rect(46, Hh - 6, 84, Hh, [60, 56, 54]);
      for (let x = 47; x < 84; x += 3) { L.rect(x, Hh - 6, x + 2, Hh, [150, 150, 156]); L.px(x + 1, Hh - 6, [200, 200, 206]); }
      for (const px of [44, 84]) { L.rect(px, 12, px + 3, Hh, ramp(st, 0.85)); L.rect(px + 2, 12, px + 3, Hh, ramp(st, 1.1)); }
    }
    if (pick === "gate") {
      for (const [x0, x1] of [[0, 52], [78, 130]]) for (let x = x0; x < x1; x++) {
        const top = 16 + Math.round(Math.sin(x / 7 + seed) * 1.5) + (x < 8 || x > 122 ? Math.round((x < 8 ? 8 - x : x - 122) * 1.2) : 0);
        for (let y = top; y < Hh; y++) { const row = Math.floor((y - top) / 3), brick = Math.floor((x + row * 2) / 5);
          L.put(y * Wd + x, (y - top) % 3 === 2 || (x + row * 2) % 5 === 0 ? ramp(st, 0.7) : ramp(st, 0.9 + 0.2 * hash01(brick, row + seed))); }
        if (snowy) L.px(x, top - 1, [236, 240, 248]);
      }
      for (const px of [52, 74]) { L.rect(px, 8, px + 4, Hh, ramp(st, 0.85)); L.rect(px + 2, 8, px + 4, Hh, ramp(st, 1.08)); L.rect(px - 1, 6, px + 5, 8, ramp(st, 1.15)); }   // gateposts
      const wood = [128, 94, 66];                        // the gate standing open, swung back against the wall
      for (let k = 0; k < 4; k++) L.rect(56 + k * 2, 12 + k, 58 + k * 2, Hh - 4 + k, wood); L.line(56, 14, 62, 17, ramp(wood, 1.2)); L.line(56, 22, 62, 25, ramp(wood, 1.2));
    } else if (pick === "waymark") {
      L.rect(56, 6, 70, Hh, ramp(st, 0.9)); L.rect(64, 6, 70, Hh, ramp(st, 1.1)); L.rect(55, 4, 71, 7, ramp(st, 1.2));   // a waymark stone, an arrow cut each way
      L.line(58, 14, 67, 14, ramp(st, 0.55)); L.px(59, 13, ramp(st, 0.55)); L.px(59, 15, ramp(st, 0.55)); L.line(58, 20, 67, 20, ramp(st, 0.55));
      L.px(66, 19, ramp(st, 0.55)); L.px(66, 21, ramp(st, 0.55));
      for (let k = 0; k < 5; k++) L.rect(40 + k * 9, Hh - 3 - (k % 2), 44 + k * 9, Hh, ramp(st, 0.8 + 0.08 * k));   // stones at its foot
    }
    const a = L.arrays(); a.y = Math.round(G0 + 2 - Hh); return a;
  }
  return null;
};

/* ======================================================================== layer builders */

/* One chunk -> { w, h, rgba, emit, lights: [[x, y, [r,g,b] 0..1, radius]], empty } */
/* Detail falls off with depth, by rule (pixel-art skill 7c): the far layers keep two or three tones, cool
 * and low in saturation; the middle five or six, moderate; only the near layers carry the full ramps and
 * the saturated colours. Each pixel keeps its own hue, pulled toward the layer's base colour; its value is
 * snapped to a few levels across the range the layer actually uses (fixed across chunks, so no seams). */
const DEPTH_TONES = { far: [5, 0.3, 0.6], mid: [6, 0.62, 0.15] };   // the far layer holds several planes, a few tones each   // levels, saturation cap, pull toward the base hue
function depthTones(L, R, levels, satCap, pull) {
  const base = PW.rgb2hsv(...(R.far || R.mid).map((v) => v / 255)), lo = 0.12, hi = 1.0;
  for (let i = 0; i < L.W * L.H; i++) {
    if (L.a[i] < 0.5 || L.emit[i]) continue;
    let [h, sat, v] = PW.rgb2hsv(L.rgb[i * 3], L.rgb[i * 3 + 1], L.rgb[i * 3 + 2]);
    const dh = ((base[0] - h + 540) % 360) - 180;
    h = (h + dh * pull + 360) % 360; sat = Math.min(satCap, sat * (1 - pull * 0.5) + base[1] * pull * 0.5);
    const q = Math.round((v - lo) / (hi - lo) * (levels - 1)); v = lo + (hi - lo) * Math.max(0, Math.min(levels - 1, q)) / (levels - 1);
    if (v > 0.9) sat = Math.max(sat, 0.035 * (v - 0.9) / 0.1);   // (matte: the top level keeps a tint, never white - as ramp does)
    const c = PW.hsv2rgb(h, sat, v); L.rgb[i * 3] = c[0]; L.rgb[i * 3 + 1] = c[1]; L.rgb[i * 3 + 2] = c[2];
  }
}

const regionSalt = (rg) => { let h = 0; for (const ch of rg) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 9973; };

/* Detail by distance: left alone the near trees are the busiest layer by far (91% of pixels unlike their
 * neighbour, up to 200 colours per 1000 px: speckle, not detail). Clean them as a pixel artist would: a pixel that
 * stands alone among neighbours that agree on another colour joins them, and the piece's palette is capped
 * (near-identical tones merged, most-used first). Measured by tools/detail.js. */
const CLEAN = { near: 44 };
function clusterClean(L, cap) {
  const W = L.W, Hh = L.H, rgb = L.rgb, a = L.a, src = rgb.slice(), key = (j) => ((src[j * 3] * 255) << 16) | ((src[j * 3 + 1] * 255) << 8) | (src[j * 3 + 2] * 255);
  for (let y = 1; y < Hh - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; if (a[i] < 0.5 || L.emit[i]) continue;
    const me = key(i), ns = [i - 1, i + 1, i - W, i + W];
    if (ns.some((j) => a[j] < 0.5)) continue;                 // outlines and edges stay as drawn
    const ks = ns.map(key); if (ks.includes(me)) continue;   // already part of a cluster
    const counts = {}; for (const k of ks) counts[k] = (counts[k] || 0) + 1;
    let best = null, bn = 0; for (const k in counts) if (counts[k] > bn) { bn = counts[k]; best = k; }
    if (bn >= 3) { const j = ns[ks.indexOf(+best)]; rgb[i * 3] = src[j * 3]; rgb[i * 3 + 1] = src[j * 3 + 1]; rgb[i * 3 + 2] = src[j * 3 + 2]; }
  }
  // the palette, capped: most-used colours kept, each further one only if clearly different, the rest merged to their nearest
  const cnt = new Map();
  for (let i = 0; i < W * Hh; i++) if (a[i] >= 0.5 && !L.emit[i]) { const k = key0(rgb, i); cnt.set(k, (cnt.get(k) || 0) + 1); }
  const pal = [], map = new Map(), rgbOf = (k) => [k >> 16, (k >> 8) & 255, k & 255];
  for (const [k] of [...cnt].sort((p, q) => q[1] - p[1])) {
    const c = rgbOf(k); let bi = -1, bd = 1e9;
    for (let j = 0; j < pal.length; j++) { const d = Math.hypot(c[0] - pal[j][0], (c[1] - pal[j][1]) * 1.2, c[2] - pal[j][2]); if (d < bd) { bd = d; bi = j; } }
    if (bi < 0 || (bd > 10 && pal.length < cap)) { pal.push(c); bi = pal.length - 1; }
    map.set(k, pal[bi]);
  }
  for (let i = 0; i < W * Hh; i++) if (a[i] >= 0.5 && !L.emit[i]) { const c = map.get(key0(rgb, i)); rgb[i * 3] = c[0] / 255; rgb[i * 3 + 1] = c[1] / 255; rgb[i * 3 + 2] = c[2] / 255; }
}
const key0 = (rgb, i) => (Math.round(rgb[i * 3] * 255) << 16) | (Math.round(rgb[i * 3 + 1] * 255) << 8) | Math.round(rgb[i * 3 + 2] * 255);

/* The facing of land no drawing routine recorded: a hill faces sideways by its slope near the crest and
 * more toward us further down; the ground plane faces up; the nearest grasses keep the normal map's guess. */
function landFacing(L, lname) {
  if (!["skyfar", "far", "mid", "water", "ground"].includes(lname)) return;   // the near layer's houses and rocks keep the guess until they record their own
  const W = L.W, H2 = L.H, n = W * H2, nr = L.nrec || (L.nrec = new Float32Array(n * 2)), nh = L.nhas || (L.nhas = new Uint8Array(n));
  const rl = L.rule || (L.rule = new Uint8Array(n));     // neutral land lit by its facing (rule 9)
  const count = (i) => { if (L.a[i] * 255 >= 7.5 && L.emit[i] < 255) L.guessed = (L.guessed || 0) + 1; };   // (as tools/facing.js counts lit pixels)
  if (lname === "ground") { for (let i = 0; i < n; i++) if (L.a[i] && !nh[i]) { nr[i * 2] = 0; nr[i * 2 + 1] = -0.85; nh[i] = 1; if (!rl[i]) rl[i] = 9;
      count(i); } return; }   // (counted too: right for the plane, wrong for what lies on it)
  const crest = new Float32Array(W);
  // the crest is the top of the land itself: up from the bottom through what no routine recorded (a tree, a house
  // standing on the hill is not the hill), then the median of its neighbours, so nothing narrow standing on it counts
  for (let x = 0; x < W; x++) { let y = H2 - 1; while (y >= 0 && L.a[y * W + x] && !nh[y * W + x]) y--; crest[x] = y + 1; }
  const sm = new Float32Array(W), win = [];
  for (let x = 0; x < W; x++) { win.length = 0; for (let d = -6; d <= 6; d++) { const q = x + d; if (q >= 0 && q < W) win.push(crest[q]); } win.sort((u, v) => u - v); sm[x] = win[win.length >> 1]; }
  for (let pass = 0; pass < 5; pass++) { const t = sm.slice(); for (let x = 0; x < W; x++) { let a = 0, c = 0; for (let d = -4; d <= 4; d++) { const q = x + d;
        if (q >= 0 && q < W) { a += t[q]; c++; } } sm[x] = a / c; } }   // and eased, so the facing turns gradually along the hill
  // the hill as a shape, not a row of columns (lit only along the crest, in bands, rolling hills read as cliff
  // edges at sunset): each land pixel's height is its distance from the land's own ridge line, eased into a dome about a
  // hill's size, and it faces down that height's slope - so light and shade follow round each hill and down its sides
  const R = 24, DM = 34, crestAt = (q) => sm[q < 0 ? 0 : q >= W ? W - 1 : q], hgt = new Float32Array(n);
  for (let x = 0; x < W; x++) for (let y = Math.max(0, Math.floor(sm[x])); y < H2; y++) {
    const i = y * W + x; if (!L.a[i] || nh[i]) continue;
    let best = 1e9; for (let dx = -R; dx <= R; dx++) { const dy = y - crestAt(x + dx), d2 = dx * dx + dy * dy; if (d2 < best) best = d2; }
    hgt[i] = DM * (1 - Math.exp(-Math.sqrt(best) / DM * 1.6));
  }
  for (let pass = 0; pass < 2; pass++) for (let y = 0; y < H2; y++) {             // a soft turn from one hill's side to the next, not a crease
    const o = y * W, row = hgt.slice(o, o + W);
    for (let x = 0; x < W; x++) { if (!L.a[o + x] || nh[o + x]) continue; let a = 0, c = 0; for (let dx = -5; dx <= 5; dx++) { const q = x + dx;
        if (q >= 0 && q < W && L.a[o + q] && !nh[o + q]) { a += row[q]; c++; } } hgt[o + x] = a / c; }
  }
  for (let x = 0; x < W; x++) for (let y = 0; y < H2; y++) {
    const i = y * W + x; if (!L.a[i] || nh[i]) continue;
    const hl = x > 0 && L.a[i - 1] ? hgt[i - 1] : hgt[i], hr = x < W - 1 && L.a[i + 1] ? hgt[i + 1] : hgt[i], d = Math.max(0, y - sm[x]);
    const hh = Math.max(10, G0 + 2 - sm[x]), u = clamp(d / hh, 0, 1), fade = 1 - 0.7 * u * u * (3 - 2 * u);   // the lower slopes flatten toward the valley: they face us more
    nr[i * 2] = Math.max(-0.8, Math.min(0.8, -(hr - hl) * 0.9 * fade)); nr[i * 2 + 1] = -0.8 * Math.exp(-d / 10) - 0.05; nh[i] = 1; if (!rl[i]) rl[i] = 9;
    count(i);                                           // (counted: the land whose drawing did not give its facing - to be none)
  }
}
/* A salt pillar (Saltglass): a stack the weather left standing - broad at its foot in a skirt of fallen salt, tapering and
 * lumpy as it rises (each row's half-width by fbm of its height, so the same pillar each time; ledges where a harder band
 * sticks out), a rounded cap; banded in the strata it was laid in. Never symmetrical, never waisted (that reads as a
 * cooling tower). Its two sides faced to the light, its top up. */
function saltPillar(L, x, gy, h, hw, seed, x0, snowy) { return L.madeOf("salt", () => saltPillar0(L, x, gy, h, hw, seed, x0, snowy)); }   // (a pillar of salt, whatever it stands on)
function saltPillar0(L, x, gy, h, hw, seed, x0, snowy) {
  // (strata a few values apart - rose, ochre, cream - and the face from the sun well in shade: banded in near-whites they
  // went thin in the haze, the country washed out)
  const BANDS = [[246, 238, 240], [234, 208, 214], [242, 230, 226], [226, 196, 194], [240, 224, 208], [248, 242, 240]], lean = (hash01(seed, 387) - 0.5) * 0.12;   // (strata a few values apart, not far: at full contrast they read as stacked discs)
  for (let r = 0; r < trunc(h); r++) {
    const y = gy - r, u = r / h, cx = x + r * lean, band = Math.floor((r + hash01(seed, 386) * 9) / 3.4 + 2.2 * fbm1(r / 9, seed + 5, 2));   // (strata of uneven thickness, not a candy stripe)
    const skirt = Math.max(0, 1 - r / 5) * hw * 0.9, ledge = hash01(band, seed + 388) > 0.75 ? 1.5 : 0;
    const cap = u > 0.9 ? Math.sqrt(Math.max(0, 1 - ((u - 0.9) / 0.1) ** 2)) : 1;
    const wl = Math.max(1, (hw * (1 - u * 0.4) * (0.8 + 0.4 * fbm1(r / 6, seed, 2)) + ledge) * cap + skirt), wr = Math.max(1, (hw * (1 - u * 0.4) * (0.8 + 0.4 * fbm1(r / 6, seed + 9, 2)) + ledge) * cap + skirt);
    const col = snowy && u > 0.88 ? [240, 244, 250] : BANDS[band % BANDS.length];
    const radius=(wl+wr)/2, center=cx+(wr-wl)/2;
    L.material(snowy && u>.88?"snow":"salt",()=>{
      for(let px=Math.ceil(center-radius);px<=center+radius;px++) {
        const a=(px-center)/radius, slope=u>.9?-1:r<5?hw*.18:0, len=Math.hypot(1,slope);
        L.hit(px,y-1,radius*Math.sqrt(Math.max(0,1-a*a)),a/len,slope/len,col);
      }
    });
  }
}
/* Rooms cut into a salt stack (Saltglass's own light by night - nights without a country's own
 * source look alike): the salt-cutters live in the stacks they work, as people lived in Cappadocia's cones - a door at its
 * foot, a few windows up it on its strata, one or two lit after dark. */
function saltRooms(L, x, gy, h, seed, lights) {
  const dark = [92, 70, 84], n = 2 + Math.floor(hash01(seed, 391) * 3), lit = [Math.floor(hash01(seed, 392) * n), Math.floor(hash01(seed, 393) * n)];
  const at = (xx, y) => xx >= 1 && xx < L.W - 2 && y >= 1 && y < L.H - 3 && L.a[y * L.W + xx] >= 0.5 && L.a[y * L.W + xx - 1] >= 0.5 && L.a[y * L.W + xx + 2] >= 0.5;
  { const xx = Math.round(x - 1), y = gy - 4; if (at(xx, y)) { L.occK = 200; L.faced(FRONT, () => L.rect(xx, y, xx + 2, gy, dark)); L.occK = 0; } }   // its door
  for (let k = 0; k < n; k++) { const y = Math.round(gy - 12 - (k + 0.5) * (h - 22) / n), xx = Math.round(x - 3 + hash01(seed + k, 394) * 4);
    if (!at(xx, y) || !at(xx, y + 2)) continue;
    L.occK = 200; L.faced(FRONT, () => L.rect(xx, y, xx + 2, y + 3, dark)); L.occK = 0;
    L.faced([0, -0.8], () => L.rect(xx - 1, y - 1, xx + 3, y, [252, 246, 246]));   // its sill of hard salt over it
    if (lit.includes(k)) { L.material("lamp glass", () => L.faced(FRONT, () => L.rect(xx, y + 1, xx + 2, y + 3, [255, 184, 110], true))); } }
}
/* A natural arch of salt between two pillars: a span of the same strata, its underside in shade. */
function saltArch(L, xa, xb, y, seed, snowy) {
  for (let x = Math.floor(xa); x < xb; x++) {
    const u = (x - xa) / (xb - xa), th = 3 + Math.round(2 * Math.abs(u - 0.5) * 2), sag = Math.round(Math.sin(u * Math.PI) * 2);
    for (let r = 0; r < th; r++) L.faced([0, r === 0 ? -0.9 : r === th - 1 ? 0.8 : 0], () => L.px(x, y + sag + r - (th - 3), r === 0 ? [252, 248, 250] : (Math.floor((r + seed) / 2) % 2 ? [238, 214, 224] : [246, 236, 238])));
  }
}

/* What the land's plants are doing now (PW.curLand, climate.js), asked by the builders instead of the season's name:
 * whether this tree (its index) has turned; whether autumn's leaves are coming down; whether it is high summer (all in
 * leaf, none turned - the heather and gorse in flower, the glow-worms out). Without a land state: by the season's name. */
const landTurned = (ctx, i) => PW.curLand ? hash01(Math.abs(Math.trunc(i)), 7718) < PW.curLand.turn : ctx.season === "autumn";
const landLeavesDown = (ctx) => PW.curLand ? PW.curLand.turn > 0.5 && PW.curLand.fall > 0.1 : ctx.season === "autumn";
const landHighSummer = (ctx) => PW.curLand ? PW.curLand.leaf >= 0.99 && PW.curLand.turn < 0.25 && !PW.curLand.snow : ctx.season === "summer";
// what each country's road is laid with (REG path), as a material
const PATH_MAT = { dirt: "earth", leaves: "earth", boardwalk: "wood", moss: "moss", snow: "snow", flag: "stone", salt: "salt", peat: "earth",
  sand: "sand", ash: "ash", steps: "stone", rails: "earth" };
function buildLayer(region, season, layer, k, cw, seed = 7, stones = 0, vistas = null) {
  // season: a season's name, or a land key (climate.js landKey: the season and what the climate has done to it - the
  // trees in leaf, in blossom, turned and bare, the snow lying): ctx.season the season's name; PW.curLand the state, for
  // the trees to read each its own (gen.js treeBare, treeBloom) while this piece is built
  if (layer.startsWith("land@")) return PW.landPiece ? PW.landPiece(region, season, layer, k, seed, vistas) : null;   // (the receding land: landscape.js)
  const land = PW.parseLand ? PW.parseLand(season) : { season, ph: null }, key = season; season = land.season;
  const cl0 = PW.curLand; PW.curLand = land.ph;
  try { return buildLayerOf(region, season, key, layer, k, cw, seed, stones, vistas); } finally { PW.curLand = cl0; }
}
/* Every lamp the land draws is a light: what it draws as its own light gives it off (engine emit.js, the one rule for
 * all that glows) - its own pixels and each standing thing's (by its foot and root). */
PW.lampSourcesOf = (L, par) => { const out = []; lampSources(L, out, par); return out; };   // (check 40)
function lampSources(L, lights, par = 0.55) {
  const mpp = PW.CAM.dist(par) / PW.CAM.F;             // (metres a pixel at its depth)
  PW.emitLights(L, 0, 0, mpp, lights);
  if (L.standers) for (const o of L.standers) { o.emitListed = true; PW.emitLights(o, o.x, o.y, mpp, lights, o.foot, o.ax); }
}
function buildLayerOf(region, season, key, layer, k, cw, seed, stones, vistas) {
  const ctx = new Ctx(cw, H, k * cw, seed, region, season);
  const L = new Layer(cw, H); if (PW.debugBuild) PW.lastBuilt = L;   // (tools that trace who drew what)
  if (PW.kitRec) { L.rec = PW.kitRec; L.rec.tag = layer; }   // (the kit's calls recorded: gen.js KitRecord)
  const [lname, pose] = layer.split("@");               // "fg@-2": the foreground grass in one of its wind poses
  L.x0 = ctx.x0; ctx.par = PAR[lname]; ctx.lean = +pose || 0; L.liveOK = true;
  if (lname === "near" || lname === "mid") ctx.open = openingsOf(ctx, lname, vistas);   // where its land opens: a bay, a vista's clearing
  if (lname === "ground" && vistas && vistas.length) { const o = openingsOf({ x0: 0, region, seed }, "near", vistas); ctx.nearOpen = (nx) => o(nx); }   // (the near land's clearing, at a near-layer x: the verge stands back from it too)
  const R = seasonReg(region, key), lights = [];
  if (R.snow) { L.snowy = true; L.snowCol = R.grass; }   // (what is built on it takes snow: arch.js house)
  const fn = PW.recedes && PW.recedes(region) && (lname === "mid" || lname === "water") ? null : BUILDERS[lname];   // (where the middle distance is the receding land, these pieces are empty)
  // The near strip, not a wall: about a quarter of the trees on the near line stand out on the verge
  // instead, each at its own distance from the path - the same tree (genTree's call, seed, kind) sized by how much nearer
  // its foot is - as standing things the engine draws among the ground's (carried with this piece). Every region whose
  // near trees come from genTree; by world position, so it is the same each time you pass.
  if (lname === "near" && PW.NEUTRAL !== undefined) L.stepOut = (x, gy, draw) => {
    if (Math.abs(gy - (G0 + 2)) > 3) return false;                       // only trees standing on the near line
    const wx = Math.round(x + ctx.x0); if (hash01(wx, ctx.seed + 1460) >= 0.25) return false;
    const foot = Math.round(G0 + 3 + Math.pow(hash01(wx, ctx.seed + 1461), 1.6) * 10), r = personAt(foot) / personAt(G0 + 2);
    const s0 = L.stepOut; L.stepOut = null;
    try { L.stand(foot, (S) => draw(S, foot, r), x); } finally { L.stepOut = s0; }
    L.treeOut = (L.treeOut || 0) + 1;                                     // (counted, with treeN: check 19)
    return true;
  };
  // what the land is made of where its painters do not say (every pixel a material) - the least said,
  // as the vistas' own (vistas.js madeOfP): the country's cover (snow lying, else ash, salt or sand where that is the
  // soil, else grass), the high ranges of a mountain country stone; anything drawn as something (a tree's bark and
  // leaves, a house, water, the road below) says so itself, nearer, and wins
  const so = PW.soilOf ? PW.soilOf(region) : null, cover = R.snow ? "snow" : ["ash", "salt", "sand"].includes(so) ? so : "grass";
  const high = PW.LAND && PW.LAND[region] && PW.LAND[region].relief >= 0.6;
  const made = { skyfar: high ? (R.snow ? "snow" : "stone") : cover, far: high ? "stone" : cover, water: "water" }[lname] || cover;
  if (fn) L.madeOf(made, () => fn(L, ctx, R, lights, stones));
  L.stepOut = null;
  lampSources(L, lights, PAR[lname]);
  landFacing(L, lname);                                  // the facing of every pixel no routine recorded
  if (PW.NEUTRAL) {                                      // and every pixel lit: any still without a rule is lit by its facing (rule 9; its
    const n = L.W * L.H, rl = L.rule || (L.rule = new Uint8Array(n));   // recorded facing, else the normal map's estimate), calibrated so
    for (let i = 0; i < n; i++) if (L.a[i] > 0.03 && !rl[i]) rl[i] = 9;  // the reference light leaves it exactly as drawn
  }
  const FORM = { skyfar: 0.9, far: 1.15, mid: 1.3, near: 1.2 };          // flat shapes get form (gen.js shadeForms)
  // where the tones are chosen by rules at lighting time (the near trees), the form and clean-up passes run
  // there, after the rules, on the real tones (lighting.js) - so the same rules give exactly the old picture
  for (let j = 0; j < L.rgb.length; j++) L.rgb[j] = Math.round(L.rgb[j] * 255) / 255;   // colours as stored (whole numbers), so the passes see the same input built now or at lighting time
  // (the far land's strip at 2.4 km, skyfar, toned as the far layer - one land in one air, at two
  // paces; Skyreach's islands in that layer are not the land and keep their own)
  const dt = DEPTH_TONES[lname] || (lname === "skyfar" && L.grownHills ? DEPTH_TONES.far : null);
  const defer = PW.NEUTRAL && !!L.rule && !!(FORM[lname] || dt || CLEAN[lname] || L.stroke);   // (the form pass's sunny side follows the light: it runs at lighting time)
  if (!defer && FORM[lname] && !(PW.off && PW.off.has("forms"))) PW.shadeForms(L, seed, FORM[lname], lname === "near");   // texture only up close: the middle distance is plain blocks (7c)
  if (!defer && dt) depthTones(L, R, ...dt);
  if (!defer && CLEAN[lname] && !(PW.off && PW.off.has("clusterclean"))) clusterClean(L, CLEAN[lname]);
  const out = L.arrays();
  if (defer) out.post = { mid: out.mid, form: PW.off && PW.off.has("forms") ? 0 : FORM[lname] || 0, near: lname === "near", depth: dt, region, season,
    clean: PW.off && PW.off.has("clusterclean") ? 0 : CLEAN[lname] || 0, seed, x0: L.x0, cyc: L.cyc || null, leaf: L.leaf || null, stroke: L.stroke || null };   // (water and foliage, which the passes treat differently)
  out.lights = lights;
  if (L.standers) out.standers = L.standers;
  if (L.casters) out.casters = L.casters;               // (what stands in a far layer, by its foot and size: it casts on the layer: engine.landShade)
  if (L.walk) out.walk = L.walk;                        // (a boardwalk's deck by column: it casts on the ground beneath: shadow.js bake)
  if (L.treeN) out.trees = [L.treeN, L.treeOut || 0];     // how many of the country's trees this piece holds, and how many of them stepped out (checks 19)
  out.guessed = L.guessed || 0;
  if (L.shafts && L.shafts.length) out.shafts = L.shafts;   // the gaps in a canopy, where shafts of sun come down           // things standing on the ground, each with its foot row (Layer.stand)
  if (L.lake) out.lake = L.lake;
  if (L.nearShade) out.shade = L.nearShade;            // the nearest things stand in the shade the eye stands in (lit so, engine.drawLayer)
  if (L.water) out.water = Int16Array.from(L.water);   // a stream's open water, cell by cell, and the stones the current breaks round (water.js)
  if (L.rocks) out.rocks = Int16Array.from(L.rocks);
  if (L.flowers) out.flowers = Int16Array.from(L.flowers);
  if (L.smoke) out.smoke = L.smoke;
  if (L.vents) out.vents = L.vents;
  if (L.falls) out.falls = L.falls;                     // (water leaving a lip: it falls on the page, falls.js)
  if (L.glints) out.glints = L.glints;
  if (L.rigid) out.rigid = true;
  if (L.anim) out.anim = L.anim;
  out.empty = !L.a.some((v) => v > 0);
  return out;
}

const xi = (L, x) => clamp(trunc(x), 0, L.W - 1);
/* The height of a line of land (fillRidge's tops, a drawn crest) at x - beyond the piece's edges too, from the ridge it
 * came from (its .ext), so a thing standing just past the edge stands at its own height in both pieces it shows in
 * (clamped to the edge column, it stood at the wrong height in one of them, and the two halves did not meet). */
const topAt = (L, t, x) => { x = Math.floor(x); return t.ext && (x < 0 || x >= L.W) ? t.ext(x) : t[xi(L, x)]; };

/* Cells of a cracked crust (salt flats, cooled lava): distance to the edge between the nearest two
 * jittered points of a grid squashed for perspective; v names the plate, above: the edge lies below. */
function crackle(wx, y, seed) {
  const sx = 15, sy = 5, gx = Math.floor(wx / sx), gy = Math.floor(y / sy);
  let d1 = 1e9, d2 = 1e9, v = 0, p1y = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = gx + i, cy = gy + j, px = (cx + hash2(cx, cy, seed)) * sx, py = (cy + hash2(cx, cy, seed + 1)) * sy;
    const d = Math.hypot((wx - px) / sx * 4, (y - py) / sy * 4);
    if (d < d1) { d2 = d1; d1 = d; v = hash2(cx, cy, seed + 2); p1y = py; } else if (d < d2) d2 = d;
  }
  return { edge: (d2 - d1) * 2.2, v, above: y < p1y };
}

/* Flowers and pebbles dressing the grass: in drifts, each head with a shaded stem pixel beneath it,
 * so they read as little clusters, with plain grass between drifts (no salt-and-pepper noise). */
function dots(L, ctx, mask, cols, seed, emitFirst = false, thresh = 0.975) {
  const cc = cols.map(C);
  for (let y = 0; y < L.H - 1; y++) for (let x = 0; x < L.W; x++) {
    const i = y * L.W + x;
    if (!mask[i]) continue;
    const wx = x + ctx.x0, drift = fbm2(wx / 20.0, y / 6.0, seed + 2, 2);
    if (hash2(wx, y, seed) <= (drift > 0.62 ? thresh - 0.01 : 0.999)) continue;
    const idx = trunc(hash2(wx, y, seed + 1) * cols.length) % cols.length;
    const lit = emitFirst && idx === 0;
    L.material(lit ? "glowcap" : null, () => L.set(i, cc[idx][0], cc[idx][1], cc[idx][2], lit || undefined));
    if (!(emitFirst && idx === 0)) (L.flowers || (L.flowers = [])).push(x, y);   // a flower head: it closes at night (engine.flowersClose)
    if (x + 1 < L.W && mask[i + 1] && hash2(wx, y, seed + 3) > 0.35) { L.material(lit ? "glowcap" : null, () => L.set(i + 1, cc[idx][0], cc[idx][1], cc[idx][2], lit || undefined));
      if (!(emitFirst && idx === 0)) L.flowers.push(x + 1, y); }   // most heads two wide: a cluster, not a lone pixel
    const j = i + L.W;
    if (mask[j]) { const st = ramp([L.rgb[j * 3] * 255, L.rgb[j * 3 + 1] * 255, L.rgb[j * 3 + 2] * 255], 0.72); L.put(j, st, false); }
  }
}

/* ---------------------------------------------------------------- sky-far (things hanging in the sky) */
function skyfar(L, ctx, R) {
  const rg = ctx.region;
  if (rg === "skyreach") {
    // islands of every size - a few great ones, many mid, a crowd of small rocks - in drifts with open sky between (one
    // every 120 px of one size read as a set of copies)
    for (const [x, i, a, b] of scatter(ctx, 90, ctx.seed + 300)) {
      if (hash01(i, 301) < 0.75 * fbm1((x + ctx.x0) / 260, ctx.seed + 302, 2)) continue;
      const sz = hash01(i, 303), w = sz > 0.9 ? 34 + b * 26 : sz > 0.35 ? 12 + b * 16 : 5 + b * 5;
      floatingIsland(L, x, H * (0.16 + a * 0.24), w, i * 13 + 1, R.snow ? [232, 236, 244] : [150, 170, 70]);
      if (hash01(i, 77) > 0.6) {                        // broken chains hanging from the islands
        const cx=Math.round(x+(b-.5)*20), top=Math.round(H*(.16+a*.24))+6;
        L.hang(cx,top,()=>L.material("metal",()=>{
          for(let r=0;r<26;r++) L.hit(cx,top+r,1,r%2?.5:-.5,-.15,[90,86,96]);
        }),"metal");
      }
    }
  }
  // (Cinderveil's distant vents smoke from the far ridge itself - far layer: here, at a fixed row behind the range,
  // a plume would show only where the ridge dipped below it, hanging in the air)
  // a country grown like painted strips: the strip in front of its farthest hills stands here, 2.4 km off - between the
  // far ranges (4 km) and the middle hills, at its own pace (the far layer has strip 0, the middle hills strip 2)
  else hillsOf(L, ctx, R, 1, H * 0.645, ctx.seed + 1 + regionSalt(rg));
}

/* ---------------------------------------------------------------- far */


/* Rustfield, given back to nature: whatever was built is grown over. overgrow: leaves climbing a thing from its foot
 * (thick below, thinning upward), only on pixels the thing already has, in small leaf bundles (flowers on some).
 * nest: a stork's nest of sticks on a high place, the bird standing in it in the warm half of the year. */
function overgrow(L, cx, top, bot, hw, cols, seed, o = {}) {
  const dens = o.dens ?? 1, n = Math.max(1, bot - top), size = o.size ?? 1;
  for (let y = bot; y >= top; y -= 2) {
    const t = (bot - y) / n, p = Math.pow(1 - t, o.fall ?? 1.4) * dens, w = typeof hw === "function" ? hw(y) : hw;
    for (let k = 0; k < Math.max(1, Math.round(w / 3)); k++) {
      const hsh = hash01(y * 7 + k, seed);
      if (hsh > p) continue;
      const x = Math.round(cx + (hash01(y * 13 + k, seed + 1) - 0.5) * 2 * w);
      if (!L.alphaAt(x, y) || x < 1 || x >= L.W - 1 || y < 1) continue;
      const c = cols[Math.floor(hash01(y + k * 5, seed + 2) * cols.length)], r = (1.6 + 1.6 * (1 - t) * hash01(y + k, seed + 3)) * size;
      if (r < 2) { L.facetPx(x, y, c, -0.6, 1.0, 0.8, 0.3); L.faced([0.4, 0], () => L.px(x + 1, y, c));
        L.faced([0, -0.8], () => L.px(x, y - 1, ramp(c, 1.18))); }   // a spray of leaves: its shaded side a facet, its top to the sky
      else PW.leafBundle(L, x, y, r * 1.2, r, ramp(c, 0.9 + 0.2 * hash01(y, seed + 4)), { seed: seed + y * 3 + k });
      if (o.dress && hash01(y * 3 + k, seed + 5) > 0.72) L.faced([0.2, -0.6], () => L.px(x + 1, y - Math.round(r), o.dress[Math.floor(hash01(y + k, seed + 6) * o.dress.length)]));   // a flower, open to the sky
    }
  }
}
function nest(L, x, y, R, k = 1) {                       // k: 1 near, smaller further off
  const stick = [112, 84, 60], w = k >= 1 ? 4 : 3;
  L.faced(PW.cylAt(x, w + 1), () => L.rect(x - w, y - 1, x + w + 1, y + 1, stick));
  L.faced([0, -0.8], () => L.rect(x - w + 1, y - 2, x + w, y - 1, ramp(stick, 1.25)));   // a bowl of sticks, its rim lit
  L.facetPx(x - w - 1, y - 2, stick, -0.8, 1.25, 1.0, -0.3); L.facetPx(x + w + 1, y - 2, stick, 0.8, 1.25, 0.8, -0.3);
  if (R.snow) { L.faced([0, -0.8], () => L.rect(x - w + 1, y - 3, x + w, y - 2, [236, 240, 246])); return; }
  const wh = [244, 244, 236], bk = [44, 44, 52], h = k >= 1 ? 5 : 3;
  L.faced(PW.cylAt(x + 0.5, 1.5), () => { L.rect(x - 1, y - 2 - h, x + 2, y - 2, wh); L.rect(x - 2, y - 1 - h, x, y - 3, bk);   // the stork: white, black wing behind
    L.rect(x + 1, y - 4 - h, x + 2, y - 2 - h, wh); L.px(x + 2, y - 4 - h, [226, 84, 56]); if (k >= 1) L.px(x + 3, y - 4 - h, [226, 84, 56]); });   // neck, head and the red bill
}
function gear(L, cx, gy, r, teeth, col, below) {
  return L.material("rust", () => {   // iron and copper, weathered: a little shine
  const R = r + 4;
  for (let y = Math.max(0, Math.floor(gy - R)); y < Math.min(L.H, gy + R); y++) {
    if (below !== undefined && !(y < below)) continue;
    for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(L.W, cx + R); x++) {
      const ang = Math.atan2(y - gy, x - cx), rr = Math.hypot(x - cx, y - gy);
      if (!teeth(ang, rr)) continue;
      // a colour (flat, facing us); [colour, dx, dy]: a round part, toned by the light (Layer.domePx); [colour, dx, dy, litK]:
      // a round part lit on the light's side only (a facet: for far off, where it has two tones)
      const c = col(ang, rr, y);
      if (!Array.isArray(c[0])) L.faced([0, 0], () => L.put(y * L.W + x, c));
      else if (c.length > 3) L.facetPx(x, y, c[0], c[1], c[3], 1.0, c[2], 0.3); else L.domePx(x, y, c[0], c[1], c[2]);
    }
  }
  });
}

/* Cinderveil, a geologist's dream (magical crystals growing from the lava, geological wonders,
 * sparkling). Its stones are materials (materials.js: their colours, and how much each glows from within); what is made of them:
 * shard: one crystal - a prism with two faces split by a pale ridge and a pointed end; its faces crystal (gloss:
 *   they shine at a raking light), the ridge carries its inner light (a level of glow), and its tip glints now and then.
 * gemCluster: shards grown from one root, the tall ones in the middle, leaning outward, on a foot of rock.
 * geode: a boulder split open - a rind of stone, bands of agate, a hollow lined with crystal teeth.
 * basaltColumn / organPipes: columnar basalt - prisms side by side, stepped tops, cracked across.
 * springTerraces: travertine basins stepping down, each holding turquoise water, their fronts stained by the drip. */
const GEM = new Proxy({}, { get: (o, k) => PW.material(k).colour });   // (a stone's colour: its material's)
const BASALT = [74, 68, 92], TRAVERTINE = [226, 212, 196];
const gemOf = (h) => h < 0.4 ? "amethyst" : h < 0.62 ? "opal" : h < 0.8 ? "obsidian" : h < 0.92 ? "aquamarine" : "citrine";
function shard(L,x,y,h,w,lean,col,glow=0,mat="crystal") {
  PW.mineral(L,x,y,h,w,col,Math.round(x+(L.x0||0)),"quartz",Math.atan(lean),glow,mat);
  return [Math.round(x+h*lean),Math.round(y-h)];
}
function gemCluster(L,x,gy,size,kind,seed,fixtures,o={}) {
  const mat=o.mat || kind, col=o.col || GEM[kind], glow=o.glow ?? PW.material(mat).glow > 0;   // (made of its stone, glowing as that does)
  const form=o.form || PW.mineralHabits[Math.floor(hash01(seed,1401)*7)];
  const tip=PW.vein(L,x,gy,size,col,seed,{...o,form,glow,mat});
}
function geode(L,x,gy,r,kind,seed,lights,o={}) {
  gemCluster(L,x,gy,r*1.65,kind,seed,lights,{...o,form:"geode"});
}
function basaltColumn(L, x, w, top, bot, col, seed, cap) {
  // a prism of six sides turned its own way: the faces we see each their own width (one turned to the light, one away, the
  // one between), so columns side by side are not one stripe repeated (organ pipes, a barcode)
  const sl = w > 2 && hash01(seed, 7) > 0.5 ? 2 : 1, sr = w > 3 && hash01(seed, 8) > 0.6 ? 2 : 1;
  return L.material("stone", () => {   // stone: matte, shining when wet
  for (let y = Math.round(top); y <= bot; y++) { const crack = y > top + 2 && hash01(y, seed) > 0.9;
    for (let dx = 0; dx < w; dx++) {
      const left=dx<sl, right=dx>=w-sr, end=y===Math.round(top);
      const z=Math.min(sl,dx+.5)*1.3-Math.max(0,dx+.5-w+sr);
      L.hit(x+dx,y,z-(crack?.5:0),end?0:left?-.793:right?.707:0,end?-.9:0,end && cap?cap:col);
    }
  }
  });
}
/* Columns side by side from x0 to x1 standing on gy, each cw wide and placed by the world (so pieces join), hAt(x) high
 * and a little its own; stains on some: sulphur on a cap, a copper-green drip down a face; snow on the caps in winter. */
function organPipes(L, x0, x1, gy, hAt, seed, o = {}) {
  return L.material("stone", () => {   // stone: matte, shining when wet
  const cw = o.cw || 4, col = o.col || BASALT, base = L.x0 || 0, put = (x,y,c)=>{
    const i=y*L.W+x;
    L.material("metal",()=>L.hit(x,y,((L.modelZ?.[i]||128)-128)/2+.5,L.nrec?.[2*i]||0,L.nrec?.[2*i+1]||0,c));
  };
  // each column's edge moved off the world's grid by its own dice (a column cw-2..cw+2 wide), a few broken short: still
  // placed by the world, so a piece's edge cuts the same columns from either side
  const edge = (c) => c * cw + (cw > 2 ? Math.round((hash01(c, seed + 5) - 0.5) * 2.4) : 0);
  for (let c = Math.floor((x0 + base) / cw) - 1; edge(c) - base < x1; c++) {
    const x = edge(c) - base, wc = edge(c + 1) - edge(c), mid = x + wc / 2; if (wc < 1 || mid < x0 || mid > x1) continue;
    const gyx = typeof gy === "function" ? Math.round(gy(clamp(Math.round(mid), 0, L.W - 1))) : gy;
    const broke = hash01(c, seed + 6) < 0.12 ? 0.45 + hash01(c, seed + 7) * 0.3 : 1;
    const h = Math.round(hAt(mid) * broke * (0.8 + 0.4 * hash01(c, seed)) / (o.step || 1)) * (o.step || 1); if (h < 2) continue;
    const s = hash01(c, seed + 1), cap = o.snow ? [236, 240, 250] : s > 0.9 ? GEM.citrine : null;
    basaltColumn(L, x, wc, gyx - h, gyx, ramp(col, [0.92, 1, 1.08][Math.floor(hash01(c, seed + 2) * 3)]), seed + c * 17, cap);
    if (!o.snow && s < 0.08 && h > 6 && wc >= 3) for (let j = 1; j < 3 + Math.floor(s * 60); j++) put(x + 1 + (wc > 3 ? 1 : 0), gyx - h + j, [96, 176, 150]);   // copper-green, run down from the top
  }
  });
}
function springTerraces(L, cx, gy, w, n, sh, seed, o = {}) {
  return L.material("wet edge", () => {   // always wet: the water runs over it
  const rim = o.snow ? [244, 246, 252] : [250, 244, 232], face = TRAVERTINE, base = L.x0 || 0;
  for (let j = 0; j < n; j++) {                           // from the lowest basin up: each a little narrower and set a little to one side
    const wj = w * Math.pow(1 - j / (n + 0.4), 0.8) * (0.88 + 0.24 * hash01(seed + j, 1411)), off = (hash01(seed + j, 1412) - 0.5) * w * 0.3 * (j / n), top = Math.round(gy - (j + 1) * sh);
    const xa = Math.round(cx + off - wj), xb = Math.round(cx + off + wj);
    for (let x = xa; x <= xb; x++) {
      const wx = x + base, e = Math.min(x - xa, xb - x), hh = hash01(wx, seed + j * 7 + 1413), sag = e < 1 ? 1 : 0;          // rounded at its ends
      if (e >= 1 + (sh > 2 ? 1 : 0))
        L.material("water", () => L.faced([0, -0.9], () => L.px(x, top, hh > 0.82 ? ramp(GEM.aquamarine, 1.25) : hh < 0.12 ? ramp(GEM.aquamarine, 0.86) : GEM.aquamarine)));   // the water it holds, lying flat
      else L.faced([0, -0.5], () => L.px(x, top + sag, rim));                                                               // its lip
      for (let y = top + 1 + sag; y <= top + sh - (j === 0 ? 0 : 0); y++) {
        // its front, round at the ends: the end toward the light lit, the other in shade - facets, so they follow the sun
        const lit = xb - x < Math.max(1, wj * 0.22), dk = x - xa < Math.max(1, wj * 0.18);
        if (hh > 0.9 || hh < 0.04) L.faced([0, 0], () => L.px(x, y, hh > 0.9 ? [232, 186, 116] : [150, 196, 176]));   // drips of iron and copper down the front
        else if (lit || dk) L.facet3Px(x, y, face, lit ? 0.7 : -0.7, 1.08, 1.0, 0.82, 0.3, -0.3);
        else L.faced([0, 0], () => L.px(x, y, y === top + 1 ? rim : face));
      }
    }
  }
  if (o.steam !== false) (L.smoke || (L.smoke = [])).push([Math.round(cx), Math.round(gy - n * sh - 1), 1]);
  });
}
/* A slow bright thread of lava down a slope, far off: wandering, a pixel or two wide, brightest at its head. */
function lavaThread(L, x, y0, len, seed, lights, slope = 0, wide = 0, on = null) {   // slope: how far it runs sideways a row (down a cone's flank); wide: pixels more across; on: where it may run (its mountain's own pixels)
  let cx = x; const landOK = on ? (L2, px, py) => on(px, py) : onLand;
  // a ribbon, not a thread: it winds slowly down the slope and widens as it goes, a dark crust at its edges (a pixel wide and
  // jittering every row, it read as a zig-zag line drawn on the mountain)
  for (let r = 0; r < len; r++) { cx += (fbm1(r / 14, seed, 2) - 0.5) * 1.1 + slope; const f = r / len, px = Math.round(cx), y = Math.round(y0 + r), wd = 1 + wide + Math.floor(f * (2.4 + wide));
    if (!landOK(L, px, y)) { if (r > 2) break; continue; }   // (its first pixels too: drawn off the slope they hung in the air)
    for (let q = 0; q < wd; q++) { const xx = px + q - (wd >> 1); if (!landOK(L, xx, y)) continue;
      const edge = wd > 2 && (q === 0 || q === wd - 1) && hash01(r * 3 + q, seed + 1) > 0.4;
      L.px(xx, y, edge ? [150, 60, 46] : f < 0.35 ? [255, 190, 96] : f < 0.75 ? [255, 140, 60] : [226, 96, 50], edge ? 0.35 : f < 0.75 ? true : 0.7); if (!edge) L.cycle(xx, y, 3); } }
}

/* ---------------------------------------------------------------- towns */
/* Now and then the road runs down the main street of a town (about every forty minutes on the road, two and a half
 * long): houses along the far side right up to the road and a row behind, at every depth on the receding ground,
 * the street paved, lamp posts, people at their doors; windows and lamps lit at dusk (gen.js "lamp"); on a festival
 * day bunting and lanterns strung along the fronts. Each region builds in its own way. Where a town is is decided by
 * the near layer's position (the ground finds it through the ground's mapping, as the Deepwood's glades). */
const TOWN_STYLE = {
  // These settlements keep the country road and add scattered compounds beyond town.
  glimmerfen:{isolated:true,kinds:["thatch"],styles:["planks"],forms:["cottage","long","gable"],walls:[[164,121,74],[124,109,82]],storeys:[1,2]},
  mycelium:{isolated:true,kinds:["thatch"],styles:["plaster"],forms:["cap","burrow"],walls:[[220,201,172],[242,209,192]]},
  skyreach:{isolated:true,kinds:["tile"],styles:["plaster"],forms:["terrace","eaves"],walls:[[236,226,194]],roofs:[[136,53,36]],storeys:[2,4]},
  saltglass:{isolated:true,kinds:["slate"],styles:["brick","plaster"],forms:["flat","windtower"],walls:[[215,179,139],[208,170,114],[233,212,177]]},
  deepwood:{isolated:true,kinds:["shingle"],styles:["planks"],forms:["gable","chalet","long"],walls:[[125,86,64],[160,117,77]],storeys:[1,2]},
  // each country's own architecture (arch.js roofForm): forms, how wide a house is (narrow), how many storeys
  // (an English village grows over centuries: thatched cottages, a slate-roofed stone house, a long low farmhouse, walls
  // limewashed cream, pink or ochre - one cottage eight times down a street read as machinery)
  greenmere: { kinds: ["thatch", "thatch", "slate", "tile"], styles: ["plaster", "plaster", "timber", "stone"], forms: ["cottage", "cottage", "long", "jetty"], storeys: [1, 2],
    walls: [[236, 228, 206], [242, 236, 220], [230, 214, 186], [234, 200, 190], [232, 212, 160], [214, 206, 190]] , heart: "spire" },
  applewick: { kinds: ["tile"], styles: ["timber"], forms: ["jetty", "jetty", "gable", "fisher"], storeys: [2, 4], narrow: 0.8, walls: [[238, 226, 196], [232, 210, 172], [240, 232, 214]] , heart: "broach" },
  bramblemoor: { kinds: ["slate"], styles: ["stone"], forms: ["long", "long", "gable", "turf"], storeys: [1, 1], wide: 1.5, walls: [[176, 168, 160], [160, 154, 150]] , heart: "square" },
  emberwood: { kinds: ["tile"], styles: ["timber", "timber", "plaster"], forms: ["eaves", "eaves", "gassho", "gable"], storeys: [1, 2], roofs: [[74, 72, 80], [62, 62, 72], [112, 58, 48], [86, 78, 66]],
    walls: [[238, 230, 214], [232, 222, 204], [222, 196, 156], [206, 150, 120]], timber: [184, 58, 40], heart: "pagoda" },
  jadestep: { kinds: ["tile"], styles: ["plaster"], forms: ["horsehead", "horsehead", "horsehead", "eaves", "fisher"], storeys: [2, 2], roofs: [[29,31,35],[36,38,41]], walls: [[240, 238, 230], [236, 234, 226]] , heart: "pagoda" },
  tidewatch: { kinds: ["slate"], styles: ["planks", "plaster"], forms: ["fisher", "fisher", "gable", "canal"], storeys: [2, 3], narrow: 0.55, walls: [[120, 170, 196], [240, 200, 120], [226, 132, 120], [240, 240, 232], [140, 196, 168]] , heart: "light" },
  reedwater: { kinds: ["tile"], styles: ["brick", "brick", "plaster"], forms: ["canal", "canal", "bell", "neck", "flat"], storeys: [3, 4], narrow: 0.55, walls: [[150, 82, 62], [126, 70, 58], [170, 100, 74], [214, 200, 170]] , heart: "belfry" },
  frostspire: { kinds: ["shingle", "slate"], styles: ["planks"], forms: ["chalet", "chalet", "long", "gable"], storeys: [2, 3], wide: 1.25, walls: [[150, 104, 70], [132, 92, 64]] , heart: "onion" },
  // Rustfield: the works' own town, brick terraces under slate and green copper, ivy over everything built, the
  // workshops' sawtooth roofs; at its heart an old chimney stack with a stork's nest; the old line runs down the street
  rustfield: { kinds: ["slate", "slate", "tile"], styles: ["brick", "brick", "plaster"], forms: ["terrace", "terrace", "sawtooth"], walls: [[178, 94, 72], [162, 86, 68], [190, 112, 86], [214, 200, 176]],
    roofs: [[96, 100, 118], [92, 150, 130], [84, 90, 104]], ivy: 0.6, heart: "stack", keepRoad: true },
  // Cinderveil: dressed basalt, flat roofs behind parapets, domes of copper gone green; the lamps are crystals
  // (amethyst light); at its heart a basalt tower crowned with a great crystal
  cinderveil: { kinds: ["slate", "tile"], styles: ["stone"], forms: ["domed", "domed", "flat", "windtower"], storeys: [1, 2], walls: [[132, 120, 156], [120, 110, 146], [146, 132, 164]],
    roofs: [[92, 150, 140], [150, 86, 66], [84, 76, 104]], heart: "crystal", lamp: [196, 156, 255] },
};
const TOWN_CELL = 16000, TOWN_LEN = 1100;
function townSpan(rg, un, seed) {
  if (!TOWN_STYLE[rg]) return null;
  const c = Math.floor(un / TOWN_CELL); if (hash01(c, seed + 1300) < 0.35) return null;
  const a = c * TOWN_CELL + 2000 + hash01(c, seed + 1301) * (TOWN_CELL - TOWN_LEN - 4000);
  // e: how much town there is here, 0 at its ends to 1 inside - it thins out into cottages among the trees at either end
  return un >= a && un < a + TOWN_LEN ? { a, b: a + TOWN_LEN, c, fest: hash01(c, seed + 1302) > 0.72, e: clamp(Math.min(un - a, a + TOWN_LEN - un) / 260, 0, 1) } : null;
}
PW.townSpan = townSpan;                                 // (the engine and the events ask where the towns are)
/* Beaches (walk along the beach with a big flat ocean to the horizon): in Tidewatch now and then the land
 * between the road and the sea falls away and the road runs along the sand, a few minutes at a time. By the near layer's
 * position, as the towns; e: how open the shore is, easing in and out at the headlands at either end. */
const BEACH_CLEAR = new Map();
function beachSpan(rg, un, seed) {
  const B = PW.beachOf(rg); if (!B) return null;
  const c = Math.floor(un / B.cell); if (hash01(c, seed + 1500) > B.odds) return null;
  const a = c * B.cell + 600 + hash01(c, seed + 1501) * (B.cell - B.len - 1200);
  if (!(un >= a && un < a + B.len)) return null;
  const key = rg + c + "|" + seed; let clear = BEACH_CLEAR.get(key);   // (never over a town: the town stands, the shore waits; once per beach)
  if (clear === undefined) { clear = true; for (let v = a - 400; v < a + B.len + 400; v += 100) if (townSpan(rg, v, seed)) { clear = false;
      break; } if (BEACH_CLEAR.size > 500) BEACH_CLEAR.clear(); BEACH_CLEAR.set(key, clear); }
  if (!clear) return null;
  return { a, b: a + B.len, c, e: clamp(Math.min(un - a, a + B.len - un) / 300, 0, 1) };
}
PW.beachSpan = beachSpan;
/* Vistas (a scene you walk to and arrive at, a painting to sit with for five or ten minutes):
 * places on the road where the land opens on a view, by the near layer's position like towns and beaches - about one
 * every twenty minutes of walking, in about half the places. (Sunrise and sunset ones are added where the travelers will
 * be when the sun meets the horizon: world.vistaPlaces.) None where the road already opens (the beach) or is shut in. */
/* len: how wide the clearing in the near trees is (narrow enough that the trees either side frame the view where the
 * travelers sit); lead: how far ahead the view is begun, so that all of it comes in from the right at its own pace. */
/* sit: where the clearing's middle is on screen when they sit (world.js); mid: the valley in the middle land at the sit
 * (its screen span then). */
const VISTA = { cell: 8800, odds: 0.55, len: 430, lead: 1600, none: [], sit: 290, mid: [-40, 520] };
/* What a place shows: one of its country's two subjects by its cell, so the two come by turns (land.js subjectsOf). */
VISTA.kindAt = (rg, c) => { const ks = PW.subjectsOf ? PW.subjectsOf(rg) : []; return ks.length ? ks[((c % ks.length) + ks.length) % ks.length] : null; };
/* Each view's sky: the weather of its painting. faces: the low sun it is seen in - "dawn" (the castle
 * as morning comes up the valley, the cloud sea at sunrise) or "dusk" (the glass city burning at sunset, the chapel's low
 * sun against the storm). A country's sunrise view is its subject that faces the dawn, its sunset view the one that faces
 * dusk (sunKind); the day it is passed leans fair so it is seen (world.viewWeather), and its sky is a painter's - great
 * masses lit from the low sun (engine.js skyLean). wx "storm": the day leans stormy (the chapel). */
VISTA.sky = { castle: { faces: "dawn" }, oxbow: { faces: "dusk" }, glade: { faces: "dawn" }, clove: { faces: "dusk" }, tree: { faces: "dusk" },
  hillcity: { faces: "dawn" }, drowned: { faces: "dusk" }, canalcity: { faces: "dawn" }, shroom: {}, grotto: {}, ice: { faces: "dusk" },
  glacier: { faces: "dawn" }, cloudsea: { faces: "dawn" }, skycity: { faces: "dusk" }, mirror: { faces: "dawn" }, glasscity: { faces: "dusk" },
  stones: { faces: "dawn" }, storm: { faces: "dusk", wx: "storm" }, harbour: { faces: "dawn" }, lighthouse: { faces: "dusk" },
  caldera: { faces: "dusk" }, lavafall: { faces: "dawn" }, terraces: { faces: "dawn" }, karstcity: { faces: "dusk" }, pithead: { faces: "dawn" },
  canyon: { faces: "dusk" }, mills: { faces: "dawn" }, orchard: { faces: "dusk" }, lake: { faces: "dusk" }, cataract: { faces: "dawn" } };
/* The view a country shows at the day's sunrise (dawn) or sunset: its subject facing that sun; else one facing neither;
 * else its subjects by turns. */
VISTA.sunKind = (rg, day, dawn) => { const ks = PW.subjectsOf ? PW.subjectsOf(rg) : [], f = dawn ? "dawn" : "dusk", fc = (k) => (VISTA.sky[k] || {}).faces;
  const pick = ks.filter((k) => fc(k) === f), free = ks.filter((k) => !fc(k)), L = pick.length ? pick : free;
  return L.length ? L[((day % L.length) + L.length) % L.length] : VISTA.kindAt(rg, day * 2 + (dawn ? 0 : 1)); };
function vistaSpan(rg, un, seed) {
  if (VISTA.none.includes(rg)) return null;
  const c = Math.floor(un / VISTA.cell); if (hash01(c, seed + 1600) > VISTA.odds) return null;
  const a = c * VISTA.cell + 1800 + hash01(c, seed + 1601) * (VISTA.cell - VISTA.len - 3600);
  if (!(un >= a && un < a + VISTA.len)) return null;
  // never where the road already opens on a beach (Tidewatch: its harbour is met between the beaches): the clearing and
  // the lead the view is begun over both clear of one
  for (let u = a - 600; u <= a + VISTA.len + 600; u += 100) if (beachSpan(rg, u, seed)) return null;
  // nor where a town stands (the town is its own place; its houses stood across the view)
  for (let u = a - 600; u <= a + VISTA.len + 600; u += 100) if (townSpan(rg, u, seed)) return null;
  const kind = VISTA.kindAt(rg, c); if (!kind) return null;   // (a country with nothing painted yet opens on no view)
  return { a, b: a + VISTA.len, key: "v" + c, seed: (c * 7919 + seed) >>> 0, kind };
}
/* Whether ground position wx lies before a region vista whose subject is open water (its clearing, at the near layer's
 * pace, and a little either side). */
// (every vista that holds water of its own - a lake, a river, a fall's pool, a lava lake, paddies standing full: a road pond
// beside it would join it - the oxbow's river, the lava lake and the terraces among them)
const WATER_VISTAS = new Set(["lake", "caldera", "canalcity", "glacier", "glasscity", "karstcity", "cataract", "drowned", "ice", "mirror", "harbour", "lighthouse", "oxbow", "lavafall", "terraces"]);
function nearWaterVista(rg, wx, seed) {
  const un = PW.W / 2 + (wx - PW.W / 2) * PAR.near / PAR.ground;
  for (const d of [-500, 0, 500]) { const t = vistaSpan(rg, un + d, seed); if (t && WATER_VISTAS.has(t.kind)) return true; }
  return false;
}
PW.vistaSpan = vistaSpan; PW.VISTA = VISTA;
/* The waterline's row at ground position wx (the ground layer's world x), or null off the beach: nearer in the middle of
 * the beach, wandering; one place for the sand (beachGround) and the surf (engine.drawSurf). */
const beachShore = (rg, wx, seed) => { const SW = PW.W, q = beachSpan(rg, SW / 2 + (wx - SW / 2) * PAR.near / PAR.ground, seed);
  // (where the near layer still stands - the dunes at a beach's ends, the gap opens 40 px in and fades - the sand runs up to
  // their foot: the sea in the ground there was a straight blue channel between the dunes and the beach)
  if (!q) return null; const k = clamp((q.e - 0.2) / 0.25, 0, 1);
  return G0 - 4 + k * (6 + q.e * (9 + fbm1(wx / 140, seed + 1510, 3) * 9)); };
PW.beachShore = beachShore;
/* Where the land of a layer opens (its own data, not a window of the screen): 0 the land whole .. 1 gone, at the layer's
 * column x (ctx.open, set by buildLayerOf for the near and middle land). Two kinds, by the near layer's position as the
 * towns are:
 * - a beach's bay (beachSpan): the coast comes in nearer than the layer's land, seen from that depth (as beachShore does
 *   for the ground), easing over the headland at either end with a wandering edge;
 * - a vista's clearing (world.vistaPlaces, passed in as the near-layer spans the world will open: the region's own and
 *   the day's sun vistas): the near trees stop either side of it; the middle land falls into a valley between shoulders
 *   (VISTA.mid at the sit, at the middle layer's own pace, so it stays where the land is).
 * Its builders end their land by it as land ends anywhere - a ridge falling into the valley (gen.js ridgeTops), a chalk
 * cliff's flank turned to the bay, a dune falling to the sand - and set nothing on what is gone; openCut takes away
 * whatever is left where it is 1. (Not a window of the screen with
 * strips of falling opacity at each edge: that reads as a see-through curtain beside a vertical cut, sliding as one walks.)
 */
const smooth01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
function openingsOf(ctx, lname, vistas) {
  const rg = ctx.region, SW = PW.W, par = PAR[lname], toN = (wx) => SW / 2 + (wx - SW / 2) * PAR.near / par, beach = !!PW.beachOf(rg);
  const vs = (vistas || []).filter(Boolean);
  if (!beach && !vs.length) return null;
  const V = VISTA, mid = lname === "mid";
  return (x) => {
    const wx = x + ctx.x0, wob = fbm1(wx / 37, ctx.seed + 1520, 2) - 0.5; let o = 0;
    if (beach) { const q = beachSpan(rg, toN(wx), ctx.seed); if (q) o = smooth01((q.e + wob * 0.22 - 0.08) / 0.4); }
    for (const [a, b] of vs) {
      if (mid) {                                         // the valley in the middle land: VISTA.mid at the sit, at this layer's pace
        const c = ((a + b) / 2 - V.sit) / PAR.near * par, m0 = c + V.mid[0], m1 = c + V.mid[1], sh = 70;
        o = Math.max(o, smooth01((Math.min(wx - m0, m1 - wx) + sh * 0.5 + wob * 24) / sh));
      } else o = Math.max(o, smooth01((Math.min(wx - a, b - wx) + 10 + wob * 14) / 24));   // the near trees stop either side of the clearing
    }
    return o;
  };
}
const openAt = (ctx, x) => ctx.open ? ctx.open(x) : 0;
/* What is left standing where the land has opened whole (openAt 1: anything a builder drew without asking) taken away,
 * with everything it brought (its lights, the things standing out from it, what moves on it). */
function openCut(L, ctx, lights) {
  if (!ctx.open) return; const op = new Float32Array(L.W); let any = false;
  for (let x = 0; x < L.W; x++) { op[x] = ctx.open(x); if (op[x] >= 0.4) any = true; }
  if (!any) return;
  const keep = (x) => op[clamp(Math.round(x), 0, L.W - 1)] < 0.6;
  // the land's end falls into the opening as a bank: its upper rows go first, its foot last, so whatever a builder laid
  // flat (a ground strip, a track) ends in a slope, not a ruler-straight upright cut (else
  // the cloud sea and the water stop square against a brown strip)
  // Only the land is cut so (Layer.land); what stands on it - a tree, a house - is kept or taken whole below, by whether
  // it still stands on land: cut by columns, a crown leaning over the opening would be sliced flat.
  const W = L.W, H = L.H, isLand = L.land ? (i) => L.land[i] === 1 : () => true;
  for (let x = 0; x < W; x++) { if (op[x] < 0.4) continue;
    let ytop = 0; while (ytop < H && !(L.a[ytop * W + x] && isLand(ytop * W + x))) ytop++;   // (this column's own land top)
    for (let y = ytop; y < H; y++) { const i = y * W + x; if (!L.a[i] || (op[x] < 0.999 && ((L.leaf && L.leaf[i]) || (L.land && !isLand(i))))) continue;   // (only the land: what stands on it goes whole or stays whole, below)
      const f = clamp((y - ytop) / Math.max(1, H - ytop), 0, 1), thr = 0.4 + 0.6 * Math.pow(f, 0.7);
      if (op[x] >= 0.999 || op[x] > thr) L.clear(x, y, 1, 1); } }
  // and nothing left in the air over it: what stands on the land is never set where it opens (gen.js scatter: by its root's
  // world x, the same in every piece) and is not cut here, so it stays whole. A layer with no land recorded (a canopy, a
  // wood) has nothing to stand on: nothing above its first gap from the foot up stays.
  if (!L.land) for (let x = 0; x < W; x++) { if (op[x] < 0.02) continue; let y = H - 1;   // (a layer with no land recorded - a canopy, a wood: nothing above its first gap from the foot up)
    while (y >= 0 && !L.a[y * W + x]) y--; while (y >= 0 && L.a[y * W + x]) y--;
    for (; y >= 0; y--) if (L.a[y * W + x]) L.clear(x, y, 1, 1); }
  if (lights) for (let i = lights.length - 1; i >= 0; i--) if (!keep(lights[i][0])) lights.splice(i, 1);
  // a thing standing out (a tree, a post: Layer.stand) stays only while there is still ground under its foot (Glimmerfen's
  // far trees stood on the land's cut bank, their trunks ending in the air over the drowned tower's lake)
  const under = (o) => { const fx = Math.round(o.ax), fy = o.foot; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 2; dy++) { const x = fx + dx, y = fy + dy;
    if (x >= 0 && x < W && y >= 0 && y < H && L.a[y * W + x]) return true; } return fy >= H; };
  if (L.standers) L.standers = L.standers.filter((o) => keep(o.ax) && (op[clamp(Math.round(o.ax), 0, W - 1)] < 0.02 || under(o)));
  if (L.anim) L.anim = L.anim.filter((a) => keep(a[1]));
  if (L.casters) L.casters = L.casters.filter((a) => keep(a[0]));
  for (const k of ["smoke", "vents", "glints", "shafts", "falls"]) if (L[k]) L[k] = L[k].filter((a) => keep(a[0]));
}
/* One house of a town, its look from the region's materials and its own seed. */
/* A person's height on the ground at row y (the travelers stand 16 px at their feet' row; nearer bigger, further smaller). */
const personAt = (y) => { const ga = G0 + 2, gf = PW.FEET_Y; return 24 * (PAR.near + (PAR.ground - PAR.near) * (Math.max(ga, y) - ga) / (gf - ga)) / PAR.ground; };
PW.personAt = personAt;   // (a person's height in art px standing at row y: anything sized by depth asks this)
PW.townHouse=townHouse;
// Orthographic cut through a building. Each continuous section ends at an
// arris. Sweep that edge back along the ridge and rasterise the return in
// local metres. Thin sections (piles, rails, finials) have short returns.
function townHouse(L,x,gy,w,storeys,rg,seed,lights,waterfront=false,yaw){
  if(!TOWN_STYLE[rg]) return;
  yaw ??= (hash01(seed,7107)<.5?-1:1)*(.24+.77*hash01(seed,7108));
  // (made in the round where the people's houses are: homes.js; the others' from their fronts, below)
  if(PW.houseKinds && !waterfront){ const kinds=PW.houseKinds(rg,storeys); if(kinds){ const kind=kinds[Math.floor(hash01(seed,7109)*kinds.length)], size=personAt(gy)/1.6;   // (in metres, by the people who go in and out of it)
    PW.home(L,x+w/2,gy,kind,{size:Math.min(size,w/(PW.homeModel(kind,seed).r*1.15)),yaw:-yaw*.8,seed}); return {yaw}; } }
  const s=Math.sin(yaw), c=Math.cos(yaw), sign=Math.sign(s)||1, u=personAt(gy);
  const depth=Math.min(w*.58,u*2.6), run=Math.abs(s)*depth;
  const width=Math.max(10,Math.round((w-run)/c)), pad=24;
  const F=new PW.Layer(width+2*pad,L.H), lamps=[];
  F.snowy=L.snowy; F.snowCol=L.snowCol;
  const out=elevation(F,pad,gy,width,storeys,rg,seed,lamps,waterfront);
  // The supporting spruce grows vertically through the cabin. It is
  // a separate object, never part of the wall or its return.
  if(F.supportTree){
    const crown=PW.seasonReg(rg,L.snowy?"winter":"summer");
    PW.canopy(L,Math.round(x+w/2),gy,seed,"spruce",F.supportTree,crown.fol,{snow:L.snowy});
  }
  // Build the long wall at full scale too. Use its own bays and joints,
  // then sample it along depth. Only the front has an entrance.
  const side=new PW.Layer(Math.ceil(depth)+8,F.H), end=out.returnWall;
  if(end) PW.house(side,4,end.base,Math.ceil(depth),{...end.opts,seed:seed+701,door:false,chimney:false,form:"gable"});
  const project=a=>x+w/2+c*(a-pad-width/2)+s*depth/2;
  const state=[L.matId,L.occK,L.leafMode];
  const tile=PW.matId("tile"), slate=PW.matId("slate"), thatch=PW.matId("thatch"), barrel=PW.matId("barrel tile"), glazed=PW.matId("glazed tile");
  const ink=(i,X,y,z,nx,ny,front,F0=F)=>{
    L.matId=F0.mid[i]; L.occK=F0.occ?.[i]||0;
    L.leafMode=!!F0.leaf?.[i];
    L.hit(X,y,z,nx,ny,[255*F0.rgb[3*i],255*F0.rgb[3*i+1],255*F0.rgb[3*i+2]]);
    if(front) L.emit[y*L.W+X]=F0.emit[i];
  };
  for(let y=0;y<F.H;y++){
    const row=y*F.W;
    for(let a=0;a<F.W;){
      if(!F.a[row+a]){ a++; continue; }
      let b=a+1;
      while(b<F.W && F.a[row+b]) b++;
      const lo=Math.round(project(a)), hi=Math.round(project(b));
      const edge=sign>0?a:b-1, corner=sign>0?lo:hi-1;
      const roofEdge=end?.opts.gableEnd && y<end.top && y>=end.top-end.rise;
      const back=rg==="mycelium"?0:roofEdge?Math.round(run):
        b-a<4?0:Math.round(Math.min(run,(b-a)*Math.abs(s)*1.4));
      const z0=depth*c/2-s*(edge-pad-width/2);
      for(let j=back;j>0;j--){
        const X=corner-sign*j;
        if(X<0 || X>=L.W) continue;
        const d=(j-.5)/Math.abs(s), course=Math.floor(y/3);
        if(end && y>=end.top && y<end.base && b-a>width*.55){
          const j0=y*side.W+4+Math.floor(d);
          if(side.a[j0]){
            const nx=side.nrec[j0*2], ny=side.nrec[j0*2+1];
            const nz=Math.sqrt(Math.max(0,1-nx*nx-ny*ny));
            ink(j0,X,y,z0-d*c+Math.abs(s)*(side.modelZ[j0]-128)/2,
              -sign*(c*nz+Math.abs(s)*nx),ny,true,side);
            continue;
          }
        }
        const sample=roofEdge?0:Math.min(b-a-1,1+Math.floor(d%Math.min(2,b-a)));
        let i=row+edge+sign*sample;
        if(F.emit[i] || F.leaf?.[i]) i=row+edge;
        if(F.leaf?.[i] || F.emit[i]) continue;
        const mat=F.mid[i], pitch=mat===tile || mat===slate || mat===thatch || mat===barrel || mat===glazed;
        const joint=(d+course*3)%6<.8, bevel=y%3===0;
        const plane=roofEdge?-Math.cos(Math.atan2(end.rise,width/2)):pitch?-.64:0;
        const ny=Math.max(-.97,plane-(bevel?.17:0));
        const tilt=joint?.25:0;
        ink(i,X,y,z0-d*c-(joint?.55:0),-sign*Math.cos(Math.abs(yaw)+tilt)*Math.sqrt(1-ny*ny),ny,false);
      }
      for(let X=Math.max(0,lo);X<Math.min(L.W,hi);X++){
        const t=Math.max(a,Math.min(b-1,Math.floor((X+.5-project(0))/c)));
        const i=row+t, nx=F.nrec[2*i], ny=F.nrec[2*i+1];
        const nz=Math.sqrt(Math.max(0,1-nx*nx-ny*ny));
        ink(i,X,y,c*(depth/2+(F.modelZ[i]-128)/2)-s*(t-pad-width/2),c*nx+s*nz,ny,true);
      }
      a=b;
    }
  }
  [L.matId,L.occK,L.leafMode]=state;
  for(const lamp of lamps){ lamp[0]=project(lamp[0]); lamp[6]=x; lights?.push(lamp); }
  if(out.door){ out.door[0]=Math.round(project(out.door[0])); out.door[1]=Math.round(out.door[1]*c); }
  for(const p of out.windows) p[0]=Math.round(project(p[0]));
  if(out.sign){
    const sx=Math.round(project(out.sign[0])), sy=out.sign[1];
    L.hang(sx,sy,()=>L.material("wood",()=>{
      for(let j=1;j<=5;j++) for(let i=-2;i<=2;i++)
        L.hit(sx+i,sy+j,5+c-s*i,s*.8,j===1?-.5:j===5?.5:0,[53,91,66]);
    }),"wood");
  }
  if(out.landing) out.landing[0]=Math.round(project(out.landing[0]));
  out.yaw=yaw;
  return out;
}
function elevation(L, x, gy, w, storeys, rg, seed, lights, waterfront=false) {
  if(!TOWN_STYLE[rg]) return;
  const st = TOWN_STYLE[rg], k = (n) => hash01(seed, 1310 + n + regionSalt(rg));
  const M = PW.materialsOf(rg), kinds = PW.ofLand(st.kinds, M && M.roofs), styles = PW.ofLand(st.styles, M && M.walls);   // (built of what the land gives: land.js)
  const kind = kinds[Math.floor(k(1) * kinds.length)], style = styles[Math.floor(k(2) * styles.length)];
  if (st.storeys) storeys = Math.max(st.storeys[0], Math.min(st.storeys[1], storeys + (st.storeys[0] > 1 ? 1 : 0)));   // the country's own heights
  const form = waterfront ? "fisher" : st.forms ? st.forms[Math.floor(k(10) * st.forms.length)] : "gable";
  // every house a little apart in tone - its paint, its weathering, its roof's age - whatever the country's palette (a street
  // of one wall colour and one roof read as a row of copies)
  const tint = (c, a) => c && c.map((v) => Math.round(Math.min(255, v * (1 + (k(20) - 0.5) * a))));
  const u=personAt(gy), wood=[92,63,44];
  const wall=tint(st.walls[Math.floor(k(9)*st.walls.length)],.1);
  const roof=tint(st.roofs?.[Math.floor(k(3)*st.roofs.length)],.16);
  const cx=Math.round(x+w/2), left=Math.round(x), right=Math.round(x+w);
  const beam=(x0,y0,x1,y1,z,c=wood,material="wood")=>L.panel(material,z,()=>{
    L.rect(x0,y0,x1,y1,c);
    for(let i=Math.round(x0);i<Math.round(x1);i++) L.hit(i,y0,z-.5,0,-.75,c);
  });
  const post=(px,top,bottom,r,c=wood)=>L.material("wood",()=>{
    for(let i=-r;i<=r;i++) for(let y=top;y<bottom;y++)
      L.hit(px+i,y,2+Math.sqrt((r+.5)**2-i*i),i/(r+.5),0,c);
  });
  // Profiles are sections through the front arris. The same radius rolls the
  // silhouette and the facing into the side and top of the wall.
  const dh=Math.round(1.5*u), dw=Math.max(4,Math.round(.64*u));
  const block=(a,b,y,base,c,batter,r,rock=false)=>{
    L.material(rg==="saltglass"?"mud":"stone",()=>{
      for(let j=y;j<base;j++){
        const row=j-y, lift=Math.max(0,r-row);
        const inset=batter*(base-j)/(base-y);
        const edge=inset+r-Math.sqrt(r*r-lift*lift);
        const bed=Math.floor(row/4);
        const wear=rock?1.6*k(300+bed):r>1?r*.29*k(300+bed):0;
        for(let i=a;i<b;i++){
          const d=Math.min(i-a,b-1-i)-edge-wear;
          if(d<0) continue;
          const joint=row%4===3 || (i-a+bed*4)%9===0;
          const slope=Math.max(0,1-d/r);
          const grain=k(600+bed*71+Math.floor((i-a+bed*4)/9));
          const z=1-r*slope*slope-lift*lift/(2*r)+(rock?3:1)*grain-(joint?.65:0);
          L.hit(i,j,z,(i<(a+b)/2?-1:1)*.69*slope,
            -.65*lift/r+(joint?.18:-.05),c);
        }
      }
    });
  };
  const entry=(m,base,c)=>{
    const dx=m-(dw>>1);
    PW.doorAt(L,dx,base,dw,dh,wood,c);
    return [dx,dw,dh];
  };
  const windows=[];
  const slit=(m,y,h,r,frame)=>{
    if(frame) for(let j=-1;j<=h;j++){
      const half=r+1+Math.round((j+1)/(h+1));
      beam(m-half,y+j,m+half+1,y+j+1,3,[52,34,31]);
    }
    L.panel("lamp glass",-.5,()=>L.rect(m-r,y,m+r+1,y+h,[37,26,25],"lamp"));
    windows.push([m,y+1]);
  };
  if(rg==="skyreach" || rg==="jadestep" && form==="eaves"){
    const tibet=rg==="skyreach", rise=Math.round(u*(2.2+k(29)*1.55));
    const ledge=gy-rise, seat=left+Math.round(w*(.12+.26*k(32))), m=Math.round((seat+right)/2);
    block(left-3,right+4,ledge-3,gy,[126,110,92],w*.13,3,true);
    for(let i=seat;i<right;i+=5) post(i,ledge,ledge+7,1);
    beam(seat-3,ledge,right+3,ledge+2,5);
    if(!tibet){
      const y=ledge-Math.round(1.85*u);
      for(let i=0;i<=3;i++) post(seat+Math.round((right-seat)*i/3),y,ledge,1,[132,49,29]);
      PW.roof(L,m,y,Math.round(.46*w),Math.round(1.3*u),roof,"tile",seed);
      beam(seat-4,y,right+5,y+2,4);
      return PW.house(L,left,gy,Math.round(.56*w),{seed,unit:u,storeys:1,kind:"tile",form:"eaves",wall,roof,style:"timber"});
    }
    const hall=(a,b,base,n)=>{
      const mid=Math.round((a+b)/2), y=base-Math.round((1.7*n+.44)*u);
      const taper=Math.round((b-a)*.13);
      block(a,b,y,base,wall,taper,1);
      for(let f=1;f<n;f++){
        const count=Math.max(1,Math.floor((b-a-2*taper)/u));
        for(let j=0;j<count;j++) slit(Math.round(a+taper+(b-a-2*taper)*(j+.5)/count),
          base-Math.round((1.7*f+1.25)*u),Math.round(.68*u),1,true);
      }
      beam(a+taper-1,y,b-taper+1,y+Math.round(.43*u),3,[136,44,28]);
      beam(a+taper-2,y-2,b-taper+2,y,4,[54,36,31]);
      for(const px of [a+taper,mid,b-taper-1]){
        beam(px,y-8,px+1,y-2,4,[245,178,47],"metal");
        beam(px-1,y-6,px+2,y-4,5,[255,197,59],"metal");
      }
      return entry(mid,base,wall);
    };
    hall(seat,right,ledge,storeys>2?3:2);
    const door=hall(left-3,left+Math.round(w*.48),gy,1);
    // Return flight on the outer face, clear of the lower doorway.
    for(let j=0;j<rise;j+=2){
      const px=m+Math.round((right-m)*j/rise);
      beam(px,ledge+j,px+5,ledge+j+2,6,[156,121,84]);
    }
    return {door,windows,landing:[seat,ledge-Math.round(2.2*u)]};
  }
  if(rg==="saltglass" || rg==="cinderveil"){
    const salt=rg==="saltglass", count=salt?1:Math.max(1,Math.round(w/(2.2*u)));
    let door;
    for(let j=0;j<count;j++){
      const a=left+Math.round(w*j/count), b=left+Math.round(w*(j+1)/count), m=Math.floor((a+b)/2);
      const cave=!salt && k(80+j)<.24;
      const n=salt?Math.min(storeys,2):cave?2:4+Math.floor(3*k(90+j));
      const y=gy-Math.round((1.7*n+.3)*u);
      const c=salt?wall:tint([[69,65,67],[87,79,76],[61,62,69]][j%3],.18);
      block(a,b,y,gy,c,cave?(b-a)*.20:salt?1:.65,cave?3:salt?4:1,cave);
      if(!salt && !cave){
        beam(a+1,y,b-1,y+2,3,[161,134,103],"stone");
        if(form==="domed" && j===0) {
          const r=Math.floor((b-a)*.39);
          L.material("metal",()=>PW.lathe(L,m,y-r,r+1,j=>[0,Math.sqrt(Math.max(0,r*r-(r-j)**2))],
            (px,py,z,nx,ny)=>L.hit(px,py,z,nx,ny,[61,129,116])));
        }
      }
      for(let f=1;f<n;f++){
        const bays=cave?1:Math.max(1,Math.floor((b-a-5)/7));
        for(let t=0;t<bays;t++) slit(Math.floor(a+3+(b-a-6)*(t+.5)/bays),
          gy-Math.round((1.7*f+1.16)*u),Math.round(.51*u),1,false);
      }
      door=entry(m,gy,c);
      if(!salt) L.panel("metal",3,()=>houseDetail(L,a,gy,b-a,rg,seed,{door},u,lights));
      if(salt){
        const tx=a+Math.round((b-a)*.31), r=Math.round(.68*u), h=y-Math.round((1.75+k(41))*u);
        if(form==="windtower" || k(43)>.57){
          block(tx-r,tx+r,h,y+3,c,0,2);
          for(let i=tx-r+2;i<tx+r-1;i+=3) beam(i,h+3,i+2,h+Math.round(1.22*u),-.5,[58,43,31],"stone");
          beam(tx-r-1,h,tx+r+1,h+2,3,c,"stone");
        }
        block(m+dw,b+3,gy-Math.round(.9*u),gy,c,0,2);
      }
    }
    return {door,windows};
  }
  const platform=rg==="glimmerfen" || rg==="deepwood" ||
    rg==="jadestep" && form==="fisher";
  const floor=gy;
  if(platform){
    gy-=Math.round(u*(rg==="deepwood"?2.6+k(28)*2:.55+k(28)));
    if(rg==="deepwood"){
      L.supportTree=Math.round((floor-gy+4*u)*1.46);
    }
    else for(let i=0;i<=3;i++) post(left+2+Math.round((w-4)*i/3),gy,floor,1);
    beam(left-3,gy,right+3,gy+3,4);
    for(let i=0;i<floor-gy;i+=2) beam(left-2,gy+i,left+3,gy+i+1,4);
    for(const dx of [-2,2]) post(left+dx,gy,floor,0);
  }
  if(rg==="mycelium"){
    const h=Math.round(u*(form==="burrow"?1.7:3.1)), r=Math.round(.32*w);
    L.material("fungus",()=>PW.lathe(L,cx,gy-h,h,j=>[0,r*(.76+.24*(2*j/h-1)**2)],
      (px,py,z,nx,ny)=>L.hit(px,py,z,nx,ny,wall)));
    if(form==="cap"){
      PW.fungus(L,cx,gy-h,0,w*.59,"dome",[178,83,101],wall,[245,211,161],seed,true,false);
      PW.shelfFungus(L,left+3,gy-4,Math.round(.22*w),seed);
    } else PW.roof(L,cx,gy-h,w>>1,Math.round(.68*u),[103,133,71],"thatch",seed);
    const door=Math.round(.42*u), windows=[];
    for(const side of [-1,1]){
      const wx=cx+side*Math.round(.54*r), wy=gy-Math.round(h*.72);
      L.material("lamp glass",()=>{
        for(let i=-2;i<=2;i++) for(let j=-2;j<=2;j++) if(i*i+j*j<=4) L.hit(wx+i,wy+j,r*.58,0,0,[246,188,111],"lamp");
      });
      windows.push([wx,wy]);
    }
    for(let i=-door;i<=door;i++) post(cx+i,gy-dh+door-Math.round(Math.sqrt(door*door-i*i)),gy,0);
    if(form==="cap"){
      for(let j=0;j<h;j+=3) beam(cx+r-3,gy-j,cx+r+2,gy-j+1,6);
      for(const i of [-3,1]) post(cx+r+i,gy-h,gy,0);
    }
    return {windows,door:[cx-door,2*door+1,dh],landing:form==="cap"?[cx+r,gy-h+3]:null};
  }
  const tall=rg==="reedwater" || rg==="tidewatch";
  if(tall && k(27)>.62) storeys+=1;
  const top=gy-Math.round(1.7*u*storeys);
  const annex=rg!=="jadestep" && w>3*u && k(11)<.54, side=k(12)<.5;
  const aw=annex?Math.round(w*(.27+.12*k(13))):0;
  const mainX=left+(annex && side?aw:0), mw=w-aw, mid=Math.round(mainX+mw/2);
  const flat=form==="flat" || form==="windtower";
  const local=form==="turf" || form==="gassho";
  const opts={seed,kind:local?"thatch":kind,style,form:local?"gable":form,unit:u,storeys,
    roof:form==="turf"?[102,126,70]:roof,roofH:local?Math.round(u*(form==="turf"?.85:2.6)):undefined,
    chimney:!flat && k(4)>.35,wall,timber:st.timber,ivy:st.ivy||0};
  if(rg==="jadestep"){
    opts.chimney=false;
    if(platform) Object.assign(opts,{style:"planks",wall:[124,76,48],form:"eaves"});
  }
  if(rg==="applewick"){
    opts.roofH=Math.round(Math.min(1.95*u,mw*.86));
    opts.style="timber";
  }
  if(form==="gassho") opts.style="timber";
  opts.gableEnd=opts.form==="gable" && (local || k(31)>.3);
  if(rg==="emberwood" && form==="gable")
    Object.assign(opts,{style:"plaster",wall:[226,220,202],chimney:false});
  if(form==="turf") Object.assign(opts,{style:"plaster",wall:[233,226,205],roofH:Math.round(1.36*u)});
  if(rg==="rustfield") opts.style="brick";
  if(rg==="emberwood" && form!=="gassho") opts.timber=[83,47,32];
  if(annex){
    const ax=side?left:left+mw;
    PW.house(L,ax,gy,aw,{...opts,seed:seed+53,storeys:Math.max(1,storeys-1),door:k(15)>.45,
      form:flat?"flat":rg==="emberwood"?"eaves":"gable",roofH:Math.round(.65*u),chimney:false});
  }
  const out=PW.house(L,mainX,gy,mw,opts);
  out.returnWall={opts,top,base:gy,rise:out.rise};
  if(platform) out.landing=[mid,gy];
  if((rg==="applewick" || rg==="greenmere") && mw>u*2.5 && k(22)>.27){
    if(rg==="applewick" && mw>3*u && form==="jetty"){
      const y=top-Math.round(1.34*u);
      beam(mid-3,y-2,mid+4,y+3,4,wall,"plaster");
      PW.windowAt(L,mid-1,y-1,3,3,wall);
      PW.roof(L,mid,y-2,4,4,roof||[142,78,54],kind,seed+51);
    }
    const count=mw>4*u?2:1;
    for(let j=0;j<count;j++){
      const cx=Math.round(mainX+(j+1)*mw/(count+1));
      const y=top-Math.round(.57*u);
      beam(cx-3,y-3,cx+4,y+2,3,wall,"plaster");
      PW.windowAt(L,cx-1,y-2,3,3,wall);
      PW.roof(L,cx,y-3,4,4,roof||[142,78,54],kind,seed+j);
    }
  }
  if(rg==="emberwood"){
    if(form==="eaves"){
      beam(mainX-3,gy-2,mainX+mw+3,gy,5);
      for(let i=0;i<=3;i++) post(mainX+Math.round(mw*i/3),gy-Math.round(1.65*u),gy,0);
      PW.roof(L,mid,gy-dh-1,Math.round(mw*.53)+2,4,roof,kind,seed+51,mw-3);
    }
    for(const [wx,wy] of out.windows){
      for(const dx of [-2,0,2]) post(wx+dx,wy-1,wy+4,0,[97,64,47]);
    }
  }
  if(rg==="applewick" && k(17)<.48){
    const tw=Math.round(.54*u), tx=side?mainX:mainX+mw, y=top-Math.round(.7*u);
    PW.masonry(L,tx-tw,y,tx+tw,gy,wall,{seed});
    PW.roof(L,tx,y,tw+2,tw*2,[151,72,48],"tile",seed);
    PW.windowAt(L,tx-1,y+2,3,4,wall);
  }
  if((platform || ["tidewatch","reedwater","emberwood"].includes(rg)) && (storeys>1 || platform)){
    const y=gy-(storeys>1?Math.round(u*1.7):0), high=Math.round(.48*u);
    for(let i=mainX;i<mainX+mw;i+=3) post(i,y-high,y,0);
    beam(mainX-1,y,mainX+mw+1,y+2,4);
    beam(mainX-1,y-high,mainX+mw+1,y-high+1,4);
  }
  if(rg==="rustfield" && k(16)<.48){
    const [dx,dw,dh]=out.door;
    beam(dx-4,gy-dh-4,dx+dw+4,gy-dh-1,4,[62,93,78]);
    PW.roof(L,dx+(dw>>1),gy-dh-4,dw+3,3,[91,126,108],"slate",seed,dw+3);
  }
  if(rg==="tidewatch" && form==="fisher"){
    beam(mid-1,top-3,mid+8,top-1,5);
    post(mid+6,top-1,top+Math.round(u),0);
  }
  if(rg==="reedwater") for(const px of [left-2,right+1]) post(px,gy-Math.round(.65*u),gy+2,1);
  if(rg==="frostspire" && form==="chalet") for(let i=2;i<mw;i+=6)
    beam(mainX+i,top-3,mainX+i+3,top-1,5,[102,99,98],"stone");
  if(rg==="greenmere" && k(25)<.38){
    beam(mainX-6,gy-dh-1,mainX+1,gy-dh+1,4);
    out.sign=[mainX-4,gy-dh+1];
    post(mainX-4,gy-dh,gy-dh+3,0);
  }
  out.floors=storeys;
  L.panel("wood",3,()=>houseDetail(L,mainX,gy,mw,rg,seed,out,u,lights));
  return out;
}
/* What stands out from a country's walls (houses' per-country details): each country's own small things at
 * the door and the windows, so a street is known up close as well as by its silhouette. Sized from a person there (u). */
function houseDetail(L, x, gy, w, rg, seed, out, u, fixtures) {
  const k = (n) => hash01(seed, 1380 + n), d = out.door; if (!d) return;
  const [dx, dw, dh] = d, s = Math.max(1, Math.round(u / 8));
  if (rg === "greenmere") {                                // a rose round the door, its flowers by the season's own colour
    for (let y = gy - dh - 2; y < gy; y++) { L.faced([-0.4, 0], () => L.px(dx - 1 - ((y >> 1) & 1), y, [70, 110, 60]));
      if ((y * 7 + seed) % 5 === 0) L.faced([-0.3, -0.3], () => L.px(dx - 2, y, [226, 110, 130])); }
    for (let xx = dx - 2; xx < dx + dw + 2; xx++) if ((xx + seed) % 3) L.faced([0, -0.6], () => L.px(xx, gy - dh - 2, [80, 120, 64]));
  } else if (rg === "applewick") {                         // a pear espaliered along the ground-floor wall, its arms in tiers
    const ex = dx + dw + 3; if (ex + 8 * s < x + w) { L.faced(FRONT, () => L.rect(ex + 4 * s, gy - 10 * s, ex + 4 * s + 1, gy, [110, 84, 60]));
      for (let r = 0; r < 3; r++) { const yy = gy - (3 + r * 3) * s; L.faced(FRONT, () => L.rect(ex, yy, ex + 8 * s + 1, yy + 1, [110, 84, 60]));
        for (let xx = ex; xx <= ex + 8 * s; xx += 2) L.faced([0.2, -0.4], () => L.px(xx, yy - 1, [100, 150, 70])); } }
  } else if (rg === "bramblemoor") {                       // a peat stack against the gable end, cut blocks in courses
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3 - (r > 1 ? 1 : 0); c++) L.facetRect(x + w + c * 3 * s, gy - (r + 1) * 2 * s, x + w + (c * 3 + 2) * s, gy - r * 2 * s, [96, 70, 52], 0.5, 1.1, 0.85);
  } else if (rg === "emberwood" || rg === "jadestep") {    // a paper lantern hung at the door, lit at dusk
    const lx = dx + dw + 1, ly = gy - dh - 1;
    L.material("lantern", () => L.faced(PW.cylAt(lx + 1, 1.5), () => L.rect(lx, ly, lx + 3, ly + 3 * s + 1, rg === "emberwood" ? [220, 70, 50] : [240, 230, 210], "lamp")));
  } else if (rg === "tidewatch") {                         // lobster pots stacked by the door, a cork float on the wall
    for (let p = 0; p < 2 + Math.floor(k(1) * 2); p++) { const px = dx - 4 * s - p * 3 * s, py = gy - (p % 2) * 3 * s;
      L.faced(PW.cylAt(px + 1.5 * s, 1.5 * s), () => L.rect(px, py - 3 * s, px + 3 * s, py, [140, 104, 70]));
      L.faced(FRONT, () => L.rect(px, py - 2 * s, px + 3 * s, py - 2 * s + 1, [100, 72, 50])); }
    L.faced(PW.cylAt(dx + dw + 2, 1), () => L.rect(dx + dw + 1, gy - dh, dx + dw + 3, gy - dh + 2, [220, 150, 60]));
  } else if (rg === "reedwater") {                         // the hoist beam under the gable, its hook (goods go up by rope)
    const top = gy - Math.round(1.7 * u * (out.floors || 3));
    if (top > gy - 200) { L.faced([0, -0.3], () => L.rect(x + (w >> 1) - 1, top, x + (w >> 1) + 1, top + 1, [90, 64, 48]));
      L.faced(FRONT, () => L.px(x + (w >> 1), top + 2, [60, 60, 66])); }
  } else if (rg === "frostspire") {                        // firewood stacked under the eaves along the wall, end grain out
    for (let r = 0; r < 4; r++) for (let xx = x + 1; xx < x + w - 1; xx += 2 * s) if (xx + 2 * s < dx || xx > dx + dw) L.facetRect(xx, gy - (r + 1) * 2 * s, xx + 2 * s, gy - r * 2 * s, (r + xx) % 3 ? [196, 150, 100] : [170, 124, 84], 0, 1.1, 0.85, 0);
  } else if (rg === "rustfield") {                         // a drainpipe down the corner, its hopper at the top
    L.faced(PW.cylAt(x + w - 1, 0.5), () => L.rect(x + w - 2, gy - Math.round(1.7 * u * out.floors) + 2, x + w - 1, gy, [96, 100, 110]));
  } else if (rg === "cinderveil") {                        // a crystal sconce each side of the door, its own amethyst light
    for (const sx of [dx - 2, dx + dw + 1]) L.material("lamp glass", () => L.faced([0, 0], () => L.rect(sx, gy - dh + 1, sx + 1, gy - dh + 3, [200, 160, 255], true)));
  }
}
/* What stands at a town's heart, tallest in it: a church tower; in Rustfield the works' old chimney stack, brick,
 * banded, ivy up its foot and a stork's nest on its top; in Cinderveil a basalt tower crowned with a great crystal. */
// At the hill inn the same civic building is visible on the approach.
PW.hillInn=(L,rg,fixtures=[])=>{
  const g=L.H-1, heart=TOWN_STYLE[rg].heart;
  if(heart) townHeart(L,74,g,8,217,{region:rg},fixtures,rg==="emberwood"?"square":heart);
  townHouse(L,12,g,53,2,rg,82,fixtures,false,.39);
  if(!heart) townHouse(L,57,g,38,1,rg,92,fixtures,false,-.64);
};
function townHeart(L, cx, g, u, seed, R, fixtures, kind) {
  const h = Math.round(u * (7 + hash01(seed, 1322) * 1.5));
  if (kind === "stack") {
    const w0 = Math.round(1.6 * u), w1 = Math.round(1.1 * u), top = g - Math.round(h * 1.25), col = [170, 90, 70];
    for (let y = top; y < g; y++) { const t = (y - top) / (g - top), hw = (w1 + (w0 - w1) * t) / 2;   // tapering, a cylinder
      L.faced(cylAt(cx, hw), () => PW.brick(L, cx - hw, y, cx + hw, y + 1, col, { seed })); }
    L.faced(cylAt(cx, w1 / 2 + 1), () => { for (const yb of [top + 2, top + Math.round(u * 0.6)]) L.rect(cx - w1 / 2 - 1, yb, cx + w1 / 2 + 1, yb + 2, ramp(col, 0.78)); });   // its cap and a band below
    PW.ivy(L, Math.round(cx - w0 / 2), g - Math.round(h * 0.45), Math.round(cx + w0 / 2), g, { seed: seed + 3 });
    nest(L, Math.round(cx), top, R, 1);
  } else if (kind === "crystal") {
    const w = Math.round(2 * u);
    PW.tower(L, cx, g, w, h, { seed, col: [118, 108, 140] });
    gemCluster(L, Math.round(cx), g - h - 4, Math.round(u * 2.6), "amethyst", seed, fixtures, { n: 3, bare: true });
  } else if (kind === "pagoda") {                       // tiers, each roof's eaves turned up, a finial (Emberwood, Jadestep)
    const tiers = 4 + (hash01(seed, 1360) > 0.5 ? 1 : 0), th = Math.round(h * 0.95 / tiers), plaster = !!TOWN_STYLE[R.region]?.styles.every((s) => s === "plaster"), roofC = plaster ? [60, 62, 70] : [120, 46, 40], wallC = plaster ? [236, 232, 222] : [150, 70, 50];   // (a whitewashed town's pagoda in dark tile, a timbered town's in red lacquer)
    for (let t = 0; t < tiers; t++) { const y = g - t * th, hw = Math.round(u * (1.1 - t * 0.14)), wy = y - th + 3;
      L.faced(FRONT, () => L.rect(cx - hw, wy, cx + hw, y, wallC)); for (let yy = wy; yy < y; yy++) L.facetPx(cx + hw - 1, yy, wallC, 0.7, 1.1, 0.8, 0);
      L.material("lamp glass", () => L.faced([0, 0], () => L.rect(cx - 1, wy + 1, cx + 1, y - 1, [255, 206, 120], true)));
      for (let r = 0; r < 3; r++) for (let dx = -hw - 4 + r; dx <= hw + 4 - r; dx++) L.facetPx(cx + dx, wy - r, roofC, dx > 0 ? 0.55 : -0.55, 1.16, 0.74, -0.6);
      for (const d of [-1, 1]) { L.facetPx(cx + d * (hw + 5), wy - 1, roofC, d * 0.55, 1.32, 0.74, -0.6); L.facetPx(cx + d * (hw + 6), wy - 2, roofC, d * 0.55, 1.32, 0.74, -0.6); } }
    L.faced(PW.cylAt(cx, 0.5), () => L.rect(cx, g - tiers * th - 6, cx + 1, g - tiers * th + 1, [190, 160, 90]));
  } else if (kind === "onion") {                        // a white church, its tower crowned with an onion dome (Frostspire)
    const w = Math.round(1.8 * u); PW.tower(L, cx, g, w, h, { seed, col: [226, 222, 214], roof: null });
    const r = Math.round(w * 0.75), base = g - h - 4;
    for (let yy = 0; yy < r * 2; yy++) { const t = yy / (r * 2), hw = Math.round(r * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (1 - t * 0.35));
      for (let dx = -hw; dx <= hw; dx++) L.facetPx(cx + dx, base - yy, [80, 120, 104], Math.max(-0.9, Math.min(0.9, dx / Math.max(1, hw))), 1.16, 0.74, -0.3); }
    L.faced(PW.cylAt(cx, 0.5), () => L.rect(cx, base - r * 2 - 5, cx + 1, base - r * 2 + 1, [210, 180, 90]));
  } else if (kind === "light") {                        // a lighthouse at the harbour's end (Tidewatch)
    for (let yy = 0; yy < h * 1.1; yy++) { const hw = u * (0.9 - 0.25 * yy / (h * 1.1)), band = Math.floor(yy / (u * 1.2)) % 2;
      L.faced(PW.cylAt(cx, hw), () => L.rect(cx - hw, g - yy - 1, cx + hw, g - yy, band ? [200, 64, 58] : [240, 238, 230])); }
    const ty = Math.round(g - h * 1.1); L.material("lantern", () => L.faced(FRONT, () => L.rect(cx - 3, ty - 4, cx + 4, ty, [255, 226, 150], "lamp"))); (L.beams || (L.beams = [])).push([cx, ty - 2, 7]); L.faced(ROOF_UP, () => L.rect(cx - 4, ty - 6, cx + 5, ty - 4, [60, 60, 66]));
  } else if (kind === "belfry") {                       // a tall brick tower, a stepped top and a clock (Reedwater)
    const w = Math.round(2 * u); PW.tower(L, cx, g, w, h, { seed, col: [150, 84, 64], roof: null });
    for (let k = 1; k <= 3; k++) PW.masonry(L, cx - w / 2 + k * 2, g - h - k * 3, cx + w / 2 - k * 2, g - h - (k - 1) * 3, [150, 84, 64], { seed: seed + k });
    L.faced(FRONT, () => { const cy = g - h + Math.round(u * 1.2), r = Math.max(2, Math.round(u * 0.35));
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) L.px(cx + dx, cy + dy, dx * dx + dy * dy > (r - 1) * (r - 1) ? [60, 50, 44] : [236, 230, 210]);
      L.px(cx, cy - 1, [40, 36, 34]); L.px(cx + 1, cy, [40, 36, 34]); });
  } else if (kind === "square") PW.tower(L, cx, g, Math.round(2.6 * u), Math.round(h * 0.8), { seed, col: [150, 146, 140] });   // a square stone tower, crenellated (Bramblemoor)
  else if (kind === "broach") PW.tower(L, cx, g, Math.round(2 * u), Math.round(h * 0.75), { seed, roof: [120, 96, 84], roofScale: 2.2 });   // a broach spire (Applewick)
  else PW.tower(L, cx, g, Math.round(2.2 * u), h, { seed, roof: [96, 100, 118] });
}
/* The far side's back row, in the near layer: rooftops and gables behind the front houses, now and then a tower. */

// Survey in person heights. x runs along the road, z away from it, h above
// the valley floor. Generate the entire settlement before clipping a chunk.
// The near layer holds the upper slopes. The ground layer owns the street.
const forestValley=(rg,cell)=>rg==="emberwood"&&hash01(cell,1568)<.46;
function settlement(rg,cell,radius) {
  const lots=[], rand=i=>hash01(cell+regionSalt(rg),1701+i);
  function plot(x,z,h,width,yaw,floors,kind="house"){
    if(Math.abs(x)+width/2>radius)return;
    lots.push({x,z,h,width,yaw,floors,kind,seed:cell*997+lots.length});
  }
  const heart=(x,h,kind=TOWN_STYLE[rg].heart)=>plot(x,16,h,4,0,1,kind);
  const hill=x=>Math.max(0,1-(x/radius)**2);
  switch(rg){
    case "greenmere":
      heart(0,1);
      for(const side of [-1,1])for(let i=0;i<7;i++){
        const x=side*(6+i*8+rand(i*side)*2);
        plot(x,14-8*Math.sin(i*.77),hill(x)*(1+rand(i)),4+rand(i),-side*(.3+.66*rand(i+8)),1+i%2);
      }
      break;
    case "applewick":
      heart(0,2);
      for(let i=-16;i<=16;i++){
        const a=i*.088, x=(radius-3)*Math.sin(a);
        const w=2*radius*Math.cos(a)*Math.sin(.044);
        if(w>2)plot(x,13*Math.cos(a),1.4, w,-a*.76,2+(i%3===0),Math.abs(i)===14?"square":"house");
      }
      break;
    case "reedwater":
      heart(0,1);
      for(let i=-20;i<=20;i++)if(i%7)plot(i*3,6,0,3,0,2+(i%4===0));
      break;
    case "emberwood":
      if(forestValley(rg,cell)){
        const wind=.28+.35*rand(32);
        heart(-17,4,"pagoda");
        for(let i=-4;i<=4;i++){
          const x=i*14+rand(i)*2;
          plot(x,6+rand(i)*3,0,5.6,wind,1);
          plot(x+6,12,1,3,wind,1);
        }
        break;
      }
      heart(0,7,"square");
      for(let j=0;j<2;j++)for(let i=-12;i<=12;i++){
        const x=(i+j*.5)*4.5;
        if(Math.abs(x)<2||Math.abs(x)>radius*(.82-.25*j))continue;
        plot(x,6+7*j+3*hill(x),(2+4*j)*hill(x),4.4,-Math.atan(x/22),2+j);
      }
      break;
    case "frostspire":
      heart(0,0);
      for(let i=-6;i<=6;i++)if(i){
        const x=i*9+rand(i)*2;
        plot(x,5+rand(15+i)*10,Math.abs(i)*(.7+rand(i)),5.7,.18*(rand(i)-.5),2);
      }
      break;
    case "bramblemoor":
      for(const x of [-39,-8,7,32])plot(x,5+rand(x)*8,rand(x),7,rand(x)-.5,1);
      break;
    case "cinderveil":
      heart(0,5);
      for(let i=-14;i<=14;i++)if(i){
        const x=i*3.5;
        plot(x,6+rand(i)*5,4*hill(x)+rand(i)*1.8,3.2,.6*Math.sin(i),3);
      }
      break;
    case "jadestep":
      heart(9,7);
      for(let j=0;j<2;j++)for(let i=-10;i<=10;i++){
        const x=i*5.3+j*2,a=x/13+j;
        if(i%5)plot(x,5+7*j+2*Math.sin(a),1+3.6*j+Math.sin(a),4.8,.38*Math.cos(a),2);
      }
      break;
    case "tidewatch":
      heart(-radius*.72,4);
      for(let j=0;j<2;j++)for(let i=-14;i<=14;i++){
        const x=(i+.5*j)*3.8;
        if(i%6)plot(x,5+6*j+5*hill(x),3.2*j+4*(1-hill(x)),3.4,-Math.atan(x/27),2);
      }
      break;
    case "rustfield":
      heart(0,0);
      for(let j=0;j<2;j++)for(let i=-12;i<=12;i++)if(i%5)plot(i*4.5,5+7*j,1+j*4,4.5,0,2);
      break;
    case "saltglass":
      for(let j=0;j<3;j++)for(let i=-6+j*2;i<=6-j*2;i++){
        const x=i*5+j;
        plot(x,5+j*5,2.4*j,5.1,.4*Math.sin(i+j),1+j);
      }
      break;
    case "skyreach":
      for(let j=0;j<4;j++)for(let i=-2;i<=2;i++)
        plot(i*10+j*3,5+4*j,3*j,4+j,.2*Math.cos(i),1+j);
      break;
    case "deepwood":
      for(let i=-4;i<=4;i++)plot(i*11,6+rand(i)*8,0,4+rand(i),rand(i)-.5,1);
      break;
    case "glimmerfen":
      for(let i=-5;i<=5;i++)for(let j=0;j<2;j++)
        plot(i*10+j*4,7+4*Math.sin(i+j*.5),0,3.4,.78*Math.cos(i+j*.5),1);
      break;
    case "mycelium":
      for(let i=-3;i<=3;i++)for(const j of [-1,0,1])
        plot(i*16+j*5,j?5:10,0,j?3:7,j*.55,1);
      break;
  }
  return lots.sort((a,b)=>b.z-a.z);
}
PW.settlement=settlement;
function townNear(L, ctx, R, lights) {
  if(TOWN_STYLE[ctx.region]?.isolated){
    const u=personAt(G0+2);
    for(const [x,i,a,b] of scatter(ctx,PW.soilOf(ctx.region)==="salt"?1100:570,ctx.seed+1521,128)){
      if(a<.4 || openAt(ctx,x)>.02 || townSpan(ctx.region,ctx.x0+x,ctx.seed)) continue;
      const w=Math.round(u*(2.9+1.5*b));
      // A compound shares a landing or yard. The orientation of the
      // second volume turns back towards the first, across that space.
      const seed=ctx.seed+i*7919, g=G0+2, l=Math.round(x-w/2);
      const first=townHouse(L,l,g,w,b>.7?2:1,ctx.region,seed,lights);
      const gap=Math.round(u*(1.3+2*b)), right=l+w+gap;
      if(a<.68 || openAt(ctx,right)>.02) continue;
      const next=townHouse(L,right,g,Math.round(w*.84),1,ctx.region,seed+139,lights,false,-first.yaw*.82);
      if(PW.soilOf(ctx.region)==="salt"){            // (no stream on the crust to bridge: a low wall joins the yards)
        PW.masonry(L,l+w-3,g-Math.round(.82*u),right+2,g,[193,152,108],{seed});
        continue;
      }
      if(!first.landing || !next.landing) continue;
      const [sx,sy]=first.landing, [ex,ey]=next.landing;
      const flags=PW.LAND[ctx.region].relief>=0.95, deck=PW.soilOf(ctx.region)==="fen";   // (a rope bridge hung with prayer flags on the heights; a boardwalk on the fen)
      const arch=deck?0:Math.min(6,(ex-sx)*.12);
      for(let px=sx;px<=ex;px++){
        const t=(px-sx)/(ex-sx), sag=4*arch*t*(1-t), row=sy+(ey-sy)*t+sag;
        const y=Math.round(row), slope=(ey-sy+4*arch*(1-2*t))/(ex-sx);
        const nx=slope/Math.hypot(1,slope);
        L.material("wood",()=>{
          L.hit(px,y,3,nx*.7,-.65,[116,80,52]);
          if(flags) return;
          L.hit(px,y+1,3,0,.45,[103,72,49]);
          L.hit(px,y-5,4,nx*.7,-.4,[159,128,81]);
          if((px-sx)%5===0) for(let j=y-4;j<=(deck?g:y);j++)
            L.hit(px,j,4,.45,0,[110,77,48]);
        });
        if(flags && (px-sx)%4===1){
          const c=[[148,47,39],[214,161,55],[55,93,132],[229,219,182]][(px-sx>>2)%4];
          L.hang(px,y,()=>L.material("cloth",()=>{
            for(let j=1;j<=4;j++) for(let k=0;k<3;k++)
              L.hit(px+k,y+j,4+(k%2)*.5,(k-1)*.45,.14,c);
          }),"cloth");
        }
      }
    }
  }
  const rg = ctx.region; if (!TOWN_STYLE[rg]) return;
  const inT = (x) => townSpan(rg, x + ctx.x0, ctx.seed);
  let t = null; for (let x = -40; x < L.W + 40 && !t; x += 8) t = inT(x);
  if (!t) return;
  const g = G0 + 2, in0 = (x) => { const q = inT(x); return !!q && q.e > 0.5 + 0.35 * hash01(Math.floor((x + ctx.x0) / 6), ctx.seed + 1326); };
  for (let x = 0; x < L.W; x++) if (in0(x)) L.clear(x, 0, 1, L.H);                 // the country gives way to the town (raggedly, at its ends)
  if (L.anim) L.anim = L.anim.filter((a) => !in0(a[1]));
  if (L.standers) L.standers = L.standers.filter((st) => !in0(st.ax));               // (and its trees stepped out on the verge)
  for (let j = lights.length - 1; j >= 0; j--) if (in0(lights[j][0])) lights.splice(j, 1);
  if (L.shafts) L.shafts = L.shafts.filter((s) => !in0(s[0]));
  const u=personAt(g), centre=(t.a+t.b)/2-ctx.x0;
  const plan=settlement(rg,t.c,(t.b-t.a)/2/u);
  const soil=rg==="saltglass"?[187,135,93]:rg==="cinderveil"?[78,70,81]:[139,128,116];
  const meadow=forestValley(rg,t.c)||["greenmere","frostspire","bramblemoor"].includes(rg);
  const landings=[];
  if(meadow){                                            // the meadow they are built up: one hillside, rising and falling from house to house
    const up=new Float32Array(L.W+2);
    for(const p of plan){ if(!(p.h>0))continue; const mid=centre+p.x*u, flat=p.width*u/2+u*.8, run=u*(3.5+p.h*1.7);
      for(let x=Math.max(0,Math.floor(mid-flat-run));x<=Math.min(L.W+1,mid+flat+run);x++){ const d=clamp((Math.abs(x-mid)-flat)/run,0,1); up[x]=Math.max(up[x],p.h*u*(1-d*d*(3-2*d))); } }
    L.material(R.snow?"snow":"grass",()=>{ for(let x=0;x<L.W;x++){ const h=Math.round(up[x]+(up[x]>2?(hash01((x+ctx.x0)>>1,ctx.seed+1351)-.5)*2:0)); if(h<1)continue; const s=(up[Math.min(L.W-1,x+3)]-up[Math.max(0,x-3)])/6;
      for(let y=g-h;y<=g;y++){ const q=fbm2((x+ctx.x0)/22,y/6,ctx.seed+1352,3); L.hit(x,y,0,-s*.5,-.62,ramp(R.grass,q>.6?1.1:q<.38?.86:1)); } } });
  }
  for(const p of plan){
    const left=Math.round(centre+(p.x-p.width/2)*u),right=Math.round(centre+(p.x+p.width/2)*u);
    if(left>L.W+150||right< -150)continue;
    const base=g-Math.round(p.h*u);
    if(base<g&&!meadow)PW.masonry(L,left-2,base,right+2,g+1,soil,{seed:p.seed});
    if(p.kind!=="house"){
      townHeart(L,(left+right)/2,base,u,p.seed,{...R,region:rg},lights,p.kind);
      continue;
    }
    const out=townHouse(L,left,base,right-left,p.floors,rg,p.seed,lights,false,p.yaw);
    if(out.landing)landings.push(out.landing);
  }
  // Connect neighbours along the bank, independent of drawing order.
  landings.sort((a,b)=>a[0]-b[0]);
  for(let k=1;k<landings.length;k++){
    const last=landings[k-1];
    if(landings[k][0]-last[0]<15*u){
      const [a,b]=last,[c,d]=landings[k];
      L.material("wood",()=>{
        for(let i=Math.min(a,c);i<Math.max(a,c);i++){
          const f=(i-a)/(c-a), y=Math.round(b+(d-b)*f+10*f*(1-f));
          L.hit(i,y,2,0,-.65,[139,94,59]);
          L.hit(i,y-5,2,0,-.35,[180,139,91]);
          if((i-a)%5===0)L.line(i,y-5,i,rg==="glimmerfen"?g:y,[96,64,48]);
        }
      });
    }

  }

}
/* The street, on the ground layer: paving, the front row of houses at the road's far edge (standing on the receding
 * ground, sized by their nearness), lamp posts, people at their doors, and on a festival day bunting and lanterns. */
/* Whether a town's paving lies at the ground layer's column u (its world x), row y: the street from where the town is a
 * little open (e 0.15 up), the pavements beside it from half (0.55), each edge ragged by place - the paving's own test
 * (townGround), and what "in a town" means where someone stands (events.js PW.inTown). */
function townPaved(rg, u, y, seed, q = undefined) {
  if (!TOWN_STYLE[rg] || TOWN_STYLE[rg].isolated) return false; const SW = PW.W;
  if (q === undefined) q = townSpan(rg, SW / 2 + (u - SW / 2) * PAR.near / PAR.ground, seed); if (!q) return false;
  const onRoad = y >= Math.round(H * 0.835) && y < Math.round(H * 0.925);
  if (forestValley(rg,q.c) || onRoad && TOWN_STYLE[rg].keepRoad) return false;
  const d=Math.abs(u-PW.W/2-((q.a+q.b)/2-PW.W/2)*PAR.ground/PAR.near);
  if(!onRoad && (rg==="bramblemoor"||rg==="frostspire"||rg==="greenmere"&&d<125))return false;
  return q.e >= (onRoad ? 0.15 : 0.55) + fbm2(u / 9, y / 4, seed + 1332, 2) * 0.35;
}
PW.townPaved = townPaved;
// Parcel widths, empty land and bearings at walking distance. Dimensions
// use the same person unit as the rear survey. A gap belongs to its left lot.
function frontage(rg,n,d,r){
  const edge=Math.abs(d), side=Math.sign(d);
  switch(rg){
    case "greenmere":return {w:4+r,g:3+4*r,lane:edge>9&&edge<20,open:edge<9,yaw:-side*Math.max(.1,1-edge/26),set:edge<24?6:2};
    case "applewick":return {w:3+r,g:n%6===5?5:.1,lane:n%6===5,open:edge<6,yaw:-d/80,set:Math.round(edge*.14)};
    case "reedwater":return {w:2.7,g:n%7===6?4:0,lane:n%7===6,yaw:0,set:15};
    case "bramblemoor":return {w:7,g:12+r*6,lane:false,yaw:r-.5,set:6};
    case "emberwood":return {w:4+r,g:2+3*r,lane:n%3===1,open:edge<6,yaw:-side*.53,set:Math.round(8*r)};
    case "jadestep":return {w:4+2*r,g:n%3===2?6:.6,lane:n%3===2,yaw:.24*Math.cos(d/9),set:14};
    case "tidewatch":return {w:2.7+r,g:n%4===3?4:.2,lane:n%4===3,open:edge<12,yaw:-Math.atan(d/44),set:Math.round(16-edge*.18)};
    case "cinderveil":return {w:2.6+r,g:n%4===1?3:.65,lane:n%4===1,open:edge<5,yaw:r*.66-.33,set:Math.round(5*r)};
    case "frostspire":return {w:5+r,g:6+6*r,lane:false,yaw:.18*r,set:Math.round(12*r)};
    case "rustfield":return {w:4,g:n%5===4?5:0,lane:n%5===4,yaw:0,set:2};
  }
}
// At the near-ground seam the same metre projects to 0.55 of its
// road width. Route back to the nearest doorway on the downhill side
// of the first occupied terrace. Never run diagonally through a quay.
function laneEnd(plan,mouth){
  let best, cost=Infinity;
  for(const p of plan){
    const d=Math.abs(p.x-mouth)+.28*p.z+.35*p.h;
    if(d<cost){best=p;cost=d;}
  }
  return best;
}
PW.laneEnd=laneEnd;
function townGround(L, ctx, R, lights) {
  if(TOWN_STYLE[ctx.region]?.isolated) return;
  const rg = ctx.region; if (!TOWN_STYLE[rg]) return;
  const SW = PW.W, toN = (u) => SW / 2 + (u - SW / 2) * PAR.near / PAR.ground, toG = (un) => SW / 2 + (un - SW / 2) * PAR.ground / PAR.near;
  const inT = (x) => townSpan(rg, toN(x + ctx.x0), ctx.seed);
  let t = null; for (let x = -60; x < L.W + 60 && !t; x += 8) t = inT(x);
  if (!t) return;
  if (L.standers) L.standers = L.standers.filter((st) => { const q = inT(st.x + st.w / 2); return !q || q.e < 0.5; });   // no country things in the built-up street
  if (L.anim) L.anim = L.anim.filter((a) => !inT(a[1]));
  if (L.lake) for (let x = 0; x < L.W; x++) if (inT(x)) { L.lake[x * 2] = 0; L.lake[x * 2 + 1] = 0; }
  const p0 = Math.round(H * 0.835), p1 = Math.round(H * 0.925), stone = R.snow ? [196, 200, 212] : [150, 142, 132], road = R.snow ? [180, 184, 196] : [126, 118, 110];
  L.material("stone", () => L.faced([0, -0.97], () => { for (let x = 0; x < L.W; x++) {   // the paving, facing the sky: setts on the pavements, flagstones on the street, taking
    const q = inT(x); if (!q) continue;                 // over from the country raggedly at the town's ends (the street first)
    const wx = x + ctx.x0;
    for (let y = G0; y < H; y++) {
      const onRoad = y >= p0 && y < p1;
      if (!townPaved(rg, wx, y, ctx.seed, q)) continue;   // (the old line runs on down the street between the pavements: keepRoad)
      const e = crackle(wx * (onRoad ? 0.7 : 1.2), y * (onRoad ? 1 : 1.6), ctx.seed + (onRoad ? 1330 : 1331)), base = onRoad ? road : stone;
      const worn = fbm2(wx / 7, y / 2.5, ctx.seed + 1332, 2) - 0.5, k = 0.9 + Math.round(e.v * 5) * 0.045 + Math.round(worn * 5) * 0.045;   // each stone its own shade, worn smoother and paler in places
      const c = e.edge < 0.8 ? mul(base, 0.8 + worn * 0.2) : ramp(base, e.edge < 1.6 && e.above ? k + 0.09 : k);   // (the joints full of grit, some all but closed)
      L.set(y * L.W + x, ...C(c));
    }
  } }));
  const ga = G0 + 2, gf = PW.FEET_Y, scaleAt = (y) => (PAR.near + (PAR.ground - PAR.near) * (y - ga) / (gf - ga)) / PAR.ground, grow = (y) => scaleAt(y) / scaleAt(ga);
  const foot = p0 - 2, gk = grow(foot), u = personAt(foot), lo = toG(t.a), hi = toG(t.b);
  // Cut the far bank before drawing bridge decks and the quay. Register
  // each open interval with the live lake surface and reflection pass.
  const middle=(lo+hi)/2;
  if(["greenmere","reedwater","jadestep"].includes(rg)){   // (not tidewatch: its sea lies behind - a basin here would be a second water mirroring it)
    L.lake ||= new Int16Array(2*L.W);
    for(let x=0;x<L.W;x++){
      const dx=x+ctx.x0-middle,q=inT(x);
      if(!q||q.e<.62)continue;
      const width=rg==="greenmere"?9*Math.sqrt(Math.max(0,1-((dx+33)/50)**2)):
        rg==="tidewatch"?6+11*Math.max(0,1-(dx/210)**2):rg==="jadestep"?10+2*Math.cos(dx/50):10;
      if(width<2)continue;
      const bottom=p0-4, top=bottom-Math.round(width);
      L.clear(x,top,1,bottom-top);
      L.lake[2*x]=top;L.lake[2*x+1]=bottom;
      if(rg!=="greenmere")L.material("stone",()=>L.hit(x,bottom,1,0,-.65,ramp(stone,.86+.13*hash01(Math.floor(dx/7),3))));
    }
  }
  if(rg==="applewick"){
    // The wall turns back at either end of the spur. Gate towers
    // stand on the far jamb, leaving the road clear under the arch.
    for(const side of [-1,1]){
      const x=Math.round(middle+side*((hi-lo)/2-300)-ctx.x0);
      if(x< -100||x>L.W+100)continue;
      const y=p0-2;
      L.stand(y,S=>{
        PW.masonry(S,x-17,y-34,x+18,y,[151,125,104],{seed:t.c});
        PW.tower(S,x,y,27,69,{seed:t.c+side,col:[164,131,111],roof:[137,62,44]});
      },x);
    }
  }
  if(rg==="greenmere"&&R.fol){
    const x=Math.round(middle+57-ctx.x0);
    if(x> -120&&x<L.W+120)L.stand(ga+5,S=>genTree(S,x,ga+5,t.c+1352,R.fol,1,ctx.season,{kind:"oak",size:1.1,snow:!!R.snow}),x);
  }
  const roadUnit=personAt(gf),survey=settlement(rg,t.c,(hi-lo)/2/roadUnit);
  let wx = lo + 20, n = 0, prev = null;
  while (wx < hi - 20) {                                // the front row, right at the street's far edge
    const seed=t.c*1999+n, d=(wx-(lo+hi)/2)/u;
    const lot=forestValley(rg,t.c)?
      {w:5.6,g:8+6*hash01(seed,1340),yaw:survey.find(p=>p.kind==="house").yaw,set:7}:
      frontage(rg,n,d,hash01(seed,1340));
    const w=Math.round(u*lot.w),gap=Math.round(u*lot.g),x=Math.round(wx-ctx.x0);
    const cross=lot.lane,square=Math.abs(d)<14;
    const q=townSpan(rg,toN(wx+w/2),ctx.seed);
    const built=q&&!lot.open&&hash01(seed,1348)<q.e*1.1;
    if(x> -360&&x<L.W+240&&built){
      const sr=hash01(seed,1342),storeys=rg==="rustfield"?2:sr<.52?1:2;
      const foot=p0-2-lot.set,u0=personAt(foot),yaw=lot.yaw;
      const span=rg==="reedwater"||rg==="rustfield"?w:Math.round(w*u0/u);
      L.stand(foot, (S) => { townHouse(S, x, foot, span, storeys, rg, seed, lights,rg==="jadestep"||rg==="tidewatch",yaw);
        for (let n = 0; n < 2; n++) if (hash01(seed + n * 31, 1343) > (n ? 0.75 : 0.35)) PW.townsperson(S, Math.round(x + w * ((n ? 0.62 : 0.12) + hash01(seed + n * 31, 1344) * 0.28)), foot, { h: u0, region: rg, seed: (seed + n * 31) % 9973, flip: n ? hash01(seed, 1345) > 0.25 : hash01(seed, 1345) > 0.75, sit: hash01(seed + n, 1346) > 0.88 }); }, x);   // (one or two of its people before the door)
      if(cross){
        // Leave a cross street between blocks. Its mouth widens into
        // a market square in the central block. Setts run along the lane.
        const mouth=wx+w+gap/2, start=mouth-ctx.x0;
        const end=laneEnd(survey,(mouth-middle)/roadUnit);
        const delta=middle+end.x*roadUnit-mouth;
        const straight=rg==="rustfield"||rg==="reedwater"||rg==="jadestep"||rg==="tidewatch";
        const bend=straight?0:clamp(-delta/(p0-ga),-1.3,1.3);
        const axis=y=>start-(p0-y)*bend;
        // Across the far pavement the lane turns to meet the doorstep.
        // On a slope that last flight is cut into the retaining course.
        const landing=Math.round(axis(ga)),door=Math.round(start+delta);
        const steps=Math.round(end.h*personAt(ga));
        for(let i=Math.max(0,Math.min(landing,door));i<=Math.min(L.W-1,Math.max(landing,door));i++)
          for(let y=ga;y<ga+3;y++)L.material("stone",()=>L.hit(i,y,1,0,-.78,ramp(road,y===ga?.8:1)));
        if(steps && door>=-12 && door<L.W+12)L.stand(ga,S=>S.material("stone",()=>{
          for(let j=0;j<=steps;j++)for(let k=-6;k<=6;k++)
            S.hit(door+k,ga-j,1-j*.15,0,j%3?0:-.82,ramp(stone,j%3?.77:1.06));
        }),door);
        // Uphill plots face the cross street. Leave the lower square open.
        for(const side of (Math.abs(bend)>.28?[-1,1]:[])){
          const y=ga+Math.round((foot-ga)*(side*bend>0?.54:.23));
          const width=Math.round(personAt(y)*2.8);
          const a=Math.round(axis(y)+side*personAt(y)*(square?2:1.24)-(side<0?width:0));
          L.stand(y,S=>townHouse(S,a,y,width,1+(side*bend<0),rg,seed+side*771,lights,false,
            (Math.sign(bend)||side)*(1.22-.23*Math.abs(bend))),a);
        }
        for(let y=G0;y<p0;y++){
          const r=personAt(y)/u, center=axis(y);
          const half=gap*r*(square?.44:.23);
          for(let a=Math.max(0,Math.ceil(center-half));a<Math.min(L.W,center+half);a++){
            if(L.lake?.[2*a+1] && y>=L.lake[2*a] && y<L.lake[2*a+1]){
              L.material("wood",()=>L.hit(a,y,1,0,-.81,ramp([151,110,67],y%3?.98:.7)));
              continue;
            }
            const dx=(a-center)/r, seam=posmod(Math.floor(dx)+2*(y>>1),6)===0;
            L.material("stone",()=>L.hit(a,y,seam?-.5:0,seam?.3:0,-.91,ramp(road,seam?.74:1+.12*hash01(Math.floor(dx/6),y>>1))));
          }
        }
      }
      else if (gap > 3 * u && R.fol && rg !== "cinderveil") { const tx = x + w + Math.round(gap * (0.35 + hash01(seed, 1351) * 0.3)), tf = foot - 3;   // a tree in a garden, set back from the fronts (in their row, its shadow would be laid on them as the lamps' was)
        L.stand(foot,S=>PW.masonry(S,x+w,foot-Math.round(u*.48),x+w+gap,foot,stone,{seed}),x+w);
        L.stand(tf, (S) => genTree(S, tx, tf, seed * 7 + 1352, R.fol, 1, R.snow ? "winter" : ctx.season, { kind: ["oak", "bushy", "birch"][Math.floor(hash01(seed, 1353) * 3)], size: 0.7 + hash01(seed, 1354) * 0.4, snow: !!R.snow, blossom: R.blossom }), tx); }
      else if (gap > 1 && hash01(seed, 1347) > 0.3) {          // a lamp post in the gap
        // a street lamp, about four metres, at the kerb: in front of the house fronts, not in their plane (stood on their row,
        // its shadow would lie on the wall beside it as a dark pole up to the eaves)
        const lx = x + w + Math.round(gap / 2), lf = p0, ph = Math.round(2.3 * personAt(lf));
        const lamp = TOWN_STYLE[rg].lamp || [255, 214, 140];   // (its glass: Cinderveil's lamps are crystals)
        L.stand(lf, (S) => { S.material("metal", () => S.faced(cylAt(lx + 0.5, 0.5), () => S.rect(lx, lf - ph, lx + 1, lf + 1, [52, 48, 50])));
          S.material("lantern", () => S.faced(cylAt(lx + 0.5, 1.5), () => S.rect(lx - 1, lf - ph - 3, lx + 2, lf - ph, lamp, "lamp")));
          S.faced(GROUND_UP, () => S.rect(lx - 1, lf - ph - 4, lx + 2, lf - ph - 3, [52, 48, 50])); }, lx);
      }
      if (t.fest && prev !== null && x-prev<9*u) {                      // a festival: bunting from house to house, lanterns among it
        const y0 = foot - Math.round(1.9 * u), xa = prev, xb = x + Math.round(w / 2);   // along the fronts at the first floor, house to house
        L.stand(foot, (S) => S.faced([0, 0], () => { for (let xx = xa; xx <= xb; xx++) { const u = (xx - xa) / Math.max(1, xb - xa), y = Math.round(y0 + Math.sin(u * Math.PI) * 4 * gk);
          S.px(xx, y, [90, 80, 70]);
          if ((xx - xa) % 4 === 1) { const fc = [[220, 70, 60], [240, 200, 80], [80, 140, 200], [240, 240, 230]][((xx - xa) >> 2) % 4];
            S.hang(xx, y + 1, () => { S.px(xx, y + 1, fc); S.px(xx + 1, y + 1, fc); S.px(xx, y + 2, fc); }, "cloth");   // each pennant swings on the line
}
          if ((xx - xa) % 11 === 6) S.material("lantern", () => S.rect(xx, y + 1, xx + 2, y + 4, [255, 170, 110], "lamp")); } }), xa);   // (bunting hangs facing the street)
      }
    }
    prev = built ? x + Math.round(w / 2) : null; wx += w + gap; n++;
  }
}

/* The beach, on the ground layer: the sea comes up to a shore of sand across the verge (left open: the engine's sea
 * plane shows through), wet sand at the waterline, the road a firmer track along the dry sand, a little driftwood and
 * shells. The shoreline wanders and comes nearer at the beach's middle. */
function beachGround(L, ctx, R) {
  const rg = ctx.region; if (!PW.beachOf(rg)) return;
  const SW = PW.W, toN = (u) => SW / 2 + (u - SW / 2) * PAR.near / PAR.ground, inB = (x) => beachSpan(rg, toN(x + ctx.x0), ctx.seed);
  let any = false; for (let x = -40; x < L.W + 40 && !any; x += 8) any = !!inB(x);
  if (!any) return;
  if (L.standers) L.standers = L.standers.filter((st) => { const q = inB(st.x + st.w / 2); return !q || q.e < 0.3; });
  if (L.anim) L.anim = L.anim.filter((a) => !inB(a[1]));
  if (L.lake) for (let x = 0; x < L.W; x++) if (inB(x)) { L.lake[x * 2] = 0; L.lake[x * 2 + 1] = 0; }
  const p0 = Math.round(H * 0.835), p1 = Math.round(H * 0.925), sand = R.snow ? [214, 214, 222] : [226, 206, 160], wet = mul(sand, 0.76), track = mul(sand, 0.9);
  L.material("wet sand", () => { for (let x = 0; x < L.W; x++) {   // (the sea's: snow does not lie on it - materials.js)
    const q = inB(x); if (!q) continue;
    const wx = x + ctx.x0, shore = Math.round(beachShore(rg, wx, ctx.seed));                     // the waterline (beachShore)
    // where the shore opens and closes (q.e easing in over the headland) the sand comes in from the near rows first and
    // the land's own ground holds on above it, their meeting ragged: a beach curving in, not a column cut straight down
    // the picture 
    const reach = q.e >= 1 ? -1 : 1 - q.e * 1.25;
    for (let y = G0 - 4; y < H; y++) {
      const i = y * L.W + x;
      if (reach >= 0 && (y - G0) / (H - G0) < reach + (fbm2(wx / 14, y / 4, ctx.seed + 1515, 2) - 0.5) * 0.25) continue;   // (still the land's)
      if (y < shore) { L.clear(x, y, 1, 1); continue; }                                           // the sea's (the engine draws it)
      const r = fbm2(wx / 40, y / 3, ctx.seed + 1511, 2), ripple = (y + Math.round(wx / 23)) % 4 === 0;
      let c = y < shore + 3 ? wet : y >= p0 && y < p1 ? (r > 0.6 ? mul(track, 0.95) : track) : (ripple && r > 0.5 ? mul(sand, 0.94) : r > 0.66 ? ramp(sand, 1.05) : sand);
      if (hash2(wx, y, ctx.seed + 1512) > 0.996) c = [240, 232, 220];                             // a shell
      L.set(i, ...C(c));
    }
    if (hash01(Math.floor(wx / 90), ctx.seed + 1513) > 0.8 && posmod(wx, 90) < 14) {               // driftwood, bleached
      const y = shore + 6 + Math.round(hash01(Math.floor(wx / 90), ctx.seed + 1514) * 8);
      L.set(y * L.W + x, ...C([196, 182, 160])); L.set((y + 1) * L.W + x, ...C([150, 136, 116]));
    }
  } });
}

/* A railway signal by the old line: an iron post, a ladder of rungs up it, the arm (red, a white band) on its right,
 * the lamp case on its left with a lens lit after dusk; ivy up its foot. */
function signalPost(L, x, g, seed, lights, snowy) {
  const h = 40, iron = [64, 60, 66], red = hash01(seed, 521) > 0.4, lens = red ? [255, 96, 70] : [130, 255, 170];
  L.material("rust", () => {
    L.faced(cylAt(x + 1, 1), () => L.rect(x, g - h, x + 2, g, iron));
    L.faced(FRONT, () => { for (let y = g - h + 6; y < g - 2; y += 4) L.px(x + 2, y, ramp(iron, 1.2));   // the rungs
      L.rect(x + 2, g - h + 2, x + 11, g - h + 4, [186, 56, 48]); L.rect(x + 8, g - h + 2, x + 9, g - h + 4, [236, 230, 220]);   // the arm, banded
      L.rect(x - 3, g - h + 2, x, g - h + 7, [40, 38, 42]); });                                             // the lamp case
    L.faced(UPF, () => L.rect(x - 1, g - h - 1, x + 3, g - h, ramp(iron, 1.15)));                          // its cap
  });
  L.material("lantern", () => L.faced(FRONT, () => L.rect(x - 2, g - h + 3, x, g - h + 5, lens, "lamp")));
  if (!snowy) L.faced(FRONT, () => { for (let y = g - 12; y < g; y++) if (hash01(seed * 7 + y, 522) > 0.35) L.px(x + (y % 3 === 0 ? -1 : 2), y, [62, 108, 52]); });   // ivy up its foot
  else L.faced(UPF, () => L.rect(x + 2, g - h + 1, x + 11, g - h + 2, [232, 238, 248]));                   // snow along the arm
}
/* Ponds' banks by country: the kinds a stretch of shore can be, and the stone of the country. */
function pondJetty(L, x, lt, lb, seed) {
  const wood = [124, 92, 64], len = Math.max(4, Math.round((lb - lt) * (0.55 + hash01(seed, 514) * 0.25)));
  L.material("stone", () => {
    for (let k = 0; k < len; k++) { const y = lb - k, hw = Math.round(4 - 1.5 * k / len), c = k % 2 ? ramp(wood, 0.92) : wood;   // a board, nailed at both ends
      L.faced([0, -0.8], () => { for (let xx = x - hw; xx <= x + hw; xx++) L.px(xx, y, c); L.px(x - hw, y, ramp(wood, 0.8)); L.px(x + hw, y, ramp(wood, 1.12)); }); }
    const ye = lb - len + 1, hwe = Math.round(4 - 1.5 * (len - 1) / len);
    L.faced([0, 0], () => { for (const px of [x - hwe, x + hwe]) { L.px(px, ye + 1, ramp(wood, 0.6)); L.px(px, ye + 2, ramp(wood, 0.55)); } });   // its end posts going down
    L.faced([0, 0.3], () => { for (let xx = x - 4; xx <= x + 4; xx++) L.px(xx, lb + 1, ramp(wood, 0.62)); });   // the near edge, in its own shade
  });
}
function pondBoathouse(L, x, lt, seed, snowy) {
  const w = 14, h = 8, gy = lt, wall = [150, 116, 84];
  PW.planks(L, x - w / 2, gy - h, x + w / 2, gy, wall);
  L.faced([0, 0], () => { for (let y = gy - 5; y < gy; y++) for (let xx = x - 3; xx <= x + 3; xx++) if (Math.hypot((xx - x) / 3.5, Math.max(0, gy - 4 - y) / 2) <= 1) L.px(xx, y, [40, 34, 32]); });   // the boat door, open on the water
  PW.roof(L, x, gy - h, w / 2 + 2, 6, snowy ? [226, 230, 238] : [106, 80, 62], "shingle", seed);
}
/* ---------------------------------------------------------------- the Deepwood */
/* A band of canopy across the whole piece, seen from below: leaf masses on a jittered grid between y0 and y1, with
 * gaps where the sky shows through (noise along the way decides them, so they are there each time you pass). The
 * further the band, the lower it hangs (a ceiling recedes toward the horizon). In the near layer each gap is listed
 * (list, as [x, y]): the sun comes down through it (engine.shafts). */
function canopyBand(L, ctx, y0, y1, step, rad, cols, gap, sd, list, glade = null) {
  const open = (wx) => fbm1(wx / (step * 4.5), sd + 2, 2) < gap || (glade && glade(wx));
  // the ceiling itself first: one dark mass of leaves seen from below, down to a ragged edge (not
  // rows of round bundles stacked into the sky like bubbles); the bundles then only
  // along its lower edge, the clumps hanging from it; thinning toward a gap so the gap's edge is leaves, not a cut
  const bandY = (wx) => y0 + (y1 - y0) * (0.5 + 0.22 * fbm1(wx / (step * 2.3), sd + 5, 3)), dark = ramp(cols[0], 0.62);
  for (let x = 0; x < L.W; x++) { const wx = x + ctx.x0; if (open(wx)) continue;
    const near = open(wx - step * 0.8) || open(wx + step * 0.8) ? 0.45 : open(wx - step * 1.6) || open(wx + step * 1.6) ? 0.75 : 1, e = Math.round(y0 + (bandY(wx) - y0) * near);
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(L.H, e); y++) L.faced([0, 0.7], () => L.px(x, y, fbm2(wx / 6, y / 4, sd + 6, 2) > 0.66 ? ramp(cols[0], 0.8) : dark)); }
  for (let gx = Math.floor((ctx.x0 - 40) / step) * step; gx < ctx.x0 + L.W + 40; gx += step) {
    if (open(gx)) { if (list && !open(gx - step) && gx - ctx.x0 >= 0 && gx - ctx.x0 < L.W) { let e = gx; while (open(e + step) && e < gx + step * 8) e += step;
        list.push([Math.round((gx + e) / 2 - ctx.x0), Math.round(y1 * 0.8), e - gx + step]); } continue; }
    const bY = bandY(gx);
    for (let gy = bY - step * 0.7; gy <= Math.min(y1, bY + step * 1.1); gy += step * 0.7) {   // (a fringe along its edge, not columns hanging into the air)
      const i = gx * 7 + Math.round(gy) * 131, x = gx - ctx.x0 + (hash01(i, sd) - 0.5) * step * 0.8, y = gy + (hash01(i, sd + 1) - 0.5) * step * 0.5;
      const r = rad * (0.7 + 0.5 * hash01(i, sd + 3)) * (0.8 + 0.4 * (gy - y0) / Math.max(1, y1 - y0));
      PW.leafBundle(L, x, y, r, r * 0.8, ramp(cols[posmod(i, cols.length)], 0.78 + 0.3 * hash01(i, sd + 4)), { seed: i });
    }
  }
  // its underside, for what hangs from it or rises into it: the row (in the layer) a thing at wx meets the leaves, inside
  // the fringe's bundles, or null where the band is open (sky above: nothing to hang from, and a trunk there needs its own crown)
  return (wx) => { const gx = Math.round(wx / step) * step; return open(gx) || open(wx) ? null : Math.min(y1, bandY(gx) + step * 0.5); };
}
/* An old trunk: a cylinder (limb) from its foot to where the canopy takes it, wider at the foot, leaning a little,
 * furrowed (the furrows keep the cylinder's facing, so they are lit by the same rule), with buttress roots flaring
 * at the foot, moss on its lower bark and now and then a shelf fungus. */
function forestTrunk(L, x, gy, top, w, bark, i, o = {}) {
  const lean = (hash01(i, 41) - 0.5) * Math.min(12, w * 0.6), mid = gy - (gy - top) * 0.3, xm = x + lean * 0.3;
  PW.limb(L, x, gy, xm, mid, w * 1.15, bark, 1);
  // (o.cut, a trunk standing on the ground in a picture of its own: it goes into the ground at its foot - the limb's rounded end hung below it, a pale half-oval under every trunk on
  // the road's edge)
  if (o.cut) for (let yy = Math.floor(gy) + 1; yy <= gy + w; yy++) for (let xx = Math.floor(x - w); xx <= Math.ceil(x + w); xx++) L.clear(xx, yy, 1, 1);
  if (o.fork) {                                         // o.fork: a row where it parts into two limbs, each leaning out its own way
    const fy = o.fork, fx = x + lean * (gy - fy) / Math.max(1, gy - top), sp = w * (0.9 + hash01(i, 46) * 0.8);
    PW.limb(L, xm, mid + 1, fx, fy, w, bark, 1);
    PW.limb(L, fx, fy + 1, fx - sp, top, w * 0.66, bark, 1); PW.limb(L, fx, fy + 1, fx + sp * (0.6 + hash01(i, 47) * 0.6), top, w * 0.6, bark, 1);
  } else PW.limb(L, xm, mid + 1, x + lean, top, w, bark, 1);
  if (o.roots && w >= 4) {                              // the foot flares smoothly and parts into root lobes; still a cylinder
    const fh = Math.round(w * 1.1), fl = w * (0.6 + hash01(i, 42) * 0.5), ph = hash01(i, 39);
    for (let dy = 0; dy < fh; dy++) {
      const t = (dy + 1) / fh, yy = gy - fh + dy + 1, hw = w * 0.575 + fl * t * t;
      for (let xx = Math.floor(x - hw); xx <= Math.ceil(x + hw); xx++) {
        const u = (xx + 0.5 - x) / hw; if (Math.abs(u) > 1) continue;
        if (t > 0.45 && Math.abs(u) > 0.3 && Math.abs((((u + 1) * 2.2 + ph) % 1) - 0.5) < 0.16 * (t - 0.3)) continue;   // between the lobes
        // (a flare turns up toward the sky as it widens to the ground - a surface of revolution's facing tilts by its own slope,
        // d hw / dy = 2 fl t / fh - so it is lit as one surface with the trunk above and the ground below; faced only across,
        // it stayed as dark as the trunk's sides down to a hard edge on the lit ground - pancakes)
        const sl = 2 * fl * t / fh, up = sl / Math.sqrt(1 + sl * sl), ac = Math.sqrt(1 - up * up);
        L.limbPx(xx, yy, bark, Math.max(-0.95, Math.min(0.95, u * 0.9 * ac)), -Math.min(0.9, up * Math.sqrt(1 - u * u * 0.5)));
      }
    }
  }
  if (w >= 4) for (let k = 0; k < (gy - top) * w / 14; k++) {                         // furrows in the bark
    const t = hash01(i * 23 + k, 49), yy = Math.round(gy - t * (gy - top)), cx = x + lean * t * (t < 0.7 ? 0.43 : 1), hw = (t < 0.7 ? w * 1.15 : w) / 2;
    const u = (hash01(i * 29 + k, 50) - 0.5) * 1.6, xx = Math.round(cx + u * hw * 0.8), len = 2 + Math.round(hash01(i * 31 + k, 51) * 4);
    for (let r = 0; r < len; r++) L.limbPx(xx, yy - r, mul(bark, 0.72), Math.max(-0.95, Math.min(0.95, u * 0.9)), 0, w >= 4 ? 7 : 6);
  }
  const round = (xx, yy) => { const t = clamp((gy - yy) / Math.max(1, gy - top), 0, 1), cx = x + lean * t * (t < 0.7 ? 0.43 : 1), hw = (t < 0.7 ? w * 1.15 : w) / 2;   // the trunk's own round, for what grows on it
    return [clamp((xx + 0.5 - cx) / Math.max(0.5, hw), -1, 1) * 0.9, 0]; };
  L.faced(round, () => {
  if (o.moss) for (let k = 0; k < w * 3; k++) {
    const yy = Math.round(gy - hash01(i * 17 + k, 43) * (gy - top) * 0.4), xx = Math.round(x + (hash01(i * 19 + k, 44) - 0.5) * w * 0.9);
    if (hash01(i + k, 45) > 0.4) L.rect(xx, yy, xx + 2, yy + 1, o.moss);
  }
  if (o.glow) for (let k = 0; k < w; k++) if (hash01(i * 37 + k, 59) > 0.55) {            // moss that glows faintly (a third its own light)
    const yy = Math.round(gy - hash01(i * 41 + k, 60) * (gy - top) * 0.25), xx = Math.round(x + (hash01(i * 43 + k, 61) - 0.5) * w * 0.9);
    L.material("glowcap", () => L.px(xx, yy, [140, 232, 176], true));
  }
  });
  // a glowing vine (foxfire: the fungus in an old vine's bark) climbing some trunks, round them as they rise - a dark stem,
  // its nodes its own pale blue-green light, seen by that alone. The Deepwood by night
  // is dark past one's lantern, and these are its texture (bioluminescent vines)
  if (o.glow && w >= 6 && hash01(i, 62) > 0.45) {
    const h0 = gy - Math.round(w * 0.6), h1 = Math.round(gy - (gy - top) * (0.45 + hash01(i, 63) * 0.4)), ph = hash01(i, 64) * 6.28, turns = 0.6 + hash01(i, 65) * 0.8;
    for (let yy = h0, n = 0; yy > h1; yy--, n++) {
      const t = (gy - yy) / Math.max(1, gy - top), cx = x + lean * t * (t < 0.7 ? 0.43 : 1), hw = (t < 0.7 ? w * 1.15 : w) / 2;
      const a = ph + (h0 - yy) / Math.max(1, h0 - h1) * turns * 6.28, u = Math.sin(a); if (Math.cos(a) < -0.2) continue;   // behind the trunk: hidden
      const xx = Math.round(cx + u * hw * 0.92);
      L.faced([u * 0.9, 0], () => L.px(xx, yy, [44, 70, 52]));
      if (n % 3 === 0 && hash01(i * 7 + n, 66) > 0.35) {   // (each node as bright as foxfire's patches are: its material's glowVary)
        // (seen by their own glow only: foxfire is far too faint to light the bark round it - with a light every few nodes
        // the trunks and the canopy go green to the top, and the Deepwood is no longer dark)
        L.faced([u * 0.9, 0], () => L.material("foxfire", () => L.px(xx + (hash01(i + n, 68) > 0.5 ? 1 : -1), yy, [120, 236, 214], true))); }
    }
  }
  if (o.fungi && hash01(i, 46) > 0.5) {
    const fy = Math.round(gy - (gy - top) * (0.15 + hash01(i, 47) * 0.25)), xs = Math.round(x + (hash01(i, 48) > 0.5 ? w * 0.45 : -w * 0.45 - 4));
    PW.shelfFungus(L,xs+2,fy+1,3+hash01(xs+(L.x0||0),fy)*2,fy);

  }
}
/* Where the near layer's Deepwood trunks stand, for this piece of the ground (the ground recedes, so its foot row
 * meets the near layer's ground line: a point u there is at W/2 + (u - W/2) * PAR.ground / PAR.near on the ground). */
/* A glade in the Deepwood: now and then the old trees stand back and the canopy opens, by the near layer's position
 * (the ground finds it through the same mapping as the roots), so trunks, verge and canopy all agree where it is. */
const deepGlade = (un, seed) => fbm1(un / 320, seed + 900, 2) > 0.66;
/* The near layer's scatter (spacing, seed) as seen from a piece of the ground: each item with its place on the ground (the
 * ground meets the near layer's ground line, where a point u of the near layer is at W/2 + (u - W/2) * PAR.ground /
 * PAR.near), its near-layer position un, and its dice. So the ground can find, and take over, the near layer's things. */
function nearScatterOnGround(ctx, spacing, seed) {
  const SW = PW.W, k = PAR.ground / PAR.near, toN = (u) => SW / 2 + (u - SW / 2) / k, lo = toN(ctx.x0 - 120), hi = toN(ctx.x0 + 256 + 120);
  const nctx = { x0: lo, W: hi - lo, par: PAR.near, seed: ctx.seed };
  return scatter(nctx, spacing, seed).map(([x, i, a, b]) => [SW / 2 + (x + lo - SW / 2) * k - ctx.x0, i, a, b, x + lo]);
}
function deepTrunksOnGround(ctx) {
  return nearScatterOnGround(ctx, 34, ctx.seed + 471).filter((t) => t[2] >= 0.2 && !deepGlade(t[4], ctx.seed) && !(ctx.nearOpen && ctx.nearOpen(t[4]) > 0.02)).map(([x, i, a, b]) => [x, i, 8 + Math.round(b * 12) + (b > 0.85 ? 6 : 0)]);
}
/* A fern: fronds arching out each way from its root, the tips lit. */
function fern(L,x,gy,h,col,i) { PW.specimen(L,x,gy,h,i,"fern",col); }

// A level floor and the underside of a canopy converge toward the
// eye line. Negative relief measures distance back from the front rank.
// Scatter in world coordinates, including crowns across chunk edges.
function forestDistance(L,ctx,R,seed){
  const eye=Math.round(H*.51), floor=Math.round(.655*H);
  const ground=R.snow?[224,229,238]:R.mid;
  const scale=d=>15/(15+d);
  L.material(R.snow?"snow":"earth",()=>{
    for(let y=eye;y<=floor+Math.round(H*.12);y++){
      const d=Math.max(0,15*((floor-eye)/Math.max(.1,y-eye)-1));
      for(let x=0;x<L.W;x++) L.hit(x,y,-d,0,-.98,ground);
    }
  });
  L.material("foliage",()=>{
    for(let x=0;x<L.W;x++){
      const opening=fbm1((x+ctx.x0)/32,seed+13,2);
      const top=Math.round(H*(.015+.22*opening));
      for(let y=top;y<eye;y++){
        const d=15*((eye-top)/(eye-y)-1);
        L.hit(x,y,-d,0,.93,R.fol[0]);
      }
    }
  });
  for(const rank of [52,35,21,10,3]){
    const s=scale(rank), salt=seed+rank*97;
    for(const [x,i,a,b] of scatter(ctx,Math.round(19*s),salt)){
      const wx=x+ctx.x0;
      if(a<.18+.68*fbm1(wx/64,salt+1,2)) continue;
      const d=rank+hash01(i,salt+2)*4, k=scale(d);
      const base=eye+Math.round((floor-eye)*k), head=eye-Math.round(H*(.48+.16*a)*k);
      const r=Math.max(.65,k*(1.6+4.3*b*b)), lean=(hash01(i,salt+3)-.5)*17*k;
      const slope=lean/(base-head);
      L.material("bark",()=>{
        for(let y=head;y<=base;y++){
          const cx=x+slope*(base-y), radius=r*(1-.28*(base-y)/(base-head));
          for(let px=Math.ceil(cx-radius);px<=cx+radius;px++){
            const dx=px-cx,z=Math.sqrt(Math.max(0,radius*radius-dx*dx));
            const ny=dx*slope-z*.28*r/(base-head), len=Math.hypot(radius,ny);
            L.hit(px,y,z-d,dx/len,ny/len,[94,73,57]);
          }
        }
      });
      if(rank<=10 && !R.snow){
        // Low shoots obscure the junction of root and floor.
        for(let n=-2;n<=2;n++){
          const h=k*(3+8*hash01(i*7+n,salt+4));
          const dx=Math.round(x+n*r);
          L.material("leaf",()=>{
            for(let j=0;j<h;j++){
              const t=j/h, bend=n*t*t;
              const tip=Math.round(dx+bend*2);
              L.hit(tip,base+1-j,r+1-d,.35*bend,-.4,R.fol[1]);
              if(j%2 && t<.9) for(const side of [-1,1])
                L.hit(tip+side,base-j,r+1.5-d,side*.48,-.74,R.fol[1]);
            }
          });
        }
      }
      L.material("foliage",()=>{
        const rx=22*k,ry=rx*.72,cx=x+lean;
        for(let py=Math.ceil(head-ry);py<=head+ry;py++) for(let px=Math.ceil(cx-rx);px<=cx+rx;px++){
          const u=(px-cx)/rx,v=(py-head)/ry,q=1-u*u-v*v;
          if(q<=0) continue;
          const len=Math.hypot(.72*u,v,Math.sqrt(q));
          L.hit(px,py,ry*Math.sqrt(q)-d,.72*u/len,v/len,R.fol[1]);
        }
      });
    }
  }
}
PW.forestDistance=forestDistance;

function far(L, ctx, R, lights, stones) {
  const rg = ctx.region, snowy = !!R.snow, sd = ctx.seed + 1 + regionSalt(rg);   // each region its own skyline
  if (rg === "deepwood") {
    forestDistance(L,ctx,R,sd);
  } else if (rg === "frostspire") {
    // Three ranges overlapping, each further one lighter, bluer and lower in contrast (Slynyrd, Pixelblog
    // 62: "saturation reduces with each receding plane, while lightness increases"; the furthest takes
    // the sky's colour). Each is faces in light and faces in shadow, with snow lying on the upper slopes.
    const sky = R.sky[1], toward = (c, k) => c.map((v, i) => Math.round(v + (sky[i] - v) * k));
    fillRidge(L, ctx, H * 0.5, H * 0.3, 52, sd + 11, toward(R.far, 0.62), toward(mul(R.far, 0.86), 0.6), { oct: 4, snow: H * 0.34, snowDepth: 10, snowLit: toward([240, 244, 252], 0.4), snowShade: toward([200, 210, 232], 0.5) });
    const rock = R.snow ? [120, 134, 160] : [96, 110, 138];                    // granite, blue-grey: the near range is rock, snow only above
    fillRidge(L, ctx, H * 0.58, H * 0.3, 38, sd, toward(ramp(rock, 1.35), 0.32), toward(rock, 0.32), { oct: 5, snow: H * 0.44, snowDepth: 14 });
    const tops = fillRidge(L, ctx, H * 0.645, H * 0.16, 30, sd + 23, ramp(rock, 1.25), mul(rock, 0.72), { oct: 5, snow: H * 0.53, snowDepth: R.snow ? 16 : 7 });
    snowStreaks(L, ctx, tops, R);
  } else if (rg === "glimmerfen") {
    const tops = fillRidge(L, ctx, H * 0.64, H * 0.06, 90, sd, R.far, mul(R.far, 0.85), { oct: 3, soft: true });
    for (const [x, i, a, b] of scatter(ctx, 30, ctx.seed + regionSalt(ctx.region) + 310)) {      // alders on the far bank, in leaf
      if (a < 0.15 + 0.8 * fbm1((x + ctx.x0) / 120, ctx.seed + 311, 2)) continue;   // (in carrs and gaps, of all sizes: an even row read as planted)
      // each its far model (gen.js farTree): a broad crown low on a short trunk, the carr's scrub at its foot on the bank - a
      // round crown up a thin line read as lollipops on stalks fading out above the bank
      const gy = topAt(L, tops, x) + 1, h = 6 + Math.pow(b, 1.3) * 18, leaf = R.fol[posmod(i, R.fol.length)].map((v, q) => v * 0.4 + R.far[q] * 0.6);
      farTree(L, x, gy, h, leaf, i * 7 + 3, { trunk: mul(R.far, 0.62), scrub: mul(leaf, 0.86), sky: R.sky[1], bare: snowy ? true : undefined });
    }
    for (const [x, , a] of scatter(ctx, 420, ctx.seed + regionSalt(ctx.region) + 918, 60)) if (a > 0.5) sunkenTower(L, x, trunc(topAt(L, tops, x)) + 2, R, lights);
  } else if (rg === "skyreach") {
    fillRidge(L, ctx, H * 0.66, H * 0.2, 60, sd, R.far, mul(R.far, 0.8), { oct: 3, mesa: true, strata: true });
    for (const [x, , a] of scatter(ctx, 520, ctx.seed + regionSalt(ctx.region) + 910, 140)) if (a > 0.5) giantArch(L, x, H * 0.62, R);
  } else if (rg === "mycelium") {
    // Giant mushrooms in two rows, each standing on ground of its own (on a ridge lost
    // in the haze they would seem to hang from the sky): the back row smaller and paler, the near row on a
    // darker ridge, caps tinted with the region's colours, stems flared at the root and lit on one side.
    const sky = R.sky[1], toward = (c, k) => c.map((v, i) => Math.round(v + (sky[i] - v) * k));
    const back = fillRidge(L, ctx, H * 0.62, H * 0.07, 70, sd + 9, toward(R.far, 0.4), toward(mul(R.far, 0.86), 0.4), { oct: 3, soft: true });
    for (const [x, i, a, b] of scatter(ctx, 90, ctx.seed + regionSalt(ctx.region) + 321)) if (a > 0.35)
      mushroom(L, x, topAt(L, back, x) + 2, trunc(22 + b * 26), trunc(10 + a * 10), toward(mul(R.fol[posmod(i, R.fol.length)], 0.9), 0.55), toward(mul(R.far, 1.05), 0.45), toward(mul(R.far, 1.2), 0.5), false, i);
    const tops = fillRidge(L, ctx, H * 0.67, H * 0.08, 60, sd, mul(R.far, 0.82), mul(R.far, 0.68), { oct: 3, soft: true });
    for (const [x, i, a, b] of scatter(ctx, 70, ctx.seed + regionSalt(ctx.region) + 320)) {
      const gy = topAt(L, tops, x) + 2;
      mushroom(L, x, gy, trunc(30 + b * 40), trunc(12 + a * 16), toward(mul(R.fol[posmod(i + 1, R.fol.length)], 0.85), 0.25), mul(R.far, 0.92), toward(mul(R.far, 1.3), 0.2), false, i);
      L.rect(x - 4, gy - 3, x + 5, gy + 1, mul(R.far, 0.74)); L.rect(x - 2, gy - 5, x + 3, gy - 2, mul(R.far, 0.8));   // the root flare, gripping the ridge
    }
  } else if (rg === "emberwood") {
    const tops = fillRidge(L, ctx, H * 0.58, H * 0.26, 50, sd, R.far, mul(R.far, 0.8), { snow: snowy ? H * 0.5 : null });
    for (const [x, i, a] of scatter(ctx, 480, ctx.seed + regionSalt(ctx.region) + 911, 100)) if (a > 0.5) templeRoofs(L, x, (xx) => topAt(L, tops, xx) + 3, R, lights);
  } else if (rg === "saltglass") {
    const tops = fillRidge(L, ctx, H * 0.64, H * 0.12, 80, sd, R.far, mul(R.far, 0.86), { oct: 3 });
    for (const [x, , a] of scatter(ctx, 380, ctx.seed + regionSalt(ctx.region) + 912, 80)) if (a > 0.45) crystalSpires(L, x, trunc(topAt(L, tops, x)) + 3, R);
  } else if (rg === "bramblemoor") {
    const tops = fillRidge(L, ctx, H * 0.61, H * 0.22, 90, sd, R.far, mul(R.far, 0.82), { oct: 4, snow: snowy ? H * 0.6 : null, snowDepth: 12, soft: true });   // (big moor hills; in winter the snow down their upper slopes, not a rim)
    for (const [x, i, a] of scatter(ctx, 520, ctx.seed + regionSalt(ctx.region) + 913, 100)) if (a > 0.55) keepOnCrag(L, x, trunc(topAt(L, tops, x)) + 4, R);
    else if (a > 0.3) standingStones(L, x, trunc(topAt(L, tops, x)) + 2, R);
    for (const [x, , a] of scatter(ctx, 170, ctx.seed + regionSalt(ctx.region) + 929, 60)) if (a > 0.5) bothy(L, x, trunc(topAt(L, tops, x)) + 3, R, lights, snowy);
    for (const [x, i, a, b] of scatter(ctx, 130, ctx.seed + regionSalt(ctx.region) + 920, 40)) {          // granite tors on the tops: rounded blocks piled, lit on the right
      if (a < 0.45) continue;
      const gy = trunc(topAt(L, tops, x)) + 2;
      for (let k = 0; k < 2 + Math.floor(b * 3); k++) { const bw = 4 + hash01(i * 5 + k, 921) * 4, bh = 2 + hash01(i * 3 + k, 922) * 2, bx = x + (hash01(i + k, 923) - 0.5) * 6, by = gy - k * 2.5;
        L.facetRect(bx - bw / 2, by - bh, bx, by, R.far, -0.5, 1.08, 0.86); L.facetRect(bx, by - bh, bx + bw / 2, by, R.far, 0.5, 1.08, 0.86); }   // each block's two sides
    }
    for (const [x, i, a, b] of scatter(ctx, 300, ctx.seed + regionSalt(ctx.region) + 927, 90)) if (a > 0.45) tor(L, x, trunc(topAt(L, tops, x)) + 3, 24 + b * 12, i, R.far, snowy);   // and now and then a great one, seen for miles
  } else if (rg === "tidewatch") {
    const sea = R.sea || [44, 130, 170], sky = R.sky[1], mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
    // (the sea itself is not painted here: it is the live plane of water behind this layer, engine.drawSea - this layer
    // holds what stands in it)
    for (const [x, , a] of scatter(ctx, 1600, ctx.seed + regionSalt(ctx.region) + 914, 100)) if (a > 0.5) lighthouseIsle(L, x, H * 0.60, R, lights);   // about once a watched day (audit)
    for (const [x, , a] of scatter(ctx, 110, ctx.seed + regionSalt(ctx.region) + 915, 40)) if (a > 0.4) { sails(L, x, H * 0.62, R); ridingLight(L, x, H * 0.62, lights); }
    for (const [x, , a, b] of scatter(ctx, 160, ctx.seed + regionSalt(ctx.region) + 330)) {     // distant islands
      if (a < 0.5) continue;
      // each its own: a steep side and a long one, and on some a second lower hump (alike symmetrical domes read as copied
      // triangles)
      const w = 10 + b * 30, n = 4 + a * 8, hx = (k) => hash01(Math.round(x + ctx.x0) * 7 + k, 331), pl = 0.4 + 0.9 * hx(1), pr = 0.4 + 0.9 * hx(2);
      const hump = hx(3) > 0.5 ? (hx(4) > 0.5 ? 1 : -1) * w * (0.6 + 0.3 * hx(5)) : 0, hn = n * (0.4 + 0.25 * hx(6));
      const dome = (cx, ww0, nn) => { for (let r = 0; r < trunc(nn); r++) {
        const wl = ww0 * (1 - r / nn) ** pl, wr = ww0 * (1 - r / nn) ** pr;
        L.landMode = true;
        L.faced((px) => [clamp((px + 0.5 - cx) / Math.max(1, px < cx ? wl : wr), -1, 1) * 0.6, r === trunc(nn) - 1 ? -0.7 : -0.2], () => L.rect(cx - wl, H * 0.60 - r, cx + wr, H * 0.60 - r + 1, R.far));
        L.landMode = false; } };   // (the land here, for paintLand: not the sea)
      if (hump) dome(x + hump, w * 0.5, hn);
      dome(x, w, n);
    }
  } else if (rg === "cinderveil") {
    const t = fillRidge(L, ctx, H * 0.60, H * 0.34, 90, sd, R.far, mul(R.far, 0.75), { oct: 3 });
    for (const [x, i, a, b] of scatter(ctx, 520, ctx.seed + regionSalt(ctx.region) + 916, 250)) if (a > 0.3) volcano(L, x, H * 0.62, R, lights, trunc(104 + b * 34), i * 31 + 7);   // (one nearly always in view: the country's own mountain)
    for (const [x, , a] of scatter(ctx, 220, ctx.seed + 305)) if (a > 0.4) (L.smoke || (L.smoke = [])).push([x, Math.round(topAt(L, t, Math.round(x))) + 1, 1]);   // fumaroles on the range: thin live threads of smoke (engine.chimneySmoke; at a vent's size, columns of stacked puffs read as ladders)
    // on the peaks: a crown of great crystals on some (the lava is the volcanoes' own: volcano)
    const pale = (c, k) => c.map((v, q) => Math.round(v + (R.sky[1][q] - v) * k));
    for (const [x, i, a, b] of scatter(ctx, 110, ctx.seed + regionSalt(ctx.region) + 917, 60)) {
      const cx = Math.round(x), ty = Math.round(topAt(L, t, cx));
      // (matte, and nearer their own colour: glassy faces this far off mirrored the sky - the same colour as the sky behind
      // them, so only their edges showed, wireframes hung over the range)
      if (a > 0.62) { const n = 3 + Math.floor(b * 3), kind = gemOf(hash01(i, 918)), col = pale(GEM[kind === "obsidian" ? "amethyst" : kind], 0.26);
        gemCluster(L,x,ty,12+b*16,kind,i+ctx.seed,null,{n,col,mat:"stone",glow:0,bare:true,
          surface:sx=>Math.round(topAt(L,t,Math.round(sx)))+2}); }
    }
  } else if (rg === "jadestep") {
    // Tower karst in rows receding into mist (Guilin): the back row palest and nearest the sky's colour,
    // each nearer row darker, lit on one face and shaded on the other, scrub on the tops; every row
    // fades into the mist at its foot (pixel-art skill: mountains are planes and faces).
    fillRidge(L, ctx, H * 0.66, H * 0.06, 60, sd, R.far, mul(R.far, 0.86), { oct: 3 });
    const sky = R.sky[1], toward = (c, k) => c.map((v, i) => Math.round(v + (sky[i] - v) * k));
    const rows = [[48, 0.66, 0.9, 341, false], [38, 0.38, 1.0, 342, false], [30, 0.0, 1.1, 340, true]];
    for (const [sp, fog, hk, sdk, near] of rows) {
      const stone = near ? [104, 128, 118] : R.far;                                                       // the near row is real limestone, dark and green-grey
      const veg = toward([96, 146, 104], fog + 0.1), base = H * 0.66;
      for (const [x, , a, b] of scatter(ctx, sp, ctx.seed + regionSalt(ctx.region) + sdk)) {
        if (a < 0.4) continue;
        const X = Math.round(x + ctx.x0);                 // (its shape from where it is in the world, not in this piece)
        const w = 6 + b * 9, h = (36 + a * 70) * hk, top = base - h;
        for (let r = 0; r < trunc(h); r++) {
          const dome = Math.min(1, Math.sqrt(Math.max(0, r + 1) / (w * 1.4))), bulge = 1 + 0.18 * Math.sin(r / 8 + X * 0.37) + 0.1 * Math.sin(r / 3.1 + X);   // a rounded crown, sides that swell and pinch
          const ww = w * dome * bulge * (1 + 0.25 * (r / h) ** 2) + (r > 2 ? (hash01(Math.floor(r / 2) + X * 3, 345) - 0.5) * 1.6 : 0), lean = (hash01(X, 344) - 0.5) * 0.12 * (h - r);   // (its edge ragged with ledges and growth)
          const y = top + r, m = clamp((r - h * 0.55) / (h * 0.45), 0, 1);   // mist rising round its foot
          const xr = x + lean, mix = (c) => c.map((v, i) => Math.round(v + (sky[i] - v) * m * 0.7));
          const body = mix(toward(stone, fog));                                                         // a tower is a cylinder: each pixel records how far across
          // (bare smooth cylinders would read as pale pills. Tower karst is clothed: green growth over most of it in
          // big clumps, thickest on the upper slopes and ledges, the grey cliff showing between in rain-streaked strips)
          const vegB = mix(toward(near ? [70, 120, 74] : [96, 146, 104], fog * (near ? 1 : 0.9)));
          for (let px = Math.round(xr - ww); px < xr + ww; px++) {                                      // it is, and the light bands it (lighting.js limbTone)
            const u = (px + 0.5 - xr) / ww, wpx = px + ctx.x0, clad = fbm2(wpx / 4.5, y / 6, X + 346, 2) + 0.28 * (1 - r / h) - 0.12 * Math.abs(u);
            const streak = hash01(Math.floor(wpx / 2), X + 347) > 0.8 && clad < 0.55;
            const c = clad > 0.6 ? vegB : streak ? mul(body, 0.88) : body;
            L.limbPx(px, y, c, Math.max(-0.95, Math.min(0.95, u * 0.9)), 0, ww >= 2 ? 7 : 6);
          }
          if (near && r > 3 && hash01(Math.floor(y / 3) + X, 343) > 0.85) L.px(xr + ww - 2, y, mix(veg));   // scrub clinging to the cliff
        }
        const lx = x + (hash01(X, 344) - 0.5) * 0.12 * h;                                    // the crown, where the lean has taken it
        // the crown each its own (all the same cap of scrub read as bottle caps): scrub of its own spread and
        // height, or a lone tree in it, or bare rock rounded off
        const cr = hash01(X, 348);
        if (cr > 0.2) blob(L, lx, top + 1, w * (0.3 + 0.45 * hash01(X, 349)), 1.5 + 2.5 * hash01(X, 350), veg, { seed: X, rough: 0.3 + 0.5 * hash01(X, 351) });
        if (cr > 0.75 && !near) leafyTree(L, lx + (hash01(X, 352) - 0.5) * w * 0.5, top, 2 + hash01(X, 353) * 2, [veg], 1, X, "round", ctx.season);   // a lone tree on top
        if (near && a > 0.93) pagoda(L, lx, top - 1, R, lights);                                            // a pagoda on the highest towers
      }
    }
  } else if (rg === "rustfield") {
    const tops = fillRidge(L, ctx, H * 0.63, H * 0.27, 80, sd, R.far, mul(R.far, 0.8), { oct: 3, mesa: true, strata: true });   // (the red mesas big enough to know the country by; in their strata)
    const fgreen = snowy ? [226, 230, 240] : R.fol[0].map((v, q) => Math.round(v * 0.45 + R.far[q] * 0.55));          // green in the far air
    // (a colossus is seen one at a time: at most one in view, the picture's width and its own between them - two at once,
    // each cut by an edge, framed the picture in halves of cranes)
    const csd = ctx.seed + regionSalt(ctx.region) + 917;
    for (const [x, ci, a] of scatter(ctx, 900, csd, 120)) if (a > 0.5 && !(hash01(ci - 1, csd + 1) > 0.5 && x + ctx.x0 - ((ci - 1) * 900 + hash01(ci - 1, csd) * 720) < 600)) {   // (only where the mesa is level under its whole foot:
      const t0 = topAt(L, tops, x - 6), t1 = topAt(L, tops, x + 6), tm = topAt(L, tops, x);              // on an edge it stood on a far block in mid-air)
      if (Math.max(t0, t1, tm) - Math.min(t0, t1, tm) <= 2) craneSkeleton(L, x, trunc(Math.max(t0, t1, tm)) + 3, R, fgreen); }
    for (const [x, i, a, b] of scatter(ctx, 190, ctx.seed + regionSalt(ctx.region) + 350)) {     // the great wheels, standing still on the mesas: monuments now
      if (a < 0.45) continue;
      const r = 17 + b * 18, ts = [-0.6, -0.3, 0, 0.3, 0.6].map((f) => topAt(L, tops, x + f * r));
      // only where the mesa is level under its sunk foot (on an edge or a step the wheel's lower half hung in the sky
      // beyond the cliff); as the cranes beside them
      if (Math.max(...ts) - Math.min(...ts) > 3) continue;
      const gy = trunc(Math.max(...ts)) + 4 - r * 0.72, col = mul(R.far, 0.84), ph = hash01(i, 351) * 1.2;
      gear(L, x, gy, r, (ang, rr) => (rr < r + 2.5 * (Math.sin(ang * 12 + ph) > 0 ? 1 : 0) && rr > r * 0.72) || rr < r * 0.16 ||
        (rr <= r * 0.72 && Math.abs(Math.sin(ang * 3 + ph)) < 0.11 + 0.5 / Math.max(2, rr)), (ang, rr) => (rr > r * 0.72 ? [col, Math.cos(ang) * 0.9, Math.sin(ang) * 0.9, 1.26] : col));   // (its rim round, lit on the light's side)
      overgrow(L, x - r * 0.3, Math.round(gy - r - 2), Math.round(gy + r), r * 0.9, [fgreen], i * 31 + 352, { dens: 0.5, size: 0.8, fall: 0.6 });
    }
    if (!snowy) for (let x = 0; x < L.W; x++) {                                                // scrub and grass along the mesa tops, in runs
      const wx = x + ctx.x0, v = fbm1(wx / 22, ctx.seed + 353, 2); if (v < 0.5) continue;
      const y = Math.ceil(tops[x]); L.faced([0, -0.6], () => { L.px(x, y, fgreen);
        if (v > 0.6) L.px(x, y - 1, ramp(fgreen, hash01(wx >> 1, 354) > 0.5 ? 1.1 : 0.9)); });
      if (v > 0.6) L.faced([0, 0], () => L.px(x, y + 1, ramp(fgreen, 0.9)));   // scrub on the rim, its tufts to the sky
    }
  } else if (rg === "applewick") {                    // (each its own skyline) a broad, low vale, the far fields laid over it,
    // oast houses - round kilns under white-cowled cones - standing up out of the farms, now and then in pairs
    const tops = fillRidge(L, ctx, H * 0.665, H * 0.06, 110, sd, R.far, mul(R.far, 0.9), { oct: 2, snow: snowy ? H * 0.64 : null, soft: true });
    if (!snowy) farFields(L, ctx, R, tops);
    for (const [x, i, a, b] of scatter(ctx, 150, ctx.seed + regionSalt(ctx.region) + 931, 60)) if (a > 0.45) {
      const gy = trunc(topAt(L, tops, x)) + 3; oast(L, x, gy, R, snowy, lights, a); if (b > 0.55) oast(L, x + 9, gy + 1, R, snowy, lights, b);
    }
  } else if (rg === "reedwater") {                    // a wide flat valley: the viaduct striding over it, and Lombardy poplars in lines
    // along the far river - tall dark columns, the country's mark from far off
    const tops = fillRidge(L, ctx, H * 0.655, H * 0.05, 120, sd, R.far, mul(R.far, 0.9), { oct: 2, snow: snowy ? H * 0.64 : null, soft: true });
    for (const [x, , a] of scatter(ctx, 600, ctx.seed + regionSalt(ctx.region) + 919, 100)) if (a > 0.5) viaduct(L, x, trunc(topAt(L, tops, x)) + 14, R, 90);
    // Reedwater's own light after dark: eel-fishers out on the far river in punts, each with its lantern hung at the stern
    // (warm points low on the valley floor, a few in view at a time - not the hills' or the road's lights)
    for (const [x, , a] of scatter(ctx, 170, ctx.seed + regionSalt(ctx.region) + 941, 60)) if (a > 0.45) punt(L, Math.round(x), trunc(topAt(L, tops, x)) + 12, R, lights);
    const pc = R.fol[0].map((v, q) => Math.round(v * 0.45 + R.far[q] * 0.55));
    for (let gx = Math.floor(ctx.x0 / 8) * 8; gx < ctx.x0 + L.W + 8; gx += 8) {
      if (fbm1(gx / 160, ctx.seed + 932, 2) < 0.5 || hash01(gx, ctx.seed + 933) < 0.2) continue;   // in lines, with gaps
      const x = gx - ctx.x0 + Math.round((hash01(gx, ctx.seed + 934) - 0.5) * 3), gy = trunc(topAt(L, tops, x)) + 2, h = 26 + Math.round(hash01(gx, ctx.seed + 935) * 14);
      farTree(L,x,gy,h,pc,gx+ctx.seed,{kind:"lombardy",bare:PW.treeBare(gx+ctx.seed,ctx.season,false,"lombardy")});
    }
  } else {                                              // greenmere: rolling hills, hill towns, windmills
    // (grown like Gemini's painted strips where the country has them: hillsOf)
    // (the farthest hills here at 4 km; the fields in front of them, a little lower, at 2.4 km in the skyfar layer - each
    // strip at its own pace, so the land recedes as one walks: skyfar below)
    const tops = hillsOf(L, ctx, R, 0, H * 0.6, sd) && L.ridgeTops || fillRidge(L, ctx, H * 0.62, H * 0.12, 70, sd, R.far, mul(R.far, 0.88), { oct: 3, snow: snowy ? H * 0.6 : null, soft: true });
    for (const [x, i, a] of scatter(ctx, 600, ctx.seed + regionSalt(ctx.region) + 919, 100)) {
      if (a < 0.5) continue;
      hillTown(L, x, trunc(topAt(L, tops, x)) + 4, R, i, lights);
    }
    for (const [x, , a, b] of scatter(ctx, 80, ctx.seed + regionSalt(ctx.region) + 330)) {      // windmills on the ridge
      if (a < 0.45) continue;
      const gy = trunc(topAt(L, tops, x)) + 2;
      millBody(L,x,gy,12,1.8,[232,228,214]);   // the tower, round
      L.live(["mill", x, gy - 12, b * Math.PI, 7]);      // the sails turn with the wind (engine.chunkAnims)
      // Greenmere's own light after dark: the miller works by the wind, not the clock, so a lantern hangs lit at
      // most mills' doors all night and a window glows up in the cap - small warm points strung along the ridges
      if (b > 0.3) { L.material("lamp glass", () => L.faced(FRONT, () => L.rect(x, gy - 2, x + 1, gy, [255, 190, 100], true))); }
      if (b > 0.6) L.material("lamp glass", () => L.faced(FRONT, () => L.px(x, gy - 10, [255, 200, 120], true)));
    }
  }
  if (rg === "frostspire" || rg === "skyreach") {                // calm sleeping faces carved in the cliffs
    for (const [x, , a] of scatter(ctx, 2400, ctx.seed + regionSalt(ctx.region) + 760, 120)) {
      if (a < 0.45) continue;
      const cy = H * 0.5, c = mul(R.far, 0.82), d = mul(R.far, 0.68);
      blob(L, x, cy, 16, 21, R.far, { seed: 761, rough: 0.1, tones: [1.0, 0.94, 0.86] });
      L.line(x - 9, cy - 5, x - 4, cy - 4, d); L.line(x + 4, cy - 4, x + 9, cy - 5, d);   // closed eyes
      L.line(x, cy - 4, x - 1, cy + 5, c); L.line(x - 4, cy + 10, x + 4, cy + 10, d);
    }
  }
  { const W = L.W, crest = new Float32Array(W);              // far hills painted too, in two tones (few values far off), before the tree line
    for (let x = 0; x < W; x++) { let y = 0; while (y < L.H && !L.a[y * W + x]) y++; crest[x] = L.ridgeTop ? L.ridgeTop(x) : y; }   // the land's own line (not the things standing on it), past the edges too
    if (L.ridgeTop) crest.ext = L.ridgeTop;
    paintLand(L, ctx, R, crest, ctx.seed + regionSalt(rg) + 960, 1.1, [0, 3]); }
  if (["greenmere", "bramblemoor", "reedwater", "emberwood", "mycelium", "glimmerfen", "applewick"].includes(rg) && !R.snow && !L.grownHills) treeLine(L, ctx, R);
}

/* ---------------------------------------------------------------- skylines
 * Each region's horizon has things only it has, placed sparsely along the far hills so the view keeps
 * changing as it drifts past (a feature every few minutes at the far layer's slow pace). All in the
 * far air's colours (the haze takes them with the land); the lit side to the right; windows and fires
 * emissive so they come out at dusk. */
const lighter = (c, k) => ramp(c, k);
/* What the skyline's buildings face, recorded as they are drawn, so the land model does not take them for hill:
 * walls face us, roofs face up and out, a knoll is a low dome; a lit edge drawn in is a facet with the same tones. */
const FRONT = [0, 0], ROOF = [0, -0.6], UPF = [0, -0.8], ROOF_UP = UPF;
const dome = (cx, hw) => (px) => [clamp((px + 0.5 - cx) / hw * 0.7, -0.7, 0.7), -0.6];   // a mound hw wide each way
/* A country's hills grown like its painted strips (forge/kits: PW.KITS[country].hills, engine quiltLand): layer k
 * of the strips (0 the farthest), its lowest skyline on row base. Each colour keeps its painted variety, moved by the
 * season - the grass and the woods by the country's grass and foliage against their summer's, ripe crops green in spring,
 * stubble in autumn, bare earth in winter - then taken toward the air of its distance (HILL_AIR: the far layer's colour
 * by much, the middle hills' by a little). Under snow the open land is white and the hedges and copses bare. Null where
 * the country has no strips: the caller draws its own ridge. */
const HILL_AIR = [0.08, 0.05, 0.03, 0.02], SUMMER_GRASS = [112, 184, 76], SUMMER_FOL = [83, 161, 65];
const CROP_SEASON = { spring: [[118, 170, 80], 0.6], summer: [null, 0], autumn: [[176, 140, 92], 0.45], winter: [[132, 112, 92], 0.6] };
/* A painted colour moved by the season as summer's colour moves to the season's: in an opponent plane (red-green across,
 * yellow-blue up) its chroma moved by the same step, scaled by how coloured it is against the summer one (a hazy grey-green
 * moves little), its lightness by the same factor - each colour keeps its place among the others. Channel ratios turned
 * the far strips' blue-greens lilac in autumn; turning the plane turns the yellows pink. */
function seasonTurn(c, from, to) {
  const Y = (k) => k[0] * 0.3 + k[1] * 0.59 + k[2] * 0.11, A = (k) => k[0] - k[1], B = (k) => (k[0] + k[1]) / 2 - k[2];
  const s = Math.min(1.5, Math.hypot(A(c), B(c)) / (Math.hypot(A(from), B(from)) || 1));
  const a = A(c) + (A(to) - A(from)) * s, b = B(c) + (B(to) - B(from)) * s, y = Y(c) * Y(to) / Y(from);
  const g = y - 0.355 * a + 0.11 * b;                                  // back from (y, a, b)
  return [g + a, g, g + a / 2 - b];
}
function hillsOf(L, ctx, R, k, base, seed) {
  const K = PW.KITS && PW.KITS[ctx.region] && PW.KITS[ctx.region].hills, kl = K && K[k]; if (!kl) return null;
  const air = k <= 1 ? R.far : R.mid, ak = HILL_AIR[k] ?? 0.1, snowy = !!R.snow, season = ctx.season || "summer";
  const fol = R.fol ? [0, 1, 2].map((q) => R.fol.reduce((a, c) => a + c[q], 0) / R.fol.length) : SUMMER_FOL, cs = CROP_SEASON[season] || CROP_SEASON.summer;
  const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, cache = new Map();
  // its values those of its distance: the strip's mean brightness brought to its layer's colour's (the air's haze over the
  // far layer is 0.86 - Gemini's pale far hills come out the sky's own colour, a hill town on them floating)
  const vk = Math.min(1.1, (k <= 1 ? 0.82 : 0.95) * lum(air) / (kl.pal.reduce((a, c) => a + lum(c), 0) / kl.pal.length));   // (measured in the game, noon: the far land at 185 against the old ridge's 135)
  const tint = (m, c, v) => { let out = cache.get(v); if (out) return out;
    let r;
    if (snowy && m !== "leaf" && m !== "plaster" && m !== "tile") r = ramp([236, 240, 248], 0.86 + 0.14 * lum(c) / 150);
    else if (m === "leaf") r = snowy || PW.treeBare(v * 131 + 7, season) ? ramp([116, 100, 92], lum(c) / 100) : seasonTurn(c, SUMMER_FOL, fol);
    else if (m === "grass") r = seasonTurn(c, SUMMER_GRASS, R.grass || SUMMER_GRASS);
    else if (m === "crop" && cs[0]) r = c.map((x, q) => x * (1 - cs[1]) + cs[0][q] * cs[1] * lum(c) / lum(cs[0]));
    else r = c;
    out = r.map((x, q) => Math.round(Math.max(0, Math.min(255, x * vk * (1 - ak) + air[q] * ak)))); cache.set(v, out); return out; };
  const top = Math.round(base - Math.max(...kl.crest.filter((c) => c < kl.h)));
  L.grownHills = true;                                  // (its own woods and hedges painted in: no tree line of the painters' over it)
  const tops = PW.quiltLand(L, ctx, kl, { top, seed: seed + 1210 + k * 7, tint });
  if (!L.ridgeTops) L.ridgeTops = tops;                 // (the first, the farthest: the line the land's things stand on)
  else for (let x = 0; x < L.W; x++) L.ridgeTops[x] = Math.min(L.ridgeTops[x], tops[x]);
  return tops;
}

function hillTown(L, x, gy, R, seed, lights) {          // a walled town on a hilltop, a tower above the roofs
  const wall = lighter(R.far, 1.12), roof = ramp([176, 86, 70].map((v, i) => v * 0.6 + R.far[i] * 0.4), 0.85);
  // the hill's crown the colour of the land it rises from (on Greenmere's painted strips, their green: in the far air's blue
  // it stands apart, the town floating)
  const j = (Math.min(L.H - 1, Math.round(gy) + 3)) * L.W + Math.max(0, Math.min(L.W - 1, Math.round(x))), land = L.a[j] ? [L.rgb[j * 3], L.rgb[j * 3 + 1], L.rgb[j * 3 + 2]].map((v) => v * 255) : null;   // (a layer keeps 0..1)
  L.faced(dome(x, 34), () => { for (let r = 0; r < 10; r++) L.rect(x - 34 + r * 2, gy - r, x + 34 - r * 2, gy - r + 1, ramp(L.grownHills && land ? land : R.far, 0.94)); });   // the hill's crown
  L.faced(FRONT, () => { L.rect(x - 22, gy - 16, x + 22, gy - 10, wall); for (let k = -22; k < 22; k += 4) L.rect(x + k, gy - 18, x + k + 2, gy - 16, wall); });   // the wall
  for (let k = 0; k < 7; k++) { const hx = x - 18 + k * 6, hh = 4 + trunc(hash01(seed + k, 900) * 5);
    L.faced(FRONT, () => L.rect(hx, gy - 16 - hh, hx + 5, gy - 16, lighter(R.far, 1.2))); L.faced(ROOF, () => L.rect(hx - 1, gy - 18 - hh, hx + 6, gy - 16 - hh, roof));
    if (hash01(seed + k, 901) > 0.5) { L.px(hx + 2, gy - 16 - Math.floor(hh / 2), [255, 206, 120], true); } }
  L.faced(FRONT, () => L.rect(x + 4, gy - 36, x + 8, gy - 16, lighter(R.far, 1.18)));
  for (let y = gy - 36; y < gy - 16; y++) L.facetPx(x + 8, y, R.far, 0.7, 1.3, 1.02, 0);   // the tower, its lit side
  L.faced((px) => [px + 0.5 < x + 6.5 ? -0.55 : 0.55, -0.6], () => { for (let r = 0; r < 6; r++) L.rect(x + 3 + Math.floor(r / 2), gy - 42 + r, x + 10 - Math.floor(r / 2), gy - 41 + r, roof); });   // its spire
}
function punt(L, x, gy, R, lights) {                   // a far punt on the river: a low dark hull, the fisher a stroke, a lantern on a crook at the stern
  const d = ramp(R.far, 0.62);
  L.faced([0, -0.3], () => { L.rect(x - 3, gy, x + 3, gy + 1, d); L.px(x - 4, gy - 1, d); });
  L.faced(FRONT, () => { L.rect(x - 1, gy - 3, x, gy, ramp(R.far, 0.7)); L.px(x + 3, gy - 3, d); L.px(x + 3, gy - 2, d); });
  L.material("lamp glass", () => L.faced(PW.cylAt(x + 4.5, 0.5), () => L.px(x + 4, gy - 3, [255, 214, 140], true)));
}
/* A narrowboat moored on a mid-distance channel (Reedwater): a long low dark hull in the water, a painted cabin - green,
 * red or blue - under a darker roof, cream trim, a stovepipe; its windows lit after dusk. gy: the water's row. */
// The plank ends turn down over the front beam. The deck recedes
// with the ground rows, leaving only the board profile as local relief.
function deckBoards(L,left,right,back,front,col,seed,snow) {
  const grain=ramp(col,.93);
  L.material("wood",()=>{
    for(let x=left;x<=right;x++){
      const k=posmod(x-left,5), edge=k===0 || k===4;
      const c=hash01(Math.floor((x-left)/5),seed)>.5?col:grain;
      for(let y=back;y<=front;y++){
        const nx=k===0?-.5:k===4?.5:0, ny=y===front?0:-.8;
        const z=(y===front?1.5:.5)-(edge?.5:0);
        if(snow && y<front) L.material("snow",()=>L.hit(x,y,z,nx,ny,snow(c,x,y)));
        else L.hit(x,y,z,nx,ny,c);
      }
    }
  });
}
function millBody(L,x,gy,h,w,col) {
  L.material("plaster",()=>PW.lathe(L,x,gy-h,h,j=>[0,w*(.64+.36*j/h)],
    (px,py,z,nx,ny)=>L.hit(px,py,z,nx,ny,col)));
}
function hullOf(L,x,gy,w,h,col) {
  L.material("wood",()=>PW.lathe(L,x,gy-h,h,j=>[0,w*(1-.18*j/h)],
    (px,py,z,nx,ny)=>{
      const d=Math.hypot(nx,ny,Math.sqrt(Math.max(0,1-nx*nx-ny*ny))*3);
      L.hit(px,py,z/3,nx/d,ny/d,col);
    }));
}
function narrowboat(L,x,gy,i,lights) {
  const body=[[66,104,78],[146,60,52],[58,78,124]][posmod(i,3)];
  hullOf(L,x,gy+1,8.5,3,[44,46,52]);
  L.panel("wood",1,()=>L.rect(x-5,gy-5,x+5,gy-2,body));
  L.panel("metal",1.5,()=>L.faced([0,-.8],()=>L.rect(x-6,gy-6,x+6,gy-5,[222,208,172])));
  L.material("lamp glass",()=>{ for(const dx of [-3,0,3]) L.hit(x+dx,gy-4,.5,0,0,[255,214,140],"lamp"); });
  L.panel("metal",0,()=>L.rect(x+3,gy-8,x+4,gy-6,[52,50,54]));
}
function viaduct(L,x,gy,R,w) {
  const col=R.far, bays=Math.max(1,Math.round(w/10)), span=w/bays;
  L.material("stone",()=>{
    L.panel("stone",2,()=>L.rect(x-w/2,gy-16,x+w/2,gy-13,col));
    for(let i=0;i<=bays;i++){
      const cx=Math.round(x-w/2+i*span);
      shaft(L,cx,gy-11,gy,1,col,cx+(L.x0||0),false);
      if(i===bays) break;
      const radius=span/2-1;
      for(let dx=0;dx<span;dx++){
        const u=(dx-span/2)/radius, dy=Math.sqrt(Math.max(0,1-u*u));
        const bottom=gy-9-Math.round(dy*radius);
        for(let py=gy-13;py<=bottom;py++) L.hit(cx+dx,py,py===bottom?.5:1,py===bottom?-.66*u:0,py===bottom?.66*dy:0,col);
      }
    }
  });
}
function keepOnCrag(L, x, gy, R) {                     // a ruined keep on a rocky knoll
  L.faced(dome(x - 2, 16), () => { for (let r = 0; r < 14; r++) L.rect(x - 16 + r, gy - r, x + 16 - r * 0.6, gy - r + 1, ramp(R.far, r < 7 ? 0.9 : 0.96)); });   // the knoll
  const c = lighter(R.far, 1.12);
  L.faced(FRONT, () => { L.rect(x - 5, gy - 34, x + 4, gy - 13, c);
    for (const k of [-5, -1, 3]) L.rect(x + k, gy - 37, x + k + 2, gy - 34, c);
    L.rect(x - 1, gy - 28, x, gy - 25, ramp(R.far, 0.7)); L.rect(x + 7, gy - 22, x + 10, gy - 13, c); });   // a slit, a broken wall
  for (let y = gy - 34; y < gy - 13; y++) L.facetPx(x + 4, y, R.far, 0.7, 1.25, 1.02, 0);   // the keep's lit side
}
/* A granite tor: two or three stacks of weathered slabs side by side, each slab wider or narrower than the one under it,
 * a joint between, the sunny end of every slab lit; a clitter of fallen blocks at the foot. w: its width. */
function tor(L, x, gy, w, seed, col, snowy) {
  const r = (k) => hash01(seed * 13 + k, 928), n = 2 + (r(0) > 0.5 ? 1 : 0);
  for (let s = 0; s < n; s++) {
    const cx = x + (s - (n - 1) / 2) * w * 0.42 + (r(s + 1) - 0.5) * 3, slabs = 1 + Math.floor(r(s + 4) * 2) + (s === Math.floor(r(50) * n) ? 1 : 0);
    // (low and broad, a pile of weathered slabs: six narrow slabs high, a far tor read as a tower block)
    //
    let y = gy, sw = w * (0.56 - 0.06 * Math.abs(s - (n - 1) / 2));
    for (let k = 0; k < slabs; k++) {
      const hh = 3 + Math.floor(r(s * 7 + k + 8) * 3), ww = sw * (0.8 + r(s * 5 + k + 20) * 0.35) * (1 - k * 0.16), ox = (r(s * 3 + k + 30) - 0.5) * 5;
      L.facetRect(cx + ox - ww / 2, y - hh, cx + ox + ww * 0.15, y, col, -0.5, 1.1, 0.96); L.facetRect(cx + ox + ww * 0.15, y - hh, cx + ox + ww / 2, y, col, 0.5, 1.1, 0.96);
      if (k) L.facetRect(cx + ox - ww / 2 + 1, y - 1, cx + ox + ww * 0.15, y, col, -0.5, 1.0, 0.9, 0.5);   // the joint under it, on the shaded side only
      if (snowy && k === slabs - 1) L.faced([0, -0.8], () => L.rect(cx + ox - ww / 2, y - hh - 1, cx + ox + ww / 2, y - hh, [236, 240, 250]));
      y -= hh;
    }
  }
  for (let k = 0; k < 4; k++) { const bx = x + (r(40 + k) - 0.5) * w * 1.5, bw = 2 + r(44 + k) * 3;
    L.facetRect(bx - bw / 2, gy - 1, bx, gy + 1, col, -0.5, 1.1, 0.96); L.facetRect(bx, gy - 1, bx + bw / 2, gy + 1, col, 0.5, 1.1, 0.96); }
}
/* A standing stone by the road: a tall slab set on end, tapering, leaning a little, its sunny face lit, lichen in
 * ochre and grey-green patches, grass come up round its foot. h: its height, w: half its width at the foot. */
function menhir(L, x, gy, h, w, seed, R) {
  return L.material("stone", () => {   // stone: matte, shining when wet
  const r = (k) => hash01(seed * 17 + k, 929), lean = (r(0) - 0.5) * 0.24, col = R.snow ? [150, 152, 164] : [142, 138, 136], notch = r(1) > 0.5 ? 1 : -1;
  for (let y = 0; y < h; y++) {
    const t = y / h, ww = Math.max(1, w * (1 - 0.45 * t * t) + (fbm1(y / 5 + seed, 930, 2) - 0.5) * 1.6), cx = x + lean * y + (t > 0.8 ? notch * (t - 0.8) * w * 1.6 : 0), yy = gy - y;
    L.facetRect(cx - ww, yy - 1, cx + ww * 0.2, yy, col, -0.6, 1.12, 0.8); L.facetRect(cx + ww * 0.2, yy - 1, cx + ww, yy, col, 0.6, 1.12, 0.8);
  }
  if (!R.snow) for (let k = 0; k < 3 + Math.floor(h / 8); k++) {                                            // lichen: short strokes, never single pixels
    const y = gy - 3 - r(10 + k) * (h - 6), cx = x + lean * (gy - y) + (r(20 + k) - 0.5) * w, c = k % 3 ? [196, 178, 96] : [150, 168, 132];
    L.faced(FRONT, () => { L.rect(cx, y, cx + 2 + Math.floor(r(30 + k) * 2), y + 1, c); if (r(40 + k) > 0.5) L.rect(cx + 1, y + 1, cx + 3, y + 2, c); });   // (on the stone's face)
  } else L.faced([0, -0.8], () => L.rect(x + lean * h - w * 0.6, gy - h - 1, x + lean * h + w * 0.6, gy - h + 1, [240, 244, 252]));   // the snow on its top faces the sky
  const gc = R.snow ? [236, 240, 250] : ramp(R.grass, 0.86);
  L.faced([0, -0.5], () => { for (let dx = -w - 2; dx <= w + 2; dx++) if (hash01(seed + dx, 931) > 0.35) L.rect(x + dx, gy - 1 - Math.floor(hash01(seed * 3 + dx, 932) * 3), x + dx + 1, gy + 1, gc); });   // tufts round its foot
  });
}
function standingStones(L, x, gy, R) {
  for (let k = 0; k < 5; k++) { const sx = x - 12 + k * 6, h = 4 + trunc(hash01(Math.round(x + L.x0) + k, 902) * 4);
    L.faced(cylAt(sx + 1, 1), () => L.rect(sx, gy - h, sx + 2, gy, lighter(R.far, 1.1))); }   // stones, round-shouldered
  L.faced([0, -0.6], () => L.rect(x - 7, gy - 9, x + 3, gy - 7, lighter(R.far, 1.1)));   // a lintel across two
}
/* A volcano far off (from Wright's Vesuvius, Church's Cotopaxi, the Grindavik and Stromboli
 * photographs): a stratovolcano's concave cone, steep near the top and spreading at its foot, its crater a notch between
 * two lips; a vent glowing in the crater - a light that reaches its own plume, so the column is lit from below by night and
 * the land round it a little (engine: the vent's glow joins the dome's light); one to three flows of lava down its flanks
 * from the crater's lip, each a ribbon that cools from yellow at its head to a dark crust at its foot (the lava belongs to
 * the mountain it comes from: threads begun on any peak hung on the far slopes like lines in the air); and
 * its plume, a column of ash (engine.chimneySmoke size 6). */
function volcano(L, x, gy, R, lights, h, seed = 0) {
  // its rock the dark of fresh lava and ash, not the range's own colour: it stands out of the range as the mountain it is
  // (drawn the range's colour it read as one more peak); the tallest thing on the skyline
  const rock = R.far.map((v, i) => Math.round(v * 0.62 + BASALT[i] * 0.38 * 0.9));
  const half = (r) => 5 + 1.75 * h * Math.pow((h - r) / h, 1.6);       // its half-width r rows up: concave, a narrow top
  // it stands behind the range: drawn where the range does not already stand (a cone laid over the range ended in a
  // ruled line across it); its own pixels kept, for the flows to run on
  const mine = new Set();
  // snow on its cone above the freezing level (climate.js snowLineOf, as every range's: gen.js fillRidge), ragged at its foot
  // in tongues down the gullies, the crater's lip kept bare by the vent's heat
  const zl = PW.curLand && PW.curLand.line, yl = zl != null && zl < 9 ? gy - zl * 250 * CAM.F / CAM.lens.dOf(PAR.far) : -1e9;
  const snowC = rock.map((v) => Math.round(v + (250 - v) * 0.9));   // (a far snowcap the brightest thing on the skyline, as Fuji's is from far off)
  for (let r = 0; r < h; r++) { const ww = half(r); for (let dx = Math.ceil(-ww); dx <= ww; dx++) { const f = dx / ww, px = Math.round(x + dx), py = Math.round(gy - r);
      if (px < 0 || px >= L.W || py < 0 || py >= L.H || L.a[py * L.W + px] > 0.5) continue;
      const snowy = r < h - 3 && py < yl + (fbm1((px + (L.x0 || 0)) / 3, seed + 1615, 2) - 0.3) * 10;
      L.facet3Px(px, py, snowy ? snowC : rock, f, 1.1, 0.96, 0.82, 0.3, -0.5, -0.4); mine.add(py * L.W + px); } }   // a cone: lit on the light's side
  const top = gy - h, lip = Math.round(half(h - 1)) - 1;
  const on = (px, py) => mine.has(py * L.W + px);
  L.clear(Math.round(x - lip + 2), top, 2 * lip - 3, 1);   // (the crater: the middle of its top row a notch between its lips)
  for (let d = -lip + 2; d <= lip - 2; d++) L.material("lava", () => L.px(x + d, top + 1, PW.blackbody(PW.material("lava").temperature - (Math.abs(d) < lip - 3 ? 0 : 250)), true));   // the vent's glow in the notch: the lava's own heat, cooler at its lips
  // the flows: from the lip down the flanks, wandering a little, cooling as they go
  const n = 1 + Math.floor(hash01(seed, 1611) * 2.99);
  for (let k = 0; k < n; k++) { const side = hash01(seed + k, 1612) > 0.5 ? 1 : -1, x0 = x + side * (lip - 1);
    lavaThread(L, x0, top + 2, Math.round(h * (0.45 + 0.45 * hash01(seed + k, 1613))), seed * 7 + k, null, side * (0.4 + 0.3 * hash01(seed + k, 1614)), 2, on); }
  // its vent's light and its plume once, from the piece it stands in (its cone is drawn into its neighbours too: each pushed
  // them, three plumes and three lights at one crater)
  if (x >= 0 && x < L.W) {
    (L.vents || (L.vents = [])).push([x, top + 1]);   // (where a vent glows: engine, the sky's glow over it; its light is its lava's, emit.js)
    (L.smoke || (L.smoke = [])).push([x, top - 1, 6]); }   // the column: live, rising, bent into a canopy downwind (engine.chimneySmoke)
}
function lighthouseIsle(L, x, gy, R, lights) {
  L.faced(dome(x - 1, 22), () => { for (let r = 0; r < 8; r++) L.rect(x - 22 + r * 2, gy - r, x + 20 - r * 2, gy - r + 1, ramp(R.far, 0.9)); });   // the isle
  L.faced((px) => [(px + 0.5 - x) * 0.3, 0], () => { for (let r = 0; r < 20; r++) L.rect(x - 2, gy - 8 - r, x + 2, gy - 7 - r, Math.floor(r / 4) % 2 ? lighter([200, 70, 60], 0.95) : lighter(R.far, 1.35)); });   // the tower: round
  L.material("lantern", () => L.faced(PW.cylAt(x + 0.5, 2.5), () => L.rect(x - 2, gy - 31, x + 3, gy - 28, [255, 236, 170], true))); (L.beams || (L.beams = [])).push([x, gy - 30, 7]);   // a small warm light, flashing as the beam sweeps past (PW.beamFlash)
}
function sails(L,x,gy,R) {
  hullOf(L,x,gy,4.6,2,R.far);
  const cloth=lighter(R.far,1.35);
  L.material("cloth",()=>PW.lathe(L,x+1,gy-7,5,j=>[j*.16,.65+j*.35],
    (px,py,z,nx,ny)=>L.hit(px,py,z,nx,ny,cloth)));
}
// and its riding light at the masthead, lit after dusk (Tidewatch's night - boats' lights out on the dark sea)
function ridingLight(L, x, gy, lights) { L.faced(PW.cylAt(x + 0.5, 0.5), () => L.material("lantern", () => L.px(x, gy - 8, [255, 222, 150], "lamp"))); }
/* A shepherd's bothy on the far moor: a low stone hut under turf, one small window lit after dusk, a thread of peat smoke
 * (Bramblemoor by night - a few warm lights far apart on the dark hills under the big sky). */
/* An oast house far off (Applewick): a round brick kiln, its cone of tiles, the white cowl at the top turned from the wind,
 * a barn against it. */
function oast(L, x, gy, R, snowy, lights, k = 0) {
  const brick = [176, 98, 74].map((v, i) => Math.round(v * 0.55 + R.far[i] * 0.45)), tile = [150, 84, 64].map((v, i) => Math.round(v * 0.55 + R.far[i] * 0.45)), white = [236, 234, 226];
  L.faced(FRONT, () => L.rect(x + 3, gy - 5, x + 10, gy, lighter(R.far, 1.15)));                     // the barn
  L.faced(ROOF, () => L.rect(x + 2, gy - 7, x + 11, gy - 5, snowy ? [226, 232, 242] : tile));
  L.faced(PW.cylAt(x + 0.5, 2.5), () => L.rect(x - 2, gy - 7, x + 3, gy, brick));                     // the kiln, round
  for (let r = 0; r < 7; r++) { const hw = 2.5 * (1 - r / 7);
    L.facetRect(x - hw, gy - 8 - r, x + 0.5, gy - 7 - r, snowy ? [226, 232, 242] : tile, -0.6, 1.1, 0.8);
    L.facetRect(x + 0.5, gy - 8 - r, x + hw + 1, gy - 7 - r, snowy ? [226, 232, 242] : tile, 0.6, 1.1, 0.8); }   // its cone
  L.faced(PW.cylAt(x + 0.5, 1), () => { L.rect(x - 1, gy - 17, x + 2, gy - 14, white); L.px(x + 2, gy - 16, white); });   // the cowl, its vane out to one side
  // Applewick's own light after dark: the kilns are fired through the night while the hops dry, so the fire-hole at
  // a kiln's foot glows orange and the barn's loft door shows the lamp the drier sits up by
  if (lights && k > 0.5) { L.material("lamp glass", () => L.faced(FRONT, () => L.rect(x, gy - 2, x + 1, gy, [255, 150, 70], true))); }
  if (lights && k > 0.7) L.material("lamp glass", () => L.faced(FRONT, () => L.px(x + 6, gy - 4, [255, 200, 120], true)));
}
function bothy(L, x, gy, R, lights, snowy) {
  const c = lighter(R.far, 1.1), turf = snowy ? [226, 232, 242] : [96, 110, 70].map((v, i) => v * 0.5 + R.far[i] * 0.5);   // (in winter the snow on its roof)
  L.faced(FRONT, () => L.rect(x - 4, gy - 4, x + 5, gy, c));
  L.faced(ROOF, () => { L.rect(x - 5, gy - 6, x + 6, gy - 4, ramp(turf, 0.9)); L.rect(x - 3, gy - 7, x + 4, gy - 6, ramp(turf, 1.0)); });
  for (let y = gy - 4; y < gy; y++) L.facetPx(x + 4, y, R.far, 0.7, 1.2, 1.0, 0);
  L.material("lamp glass", () => L.faced(FRONT, () => L.rect(x - 2, gy - 3, x, gy - 2, [255, 176, 90], true)));   // (warm: the far haze cools a light toward violet)
  (L.smoke || (L.smoke = [])).push([x + 3, gy - 8, 1]);
}
/* A chalet on a far slope: a timber wall, a steep roof (snow on it in winter), its gable window lit at night. */
function chalet(L, x, gy, R, lights, snowy, i) {
  const wall = ramp([120, 88, 64].map((v, k) => v * 0.45 + R.mid[k] * 0.55), 0.95), roof = snowy ? [222, 230, 244] : ramp([70, 60, 64].map((v, k) => v * 0.5 + R.mid[k] * 0.5), 0.9);
  const w = 4 + Math.round(hash01(i, 349) * 2);
  L.faced(FRONT, () => L.rect(x - w, gy - 5, x + w, gy, wall));
  for (let k = 0; k <= w + 1; k++) { L.faced([-0.5, -0.7], () => L.rect(x - w - 1 + k, gy - 6 - k, x, gy - 5 - k, ramp(roof, 1.04)));   // its two slopes, the left lit by the sky
    L.faced([0.5, -0.7], () => L.rect(x, gy - 6 - k, x + w + 1 - k, gy - 5 - k, ramp(roof, 0.9))); }
  for (let y = gy - 5; y < gy; y++) L.facetPx(x + w - 1, y, wall, 0.7, 1.1, 0.95, 0);
  if (hash01(i, 350) > 0.3) { L.faced(FRONT, () => L.material("lamp glass", () => L.rect(x - 2, gy - 4, x, gy - 2, [255, 184, 100], true))); }
  (L.smoke || (L.smoke = [])).push([x + Math.round(w / 2), gy - 8 - w, 1]);
}
/* Rooms cut in a cliff's face (Skyreach): two or three dark doorways in a row under the rim, one with a lamp in it. */
function cliffRooms(L, x, top, R, lights, i) {
  const y = top + 7 + Math.round(hash01(i, 363) * 6), n = 2 + Math.floor(hash01(i, 364) * 2), lit = Math.floor(hash01(i, 365) * n), dark = mul(R.mid, 0.42);
  for (let k = 0; k < n; k++) { const xx = Math.round(x + k * 5);
    if (xx < 1 || xx >= L.W - 3 || y < 1 || y + 3 >= L.H || L.a[(y + 3) * L.W + xx] < 0.5 || L.a[(y - 2) * L.W + xx] < 0.5) continue;   // (only in rock)
    L.occK = 200; L.faced(FRONT, () => L.rect(xx, y, xx + 2, y + 4, dark)); L.occK = 0;
    L.faced([0, -0.8], () => L.rect(xx - 1, y - 1, xx + 3, y, ramp(R.mid, 1.12)));   // its lintel catches the sky
    if (k === lit) { L.faced(FRONT, () => L.material("lamp glass", () => L.rect(xx, y + 2, xx + 2, y + 4, [255, 178, 96], true))); } }
}
function pagoda(L, x, gy, R, lights) {
  // each its own: three to five tiers, its roofs green-glazed or dark tile or red, its width (two alike on two towers read
  // as one copied)
  const hx = hash01(Math.round(x + (L.x0 || 0)), 4501), nt = 3 + Math.floor(hx * 2.99), w0 = 8 + Math.floor(hash01(Math.round(x + (L.x0 || 0)), 4502) * 3);
  const rc = [[90, 110, 100], [70, 70, 80], [170, 70, 56]][Math.floor(hash01(Math.round(x + (L.x0 || 0)), 4503) * 2.99)];
  const roof = ramp(rc.map((v, i) => v * 0.5 + R.far[i] * 0.5), 0.9), wall = lighter(R.far, 1.15);
  for (let t = 0; t < nt; t++) { const y = gy - 5 - t * 7, w = Math.max(2, w0 - t * Math.round(8 / nt)); L.faced(FRONT, () => L.rect(x - w + 2, y, x + w - 1, y + 5, wall));
    L.faced(ROOF, () => L.rect(x - w - 1, y - 2, x + w + 2, y, roof));
    L.faced([-0.55, -0.6], () => L.px(x - w - 2, y - 3, roof)); L.faced([0.55, -0.6], () => L.px(x + w + 2, y - 3, roof)); }   // each tier: its wall, its roof, the eaves turned up
  L.faced(FRONT, () => L.rect(x, gy - 8 - nt * 7, x + 1, gy - 3 - nt * 7, roof));   // the finial
  L.material("lamp glass", () => L.px(x, gy - 8, [255, 206, 120], true));
}
function crystalSpires(L, x, gy, R) {
  for (let k = 0; k < 4; k++) { const sx = x - 14 + k * 9, h = 20 + hash01(Math.round(x + L.x0) + k, 903) * 30, c = lighter(R.far, 1.15 + k * 0.03);
    for (let r = 0; r < h; r++) { const ww = Math.max(0, 3 * (1 - r / h)), tip = r > h - 3;   // a spire: two faces, the one to the light bright, its tip catching the sky
      if (tip) { L.faced([0, -0.7], () => L.rect(sx - ww, gy - r, sx + ww + 1, gy - r + 1, lighter(R.far, 1.4))); continue; }
      L.facetRect(sx - ww, gy - r, sx + 0.5, gy - r + 1, c, -0.6, 1.0, 1.0); L.facetRect(sx + 0.5, gy - r, sx + ww + 1, gy - r + 1, c, 0.6, 1.0, 1.0);
      L.facetPx(sx + Math.round(ww), gy - r, c, 0.9, 1.17, 1.0); } }
}
function craneSkeleton(L, x, gy, R, green) {           // a colossal crane, long still: latticed, creepers up its mast and hanging from its arm, storks on top
  const c = ramp(R.far, 0.82), lit = c;
  L.panel("metal",2,()=>{
  // (every member records its shape: angle iron with a face to each side, braces and stays round, the arm's top to the sky)
  const seg = (ax, ay, bx, by) => L.panel("metal",1,()=>L.faced(PW.segFacing(ax,ay,bx,by,.5),()=>L.line(ax,ay,bx,by,c)));
  for (let y = gy - 70; y < gy; y += 1) { L.facetPx(x - 4, y, c, -0.8, 1.0, 1.0); L.faced([-0.3, 0], () => L.px(x - 3, y, c));
    L.facetPx(x + 4, y, c, 0.8, 1.27, 1.0); L.faced([0.3, 0], () => L.px(x + 3, y, c)); if (posmod(y - gy, 8) === 0) { seg(x - 3, y, x + 3, y + 7);
      seg(x + 3, y, x - 3, y + 7); } }
  for (let t = -18; t < 70; t++) { L.faced([0, -0.8], () => L.px(x - 4 + t, gy - 71, lit)); L.faced([0, 0], () => L.px(x - 4 + t, gy - 70, c));
    L.faced([0, 0.5], () => L.px(x - 4 + t, gy - 65, c)); if (posmod(t, 6) === 0) seg(x - 4 + t, gy - 70, x + 2 + t, gy - 65); }
  L.panel("metal",4,()=>L.rect(x-22,gy-66,x-14,gy-60,c));                        // the counterweight
  seg(x, gy - 82, x + 40, gy - 71); seg(x, gy - 82, x - 18, gy - 71); L.faced(cylAt(x, 1), () => L.rect(x - 1, gy - 82, x + 1, gy - 70, c));   // the stays from its head
  seg(x + 60, gy - 65, x + 60, gy - 44); L.faced([0, 0], () => { L.rect(x + 58, gy - 44, x + 63, gy - 41, c); L.px(x + 58, gy - 40, c);
    L.px(x + 59, gy - 39, c); L.px(x + 60, gy - 39, c); });   // the hook, hanging plumb
  });
  L.panel("leaf",3,()=>{
  if (green) {
    overgrow(L, x, gy - 62, gy, 5, [green], Math.round(x + L.x0) + 955, { dens: 0.9, size: 0.8, fall: 1.1 });
    for (let t = 6; t < 62; t += 5) { const hv = hash01(Math.round(x + L.x0) + t, 956);
      if (hv > 0.45) L.hang(x - 4 + t, gy - 64, () => L.faced([0.2, 0], () => { for (let q = 0; q < 2 + hv * 6; q++) L.px(x - 4 + t, gy - 64 + q, q % 3 ? green : ramp(green, 1.12)); }), "leaf"); }   // creepers hanging from the arm, moving in the wind
  }
  });
  L.panel("wood",3,()=>nest(L,x,gy-82,R,.5));
}
/* The fen's sunken tower: old stone leaning out of the mere, its top broken off, slits of windows, moss up its foot and
 * one lit high window. Its stone a step darker than the far bank (lighter than the land and banded, it was a pale
 * stack belonging to nothing: a ghost). */
function sunkenTower(L, x, gy, R, lights) {
  const c = ramp(R.far, 0.9), joint = ramp(R.far, 0.8), moss = R.fol[0].map((v, q) => Math.round(v * 0.45 + R.far[q] * 0.55)), slit = ramp(R.far, 0.55);
  const top = (dx) => 30 - Math.round(hash01(Math.round(x * 3 + dx), 4411) * 4) - (dx > 1 ? 3 : 0);   // a broken top, lower on one side
  L.faced((px, py) => [clamp((px + 0.5 - (x + (gy - py) * 0.18)) * 0.17, -0.7, 0.7), 0], () => {   // round, leaning
    for (let dx = -4; dx < 4; dx++) for (let r = 0; r < top(dx); r++) { const lean = r * 0.18;
      L.px(Math.round(x + dx + lean), gy - r, r < 5 && hash01(dx * 31 + r, 4412) > 0.35 ? moss : r % 6 === 0 && (dx + r) % 3 ? joint : c); }
    for (const r of [9, 17]) L.px(Math.round(x - 1 + r * 0.18), gy - r, slit);   // window slits, dark
  });
  L.material("glowcap", () => L.px(Math.round(x + 1 + 22 * 0.18), gy - 22, [190, 255, 200], true));
}
function templeRoofs(L, x, ground, R, lights) {        // a mountain temple: halls stepping up the slope, eaves upturned, lanterns at night
  // at its true size for the far hills (not square houses glued to the side of
  // the mountain): a hall a few px, each on its own terrace walled down to the slope under it, by the ridge's crest
  const roofC = [196, 64, 48].map((v, i) => Math.round(v * 0.7 + R.far[i] * 0.3)), wall = lighter(R.far, 1.3), stone = ramp(R.far, 0.92);
  const hall = (hx, hy, w, roof) => {
    L.faced(FRONT, () => L.rect(hx, hy - 3, hx + w, hy, wall)); L.facetRect(hx + w - 1, hy - 3, hx + w, hy, wall, 0.7, 1.3, 1.05);
    for (let r = 0; r < 2; r++) { const a0 = hx - 1 - r, a1 = hx + w + 1 + r, mid = Math.round((a0 + a1) / 2), y = hy - 5 + r;          // a roof widening down to its eaves
      L.facetRect(a0, y, mid, y + 1, roof, -0.55, 1.12, 0.86, -0.6); L.facetRect(mid, y, a1, y + 1, roof, 0.55, 1.12, 0.86, -0.6); }
    L.facetPx(hx - 2, hy - 5, roof, -0.55, 1.12, 1.0); L.facetPx(hx + w + 1, hy - 5, roof, 0.55, 1.12, 1.0);                                 // the eaves turn up
    L.material("lamp glass", () => L.px(hx + Math.floor(w / 2), hy - 1, [255, 190, 110], true));
  };
  for (let k = 0; k < 3; k++) {
    const w = k === 2 ? 3 : 4, hx = Math.round(x - 9 + k * 7), hy = Math.round(Math.min(ground(hx), ground(hx + w))) + 1;
    L.faced(FRONT, () => { for (let c = hx - 1; c <= hx + w; c++) for (let y = hy; y < Math.round(ground(c)) + 2; y++) L.px(c, y, (y + c) % 3 ? stone : ramp(stone, 0.85)); });   // its terrace wall, down to the slope
    hall(hx, hy, w, roofC);
    if (k === 2) hall(hx, hy - 5, w, roofC);                                                                                                 // the top hall has a second tier
  }
}
function giantArch(L, x, gy, R) {                      // a colossal broken arch on the far mesas
  // (its stone a step darker than the mesas, its span lit along its top and shaded beneath: a step lighter and flat, it read
  // as a translucent ghost of an arch against the sky)
  const c = ramp(R.far, 0.9), w = 40;
  L.faced(FRONT, () => { L.rect(x - w, gy - 50, x - w + 8, gy, c); L.rect(x + w - 9, gy - 34, x + w, gy, c);
    for (let t = 0; t < 2 * w - 18; t++) { const a = Math.PI * t / (2 * w - 18), y = gy - 50 - Math.sin(a) * 16; if (t < w * 1.3) L.rect(x - w + 9 + t, y, x - w + 10 + t, y + 8, c); } });
  for (let t = 0; t < Math.min(2 * w - 18, w * 1.3); t++) { const a = Math.PI * t / (2 * w - 18), y = Math.round(gy - 50 - Math.sin(a) * 16), xx = x - w + 9 + t;
    L.faced([0, -0.85], () => L.px(xx, y, ramp(R.far, 1.08))); L.occluded(0.4, () => L.faced([0, 0.7], () => L.px(xx, y + 7, R.far))); }   // its back to the sky, its soffit shut in
  for (let y = gy - 50; y < gy; y++) L.facetPx(x - w + 8, y, R.far, 0.7, 1.22, 1.0, 0);   // the standing leg's lit side
  // each leg goes on down to the mesa under it (it stopped at a fixed row: where the land fell away the right foot hung in
  // the air)
  for (const [a0, a1] of [[x - w, x - w + 8], [x + w - 9, x + w]]) for (let xx = Math.round(a0); xx < Math.round(a1); xx++)
    for (let y = Math.round(gy); y < H * 0.8 && !onLand(L, xx, y); y++) L.faced(FRONT, () => L.px(xx, y, c));
}
function farFields(L, ctx, R, tops) {                  // fields striping the far slopes
  for (let x = 0; x < L.W; x++) { const wx = x + ctx.x0; for (let y = Math.ceil(tops[x]) + 2; y < H * 0.66; y++) {
    // fields as a patchwork: each band of rows down the slope cut into fields of its own widths from its own offset (cut on
    // one diagonal, every field the same width, they read as regular stripes)
    const row = Math.floor((y - tops[x]) / 6), fw = 22 + Math.floor(hash01(row, ctx.seed + 906) * 18), id = hash01(Math.floor((wx + y * 0.5 + hash01(row, ctx.seed + 907) * 40) / fw) * 13 + row, ctx.seed + 905);
    if (id > 0.55) L.px(x, y, ramp(R.far, id > 0.8 ? 1.06 : 0.95)); } }
}
function snowStreaks(L, ctx, tops, R) {                // snow lying in the gullies below the caps
  // each gully runs down the fall line from the crest, leaning as the slope does and narrowing to its foot (plumb strips
  // of one width read as a fence of white posts across a slanting face)
  const at = (x) => tops.ext ? tops.ext(x) : tops[Math.max(0, Math.min(L.W - 1, x))];
  for (let x = -24; x < L.W + 24; x++) { const wx = x + ctx.x0, n = fbm1(wx / 5, ctx.seed + 906, 2); if (n < 0.66) continue;
    const top = at(x), lean = Math.max(-0.8, Math.min(0.8, (at(x + 18) - at(x - 18)) / 36 * 2.5)), len = (n - 0.66) * 120;
    for (let y = Math.ceil(top) + 3; y < top + 3 + len; y++) { const px = Math.round(x + (y - top) * lean); if (px < 0 || px >= L.W || !L.a[y * L.W + px]) continue;
      L.px(px, y, y > top + len * 0.7 ? [204, 216, 236] : [234, 240, 250]); } }
}

/* A distant forest at the foot of the far hills, as Kingdom paints it: one flat tone a step darker than
 * the hills, with a top edge of clustered crowns; no detail inside (the haze takes it with the land). */
function treeLine(L, ctx, R) {
  const base = Math.round(H * 0.645), col = ramp(R.far, 0.8);   // just above where the middle hills rise
  for (let x = 0; x < L.W; x++) {
    const wx = x + ctx.x0, dense = fbm1(wx / 120, ctx.seed + regionSalt(ctx.region) + 770, 2) + (PW.zoneAt(wx * 0.55 / ctx.par, ctx.seed) - 0.5) * 0.5;
    if (dense < 0.3) continue;                          // clearings; the woods thin down into them rather than ending in a wall
    let top = Math.max(base - 8, base + 18 - (dense - 0.3) * 60), u=0, radius=3;
    for (let k = -1; k <= 1; k++) {                     // crowns: little domes every few pixels
      const c = Math.floor(wx / 5) + k, cx = c * 5 + hash01(c, ctx.seed + regionSalt(ctx.region) + 771) * 3, r = 2 + hash01(c, ctx.seed + regionSalt(ctx.region) + 772) * 3;
      const d=wx-cx;
      if(Math.abs(d)>=r) continue;
      const crest=base+18-(dense-.3)*60-Math.sqrt(r*r-d*d)*1.2;
      if(crest<top){ top=crest; u=d/r; radius=r; }
    }
    L.material("foliage",()=>{
      for(let y=Math.round(top);y<base+20;y++){
        const v=Math.min(0,(y-top+.5)/radius-1), z=Math.sqrt(Math.max(0,1-u*u));
        L.hit(x,y,radius*z*Math.sqrt(1-v*v),u,v*z,col);
      }
    });
  }
}

/* ---------------------------------------------------------------- mid */
function mid(L, ctx, R, lights) {
  const rg = ctx.region, sd = ctx.seed + 2 + regionSalt(rg), snowy = !!R.snow;
  if (rg === "deepwood") {                              // a nearer stand: bigger trunks, ferns at their feet, a lower ceiling of leaves
    const sky = R.sky[1], haze = (c, k) => c.map((v, j) => Math.round(v + (sky[j] - v) * k));
    const tops = fillRidge(L, ctx, H * 0.7, H * 0.02, 40, sd, R.mid, mul(R.mid, 0.85), { soft: true, oct: 2 }), crowned = []; let under;
    for (const [x, i, a, b] of scatter(ctx, 10, ctx.seed + 480)) { if (a < 1.3 * fbm1((x + ctx.x0) / 80, ctx.seed + 483, 2) - 0.1 || openAt(ctx, x) > 0.02) continue;   // (thickets and gaps; none in a vista's valley)
      const w = 2 + Math.round(b * b * 7), fork = w >= 4 && hash01(i, 484) < 0.3 ? Math.round(H * (0.2 + hash01(i, 485) * 0.1)) : 0;   // (many slim, a few broad)
      forestTrunk(L, x, topAt(L, tops, x) + 2, 14, w, haze(ramp([78, 62, 50], 0.8 + hash01(i, 486) * 0.25), 0.22), i, { moss: haze(snowy ? [220, 226, 232] : [86, 128, 60], 0.22), fork }); crowned.push([x, i, w, 14]); }
    if (!snowy) for (const [x, i, a] of scatter(ctx, 8, ctx.seed + 481)) if (a > 0.4) fern(L, x, topAt(L, tops, x) + 3, 3 + a * 3, haze(R.fol[1], 0.2), i);
    under = canopyBand(L, ctx, -6, H * 0.17, 9, 7, R.fol.map((c) => haze(mul(c, 0.85), 0.22)), 0.4, ctx.seed + 482, null, (wx) => openAt(ctx, wx - ctx.x0) > 0.02);   // (open where its trunks are left out: leaves held by nothing)
    // under a gap in the ceiling a trunk's top would show, cut off in the sky: there the tree ends in a crown of its own
    for (const [x, i, w, top] of crowned) if (under(x + ctx.x0) === null) for (let k = 0; k < 4; k++) {
      const r = 4 + w * 0.6 + hash01(i * 5 + k, 487) * 3, bx = x + (k - 1.5) * r * 0.7, by = top + (k % 2 ? -r * 0.4 : r * 0.2);
      PW.leafBundle(L, bx, by, r, r * 0.8, ramp(haze(mul(R.fol[k % R.fol.length], 0.85), 0.22), 0.85 + 0.25 * hash01(i + k, 488)), { seed: i * 9 + k }); }
  } else if (rg === "frostspire") {
    const tops = fillRidge(L, ctx, H * 0.72, H * 0.1, 30, sd, R.mid, mul(R.mid, 0.82));
    const ice = PW.material("ice").colour;   // (each spire's ice as blue as it is thick: materials.js through)
    for (const [x, i, a, b] of scatter(ctx, 18, ctx.seed + regionSalt(ctx.region) + 340)) {
      if (a < 0.15 + 0.8 * fbm1((x + ctx.x0) / 170, ctx.seed + 349, 2)) continue;   // (in fields of them and bare stretches: one every 22 px read as a fence of crystal)
      const hh = 14 + Math.pow(b, 1.5) * 56, col = PW.through("ice", 1 + hh / 14 * (0.5 + hash01(i, 341)), ice), o = { lean: (hash01(i, 342) - 0.5) * hh * 0.22, split: (hash01(i, 343) - 0.5) * 1.2 };
      crystal(L, Math.floor(x), topAt(L, tops, x) + 3, hh, 3 + a * 5, col, true, o);
      if (hash01(i, 344) > 0.55) { const s2 = hash01(i, 345) > 0.5 ? 1 : -1;   // a smaller one grown beside it
        crystal(L, Math.floor(x + s2 * (4 + a * 4)), topAt(L, tops, x + s2 * 6) + 3, hh * (0.35 + hash01(i, 346) * 0.3), 2 + a * 2, PW.through("ice", 0.5 + hh / 14 * hash01(i, 347), ice), true, { lean: s2 * hh * 0.12, split: -s2 * 0.4 }); }
    }
    // the people of the passes (land.js settled 0.4): a chalet now and then on the lower slopes, its window lit at night - the
    // one warm point in a cold valley (windows everywhere a place has them)
    for (const [x, i, a] of scatter(ctx, 150, ctx.seed + regionSalt(ctx.region) + 348, 60)) if (a > 0.5) chalet(L, x, trunc(topAt(L, tops, x)) + 3, R, lights, !!R.snow, i);
  } else if (rg === "glimmerfen") {
    const tops = fillRidge(L, ctx, H * 0.68, H * 0.05, 40, sd, R.mid, mul(R.mid, 0.85), { soft: true, oct: 3 });
    // a fen's trees stand in carrs and alone with open water between: willows of every age and alders among them (one
    // willow of one size every thirty pixels read as a planted row)
    for (const [x, i, a, b] of scatter(ctx, 22, ctx.seed + regionSalt(ctx.region) + 350)) {
      if (a < 0.1 + 0.85 * fbm1((x + ctx.x0) / 140, ctx.seed + 351, 2)) continue;
      const gy = topAt(L, tops, x) + 2, h = trunc(11 + Math.pow(b, 1.4) * 26);
      if (hash01(i, 352) < 0.3) leafyTree(L, x, gy, 2.5 + b * 3, [R.fol[posmod(i + 1, R.fol.length)]], 1, i * 7 + 5, hash01(i, 353) > 0.5 ? "round" : "tall", ctx.season);   // an alder
      else willow(L, x, gy, h, R.fol[posmod(i, R.fol.length)], i, ctx.season === "winter");   // (by name only without a land state: willow reads PW.curLand)
    }
  } else if (rg === "skyreach") {
    const tops = fillRidge(L, ctx, H * 0.72, H * 0.16, 44, sd, R.mid, mul(R.mid, 0.78), { oct: 3, mesa: true, strata: true });
    for (const [x] of scatter(ctx, 110, ctx.seed + regionSalt(ctx.region) + 360)) {             // great arches cut in the cliffs
      const gy = trunc(topAt(L, tops, x)) + 4;
      L.faced([0, 0], () => L.rect(x - 14, gy - 26, x + 14, gy, mul(R.mid, 1.08)));   // a cliff face, square to us
      for (let y = Math.max(0, gy - 18); y < Math.min(L.H, gy); y++)
        for (let xx = Math.max(0, Math.floor(x - 10)); xx < Math.min(L.W, x + 10); xx++)
          if (Math.hypot(xx - x, y - (gy - 8)) < 9 || (Math.abs(xx - x) < 9 && y > gy - 8 && y < gy)) {
            const i = y * L.W + xx;
            L.rgb[i * 3] = L.rgb[i * 3 + 1] = L.rgb[i * 3 + 2] = 0; L.a[i] = 0;
          }
    }
    // the few who live here (land.js settled 0.2) live in the cliffs, as at Mesa Verde: rooms cut in a face, a lamp in one now
    // and then
    for (const [x, i, a] of scatter(ctx, 190, ctx.seed + regionSalt(ctx.region) + 362, 70)) if (a > 0.55) cliffRooms(L, x, trunc(topAt(L, tops, x)), R, lights, i);
  } else if (rg === "mycelium") {
    const tops = fillRidge(L, ctx, H * 0.72, H * 0.08, 40, sd, R.mid, mul(R.mid, 0.85), { soft: true, oct: 3 });
    for (const [x, i, a, b] of scatter(ctx, 28, ctx.seed + regionSalt(ctx.region) + 370)) {
      if (a < 0.3) continue;
      mushroom(L, x, topAt(L, tops, x) + 2, trunc(10 + b * 14), trunc(5 + a * 7), mul(R.fol[posmod(i, R.fol.length)], 0.8), undefined, undefined, false, i);
    }
  } else if (rg === "emberwood") {
    const tops = fillRidge(L, ctx, H * 0.70, H * 0.08, 40, sd, R.mid, mul(R.mid, 0.8), { soft: true, oct: 3 });
    village(L, ctx, R, tops, lights);
    const body = mul(R.mid, 1.05), crown = snowy ? [236, 236, 244] : mul(R.fol[1], 0.9);
    // a wood along the far hills seen as its crowns: a line of domes, each a crown 3-8 px across, standing in stands taller
    // and lower and thinning in the clearings - its top a row of scallops, each crown lit by its own dome (a noise 6 px
    // wide made its top a comb of teeth, and its facing from the outline's slope column by column striped the wood under
    // it). Crowns by world x (cells 5 px wide), so a piece's edge cuts none differently from either side.
    // (its stands end over several crowns, lower toward a clearing: at the zone field's old pace a wood dropped 30 px between
    // one crown and the next, a plumb wall)
    const ground = (wx) => H * 0.6 - fbm1(wx / 50, ctx.seed + 3, 2) * H * 0.08 + Math.max(0, 0.5 - PW.zoneAt(wx * 0.9, ctx.seed)) * H * 0.3
      + (ctx.open ? ctx.open(wx - ctx.x0) : 0) * H * 0.4;   // (and down into a vista's opening, crown by crown: it stood there as a plumb red wall)
    const crownAt = (x) => { const wx = x + ctx.x0; let best = 1e9, nx = 0, ny = -1;
      for (let c = Math.floor(wx / 5) - 2; c <= Math.floor(wx / 5) + 2; c++) {
        // (unlike sizes, spacing and heights - at one size every 5 px the crowns stood as a palisade; never a column between them)
        const big = hash01(c, ctx.seed + 34) < 0.3, cx = c * 5 + 2.5 + (hash01(c, ctx.seed + 31) - 0.5) * 3, r = (big ? 4.6 : 3.2) + hash01(c, ctx.seed + 32) * (big ? 3.2 : 1.6), u = (wx + 0.5 - cx) / r; if (Math.abs(u) >= 1) continue;
        const cy = ground(cx) + r * 0.5 + (hash01(c, ctx.seed + 33) - 0.5) * 5, top = cy - Math.sqrt(1 - u * u) * r;
        if (top < best) { best = top; nx = u; ny = -Math.sqrt(1 - u * u); } }
      return [best, nx, ny]; };
    for (let x = 0; x < L.W; x++) {
      const [cw, cnx, cny] = crownAt(x); if (cw > 1e8) continue;
      for (let y = Math.max(0, Math.ceil(cw)); y < tops[x] + 4 && y < L.H; y++) {
        if (snowy && !(hash2(Math.floor((x + ctx.x0) / 3), Math.floor(y / 3), 9) > 0.55)) continue;
        const k = y - cw; L.cn = true; L.cnx = Math.max(-0.8, Math.min(0.8, cnx * 0.8 * Math.exp(-k / 2))); L.cny = cny * Math.exp(-k / 2) * 0.85 - 0.1;   // (its crown's dome at the top, the wood's front below)
        L.put(y * L.W + x, y < cw + 2 ? crown : body);
      }
    }
    L.cn = false;
  } else if (rg === "saltglass") {
    // (a low swell to the crust's far edge: 4 px of rise drew it as a ruler line across the picture, a band)
    fillRidge(L, ctx, H * 0.70, H * 0.03, 70, sd, R.mid, mul(R.mid, 0.94), { soft: true, oct: 3 });
    // the great salt pillars (something large to arrive at between the vistas, Saltglass's own mass): stacks
    // left standing when the old sea's crust weathered down - banded pink and white in the strata they were laid in,
    // waisted where the wind cuts them, a harder cap on top; in groups, now and then two joined by an arch. At the
    // middle distance, so each is several travelers tall even there.
    for (const [x, i, a, b] of scatter(ctx, 260, ctx.seed + regionSalt(ctx.region) + 381, 90)) {
      if (a < 0.4) continue;
      const n = 1 + Math.floor(b * 3), base = trunc(H * 0.70) + 1;
      for (let k = 0; k < n; k++) {
        const px = x + (k - (n - 1) / 2) * (30 + hash01(i * 3 + k, 382) * 16), ph = 52 + hash01(i * 7 + k, 383) * 50 * (k === Math.floor(n / 2) ? 1.3 : 0.8);
        saltPillar(L, px, base, ph, 10 + hash01(i * 5 + k, 384) * 8, i * 13 + k, ctx.x0, snowy);
        if (hash01(i * 11 + k, 389) < 0.34) saltRooms(L, px, base, ph, i * 13 + k, lights);   // (some lived in: the salt-cutters')
      }
      if (n >= 2 && hash01(i, 385) > 0.5) saltArch(L, x - 13 - 8, x + 13 + 8, base - 40 - b * 10, i, snowy);
    }
    for (const [x, , a, b] of scatter(ctx, 18, ctx.seed + regionSalt(ctx.region) + 380)) {      // salt cones
      if (a < 0.45) continue;
      const h = 3 + b * 9;
      for (let r = 0; r < trunc(h); r++) {
        const w = (r + 1) * 0.7;
        L.faced((px) => [clamp((px + 0.5 - x) / Math.max(1, w), -1, 1) * 0.7, r < h * 0.4 ? -0.7 : -0.3], () => L.rect(x - w, H * 0.70 - h + r, x + w, H * 0.70 - h + r + 1, r < h * 0.4 ? [250, 248, 250] : [226, 218, 230]));   // a cone: its sides round, its upper part to the sky
      }
    }
  } else if (rg === "bramblemoor") {
    const tops = fillRidge(L, ctx, H * 0.71, H * 0.09, 46, sd, R.mid, mul(R.mid, 0.82), { soft: true, oct: 4 });
    if (!snowy || R.thin) for (let x = 0; x < L.W; x++) for (let y = Math.ceil(tops[x]) + 2; y < L.H; y++) {   // the moor in patches: heather, bracken, grass (in winter through thin snow)
      const i = y * L.W + x; if (!L.a[i]) continue;
      const v = fbm2((x + ctx.x0) / 22, y / 6, ctx.seed + 924, 2);
      // (through thin snow the heather shows in fewer, smaller patches broken into strokes: whole blots of it read as camouflage)
      const thinS = snowy && R.thin, br = !thinS || hash2((x + ctx.x0) >> 1, y, ctx.seed + 934) > 0.35;
      if (v > 0.62) L.put(i, ramp(R.mid, 1.08)); else if (v < (thinS ? 0.24 : 0.32) && br) L.put(i, mul(R.patch[0], 0.92)); else if (fbm2((x + ctx.x0) / 30, y / 5, ctx.seed + 933, 2) > (thinS ? 0.72 : 0.64) && br) L.put(i, mul(R.patch[1], 0.92));
    }
    for (const [x0, i, a] of scatter(ctx, 200, ctx.seed + regionSalt(ctx.region) + 925, 120)) {          // dry-stone walls following the lie of the land
      if (a < 0.4) continue;
      const len = 60 + a * 90, off = 4 + hash01(i, 926) * 10;
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(L.W, x0 + len); x++) { const y = Math.round(tops[x] + off + (x - x0) * 0.04);
        L.faced([0, -0.8], () => L.px(x, y, snowy ? [232, 234, 242] : [170, 164, 156]));
        L.faced([0, 0.1], () => L.px(x, y + 1, snowy ? [96, 90, 96] : [118, 112, 108])); }   // a wall's top, its face (in snow: white on top, its dark face the line across the hill)
    }
    village(L, ctx, R, tops, lights);
    for (const [x, i, a, b] of scatter(ctx, 60, ctx.seed + regionSalt(ctx.region) + 390)) {     // standing stones, dry-stone walls
      const gy = trunc(topAt(L, tops, x)) + 3;
      if (a > 0.6) {
        for (let s = 0; s < trunc(2 + b * 4); s++) {
          const sx = x + s * 6, hh = 6 + hash01(i * 7 + s, 3) * 8;
          L.faced(cylAt(sx + 1, 1.5), () => L.rect(sx, gy - hh, sx + 3, gy, [126, 124, 132])); L.faced([-0.3, -0.8], () => L.px(sx, gy - hh, [160, 158, 166]));   // a stone, round-shouldered
        }
      } else if (a > 0.3) {
        for (let wx = trunc(-20 - b * 20); wx < trunc(20 + b * 20); wx++) {
          const xx = x + wx;
          if (xx >= 0 && xx < L.W) {
            const ty = trunc(topAt(L, tops, xx)) + 5;
            L.faced([0, 0.1], () => L.px(xx, ty, [120, 116, 120]));
            L.faced([0, -0.8], () => L.px(xx, ty - 1, posmod(wx, 3) ? [150, 146, 150] : [110, 106, 110]));   // the wall's face, its coping stones
          }
        }
      }
    }
  } else if (rg === "tidewatch") {
    const chalk = R.mid, chalkDark = mul(R.mid, 0.86);
    const n = new Float64Array(L.W), on = [];
    // (at a beach the coast has come in nearer than this land: it ends there as its cliffs end anywhere, their flank turned
    // to the bay - Seven Sisters seen along the shore - not sunk: openingsOf)
    for (let x = 0; x < L.W; x++) { n[x] = fbm1((x + ctx.x0) / 90.0, ctx.seed + 5, 3) - 0.75 * openAt(ctx, x); on[x] = n[x] > 0.5; }
    // chalk downland: flat green tops that end in steep white faces (a headland, not a dome)
    // (the tops rise and dip as the Seven Sisters do; ruled lines, with flint every sixth row, would read as concrete)
    const tops = Array.from(n, (v, x) => H * 0.74 - Math.min(H * 0.1 + fbm1((x + ctx.x0) / 160, ctx.seed + 6, 2) * H * 0.05 - Math.abs(Math.sin((x + ctx.x0) / 47 + fbm1((x + ctx.x0) / 90, ctx.seed + 13, 2) * 3)) * H * 0.025, (v - 0.5) * H * 1.8));
    for (let x = 0; x < L.W; x++) {                     // chalk cliffs, capped with grass
      if (!on[x]) continue;
      // chalk as it really stands (the Seven Sisters): a white face with thin bands of flint running across,
      // narrow joint cracks running down, the face turned from the light in cool shade, and a ragged turf
      // edge overhanging the top
      // its face a facet turned as the cliff runs (left, right, or toward us), lit or shaded by where the light really is
      const slope = (x + 1 < L.W ? tops[x + 1] : tops[x]) - (x > 0 ? tops[x - 1] : tops[x]), fnx = slope < -0.15 ? -0.6 : slope > 0.15 ? 0.6 : 0;
      const face = mul(chalk, 0.94);
      const wx = x + ctx.x0, crack = hash01(Math.floor(wx / 2), ctx.seed + 9) > 0.86, crackLen = 6 + hash01(wx, ctx.seed + 10) * 16;
      const turf = 2 + Math.round(hash01(wx, ctx.seed + 11) * 2);
      for (let y = Math.max(0, Math.ceil(tops[x])); y < H * 0.80; y++) {
        const d = y - tops[x];
        const cap = R.fol[0];
        let c = d < 1 ? ramp(cap, 1.12) : d < turf ? mul(cap, 0.82) : d < turf + 1 ? mul(face, 0.62) : face;
        if (d >= turf + 1) {
          // the face fluted by the weather: ribs standing out in the light, cool gullies between running down from the
          // top a ragged way (big shapes of light and shade, not a pattern); flint only faintly, in a few uneven bands
          const flute = fbm1(wx / 6, ctx.seed + 14, 2), reach = (0.35 + 0.65 * hash01(Math.floor(wx / 5), ctx.seed + 15)) * (H * 0.8 - tops[x]);
          if (flute < 0.4 && d < reach) c = ramp(face, 0.8).map((v, q) => v * 0.82 + [150, 172, 206][q] * 0.18);
          else if (flute > 0.66) c = ramp(face, 1.06);
          if (Math.round(d + fbm1(wx / 30, ctx.seed + 12, 2) * 6) % 11 === 0 && fbm1(wx / 25, ctx.seed + 16 + Math.round(d), 2) > 0.55) c = mul(c, 0.88);   // a flint band, here and there
          if (crack && d < turf + crackLen) c = mul(face, 0.76);                                                                 // a joint crack
        }
        if (d < turf) { L.cn = true; L.cnx = 0; L.cny = -0.85; L.put(y * L.W + x, c); L.cn = false; }   // the turf on top faces the sky
        else { L.landMode = true; L.facetPx(x, y, c, fnx, 1.0, 0.7, -0.1); L.landMode = false; }   // (the chalk is the land paintLand brushes)
      }
    }
    for (const [x, i, a] of scatter(ctx, 2600, ctx.seed + regionSalt(ctx.region) + 395, 120)) {   // a lighthouse (~3 a watched day, in three designs)
      if (a < 0.4 || !on[xi(L, x)]) continue;
      const ty = trunc(topAt(L, tops, x)), d = Math.floor(hash01(i, 396) * 3);
      let top;
      if (d === 0) {                                    // tapering, banded red and white
        for (let r = 0; r < 30; r++) { const w = 4 - r * 0.06;
          L.rect(x - w, ty - r, x + w, ty - r + 1, Math.floor(r / 6) % 2 === 0 ? [240, 240, 236] : [200, 60, 60]);
          L.px(x + w - 1, ty - r, Math.floor(r / 6) % 2 === 0 ? [255, 255, 250] : [226, 90, 84]); }
        top = ty - 30;
      } else if (d === 1) {                             // squat grey stone, square, a railed gallery
        for (let r = 0; r < 20; r++) { L.rect(x - 4, ty - r, x + 4, ty - r + 1, r % 4 ? [150, 150, 146] : [128, 128, 126]); L.px(x + 3, ty - r, [176, 176, 170]); }
        L.rect(x - 6, ty - 21, x + 6, ty - 20, [70, 70, 76]); for (let gx = -6; gx <= 6; gx += 2) L.px(x + gx, ty - 22, [70, 70, 76]);
        top = ty - 21;
      } else {                                          // slim and white, a black lantern cap
        for (let r = 0; r < 36; r++) { const w = 2.6 - r * 0.03; L.rect(x - w, ty - r, x + w, ty - r + 1, [236, 236, 232]); L.px(x + w - 1, ty - r, [252, 252, 248]); }
        L.rect(x - 4, ty - 37, x + 4, ty - 36, [50, 50, 56]); L.rect(x - 2, ty - 44, x + 3, ty - 42, [40, 40, 46]); L.px(x, ty - 45, [40, 40, 46]);
        top = ty - 36;
      }
      L.material("lantern", () => L.rect(x - 2, top - 4, x + 3, top, [255, 240, 180], true)); (L.beams || (L.beams = [])).push([x, top - 2, 8]);   // flashing as the beam sweeps past (PW.beamFlash)
    }
  } else if (rg === "cinderveil") {
    fillRidge(L, ctx, H * 0.72, H * 0.14, 36, sd, R.mid, mul(R.mid, 0.75), { soft: true, oct: 4 });   // (what stands on these hills: MID_FEATURE.cinderveil)
  } else if (rg === "jadestep") {
    const tops = fillRidge(L, ctx, H * 0.72, H * 0.12, 50, sd, R.mid, mul(R.mid, 0.86), { soft: true, oct: 3 });
    village(L, ctx, R, tops, lights);
    const edge = R.flooded ? C(R.mid.map((v, i) => Math.round(v + (R.sky[0][i] - v) * 0.6))) : C(mul(R.mid, 1.25));   // flooded: the water shows the sky over the green, not white
    for (let x = 0; x < L.W; x++) for (let y = Math.max(0, Math.ceil(tops[x])); y < L.H; y++)
      if ((y - trunc(tops[x])) % 6 === 0) L.set(y * L.W + x, edge[0], edge[1], edge[2], R.flooded ? false : undefined);
  } else if (rg === "rustfield") {
    const tops = fillRidge(L, ctx, H * 0.72, H * 0.1, 40, sd, R.mid, mul(R.mid, 0.8), { soft: true, oct: 3 });
    const hz = (c, k = 0.18) => c.map((v, q) => Math.round(v * (1 - k) + R.mid[q] * k)), green = snowy ? [[222, 228, 238]] : R.fol.map((c) => hz(c));
    const brick = hz([176, 98, 74]), copper = hz([98, 164, 142]);
    for (const [x, i, a, b] of scatter(ctx, 90, ctx.seed + regionSalt(ctx.region) + 410)) {      // the old works in the grass: stacks and pipelines, long cold
      const gy = trunc(topAt(L, tops, x)) + 2;
      if (a > 0.55) {                                   // a brick stack, round and banded, ivy climbing it, no smoke; a stork's nest on some
        const top = gy - 24 - b * 16;
        L.material("brick", () => PW.limb(L, x, gy, x, top, 6, brick));   // a cylinder, lit by the light it stands in (brick: wet in rain)
        for (let y = top + 5; y < gy - 2; y += 7) for (let dx = -2; dx <= 2; dx++) if (L.alphaAt(x + dx, y)) { const j = (Math.round(y) * L.W + Math.round(x + dx)) * 3;
          L.rgb[j] *= 0.84; L.rgb[j + 1] *= 0.84; L.rgb[j + 2] *= 0.86; }   // its iron bands
        L.material("rust", () => { L.faced(cylAt(x, 4), () => L.rect(x - 4, top - 2, x + 4, top + 1, copper));
          L.facetRect(x, top - 2, x + 4, top - 1, copper, 0.6, 1.3, 1.0, -0.8); });   // its copper cap, lit on the light's side
        overgrow(L, x, Math.round(top + 4 + (1 - b) * 10), gy, 3, green, i * 17 + 411, { dens: 1.2, size: 0.9, fall: 0.9 });
        if (b > 0.72) nest(L, x, top - 2, R, 0.5);
      } else {                                          // a copper pipeline lying along the land on struts, green with age, creepers hanging from it
        let prev = null;
        for (let px = Math.floor(x - 30); px < x + 30; px++) {   // (the whole run, past the piece's edges too, so it is the same run in each)
          const py = Math.round(topAt(L, tops, px) - 5), y0 = prev === null ? py : Math.round(prev * 0.7 + py * 0.3); prev = y0;
          const rusty = fbm1((px + ctx.x0) / 6, ctx.seed + 412, 2) > 0.66;
          L.material("rust", () => PW.limb(L, px, y0 - 0.5, px + 1, y0 - 0.5, 3, rusty ? brick : copper));   // a cylinder lying along the land, weathered metal
          if (posmod(px + ctx.x0, 12) === 0) L.faced([0.3, 0], () => { for (let yy = y0 + 1; yy < topAt(L, tops, px) + 2; yy++) L.px(px, yy, hz([104, 76, 64])); });   // a strut down to the ground
          const hv = hash01(px + ctx.x0, ctx.seed + 413), gc = green[Math.floor(hv * 7) % green.length];
          if (fbm1((px + ctx.x0) / 9, ctx.seed + 414, 2) > 0.52) { L.faced([0, -0.8], () => L.px(px, y0 - 2, ramp(gc, hv > 0.5 ? 1.12 : 0.92)));
            if (hv > 0.7) L.hang(px, y0, () => L.faced([0.2, 0], () => { for (let q = 0; q < 2 + hv * 4; q++) L.px(px, y0 + q, q % 2 ? gc : ramp(gc, 0.85)); }), "leaf"); }   // creepers on top, hanging down
        }
      }
    }
  } else if (rg === "applewick") {                    // patchwork fields over the rolling hills, hedgerows between
    const tops = fillRidge(L, ctx, H * 0.69, H * 0.17, 95, sd, R.mid, mul(R.mid, 0.85), { soft: true, oct: 3 });   // (the patchwork rising as a broad quilted hillside)
    const crops = snowy ? [R.mid] : [R.mid, ramp(R.mid, 1.1), ramp(R.mid, 0.9), R.wheat, ramp([150, 120, 80], 1.0)], hedge = ramp(R.fol[0], 0.7);
    for (let x = 0; x < L.W; x++) {
      const wx = x + ctx.x0;
      // the fields each their own shape and size, as old hedged fields are - cells of a broken lattice, wide and flat as the
      // hillside is seen across (a grid sheared at one slope laid every hedge on every hill parallel: striped hills);
      // hedges where two fields meet, two wide; crop rows on some, along each field's own lie
      for (let y = Math.ceil(tops[x]) + 1; y < H; y++) {
        // (taller toward the hill's foot, as the nearer fields are; mostly grass and green crops, wheat and ploughland now and
        // then - rows of one height in five crops of like weight still read as bands)
        const e = crackle(wx / 1.7 + fbm1(wx / 90, ctx.seed + 791, 2) * 20, 2.4 * Math.pow(y - tops[x], 0.8), ctx.seed + 790), c = crops[Math.floor(Math.pow(e.v, 2.2) * crops.length)];
        L.px(x, y, !snowy && e.edge < 1.5 ? hedge : !snowy && e.v > 0.5 && posmod(y, 3) === 0 ? ramp(c, 0.94) : c);
      }
    }
    village(L, ctx, R, tops, lights);
  } else {                                              // greenmere
    const tops = hillsOf(L, ctx, R, 2, H * 0.71, sd) || fillRidge(L, ctx, H * 0.71, H * 0.1, 40, sd, R.mid, mul(R.mid, 0.85), { soft: true, oct: 3 });
    const spans = village(L, ctx, R, tops, lights);
    for (const [x, i, a, b] of scatter(ctx, 9, ctx.seed + regionSalt(ctx.region) + 380)) {
      if (a < 0.5 || spans.some(([p, q]) => x > p && x < q)) continue;   // the village has cleared its trees
      // (grown like its painted examples, as small as leafyTree's were: TREES.greenmere, its height by its depth)
      const r = 3 + b * 2, kind = ["oak", "beech", "hawthorn", "oak", "beech"][posmod(i, 5)];
      TREES.greenmere.draw(L, x, topAt(L, tops, x) + 3, r * 2.6 / TREE.h / (GROWN_H[kind] || 1), kind, i * 7 + 1, { ctx, R, lights, fol: [mul(R.fol[0], 0.9)], snow: snowy });
    }
    // Greenmere's great trees (one big mass of its own, as the Deepwood has its trunks): now and then an ancient
    // oak standing alone on the meadow hills, its crown as wide as a cottage row, far bigger than anything round it -
    // the same generator as every tree, only old (detail by its size: gen.js detailAt)
    for (const [x, i, a, b] of scatter(ctx, 520, ctx.seed + regionSalt(ctx.region) + 386, 120)) {
      if (a < 0.5 || spans.some(([p, q]) => x > p - 40 && x < q + 40)) continue;
      TREES.greenmere.draw(L, x, trunc(topAt(L, tops, x)) + 4, 1.5 + b * 0.5, "oak", i * 7919 + 33, { ctx, R, lights, snow: snowy });
    }
  }
  midDetail(L, ctx, R, lights);
  landmarks(L, ctx, R);
}

/* Detail in the middle distance (so the drop in detail from the near trees to the hills behind
 * is not sudden). Measured by tools/detail.js: far 18%, mid 36%, near 68% of pixels differing from a neighbour; the
 * mid layer is brought to about halfway. The same language as up close, smaller: the land in broad patches of a
 * lighter and a darker tone (clusters, never dither), copses of small leaf clusters on the slopes in the green
 * countries, boulders in the rocky ones, each lit like everything else. Per region: patch, woods, rocks (0..). */
const MID_DETAIL = {
  greenmere: [1, 1, 0], emberwood: [0.7, 1.3, 0], glimmerfen: [1, 0.6, 0], mycelium: [1, 0, 0.3], frostspire: [0.8, 0, 1],
  skyreach: [0, 0.7, 0.6], saltglass: [0.4, 0, 0.3], bramblemoor: [0.7, 0.35, 0.3], tidewatch: [0.6, 0.3, 0], cinderveil: [1, 0.8, 1],
  jadestep: [0.7, 0.35, 0], rustfield: [0.8, 0.55, 0.2], applewick: [0.6, 0.3, 0], reedwater: [1, 0.8, 0],
};
const LXsign = () => (PW.lightX ? PW.lightX() : 1);
/* paintLand's four strokes (value, hue pull, amount), and one laid on a pixel: from src at j into dst at i, 0..1. */
const STROKE_WARM = [255, 226, 150].map((v) => v / 255), STROKE_COOL = [80, 100, 150].map((v) => v / 255);
const LAND_STROKES = [[0.82, STROKE_COOL, 0.16], [0.92, STROKE_COOL, 0.07], [1.03, STROKE_WARM, 0.05], [1.13, STROKE_WARM, 0.14]];
function strokeOn(dst, i, src, j, t) {   // (matte: past full brightness the colour stops whole, hue kept - each channel clipped alone drained it to white)
  const v = [0, 1, 2].map((q) => (src[j + q] * (1 - t[2]) + t[1][q] * src[j + q] * 1.25 * t[2]) * t[0]), m = Math.max(1, v[0], v[1], v[2]);
  for (let q = 0; q < 3; q++) dst[i + q] = v[q] / m; }
PW.landStroke = (dst, i, k) => strokeOn(dst, i, dst, i, LAND_STROKES[k - 1]);   // (lighting.js: a recorded stroke k, laid on in place)
/* The land painted, not filled (flat colour looks bad, gotta be painterly): over the plain fill
 * of the hills, short horizontal dabs (texture in horizontal runs) in four tones, chosen by the form of
 * the land - the slope facing the sun lighter and warmer, the far slope darker and cooler, the crest catching the
 * light, the hollows below in shade - and by broad patches and a little chance, so the strokes vary like a brush's.
 * Only the land's own fill is painted (Layer.land); houses, trees and lights are left alone. */
function paintLand(L, ctx, R, crest, sd, k = 1, only = null) {
  const W = L.W, H2 = L.H, src = L.rgb.slice(), lx = LXsign(), TONE = LAND_STROKES;
  // the land is what the builder filled as land (Layer.landMode: fillRidge, the chalk, the islands; not their snow, not
  // what was drawn on it since), known as what it is - guessed from its colour, Jadestep's towers and
  // Tidewatch's sea would be taken for hillside
  const isLand = (i) => !!(L.land && L.land[i] === 1 && L.a[i] && !L.emit[i]);
  // neutral: the land's faces get their tone from the light (lighting.js, rule 16), so a stroke laid on them now would be
  // toned after it, not before; on them it is recorded (Layer.stroke: which of LAND_STROKES) and laid on right after the rules
  const rec = PW.NEUTRAL ? (L.stroke || (L.stroke = new Uint8Array(W * H2))) : null;
  // the land's form from a smoothed crest (a local slope makes stripes): facing the sun, lit; facing away, shaded
  // read from the ridge's own line where the layer has one (gen.js fillRidge: it runs on past this piece's edges), so the
  // land is shaded the same at a piece's edge from either side (a seam at every piece); else the drawn outline
  const PD = 40, crestAt = L.ridgeTop || ((x) => crest[Math.max(0, Math.min(W - 1, x))]);
  const sm = new Float32Array(W + 2 * PD);               // (index x + PD: from PD before the piece to PD after it)
  for (let x = -PD; x < W + PD; x++) { let a = 0; for (let d = -10; d <= 10; d++) a += crestAt(x + d); sm[x + PD] = a / 21; }
  const face = new Float32Array(W + 2 * PD);
  for (let x = -PD + 6; x < W + PD - 6; x++) face[x + PD] = Math.max(-1, Math.min(1, (sm[x + 6 + PD] - sm[x - 6 + PD]) / 12 * 2.2)) * lx;
  const paint = (x0, len, y, t) => { for (let x = Math.max(0, x0); x < Math.min(W, x0 + len); x++) {
    const i = y * W + x; if (!isLand(i)) continue;
    if (rec && L.rule && L.rule[i] && L.rule[i] !== 9) rec[i] = TONE.indexOf(t) + 1; else strokeOn(L.rgb, i * 3, src, i * 3, t); } };   // (a pixel lit by its facing alone takes it now)
  // the strokes lie on the world, not on the piece: each band of rows cut into cells of its own width from its own
  // offset, in world x, a stroke one cell long or (from an even cell, by its dice) two - so a stroke crossing a piece's
  // edge is the same stroke in both pieces (they began afresh at each piece's left edge, a speckled column at every seam).
  // A stroke is a dab two or three rows tall, its tone chosen once for the dab, its ends a pixel ragged row to row: laid
  // a row at a time with each row's own cells and dice, the strokes were 1-pixel dashes that read as scanlines at the
  // TV's distance (the)
  const bandOf = new Int16Array(H2), bandH = new Uint8Array(H2);
  // (far off, only: each face's patches run down its fall line, as a mountain's ribs and gullies do - snow and rock meet
  // along them, diagonal and steep: references/photos/alpenglow--mount-alpenglow.jpg)
  for (let y = 0, b = 0; y < H2; b++) { const bh = 2 + (hash01(b, sd + 17) > 0.6 ? 1 : 0); for (let k = 0; k < bh && y < H2; k++, y++) { bandOf[y] = y - k; bandH[y] = bh; } }
  const fall = (x) => { const q = Math.max(0, Math.min(W + 2 * PD - 7, x + PD)), d = (sm[Math.min(W + 2 * PD - 1, q + 6)] - sm[Math.max(0, q - 6)]) / 12;   // the fall line's lean
    return Math.max(-0.9, Math.min(0.9, d * 3)); };   // (dx a row down it: down-right where the crest falls to the right)
  if (only) {                                           // far off: two tones in shapes, each pixel its own, no dabs
    // (the patches' edges run down the fall line, clean as a painter's two values on a far range - dabs of any shape cut
    // them into blocks: wide ones a staircase of horizontal dashes, tall ones a mosaic;
    // the slope's light runs down the whole flank, so each mountain is a lit face and a shaded face, the patches breaking them)
    // where each pixel's fall line began, row by row (the line one row up passes f to the side: org[x] = the row above's
    // org at x + f(x)), so the gullies run down the fall lines and neighbouring columns stay neighbours, merging where the
    // lines converge. (Read at x - f(x) y instead, f changes column to column and y runs to 200, so neighbouring
    // columns read the noise far apart - one-pixel threads combed down every flank.) Rounded hills: none.
    const fl = new Float32Array(W), org = new Float32Array(W), nxt = new Float32Array(W);
    for (let x = 0; x < W; x++) { fl[x] = L.softLand ? 0 : fall(x); org[x] = x + ctx.x0; }
    for (let y = 0; y < H2; y++) {
      if (y) { for (let x = 0; x < W; x++) { const u = Math.max(0, Math.min(W - 1, x + fl[x])), u0 = Math.floor(u), u1 = Math.min(W - 1, u0 + 1), t = u - u0;
        nxt[x] = org[u0] * (1 - t) + org[u1] * t; } org.set(nxt); }
      for (let x = 0; x < W; x++) {
      const d = y - crestAt(x); if (d < 1) continue;
      // (steep faces in gullies down the fall line; a gentle hill's patches lie broad along its contours - stood tall there
      // they hung from every round crest as drips)
      // (gullies are the rock's: rounded, grown-over hills - heather, bracken, grass - lie in broad patches along their
      // contours however steep, and stood down the fall line they hung from every moor's crest as drips)
      const f = fall(x), af = L.softLand ? 0 : Math.max(0, Math.min(1, (Math.abs(f) / 3 - 0.25) / 0.5));   // (af: 0 on slopes under 14 degrees, 1 over 37)
      // the light and the shade from the face each pixel truly lies on (fillRidge's faces, L.faceX), whole down
      // the flank - a lit face and a shaded face, as Bierstadt's ranges stand; the crest's smoothed slope, fading a few
      // dozen rows down, only where nothing was recorded. The patches only break their edges: gullies down the fall line,
      // a little taller than wide (taller and at the face's full contrast, every flank was combed into vertical streaks
      // and drips)
      // (on a rounded hill the turn to either side lies only near its skyline - below it one sees the hill's front - so a
      // crest's light fades within a dozen rows there: held 34 rows down each column, its lit and shaded sides hung in blocks
      // with plumb edges under every turn of the crest)
      const j = y * W + x, fc = L.faceX && L.faceX[j] ? Math.max(-1, Math.min(1, L.faceX[j] * lx * 1.6)) : face[x + PD] * Math.exp(-Math.max(1, d) / (L.softLand ? 10 : 34));
      const v = 0.56 + 0.42 * fc + (d < 3 ? 0.16 : 0) - Math.min(0.12, Math.max(1, d) * 0.006)
        + 0.14 * k * (2 * fbm2(org[x] / (30 - 14 * af), y / (14 + 10 * af), sd + 12, 3) - 1);
      paint(x, 1, y, TONE[v < 0.5 ? only[0] : only[only.length - 1]]);
    } }
    return;
  }
  for (let y = 0; y < H2; y++) {
    const yb = bandOf[y], ym = yb + (bandH[y] >> 1);   // the band's first row (its dice) and its middle (its tone)
    const cw = 3 + Math.floor(hash01(yb, sd + 15) * 3), off = Math.floor(hash01(yb, sd + 16) * cw);
    const merge = (c) => posmod(c, 2) === 0 && hash2(c, yb, sd + 11) > 0.55;
    let c = Math.floor((ctx.x0 - off) / cw) - 2; if (merge(c - 1)) c++;   // (a stroke starts here: not the second half of one)
    for (;;) {
      const wx = c * cw + off, len = merge(c) ? 2 * cw : cw; let x0 = wx - ctx.x0; c += merge(c) ? 2 : 1;
      if (x0 >= W) break; if (x0 + len <= 0) continue;
      const cx = x0 + (len >> 1), d = ym - crestAt(cx);
      if (y - crestAt(cx) < 1) continue;
      const rag = hash2(wx, y, sd + 18), lo = rag > 0.8 ? 1 : 0, hi = rag < 0.2 ? 1 : 0;   // (a pixel off either end, row by row)
      {
        // big shapes of light and shade (sunlit swathes, shaded hollows) with ragged edges; the stroke's own chance only
        // nudges it across a boundary, so each shape is one tone and its edge breaks into strokes (the shapes twice as wide as
        // tall, as a swathe across a hillside is: four times, every middle hill lay in bands)
        const v = 0.56 + 0.3 * face[Math.max(0, Math.min(W + 2 * PD - 1, cx + PD))] * Math.exp(-Math.max(1, d) / 10) + (d < 3 ? 0.16 : 0) - Math.min(0.16, Math.max(1, d) * 0.008)
          + 0.34 * (fbm2((cx + ctx.x0) / 26, ym / 13, sd + 12, 3) - 0.5) * 2 * k + (hash2(wx, yb, sd + 13) - 0.5) * 0.12;
        const ti = v < 0.32 ? 0 : v < 0.5 ? 1 : v < 0.7 ? 2 : 3;
        paint(x0 + lo, len - lo + hi, y, TONE[ti]);
        if (ti < 3 && y === yb + bandH[y] - 1 && hash2(wx, yb, sd + 14) > 0.88) { paint(x0, 2, y, TONE[ti + 1]); paint(x0, 2, y - 1, TONE[ti + 1]); }   // a tuft catching the light (a 2x2 cluster, laid with the band's last row)
      }
    }
  }
}
/* Each country's own middle distance (the mid detail different in every environment), drawn over the
 * painted land and under the woods. */
const onLand = (L, x, y) => x >= 0 && x < L.W && y >= 0 && y < L.H && L.a[y * L.W + x] > 0 && !L.emit[y * L.W + x];
const landPx = (L, x, y, col, emit = false) => { x = Math.round(x); y = Math.round(y); if (onLand(L, x, y)) L.px(x, y, col, emit); };
const smoothCrest = (crest, r = 8) => {   // (beyond the piece's edges from the ridge, crest.ext, so it is the same either side of an edge)
  const W = crest.length, o = new Float32Array(W), at = (q) => q >= 0 && q < W ? crest[q] : crest.ext ? crest.ext(q) : crest[Math.max(0, Math.min(W - 1, q))];
  const sm = (x) => { let a = 0; for (let d = -r; d <= r; d++) a += at(x + d); return a / (2 * r + 1); };
  for (let x = 0; x < W; x++) o[x] = sm(x);
  o.ext = sm; return o; };
const skyMix = (R, c, k) => c.map((v, i) => Math.round(v + (R.sky[1][i] - v) * k));
const MID_FEATURE = {
  greenmere(L, ctx, R, crest, sd) {                     // hedgerows following the lie of the land, a tree in them now and then
    const sm = smoothCrest(crest), hedge = ramp(R.fol[0], 0.74), lit = ramp(R.fol[0], 0.98);
    for (const d of [8, 17]) for (let x = -4; x < L.W + 4; x++) {   // (a few past each edge: a tree in the hedge there reaches in)
      const wx = x + ctx.x0; if (fbm1(wx / 40, sd + d, 2) < 0.45 || hash2(wx >> 1, d, sd + 5) < 0.15) continue;   // gaps where fields meet, a ragged line
      const y = Math.round(topAt(L, sm, x) + d + (fbm1(wx / 25, sd + d + 1, 2) - 0.5) * 4), lump = hash2(wx >> 2, d, sd + 6) > 0.5;
      landPx(L, x, y, hedge); if (lump) landPx(L, x, y - 1, lit);
      if (hash2(wx, d, sd + 2) > 0.985) PW.leafBundle(L, x, y - 3, 2.6, 2.4, ramp(R.fol[0], 0.8), { seed: wx });
    }
  },
  reedwater(L, ctx, R, crest, sd, lights) {              // wet meadows: streams running down to the river, pollard willows and poplars
    // The water here keeps the rules the ground's does (land.js hasRiver): water runs downhill. Two channels ran along the
    // hillside's contour - which water cannot do - endless pale bands across the hills that read as more river beyond the
    // river. The streams run down the slopes toward the river and out of sight behind its bank; the narrowboats
    // are moored on the river itself (lakes.js).
    const sm = smoothCrest(crest), bank = ramp(R.mid, 0.7), water = PW.waterBody("water", [255, 255, 255], 0.3, bank);   // (a hill stream's water over its bed; the sky in it is the mirror's: reflect.js)
    // from a spring under the crest, down the fall line (a little to and fro), out of sight
    for (const [x, i, a, b] of scatter(ctx, 140, sd + 40)) {
      if (a < 0.4) continue;
      const x0 = Math.round(x), y0 = Math.round(topAt(L, sm, x0) + 4 + b * 4), lean = (hash01(i, sd + 41) - 0.5) * 0.5;
      // where the hillside is steep the water breaks over a ledge: a little cascade, a white step and its foam (the steeper
      // the flank - its crest's slope here - the more steps)
      const steep = Math.min(1, Math.abs(topAt(L, sm, x0 + 8) - topAt(L, sm, x0 - 8)) / 10), white = [226, 236, 242];
      for (let y = y0; y < L.H; y++) {
        const u = y - y0, cx = Math.round(x0 + lean * u + Math.sin(u * 0.35 + i) * 1.5);
        if (!onLand(L, cx, y)) continue;
        const step = u > 2 && u < 22 && u % 6 < 2 && hash01(i * 13 + Math.floor(u / 6), sd + 42) < steep * 0.8;
        if (step) { L.faced([0, 0], () => { landPx(L, cx, y, white); if (u % 6 === 1) landPx(L, cx + 1, y, mixc(white, water, 0.4)); }); continue; }
        L.material("water", () => L.faced([0, -0.6], () => landPx(L, cx, y, water)));   // (no painted glint every fifth row: a sparkle that stood still)
        if (u > 6) L.faced([0, -0.3], () => landPx(L, cx + 1, y, bank));   // (it cuts a little bank as it runs down)
      }
    }
    for (const [k, d0] of [[0, 9], [1, 19]]) for (const [x, i, a, b] of scatter(ctx, 26, sd + 10 + k)) {
      if (a < 0.45) continue; const xx = Math.round(x), gy = Math.round(topAt(L, sm, xx) + d0 + (fbm1((xx + ctx.x0) / 90, sd + k, 2) - 0.5) * 8) - 1;   // (in two rows along the hill)
      if (b > 0.6) genTree(L, xx, gy, i * 17 + k, R.fol, 1, ctx.season, { kind: "poplar", size: 0.34 });
      else willow(L, xx, gy, trunc(9 + b * 6), R.fol[posmod(i, R.fol.length)], i, ctx.season === "winter");   // (by name only without a land state: willow reads PW.curLand)
    }
  },
  glimmerfen(L, ctx, R, crest, sd) {                     // open pools holding the sky, reed beds round them, mist lying low
    const sm = smoothCrest(crest), rim = ramp(R.mid, 0.6), pool = PW.waterBody("water", [255, 255, 255], 0.6, ramp(R.mid, 0.5)), reed = ramp(R.fol[0], 0.7), tip = [120, 96, 70];
    for (const [x, i, a, b] of scatter(ctx, 48, sd + 1)) {
      if (a < 0.3) continue;
      const cx = Math.round(x), cy = Math.round(topAt(L, sm, cx) + 6 + b * 14), rx = 7 + a * 12, ry = 1.6 + b;
      for (let y = Math.floor(cy - ry); y <= cy + ry + 1; y++) for (let xx = Math.floor(cx - rx); xx <= cx + rx; xx++) {
        const e = ((xx - cx) / rx) ** 2 + ((y - cy) / ry) ** 2; if (e > 1.15) continue;
        const lip = e > 0.8 && y > cy;
        L.material(lip ? null : "water", () => L.faced(lip ? [0, -0.3] : [0, -0.92], () => landPx(L, xx, y, lip ? rim : pool)));   // (its glints on the world, not the piece)   // a pool flat to the sky, its near lip
      }
      L.faced([0.3, -0.2], () => { for (let k = 0; k < 6 + a * 8; k++) { const rx2 = Math.round(cx + (hash01(i * 9 + k, sd) - 0.5) * rx * 2.4), h = 2 + Math.floor(hash01(i * 7 + k, sd + 1) * 3), by = cy + Math.round(ry);
          for (let j = 0; j < h; j++) landPx(L, rx2, by - j, j === h - 1 ? tip : reed); } });   // reeds, round
    }
    const mist = skyMix(R, [230, 236, 236], 0.2);
    for (let x = 0; x < L.W; x++) { const wx = x + ctx.x0, m = fbm1(wx / 50, sd + 7, 2); if (m < 0.5) continue; const y = Math.round(sm[x] + 4 + (m - 0.5) * 6);
      for (let j = 0; j < 2; j++) { const i = (y + j) * L.W + x; if (onLand(L, x, y + j) && hash2(wx >> 2, y + j, sd + 8) > 0.3) { const q = i * 3;
          for (let c = 0; c < 3; c++) L.rgb[q + c] = L.rgb[q + c] * 0.6 + mist[c] / 255 * 0.4; } } }
  },
  cinderveil(L, ctx, R, crest, sd, lights) {             // mineral stains on the ash, organ-pipe outcrops, terraced springs steaming, crystals, fumaroles
    const sm = smoothCrest(crest), snowy = !!R.snow, STAIN = [[226, 200, 96], [110, 182, 160], [190, 170, 206]];
    if (!snowy) for (let x = 0; x < L.W; x++) for (let y = Math.ceil(crest[x]) + 2; y < Math.min(L.H, sm[x] + 34); y++) {      // sulphur, copper-green and pale ash, in broad patches of short strokes
      const wx = x + ctx.x0, v = fbm2(wx / 38, y / 7, sd + 2, 3); if (v < 0.6 || !onLand(L, x, y)) continue;
      const st = STAIN[Math.floor(fbm1(wx / 170, sd + 9, 2) * 2.99)], q = (y * L.W + x) * 3, t = (v > 0.7 ? 0.42 : 0.22) * (hash2(wx >> 2, y, sd) > 0.5 ? 1.1 : 0.9);
      for (let c = 0; c < 3; c++) L.rgb[q + c] = L.rgb[q + c] * (1 - t) + st[c] / 255 * t;
    }
    for (const [x, i, a, b] of scatter(ctx, 54, sd + 3)) {
      if (a < 0.3) continue; const cx = Math.round(x), gy = Math.round(topAt(L, sm, cx) + 6 + b * 14); if (gy >= L.H - 2) continue;
      const pick = hash01(i, sd + 5);
      if (pick < 0.34) {                                 // an outcrop of columns, tallest in the middle
        const hw = 8 + a * 12, hmax = 6 + b * 9;
        organPipes(L, x - hw, x + hw, gy, (px) => hmax * (1 - Math.pow(Math.abs(px - x) / hw, 2)), sd + i, { cw: 2, col: ramp(R.mid, 0.8), snow: snowy });
      } else if (pick < 0.56) {                          // a terraced spring
        springTerraces(L, x, gy, 7 + a * 6, 3, 2, sd + i, { snow: snowy });
      } else if (pick < 0.9) {                           // (its crystals stand as its woods do: mid's small stands, TREES)
      } else if (crest[cx] < L.H - 30) (L.smoke || (L.smoke = [])).push([cx, Math.round(crest[cx]) + 1, 1]);   // a fumarole on the crest (a thread of lava begun on a hill's top read as an orange squiggle)
    }
  },
  saltglass(L, ctx, R, crest, sd) {                      // the salt crust cracked into plates, mirror pools between
    const line = [246, 238, 240], pool = PW.waterBody("water", [255, 255, 255], 0.03, PW.material("salt").colour);   // (a film over the salt: the sky in it the mirror's)
    for (let x = 0; x < L.W; x++) for (let y = Math.ceil(crest[x]) + 2; y < L.H; y++) {
      if (!onLand(L, x, y)) continue; const wx = x + ctx.x0, d = y - crest[x], cw = 10 + d * 0.8, ch = 3 + d * 0.15;   // plates widen toward us
      const gx = Math.floor((wx + hash01(Math.floor(y / ch), sd) * cw) / cw), gy = Math.floor(y / ch);
      const ex = posmod(wx + hash01(gy, sd) * cw, cw), ey = posmod(y, ch);
      // (a rim only round some plates, so they group into larger shapes: every plate's rim was a field of 1-px speckle)
      if ((ex < 1 || ey < 0.6) && hash2(gx, gy, sd + 3) > 0.4) L.faced([0, -0.85], () => L.px(x, y, hash2(gx, gy, sd + 1) > 0.8 ? ramp(line, 0.9) : line));   // the plates' raised rims, the brine between: flat to the sky
      else if (hash2(gx, gy, sd + 2) > 0.9) L.material("water", () => L.faced([0, -0.92], () => L.px(x, y, ey > ch - 1.2 ? ramp(pool, 0.9) : pool)));
    }
  },
  frostspire(L, ctx, R, crest, sd) {                     // snow lingering in the high hollows, grey scree below the crags
    const snow = [236, 240, 248], shade = [196, 206, 228], scree = [140, 144, 150], sm = smoothCrest(crest);
    // (the patches run down the fall line, as gullies of snow and fans of scree do: stretched along the rows they lay in
    // horizontal smears)
    for (let x = 0; x < L.W; x++) { const lean = Math.max(-0.9, Math.min(0.9, (sm.ext(x + 5) - sm.ext(x - 5)) / 10 * 3));
      for (let y = Math.ceil(crest[x]) + 1; y < Math.min(L.H, crest[x] + 22); y++) {
      if (!onLand(L, x, y)) continue; const wx = x + ctx.x0, d = y - crest[x], v = fbm2((wx - lean * d) / 7, y / 16, sd + 2, 3) + (8 - d) * 0.025;
      if (v > 0.66) L.px(x, y, (hash2(wx >> 1, y, sd) > 0.7 || v < 0.7) ? shade : snow);
      else if (v < 0.3 && hash2(wx >> 2, y, sd + 1) > 0.4) L.px(x, y, hash2(wx, y, sd + 3) > 0.5 ? scree : ramp(scree, 0.85));
    } }
  },
  mycelium(L, ctx, R, crest, sd) {                       // faint glowing threads through the ground, puffballs in clusters
    const sm = smoothCrest(crest), glow = R.fol[0].map((v) => Math.min(255, v * 0.6 + 110));
    for (const [x, i, a] of scatter(ctx, 40, sd + 1)) {
      if (a < 0.5) continue; let px = Math.round(x), py = topAt(L, sm, px) + 6 + a * 14;
      for (let k = 0; k < 30; k++) { px += 1; py += (hash01(i * 31 + k, sd) - 0.5) * 1.6; if (hash01(i * 7 + k, sd + 2) > 0.25) L.material("glowcap", () => landPx(L, px, py, glow, true)); }   // faint: glowcap's own light
    }
    for (const [x, i, a, b] of scatter(ctx, 30, sd + 3)) {
      if (a < 0.45) continue; const cx = Math.round(x), gy = Math.round(topAt(L, sm, cx) + 5 + b * 14);
      for (let k = 0; k < 3; k++) PW.blob(L, cx + k * 3 - 3, gy - (k === 1 ? 2 : 1), 1.6 + (k === 1 ? 0.6 : 0), 1.4, [232, 224, 214], { seed: i * 3 + k, rough: 0.1 });
    }
  },
};
function midDetail(L, ctx, R, lights) {
  const [patch, woods, rocks] = MID_DETAIL[ctx.region] || [0.6, 0, 0], W = L.W, sd = ctx.seed + regionSalt(ctx.region) + 950;
  const crest = new Float32Array(W);
  for (let x = 0; x < W; x++) { let y = 0; while (y < L.H && !L.a[y * W + x]) y++; crest[x] = L.ridgeTop ? L.ridgeTop(x) : y; }   // the land's own line (not the houses and trees on it)
  if (L.ridgeTop) crest.ext = L.ridgeTop;               // (beyond the piece's edges: the ridge's line, regions.js topAt)
  if (patch > 0) paintLand(L, ctx, R, crest, sd, patch);
  if (MID_FEATURE[ctx.region]) MID_FEATURE[ctx.region](L, ctx, R, crest, sd + 40, lights);
  const fol = R.fol && !R.snow ? R.fol : null;
  // small woods of real trees (the same generator as the near ones), sized to their depth: the mid layer moves at
  // 0.45 of the near layer's speed, so its trees stand at about 0.45 of the near trees' size, not a tenth of it
  const T = TREES[ctx.region] || TREES.tree;             // (crystals in Cinderveil, pillars in Skyreach: TREES)
  if (woods > 0 && (fol || T.stone)) for (const [x, i, a, b] of scatter(ctx, 64 / woods, sd + 1)) {
    if (a < 0.35) continue;
    const n = 1 + Math.floor(b * 4);
    for (let k = 0; k < n; k++) {
      const tx = Math.round(x + (k - (n - 1) / 2) * (9 + hash01(i * 7 + k, sd + 3) * 6)), c = topAt(L, crest, tx);
      if (c >= L.H - 6) continue;
      const gy = c + 4 + hash01(i * 5 + k, sd + 4) * 6;
      for (let dx = -4; dx <= 4; dx++) { const px = tx + dx, j = Math.round(gy) * W + px;   // the grass at its foot shut in from the sky (its cast shadow is the light's: step 8)
        if (px >= 0 && px < W && Math.abs(dx) < 4 - (dx & 1)) L.occlude(j, 0.45 - Math.abs(dx) * 0.06); }
      const sz = TREE.mid[0] + hash01(i * 3 + k, sd + 5) * TREE.mid[1], sd3 = i * 131 + k * 17 + ctx.seed;
      (L.casters || (L.casters = [])).push([tx, Math.round(gy), sz * (T.stone ? 1.25 : 1)]);   // its shadow on the grass is cast by the light (engine.landShade)
      if (T.stone) T.draw(L, tx, gy, sz * 1.25, T.kinds[Math.floor(hash01(i * 11 + k, sd + 6) * T.kinds.length)], sd3, { ctx, R, lights, toward: R.mid, snow: !!R.snow, a: 0, i });
      else if (T.grown) T.draw(L, tx, gy, sz, T.kinds[Math.floor(hash01(i * 11 + k, sd + 6) * T.kinds.length)], sd3, { ctx, R, lights, fol: fol.map((f) => f.map((v, q) => v * 0.85 + R.mid[q] * 0.15)), a: 0, i });
      else genTree(L, tx, gy, sd3, fol.map((f) => f.map((v, q) => v * 0.85 + R.mid[q] * 0.15)), 1, ctx.season,
        { size: sz, kind: ["oak", "oak", "birch", "bushy", "poplar"][Math.floor(hash01(i * 11 + k, sd + 6) * 5)] });
    }
  }
  if (rocks > 0) for (const [x, i, a, b] of scatter(ctx, 30 / rocks, sd + 7)) {     // boulders, lit on top
    if (a < 0.45) continue;
    const cx = Math.round(x), y = topAt(L, crest, cx) + 3 + b * 10;
    if (y >= L.H - 3 || !L.a[Math.round(y) * W + xi(L, cx)]) continue;
    const r = 1.6 + a * 2;
    PW.boulder(L, cx, Math.round(y + .7*r), r, .7*r, ramp(R.mid, 1.06), i*11, {snow:R.snow});
  }
}

/* A village on the far hills: a huddle of small houses on the ridge, a steeple sometimes, a few
 * windows lit (emissive, so they glow at dusk and at night). Pale walls, roofs a step darker, all in
 * the hills' own colours so the haze takes them like the land. */
function village(L, ctx, R, tops, lights) {
  const spans = [];
  for (const [x, i, a, b] of scatter(ctx, 520, ctx.seed + regionSalt(ctx.region) + 700, 60)) {
    if (a < 0.45) continue;
    // the walls a step lighter than the hill they stand on, never more: cream plaster on Emberwood's dark red slopes came
    // out far paler than the land and the houses floated up the mountain like ghosts
    const lumOf = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, cream0 = [236, 226, 204].map((v, k) => v * 0.7 + R.mid[k] * 0.3);
    const n = 3 + Math.floor(b * 5), cream = cream0.map((v) => v * Math.min(1, lumOf(R.mid) * 1.35 / lumOf(cream0)));
    const wall = ramp(cream, 1.05), wallD = ramp(cream, 0.85), roof = ramp([170, 84, 62].map((v, k) => v * 0.75 + R.mid[k] * 0.25), 0.85);
    // the light comes from the upper right, as everywhere: the right wall lit, the left in shade; the roof's right
    // pitch lit, its ridge brightest; roofs of tile, slate or thatch
    const steeple = (hx, gy, tall = 11) => {
      // a square tower: its left side, its face, its right side lit (it had the right side shaded, against the light)
      for (let y = gy - tall; y < gy; y++) { L.facetPx(hx, y, cream, -0.7, 1.05, 0.85, 0); L.faced(FRONT, () => L.px(hx + 1, y, wall)); L.facetPx(hx + 2, y, cream, 0.7, 1.05, 0.85, 0); }
      L.faced((px) => [px < hx + 1 ? -0.55 : px > hx + 1 ? 0.55 : 0, -0.6], () => { for (let r = 0; r < 5; r++) L.rect(hx + Math.floor(r / 2.5), gy - tall - 5 + r, hx + 3 - Math.floor(r / 2.5), gy - tall - 4 + r, roof);
        L.px(hx + 1, gy - tall - 6, roof); });   // its spire
    };
    const house = (hx, gy, w, h, k, o = {}) => {
      if (!o.noTree && hash01(i * 11 + k, 707) > 0.6) PW.leafBundle(L, hx - 2, gy - h - 1, 3.2, 3, ramp(R.fol ? R.fol[0] : R.mid, 0.8), { seed: i * 17 + k });   // a tree tucked behind
      const rk = hash01(i * 19 + k, 708), rc = o.roof || (rk < 0.55 ? roof : rk < 0.8 ? ramp([96, 104, 122].map((v, q) => v * 0.8 + R.mid[q] * 0.2), 0.95) : ramp([190, 160, 96].map((v, q) => v * 0.8 + R.mid[q] * 0.2), 0.95));
      const wl = o.wall || wall, wd = ramp(wl, o.wall ? 0.82 : 0.81);   // the shaded wall a step down its own ramp (a facet rule can then give it back exactly)
      const turn=(hash01(i*19+k,1778)-.5)*2.4, side=Math.max(1,Math.round(w*.56*Math.abs(Math.sin(turn))));
      const joint=hx+(turn>0?side:w-side);
      L.panel("plaster",1,()=>{
        for(let a=hx;a<hx+w;a++){
          const nx=(a<joint)===(turn>0)?-Math.sign(turn)*Math.cos(turn):Math.sin(turn);
          for(let y=gy-h;y<gy;y++) L.hit(a,y,2-Math.abs(a-joint)*Math.abs(nx),nx,0,wl);
        }
      });
      const N = PW.NEUTRAL;                              // neutral: one tone each, the facings recorded; the light shades them
      const rh = o.rh || 3;
      for (let r = 0; r < rh; r++) { const a0 = hx - 1 + r, a1 = hx + w + 1 - r, mid = Math.round((a0 + a1 + Math.sin(turn)*(a1-a0)*.45) / 2);
        L.facetRect(a0, gy - h - rh + r, mid, gy - h - rh + 1 + r, rc, -0.55, 1.18, 1.0, -0.6);
        L.facetRect(mid, gy - h - rh + r, a1, gy - h - rh + 1 + r, rc, 0.55, 1.18, 1.0, -0.6); }   // the pitches: facets
      L.rect(hx + 1, gy - h - rh, hx + w - 1, gy - h - rh + 1, ramp(rc, 1.3));                              // the ridge
      if (o.noChimney) return;
      if (hash01(i * 23 + k, 709) > 0.55) { L.faced(FRONT, () => { L.px(hx + w - 2, gy - h - 4, ramp(wallD, 0.7));
          L.px(hx + w - 2, gy - h - 5, ramp(wallD, 0.7)); });   // a chimney, and its smoke (engine.js)
        if (hash01(i * 29 + k, 710) > 0.4) (L.smoke || (L.smoke = [])).push([hx + w - 2, gy - h - 6]); }
      if (hash01(i * 3 + k, 705) > 0.4) { const wx = hx + 1 + Math.floor(hash01(i + k, 706) * (w - 2)); L.material("lamp glass", () => L.px(wx, gy - 2, [255, 206, 120], true)); }
    };
    const groundAt = (hx) => Math.round(topAt(L, tops, hx)) + 2;
    // four ways a settlement sits on the hills (seen ~135 times a watched day, so in shapes that differ):
    // a row along the ridge, a huddle climbing to its church, a farmstead, a hamlet with its windmill
    const layout = Math.floor(hash01(i, 711) * 4);
    if (layout === 1) {                                 // a huddle around the church, the houses stepping up to it
      spans.push([x - n * 4 - 6, x + n * 4 + 6]);
      for (let k = 0; k < n; k++) {
        const u = (k - (n - 1) / 2) / Math.max(1, (n - 1) / 2), hx = Math.round(x + u * n * 3.2), gy = groundAt(hx) - Math.round((1 - Math.abs(u)) * 3);
        if (k === Math.floor(n / 2)) { house(hx - 4, gy + 1, 8, 5, k, { noChimney: true }); steeple(hx + 3, gy, 13); continue; }
        house(hx, gy, 5 + Math.floor(hash01(i * 7 + k, 703) * 2), 4, k);
      }
    } else if (layout === 2) {                          // a farmstead: the house, a big barn, haystacks, a fence
      spans.push([x - 22, x + 24]);
      house(x - 18, groundAt(x - 18), 7, 5, 0);
      const barn = ramp([150, 72, 56].map((v, q) => v * 0.75 + R.mid[q] * 0.25), 0.95);
      house(x - 8, groundAt(x - 8), 13, 6, 1, { wall: barn, roof: ramp([96, 90, 86].map((v, q) => v * 0.8 + R.mid[q] * 0.2), 0.95), rh: 4, noTree: true, noChimney: true });
      L.faced(FRONT, () => L.rect(x - 2, groundAt(x - 2) - 4, x + 1, groundAt(x - 2), ramp(barn, 0.6)));   // the barn door
      const hay = ramp([214, 184, 110].map((v, q) => v * 0.8 + R.mid[q] * 0.2), 1);
      for (let k = 0; k < 2 + Math.floor(b * 2); k++) PW.blob(L, x + 10 + k * 5, groundAt(x + 10 + k * 5) - 2, 2.4, 2.2, hay, { seed: i * 5 + k, rough: 0.2 });
      L.faced(FRONT, () => { for (let fx = x - 22; fx < x + 24; fx++) { const gy = groundAt(fx) + 2; if (fx % 4 === 0) L.px(fx, gy - 1, ramp(wallD, 0.6));
          L.px(fx, gy - 2, ramp(wallD, 0.75)); } });   // the fence along the field
    } else if (layout === 3) {                          // a hamlet with its windmill, the sails turning with the wind
      spans.push([x - 16, x + 18]);
      house(x - 14, groundAt(x - 14), 6, 4, 0); house(x + 8, groundAt(x + 8), 7, 5, 1);
      const gy = groundAt(x), mill = ramp(cream, 0.95);
      millBody(L,x,gy,12,2.6,mill);
      L.panel("slate",2,()=>L.faced(ROOF,()=>L.rect(x-2,gy-14,x+3,gy-12,roof)));
      L.live(["mill", x + 0.5, gy - 13, hash01(i, 712) * 6.28, 6], () => { for (const [dx, dy] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) for (let j = 1; j <= 5; j++) L.px(x + dx * j * 0.7, gy - 13 + dy * j * 0.7, [210, 200, 180]); });
    } else {                                            // a row along the ridge, a steeple sometimes
      spans.push([x - n * 4 - 6, x + n * 4 + 6]);
      for (let k = 0; k < n; k++) {
        const hx = Math.round(x - n * 4 + k * 8 + (hash01(i * 13 + k, 701) - 0.5) * 3), gy = groundAt(hx);
        if (k === Math.floor(n / 2) && hash01(i, 702) > 0.5) { steeple(hx, gy); continue; }
        house(hx, gy, 6 + Math.floor(hash01(i * 7 + k, 703) * 3), 4 + Math.floor(hash01(i * 5 + k, 704) * 2), k);
      }
    }
  }
  return spans;
}

/* From the catalog: things on the middle distance, rare enough to notice. */
Object.assign(PW,{landmarks,kitRuns,fgGround,treeLine});
function roundPost(L,x,top,bottom,r,col,mat="wood"){
  L.material(mat,()=>PW.lathe(L,x,top,bottom-top,()=>[0,r],
    (px,py,z,nx,ny)=>L.hit(px,py,z,nx,ny,col)));
}
function rail(L,x0,x1,y,h,col,mat="wood"){
  L.material(mat,()=>{
    for(let j=0;j<h;j++){
      const v=(2*j+1-h)/h,z=h*.5*Math.sqrt(1-v*v);
      for(let x=x0;x<x1;x++) L.hit(x,y+j,z,0,v,col);
    }
  });
}
PW.rail=rail;
function landmarks(L, ctx, R) {
  const rg = ctx.region, base = trunc(H * 0.71);
  if (rg === "skyreach" || rg === "greenmere" || rg === "rustfield") {
    for (const [x, , a, b] of scatter(ctx, 14000, ctx.seed + 700, 160)) {         // a giant's sword in the hillside (about once a watched day)
      if (a < 0.5) continue;
      const lean = (b - 0.5) * 0.5, len = 46 + b * 20, rust = [140, 92, 70];
      L.material("rust",()=>{
        for(let r=0;r<len;r++) for(let i=-3;i<3;i++){
          const bevel=Math.sign(i+.5)*.7;
          L.hit(x+lean*r+i,base-r,3-Math.abs(i+.5),bevel,bevel*lean,rust);
        }
      });
      const gx=Math.round(x+lean*len), gy=Math.round(base-len);
      rail(L,gx-11,gx+12,gy-3,3,[96,80,70],"metal");
      roundPost(L,gx,gy-14,gy-3,2.5,[90,66,52]);
      rail(L,gx-4,gx+5,gy-18,4,[110,90,76],"rust");
    }
  }
  if (rg === "skyreach" || rg === "saltglass") {
    for (const [x, , a, b] of scatter(ctx, 5000, ctx.seed + 710, 160)) {          // the ribs of something vast
      if (a < 0.45) continue;
      const bone = rg === "saltglass" ? [236, 230, 214] : [226, 214, 188];
      for (let k = 0; k < 7; k++) {
        const rx = x + k * 11, rh = 20 + Math.sin(k / 6 * Math.PI) * (14 + b * 10);
        PW.specimen(L,rx,base,rh,k,"rib",bone);
      }
      rail(L,x-4,x+78,base-3,3,bone,"bone");
    }
  }
  if (rg === "greenmere" || rg === "skyreach") {
    for (const [x, , a, b] of scatter(ctx, 9000, ctx.seed + 730, 120)) {          // a clockwork sentinel, overgrown with flowers
      if (a < 0.5) continue;
      const rust = [150, 96, 70], dark = [110, 70, 54];
      for(const [dx,top,bottom,r,col] of [
        [-6,30,0,3,rust],[7,30,0,3,rust],[0,58,30,12.5,rust],[0,72,58,7.5,rust],
        [-15,56,28,3,dark],[16,56,34,3,dark]
      ]) roundPost(L,x+dx,base-top,base-bottom,r,col,"rust");
      L.material("metal",()=>{
        for(let k=0;k<4;k++) for(let j=0;j<3;j++) for(let i=0;i<3;i++){
          const dx=-9+k*6+i;
          L.hit(x+dx,base-52+j,1+Math.sqrt(156.25-dx*dx),dx/13,(j-1)*.44,dark);
        }
      });
      L.material("lamp glass",()=>L.hit(x+3,base-66,7,.4,0,[255,120,80],b>.6));
      L.material("leaf",()=>{
        for(let k=0;k<24;k++){
          const y=Math.round(hash01(k,732)*42), r=y>=28?7.5:12.5;
          const dx=Math.round((hash01(k,731)-.5)*(2*r-1));
          L.hit(x+dx,base-30-y,1+Math.sqrt(r*r-dx*dx),dx/r,0,
            [[240,200,220],[250,230,120],[120,180,90]][k%3]);
        }
      });
    }
    for (const [x, , a, b] of scatter(ctx, 8000, ctx.seed + 740, 120)) {          // a ship on a hill, far from any water
      if (a < 0.5) continue;
      const wood = [120, 86, 60];
      L.material("wood",()=>PW.lathe(L,x,base-12,10,j=>[-.25*j,26-1.75*j],
        (px,py,z,nx,ny,j)=>{
          const d=Math.hypot(nx,ny,3*Math.sqrt(Math.max(0,1-nx*nx-ny*ny)));
          L.hit(px,py,z/3-(j%3===2?.6:0),nx/d,ny/d,wood);
        }));
      roundPost(L,x-1,base-50,base-12,1,[100,76,56]);
      L.panel("wood",.5,()=>L.faced(PW.segFacing(x-1,base-44,x+18,base-30,.5),
        ()=>L.line(x-1,base-44,x+18,base-30,[100,76,56])));
      L.material("cloth",()=>{
        for(let j=0;j<18;j++) for(let i=0;i<2+j*.6;i++){
          const u=i/(2+j*.6), dx=.9*(2*u-1), dy=-.54*u*u, d=Math.hypot(dx,dy,1);
          L.hit(x+1+i,base-46+j,.9*i*(1-u),dx/d,dy/d,[220,214,196]);
        }
      });
    }
  }
  if (rg === "greenmere") {
    for (const [x, i, a] of scatter(ctx, 7000, ctx.seed + 750, 160)) {           // chess giants, mid-game in a field
      if (a < 0.5) continue;
      const pieces = [[0, 30, 1], [22, 40, 0], [40, 26, 1], [66, 46, 0], [84, 34, 1]];
      for (const [dx, h, white] of pieces) {
        const c = white ? [226, 222, 210] : [70, 64, 70], px = x + dx;
        roundPost(L,px,base-4,base,6.5,c,"stone");
        roundPost(L,px,base-h,base-4,3.5,c,"stone");
        roundPost(L,px,base-h-6,base-h,5.5,c,"stone");
        if(h>40) roundPost(L,px,base-h-11,base-h-6,1.5,c,"stone");
      }
    }
  }
  if (rg === "skyreach" || rg === "greenmere" || rg === "jadestep") {
    for (const [x, , a, b] of scatter(ctx, 6000, ctx.seed + 720, 220)) {          // a ruined aqueduct
      if (a < 0.45) continue;
      const stone = mul(R.mid, 1.18), top = base - 30;
      const n = 6 + trunc(b * 4), fallen = trunc(a * 97) % n;
      for (let k = 0; k < n; k++) {
        if (k === fallen) continue;
        const ax = x + k * 18;
        PW.masonry(L,ax,top,ax+4,base,stone,{seed:k});
        PW.masonry(L,ax+4,top,ax+18,top+5,stone,{seed:k+31});
        L.material("stone",()=>L.occluded(.58,()=>{
          for(let j=0;j<14;j++){
            const u=(j-6.5)/7, depth=Math.round(3*(1-Math.sqrt(1-u*u)));
            for(let i=0;i<=depth;i++) L.hit(ax+4+j,top+5+i,1-i,-u*.58,.68,stone);
          }
        }));
      }
    }
  }
}

/* ---------------------------------------------------------------- water */
/* A sheet of ice seen across: its own body only - clear dark ice and milky white ice in broad patches,
 * wind-polished, cracks running across it, a pale line where it meets the far shore. What it mirrors (the sky nearly
 * whole far off) is the mirror's, by Fresnel at the look's angle (gpass mirrorCol: ice is a level mirror, still). It was
 * painted as water seen across (far light, near dark, ripples): Fresnel twice, and ripples on ice. */
function iceSheet(L, ctx, y0, y1, o) {
  const Wd = L.W, id0 = L.matId; L.matId = PW.matId("ice"); L.cn = true; L.cnx = 0; L.cny = -0.92;
  for (let y = y0; y < y1; y++) for (let x = 0; x < Wd; x++) {
    const wx = x + ctx.x0, m = fbm2(wx / 70.0, y / 6.0, ctx.seed + 52, 3), q = Math.floor(m * 3 + (bayer(y, wx) - 0.5) * 0.6);
    const c = y === y0 ? o.shore : q >= 2 ? o.milky : q <= 0 ? o.clear : o.body;
    L.set(y * Wd + x, c[0] / 255, c[1] / 255, c[2] / 255);
  }
  L.cn = false; L.matId = id0;
}

function water(L, ctx, R) {
  const rg = ctx.region;
  if (rg === "glimmerfen") {
    const wy0 = trunc(H * 0.66), frozen = !!R.frozen;
    const sky = R.sky[1], mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
    // open, the mere is the live plane of water behind this layer (engine.drawSea: the one wave field and mirror); frozen,
    // a sheet of ice painted here, glossy
    if (frozen) iceSheet(L, ctx, wy0, G0 + 2, { body: [176, 200, 216], clear: [136, 164, 186], milky: [212, 224, 234], shore: [232, 240, 246] });
    if (frozen) {
      for (const [x, , a, b] of scatter(ctx, 30, ctx.seed + 395)) {
        const py = wy0 + 2 + b * (G0 - wy0 - 3);
        L.line(x, py, x + 8 + a * 10, py + (a - 0.5) * 4, [150, 180, 200]);
      }
    } else L.faced([0, -0.92], () => {                // lily pads, lying flat on the water, facing the sky as it does
      for (const [x, , a, b] of scatter(ctx, 26, ctx.seed + 390)) {    // lily pads
        const py = wy0 + 3 + b * (G0 - wy0 - 4), r = 3 + a * 3;
        for (let y = Math.max(0, Math.floor(py - r)); y <= py + r && y < L.H; y++)
          for (let xx = Math.max(0, Math.floor(x - r)); xx <= x + r && xx < L.W; xx++)
            if (((xx - x) / r) ** 2 + ((y - py) / (r * 0.4)) ** 2 < 1 && !(xx > x && Math.abs(y - py) < 1 && xx < x + r))
              L.put(y * L.W + xx, [70, 150, 84]);
        if (a > 0.6) { L.px(x - 1, py - 1, [246, 160, 200]); L.px(x, py - 2, [250, 200, 220]); }
      }
    });
  } else if (rg === "saltglass" && R.mirror) {          // the flats flooded to a mirror: the live plane of water behind this layer (engine.drawSea)
  } else if (rg === "jadestep" && R.flooded) {          // flooded paddies
    const c = C([200, 230, 230]);
    for (let y = Math.ceil(H * 0.715); y < G0 + 2; y++) if (y % 5 < 2) for (let x = 0; x < L.W; x++) { L.set(y * L.W + x, c[0], c[1], c[2]); L.cycle(x, y, 1); }
  }
}

/* A blade or stem with a body: two pixels wide, shaded on one side and lit on the other, tapering to a
 * one-pixel tip (pixel-art skill: nothing shaded is one pixel wide). */
function blade2(L, x0, y0, x1, y1, col) {
  const n = Math.max(1, Math.round(Math.abs(y1 - y0))), dark = ramp(col, 0.8), lit = ramp(col, 1.28);
  for (let k = 0; k <= n; k++) { const t = k / n, x = Math.round(x0 + (x1 - x0) * t), y = Math.round(y0 + (y1 - y0) * t);   // its sides face left and right (facets)
    if (t > 0.82) L.faced([0, -0.3], () => L.px(x, y, col)); else L.facetPx(x, y, col, -0.7, 1.28, 0.8); if (t <= 0.8) L.facetPx(x + 1, y, col, 0.7, 1.28, 0.8); }
}

/* ---------------------------------------------------------------- kits: runs that join (art bible) */
/* Stretches of the near layer where the slow zone field is dense, in layer coordinates; deterministic in
 * world x, so a run that spans chunks is the same run in each. */
function runsIn(ctx, thr = 0.47) {
  const out = [], a0 = Math.floor((ctx.x0 - 700) / 4) * 4, a1 = ctx.x0 + ctx.W + 700;
  let start = null;
  for (let wx = a0; wx <= a1; wx += 4) {
    const on = PW.zoneAt(wx * 0.55 / ctx.par, ctx.seed) > thr;
    if (on && start === null) start = wx;
    if ((!on || wx + 4 > a1) && start !== null) { if (wx - start > 40) out.push([start - ctx.x0, wx - ctx.x0, start]); start = null; }
  }
  return out;
}
/* What each region's runs are made of: a body (its colour ramp and the shape of its top) and what is
 * scattered on it. */
const KIT = {
  greenmere: { mat: "hedge", h: 11 }, applewick: { mat: "hedge", h: 10 }, reedwater: { mat: "reeds", h: 8 },
  emberwood: { mat: "fern", h: 10 }, glimmerfen: { mat: "reeds", h: 7 }, mycelium: { mat: "moss", h: 8 },
  frostspire: { mat: "snow", h: 10 }, skyreach: { mat: "rubble", h: 17 }, saltglass: { mat: "salt", h: 20 },
  bramblemoor: { mat: "heather", h: 14 }, tidewatch: { mat: "dune", h: 22 }, cinderveil: { mat: "basalt", h: 11 },
  jadestep: { mat: "terrace", h: 10 }, rustfield: { mat: "scrap", h: 24 },
};
/* A heap of scrap made of things you can name (pixel-art skill: legible shapes, not noise): tilted steel
 * plates lit along their top edge and riveted, pipes shaded round with dark open ends, slanted girders
 * with cross-bracing, a wheel now and then; piled higher toward the middle of the run. */
function scrapHeap(L, ctx, r0, r1, g, hmax, rs, R) {
  const rust = [160, 90, 62], steel = [96, 158, 140], snowy = !!R.snow, turf = snowy ? [226, 232, 244] : R.grass;   // brick-red iron and green copper
  const tops=new Int16Array(L.W).fill(32767);
  function put(x,y,c,f=[0,0],z=2,mat="rust"){
    x=Math.round(x); y=Math.round(y);
    if(x<0 || x>=L.W) return;
    tops[x]=Math.min(tops[x],y);
    L.material(mat,()=>L.hit(x,y,z,f[0],f[1],c));
  }
  for(let x=Math.max(0,Math.floor(r0));x<Math.min(L.W,Math.ceil(r1));x++){
    const e=Math.min(1,(x-r0)/20,(r1-x)/20);
    if(e<=0) continue;
    const h=Math.round((3+hmax*.22*fbm1((x+ctx.x0)/17,rs+20,2))*e*e*(3-2*e));
    for(let j=0;j<=h;j++){
      const v=j/(h+.5);
      put(x,g-j,turf,[0,-v],h*Math.sqrt(1-v*v)-h,snowy?"snow":"grass");
    }
  }
  const items = [];
  for (let wx = Math.ceil((r0 + ctx.x0) / 15) * 15; wx < r1 + ctx.x0; wx += 15) {          // few things, each one nameable, with quiet turf between
    const x = wx - ctx.x0, e = Math.min(1, (x - r0) / 30, (r1 - x) / 30); if (e <= 0.1) continue;
    for (let layer = 0; layer < 2; layer++) if (layer === 0 ? hash01(wx, rs + 1) > 0.3 : hash01(wx, rs + 1) > 0.8) items.push([x + (hash01(wx + layer, rs + 2) - 0.5) * 6, g - 2 - layer * hmax * 0.35 * e - hash01(wx, rs + 3) * hmax * 0.25 * e, hash01(wx * 3 + layer, rs + 4), wx + layer * 7]);
  }
  for (const [x, y, kind, sd] of items) {
    const h = (k) => hash01(sd, rs + 10 + k);
    if (kind < 0.45) {                                   // a plate, tilted
      const len = 9 + h(1) * 8, th = 3 + Math.floor(h(2) * 2), a = (h(3) - 0.5) * 1.1, ca = Math.cos(a), sa = Math.sin(a), col = h(4) > 0.3 ? rust : steel;
      for (let u = 0; u < len; u++) for (let v = 0; v < th; v++) {
        const t=2*(v+.5)/th-1;
        put(x-len/2+u*ca-v*sa*.3,y-u*sa-v,col,[-sa*t,-ca*t],3-.8*t*t,col===steel?"metal":"rust");
      }
      for(const u of [1,len-3]) put(x-len/2+u*ca,y-1-u*sa,col,[0,-.5],3.5,"metal");
    } else if (kind < 0.75) {                            // a pipe, round, its open end dark
      const len = 10 + h(1) * 10, r = 2 + Math.floor(h(2) * 2), a = (h(3) - 0.5) * 0.5;
      const sa = Math.sin(a), x0p = x - len / 2, y0p = y - r + 0.5;
      const pc = h(5) > 0.7 ? steel : rust;
      for(let u=0;u<len;u++) for(let v=-r;v<=r;v++){
        const f=v/(r+.5), d=Math.hypot(1,sa);
        put(x0p+u,y0p-u*sa+v,pc,[sa*f/d,f/d],Math.sqrt((r+.5)**2-v*v),"metal");
      }
      const ex = Math.round(x + len / 2), ey = Math.round(y - r - len * Math.sin(a));
      for (let v = -r; v <= r; v++) { const f = [0, v / r * 0.9]; put(ex, ey + v, Math.abs(v) === r ? ramp(steel, 1.2) : [44, 34, 32], f);
        put(ex + 1, ey + v, Math.abs(v) >= r - 1 ? steel : [56, 44, 40], f); }   // its open end dark, a green copper flange round it
    } else if (kind < 0.92) {                            // a girder, slanting, braced
      const len = 14 + h(1) * 10, a = 0.35 + h(3) * 0.6, dir = h(4) > 0.5 ? 1 : -1;
      for (let u = 0; u < len; u++) {
        const px = Math.round(x + dir * u * Math.cos(a)), py = Math.round(y - u * Math.sin(a));
        put(px, py, rust,[0,-.7],2.5); put(px + dir * 2, py + 1, rust,[0,.6],2.5);   // its upper flange, its lower
        if (u % 4 === 0) put(px + dir, py, rust,[0,0],1);
      }
    } else {                                             // a wheel, half sunk
      const r = 4 + Math.floor(h(1) * 3);
      for (let t = 0; t < 6.28; t += 0.18) { const px = Math.round(x + Math.cos(t) * r), py = Math.round(y - r + Math.sin(t) * r);
        if (py <= g) put(px, py, steel, [Math.cos(t) * 0.8, Math.sin(t) * 0.8]); }   // its rim, facing out
      for (let t = 0; t < 6.28; t += 1.05) for (let q = 1; q < r; q++) { const py = Math.round(y - r + Math.sin(t) * q); if (py <= g) put(Math.round(x + Math.cos(t) * q), py, steel, [0, 0]); }
    }
  }
  // grown over: leaves in bundles over the heap (thick at its foot, the tops of things standing clear), flowers on them, grass heads along the bank; snow lying on top in winter
  if(!snowy) for(let x=Math.max(0,Math.ceil(r0));x<Math.min(L.W,r1);x++){
    const wx=x+ctx.x0;
    if(posmod(wx,5)===0 && hash01(wx,rs+30)>.3)
      PW.specimen(L,x,g,4+hash01(wx,rs+29)*5,rs+wx,"fern",R.fol[0]);
  }
  for (let x = Math.max(1, Math.floor(r0)); x < Math.min(L.W - 1, Math.ceil(r1)); x++) {
    const wx = x + ctx.x0, t = tops[x]; if (t > g) continue;
    if(snowy){
      if(hash01(wx>>1,rs+31)>.25) put(x,t-1,turf,[0,-.85],2,"snow");
    } else if(hash01(wx,rs+33)>.86){
      PW.specimen(L,x,t,2+Math.floor(hash01(wx,rs+34)*4),rs+wx,
        hash01(wx,rs+35)>.5?"flower":"grass",turf,{bloom:R.dress[0]});
    }
  }
}

function kitRuns(L, ctx, R) {
  const k = KIT[ctx.region]; if (!k) return;
  const snowy = !!R.snow, g = G0 + 2, mat = snowy && !["salt", "basalt", "scrap"].includes(k.mat) ? "snow" : k.mat;
  const fol = (R.fol && R.fol[0]) || R.mid, col = {
    hedge: ramp(fol, 0.78), reeds: ramp(R.reed || [70, 110, 70], 0.95), fern: ramp(fol, 0.62), moss: ramp([90, 120, 90], 0.9),
    snow: [228, 234, 246], rubble: [214, 200, 172], salt: [222, 208, 230], heather: [120, 76, 110], dune: [214, 196, 146],
    basalt: BASALT, terrace: [150, 146, 132], scrap: [128, 82, 60] }[mat];
  for (const [r0, r1, ws] of runsIn(ctx)) {
    const len = r1 - r0, cap = Math.min(28, len * 0.3), rs = ws * 7 + ctx.seed;
    if (mat === "scrap") { scrapHeap(L, ctx, r0, r1, g, k.h, rs, R); continue; }
    if (mat === "basalt") {                             // a low causeway of columns, stepped, small crystals come up between them
      organPipes(L, r0, r1, g, (px) => { const e = Math.min(1, (px - r0) / cap, (r1 - px) / cap);
        // (in stacks and low stretches, gaps where it is down to the ground: at one low height all along, the columns read as a
        // row of fence posts)
        return k.h * e * e * (3 - 2 * e) * 1.7 * Math.pow(0.08 + 0.92 * fbm1((px + ctx.x0) / 22, rs, 2), 1.7); }, rs, { cw: 4, snow: snowy, step: 2 });
      for (let x = Math.max(0, Math.floor(r0 + cap * 0.5)); x < Math.min(L.W, r1 - cap * 0.5); x++) { const wx = x + ctx.x0, h2 = hash01(wx, rs + 5); if (h2 < 0.972 || posmod(wx, 4) !== 2) continue;
        let top = g; while (top > g - 40 && L.alphaAt(x, top - 1)) top--;
        gemCluster(L, x, top + 1, 4 + hash01(wx, rs + 6) * 6, gemOf(hash01(wx, rs + 7)), wx + rs, null, { n: 2 + Math.floor(hash01(wx, rs + 8) * 2), bare: true }); }
      continue;
    }
    const hOf = (x) => {                                // the run's height at x, rising from its caps
      const wx = x + ctx.x0, e = Math.min(1, (x - r0) / cap, (r1 - x) / cap), ee = e * e * (3 - 2 * e);
      const saw = (p) => 1 - Math.abs(posmod(wx / p + hash01(Math.floor(wx / p), rs) * 0.6, 2) - 1);         // a row of peaks
      // a terrace wall built in sections that step with the slope, a gap now and then where steps go up through it (at one
      // height its whole length it ran ruler-straight across the picture)
      const bump = mat === "terrace" ? (hash01(Math.floor(wx / 37), rs + 40) > 0.82 && posmod(wx, 37) < 4 ? 0 : 0.7 + 0.3 * Math.round(fbm1(wx / 37, rs + 41, 2) * 3) / 3)
        : mat === "rubble" ? 0.55 + 0.45 * Math.round(fbm1(wx / 9, rs, 2) * 4) / 4                                    // blocks, stepped
        : mat === "scrap" ? 0.45 + 0.35 * Math.round(fbm1(wx / 6, rs, 2) * 5) / 5 + 0.2 * saw(5)                         // plates heaped every which way
        : mat === "salt" ? 0.45 + 0.3 * saw(16) * (0.1 + 1.3 * fbm1(wx / 29, rs + 42, 2)) + 0.25 * fbm1(wx / 40, rs, 2)   // broad salt ridges, calm, each its own height (alike, a tiled row)
        : mat === "snow" ? (snowy ? 0.3 + 0.7 * fbm1(wx / 30, rs, 3) : Math.max(0, fbm1(wx / 34, rs, 3) - 0.45) * 2.2)   // drifts: in winter uneven, else old snow lingering in patches (a bank at one height along the road read as a pale ruled strip)
        : mat === "dune" ? 0.55 + 0.45 * fbm1(wx / 46, rs, 2) : mat === "moss" ? Math.max(0, 1.6 * fbm1(wx / 15, rs, 3) - 0.4) : 0.6 + 0.4 * fbm1(wx / 7, rs, 3);   // (moss in cushions, high and low, gone between: Mycelium's ledge ran straight, then as a green band the width of the picture)
      return [Math.round(k.h * ee * bump), ee, k.h * ee * (mat === "rubble" || mat === "salt" ? 1 : bump)];   // (and its form unrounded, for its facing: the rubble's steps and the salt's ridges are drawn in, not the form)
    };
    for (let x = Math.max(0, Math.floor(r0)); x < Math.min(L.W, Math.ceil(r1)); x++) {
      const wx = x + ctx.x0, bo = 1 - openAt(ctx, x), hgt = Math.round(hOf(x)[0] * bo), ee = hOf(x)[1] * bo;   // (falling to a beach's sand, ending at a clearing: openingsOf)
      if (hgt < 1) continue;
      // its facing: the bank faces us, its crest the sky, its foot the ground, and where it rises or falls (its
      // caps, its swells) it turns that way along the run - from its smooth form over a span, so no single column steps
      const nx = clamp(-(hOf(x + 5)[2] - hOf(x - 5)[2]) / 10 * 1.2, -0.8, 0.8);
      // The front of the bank is an elliptical section under the
      // measured crest. Cut bed and head joints into the terrace.
      const material=({terrace:"stone",rubble:"stone",salt:"salt",snow:"snow",
        reeds:"reed",dune:"sand",moss:"leaf"})[mat] || "foliage";
      L.material(material,()=>{
        const r=(hgt+1)/2;
        for(let y=g-hgt;y<=g;y++){
          const v=(y-g+r-.5)/r, f=Math.sqrt(1-v*v);
          const bed=mat==="terrace" && (g-y)%4===0;
          const head=mat==="terrace" && posmod(wx+((y-g)>>2)*5,11)===0;
          const facet=mat==="salt"?posmod(wx,16)-8:0;
          const a=nx*(1-v)+(head?.75:0)+.42*Math.sign(facet), b=bed?1.1:v/f;
          const d=Math.hypot(a,b,1);
          L.hit(x,y,r*f-.42*Math.abs(facet)-(head||bed?.85:0),a/d,b/d,col);
        }
      });
      if((mat==="hedge" || mat==="fern") && hash01(Math.floor(wx/6),rs+15)>.25 && posmod(wx,6)===0){
        const r=2.5+ee*k.h*(.32+.18*hash01(wx,rs+16)), cy=g-r*.7-ee*k.h*.35*hash01(wx,rs+17);
        L.material("foliage",()=>{
          for(let dy=Math.ceil(-r);dy<=r;dy++) for(let dx=Math.ceil(-r);dx<=r;dx++){
            const q=r*r-dx*dx-dy*dy;
            if(q>=0) L.hit(x+2+dx,cy+dy,r+Math.sqrt(q),dx/r,dy/r,col);
          }
        });
      }
      const top=g-hgt-1,h2=hash01(wx,rs+5);
      if(mat==="hedge" && h2>.9 && R.dress)
        L.material("leaf",()=>L.hit(x,top+1,1,0,-.6,R.dress[Math.floor(hash01(wx,rs+6)*R.dress.length)]));
      if(mat==="heather" && h2>.7)
        PW.specimen(L,x,top+2,3+Math.round(hash01(wx,rs+9)*4),wx+rs,"heather",col,{bloom:[214,128,178]});
      if((mat==="reeds" || mat==="dune") && h2>.8 && posmod(wx,2)===0){
        const h=4+Math.floor(hash01(wx,rs+8)*(mat==="dune"?8:12));
        PW.specimen(L,x,top+1,h,wx+rs,mat==="reeds"?"reed":"grass",mat==="dune"?[170,168,110]:col);
      }
      if(mat==="fern" && h2>.9) fern(L,x,top+2,4,fol,wx+rs);
      if (mat === "moss" && h2 > 0.96) mushroom(L, x, g - hgt + 2, 3 + Math.floor(hash01(wx, rs + 10) * 4), 3, (R.fol || [fol])[Math.floor(hash01(wx, rs + 11) * (R.fol || [fol]).length)], undefined, undefined, true, wx);
      if (mat === "salt" && h2 > 0.99) crystal(L, x, g - hgt + 1, 4 + hash01(wx, rs + 12) * 8, 2, [246, 236, 244], false);
      if (mat === "snow" && h2 > 0.985 && PW.coldLand(ctx.region)) crystal(L, x, g - hgt + 1, 5 + hash01(wx, rs + 12) * 8, 2, PW.through("ice", 1.5, PW.material("ice").colour), false);
      if(mat==="rubble" && h2>.975) PW.boulder(L,x,top+1,2.8,2.3,[226,212,182],wx+rs);
      if(mat==="rubble" && h2>.993) rail(L,x,x+9,top-4,5,[236,224,196],"stone");
    }
  }
}

/* WHAT STANDS AS A COUNTRY'S TREES (treat the crystals in cinderveil, and the pillars in skyreach as
 * trees, following the same rules for size, placement, and variation. That should be a generalized rule).
 * Every country has one kind of tall thing that stands along the road: trees in the green countries, crystals in
 * Cinderveil, the Builders' pillars in Skyreach. Whatever it is made of, it is a tree to every rule there is:
 *   size       a size-1 one is about TREE.h px tall on the near line (the median oak), and they come in sizes 1.2-1.7;
 *              one that stands nearer or further is sized by its depth (the middle distance's at about 0.4)
 *   placement  one every TREE.spacing px along the near line, thinned into groves and clearings by the zone field;
 *              a quarter of them step out onto the verge, each at its own distance (buildLayer's stepOut); small
 *              stands of them on the middle hills (mid: MID_DETAIL's woods)
 *   variation  eight forms in rotation, at least five of them different in silhouette (seen constantly: many versions)
 * TREES[region] = { kinds, draw(L, x, gy, size, kind, seed, o) }: the forms, and how one is drawn standing on row gy.
 * A country not listed grows real trees (genTree). treesOf is the one loop that places them; tests/checks.js (19)
 * holds every listed kind to the trees' own numbers. */
const TREE = { h: 47, spacing: 40, least: 0.3, size: [1.2, 0.5], mid: [0.32, 0.16] };
function treesOf(L, ctx, R, lights, salt, o = {}) {
  const T = TREES[ctx.region] || TREES.tree, kinds = o.kinds || T.kinds, size = o.size || TREE.size, g = G0 + 2;
  for (const [x, i, a, b] of scatter(ctx, o.spacing || TREE.spacing, ctx.seed + salt)) {
    if (a < (o.least ?? TREE.least)) continue;
    const kind = kinds[posmod(i, kinds.length)], sz = size[0] + b * size[1], sd = i * 7919 + ctx.seed, q = { ctx, R, lights, i, a, b, snow: !!R.snow };
    L.treeN = (L.treeN || 0) + 1;
    if (L.stepOut && L.stepOut(x, g, (S, foot, r) => T.draw(S, x, foot + 1, sz * r, kind, sd, Object.assign({ foot, ax: x }, q)))) continue;
    T.draw(L, x, g + 1, sz, kind, sd, q);
  }
}
const hazed = (c, o) => o.toward ? c.map((v, k) => v * 0.85 + o.toward[k] * 0.15) : c;     // (the middle distance's: a little of the hills' colour in them)

const CRYSTAL_FORMS = PW.mineralHabits;
function crystalTree(L,x,gy,size,form,seed,o={}) {
  const kind=gemOf(hash01(seed,1431));
  gemCluster(L,x,gy,TREE.h*size,kind,seed,o.lights,{...o,form,col:hazed(GEM[kind],o)});
}

/* A pillar of the Builders, standing as a tree does. column: whole, fluted, a capital, gold glyphs let into it, a banner
 * on some; broken: snapped off ragged, a drum of it lying at its foot; gate: two carrying a lintel; obelisk: a tapering
 * needle with a gold tip; arch: a column with the springing of an arch still on it; orb: a short one carrying the
 * Builders' sun, a gold ring; stump: two drums and the grass come up round them (the bush). */
const PILLAR = [246, 236, 214], GOLD = [230, 186, 70];      // (whiter than the ruins behind, and shaded deeper: the near row has to stand clear of them)
const PILLAR_FORMS = ["column", "broken", "gate", "obelisk", "stele", "arch", "stump", "orb"];
function shaft(L, x, top, bot, hw, col, seed, rag) {     // a round stone shaft, 2 * hw + 1 wide: lit down one side, in drums; rag: its top snapped off ragged
  for (let dx = -hw; dx <= hw; dx++) {
    const flute = hw >= 3 && Math.abs(dx) < hw && posmod(dx, 2) === 1, t0 = Math.round(top) + (rag ? Math.floor(hash01(seed * 7 + dx, 1442) * 4) : 0);
    // Recess the drum ends and cut vertical channels into the barrel.
    const radius=hw+.5, barrel=Math.sqrt(radius*radius-dx*dx);
    const pitch=Math.max(4,Math.min(8,hw+2));
    for(let y=t0;y<=bot;y++){
      const row=(bot-y)%pitch, joint=hw>=2 && row===pitch-1;
      const lip=hw>=2 && row===0;
      const nx=dx/barrel+(flute?.57:0), ny=joint?1.6:lip?-.46:0;
      const d=Math.hypot(nx,ny,1);
      L.hit(x+dx,y,barrel-(joint?1.35:flute?.55:0),nx/d,ny/d,col);
    }
  }
}
// The Builders' glyphs keep a faint light of their own (as the ruins' behind: 0.5), so by night Skyreach's pillars carry
// rows of dim gold along the road (otherwise its night is dark and plain); by day they read as gold let into the stone.
const glyphPx = (L, x, y, c) => L.material("crystal", () => L.px(x, y, c, true));   // a glyph: inlaid crystal, its own light
// One module sets drum height, spring line, arch radius and the thickness
// of the ring. A breach cuts courses down toward its centre. Only pairs
// of complete piers can still carry the arch between them.
function arcade(L,x,gy,h,seed,o={}) {
  const r=k=>hash01(seed+k,8251), u=Math.max(1,Math.round(h/11)), radius=3*u;
  const bays=o.bays || 1+Math.floor(3*r(0)), breakAt=r(1)*bays;
  const damage=r(2), col=o.stone || PILLAR, spring=Math.round(gy-h+radius+u);
  const arch=r(3)>.26, posts=[];
  const light=col, shade=col;
  x=Math.round(x-bays*radius); gy=Math.round(gy);
  L.panel("stone",u+1,()=>{
    for(let j=0;j<=bays;j++) {
      const cx=x+j*radius*2, loss=clamp(1.65*damage-Math.abs(j-breakAt)*.88,0,.91);
      const courses=Math.max(1,Math.round((gy-spring)*(1-loss)/u));
      const top=Math.max(spring,gy-courses*u);
      const whole=top<=spring+u*.5;
      posts.push({cx,whole,top:whole?spring:top});
      shaft(L,cx,whole?spring:top,gy-1,u,col,seed+j,!whole);
      for(const y of whole?[gy-u,spring]:[gy-u]){
        L.faced([0,0],()=>L.rect(cx-u-2,y,cx+u+3,y+u,col));
        L.faced([0,-.8],()=>L.rect(cx-u-2,y,cx+u+3,y+1,col));
      }
      if(whole) {
        L.faced([0,.75],()=>L.rect(cx-u-1,spring+u,cx+u+2,spring+u+1,shade));
        if(u>2) L.faced([0,-.7],()=>L.rect(cx-u-2,spring-1,cx+u+3,spring,light));
      }
      if(whole && gy-spring>9) L.material("metal",()=>L.faced([0,0],()=>{
        for(let k=0;k<5;k++) glyphPx(L, cx+(k<3?0:k===3?-1:1),spring+u+2+(k<3?k:1),GOLD);
      }));
      if(o.green && r(j+17)>.28) L.material("leaf",()=>PW.ivy(L,cx-u-1,top,cx+u+1,gy,{seed:seed+j}));
    }
    for(let j=0;j<bays;j++) {
      const a=posts[j], b=posts[j+1], cx=(a.cx+b.cx)/2, intact=a.whole && b.whole;
      if(!arch && intact) {
        PW.masonry(L,a.cx-u,spring-u*2,b.cx+u,spring,col,{seed:seed+j});
        L.faced([0,-.8],()=>L.rect(a.cx-u-1,spring-u*2-1,b.cx+u+2,spring-u*2,light));
      }
      if(arch){
        const n=2*Math.floor(radius*.55)+1, half=Math.floor(u*.65), outer=radius+half;
        for(let dx=-outer;dx<=outer;dx++) for(let dy=0;dy<=outer;dy++){
          const dist=Math.hypot(dx,dy);
          if(dist>outer+.5 || dist<radius-half-.5) continue;
          const t=Math.atan2(dy,-dx)/Math.PI, block=Math.min(n-1,Math.floor(t*n));
          const support=t<.5?a:b;
          if(!intact && (!support.whole || Math.min(t,1-t)>.12)) continue;
          const edge=dist>outer-.55, inner=dist<radius-half+.45, joint=t*n-block<.17;
          const k=edge?.82:inner?-.72:.12;
          const tangent=joint?.84:0, radial=joint?0:k;
          L.hit(cx+dx,spring-dy,u-(joint?1.25:edge||inner?.5:0),
            (radial*dx-tangent*dy)/dist,(-radial*dy-tangent*dx)/dist,
            ramp(col,.91+.13*r(j*37+block)));
          if(edge && o.snow && dy>radius*.55) L.material("snow",()=>L.faced([0,-.85],()=>L.px(cx+dx,spring-dy-1,[232,241,250])));
        }
      }
      if(!intact) for(let k=0;k<6;k++){
        const dx=Math.round((r(101+j*11+k)-.5)*radius*2), size=u*(.42+.72*r(251+j*11+k));
        PW.boulder(L,cx+dx,gy,size,Math.max(1,size*.68),ramp(col,.65+.36*r(71+k)),seed+k);
      }
    }
    if(o.sand) L.material("sand",()=>posts.forEach(({cx})=>blob(L,cx,gy,u*2,u,o.sand,{seed})));
  });
}

arcade = PW.recordGenerator("arcade", arcade);
function pillarTree(L, x, gy, size, form, seed, o = {}) {
  return L.panel("stone",2,()=>{
  x = Math.round(x); gy = Math.round(gy);
  const h = TREE.h * size, r = (k) => hash01(seed + k, 1441), col = ramp(hazed(PILLAR, o), 0.95 + 0.08 * r(9));
  const hw = Math.max(1, Math.round(h * 0.095)), fine = hw >= 3, base = gy - 1, snow = o.snow ? [238, 242, 252] : null, gold = hazed(GOLD, o);
  const slab=(cx,y,half,rows)=>{
    for(let j=0;j<rows;j++) for(let dx=-half;dx<=half;dx++){
      const side=Math.abs(dx)===half?.55*Math.sign(dx):0, ny=!j?-.75:j===rows-1?.62:0;
      L.hit(cx+dx,y-rows+1+j,hw+2-(side?.5:0)-(ny?.5:0),side,ny,col);
    }
  };
  const column = (cx, ht, whole, k = 0) => {
    const top = base - Math.round(ht) + 1;
    shaft(L, cx, top, base, hw, col, seed + k, !whole);
    if (fine) slab(cx, base, hw + 2, 2);
    if (whole) { slab(cx, top, hw + (fine ? 2 : 1), fine ? 3 : 1); if (snow) L.faced([0, -0.8], () => L.rect(cx - hw - 2, top - (fine ? 3 : 1), cx + hw + 3, top - (fine ? 2 : 0), snow)); }
    if (fine) L.faced(PW.cylAt(cx, hw + 0.5), () => { for (let yy = top + 9; yy < base - 5; yy += 11) for (let bit = 0; bit < 9; bit++) if (hash01(seed * 37 + k + yy + bit, 11) > 0.55) L.material("crystal", () => L.px(cx - 1 + bit % 3, yy - Math.floor(bit / 3), gold, true)); });   // gold glyphs, let in: on the shaft's round
    return top;
  };
  const drum = (cx, w, sd) => { if (!fine) return; const y0 = base - hw * 2 + 1;   // a drum lying on its side: round across its length, its cut end to one side
    for(let y=y0;y<=base;y++) for(let dx=-w;dx<=w;dx++){
      const ny=(y-(y0+base)/2)/hw, end=dx===sd*w;
      L.hit(cx+dx,y,hw*Math.sqrt(1-ny*ny),end?sd*.85:0,end?0:ny,col);
    }
  };
  if (form === "broken") {
    column(x, h * (0.34 + 0.2 * r(1)), false); const sd = r(2) > 0.5 ? 1 : -1; drum(x + sd * (hw * 3 + 4), 3, sd); if (r(3) > 0.4) drum(x - sd * (hw * 2 + 6), 2, -sd);
  } else if (form === "gate") {
    const span = Math.round(h * 0.2) + hw, top = column(x - span, h * 0.82, true, 1); column(x + span, h * 0.82, true, 2);
    const rows = Math.max(2, Math.round(h * 0.07)); slab(x, top - (fine ? 3 : 1), span + hw + (fine ? 4 : 2), rows);
    if (fine) L.faced([0, 0], () => { for (let bit = -2; bit <= 2; bit++) glyphPx(L, x + bit * 3, top - 3 - Math.floor(rows / 2), gold); });   // let into the lintel's face
    if (snow) L.faced([0, -0.8], () => L.rect(x - span - hw - 3, top - (fine ? 3 : 1) - rows, x + span + hw + 4, top - (fine ? 2 : 0) - rows, snow));
  } else if (form === "obelisk") {
    const steps = fine ? 3 : 1, sb = base - steps * 2, ht = Math.round(h * (1.2 + 0.15 * r(1))) - steps * 2, top = sb - ht + 1, w0 = Math.max(1, hw - 1), tip = Math.max(2, Math.round(hw * 1.4));
    for (let k = 0; k < steps; k++) slab(x, base - k * 2, hw + 2 + (steps - k) * 3, 2);                                                     // a stepped foot
    for (let y = sb; y >= top; y--) { const k = sb - y, w = k > ht - tip ? w0 * 0.55 * (ht - k) / tip : w0 - (w0 * 0.45) * k / (ht - tip), xa = Math.round(x - w), xb = Math.round(x + w), rid = Math.round(x + w * 0.2);
      const draw=()=>{ for(let px=xa;px<=xb;px++){
        const slope=k>ht-tip?w0*.55/tip:w0*.45/(ht-tip), d=Math.hypot(1,1,slope);
        L.hit(px,y,w-Math.abs(px-rid),(px>rid?1:-1)/d,-slope/d,k>ht-tip?gold:col);
      }};
      if(k>ht-tip) L.material("metal",draw); else draw();
    }
    if (fine) for (let yy = top + tip + 6; yy < sb - 6; yy += 9) { L.facetPx(x - 1, yy, gold, -0.7, 1.1, 0.8); L.facetPx(x, yy + 1, gold, -0.7, 1.1, 0.8);
      L.facetPx(x - 1, yy + 2, gold, -0.7, 1.1, 0.8); }   // on its left face
    if (L.glint) L.glint(x, top + 1, [255, 244, 200]);
  } else if (form === "stele") {                         // a standing stone, round-headed, rows of glyphs cut in its face, the sun's ring at its head
    const hwS = Math.max(2, Math.round(h * 0.2)), ht = Math.round(h * (0.56 + 0.12 * r(1))), top = base - ht + 1;
    for (let y = top; y <= base; y++) { const k = y - top, w = k < hwS ? Math.sqrt(Math.max(0, hwS * hwS - (hwS - k) * (hwS - k))) : hwS;
      for(let dx=-Math.round(w);dx<=Math.round(w);dx++){
        const bevel=Math.abs(dx)>=w-1;
        L.hit(x+dx,y,bevel?2:3,bevel?.65*Math.sign(dx):0,k<2?-.65:0,col);
      }
    }
    if (fine) { slab(x, base, hwS + 2, 2);
      L.faced([0, 0], () => {                           // cut in its flat face
      for (let yy = top + hwS + 3; yy < base - 4; yy += 4) for (let dx = -hwS + 2; dx <= hwS - 2; dx++) if (hash01(seed * 13 + yy * 7 + dx, 1444) > 0.5) glyphPx(L, x + dx, yy, dx % 3 ? ramp(col, 0.72) : gold);
      const rr = Math.max(2, hwS * 0.45); for (let a2 = 0; a2 < 12; a2++) glyphPx(L, x + Math.cos(a2 * Math.PI / 6) * rr, top + hwS * 0.9 + Math.sin(a2 * Math.PI / 6) * rr, gold); }); }
    if (snow) L.faced([0, -0.8], () => L.rect(x - hwS + 2, top - 1, x + hwS - 1, top, snow));
  } else if (form === "arch") {
    arcade(L,x,gy,h,seed,{bays:1,stone:col,snow:o.snow,sand:o.R?.dirt});
  } else if (form === "stump") {
    column(x, h * (0.2 + 0.1 * r(1)), false); const sd = r(2) > 0.5 ? 1 : -1; drum(x + sd * (hw * 3 + 3), 2, sd);
    if (!snow && fine) for (let k = -3; k <= 3; k++) { const gx = x + k * (hw + 1) / 2, gh = 2 + Math.floor(hash01(seed + k, 1443) * 4);
      L.faced([0, -0.4], () => { for (let q = 0; q < gh; q++) L.px(gx, base - q, ramp(o.R && o.R.grass || [150, 170, 90], q === gh - 1 ? 1.15 : 0.9)); }); }   // the grass come up round it
  } else if (form === "orb") {
    const top = column(x, h * 0.46, true), rad = Math.max(2, h * 0.24), cy = top - (fine ? 3 : 1) - rad;
    for (let yy = -Math.ceil(rad); yy <= rad; yy++) for (let xx = -Math.ceil(rad); xx <= rad; xx++) { const d = Math.hypot(xx, yy);
      // the Builders' sun: a ring of gold, round across its band like a tube (faced as a flat disc it read as a donut cut from card)
      const ti = fine ? clamp(((d - rad * 0.66) / (rad * 0.34)) * 2 - 1, -1, 1) : 1, ux = d ? xx / d : 0, uy = d ? yy / d : 0;
      // (old gilt on bronze, worn: the gold kept where hands and weather miss it, the bronze dark and green-brown between, in
      // patches round the ring - all of it bright gold, glossy, it read as a new toy)
      const worn = fine && fbm2((Math.atan2(yy, xx) + 3.2) * rad * 0.5, d * 0.6, (o.i || 0) * 7 + 811, 2) < 0.46;
      if(d<=rad && d>=rad*(fine?.66:0)) L.material("metal",()=>{
        const t=fine?ti:d/rad;
        L.hit(x+xx,cy+yy,rad*(fine?.17:1)*Math.sqrt(Math.max(0,1-t*t)),ux*t,uy*t,worn?hazed([112,92,58],o):gold);
      });
    }
    if (L.glint) L.glint(Math.round(x + rad * 0.6), Math.round(cy - rad * 0.6), [255, 244, 200]);
  } else {
    const top = column(x, h * (1.0 + 0.16 * r(1)), true);
    if (o.a > 0.6 && fine && !o.toward) L.live(["banner", x + hw + 1, top + 2, 6, 16, [190, 46, 50], [232, 190, 80]]);   // a banner rippling in the wind (engine.chunkAnims)
  }
  });
}
const TREES = {
  tree: { kinds: ["oak", "oak", "birch", "poplar", "weeping", "bushy", "oak", "twisted"],
    draw: (L, x, gy, size, kind, seed, o) => genTree(L, x, gy, seed, o.fol || o.R.fol, 1, o.snow ? "winter" : o.ctx.season, { kind, size, blossom: o.R.blossom, snow: o.snow }) },
  reedwater: { kinds: ["weeping", "poplar", "weeping", "poplar", "poplar", "weeping", "oak", "weeping"] },
  cinderveil: { kinds: CRYSTAL_FORMS, draw: crystalTree, stone: true },
  skyreach: { kinds: PILLAR_FORMS, draw: pillarTree, stone: true },
};
TREES.reedwater.draw = TREES.tree.draw;
// The orchard and hedge trees are shorter than the forest trees.
const GROWN_H = { oak: 1, beech: 0.98, birch: 0.92, poplar: 1.08, willow: 0.8, twisted: 0.72, hawthorn: 0.57, orchard: 0.54 };
function grownDraw(country) {
  return (L, x, gy, size, kind, seed, o) => {
    const R = o.R, season = o.snow ? "winter" : o.ctx.season, kit = PW.KITS && PW.KITS[country] && PW.KITS[country].trees[kind], fol = o.fol || R.fol;
    if (!kit) return genTree(L,x,gy,seed,fol,1,season,{kind,size,snow:o.snow,blossom:R.blossom});
    const blossom = R.blossom && PW.treeBloom(seed, season) ? R.blossom : null;
    return PW.growTree(L, x, gy, seed, kit, fol, { kind, season, h: TREE.h * size * (GROWN_H[kind] || 1), blossom, snow: o.snow, paleBark: kind === "beech" ? [172, 168, 160] : null }); };
}
TREES.greenmere = { kinds: ["oak", "beech", "birch", "oak", "hawthorn", "poplar", "beech", "twisted"], draw: grownDraw("greenmere"), grown: true };

/* ---------------------------------------------------------------- near */
function near(L, ctx, R, lights) {
  const rg = ctx.region, snowy = !!R.snow, g = G0 + 2;
  // A country's main elements stand as Greenmere's trees do (not just a row: they vary in distance
  // and are pinned to the 3d plane): main(x, draw) draws one on the near line, or - for a quarter of them - standing out on the verge at its own
  // distance, on the receding ground, sized by its nearness. draw(S, gy, r, q): on layer S, its foot on row gy, r times
  // the near line's size; q.foot / q.ax go with any lamp it lights. Counted (out.trees) for check 19.
  // (never one straight in front of another at the same x: a verge pine before a near-line pine of the same shape read as
  // one tree seen double)
  const taken = L.mainXs = [];                          // (genTree keeps to it too)
  // (none where the land has opened - a beach's bay, a vista's clearing: openingsOf)
  const main = (x, draw) => { if (taken.some((t) => Math.abs(t - x) < 12) || openAt(ctx, x) > 0.02) return; taken.push(x); L.treeN = (L.treeN || 0) + 1; L.inMain = true;
    try { if (L.stepOut && L.stepOut(x, g, (S, foot, r) => draw(S, foot, r, { foot, ax: x }))) return;
      draw(L, g, 1, {}); } finally { L.inMain = false; } };
  if (rg === "deepwood") {                              // the old trees right at the path: trunks wider than a traveler is tall
    const bark = snowy ? [86, 76, 70] : [78, 62, 50], moss = snowy ? [222, 228, 234] : [86, 128, 60];
    // a wood stands in thickets and gaps, old trunks among young ones: some fork as they rise, a young tree now and then
    // ends in its own crown under the canopy (trunks of one kind at an even pitch, all straight up out of the picture, read as
    // a barcode)
    const threads = [];
    for (const [x, i, a, b] of scatter(ctx, 26, ctx.seed + 471)) {
      if (a < 0.15 + 0.6 * fbm1((x + ctx.x0) / 150, ctx.seed + 476, 2) || deepGlade(x + ctx.x0, ctx.seed) || openAt(ctx, x) > 0.02) continue;   // (and none where a vista's clearing is: openingsOf)
      const young = hash01(i, 477) < 0.2;
      if (young) {
        genTree(L,x,g,i,R.fol,1,ctx.season,{kind:"poplar",h:g-H*(.28+hash01(i,478)*.2),bark,snow:snowy});
        continue;
      }
      const w = 8 + Math.round(b * 12) + (b > 0.85 ? 6 : 0), fork = hash01(i, 480) < 0.3 ? Math.round(H * (0.16 + hash01(i, 481) * 0.12)) : 0;
      forestTrunk(L, x, g, -4, w, ramp(bark, 0.8 + a * 0.35), i, { roots: true, moss, fungi: true, glow: !snowy, fork });
      // glow-worms' threads (Arachnocampa: silk lines hung from the canopy, beaded with drops lit blue-green from above) on
      // some trunks' undersides of the leaves - the lowest bead the brightest (not in the cold)
      if (!snowy && hash01(i, 55) > 0.6) threads.push([x, i, w]);   // (drawn once the ceiling is there, hung from it)
      if (!snowy && hash01(i, 53) > 0.75) for (let k = 0; k < 2; k++)            // little glowing caps at its foot, half their own light
        PW.mushroom(L, x + (k - 1) * 4 + w * 0.7 * (hash01(i, 54) > 0.5 ? 1 : -1), g + 1, 3 + (k % 2) * 2, 2 + (k % 2), [130, 230, 200], [214, 220, 200], [236, 255, 240], 0.5, i * 3 + k);
    }
    if (!snowy) for (const [x, i, a] of scatter(ctx, 9, ctx.seed + 472)) if (a > 0.35) fern(L, x, g + 1, 5 + a * 6, R.fol[1], i);
    const shafts = []; let under = () => null;
    L.occluded(0.4, () => under = canopyBand(L, ctx, -6, 34, 13, 11, R.fol.map((c) => mul(c, 0.85)), 0.3, ctx.seed + 470, shafts, (wx) => deepGlade(wx, ctx.seed) || openAt(ctx, wx - ctx.x0) > 0.02));   // the ceiling, seen from below (its undersides dark), with its gaps (and open over a vista's clearing)
    L.shafts = shafts;
    for (const [x, i, w] of threads) for (let k = 0; k < 3 + Math.floor(hash01(i, 56) * 4); k++) {
      const tx = Math.round(x + (hash01(i * 3 + k, 57) - 0.5) * (w + 26)), uy = under(tx + ctx.x0); if (uy === null) continue;
      const ty = Math.round(uy) + Math.round(hash01(i * 5 + k, 58) * 4), len = 6 + Math.round(hash01(i * 7 + k, 59) * 16);
      L.material("glowcap", () => L.faced([0, 0], () => { for (let r = 0; r < len; r++) if (r % 2 === 1 || r === len - 1) L.px(tx, ty + r, r === len - 1 ? [170, 236, 255] : [96, 176, 210], true); }));
    }
    for (const [x, i, a] of scatter(ctx, 22, ctx.seed + 473)) {                 // vines hanging from it, swaying a little
      const uy = under(x + ctx.x0); if (a < 0.45 || openAt(ctx, x) > 0.3 || uy === null) continue;   // (hung from the leaves over it: none under a gap)
      const vy = Math.round(uy) - 2 + Math.round(hash01(i, 51) * 3), len = 10 + Math.round(hash01(i, 52) * 26), vc = R.fol[0];
      L.hang(x,vy,()=>PW.specimen(L,x,vy,len,i,"vine",vc),"reed");
    }
  } else if (rg === "emberwood") {
    for (const [x, i, a, b] of scatter(ctx, 30, ctx.seed + 400)) {
      if (a < 0.25) continue;
      main(x, (S, g, k, q) => {
      const h = trunc((40 + b * 30) * k), bark = [74, 42, 38];
      genTree(S,x,g,i*11+3,R.fol,1,ctx.season,{kind:"orchard",h,bark,snow:snowy,blossom:R.blossom});
      if (hash01(i, 21) > 0.55) {                       // a paper lantern
        const lx = Math.round(x + 7 * k), ly = Math.round(g - h + 24 * k);
        S.hang(lx, ly - 5, () => { S.faced([0.3, 0], () => S.line(lx, ly - 5, lx, ly - 1, [60, 40, 30])); S.material("lantern", () => S.rect(lx - 1, ly - 1, lx + 2, ly + 3, [255, 196, 110], "lamp")); }, "lamp glass");
      }
      });
    }
  } else if (rg === "glimmerfen") {
    for (const [x, i, a] of scatter(ctx, 14, ctx.seed + 410)) {        // reeds with glowing tips
      if (a < 0.3) continue;
      main(x, (S, g, k, q) => {
        for (let kk = 0; kk < 5; kk++) {
          const rx = Math.round(x + (kk * 2 - 5) * k), hh = (8 + hash01(i * 13 + kk, 4) * 16) * k;
          const glow = hash01(i * 7 + kk, 9) > 0.55;
          S.bend(rx, g, () => { blade2(S, rx, g, rx + 1, g - hh, R.reed || [40, 92, 72]); S.faced([0.2, -0.6], () => S.px(rx + 1, g - 1 - hh, glow ? [150, 255, 230] : [60, 110, 80], glow)); }, "bend", "reed");
        }
      });
    }
    for (const [x, i, a, b] of scatter(ctx, 220, ctx.seed + 415)) {     // stilt huts: built with the same kit as the Stilt village, each its own
      if (a < 0.5) continue;
      // (each its own: its deck's height, its roof's thatch or shingle, its walls' height, a lean-to on some, nets drying on
      // a rack on others - three alike in a row read as one hut copied)
      const hw = 16 + Math.floor(b * 12), np = 3 + Math.floor(hash01(i, 416) * 2), deck = g - 16 - Math.floor(hash01(i, 421) * 9), x0 = x - Math.round(hw / 2);
      for (let k = 0; k < np; k++) { const px = x0 + Math.round(k * (hw - 2) / (np - 1)); L.facetRect(px, deck, px + 1, g, [70, 56, 44], -0.6, 1.37, 1.0, 0);
        L.facetRect(px + 1, deck, px + 2, g, [70, 56, 44], 0.6, 1.37, 1.0, 0); }   // piles, round
      L.faced([0, 0], () => L.rect(x0 - 3, deck - 1, x0 + hw + 3, deck + 1, [110, 86, 62]));
      L.faced([0, -0.8], () => L.rect(x0 - 3, deck - 1, x0 + hw + 3, deck, [138, 108, 78]));   // the deck: its edge, its top
      const shingle = hash01(i, 422) > 0.65, wallH = 7 + Math.floor(hash01(i, 423) * 5);
      PW.house(L, x0 - 1, deck - 1, hw, { seed: i + 900, style: "planks", kind: shingle ? "shingle" : "thatch", wall: [[130, 100, 70], [116, 96, 74], [142, 112, 80]][posmod(i, 3)],
        roof: shingle ? [96, 88, 84] : hash01(i, 417) > 0.5 ? [120, 126, 76] : [150, 128, 80], wallH });
      if (hash01(i, 424) > 0.55) { const lx0 = hash01(i, 425) > 0.5 ? x0 + hw - 1 : x0 - 8, lw = 8;   // a lean-to against one end
        L.faced(FRONT, () => L.rect(lx0, deck - 6, lx0 + lw, deck - 1, [118, 92, 66]));
        L.faced([0, -0.7], () => L.rect(lx0 - 1, deck - 7, lx0 + lw + 1, deck - 6, [100, 84, 66])); }
      else if (hash01(i, 426) > 0.4) { const rx = x0 + hw + 4;                              // nets drying on a rack
        L.faced(cylAt(rx + 0.5, 0.5), () => { L.rect(rx, deck - 10, rx + 1, deck - 1, [90, 72, 56]); L.rect(rx + 9, deck - 10, rx + 10, deck - 1, [90, 72, 56]); });
        L.faced([0, -0.6], () => L.rect(rx, deck - 11, rx + 10, deck - 10, [104, 84, 64]));
        L.faced(FRONT, () => { for (let k = 1; k < 9; k++) for (let r = 0; r < 6 - (k % 3); r++) if ((k + r) % 2) L.px(rx + k, deck - 10 + r, [150, 140, 110]); }); }
      const side = hash01(i, 418) > 0.5 ? 1 : -1, lx = side > 0 ? x0 + hw + 3 : x0 - 6;
      L.faced([0, -0.6], () => { for (let r = 0; r < 18; r += 2) L.rect(lx + side * r * 0.3, deck + r, lx + 3 + side * r * 0.3, deck + r + 1, [160, 146, 112]); });   // a ladder down to the water: its rungs' tops
      if (hash01(i, 419) > 0.55) L.faced([0.3, 0], () => { for (let k = 0; k < 4; k++) L.px(x0 - 2 + k * 2, deck - 3, [150, 120, 90]); });   // a railing
      if (hash01(i, 420) > 0.6) { const c0 = side > 0 ? lx - 2 : lx - 10, c1 = c0 + 13; L.rect(c0, g - 1, c1, g + 1, [96, 70, 50]);
        L.rect(c0 + 1, g - 2, c1 - 1, g - 1, [124, 94, 66]); }   // a canoe moored below
      L.material("lantern", () => L.rect(x - 1, deck - 7, x + 1, deck - 5, [255, 206, 130], "lamp"));   // a lantern by the door, lit at dusk
    }
  } else if (rg === "mycelium") {
    for (const [x, i, a, b] of scatter(ctx, 46, ctx.seed + 420)) {
      if (a < 0.2) continue;
      main(x, (S, g, k, q) => {
        genMushroom(S, x, g + 1, i * 7919 + ctx.seed, R.fol, { size: (1.3 + b * 0.9) * k, glow: true, frost: !!R.frost });
      });
    }
  } else if (rg === "frostspire") {
    for (const [x, i, a, b] of scatter(ctx, 22, ctx.seed + 430)) {
      if (a < 0.3) continue;
      if (a > 0.75) {
        // (each shard its own lean and ridge, the cluster two to four: three upright alike in a row read as copies)
        main(x, (S, g, k) => { const nn = 2 + Math.floor(hash01(i, 5) * 3); for (let kk = 0; kk < nn; kk++) crystal(S, Math.floor(x + (kk * 4 - nn * 2 + 2) * k), g + 1, (8 + hash01(i + kk, 3) * 14) * k, 2 + kk % 2, undefined, true,
          { lean: (hash01(i * 3 + kk, 6) - 0.5) * 7 * k + (kk - (nn - 1) / 2) * 1.5 * k, split: (hash01(i * 5 + kk, 7) - 0.5) * 1.1 }); });
      } else {
        L.treeN = (L.treeN || 0) + 1;                     // (genTree steps out by itself; counted here)
        genTree(L, x, g, i * 7919 + ctx.seed, [R.pine || [40, 76, 84]], 1, "summer",
          { kind: b > 0.4 ? "pine" : "spruce", size: 1.0 + b * 0.5, snow: R.pinesnow ?? true });
      }
    }
  } else if (rg === "skyreach") {                       // the Builders' pillars: this country's trees (TREES)
    L.rigid = true;                                      // stone: nothing here sways in the wind
    treesOf(L, ctx, R, lights, 440);
  } else if (rg === "saltglass") {
    for (const [x, i, a, b] of scatter(ctx, 26, ctx.seed + 450)) {     // salt pillars and driftwood
      if (a < 0.35) continue;
      if (a<.41 && !snowy) {
        main(x,(S,gy,k)=>PW.specimen(S,x,gy,(12+b*15)*k,i,"cactus",[91,141,122],{bloom:(PW.curLand?PW.curLand.bloom>.2:ctx.season==="spring")?[242,114,101]:null}));
        continue;
      }
      if (a > 0.85) { PW.limb(L, x - 10, g - 2, x + 8, g - 6 - b * 6, 2, [150, 140, 136]); continue; }   // driftwood, round
      // a group of salt stacks as the far ones are drawn (saltPillar: a skirt of fallen salt, lumpy and tapering, a rounded cap,
      // banded), each its own girth and height, at uneven spaces (straight posts of one width with flat tops, a few px
      // apart, read as a row of pipes)
      main(x, (S, g, k) => { let px = x; for (let kk = 0; kk < trunc(1 + b * 3); kk++) {
        const h = (10 + hash01(i * 7 + kk, 2) * (20 + a * 26)) * k, hw = Math.max(1.5, (1.6 + hash01(i * 5 + kk, 3) * 2.6) * k);
        saltPillar(S, Math.round(px), g, h, hw, i * 31 + kk, ctx.x0, snowy); px += (hw * 2 + 2 + hash01(i * 3 + kk, 4) * 9 * k);
      } });
    }
  } else if (rg === "bramblemoor") {
    for (const [x, i, a, b] of scatter(ctx, 34, ctx.seed + 460)) {
      if (a < 0.3) continue;
      if (a > 0.76) {                                   // a thorn: may blossom in spring, haws in autumn
        L.treeN = (L.treeN || 0) + 1;
        genTree(L, x, g, i * 7919 + ctx.seed, R.fol, 1, snowy ? "winter" : ctx.season,
          { kind: "twisted", size: 0.8 + b * 0.4, bark: [60, 50, 50], snow: snowy, blossom: snowy ? null : R.blossom || (landTurned(ctx, i) ? [170, 40, 44] : null) });   // (haws on a tree that has turned)
      } else if (a > 0.66) {                            // a rowan: slender, red with berries from high summer
        L.treeN = (L.treeN || 0) + 1;
        genTree(L, x, g, i * 7919 + ctx.seed, landTurned(ctx, i) ? [[206, 96, 50], [224, 140, 56]] : R.fol, 1, snowy ? "winter" : ctx.season,
          { kind: "birch", size: 0.6 + b * 0.3, bark: [112, 100, 96], snow: snowy, blossom: snowy ? null : R.blossom || [214, 50, 44] });
      } else if (a > 0.58) main(x, (S, g, k) => {       // standing stones: one alone, a pair, or a short row going down in height
        const n = b > 0.7 ? 3 : b > 0.4 ? 2 : 1;
        for (let m = 0; m < n; m++) menhir(S, x + m * 13 * k, g + 1, (20 + hash01(i * 5 + m, 463) * 16) * (1 - m * 0.22) * k, Math.max(2, (3.5 + hash01(i * 3 + m, 464) * 2) * k), i * 9 + m, R);
      });
      else main(x, (S, g, k) => {                       // gorse, in flower
        PW.specimen(S,x,g,(10+b*4)*k,i,"gorse",[70,96,50],{snow:snowy,
          bloom:R.gorse || landHighSummer(ctx)?[250,210,60]:[236,196,60]});
      });
    }
  } else if (rg === "tidewatch") {
    for (const [x, i, a, b] of scatter(ctx, 30, ctx.seed + 470)) {
      if (a < 0.35 || openAt(ctx, x) > 0.02) continue;   // (nothing set on the land that has fallen away to a beach: openingsOf)
      if (a > 0.8) main(x, (S, g, k) => S.material("stone", () => blob(S, x, g - 4 * k, (8 + b * 6) * k, (5 + b * 3) * k, [150, 146, 140], { seed: i, rough: 0.3 })));   // rocks (wet in rain)
      else if (a > 0.6) {                               // rope fence posts
        for (let p = 0; p < 4; p++) {
          L.faced([0.3, 0], () => L.rect(x + p * 9, g - 9, x + p * 9 + 1, g, [130, 104, 80]));   // a post, round; the rope slung between, round too
          if (p < 3) L.faced(PW.segFacing(x + p * 9, g - 7, x + p * 9 + 9, g - 6, 0.5), () => L.line(x + p * 9, g - 7, x + p * 9 + 9, g - 6, [200, 180, 140]));
        }
      } else main(x, (S, g, k) => {                     // marram grass
        for (let kk = 0; kk < 8; kk++)
          blade2(S, x + kk * 2, g, x + kk * 2 + (hash01(i + kk, 2) - 0.5) * 4 * k, g - (6 + hash01(i * 3 + kk, 3) * 10) * k, R.fol[0]);
      });
    }
  } else if (rg === "cinderveil") {                   // crystals grown from the rock, geodes split open, stacks of columns, a terraced spring
    L.rigid = true;                                     // stone and glass: nothing here sways in the wind
    treesOf(L, ctx, R, lights, 480);                    // the crystals: this country's trees (TREES)
    for (const [x, i, a, b] of scatter(ctx, 120, ctx.seed + 481)) {   // and among them the other wonders, now and then
      if (a < 0.3) continue;
      const pick = hash01(i, 483), sd2 = i * 7919 + ctx.seed, onVerge = (draw) => L.stepOut && L.stepOut(x, g, draw);
      if (pick < 0.28) {                                // a geode
        const kind = hash01(i, 485) < 0.65 ? "amethyst" : "aquamarine", r0 = 10 + b * 8;
        if (onVerge((S, foot, r) => geode(S, x, foot + 1, r0 * r, kind, sd2, lights, { foot, ax: x }))) continue;
        geode(L, x, g + 1, r0, kind, sd2, lights);
      } else if (pick < 0.68) {                         // organ pipes: a stack of columns rising to one side, as they break
        const hw = 14 + a * 18, hmax = 34 + b * 46, side = hash01(i, 486) > 0.5 ? 1 : -1;
        organPipes(L, x - hw, x + hw, g + 1, (px) => { const u = (px - x) / hw;
          return hmax * (1 - Math.pow(Math.abs(u - side * 0.25) / 1.25, 2.2)) * (0.5 + 0.5 * fbm1((px + ctx.x0) / 10, sd2, 2)); }, sd2, { cw: 3, snow: snowy });
      } else {                                          // a terraced spring, steaming gently
        springTerraces(L, x, g + 1, 20 + b * 12, 4 + Math.floor(a * 2), 4, sd2, { snow: snowy });
      }
    }
  } else if (rg === "jadestep") {
    for (const [x, i, a, b] of scatter(ctx, 26, ctx.seed + 490)) {
      if (a < 0.25) continue;
      if (a > 0.85) { main(x, (S, g, k, q) => {             // a stone lantern shrine
        S.facetRect(x - 4, g - 4, x + 0.5, g, [150, 150, 146], -0.6, 1.08, 0.9, 0); S.facetRect(x + 0.5, g - 4, x + 5, g, [150, 150, 146], 0.6, 1.08, 0.9, 0);   // a stone lantern: square, a face to the light
        S.faced(cylAt(x, 2.5), () => S.rect(x - 2, g - 12, x + 3, g - 4, [170, 168, 160]));
        S.faced((xx, yy) => [clamp((xx + 0.5 - x) / 5.5, -1, 1) * 0.6, yy < g - 14 ? -0.8 : -0.3], () => S.rect(x - 5, g - 15, x + 6, g - 12, [140, 140, 136]));
        S.material("lantern", () => S.rect(x - 1, g - 10, x + 2, g - 7, [255, 230, 150], "lamp")); });
        continue;
      }
      main(x, (S, g0, k) => {
      // bamboo: a clump, not a fence (Jadestep). Culms come up from one spreading rhizome, close together,
      // tallest in the middle and splaying outward, and some stand behind the others (a little up the ground, smaller
      // and in the clump's shade), so a grove has depth inside it as well as between clumps. A big clump where the
      // zone is dense (a), a few culms where it is thin.
      const n = trunc(3 + b * 5 + (a > 0.7 ? 2 : 0)), offs = [];
      // each clump its own: how tall it has grown, how far apart its nodes, which bamboo (fresh green, dark, golden) - one
      // clump drawn over and over read as a fence of copies
      const hs = 0.62 + 0.7 * hash01(i, 7), ns = 6 + Math.floor(hash01(i, 8) * 3), BAM = [[[100, 162, 88], [120, 170, 84]], [[78, 132, 80], [92, 146, 86]], [[150, 168, 80], [170, 176, 86]]][Math.floor(hash01(i, 9) * 2.99)];
      let ox = 0;
      for (let kk = 0; kk < n; kk++) { offs.push(ox); ox += 3 * k; }   // (touching: a gap between culms leaves slivers of what is behind - lone pixels, check 22)
      const mid = ox / 2, order = offs.map((o, kk) => kk).sort((p, q) => (hash01(i * 23 + p, 6) < 0.35 ? 0 : 1) - (hash01(i * 23 + q, 6) < 0.35 ? 0 : 1));
      for (const kk of order) {
        const back = hash01(i * 23 + kk, 6) < 0.35, kb = back ? k * 0.82 : k, g = back ? g0 - Math.max(1, Math.round(2 * k)) : g0;
        const u = (offs[kk] - mid) / Math.max(mid, 1);   // -1..1 across the clump
        const bx = Math.round(x - mid + offs[kk]), h = (34 + (1 - u * u) * 26 + hash01(i * 11 + kk, 2) * 18) * kb * hs, lean = u * 0.07 + (hash01(i * 13 + kk, 3) - 0.5) * 0.06;
        const culm0 = kk % 3 ? BAM[0] : BAM[1], culm = back ? mul(culm0, 0.82) : culm0, leaf = mul(culm, 1.05), leafD = mul(culm, 0.8);
        for (let y = trunc(g - h); y < g; y++) {
          const node = (g - y) % ns === 0, cx = bx + Math.round((g - y) * lean);
          S.facetPx(cx, y, culm, -0.7, node ? 1.2 : 1.0, node ? 0.88 : 0.72); S.facetPx(cx + 1, y, culm, 0.7, node ? 1.2 : 1.0, node ? 0.88 : 0.72);   // each culm round: a side to the light
          if (node) { S.facetPx(cx - 1, y, culm, -0.7, 1.2, 0.88); S.facetPx(cx + 2, y, culm, 0.7, 1.2, 0.88); }   // its node a ring of one tone each side (pairs, not lone pixels)
          // leaves: short slanted strokes hanging from the upper nodes, alternating sides
          if (node && g - y > h * 0.45) {
            const side = ((g - y) / ns) % 2 ? 1 : -1, n = 3 + Math.floor(hash01(i * 17 + kk + y, 4) * 3);
            S.faced([side * 0.5, -0.5], () => { for (let k = 0; k < n; k++) { const lx = cx + (side > 0 ? 2 : -1) + side * k, ly = y + Math.floor(k / 2) + 1;
                S.px(lx, ly, k < 2 ? leaf : leafD); if (k < n - 1) S.px(lx, ly + 1, leafD); } });   // a leaf, its face up and out, its shaded underside a row below (a blade with body, not a stair of lone pixels)
          }
        }
        const tx = bx + Math.round(h * lean), ty = trunc(g - h);
        for (const [dx, dy] of [[-3, 2], [-2, 1], [-1, 0], [1, 0], [2, 1], [3, 2], [4, 3], [-4, 3]]) S.faced([dx * 0.15, -0.6 + dy * 0.2], () => { S.px(tx + dx, ty + dy, dy > 1 ? leafD : leaf);
          S.px(tx + dx, ty + dy + 1, leafD); });   // the top fan (each frond with its underside)
        if (R.snow) S.faced([0, -0.8], () => S.rect(tx - 2, ty - 1, tx + 4, ty + 1, [236, 240, 246]));
      }
      });
      if (R.blossom && b > 0.6)
        genTree(L, x + 14, g, i * 7919, [[240, 190, 210], [250, 210, 226]], 1, "spring", { kind: "twisted", size: 0.8, blossom: [255, 230, 240] });
    }
  } else if (rg === "rustfield") {                    // the old works given back: wheels and pylons grown over, young trees come up between them
    const green = snowy ? [[70, 96, 80], [226, 232, 242]] : R.fol, iron = [150, 82, 58], dress = snowy ? null : R.dress;
    // the old line's signals, still standing by it, their lamps still trimmed and lit after dusk - red or green (
    // Rustfield's own light by night; someone keeps them, as the storks keep the stacks): a post, its arm, the lamp
    for (const [x, i, a] of scatter(ctx, 340, ctx.seed + 520, 120)) if (a > 0.45) signalPost(L, x, g, i, lights, snowy);
    for (const [x, i, a, b] of scatter(ctx, 44, ctx.seed + 501)) {             // birch and thorn, self-sown
      if (a < 0.5) continue;
      L.treeN = (L.treeN || 0) + 1;
      genTree(L, x, g, i * 7919 + 5, R.fol, 1, ctx.season, { kind: ["birch", "birch", "bushy", "twisted", "poplar"][posmod(i, 5)], size: 0.6 + b * 0.5, blossom: R.blossom, snow: snowy });
    }
    for (const [x, i, a, b] of scatter(ctx, 60, ctx.seed + 500)) {
      if (a < 0.3 || (a <= 0.8 && hash01(i, 511) < 0.75 * fbm1((x + ctx.x0) / 200, ctx.seed + 512, 2) + 0.15)) continue;   // (the pylons where the old line ran, none for long stretches: a row read as copies)
      main(x, (S, g, k) => {
      if (a > 0.8) {                                    // a great wheel, half sunk, ivy over its shoulder and flowers at its foot: a toothed gear of green copper,
        const r = (12 + b * 14) * k, gy = g - r * 0.6, fly = posmod(i, 2) === 1, rim = fly ? 0.8 : 0.55;   // or an iron flywheel, thin-rimmed and six-spoked
        const shape = fly ? (ang, rr) => (rr < r + 1 && rr > r * rim) || rr < r * 0.2 || (rr < r * rim && Math.abs(Math.sin(ang * 3 + i)) < 0.07 + 0.6 / Math.max(2, rr))
          : (ang, rr) => (rr < r + 3 * (Math.sin(ang * 10) > 0 ? 1 : 0) && rr > r * rim) || rr < r * 0.25 || (rr < r * 0.6 && Math.abs(Math.sin(ang * 3 + i)) < 0.2);
        const tones = fly ? [[206, 124, 86], [116, 62, 48], [160, 90, 62]] : [[140, 206, 186], [66, 122, 112], [92, 158, 140]];
        gear(S, x, gy, r, shape, (ang, rr, y) => {
          if (rr > r * rim) return [tones[2], Math.cos(ang) * 0.95, Math.sin(ang) * 0.95];              // the rim: round, lit toward the light (Layer.domePx)
          return fly ? (rr < r * 0.2 ? [96, 158, 140] : [136, 78, 56]) : rr < r * 0.25 ? [150, 92, 66] : [126, 80, 60];   // spokes and boss: flat, facing us
        }, g);
        overgrow(S, x - r * 0.45, Math.round(gy - r - 3), g, r * 0.7, green, i * 29 + 502, { dens: 0.42, fall: 0.8, dress });
        if (!snowy) for (let k = -3; k <= 3; k++) { const fx = Math.round(x + k * r * 0.33 + (hash01(i + k, 503) - 0.5) * 3), fh = 2 + Math.floor(hash01(i * 3 + k, 504) * 4);   // tall flowers round its foot
          S.faced([0.3, 0], () => { for (let q = 0; q < fh; q++) S.px(fx, g - q, ramp(R.fol[0], q ? 1.0 : 0.8)); });
          S.facetPx(fx, g - fh, dress[posmod(i + k, dress.length)], -0.5, 1.0, 1.0, -0.5);
          S.facetPx(fx + 1, g - fh, dress[posmod(i + k, dress.length)], 0.5, 1.0, 0.86, -0.5); }
      } else {                                          // a lattice pylon: two legs braced crosswise, a crossarm, creepers to its waist; a stork's nest on some
        // (some broken off: the lattice ends ragged part way up, no arm - the top long since cut down for scrap)
        const broke = hash01(i, 513) < 0.3, H0 = Math.round((24 + Math.pow(b, 1.3) * 42) * k), h = broke ? Math.round(H0 * (0.35 + hash01(i, 514) * 0.3)) : H0;
        const lit = ramp(iron, 1.3), dk = ramp(iron, 0.74), hw = (y) => 1 + 6 * (1 - (g - y) / H0);
        const id0 = S.matId; S.matId = PW.matId("rust");   // rusted iron: a little shine
        for (let k = 0; k < 5; k++) { const y0 = g - h * k / 5, y1 = g - h * (k + 1) / 5, w0 = hw(y0), w1 = hw(y1);
          S.faced(PW.segFacing(x - w0, y0, x + w1, y1, 0.5), () => S.line(x - w0, y0, x + w1, y1, dk));
          S.faced(PW.segFacing(x + w0, y0, x - w1, y1, 0.5), () => S.line(x + w0, y0, x - w1, y1, dk));   // the braces, set back in the lattice
          S.faced([0, -0.5], () => S.line(x - w1, y1, x + w1 + 1, y1, iron)); }
        for (let y = g; y >= g - h; y--) { const w = Math.round(hw(y));   // the legs, two wide: angle iron, a face to each side
          S.facetPx(x - w, y, iron, -0.8, 1.3, 0.74, 0); S.faced([-0.3, 0], () => S.px(x - w + 1, y, iron)); S.facetPx(x + w, y, iron, 0.8, 1.3, 0.74, 0);
          S.faced([0.3, 0], () => S.px(x + w - 1, y, iron)); }
        // its crossarms: one or two, of their own spans, one end fallen on some (all alike, a row of pylons read as copies:)
        const arms = broke ? [] : hash01(i, 508) > 0.55 ? [0.82, 0.64] : [0.82], fallen = hash01(i, 509) > 0.7;
        arms.forEach((f, ai) => { const ay = g - Math.round(h * f), sp = Math.round((9 - ai * 2) * (0.8 + 0.4 * hash01(i + ai, 510))), droop = fallen && ai === 0 ? 1 : 0;
          for (let dx = -sp; dx <= sp; dx++) { const yy = ay + (droop && dx > 2 ? Math.round((dx - 2) * 0.6) : 0);
            S.faced([0, -0.8], () => S.px(x + dx, yy, lit)); S.faced([0, 0.7], () => S.px(x + dx, yy + 1, dk)); }   // the crossarm: its top, its underside
          for (const dx of [-sp + 1, sp - 1]) { if (droop && dx > 0) continue; S.material("glass", () => S.faced(cylAt(x + dx, 0.5), () => { S.px(x + dx, ay + 2, [214, 222, 226]);
            S.px(x + dx, ay + 3, [150, 166, 176]); })); } });   // the insulators, glass
        S.matId = id0; overgrow(S, x, Math.round(g - h * (0.45 + 0.4 * hash01(i, 505))), g, hw, green, i * 23 + 506, { dens: 1.1, fall: 1.0, dress });
        if (broke) S.faced([0, -0.8], () => { const w = Math.round(hw(g - h)); S.px(x - w, g - h - 1, lit); S.px(x + w, g - h - 2, lit); });   // its legs' ragged ends
        else if (hash01(i, 507) > 0.8) nest(S, x, g - h - 1, R); else S.faced([0, -0.8], () => S.rect(x - 1, g - h - 2, x + 1, g - h, lit));
      }
      });
    }
  } else if (rg === "applewick") {                    // orchard rows, haystacks, a farmhouse and its barn now and then
    for (const [x, i, a, b] of scatter(ctx, 700, ctx.seed + 452, 100)) {
      if (a < 0.55 || snowy && a < 0.7) continue;
      PW.planks(L, x + 30, g - 22, x + 64, g + 1, [168, 62, 48]); PW.roof(L, x + 47, g - 22, 20, 12, [92, 96, 110], "slate", i);   // the red barn
      L.faced([0, 0], () => { L.rect(x + 42, g - 12, x + 52, g + 1, [70, 40, 34]); L.line(x + 42, g - 12, x + 52, g, [210, 196, 170]);
        L.line(x + 52, g - 12, x + 42, g, [210, 196, 170]); });   // the door, flat in the wall
      PW.house(L, x - 6, g + 1, 30, { seed: i + 400, kind: "thatch", style: b > 0.5 ? "timber" : "plaster" });
    }
    for (const [x, i, a, b] of scatter(ctx, 26, ctx.seed + 453)) {
      if (a < 0.3) continue;
      if (a > 0.86 && a <= 0.9 && !snowy) { main(x, (S, g) => {   // a scarecrow keeping watch over the rows
        S.faced([0.3, 0], () => S.rect(x, g - 18, x + 1, g + 1, [110, 84, 60])); S.faced([0, -0.4], () => S.rect(x - 6, g - 13, x + 7, g - 12, [110, 84, 60]));   // the pole and the crosspiece
        S.faced(cylAt(x + 0.5, 2.5), () => S.rect(x - 2, g - 14, x + 2, g - 6, [150, 70, 60]));
        S.facetRect(x + 2, g - 14, x + 3, g - 6, [150, 70, 60], 0.8, 1.2, 0.85, 0);   // the coat, round, lit down one side
        S.faced(cylAt(x, 2), () => S.rect(x - 2, g - 18, x + 2, g - 14, [226, 200, 140]));
        S.faced([0, -0.8], () => { S.rect(x - 3, g - 19, x + 4, g - 18, [120, 96, 60]); S.rect(x - 1, g - 21, x + 2, g - 19, [120, 96, 60]); });   // the face, the hat
        S.faced([0, -0.3], () => { for (const dx of [-6, 6]) S.px(x + dx, g - 12, [222, 196, 112]); }); });
        continue;
      }
      if (a > 0.9 && !snowy) { main(x, (S, g, k) => {       // a haystack, its straw lit on the right
        const hay = R.wheat, r = (7 + b * 4) * k;
        S.material("hay", () => { for (let yy = 0; yy < r * 1.4; yy++) for (let dx = -r; dx <= r; dx++) {
          const f = dx / r, up = yy / (r * 1.4), ww = Math.sqrt(Math.max(0, 1 - up * up)) * r;
          if (Math.abs(dx) > ww) continue;
          S.facet3Px(x + dx, g - yy, hay, f, 1.12, (yy + dx * 3) % 5 === 0 ? 0.88 : 1, 0.74, 0.35, -0.4, -0.3);   // its round, lit and shaded by where the light is
        } }); });
        continue;
      }
      L.treeN = (L.treeN || 0) + 1;
      genTree(L, x, g + 1, i * 7919 + ctx.seed, R.fol, 1, snowy ? "winter" : ctx.season,
        { kind: posmod(i, 3) ? "bushy" : "oak", size: posmod(i, 3) ? 1.5 + b * 0.4 : 1.0 + b * 0.3, blossom: R.blossom, snow: snowy });
      if (R.fruit) for (let k = 0; k < 16; k++) {        // fruit among the leaves
        const fx = Math.round(x + (hash01(i * 7 + k, 454) - 0.5) * 30), fy = Math.round(g - 10 - hash01(i * 5 + k, 455) * 26);
        const j = fy * L.W + fx;
        if (fx < 0 || fx >= L.W || fy < 0 || !L.a[j] || L.rgb[j * 3 + 1] < L.rgb[j * 3]) continue;   // only on leaves
        L.faced([0, -0.5], () => L.put(j, R.fruit)); if (fy + 1 < L.H) L.occluded(0.35, () => L.faced([0, 0.6], () => L.put(j + L.W, R.fruit)));   // a round fruit: its top lit, its underside dark
      }
    }
  } else if (rg === "reedwater") {                    // the far bank: willows trailing, poplars standing
    treesOf(L, ctx, R, lights, 451, { spacing: 34, least: 0.28, size: [1.1, 0.6] });
  } else {                                              // greenmere: the trees every other country's are measured by (TREES, TREE)
    treesOf(L, ctx, R, lights, 450);
  }
  kitRuns(L, ctx, R);                                   // the runs that join the near layer's things (art bible)
  // Builder ruins: one shared architecture in every region (white stone, gold glyphs)
  // The same Builders everywhere, but weathered by where they stand: the stone takes on the region's colour;
  // ivy in green country, snow on top in the cold, scorch in Cinderveil, sand drifted at the foot in the deserts.
  const green = ["greenmere", "emberwood", "glimmerfen", "applewick", "reedwater", "jadestep", "bramblemoor", "mycelium", "deepwood", "rustfield"].includes(rg);
  const desert = ["saltglass", "skyreach", "tidewatch"].includes(rg), scorch = rg === "cinderveil";
  const st0 = [232, 228, 214].map((v, k) => Math.round(v * 0.72 + (R.mid || R.far)[k] * 0.28));
  for (const [x, i, a, b] of scatter(ctx, 1300, ctx.seed + 999, 120)) {
    if (a < 0.5) continue;
    const bays=1+trunc(b*3), h=26+hash01(i,999)*16;
    arcade(L,x+8*bays,g,h,i*7919+ctx.seed,{bays,green,snow:snowy,
      stone:scorch?mul(st0,.62):st0,sand:desert?(R.dirt || [200,180,140]):null});
  }
}

/* ---------------------------------------------------------------- the ground band */
function ground(L, ctx, R) {
  const rg = ctx.region, snowy = !!R.snow, Wd = L.W;
  const gcol = C(R.grass), dcol = C(R.dirt), path = R.path;
  const inPath = new Uint8Array(Wd * H), onGround = new Uint8Array(Wd * H);
  const open = PW.recedes && PW.recedes(rg);             // (its land beyond is the receding land: landscape.js; its lanes come down to the road over this verge)
  const snowTint = C([222, 228, 240]), PACKED = C([166, 182, 216]);
  // Grass after Slynyrd (Pixelblog 62): the far edge takes on the sky's haze, the near verge is the
  // warmest and richest; texture is clusters of blades that grow with nearness, in patches with quiet
  // ground between them (no dither, no lone pixels).
  const horizon = R.sky[1], gHi = C(ramp(R.grass, 1.12)), gLo = C(ramp(R.grass, 0.84)), gDeep = C(ramp(R.grass, 0.7));
  const fam = (c) => ({ g: C(c), hi: C(ramp(c, 1.12)), lo: C(ramp(c, 0.84)), deep: C(ramp(c, 0.7)) });
  const fam0 = { g: gcol, hi: gHi, lo: gLo, deep: gDeep }, fams = snowy && !R.thin ? [] : (R.patch || []).map(fam);   // R.patch: other growth in broad patches among the main one (heather, bracken, moor grass)
  const dk = new Map(), dirtAt = (k) => { let v = dk.get(k); if (!v) dk.set(k, v = C(ramp(R.dirt, k))); return v; };
  // Lakes (after Kingdom and Sword & Sworcery): now and then the meadow between the trees and the
  // road is still water. Its pixels are left empty; the engine fills them with the scene above,
  // mirrored at the far shore and rippled (engine.drawLakes). out.lake: per column [top, bottom].
  const streams = streamsIn(rg, ctx.seed, ctx.x0 - 80, ctx.x0 + Wd + 80), fords = fordsIn(rg, ctx.seed, ctx.x0 - 80, ctx.x0 + Wd + 80), river = PW.hasRiver(rg);
  const ford = new Int16Array(Wd * 2);                  // a ford's shallow rows by column (top, bottom), painted with the land
  const lakeThr = PW.soilOf(rg) === "terrace" && R.flooded ? null : PW.lakeThreshold(rg) ?? (R.mirror ? 0.45 : null),   // (land.js; the flooded terraces are their own water; a salt flat's film in its wet seasons)
    lake = lakeThr ? new Int16Array(Wd * 2) : null, inLake = new Uint8Array(Wd * H);
  const shoreDark = rg === "cinderveil" ? C([244, 236, 222]) : rg === "rustfield" && !snowy ? C([92, 160, 140]) : C(ramp(R.grass, 0.62)), reed = C(ramp(R.grass, 0.78)), reedTip = C(ramp([150, 110, 70], 0.9));
  const hazeOf = (c, f) => [lerp(c[0], horizon[0] / 255, f), lerp(c[1], horizon[1] / 255, f), lerp(c[2], horizon[2] / 255, f)];
  for (let x = 0; x < Wd; x++) {
    const wx = x + ctx.x0;
    // the ground's far edge, where it meets what stands behind: dips and rises of its own and a tuft or a stone here and
    // there (two pixels of wander read as a ruler-straight join of two layers)
    const edge = open ? CAM.GV + (PW.FEET_Y - CAM.GV) * PW.joinAt(rg, ctx.seed, wx) + (hash01(wx >> 1, ctx.seed + 74) - 0.5) * 2 : G0 + (fbm1(wx / 30.0, ctx.seed + 70, 3) - 0.5) * 5 + (fbm1(wx / 90.0, ctx.seed + 71, 2) - 0.5) * 4 - (hash01(wx >> 1, ctx.seed + 74) > 0.9 ? 1 + (hash01(wx, ctx.seed + 75) > 0.6 ? 1 : 0) : 0);
    let p0 = H * 0.835 + (fbm1(wx / 50.0, ctx.seed + 72, 3) - 0.5) * 5;
    let p1 = H * 0.925 + (fbm1(wx / 40.0, ctx.seed + 73, 3) - 0.5) * 5;
    if (path === "boardwalk") { p0 = H * 0.845; p1 = H * 0.915; }
    else if (open) { const mid = PW.FEET_Y + PW.roadBend(rg, ctx.seed, wx), half = 5.3 + (fbm1(wx / 70.0, ctx.seed + 76, 2) - 0.5) * 2.4; p0 = mid - half + (fbm1(wx / 24.0, ctx.seed + 72, 2) - 0.5) * 2.4; p1 = mid + half + (fbm1(wx / 19.0, ctx.seed + 73, 2) - 0.5) * 2.4; }   // (a country road: a cart's breadth, bending as it goes)
    let lt = 0, lb = 0;
    if (lake) {
      // a river all the way; ponds in the open stretches. A stream on a pond's way runs into it (stream(): the water does
      // not draw back from it - that left every stream running up into a gap between two ponds, joining nothing)
      const fd = fords.reduce((m, fx) => Math.min(m, Math.abs(fx - wx)), 1e9), fk = fd < FORD_HALF + 10 ? 0.5 + 0.5 * ((t) => t * t * (3 - 2 * t))(clamp((fd - 4) / (FORD_HALF + 6), 0, 1)) : 1;   // (narrower over the ford)
      let st = river ? fk : clamp((PW.lowness(rg, wx, ctx.seed) - lakeThr + (0.5 - PW.zoneAt(wx * 0.55, ctx.seed)) * 0.3) / 0.05, 0, 1);   // (in the land's hollows: land.js)
      // no pond of the road's own where a vista over open water lies ahead: a pond right beside the lake is a thing land
      // seldom does
      if (st > 0 && !river && nearWaterVista(rg, wx, ctx.seed)) st = 0;
      if (st > 0) {
        // each shore its own line: the far one wanders a little, the near one more, and the water's breadth swells and narrows
        // along it (in the open the breadth was the same everywhere and both shores ruler-straight)
        const top = G0 + 4, bot = p0 - 4;
        if (river) {
          // A river's course is laid out in metres and seen through the camera (not a band from
          // the far edge to the road, the same breadth for miles: a canal). Its
          // middle meanders 40-54 m out (bends some 100 m apart), its breadth 6-12 m, narrower over a ford; each shore's
          // row is where the land's plane is at that distance (rows linear in pace: a far reach thin, a near one broad).
          // Where the land opens on its broad (a lake vista, the same decision: land.js subjectOf) the far bank opens
          // and the river runs into it: one water.
          const rowAt = CAM.rowAt, SW = PW.W;
          const dc = clamp(47 + 15 * (fbm1(wx / 1500.0, ctx.seed + 514, 2) - 0.5) * 1.6, 40, 54), half = (3 + 3 * fbm1(wx / 420.0, ctx.seed + 515, 2)) * (0.6 + 0.4 * fk);
          const un = SW / 2 + (wx - SW / 2) * PAR.near / PAR.ground, vsp = vistaSpan(rg, un, ctx.seed), vs = vsp && vsp.kind === "lake" ? vsp : null;
          const open = vs ? clamp(Math.min(un - vs.a, vs.b - un) / 60, 0, 1) : 0;
          const far = rowAt(dc + half), nearRow = rowAt(dc - half);
          lt = Math.round(Math.max(top - 3, far - open * (far - edge)) + (fbm1(wx / 19.0, ctx.seed + 510, 3) - 0.5) * 2);
          lb = Math.min(bot, Math.round(nearRow + (fbm1(wx / 27.0, ctx.seed + 511, 3) - 0.5) * 3));
          if (open > 0.5) lt = Math.max(0, Math.ceil(edge));   // (the broad: water up to the ground's own far edge, where the lake beyond begins)
        } else {
          const yc = (top + bot) / 2, hh = (bot - top) / 2 * Math.sqrt(st) * (0.7 + 0.3 * fbm1(wx / 61.0, ctx.seed + 512, 2));
          // (at its broadest the far shore was clamped to one row - ruled straight again: it wanders below that row instead)
          lt = Math.max(top, Math.round(Math.max(yc - hh * 0.9, top + 1 + fbm1(wx / 23.0, ctx.seed + 513, 3) * 5) + (fbm1(wx / 19.0, ctx.seed + 510, 3) - 0.5) * 3)); lb = Math.min(bot, Math.round(yc + hh + (fbm1(wx / 27.0, ctx.seed + 511, 3) - 0.5) * 5));
        }
        if (lb - lt < 2) lt = lb = 0;
        else if (fd <= FORD_HALF - 3 + Math.floor(hash01(wx, ctx.seed + 665) * 6)) { ford[x * 2] = lt; ford[x * 2 + 1] = lb; lt = lb = 0; }   // a ford: shallow over gravel, the land's own (no mirror, walked across)
        else { lake[x * 2] = lt; lake[x * 2 + 1] = lb; }
      }
    }
    for (let y = Math.max(0, Math.ceil(edge)); y < H; y++) {
      if (lb && y >= lt && y < lb) { inLake[y * Wd + x] = 1; continue; }          // open water
      if (ford[x * 2 + 1] && y >= ford[x * 2] - 1 && y <= ford[x * 2 + 1]) { inLake[y * Wd + x] = 1; fordPx(L, ctx, R, x, y, ford[x * 2], ford[x * 2 + 1], fords, snowy); continue; }
      if (lb && (y === lt - 1 || y === lb)) { L.material(snowy ? "snow" : "wet edge", () => L.set(y * Wd + x, ...shoreDark)); onGround[y * Wd + x] = 1;
        inLake[y * Wd + x] = 1; continue; }   // the shore line
      const i = y * Wd + x;
      onGround[i] = 1;
      // grass: broad patches of light and shade, then blade clusters on top
      const near = y >= p1 ? 1 : clamp((y - edge) / (p0 - edge), 0, 1);      // 0 at the far edge .. 1 at the path
      const patch = fbm2(wx / 26.0, y / 7.0, ctx.seed + 71, 3);
      let F = fam0;
      if (fams.length) { const pv = fbm2(wx / 58.0, y / 9.0, ctx.seed + 81, 3); F = pv > 0.6 ? fams[0] : pv < 0.38 && fams[1] ? fams[1] : fam0; }
      let c = patch > 0.6 ? F.hi : patch < 0.36 ? F.lo : F.g, emit;
      const bladeH = y >= p1 ? 3 : near > 0.55 ? 2 : 1;
      if (snowy) {                                          // snow: soft drifts, blue in their hollows, a few dry stalks
        // (broad drifts the wind laid, a few metres across, in three tones - lit crest, the snow, its blue hollow; four tones
        // from a finer field broke into a salt-and-pepper speckle across the whole ground)
        const dr = fbm2(wx / 72.0, y / 10.0, ctx.seed + 77, 1) * 0.8 + fbm2(wx / 26.0, y / 5.0, ctx.seed + 177, 1) * 0.2;
        c = dr > 0.6 ? C([240, 244, 250]) : dr < 0.34 ? C([186, 200, 226]) : gcol;   // snow (an off-white, never white: matte): warm light, blue shadow in the hollows (never flat white)
        if (hash2(wx, Math.floor(y / 3), ctx.seed + 78) > 0.985 && fbm2(wx / 9.0, 1, ctx.seed + 79, 1) > 0.5) c = C([150, 130, 100]);
        if (R.thin && F !== fam0 && dr < 0.55) c = hash2(wx >> 1, y, ctx.seed + 82) > 0.8 ? F.lo : F.g;   // thin snow on a windswept moor: the heather and peat through it, where it did not drift
      } else if (fbm2(wx / 14.0, y / 5.0, ctx.seed + 77, 2) > 0.45 && hash2(bladeH === 1 ? wx >> 1 : wx, Math.floor(y / bladeH), ctx.seed + 78) > 0.86) c = (y % bladeH) === 0 ? F.hi : F.deep;   // (far off a blade is a cluster of two, never one pixel: Slynyrd)
      if (open && y < p0) { const pc = PAR.near + (PAR.ground - PAR.near) * (y - G0 - 2) / (PW.FEET_Y - G0 - 2), ln = PW.laneAt(rg, ctx.seed, wx + 0.5, pc) + (hash2(wx >> 1, y, ctx.seed + 87) - 0.5) * 0.3;
        if (ln < 1 && !(ln < 0.2 && hash2(wx >> 1, y, ctx.seed + 88) > 0.35)) { inPath[i] = 1; const v = snowy ? PACKED : dirtAt(ln > 0.42 && ln < 0.72 ? 0.86 : 1); L.madeOf(snowy ? "snow" : "earth", () => L.set(i, ...v)); continue; } }
      if (y < p0) c = hazeOf(c, (open ? 0 : 0.2) * (1 - near) ** 1.5);
      if (rg === "saltglass" || rg === "cinderveil") {          // a crust of polygons, foreshortened
        const e = crackle(wx, y, ctx.seed + 72), sx = rg === "saltglass";
        c = e.v < 0.5 ? gcol : sx ? gHi : gLo;                       // each plate a shade of its own
        if (!sx && snowy) {                                          // snow does not lie on warm ground: round the hot cracks the
          const hot = fbm2(wx / 30.0, y / 8.0, ctx.seed + 73, 2);    // crust is bare, dark and wet, its edge ragged where it melts back
          if (hot > 0.62 || (hot > 0.56 && hash2(wx, y, ctx.seed + 88) < (hot - 0.56) / 0.06)) c = C(ramp(BASALT, e.v < 0.5 ? 0.78 : 0.62));
        }
        if (!sx && !snowy) {                                         // cooled lava: here and there a field of plates stained by what came up with it
          const st = fbm2(wx / 60.0, y / 14.0, ctx.seed + 75, 2);
          if (st > 0.66 && e.v > 0.35) c = C(ramp(R.grass, 1).map((v, q) => v * 0.84 + [226, 200, 96][q] * 0.16));         // sulphur
          else if (st < 0.32 && e.v > 0.4) c = C(ramp(R.grass, 1).map((v, q) => v * 0.84 + [104, 184, 160][q] * 0.16));    // copper-green
        }
        if (sx && !snowy && e.edge >= 0.9 && hash2(wx >> 1, y, ctx.seed + 86) > 0.986 && fbm2(wx / 40.0, y / 8.0, ctx.seed + 87, 2) > 0.42) { c = C([255, 240, 248]);
          emit = "salt"; }   // Saltglass by night
        //: salt crystals in the crust holding the starlight, two pixels each, in drifts; by day lost in the white
        if (e.edge < 0.9) {
          c = C(ramp(R.grass, sx ? 0.82 : 0.55));
          if (!sx) { const hot = fbm2(wx / 30.0, y / 8.0, ctx.seed + 73, 2), vein = fbm2(wx / 44.0, y / 9.0, ctx.seed + 74, 2);
            if (hot > 0.71) { emit = hot > 0.75 ? "lava" : "ember"; c = C(hot > 0.75 ? [255, 140, 60] : [214, 96, 60]); L.cycle(x, y, 3); }   // the fire still under it, seen in a few cracks: brightest in the middle of the patch
            else if (vein > 0.7) { emit = "crystal"; c = C(vein > 0.75 ? [150, 110, 230] : [110, 84, 176]); } }                       // veins of crystal filling the others
        } else if (e.edge < 1.9 && e.above) c = sx ? C(ramp(R.grass, 1.08)) : gHi;   // the raised lip of each plate catches the light
      }
      if (emit) L.material(emit, () => L.set(i, Math.min(1, c[0]), Math.min(1, c[1]), Math.min(1, c[2]), true)); else L.set(i, Math.min(1, c[0]), Math.min(1, c[1]), Math.min(1, c[2]), emit);
    }
    // the path
    for (let y = Math.max(0, Math.ceil(p0)); y < p1 && y < H; y++) {
      const i = y * Wd + x;
      inPath[i] = 1;
      let pk = 1, pc = null, pg = path === "flag" || path === "steps" ? "stone" : path === "boardwalk" ? "wood" : null;   // (what its top is: stone and boards shine when wet)
      if (path === "boardwalk") {                    // boards across the way, each its own shade and grain, nailed at both ends,
        const bi = Math.floor(wx / 5), bx = posmod(wx, 5), yy = y - Math.ceil(p0), depth = Math.ceil(p1) - Math.ceil(p0);   // the far edge lit, the near one in shade
        pk = 0.9 + hash01(bi, ctx.seed + 95) * 0.18;
        if (bx === 0) pk = 0.5; else if (bx === 1) pk *= 1.12; else if (bx === 4) pk *= 0.9;
        if (bx > 1 && bx < 4 && hash2(bi * 7 + bx, Math.floor(yy / 3), ctx.seed + 96) > 0.8) pk *= 0.88;                    // grain
        if ((yy === 2 || yy === depth - 3) && bx === 2) pk = 1.3;                                                          // nail heads
        if (yy === 0) pk = 1.22; else if (yy >= depth - 1) pk = 0.62;
      }
      else if (path === "flag") {                      // irregular flagstones, each its own shade, lit along its upper lip
        const e = crackle(wx * 0.8, y, ctx.seed + 92);
        pk = e.edge < 0.8 ? 0.82 : e.edge < 1.7 && e.above ? 1.08 : 0.94 + Math.round(e.v * 3) * 0.03;
      } else if (path === "steps") {                     // worn stone pavers: long slabs, each its own shade, lips lit
        const e = crackle(wx * 0.6, y * 0.8, ctx.seed + 93);
        pk = e.edge < 0.8 ? 0.84 : e.edge < 1.6 && e.above ? 1.07 : 0.95 + Math.round(e.v * 3) * 0.025;
      }
      else if (path === "rails") {                    // the old line: sleepers across the way, each its own shade, half sunk in the earth; two rails along it,
        const f = (y - p0) / (p1 - p0), sl = posmod(wx, 11), slp = sl < 4 && f > 0.1 && f < 0.9, id = Math.floor(wx / 11);   // red with rust, bright where they still catch the light; grass come up between
        const rail = (r0) => { const d = y - Math.round(p0 + (p1 - p0) * r0); return d === 0 ? 1 : d === 1 ? 2 : 0; }, rl = rail(0.26) || rail(0.72);
        if (rl) { const bright = rl === 1 && hash01(Math.floor(wx / 9), ctx.seed + 96) > 0.3;
          pc = C(rl === 1 ? (bright ? [214, 132, 92] : [186, 104, 72]) : [104, 62, 50]); pg = bright ? "metal" : "rust"; }   // the rails' tops worn bright, metal still
        else if (!snowy && fbm2(wx / 17.0, y / 5.0, ctx.seed + 99, 2) > 0.5) pc = hash2(Math.floor(wx / 2), Math.floor(y / 2), ctx.seed + 95) > 0.7 ? gHi : fbm2(wx / 5.0, y / 2.0, ctx.seed + 94, 2) > 0.5 ? gcol : gLo;
        else if (slp && hash01(id, ctx.seed + 92) > 0.12) pk = (sl === 0 ? 0.98 : sl === 3 ? 0.72 : 0.8 + hash01(id, ctx.seed + 97) * 0.08) * (fbm2(wx / 3, y / 9, ctx.seed + 98, 2) > 0.66 ? 0.94 : 1);
        else { pk = 0.96 + Math.round(fbm2(wx / 9.0, y / 3.0, ctx.seed + 93, 2) * 3) * 0.04; if (f < 0.08) pk = 0.86; }
      } else if (path === "salt") {                    // a road trodden smooth across the crust: a shade darker, few cracks, two cart ruts
        const f = (y - p0) / (p1 - p0), rut = 0.03 * Math.sin(wx / 23.0);
        pk = crackle(wx * 0.5, y, ctx.seed + 90).edge < 0.5 ? 0.8 : 0.88;
        if (Math.abs(f - 0.32 - rut) < 0.05 || Math.abs(f - 0.7 + rut) < 0.05) pk = 0.8;
        if (f < 0.08) pk = 0.78;
      }
      else if (path === "snow") pk = fbm2(wx / 16.0, y / 3.0, ctx.seed + 91, 2) > 0.6 ? 0.95 : y - p0 < 2 ? 0.9 : 1;   // soft drifts, a trodden edge
      else {
        // an earth road: two worn ruts, a few pebbles each lit on top with a shadow beneath, a soft
        // darker band where the grass edge shades it; broad quiet areas between (Slynyrd, Pixelblog 2)
        const f = (y - p0) / (p1 - p0), rut = 0.035 * Math.sin(wx / 23.0) + 0.02 * Math.sin(wx / 7.3);
        if (Math.abs(f - 0.3 - rut) < 0.06 || Math.abs(f - 0.72 + rut) < 0.06) pk = 0.9;
        if (f < 0.09) pk = 0.88;
        const pb = (yy) => hash2(Math.floor(wx / 2), yy, ctx.seed + 74) > 0.985;
        if (pb(y)) pk = 1.16; else if (pb(y - 1)) pk = 0.76;
        if (fbm2(wx / 30.0, y / 6.0, ctx.seed + 75, 2) > 0.66) pk *= 0.95;
        if (path === "leaves" && fbm2(wx / 8.0, y / 3.0, ctx.seed + 79, 2) > 0.62 && hash2(wx >> 1, y, ctx.seed + 79) > 0.55) pc = snowy ? C([236, 240, 248]) : C(ramp([200, 70, 40], 0.8 + 0.4 * hash2(Math.floor(wx / 2), y, 81)));   // (each leaf two pixels: no salt and pepper)
      }
      let c = pc || dirtAt(pk);
      // under snow the road is trodden snow: packed, a clear step darker and bluer than the drifts beside it, the ruts and the
      // shaded far edge darker again where the earth shows through (mixed toward the drifts' own near-white it was lost in
      // them: eight countries' roads vanished in winter, and the travelers walked on a blank band)
      if (snowy && path !== "snow" && path !== "salt") { const k = pk < 0.93 && !pc ? 0.36 : 0.5; c = [lerp(c[0], PACKED[0], k), lerp(c[1], PACKED[1], k), lerp(c[2], PACKED[2], k)]; pg = null; }
      L.madeOf(snowy ? "snow" : PATH_MAT[path] || "earth", () => L.material(pg, () => L.set(i, Math.min(1, c[0]), Math.min(1, c[1]), Math.min(1, c[2]))));   // (the road: what it is laid with)
    }
    if (path !== "boardwalk" && !snowy) {   // grass spilling over the road's edges
      const t0 = hash2(wx, 1, ctx.seed + 82), t1 = hash2(wx, 2, ctx.seed + 82);
      if (t0 > 0.55) for (let k = 0; k < 1 + (t0 > 0.85 ? 1 : 0); k++) L.set(Math.ceil(p0 + k) * Wd + x, ...(k ? gDeep : gLo));
      if (t1 > 0.5) for (let k = 1; k <= 1 + (t1 > 0.82 ? 1 : 0); k++) L.set(Math.floor(p1 - k) * Wd + x, ...(k === 1 ? gcol : gHi));
    }
    if (path === "boardwalk") {                         // the ground beneath it shut in, and posts going down into the bog, lit on one side
      (L.walk || (L.walk = new Int16Array(Wd).fill(-1)))[x] = Math.ceil(p1);   // (its deck's underside, for its cast shadow)
      for (let y = Math.ceil(p1); y < Math.ceil(p1) + 2; y++) L.occlude(y * Wd + x, y === Math.ceil(p1) ? 0.6 : 0.4);   // (the ground under it shut in from the sky)
      const pp = posmod(wx, 36);
      if (pp < 3) { const w0 = L.standWet; L.standWet = true; L.stand(Math.ceil(p1), (S) => S.faced([(pp - 1) * 0.8, 0], () => { for (let y = Math.ceil(p1); y < H * 0.96; y++) S.put(y * Wd + x, ramp(R.dirt, pp === 0 ? 0.75 : pp === 1 ? 0.55 : 0.42)); })); L.standWet = w0; }   // (a boardwalk's posts stand in the bog: they belong to the water, as a bridge's do) a round post, a column of it at a time   // hung from the walk's near edge
    }
  }
  let dress = snowy ? null : R.dress;                  // no flowers in the snow
  if (!snowy && landLeavesDown(ctx) && ["greenmere", "reedwater", "applewick", "jadestep", "glimmerfen"].includes(rg))   // (where the broadleaf woods shed)
    dress = [[206, 96, 44], [226, 156, 62], [170, 72, 44], [236, 196, 90]];   // fallen leaves instead of flowers
  if (R.shoots) dress = [[110, 170, 80], [255, 170, 96], [176, 124, 236]];
  const verge = new Uint8Array(Wd * H);
  for (let i = 0; i < verge.length; i++) verge[i] = onGround[i] && !inPath[i] && !inLake[i] ? 1 : 0;
  const soil = L.mid ? L.mid.slice() : null;             // (the bare ground's own material, before anything is put on it: dampBanks)
  if (lake && rg === "cinderveil") {                    // a hot spring: a rim of travertine, a second lip below it, steam rising here and there
    for (let x = 0; x < Wd; x++) { const lb = lake[x * 2 + 1], wx = x + ctx.x0; if (!lb) continue;
      if (onGround[(lb + 1) * Wd + x] && !inPath[(lb + 1) * Wd + x]) L.set((lb + 1) * Wd + x, ...C(hash01(wx >> 1, ctx.seed + 503) > 0.8 ? [232, 186, 116] : TRAVERTINE));
      if (posmod(wx, 37) === 0 && hash01(wx, ctx.seed + 504) > 0.4) (L.smoke || (L.smoke = [])).push([x, lake[x * 2] + 2 + Math.floor(hash01(wx, ctx.seed + 505) * Math.max(1, lb - lake[x * 2] - 4)), 1]); }
  } else if (lake && rg !== "saltglass") {              // the shores: each country's own banks, changing along the way
    // (ponds are passed many times a day: reeds alone everywhere read as one pond). Each stretch of shore has a kind by its
    // world position; now and then a jetty runs out from the near bank, or a boathouse stands on the far one.
    const kinds = rg==="jadestep" || rg==="glimmerfen" ? [...PW.pondBanks(rg),"boathouse"] : PW.pondBanks(rg), stone = PW.stoneOf(rg), sand = [212, 194, 150], bark = [78, 58, 46];
    const kindAt = (wx) => kinds[Math.floor(hash01(Math.floor(wx / 260), ctx.seed + 506) * kinds.length)];
    const reed255 = reed.map((v) => v * 255);
    for (let x = 0; x < Wd; x++) {
      const lt = lake[x * 2], lb = lake[x * 2 + 1], wx = x + ctx.x0;
      if (!lb) continue;
      const kind = kindAt(wx);
      for (const [yy, sd, far] of [[lb, 70, false], [lt - 1, 71, true]]) {
        if (kind === "reeds" || kind === "jetty" || kind === "boathouse") {
          if (hash2(wx, sd, ctx.seed + 501) < (kind === "reeds" ? 0.72 : 0.86)) continue;
          const h = 2 + Math.floor(hash2(wx, sd + 2, ctx.seed + 502) * 4);
          L.bend(x, yy, () => { for (let k = 1; k <= h; k++) { if (k === h) L.set((yy - k + 1) * Wd + x, ...reedTip);
              else L.facetPx(x, yy - k + 1, reed255, -0.7, 1.25, 1.0); if (k < h && x + 1 < Wd) L.facetPx(x + 1, yy - k + 1, reed255, 0.7, 1.25, 1.0); } }, "bend", "reed");   // two wide, two sides
        } else if (kind === "stones") {                 // stones at the water's edge, half in it, their tops lit; in runs
          const cell = Math.floor(wx / 8), run = fbm1(wx / 13, ctx.seed + 507 + sd, 2), sw = 3 + Math.floor(hash01(cell, ctx.seed + 508 + sd) * 4), u = posmod(wx, 8);
          if (run < 0.45 || u >= sw) continue;
          const st = snowy ? [214, 220, 232] : ramp(stone, 0.9 + 0.2 * hash01(cell, ctx.seed + 509)), ht = 2 + Math.round(Math.sin(Math.PI * (u + 0.5) / sw) * (1 + hash01(cell, ctx.seed + 515)));   // a rounded stone, 3-6 wide
          L.material(snowy ? "snow" : "wet edge", () => L.faced(moundAt(cell * 8 - ctx.x0 + sw / 2, yy + 1, sw / 2 + 1), () => { L.px(x, yy + 1, ramp(st, 0.72));
            for (let k = 0; k < ht; k++) L.px(x, yy - k, k === ht - 1 ? ramp(st, 1.15) : st); }));
        } else if (kind === "sand") {                   // a little shore of sand, wider on the near side, wet at the water
          const wdt = far ? 1 : 2 + Math.floor(fbm1(wx / 23, ctx.seed + 510, 2) * 3);
          for (let k = 0; k < wdt; k++) { const y = far ? yy - k : yy + 1 + k, ii = y * Wd + x; if (y < 0 || y >= H || inPath[ii]) continue;
            L.faced(GROUND_UP, () => L.set(ii, ...C(k === 0 && !far ? mul(sand, 0.8) : hash2(wx, y, ctx.seed + 511) > 0.93 ? ramp(sand, 0.88) : sand))); }
        } else if (kind === "roots") {                  // roots of the trees on the bank running down into the water
          if (posmod(wx, 9) !== 0 || hash01(Math.floor(wx / 9), ctx.seed + 512 + sd) < 0.4) continue;
          const len = 3 + Math.floor(hash01(Math.floor(wx / 9), ctx.seed + 513 + sd) * 4), dir = far ? 1 : -1;
          for (let k = 0; k < len; k++) { const xx = x + k, y = yy + dir * Math.floor(k / 2) + (far ? 0 : 0); if (xx >= Wd) break;
            L.faced([0.2, -0.5], () => L.px(xx, y, k === 0 ? ramp(bark, 1.15) : bark)); }
        }
      }
      // a jetty out from the near bank: boards across the way (the way runs away from us), the far end narrower, posts down into
      // the water at its end, its near edge in shade; one to a stretch, where the water is wide enough
      if (kind === "jetty" && posmod(wx, 260) === 130 && lb - lt >= 6) pondJetty(L, x, lt, lb, ctx.seed + Math.floor(wx / 260));
      if (kind === "boathouse" && posmod(wx, 260) === 120 && lb - lt >= 5 && lt > G0 + 9) { L.standWet = true; L.stand(lt, (S) => {
        const seed=ctx.seed+Math.floor(wx/260);
        if(rg==="jadestep" || rg==="glimmerfen"){
          const half=Math.round(1.7*personAt(lt));
          townHouse(S,x-half,lt+3,2*half,2,rg,seed,null,true);
        } else pondBoathouse(S,x,lt,seed,snowy);
      }, x); L.standWet = false; }
    }
  }
  if (lake) L.lake = lake;
  if (dress) dots(L, ctx, verge, dress, ctx.seed + 76, rg === "glimmerfen" || rg === "mycelium" || rg === "cinderveil");
  if (rg === "bramblemoor" && landHighSummer(ctx) && !snowy)   // glow-worms in the heather on a summer night, lit after dusk, few, in drifts
    for (let y = G0 + 4; y < H; y++) for (let x = 0; x < Wd; x++) { const i = y * Wd + x, wx = x + ctx.x0;
      if (verge[i] && hash2(wx, y, ctx.seed + 88) > 0.9982 && fbm2(wx / 70.0, y / 10.0, ctx.seed + 89, 2) > 0.5) L.material("glowcap", () => L.set(i, ...C([196, 255, 120]), true)); }
  // the trees on this side of the land: a thing cut by a piece's edge is drawn by both, its halves placed by the one root
  if (open) for (const [U, p, hm, kind, sd] of PW.vergeTrees(rg, ctx.seed, ctx.x0 - 190, ctx.x0 + Wd + 190)) { const gy = Math.round(CAM.GV + (PW.FEET_Y - CAM.GV) * p), h = hm * CAM.F / CAM.lens.dOf(p), x = Math.round(U - ctx.x0);
    if (x > -h * 0.7 && x < Wd + h * 0.7) L.stand(gy, (S) => kind === "cottage" ? PW.cottage(S, x, gy, h / hm, sd, snowy, R.grass, rg) : PW.crown(S, x, gy, h, kind, sd, R.fol, { bare: PW.landBare(kind, sd, ctx.season), snow: snowy, fruit: R.fruit, stone: R.wallStone, region: rg, R, season: ctx.season }), x); }
  // props in the band behind the path
  const ROCK = { saltglass: [236, 232, 240], cinderveil: ramp(BASALT, 0.8), rustfield: [150, 86, 62] };
  for (const [x, i, a, b] of scatter(ctx, 24, ctx.seed + 80)) {
    if (a < 0.45 || (lake && lake[xi(L, x) * 2 + 1])) continue;
    const gy = trunc(G0 + 6 + b * (H * 0.835 - G0 - 8));
    const stony = rg === "saltglass" || rg === "cinderveil" || rg === "skyreach";
    if (a > 0.85 && !stony && fbm1((x + ctx.x0) / 180, ctx.seed + 85, 2) < 0.45) continue;   // (stones where the ground is stony, none for long stretches: one every so often read as a row)
    if (a > 0.85 || stony) {
      const w = trunc(2 + b * 4), rc = ROCK[rg] || [126, 122, 130];
      if (rg === "cinderveil" && hash01(i, ctx.seed + 81) > 0.45) { L.stand(gy, (S) => gemCluster(S, x, gy, 4 + b * 7, gemOf(hash01(i, ctx.seed + 82)), i * 31 + ctx.seed, null, { n: 2 + (i & 1), bare: snowy }), x, true);
        continue; }
      // a boulder, rough and rounded, its own squatness, now and then a smaller one beside it; snow on its top in winter (stepped
      // rectangles read as flat bricks, a row of stumps along the verge)
      const ry = Math.max(1.5, w * (0.5 + hash01(i, ctx.seed + 83) * 0.4)), pair = hash01(i, ctx.seed + 84) > 0.55;
      L.stand(gy, S => {
        PW.boulder(S,x,gy,w,ry,rc,i*7+3,{snow:snowy});
        if(pair) PW.boulder(S,x+w+1,gy,w*.45,ry*.45,ramp(rc,.92),i*7+4,{snow:snowy});
      }, x, true);
      if (snowy || rg === "saltglass" || rg === "skyreach" || rg === "cinderveil") {   // sand, salt, ash or snow drifted into its lee (the wind blows toward the left)
        const dc = snowy ? [232, 238, 248] : ramp(R.grass, 1.06), dl = w + 3 + Math.floor(b * 4);
        L.faced([-0.2, -0.75], () => { for (let k = 0; k < dl; k++) { const hh = Math.round((1 - k / dl) * Math.min(2, w / 2));
            for (let r = 0; r <= hh; r++) L.px(x - w - k, gy - r, r === hh ? ramp(dc, 1.05) : dc); } }); }
    } else if (!snowy) {
      if (open) { if (a > 0.66 && gy > CAM.GV + (PW.FEET_Y - CAM.GV) * PW.joinAt(rg, ctx.seed, x + ctx.x0)) L.stand(gy, (S) => PW.crown(S, x, gy, (5 + b * 7) * (0.8 + 0.5 * (gy - G0) / 26), "bush", i * 5 + 9, R.fol), x); }
      else L.stand(gy, (S) => blob(S, x, gy - 2, 3 + b * 3, 2.5 + b * 1.5, mul(R.fol[posmod(i, R.fol.length)], 0.85), { seed: i * 5 + 9 }), x);
    }
  }
  // From the catalog: milestones marking distances to places you never reach, and roadside
  // shrines with a candle and offerings.
  const py = trunc(H * 0.835) - 1, stone = snowy ? [210, 214, 226] : [150, 146, 140];
  for (const [x, i, a] of scatter(ctx, 5500, ctx.seed + 610, 40)) {   // rare, in six designs (tools/audit: a watched day's count)
    if (a < 0.4) continue;
    L.stand(py, (S) => S.faced([0, 0], () => milestone(S, x, py, i, stone, snowy)), x);   // (its faces turned to the road; facets and tops record their own)
  }
  for (const [x, i, a] of scatter(ctx, 5100, ctx.seed + 620, 40)) {   // rare, in 4 designs (tools/audit: a watched day's count)
    if (a < 0.45) continue;
    L.stand(py, (S) => S.faced([0, 0], () => wayside(S, x, py, i, rg, snowy, stone)), x);
  }
  if (rg === "deepwood") {                             // roots running out across the verge, flat on the ground; ferns standing in it
    for (const [tx, i, tw] of deepTrunksOnGround(ctx)) for (let r = 0; r < 2 + (i % 2); r++) {   // from each trunk's foot
      const sd = hash01(i * 5 + r, 491) > 0.5 ? 1 : -1, len = 6 + hash01(i * 7 + r, 492) * 16, bend = (hash01(i * 9 + r, 493) - 0.3) * 1.2;
      let px = tx + sd * tw * 0.6 * (0.5 + hash01(i + r, 494)), py = G0 + 2;
      for (let t = 0; t < len; t++) {
        const u = t / len, wd = Math.max(1, Math.round((1 - u) * 3));
        px += sd * (1.2 + bend * u); py += 0.45 + 0.5 * u; if (py > H * 0.835 - 3) break;
        for (let q = 0; q < wd; q++) L.px(px + q * sd, py, q === 0 ? [104, 84, 62] : [72, 56, 42]);
        L.px(px, py + 1, [52, 44, 34]);
      }
    }
    if (!snowy) for (const [x, i, a] of scatter(ctx, 14, ctx.seed + 494)) {
      if (a < 0.4) continue;
      const gy = trunc(G0 + 4 + hash01(i, 495) * (H * 0.835 - G0 - 8));
      L.stand(gy, (S) => fern(S, x, gy, 3 + a * 4, ramp(R.fol[1], 1.05), i), x);
    }
    if (!snowy) for (const [x, i, a] of scatter(ctx, 7, ctx.seed + 488)) if (a > 0.6) {   // glowing moss in the verge, a third its own light
      const y = trunc(G0 + 3 + hash01(i, 489) * (H * 0.835 - G0 - 6)); L.material("glowcap", () => { L.px(x, y, [140, 232, 176], true); if (hash01(i, 487) > 0.5) L.px(x + 1, y, [110, 200, 150], true); });
    }
    // and the trees come right up to the path: trunks standing on the verge itself, at every depth
    // between the near trees and the road's edge, each moving with the row its foot is on and sized by its nearness
    const ga = G0 + 2, gf = PW.FEET_Y, scaleAt = (y) => (PAR.near + (PAR.ground - PAR.near) * (y - ga) / (gf - ga)) / PAR.ground;
    const bark = snowy ? [86, 76, 70] : [78, 62, 50], moss = snowy ? [222, 228, 234] : [86, 128, 60];
    const SW = PW.W, toN = (u) => SW / 2 + (u - SW / 2) * PAR.near / PAR.ground;   // a ground position in the near layer's (for the glades)
    for (const [x, i, a, b] of scatter(ctx, 44, ctx.seed + 496)) {
      if (a < 0.25 + 0.55 * fbm1(toN(x + ctx.x0) / 150, ctx.seed + 476, 2) || deepGlade(toN(x + ctx.x0), ctx.seed) || (ctx.nearOpen && ctx.nearOpen(toN(x + ctx.x0)) > 0.02)) continue;   // (thickets and gaps, as the near trees'; none in a vista's clearing)
      const foot = Math.round(ga + 6 + hash01(i, 497) ** 0.7 * (H * 0.835 - 3 - ga - 6)), w = Math.round((7 + b * 10) * scaleAt(foot) / scaleAt(ga));
      const fork = hash01(i, 501) < 0.3 ? Math.round(H * (0.1 + hash01(i, 502) * 0.14)) : 0;   // (some part into two limbs as they rise)
      L.stand(foot, (S) => {
        forestTrunk(S, x, foot, -4, w, ramp(bark, 0.78 + a * 0.3), i * 7 + 3, { roots: true, moss, fungi: true, glow: !snowy, fork, cut: true });
        if (!snowy && hash01(i, 498) > 0.8) for (let k = 0; k < 2; k++)
          PW.mushroom(S, x + (k - 1) * 4 + w * 0.7 * (hash01(i, 499) > 0.5 ? 1 : -1), foot + 1, 3 + (k % 2) * 2, 2 + (k % 2), [130, 230, 200], [214, 220, 200], [236, 255, 240], 0.5, i * 3 + k);
      }, x);
    }
  }
  for (const sx0 of streams) stream(L, ctx, R, sx0 - ctx.x0, lake, river);
  if (soil && !snowy) dampBanks(L, ctx, R, (i) => onGround[i] || inPath[i], soil, lake);
  L.settleStanders();   // (what stands where a stream ran after it was put up: taken away, Layer.settleStanders)
}

/* The damp ground round water: a pond's and a stream's banks drink from it, so the ground is darker the nearer it lies and the
 * more porous it is (materials.js wetOf: what water in its pores does to a colour), bare and trodden to mud in places at the
 * very edge. The reach is ragged, broken where the turf comes down to the water, and foreshortened as the ground is (three across to one down). Only ground still bare: what
 * was painted over it since (stones, reeds, a bridge) keeps its own colour. */
function dampBanks(L, ctx, R, bare, soil, lake) {
  const Wd = L.W, D = new Float32Array(Wd * H).fill(99), dark = new Map(), liquid = new Map(), ask = (memo, id, f) => { let v = memo.get(id); if (v === undefined) memo.set(id, (v = f(PW.material(id)))); return v; };
  let any = false;
  for (let y = G0; y < H; y++) for (let x = 0; x < Wd; x++) { const i = y * Wd + x;
    if ((lake && lake[x * 2 + 1] && y >= lake[x * 2] && y < lake[x * 2 + 1]) || (L.cyc && L.cyc[i] === 4) || (L.mid[i] && ask(liquid, L.mid[i], (m) => PX.liesLevel(m) > 0))) { D[i] = 0; any = true; } }
  if (!any) return;
  // how far each cell is from the water, in rows (a chamfer transform: down and back up)
  const near = (i, j, c) => { if (D[j] + c < D[i]) D[i] = D[j] + c; };
  for (let y = G0; y < H; y++) for (let x = 0; x < Wd; x++) { const i = y * Wd + x; if (x) near(i, i - 1, 1 / 3); if (y > G0) { near(i, i - Wd, 1); if (x) near(i, i - Wd - 1, 1.05); if (x + 1 < Wd) near(i, i - Wd + 1, 1.05); } }
  for (let y = H - 1; y >= G0; y--) for (let x = Wd - 1; x >= 0; x--) { const i = y * Wd + x; if (x + 1 < Wd) near(i, i + 1, 1 / 3); if (y + 1 < H) { near(i, i + Wd, 1); if (x) near(i, i + Wd - 1, 1.05); if (x + 1 < Wd) near(i, i + Wd + 1, 1.05); } }
  const mud = (R.dirt || [120, 96, 70]).map((v) => v / 255 * 0.52);
  for (let y = G0; y < H; y++) for (let x = 0; x < Wd; x++) { const i = y * Wd + x;
    const d = D[i]; if (!d || d > 6 || !bare(i) || L.mid[i] !== soil[i]) continue;
    const wx = x + ctx.x0, reach = 9 * (fbm2(wx / 8, y / 4, ctx.seed + 1721, 2) - 0.27); if (d > reach) continue;
    const k = d < reach * 0.45 ? 1 : 0.5, dk = 1 - k * (0.21 + 0.28 * ask(dark, soil[i], (m) => PX.wetOf(m).dark)), j = i * 3;   // (two steps, as a painter lays a wet edge)
    const mire = d <= 2 && fbm2(wx / 11, y / 3, ctx.seed + 1722, 2) > 0.58;
    for (let c = 0; c < 3; c++) L.rgb[j + c] = mire ? mud[c] * (d > 1 ? 1.15 : 1) : L.rgb[j + c] * dk; }
}
/* A stream coming down off the slope, under a plank bridge on the road and on toward the eye: wider as
 * it nears, cut into the turf with a shaded bank on the far side and a lit lip on the near, the water
 * darker in the middle, lighter at the edges where it is shallow, with glints and colour cycling. */
/* Milestones: six kinds, told apart by shape: a rounded stone with carved marks, a wooden fingerpost with
 * pointing arms, a carved stone pillar with a cap, a painted stone (white with a coloured band), a little cairn
 * of three stones, a squat iron post. Lit from the right like the rest of the roadside. */
function milestone(L, x, py, i, stone, snowy) {
  return L.material("stone", () => {   // stone: matte, shining when wet
  const kind = Math.floor(hash01(i, 612) * 6), lit = (c) => ramp(c, 1.18), dk = (c) => mul(c, 0.72), wood = [126, 92, 64];
  if (kind === 0) {                                      // the rounded stone, carved
    L.rect(x - 2, py - 8, x + 3, py, stone); L.rect(x - 1, py - 9, x + 2, py - 8, stone); L.facetRect(x + 1, py - 8, x + 3, py, stone, -0.7, 1.18, 0.72);
    for (let k = 0; k < 3; k++) if (hash01(i * 5 + k, 611) > 0.3) L.px(x - 1 + (k % 2), py - 6 + k * 2, mul(stone, 0.55));
  } else if (kind === 1) {                               // a fingerpost: a pole and two arms pointing different ways
    L.facetRect(x, py - 14, x + 1, py, wood, -0.7, 1.18, 0.72); L.rect(x + 1, py - 14, x + 2, py, wood);
    L.facetRect(x - 4, py - 13, x + 1, py - 11, wood, 0.7, 1.18, 0.72); L.facetPx(x - 5, py - 12, wood, 0.7, 1.18, 0.72);
    L.rect(x + 2, py - 10, x + 7, py - 8, wood); L.px(x + 7, py - 9, wood);
    L.facetPx(x - 3, py - 12, wood, -0.7, 1.18, 0.72); L.facetPx(x + 4, py - 9, wood, -0.7, 1.18, 0.72);
  } else if (kind === 2) {                               // a carved pillar with a cap
    L.rect(x - 1, py - 11, x + 2, py, stone); L.facetRect(x + 1, py - 11, x + 2, py, stone, -0.7, 1.18, 0.72);
    L.facetRect(x - 2, py - 13, x + 3, py - 11, stone, 0.7, 1.18, 0.72); L.facetRect(x - 2, py - 1, x + 3, py, stone, -0.7, 1.18, 0.72);
    L.px(x, py - 8, mul(stone, 0.55)); L.px(x, py - 5, mul(stone, 0.55));
  } else if (kind === 3) {                               // a painted stone: white, a coloured band, a number in black
    const band = [[200, 60, 50], [50, 110, 170], [60, 140, 80]][Math.floor(hash01(i, 613) * 3)];
    L.rect(x - 2, py - 7, x + 3, py, [226, 222, 212]); L.rect(x + 1, py - 7, x + 3, py, [196, 192, 186]);
    L.rect(x - 2, py - 7, x + 3, py - 5, band); L.px(x, py - 3, [40, 36, 40]);
  } else if (kind === 4) {                               // three stones stacked
    L.rect(x - 3, py - 3, x + 4, py, stone); L.facetRect(x + 2, py - 3, x + 4, py, stone, -0.7, 1.18, 0.72);
    L.facetRect(x - 2, py - 6, x + 3, py - 3, stone, 0.7, 1.18, 0.72); L.rect(x - 1, py - 8, x + 2, py - 6, stone);
  } else {                                               // a squat iron post, rusting, a ring on top
    const iron = [70, 66, 70], rust = [140, 80, 50];
    L.rect(x - 1, py - 8, x + 2, py, iron); L.rect(x + 1, py - 8, x + 2, py, [100, 96, 100]);
    L.px(x - 1, py - 4, rust); L.px(x, py - 2, rust); L.rect(x - 1, py - 10, x + 2, py - 9, iron); L.px(x, py - 11, iron);
  }
  if (snowy) L.faced(GROUND_UP, () => L.rect(x - 2, py - 15 + (kind === 1 ? 0 : 5), x + 3, py - 14 + (kind === 1 ? 0 : 5), [236, 240, 248]));
  });
}

/* Wayside shrines, passed every few minutes, so four kinds (and their details by the dice): a gabled wooden
 * shrine on two posts, a stone pillar with an arched niche, a cairn with a lantern on top, a lantern post. All
 * lit from the right, with a candle that glows at night and small offerings at the foot. */
function wayside(L, x, py, i, rg, snowy, stone) {
  const kind = Math.floor(hash01(i, 640) * 4), wood = [118, 84, 60], roof = rg === "jadestep" || rg === "skyreach" || rg === "emberwood" ? [176, 58, 46] : [86, 70, 58];
  const lit = (c) => ramp(c, 1.18), dk = (c) => mul(c, 0.7), candle = () => { L.px(x, py - 12, [255, 214, 120], true); L.px(x, py - 13, [255, 244, 210], true); };
  const offer = [[230, 80, 70], [240, 220, 120], [120, 180, 90], [200, 160, 230]], offerings = () => { for (let k = 0; k < 3; k++) if (hash01(i * 3 + k, 621) > 0.3) L.px(x - 3 + k * 3, py - 1, offer[trunc(hash01(i * 3 + k, 622) * 4)]); };
  if (kind === 0) {                                      // gabled wooden shrine on two posts
    for (const px of [x - 4, x + 3]) { L.facetRect(px, py - 9, px + 1, py, wood, -0.7, 1.18, 0.7); L.px(px, py - 9, wood); }
    L.rect(x - 4, py - 16, x + 5, py - 9, wood); L.facetRect(x + 3, py - 16, x + 5, py - 9, wood, 0.7, 1.18, 0.7);      // body, its sunny side
    L.rect(x - 2, py - 14, x + 3, py - 9, [34, 26, 24]); L.rect(x - 1, py - 15, x + 2, py - 14, [34, 26, 24]);   // the arched opening
    candle();
    for (let r = 0; r < 4; r++) { L.facetRect(x - 2 - r * 2, py - 20 + r, x + 1, py - 19 + r, roof, -0.55, r === 3 ? 1.0 : 1.18, r === 3 ? 0.7 : 1.0, -0.6);
      L.facetRect(x + 1, py - 20 + r, x + 3 + r * 2, py - 19 + r, roof, 0.55, r === 3 ? 1.0 : 1.18, r === 3 ? 0.7 : 1.0, -0.6); }   // the two pitches, each lit or not by the light
    L.facetPx(x, py - 21, roof, -0.7, 1.18, 0.7); L.px(x + 1, py - 21, roof);                                              // ridge
    if (snowy) L.faced(GROUND_UP, () => { L.rect(x - 2, py - 21, x + 4, py - 20, [236, 240, 248]); L.rect(x - 6, py - 18, x - 2, py - 17, [236, 240, 248]); });
    if (hash01(i, 641) > 0.5) { L.px(x - 5, py - 16, [236, 232, 220]); L.px(x - 5, py - 15, [236, 232, 220]); L.px(x + 6, py - 16, [236, 232, 220]);
      L.px(x + 6, py - 14, [236, 232, 220]); }   // paper streamers
    offerings();
  } else if (kind === 1) {                               // stone pillar with an arched niche
    L.rect(x - 3, py - 17, x + 4, py, stone); L.facetRect(x + 2, py - 17, x + 4, py, stone, 0.7, 1.18, 0.7); L.facetRect(x - 3, py - 17, x - 2, py, stone, -0.7, 1.18, 0.7);
    L.facetRect(x - 4, py - 19, x + 5, py - 17, stone, 0.7, 1.18, 0.7); L.rect(x - 4, py - 18, x + 5, py - 17, stone);  // cap stone
    L.rect(x - 1, py - 14, x + 2, py - 9, [30, 28, 32]); L.px(x, py - 15, [30, 28, 32]);                 // the niche
    candle();
    for (let k = 0; k < 4; k++) if (hash01(i * 7 + k, 642) > 0.5) L.px(x - 3 + trunc(hash01(i + k, 643) * 7), py - 3 - trunc(hash01(i + k, 644) * 10), snowy ? [230, 236, 246] : [96, 130, 74]);   // moss or snow in the joints
    L.facetRect(x - 4, py - 2, x + 5, py, stone, -0.7, 1.18, 0.7);
    offerings();
  } else if (kind === 2) {                               // a cairn, a lantern on top
    const rows = [[7, 3], [6, 3], [5, 2], [4, 2], [3, 2]];
    let y = py;
    rows.forEach(([hw0, hh], k) => {                     // each stone its own width and lean, corners rounded off
      const hw = hw0 + Math.round((hash01(i * 5 + k, 646) - 0.5) * 2), ox = Math.round((hash01(i * 5 + k, 645) - 0.5) * 3), x0 = x - hw + ox, x1 = x + hw + ox;
      for (let r = 0; r < hh; r++) { const cut = r === 0 || r === hh - 1 ? 1 : 0;
        L.rect(x0 + cut, y - hh + r, x1 - cut, y - hh + r + 1, r === 0 ? lit(stone) : r === hh - 1 ? dk(stone) : mul(stone, 0.88 + 0.08 * (k % 2))); }
      L.facetRect(x1 - 2, y - hh + 1, x1 - 1, y - 1, stone, 0.7, 1.18, 0.7); y -= hh - (k % 2 ? 0 : 1);
    });
    L.rect(x - 1, y - 4, x + 2, y, [70, 60, 56]); L.px(x, y - 3, [255, 220, 130], true); L.px(x, y - 2, [255, 200, 110], true); L.rect(x - 1, y - 5, x + 2, y - 4, [50, 44, 42]);
    if (snowy) L.faced(GROUND_UP, () => L.rect(x - 3, py - 6, x + 3, py - 5, [236, 240, 248]));
  } else {                                               // a lantern post, the lantern hung from an arm
    L.facetRect(x, py - 22, x + 1, py, wood, -0.7, 1.18, 0.7); L.rect(x + 1, py - 22, x + 2, py, wood);
    L.rect(x - 4, py - 22, x + 2, py - 21, wood); L.facetPx(x - 3, py - 21, wood, -0.7, 1.18, 0.7);
    L.hang(x - 3, py - 21, () => {                       // swaying a little on its arm
      L.panel("metal",1,()=>L.rect(x - 5, py - 19, x - 1, py - 14, [60, 50, 46]));
      L.panel("lamp glass",2,()=>{ L.rect(x - 4, py - 18, x - 2, py - 15, [255, 210, 120], true); L.px(x - 3, py - 17, [255, 244, 210], true); });
      L.panel("metal",1,()=>L.rect(x - 5, py - 20, x - 1, py - 19, roof));
    }, "lamp glass");
    offerings();
  }
}

/* Streams: seen a dozen times an hour, so no two alike (if I see streams ten times a day I need ten
 * different streams). Each region has its kind of water and of crossing; each stream its own width, course and
 * slant, now and then a pool, a little fall or riffles, its own rocks and bank plants, and its own way over the
 * road: plank bridge, stone arch, clapper slabs, stepping stones, a ford, a log, a culvert, a lacquered bridge. */
// (each kind's bed - its stones, or its bank's peat or sand - seen through the water at its depths: materials.js waterBody;
// the glowing kind's water is its own light)
const STREAM_LOOK = {
  meadow: { stone: [128, 124, 120], plant: "reed", cross: ["plank", "plank", "arch", "stones", "ford", "log", "culvert"] },
  moor: { bed: "bank", stone: [150, 146, 140], bank: [92, 78, 64], plant: "fern", cross: ["clapper", "clapper", "stones", "arch", "ford"] },
  fen: { bed: "bank", stone: [96, 100, 92], bank: [58, 62, 44], plant: "reed", cross: ["boards", "boards", "log"] },
  ember: { stone: [120, 100, 96], bank: [120, 70, 52], plant: "fern", cross: ["redbridge", "redbridge", "stones", "plank"] },
  terrace: { stone: [150, 156, 140], plant: "fern", cross: ["slab", "slab", "stones", "arch"] },
  glow: { water: [[30, 56, 90], [56, 140, 166], [140, 236, 228]], stone: [110, 96, 120], plant: "cap", glow: true, cross: ["log", "stones", "slab"] },
  sand: { bed: "bank", stone: [176, 164, 140], bank: [214, 196, 150], plant: "reed", cross: ["ford", "plank", "stones"] },
};
/* A ford's pixel: thin water running over gravel, lighter than the river's deep, a line of stepping stones across it
 * (staggered, one every other row), and its shores. lt, lb: the river's rows there. */
function fordPx(L, ctx, R, x, y, lt, lb, fords, snowy) {
  const Wd = L.W, wx = x + ctx.x0, fx = fords.reduce((m, f) => Math.abs(f - wx) < Math.abs(m - wx) ? f : m, 1e9), i = y * Wd + x;
  const gravel = PW.stoneOf(ctx.region);
  if (y === lt - 1 || y === lb) { L.material(snowy ? "snow" : "wet edge", () => L.set(i, ...C(ramp(R.grass, 0.62)))); return; }   // its shores
  // stepping stones: a line across, staggered, one every third row, each three wide with its top lit, standing clear
  const row = y - lt, line = Math.floor(row / 3), sx = fx + (line % 2 ? 3 : -3) + Math.round((hash01(fx + line, ctx.seed + 664) - 0.5) * 3);
  if (row % 3 < 2 && Math.abs(wx - sx) <= 1) { const st = snowy ? [214, 220, 232] : ramp(gravel, 0.95);
    L.material(snowy ? "snow" : "wet edge", () => L.faced([0, row % 3 ? -0.2 : -0.9], () => L.px(x, y, row % 3 ? ramp(st, 0.78) : ramp(st, 1.2)))); return; }
  // thin water over gravel: the river's own water (lakes.js: its depths the sky's colour overhead, darkened) as a skin over
  // the gravel, the gravel's warmth through it - the same water as the river either side, only shallower, and mirroring as
  // it does (not the streams' bright palette and a wet edge's gloss: that is a pale cyan slab across the river)
  const riv = ((R.sky && R.sky[0]) || [110, 140, 180]).map((v) => v * 0.6);
  const w = snowy ? [200, 220, 236] : gravel.map((v, k) => v * 0.55 + riv[k] * 0.45);
  const c = hash2(wx, y, ctx.seed + 662) > 0.88 ? ramp(w, 1.12) : hash2(wx >> 1, y, ctx.seed + 663) > 0.6 ? ramp(w, 1.05) : w;
  L.material(snowy ? "ice" : "water", () => L.faced([0, -0.92], () => L.px(x, y, c)));
  if (!snowy) L.cycle(x, y, 1);
}
/* (what a stream's own building stands up - its bridge, its posts and rails, the reeds at its edge - belongs to the water:
 * marked so, L.standWet, for the "on water" detector, tools/artifacts.js) */
/* How a stream at world x crosses the road (the same dice as its drawing, streamOf): "ford" and "stones" are walked through
 * the water, the rest over it (planks, an arch, slabs, a log, a culvert, a boardwalk's deck). The game asks it: a foot on a
 * bridge is not wading . */
function streamCross(region, seed, x, snowy = false) {
  const sw = Math.round(x), look = STREAM_LOOK[PW.streamKind(region) || "meadow"];
  if ((REG[region] || {}).path === "boardwalk") return "deck";
  if (snowy) return "plank";
  return look.cross[Math.floor(hash01(sw * 7 + 9 * 131, seed + 700 + 9) * look.cross.length)];
}
function stream(L, ctx, R, sx0, lake = null, river = false) { const w0 = L.standWet; L.standWet = true; try { return streamOf(L, ctx, R, sx0, lake, river); } finally { L.standWet = w0; } }
function streamOf(L, ctx, R, sx0, lake = null, river = false) {
  const Wd = L.W, frozen = !!R.snow, sw = Math.round(sx0 + ctx.x0), seed = ctx.seed + sw, hv = (k) => hash01(sw * 7 + k * 131, ctx.seed + 700 + k);   // this stream's own dice, by where it is
  const look = STREAM_LOOK[PW.streamKind(ctx.region) || "meadow"], glow = !!look.glow && !frozen;
  const bed = look[look.bed || "stone"], ice = PW.material("ice").colour;
  const [deep, mid, shallow] = frozen ? [0.9, 1, 1.06].map((k) => ramp(ice, k)) : look.water || [1.2, 0.4, 0.08].map((d) => PW.waterBody("water", [255, 255, 255], d, bed));   // (a metre down, a hand's depth, a film over its stones)
  const dirt = look.bank || R.dirt || [120, 96, 70], bankDark = mul(dirt, 0.55), bank = mul(dirt, 0.8), lip = ramp(R.grass, 1.18);
  const top = G0 + 1, p0 = Math.round(H * 0.835), p1 = Math.round(H * 0.925), pm = Math.round((p0 + p1) / 2);
  // this stream's own course, laid out on the ground by distance (the ground recedes: engine.groundPar), so a bend of
  // one size in the world is a tight one far off and a broad one near (in perspective they ran straight,
  // a steady slant aiming at the vanishing point): two meanders and a gentle drift; its width is the world's, and the
  // perspective narrows it into the distance
  const ga = G0 + 2, gf = PW.FEET_Y, dist = (y) => PAR.ground / (y <= ga ? PAR.near : PAR.near + (PAR.ground - PAR.near) * (y - ga) / (gf - ga));
  const A1 = 7 + hv(2) * 9, k1 = 5 + hv(3) * 5, A2 = 2 + hv(1) * 3, k2 = 13 + hv(10) * 8, drift = (hv(11) - 0.5) * 14, ph = hv(12) * 6.3, ws = 1.05 + hv(4) * 0.75;   // (its breadth: narrower read as a crack or a wire across the meadow)
  // how far it falls through its vale (land.js streamDrop): a gentle stream lingers in a pool; a steeper one steps down
  // over a fall, a steep one over two or three (a cascade) with rapids between - white water where it breaks over stones
  const drop = PW.streamDrop(ctx.region, sw, ctx.seed), nFall = frozen || look === STREAM_LOOK.fen ? 0 : drop > 0.62 ? 3 : drop > 0.4 ? 2 : drop > 0.22 ? 1 : 0;
  const poolY = drop < 0.3 && hv(5) > 0.35 ? top + 4 + hv(6) * (p0 - top - 10) : -99;
  const falls = Array.from({ length: nFall }, (_, j) => Math.round(top + 3 + (j + 0.25 + hv(8 + j * 3) * 0.5) / nFall * (p0 - top - 9))), fallY = falls[0] ?? -99;
  const isFall = (y) => falls.some((f) => y === f || y === f + 1), lipOf = (y) => falls.includes(y);
  const rapids = !frozen && drop > 0.3 ? (y) => falls.some((f) => y > f + 1 && y < f + 7) : () => false;   // (the broken water below each step)
  const cxMeander = (y) => { const u = dist(y); return sx0 + A1 * Math.sin(u * k1 + ph) + A2 * Math.sin(u * k2 + ph * 2) + drift * (dist(top) - u); };
  // (where it meets the road it runs square across it, straight toward us, easing back into its meander within ten rows
  // either side: a bridge or a culvert is built square to the stream it carries the road over. Meandering across the
  // road's rows, its far end came out beside the deck, not under it - planks to nowhere)
  const cRoad = cxMeander(pm), cxAt = (y) => { const d = y < p0 - 2 ? p0 - 2 - y : y > p1 + 1 ? y - p1 - 1 : 0, w = clamp(1 - d / 10, 0, 1), k = w * w * (3 - 2 * w); return cxMeander(y) + (cRoad - cxMeander(y)) * k; };
  const hwAt = (y) => (7 + 2 * Math.sin(dist(y) * 7 + ph)) * ws + 3 * ws * Math.exp(-(((y - poolY) / 3.5) ** 2));
  // on a boardwalk the deck is the bridge: the water runs under it, never over the planks (a log or a ford there laid the
  // stream - and the sky it mirrors - across the boards, a pale band through the walk)
  const deck = (REG[ctx.region] || {}).path === "boardwalk";
  const cross = deck ? "deck" : frozen ? "plank" : look.cross[Math.floor(hv(9) * look.cross.length)];
  const overRoad = ["stones", "ford", "log", "clapper"].includes(cross);   // the water is seen running across the road
  const bc = Math.round(cxAt(pm)), bw = Math.round(hwAt(p1)) + 4;
  const wcol = (t, x, y) => {                          // the water: deep in the middle, shallow at the edges, glints
    let c = t > 0.75 ? shallow : t > 0.35 ? mid : deep;
    if (cross === "ford" && y >= p0 - 2 && y <= p1 + 1) c = t > 0.5 ? shallow : mid;    // a ford is shallow
    if (!frozen && hash2(Math.floor(x + ctx.x0), y, seed) > 0.965) c = ramp(shallow, 1.6);   // glints, in the water's own light colour
    if (isFall(y)) c = lipOf(y) ? [236, 244, 250] : ramp(shallow, 1.1);   // a fall: the lip, then foam
    else if (rapids(y) && hash2(Math.floor(x + ctx.x0), y, seed + 9) > 0.62 - drop * 0.25) c = hash2(Math.floor(x + ctx.x0), y, seed + 10) > 0.5 ? [228, 238, 246] : ramp(shallow, 1.25);   // rapids: white water breaking
    return c;
  };
  // glowing water (Mycelium) glows where it is stirred, as a bioluminescent bay does: flecks carried in the current, a
  // broken line where it laps its banks, the rapids and the falls bright; dark and mirroring between (lit by its middle band
  // it read as two glowing rails with rungs, a ladder laid across the ground; lit in patches, a
  // spill of paint)
  const wGlow = !glow ? () => null : (t, x, y) => { const wx = Math.floor(x + ctx.x0);
    if (isFall(y) || rapids(y)) return hash2(wx >> 1, y, seed + 34) > 0.45 ? ramp(shallow, 0.95) : null;
    if (t > 0.8 && t <= 0.95 && fbm2(wx / 5, y / 2, seed + 31, 2) > 0.56) return mid;   // lapping at the bank
    return hash2(wx >> 1, y, seed + 33) > 0.94 ? ramp(mid, 1.1) : null; };   // flecks, two wide
  for (let y = top; y < H; y++) {
    const cx = cxAt(y), hw = hwAt(y), onRoad = y >= p0 - 2 && y <= p1 + 1;
    if (onRoad && !overRoad) continue;                 // under the bridge or culvert
    for (let x = Math.floor(cx - hw - 3); x <= Math.ceil(cx + hw + 3); x++) {
      if (x < 0 || x >= Wd) continue;
      // where it meets standing water it runs into it at the shore (the shore row is its mouth, drawn as water); on a river
      // it is a tributary from this side: nothing of it beyond (it does not run on up the far bank)
      if (lake && lake[x * 2 + 1] && y < lake[x * 2 + 1] && (river || y >= lake[x * 2] - 1)) continue;
      const d = x - cx, i = y * Wd + x;
      if (Math.abs(d) <= hw) {
        const t = Math.abs(d) / hw;
        // (where it runs over the road it is a skin of water on stones and ruts: wet, it shines, but too shallow and broken to
        // mirror the sky - a mirror there laid a pale sky-coloured slab across the path)
        L.material(frozen ? "ice" : isFall(y) ? "white water" : onRoad ? "wet edge" : glow ? "glowing water" : "water", () => { const gc = wGlow(t, x, y); if (gc) L.material("glowing water", () => L.put(i, gc, true)); else L.put(i, wcol(t, x, y), false); });   // water: it mirrors what stands over it as every water does (reflect.js); frozen, ice; the fall's foam, matte
        if (!frozen && !isFall(y)) (L.water || (L.water = [])).push(x, y);   // open water, for the wave field (water.js)
        if (!frozen && (y % 2 === 0 && t < 0.8 || (isFall(y) && !lipOf(y)) || rapids(y))) L.cycle(x, y, (isFall(y) && !lipOf(y)) || rapids(y) ? 2 : 1);   // (falls and rapids churn)
      } else if (onRoad) continue;                    // the road keeps its own edges
      else {                                          // its banks, both alike (seen in depth, both are side banks): a wet
        const out = Math.abs(d) - hw, hb = hash2(x + ctx.x0, y, seed + 13);   // earth edge and a grass lip, each broken
        if (out < 1) { if (hb > 0.35) L.material(frozen ? null : "wet edge", () => L.faced([d < 0 ? 0.6 : -0.6, -0.45], () => L.put(i, hb > 0.8 ? bankDark : bank))); }   // (the wet earth slopes down into the water, and shines)
        else if (out < 2 && hb > 0.62) L.put(i, lip);
      }
    }
  }
  // rocks in the water, and plants along the banks: each stream its own
  const nRocks = Math.floor(hv(10) * 7);
  for (let k = 0; k < nRocks; k++) {
    const y = Math.round(top + 4 + hash01(k, seed + 3) * (p0 - top - 8)), x = Math.round(cxAt(y) + (hash01(k, seed + 4) - 0.5) * hwAt(y) * 1.6), sz = 1 + Math.floor(hash01(k, seed + 5) * 3);
    PW.boulder(L,x,y,sz+.3,1.15,look.stone,seed+k,{wet:!frozen,wear:1});
    if (!frozen) { L.material("white water", () => L.px(x - sz, y + 1, [210, 230, 240])); (L.rocks || (L.rocks = [])).push(x, y + 1); }   // the water breaking white around it (the stone above wet, glossy); the current stirs the water round it (lakes.js)
  }
  if (!frozen) for (let k = 0; k < 6 + Math.floor(hv(11) * 10); k++) {
    const y = Math.round(top + 2 + hash01(k, seed + 21) * (H - top - 4)), side = hash01(k, seed + 22) > 0.5 ? 1 : -1;
    if (y >= p0 - 4 && y <= p1 + 3) continue;
    const x = Math.round(cxAt(y) + side * (hwAt(y) + 2 + hash01(k, seed + 23) * 2)), hgt = 3 + Math.floor(hash01(k, seed + 24) * 4);
    const g0 = ramp(R.grass, 0.8), g1 = ramp(R.grass, 1.1);
    if (look.plant === "reed") L.bend(x, y, () => L.faced([0, 0], () => { for (let r = 0; r < hgt; r++) { L.faced([r > 1 ? 0.6 : 0, 0], () => L.px(x, y - r, r < hgt - 1 ? g0 : [150, 110, 70]));
        if (r > 1 && hash01(k + r, seed) > 0.5) L.faced([0.6, 0], () => L.px(x + 1, y - r, g1)); } }), "bend", "reed");   // a stem facing us, its leaf turned to the side
    else if (look.plant === "fern") L.stand(y, (S) => { S.faced([0, -0.5], () => S.px(x, y, g0));
      for (let r = 1; r < hgt; r++) { S.faced([-0.5, -0.5], () => S.px(x - Math.floor(r / 2), y - r, g1));
        S.faced([0.5, -0.5], () => S.px(x + Math.floor(r / 2), y - r, g0)); } });   // two fronds rising each way
    else L.stand(y, (S) => { S.faced(cylAt(x + 0.5, 0.5), () => S.rect(x, y - hgt + 2, x + 1, y + 1, [200, 190, 210]));
      S.material("glowcap", () => S.faced(capAt(x + 1, y - hgt, 2, 2), () => S.rect(x - 1, y - hgt, x + 3, y - hgt + 2, [120, 230, 220], true))); });   // a glowing cap: glowcap's own light
  }
  // the crossing
  const wood = [150, 112, 78], fill = (x0, x1, y0, y1, f, face = (y) => y === y1 ? [0, 0] : GROUND_UP) => { for (let y = y0; y <= y1; y++) L.faced(face(y), () => { for (let x = x0; x <= x1; x++) if (x >= 0 && x < Wd) L.put(y * Wd + x, R.snow && y < y1 ? deckSnow(f(x, y), x, y) : f(x, y)); }); };   // (a deck lies flat; its near edge faces us)
  // in a snowy season the deck is trodden snow like the road it carries (it stood bare wood between two white banks), its
  // seams and edges still showing through
  const deckSnow = (c, x, y) => { const k = hash2(x + ctx.x0, y, seed + 77) > 0.9 ? 0.4 : 0.66; return [0, 1, 2].map((q) => Math.round(c[q] + ([172, 186, 216][q] - c[q]) * k)); };
  const posts=wood=>{
    for(const px of [bc-bw,bc+bw-1]){
      L.stand(p0-1,S=>{
        roundPost(S,px+.5,p0-6,p0-1,.94,wood);
        S.material("wood",()=>S.hit(px+1,p0-6,1,0,-.86,wood));
      });
      roundPost(L,px+.5,p1+2,p1+4,.94,wood);
    }
  };
  if (cross === "plank" || cross === "boards") {
    const wd = cross === "boards" ? [128, 120, 104] : wood;
    deckBoards(L,bc-bw,bc+bw,p0-2,p1+1,wd,seed,R.snow?deckSnow:null);
    if (cross === "plank") posts(wd); else for (const px of [bc - bw, bc + bw - 1]) L.stand(p0-1,S=>roundPost(S,px,p0-4,p0-1,.55,wd));
    // its rails along the road, the far one between the posts and the near one along its front edge: a deck the stream's
    // width and the road's depth, with nothing along it, read as a strip of planks laid toward the viewer
    if(cross==="plank"){
      L.stand(p0-1,S=>rail(S,bc-bw,bc+bw,p0-6,2,wd));
      L.stand(p1+3,S=>{
        for(const px of [bc-bw,bc,bc+bw-1]) roundPost(S,px,p1-3,p1+2,.55,wd);
        rail(S,bc-bw,bc+bw,p1-4,2,wd);
      });
    }
  } else if (cross === "arch" || cross === "slab") {
    const st = cross === "slab" ? look.stone : [168, 160, 150], bw2 = bw + 2;
    fill(bc - bw2, bc + bw2, p0 - 2, p1 + 1, (x, y) => {
      if (cross === "slab") return y === p0 - 2 ? ramp(st, 1.25) : y === p1 + 1 ? mul(st, 0.55) : hash2(x + ctx.x0, y, seed + 31) > 0.86 ? [96, 130, 80] : (x + y) % 9 === 0 ? mul(st, 0.9) : st;   // moss on the slab
      const row = Math.floor((y - p0 + 2) / 3), off = row % 2 ? 2 : 0, mortar = (y - p0 + 2) % 3 === 2 || (x - bc + off + 40) % 5 === 0;
      return y === p0 - 2 ? ramp(st, 1.3) : mortar ? mul(st, 0.72) : hash2(x + ctx.x0, y, seed + 32) > 0.8 ? mul(st, 0.92) : st;
    });
    if (cross === "arch") {                            // the parapets, and the arch's dark mouth below the near side
      L.stand(p0-2,S=>PW.masonry(S,bc-bw2,p0-5,bc+bw2+1,p0-2,st,{seed}));
      for (let x = -bw + 1; x <= bw - 1; x++) { const hh = Math.round(4 * Math.sqrt(Math.max(0, 1 - (x / bw) ** 2)));
        for (let y = 0; y < hh; y++) L.faced([0, 0.6], () => L.px(bc + x, p1 + 2 + y, [30, 34, 40])); }   // (the vault's underside)
    }
  } else if (cross === "redbridge") {                 // lacquered: dark boards, vermilion rails with gold caps
    fill(bc - bw, bc + bw, p0 - 2, p1 + 1, (x, y) => (y === p0 - 2 || y === p1 + 1) ? [150, 40, 34] : (x - bc) % 3 === 0 ? [70, 46, 40] : [96, 64, 52]);
    for(const yy of [p0-7,p1-1]) L.stand(yy+6,S=>{
      const lacquer=[176,44,36];
      for(let x=bc-bw;x<=bc+bw;x+=4) roundPost(S,x,yy,yy+6,.58,lacquer);
      rail(S,bc-bw,bc+bw+1,yy-1,2,lacquer);
      S.material("metal",()=>{
        for(const cx of [bc-bw,bc+bw]) S.hit(cx,yy-2,1,0,-.6,[230,190,80]);
      });
    });
  } else if (cross === "clapper") {                   // two great granite slabs on a pier, the water running under and between
    const st = look.stone, mid2 = bc + Math.round((hv(12) - 0.5) * 2);
    for (const [a, b] of [[bc - bw - 2, mid2 - 1], [mid2 + 1, bc + bw + 2]]) fill(a, b, pm - 4, pm + 3, (x, y) => y === pm - 4 ? ramp(st, 1.3) : y === pm + 3 ? mul(st, 0.5) : hash2(x + ctx.x0, y, seed + 41) > 0.85 ? mul(st, 0.85) : st);
    L.faced([0, 0], () => L.rect(mid2 - 1, pm + 3, mid2 + 2, pm + 7, mul(st, 0.6)));   // the pier's face
  } else if (cross === "stones") {                    // stepping stones along the walking line
    const n = 3 + Math.floor(hv(13) * 2);
    for (let k = 0; k < n; k++) { const x = Math.round(bc - bw + 2 + (k + 0.5) * (2 * bw - 4) / n), y = pm - 1 + (k % 2);
      L.faced(moundAt(x + 0.5, y + 1, 3), () => { L.rect(x - 2, y, x + 3, y + 2, mul(look.stone, 0.75));
        L.rect(x - 2, y - 1, x + 2, y, ramp(look.stone, 1.15)); }); }
  } else if (cross === "log") {                       // a felled trunk across, a handrail of a branch
    fill(bc - bw - 3, bc + bw + 3, pm - 2, pm + 1, (x, y) => y === pm - 2 ? [150, 118, 84] : y === pm + 1 ? [62, 44, 32] : hash2(x + ctx.x0, y, seed + 51) > 0.7 ? [92, 68, 48] : [112, 84, 58], (y) => [0, (y - pm + 0.5) * 0.45]);   // a log lying across: round from top to bottom
    L.faced([-0.9, 0], () => L.rect(bc - bw - 3, pm - 2, bc - bw - 1, pm + 2, [176, 150, 112]));   // its cut end                      // the cut end, its rings
    L.stand(pm-2,S=>{
      const wood=[96,72,50];
      for(const px of [bc-bw,bc+bw]) roundPost(S,px,pm-8,pm-2,.55,wood);
      rail(S,bc-bw,bc+bw+1,pm-9,2,wood);
    });
  } else if (cross === "culvert") {                   // the road goes over unbroken; a stone pipe mouth each side
    for (const [y, dark] of [[p0 - 3, 0.5], [p1 + 2, 0.3]]) L.faced([0, 0], () => { L.rect(bc - bw + 2, y - 1, bc + bw - 1, y + 2, [150, 146, 138]);
      L.rect(bc - Math.round(hwAt(y)), y, bc + Math.round(hwAt(y)) + 1, y + 2, mul([60, 60, 66], dark * 2)); });   // the headwall and the pipe's mouth face us
  }
  // a ford: the road's ruts run down into the water and out again (nothing more is needed)
}

/* ---------------------------------------------------------------- foreground */
/* The ground right in front of the eye, the nearest thing in the picture, so the most detailed (detail by
 * distance): a low mat of grass tufts in three tones along the bottom edge, and in it clover, seed heads, small
 * flowers with petals and a centre, pebbles with a lit top, now and then a fallen leaf or a tiny mushroom - what
 * grows there depending on the country. Drawn before the tall grass, which stands over it. */
function fgGround(L, ctx, R) {
  const rg=ctx.region, dry=["saltglass","cinderveil","skyreach"].includes(rg);
  const g=R.fg;
  L.material(R.snow?"snow":dry?"earth":"grass",()=>{
    for(let x=0;x<L.W;x++){
      const wx=x+ctx.x0, tuft=hash01(Math.floor(wx/3),ctx.seed+972), j=posmod(wx,3);
      const h=R.snow?4+Math.round(fbm1(wx/14,ctx.seed+970,2)*5):
        Math.round((1+Math.round(fbm1(wx/11,ctx.seed+971,2)*7)+(tuft>.55?[3,5,2][j]:tuft>.3?[1,2,0][j]:0))*(PW.recedes && PW.recedes(rg) ? clamp((fbm1(wx/46,ctx.seed+98,2)-.34)*3.4,0,1) : 1));   // (it comes and goes, as the tall grass does: no fringe along the frame)
      if(dry && !R.snow && fbm1(wx/20,ctx.seed+973,2)<.45) continue;
      for(let y=0;y<h;y++){
        const v=(y+.5)/h, u=R.snow?0:(j-1)*.46, z=Math.sqrt(1-v*v);
        L.hit(x,H-1-y,z*h-Math.abs(u),u*z,-v,R.snow?[231,237,249]:g);
      }
    }
  });
  if(R.snow) return;
  const FLOWERS = { greenmere: [[250, 250, 240], [250, 210, 80]], applewick: [[240, 120, 120], [250, 220, 90]], emberwood: [[240, 150, 60], [250, 200, 120]],
    bramblemoor: [[190, 120, 200], [240, 200, 90]], deepwood: [[226, 236, 214], [196, 210, 246]], jadestep: [[250, 180, 200], [255, 255, 240]], glimmerfen: [[160, 220, 240], [250, 250, 200]], reedwater: [[240, 240, 140], [230, 120, 160]],
    tidewatch: [[250, 200, 220], [246, 242, 226]], frostspire: [[180, 200, 250], [236, 240, 252]], mycelium: [[200, 120, 240], [140, 240, 230]], rustfield: [[236, 92, 70], [250, 214, 96]] };
  const fl = FLOWERS[rg] || [[230, 210, 160], [200, 170, 120]];
  for (const [x, i, a, b] of scatter(ctx, 7, ctx.seed + 975, 8)) {
    const y = H - 3 - Math.floor(b * 6), kind = Math.floor(a * 10);
    if(kind<3 && !dry) PW.specimen(L,x,y+2,4,i,"flower",g,{bloom:fl[posmod(i,fl.length)]});
    else if(kind<5 && !dry) L.material("leaf",()=>{
      for(let j=-1;j<=1;j++){
        L.hit(x+j,y-Math.abs(j),1,j*.68,-.42,g);
        L.hit(x+j,y+1-Math.abs(j),1.5,j*.46,.34,g);
      }
    });
    else if(kind<7) PW.specimen(L,x,y,5,i,"wheat",g);
    else if(kind<9) PW.boulder(L,x,y,1.7,1.4,dry && R.dirt?R.dirt:[140,136,132],i);
    else if(b>.5 && !dry){
      if(a>.95) PW.genMushroom(L,x,y,i,[[200,70,60]],{shape:"dome",size:.16,cluster:1});
      else L.material("leaf",()=>{
        const c=R.fol?.[posmod(i,R.fol.length)] || [190,140,60];
        L.hit(x,y,1,-.37,-.74,c);
        L.hit(x+1,y,1.5,.38,-.74,c);
        L.hit(x+1,y-1,.5,.17,-.93,c);
      });
    }
  }
}

function fg(L, ctx, R) {
  const rg = ctx.region, fgc = R.fg, snowy = !!R.snow;
  fgGround(L, ctx, R);
  for (const [x, i, a, b] of scatter(ctx, 9, ctx.seed + 90)) {
    if (a < 0.35) continue;
    const clump = PW.recedes && PW.recedes(rg) ? fbm1((x + ctx.x0) / 46, ctx.seed + 98, 2) : 1; if (clump < 0.5) continue;   // (in clumps with the road open between them, not a fence along the frame)
    if (rg === "cinderveil" && a < 0.8 && hash01(i, 91) < 0.7) continue;   // little grows on the cooled lava: a few tufts of ash-grass between the crystals
    if (a > 0.8 && FG_ACCENT[rg]) { fgAccent(L, ctx, R, fgKindAt(rg, ctx, x, i), x, i, b); continue; }
    const n = trunc(3 + b * 4);                         // tall grass: blades two pixels wide, lit down one side,
    const lit = ramp(fgc, 1.35), dark = ramp(fgc, 0.8);  // bent from the root by the wind pose (ctx.lean: the tip's push at 24 px)
    for (let kk = 0; kk < n; kk++) {
      const bx = x + kk * 3 - n * 1.5, hh = (6 + hash01(i * 31 + kk, 5) * (10 + 14 * a)) * (clump < 1 ? 0.35 + clump * 0.6 : 1), lean = (hash01(i * 7 + kk, 6) - 0.5) * 6 + ctx.lean * hh / 24;
      for (let y = 0; y <= hh; y++) {
        const t = y / hh, px = Math.round(bx + lean * t * t), py = H - y;
        if (t > 0.85) L.faced([0, -0.3], () => L.px(px, py, fgc)); else L.facetPx(px, py, fgc, -0.6, 1.35, 0.8);   // a blade's two sides (facets), lit on whichever faces the light
        if (t <= 0.75) L.facetPx(px + 1, py, fgc, 0.6, t < 0.15 ? 0.8 : 1.35, 0.8);   // tapering to a single-pixel tip
      }
    }
  }
  // now and then a big fern right in front of the eye: dark arching fronds framing the bottom of the
  // picture (the near-black edge silhouettes of Owlboy and Blasphemous)
  if (["greenmere", "emberwood", "glimmerfen", "jadestep", "mycelium", "bramblemoor", "reedwater", "deepwood"].includes(rg) && !R.snow) {
    const fc = ramp(R.fol ? R.fol[0] : fgc, 0.42), fl = ramp(R.fol ? R.fol[0] : fgc, 0.56);
    for (const [x, i, a, b] of scatter(ctx, 900, ctx.seed + 97, 120)) {   // rare: not a road of ferns (tools/audit: a watched day's count)
      if (a < 0.55) continue;
      const plant = Math.floor(hash01(i, 96) * 3);
      if (plant === 1) {                                 // a dock: four or five broad leaves, a pale midrib down each, lit along the top edge
        for (let f = 0; f < 4 + Math.floor(b * 2); f++) {
          const ang = Math.PI * (0.25 + 0.5 * (f + 0.5) / 5) + (hash01(i * 3 + f, 94) - 0.5) * 0.3, len = 34 + hash01(i * 5 + f, 95) * 26, wid = 7 + b * 5;
          for (let k = 0; k < len; k++) {
            const t = k / len, cx = x + Math.cos(ang) * k + ctx.lean * 0.05 * t * k, cy = H + 2 - Math.sin(ang) * k + t * t * 10, hw = wid * Math.sin(Math.PI * Math.min(1, t * 1.15));
            L.faced((px, py) => [Math.cos(ang) * 0.3, -0.5], () => { for (let j = -hw; j <= hw; j++) L.px(cx - Math.sin(ang) * j * 0.6, cy + j * 0.5, j < -hw + 1.5 ? fl : fc);   // a broad leaf, its face up
            L.px(cx, cy, ramp(fl, 1.2)); });
          }
        }
        continue;
      }
      if (plant === 2) {                                 // a foxglove spike: a tall stem, bells hanging down one side, smaller toward the tip
        // (not a dead straight stem with square bells - a striped pole, not a
        // plant: two or three travelers tall, the stem bowing a little, bare below, the bells crowded up the top half -
        // big open ones lowest, then smaller, then buds to the tip - each a bell: a shoulder, a body, a pale flared mouth)
        const hgt = 34 + b * 20, bell = ramp([200, 110, 180], 0.85), bow = (hash01(i, 93) - 0.5) * 12, stemX = (k) => Math.round(x + ctx.lean * 0.08 * (k / hgt) * k + Math.sin(k / hgt * 2.6) * bow * (k / hgt));
        for (let k = 0; k < hgt; k++) { const px = stemX(k); L.faced([-0.4, 0], () => L.px(px, H - k, fc)); if (k < hgt * 0.8) L.faced([0.4, 0], () => L.px(px + 1, H - k, fc)); }
        let nb = 0;
        for (let k = Math.round(hgt * 0.42); k < hgt; k += 3, nb++) {
          const px = stemX(k), t = (k - hgt * 0.42) / (hgt * 0.58), sz = t < 0.45 ? 3 : t < 0.75 ? 2 : 1, side = nb % 2 ? 1 : -1, bx = side > 0 ? px + 2 : px - sz, y0 = H - k;
          if (sz === 1) { L.faced([side * 0.5, -0.3], () => L.px(side > 0 ? px + 2 : px - 1, y0, ramp(bell, 0.8))); continue; }   // a bud
          L.faced(cylAt(bx + sz / 2, sz / 2 + 0.5), () => { L.rect(bx, y0 + 1, bx + sz, y0 + sz + 1, bell);
            L.rect(side > 0 ? bx : bx + 1, y0, side > 0 ? bx + sz - 1 : bx + sz, y0 + 1, ramp(bell, 0.8)); });   // shoulder (at the stem), body
          L.faced([0, 0.8], () => L.rect(bx - (side < 0 && sz === 3 ? 1 : 0), y0 + sz + 1, bx + sz + (side > 0 && sz === 3 ? 1 : 0), y0 + sz + 2, ramp(bell, 1.4)));   // the mouth, flared outward, pale
          if (sz === 3) L.px(bx + 1, y0 + sz, ramp(bell, 0.6));                                                         // a speck in its throat
        }
        for (let f = 0; f < 5; f++) { const dx = (f - 2) * 7, ty = H - 5 - (2 - Math.abs(f - 2)) * 3; L.faced([0, -0.6], () => { L.line(x, H, x + dx, ty, fc);
            L.line(x + (dx > 0 ? 1 : -1), H, x + dx, ty + 1, fl); L.line(x, H, x + dx * 0.8, ty + 2, fc); }); }   // its rosette of leaves, broad, lit along the top
        continue;
      }
      const n = 5 + Math.floor(b * 4), size = 46 + b * 40;
      for (let f = 0; f < n; f++) {
        const ang = Math.PI * (0.18 + 0.64 * (f + 0.5) / n) + (hash01(i * 7 + f, 98) - 0.5) * 0.2, len = size * (0.7 + 0.3 * hash01(i * 5 + f, 99));
        let px = x, py = H + 2;
        for (let k = 0; k < len; k++) {
          const t = k / len, a2 = ang - (Math.cos(ang) > 0 ? 1 : -1) * t * t * 1.1;     // arching over
          px += Math.cos(a2) + ctx.lean * 0.06 * t; py -= Math.sin(a2);
          L.faced([-Math.sin(a2) * 0.5, -Math.cos(a2) * 0.5], () => { L.px(px, py, fc); if (t < 0.6) L.px(px + 1, py, fc); });
          L.faced([Math.sin(a2) * 0.5, Math.cos(a2) * 0.5], () => L.px(px, py + 1, fc));   // a stem with some body: round
          const lf = Math.round((1 - t) * 4 + 1);
          if (k % 2 === 0) for (let j = 1; j <= lf; j++) {                  // leaflets two pixels deep, lit along the top
            const ax = px - Math.sin(a2) * j, ay = py - Math.cos(a2) * j * 0.6 + j * 0.4, bx = px + Math.sin(a2) * j, by = py + Math.cos(a2) * j * 0.6 + j * 0.4;
            L.faced([0, -0.7], () => { L.px(ax, ay, fl); L.px(bx, by, fl); }); L.faced([0, 0.4], () => { L.px(ax, ay + 1, fc); L.px(bx, by + 1, fc); });   // a leaflet's top, its underside
          }
        }
      }
    }
  }
}

/* What grows at the very front, by region: drawn crisp, two pixels wide, lit down one side. */
const FG_ACCENT = {
  greenmere: ["flower", "flower", "clover"], emberwood: ["mushroom", "fallen"], deepwood: ["fern", "fern", "mushroom"], glimmerfen: ["cattail", "cattail", "lily"],
  mycelium: ["mushroom"], frostspire: ["crystal"], skyreach: ["stone", "flower"], saltglass: ["crystal", "stone"],
  bramblemoor: ["heather", "bramble"], tidewatch: ["dune", "dune", "shell"], cinderveil: ["gem", "stone", "gem", "ember"], jadestep: ["bamboo", "flower"],
  rustfield: ["flower", "wheat", "flower", "pipe"], applewick: ["wheat", "wheat", "flower"], reedwater: ["cattail", "flower"],
};
/* Which of a country's accents grows at x (plants where water and soil allow, not by the list alone): the wetland
 * kinds (cattails, lilies) only where the ground at the eye is wet - a marsh, or within about four metres of a stream
 * crossing there (its course reaches the grass at the eye: regions.js stream); elsewhere the country's dry kinds, or a
 * flower. (Cattails stood at Reedwater's eye along the whole road, with the nearest water beyond it.) */
const WET_KINDS = new Set(["cattail", "lily"]);
function fgKindAt(rg, ctx, x, i) {
  const list = FG_ACCENT[rg], kind = list[posmod(i, list.length)]; if (!WET_KINDS.has(kind)) return kind;
  if (((PW.LAND || {})[rg] || {}).basin === "marsh") return kind;
  const SW = PW.W, gx = SW / 2 + (x + ctx.x0 - SW / 2) * PAR.ground / PAR.fg, m = 4 * CAM.pxPerM(PAR.ground);   // (the fg's x on the ground's, a ground metre)
  if (streamsIn(rg, ctx.seed, gx - 40 - m, gx + 40 + m).some((sx) => Math.abs(sx + 12 - gx) < m + 12)) return kind;
  const dry = list.filter((k) => !WET_KINDS.has(k)); return dry.length ? dry[posmod(i, dry.length)] : "flower";
}
function fgAccent(L, ctx, R, kind, x, i, b) {
  const g = H + 1, fgc = R.fg, h = (k) => hash01(i * 13 + k, 900), lean = ctx.lean;
  const stem = (x0, ht, col, k = 1) => { for (let y = 0; y <= ht; y++) { const t = y / ht, px = Math.round(x0 + lean * t * t * ht / 24 * k);
      L.facetPx(px, g - y, col, -0.7, 1.3, 0.8); L.facetPx(px + 1, g - y, col, 0.7, 1.3, 0.8); } return Math.round(x0 + lean * ht / 24 * k); };
  const dress = R.dress || [[240, 220, 120]];
  if (R.snow && !["crystal", "stone", "pipe"].includes(kind)) kind = "stone";
  const grow=(type,ht,c=fgc,dx=0,k=0,bloom=dress[Math.floor(h(k+5)*dress.length)])=>
    PW.specimen(L,x+dx,g,ht,i*31+k,type,c,{lean,bloom});
  if (kind === "flower") {
    for(let k=0;k<3;k++) grow("flower",10+h(k)*16,fgc,k*5-5,k);
  } else if (kind === "clover") {
    for (let k = 0; k < 4; k++) blob(L, x + k * 4 - 6, g - 3 - h(k) * 3, 2.5, 2, ramp(fgc, 1.2), { seed: i + k, rough: 0.2 });
  } else if (kind === "cattail") {
    for(let k=0;k<4;k++) grow(h(k+30)<.3?"grass":"reed",16+h(k)*26,fgc,(h(k+20)-.5)*16,k);
  } else if (kind === "lily") {
    blob(L, x, g - 2, 7, 2.5, ramp(fgc, 1.25), { seed: i, rough: 0.15 });
    L.faced(cylAt(x + 0.5, 1.5), () => L.rect(x - 1, g - 6, x + 2, g - 3, [246, 236, 240])); L.faced([0, -0.7], () => L.px(x, g - 5, [250, 210, 90]));   // its flower, cupped
  } else if (kind === "fern") {
    fern(L, x, g, trunc(10 + b * 12), ramp(R.fol ? R.fol[1] : fgc, 0.55), i);
  } else if (kind === "mushroom") {
    const n = (R.fol || [fgc]).length;
    mushroom(L, x, g + 1, trunc(6 + b * 8), trunc(4 + b * 4), mul((R.fol || [fgc])[posmod(i, n)], 0.6), mul(fgc, 1.5), mul((R.fol || [fgc])[posmod(i + 1, n)], 0.9), false, i);
  } else if (kind === "fallen") {
    for (let k = 0; k < 6; k++) { const lx = x + (h(k) - 0.5) * 16, ly = g - 1 - h(k + 9) * 3, c = (R.fol || [fgc])[k % (R.fol || [fgc]).length];
      L.faced([0, -0.75], () => { L.rect(lx, ly, lx + 3, ly + 2, mul(c, 0.8)); L.px(lx + 1, ly, ramp(c, 1.1)); }); }   // leaves lying flat
  } else if (kind === "crystal") {
    crystal(L, Math.floor(x), g, 10 + b * 12, 2 + (i % 2), PW.coldLand(ctx.region) ? PW.through("ice", 3, PW.material("ice").colour) : PW.material("crystal").colour, false);
  } else if (kind === "gem") {                         // crystals right at the front, small and crisp
    gemCluster(L, x, g, 9 + b * 12, gemOf(h(1)), i * 53 + 7, null, { n: 2 + Math.floor(h(2) * 3) });
  } else if (kind === "stone") {
    L.material(R.snow ? "snow" : "stone", () => blob(L, x, g - 3, 5 + b * 4, 3.5 + b * 2, R.snow ? [214, 222, 236] : PW.LAND[ctx.region]?.rock === "basalt" ? ramp(BASALT, 0.9) : [128, 124, 128], { seed: i, rough: 0.25 }));
  } else if (kind === "heather") {
    grow("heather",10,fgc,0,0,[196,119,185]);
  } else if (kind === "bramble") {
    for (let k = 0; k < 3; k++) { const r = 8 + h(k) * 6, c0 = x + (k - 1) * 6;
      for (let a2 = 0; a2 < Math.PI; a2 += 0.12) { const px = c0 + Math.cos(a2) * r, py = g - Math.sin(a2) * r * 1.2;
        L.faced([Math.cos(a2) * 0.6, -Math.sin(a2) * 0.6], () => L.px(px, py, ramp(fgc, 0.9)));
        L.faced([Math.cos(a2) * 0.3, 0.5], () => L.px(px, py + 1, ramp(fgc, 1.2)));
        if (h(k + a2 * 10) > 0.88) L.faced([0, -0.5], () => L.rect(px, py - 2, px + 2, py, [70, 20, 40])); } }   // an arching cane, round; berries on it
  } else if (kind === "dune") {
    grow("grass",14+h(1)*16,[196,186,120]);
  } else if (kind === "shell") {
    if(h(4)<.23) grow("coral",10+h(2)*8,[199,122,109]);
    else grow("shell",7+h(2)*5,[236,210,196]);
  } else if (kind === "ember") {
    for (let k = 0; k < 3; k++) { const ht = 6 + h(k) * 12, tx = stem(x + k * 4 - 4, ht, [86, 74, 104], 0.5); L.material("ember", () => L.faced([-0.5, -0.3], () => L.px(tx, g - ht - 1, [255, 150, 80], true)));
      L.material("ember", () => L.faced([0.5, -0.3], () => L.px(tx + 1, g - ht - 1, [255, 200, 120], true))); }   // (a glowing head, round: its two sides)
  } else if (kind === "bamboo") {
    grow("bamboo",30+b*30,[120,170,80]);
  } else if (kind === "pipe") {
    grow("pipe",16+b*6,[160,90,62]);
    if(!R.snow) grow("flower",12+h(7)*6,fgc,4);
  } else if (kind === "wheat") {
    for(let k=0;k<3;k++) grow("wheat",16+h(k)*14,[183,151,83],k*4-4,k,[215,179,91]);
  }
}

/* Falls off the far ranges (the water network, land.js): where a far ridge has a notch - its crest lowest for 24 px
 * either way and a few rows below its shoulders - the water off both slopes gathers and leaves the lip, and falls down the
 * face on the page by the one rule (falls.js: gravity, the wind, the climate's flow, frozen in the cold) into a foot of
 * spray and mist where it lands. Only where the land is high enough to fall and wet enough to run (relief 0.5 and more,
 * streams: land.js). Each notch its own dice. Here only the lip, and the rock the water runs over darkened, wet. */
function farFalls(L, ctx, R) {
  const rg = ctx.region, Ld = (PW.LAND || {})[rg] || {}; if (!(Ld.relief >= 0.5) || !PW.hasStreams(rg)) return;
  const Wd = L.W, top = new Int16Array(Wd).fill(L.H);
  for (let x = 0; x < Wd; x++) for (let y = 0; y < L.H; y++) if (L.a[y * Wd + x] > 0.5) { top[x] = y; break; }
  for (let x = 24; x < Wd - 24; x += 2) {
    const t = top[x]; if (t >= L.H - 30 || t < 8) continue;
    let notch = true, sh = 0; for (let d = 2; d <= 24 && notch; d += 2) { if (top[x - d] < t - 0 && top[x + d] < t - 0) sh = Math.max(sh, Math.min(t - top[x - d], t - top[x + d])); if (top[x - d] > t || top[x + d] > t) notch = false; }
    // (a fall seen from kilometres off - a pixel some 9 m - is a big one, fed by a big catchment: the deeper the notch
    // between its shoulders the more water gathers there. With one in every notch 27 m deep, nearly half of them, the far ranges
    // are combed with white threads and wet streaks; so none under ~60 m, and the chance grows with depth)
    if (!notch || sh < 7 || hash01(Math.round(x + ctx.x0), ctx.seed + 4711) > clamp((sh - 6) / 16, 0, 1) * (0.25 + 0.4 * (Ld.relief - 0.5))) continue;
    let len = Math.min(L.H - t - 4, Math.round(10 + hash01(Math.round(x + ctx.x0), ctx.seed + 4712) * 16 * Ld.relief));
    for (let k = 2; k < len; k++) if (!(L.a[(t + k) * Wd + x] > 0.5)) { len = k; break; }   // (down the face as far as the face goes)
    if (len < 5) continue;
    for (let k = 2; k < len; k++) { const j = ((t + k) * Wd + x) * 3; L.rgb[j] *= 0.82; L.rgb[j + 1] *= 0.84; L.rgb[j + 2] *= 0.88; }   // the wet rock under it
    L.fall(x, t + 2, 1, len - 2, { foot: 1 });
  }
}
// A short clear run on the far verge, or on the paved side of the street.
// Ground projection and town membership use the same coordinates as townGround.
function workSites(L,ctx) {
  const mid=PW.W/2, y=Math.round(H*.835)-1;
  for(let cell=0;cell<L.W;cell+=128) {
    const seed=hash01(ctx.x0+cell,ctx.seed+6921);
    for(let attempt=0;attempt<5;attempt++) {
      const x=cell+8+Math.floor((seed*88+attempt*19)%88);
      if(x+18>=L.W) continue;
      const u=mid+(ctx.x0+x-mid)*PAR.near/PAR.ground;
      const town=!!townSpan(ctx.region,u,ctx.seed);
      if(!town && cell>=128) break;
      const foot=town?y:y-3, end=x+(town?8:17);
      let clear=true;
      for(let i=x-4;i<=end;i++) {
        if((L.lake && foot>=L.lake[2*i] && foot<L.lake[2*i+1]) ||
            L.a[foot*L.W+i]<.9) {clear=false;break;}
      }
      if(!clear || L.standers?.some(s=>s.foot>=foot-2 && s.x<end && s.x+s.w>x-4)) continue;
      L.live(["work",x,foot,ctx.region,seed,town]);
      break;
    }
  }
}
PW.workSites=workSites;
const BUILDERS = { skyfar, far: (L, ctx, R, lights, stones) => { far(L, ctx, R, lights, stones); farFalls(L, ctx, R); },
  mid: (L, ctx, R, lights) => { mid(L, ctx, R, lights); openCut(L, ctx, lights); }, water, fg,   // (a bay, a vista's valley: openingsOf)
  near: (L, ctx, R, lights) => { if (!PW.recedes(ctx.region)) near(L, ctx, R, lights); townNear(L, ctx, R, lights); openCut(L, ctx, lights); },   // and where a town is, its back row
  // and its street, or its beach. The ground is a plane facing up: whatever is painted on it - turf, road,
  // sand, setts, flowers, roots lying flat, the water of a stream - records that facing as it is painted; things with a
  // shape of their own (a bank, a rock, a bridge's edge) record theirs inside, and things standing on it (Layer.stand)
  // are drawn into their own layer and record their own
  ground: (L, ctx, R, lights) => L.faced(GROUND_UP, () => { ground(L, ctx, R); townGround(L, ctx, R, lights); beachGround(L, ctx, R); workSites(L,ctx); }) };
/* The ground plane's facing (up, tipped a little toward us, as landFacing gave it), and that of a thing's flat top. */
const GROUND_UP = [0, -0.85];

/* The map (a map to understand how to get from one place to another, and roads that fork).
 * at: where each region lies (0..100 each way, north at the top; hand placed so the climates make sense - ice in the
 * north, ash and rust in the east, the coast in the south-west - and neighbours are near). roads: the borders that are
 * roads on the map: none crosses another or passes through a place it does not visit (27 of NEIGHBORS' 35 borders;
 * the other eight stay ways the travelers may wander by, not drawn, until the forks are built: M3). */
const MAP = { at: { frostspire: [60, 10], skyreach: [86, 16], rustfield: [92, 48], cinderveil: [76, 34], saltglass: [82, 80], tidewatch: [20, 86], glimmerfen: [52, 80], reedwater: [16, 58],
    applewick: [16, 30], bramblemoor: [38, 20], greenmere: [36, 48], emberwood: [58, 36], deepwood: [54, 56], mycelium: [70, 62], jadestep: [36, 68] },
  roads: [["deepwood", "mycelium"], ["cinderveil", "emberwood"], ["deepwood", "greenmere"], ["greenmere", "jadestep"], ["glimmerfen", "jadestep"], ["deepwood", "emberwood"], ["cinderveil", "rustfield"],
    ["greenmere", "reedwater"], ["jadestep", "reedwater"], ["deepwood", "glimmerfen"], ["applewick", "bramblemoor"], ["bramblemoor", "frostspire"], ["emberwood", "greenmere"], ["glimmerfen", "mycelium"],
    ["bramblemoor", "emberwood"], ["frostspire", "skyreach"], ["applewick", "greenmere"], ["applewick", "reedwater"], ["bramblemoor", "greenmere"], ["reedwater", "tidewatch"], ["emberwood", "mycelium"],
    ["cinderveil", "frostspire"], ["glimmerfen", "saltglass"], ["glimmerfen", "tidewatch"], ["rustfield", "skyreach"], ["rustfield", "saltglass"], ["glimmerfen", "greenmere"]] };
/* The roads out of a place, each with where it leads and how far (map units). */
MAP.from = (r) => MAP.roads.filter((e) => e.includes(r)).map((e) => { const to = e[0] === r ? e[1] : e[0];
  return { to, len: Math.hypot(MAP.at[r][0] - MAP.at[to][0], MAP.at[r][1] - MAP.at[to][1]) }; });
// what the engine reads of the countries (px.js setup): each one's sky and canopy, its climate, and the passes its land's
// pieces take on their toned base (lighting.js ruleBase: the brush strokes, the engine's forms, the depth's tones, the clean-up)
PW.setup({ places: REG, build: (...a) => buildLayer(...a),
  climate: { of: CLIMATE_IN, odds: WEATHER_ODDS, oddsFallback: WEATHER_ODDS.greenmere, seasons: CLIMATE },
  posts: [["stroke", (L, post) => { for (let i = 0; i < L.W * L.H; i++) if (post.stroke[i]) {
      PW.landStroke(L.rgb, i * 3, post.stroke[i]); for (let q = i * 3; q < i * 3 + 3; q++) L.rgb[q] = Math.round(L.rgb[q] * 255) / 255; } }],   // stored as whole numbers, as buildLayer stores them
    ["form", PW.formPost],
    ["depth", (L, post) => depthTones(L, seasonReg(post.region, post.season), ...post.depth)],
    ["clean", (L, post) => clusterClean(L, post.clean)]] });
// every tree, crystal and pillar its facings from its own drawn shading once drawn (engine PX.shadeFacings: check 72) - the
// part of the layer it drew, tracked as Layer.stand tracks a stander's (and handed on to a stand around it)
for (const T of Object.values(TREES)) { const d = T.draw; if (!d || d.shaded) continue;
  T.draw = (L, ...a) => { const prev = L.box; L.box = [1e9, 1e9, -1, -1]; let r; try { r = d(L, ...a); } finally { const b = L.box; L.box = prev;
    if (prev && b[2] >= 0) { prev[0] = Math.min(prev[0], b[0]); prev[1] = Math.min(prev[1], b[1]); prev[2] = Math.max(prev[2], b[2]); prev[3] = Math.max(prev[3], b[3]); }
    if (b[2] >= 0 && PX.shadeFacings) PX.shadeFacings(L, b); } return r; };
  T.draw.shaded = true; }
Object.assign(PW, { deckBoards, millBody, sails, craneSkeleton, saltPillar, basaltColumn, viaduct, narrowboat, arcade, TREE, TREES, MID_DETAIL, clusterClean, depthTones, streamsIn, streamCross, fordsIn, REG, ORDER, CLIMATE_IN, SEASONS, CLIMATE, WEATHERS, WEATHER_ODDS, NEIGHBORS, MAP, seasonReg, buildLayer, overgrow, storkNest: nest, GEM, gemCluster, geode, shard, organPipes, springTerraces });
})(typeof self !== "undefined" ? self : this);
