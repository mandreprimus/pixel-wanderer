/* The free camera (TODO H3; ENGINE.md decision 2, "The free camera"): the stage's one camera in the world - a pinhole
 * (PX.viewPersp) or an orthographic view (PX.viewOrtho) - with the modes a project asks for, moved smoothly between them.
 *
 *   const cam = new PX.Camera({ w, h, F, horizon, mode, ground(x, z) -> metres, grid (metres: the eye's snap) })
 *   cam.view() -> view       { m (clip from world, column-major), R, U, Fw, ... } (and .shift: the snap's sub-pixel error,
 *                            for present) - for whatever draws the world in 3D, and for placing things on the screen
 *   cam.update(dt, keys, pad) the default controls (a Set of held keys, a pad's axes): a project may drive it itself
 *   cam.setMode(m)           "pw" Pixel Wanderer's own: its F (450), its horizon row, the eye 4.35 m over the path,
 *                            looking level, walking along x · "fly" free · "orbit" about a target · "follow" a target,
 *                            behind and above, with lag · "top" orthographic, straight down · "iso" orthographic at
 *                            the 2:1 pixel angle (26.57 degrees down, 45 round) · "ortho" orthographic from the side
 *                            (a side-scroller's) - each reached by a tween (0.6 s), perspective to orthographic by a
 *                            dolly (the eye drawn back as the lens narrows: the picture holds its size as it flattens)
 *   cam.swoop()              the strategy map (high, turned, looking down) to the side view and back: the test of H3
 *   cam.look(dyaw, dpitch) · turn(deg) · zoomBy(k) · shake(trauma, seconds) · follow(() => [x, y, z])
 *   cam.set({ pos, yaw, pitch, F, target, dist, height })
 *
 * Shimmer (research, ENGINE.md "The free camera"): an orthographic view is exact when its centre is on the art's pixel
 * grid - viewOrtho snaps it, and the snap's error is handed back (view.shift) to move the finished picture by the
 * fraction, so motion is smooth and the pixels never creep (David Holland's snap-and-shift; t3ssel8r's). Under
 * perspective no single snap holds every depth (Ebert), so the eye is snapped to a world grid (o.grid, metres): the
 * near world - where a world cell is several pixels and a swim shows - steps a whole cell at a time, the far world moves
 * under a pixel. Turning is not snapped (a turn moves every point; that is the turn). Shake is trauma squared, by
 * smooth noise (Squirrel Eiserloh, "Math for Game Programmers: Juicing Your Cameras With Math", GDC 2016), so it never
 * jitters frame to frame. */
