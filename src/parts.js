/* Pixel Wanderer: the one list of the app's scripts, in the order they load - the engine's first (engine/parts.js, loaded
 * before this in a page; they read and write only PX, px.js), then the game's (PW, whose prototype is PX: each may use what the ones before it
 * define). The page (wanderer.js) loads them in this order; node tools take the same list (sheets, the style audit):
 * every one of them loads under node too, with a stand-in document (nothing draws or touches the chip at load).
 * A new script goes here and nowhere else. worker.js loads its own few (importScripts), the ones the builders need.
 *   require("parts.js") -> every script; .ENGINE, .GAME the two halves. */
(function (root) {
"use strict";
// the engine's own list (engine/parts.js: engine/ is a link to ~/Apps/Pixel-Engine, the one engine every project shares),
// its files as this project sees them
const ENGINE = (typeof module !== "undefined" && module.exports ? require("../engine/parts.js") : root.PX_PARTS).map((f) => "engine/" + f);
const GAME = [
  // the countries (the game's namespace is made here), sprites, time
  "regions.js", "kits.js", "travellers.js", "sprites.js", "clock.js", "land.js", "folk.js", "beasts.js", "homes.js", "massif.js", "towns.js", "landscape.js", "ecology.js", "rhythm.js", "world.js",
  // what lives and happens in it
  "audio.js", "ground.js", "life.js", "events.js", "props.js", "settings.js", "fartown.js",
  "catalog-sky.js", "catalog-life.js", "catalog-places.js", "catalog-moments.js", "catalog-story.js", "catalog-beats.js", "catalog-sea.js", "catalog-customs.js", "motion.js",
  "about.js", "forgeart.js", "curtain.js", "vistas.js", "vistasim.js", "alive.js", "wonders.js",
  // water, the land beyond the near trees
  "lakes.js", "terrain.js",
  // the frame (the stage filled with this world: engine.js), the window and the game
  "engine.js", "ui.js", "game.js",
];
const PARTS = ENGINE.concat(GAME.map((f) => "src/" + f));
PARTS.ENGINE = ENGINE; PARTS.GAME = PARTS.slice(ENGINE.length);
if (typeof module !== "undefined" && module.exports) module.exports = PARTS;
else root.PW_PARTS = PARTS;
})(typeof self !== "undefined" ? self : this);
