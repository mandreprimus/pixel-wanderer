/* The vistas alive (events exciting, surprising and delighting, a town's
 * hustle and bustle, and both out of simulation - water that falls across a simulated 3D surface, lava with heat,
 * glow and viscosity that flows down a 3D surface and lights it). What a view's scene (vistas.js compose) asks for is
 * run here, each frame, by the engine's own simulations:
 *   - townsfolk (engine agents.js): every card's paths - its streets, quays, bridges, lanes, the terraces' stair - one
 *     network; people with homes and a day (up at dawn, the market in the morning, about their errands, home at dusk,
 *     abed at night; a watchman going his round with a lantern), walking at 1.2-1.5 m/s at the card's own scale, carts
 *     slower; an alarm (an eruption, a lightning strike near) sends them running;
 *   - birds (agents.js Flock): boids over the subject in their range, scattering from what threatens them (the crater
 *     in eruption, the lightning), carried by the wind, gone to roost at night and in a storm;
 *   - what flows (engine flow.js): the subject's own surface (its pixels at their true places, the picture's relief)
 *     with the scene's sources on it - the crater's lava, the lava fall's lip, the falls' lip, the stream at the top of the
 *     terraces - run on to where it would be before it comes into view, then live; drawn from its state each frame (lava
 *     by its heat: the blackbody colour where it is hot, its crust dark, the glow in the cracks, each hot block a light on
 *     the slope; water as falling streaks carried at its own speed, standing water level and mirroring, ice in the frost;
 *     the steam where they meet);
 *   - coupling (step 4): the moments are states of these, not drawings - an eruption raises the crater's supply (the
 *     ash it puts into the air was already the air's: climate.js), a surge the lava fall's; the rain swells the falls and
 *     the terraces' stream (the ground's wetness: life.js), a frost freezes still water, the wind carries the birds.
 *   PW.vistaSim.start(e, E)            once, when the view is composed (vistas.js vista.init)
 *   PW.vistaSim.frame(e, E, LS, m)     each frame, after the cards; m: { live (the moment's id, or null), k (0..1 through it), d (the camera's offset) } */
