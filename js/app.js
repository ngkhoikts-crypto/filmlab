// FilmLab — application logic
'use strict';
(() => {
const { FILMS, FILM_GROUPS, buildLUT, parseCube } = FilmData;
const { Engine, DEFAULT_PARAMS, cloneParams, outputSize } = FilmEngine;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const IS_TOUCH = matchMedia('(pointer: coarse)').matches;
const native = window.filmlabNative || null;

// ---------- slider definitions ----------
const pm = v => (v > 0 ? '+' : '') + Math.round(v);
const SLIDERS = {
  filmAmt: { name: 'Film strength', min: 0, max: 100, fmt: v => Math.round(v) + '%' },
  exposure: { name: 'Exposure', min: -3, max: 3, step: 0.05, fmt: v => (v > 0 ? '+' : '') + v.toFixed(2) + ' EV' },
  contrast: { name: 'Contrast', min: -100, max: 100, fmt: pm },
  highlights: { name: 'Highlights', min: -100, max: 100, fmt: pm },
  shadows: { name: 'Shadows', min: -100, max: 100, fmt: pm },
  whites: { name: 'Whites', min: -100, max: 100, fmt: pm },
  blacks: { name: 'Blacks', min: -100, max: 100, fmt: pm },
  temp: { name: 'Temperature (cool ↔ warm)', min: -100, max: 100, fmt: pm },
  tint: { name: 'Tint (green ↔ magenta)', min: -100, max: 100, fmt: pm },
  vibrance: { name: 'Vibrance', min: -100, max: 100, fmt: pm },
  saturation: { name: 'Saturation', min: -100, max: 100, fmt: pm },
  grain: { name: 'Grain amount', min: 0, max: 100 },
  grainSize: { name: 'Grain size', min: 0, max: 100 },
  grainRough: { name: 'Grain roughness', min: 0, max: 100 },
  halation: { name: 'Halation (red glow around lights)', min: 0, max: 100 },
  bloom: { name: 'Bloom (soft glow)', min: 0, max: 100 },
  fade: { name: 'Fade (lifted blacks)', min: 0, max: 100 },
  vignette: { name: 'Vignette (negative = lighter corners)', min: -100, max: 100, fmt: pm },
  leak: { name: 'Light leak', min: 0, max: 100 },
  'crop.angle': { name: 'Straighten', min: -45, max: 45, step: 0.1, fmt: v => v.toFixed(1) + '°' },
  'crop.zoom': { name: 'Zoom', min: 1, max: 4, step: 0.01, fmt: v => v.toFixed(2) + '×' },
  'crop.x': { name: 'Shift horizontal', min: -1, max: 1, step: 0.01, fmt: v => Math.round(v * 100) },
  'crop.y': { name: 'Shift vertical', min: -1, max: 1, step: 0.01, fmt: v => Math.round(v * 100) },
};
const getP = (p, k) => k.startsWith('crop.') ? p.crop[k.slice(5)] : p[k];
const setP = (p, k, v) => { if (k.startsWith('crop.')) p.crop[k.slice(5)] = v; else p[k] = v; };
const defOf = k => getP(DEFAULT_PARAMS, k);

const GROUPS = {
  film: { name: 'Film (preset + strength)', keys: ['film', 'filmAmt'] },
  light: { name: 'Light', keys: ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'] },
  color: { name: 'Color', keys: ['temp', 'tint', 'vibrance', 'saturation'] },
  fx: { name: 'Film effects (grain, halation, vignette…)', keys: ['grain', 'grainSize', 'grainRough', 'halation', 'bloom', 'fade', 'vignette', 'leak', 'leakSeed'] },
  frame: { name: 'Border & date', keys: ['border', 'date', 'edgeSeed'] },
  crop: { name: 'Crop & rotation', keys: ['crop'] },
};

// ---------- state ----------
const S = {
  images: [], activeId: null, selected: new Set(), sync: true,
  clipboard: null, undo: [], redo: [], gesture: false, before: false,
  userPresets: load('filmlab.presets', []), cubes: [],
};
let seq = 0;
function load(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast('Could not save (browser storage is full)'); } }

let eng, tEng;
try { eng = new Engine(); tEng = new Engine(); }
catch (e) { document.body.innerHTML = '<div style="padding:30px;color:#eee;font-family:sans-serif"><h2>FilmLab could not start</h2><p>' + e.message + '</p></div>'; return; }
const pctx = $('#preview').getContext('2d');

const active = () => S.images.find(i => i.id === S.activeId) || null;
function targets() {
  const a = active(); if (!a) return [];
  if (!S.sync || !S.selected.size) return [a];
  const ids = new Set(S.selected); ids.add(a.id);
  return S.images.filter(i => ids.has(i.id));
}

// ---------- toast ----------
let toastT;
function toast(msg, ms = 2200) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }

// ---------- LUTs ----------
async function initLuts() {
  for (const f of FILMS) {
    const d = buildLUT(f); eng.setLUT(f.id, d); tEng.setLUT(f.id, d);
    await new Promise(r => setTimeout(r, 0));
  }
  const stored = load('filmlab.cubes', []);
  for (const c of stored) { try { addCube(c.id, c.name, b64ToBytes(c.b64), false); } catch (e) { } }
}
const bytesToB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const b64ToBytes = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
function addCube(id, name, rgba, persist = true) {
  eng.setLUT(id, rgba); tEng.setLUT(id, rgba);
  S.cubes = S.cubes.filter(c => c.id !== id); S.cubes.push({ id, name, rgba });
  if (persist) save('filmlab.cubes', S.cubes.map(c => ({ id: c.id, name: c.name, b64: bytesToB64(c.rgba) })));
}

// ---------- image import ----------
function statsOf(bm) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bm, 0, 0, 64, 64);
  const d = x.getImageData(0, 0, 64, 64).data; let sl = 0, r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const R = (d[i] / 255) ** 2.2, G = (d[i + 1] / 255) ** 2.2, B = (d[i + 2] / 255) ** 2.2;
    const l = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    if (Math.max(d[i], d[i + 1], d[i + 2]) > 248 || l < 0.002) continue;
    sl += Math.log(l + 1e-4); r += R; g += G; b += B; n++;
  }
  if (!n) return { geo: 0.18, r: 1, g: 1, b: 1 };
  return { geo: Math.exp(sl / n), r: r / n, g: g / n, b: b / n };
}
async function addFiles(list) {
  const files = [...list].filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif)$/i.test(f.name));
  if (!files.length) return;
  let ok = 0, fail = 0; const first = !S.images.length;
  for (let k = 0; k < files.length; k++) {
    const file = files[k];
    toast(`Loading photo ${k + 1}/${files.length}…`, 60000);
    try {
      const bm = await createImageBitmap(file);
      const W = bm.width, Hh = bm.height, sc = Math.min(1, 480 / Math.max(W, Hh));
      const thumb = await createImageBitmap(bm, { resizeWidth: Math.max(1, Math.round(W * sc)), resizeHeight: Math.max(1, Math.round(Hh * sc)), resizeQuality: 'high' });
      bm.close();
      const img = {
        id: ++seq, file, name: file.name.replace(/\.[^.]+$/, ''), w: W, h: Hh, thumb,
        stats: statsOf(thumb), date: (await readExifDate(file)) || new Date(file.lastModified || Date.now()),
        params: cloneParams(DEFAULT_PARAMS), canvas: document.createElement('canvas'), el: null,
      };
      S.images.push(img); addThumbEl(img); markDirty([img]); ok++;
      if (!S.activeId) setActive(img.id);
    } catch (e) { console.warn(e); fail++; }
  }
  toast(fail ? `Added ${ok} photos — ${fail} could not be read (HEIC/RAW not supported yet, please use JPG)` : `Added ${ok} photo${ok === 1 ? '' : 's'}`, fail ? 4500 : 1800);
  updateLib();
  if (first && ok > 1) toast(`Added ${ok} photos. Tip: click "Select all" to edit them all at once`, 4000);
}

