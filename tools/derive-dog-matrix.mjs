// Derives a dog-specific dichromat simulation matrix (linear sRGB -> linear sRGB).
// Run: node tools/derive-dog-matrix.mjs     (no dependencies; deterministic seed)
//
// Method (the "cone-catch regression" approach used for calibrated animal-vision imaging,
// e.g. Troscianko & Stevens 2015, micaToolbox):
// 1. Dog cone spectral sensitivities = Govardovskii et al. (2000) A1 templates,
//    lambda_max 429 nm (S) and 555 nm (L)  [Neitz, Geist & Jacobs 1989; Jacobs et al. 1993].
//    Dog lens ~transparent above 400 nm (t50 = 335 nm, Douglas & Jeffery 2014) -> no filter.
//    Check: these templates alone give a spectral neutral point of ~481 nm (Neitz: ~480 nm).
// 2. Generate many smooth, natural-like surface reflectance spectra (low-order Fourier +
//    sigmoid "pigment edge" spectra), lit by daylight (6504 K). For each: human linear sRGB
//    (via CIE 1931 CMFs) and dog cone catches (via templates).
// 3. Least-squares regression: dog cone catch ~ linear sRGB  (2x3 matrix), then von Kries
//    normalisation so D65 white excites both dog cones equally.
// 4. Rendering: for each pixel take the colour on the human blue-yellow plane R = G
//    (the plane Viénot, Brettel & Mollon 1999 use for red-green dichromats) that gives the
//    SAME dog-cone excitations -> 3x3 rank-2 matrix.
// 5. Report: fit quality, and the dominant wavelength of the hue the model renders as grey
//    (the "neutral" hue), compared with the Viénot 1999 human-deuteranope matrix.

const g = (l, mu, s1, s2) => { const s = l < mu ? s1 : s2; const t = (l - mu) / s; return Math.exp(-0.5 * t * t); };
// CIE 1931 2deg CMFs, analytic fit of Wyman, Sloan & Shirley (2013)
const xbar = l => 1.056 * g(l, 599.8, 37.9, 31.0) + 0.362 * g(l, 442.0, 16.0, 26.7) - 0.065 * g(l, 501.1, 20.4, 26.2);
const ybar = l => 0.821 * g(l, 568.8, 46.9, 40.5) + 0.286 * g(l, 530.9, 16.3, 31.1);
const zbar = l => 1.217 * g(l, 437.0, 11.8, 36.0) + 0.681 * g(l, 459.0, 26.0, 13.8);

function gov(l, lmax) { // Govardovskii et al. 2000, A1 alpha + beta band
  const x = lmax / l;
  const a = 0.8795 + 0.0459 * Math.exp(-((lmax - 300) ** 2) / 11940);
  const alpha = 1 / (Math.exp(69.7 * (a - x)) + Math.exp(28 * (0.922 - x)) + Math.exp(-14.9 * (1.104 - x)) + 0.674);
  const lmb = 189 + 0.315 * lmax, bb = -40.5 + 0.195 * lmax;
  return alpha + 0.26 * Math.exp(-(((l - lmb) / bb) ** 2));
}
const dogL = l => gov(l, 555), dogS = l => gov(l, 429);
const bbody = (l, T) => { const x = l * 1e-9; return 1 / (x ** 5 * (Math.exp(0.014388 / (x * T)) - 1)); };
const ILL = l => bbody(l, 6504) / bbody(560, 6504);