(function (G) {
"use strict";
const PX = G.PX;
const D2R = Math.PI / 180, lerp = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);
const angLerp = (a, b, t) => { let d = ((b - a + 540) % 360) - 180; return a + d * t; };
const n1 = (x) => { const i = Math.floor(x), f = x - i, h = (k) => { let v = Math.sin(k * 127.1 + 311.7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; }; return lerp(h(i), h(i + 1), f * f * (3 - 2 * f)); };
/* The orthographic view (decision 2): turned by yaw about the vertical, tilted down by pitch, scale px a world unit,
 * centred on (cx, cy, cz); depth over [-D, D] world units. Its centre snapped to the pixel grid along the view's own axes.
 * Returns { m (column-major 4x4 for clip space), eye (the direction toward the eye, world), scale }. */
PX.viewOrtho = function (yaw, pitch, scale, cx, cy, cz, w, h, D = 2000) {
  const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  // the view's axes in world space: right, up, toward the eye (world y up, z toward the front)
  const R = [ca, 0, -sa], F = [sa * cb, sb, ca * cb], U = [-sa * sb, cb, -ca * sb];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], c = [cx, cy, cz];
  const ox = Math.round(dot(R, c) * scale) / scale, oy = Math.round(dot(U, c) * scale) / scale;   // (the camera on the grid)
  const sx = 2 * scale / w, sy = 2 * scale / h, sz = -1 / D, oz = dot(F, c);
  const m = new Float32Array([R[0] * sx, U[0] * sy, F[0] * sz, 0, R[1] * sx, U[1] * sy, F[1] * sz, 0, R[2] * sx, U[2] * sy, F[2] * sz, 0,
    -ox * sx, -oy * sy, oz / D, 1]);
  return { m, eye: F, scale, ctr: c, R, U, Fw: F, w, h, D };   // (the basis: what a pass that casts a ray through a pixel needs)
};
/* A perspective view (a pinhole, as the game's own camera: camera.js): the eye at pos, turned by yaw about the vertical
 * and tilted down by pitch (degrees), looking along -z at yaw 0 (world: x across, y up, z toward the eye's side), focal
 * F px, its principal point at (px0, py0) px from the top left (the game's horizon is not the frame's middle); depth
 * from near to far. Returns { m, eye (the direction toward the eye, the view's), pos, scale: F, persp: true }. A thing's
 * size on the screen is its size times F over its distance. */
PX.viewPersp = function (pos, yaw, pitch, F, w, h, px0 = w / 2, py0 = h / 2, near = 0.05, far = 5000) {
  const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  const R = [ca, 0, -sa], Fw = [sa * cb, sb, ca * cb], U = [-sa * sb, cb, -ca * sb];   // (right, toward the eye, up: as viewOrtho's)
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], ex = dot(R, pos), ey = dot(U, pos), ez = dot(Fw, pos);
  const sx = 2 * F / w, sy = 2 * F / h, ox = 2 * px0 / w - 1, oy = 1 - 2 * py0 / h, A = (far + near) / (far - near), B = 2 * far * near / (far - near);
  // view coordinates: xv = R.(p - pos), yv = U.(p - pos), d = -Fw.(p - pos) (ahead); clip = (sx xv + ox d, sy yv + oy d, A d - B, d)
  const col = (r, u, f) => [sx * r - ox * f, sy * u - oy * f, -A * f, -f];   // (the column for a world axis with components r, u, f)
  const c0 = col(R[0], U[0], Fw[0]), c1 = col(R[1], U[1], Fw[1]), c2 = col(R[2], U[2], Fw[2]);
  const t = [-(sx * ex - ox * ez), -(sy * ey - oy * ez), A * ez - B, ez];
  const m = new Float32Array([...c0, ...c1, ...c2, ...t]);
  return { m, eye: Fw, pos: pos.slice(), scale: F, persp: true, ctr: pos.slice(), near, far, R, U, Fw, F, px0, py0, w, h };
};
const ISO_PITCH = Math.atan(0.5) / D2R;   // 26.565: the 2:1 pixel line's angle (dimetric)

