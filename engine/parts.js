/* The pixel engine: the one list of its scripts, in the order they load (ENGINE.md decision 6: they read and write only PX,
 * px.js). Every project on the engine takes this list - its own parts.js puts it first, as "engine/<file>" (the project's
 * engine/ is a link to this folder, so every project has the engine as it is now). A new engine script goes here and
 * nowhere else. builder.js is the workers' (importScripts), not listed: a project's worker loads it last.
 *   require("engine/parts.js") -> the list;  in a page: self.PX_PARTS */
(function (root) {
"use strict";
const ENGINE = [
  // the namespace and the project's declarations, the drawing kit (noise, the Layer, generators), the camera
  "px.js", "gen.js", "camera.js",
  // the sky's light, the climate's model, the particles, the buildings' kit, the air near the road
  "atmosphere.js", "sky.js", "clouds.js", "climate.js", "fx.js", "arch.js", "air.js", "fluid.js", "wind.js",
  // the facings, the one light, the one land
  "normals.js", "lighting.js", "heightfield.js",
  // what things are made of (read by the chip's light), the picture on the graphics chip: the G-buffer, the WebGL2 context, light, shadow, reflection, shafts, falling water
  "materials.js", "gbuffer.js", "emit.js", "solid.js", "gl2d.js", "chiplight.js", "gbgl.js", "gpass.js", "shadow.js", "light.js", "reflect.js", "shafts.js", "falls.js", "landmesh.js",
  // water that answers: the wave field under ponds, streams, puddles and open water (P4: the engine's)
  "water.js",
  // things in the world as entities with components, hand-made art brought in, animation, collision, scripts and hot reload, levels, the editor, pixel UI and text, input, grid and turns, saving; the frame: streaming the pieces, drawing the layers, the
  // G-buffer and the passes over it; a project extends it
  "entities.js", "art.js", "anim.js", "collide.js", "script.js", "level.js", "editor.js", "pxui.js", "input.js", "grid.js", "agents.js", "save.js", "stage.js",
  // how they change (heat and matter), quality by the frame's time, the free camera
  "reactions.js", "flow.js", "lavalake.js", "quality.js", "camera3d.js",
];
if (typeof module !== "undefined" && module.exports) module.exports = ENGINE;
else root.PX_PARTS = ENGINE;
})(typeof self !== "undefined" ? self : this);
