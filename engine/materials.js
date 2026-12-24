/* Materials (a library of materials built into the engine and the ability to set your own materials, set
 * their colors, transparency, glossiness, and any other material properties ... weight, density, temperature, luminosity.
 * If there's a special light for leaves, it should be a custom material that's built out of the same blocks that all
 * other materials are built out of"). ENGINE.md "Materials".
 *
 * A material is plain properties - the same few for everything; what makes a leaf a leaf is its numbers, not a rule of its
 * own (as Unreal's foliage model is its Subsurface Color input, and Godot's leaf its backlight and transmission; Noita's
 * pixels each a material with density, hardness, what burns, what conducts). Every system reads the one table: the light
 * (PX.materialTable: a texture of the light's properties, for the chip), the frame's shine and glow (the G-buffer's material byte, worked out
 * from them: PX.materialByte), bodies and collisions (collide.js: friction, bounce, density), and whatever a game adds.
 *
 * The properties (defaults in PX.MATERIAL_DEFAULTS; any others a game adds are kept and read back as given):
 *   look      colour [r, g, b] 0..255 (a suggestion: a thing's own palette colour wins), opacity 0..1 (below 1 what is behind
 *             shows through, by alpha, layered with the light, haze and reflections - never a screen-door dither, which
 *             could not carry them), gloss 0..1 (the shine: the frame's mirror and
 *             glint), glow 0..1 (its own light, luminosity), glowColour [r, g, b] (null: its own colour), glowVary 0..1 (how
 *             much its glow differs pixel to pixel, as foxfire's patches do: each pixel's down to 1 - glowVary of it), lamp
 *             (true: its own light only after dusk, dark glass by day - a window, a lantern's glass); ior (its index of
 *             refraction: how much light a smooth face of it gives back head on, ((n - 1) / (n + 1))^2 - water 2%, glass 4%,
 *             a diamond 17%), metallic (true: a metal's face gives back most of the light, 60%, whatever its ior), film
 *             (true: standing water lies on it - a drop falling on it rings)
 *   light     wrap (0: the light ends at the shadow line; more: it reaches round past it - soft, thin, scattering things),
 *             transmit 0..1 (light through it: lit from behind, and its own shadow let through by that share - leaves,
 *             paper, cloth, skin a little), transmitColour [r, g, b] (null: its own), bands (0: its tone by its colour's
 *             ramp, smoothly by its facing, as matte things; 2+: that many tones by its facing to the light - a cel or a
 *             leaf's lit / middle / dark), the tones' edges spread evenly over bandSpread (in the facing's dot with the
 *             light, -1..1) about bandBias - a leaf's lit patch a small disc toward the light (lighting.js leafTone: its
 *             lit / middle / dark shares on a clump seen from the front, fitted - 82% of its pixels agree);
 *             snowHold 0..1 (how readily lying snow covers it; null: worked out - none on a liquid, a gas or what is
 *             hotter than 373 K, else all: PX.snowOf),
 *             porosity 0..1 and rough 0..1 (what rain does to it: water fills its pores - darker by how porous, the light
 *             that went in caught by the water's surface, 1 - 1/n^2 of it (Lekner and Dorf, 1988) - and a film on top once
 *             they are full shines as smooth as what is under it; slate a mirror when wet, brick soaks it up and goes dark,
 *             moss darker still, a leaf glossy and no darker: PX.wetOf),
 *             shadow 0..1 (how much a cast shadow darkens it; null: 1 - transmit - a crown's own leaves shade it only a
 *             little, its tones carry its form, as Pixel Wanderer's crowns never shade themselves)   (how it is painted is not the material's: paint.js)
 *             extinction, albedo, forward (a porous body the light goes into - a crown's leaves: how fast it thins the
 *             light a pixel deep, how much of what it stops it scatters on, how much of that forward; 0: a surface)
 *   matter    state ("solid", "liquid", "gas", "powder"), density kg/m3, hardness (Mohs 0..10), friction 0..1, bounce 0..1
 *             (restitution), temperature K (as it rests; above ~800 K it glows by its heat - blackbody - unless a glow is
 *             given), melts / boils / ignites K (null: never), conductivity W/(m K), heatCapacity J/(kg K)
 *   change    what it becomes (reactions.js): melted (a solid past melts), frozen (a liquid below melts), boiled (a liquid
 *             past boils), condensed (a gas below boils), burnt (what is left when it has burned, burnTime seconds a
 *             cell), shards (what it breaks into) when struck at breaks m/s or more (null: never)
 *   form      stiffness (Young's modulus, Pa) and thickness (m: the usual thickness of a piece of it - a leaf's blade, a
 *             cloth, a stem, a sheet of metal; a thing may give its own). How the wind moves a thing is worked out from
 *             these and its density (reactions.js PX.windResponse): a stem bends as a beam, what cannot hold its shape
 *             flaps, a hung thing leans by the wind against its weight - no number of the wind's own
 *             damping: how fast its sway dies, a share of critical (structural, wood and stone a few hundredths; a plant's
 *             stems and leaves ~0.2, mostly the air's drag on them: de Langre, "Effects of wind on plants", 2008). Its
 *             natural sway follows from stiffness, density and thickness (reactions.js PX.swayFreq). height: how tall a
 *             standing piece of it usually grows (m: grass 0.5, a reed 1.8) - a stem's lean goes as its height cubed
 *
 *   PX.defineMaterial(name, props, like)  -> id     a material of the game's own; like: one to start from (its properties
 *                                                    copied, then props over them: a kind of it - seawater of water, a ruby
 *                                                    of gem - its `of` that one's name). A name defined again is changed in place.
 *   PX.kindOf(name | id, kind) -> bool               it is that one or a kind of it (for finding and listing materials:
 *                                                    what a system does with a material it asks of its properties)
 *   PX.material(name | id) -> props                  (all the properties, the defaults filled in)
 *   PX.matId(name | id) -> id                        (0..255: a byte, the G-buffer's record of what each pixel is)
 *   PX.materialByte(name | id) -> 0..255             the G-buffer's byte (gbuffer.js N: 1..126 gloss, 128..253 part its
 *                                                    own light, 254 a lamp lit after dusk, 255 all its own light)
 *   PX.materialTable() -> Float32Array 256 x 8 RGBA  the light's properties by id, for the chip (gbgl.js PX.materialTexture)
 *   PX.liquid(name | id) -> bool                     what it is made of flows (a pond, the sea, lava): its surface moves
 *   PX.materials() -> [{ id, name, ... }]            the library and the game's own, in id order
 *   PX.blackbody(K) -> [r, g, b] 0..255              the colour of a thing glowing by its heat */
