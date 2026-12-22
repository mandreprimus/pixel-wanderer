/* The engine's namespace, PX (ENGINE.md decision 6): the first script of the engine, loaded before any other
 * (the page by parts.js, the builders by worker.js's importScripts, the node tools by their lists).
 *
 * The engine's files write and read only PX. A project's own namespace is made by its first script as an object whose
 * prototype is PX (Pixel Wanderer's: regions.js), so the project reads every engine name through its own and keeps
 * its content apart; the engine never sees the project's names. What the engine needs of a project it is given here:
 *
 *   PX.setup(o)   the project's declarations, each part optional and given once (any file may give its own part):
 *     layers   [[name, pace], ...] far to near: the cards the world is drawn in and how fast each moves with the
 *              camera (PX.LAYERS, PX.PAR) - the side view's stage; four names are its roles, which the engine's passes
 *              ask by name: "far" (the farthest land), "near" (the last card before
 *              the ground: the ground plane starts at its foot), "ground" (the receding ground, pace 1 at the feet)
 *              and "fg" (what passes at the eye)
 *     stages   the G-buffer's stages in their order, "sky" first (PX.GB_STAGES, PX.GB_STAGE_ID: 0 is not a surface)
 *     land     the layers whose pieces make a line of the one land (PX.LAND_LAYERS: heightfield.js)
 *     camera   the one camera and its lens (camera.js PX.makeCamera: PX.CAM, and each layer's haze depth PX.DEPTH)
 *     places   { name: place } (PX.PLACES): what the engine reads of a place - sky: [top, bottom] and night: [top,
 *              bottom] colours (sky.js lightState), canopy (a closed canopy overhead), glint (how a level mirror's
 *              glitter is scaled: reflect.js)
 *     climate  { of: { place: { warm, range, damp, exposed, smoke } }, fallback, odds: { place: [the weathers' odds] },
 *              oddsFallback, seasons: { place: [the four seasons' shares of its year] } } (climate.js)
 *     calendar { year (a year's days), seasons (the four seasons' names, from spring), sunPos(t) -> [elevation,
 *              azimuth] } (climate.js)
 *     posts    [[key, f(L, post, side)], ...] the passes run in order on a piece's toned base (lighting.js ruleBase): f
 *              runs when the piece's post carries key; PX.formPost is the engine's own (gen.js shadeForms)
 *
 *     moonFaces { name: f(moon, u, v, q) -> a factor on its colour } the faces the project's moons wear (sky.js renderSky)
 *     build    f(place, land, layer, k, width, seed, ...) -> a piece (a Layer's pixels, facings, lights...): what the
 *              builders run for each piece of a layer (builder.js; a stage's pieceArgs say what it is given)
 *
 *   Knobs: what a project or a tool sets and the engine reads - set through either namespace, held here:
 *     off           a Set of parts switched off (the ledger, the checks, the bench)
 *     curLand       the land being built: its plants' year and snow line (climate.js landKey's state)
 *     climateClock  { epoch, pin }: the world's own year (climate.js)
 *     reliefLater   f(src, packed): a sprite's relief asked of the builders (normals.js)
 *     NEUTRAL       the land drawn neutral and toned by its rules (gen.js; the checks draw it both ways)
 */
(function (G) {
"use strict";
const PX = (G.PX = G.PX || {});
for (const k of ["off", "curLand", "climateClock", "reliefLater", "NEUTRAL"]) {
  let v; Object.defineProperty(PX, k, { get: () => v, set: (x) => { v = x; }, enumerable: true, configurable: true });
}
PX.KNOBS = ["off", "curLand", "climateClock", "reliefLater", "NEUTRAL"];
// filled in place by setup, so a script that took them at its load holds the same objects
PX.LAYERS = []; PX.PAR = {}; PX.DEPTH = {}; PX.GB_STAGES = []; PX.GB_STAGE_ID = {}; PX.LAND_LAYERS = []; PX.CAM = {};
PX.PLACES = {}; PX.CLIMATES = { of: {}, fallback: { warm: 0, range: 11, damp: 0.55, exposed: 0.5 }, odds: {}, oddsFallback: null, seasons: {} };
PX.CALENDAR = { year: 365.2422, seasons: ["spring", "summer", "autumn", "winter"], sunPos: null };
PX.POSTS = []; PX.BUILD = null; PX.MOON_FACES = {};
const given = new Set();
PX.setup = function (o) {
  for (const k of Object.keys(o)) { if (given.has(k)) throw new Error("PX.setup: " + k + " given twice"); given.add(k); }
  if (o.layers) for (const [n, p] of o.layers) { PX.LAYERS.push([n, p]); PX.PAR[n] = p; }
  if (o.stages) o.stages.forEach((n, i) => { PX.GB_STAGES.push(n); PX.GB_STAGE_ID[n] = i; });
  if (o.land) PX.LAND_LAYERS.push(...o.land);
  if (o.landBands) { PX.landBandsGiven = o.landBands; PX.GB_STAGE_ID.land = PX.GB_STAGE_ID.near; }   // (the receding land's bands, far first: [pace far, pace near] - landmesh.js)
  if (o.camera) { Object.assign(PX.CAM, PX.makeCamera(o.camera)); for (const [n, p] of PX.LAYERS) PX.DEPTH[n] = 1 - PX.CAM.lens.airOf(p); }
  if (o.places) PX.PLACES = o.places;
  if (o.climate) Object.assign(PX.CLIMATES, o.climate);
  if (o.calendar) Object.assign(PX.CALENDAR, o.calendar);
  if (o.posts) PX.POSTS.push(...o.posts);
  if (o.build) PX.BUILD = o.build;
  if (o.moonFaces) Object.assign(PX.MOON_FACES, o.moonFaces);
};
})(typeof self !== "undefined" ? self : this);