// ---------- library ----------
function addThumbEl(img) {
  const el = document.createElement('div'); el.className = 'thumb'; el.dataset.id = img.id;
  const ck = document.createElement('div'); ck.className = 'ck'; ck.title = 'Select photo';
  el.append(ck, img.canvas);
  img.el = el; $('#strip').append(el);
  let lp = null, lpFired = false;
  ck.addEventListener('click', e => { e.stopPropagation(); toggleSel(img.id); });
  el.addEventListener('click', e => {
    if (lpFired) { lpFired = false; return; }
    if (e.ctrlKey || e.metaKey) return toggleSel(img.id);
    if (e.shiftKey && S.activeId) {
      const ids = S.images.map(i => i.id), a = ids.indexOf(S.activeId), b = ids.indexOf(img.id);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) S.selected.add(ids[i]);
      return updateLib();
    }
    setActive(img.id);
  });
  el.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') return; lpFired = false; lp = setTimeout(() => { lpFired = true; toggleSel(img.id); navigator.vibrate && navigator.vibrate(20); }, 450); });
  ['pointerup', 'pointercancel', 'pointerleave', 'pointermove'].forEach(ev => el.addEventListener(ev, e => { if (ev === 'pointermove' && Math.abs(e.movementX) + Math.abs(e.movementY) < 4) return; clearTimeout(lp); }));
  el.addEventListener('contextmenu', e => { if (IS_TOUCH) e.preventDefault(); });
}
function toggleSel(id) { S.selected.has(id) ? S.selected.delete(id) : S.selected.add(id); updateLib(); }
function updateLib() {
  for (const i of S.images) {
    i.el.classList.toggle('active', i.id === S.activeId);
    i.el.classList.toggle('selected', S.selected.has(i.id));
  }
  $('#libCount').textContent = `${S.images.length} photo${S.images.length === 1 ? '' : 's'}` + (S.selected.size ? ` · ${S.selected.size} selected` : '');
  $('#btnExport').disabled = !S.images.length;
  $('#viewer').classList.toggle('has', !!S.images.length);
  const n = targets().length;
  $('#syncBar').textContent = `Sync: every edit applies to ${n} photos`;
  $('#syncBar').classList.toggle('show', S.sync && n > 1);
  $('#syncInfo').textContent = S.selected.size ? `Applying to ${n} photos (current + selected)` : 'No photos selected — editing the current photo only';
  $('#btnPaste').disabled = !S.clipboard;
}
function setActive(id) {
  S.activeId = id; updateLib(); updateControls(); scheduleRender(); schedulePresetThumbs();
  const a = active(); if (a) { a.el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); loadPreview(a); }
}

// ---------- preview bitmaps ----------
const pcache = new Map();
const PREV_MAX = () => Math.min(eng.maxSize, IS_TOUCH ? 2048 : 3072);
async function loadPreview(img) {
  if (pcache.has(img.id)) return pcache.get(img.id);
  const p = (async () => {
    const bm = await createImageBitmap(img.file);
    const L = Math.max(bm.width, bm.height), lim = PREV_MAX();
    if (L <= lim) return bm;
    const k = lim / L;
    const r = await createImageBitmap(bm, { resizeWidth: Math.round(bm.width * k), resizeHeight: Math.round(bm.height * k), resizeQuality: 'high' });
    bm.close(); return r;
  })();
  pcache.set(img.id, p);
  p.then(() => { if (img.id === S.activeId) scheduleRender(); });
  while (pcache.size > 4) { const [k, v] = pcache.entries().next().value; if (k === S.activeId) break; pcache.delete(k); v.then(b => b.close && b.close()); }
  return p;
}

// ---------- rendering ----------
let rafPending = false;
function scheduleRender() { if (!rafPending) { rafPending = true; requestAnimationFrame(() => { rafPending = false; renderPreview(); }); } }
const ready = new Map();
function renderPreview() {
  const a = active(); if (!a) return;
  let src = a.thumb, key = 'th' + a.id;
  const pr = pcache.get(a.id);
  if (pr) { if (ready.has(a.id)) { src = ready.get(a.id); key = 'pv' + a.id; } else pr.then(b => { ready.set(a.id, b); if (ready.size > 4) ready.delete(ready.keys().next().value); scheduleRender(); }); }
  eng.setSource(src, key);
  const nat = outputSize(src.width, src.height, a.params.crop, 0);
  const vr = $('#viewer').getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pad = borderPad(a.params.border, 1000, 1000);
  const bw = (vr.width - 24) * dpr / (1 + (pad.l + pad.r) / 1000), bh = (vr.height - 24) * dpr / (1 + (pad.t + pad.b) / 1000);
  const k = Math.min(1, bw / nat.w, bh / nat.h);
  const w = Math.max(16, Math.round(nat.w * k)), h = Math.max(16, Math.round(nat.h * k));
  eng.render(a.params, w, h, { neutral: S.before });
  compose($('#preview'), eng.canvas, S.before ? Object.assign({}, a.params, { border: 'none', date: false }) : a.params, a);
}

