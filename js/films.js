// FilmLab — film simulation definitions + 3D LUT generator
// Each preset is a recipe applied in display (gamma) space and baked into a 33^3 LUT.
'use strict';

const LUT_SIZE = 33;

// ---------- helpers ----------
function monotoneCurve(points) {
  // Fritsch–Carlson monotone cubic through [[x,y],...]
  const n = points.length;
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return x => {
    if (x <= xs[0]) return ys[0] + (x - xs[0]) * m[0];
    if (x >= xs[n - 1]) return ys[n - 1] + (x - xs[n - 1]) * m[n - 1];
    let i = 0; while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
function rgb2hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) {
    if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return [h, mx > 0 ? d / mx : 0, mx];
}
function hsv2rgb(h, s, v) {
  h = ((h % 360) + 360) % 360;
  const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
  let r, g, b;
  if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m];
}
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// Standard hue centers (degrees)
const H = { red: 0, orange: 30, yellow: 55, green: 115, aqua: 180, blue: 220, purple: 275, magenta: 320 };

// ---------- presets ----------
// curve: master tone curve; r/g/b: channel curves; sat; warm (+ = warmer); tint (+ = magenta)
// hue: [{h, w, dh, s, v}] selective adjustments; split: shadow/highlight color offsets
// fade: black lift; mono: B&W weights; fx: recommended grain/halation/bloom/vignette
const FILMS = [
  // ===== Color negative =====
  { id: 'portra160', name: 'Portra 160', group: 'neg', desc: 'Soft, flattering skin, gentle color',
    curve: [[0, .035], [.25, .245], [.5, .515], [.75, .77], [1, .97]], sat: .88, warm: .015,
    hue: [{ h: H.orange, w: 35, s: 1.0, v: .03 }, { h: H.green, w: 45, dh: -8, s: .78 }, { h: H.blue, w: 40, s: .88 }],
    split: { sh: [0, .012, .018], hi: [.015, .008, 0] }, fade: .02, fx: { grain: 12, grainSize: 25 } },
  { id: 'portra400', name: 'Portra 400', group: 'neg', desc: 'Slightly warm, the classic portrait film',
    curve: [[0, .03], [.25, .24], [.5, .52], [.75, .78], [1, .975]], sat: .94, warm: .03,
    hue: [{ h: H.orange, w: 35, s: 1.03, v: .035 }, { h: H.yellow, w: 30, dh: -4 }, { h: H.green, w: 45, dh: -10, s: .8 }, { h: H.blue, w: 40, dh: -4, s: .9 }],
    split: { sh: [-.005, .012, .02], hi: [.02, .01, -.005] }, fade: .02, fx: { grain: 18, grainSize: 30, halation: 8 } },
  { id: 'portra800', name: 'Portra 800', group: 'neg', desc: 'Warm, more contrast, visible grain',
    curve: [[0, .025], [.25, .22], [.5, .52], [.75, .8], [1, .98]], sat: 1.0, warm: .045,
    hue: [{ h: H.orange, w: 35, s: 1.05, v: .03 }, { h: H.green, w: 45, dh: -10, s: .82 }, { h: H.blue, w: 40, s: .92 }],
    split: { sh: [0, .015, .02], hi: [.025, .012, 0] }, fade: .015, fx: { grain: 28, grainSize: 40, halation: 12 } },
  { id: 'ektar100', name: 'Ektar 100', group: 'neg', desc: 'Vivid color, great for landscapes',
    curve: [[0, .01], [.25, .2], [.5, .5], [.75, .8], [1, .99]], sat: 1.28, warm: .02,
    hue: [{ h: H.red, w: 30, s: 1.15 }, { h: H.orange, w: 30, s: 1.1 }, { h: H.blue, w: 45, dh: 6, s: 1.15, v: -.05 }, { h: H.green, w: 45, dh: -4, s: 1.05 }],
    fade: .005, fx: { grain: 8, grainSize: 20 } },
  { id: 'gold200', name: 'Gold 200', group: 'neg', desc: 'Golden warmth, nostalgic summer',
    curve: [[0, .04], [.25, .25], [.5, .53], [.75, .79], [1, .96]], sat: 1.08, warm: .07,
    hue: [{ h: H.yellow, w: 40, s: 1.12, v: .03 }, { h: H.green, w: 45, dh: -14, s: .85 }, { h: H.blue, w: 40, s: .85 }],
    split: { sh: [.01, .008, -.01], hi: [.035, .02, -.02] }, fade: .03, fx: { grain: 22, grainSize: 35, halation: 10 } },
  { id: 'colorplus200', name: 'ColorPlus 200', group: 'neg', desc: 'Warm, faded, budget classic',
    curve: [[0, .06], [.25, .27], [.5, .53], [.75, .77], [1, .94]], sat: .95, warm: .06,
    hue: [{ h: H.red, w: 30, s: 1.05 }, { h: H.blue, w: 40, s: .75, dh: -6 }, { h: H.green, w: 45, dh: -12, s: .8 }],
    split: { sh: [.015, .005, -.005], hi: [.03, .015, -.015] }, fade: .05, fx: { grain: 26, grainSize: 40, vignette: 10 } },
  { id: 'ultramax400', name: 'UltraMax 400', group: 'neg', desc: 'Bold, warm, punchy reds',
    curve: [[0, .025], [.25, .22], [.5, .51], [.75, .79], [1, .97]], sat: 1.15, warm: .045,
    hue: [{ h: H.red, w: 30, s: 1.15 }, { h: H.orange, w: 30, v: .02 }, { h: H.blue, w: 40, s: .95 }, { h: H.green, w: 45, dh: -6 }],
    split: { hi: [.02, .01, -.01] }, fade: .02, fx: { grain: 26, grainSize: 38, halation: 8 } },
  { id: 'superia400', name: 'Superia 400', group: 'neg', desc: 'Cool, signature Fuji greens',
    curve: [[0, .03], [.25, .23], [.5, .51], [.75, .78], [1, .97]], sat: 1.06, warm: -.02, tint: -.015,
    hue: [{ h: H.green, w: 50, dh: 10, s: 1.15 }, { h: H.red, w: 30, dh: 4, s: 1.05 }, { h: H.blue, w: 40, dh: -4 }, { h: H.orange, w: 30, s: .95 }],
    split: { sh: [-.01, .02, .015], hi: [0, .008, .005] }, fade: .025, fx: { grain: 24, grainSize: 35 } },
  { id: 'pro400h', name: 'Pro 400H', group: 'neg', desc: 'Pastel, minty greens, airy',
    curve: [[0, .06], [.25, .28], [.5, .55], [.75, .79], [1, .96]], sat: .84, warm: -.01,
    hue: [{ h: H.green, w: 50, dh: 18, s: .82, v: .03 }, { h: H.orange, w: 35, dh: -3, s: .95, v: .04 }, { h: H.blue, w: 45, dh: -8, s: .85, v: .03 }],
    split: { sh: [-.01, .015, .02], hi: [0, .012, .015] }, fade: .05, fx: { grain: 14, grainSize: 28 } },
  { id: 'c200', name: 'Fuji C200', group: 'neg', desc: 'Cool, soft greens, everyday',
    curve: [[0, .035], [.25, .24], [.5, .52], [.75, .78], [1, .965]], sat: 1.0, warm: -.025, tint: -.02,
    hue: [{ h: H.green, w: 45, dh: 8, s: 1.05 }, { h: H.blue, w: 40, s: .95 }],
    split: { sh: [-.01, .015, .01] }, fade: .03, fx: { grain: 22, grainSize: 35 } },

  // ===== Slide film =====
  { id: 'velvia50', name: 'Velvia 50', group: 'slide', desc: 'Highly saturated, deep blue skies',
    curve: [[0, 0], [.25, .17], [.5, .48], [.75, .82], [1, 1]], sat: 1.45, tint: .015,
    hue: [{ h: H.blue, w: 45, dh: 6, s: 1.15, v: -.08 }, { h: H.green, w: 50, dh: 4, s: 1.15, v: -.03 }, { h: H.red, w: 30, s: 1.1 }, { h: H.purple, w: 40, s: 1.15 }],
    fx: { grain: 5, grainSize: 18, vignette: 8 } },
  { id: 'provia100', name: 'Provia 100F', group: 'slide', desc: 'Neutral, clean, accurate',
    curve: [[0, .005], [.25, .21], [.5, .5], [.75, .8], [1, .995]], sat: 1.15,
    hue: [{ h: H.blue, w: 45, s: 1.08, v: -.03 }], fx: { grain: 5, grainSize: 18 } },
  { id: 'astia100', name: 'Astia 100F', group: 'slide', desc: 'Soft, kind to skin tones',
    curve: [[0, .015], [.25, .235], [.5, .51], [.75, .78], [1, .98]], sat: 1.05, warm: .01,
    hue: [{ h: H.orange, w: 35, s: .95, v: .03 }, { h: H.blue, w: 45, s: 1.08 }], fx: { grain: 5, grainSize: 18 } },
  { id: 'e100', name: 'Ektachrome E100', group: 'slide', desc: 'Clean, slightly cool, vivid blues',
    curve: [[0, .005], [.25, .2], [.5, .5], [.75, .81], [1, 1]], sat: 1.2, warm: -.02,
    hue: [{ h: H.blue, w: 45, dh: -4, s: 1.15 }, { h: H.aqua, w: 40, s: 1.1 }, { h: H.orange, w: 30, s: 1.0 }], fx: { grain: 6, grainSize: 18 } },
  { id: 'chrome', name: 'Classic Chrome', group: 'slide', desc: 'Muted, contrasty, documentary look',
    curve: [[0, .02], [.25, .19], [.5, .49], [.75, .8], [1, .98]], sat: .72,
    hue: [{ h: H.blue, w: 45, dh: -10, s: .9, v: -.04 }, { h: H.red, w: 30, s: .85 }, { h: H.green, w: 50, dh: -10, s: .75 }, { h: H.orange, w: 30, s: 1.05 }],
    split: { sh: [-.01, .01, .02], hi: [.015, .01, 0] }, fx: { grain: 8, grainSize: 22 } },

  // ===== Cinema =====
  { id: 'cine800t', name: 'CineStill 800T', group: 'cine', desc: 'Cool tungsten, red halation around lights',
    curve: [[0, .03], [.25, .22], [.5, .51], [.75, .8], [1, .985]], sat: 1.05, warm: -.08, tint: .01,
    hue: [{ h: H.orange, w: 40, dh: -4, s: 1.1, v: .03 }, { h: H.blue, w: 50, dh: -10, s: 1.1 }, { h: H.green, w: 50, dh: 20, s: .85 }],
    split: { sh: [-.02, .015, .035], hi: [.03, .01, -.01] }, fade: .02, fx: { grain: 30, grainSize: 40, halation: 70, bloom: 15 } },
  { id: 'cine50d', name: 'CineStill 50D', group: 'cine', desc: 'Daylight, clean, slightly cool',
    curve: [[0, .015], [.25, .22], [.5, .51], [.75, .79], [1, .985]], sat: 1.1, warm: -.02,
    hue: [{ h: H.blue, w: 45, s: 1.1 }, { h: H.orange, w: 30, v: .02 }], split: { sh: [-.01, .005, .015] }, fade: .01,
    fx: { grain: 8, grainSize: 22, halation: 35 } },
  { id: 'vision250d', name: 'Vision3 250D', group: 'cine', desc: 'Soft, wide latitude, cinematic color',
    curve: [[0, .05], [.25, .26], [.5, .52], [.75, .76], [1, .94]], sat: .9, warm: .015,
    hue: [{ h: H.orange, w: 35, s: 1.05 }, { h: H.blue, w: 45, dh: -8, s: .95 }, { h: H.green, w: 50, dh: 10, s: .85 }],
    split: { sh: [-.015, .01, .025], hi: [.02, .01, -.005] }, fade: .04, fx: { grain: 16, grainSize: 30, halation: 15 } },
  { id: 'tealorange', name: 'Teal & Orange', group: 'cine', desc: 'Blockbuster movie look',
    curve: [[0, .02], [.25, .2], [.5, .5], [.75, .8], [1, .98]], sat: 1.05,
    hue: [{ h: H.orange, w: 45, s: 1.15, v: .02 }, { h: H.blue, w: 60, dh: -25, s: 1.1 }, { h: H.green, w: 50, dh: 45, s: .7 }, { h: H.aqua, w: 40, s: 1.15 }],
    split: { sh: [-.03, .015, .045], hi: [.035, .015, -.02] }, fx: { grain: 10, grainSize: 25 } },
  { id: 'bleach', name: 'Bleach Bypass', group: 'cine', desc: 'Desaturated, harsh contrast',
    curve: [[0, 0], [.25, .15], [.5, .48], [.75, .85], [1, 1]], sat: .45, split: { sh: [-.005, .005, .01] },
    fx: { grain: 20, grainSize: 30, vignette: 20 } },

  // ===== Black & white =====
  { id: 'trix400', name: 'Tri-X 400', group: 'bw', desc: 'Contrasty, gritty, street',
    mono: [.3, .59, .11], curve: [[0, .02], [.25, .17], [.5, .48], [.75, .84], [1, 1]], fx: { grain: 40, grainSize: 45 } },
  { id: 'hp5', name: 'HP5 Plus', group: 'bw', desc: 'Softer, wide grey range',
    mono: [.25, .65, .1], curve: [[0, .04], [.25, .22], [.5, .5], [.75, .78], [1, .98]], fx: { grain: 32, grainSize: 40 } },
  { id: 'tmax100', name: 'T-Max 100', group: 'bw', desc: 'Fine grain, sharp, deep blacks',
    mono: [.27, .62, .11], curve: [[0, 0], [.25, .2], [.5, .5], [.75, .81], [1, 1]], fx: { grain: 10, grainSize: 20 } },
  { id: 'delta3200', name: 'Delta 3200', group: 'bw', desc: 'Huge grain, night, moody',
    mono: [.25, .65, .1], curve: [[0, .07], [.25, .25], [.5, .5], [.75, .77], [1, .96]], fx: { grain: 62, grainSize: 65 } },
  { id: 'acros100', name: 'Acros 100', group: 'bw', desc: 'Deep blacks, dark skies (light red filter)',
    mono: [.45, .45, .1], curve: [[0, 0], [.25, .18], [.5, .49], [.75, .82], [1, 1]], fx: { grain: 8, grainSize: 18 } },

  // ===== Creative =====
  { id: 'disposable', name: 'Disposable Camera', group: 'style', desc: 'Flash, warm, vivid, chunky grain',
    curve: [[0, .05], [.25, .27], [.5, .56], [.75, .82], [1, .97]], sat: 1.18, warm: .05,
    hue: [{ h: H.green, w: 50, dh: -10, s: 1.1 }, { h: H.red, w: 30, s: 1.1 }],
    split: { sh: [-.01, .025, .005], hi: [.025, .015, -.01] }, fade: .04, fx: { grain: 34, grainSize: 45, vignette: 32, halation: 10 } },
  { id: 'lomo', name: 'Lomo', group: 'style', desc: 'Vivid, heavy vignette, strong contrast',
    curve: [[0, 0], [.25, .14], [.5, .5], [.75, .86], [1, 1]], sat: 1.35,
    b: [[0, .06], [.5, .48], [1, .9]], hue: [{ h: H.blue, w: 50, dh: -15, s: 1.1 }],
    fx: { grain: 22, grainSize: 35, vignette: 60 } },
  { id: 'polaroid', name: 'Polaroid', group: 'style', desc: 'Faded, cyan shadows, creamy highlights',
    curve: [[0, .1], [.25, .3], [.5, .54], [.75, .77], [1, .93]], sat: .85, warm: .02,
    hue: [{ h: H.blue, w: 50, dh: -8 }, { h: H.green, w: 50, dh: 15, s: .8 }],
    split: { sh: [-.03, .015, .04], hi: [.03, .02, -.015] }, fade: .03, fx: { grain: 12, grainSize: 30, vignette: 15 } },
  { id: 'instax', name: 'Instax', group: 'style', desc: 'Bright, clean, slightly cool',
    curve: [[0, .06], [.25, .29], [.5, .57], [.75, .82], [1, .97]], sat: 1.06, warm: -.02,
    hue: [{ h: H.green, w: 45, dh: 8 }, { h: H.orange, w: 35, v: .03 }], split: { sh: [-.01, .01, .02] }, fade: .02,
    fx: { grain: 10, grainSize: 28, vignette: 10 } },
  { id: 'expired', name: 'Expired Film', group: 'style', desc: 'Color shifts, faded, lots of grain',
    curve: [[0, .09], [.25, .3], [.5, .53], [.75, .75], [1, .9]], sat: .8, warm: .03, tint: .03,
    r: [[0, .03], [.5, .52], [1, .97]], g: [[0, 0], [.5, .49], [1, .94]],
    split: { sh: [.03, -.005, .03], hi: [.03, .025, -.03] }, fade: .03, fx: { grain: 40, grainSize: 50, vignette: 18 } },
  { id: 'crossprocess', name: 'Cross Process', group: 'style', desc: 'Cross-processed, strong cyan-yellow',
    curve: [[0, .02], [.25, .2], [.5, .5], [.75, .82], [1, 1]], sat: 1.25,
    r: [[0, 0], [.25, .18], [.5, .52], [.75, .85], [1, 1]], g: [[0, .02], [.5, .52], [1, .98]], b: [[0, .12], [.25, .27], [.5, .45], [.75, .62], [1, .78]],
    fx: { grain: 16, grainSize: 30, vignette: 20 } },

  // ===== Landscape =====
  { id: 'land_vivid', name: 'Vivid Landscape', group: 'land', desc: 'Deep skies, fresh foliage, punchy',
    curve: [[0, .01], [.25, .21], [.5, .5], [.75, .8], [1, .99]], sat: 1.22,
    hue: [{ h: H.blue, w: 45, dh: 4, s: 1.2, v: -.07 }, { h: H.aqua, w: 35, s: 1.15 }, { h: H.green, w: 50, dh: 4, s: 1.15, v: -.02 }, { h: H.yellow, w: 30, s: 1.1 }],
    split: { hi: [.01, .006, 0] }, fx: { vignette: 8 } },
  { id: 'land_golden', name: 'Golden Hour', group: 'land', desc: 'Golden sunset light, soft violet shadows',
    curve: [[0, .02], [.25, .23], [.5, .52], [.75, .8], [1, .985]], sat: 1.12, warm: .08,
    hue: [{ h: H.orange, w: 40, s: 1.15, v: .03 }, { h: H.yellow, w: 35, dh: -6, s: 1.15 }, { h: H.green, w: 50, dh: -15, s: .9 }, { h: H.blue, w: 45, dh: 10, s: .9 }],
    split: { sh: [.01, -.005, .025], hi: [.04, .02, -.025] }, fx: { bloom: 12, vignette: 15 } },
  { id: 'land_bluehour', name: 'Blue Hour', group: 'land', desc: 'Cool dusk, glowing warm lights',
    curve: [[0, .02], [.25, .21], [.5, .5], [.75, .8], [1, .99]], sat: 1.1, warm: -.07,
    hue: [{ h: H.blue, w: 50, dh: 6, s: 1.2 }, { h: H.orange, w: 40, s: 1.25, v: .04 }, { h: H.purple, w: 40, dh: -10, s: 1.1 }],
    split: { sh: [-.01, .005, .03] }, fx: { bloom: 15, vignette: 12 } },
  { id: 'land_tropical', name: 'Tropical', group: 'land', desc: 'Emerald greens, forests & mountains',
    curve: [[0, .015], [.25, .22], [.5, .51], [.75, .8], [1, .985]], sat: 1.12,
    hue: [{ h: H.green, w: 55, dh: 14, s: 1.18, v: -.04 }, { h: H.yellow, w: 30, dh: 8, s: .95 }, { h: H.aqua, w: 40, s: 1.15 }, { h: H.blue, w: 45, s: 1.1, v: -.03 }],
    split: { sh: [-.015, .01, .02] }, fade: .01, fx: { vignette: 10 } },
  { id: 'land_ocean', name: 'Sea & Sky', group: 'land', desc: 'Clear turquoise water, warm sand',
    curve: [[0, .01], [.25, .22], [.5, .52], [.75, .81], [1, .99]], sat: 1.15, warm: .01,
    hue: [{ h: H.aqua, w: 45, dh: 4, s: 1.3 }, { h: H.blue, w: 45, dh: -6, s: 1.15 }, { h: H.orange, w: 35, s: .95, v: .04 }, { h: H.green, w: 45, dh: 18, s: 1.05 }],
    fx: {} },
  { id: 'land_moody', name: 'Misty Moody', group: 'land', desc: 'Moody, olive greens, cool shadows',
    curve: [[0, .04], [.25, .2], [.5, .46], [.75, .74], [1, .93]], sat: .74, warm: -.01,
    hue: [{ h: H.green, w: 55, dh: -18, s: .7, v: -.06 }, { h: H.yellow, w: 30, dh: -6, s: .8 }, { h: H.blue, w: 45, dh: -8, s: .85 }, { h: H.orange, w: 30, s: 1.0 }],
    split: { sh: [-.02, .01, .03], hi: [.01, .008, 0] }, fade: .03, fx: { grain: 10, vignette: 25 } },
  { id: 'land_autumn', name: 'Autumn', group: 'land', desc: 'Leaves turned gold & orange, warm',
    curve: [[0, .02], [.25, .22], [.5, .51], [.75, .79], [1, .98]], sat: 1.15, warm: .05,
    hue: [{ h: H.green, w: 60, dh: -32, s: .95 }, { h: H.yellow, w: 35, dh: -8, s: 1.15 }, { h: H.orange, w: 35, s: 1.2 }, { h: H.blue, w: 45, s: .85 }],
    split: { sh: [.01, 0, .015], hi: [.025, .012, -.015] }, fx: { vignette: 12 } },
  { id: 'land_travel', name: 'Travel Matte', group: 'land', desc: 'Soft faded travel-blog look',
    curve: [[0, .07], [.25, .27], [.5, .53], [.75, .77], [1, .95]], sat: .92, warm: .02,
    hue: [{ h: H.blue, w: 45, dh: -6, s: .9 }, { h: H.green, w: 50, dh: 10, s: .82 }, { h: H.orange, w: 35, v: .03 }],
    split: { sh: [-.015, .012, .025], hi: [.015, .01, -.005] }, fade: .02, fx: { grain: 8 } },
  { id: 'land_neon', name: 'Neon Nights', group: 'land', desc: 'Pink–cyan neon, city at night',
    curve: [[0, .01], [.25, .18], [.5, .5], [.75, .83], [1, 1]], sat: 1.2, warm: -.04, tint: .03,
    hue: [{ h: H.magenta, w: 50, s: 1.3, v: .04 }, { h: H.aqua, w: 45, s: 1.3 }, { h: H.blue, w: 45, dh: -10, s: 1.15 }, { h: H.green, w: 50, dh: 40, s: .8 }],
    split: { sh: [-.01, .01, .04], hi: [.02, 0, .02] }, fx: { bloom: 20, halation: 15, grain: 10 } },
  { id: 'land_nordic', name: 'Nordic', group: 'land', desc: 'Cool, bright, minimal, muted',
    curve: [[0, .05], [.25, .28], [.5, .55], [.75, .8], [1, .97]], sat: .7, warm: -.04,
    hue: [{ h: H.blue, w: 50, dh: -6, s: .9 }, { h: H.green, w: 50, dh: 15, s: .65 }, { h: H.orange, w: 35, s: .85 }],
    split: { sh: [-.01, .005, .02] }, fade: .02, fx: {} },

  // ===== Portrait =====
  { id: 'pt_soft', name: 'Soft Glow Skin', group: 'portrait', desc: 'Korean style: bright rosy skin, gentle',
    curve: [[0, .05], [.25, .29], [.5, .57], [.75, .81], [1, .97]], sat: .9, tint: .01,
    hue: [{ h: H.orange, w: 40, dh: -4, s: .85, v: .07 }, { h: H.red, w: 30, s: .95, v: .03 }, { h: H.green, w: 50, dh: 12, s: .75 }, { h: H.yellow, w: 30, s: .85 }],
    split: { sh: [0, .008, .015], hi: [.012, .006, .006] }, fade: .03, fx: { bloom: 10 } },
  { id: 'pt_warm', name: 'Warm Skin', group: 'portrait', desc: 'Healthy sun-kissed skin',
    curve: [[0, .02], [.25, .23], [.5, .52], [.75, .79], [1, .98]], sat: 1.04, warm: .05,
    hue: [{ h: H.orange, w: 40, s: 1.06, v: .03 }, { h: H.green, w: 50, dh: -10, s: .85 }, { h: H.blue, w: 45, s: .9 }],
    split: { hi: [.025, .012, -.012] }, fade: .01, fx: { grain: 6 } },
  { id: 'pt_peach', name: 'Peach', group: 'portrait', desc: 'Sweet peachy-pink tones',
    curve: [[0, .04], [.25, .26], [.5, .55], [.75, .8], [1, .97]], sat: .95, warm: .02, tint: .03,
    hue: [{ h: H.orange, w: 40, dh: -6, s: .95, v: .05 }, { h: H.red, w: 30, dh: 5, s: 1.0 }, { h: H.green, w: 50, dh: 15, s: .75 }, { h: H.blue, w: 45, dh: 15, s: .85 }],
    split: { sh: [.01, 0, .015], hi: [.025, .008, .01] }, fade: .03, fx: { bloom: 8 } },
  { id: 'pt_airy', name: 'Japanese Airy', group: 'portrait', desc: 'Bright, airy, soft mint',
    curve: [[0, .07], [.25, .31], [.5, .58], [.75, .82], [1, .97]], sat: .82, warm: -.02,
    hue: [{ h: H.green, w: 55, dh: 20, s: .75, v: .04 }, { h: H.blue, w: 45, dh: -6, s: .85, v: .04 }, { h: H.orange, w: 35, s: .9, v: .04 }],
    split: { sh: [-.01, .015, .02], hi: [0, .008, .01] }, fade: .04, fx: { grain: 6 } },
  { id: 'pt_filmic', name: 'Film Portrait', group: 'portrait', desc: 'Portra-like skin, pastel background',
    curve: [[0, .045], [.25, .25], [.5, .53], [.75, .78], [1, .96]], sat: .9, warm: .025,
    hue: [{ h: H.orange, w: 38, s: 1.0, v: .04 }, { h: H.green, w: 50, dh: 12, s: .72 }, { h: H.blue, w: 45, dh: -8, s: .82 }],
    split: { sh: [-.01, .012, .02], hi: [.02, .01, 0] }, fade: .03, fx: { grain: 16, grainSize: 30, halation: 6 } },
  { id: 'pt_cinema', name: 'Cinematic', group: 'portrait', desc: 'Warm skin, teal background, depth',
    curve: [[0, .02], [.25, .2], [.5, .5], [.75, .8], [1, .98]], sat: 1.0,
    hue: [{ h: H.orange, w: 40, s: 1.05, v: .02 }, { h: H.blue, w: 55, dh: -20, s: 1.05 }, { h: H.green, w: 55, dh: 35, s: .75 }, { h: H.yellow, w: 30, dh: -6, s: .9 }],
    split: { sh: [-.025, .012, .035], hi: [.025, .012, -.012] }, fx: { grain: 10, vignette: 18 } },
  { id: 'pt_moody', name: 'Dark & Moody', group: 'portrait', desc: 'Low-key, dark background, warm skin',
    curve: [[0, .02], [.25, .15], [.5, .44], [.75, .76], [1, .95]], sat: .8,
    hue: [{ h: H.orange, w: 40, s: .95, v: .02 }, { h: H.green, w: 55, dh: -12, s: .6, v: -.08 }, { h: H.blue, w: 50, dh: -8, s: .75, v: -.06 }],
    split: { sh: [-.01, .008, .02], hi: [.015, .008, 0] }, fade: .02, fx: { grain: 14, vignette: 35 } },
  { id: 'pt_wedding', name: 'Pastel Wedding', group: 'portrait', desc: 'Very bright, soft, lightly warm, elegant',
    curve: [[0, .07], [.25, .32], [.5, .59], [.75, .82], [1, .97]], sat: .85, warm: .025,
    hue: [{ h: H.orange, w: 40, s: .9, v: .05 }, { h: H.green, w: 50, dh: 10, s: .7, v: .04 }, { h: H.blue, w: 45, s: .8, v: .03 }],
    split: { hi: [.02, .012, 0] }, fade: .03, fx: { bloom: 15 } },
  { id: 'pt_vintage', name: 'Vintage Sepia', group: 'portrait', desc: 'Classic brown tones, old photo',
    curve: [[0, .06], [.25, .26], [.5, .52], [.75, .76], [1, .92]], sat: .55, warm: .05,
    split: { sh: [.02, .005, -.01], hi: [.035, .02, -.02] }, fade: .04, fx: { grain: 22, grainSize: 40, vignette: 30 } },
  { id: 'pt_bw', name: 'B&W Portrait', group: 'portrait', desc: 'Bright smooth skin, medium contrast',
    mono: [.42, .48, .1], curve: [[0, .03], [.25, .23], [.5, .53], [.75, .8], [1, .98]], fx: { grain: 12, grainSize: 25, vignette: 15 } },
];

