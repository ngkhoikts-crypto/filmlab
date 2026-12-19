// FilmLab — WebGL2 render engine
'use strict';

const DEFAULT_PARAMS = {
  film: null, filmAmt: 100,
  exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  temp: 0, tint: 0, vibrance: 0, saturation: 0, fade: 0,
  grain: 0, grainSize: 30, grainRough: 50,
  halation: 0, bloom: 0, vignette: 0, leak: 0, leakSeed: 1,
  crop: { ratio: 'orig', swap: false, angle: 0, rot: 0, flip: false, zoom: 1, x: 0, y: 0 },
  border: 'none', date: false, edgeSeed: 1,
  match: null, // { exp, mul:[r,g,b] } from Auto Match
};
const cloneParams = p => JSON.parse(JSON.stringify(p));

const RATIOS = { '1:1': 1, '3:2': 1.5, '4:3': 4 / 3, '16:9': 16 / 9, '4:5': 0.8, '9:16': 9 / 16, '65:24': 65 / 24 };

// Crop geometry: maps output uv -> "base" uv (base = source after rot90 + flip)
function cropGeometry(srcW, srcH, crop) {
  crop = crop || DEFAULT_PARAMS.crop;
  const rot = ((crop.rot || 0) % 4 + 4) % 4;
  const baseW = rot % 2 ? srcH : srcW, baseH = rot % 2 ? srcW : srcH;
  let A = baseW / baseH;
  if (crop.ratio && crop.ratio !== 'orig') {
    const r = RATIOS[crop.ratio] || 1;
    A = r;
    if (r !== 1 && ((baseW >= baseH) !== (r >= 1))) A = 1 / r; // follow photo orientation
  }
  if (crop.swap) A = 1 / A;
  const th = (crop.angle || 0) * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
  const ac = Math.abs(c), as = Math.abs(s);
  const cw = Math.min(baseW, baseH * A), ch = cw / A;
  const k = Math.max((ac * cw + as * ch) / baseW, (as * cw + ac * ch) / baseH);
  const z = Math.max(1, crop.zoom || 1);
  const w = cw / (k * z), h = ch / (k * z);
  const bw = ac * w + as * h, bh = as * w + ac * h;
  const cx = baseW / 2 + (crop.x || 0) * Math.max(0, (baseW - bw) / 2);
  const cy = baseH / 2 + (crop.y || 0) * Math.max(0, (baseH - bh) / 2);
  // base_px = center + R * ((u-.5)w, (v-.5)h)
  const m = [
    c * w / baseW, -s * h / baseW, (cx - 0.5 * c * w + 0.5 * s * h) / baseW,
    s * w / baseH, c * h / baseH, (cy - 0.5 * s * w - 0.5 * c * h) / baseH,
  ];
  return { rot, flip: !!crop.flip, map: m, w, h, aspect: w / h };
}

// Output size for a given crop at full resolution, limited by long edge
function outputSize(srcW, srcH, crop, maxLong) {
  const g = cropGeometry(srcW, srcH, crop);
  let w = g.w, h = g.h;
  const long = Math.max(w, h);
  if (maxLong && long > maxLong) { const k = maxLong / long; w *= k; h *= k; }
  return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)), geo: g };
}

const VS = `#version 300 es
in vec2 aPos; out vec2 vUV; uniform float uFlipY;
void main(){ vUV = aPos*0.5+0.5; if(uFlipY>0.5) vUV.y = 1.0-vUV.y; gl_Position = vec4(aPos,0.0,1.0); }`;

const COMMON = `
vec3 toLin(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toGam(vec3 c){ c = max(c, 0.0); return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4))-0.055, step(0.0031308, c)); }
float luma(vec3 c){ return dot(c, vec3(0.2126,0.7152,0.0722)); }
`;

