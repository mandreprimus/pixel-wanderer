/* Reactions: what materials do to each other and what the world does to them ("ice turns to water over
 * a certain temperature, wood touching fire catches fire, glass shatters if force exceeds a value, fabric flaps, metal
 * stands still"). ENGINE.md "Reactions".
 *
 * One set of rules over the material table (materials.js), never a rule for a thing: heat flows from hot to cold by each
 * material's conductivity and heat capacity; past its melting, boiling or burning point a material becomes what its
 * properties name (melted, frozen, boiled, condensed, burnt); what burns stays hot, lights the air above it and leaves
 * what it leaves; what is struck harder than it can take (breaks, m/s) becomes its shards; light things rise and heavy
 * ones fall through what is lighter (powders pile, liquids spread, gases rise - the hotter the lighter); the wind bends
 * each thing as a beam of its stiffness and thickness, leans what hangs by its weight, flaps what cannot hold its shape. A pair of materials can also be given a reaction of their own
 * (Noita's reaction table: two cells in, two out, a chance a second - rust on wet metal), for what heat alone does not say.
 * As in Noita (Petri Purho, "Exploring the Tech and Design of Noita", GDC 2019) the world is cells, each a material, and
 * a reaction is a cell changing what it is made of.
 *
 *   new PX.MatterGrid(w, h, { cell: 0.1 m, ambient: 288 K, pace: 60 })   cells of material ids and temperatures
 *     .set(x, y, material, T?) / .get(x, y) -> id / .temp(x, y) / .fill(x0, y0, x1, y1, material, T?) / .heat(x, y, T)
 *     .step(dt)          heat, burning, changes of state, pair reactions, movement (y down; row 0 the top)
 *     .rgba(out?)        the cells' colours (their material's, a glow by their heat, what burns flickering) for a picture
 *     .count(material)   how many cells are made of it (tools, checks)
 *     .events            what happened this step: [{ x, y, from, to, why }] (melted, froze, boiled, condensed, ignited,
 *                        burnt, reacted) - a game listens here (a door of ice melts: open it)
 *   pace: how many times faster heat moves than in the world (heat crosses a metre of stone in days; a game wants seconds).
 *   PX.defineReaction(a, b, { to: [a2, b2], chance (a second), heat (K added) })
 *   PX.windResponse(material, length m, wind m/s, thickness?) -> { lean, hang, flutter }   from its stiffness, density, thickness
 *   PX.windBend(material, wind, gust 0..1, t s, phase, length) -> { bend, flap }   its top's offset now, a metre of height
 * Entities (entities.js): the "matter" component { material, temp, mass } takes heat from the scene's grid (S.matter) or
 * its air (S.ambient), changes as a cell does, burns (lighting the world: a light component while it burns), and breaks
 * into shards (bodies) when its body (collide.js) strikes at its material's breaks speed; on(event, e) is told each.
 * The "sway" component { material, height, thickness? } gives a thing's offset in the wind (e.comps.sway.dx, metres at
 * its top) from its material and size. */