function borderPad(type, W, H) {
  const s = Math.min(W, H);
  switch (type) {
    case 'white': { const p = Math.round(s * 0.045); return { l: p, t: p, r: p, b: p, bg: '#f7f5f0' }; }
    case 'scan': { const p = Math.round(s * 0.024); return { l: p, t: p, r: p, b: p, bg: '#fbfaf6' }; }
    case 'scanblack': { const p = Math.round(s * 0.03); return { l: p, t: p, r: p, b: p, bg: '#0a0908' }; }
    case 'black': { const p = Math.round(s * 0.035); return { l: p, t: p, r: p, b: p, bg: '#0b0b0b' }; }
    case 'polaroid': { const p = Math.round(W * 0.06); return { l: p, t: p, r: p, b: Math.round(W * 0.24), bg: '#f3f0e8' }; }
    case '35mm': { const p = Math.round(s * 0.035), b = Math.round(H * 0.15); return { l: p, t: b, r: p, b, bg: '#0c0b0a' }; }
    default: return { l: 0, t: 0, r: 0, b: 0, bg: null };
  }
}
function compose(target, src, p, img) {
  const W = src.width, H = src.height, pad = borderPad(p.border, W, H);
  const TW = W + pad.l + pad.r, TH = H + pad.t + pad.b;
  if (target.width !== TW || target.height !== TH) { target.width = TW; target.height = TH; }
  const x = target.getContext('2d');
  if (pad.bg) { x.fillStyle = pad.bg; x.fillRect(0, 0, TW, TH); }
  if (p.border === 'scan' || p.border === 'scanblack') drawScanEdge(x, src, pad.l, pad.t, W, H, hashStr((img && img.name) || 'x') + (p.edgeSeed || 1) * 7919, p.border === 'scanblack');
  else x.drawImage(src, pad.l, pad.t);
  if (p.border === '35mm') {
    const band = pad.t, hw = band * 0.26, hh = band * 0.36, gap = hw * 1.25;
    x.fillStyle = '#d9d4cb';
    for (const y0 of [band * 0.14, TH - band * 0.14 - hh]) {
      for (let xx = gap * 0.5; xx < TW; xx += hw + gap) { roundRect(x, xx, y0, hw, hh, hw * 0.22); x.fill(); }
    }
    x.fillStyle = '#e48a2c'; x.font = `bold ${Math.round(band * 0.2)}px "Courier New", monospace`; x.textBaseline = 'middle';
    x.textAlign = 'left'; x.fillText('FILMLAB  400TX', band * 0.6, band * 0.8);
    x.textAlign = 'right'; x.fillText(`▸ ${((img && img.id) || 1) % 36 + 1}A`, TW - band * 0.6, TH - band * 0.8);
  }
  if (p.date && img && img.date) {
    const d = img.date, s = Math.min(W, H);
    const txt = `'${String(d.getFullYear()).slice(2)} ${d.getMonth() + 1} ${d.getDate()}`;
    x.font = `bold ${Math.round(s * 0.042)}px "Courier New", "DejaVu Sans Mono", monospace`;
    x.textAlign = 'right'; x.textBaseline = 'alphabetic';
    x.shadowColor = 'rgba(255,110,20,.85)'; x.shadowBlur = s * 0.012;
    x.fillStyle = '#ff9a3c'; x.fillText(txt, pad.l + W * 0.95, pad.t + H * 0.94);
    x.shadowBlur = 0;
  }
  return target;
}
// ---- film scan edge: irregular rounded frame with uneven burnt/dark rim ----
function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function noise1D(rand, octaves) {
  // sum of random-phase sines over t in [0,1) (periodic so the outline closes cleanly)
  const comps = octaves.map(([freq, amp]) => ({ f: freq, a: amp * (0.6 + 0.8 * rand()), ph: rand() * Math.PI * 2 }));
  return t => comps.reduce((v, c) => v + c.a * Math.sin(t * Math.PI * 2 * c.f + c.ph), 0);
}
function framePoints(X, Y, W, H, r, n) {
  // points (x,y,nx,ny) around a rounded rectangle, outward normals, ~n samples
  const pts = [], per = 2 * (W + H - 4 * r) + 2 * Math.PI * r, step = per / n;
  const seg = (x0, y0, x1, y1, nx, ny) => { const L = Math.hypot(x1 - x0, y1 - y0), k = Math.max(1, Math.round(L / step)); for (let i = 0; i < k; i++) { const t = i / k; pts.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, nx, ny]); } };
  const arc = (cx, cy, a0) => { const k = Math.max(2, Math.round(Math.PI * r / 2 / step)); for (let i = 0; i < k; i++) { const a = a0 + (i / k) * Math.PI / 2; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, Math.cos(a), Math.sin(a)]); } };
  seg(X + r, Y, X + W - r, Y, 0, -1); arc(X + W - r, Y + r, -Math.PI / 2);
  seg(X + W, Y + r, X + W, Y + H - r, 1, 0); arc(X + W - r, Y + H - r, 0);
  seg(X + W - r, Y + H, X + r, Y + H, 0, 1); arc(X + r, Y + H - r, Math.PI / 2);
  seg(X, Y + H - r, X, Y + r, -1, 0); arc(X + r, Y + r, Math.PI);
  return pts;
}
function pathFrom(x, pts, off) {
  x.moveTo(pts[0][0] + pts[0][2] * off(0), pts[0][1] + pts[0][3] * off(0));
  for (let i = 1; i < pts.length; i++) { const t = i / pts.length, o = off(t); x.lineTo(pts[i][0] + pts[i][2] * o, pts[i][1] + pts[i][3] * o); }
  x.closePath();
}
function drawScanEdge(x, src, X, Y, W, H, seed, onBlack) {
  const s = Math.min(W, H), rand = rng(seed), r = s * (0.012 + rand() * 0.01);
  const pts = framePoints(X, Y, W, H, r, Math.min(1400, Math.max(240, Math.round((W + H) / 3))));
  const edgeN = noise1D(rand, [[3, .0012], [11, .0008], [37, .0005], [97, .0003], [263, .00018], [641, .0001]]);   // outline wobble
  const burnN = noise1D(rand, [[2, .005], [4, .004], [9, .003], [23, .002], [61, .0012], [173, .0006], [457, .0003]]); // rim thickness
  const outer = t => s * edgeN(t) - s * 0.0015;
  const inner = t => -s * Math.max(0.0006, 0.004 + burnN(t));
  // photo clipped to the irregular outline
  x.save(); x.beginPath(); pathFrom(x, pts, outer); x.clip();
  x.drawImage(src, X, Y);
  // soft darkening falloff inside the rim
  x.save(); x.filter = `blur(${Math.max(1, s * 0.006)}px)`;
  x.strokeStyle = 'rgba(20,14,8,0.55)'; x.lineWidth = s * 0.012;
  x.beginPath(); pathFrom(x, pts, t => inner(t) - s * 0.002); x.stroke(); x.restore();
  // occasional warm light-bleed patches along the edge
  const nb = 2 + Math.floor(rand() * 3);
  for (let i = 0; i < nb; i++) {
    const pt = pts[Math.floor(rand() * pts.length)], rad = s * (0.05 + rand() * 0.1);
    const g = x.createRadialGradient(pt[0], pt[1], 0, pt[0], pt[1], rad);
    const a = 0.12 + rand() * 0.18;
    g.addColorStop(0, `rgba(255,${150 + Math.floor(rand() * 60)},80,${a})`); g.addColorStop(1, 'rgba(255,160,80,0)');
    x.fillStyle = g; x.globalCompositeOperation = 'screen'; x.fillRect(pt[0] - rad, pt[1] - rad, rad * 2, rad * 2); x.globalCompositeOperation = 'source-over';
  }
  // burnt patches creeping in from the rim
  const nd = 6 + Math.floor(rand() * 6);
  for (let i = 0; i < nd; i++) {
    const pt = pts[Math.floor(rand() * pts.length)], rad = s * (0.015 + rand() * 0.035);
    const cx = pt[0] - pt[2] * rad * 0.3, cy = pt[1] - pt[3] * rad * 0.3;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, `rgba(14,9,5,${0.35 + rand() * 0.35})`); g.addColorStop(1, 'rgba(14,9,5,0)');
    x.fillStyle = g; x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  // the dark, uneven rim itself (film base edge)
  x.beginPath(); pathFrom(x, pts, outer); pathFrom(x, pts.slice().reverse().map(q => q), t => inner(1 - t));
  x.fillStyle = 'rgba(16,12,9,0.93)'; x.fill('evenodd');
  x.save(); x.filter = `blur(${Math.max(0.6, s * 0.0015)}px)`;
  x.strokeStyle = 'rgba(16,12,9,0.6)'; x.lineWidth = s * 0.002;
  x.beginPath(); pathFrom(x, pts, inner); x.stroke(); x.restore();
  x.restore();
  // crisp scanner edge
  x.save(); x.strokeStyle = onBlack ? 'rgba(60,50,40,0.5)' : 'rgba(30,24,18,0.55)'; x.lineWidth = Math.max(0.6, s * 0.0008);
  x.beginPath(); pathFrom(x, pts, outer); x.stroke(); x.restore();
}
function roundRect(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }

