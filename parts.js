/* Pixel Wanderer: the one list of the app's scripts, in the order they load - the engine's first (ENGINE.md decision 6:
 * they read and write only PX, px.js), then the game's (PW, whose prototype is PX: each may use what the ones before it
 * define). The page (wanderer.js) loads them in this order; node tools take the same list (sheets, the style audit):
 * every one of them loads under node too, with a stand-in document (nothing draws or touches the chip at load).
 * A new script goes here and nowhere else. worker.js loads its own few (importScripts), the ones the builders need.
 *   require("parts.js") -> every script; .ENGINE, .GAME the two halves. */
(function (root) {
"use strict";
const ENGINE = [
  // the namespace and the project's declarations, the drawing kit (noise, the Layer, generators), the camera
  "px.js", "gen.js", "camera.js",
  // the sky's light, the climate's model, the particles, the buildings' kit, the air near the road
  "sky.js", "climate.js", "fx.js", "arch.js", "air.js",
  // the facings, the one light, the one land
  "normals.js", "lighting.js", "heightfield.js",
  // the picture on the graphics chip: the G-buffer, the WebGL2 context, light, shadow, reflection, shafts, falling water
  "gbuffer.js", "gl2d.js", "chiplight.js", "gbgl.js", "gpass.js", "shadow.js", "light.js", "reflect.js", "shafts.js", "falls.js",
  // water that answers: the wave field under ponds, streams, puddles and open water (P4: the engine's)
  "water.js",
  // things in the world as entities with components (H4), hand-made art brought in (H6), animation (H7), collision (H8), scripts and hot reload (H9), levels (H10), the editor (H11), pixel UI and text (H12), input (H13), grid and turns (H14), saving (H15); the frame: streaming the pieces, drawing the layers, the
  // G-buffer and the passes over it; a project extends it
  "entities.js", "art.js", "anim.js", "collide.js", "script.js", "level.js", "editor.js", "pxui.js", "input.js", "grid.js", "save.js", "stage.js",
  // what things are made of (their light, heat and matter), quality by the frame's time (H5), the free camera (H3)
  "materials.js", "reactions.js", "quality.js", "camera3d.js",
];
const GAME = [
  // the countries (the game's namespace is made here), sprites, time
  "regions.js", "sprites.js", "clock.js", "land.js", "ecology.js", "rhythm.js", "world.js",
  // what lives and happens in it
  "audio.js", "ground.js", "life.js", "events.js", "props.js",
  "catalog-sky.js", "catalog-life.js", "catalog-places.js", "catalog-moments.js", "catalog-story.js", "catalog-beats.js", "catalog-sea.js",
  "about.js", "vistas.js", "wonders.js",
  // water, the land beyond the near trees
  "lakes.js", "terrain.js",
  // the frame (the stage filled with this world: engine.js), the window and the game
  "engine.js", "ui.js", "game.js",
];
const PARTS = ENGINE.concat(GAME);
PARTS.ENGINE = ENGINE; PARTS.GAME = GAME;
if (typeof module !== "undefined" && module.exports) module.exports = PARTS;
else root.PW_PARTS = PARTS;
})(typeof self !== "undefined" ? self : this);
