/* The sky, worked out: sunlight scattered by the air of a round Earth, once and then over and over, seen from the ground (Rayleigh's scattering
 * by clean air, haze by its own amount and size, ozone's absorption; S. Hillaire, "A Scalable and Production Ready Sky and Atmosphere
 * Rendering Technique", EGSR 2020, for the light scattered many times). The colours of a sunset, the blue hour (ozone's), the Earth's shadow
 * and the rosy belt over it opposite the sun all follow; none is chosen. What makes one evening unlike another is what the air holds.
 *
 *   PX.atmosphere(air) -> A: air { haze (its optical depth overhead, 0.03 clean .. 0.6 thick), dust (0..1: how much of that is dust or smoke, which
 *     takes blue), ozone (300 Dobson units is usual), high (haze in the stratosphere, 0..0.1: a far volcano's, purple light after sunset) }
 *   A.sky(el, view, az) -> the light of the sky, linear RGB as a screen shows it (the sun's above the air is 1 a channel), the sun el degrees up, looking view degrees up
 *     and az degrees round from the sun
 *   A.sun(el, km) -> what is left of the sun's own light at a height, 0..1 a channel (0 in the Earth's shadow) */
(function (G) {
"use strict";
const PX = G.PX, { exp, sqrt, max, min, sin, cos, PI, abs, acos } = Math, RG = 6360, RT = 6460, D = PI / 180;
// Six wavelengths, nm: clean air's scattering as their fourth power, ozone's absorption as measured (most of all at orange: it is what makes the blue hour blue),
// each a kilometre at the ground or, ozone, at its thickest; and what each is to the eye (CIE 1931) in the light the sun sends, as a screen's red, green and blue
const LAM = [440, 470, 510, 550, 600, 650], N = 6, RAY = LAM.map((l) => 13.558e-3 * (550 / l) ** 4.08), OZ = [0.045, 0.141, 0.458, 1, 1.434, 0.639].map((v) => v * 1.881e-3), HR = 8, HM = 1.2;
const EYE = [[0.3483, 0.0230, 1.7471, 40 * 1.83], [0.1954, 0.0910, 1.2876, 35 * 2.0], [0.0093, 0.5030, 0.1582, 40 * 1.9], [0.4334, 0.9950, 0.0087, 45 * 1.87], [1.0622, 0.6310, 0.0008, 50 * 1.77], [0.2835, 0.1070, 0, 50 * 1.57]];
const SEE = (() => { const m = EYE.map(([x, y, z, w]) => [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.2040 * y + 1.0570 * z].map((v) => v * w)), t = [0, 1, 2].map((c) => m.reduce((a, r) => a + r[c], 0)); return m.map((r) => r.map((v, c) => v / t[c])); })();   // (sunlight above the air: white)
const seen = (L) => [0, 1, 2].map((c) => { let v = 0; for (let i = 0; i < N; i++) v += L[i] * SEE[i][c]; return max(0, v); });
const NT = 48, NH = 18, NM = 26, NMH = 5;              // the tables' sizes: the angle and height of what is left of a beam; the sun's height and ours for what is scattered many times
const muOf = (i) => { const u = i / (NT - 1) * 2 - 1; return u * abs(u); }, idx = (m) => (m < 0 ? -sqrt(-m) : sqrt(m)) * 0.5 + 0.5;   // (closest together at the horizon)
const kept = new Map();
PX.atmosphere = function (air = {}) {
  const haze = air.haze ?? 0.08, dust = air.dust || 0, ozone = (air.ozone ?? 300) / 300, high = air.high || 0, key = [haze.toFixed(3), dust.toFixed(2), ozone.toFixed(2), high.toFixed(3)].join();
  let A = kept.get(key); if (A) return A; if (kept.size > 24) kept.delete(kept.keys().next().value);
  // haze scatters a little more of the blue than of the red; dust and smoke keep some, the blue most
  const mie = LAM.map((l) => haze / HM * ((550 / l) ** 1.1 * (1 - dust) + dust)), keep = LAM.map((l) => 0.96 - dust * (0.05 + 0.28 * ((650 - l) / 210))), g = 0.76, hi = high / 6;
  const at = (h, o) => { const r = exp(-h / HR), m = exp(-h / HM), z = max(0, 1 - abs(h - 25) / 15) * ozone, s = max(0, 1 - abs(h - 20) / 5) * hi; for (let c = 0; c < N; c++) { const R = RAY[c] * r, M = mie[c] * m; o[c] = R; o[c + 6] = M * keep[c]; o[c + 12] = R + M + OZ[c] * z + s; o[c + 18] = s * 0.98; } return o; };
  const end = (r, mu) => { const b = r * mu, q = b * b - r * r + RG * RG; if (mu < 0 && q > 0) return [-b - sqrt(q), true]; return [-b + sqrt(max(0, b * b - r * r + RT * RT)), false]; };
  // what is left of a beam from a height along an angle to the top of the air
  const T = new Float32Array(NT * NH * N), o = new Float64Array(24);
  for (let j = 0; j < NH; j++) { const r = RG + 100 * (j / (NH - 1)) ** 2; for (let i = 0; i < NT; i++) { const mu = muOf(i), [L, ground] = end(r, mu), od = [0, 0, 0, 0, 0, 0]; if (!ground) { const n = 44; let p = 0; for (let k = 1; k <= n; k++) { const t = L * (k / n) ** 2, d = t - p, x = (t + p) / 2; p = t; at(max(0, sqrt(r * r + x * x + 2 * r * mu * x) - RG), o); for (let c = 0; c < N; c++) od[c] += o[c + 12] * d; } } for (let c = 0; c < N; c++) T[(j * NT + i) * N + c] = ground ? 0 : exp(-od[c]); } }
  const left = (r, mu, out) => { const h = max(0, r - RG), dip = -sqrt(max(0, 1 - (RG / r) ** 2)), v = sqrt(min(1, h / 100)) * (NH - 1), j = min(NH - 2, v | 0), w = v - j, u = max(0, min(1, idx(mu))) * (NT - 1), i = min(NT - 2, u | 0), a = u - i, gone = mu < dip - 0.0046 ? 0 : mu > dip + 0.0046 ? 1 : (mu - dip + 0.0046) / 0.0092;   // (the sun's disc half a degree wide, going down)
    for (let c = 0; c < N; c++) { const f = (J, I) => T[(J * NT + I) * N + c]; let x = (f(j, i) * (1 - a) + f(j, i + 1) * a) * (1 - w) + (f(j + 1, i) * (1 - a) + f(j + 1, i + 1) * a) * w; if (gone && !x) x = f(j + 1, min(NT - 1, i + 1)); out[c] = x * gone; } return out; };
  // the light scattered twice and more, at a height, by the sun's angle: as if even in every direction
  const M = new Float32Array(NM * NMH * N), s = new Float64Array(N), mAt = (i) => sin((-20 + 110 * (i / (NM - 1)) ** 1.5) * D), hAt = (j) => 40 * (j / (NMH - 1)) ** 2 + 0.02;
  for (let j = 0; j < NMH; j++) for (let i = 0; i < NM; i++) { const r = RG + hAt(j), ms = mAt(i), ss = sqrt(1 - ms * ms), L2 = [0, 0, 0, 0, 0, 0], F = [0, 0, 0, 0, 0, 0]; const nd = 16; for (let q = 0; q < nd; q++) { const mu = 1 - 2 * (q + 0.5) / nd, ph = q * 2.399963, sv = sqrt(1 - mu * mu), nu = mu * ms + sv * ss * cos(ph), [L, ground] = end(r, mu), n = 12, tr = [1, 1, 1, 1, 1, 1]; let p = 0;
      for (let k = 1; k <= n; k++) { const t = L * (k / n) ** 2, d = t - p, x = (t + p) / 2; p = t; const rx = sqrt(r * r + x * x + 2 * r * mu * x), m1 = max(-1, min(1, (r * ms + x * nu) / rx)); at(max(0, rx - RG), o); left(rx, m1, s); for (let c = 0; c < N; c++) { const sc = o[c] + o[c + 6] + o[c + 18], ex = o[c + 12], e = exp(-ex * d), S = sc * (1 - e) / max(1e-9, ex); L2[c] += tr[c] * S * s[c] / (4 * PI); F[c] += tr[c] * S; tr[c] *= e; } }
      if (ground) { const m1 = max(0, min(1, (r * ms + L * nu) / RG)); left(RG, m1, s); for (let c = 0; c < N; c++) L2[c] += tr[c] * s[c] * m1 * 0.2 / PI; } }
    for (let c = 0; c < N; c++) M[(j * NM + i) * N + c] = L2[c] / nd / (1 - min(0.95, F[c] / nd)); }
  const many = (h, mu, out) => { const e = Math.asin(max(-1, min(1, mu))) / D, u = max(0, min(1, (e + 20) / 110)) ** (1 / 1.5) * (NM - 1), i = min(NM - 2, u | 0), a = u - i, v = sqrt(min(1, max(0, h - 0.02) / 40)) * (NMH - 1), j = min(NMH - 2, v | 0), w = v - j; for (let c = 0; c < N; c++) { const f = (J, I) => M[(J * NM + I) * N + c]; out[c] = (f(j, i) * (1 - a) + f(j, i + 1) * a) * (1 - w) + (f(j + 1, i) * (1 - a) + f(j + 1, i + 1) * a) * w; } return out; };
  const m3 = new Float64Array(N);
  A = { sun: (el, km = 0) => { const out = [0, 0, 0, 0, 0, 0]; left(RG + max(0.005, km), sin(el * D), out); return seen(out); },
    sky(el, view, az) { const r = RG + 0.05, mu = sin(max(0.05, view) * D), sv = sqrt(1 - mu * mu), ms = sin(el * D), ss = sqrt(1 - ms * ms), nu = mu * ms + sv * ss * cos(az * D), [L] = end(r, mu), n = 36, tr = [1, 1, 1, 1, 1, 1], out = [0, 0, 0, 0, 0, 0]; let p = 0;
      const pr = 3 / (16 * PI) * (1 + nu * nu), ph = (G_) => 3 / (8 * PI) * (1 - G_ * G_) * (1 + nu * nu) / ((2 + G_ * G_) * (1 + G_ * G_ - 2 * G_ * nu) ** 1.5), pm = ph(g), pS = ph(0.6);
      for (let k = 1; k <= n; k++) { const t = L * (k / n) ** 2, d = t - p, x = (t + p) / 2; p = t; const rx = sqrt(r * r + x * x + 2 * r * mu * x), h = max(0, rx - RG), m1 = max(-1, min(1, (r * ms + x * nu) / rx)); at(h, o); left(rx, m1, s); many(h, m1, m3);
        for (let c = 0; c < N; c++) { const ex = o[c + 12], e = exp(-ex * d), S = (o[c] * pr + o[c + 6] * pm + o[c + 18] * pS) * s[c] + (o[c] + o[c + 6] + o[c + 18]) * m3[c]; out[c] += tr[c] * S * (1 - e) / max(1e-9, ex); tr[c] *= e; } }
      return seen(out); } };
  kept.set(key, A); return A;
};
})(typeof self !== "undefined" ? self : this);