const XYZ2RGB = [[3.2404542, -1.5371385, -0.4985314], [-0.9692660, 1.8760108, 0.0415560], [0.0556434, -0.2040259, 1.0572252]];
const RGB2XYZ = [[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]];
const mv = (A, v) => A.map(r => r.reduce((s, x, k) => s + x * v[k], 0));
const mul = (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
function inv3(m) {
  const [a, b, c] = m[0], [d, e, f] = m[1], [p, h, i] = m[2];
  const A = e * i - f * h, B = -(d * i - f * p), C = d * h - e * p, det = a * A + b * B + c * C;
  return [[A, -(b * i - c * h), b * f - c * e], [B, a * i - c * p, -(a * f - c * d)], [C, -(a * h - b * p), a * e - b * d]].map(r => r.map(x => x / det));
}

const L = []; for (let l = 380; l <= 730; l += 2) L.push(l);
const tab = f => L.map(f);
const T = { x: tab(xbar), y: tab(ybar), z: tab(zbar), dL: tab(dogL), dS: tab(dogS), E: tab(ILL) };
const catchOf = (refl, w) => refl.reduce((s, r, i) => s + r * T.E[i] * w[i], 0);

// --- 0. neutral point straight from templates ---
{
  const rW = catchOf(L.map(() => 1), T.dS) / catchOf(L.map(() => 1), T.dL);
  let NP; for (let l = 420; l < 600; l += 0.25) if (dogS(l) / dogL(l) < rW) { NP = l; break; }
  console.log('spectral neutral point from dog cone templates (daylight):', NP, 'nm   [Neitz et al. 1989: ~480 nm]');
}

// --- 1. synthetic natural reflectances ---
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const spectraSet = [];
for (let n = 0; n < 6000; n++) {
  let r;
  if (n % 2 === 0) { // smooth Fourier spectrum (natural reflectances need ~3-8 basis functions)
    const K = 5, c = Array.from({ length: K }, (_, k) => (rnd() * 2 - 1) * 0.35 / (k + 1)), ph = Array.from({ length: K }, () => rnd() * Math.PI * 2);
    const base = 0.15 + rnd() * 0.6;
    r = L.map(l => base + c.reduce((s, ck, k) => s + ck * Math.cos((k + 1) * Math.PI * (l - 380) / 350 + ph[k]), 0));
  } else { // pigment edge (yellow/orange/red/green objects) or band
    const e = 400 + rnd() * 280, w = 8 + rnd() * 35, lo = rnd() * 0.3, hi = lo + rnd() * (1 - lo), up = rnd() < 0.7;
    const band = rnd() < 0.35, e2 = e + 40 + rnd() * 140;
    r = L.map(l => { let s = 1 / (1 + Math.exp(-(l - e) / w)); if (!up) s = 1 - s; if (band) s *= 1 / (1 + Math.exp((l - e2) / w)); return lo + (hi - lo) * s; });
  }
  r = r.map(v => Math.min(1, Math.max(0.01, v)));
  const XYZ = [catchOf(r, T.x), catchOf(r, T.y), catchOf(r, T.z)];
  spectraSet.push({ XYZ, dog: [catchOf(r, T.dL), catchOf(r, T.dS)] });
}
// white-balance XYZ so the perfect white reflector maps to sRGB (1,1,1)  (camera AWB)
const one = L.map(() => 1);
const rgbWhite = mv(XYZ2RGB, [catchOf(one, T.x), catchOf(one, T.y), catchOf(one, T.z)]);
const samples = spectraSet.map(s => ({ rgb: mv(XYZ2RGB, s.XYZ).map((v, i) => v / rgbWhite[i]), dog: s.dog }))
  .filter(s => s.rgb.every(v => v >= 0 && v <= 1));
console.log('natural-like spectra in sRGB gamut:', samples.length);

// --- 2/3. regression dog = W * rgb ---
function regress(idx) {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
  for (const s of samples) for (let i = 0; i < 3; i++) { b[i] += s.rgb[i] * s.dog[idx]; for (let j = 0; j < 3; j++) A[i][j] += s.rgb[i] * s.rgb[j]; }
  const w = mv(inv3(A), b);
  const mean = samples.reduce((a, s) => a + s.dog[idx], 0) / samples.length;
  let ssr = 0, sst = 0; for (const s of samples) { const p = w[0] * s.rgb[0] + w[1] * s.rgb[1] + w[2] * s.rgb[2]; ssr += (p - s.dog[idx]) ** 2; sst += (s.dog[idx] - mean) ** 2; }
  return { w, r2: 1 - ssr / sst };
}
const rL = regress(0), rS = regress(1);
console.log(`regression R^2: dog L555 = ${rL.r2.toFixed(4)}, dog S429 = ${rS.r2.toFixed(4)}`);
let D = [rL.w, rS.w].map(r => { const s = r[0] + r[1] + r[2]; return r.map(v => v / s); });
console.log('dog cone excitation from linear sRGB (rows L555, S429), von Kries to white:');
D.forEach(r => console.log('  ', r.map(v => v.toFixed(5)).join(', ')));

// --- 4. projection onto plane R = G ---
const P = [[D[0][0] + D[0][1], D[0][2]], [D[1][0] + D[1][1], D[1][2]]];
const det = P[0][0] * P[1][1] - P[0][1] * P[1][0];
const AB = mul([[P[1][1] / det, -P[0][1] / det], [-P[1][0] / det, P[0][0] / det]], D);
const M = [AB[0], AB[0], AB[1]];
console.log('\nDOG simulation matrix (linear sRGB -> linear sRGB), row-major:');
M.forEach(r => console.log('  [', r.map(v => v.toFixed(5)).join(', '), ']  rowsum', (r[0] + r[1] + r[2]).toFixed(4)));

// --- 5. dominant wavelength of the hue rendered as grey ---
// Colours white + k*n (n = null vector of the chromatic row) are rendered grey.
function greyHue(Mat) {
  // chromatic coordinate = row2 - row0 ; find n with (row2-row0).n = 0 that lies in the "blue-green / red-purple" plane:
  const c = Mat[2].map((v, i) => v - Mat[0][i]);
  // search hue circle around white in linear RGB for the direction(s) that keep chroma 0 while having max human chroma
  const res = [];
  for (let a = 0; a < 360; a += 0.05) {
    const t = a * Math.PI / 180;
    const u = [Math.cos(t), Math.cos(t - 2.0944), Math.cos(t + 2.0944)]; // isoluminant-ish direction
    const v = c[0] * u[0] + c[1] * u[1] + c[2] * u[2];
    res.push({ a, v, u });
  }
  const zeros = []; for (let i = 1; i < res.length; i++) if (Math.sign(res[i].v) !== Math.sign(res[i - 1].v)) zeros.push(res[i].u);
  return zeros.map(u => dominantWavelength(u.map(x => 1 + 0.2 * x)));
}
function dominantWavelength(rgb) {
  const XYZ = mv(RGB2XYZ, rgb), s = XYZ[0] + XYZ[1] + XYZ[2], x = XYZ[0] / s, y = XYZ[1] / s;
  const xw = 0.3127, yw = 0.3290, ang = Math.atan2(y - yw, x - xw);
  let best = null;
  for (let l = 400; l <= 700; l += 0.5) {
    const X = xbar(l), Y = ybar(l), Z = zbar(l), S = X + Y + Z;
    const d = Math.abs(((Math.atan2(Y / S - yw, X / S - xw) - ang + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
    if (!best || d < best.d) best = { d, l };
  }
  return best.d < 0.02 ? `${best.l} nm` : `purple (complementary of ${complementary(ang)} nm)`;
}
function complementary(ang) { return dominantWavelengthAngle(ang + Math.PI); }
function dominantWavelengthAngle(ang) {
  const xw = 0.3127, yw = 0.3290; let best = null;
  for (let l = 400; l <= 700; l += 0.5) { const X = xbar(l), Y = ybar(l), Z = zbar(l), S = X + Y + Z;
    const d = Math.abs(((Math.atan2(Y / S - yw, X / S - xw) - ang + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); if (!best || d < best.d) best = { d, l }; }
  return best.l;
}
const VIENOT = [[0.29275, 0.70725, 0], [0.29275, 0.70725, 0], [-0.02234, 0.02234, 1]];
console.log('\nhues rendered as grey (dominant wavelength of the confusion axis):');
console.log('  dog model     :', greyHue(M).join('  |  '));
console.log('  Viénot deutan :', greyHue(VIENOT).join('  |  '));

const toLin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const toS = v => { v = Math.min(1, Math.max(0, v)); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)); };
const sim = (Mat, c) => mv(Mat, c.map(toLin)).map(toS);
console.log('\ncolour     input            dog-model        vienot-deutan');
for (const [n, c] of [['red', [255, 0, 0]], ['green', [0, 160, 0]], ['blue', [0, 0, 255]], ['yellow', [255, 255, 0]], ['orange', [255, 140, 0]], ['purple', [128, 0, 128]], ['cyan', [0, 200, 200]], ['teal', [0, 128, 128]], ['grass', [80, 140, 50]], ['sky', [120, 170, 230]], ['white', [255, 255, 255]]])
  console.log(n.padEnd(10), JSON.stringify(c).padEnd(16), JSON.stringify(sim(M, c)).padEnd(16), JSON.stringify(sim(VIENOT, c)));

console.log('\nGLSL (column-major) mat3:');
console.log(`mat3(${[0, 1, 2].map(j => M.map(r => r[j].toFixed(5)).join(', ')).join(',   ')})`);