(function (G) {
"use strict";
const PX = G.PX || (G.PX = {});
const DEF = PX.MATERIAL_DEFAULTS = { colour: null, extinction: 0, albedo: 0, forward: 0, viscosity: null, absorb: null, scatter: null, opacity: 1, gloss: 0, glow: 0, glowColour: null, lamp: false, luminance: null,
  wrap: 0, transmit: 0, transmitColour: null, porosity: 0.1, rough: 0.6, facets: false, bands: 0, bandBias: 0, bandSpread: 2 / 3, shadow: null,
  snowHold: null, glowVary: 0, ior: 1.5, metallic: false, film: false, of: null,
  state: "solid", density: 1000, hardness: 2, friction: 0.6, bounce: 0.3, temperature: 288, melts: null, boils: null, ignites: null, conductivity: 1, heatCapacity: 1000,
  melted: null, frozen: null, boiled: null, condensed: null, burnt: null, burnTime: 4, breaks: null, shards: null, stiffness: 1e9, thickness: 0.01, damping: 0.03, height: 0.5 };
const LIST = [], BY = new Map();
let version = 0;
PX.defineMaterial = function (name, props = {}, like = null) {
  const base = like != null ? PX.material(like) : DEF, old = BY.get(name);
  const m = Object.assign({}, base, props, { name, id: old ? old.id : LIST.length, of: props.of !== undefined ? props.of : like != null && like !== name ? PX.material(like).name : base.of ?? null });
  if (m.id > 255) throw new Error("materials: no room for " + name + " (256 at most: a byte in the G-buffer)");
  LIST[m.id] = m; BY.set(name, m); version++; return m.id; };
PX.material = (k) => { const m = typeof k === "number" ? LIST[k] : BY.get(k); if (!m) throw new Error("no material " + k); return m; };
PX.matId = (k) => (k == null ? 0 : typeof k === "number" ? k : PX.material(k).id);
PX.materials = () => LIST.slice();
PX.kindOf = (k, kind) => { for (let m = PX.material(k); m; m = m.of && m.of !== m.name ? PX.material(m.of) : null) if (m.name === kind) return true; return false; };
PX.liquid = (k) => !!k && PX.material(k).state === "liquid";
/* How a material lies: 2 as a level sheet, the whole of its face a mirror - a liquid, or the smooth ice a liquid sets to
 * in the weather's cold; 1 under a film of water, level too, shining by its gloss; 0 as whatever it is part of stands. */
PX.liesLevel = (k) => { const m = typeof k === "object" ? k : k ? PX.material(k) : null; if (!m) return 0;
  return m.state === "liquid" || (m.gloss >= 0.5 && m.melted != null && m.melts <= 300 && PX.liquid(m.melted)) ? 2 : m.film ? 1 : 0; };
PX.materialsVersion = () => version;

/* the colour of a black body at T kelvin (Planck's law sampled at three wavelengths, normalised; Tanner Helland's fit is the
 * usual short cut) - dark red at 800 K, orange at 1300, yellow-white at 2500 */
/* The colour a body of water (or any clear stuff) gives back of the light falling on it (0..255 each): what its volume
 * scatters up against what it absorbs on the way (a medium's own colour, b / 2(a + b) a channel: pure water deep blue, red
 * gone first), and over a bed `depth` metres down, that bed seen through it, dimmed both ways (Beer-Lambert at a steep
 * look: a path of twice the depth) - a film over salt nearly the salt, a deep lake its own colour. */
PX.waterBody = function (mat, light, depth = Infinity, bed = null) {
  const m = PX.material(mat), A = m.absorb, B = m.scatter || [0, 0, 0];
  return [0, 1, 2].map((i) => { const own = light[i] * B[i] / (2 * (A[i] + B[i])), T = bed && depth < Infinity ? Math.exp(-2 * (A[i] + B[i]) * depth) : 0;
    return Math.round(Math.min(255, (bed ? bed[i] : 0) * T + own * (1 - T))); }); };
/* The colour of light come through d metres of a clear material (0..255): what its absorb leaves of it, red first - thin
 * ice white, a glacier's spire blue. */
PX.through = (mat, d, light = [255, 255, 255]) => { const A = PX.material(mat).absorb || [0, 0, 0]; return light.map((v, i) => Math.round(v * Math.exp(-A[i] * d))); };
/* How bright a thing glowing by its heat shows beside what the scene lights (1: as bright as a white thing in the sun): its visible radiance by Wien's law, exp(-hc / lambda k T) at
 * 600 nm, against the light the eye is set for (night: LS.night) - by day only the freshest lava outshines the sunlit rock round it; by night, the eye opened, all of it shows red. Past
 * what the eye is set for it burns on from red to yellow, ever more slowly. */
PX.heatShine = (T, night) => { const v = Math.exp(24000 / 1400 - 24000 / Math.max(600, T)) * (3.5 + 60 * night * night); return v < 1 ? v : Math.min(1.7, 1 + 0.3 * Math.log(v)); };
PX.blackbody = function (T) {
  const t = T / 100; let r, g, b;
  r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v)))); };
