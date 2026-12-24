/* The land as one receding surface. The camera only moves sideways, so a point of the land never changes its row on the
 * screen: it slides across at its own pace (camera.js: pace = D0 / distance). A piece of the land is therefore a picture
 * whose rows are RINGS - lines of the land at one distance each, far to near - and whose columns are places along the
 * road, about one a pixel at that ring's pace; with it goes the screen row of every point (its height through the lens).
 * The chip draws it as a mesh, far to near, so a rise hides what lies behind it, and each pixel takes one texel whole:
 * the marks are made once, in the world, and never blend, crawl or swim.
 *
 * A piece is lit, shaded and streamed as every other piece is (stage.js chipPiece, request): the light never knows it is
 * a mesh. What stands on the land (trees, houses) are the piece's standers, each at its own ring, drawn between the
 * strips of land behind and before it.
 *
 *   project's side: PX.setup({ landBands: [[pace far, pace near], ..., { rows: Y }] }), far band first, the nearest by the row its first ring is
 *     (its rings are the picture's own rows from there to the eye, so all that is worked out a row at a time - feet, wind, water - lies on it exactly), and builder pieces named
 *     "land@B" for band B: { w, h: rings, ..., rowOf: Float32Array((COLS + 1) * h), standers: [{ ..., ring }] }
 *   PX.LandMesh(stage).draw(scene, alpha, LS)   the whole land, far to near, and the land left behind (the stage's landBeside) while it is in view, each made with its own side of
 *                                                 their border only (the stage's landSide says which pieces have none of it), drawn strip by strip with the first
 *     .note(rec, st)                               the same strips into the G-buffer (stage.gbChip)
 * Texel i of ring j in piece k stands at U = k CW + i CW / n_j, path pixels along the road, n_j the ring's texels. */