// thumbnails (debounced, progressive)
const dirty = new Set(); let thumbT = null, thumbBusy = false;
function markDirty(imgs) { imgs.forEach(i => dirty.add(i.id)); clearTimeout(thumbT); thumbT = setTimeout(flushThumbs, 180); }
async function flushThumbs() {
  if (thumbBusy || exporting) { thumbT = setTimeout(flushThumbs, 300); return; }
  thumbBusy = true;
  const start = performance.now();
  while (dirty.size) {
    const id = dirty.values().next().value; dirty.delete(id);
    const img = S.images.find(i => i.id === id); if (!img) continue;
    renderThumb(img);
    if (performance.now() - start > 30) { await new Promise(r => requestAnimationFrame(r)); }
  }
  thumbBusy = false;
}
function renderThumb(img) {
  tEng.setSource(img.thumb, 't' + img.id);
  const o = outputSize(img.thumb.width, img.thumb.height, img.params.crop, 220);
  tEng.render(img.params, o.w, o.h);
  compose(img.canvas, tEng.canvas, img.params, img);
}

// ---------- preset panel ----------
function buildPresetPanel() {
  const root = $('#presetGroups'); root.innerHTML = '';
  const mk = (title, items) => {
    const g = document.createElement('div'); g.className = 'pgroup';
    g.innerHTML = `<h4>${title}</h4>`; const grid = document.createElement('div'); grid.className = 'pgrid';
    for (const it of items) {
      const c = document.createElement('div'); c.className = 'pcard'; c.dataset.pid = it.pid; c.title = it.desc || it.name;
      const cv = document.createElement('canvas'); cv.width = 120; cv.height = 120;
      c.append(cv); const n = document.createElement('div'); n.className = 'pn'; n.textContent = it.name; c.append(n);
      if (it.del) { const d = document.createElement('button'); d.className = 'del'; d.textContent = '✕'; d.title = 'Delete'; d.onclick = e => { e.stopPropagation(); it.del(); }; c.append(d); }
      c.onclick = it.apply; it.canvas = cv; grid.append(c); presetCards.push(it);
    }
    g.append(grid); root.append(g);
  };
  presetCards = [];
  mk('No film', [{ pid: 'none', name: 'Original', film: null, apply: () => chooseFilm(null) }]);
  if (S.userPresets.length) mk('My presets', S.userPresets.map(u => ({
    pid: u.id, name: u.name, user: u, apply: () => applyUserPreset(u),
    del: () => { if (confirm(`Delete preset "${u.name}"?`)) { S.userPresets = S.userPresets.filter(x => x !== u); save('filmlab.presets', S.userPresets); buildPresetPanel(); schedulePresetThumbs(); } },
  })));
  for (const g of FILM_GROUPS) mk(g.name, FILMS.filter(f => f.group === g.id).map(f => ({ pid: f.id, name: f.name, desc: f.desc, film: f.id, apply: () => chooseFilm(f.id) })));
  if (S.cubes.length) mk('Imported LUTs', S.cubes.map(c => ({
    pid: c.id, name: c.name, film: c.id, apply: () => chooseFilm(c.id),
    del: () => { if (confirm(`Delete LUT "${c.name}"?`)) { S.cubes = S.cubes.filter(x => x !== c); save('filmlab.cubes', S.cubes.map(c => ({ id: c.id, name: c.name, b64: bytesToB64(c.rgba) }))); buildPresetPanel(); schedulePresetThumbs(); } },
  })));
  markPresetOn();
}
let presetCards = [], ptT = null;
function schedulePresetThumbs() { clearTimeout(ptT); ptT = setTimeout(renderPresetThumbs, 220); }
async function renderPresetThumbs() {
  const a = active(); if (!a) return;
  const base = cloneParams(a.params); base.grain = 0; base.border = 'none'; base.date = false; base.crop = Object.assign({}, base.crop, { ratio: '1:1', swap: false });
  const t0 = performance.now(), myRun = (renderPresetThumbs.run = (renderPresetThumbs.run || 0) + 1);
  for (const it of presetCards) {
    if (renderPresetThumbs.run !== myRun || exporting) return;
    tEng.setSource(a.thumb, 't' + a.id);
    let q = cloneParams(base);
    if (it.user) { q = Object.assign(q, cloneParams(it.user.params)); q.grain = 0; q.border = 'none'; q.date = false; q.crop = base.crop; q.match = base.match; }
    else { q.film = it.film; if (it.film && a.params.film !== it.film) q.filmAmt = 100; }
    tEng.render(q, 120, 120);
    it.canvas.getContext('2d').drawImage(tEng.canvas, 0, 0);
    if (performance.now() - t0 > 25) await new Promise(r => requestAnimationFrame(r));
  }
}
function markPresetOn() {
  const a = active(), f = a ? a.params.film : null;
  $$('.pcard').forEach(c => c.classList.toggle('on', c.dataset.pid === (f || 'none') && !S.userPresets.some(u => u.id === c.dataset.pid)));
}
function chooseFilm(id) {
  const ts = targets(); if (!ts.length) return;
  pushHistory();
  const f = FILMS.find(x => x.id === id), useFx = $('#chkFilmFx').checked;
  for (const t of ts) {
    const p = t.params; p.film = id;
    if (useFx) {
      const fx = (f && f.fx) || {};
      if (f || !id) { p.grain = fx.grain || 0; p.grainSize = fx.grainSize ?? 30; p.halation = fx.halation || 0; p.bloom = fx.bloom || 0; p.vignette = fx.vignette || 0; }
    }
  }
  afterEdit(ts);
}
function applyUserPreset(u) {
  const ts = targets(); if (!ts.length) return;
  pushHistory();
  for (const t of ts) Object.assign(t.params, cloneParams(u.params));
  afterEdit(ts);
  toast(`Applied "${u.name}" to ${ts.length} photo${ts.length === 1 ? '' : 's'}`);
}