(function (G) {
"use strict";
const PX = G.PX;
const FLAME_T = 1300, OXY = new Set(["air", "smoke", "steam"]);   // (what a fire burns at; what a burning cell may breathe and flame into)
/* A flame's heat into the fuel it touches: about 30 kW/m2 (a wood fire's flux on the next surface; the ignition literature's
 * 10-50), into the skin of the neighbour (its first centimetre: a fire lights a surface, not the whole of a cell) - so fire
 * spreads at a flame's pace, not at conduction's through 10 cm of wood. */
const FLUX = 30000, SKIN = 0.01;

/* ---- pair reactions (Noita's table): a, b in; to [a2, b2] out, chance a second, heat K added to both */
const PAIRS = new Map();
PX.defineReaction = function (a, b, o) { const A = PX.matId(a), B = PX.matId(b), to = o.to.map((n) => (n == null ? null : PX.matId(n)));
  PAIRS.set(A * 64 + B, { to, chance: o.chance ?? 1, heat: o.heat || 0 }); if (A !== B) PAIRS.set(B * 64 + A, { to: [to[1], to[0]], chance: o.chance ?? 1, heat: o.heat || 0 }); };

/* each material's numbers the simulation reads, by id, made again when the table changes (materials.js version) */
let P = null, PV = -1;
function props() {
  if (P && PV === PX.materialsVersion()) return P;
  const L = PX.materials(), id = (n) => (n == null ? -1 : PX.matId(n));
  P = L.map((m) => ({ id: m.id, name: m.name, state: m.state, rho: m.density, k: m.conductivity, cap: Math.max(1, m.density * m.heatCapacity),
    T0: m.temperature, melts: m.melts, boils: m.boils, ignites: m.ignites, melted: id(m.melted), frozen: id(m.frozen), boiled: id(m.boiled),
    condensed: id(m.condensed), burnt: id(m.burnt), burnTime: m.burnTime, flame: m.name === "flame", col: m.colour || [128, 128, 128], op: m.opacity }));
  PV = PX.materialsVersion(); return P;
}
PX.matterProps = (k) => props()[PX.matId(k)];
/* what a material at temperature T becomes by its own points (-1: stays), and why */
function changeOf(p, T) {
  if (p.state === "solid" || p.state === "powder") { if (p.melts != null && T > p.melts + 0.5 && p.melted >= 0) return [p.melted, "melted"]; }
  else if (p.state === "liquid") { if (p.boils != null && T > p.boils + 0.5 && p.boiled >= 0) return [p.boiled, "boiled"];
    if (p.melts != null && T < p.melts - 0.5 && p.frozen >= 0) return [p.frozen, "froze"]; }
  else if (p.state === "gas") { if (p.boils != null && T < p.boils - 0.5 && p.condensed >= 0) return [p.condensed, "condensed"]; }
  return null;
}
PX.changeOf = (k, T) => { const c = changeOf(PX.matterProps(k), T); return c ? { to: PX.materials()[c[0]].name, why: c[1] } : null; };

class MatterGrid {
  constructor(w, h, o = {}) {
    this.w = w; this.h = h; this.cell = o.cell || 0.1; this.ambient = o.ambient ?? 288; this.pace = o.pace ?? 60; this.edge = o.edge ?? true;   // edge: the border holds the ambient air
    const n = w * h; this.m = new Uint8Array(n).fill(PX.matId("air")); this.T = new Float32Array(n).fill(this.ambient);
    this.fuel = new Float32Array(n); this.moved = new Uint8Array(n); this.events = []; this.t = 0; this.rng = new PX.Rng(o.seed || 7); this.flip = 0;
  }
  i(x, y) { return y * this.w + x; }
  in(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  get(x, y) { return this.in(x, y) ? this.m[this.i(x, y)] : -1; }
  temp(x, y) { return this.T[this.i(x, y)]; }
  set(x, y, mat, T) { if (!this.in(x, y)) return; const j = this.i(x, y), id = PX.matId(mat), p = props()[id]; this.m[j] = id; this.T[j] = T ?? (p.state === "gas" && p.name === "air" ? this.ambient : p.T0); this.fuel[j] = p.flame ? p.burnTime : 0; }
  fill(x0, y0, x1, y1, mat, T) { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.set(x, y, mat, T); }
  heat(x, y, T) { if (this.in(x, y)) { const j = this.i(x, y); this.T[j] = Math.max(this.T[j], T); } }
  count(mat) { const id = PX.matId(mat); let n = 0; for (const v of this.m) if (v === id) n++; return n; }
  become(j, to, why) { const from = this.m[j]; if (from === to) return; const p = props()[to]; this.m[j] = to; this.fuel[j] = p.flame ? p.burnTime : 0;
    if (why === "reacted" && p.state === "gas" && p.T0 > this.T[j]) this.T[j] = p.T0;   // (a gas a reaction gives off is born at its own heat: steam off lava)
    this.events.push({ x: j % this.w, y: (j / this.w) | 0, from: PX.materials()[from].name, to: PX.materials()[to].name, why }); }

  step(dt) {
    const Pp = props(); this.events = []; this.t += dt;
    this.conduct(dt * this.pace, Pp);
    this.burn(dt, Pp); this.changes(Pp); this.pairs(dt, Pp); this.move(Pp);
  }
  /* heat by conduction between neighbours (k the harmonic mean of the two: the poorer conductor sets the flow), and in a
   * fluid by convection too (mixing: a liquid forty times its conduction, a gas four - a gas's own movement, below, carries the rest). Each pair of neighbours is
   * brought toward their shared temperature by the exact share a time h gives two bodies of those capacities,
   * 1 - exp(-G h (1/Ca + 1/Cb)) - stable at any pace (a step by the flow alone overshoots where a cell holds little heat,
   * as air does). The air is also the world's: each gas cell drawn toward the ambient air as the wider air mixes in
   * (breathe, a second of the world's time) - what keeps a room warm round a block of ice. */
  conduct(h, Pp) {
    const { w, h: H, m, T } = this, c2 = this.cell * this.cell, kOf = (p) => p.k * (p.state === "liquid" ? 40 : p.state === "gas" ? 4 : 1), br = 1 - Math.exp(-h * (this.breathe ?? 0.5)), AIR = PX.matId("air");
    // (where a gas meets a surface the flow is the air's convection at it, about 10 W/m2 K still air on a wall - the
    // engineers' natural-convection figure - not the gas's own conduction)
    const pair = (a, b) => { const A = Pp[m[a]], B = Pp[m[b]], ka = kOf(A), kb = kOf(B), gs = (A.state === "gas") !== (B.state === "gas");
      const G = gs ? Math.min(10 * this.cell, 2 * (A.state === "gas" ? kb : ka)) : 2 * ka * kb / (ka + kb || 1); if (!G) return;
      const Ca = A.cap * c2, Cb = B.cap * c2, f = 1 - Math.exp(-G * h * (1 / Ca + 1 / Cb)), Tm = (Ca * T[a] + Cb * T[b]) / (Ca + Cb);
      T[a] += (Tm - T[a]) * f; T[b] += (Tm - T[b]) * f; };
    const flip = this.flip;   // (the order turned each step, so heat does not run faster one way)
    for (let y = 0; y < H; y++) for (let xi = 0; xi < w; xi++) { const x = flip ? w - 1 - xi : xi, j = y * w + x; if (x + 1 < w) pair(j, j + 1); if (y + 1 < H) pair(j, j + w); }
    for (let j = 0; j < w * H; j++) if (m[j] === AIR) T[j] += (this.ambient - T[j]) * br;   // (the open air only: steam and smoke carry their own heat up)
    if (this.edge) for (let x = 0; x < w; x++) for (const y of [0, H - 1]) { const j = y * w + x; if (OXY.has(Pp[m[j]].name)) T[j] = this.ambient; }
  }
  /* burning: a cell with fuel left burns at the fire's heat and flames into the air beside it; past its ignition point,
   * with air touching it, a cell catches; spent, it becomes what it leaves */
  burn(dt, Pp) {
    const { w, h, m, T, fuel } = this, r = this.rng;
    for (let j = 0; j < w * h; j++) { const p = Pp[m[j]];
      if (fuel[j] > 0) { fuel[j] -= dt; T[j] = Math.max(T[j], FLAME_T);
        if (fuel[j] <= 0) { this.become(j, p.burnt >= 0 ? p.burnt : PX.matId("air"), "burnt"); continue; }
        { const x = j % w, y = (j / w) | 0, hh = dt * this.pace;   // its heat into the skin of what can burn beside it
          for (const [a, b] of [[x, y - 1], [x - 1, y], [x + 1, y], [x, y + 1]]) { if (!this.in(a, b)) continue; const q = b * w + a, pq = Pp[m[q]];
            if (pq.ignites != null && fuel[q] <= 0) T[q] = Math.min(FLAME_T, T[q] + FLUX * this.cell * hh / (pq.cap * this.cell * SKIN)); } }
        if (!p.flame && r.random() < dt * 6) { const x = j % w, y = (j / w) | 0, nb = [[x, y - 1], [x - 1, y], [x + 1, y], [x, y + 1]].filter(([a, b]) => this.in(a, b) && OXY.has(Pp[m[b * w + a]].name));
          if (nb.length) { const [a, b] = nb[0][1] < y ? nb[0] : nb[(r.random() * nb.length) | 0], q = b * w + a; this.become(q, PX.matId("flame"), "flamed"); T[q] = FLAME_T; } }
        continue; }
      if (p.ignites != null && T[j] >= p.ignites) { const x = j % w, y = (j / w) | 0;
        if ([[x, y - 1], [x - 1, y], [x + 1, y], [x, y + 1]].some(([a, b]) => this.in(a, b) && OXY.has(Pp[m[b * w + a]].name))) { fuel[j] = p.burnTime; this.events.push({ x, y, from: p.name, to: p.name, why: "ignited" }); } } }
  }
  changes(Pp) { for (let j = 0; j < this.m.length; j++) { if (this.fuel[j] > 0) continue; const c = changeOf(Pp[this.m[j]], this.T[j]); if (c) this.become(j, c[0], c[1]); } }
  pairs(dt, Pp) {
    if (!PAIRS.size) return; const { w, h, m, T } = this, r = this.rng;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const j = y * w + x;
      for (const q of [x + 1 < w ? j + 1 : -1, y + 1 < h ? j + w : -1]) { if (q < 0) continue; const R = PAIRS.get(m[j] * 64 + m[q]); if (!R || r.random() >= R.chance * dt) continue;
        if (R.to[0] != null) this.become(j, R.to[0], "reacted"); if (R.to[1] != null) this.become(q, R.to[1], "reacted"); T[j] += R.heat; T[q] += R.heat; } }
  }
  /* movement, falling-sand style: what is not solid sinks through what is lighter than it (a gas's density by its heat:
   * hot air rises); a powder slides off a pile, a liquid spreads along. Each cell moves once a step. */
  move(Pp) {
    const { w, h, m, T, fuel } = this, mv = this.moved; mv.fill(0); this.flip ^= 1;
    const rho = (j) => { const p = Pp[m[j]]; return p.state === "gas" ? p.rho * 288 / Math.max(50, T[j]) : p.rho; };
    const swap = (a, b) => { const tm = m[a], tt = T[a], tf = fuel[a]; m[a] = m[b]; T[a] = T[b]; fuel[a] = fuel[b]; m[b] = tm; T[b] = tt; fuel[b] = tf; mv[a] = mv[b] = 1; };
    const free = (j) => Pp[m[j]].state !== "solid";
    for (let y = h - 1; y >= 0; y--) for (let xi = 0; xi < w; xi++) { const x = this.flip ? xi : w - 1 - xi, j = y * w + x; if (mv[j]) continue;
      const p = Pp[m[j]]; if (p.state === "solid") continue;
      const tryTo = (a, b) => { if (!this.in(a, b)) return false; const q = b * w + a; if (!free(q) || mv[q] && !(Pp[m[q]].state === "gas" && p.state !== "gas")) return false;   // (a falling thing may take a gas's place though the gas has moved this step)
        if (b > y ? rho(q) < rho(j) : b < y ? rho(q) > rho(j) : rho(q) < rho(j)) { swap(j, q); return true; } return false; };
      const side = this.flip ? 1 : -1;
      if (p.state === "gas") { const up = (a, b) => this.in(a, b) && Pp[m[b * w + a]].state === "gas" && tryTo(a, b);   // (a gas rises only through gas: what is heavier falls through it on its own turn)
        up(x, y - 1) || up(x + side, y - 1) || up(x - side, y - 1) || (this.rng.random() < 0.3 && (up(x + side, y) || up(x - side, y))); continue; }
      if (tryTo(x, y + 1) || tryTo(x + side, y + 1) || tryTo(x - side, y + 1)) continue;
      if (p.state === "liquid") tryTo(x + side, y) || tryTo(x - side, y);
    }
  }
  /* the cells' colours: their material's own; hot things glowing by their heat (materials.js blackbody); a burning cell
   * flickering between its colour and the flame's */
  rgba(out = new Uint8ClampedArray(this.w * this.h * 4)) {
    const Pp = props(), r = this.rng;
    for (let j = 0; j < this.m.length; j++) { const p = Pp[this.m[j]], T = this.T[j], o = j * 4; let c = p.col, a = p.op ?? 1;
      if (this.fuel[j] > 0 && !p.flame) c = r.random() < 0.4 ? [255, 150, 50] : c;
      if (T > 800) { const k = Math.min(1, (T - 800) / 900), b = PX.blackbody(T); c = c.map((v, i) => v + (b[i] - v) * k); a = Math.max(a, k); }
      out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = Math.round(a * 255); }
    return out;
  }
}
PX.MatterGrid = MatterGrid;

/* ---- the wind on a thing, from what it is made of: no number of the wind's own ("more basic than a wind
 * specific variable"). A thing L metres long of a material (its stiffness E, density, and the usual thickness t of a piece
 * of it, or its own) in a wind of v m/s, whose pressure is q = 1/2 rho_air v^2 Cd:
 *   standing (a stem, a pole, a blade): a beam fixed at its foot, loaded along its length - its tip moves
 *     q L^4 / (8 E I) with I = t^3 / 12 a metre of width, so lean = 1.5 q L^3 / (E t^3) of its length (capped: it lies down);
 *   hung (washing, a lantern, a sign): it leans until the wind's push meets its weight - tan(angle) = q / (density t g);
 *   flap: what cannot hold its own shape against the wind (lean far past 1: a leaf on its stalk, grass, cloth, paper)
 *     flaps - flutter 0..1 by how far past.
 * A steel pole: lean 1e-5, still. A reed: a few tenths, a sway. A cloth: flaps. */
const RHO_AIR = 1.2, CD = 1.2, GRAV = 9.81;
PX.windResponse = function (mat, length = 1, wind = 10, thick = null) {
  const M = PX.material(PX.matId(mat)), t = thick ?? M.thickness ?? 0.01, E = M.stiffness ?? 1e9, q = 0.5 * RHO_AIR * wind * wind * CD;
  const lean = 1.5 * q * length * length * length / (E * t * t * t), hang = q / Math.max(1e-6, M.density * t * GRAV);
  const flutter = Math.max(0, Math.min(1, Math.log10(Math.max(1, lean) / 20) / 2));   // (from 20 times its length - a leaf - to 2000 - cloth)
  return { lean: Math.min(1, lean), raw: lean, hang: Math.atan(hang) / (Math.PI / 2), flutter };
};
/* The natural sway of a standing thing L metres tall (a stem, a blade, a pole) in Hz: the first mode of a beam fixed at its
 * foot, f = (1.875^2 / 2 pi) sqrt(E I / (m L^4)), a metre of width: I = t^3 / 12, m = density t - so
 * f = 0.5596 (t / L^2) sqrt(E / (12 density)). Grass 0.5 m tall: ~0.5 Hz; a reed 1.5 m: ~0.3 Hz; a steel pole: tens of Hz
 * (still). (Cereal stems measure 0.5-1.5 Hz: de Langre 2008.) With it the material's damping (materials.js). */
PX.swayFreq = function (mat, length = null, thick = null) {
  const M = PX.material(PX.matId(mat)); length = length ?? M.height ?? 1; const t = thick ?? M.thickness ?? 0.01, E = M.stiffness ?? 1e9, rho = Math.max(1, M.density ?? 1000);
  return { f: 0.5596 * t / (length * length) * Math.sqrt(E / (12 * rho)), damping: M.damping ?? 0.03 };
};
/* A thing hung or flying in the wind - a flag, a pennant, washing, bunting, a lantern on its hook, a kite's tail, a
 * kerchief - as one law, from what it is made of and the wind where it is (v m/s along the road, +: toward screen right):
 * it hangs from its pin as a pendulum of its length (omega^2 = g / L), pushed toward the angle where the wind's pressure
 * meets its weight (windResponse hang), the air damping it the more the harder it blows; what cannot hold its shape flaps,
 * as far as windResponse's flutter says, at the rate a flag does - Strouhal's St = f L / U ~ 0.2 over its length - so it
 * flaps faster in a stronger wind and lies still in a calm. st: its own state, kept with it ({} to start).
 * Returns st with lean (the share of its length blown out sideways, -1..1), flap (0..1) and ph (the flap's phase, rad). */
PX.windOn = function (st, mat, len, v, dt, thick = null) {
  dt = Math.min(0.1, Math.max(0, dt || 0)); len = Math.max(0.05, len);
  const r = PX.windResponse(mat, len, Math.abs(v), thick), aim = Math.sign(v) * r.hang * Math.PI / 2, om2 = GRAV / len;
  const c = 2 * (PX.material(PX.matId(mat)).damping ?? 0.03) * Math.sqrt(om2) + 0.15 * Math.abs(v) / len;
  if (st.th == null) { st.th = aim; st.w = 0; st.ph = 0; }
  for (let q = 0, n = Math.ceil(dt / 0.02); q < n; q++) { const h = dt / n; st.w += (-om2 * Math.sin(st.th - aim) - c * st.w) * h; st.th += st.w * h; }
  st.ph = (st.ph + 2 * Math.PI * 0.2 * Math.abs(v) / len * dt) % (2 * Math.PI);
  st.lean = Math.max(-1, Math.min(1, Math.sin(st.th))); st.flap = r.flutter * Math.min(1, Math.abs(v) / 3);
  return st;
};
/* How fast a bit of a material falls through still air, m/s (its terminal speed): a grain or drop d metres across
 * (shape "grain": a sphere) or a flake or leaf of thickness d (shape "flake": a flat plate falling face-on). The drag's
 * quadratic law, sqrt(2 m g / (rho_air Cd A)), or Stokes' law for the smallest (v = rho g d^2 / 18 mu), whichever is
 * slower: a leaf ~1.4, a petal ~0.8, a snowflake ~1, a raindrop several, a drop of spray 0.3, fine dust a few cm/s. */
PX.settleSpeed = function (mat, d, shape = "grain") {
  const rho = PX.material(PX.matId(mat)).density ?? 1000, mPerA = shape === "flake" ? rho * d : rho * d * 2 / 3, cd = shape === "flake" ? 1.2 : 0.47;
  const quad = Math.sqrt(2 * mPerA * GRAV / (RHO_AIR * cd)), stokes = shape === "flake" ? Infinity : rho * GRAV * d * d / (18 * 1.8e-5);
  return Math.min(quad, stokes);
};
/* How much a material bends over in a wind, 0..1 (a stem's lean at its own height in a fresh breeze, 8 m/s, less what
 * cannot hold its shape and flaps instead): grass and reeds 1, stone, earth, wood 0, cloth and paper ~0 (they flap). What
 * lies on the ground leans with a gust over it by this much; at the height a piece of it grows to, materials.js height) (the chip's lean pass, gpass.js lean). */
PX.bendOf = function (mat) {
  const M = PX.material(PX.matId(mat)); if (M.state && M.state !== "solid") return 0;
  const r = PX.windResponse(M.id, M.height ?? 0.5, 8); return Math.max(0, Math.min(1, (r.lean * (1 - r.flutter) - 0.05) * 1.5));
};
/* How far a thing's top moves in the wind now (metres a metre of its height), bending and flapping: windBend(material,
 * wind m/s, gust 0..1, t seconds, phase). */
PX.windBend = function (mat, wind, gust = 0.3, t = 0, phase = 0, length = 1, thick = null) {
  const r = PX.windResponse(mat, length, Math.abs(wind), thick); if (r.lean < 1e-4) return { bend: 0, flap: 0 };
  const sw = 2 * Math.PI * Math.min(3, PX.swayFreq(mat, length, thick).f), bend = r.lean * (1 - 0.6 * r.flutter) * 0.5 * (0.8 + 0.4 * gust * Math.sin(t * sw + phase));   // (swaying at its own natural rate)
  const flap = r.lean * r.flutter * 0.25 * (0.5 + gust) * (Math.sin(t * (6 + 0.2 * Math.abs(wind)) + phase) * 0.7 + Math.sin(t * 13.7 + phase * 1.7) * 0.3);
  return { bend, flap };
};
PX.defineComponent && PX.defineComponent("sway", { system: "simulate", defaults: { material: null, height: 1, thickness: null, dx: 0, phase: 0 },
  update(c, e, dt, S) { const mat = c.material ?? (e.comps.matter && e.comps.matter.material); if (mat == null) return; const W = S.wind || { speed: 0, gust: 0 };
    c.t = (c.t || 0) + dt; const b = PX.windBend(mat, Math.abs(W.speed), W.gust ?? 0.3, c.t, c.phase || e.id, c.height, c.thickness); c.dx = Math.sign(W.speed || 1) * (b.bend + b.flap) * c.height; } });

/* ---- entities of a material: heat from the grid or the air, changes, burning, breaking */
PX.defineComponent && PX.defineComponent("matter", { system: "simulate", defaults: { material: "stone", temp: null, mass: 1, burning: 0, couple: 25 },
  update(c, e, dt, S) {
    const p = props()[PX.matId(c.material)], tell = (ev, o) => { if (c.on) c.on(ev, e, o); (c.events || (c.events = [])).push(ev); };
    if (c.temp == null) c.temp = p.T0;
    // the air (or the grid's cell) round it: heat across its surface, slower the more of it there is
    const G = S.matter, gx = G ? Math.floor(e.pos[0] / G.cell) : 0, gy = G ? G.h - 1 - Math.floor(e.pos[1] / G.cell) : 0, inG = G && G.in(gx, gy);
    const Ta = inG ? G.temp(gx, gy) : S.ambient ?? 288, pace = G ? G.pace : S.pace ?? 60, C = Math.max(1, c.mass * (p.cap / Math.max(1, p.rho)));
    const k = 1 - Math.exp(-dt * pace * c.couple * Math.pow(c.mass, 2 / 3) / C); c.temp += (Ta - c.temp) * k;
    if (inG && c.burning > 0) G.heat(gx, gy, FLAME_T);                                   // (what burns heats what is round it)
    // burning: past its ignition point it catches, burns at the fire's heat (a light of the world while it does), and is left as what it leaves
    if (c.burning > 0) { c.burning -= dt; c.temp = Math.max(c.temp, FLAME_T);
      if (c.burning <= 0) { const to = p.burnt >= 0 ? PX.materials()[p.burnt].name : null; tell("burnt", { to }); if (e.comps.light && e.comps.light._fire) e.remove ? e.remove("light") : (e.comps.light.on = false);
        if (to) c.material = to; else { e.destroy(); return; } } return; }
    if (p.ignites != null && c.temp >= p.ignites) { c.burning = p.burnTime * Math.max(1, Math.cbrt(c.mass)); tell("ignited");
      if (!e.comps.light) { e.add("light", { col: PX.lightCol("flame"), reach: 1.5, strength: 1, on: true }); e.comps.light._fire = true; } return; }
    const ch = changeOf(p, c.temp); if (ch) { const to = PX.materials()[ch[0]].name; tell(ch[1], { from: c.material, to }); c.material = to;
      if (e.comps.body) e.comps.body.material = to; }
    // breaking: struck at its material's breaks speed or harder (collide.js body: hitSpeed, the hardest strike this step)
    const b = e.comps.body, M = PX.material(PX.matId(c.material));
    if (b && M.breaks != null && (b.hitSpeed || 0) >= M.breaks && M.shards) { const n = Math.max(3, Math.min(8, Math.round(4 * Math.cbrt(c.mass))));
      tell("broke", { into: M.shards, pieces: n });
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, v = b.hitSpeed * 0.3, s = b.size.map((q) => q / 2);
        const sh = S.create(M.shards, { pos: [e.pos[0] + Math.cos(a) * s[0] * 0.5, e.pos[1] + s[1] * 0.5, e.pos[2]] });
        sh.add("body", { size: s, vel: [Math.cos(a) * v, Math.abs(Math.sin(a)) * v + 1, Math.sin(a * 3) * v * 0.3], material: M.shards });
        sh.add("matter", { material: M.shards, temp: c.temp, mass: c.mass / n }); }
      e.destroy(); return; }
    if (b) b.hitSpeed = 0;
  } });

/* the library's own pair reactions - what heat alone does not say */
PX.defineReaction("water", "lava", { to: ["steam", "stone"], chance: 8 });   // (a skin of rock at once, steam bursting off: faster than conduction would)
PX.defineReaction("water", "metal", { to: ["water", "rust"], chance: 0.002 });   // (rust, slowly, where metal stays wet)
PX.defineReaction("flame", "water", { to: ["steam", "water"], chance: 20 });   // (water puts out the fire beside it)
})(typeof self !== "undefined" ? self : this);