/* how much a thing glows by its heat: none below the Draper point (798 K), full by ~1800 K */
const heatGlow = (T) => Math.max(0, Math.min(1, (T - 798) / 1000));
const glowOf = (m) => Math.max(m.glow, heatGlow(m.temperature));
/* How bright what glows is, cd/m2 (what it gives off: emit.js, against a lit room seen through glass, 40): its own
 * (luminance), else by its heat - Wien's law over the eye's band (555 nm), 3000 at a wood flame's 1300 K: an ember at
 * 1000 K a few, lava at 1400 K four times the flame - else its glow's share of the room's 40. */
PX.luminanceOf = function (k) { const m = typeof k === "object" ? k : PX.material(PX.matId(k));
  if (m.luminance != null) return m.luminance;
  const T = m.temperature, heat = T > 798 ? 3000 * Math.exp(26160 * (1 / 1300 - 1 / T)) : 0;
  return Math.max(heat, m.glow * 40); };

/* How readily lying snow covers it, 0..1 (snowHold, or worked out from the rest): none on what is not solid (water, a gas,
 * a flame) or too hot to keep it (above 373 K as it rests: lava, an ember); a material may give its own (salt
 * melts it: 0). The light lays it into the surface's own colour where it faces the sky (chiplight, lighting.js, gbgl). */
PX.snowOf = function (k) { const m = typeof k === "object" ? k : PX.material(PX.matId(k));
  if (m.snowHold != null) return m.snowHold;
  return m.state === "liquid" || m.state === "gas" || m.temperature > 373 || m.glow >= 0.999 ? 0 : 1; };
/* The snow-hold of every id. */
PX.snowTable = function () { const v = new Float32Array(256); for (let id = 0; id < 256; id++) v[id] = LIST[id] ? PX.snowOf(LIST[id]) : 1; return v; };

PX.materialByte = function (k) { const m = PX.material(PX.matId(k));
  if (m.lamp) return 254; const g = glowOf(m); if (g >= 0.999) return 255; if (g > 0) return 128 + Math.max(1, Math.round(g * 125));
  return Math.max(0, Math.min(126, Math.round(m.gloss * 127))); };

/* What rain does to it (every material by its own): dark,
 * how much of its colour full wetness takes; gloss, its film's share of the wet gloss (GLOSS.wet). Nothing for what is
 * not solid (water is wet already; a gas, a flame) or too hot to stay wet. */
const WATER_N = 1.333;
PX.wetOf = function (k) { const m = typeof k === "object" ? k : PX.material(PX.matId(k));
  if (m.state === "liquid" || m.state === "gas" || m.temperature > 373 || m.glow >= 0.999) return { dark: 0, gloss: 0 };
  return { dark: +((1 - 1 / (WATER_N * WATER_N)) * (1 - Math.exp(-m.porosity / 0.08))).toFixed(3), gloss: +((1 - m.rough) * (1 - m.porosity) * (m.facets ? 0.35 : 1)).toFixed(3) }; };   // (facets: made of many small faces turned every way - blades, leaves, hairs, straws: each shines wet, and together they send the light all ways, a sheen and never a picture)

/* the light's properties by id, for the chip: row 0 [gloss, glow, lamp, opacity], row 1 [wrap, transmit, bands, bandBias],
 * row 2 [glow colour r, g, b (0..1), 1 if it is its own colour's], row 3 [transmit colour r, g, b, 1 if its own colour's],
 * row 4 [bandSpread, shadow (how much a cast shadow darkens it), wet: how much darker, wet: its film's share of the
 * wet gloss (PX.wetOf)], row 5 [snow hold (PX.snowOf), how it bends underfoot and in the wind (reactions.js PX.bendOf),
 * F0 - the share of the light a smooth face gives back head on (ior, metallic), the spread of its highlight (the
 * variance of its facets' slopes: 0.0004 at the smoothest, 0.05 at the roughest, as its roughness, 1 - gloss, squared)],
 * row 7 [extinction, single scattering albedo, asymmetry: a porous body the light goes into - a crown's leaves - 0 for
 * a surface], row 6 [1 if it flows (its surface moves: waves, rings), 1 if it gives off vapour (a liquid boiling below 500 K - water,
 * not lava: mist gathers over it), how it lies (PX.liesLevel: 2 a level sheet, 1 under a film, 0 as it stands), glowVary] */