// ---------- controls ----------
function buildSliders() {
  $$('.slider-row').forEach(row => {
    const key = row.dataset.key, d = SLIDERS[key];
    row.innerHTML = `<div class="sl-head"><span class="name" title="Double-click to reset">${d.name}</span><span class="val"></span></div><div class="sl-track"><input type="range" min="${d.min}" max="${d.max}" step="${d.step || 1}"></div>`;
    const inp = row.querySelector('input');
    if (IS_TOUCH) touchSlider(row.querySelector('.sl-track'), inp, d);
    inp.addEventListener('input', () => {
      if (!active()) return;
      if (!S.gesture) { pushHistory(); S.gesture = true; }
      setParam(key, parseFloat(inp.value));
    });
    inp.addEventListener('change', () => { S.gesture = false; });
    const reset = () => { if (!active()) return; pushHistory(); setParam(key, defOf(key)); };
    row.querySelector('.name').addEventListener('dblclick', reset);
    row.querySelector('.val').addEventListener('dblclick', reset);
    inp.addEventListener('dblclick', reset);
  });
}
// On touch screens the knob moves only when the finger starts on it, and moves relative to the drag
// (no jumping to where you touched), so scrolling the panel never changes a value by accident.
function touchSlider(track, inp, d) {
  let drag = null;
  const step = d.step || 1;
  track.addEventListener('pointerdown', e => {
    const r = inp.getBoundingClientRect(), knob = 22;
    const v = parseFloat(inp.value), frac = (v - d.min) / (d.max - d.min);
    const kx = r.left + knob / 2 + frac * (r.width - knob);
    if (Math.abs(e.clientX - kx) > 26) return;          // not on the knob: ignore (lets the page scroll)
    drag = { id: e.pointerId, x0: e.clientX, v0: v, w: r.width - knob };
    track.setPointerCapture(e.pointerId); track.classList.add('dragging'); e.preventDefault();
  });
  track.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    let v = drag.v0 + (e.clientX - drag.x0) / drag.w * (d.max - d.min);
    v = Math.round(v / step) * step; v = Math.max(d.min, Math.min(d.max, +v.toFixed(4)));
    if (v !== parseFloat(inp.value)) { inp.value = v; inp.dispatchEvent(new Event('input')); }
  });
  const end = e => { if (!drag || e.pointerId !== drag.id) return; drag = null; track.classList.remove('dragging'); inp.dispatchEvent(new Event('change')); };
  track.addEventListener('pointerup', end); track.addEventListener('pointercancel', end);
}
function setParam(key, v) {
  const ts = targets();
  for (const t of ts) setP(t.params, key, v);
  afterEdit(ts, true);
}
function afterEdit(ts, light) {
  markDirty(ts); scheduleRender(); updateControls(); schedulePresetThumbs();
}
function updateControls() {
  const a = active(); const p = a ? a.params : DEFAULT_PARAMS;
  $$('.slider-row').forEach(row => {
    const key = row.dataset.key, d = SLIDERS[key], v = getP(p, key);
    const inp = row.querySelector('input'); if (document.activeElement !== inp || !S.gesture) inp.value = v;
    row.querySelector('.val').textContent = d.fmt ? d.fmt(v) : Math.round(v);
    inp.classList.toggle('changed', v !== defOf(key));
  });
  $$('#segBorder button').forEach(b => b.classList.toggle('on', b.dataset.v === p.border));
  $$('#segRatio button').forEach(b => b.classList.toggle('on', b.dataset.v === p.crop.ratio));
  $('#btnSwap').classList.toggle('on', !!p.crop.swap); $('#btnFlip').classList.toggle('on', !!p.crop.flip);
  $('#chkDate').checked = !!p.date;
  markPresetOn();
  for (const i of S.images) {
    const has = i.params.film || i.params.match;
    let b = i.el.querySelector('.badge');
    if (has && !b) { b = document.createElement('div'); b.className = 'badge'; i.el.append(b); }
    if (b) { if (!has) b.remove(); else b.textContent = (i.params.film ? (FILMS.find(f => f.id === i.params.film)?.name || 'LUT') : '') + (i.params.match ? ' ◎' : ''); }
  }
}
function edit(fn, label) { const ts = targets(); if (!ts.length) return; pushHistory(); for (const t of ts) fn(t.params, t); afterEdit(ts); if (label) toast(label); }