const FS_BASE = `#version 300 es
precision highp float; in vec2 vUV; out vec4 o;
uniform sampler2D uSrc; uniform vec3 uM0; uniform vec3 uM1; uniform int uRot; uniform int uFlip;
uniform float uExp; uniform vec3 uWB; uniform float uContrast, uHigh, uShad, uWhites, uBlacks, uSat, uVib;
${COMMON}
void main(){
  vec2 b = vec2(dot(uM0, vec3(vUV,1.0)), dot(uM1, vec3(vUV,1.0)));
  if(uFlip==1) b.x = 1.0-b.x;
  vec2 s = b;
  if(uRot==1) s = vec2(b.y, 1.0-b.x); else if(uRot==2) s = vec2(1.0-b.x, 1.0-b.y); else if(uRot==3) s = vec2(1.0-b.y, b.x);
  vec3 c = toLin(texture(uSrc, clamp(s, 0.0, 1.0)).rgb);
  c *= exp2(uExp) * uWB;
  c = toGam(c);
  // whites / blacks levels
  float b0 = -uBlacks*0.12, w0 = 1.0 - uWhites*0.18;
  c = (c - b0) / max(w0 - b0, 0.05);
  // highlights / shadows on luminance
  float L = luma(clamp(c,0.0,1.5));
  float sm = 1.0 - smoothstep(0.0, 0.62, L);
  float hm = smoothstep(0.35, 1.0, L);
  float dL = uShad * 0.32 * sm * sm * (0.15 + L) + uHigh * 0.3 * hm * (uHigh > 0.0 ? (1.2-L) : L);
  c += dL;
  // contrast (S-curve, endpoints fixed)
  c = clamp(c, 0.0, 1.0);
  vec3 g = c*(1.0-c)*(2.0*c-1.0);
  c = c + uContrast * g * (uContrast > 0.0 ? 1.0 : 1.4);
  c = clamp(c, 0.0, 1.0);
  // vibrance + saturation
  float l2 = luma(c);
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float sat = (mx - mn);
  float v = 1.0 + uVib * (1.0 - sat) * 1.2;
  c = mix(vec3(l2), c, v * (1.0 + uSat));
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const FS_BRIGHT = `#version 300 es
precision highp float; in vec2 vUV; out vec4 o;
uniform sampler2D uTex; uniform float uLod; uniform float uThr;
${COMMON}
void main(){
  vec3 c = textureLod(uTex, vUV, uLod).rgb;
  float l = luma(c);
  float m = smoothstep(uThr, 1.0, l);
  o = vec4(c * m, 1.0);
}`;

const FS_BLUR = `#version 300 es
precision highp float; in vec2 vUV; out vec4 o;
uniform sampler2D uTex; uniform vec2 uDir;
void main(){
  float w[5] = float[](0.2270270, 0.1945946, 0.1216216, 0.0540541, 0.0162162);
  vec3 s = texture(uTex, vUV).rgb * w[0];
  for(int i=1;i<5;i++){ s += texture(uTex, vUV + uDir*float(i)).rgb*w[i]; s += texture(uTex, vUV - uDir*float(i)).rgb*w[i]; }
  o = vec4(s, 1.0);
}`;

const FS_FINAL = `#version 300 es
precision highp float; precision highp sampler3D; in vec2 vUV; out vec4 o;
uniform sampler2D uBase; uniform sampler2D uGlow; uniform sampler3D uLut;
uniform float uLutAmt, uLutN, uHal, uBloom, uVig, uFade, uLeak, uLeakSeed;
uniform float uGrain, uGrainCell, uGrainRough, uMono, uSeed; uniform vec2 uOut;
${COMMON}
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  float a = hash(i), b = hash(i+vec2(1,0)), c = hash(i+vec2(0,1)), d = hash(i+vec2(1,1));
  return mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
}
void main(){
  vec3 base = texture(uBase, vUV).rgb;
  vec3 c = base;
  if(uLutAmt > 0.0){
    vec3 lc = texture(uLut, base*((uLutN-1.0)/uLutN) + 0.5/uLutN).rgb;
    c = mix(base, lc, uLutAmt);
  }
  // halation (red-orange glow around highlights) + bloom
  vec3 gl = texture(uGlow, vUV).rgb;
  vec3 lin = toLin(c);
  vec3 gLin = toLin(gl);
  lin += gLin * vec3(1.0, 0.22, 0.05) * uHal * 3.0;
  lin = 1.0 - (1.0 - min(lin,1.0)) * (1.0 - min(gLin * uBloom * 1.6, 1.0));
  // vignette
  float asp = uOut.x / uOut.y;
  vec2 d = (vUV - 0.5) * vec2(asp, 1.0);
  float r = length(d) / length(vec2(asp, 1.0) * 0.5);
  float vg = smoothstep(0.3, 1.05, r);
  if(uVig > 0.0) lin *= 1.0 - vg * vg * uVig * 0.85;
  else lin = mix(lin, vec3(1.0), vg * vg * (-uVig) * 0.6);
  // light leak
  if(uLeak > 0.0){
    float s1 = hash(vec2(uLeakSeed, 1.7)), s2 = hash(vec2(uLeakSeed, 9.1)), s3 = hash(vec2(uLeakSeed, 4.3));
    vec2 p1 = vec2(s1 < 0.5 ? -0.05 : 1.05, 0.15 + 0.7*s2);
    vec2 p2 = vec2(p1.x < 0.5 ? -0.1 : 1.1, 0.1 + 0.8*s3);
    vec2 q1 = (vUV - p1) * vec2(asp, 1.0), q2 = (vUV - p2) * vec2(asp, 1.0);
    vec3 leak = vec3(1.0, 0.35, 0.08) * exp(-dot(q1,q1)*5.0) + vec3(1.0, 0.65, 0.2) * exp(-dot(q2,q2)*14.0) * 0.8;
    lin = 1.0 - (1.0 - lin) * (1.0 - clamp(leak * uLeak * 1.4, 0.0, 1.0));
  }
  c = toGam(lin);
  // fade (lift blacks)
  c = uFade*0.14 + c*(1.0 - uFade*0.17);
  // grain
  if(uGrain > 0.0){
    vec2 gp = vUV * uOut / uGrainCell + uSeed;
    float n = vnoise(gp) * 0.6 + vnoise(gp*2.03 + 17.0) * 0.4;
    float wn = hash(floor(vUV*uOut) + uSeed);
    n = mix(n, wn, uGrainRough * 0.6) - 0.5;
    float L = luma(c);
    float w = 0.25 + 3.0 * L * (1.0 - L);
    vec3 nn = vec3(n);
    if(uMono < 0.5){
      float nr = vnoise(gp*1.1 + 31.0) - 0.5, nb = vnoise(gp*0.9 + 57.0) - 0.5;
      nn += vec3(nr, 0.0, nb) * 0.25;
    }
    c += nn * uGrain * 0.22 * w;
  }
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

class Engine {
  constructor(canvas) {
    this.canvas = canvas || document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: false, antialias: false });
    if (!gl) throw new Error('This device does not support WebGL2');
    this.gl = gl;
    this.maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_VIEWPORT_DIMS)[0], 16384);
    this.progs = {
      base: this._prog(FS_BASE), bright: this._prog(FS_BRIGHT), blur: this._prog(FS_BLUR), final: this._prog(FS_FINAL),
    };
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.vao = vao;
    this.srcTex = gl.createTexture(); this.srcKey = null;
    this.luts = new Map();
    this.identityLut = this._makeIdentityLut();
    this.base = null; this.small = [null, null];
  }
  _prog(fs) {
    const gl = this.gl;
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }
  _makeIdentityLut() {
    const N = FilmData.LUT_SIZE, d = new Uint8Array(N * N * N * 4); let i = 0;
    for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) { d[i++] = r * 255 / (N - 1); d[i++] = g * 255 / (N - 1); d[i++] = b * 255 / (N - 1); d[i++] = 255; }
    return this._upload3D(d);
  }
  _upload3D(data) {
    const gl = this.gl, N = FilmData.LUT_SIZE, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, N, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }
  setLUT(id, data) { const old = this.luts.get(id); if (old) this.gl.deleteTexture(old); this.luts.set(id, this._upload3D(data)); }
  _fbo(w, h, mip) {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  }
  _freeFbo(f) { if (!f) return; this.gl.deleteTexture(f.tex); this.gl.deleteFramebuffer(f.fb); }
  setSource(src, key) {
    if (key && key === this.srcKey) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.srcW = src.width; this.srcH = src.height; this.srcKey = key || null;
  }
  _draw(prog, fb, w, h, flipY) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h);
    gl.uniform1f(prog.u.uFlipY, flipY ? 1 : 0);
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // Render current source with params into this.canvas at w x h. opts.neutral = show original.
  render(params, w, h, opts = {}) {
    const gl = this.gl, P = opts.neutral ? Object.assign(cloneParams(DEFAULT_PARAMS), { crop: params.crop }) : params;
    w = Math.min(w, this.maxSize); h = Math.min(h, this.maxSize);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    if (!this.base || this.base.w !== w || this.base.h !== h) { this._freeFbo(this.base); this.base = this._fbo(w, h, true); }
    const sk = Math.min(1, 480 / Math.max(w, h)), sw = Math.max(8, Math.round(w * sk)), sh = Math.max(8, Math.round(h * sk));
    if (!this.small[0] || this.small[0].w !== sw || this.small[0].h !== sh) {
      this._freeFbo(this.small[0]); this._freeFbo(this.small[1]);
      this.small = [this._fbo(sw, sh), this._fbo(sw, sh)];
    }
    const geo = cropGeometry(this.srcW, this.srcH, P.crop);
    // --- base pass
    let pr = this.progs.base; gl.useProgram(pr.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.srcTex); gl.uniform1i(pr.u.uSrc, 0);
    gl.uniform3f(pr.u.uM0, geo.map[0], geo.map[1], geo.map[2]); gl.uniform3f(pr.u.uM1, geo.map[3], geo.map[4], geo.map[5]);
    gl.uniform1i(pr.u.uRot, geo.rot); gl.uniform1i(pr.u.uFlip, geo.flip ? 1 : 0);
    const m = P.match;
    const t = P.temp / 100, ti = P.tint / 100;
    const wb = [1 + 0.28 * t, 1 - 0.02 * Math.abs(t) - 0.22 * ti, 1 - 0.28 * t];
    if (m && m.mul) { wb[0] *= m.mul[0]; wb[1] *= m.mul[1]; wb[2] *= m.mul[2]; }
    gl.uniform1f(pr.u.uExp, P.exposure + (m ? m.exp || 0 : 0));
    gl.uniform3f(pr.u.uWB, wb[0], wb[1], wb[2]);
    gl.uniform1f(pr.u.uContrast, P.contrast / 100); gl.uniform1f(pr.u.uHigh, P.highlights / 100); gl.uniform1f(pr.u.uShad, P.shadows / 100);
    gl.uniform1f(pr.u.uWhites, P.whites / 100); gl.uniform1f(pr.u.uBlacks, P.blacks / 100);
    gl.uniform1f(pr.u.uSat, P.saturation / 100); gl.uniform1f(pr.u.uVib, P.vibrance / 100);
    this._draw(pr, this.base.fb, w, h, false);
    gl.bindTexture(gl.TEXTURE_2D, this.base.tex); gl.generateMipmap(gl.TEXTURE_2D);
    // --- glow passes (only if needed)
    const needGlow = (P.halation > 0 || P.bloom > 0);
    if (needGlow) {
      pr = this.progs.bright; gl.useProgram(pr.p);
      gl.bindTexture(gl.TEXTURE_2D, this.base.tex); gl.uniform1i(pr.u.uTex, 0);
      gl.uniform1f(pr.u.uLod, Math.max(0, Math.log2(w / sw) - 0.5));
      gl.uniform1f(pr.u.uThr, P.bloom > 0 && P.halation === 0 ? 0.55 : 0.62);
      this._draw(pr, this.small[0].fb, sw, sh, false);
      pr = this.progs.blur; gl.useProgram(pr.p); gl.uniform1i(pr.u.uTex, 0);
      const spread = [1.0, 2.2, 3.6];
      for (const sp of spread) {
        gl.bindTexture(gl.TEXTURE_2D, this.small[0].tex); gl.uniform2f(pr.u.uDir, sp / sw, 0);
        this._draw(pr, this.small[1].fb, sw, sh, false);
        gl.bindTexture(gl.TEXTURE_2D, this.small[1].tex); gl.uniform2f(pr.u.uDir, 0, sp / sh);
        this._draw(pr, this.small[0].fb, sw, sh, false);
      }
    }
    // --- final pass
    pr = this.progs.final; gl.useProgram(pr.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.base.tex); gl.uniform1i(pr.u.uBase, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.small[0].tex); gl.uniform1i(pr.u.uGlow, 1);
    const lut = P.film && this.luts.get(P.film);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, lut || this.identityLut); gl.uniform1i(pr.u.uLut, 2);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(pr.u.uLutAmt, lut ? P.filmAmt / 100 : 0); gl.uniform1f(pr.u.uLutN, FilmData.LUT_SIZE);
    gl.uniform1f(pr.u.uHal, needGlow ? P.halation / 100 : 0); gl.uniform1f(pr.u.uBloom, needGlow ? P.bloom / 100 : 0);
    gl.uniform1f(pr.u.uVig, P.vignette / 100); gl.uniform1f(pr.u.uFade, P.fade / 100);
    gl.uniform1f(pr.u.uLeak, P.leak / 100); gl.uniform1f(pr.u.uLeakSeed, P.leakSeed || 1);
    const short = Math.min(w, h);
    const cell = Math.max(0.6, short / (2000 - (P.grainSize / 100) * 1600)); // grain size relative to picture
    gl.uniform1f(pr.u.uGrain, P.grain / 100); gl.uniform1f(pr.u.uGrainCell, cell); gl.uniform1f(pr.u.uGrainRough, P.grainRough / 100);
    const film = P.film && FilmData.FILMS.find(f => f.id === P.film);
    gl.uniform1f(pr.u.uMono, film && film.mono ? 1 : 0); gl.uniform1f(pr.u.uSeed, opts.seed || 7.3);
    gl.uniform2f(pr.u.uOut, w, h);
    this._draw(pr, null, w, h, true);
    return this.canvas;
  }
}

window.FilmEngine = { Engine, DEFAULT_PARAMS, cloneParams, cropGeometry, outputSize, RATIOS };