let tab = null, tabV = -1;
PX.materialTable = function () {
  if (tab && tabV === version) return tab;
  tab = new Float32Array(256 * 8 * 4); const put = (row, id, v) => tab.set(v, (row * 256 + id) * 4);
  for (let id = 0; id < 256; id++) { const m = LIST[id] || DEF, g = glowOf(m), heat = m.glow < heatGlow(m.temperature);
    const gc = m.glowColour || (heat ? PX.blackbody(m.temperature) : null), tc = m.transmitColour;
    put(0, id, [m.gloss, g, m.lamp ? 1 : 0, m.opacity]); put(1, id, [m.wrap, m.transmit, m.bands < 2 && m.shadow != null && m.shadow !== 1 - m.transmit ? 1 : m.bands, m.bandBias]);   // (bands 1: as 0, but not the plain path - its shadow its own)
    put(2, id, gc ? [gc[0] / 255, gc[1] / 255, gc[2] / 255, 0] : [0, 0, 0, 1]); put(3, id, tc ? [tc[0] / 255, tc[1] / 255, tc[2] / 255, 0] : [0, 0, 0, 1]); put(4, id, [m.bandSpread, m.shadow ?? 1 - m.transmit, PX.wetOf(m).dark, PX.wetOf(m).gloss]);
    const liq = m.state === "liquid", F0 = m.metallic ? 0.6 : ((m.ior - 1) / (m.ior + 1)) ** 2;
    put(5, id, [PX.snowOf(m), PX.bendOf && LIST[id] ? PX.bendOf(id) : 0, F0, 0.0004 + 0.05 * (1 - m.gloss) ** 2]);
    put(6, id, [liq ? 1 : 0, liq && m.boils != null && m.boils < 500 ? 1 : 0, LIST[id] ? PX.liesLevel(m) : 0, m.glowVary]); put(7, id, [m.extinction || 0, m.albedo || 0, m.forward || 0, 0]); }
  tabV = version; return tab; };

/* The library: the engine's own. Numbers from the world where it has them (densities, hardness, melting and burning
 * points); the looks from Pixel Wanderer's (its gloss table, gen.js GLOSS: stone 1, brick 2, rust 16, lacquer 40, wet
 * edge 56, wet 64, metal 70, ice 96, water 104, glass 110, out of 127; its leaves' rule, lighting.js leafTone). Ids by order:
 * kept, so saved worlds and pictures keep their meaning - add new ones at the end. */
