/* Animation (ENGINE.md "Animation"): clips of frames, a state machine choosing among them, tweens and timelines
 * for anything with a number in it, events on frames - all components of an entity (entities.js), run by its "animation"
 * system. Frames are drawn frames (hand-made art: art.js, an Aseprite file's tags), each with its own facings, so the light
 * moves with them; a light can hang on a slice and follow it frame by frame. (Cut-out and skeletal animation: later.)
 *
 *   PX.clipsOf(art) -> { name: { frames: [asset], durs: [ms], dir, loop } }   an ArtLibrary Aseprite: a clip a tag ("all"
 *       the whole file); PX.clip(frames, durs, dir) by hand ("forward" | "reverse" | "pingpong")
 *   e.add("animation", { clips, play: "walk", speed: 1, events: { walk: { 1: "step" } }, on(name, e, frame) })
 *       c.frame (the asset now), c.index, c.clip; PX.play(e, name, restart) - events fire once each time their frame
 *       begins, however long the step (a slow frame never skips one, a fast one never doubles it)
 *   e.add("animator", { states: { idle: { clip: "idle", to: [{ to: "walk", when: (e) => moving }] }, walk: { ... } },
 *       state: "idle" })   a state machine: each frame the first transition whose test holds; entering a state plays its clip
 *   PX.tween(e, "pos.0", to, secs, ease = "inOut", done)   a number of the entity (a path into it) to a value; ease
 *       "linear", "in", "out", "inOut", "back", "bounce", "steps:4" (pixel art: the move in whole steps)
 *   e.add("timeline", { tracks: [{ path: "pos.0", keys: [[0, 3], [2, 8]], ease }], t: 0, loop: true, speed: 1 })
 *   e.add("light", { slice: "hand" })   with an animation: the light hangs on that slice's pivot in the current frame
 *       (art.slices) - needs { m: metres an art pixel } on the animation component */