// ---------- history ----------
function snapshot() { return S.images.map(i => [i.id, JSON.stringify(i.params)]); }
function pushHistory() { S.undo.push(snapshot()); if (S.undo.length > 80) S.undo.shift(); S.redo = []; updUndo(); }
function restore(snap) {
  for (const [id, js] of snap) { const i = S.images.find(x => x.id === id); if (i) i.params = JSON.parse(js); }
  markDirty(S.images); scheduleRender(); updateControls(); schedulePresetThumbs();
}
function undo() { if (!S.undo.length) return; S.redo.push(snapshot()); restore(S.undo.pop()); updUndo(); }
function redo() { if (!S.redo.length) return; S.undo.push(snapshot()); restore(S.redo.pop()); updUndo(); }
function updUndo() { $('#btnUndo').disabled = !S.undo.length; $('#btnRedo').disabled = !S.redo.length; }

// ---------- before/after ----------
function setBefore(v) { if (S.before === v) return; S.before = v; $('#viewer').classList.toggle('before', v); scheduleRender(); }

// ---------- copy / paste ----------
function copySettings() { const a = active(); if (!a) return; S.clipboard = cloneParams(a.params); updateLib(); toast('Copied edits from the current photo'); }
function openPaste() {
  if (!S.clipboard) return toast('Nothing copied yet');
  const ts = S.selected.size ? S.images.filter(i => S.selected.has(i.id)) : [active()].filter(Boolean);
  $('#pasteInfo').textContent = `Paste into ${ts.length} ${S.selected.size ? 'selected photo' + (ts.length === 1 ? '' : 's') : 'photo (current)'}. Choose what to paste:`;
  const saved = load('filmlab.pasteGroups', { film: 1, light: 1, color: 1, fx: 1, frame: 1, crop: 0 });
  $('#pasteGroups').innerHTML = Object.entries(GROUPS).map(([k, g]) => `<label class="check"><input type="checkbox" value="${k}" ${saved[k] ? 'checked' : ''}> ${g.name}</label>`).join('');
  $('#pasteModal').hidden = false;
  $('#btnDoPaste').onclick = () => {
    const chosen = $$('#pasteGroups input').filter(i => i.checked).map(i => i.value);
    save('filmlab.pasteGroups', Object.fromEntries(Object.keys(GROUPS).map(k => [k, chosen.includes(k) ? 1 : 0])));
    pushHistory();
    for (const t of ts) for (const g of chosen) for (const k of GROUPS[g].keys) t.params[k] = cloneParams({ v: S.clipboard[k] }).v;
    afterEdit(ts); $('#pasteModal').hidden = true; toast(`Pasted to ${ts.length} photo${ts.length === 1 ? '' : 's'}`);
  };
}

// ---------- auto match ----------
function autoMatch() {
  const a = active(); if (!a) return;
  const ts = S.images.filter(i => S.selected.has(i.id) && i.id !== a.id);
  if (!ts.length) return toast('Select the photos you want to match to the current one');
  pushHistory();
  const ref = a.stats, cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  for (const t of ts) {
    const s = t.stats;
    const exp = cl(Math.log2(ref.geo / s.geo), -2, 2) * 0.85;
    const rr = cl((ref.r / ref.g) / (s.r / s.g), 0.7, 1.43) ** 0.75, bb = cl((ref.b / ref.g) / (s.b / s.g), 0.7, 1.43) ** 0.75;
    const L = 0.2126 * rr + 0.7152 + 0.0722 * bb;
    t.params.match = { exp: +exp.toFixed(3), mul: [rr / L, 1 / L, bb / L].map(v => +v.toFixed(4)) };
  }
  a.params.match = null;
  afterEdit([a, ...ts]); toast(`Matched light & color of ${ts.length} photo${ts.length === 1 ? '' : 's'} to the current one`);
}