const L = (name, p, like) => PX.defineMaterial(name, p, like);
L("matte", { colour: [150, 150, 150],});
L("stone", { colour: [138, 136, 142], gloss: 1 / 127, density: 2600, hardness: 6, friction: 0.7, bounce: 0.25, melts: 1500, conductivity: 2.5, heatCapacity: 800 });
L("brick", { colour: [168, 84, 62], gloss: 2 / 127, density: 1900, hardness: 5, friction: 0.75, bounce: 0.2, melts: 1800, conductivity: 0.7, heatCapacity: 840 });
L("earth", { snowHold: 0.55, colour: [124, 98, 72], density: 1500, hardness: 1.5, friction: 0.8, bounce: 0.1, state: "powder", conductivity: 1, heatCapacity: 1500 });
L("sand", { colour: [214, 196, 150], density: 1600, hardness: 7, friction: 0.65, bounce: 0.05, state: "powder", melts: 1970, conductivity: 0.3, heatCapacity: 830 });
L("wood", { colour: [150, 108, 70], density: 600, hardness: 2.5, friction: 0.55, bounce: 0.35, ignites: 573, conductivity: 0.15, heatCapacity: 1700 });
L("bark", { colour: [104, 78, 58], density: 700, hardness: 2, friction: 0.8, bounce: 0.3, ignites: 573, conductivity: 0.15, heatCapacity: 1700 });
L("leaf", { facets: true, colour: [86, 168, 64], wrap: 8, transmit: 0.5, bands: 3, bandBias: 0.49, bandSpread: 0.68, shadow: 0.25, density: 500, hardness: 0.5, friction: 0.5, bounce: 0.1, ignites: 533, conductivity: 0.2, heatCapacity: 3000 });
// (grass and moss: a blade lets light through, but a sward under a tree's shadow is near as dark as bare earth - a
// lawn's shadows read dark - else the meadows' shadows go pale)
L("grass", { facets: true, colour: [112, 184, 76], wrap: 1, transmit: 0.4, shadow: 0.9, bands: 3, bandBias: 0.49, bandSpread: 0.68, density: 400, hardness: 0.5, friction: 0.7, bounce: 0.1, ignites: 533, conductivity: 0.2, heatCapacity: 3000 });
L("moss", { facets: true, colour: [92, 130, 60], wrap: 0.8, transmit: 0.2, shadow: 0.9, bands: 3, bandBias: 0, density: 300, hardness: 0.2, friction: 0.9, bounce: 0.05 });
L("snow", { colour: [236, 240, 248], gloss: 4 / 127, wrap: 0.6, transmit: 0.2, density: 300, hardness: 0.5, friction: 0.25, bounce: 0.05, state: "powder", temperature: 268, melts: 273, conductivity: 0.2, heatCapacity: 2100 });
L("ice", { colour: [190, 220, 240], absorb: [0.34, 0.056, 0.009], gloss: 96 / 127, ior: 1.31, opacity: 0.85, transmit: 0.3, density: 917, hardness: 1.5, friction: 0.05, bounce: 0.2, temperature: 268, melts: 273, conductivity: 2.2, heatCapacity: 2100 });
L("water", { colour: [70, 120, 170], gloss: 104 / 127, ior: 1.333, opacity: 0.7, transmit: 0.5, absorb: [0.34, 0.056, 0.009], scatter: [0.03, 0.04, 0.06], state: "liquid", density: 1000, hardness: 0, friction: 0.05, bounce: 0, melts: 273, boils: 373, conductivity: 0.6, heatCapacity: 4186 });
// how clear water is: absorb, what a metre of it takes out of light, red, green, blue (/m) - pure water (Pope and Fry 1997:
// 650, 550, 450 nm); sea water near a coast holds plankton and dissolved matter, so takes more of each (Jerlov's coastal
// types: about 0.45, 0.12, 0.08), and is a little denser. What is seen through it - a beach under the shallows, a pond's
// bed - is its light times exp(-absorb x path).
L("seawater", { absorb: [0.45, 0.12, 0.08], scatter: [0.3, 0.35, 0.4], density: 1025 }, "water");   // (coastal water: its plankton and silt scatter ten times what pure water does)
L("wet", { colour: [96, 96, 104], gloss: 64 / 127, friction: 0.4, film: true }, "stone");   // (under running or standing water)
L("wet edge", { colour: [110, 108, 112], gloss: 56 / 127, friction: 0.45, film: true }, "stone");
L("glass", { colour: [200, 225, 235], gloss: 110 / 127, ior: 1.5, opacity: 0.35, transmit: 0.8, density: 2500, hardness: 5.5, friction: 0.4, bounce: 0.2, melts: 1700, conductivity: 1, heatCapacity: 840 });
L("lamp glass", { colour: [255, 214, 140], lamp: true, luminance: 40, gloss: 110 / 127, density: 2500, hardness: 5.5, melts: 1700 });   // (a window: the room's light through it)
L("light", { colour: [255, 236, 190], glow: 1 });
L("lantern glass", { colour: [255, 214, 130], glow: 0.8, gloss: 90 / 127, density: 2500, hardness: 5.5, melts: 1700 });   // (a flame or a filament behind it, burning whatever the hour: a lantern's paper or jar, a coloured bulb)
L("metal", { colour: [150, 156, 170], gloss: 70 / 127, metallic: true, density: 7800, hardness: 4.5, friction: 0.5, bounce: 0.4, melts: 1800, conductivity: 50, heatCapacity: 450 });
L("rust", { colour: [160, 82, 46], gloss: 16 / 127, density: 5200, hardness: 4, friction: 0.7, bounce: 0.3, melts: 1800, conductivity: 10, heatCapacity: 650 });
L("lacquer", { colour: [150, 40, 36], gloss: 40 / 127 }, "wood");
L("cloth", { colour: [120, 90, 150], wrap: 0.5, transmit: 0.15, density: 300, hardness: 0.5, friction: 0.7, bounce: 0.1, ignites: 530, conductivity: 0.05, heatCapacity: 1300 });
L("paper", { colour: [236, 228, 206], wrap: 0.6, transmit: 0.5, density: 800, hardness: 0.5, friction: 0.4, bounce: 0.1, ignites: 506, conductivity: 0.05, heatCapacity: 1400 });
L("skin", { colour: [232, 186, 150], wrap: 0.3, transmit: 0.15, transmitColour: [200, 60, 40], density: 1050, hardness: 0.5, friction: 0.8, bounce: 0.2, temperature: 310, conductivity: 0.4, heatCapacity: 3500 });
L("fur", { facets: true, colour: [150, 110, 80], wrap: 0.6, transmit: 0.05, bands: 3, density: 200, hardness: 0.3, friction: 0.8, bounce: 0.2, temperature: 310, ignites: 600, conductivity: 0.04 });
L("crystal", { colour: [170, 140, 230], gloss: 100 / 127, ior: 1.55, glow: 0.3, opacity: 0.6, transmit: 0.7, density: 2650, hardness: 7, friction: 0.4, bounce: 0.3, melts: 1980, conductivity: 1.4, heatCapacity: 730 });
L("glowcap", { colour: [120, 220, 200], glow: 0.5, wrap: 0.4, transmit: 0.3, density: 400, hardness: 0.3, friction: 0.6, bounce: 0.3 });   // (a fungus that gives its own light)
L("ember", { colour: [80, 40, 30], temperature: 1000, density: 400, hardness: 1, state: "solid", conductivity: 0.1 }, "wood");
L("flame", { colour: [255, 170, 60], temperature: 1300, state: "gas", density: 0.3, hardness: 0, friction: 0, bounce: 0, opacity: 0.8, conductivity: 0.05, heatCapacity: 1000 });
L("lava", { colour: [90, 40, 30], temperature: 1400, state: "liquid", density: 2600, hardness: 0, friction: 0.3, bounce: 0, conductivity: 2, heatCapacity: 1200 }, "stone");
L("lantern", { luminance: 1200 }, "lamp glass");   // (a flame behind glass: the leader's lantern's ~100 lm from its pane as drawn)
L("cloud", { colour: [244, 246, 250], wrap: 0.6, transmit: 0.35, bands: 3, bandBias: 0.05, bandSpread: 1.1, state: "gas", density: 1.2, hardness: 0, friction: 0, bounce: 0, temperature: 278, conductivity: 0.03 });   // (clouds.js cloudForm's flat tones toward the sun)
L("cirrus", { opacity: 0.3, wrap: 2, transmit: 0.8, bands: 0, temperature: 230 }, "cloud");   // (thin ice high up: the light through it, the sky through it - sky.js renderSheet's veil)
L("rubber", { colour: [60, 60, 64], density: 1100, hardness: 1, friction: 0.9, bounce: 0.8, melts: 450, ignites: 590, conductivity: 0.15, heatCapacity: 2000 });

