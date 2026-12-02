/* Pixel Wanderer: listening to the music. Reads the TV app's player through a Web Audio analyser
 * (app.js musicAnalyser) and turns it into a few slow, smooth numbers the world can move with:
 *
 *   active   music is playing and audible
 *   bass, mid, treble, level   0..1, smoothed
 *   pulse    jumps to 1 on a beat and decays (for glows that breathe)
 *   swell    0..1, slow (seconds): how loud this passage is against the song's own range over the last half minute -
 *            a quiet song breathes as much as a loud one; the world's wind and its lights rise and fall with it
 *   bpm      the tempo, folded into 80..150; beatPhase 0..1 since the last beat; steady when
 *            the tempo has held for a while (only then do the travelers walk in time); beat true on the frame a
 *            steady beat falls (the fireflies take it as a flash: fx.js)
 *
 *   attach(analyser, playing)   a source joined later (the app's own page: a dropped song, the room's microphone)
 *
 * Kept deliberately gentle: the world should seem to listen, not to dance. */
(function (G) {
"use strict";
const PW = G.PW;

class Listener {
  constructor(analyser, playing) {
    this.an = analyser; this.playing = playing || (() => true);
    this.bins = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
    this.bass = this.mid = this.treble = this.level = this.pulse = this.swell = 0; this.beat = false;
    this.slow = 0; this.hi = 0.4;
    this.avg = 0.02; this.lastBeat = 0; this.bpm = 0; this.beatPhase = 0;
    this.steady = false; this.active = false; this.quietFor = 0; this.t = 0;
    this.env = new Float32Array(512); this.ei = 0; this.n = 0; this.lastEst = 0; this.beatAt = 0; this.confPrev = 0; this.conf = 0;
  }
  attach(analyser, playing) { this.an = analyser; this.playing = playing || (() => true); this.bins = analyser ? new Uint8Array(analyser.frequencyBinCount) : null; }
  band(a, b) { let s = 0; for (let i = a; i < b; i++) s += this.bins[i]; return s / ((b - a) * 255); }
  update(dt) {
    this.t += dt;
    this.pulse = Math.max(0, this.pulse - dt * 2.2); this.beat = false;
    if (!this.an || !this.playing() || (PW.settings && !PW.settings.music)) { this.active = false; this.steady = false; this.level *= 0.9; this.swell *= Math.max(0, 1 - dt / 3); return; }
    this.an.getByteFrequencyData(this.bins);
    const hz = this.an.context.sampleRate / this.an.fftSize, bin = (f) => Math.max(1, Math.round(f / hz));
    const k = Math.min(1, dt * 8), bass = this.band(bin(40), bin(180)), mid = this.band(bin(180), bin(2000)), treble = this.band(bin(2000), bin(9000));
    this.bass += (bass - this.bass) * k; this.mid += (mid - this.mid) * k; this.treble += (treble - this.treble) * k;
    const level = bass * 0.5 + mid * 0.35 + treble * 0.15;
    this.level += (level - this.level) * k;
    this.active = this.level > 0.03;
    this.quietFor = this.level < 0.12 ? this.quietFor + dt : 0;
    // the swell: the level over about three seconds against the loudest the song has been of late (that ceiling starts at a
    // typical loud passage and sinks back over a minute), so a verse sits low, a chorus lifts, and a quiet song still
    // breathes once its own loudest has been heard; eased again so it never jumps - big changes slow (speed <-> degree)
    this.slow += (level - this.slow) * Math.min(1, dt / 3);
    this.hi = Math.max(this.slow, this.hi + (this.slow - this.hi) * Math.min(1, dt / 60));
    const sw = this.active ? Math.max(0, Math.min(1, (this.slow - 0.35 * this.hi) / (0.65 * this.hi))) : 0;
    this.swell += (sw - this.swell) * Math.min(1, dt / 2);
    // onset strength (spectral flux: a sudden rise in low-end energy), sampled at 50 Hz into a 10 s envelope
    const flux = Math.max(0, bass - (this.prevBass ?? bass));
    this.prevBass = bass;
    this.peak = Math.max(this.peak || 0, flux);
    this.acc = (this.acc || 0) + dt;
    while (this.acc >= 0.02) { this.acc -= 0.02; this.env[this.ei++ % 512] = this.peak; this.peak = 0; this.n++; }
    // glows still jump on a strong rise
    this.avg += (flux - this.avg) * Math.min(1, dt * 2);
    if (flux > this.avg * 2.4 + 0.015 && this.t - this.lastBeat > 0.25) { this.lastBeat = this.t; this.pulse = 1; }
    if (this.t - this.lastEst > 1 && this.n >= 400) { this.lastEst = this.t; this.tempo(); }
    if (this.bpm) { const was = this.beatPhase; this.beatPhase = (((this.t - this.beatAt) * this.bpm / 60) % 1 + 1) % 1; this.beat = this.steady && this.beatPhase < was - 0.5; }
  }
  /* Tempo by autocorrelation of the onset envelope, weighted toward 120 bpm (Ellis 2007, "Beat
   * tracking by dynamic programming"); the beat's phase by sliding a comb at that tempo along it. */
  tempo() {
    const N = 512, e = new Float32Array(N), start = this.ei;
    let mean = 0;
    for (let i = 0; i < N; i++) { e[i] = this.env[(start + i) % N]; mean += e[i]; }
    mean /= N;
    let r0 = 0;
    for (let i = 0; i < N; i++) { e[i] -= mean; r0 += e[i] * e[i]; }
    if (r0 <= 1e-6) return;
    let best = 0, bestL = 0;
    const score = (L) => { let r = 0; for (let i = L; i < N; i++) r += e[i] * e[i - L]; return r; };
    for (let L = 17; L <= 43; L++) {                      // 176 .. 70 bpm
      const bpm = 3000 / L, w = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2), r = score(L) * w;
      if (r > best) { best = r; bestL = L; }
    }
    const conf = best / r0;
    const a = score(bestL - 1), b = score(bestL), c = score(bestL + 1), den = a - 2 * b + c;
    const Lf = bestL + (den ? 0.5 * (a - c) / den : 0), bpm = 3000 / Lf;
    // phase: the offset whose comb of beats collects the most onset strength
    let bo = 0, bs = -1;
    for (let o = 0; o < bestL; o++) { let sum = 0; for (let k = N - 1 - o; k >= 0; k -= Lf) sum += e[Math.round(k)] || 0; if (sum > bs) { bs = sum; bo = o; } }
    this.beatAt = this.t - bo * 0.02 - this.acc;
    const near = this.bpm && Math.abs(bpm - this.bpm) < 6;
    this.steady = conf > 0.12 && near && (this.steady || this.confPrev > 0.12);
    this.confPrev = conf; this.conf = conf;
    this.bpm = near ? this.bpm + (bpm - this.bpm) * 0.4 : bpm;
  }
}

/* The two most telling colours of a cover (saturated and common), for the day's golden hours. */
function coverColours(src, done) {
  if (!src) { done(null); return; }
  const img = new Image();
  img.onload = () => {
    try {
      const c = document.createElement("canvas"); c.width = c.height = 24;
      const g = c.getContext("2d"); g.drawImage(img, 0, 0, 24, 24);
      const d = g.getImageData(0, 0, 24, 24).data, buckets = new Map();
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], gr = d[i + 1], b = d[i + 2], mx = Math.max(r, gr, b), mn = Math.min(r, gr, b);
        if (mx < 60 || mx - mn < 40) continue;            // greys and darks say little
        let h = 0;
        if (mx === r) h = ((gr - b) / (mx - mn) + 6) % 6; else if (mx === gr) h = (b - r) / (mx - mn) + 2; else h = (r - gr) / (mx - mn) + 4;
        const key = Math.floor(h * 2), e = buckets.get(key) || [0, 0, 0, 0];
        e[0] += r; e[1] += gr; e[2] += b; e[3]++;
        buckets.set(key, e);
      }
      const top = [...buckets.values()].filter((e) => e[3] > 6).sort((a, b) => b[3] - a[3]).slice(0, 2).map((e) => [e[0] / e[3], e[1] / e[3], e[2] / e[3]]);
      done(top.length ? [top[0], top[1] || top[0]] : null);
    } catch (e) { done(null); }
  };
  img.onerror = () => done(null);
  img.src = src;
}

Object.assign(PW, { Listener, coverColours });
})(typeof self !== "undefined" ? self : this);