(function (G) {
"use strict";
const PX = G.PX;
const TEX = 256, RINGS = 72, COLS = 32, STEP = 8;      // a piece's texels across at its nearest ring, its rings, its mesh's columns, rings a strip
PX.MESH = { TEX, RINGS, COLS, STEP, bands: [] };
/* A band's numbers: the paces of its rings (even in pace: even in rows on level land), a piece's length along the road,
 * and how many texels each ring has of it. */
PX.landBand = function (b) {
  if (!PX.MESH.bands.length && PX.landBandsGiven) PX.MESH.bands = PX.landBandsGiven.map((v) => v.rows == null ? v.slice() : [v.rows, v.rows + RINGS - 1].map((y) => (y + 0.5 - PX.CAM.GV) / (PX.FEET_Y - PX.CAM.GV)));
  const B = PX.MESH.bands[b]; if (B.p) return B;
  const [p0, p1] = B; B.p = new Float32Array(RINGS); B.n = new Int32Array(RINGS); B.CW = Math.round(TEX / p1);
  for (let j = 0; j < RINGS; j++) { B.n[j] = Math.min(TEX, Math.round(B.CW * (p0 + (p1 - p0) * j / (RINGS - 1)))); B.p[j] = B.n[j] / B.CW; }   // (its pace such that a texel is a pixel, exactly)
  return B;
};
/* How much of its true place between the screen's pixels a thing at pace p is given: all of it far off, where a step is long against how slowly it goes; none by the road, which stays crisp. */
PX.glideAt = (p) => { if (PX.off && PX.off.has("glide")) return 0; const k = Math.max(0, Math.min(1, (0.8 - p) / 0.35)); return k * k * (3 - 2 * k); };
const VS = `#version 300 es
in vec3 a;                                   // column, ring, row (ring j of piece K0 + K begins at K RN[j] + AT[j])
uniform float AT[${RINGS}]; uniform int RN[${RINGS}]; uniform float K; uniform vec4 T; uniform vec2 R; uniform float FY;
out float vj; out float vx; out float vy;
void main() { int j = int(a.y); float x = K * float(RN[j]) + AT[j] + a.x * float(RN[j]) / ${COLS}.0; vj = a.y; vx = x; vy = a.z;
  gl_Position = vec4((x * T.x + T.y) / R.x * 2.0 - 1.0, FY * ((a.z * T.z + T.w) / R.y * 2.0 - 1.0), 0.0, 1.0); }`;
const HEAD = `#version 300 es
precision highp float; precision highp int;
in float vj; in float vx; in float vy;
uniform float RP[${RINGS}], AT[${RINGS}]; uniform int RN[${RINGS}]; uniform float K, CELLS; uniform int K0;
float h2(ivec2 q, int s) { uint n = uint(q.x) * 374761393u + uint(q.y) * 668265263u + uint(s) * 2246822519u; n = (n ^ (n >> 13)) * 1274126177u; return float((n ^ (n >> 16)) & 65535u) / 65535.0; }
/* Which texel of the land's picture a pixel shows: its ring's and its place along it. Where a slope faces the eye one ring is drawn over many rows, and
 * its texels would be pulled into streaks: there each clump of pixels (fixed to the land: a hillside does not rise or sink as it goes by) takes its
 * texel from a little up or down the slope and to one side, so what covers a hill keeps its own size on every face of it. */
ivec2 texel(float vx, out float p) {
  int j = clamp(int(floor(vj + 0.0005)), 0, ${RINGS - 1}); p = RP[j];
  int i = clamp(int(floor((floor(vx * CELLS) + 0.5) / CELLS - K * float(RN[j]) - AT[j])), 0, RN[j] - 1);   // (a pixel on the join of two pieces is whichever drew it)
  float tall = 1.0 / max(0.02, abs(dFdy(vj)) * CELLS);   // (rows to a ring)
  if (tall > 1.5) { int row = int(floor(vy + 0.001)), wx = i + (int(K) + K0) * RN[j]; ivec2 c = ivec2((wx + ((row >> 1) & 1)) >> 1, row >> 1); float k = min(1.0, (tall - 1.5) / 1.5);
    j = clamp(j + int(floor((h2(c, 1) - 0.5) * 5.0 * k + 0.5)), 0, ${RINGS - 1}); i = clamp(i + int(floor((h2(c, 2) - 0.5) * min(9.0, tall * 1.6) * k + 0.5)), 0, RN[j] - 1); }
  return ivec2(i, j);
}
`;
const FS = HEAD + `uniform highp sampler2D PIC; uniform ivec2 PO; uniform float AL, GL[${RINGS}]; out vec4 o;
/* (a ring moves by whole steps of the screen's grid; what is left over - GL, in steps - is each pixel shared with the one beside it) */
void main() { float p, g = GL[clamp(int(floor(vj + 0.0005)), 0, ${RINGS - 1})]; o = texelFetch(PIC, texel(vx, p) + PO, 0); if (g != 0.0) { vec4 n = texelFetch(PIC, texel(vx - sign(g) / CELLS, p) + PO, 0); if (n.a > 0.0 && o.a > 0.0) o = mix(o, n, abs(g)); } o *= AL; if (o.a == 0.0) discard; }`;
const FSG = HEAD + `uniform highp sampler2D PIC, NRM, BASE, AUX; uniform ivec2 PO, SO; uniform float ST, OFF[${RINGS}]; uniform vec4 LEVEL;   // LEVEL: the row the level ground vanishes at, its pace a row, the pace it begins at, its stage
${PX.SNOW_GLSL}
layout(location = 0) out vec4 oN; layout(location = 1) out vec4 oC; layout(location = 2) out vec4 oZ; layout(location = 3) out vec4 oA;
void main() { float p; ivec2 t = texel(vx, p); vec4 c = texelFetch(PIC, t + PO, 0), x = texelFetch(AUX, t + SO, 0), n = texelFetch(NRM, t + SO, 0); if (c.a < 0.5) discard;
  oN = vec4(n.rg, 128.0 / 255.0, n.a); oC = c; float row = floor(vy + 0.001), lp = (row + 0.5 - LEVEL.x) * LEVEL.y; bool level = p >= LEVEL.z && abs(p - lp) < 0.01;   // (the level ground by the road, at its row's own pace: what lies, leans, wets and mirrors asks for it)
  oZ = vec4(level ? lp : p, level ? LEVEL.w : ST, level ? row : -1.0, floor(x.g * 255.0 + 0.5) + OFF[clamp(int(floor(vj + 0.0005)), 0, ${RINGS - 1})]); oA = vec4(snowedLand(texelFetch(BASE, t + SO, 0).rgb, n, int(x.a * 255.0 + 0.5), x.b, 0.0), x.a); }`;
const U = { PIC: 0, NRM: 1, BASE: 2, AUX: 3 };

/* What a standing thing covers, by the screen's rows CELL at a time (a thing never changes its row): how far across anything of it reaches, and the
 * runs where every pixel of them is solid. Worked out from its picture the first time it comes into view. */
const CELL = 2, SPARE = 150, SLACK = 1, SWING = 10, RELIT = 16;                  // a cell's side, px; a box's spare pixels; how far the camera goes before what is seen is worked out again, px; how far a bough swings; things lit again a frame
function coverOf(t) {
  if (t.cover !== undefined) return t.cover; if (!t.rgba || t.y !== Math.round(t.y)) return (t.cover = null);
  const { w, h, y, rgba } = t, r0 = Math.max(0, Math.floor(y / CELL)), r1 = Math.min(Math.ceil(PX.H / CELL), Math.ceil((y + h) / CELL)), rows = [];
  for (let r = r0; r < r1; r++) { const v0 = r * CELL - y, runs = []; let from = w, to = 0, at = -1;
    for (let i = 0; i <= w; i++) { let solid = i < w;
      if (i < w) for (let v = v0; v < v0 + CELL; v++) { const a = v >= 0 && v < h ? rgba[(v * w + i) * 4 + 3] : v + y >= PX.H ? 255 : 0; if (a) { if (i < from) from = i; if (i >= to) to = i + 1; } if (a !== 255) solid = false; }
      if (solid) { if (at < 0) at = i; } else if (at >= 0) { if (i - at > 4) runs.push(at, i); at = -1; } }
    rows.push([from, to, runs]); }
  return (t.cover = { r0, rows, lo: Math.min(...rows.map((q) => q[0])), hi: Math.max(...rows.map((q) => q[1])) });   // (lo, hi: its whole reach)
}
/* The boxes, in its own pixels and one below another, where a thing whose left is at x shows past what covers the screen so far (M, nx cells a row); null: nowhere.
 * Each no wider than what is drawn of it there: the air round a tree costs the chip as much as its leaves. Rows are joined in one box as long as that paints little for nothing (SPARE px: about
 * what one picture more costs the processor). pad: how far its parts may lie from their place - a bough's swing, a step between two pixels, the camera's slack. */
function boxesOf(t, x, M, nx, slack, pad) {
  const { r0, rows } = t.cover, out = []; let box = null;                              // box: [left, top, right, bottom] in its pixels, the right and bottom ones outside it; own: the pixels of it wanted
  for (let k = 0; k < rows.length; k++) { const [from, to] = rows[k]; if (to <= from) continue; const o = (r0 + k) * nx;
    let a = Math.max(0, Math.floor((x + from - pad) / CELL)), b = Math.min(nx - 1, Math.floor((x + to + pad) / CELL));
    while (a <= b && M[o + a]) a++; if (a > b) continue; while (M[o + b]) b--; b++;
    const l = Math.max(from, Math.floor(a * CELL - x - slack) - 1), r = Math.min(to, Math.ceil(b * CELL - x + slack) + 1); if (r <= l) continue;
    const u = Math.max(0, (r0 + k) * CELL - t.y), v = Math.min(t.h, (r0 + k + 1) * CELL - t.y), bl = box ? Math.min(box[0], l) : l, br = box ? Math.max(box[2], r) : r;
    if (box && (br - bl) * (v - box[1]) - box.own - (r - l) * (v - u) <= SPARE) { box[0] = bl; box[2] = br; box[3] = v; box.own += (r - l) * (v - u); }
    else { out.push(box = [l, u, r, v]); box.own = (r - l) * (v - u); } }
  return out.length ? out : null;
}
/* What a thing whose left is at x hides, marked on the screen's cells. */
function coverWith(t, x, M, nx, slack) {
  const { r0, rows } = t.cover, inset = 1 + slack;
  for (let k = 0; k < rows.length; k++) { const runs = rows[k][2], o = (r0 + k) * nx;
    for (let n = 0; n < runs.length; n += 2) { const a = Math.max(0, Math.ceil((x + runs[n] + inset) / CELL)), b = Math.min(nx, Math.floor((x + runs[n + 1] - inset) / CELL)); if (b > a) M.fill(1, o + a, o + b); } }
}
class LandMesh {
  constructor(E) {
    this.E = E; this.lit = new Set(); const gl = this.gl = E.g.gl;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const make = (fs) => { const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(pr, 0, "a"); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      const u = {}; for (let i = 0, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i < n; i++) { const k = gl.getActiveUniform(pr, i).name.replace("[0]", ""); u[k] = gl.getUniformLocation(pr, k); }
      gl.useProgram(pr); for (const k in U) if (u[k]) gl.uniform1i(u[k], U[k]); return { pr, u }; };
    this.scr = make(FS); this.gbp = make(FSG); gl.useProgram(E.g.prog);
    // every piece's strips in one order: far rings first, so the nearer land covers
    const idx = new Uint16Array((RINGS - 1) * COLS * 6); let q = 0; const v = (m, j) => j * (COLS + 1) + m;
    for (let j = 0; j < RINGS - 1; j++) for (let m = 0; m < COLS; m++) { idx.set([v(m, j), v(m + 1, j), v(m + 1, j + 1), v(m, j), v(m + 1, j + 1), v(m, j + 1)], q); q += 6; }
    this.ibuf = gl.createBuffer(); gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); gl.bindVertexArray(E.g.vao);
  }
  geo(c) {                                             // a piece's mesh, made once
    if (c.mesh && c.mesh.o === this) return c.mesh; const gl = this.gl, V = new Float32Array(RINGS * (COLS + 1) * 3); let q = 0;
    for (let j = 0; j < RINGS; j++) for (let m = 0; m <= COLS; m++) { V[q++] = m; V[q++] = j; V[q++] = c.rowOf[j * (COLS + 1) + m]; }
    const vao = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, V, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibuf); gl.bindVertexArray(this.E.g.vao);
    return (c.mesh = { o: this, vao, b });
  }
  forget(c) { this.lit.delete(c); if (c.mesh && c.mesh.o === this) { this.gl.deleteVertexArray(c.mesh.vao); this.gl.deleteBuffer(c.mesh.b); c.mesh = null; } }
  tex(unit, t) { if (this.on && this.on[unit] === t) return; if (this.on) this.on[unit] = t; const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
  /* Where each ring of a piece lies on the screen: its first texel's x, on the screen's own grid - a ring moves whole, so nothing drawn on it ever changes against
   * its neighbours. Counted from the piece in view (at.k0), worked out here: along the road these are tens of thousands of pixels, and the chip has not the digits
   * to take one such number from another (it moved the land in steps of four and eight). Piece k's: (k - k0) n_j more. */
  shifts(b) { const B = PX.landBand(b), S = this.E.S, C = this.E.world.camXf + PX.W / 2, at = new Float32Array(RINGS); at.k0 = Math.floor(C / B.CW); at.over = new Float32Array(RINGS); at.off = new Float32Array(RINGS); for (let j = 0; j < RINGS; j++) { const go = this.E.world.camXf * B.p[j] * S, lie = PX.W / 2 * (B.p[j] - 1) * S, dg = Math.round(go) - go, r = Math.round(go) + Math.round(lie), dl = Math.round(lie) - lie;   /* (its scroll and its place each put on the grid on their own, as all that stands on it: stage.js stepped) */  at[j] = at.k0 * B.n[j] - r / S; const gl = PX.glideAt(B.p[j]); at.over[j] = (dg + dl) * gl; at.off[j] = PX.TRUE.pack(at[j] - Math.floor(at[j]) + (dg + dl * gl) / S); } return at; }
  band(P, b, grid, at) { const gl = this.gl; if (P.at !== at) { P.at = at; gl.uniform1fv(P.u.AT, at); if (P.u.GL) gl.uniform1fv(P.u.GL, at.over); if (P.u.OFF) gl.uniform1fv(P.u.OFF, at.off);   /* (off: where each ring truly lies, gbgl.js PX.TRUE) */ gl.uniform1i(P.u.K0, at.k0); } if (P.b === b) return; P.b = b; const B = PX.landBand(b), u = P.u; if (u.RP) gl.uniform1fv(u.RP, B.p); gl.uniform1iv(u.RN, B.n); gl.uniform1f(u.CELLS, grid); }
  /* Whether any of rings j0..j1 comes into view: what lies off the screen is not sent. */
  inView(b, at, k, j0, j1) { const B = PX.landBand(b); for (let j = j0; j <= j1; j++) if ((k - at.k0) * B.n[j] + at[j] < PX.W && (k - at.k0 + 1) * B.n[j] + at[j] > 0) return true; return false; }
  strip(j0, j1) { const gl = this.gl; gl.drawElements(gl.TRIANGLES, (j1 - j0) * COLS * 6, gl.UNSIGNED_SHORT, j0 * COLS * 12); }

  /* ---- the picture. scene [country, land]; alpha; LS the light's state */
  draw(scene, alpha, LS) {
    const E = this.E; if (PX.off && PX.off.has("land")) return;
    const bands = this.made && this.made.scene === scene && alpha >= 1 && !E.drawSpan ? this.made.bands : this.ready(scene, LS, alpha); this.made = null;
    for (const Gs of bands) this.drawBand(Gs, alpha, LS);
    // (a piece gone from view keeps what it is made of, and lets go of its lit pictures: hundreds of trees would lie lit on
    // the chip behind the travelers, for as long as the pieces' cache holds them)
    if ((this.n = (this.n || 0) + 1) % 60 === 0) for (const c of this.lit) if (c.used < E.t - 3) { this.lit.delete(c);
      for (const t of c.standers || []) { E.chip.drop(t.tinted); E.chip.dropSrc(t); t.tinted = null; t.tk = null; } E.chip.drop(c.tinted); E.chip.dropSrc(c); c.tinted = null; c.tk = null; }
  }
  /* The land made ready to draw: its pieces in view, what is seen of all that stands on them, and each lit by the light it now has. Asked before the frame's first stroke (stage.js frame), and
   * kept for draw: a picture lit in the middle of a frame makes the chip put away the whole screen and fetch it back. */
  ready(scene, LS, alpha = 1) {
    const E = this.E; this.made = null; if (PX.off && PX.off.has("land")) return [];
    this.relit = 0; const by = E.landBeside && E.landBeside(), own = PX.landBandsGiven.map((_, b) => this.gather(scene, b, LS)), left = by ? own.map((_, b) => this.gather(by, b, LS)) : [], beside = left.some((G) => G.vis.length), bands = own.map((G, b) => beside ? [left[b], G] : [G]);   // (the country left behind, while any of it is in view)
    this.sight(bands.flatMap((Gs) => Gs.length > 1 ? Gs.flatMap((G) => G.stand).sort((m, n) => m[0].ring - n[0].ring) : Gs[0].stand), alpha >= 1 && !(PX.off && PX.off.has("sight")), beside ? null : scene);
    for (const Gs of bands) { const keys = new Map(); for (const G of Gs) for (const s of G.stand) this.light(s, LS, G.sk, G.sd, keys); }
    this.made = { scene, bands }; return bands;
  }
  /* What of each standing thing is seen (t.show: boxesOf): from the nearest to the farthest, each covers what is solid of it, and what lies wholly behind is not
   * painted at all, the rest only where it shows. A wood is hundreds of crowns one behind another. solid: false while the land fades (all is painted). */
  sight(all, solid, scene) {
    // (kept until the camera has gone SLACK pixels, a thing hidden being hidden by so much and more; what comes into view meanwhile is shown whole)
    const cam = this.E.world.camXf, whole = (t) => { t.show = [[0, 0, t.w, t.h]]; }, fresh = all.filter(([t]) => t.seenBy !== this.pass);
    const keep = solid && this.solid && fresh.length < 12 && Math.abs(cam - this.seenAt) < SLACK;
    if (!keep) { this.seenAt = cam; this.solid = solid; this.pass = (this.pass || 0) + 1; }
    for (const [t] of keep ? fresh : all) { t.seenBy = this.pass; whole(t); }
    if (keep || !solid) return;
    const nx = Math.ceil(PX.W / CELL), M = this.covered || (this.covered = new Uint8Array(nx * Math.ceil(PX.H / CELL))); M.fill(0); if (scene) this.nearer(scene, M, nx);
    for (let q = all.length - 1; q >= 0; q--) { const [t, , x, p] = all[q]; if (!coverOf(t)) continue;
      const slack = SLACK * p; t.show = boxesOf(t, x, M, nx, slack, slack + (t.branch ? SWING : 1)); if (t.show) coverWith(t, x, M, nx, slack); }
  }
  /* What is drawn after the land and stands before all of it hides it as surely: the trees and houses by the road, and what is at the eye. (Their place taken to a pixel or two: SLACK more.) */
  nearer(scene, M, nx) {
    const E = this.E, W = PX.W, CW = 256; if (E.drawSpan || (PX.off && (PX.off.has("ground") || PX.off.has("fg")))) return;
    const has = (name) => { const sx = E.world.camX * PX.PAR[name], out = []; if ((E.layerAlpha(name) ?? 1) < 1) return out; for (let k = Math.floor((sx - W) / CW); k * CW < sx + 2 * W; k++) { const c = E.chunks.get(E.key(scene, E.pieceName(name), k)); if (c && c.rgba) out.push([c, k * CW - sx]); } return out; };
    for (const [c, x] of has("ground")) for (const t of c.standers || []) { if (t.h < 40 || (t.boughs && t.boughs.some((b) => b.wood))) continue; const left = E.groundX(x + t.ax, t.foot) - (t.ax - t.x); if (left < W && left + t.w > 0 && coverOf(t)) coverWith(t, left, M, nx, 2); }
    for (const [c, x] of has("fg")) { c.y ??= 0; if (x < W && x + c.w > 0 && coverOf(c)) coverWith(c, x, M, nx, 2); }
  }
  /* A band's pieces in view, lit; and what stands on them in view, in the order it is painted: [thing, its piece's place, its left on the screen, its pace]. */
  gather(scene, b, LS) {
    const E = this.E, B = PX.landBand(b), cam = E.world.camXf, W = PX.W, lname = "land@" + b, r = E.drawSpan || [0, W], sp = E.drawSpan ? [0, W] : r;
    // the pieces whose farthest ring - the widest look along the road - comes into view
    const U0 = cam + W / 2 - W / 2 / B.p[0], U1 = cam + W / 2 + W / 2 / B.p[0], kA = Math.floor(U0 / B.CW), kB = Math.floor(U1 / B.CW), vis = [];
    const lie = LS.snowLie && LS.snowLie.snow > 0 ? LS.snowLie : null;   // (what lies on the ground lies on the land beyond it: snow, else rime; the road's trodden rows are the near ground's alone)
    const h = [0, 1].map((e) => Math.max(0.01, PX.CAM.lens.hazeOf(LS, B.p[e ? RINGS - 1 : 0]))),   // (never none: the air's own light is reckoned from its near end's)
      tk = E.lightKeyOf(LS, h[1]) + "|" + h[0].toFixed(3) + (lie ? "|sn" + lie.snow + "," + (lie.thaw || 0) : "");
    const CL = E.chipL || (E.chipL = {}); let CP = CL[lname + "|P"];
    if (!CP || CP.tk !== tk) { const P = PX.lightParams(LS, h[1], true, true); if (lie) Object.assign(P, lie, { snowRow: [0, 0, 1] }); P.hFar = h[0];
      if (LS.src && LS.src.D0) { const t = LS.tint || [1, 1, 1]; P.D = LS.src.D0.map((v, i) => v * t[i]); } CP = CL[lname + "|P"] = { tk, P }; }
    const dk = E.dirKeyOf(CP.P); let D = CL[lname]; if (!D || D.dk !== dk) D = CL[lname] = { dk, done: false };
    const sd = E.sdFrame && E.sdFrame.alpha >= 0.03 && !(PX.off && PX.off.has("envshadows")) ? E.sdFrame : null, sk = sd ? PX.shadowStep(sd.ax, 16) + "," + PX.shadowStep(sd.ay, 16) : "-";
    for (let k = kA; k <= kB + 1; k++) {
      if (E.landSide && E.landSide(scene, b, k) < 0) continue;       // (all of it beyond its country's border)
      const key = E.key(scene, lname, k), on = k <= kB; let c = E.chunks.get(key);
      if (!c) E.request(key, E.pieceArgs(scene, key, lname, lname, k), on); else { c.used = E.t; if (!c.empty) E.chipPiece(c, CP.P, tk, null, 0, 0, D, on); }   // (what shades it: the sun's ray, gpass.js rayShade)
      if (!c || (!c.empty && !c.tinted)) { const was = E.landBefore && E.landBefore(scene, lname, k); if (was && was.tinted) { c = was; c.used = E.t; E.chipPiece(c, CP.P, tk, null, 0, 0, D, on); } }   // (until it is there, the same land as it was before a border came to it)
      if (!c) { if (on) E.missing++; continue; }
      if (c.empty) continue; if (on) E.shown(scene, lname, k);
      this.lit.add(c); if (!c.keyed) { c.keyed = true; (c.standers || []).forEach((t, i) => { t.key = b + "|" + k + "|" + i; t.lampS = PX.hash2(k * 7 + b, i, 4406); }); }
      if (on && c.tinted) vis.push([c, cam + W / 2 - k * B.CW, k]);
    }
    if (!D.done && vis.every(([c]) => (c.rb && c.rb.k === D.dk) || (c.rbNext && c.rbNext.k === D.dk))) D.done = true;
    const stand = [], step = B.p[RINGS - 1] < 0.4 ? STEP * 2 : STEP;   // (far bands in longer strips: less to send, and no eye tells there which of two rings a hedge stands on)
    for (const [c, off] of vis) for (const t of c.standers || []) { const p = t.pace || B.p[t.ring], x = W / 2 + (t.U - off) * p - t.root; if (x <= W && x + t.w >= 0 && t.ring < RINGS - 1) stand.push([t, off, x, p]); }
    stand.sort((m, n) => m[0].ring - n[0].ring);
    return { scene, b, B, vis, stand, step, sk, sd, next: 0 };
  }
  /* One band: strip by strip, what stands on each before the next one nearer. */
  drawBand(Gs, alpha, LS) {
    const E = this.E, W = PX.W, { b, B, step } = Gs[0];
    const gl = this.gl, g = E.g, clip = E.gbClip, at = this.shifts(b);
    for (let j = 0; j < RINGS - 1; j += step) {
      const j1 = Math.min(RINGS - 1, j + step);
      g.flush(); gl.useProgram(this.scr.pr); gl.enable(gl.BLEND); const s = g.st, u = this.scr.u; g.applyClip(s.clip); g.setBlend("source-over");
      gl.uniform4f(u.T, s.a, s.e, s.d, s.f); gl.uniform2f(u.R, g.W, g.H); gl.uniform1f(u.FY, g.into ? 1 : -1); gl.uniform1f(u.AL, alpha);
      this.band(this.scr, b, E.S, at); this.on = [];
      for (const { vis } of Gs) for (const [c, , k] of vis) { if (!this.inView(b, at, k, j, j1)) continue; gl.uniform1f(u.K, k - at.k0); this.tex(U.PIC, c.tinted.chip.t); gl.uniform2i(u.PO, c.tinted.chip.ox, c.tinted.chip.oy); c.tinted.chip.used = g.frameNo;
        gl.bindVertexArray(this.geo(c).vao); this.strip(j, j1); }
      gl.useProgram(g.prog); gl.bindVertexArray(g.vao); g.setBlend(s.op);
      for (const { vis } of Gs) if (alpha >= 0.5) E.gb.rec.push([PX.GB_REC.LAND, vis, b, j, j1, clip, at]);
      g.globalAlpha = alpha; for (const G of Gs) for (; G.next < G.stand.length && G.stand[G.next][0].ring < j1; G.next++) this.stander(G.stand[G.next]);
      if (E.alive) for (const { scene, vis } of Gs) for (const [c, off, k] of vis) if (c.living) for (const o of c.living) if (o.ring >= j && o.ring < j1) { o.key ??= scene + b + "|" + k + "|" + o.U; E.alive(o, W / 2 + (o.U - off) * o.p, o.p, LS); }   // (who lives there: the project's, drawn as they go)
      g.globalAlpha = 1;
    }
  }
  /* One standing thing lit by its own distance's air. keys: the light's keys by haze, worked out once a band. */
  light([t, , , p], LS, sk, sd, keys) {
    const E = this.E, h = Math.round(PX.CAM.lens.hazeOf(LS, p) * 64) / 64; let tk = keys.get(h); if (!tk) keys.set(h, tk = E.lightKeyOf(LS, h) + "|" + sk + [LS.standLie, LS.snowLie].map((q) => "|" + (q ? q.snow : 0)).join("")); t.gfootOff = t.foot - t.y;
    if (t.tinted && t.tinted.isLit && !t.tinted.chip.t) t.tk = null;
    // a landform's own shadows (t.hor: how high the ground stands beside each pixel, to left and right, as a slope in 64ths): what the sun, as low as it now is, does not reach
    let shade = null; if (t.hor && sd) { const [el, az] = E.world.sun(), e = -Math.sin(az * Math.PI / 180), low = el > 0 ? Math.tan(el * Math.PI / 180) / Math.max(0.2, Math.abs(e)) * 64 : 1e9, key = Math.round(Math.log(Math.max(0.5, low)) * 9) + (e > 0 ? "r" : "l");
      if (low < 256) { if (t.shK !== key) { const n = t.w * t.h, a = t.shA = new Uint8Array(n), d = e > 0 ? 1 : 0; for (let i = 0; i < n; i++) { const v = (t.hor[i * 2 + d] - low) * 40; a[i] = v <= 0 ? 0 : v >= 235 ? 235 : v; } t.shK = key; } shade = t.shA; tk += "|h" + key; } }
    // (the day's light goes by steps, and each would light a whole wood again in one frame: what has its picture waits its turn, RELIT of them a frame)
    if (t.show && t.tk !== tk && (!t.tk || !t.tinted || this.relit++ < RELIT)) { t.tinted = E.lit(t, LS, h, false, true, true, shade, 0, t.tinted, t.hor ? LS.snowLie : LS.standLie); t.tk = tk; }   // (a landform is ground: what lies on the ground lies on it)
  }
  /* And drawn, at its ring's pace; noted for the G-buffer by the watched context. */
  stander([t, , x, p]) {
    const E = this.E, W = PX.W, LS = E.lsLast; if (t.hor) { if (E.formsAt !== E.g.frameNo) { E.formsAt = E.g.frameNo; E.landforms = []; } E.landforms.push([t, x, p]); }   // (a landform hides the sun from what lies behind it from the sun: stage.js crestTable)
    // its lamps and lit windows, points in the world at its distance (as a piece's own: stage.js drawLayer)
    const was = E.gbPar, sn = E.stepped(x, p), gk = PX.glideAt(p), X = sn + (x - sn) * gk;
    if (t.lit) for (const [lx, ly, col, rad, , , , kind, set] of t.lit) { const on = kind === "lamp" ? PX.lampAt(E.lampOn, t.lampS) * PX.upLate(lx, ly, (LS.asleep || 0) * (t.sleeps || 0), t.pane) : 1; if (on <= 0.02) continue; const L = [x + lx, t.y + ly, col, rad, on]; if (set) L.set = set; L.z = p; L.cell = Math.round(X) + lx; L.id = "land|" + t.key + "|" + lx + "|" + ly; E.lights.push(L); }
    if (t.show) { E.gbPar = p + 0.0005; const go = E.world.camXf * p; E.gbLies = [(E.snap(go) - go) * (1 - gk), 0]; E.g.glide = gk > 0;
      const rects = t.branch && E.env.sway ? E.env.sway(t, x, p, t.y) : null, whole = t.bits && !rects ? t.bits : [[0, 0, t.w, t.h]];   // (bits: only where its things are, when its builder says)
      for (const [x0, y0, x1, y1] of t.show) for (const [bx, by, bw, bh] of whole) { const a = Math.max(bx, x0), u = Math.max(by, y0), b = Math.min(bx + bw, x1), v = Math.min(by + bh, y1);
        if (b > a && v > u && X + a < W && X + b > 0) E.g.drawImage(t.tinted, a, u, b - a, v - u, X + a, t.y + u, b - a, v - u); }
      if (rects) { const x0 = Math.min(...t.show.map((q) => q[0])), x1 = Math.max(...t.show.map((q) => q[2])); E.env.drawBoughs(t.tinted, x, t.y, rects, [t.cover && x0 > t.cover.lo ? x0 - SWING : -99, t.show[0][1], t.cover && x1 < t.cover.hi ? x1 + SWING : t.w + 99, t.show[t.show.length - 1][3]]); } }   // (a tree large enough to have boughs bends by them, over itself at rest: where one swings off, the leaves behind it show, not the sky)
    E.g.glide = false; E.gbPar = was; E.gbLies = null; if (t.smoke) E.hearthSmoke(t.smoke, X, t.y); if (t.sheds) E.letGo(t.sheds, x, t.y);
  }
  /* ---- the same strips into the G-buffer (between C.begin and C.end) */
  note(rec) {
    const [, vis, b, j, j1, clip, at] = rec, C = this.E.gbGL, gl = this.gl, P = this.gbp, u = P.u; C.flush();
    gl.useProgram(P.pr); gl.uniform4f(u.T, 1, 0, 1, 0); gl.uniform2f(u.R, C.W, C.H); gl.uniform1f(u.FY, 1); gl.uniform1f(u.ST, PX.GB_STAGE_ID.near); { const G = PX.CAM.GV; gl.uniform4f(u.LEVEL, G, 1 / (PX.FEET_Y - G), PX.PAR.near * 0.96, PX.GB_STAGE_ID.ground); } C.layInSnow(P.snow || (P.snow = C.snowPlaces(P.pr)), false);
    this.band(P, b, C.GX, at); this.on = [];
    if (clip) { gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.max(0, clip[0]) * C.GX, 0, Math.max(0, Math.min(C.W, clip[1]) - Math.max(0, clip[0])) * C.GX, C.H * C.GY); }
    for (const [c, , k] of vis) { const M = this.E.chip.record(c), t = c.tinted && c.tinted.chip; if (!M || !t || !t.t || !this.inView(b, at, k, j, j1)) continue; gl.uniform1f(u.K, k - at.k0);
      this.tex(U.PIC, t.t); this.tex(U.NRM, M.nrm); this.tex(U.BASE, M.base); this.tex(U.AUX, M.aux); gl.uniform2i(u.PO, t.ox, t.oy); gl.uniform2i(u.SO, M.sx, M.sy);
      gl.bindVertexArray(this.geo(c).vao); this.strip(j, j1); }
    gl.disable(gl.SCISSOR_TEST); gl.useProgram(C.prog); gl.bindVertexArray(C.vao);
  }
}
PX.LandMesh = LandMesh;
})(typeof self !== "undefined" ? self : this);
