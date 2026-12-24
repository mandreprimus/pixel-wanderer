/* The engine's builder (a worker): the jobs a stage (stage.js) sends off the page's thread - a piece of a layer (the
 * project's own builder: px.js setup build), a piece's base for a direction of the light (lighting.js ruleBase), a
 * sprite's relief (normals.js), the sky (sky.js renderSky), a cloud and a sheet of cloud (clouds.js cloudForm,
 * renderSheet). A project's worker script imports the engine's scripts, its own that build its pieces, and this last:
 *   importScripts("px.js", "gen.js", ..., <the project's>, "builder.js")   (Pixel Wanderer: worker.js). */
PX.MAKERS = PX.MAKERS || {};   // (the project's own pictures, by name: each a function giving a picture's arrays, asked for by the job "make")
onmessage = (e) => {
  const { id, job, args } = e.data;
  try {
    let out, transfer = [];
    if (job === "base") {                                // a piece of land's base for the light's direction (lighting.js ruleBase: its rules and passes), for the chip to light
      const [w, h, rgba, nrm, P, rule, post, rform, rq, rq2] = args, b = PX.ruleBase(w, h, rgba, nrm, P, rule, post, rform, rq, rq2);
      const d = b === rgba ? new Uint8ClampedArray(rgba) : b, tone = b.tone || null; postMessage({ id, out: d, tone }, tone ? [d.buffer, tone.buffer] : [d.buffer]); return;
    }
    if (job === "chunk") {
      out = PX.BUILD(...args);
      if (out && out.rgba) { out.nrmPacked = PX.normalsPacked(out, true, args[2] !== "ground"); if (out.rule && out.nrec) {   // the ruled pixels' place in their shape at full precision (the rules' thresholds are sharp; 8 bits tipped pixels)
        const n = out.w * out.h, f = new Int16Array(n * 2); for (let i = 0; i < n; i++) if (out.rule[i] && (out.rule[i] !== 8 || out.leaf?.[i]) && out.rule[i] !== 9) { f[i * 2] = out.nrec[i * 2] * 32000; f[i * 2 + 1] = out.nrec[i * 2 + 1] * 32000; } out.rform = f; }
      delete out.modelZ; delete out.nrm; delete out.mat; delete out.nrec; delete out.nhas; }   // the gloss rides in the normal map   // every piece of land gets a normal map, built here off the page
      // (the relief, normals.js reliefOf: every piece but the ground's, whose depth by row is true and whose facings carry no bumps)
      if (out && out.rgba && PX.LAND_LAYERS.includes(args[2])) out.line = PX.landLine(out);   // its land's line in the one heightfield (heightfield.js)
      if (out && out.standers) for (const st of out.standers) st.nrmPacked = PX.normalsPacked(st, false, true);   // each standing thing's facings, as a sprite's
      transfer = out && out.rgba ? [out.rgba.buffer, out.emit.buffer, out.nrmPacked.buffer] : [];
      if (out.cyc) transfer.push(out.cyc.buffer);
      if (out.occ) transfer.push(out.occ.buffer);
    } else if (job === "relief") {                      // a sprite's relief (normals.js reliefOf), from its packed facings: the z bytes back
      const [w, h, rgba, nrm] = args, N = w * h, n = new Float32Array(N * 3), z = new Uint8Array(N);
      for (let i = 0; i < N; i++) { const nx = nrm[i * 4] / 255 * 2 - 1, ny = nrm[i * 4 + 1] / 255 * 2 - 1; n[i * 3] = nx; n[i * 3 + 1] = ny; n[i * 3 + 2] = PX.nzOf(nx, ny); }
      const r = PX.reliefOf({ w, h, rgba }, n); for (let i = 0; i < N; i++) z[i] = Math.max(0, Math.min(255, Math.round(128 + 2 * r[i])));
      out = z; transfer = [z.buffer];
    } else if (job === "make") {                        // a picture of the project's own, by its maker's name (PX.MAKERS)
      const [maker, ...rest] = args; out = PX.MAKERS[maker](...rest);
    } else if (job === "sky") {
      out = PX.renderSky(...args);
      transfer = [out.buffer];
    } else if (job === "curtain") {                     // the northern lights as they hang now (sky.js curtain)
      out = PX.curtain(...args); transfer = [out.buffer];
    } else if (job === "cloud") {
      out = PX.cloudForm(...args);
      transfer = [out.t.buffer, out.g.buffer, out.a.buffer];
    } else if (job === "compose") {                     // a great cloud for the sky as it stands (clouds.js composeCloud), and its picture
      out = PX.composeCloud(args[0]); out.m = PX.cloudForm(out.day, out.seed, out.size, args[1]);
      transfer = [out.m.t.buffer, out.m.g.buffer, out.m.a.buffer];
    } else if (job === "sheet") {                       // a sheet of cloud as the screen sees it now (sky.js renderSheet)
      out = PX.renderSheet(...args);
      transfer = [out.buffer];
    }
    postMessage({ id, out }, transfer);
  } catch (err) {
    postMessage({ id, err: String((err && err.stack) || err) });
  }
};