class Camera {
  constructor(o = {}) {
    this.w = o.w || 480; this.h = o.h || 270; this.F0 = o.F || 450; this.horizon = o.horizon ?? this.h / 2; this.ground = o.ground || (() => 0);
    this.grid = o.grid ?? 30 / 450; this.eyeH = o.eyeH ?? 4.35; this.near = o.near ?? 0.05; this.far = o.far ?? 9000; this.walk = o.walk ?? 16 * 30 / 450;   // (near, far: the perspective's planes, metres - a sky of clouds 100 km off wants far)
    this.s = { pos: [0, 5, 0], yaw: 0, pitch: 0, F: this.F0, ortho: 0, scale: 6, dist: 40, py0: this.horizon };
    this.target = [0, 0, -30]; this.followFn = null; this.trauma = 0; this.t = 0; this.tween = null; this.snap = o.snap !== false;
    this.mode = o.mode || "pw"; this.setMode(this.mode, 0);
  }
  set(o) { if (o.pos) this.s.pos = o.pos.slice(); for (const k of ["yaw", "pitch", "F", "dist"]) if (o[k] != null) this.s[k] = o[k];
    if (o.target) this.target = o.target.slice(); if (o.height != null) this.eyeH = o.height; return this; }
  follow(fn) { this.followFn = fn; return this; }
  /* where a mode puts the camera, from where it is now */
  goal(m) { const s = this.s, T = this.followFn ? this.followFn() : this.target, gy = (x, z) => this.ground(x, z);
    switch (m) {
      case "pw": return { pos: [s.pos[0], gy(s.pos[0], 0) + this.eyeH, 0], yaw: 0, pitch: 0, F: this.F0, ortho: 0, py0: this.horizon };
      case "fly": return { pos: s.pos.slice(), yaw: s.yaw, pitch: s.pitch, F: this.F0, ortho: 0, py0: this.h / 2 };
      case "orbit": case "follow": { const d = m === "orbit" ? s.dist : 14, pitch = m === "orbit" ? Math.max(8, s.pitch) : 18, yaw = s.yaw;
        const a = yaw * D2R, b = pitch * D2R, F = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
        return { pos: [T[0] + F[0] * d, T[1] + 1.5 + F[1] * d, T[2] + F[2] * d], yaw, pitch, F: this.F0, ortho: 0, py0: this.h / 2 }; }
      case "top": return { pos: [T[0], T[1] + 200, T[2]], yaw: s.yaw, pitch: 89.9, F: this.F0, ortho: 1, scale: s.scale, py0: this.h / 2 };
      case "iso": return { pos: T.slice(), yaw: 45, pitch: ISO_PITCH, F: this.F0, ortho: 1, scale: s.scale, py0: this.h / 2 };
      case "ortho": return { pos: T.slice(), yaw: 0, pitch: 0, F: this.F0, ortho: 1, scale: s.scale, py0: this.h / 2 };
      case "map": { const a = 35 * D2R, b = 52 * D2R, d = 90, F = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
        return { pos: [T[0] + F[0] * d, T[1] + F[1] * d, T[2] + F[2] * d], yaw: 35, pitch: 52, F: this.F0, ortho: 0, py0: this.h / 2 }; }
    }
    throw new Error("no camera mode " + m); }
  /* to a mode by a tween (seconds; 0: at once). An orthographic goal is reached by a dolly: the view as a pinhole far back
   * with a long lens (the same size at the target), then the flat view. */
  setMode(m, secs = 0.6) { const from = this.state(), to = this.goal(m); this.mode = m;
    if (!secs) { Object.assign(this.s, to); this.tween = null; return; }
    this.tween = { from, to, t: 0, secs }; }
  state() { const s = this.s; return { pos: s.pos.slice(), yaw: s.yaw, pitch: s.pitch, F: s.F, ortho: s.ortho, scale: s.scale, py0: s.py0 }; }
  swoop() { this.setMode(this.mode === "map" ? "pw" : "map", 2.4); }
  look(dy, dp) { this.s.yaw = (this.s.yaw + dy + 360) % 360; this.s.pitch = Math.max(-80, Math.min(89.9, this.s.pitch + dp)); if (this.mode === "pw") this.mode = "fly"; }
  turn(deg) { this.s.yaw = (Math.round(this.s.yaw / 45) * 45 + deg + 360) % 360; }
  zoomBy(k) { if (this.s.ortho) this.s.scale = Math.max(0.25, Math.min(64, this.s.scale * k)); else if (this.mode === "orbit") this.s.dist = Math.max(2, Math.min(2000, this.s.dist / k)); else this.s.F = Math.max(80, Math.min(4000, this.s.F * k)); }
  shake(trauma, secs = 0.5) { this.trauma = Math.min(1, this.trauma + trauma); this.shakeFall = trauma / secs; }
  /* the default controls: keys (a Set, lower case) and a pad ({ lx, ly, rx, ry, edge }) */
  update(dt, keys = new Set(), pad = {}) { this.t += dt; const s = this.s;
    if (this.tween) { const tw = this.tween; tw.t += dt; const k = ease(Math.min(1, tw.t / tw.secs)), a = tw.from, b = tw.to;
      const toOrtho = b.ortho && !a.ortho, fromOrtho = a.ortho && !b.ortho;
      s.pos = a.pos.map((v, i) => lerp(v, b.pos[i], k)); s.yaw = angLerp(a.yaw, b.yaw, k); s.pitch = lerp(a.pitch, b.pitch, k); s.py0 = lerp(a.py0, b.py0, k);
      s.F = lerp(a.F, b.F, k); s.scale = lerp(a.scale ?? s.scale, b.scale ?? s.scale, k);
      // the dolly: toward a flat view the lens narrows by 1 / (1 - k) and the eye backs off as much (the target's size held)
      s.dolly = toOrtho ? k : fromOrtho ? 1 - k : 0; s.ortho = toOrtho || fromOrtho ? (k >= 1 ? b.ortho : 0) : b.ortho;
      if (tw.t >= tw.secs) { this.tween = null; s.dolly = 0; s.ortho = b.ortho; } }
    else {
      const sp = (keys.has("shift") ? 60 : 12) * dt, a = s.yaw * D2R, fw = [-Math.sin(a), 0, -Math.cos(a)], rt = [Math.cos(a), 0, -Math.sin(a)];
      let mx = (keys.has("d") ? 1 : 0) - (keys.has("a") ? 1 : 0) + (pad.lx || 0), mz = (keys.has("w") ? 1 : 0) - (keys.has("s") ? 1 : 0) - (pad.ly || 0), my = (keys.has("r") ? 1 : 0) - (keys.has("f") ? 1 : 0);
      const ly = ((keys.has("arrowleft") ? 1 : 0) - (keys.has("arrowright") ? 1 : 0) - (pad.rx || 0)) * 70 * dt, lp = ((keys.has("arrowup") ? 1 : 0) - (keys.has("arrowdown") ? 1 : 0) - (pad.ry || 0)) * 40 * dt;
      if (this.mode === "pw") { s.pos[0] += this.walk * dt + mx * sp; s.pos[1] = this.ground(s.pos[0], 0) + this.eyeH; if (ly || lp) this.look(ly, lp); }
      else if (this.mode === "fly") { for (let i = 0; i < 3; i++) s.pos[i] += (fw[i] * mz + rt[i] * mx) * sp; s.pos[1] += my * sp; s.pos[1] = Math.max(this.ground(s.pos[0], s.pos[2]) + 0.6, s.pos[1]); if (ly || lp) this.look(ly, lp); }
      else { const T = this.target; T[0] += (fw[0] * mz + rt[0] * mx) * sp; T[2] += (fw[2] * mz + rt[2] * mx) * sp; T[1] = this.ground(T[0], T[2]);
        if (ly || lp) { s.yaw = (s.yaw + ly + 360) % 360; if (!s.ortho) s.pitch = Math.max(5, Math.min(85, s.pitch + lp)); }
        const g = this.goal(this.mode), k = this.mode === "follow" ? 1 - Math.exp(-dt * 4) : 1;   // (follow lags: a spring toward its place)
        s.pos = s.pos.map((v, i) => lerp(v, g.pos[i], k)); if (this.mode === "follow") { s.yaw = g.yaw; s.pitch = g.pitch; } }
    }
    if (this.trauma > 0) this.trauma = Math.max(0, this.trauma - (this.shakeFall || 1) * dt);
    return this; }
  /* the view now: the snap applied, the shake added */
  view() { const s = this.s, w = this.w, h = this.h, sh = this.trauma * this.trauma, t = this.t * 18;
    const yaw = s.yaw + sh * 2.5 * n1(t + 10), pitch = s.pitch + sh * 2 * n1(t + 20);
    if (s.ortho) { const T = s.pos, v = PX.viewOrtho(yaw, pitch, s.scale, T[0], T[1], T[2], w, h, 6000);
      // the snap's error, handed back: the picture moved by the fraction (snap-and-shift)
      const a = yaw * D2R, b = pitch * D2R, R = [Math.cos(a), 0, -Math.sin(a)], U = [-Math.sin(a) * Math.sin(b), Math.cos(b), -Math.cos(a) * Math.sin(b)], d = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
      const ex = d(R, T) * s.scale, ey = d(U, T) * s.scale; v.shift = [-(ex - Math.round(ex)), (ey - Math.round(ey))]; return v; }
    let pos = s.pos.slice(), F = s.F;
    if (s.dolly) { const k = 1 / Math.max(0.06, 1 - s.dolly * 0.94), a = yaw * D2R, b = pitch * D2R, Fw = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)], dist = s.F / Math.max(0.1, s.scale);
      pos = pos.map((v, i) => v + Fw[i] * dist * (k - 1)); F = s.F * k; }
    if (this.snap) pos = pos.map((v) => Math.round(v / this.grid) * this.grid);
    if (sh) { pos[0] += sh * 0.3 * n1(t + 30); pos[1] += sh * 0.3 * n1(t + 40); }
    const v = PX.viewPersp(pos, yaw, pitch, F, w, h, w / 2, s.py0, this.near, this.far); v.shift = [0, 0]; return v; }
}
Camera.ISO_PITCH = ISO_PITCH;
PX.Camera = Camera;
})(typeof self !== "undefined" ? self : this);
