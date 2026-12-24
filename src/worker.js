/* Pixel Wanderer: its background builder - the engine's builder (builder.js) with this world's land: terrain chunks
 * (regions.js buildLayer, given to the engine as its build), the sky, cloud shapes and the sheets of cloud are built here,
 * off the page's thread, the way the Python program used a process pool. */
// the engine's (px.js first: its namespace; arch: buildings in the terrain too; normals: for the lighting), then the game's,
// then the builder's jobs
importScripts("../engine/px.js", "../engine/gen.js", "../engine/materials.js", "../engine/camera.js", "../engine/atmosphere.js", "../engine/sky.js", "../engine/clouds.js", "../engine/climate.js", "../engine/arch.js", "../engine/normals.js", "../engine/lighting.js", "../engine/heightfield.js", "../engine/emit.js", "../engine/solid.js", "../engine/landmesh.js", "regions.js", "kits.js", "clock.js", "land.js", "folk.js", "beasts.js", "homes.js", "massif.js", "towns.js", "landscape.js", "props.js", "alive.js", "settings.js", "fartown.js", "../engine/builder.js");   // (clock.js: the moons' faces, for the sky)