const FILM_GROUPS = [
  { id: 'portrait', name: 'Portrait' },
  { id: 'land', name: 'Landscape' },
  { id: 'neg', name: 'Color Negative' },
  { id: 'slide', name: 'Slide Film' },
  { id: 'cine', name: 'Cinema' },
  { id: 'bw', name: 'Black & White' },
  { id: 'style', name: 'Creative' },
];

function compileFilm(f) {
  const id = x => x;
  const curve = f.curve ? monotoneCurve(f.curve) : id;
  const cr = f.r ? monotoneCurve(f.r) : id, cg = f.g ? monotoneCurve(f.g) : id, cb = f.b ? monotoneCurve(f.b) : id;
  const sat = f.sat ?? 1, warm = f.warm || 0, tint = f.tint || 0, fade = f.fade || 0;
  const hue = f.hue || [], split = f.split || {};
  return (r, g, b) => {
    if (f.mono) {
      let l = r * f.mono[0] + g * f.mono[1] + b * f.mono[2];
      l = clamp01(curve(clamp01(l)));
      l = fade + l * (1 - fade);
      return [l, l, l];
    }
    // white balance shift
    r *= 1 + warm; b *= 1 - warm; g *= 1 - tint;
    r = cr(clamp01(r)); g = cg(clamp01(g)); b = cb(clamp01(b));
    // selective hue/sat/value
    if (hue.length) {
      let [h, s, v] = rgb2hsv(clamp01(r), clamp01(g), clamp01(b));
      let dh = 0, sm = 1, dv = 0;
      for (const a of hue) {
        let dist = Math.abs(h - a.h); if (dist > 180) dist = 360 - dist;
        const w = a.w || 30;
        if (dist >= w) continue;
        const k = 0.5 + 0.5 * Math.cos(Math.PI * dist / w); // smooth falloff
        const ks = k * Math.min(1, s * 3);                     // skip near-greys
        dh += (a.dh || 0) * ks; sm *= 1 + ((a.s ?? 1) - 1) * ks; dv += (a.v || 0) * ks;
      }
      [r, g, b] = hsv2rgb(h + dh, clamp01(s * sm), clamp01(v * (1 + dv)));
    }
    // global saturation
    const l = luma(r, g, b);
    r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
    // split toning
    if (split.sh) { const w = (1 - l) * (1 - l); r += split.sh[0] * w; g += split.sh[1] * w; b += split.sh[2] * w; }
    if (split.hi) { const w = l * l; r += split.hi[0] * w; g += split.hi[1] * w; b += split.hi[2] * w; }
    r = curve(clamp01(r)); g = curve(clamp01(g)); b = curve(clamp01(b));
    r = fade + r * (1 - fade); g = fade + g * (1 - fade); b = fade + b * (1 - fade);
    return [clamp01(r), clamp01(g), clamp01(b)];
  };
}