// what the engine's things become (reactions.js): the new materials first (ids at the end, kept), then each
// library material's changes - all of them the same few properties
L("air", { colour: [200, 220, 240], opacity: 0, state: "gas", density: 1.2, hardness: 0, friction: 0, bounce: 0, conductivity: 0.026, heatCapacity: 1005 });
L("steam", { colour: [226, 232, 238], opacity: 0.5, state: "gas", density: 0.6, hardness: 0, friction: 0, bounce: 0, temperature: 400, boils: 373, condensed: "air", conductivity: 0.025, heatCapacity: 2010 });
L("ash", { colour: [96, 92, 90], state: "powder", density: 600, hardness: 0.5, friction: 0.7, bounce: 0.05, conductivity: 0.1, heatCapacity: 800 });
L("glass shards", { state: "powder", breaks: null, friction: 0.5, bounce: 0.15 }, "glass");
L("molten glass", { colour: [255, 170, 80], state: "liquid", temperature: 1800, hardness: 0, friction: 0.3, bounce: 0, frozen: "glass" }, "glass");
L("molten metal", { colour: [255, 140, 60], state: "liquid", temperature: 1900, hardness: 0, friction: 0.2, bounce: 0, frozen: "metal" }, "metal");
L("smoke", { colour: [70, 68, 72], opacity: 0.5, state: "gas", density: 0.9, hardness: 0, friction: 0, bounce: 0, temperature: 450, boils: 320, condensed: "air", conductivity: 0.03, heatCapacity: 1000 });   // (thins into the air as it cools)
for (const [n, p] of Object.entries({
  ice: { melted: "water" }, snow: { melted: "water" }, water: { frozen: "ice", boiled: "steam" },
  stone: { melted: "lava" }, lava: { melts: 1100, frozen: "stone" }, glass: { melted: "molten glass", breaks: 6, shards: "glass shards" },
  "lamp glass": { breaks: 6, shards: "glass shards" }, crystal: { breaks: 9, shards: "glass shards" }, ice2: null,
  metal: { melted: "molten metal" }, wood: { burnt: "ember", burnTime: 12 }, bark: { burnt: "ember", burnTime: 12 }, lacquer: { burnt: "ember", burnTime: 10 },
  ember: { ignites: 573, burnt: "ash", burnTime: 6 }, leaf: { burnt: "ash", burnTime: 1.5 }, grass: { burnt: "ash", burnTime: 1 },
  cloth: { burnt: "ash", burnTime: 2 }, paper: { burnt: "ash", burnTime: 1 }, fur: { burnt: "ash", burnTime: 2 },
  rubber: { burnt: "ash", burnTime: 8 }, flame: { burnt: "smoke", burnTime: 0.4 }, earth: {}, sand: { melted: "molten glass", melts: 1970 },
})) if (p) L(n, p, n);
// stiffness (Young's modulus) and a piece's usual thickness: engineering tables (steel 200 GPa, glass 70, granite 50, oak
// along the grain 11, ice 9, paper 3, rubber 0.01) and plant biomechanics (a leaf's lamina 10-100 MPa, a grass blade and a
// reed's culm 1-5 GPa: Niklas, "Plant Biomechanics", 1992); cloth's bending stiffness as a thin sheet's
for (const [n, E, t] of [["stone", 5e10, 0.1], ["brick", 1.5e10, 0.1], ["earth", 1e7, 0.1], ["sand", 1e7, 0.01], ["wood", 1.1e10, 0.03], ["bark", 5e9, 0.01],
  ["leaf", 3e7, 3e-4], ["grass", 1e9, 5e-4], ["moss", 1e6, 0.003], ["snow", 1e6, 0.05], ["ice", 9e9, 0.05], ["glass", 7e10, 0.004], ["lamp glass", 7e10, 0.003],
  ["metal", 2e11, 0.004], ["rust", 1e11, 0.004], ["lacquer", 1.1e10, 0.02], ["cloth", 3e6, 4e-4], ["paper", 3e9, 1e-4], ["skin", 1e6, 0.002], ["fur", 1e6, 0.01],
  ["crystal", 7e10, 0.02], ["glowcap", 3e6, 0.02], ["ember", 3e9, 0.02], ["rubber", 1e7, 0.005], ["glass shards", 7e10, 0.004], ["ash", 1e5, 0.001]]) L(n, { stiffness: E, thickness: t }, n);
// what flows: dynamic viscosity, Pa s (fluid.js: the one solver, the material its only difference) - air 1.8e-5, steam
// 1.3e-5, water 1.0e-3 at 20 C; basaltic lava by its temperature, an Arrhenius law from ~1e3 Pa s at the liquidus
// (1400 K) stiffening as it cools (Giordano et al. 2008, as flow.js has used)
for (const [n, mu] of [["air", 1.8e-5], ["smoke", 1.8e-5], ["steam", 1.3e-5], ["water", 1.0e-3], ["seawater", 1.07e-3],
  ["lava", (T) => 1000 * Math.exp(Math.min(30, 20000 * (1 / Math.max(800, T) - 1 / 1400)))]]) L(n, { viscosity: mu }, n);
