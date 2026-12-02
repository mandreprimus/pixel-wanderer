/* Pixel Wanderer: its background builder - the engine's builder (builder.js) with this world's land: terrain chunks
 * (regions.js buildLayer, given to the engine as its build), the sky, cloud shapes and the sheets of cloud are built here,
 * off the page's thread, the way the Python program used a process pool. */
// the engine's (px.js first: its namespace; arch: buildings in the terrain too; normals: for the lighting), then the game's,
// then the builder's jobs
importScripts("px.js", "gen.js", "materials.js", "camera.js", "sky.js", "climate.js", "arch.js", "normals.js", "lighting.js", "heightfield.js", "regions.js", "clock.js", "land.js", "builder.js");   // (clock.js: the moons' faces, for the sky)