(function (G) {
"use strict";
const PW = G.PW, PX = G.PX;
const { W, hash01 } = PW;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const w0 = (F) => F.w;
const CLOTHES = [[150, 60, 50], [60, 80, 120], [200, 170, 90], [90, 110, 70], [230, 224, 210]];
// a townsman's day (hours): asleep, about at dawn, the market in the morning, errands, home at dusk; a share keep later hours
const DAY = (late, quay) => [[late ? 23 : 21, quay ? 5 : 6, "sleep"], quay ? [5, 8, { go: "quay", then: "work", stay: 80 }] : [6, 8, "wander"], [8, 11, { go: "market", then: "work", stay: 50 }], [11, 17, "wander"], [17, late ? 23 : 21, { go: "market", then: "wander", stay: 20 }]];   // (quay: down to the boats at first light - the catch, the moorings - then to the market with it)
const WATCH = [[0, 24, { route: ["end", "market", "end"], stay: 6 }]];

/* A flock kept on a holder (an event, a scene) by key: boids (engine agents.js Flock) about a home that the caller moves,
 * fleeing points, settling to a perch; stepped once a frame. Returns the flock (its birds: x, y, vx, vy, ph). */
PW.flockOn = function (holder, key, n, home, oo, E, ctx = {}) { const st = holder.flocks || (holder.flocks = {}); let f = st[key];
  if (!f) f = st[key] = new PX.Flock(n, Object.assign({ x: home[0] + (oo.from || 0), y: home[1] + (oo.fromY || 0), rx: 40, ry: 10, speed: 10, seed: 4600 + n }, oo));
  f.o.x = home[0]; f.o.y = home[1]; if (oo.rx) f.o.rx = oo.rx;
  f.step((E.dtLast ?? 1 / 30), Object.assign({ wind: (x) => E.life ? E.life.driftAt(x, oo.p ?? .3) : 0 }, ctx)); return f; };
const FIRE = PX.matId("flame"), CRUST = PX.matId("stone");
/* The crust of a flow: a smooth field across it (u) and along its parcels (v), whose middle value runs in seams between plates. */
const plates = (u, v) => { const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, x = a * a * (3 - 2 * a), y = b * b * (3 - 2 * b), q = (m, n) => hash01(m * 57 + n * 131, 77); return (q(i, j) * (1 - x) + q(i + 1, j) * x) * (1 - y) + (q(i, j + 1) * (1 - x) + q(i + 1, j + 1) * x) * y; };
PW.vistaSim = {
  budget: 6,   // ms a frame for running a new flow on to where it would be (a tool's shot: all at once)
  /* what it is doing, for the tools */
  /* (a tool's: the lamps' light that arrived at a place, read back from the chip - gpass ACC) */
  accAt(E, x, y) { try { const P = E.gpass, gl = P.gl, GS = P.GS || [1, 1]; gl.bindFramebuffer(gl.FRAMEBUFFER, P.fbAcc);
      const f = P.accF, buf = f ? new Float32Array(4) : new Uint8Array(4); gl.readPixels(Math.round(x * GS[0]), Math.round(y * GS[1]), 1, 1, gl.RGBA, f ? gl.FLOAT : gl.UNSIGNED_BYTE, buf);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); return Array.from(buf).map((v) => +v.toFixed(3)); } catch (err) { return String(err.message || err); } },
  accMax(E) { try { const P = E.gpass, gl = P.gl, w = P.GW, h = P.GH, f = P.accF; gl.bindFramebuffer(gl.FRAMEBUFFER, P.fbAcc);
      const buf = f ? new Float32Array(w * h * 4) : new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, f ? gl.FLOAT : gl.UNSIGNED_BYTE, buf); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      let m = 0, at = -1, n = 0; for (let i = 0; i < w * h; i++) { const v = buf[i * 4] + buf[i * 4 + 1]; if (v > 0) n++; if (v > m) { m = v; at = i; } } return [+m.toFixed(3), at % w, Math.floor(at / w), n, w, h]; } catch (err) { return String(err.message || err); } },
  /* the town's and the water's life, for the tools: agents by kind and state, the quay's nodes, the boats, the lying cards */
  life(e) { const S = e && e.sim; if (!S) return null; const by = {};
    for (const cr of S.crowds) for (const a of cr.C.agents) { const k = a.kind + ":" + (a.hidden ? "hidden" : a.state); by[k] = (by[k] || 0) + 1; }
    return { agents: by, quay: S.crowds.reduce((s, cr) => s + cr.C.G.tagged("quay").length, 0), lamping: S.crowds.some((cr) => cr.lamping),
      boats: (e.scene.life.boats || []).map((b) => b.ag ? `${b.ag.x.toFixed(1)}@${b.ag.v.toFixed(2)}` : "-").join(" "),
      flat: (e.scene.cards || []).filter((c) => c.flat != null).map((c) => c.id + ":" + c.flat).join(" ") }; },
  state(e, E) { const S = e && e.sim; if (!S) return null; const fl0 = S.flows[0], L0 = E && E.lamps && (E.lamps.list || []).find((l) => l.R > 20);
    return { accMax: E ? this.accMax(E) : null, acc: L0 ? [Math.round(L0.x), Math.round(L0.y), this.accAt(E, L0.x, PW.H - 1 - L0.y), this.accAt(E, L0.x + 10, PW.H - 1 - L0.y), this.accAt(E, L0.x + 12, L0.y), this.accAt(E, L0.x - 12, L0.y + 6)] : null, lamps: E && E.lamps && E.lamps.note ? E.lamps.note() + " | far " + (E.lamps.list || []).filter((l) => l.R > 20).map((l) => Math.round(l.R) + "m@" + Math.round(l.x) + "," + Math.round(l.y)).slice(0, 4).join(" ") : null, crowds: S.crowds.map((c) => c.C.agents.length + " (" + c.C.agents.filter((a) => !a.hidden).length + " about)"), flock: S.flock ? S.flock.F.birds.length : 0,
    lake: S.lake && S.lake.L ? `${S.lake.L.P.length} plates ${S.lake.ms.toFixed(2)} ms (field ${S.lake.fms.toFixed(2)})` : null, flows: S.flows.map((f) => f.F ? `${f.spec.kind} ${f.ready ? "live" : "warming"} t${Math.round(f.F.t)} wet ${f.cells ? f.cells.length : 0}` : `${f.spec.kind} waiting ${f.wait || 0}`) }; },
  start(e, E) {
    const sc = e.scene, S = e.sim = { crowds: [], flock: null, flows: [], t: 0 };
    // townsfolk: one network a card, from all its paths
    const byCard = new Map(); for (const wk of sc.life.walk || []) { if (!byCard.has(wk.card)) byCard.set(wk.card, []); byCard.get(wk.card).push(wk); }
    let q = 0;
    for (const [card, list] of byCard) { const Gr = new PX.PathGraph(), k = list[0].k || 1; for (const wk of list) Gr.polyline(wk.pts, [], .01);
      Gr.nodes[Gr.hub()].tags.add("market");
      // where the town meets its water: the lowest of its paths (in a side view the water lies below the town), if it has any
      const wet = (sc.life.boats && sc.life.boats.length) || sc.water || sc.life.lake; let quay = false;
      if (wet && Gr.nodes.length > 3) { const ys = Gr.nodes.map((n) => n.y), y0 = Math.min(...ys), y1 = Math.max(...ys);
        if (y1 - y0 > 2) Gr.nodes.forEach((n) => { if (n.y >= y1 - (y1 - y0) * 0.15) { n.tags.add("quay"); quay = true; } }); }
      const C = new PX.Crowd(Gr, { seed: (e.seed + 977 * ++q) >>> 0, sepR: Math.max(1.2, 0.8 * k) }), n = list.reduce((s, wk) => s + (wk.n || 3), 0) * 2, carts = Math.max(...list.map((wk) => wk.carts || 0));
      for (let i = 0; i < n; i++) { const cart = hash01(i, 71 + q) < carts; C.add({ kind: cart ? "cart" : "person", speed: (cart ? 0.8 : 1.2 + 0.3 * hash01(i, 72 + q)) * k, schedule: DAY(hash01(i, 75 + q) < 0.25, quay && hash01(i, 76 + q) < 0.3), col: CLOTHES[Math.floor(hash01(i, 74 + q) * 5)] }); }
      if (n >= 6) C.add({ kind: "watch", speed: 1.1 * k, schedule: WATCH, col: [70, 66, 80] });   // (the night's one about: a watchman with his lantern)
      // the lamplighter: abed but in the half-light, when he goes his round with his pole - its flame lit at dusk, the
      // lamps coming up as he goes; at dawn the round again to snuff them (the lamps' level is still the town's one
      // level, not lamp by lamp: engine material 254)
      const lamper = n >= 6 ? C.add({ kind: "lamplighter", speed: 1.0 * k, schedule: [[0, 24, "sleep"]], col: [56, 52, 60] }) : null;
      S.crowds.push({ card, C, k, lamper }); }
    // the birds over the subject: a flock in their range
    const b = sc.life.birds; if (b) S.flock = { b, F: new PX.Flock(Math.max(3, b.n), { x: 0, y: 0, rx: b.rx, ry: b.ry, speed: 3 + b.rx * 0.06, sep: 3, view: 14, seed: e.seed }) };
    for (const spec of sc.life.flows || []) S.flows.push({ spec, F: null, srcs: [] });
    if (sc.life.lake) S.lake = { spec: sc.life.lake, L: null };
  },
  frame(e, E, LS, m) {
    const S = e.sim; if (!S) return; const w = E.world, g = E.g, sc = e.scene, dt = (E.dtLast ?? 1 / 30), hour = w.hour ? w.hour() : 12;
    const Tair = (PW.tempAt ? PW.tempAt(w.region, w.now, w.seed) : 12) + 273.15, wet = E.life ? E.life.wet : 0;
    const lit = (c, p) => { const P = PW.lightParams(LS, PW.CAM.lens.hazeOf(LS, p), false); return `rgb(${c.map((v, i) => Math.round(clamp(v * P.m[i] + P.z[i], 0, 255)))})`; };
    S.t += dt;
    const flowDeadline = performance.now() + PW.vistaSim.budget;
    // ---- what flows
    for (const fl of S.flows) { const sp = fl.spec, c = sp.card; if (c.x == null || c.later) continue;
      if (!fl.F) {   // made once its picture's relief is in (a few frames after it is first drawn), or after a while without it
        fl.wait = (fl.wait || 0) + 1; if (!c.a.nrmV && fl.wait < 90) continue;
        const [u0, v0, u1, v1] = sp.win || [0, 0, c.w, c.h];
        const Sf = PX.surfaceOf(c.a, { x0: c.x, y0: c.y, par: c.p, win: [u0, v0, u1, v1], cell: sp.cell, seed: e.seed, depth: c.a.deep || null }); fl.F = new PX.FlowGrid(Sf); fl.u0 = u0; fl.v0 = v0; fl.cx = Sf.cx; fl.cy = Sf.cy;
        if (sp.still) fl.F.fillStill();
        fl.srcs = sp.src.map(([u, v]) => fl.F.source(clamp(Math.floor((u - u0) / Sf.cx), 0, Sf.w - 1), clamp(Math.floor((v - v0) / Sf.cy), 0, Sf.h - 1), 0, sp.kind, sp.T));
        fl.steep = new Uint8Array(fl.F.N); for (let i = 0; i < fl.F.N; i++) { const L = fl.F.L[i * 8 + 1], n = fl.F.to[i * 8 + 1]; fl.steep[i] = n === -2 || fl.F.fallP[i * 8 + 1] || (n >= 0 && (Sf.Y[i] - Sf.Y[n]) / L > (sp.kind === "lava" ? 0.9 : 0.6)) ? 1 : 0; } }
      const F = fl.F, env = { Tair };
      // the supply now: the scene's rate, by its moment and the weather
      const rate = sp.rate({ live: m.live, k: m.k, wet, Tair }); for (const s of fl.srcs) s.rate = rate / fl.srcs.length;
      if (!fl.ready) { fl.ready = F.catchUp(sp.spin ?? 600, Math.max(0, flowDeadline - performance.now()), env); if (!fl.ready) continue; }   // (run on to where it would be by the time it is seen)
      F.step(dt, env); fl.cells = F.visible;
      this.drawFlow(E, g, LS, fl, c, lit);
      // its light: each hot block of the flow a light on what is round it - the rock it runs over, the smoke over it, the
      // water below (gpass lamps: by distance and facing), as the glow of a lava flow fills the air round it at night
      // (sized where it stands, light.js l.far: its reach in metres the flow's own - a lava flow's glow reaches a hundred metres
      // up the rock round it, where a lantern's reaches four)
      // (at the flow's own surface as the G-buffer has it - the card's pace brought nearer by that pixel's relief, and a few
      // px more, so it shines on the rock round it from in front, not from behind the card)
      // (its reach at least the span of the block it stands for: shorter, each block's glow in the air stood apart, a grid of dots in fog)
      const NP = c.a.nrmPacked, FC = PX.CAM.F, reachM = Math.max(30, 1.3 * 10 * Math.max(fl.cx, fl.cy) * (PX.CAM.lens ? PX.CAM.lens.size(c.p) : 1));
      for (const [i, j, P, T] of F.lights(10, 6)) { const u = Math.round(fl.u0 + (i + 0.5) * fl.cx), v = Math.round(fl.v0 + (j + 0.5) * fl.cy), rel = (NP && !c.a.deep ? (NP[(v * c.w + u) * 4 + 2] - 128) / 2 : 0) + 20;   /* (in the hot air over it, where its glow hangs: lit from there, the rock round it is not shut off by its own swell) */
        const l = [c.x + u, c.y + v, PX.blackbody(T).map((q) => q / 255), reachM, clamp(P / 1e7, 0.2, 2) * (PW.lavaK || 1)]; l.far = true; l.ext = 5 * Math.max(fl.cx, fl.cy); l.z = (c.a.deep && c.a.deep[v * c.w + u] ? PX.CAM.par(c.a.deep[v * c.w + u]) : c.p) / Math.max(0.25, 1 - rel / FC); l.set = [0, 0, -1, 0]; E.light(l); }   /* (set in nothing: it shines every way, not out of the surface as a window does - gpass VS_PL) */
      // where lava runs off its card's foot into a lava lake: it pours in there (an upwelling of new lava: lavalake.js)
      if (sp.kind === "lava" && S.lake && F.outs.length) { const lc = S.lake.spec.card; for (let q = 0; q < F.outs.length; q += 3) if (F.outs[q+2] === 2) (S.lake.pours ||= []).push([c.x + fl.u0 + ((F.outs[q] % w0(F)) + 0.5) * fl.cx - lc.x, F.outs[q+1]]); }
      // where lava runs off its card's foot into the scene's water: steam (lava meeting water)
      if (sp.kind === "lava" && sc.water && !S.lake && dt > 0) {
        // Open water absorbs the outlet's sensible heat. Place the plume
        // at the heat-weighted centre and scale by kg of vapour per second.
        let heat = 0, moment = 0;
        for (let i = 0; i < F.outHeat.length; i++) {
          heat += F.outHeat[i];
          moment += F.outHeat[i] * (F.outs[3*i] % w0(F));
        }
        if (heat > 0) {
          const u = moment / heat, rate = heat / (2.6e6 * dt);
          E.chimneySmoke([[c.x + fl.u0 + u * fl.cx, c.y + c.h - 2, 3, Math.round(u)]], 0, LS, .7 * rate / (1 + rate), "steam");
        }
      }
      if (F.steam.length) { const [i, j] = F.steam[Math.floor(hash01(Math.floor(S.t * 3), 5) * F.steam.length)]; E.chimneySmoke([[c.x + fl.u0 + i * fl.cx, c.y + fl.v0 + j * fl.cy, 2, i]], 0, LS, 0.6, "steam"); } }
    // ---- a lava lake: its crust's plates drifting from where it wells up, the core in the cracks (engine lavalake.js)
    if (S.lake) { const t0 = performance.now(); this.lakeFrame(E, g, LS, S.lake, dt, lit); S.lake.ms = 0.9 * (S.lake.ms || 0) + 0.1 * (performance.now() - t0); }
    // ---- falls: their lips handed to the engine's falling water each frame (falls.js), drawn over the cards they leave
    if (sc.life.lips && E.falls) { for (const lp of sc.life.lips) { const c = lp.card; if (c.x == null) continue; E.falls.add(c.x + lp.x, c.y + lp.y, lp.w, lp.len, c.p, { lip:lp, foot: 1, wide: !!lp.wide, spray: sc.sprayLight }); } E.falls.draw(LS); }
    // ---- townsfolk
    const alarmAt = m.at || E.fx?.pulseAt || null;   // (an eruption's crater, a lightning strike: what scatters the birds and sends the townsfolk running)
    for (const cr of S.crowds) { const c = cr.card; if (c.x == null) continue; const C = cr.C;
      if (alarmAt && !cr.alarmed) { C.alarm(alarmAt[0] - c.x, alarmAt[1] - c.y, 400, 25); cr.alarmed = true; } if (!alarmAt) cr.alarmed = false;
      if (cr.lamper) { const half = E.lampOn > 0 && E.lampOn < 0.85, was = cr.lamping; cr.lamping = half;   // (out lighting them as the lamps come on: E.lampOn)
        if (half !== was) { cr.lamper.schedule = [[0, 24, half ? { route: ["end", "market", "end"], stay: 3 } : "sleep"]]; cr.lamper.wait = 0; } }
      C.step(dt, { hour }); const hp = Math.max(1, Math.round(1.7 * cr.k)), NP = c.a.nrmPacked;
      for (const a of C.agents) { if (a.hidden) continue; const X = E.snap(c.x + a.x), Y = Math.round(c.y + a.y); if (X < -4 || X > W + 4) continue;
        { const u = Math.round(a.x), v = Math.round(a.y), rel = NP && u >= 0 && u < c.w && v >= 0 && v < c.h ? (NP[(v * c.w + u) * 4 + 2] - 128) / 2 : 0; E.gbPar = c.p / Math.max(0.25, 1 - (rel + 1) / PX.CAM.F); }   // (at the depth of the ground they stand on, as the flows)
        if (a.kind === "cart") { g.fillStyle = lit([110, 80, 56], c.p); g.fillRect(X - (a.facing < 0 ? 0 : Math.max(2, hp)), Y - Math.max(1, hp >> 1), Math.max(2, hp), Math.max(1, hp >> 1)); }
        g.fillStyle = lit(a.col, c.p); g.fillRect(X, Y - hp, 1, hp);
        if (a.kind === "lamplighter") { const ph = Math.max(2, Math.round(hp * 1.6)); g.fillStyle = lit([90, 72, 54], c.p);   // his pole, held up and forward
          for (let q = 1; q <= ph; q++) g.fillRect(X + a.facing * Math.round(q * 0.35), Y - hp + 1 - q, 1, 1);
          if (hour > 12) E.emit(X + a.facing * Math.round(ph * 0.35), Y - hp - ph, 1, 1, [255, 214, 140], 0.9, c.p, "flame"); continue; }   // (its flame at dusk)
        if (hp >= 3) { g.fillStyle = lit([214, 170, 140], c.p); g.fillRect(X, Y - hp, 1, 1); if (a.moving && Math.floor(S.t * 3 + a.x) % 2) { g.fillStyle = lit([60, 50, 46], c.p); g.fillRect(X + a.facing, Y - 1, 1, 1); } }
        if (E.lampOn > 0) E.emit(X + a.facing, Y - Math.max(1, hp - 1), 1, 1, [255, 200, 120], 0.7 * E.lampOn, c.p, "lantern"); } E.gbPar = null; }   // (a lantern each after dark)
    // ---- birds
    const fk = S.flock; if (fk) { const b = fk.b, ax = b.x - m.d * b.p, ay = b.y;
      const rest = LS.night >= .5 || w.weather === "storm";
      const perch = rest ? [0,b.ry] : null;
      fk.F.step(dt, { perch, flee: alarmAt ? [[alarmAt[0] - ax, alarmAt[1] - ay, 160]] : [], wind: x => !rest && E.life ? E.life.driftAt(ax + x, b.p) : 0 });
      g.fillStyle = lit([52, 48, 56], b.p); E.gbPar = b.p;
      for (const bd of fk.F.birds) { if (rest && Math.hypot(bd.x,bd.y-b.ry)<4) continue; const x = E.snap(ax + bd.x), y = Math.round(ay + bd.y); if (x < -4 || x > W + 4) continue;
        const up = Math.sin(bd.ph) > 0; g.fillRect(x, y, 1, 1); g.fillRect(x - 1, y + (up ? -1 : 0), 1, 1); g.fillRect(x + 1, y + (up ? -1 : 0), 1, 1); } E.gbPar = null; }
  },
  lakeFrame(E, g, LS, lk, dt, lit) { const c = lk.spec.card; if (c.x == null || !c.a || !c.a.rgba) return;
    if (!lk.L) { const A = c.a.rgba, cw = c.w; lk.L = new PX.LavaLake({ w: c.w, h: c.h, mask: (u, v) => A[(v * cw + u) * 4 + 3] >= 128, mpp: PX.CAM.lens ? PX.CAM.lens.size(c.p) : 1, squash: 0.2, seed: lk.spec.seed || 7, ups: lk.spec.ups });
      for (let k = 0; k < 40; k++) lk.L.step(0.25); }   // (a few seconds on: the first plates at the upwellings)
    const L = lk.L;
    if (dt > 0 && lk.pours) {
      for (const [x,v] of lk.pours) L.pour(x,v/dt);
      lk.pours.length = 0;
    }
    L.step(dt);
    const tA = performance.now();
    // (the plates drift under a pixel a frame: their field made every third frame, over the view and a margin, and kept)
    if (!lk.f || (lk.n = (lk.n || 0) + 1) % 3 === 0 || -c.x < lk.f.u0 || W - c.x > lk.f.u1) lk.f = L.field(-c.x - 24, W - c.x + 24);
    const f = lk.f; lk.fms = 0.9 * (lk.fms || 0) + 0.1 * (performance.now() - tA); const eye = 3.5 + 60 * LS.night * LS.night;
    // (the crust's few shades lit once a frame, and the core's colours by every 20 K: not a light's sum for each pixel)
    const shades = [0, 1, 2, 3, 4].map((i) => lit([58, 40, 42].map((y) => y * (0.9 + 0.05 * i)), c.p)), bb = lk.bb || (lk.bb = new Map());
    const col = (T) => { const k = Math.round(T / 20); let b = bb.get(k); if (!b) bb.set(k, b = PX.blackbody(k * 20)); return b; };
    // (drawn in runs along each row - a plate's crust one rect, a seam's glow one emit - not pixel by pixel)
    const X0 = E.snap(c.x + f.u0), NP = c.a.nrmPacked;
    // (into the G-buffer at the depth of its own row, as the card is - vistas.js c.flat: a level surface; drawn without it they
    // stood at the far layer's pace and the fog and lamps met them a long way behind)
    for (let v = 0; v < f.h; v++) { const Y = Math.round(c.y + v); const zRow = c.flat != null && v >= c.flat && PW.flatPar ? PW.flatPar(c, Y) : c.p; let rs = -1, rx = 0, es = null, ex = 0, el = 0;
      const flushR = (x) => { if (rs >= 0) { const u = f.u0 + rx, rel = NP && u >= 0 && u < c.w ? (NP[(v * c.w + u) * 4 + 2] - 128) / 2 : 0; E.gbPar = zRow / Math.max(0.25, 1 - (rel + 0.5) / PX.CAM.F);   // (at the lake's own depth there, its relief and a hair in front, as its bed's pixel)
        g.fillStyle = shades[rs]; g.fillRect(X0 + rx, Y, x - rx, 1); } rs = -1; };
      const flushE = (x) => { if (es) E.emit(X0 + ex, Y, x - ex, 1, es, el, c.p); es = null; };
      for (let x = 0; x <= f.n; x++) { const q = v * f.n + x, X = X0 + x, on = x < f.n && f.plate[q] >= 0 && X >= 0 && X < W;
        const sh = on ? Math.floor(hash01(f.plate[q], 41) * 5) : -1;   // (each plate its own shade of crust: its skin's age and its glass)
        if (sh !== rs) { flushR(x); if (on) { rs = sh; rx = x; } }
        let cl = null, lv = 0; if (on) { const T = f.T[q]; if (T >= 820) { lv = Math.min(1.2, Math.exp(24000 / 1400 - 24000 / T) * eye) * (f.crack[q] ? 0.4 + 0.6 * f.crack[q] : 1); lv = Math.round(lv * 20) / 20; if (lv > 0.06) cl = col(T); } }   // (as a flow's: its visible radiance by Wien's law against the eye's setting)
        if (cl !== es || lv !== el) { flushE(x); if (cl) { es = cl; ex = x; el = lv; } } } }
    E.gbPar = null;
    for (const [u, v, P, T] of L.lights(f, 5)) { const l = [c.x + u, c.y + v - 3, PX.blackbody(T).map((q) => q / 255), Math.max(30, 1.3 * 24 * L.mpp), Math.max(0.2, Math.min(2, P / 2e7)) * (PW.lavaK || 1)]; l.far = true; l.ext = 12; l.z = c.p; l.set = [0, 0, -1, 0]; E.light(l); }
  },
  /* a flow from its state: lava by its heat and crust, water falling in streaks, standing level and mirroring, ice */
  drawFlow(E, g, LS, fl, c, lit) {
    const eye = 3.5 + 60 * LS.night * LS.night;   // (the eye's adaptation: how much a faint glow shows by day and by night)
    const F = fl.F, { w } = F, x0 = c.x + fl.u0, y0 = c.y + fl.v0, t = F.t, cx = fl.cx, cy = fl.cy, ice = lit([222, 234, 246], c.p), pool = lit([132, 168, 186], c.p), wa = lit([206, 222, 234], c.p), wb = lit([246, 250, 252], c.p), crustK = lit([58, 40, 40], c.p).match(/\d+/g).map(Number);
    // (each pixel samples the cells round it, weighted by where it lies between their middles - a cell's flow shown as a
    // smooth field, so a curtain's edges, its crusted streaks and its gaps follow the flow pixel by pixel, not in the cells'
    // squares; a dry cell counts as no depth, so an edge thins out between a wet cell's middle and a dry one's)
    const { d: D, T: TT, Ts: TS, crust: CR, age: AG, h } = F;
    // (each pixel into the G-buffer at the depth of the surface it runs on - its card's pace brought nearer by that pixel's
    // relief, as the card's own pixel is, and a hair in front: at the card's flat pace it lay behind its own rock, and the
    // chip, keeping the nearest, and the processor, keeping the last, disagreed; at the far layer's it stood a long way back)
    const NP = c.a.nrmPacked, FC = PX.CAM.F, zAt = (pu, pv) => { const uu = fl.u0 + pu, vv = fl.v0 + pv, rel = NP && uu >= 0 && uu < c.w && vv >= 0 && vv < c.h ? (NP[(vv * c.w + uu) * 4 + 2] - 128) / 2 : 0; return c.p / Math.max(0.25, 1 - (rel + 0.5) / FC); };   // (at its card's depth in the G-buffer: it was the far layer's)
    // (what is molten is one picture of its own, made again a few times a second - it creeps - and laid on the ground it runs over, each pixel as far off as that ground)
    let pic = null; if (fl.spec.kind === "lava") { const pw = w * cx, ph = h * cy; pic = fl.pic;
      if (!pic) { const cv = document.createElement("canvas"); cv.width = pw; cv.height = ph; const img = cv.getContext("2d").createImageData(pw, ph); pic = fl.pic = { w: pw, h: ph, rgba: img.data, img, cv, one: true, emit: new Uint8Array(pw * ph), mid: new Uint8Array(pw * ph), nrmPacked: new Uint8Array(pw * ph * 4).fill(128), at: -1 }; cv.gsrc = pic;
        if (c.a.deep) { const Z = new Float32Array(pw * ph); for (let v = 0; v < ph; v++) for (let u = 0; u < pw; u++) Z[v * pw + u] = c.a.deep[(fl.v0 + v) * c.w + fl.u0 + u] * 0.999; PX.farBytes(pic, Z); } }
      if (t - pic.at < 0.2 && t >= pic.at) { this.layFlow(E, g, fl, c, x0, y0); return; }
      pic.at = t; pic.rgba.fill(0); pic.spans = null; }
    for (const i of fl.cells) { if (D[i] < 0.004) continue; const u = i % w, v = (i - u) / w, k = F.k[i], steep = fl.steep[i];
      for (let py = 0; py < cy; py++) for (let px = 0; px < cx; px++) { const pu = u * cx + px, pv = v * cy + py, X = E.snap(x0 + pu), Y = Math.round(y0 + pv); if (!pic && (X < 0 || X >= W)) continue;
        const fu = (px + 0.5) / cx - 0.5, fv = (py + 0.5) / cy - 0.5, iu = fu < 0 ? -1 : 0, iv = fv < 0 ? -1 : 0, au = fu - iu, av = fv - iv;
        let d = 0, wd = 0, in_ = 0, Tc = 0, Tsk = 0, cr = 0, ag = 0;
        for (let q = 0; q < 4; q++) { const uu = u + iu + (q & 1), vv = v + iv + (q >> 1), wq = ((q & 1) ? au : 1 - au) * ((q >> 1) ? av : 1 - av); if (wq <= 0) continue;
          const j = uu >= 0 && uu < w && vv >= 0 && vv < h ? vv * w + uu : -1; if (j < 0 || F.k[j] !== k || D[j] <= 0) continue;
          in_ += wq; d += wq * D[j]; const m = wq * D[j]; wd += m; Tc += m * TT[j]; Tsk += m * TS[j]; cr += m * CR[j]; ag += m * AG[j]; }
        if (wd <= 0) continue; Tc /= wd; Tsk /= wd; cr /= wd; ag /= wd; if (!pic) E.gbPar = zAt(pu, pv);
        if (steep) d *= 0.55 + 0.9 * hash01(pu, 57);   // (a curtain is strands: each pixel's column carries more or less of it - its edges ragged down their length)
        if (k === 2) { if (d < 0.004 || in_ < 0.5) continue;   // (a corner of a cell with nothing round it is not in the flow: its edge is round)
            // (its surface's heat is what shows: the skin, dark once crusted; through the cracks, the core's)
          // (how bright it shows: its visible radiance by Wien's law, exp(-hc / lambda k T) at 600 nm, against the light the eye
          // is set for - by day only the freshest lava and the cracks into the core outshine the sunlit rock round them; by
          // night, the eye opened, the whole flow shows red)
          // (falling, it is drawn out into strands, thick and thin by turns down their length, carried down at the flow's own
          // speed: the thin ones lose their heat soonest, and the thinnest tear and let the rock show; on a slope the skin breaks in plates, and the fire shows in the seams between: laid out across the flow and
          // along it by when each parcel left the vent, so they ride down with it, stretched where it runs and crowded where it slows; the thicker the crust, the finer the seams)
          const open = steep ? clamp(1.7 * (0.6 * plates(pu / 1.9, (t - ag) / 9) + 0.4 * plates(pu / 5 + 40, (t - ag) / 17)) - 0.3 - 0.5 * cr, 0, 1) : Math.abs(plates(pu / 4.5, (t - ag) / 32) - 0.5) < 0.30 * (1 - cr) ** 1.4 + 0.035 ? 1 : 0;
          if (steep && open < 0.06) continue; const hotT = Math.max(steep ? 0 : Tsk, Tc - (steep ? 40 : 100)), cold = steep ? Math.min(Tsk, Tc - 380) : Tsk, T = cold + (hotT - cold) * open ** 0.7;
          // (past what the eye is set for it does not stop at one colour: it burns through from red to orange to yellow, ever more slowly)
          const lq = Math.exp(24000 / 1400 - 24000 / Math.max(600, T)) * eye, lv = lq < 1 ? lq : Math.min(1.7, 1 + 0.3 * Math.log(lq));
          const q = (pv * pic.w + pu) * 4, o = q >> 2, hot = PX.blackbody(T), shine = lv > 0.06 ? lv : 0; for (let v = 0; v < 3; v++) pic.rgba[q + v] = Math.min(255, crustK[v] + hot[v] * shine); pic.rgba[q + 3] = 255; pic.nrmPacked[q + 3] = shine > 0.3 ? 255 : 0; pic.mid[o] = shine > 0.3 ? FIRE : CRUST; continue; }
        if (F.ice[i]) { if (d < 0.004) continue; g.fillStyle = ice; g.fillRect(X, Y, 1, 1); continue; }   // (a paddy as drawn is the water standing in it; frozen, it is ice)
        if (steep) { if (d < 0.01) continue; const ph = (t - ag) * 1.4 + hash01(pu, 31) * 0.6; g.fillStyle = (ph - Math.floor(ph)) < 0.3 ? wb : wa; g.fillRect(X, Y, 1, 1); continue; }   // (falling: streaks carried down at its own speed - a parcel's phase is when it left the lip)
        if (d < 0.03 || F.S.still[i]) continue; E.gbFace = "water"; g.fillStyle = pool; g.fillRect(X, Y, 1, 1); E.gbFace = null; } }   // (standing: level, its mirror the G-buffer's)
    E.gbPar = null;
    if (pic) { pic.cv.getContext("2d").putImageData(pic.img, 0, 0); pic.nrmV = (pic.nrmV || 0) + 1; this.layFlow(E, g, fl, c, x0, y0); }
  },
  layFlow(E, g, fl, c, x0, y0) { E.gbPar = c.p; g.drawImage(fl.pic.cv, E.snap(x0), Math.round(y0)); E.gbPar = null; },
};
})(typeof self !== "undefined" ? self : this);