(function (G) {
"use strict";
const PX = G.PX;
PX.EASE = { linear: (t) => t, in: (t) => t * t, out: (t) => 1 - (1 - t) * (1 - t), inOut: (t) => t * t * (3 - 2 * t),
  back: (t) => { const s = 1.70158; t -= 1; return t * t * ((s + 1) * t + s) + 1; },
  bounce: (t) => { const n = 7.5625, d = 2.75; return t < 1 / d ? n * t * t : t < 2 / d ? n * (t -= 1.5 / d) * t + 0.75 : t < 2.5 / d ? n * (t -= 2.25 / d) * t + 0.9375 : n * (t -= 2.625 / d) * t + 0.984375; } };
const ease = (name) => { if (typeof name === "function") return name; if (/^steps:\d+$/.test(name || "")) { const n = +name.split(":")[1]; return (t) => (t >= 1 ? 1 : Math.floor(t * n) / n); } return PX.EASE[name || "inOut"] || PX.EASE.inOut; };
PX.ease = ease;
PX.clip = (frames, durs, dir = "forward", loop = true) => ({ frames, durs: Array.isArray(durs) ? durs : frames.map(() => durs), dir, loop });
PX.clipsOf = function (art) { const out = { all: PX.clip(art.frames.map((f) => f.asset), art.frames.map((f) => f.dur)) };
  for (const t of art.tags || []) { const fr = art.frames.slice(t.from, t.to + 1); out[t.name] = PX.clip(fr.map((f) => f.asset), fr.map((f) => f.dur), t.dir); }
  return out; };
/* where a clip is at ms (its sequence of frame indices: forward, reverse, there and back) - the step index into the
 * sequence and the frame */
const seqOf = (c) => { const n = c.frames.length, f = [...Array(n).keys()];
  return c.dir === "reverse" ? f.reverse() : c.dir === "pingpong" ? f.concat(f.slice(1, -1).reverse()) : c.dir === "pingpong-reverse" ? f.reverse().concat(f.slice(1, -1)) : f; };
PX.play = function (e, name, restart = false) { const c = e.comps.animation; if (!c) return; if (c.play === name && !restart) return; c.play = name; c.t = 0; c.step = -1; c.done = false; };
PX.defineComponent("animation", { system: "animation", defaults: { speed: 1, t: 0, step: -1, play: null },
  update(c, e, dt) { const clip = c.clips && c.clips[c.play]; if (!clip) return; const seq = clip._seq || (clip._seq = seqOf(clip));
    const total = seq.reduce((a, i) => a + clip.durs[i], 0); c.t += dt * 1000 * c.speed;
    if (!clip.loop && c.t >= total) { c.t = total - 1e-6; c.done = true; }
    // the steps passed since last time, each one's event fired once (a long dt may pass several; a lap more than once)
    let target = 0, acc = 0; const lap = Math.floor(c.t / total), tt = c.t - lap * total; for (let i = 0; i < seq.length; i++) { if (acc + clip.durs[seq[i]] > tt) { target = i; break; } acc += clip.durs[seq[i]]; }
    const abs = lap * seq.length + target;
    if (c.step < 0) c.step = abs - 1;
    for (let s = c.step + 1; s <= abs && s - c.step <= seq.length * 4; s++) { const fi = seq[s % seq.length], ev = c.events && c.events[c.play] && c.events[c.play][fi]; if (ev && c.on) c.on(ev, e, fi); if (ev) (c.fired = c.fired || []).push(ev); }
    c.step = abs; c.index = seq[target]; c.frame = clip.frames[c.index];
    // a light hung on a slice: at its pivot in this frame (art pixels from the frame's foot, turned to metres by c.m)
    const L = e.comps.light, art = c.art; if (L && L.slice && art && art.slices) { const s = art.slices.find((x) => x.name === L.slice); if (s) { let k = s.keys[0]; for (const kk of s.keys) if (kk.frame <= c.index) k = kk;
      const p = k.pivot || [k.w / 2, k.h / 2], m = c.m || 1, w = c.frame.w, h = c.frame.h; L.at = [(k.x + p[0] - w / 2) * m, (h - k.y - p[1]) * m, 0]; } } } });
PX.defineComponent("animator", { system: "animation",
  update(c, e) { const S = c.states[c.state]; if (!c.entered) { c.entered = true; if (S && S.clip) PX.play(e, S.clip, true); if (S && S.enter) S.enter(e); }
    for (const tr of (S && S.to) || []) if (tr.when(e, c)) { c.prev = c.state; c.state = tr.to; c.entered = false; const N = c.states[tr.to]; if (N && N.clip) PX.play(e, N.clip, true); if (N && N.enter) N.enter(e); c.entered = true; break; } } });
/* a number in an entity at a path ("pos.0", "comps.light.strength") */
const getP = (o, path) => path.split(".").reduce((a, k) => a[k], o), setP = (o, path, v) => { const ks = path.split("."), last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
/* (kept by its easing's name, so a game saved half way through a move goes on with it) */
PX.tween = function (e, path, to, secs, how = "inOut", done = null) { const c = e.comps.tweens || e.add("tweens", { list: [] });
  c.list = c.list.filter((t) => t.path !== path); c.list.push({ path, from: getP(e, path), to, secs, t: 0, how, done }); return e; };
PX.defineComponent("tweens", { system: "animation", defaults: { list: [] },
  update(c, e, dt) { for (const tw of c.list) { tw.t = Math.min(tw.secs, tw.t + dt); const k = ease(tw.how)(tw.secs ? tw.t / tw.secs : 1); setP(e, tw.path, tw.from + (tw.to - tw.from) * k); }
    const fin = c.list.filter((t) => t.t >= t.secs); c.list = c.list.filter((t) => t.t < t.secs); for (const t of fin) if (t.done) t.done(e); } });
/* a timeline: tracks of keys [time, value], each eased between its keys; the whole looped or held at its end */
PX.timelineAt = function (track, t) { const K = track.keys; if (t <= K[0][0]) return K[0][1]; for (let i = 1; i < K.length; i++) if (t <= K[i][0]) { const [t0, v0] = K[i - 1], [t1, v1] = K[i]; return v0 + (v1 - v0) * ease(K[i][2] || track.ease)((t - t0) / (t1 - t0)); } return K[K.length - 1][1]; };
PX.defineComponent("timeline", { system: "animation", defaults: { t: 0, speed: 1, loop: true, tracks: [] },
  update(c, e, dt) { const end = Math.max(...c.tracks.map((tr) => tr.keys[tr.keys.length - 1][0])); c.t += dt * c.speed; if (c.loop && end > 0) c.t %= end; else c.t = Math.min(c.t, end);
    for (const tr of c.tracks) setP(e, tr.path, PX.timelineAt(tr, c.t)); } });
})(typeof self !== "undefined" ? self : this);