L("reed", { facets: true, colour: [120, 150, 90], wrap: 1, transmit: 0.3, bands: 3, bandBias: 0.49, bandSpread: 0.68, density: 400, hardness: 0.5, friction: 0.7, bounce: 0.1, ignites: 533, burnt: "ash", burnTime: 1.5, conductivity: 0.2, heatCapacity: 2500, stiffness: 3e9, thickness: 0.004 });   // (a reed's or a tall stem's culm)
// a house's and a town's: lime plaster and stucco, fired roof tile, slate; a fungus's flesh; salt (Saltglass's flats)
for (const n of ["grass", "leaf", "reed"]) L(n, { damping: 0.2 }, n);   // (plants: their sway dies within a few swings)
L("reed", { height: 1.8 }, "reed");
L("plaster", { colour: [226, 216, 196], density: 1700, hardness: 2, friction: 0.7, bounce: 0.2, conductivity: 0.7, heatCapacity: 840, stiffness: 5e9, thickness: 0.02 });
L("tile", { colour: [176, 86, 60], gloss: 2 / 127, density: 1900, hardness: 5, friction: 0.6, bounce: 0.2, melts: 1800, conductivity: 0.8, heatCapacity: 840, stiffness: 1.5e10, thickness: 0.015 });
L("slate", { colour: [84, 86, 98], gloss: 8 / 127, density: 2800, hardness: 4, friction: 0.5, bounce: 0.25, melts: 1300, conductivity: 2, heatCapacity: 760, stiffness: 3e10, thickness: 0.008 });
L("fungus", { colour: [200, 170, 150], wrap: 0.6, transmit: 0.15, density: 500, hardness: 0.4, friction: 0.7, bounce: 0.2, ignites: 560, burnt: "ash", burnTime: 3, stiffness: 3e6, thickness: 0.02 });
L("salt", { colour: [240, 236, 230], snowHold: 0, gloss: 6 / 127, glow: 0.62, density: 2160, hardness: 2.5, friction: 0.6, bounce: 0.1, melts: 1074, conductivity: 6, heatCapacity: 880, stiffness: 3e10, thickness: 0.05 });
// what rain does to each (porosity, roughness of the surface under the film): stone dense and smooth, brick and plaster
// porous, earth and moss soak it up, slate and tile hold a film (a slate roof shines wet), metal and glass are glossy
// already, a leaf's cuticle sheds it and shines, cloth and paper soak and go dark (gen.js WET_MATS: stone 0.06/0, brick 0.3/0.7)
for (const [n, po, ro] of [["matte", 0.1, 0.6], ["stone", 0.06, 0], ["brick", 0.3, 0.7], ["earth", 0.4, 0.9], ["sand", 0.35, 0.8], ["wood", 0.25, 0.6],
  ["bark", 0.3, 0.8], ["leaf", 0, 0.3], ["grass", 0.05, 0.4], ["moss", 0.6, 0.9], ["snow", 0, 1], ["ice", 0, 0], ["wet", 0.06, 0], ["wet edge", 0.06, 0],
  ["glass", 0, 0], ["lamp glass", 0, 0], ["metal", 0, 0.1], ["rust", 0.15, 0.6], ["lacquer", 0, 0.1], ["cloth", 0.5, 0.95], ["paper", 0.6, 0.95],
  ["skin", 0, 0.5], ["fur", 0.5, 0.95], ["crystal", 0, 0], ["glowcap", 0.1, 0.5], ["rubber", 0, 0.3], ["ash", 0.5, 0.95],
  ["glass shards", 0, 0.2], ["reed", 0.05, 0.4], ["plaster", 0.25, 0.7], ["tile", 0.08, 0.15], ["slate", 0.01, 0.02], ["fungus", 0.1, 0.5], ["salt", 0.2, 0.4]])
  L(n, { porosity: po, rough: ro }, n);