// ---------- export ----------
let exporting = false, exportCancel = false, dirHandle = null, shareFiles = [];
const EXP = Object.assign({ which: 'selected', format: 'jpeg', quality: 92, size: 0, name: '{name}_film', dir: '' }, load('filmlab.export', {}));
async function openExport() {
  if (!S.images.length) return;
  $('#exportModal').hidden = false; $('#expProgress').hidden = true; $('#btnShare').hidden = true; $('#btnDoExport').disabled = false;
  if (EXP.which === 'selected' && !S.selected.size) EXP.which = 'all';
  $('#segExpWhich [data-v=selected]').textContent = `Selected (${S.selected.size})`;
  $('#segExpWhich [data-v=all]').textContent = `All (${S.images.length})`;
  $('#segExpWhich [data-v=selected]').disabled = !S.selected.size;
  segSet('#segExpWhich', EXP.which); segSet('#segFormat', EXP.format);
  $('#expQuality').value = EXP.quality; $('#qVal').textContent = EXP.quality;
  $('#expSize').value = EXP.size; $('#expName').value = EXP.name;
  const dest = $('#expDest');
  if (native) {
    if (!EXP.dir) EXP.dir = await native.defaultDir();
    dest.innerHTML = `<button class="btn sm" id="btnPickDir">📁 Choose folder…</button><div class="dest-path" id="destPath">${EXP.dir}</div>`;
    $('#btnPickDir').onclick = async () => { const d = await native.pickFolder(EXP.dir); if (d) { EXP.dir = d; $('#destPath').textContent = d; } };
  } else if (window.showDirectoryPicker && !IS_TOUCH) {
    dest.innerHTML = `<button class="btn sm" id="btnPickDir">📁 Choose folder…</button><div class="dest-path" id="destPath">${dirHandle ? dirHandle.name : 'Not chosen — photos will go to your Downloads folder'}</div>`;
    $('#btnPickDir').onclick = async () => { try { dirHandle = await showDirectoryPicker({ mode: 'readwrite' }); $('#destPath').textContent = dirHandle.name; } catch (e) { } };
  } else {
    dest.innerHTML = `<div class="dest-path">Photos are saved to your <b>Download</b> folder (they show up in your Gallery). After exporting you can also tap <b>Share</b> to send them straight to other apps.</div>`;
  }
}
function segSet(sel, v) { $$(sel + ' button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); }
async function doExport() {
  if (exporting) { exportCancel = true; return; }
  const list = EXP.which === 'current' ? [active()] : EXP.which === 'selected' ? S.images.filter(i => S.selected.has(i.id)) : S.images.slice();
  if (!list.length) return toast('No photos to export');
  EXP.quality = +$('#expQuality').value; EXP.size = +$('#expSize').value; EXP.name = $('#expName').value || '{name}_film';
  save('filmlab.export', EXP);
  exporting = true; exportCancel = false; shareFiles = [];
  $('#expProgress').hidden = false; $('#btnDoExport').textContent = 'Stop'; $('#btnShare').hidden = true;
  const ext = { jpeg: 'jpg', png: 'png', webp: 'webp' }[EXP.format], used = new Set();
  const out = document.createElement('canvas');
  let done = 0, errs = 0;
  for (let k = 0; k < list.length && !exportCancel; k++) {
    const img = list[k];
    $('#expStatus').textContent = `Processing ${k + 1}/${list.length}: ${img.name}`;
    $('#expBar').style.width = (k / list.length * 100) + '%';
    await new Promise(r => setTimeout(r, 30));
    try {
      let bm = await createImageBitmap(img.file);
      const L = Math.max(bm.width, bm.height);
      if (L > tEng.maxSize) { const s = tEng.maxSize / L; const r = await createImageBitmap(bm, { resizeWidth: Math.floor(bm.width * s), resizeHeight: Math.floor(bm.height * s), resizeQuality: 'high' }); bm.close(); bm = r; }
      tEng.setSource(bm, 'export');
      const o = outputSize(bm.width, bm.height, img.params.crop, EXP.size || 0);
      tEng.render(img.params, o.w, o.h, { seed: 7.3 });
      compose(out, tEng.canvas, img.params, img);
      tEng.srcKey = null; bm.close();
      const blob = await new Promise(r => out.toBlob(r, 'image/' + EXP.format, EXP.quality / 100));
      if (!blob) throw new Error('encode');
      let name = EXP.name.replace(/\{(name|ten)\}/g, img.name).replace(/\{(n|so)\}/g, String(k + 1).padStart(3, '0')).replace(/[\\/:*?"<>|]/g, '_');
      let fn = `${name}.${ext}`, n = 2; while (used.has(fn.toLowerCase())) fn = `${name}-${n++}.${ext}`; used.add(fn.toLowerCase());
      await saveBlob(blob, fn);
      done++;
    } catch (e) { console.error(e); errs++; }
  }
  out.width = out.height = 1;
  $('#expBar').style.width = '100%';
  $('#expStatus').textContent = exportCancel ? `Stopped — ${done} exported` : `Done! Exported ${done} photo${done === 1 ? '' : 's'}${errs ? `, ${errs} failed` : ''}` + (native ? ` to ${EXP.dir}` : '');
  $('#btnDoExport').textContent = 'Start export';
  exporting = false;
  if (shareFiles.length && navigator.canShare && navigator.canShare({ files: shareFiles.slice(0, 1) })) $('#btnShare').hidden = false;
  if (native && done) native.openFolder && ($('#btnShare').hidden = false, $('#btnShare').textContent = '📁 Open folder');
  markDirty([]); schedulePresetThumbs();
}
async function saveBlob(blob, fn) {
  if (native) { await native.saveFile(EXP.dir, fn, new Uint8Array(await blob.arrayBuffer())); return; }
  if (dirHandle) { const fh = await dirHandle.getFileHandle(fn, { create: true }); const w = await fh.createWritable(); await w.write(blob); await w.close(); return; }
  shareFiles.push(new File([blob], fn, { type: blob.type }));
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fn; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  await new Promise(r => setTimeout(r, 350));
}

// ---------- wiring ----------
function wire() {
  for (const id of ['#fileInput', '#fileInput2']) $(id).addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
  $('#cubeInput').addEventListener('change', async e => {
    for (const f of e.target.files) {
      try { const rgba = parseCube(await f.text()); addCube('cube_' + f.name.replace(/\W+/g, '_'), f.name.replace(/\.cube$/i, ''), rgba); toast('Imported LUT ' + f.name); }
      catch (err) { toast(err.message, 3500); }
    }
    e.target.value = ''; buildPresetPanel(); schedulePresetThumbs();
  });
  $('#btnUndo').onclick = undo; $('#btnRedo').onclick = redo;
  const bb = $('#btnBefore');
  bb.addEventListener('pointerdown', () => setBefore(true));
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => bb.addEventListener(ev, () => setBefore(false)));
  // long press on the photo = before
  let vt = null; const vw = $('#preview');
  vw.addEventListener('pointerdown', () => { vt = setTimeout(() => setBefore(true), 180); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => vw.addEventListener(ev, () => { clearTimeout(vt); setBefore(false); }));
  vw.addEventListener('contextmenu', e => e.preventDefault());
  $$('#tabs button').forEach(b => b.onclick = () => {
    $$('#tabs button').forEach(x => x.classList.toggle('active', x === b));
    $$('.tab').forEach(t => t.hidden = t.dataset.tab !== b.dataset.tab);
    if (b.dataset.tab === 'film') schedulePresetThumbs();
  });
  $('#btnSelAll').onclick = () => { S.images.forEach(i => S.selected.add(i.id)); updateLib(); };
  $('#btnSelNone').onclick = () => { S.selected.clear(); updateLib(); };
  $('#btnRemove').onclick = () => {
    const ids = S.selected.size ? [...S.selected] : (S.activeId ? [S.activeId] : []);
    if (!ids.length || !confirm(`Remove ${ids.length} photo${ids.length === 1 ? '' : 's'} from the list? (original files are not deleted)`)) return;
    for (const id of ids) { const i = S.images.find(x => x.id === id); if (!i) continue; i.el.remove(); i.thumb.close(); pcache.delete(id); ready.delete(id); S.selected.delete(id); }
    S.images = S.images.filter(i => !ids.includes(i.id));
    if (!S.images.find(i => i.id === S.activeId)) S.activeId = S.images[0]?.id ?? null;
    S.undo = []; S.redo = []; updUndo();
    if (S.activeId) setActive(S.activeId); else { updateLib(); updateControls(); }
  };
  $('#chkSync').onchange = e => { S.sync = e.target.checked; updateLib(); };
  $('#btnCopy').onclick = copySettings; $('#btnPaste').onclick = openPaste;
  $('#btnMatch').onclick = autoMatch;
  $('#btnUnmatch').onclick = () => edit(p => { p.match = null; }, 'Auto Match removed');
  $('#btnResetSel').onclick = () => { if (confirm('Reset all edits for these photos?')) edit(p => Object.assign(p, cloneParams(DEFAULT_PARAMS)), 'Edits reset'); };
  $('#btnResetAdjust').onclick = () => edit(p => { for (const k of [...GROUPS.light.keys, ...GROUPS.color.keys]) p[k] = DEFAULT_PARAMS[k]; }, 'Adjustments reset');
  $('#btnResetFx').onclick = () => edit(p => { for (const k of [...GROUPS.fx.keys, ...GROUPS.frame.keys]) p[k] = DEFAULT_PARAMS[k]; }, 'Effects reset');
  $('#btnLeakSeed').onclick = () => edit(p => { p.leakSeed = Math.floor(Math.random() * 1000) + 1; if (!p.leak) p.leak = 40; });
  $$('#segBorder button').forEach(b => b.onclick = () => edit(p => { p.border = b.dataset.v; }));
  $('#btnEdgeSeed').onclick = () => edit(p => { p.edgeSeed = Math.floor(Math.random() * 100000) + 2; if (!/^scan/.test(p.border)) p.border = 'scan'; });
  $('#chkDate').onchange = e => edit(p => { p.date = e.target.checked; });
  $$('#segRatio button').forEach(b => b.onclick = () => edit(p => { p.crop.ratio = b.dataset.v; p.crop.x = 0; p.crop.y = 0; }));
  $('#btnSwap').onclick = () => edit(p => { p.crop.swap = !p.crop.swap; });
  $('#btnRotL').onclick = () => edit(p => { p.crop.rot = ((p.crop.rot || 0) + 3) % 4; });
  $('#btnRotR').onclick = () => edit(p => { p.crop.rot = ((p.crop.rot || 0) + 1) % 4; });
  $('#btnFlip').onclick = () => edit(p => { p.crop.flip = !p.crop.flip; });
  $('#btnCropReset').onclick = () => edit(p => { p.crop = cloneParams(DEFAULT_PARAMS.crop); });
  $('#btnSavePreset').onclick = () => {
    const a = active(); if (!a) return toast('No photo yet');
    const name = prompt('Preset name:', (FILMS.find(f => f.id === a.params.film)?.name || 'My') + ' preset'); if (!name) return;
    const p = cloneParams(a.params); delete p.crop; delete p.match;
    S.userPresets.push({ id: 'u' + Date.now(), name, params: p }); save('filmlab.presets', S.userPresets);
    buildPresetPanel(); schedulePresetThumbs(); toast('Saved preset "' + name + '"');
  };
  // export modal
  $('#btnExport').onclick = openExport;
  $$('#segExpWhich button').forEach(b => b.onclick = () => { if (!b.disabled) { EXP.which = b.dataset.v; segSet('#segExpWhich', EXP.which); } });
  $$('#segFormat button').forEach(b => b.onclick = () => { EXP.format = b.dataset.v; segSet('#segFormat', EXP.format); });
  $('#expQuality').oninput = e => $('#qVal').textContent = e.target.value;
  $('#btnDoExport').onclick = doExport;
  $('#btnShare').onclick = async () => {
    if (native) return native.openFolder(EXP.dir);
    try { await navigator.share({ files: shareFiles, title: 'FilmLab' }); } catch (e) { }
  };
  $$('[data-close]').forEach(b => b.onclick = () => { if (exporting) { exportCancel = true; } b.closest('.modal').hidden = true; });
  // drag & drop
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });
  // keyboard
  window.addEventListener('keydown', e => {
    if (e.target.matches('input[type=text],select')) return;
    const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (c && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (c && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (c && k === 'c') { copySettings(); }
    else if (c && k === 'v') { openPaste(); }
    else if (c && k === 'a') { e.preventDefault(); $('#btnSelAll').click(); }
    else if (c && k === 'e') { e.preventDefault(); openExport(); }
    else if (e.key === '\\') setBefore(true);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      if (e.target.matches('input[type=range]')) return;
      const i = S.images.findIndex(x => x.id === S.activeId), j = i + (e.key === 'ArrowRight' ? 1 : -1);
      if (S.images[j]) setActive(S.images[j].id);
    }
  });
  window.addEventListener('keyup', e => { if (e.key === '\\') setBefore(false); });
  new ResizeObserver(scheduleRender).observe($('#viewer'));
}

async function main() {
  if (IS_TOUCH) document.body.classList.add('touch');
  buildSliders(); wire(); updateControls(); updateLib();
  await initLuts();
  buildPresetPanel();
  if (location.protocol.startsWith('http') && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  window.__filmlab = { S, addFiles, setActive, eng, tEng }; // for testing
}
main();
})();