function buildLUT(f) {
  const fn = compileFilm(f), N = LUT_SIZE, data = new Uint8Array(N * N * N * 4);
  let i = 0;
  for (let bz = 0; bz < N; bz++) for (let gy = 0; gy < N; gy++) for (let rx = 0; rx < N; rx++) {
    const o = fn(rx / (N - 1), gy / (N - 1), bz / (N - 1));
    data[i++] = Math.round(o[0] * 255); data[i++] = Math.round(o[1] * 255); data[i++] = Math.round(o[2] * 255); data[i++] = 255;
  }
  return data;
}

// Parse a .cube 3D LUT file into RGBA8 data resampled to LUT_SIZE
function parseCube(text) {
  let size = 0; const vals = [];
  let dmin = [0, 0, 0], dmax = [1, 1, 1];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'LUT_3D_SIZE') { size = parseInt(parts[1]); continue; }
    if (parts[0] === 'DOMAIN_MIN') { dmin = parts.slice(1, 4).map(Number); continue; }
    if (parts[0] === 'DOMAIN_MAX') { dmax = parts.slice(1, 4).map(Number); continue; }
    if (/^[A-Z_]/.test(parts[0])) continue;
    if (parts.length >= 3) vals.push(+parts[0], +parts[1], +parts[2]);
  }
  if (!size || vals.length < size * size * size * 3) throw new Error('Invalid .cube file (only 3D LUTs are supported)');
  const at = (r, g, b, c) => vals[((b * size + g) * size + r) * 3 + c];
  const N = LUT_SIZE, out = new Uint8Array(N * N * N * 4);
  let i = 0;
  for (let bz = 0; bz < N; bz++) for (let gy = 0; gy < N; gy++) for (let rx = 0; rx < N; rx++) {
    // trilinear sample of source LUT
    const fr = rx / (N - 1) * (size - 1), fg = gy / (N - 1) * (size - 1), fb = bz / (N - 1) * (size - 1);
    const r0 = Math.floor(fr), g0 = Math.floor(fg), b0 = Math.floor(fb);
    const r1 = Math.min(r0 + 1, size - 1), g1 = Math.min(g0 + 1, size - 1), b1 = Math.min(b0 + 1, size - 1);
    const tr = fr - r0, tg = fg - g0, tb = fb - b0;
    for (let c = 0; c < 3; c++) {
      const c00 = at(r0, g0, b0, c) * (1 - tr) + at(r1, g0, b0, c) * tr;
      const c10 = at(r0, g1, b0, c) * (1 - tr) + at(r1, g1, b0, c) * tr;
      const c01 = at(r0, g0, b1, c) * (1 - tr) + at(r1, g0, b1, c) * tr;
      const c11 = at(r0, g1, b1, c) * (1 - tr) + at(r1, g1, b1, c) * tr;
      let v = (c00 * (1 - tg) + c10 * tg) * (1 - tb) + (c01 * (1 - tg) + c11 * tg) * tb;
      v = (v - dmin[c]) / (dmax[c] - dmin[c]);
      out[i + c] = Math.round(clamp01(v) * 255);
    }
    out[i + 3] = 255; i += 4;
  }
  return out;
}

window.FilmData = { FILMS, FILM_GROUPS, LUT_SIZE, buildLUT, parseCube };