// falling and broken water: full of air, white, scattering, not a mirror (a fall's curtain, a cataract's spray, surf)
L("white water", { colour: [236, 242, 246], gloss: 6 / 127, opacity: 0.9, wrap: 0.6, transmit: 0.4, porosity: 0, rough: 1 }, "water");
// the sand a sea wets twice a day: salt in it, never dry - snow does not lie on it (a beach's, down to the water)
L("wet sand", { colour: [190, 172, 132], gloss: 105 / 127, porosity: 0.35, rough: 0.5, snowHold: 0, film: true }, "sand");   // (a film of water over it: shining as water does)
// stone set in the ground, setts and flags: each its own tilt, worn, gritty at the joints, so rain lies on it in a broken sheen (what stands in its hollows is water, and mirrors)
L("paving", {rough:.42,porosity:.08}, "stone");
L("shell", {colour:[236,210,196],gloss:.32,density:2700,hardness:3}, "stone");
L("bone", {colour:[226,214,188],density:1900,wrap:.18,hardness:4}, "stone");
// Optical thickness per intercepted relief sample in a porous crown.
L("foliage", { extinction:.22, albedo:.74, forward:.54, transmit:.68, shadow:.32, gloss:0 }, "leaf");
// Woven and fired surfaces share base chemistry. Packing and finish
// decide how much water they keep and how broad a highlight they show.
L("thatch",{colour:[185,149,89],density:155,porosity:.64,rough:.92,thickness:.26,transmit:0},"reed");
L("barrel tile",{rough:.39,porosity:.12,thickness:.023},"tile");
L("glazed tile",{rough:.14,gloss:.42,porosity:.01},"tile");
L("mud",{colour:[186,144,98],porosity:.38,rough:.86,hardness:1.2,thickness:.3},"earth");
L("rope",{colour:[162,128,79],rough:.86,porosity:.49,thickness:.018},"cloth");
L("sailcloth",{colour:[224,214,186],transmit:.29,rough:.66,porosity:.23},"cloth");
// a kite's, a balloon's or a flag's cloth: so thin (40 g/m2) that half the light goes on through it, scattered, as through a leaf's blade - lit alike from either side
L("silk",{transmit:.6,wrap:8,thickness:1e-4,density:400},"sailcloth");
// a balloon's envelope: a closed shell of it, filled by the light that comes in and scattered round inside, so it glows all through and has no dark line where the sun turns from it
L("envelope",{extinction:.08,albedo:.62,forward:.85,transmit:.35},"silk");
L("feather",{density:35,rough:.45,porosity:.06,transmit:.21,wrap:.32},"fur");
L("horn",{density:1260,gloss:.21,rough:.3,porosity:.05},"bone");
L("wet hide",{colour:[50,58,72],rough:.22,gloss:.3,porosity:.01,transmit:0},"skin");
L("hay",{colour:[222,186,102],density:95,porosity:.72,rough:.96,transmit:0},"thatch");
L("unglazed pottery",{colour:[180,95,64],porosity:.21,rough:.73,thickness:.009},"brick");
// Gems: clear crystals, each its own colour, index of refraction and hardness (mineral tables: corundum - ruby and
// sapphire - 1.77 and 9; beryl - emerald - 1.58 and 7.5; quartz - amethyst, the world's crystal - 1.54 and 7; topaz 1.62
// and 8; diamond 2.42 and 10), and its own glow: in this world a gem gives a little light, each kind its own share and
// colour, after the light they give under ultraviolet (ruby a strong red, diamond often blue, emerald a weak red,
// sapphire little, topaz a little gold, opal the most; obsidian, a volcanic glass, none).
L("gem", { colour: [200, 210, 230], gloss: 0.97, ior: 1.6, opacity: 0.55, transmit: 0.75, density: 3500, hardness: 8, friction: 0.35, bounce: 0.3, melts: 2300, conductivity: 10, heatCapacity: 750, breaks: 10, shards: "glass shards", stiffness: 3e11, thickness: 0.01, porosity: 0, rough: 0 });
L("ruby", { colour: [200, 30, 60], ior: 1.77, density: 4000, hardness: 9, glow: 0.45, glowColour: [255, 50, 60] }, "gem");
L("sapphire", { colour: [40, 70, 190], ior: 1.77, density: 4000, hardness: 9, glow: 0.12, glowColour: [120, 150, 255] }, "gem");
L("emerald", { colour: [40, 170, 100], ior: 1.58, density: 2750, hardness: 7.5, opacity: 0.7, glow: 0.2, glowColour: [255, 80, 70] }, "gem");
L("amethyst", { colour: [150, 96, 214], ior: 1.54, density: 2650, hardness: 7, glow: 0.3 }, "gem");
L("citrine", { colour: [236, 200, 84], ior: 1.54, density: 2650, hardness: 7, glow: 0.25 }, "gem");   // (quartz, yellow)
L("aquamarine", { colour: [96, 208, 200], ior: 1.58, density: 2700, hardness: 7.5, glow: 0.3 }, "gem");   // (beryl, sea blue)
L("opal", { colour: [255, 150, 92], ior: 1.45, density: 2100, hardness: 6, opacity: 0.8, glow: 0.55, gloss: 0.8 }, "gem");   // (fire opal: silica and water; the brightest of them under ultraviolet)
L("obsidian", { colour: [62, 50, 92], ior: 1.49, density: 2400, hardness: 5.5, opacity: 1, transmit: 0.05, gloss: 0.92, glow: 0 }, "gem");   // (volcanic glass: black, shining, no light of its own)
L("topaz", { colour: [240, 180, 90], ior: 1.62, density: 3550, hardness: 8, glow: 0.18, glowColour: [255, 210, 120] }, "gem");
L("diamond", { colour: [235, 242, 250], ior: 2.42, density: 3510, hardness: 10, opacity: 0.4, glow: 0.3, glowColour: [140, 170, 255], conductivity: 2000 }, "gem");
L("crystal", { of: "gem" }, "crystal");   // (the world's glowing quartz: older than the gems, its id kept)
// Living light: foxfire, the fungus in rotting wood whose patches glow unevenly, brighter and dimmer pixel to pixel
// (Armillaria's mycelium: 0.45 to 0.85 of its glow here); water full of glowing plankton (dinoflagellates, a blue-green
// light where it moves); peat water, stained brown by what the bog dissolves (humic matter: blue taken first, red last -
// a tea colour over a dark bed: Kirk, "Light and Photosynthesis in Aquatic Ecosystems").
L("foxfire", { colour: [150, 200, 140], glow: 0.85, glowVary: 0.47, glowColour: [160, 255, 170] }, "glowcap");
L("glowing water", { glow: 0.4, glowVary: 0.5, glowColour: [90, 220, 255] }, "water");
L("marsh water", { colour: [28, 62, 68], absorb: [0.57, 0.17, 0.14], scatter: [0.16, 0.16, 0.16] }, "water");   // (a fen's: its algae and the plants' brown take the red and the blue, its silt scatters a milky green)
L("peat water", { colour: [34, 24, 18], absorb: [0.8, 1.6, 3.2], scatter: [0.05, 0.035, 0.02] }, "water");   // (stained by peat like tea, not clouded by it: it takes nearly all the light that goes in, and lies black, a mirror of the sky)
L("pond water", { colour: [40, 54, 46], absorb: [0.7, 0.42, 0.62], scatter: [0.3, 0.3, 0.28] }, "water");   // (still water over earth: its silt and weed take the red and the blue, and give back a dark olive)
L("trodden snow", { colour: [166, 182, 216], density: 500, snowHold: 0.6 }, "snow");   // (packed on a road: what falls on it is trodden in)
})(typeof self !== "undefined" ? self : this);
