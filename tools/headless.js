/* 无头运行环境：在 Node 里模拟浏览器画布，用来跑逻辑自检与导出预览图（开发用，不随游戏发布） */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib');
const ROOT = path.join(__dirname, '..', 'js');

function parseColor(s) {
  if (typeof s !== 'string') return [0, 0, 0, 255];
  s = s.trim();
  if (s[0] === '#') {
    let h = s.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  }
  const m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const p = m[1].split(',').map(Number);
    return [p[0] | 0, p[1] | 0, p[2] | 0, p.length > 3 ? Math.round(p[3] * 255) : 255];
  }
  return [255, 0, 255, 255];
}

// 极简软件画布：支持 fillRect / drawImage / getImageData / putImageData / 全局透明度 / 平移
function makeCanvas(w, h) {
  const c = { style: {}, classList: { add() {}, remove() {}, toggle() {} } };
  let W = 0, H = 0, data = new Uint8ClampedArray(0);
  Object.defineProperty(c, 'width', { get() { return W; }, set(v) { W = v | 0; data = new Uint8ClampedArray(W * H * 4); } });
  Object.defineProperty(c, 'height', { get() { return H; }, set(v) { H = v | 0; data = new Uint8ClampedArray(W * H * 4); } });
  c._data = function () { return data; };
  const st = { alpha: 1, tx: 0, ty: 0 }, stack = [];
  function blend(i, r, g, b, a) {
    if (a >= 255) { data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255; return; }
    if (a <= 0) return;
    const da = data[i + 3], k = a / 255, ik = 1 - k;
    data[i] = r * k + data[i] * ik; data[i + 1] = g * k + data[i + 1] * ik; data[i + 2] = b * k + data[i + 2] * ik;
    data[i + 3] = a + da * ik;
  }
  const ctx = {
    fillStyle: '#000', imageSmoothingEnabled: false,
    get globalAlpha() { return st.alpha; }, set globalAlpha(v) { st.alpha = v; },
    save() { stack.push([st.alpha, st.tx, st.ty, ctx.fillStyle]); },
    restore() { const s = stack.pop(); if (s) { st.alpha = s[0]; st.tx = s[1]; st.ty = s[2]; ctx.fillStyle = s[3]; } },
    translate(x, y) { st.tx += x; st.ty += y; },
    setTransform() { st.tx = 0; st.ty = 0; },
    clearRect(x, y, w, h) {
      const x0 = Math.round(x + st.tx), y0 = Math.round(y + st.ty), x1 = Math.round(x + w + st.tx), y1 = Math.round(y + h + st.ty);
      for (let yy = Math.max(0, y0); yy < Math.min(H, y1); yy++) for (let xx = Math.max(0, x0); xx < Math.min(W, x1); xx++) {
        const i = (yy * W + xx) * 4;
        data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
      }
    },
    fillRect(x, y, w, h) {
      const col = parseColor(ctx.fillStyle), a = Math.round(col[3] * st.alpha);
      const x0 = Math.round(x + st.tx), y0 = Math.round(y + st.ty), x1 = Math.round(x + w + st.tx), y1 = Math.round(y + h + st.ty);
      for (let yy = Math.max(0, y0); yy < Math.min(H, y1); yy++) for (let xx = Math.max(0, x0); xx < Math.min(W, x1); xx++) blend((yy * W + xx) * 4, col[0], col[1], col[2], a);
    },
    drawImage(img) {
      if (!img || !img._data) return;
      const src = img._data(), sw = img.width, sh = img.height;
      let sx = 0, sy = 0, cw = sw, ch = sh, dx, dy, dw, dh;
      if (arguments.length >= 9) { sx = arguments[1]; sy = arguments[2]; cw = arguments[3]; ch = arguments[4]; dx = arguments[5]; dy = arguments[6]; dw = arguments[7]; dh = arguments[8]; }
      else if (arguments.length >= 5) { dx = arguments[1]; dy = arguments[2]; dw = arguments[3]; dh = arguments[4]; }
      else { dx = arguments[1]; dy = arguments[2]; dw = sw; dh = sh; }
      dx = Math.round(dx + st.tx); dy = Math.round(dy + st.ty);
      for (let yy = 0; yy < dh; yy++) for (let xx = 0; xx < dw; xx++) {
        const px = Math.floor(sx + xx * cw / dw), py = Math.floor(sy + yy * ch / dh);
        if (px < 0 || py < 0 || px >= sw || py >= sh) continue;
        const X = dx + xx, Y = dy + yy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const si = (py * sw + px) * 4;
        blend((Y * W + X) * 4, src[si], src[si + 1], src[si + 2], Math.round(src[si + 3] * st.alpha));
      }
    },
    getImageData(x, y, w, h) {
      const out = new Uint8ClampedArray(w * h * 4);
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
        const X = x + xx, Y = y + yy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const si = (Y * W + X) * 4, di = (yy * w + xx) * 4;
        out[di] = data[si]; out[di + 1] = data[si + 1]; out[di + 2] = data[si + 2]; out[di + 3] = data[si + 3];
      }
      return { data: out, width: w, height: h };
    },
    putImageData(im, x, y) {
      for (let yy = 0; yy < im.height; yy++) for (let xx = 0; xx < im.width; xx++) {
        const X = x + xx, Y = y + yy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const si = (yy * im.width + xx) * 4, di = (Y * W + X) * 4;
        data[di] = im.data[si]; data[di + 1] = im.data[si + 1]; data[di + 2] = im.data[si + 2]; data[di + 3] = im.data[si + 3];
      }
    },
    createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; }
  };
  c.getContext = function () { return ctx; };
  c.toDataURL = function () { return ''; };
  c.width = w; c.height = h;
  return c;
}

function makeSandbox() {
  const sb = { console, Math, Date, JSON, Set, Map, Object, Array, String, Number, Boolean, Error, Promise, RegExp,
    Uint8Array, Uint8ClampedArray, Int8Array, Int16Array, Int32Array, Uint32Array, Float32Array, Float64Array,
    isNaN, isFinite, parseInt, parseFloat, Infinity, NaN, undefined };
  sb.window = sb; sb.globalThis = sb;
  sb.document = {
    createElement: function (t) { return t === 'canvas' ? makeCanvas(8, 8) : { style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} }; },
    addEventListener() {}, querySelector: function () { return null; }, getElementById: function () { return null; },
    body: { classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} }, createTextNode: function () { return {}; }
  };
  sb.navigator = { vibrate: null, userAgent: 'node', maxTouchPoints: 0 };
  sb.localStorage = { _d: {}, getItem: function (k) { return this._d[k] || null; }, setItem: function (k, v) { this._d[k] = String(v); }, removeItem: function (k) { delete this._d[k]; } };
  sb.requestAnimationFrame = function () { return 0; };
  sb.cancelAnimationFrame = function () {};
  sb.addEventListener = function () {};
  sb.setTimeout = setTimeout; sb.clearTimeout = clearTimeout;
  sb.performance = { now: function () { return Date.now(); } };
  vm.createContext(sb);
  return sb;
}
function load(sb, files) {
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sb, { filename: f });
}

const crcTable = (function () {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type, 'ascii'), data]), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
// 把软件画布编码成 PNG（放大 scale 倍便于肉眼检查）
function png(canvas, scale) {
  scale = scale || 1;
  const w = canvas.width, h = canvas.height, src = canvas._data();
  const W = w * scale, raw = Buffer.alloc((W * 4 + 1) * h * scale);
  for (let y = 0; y < h * scale; y++) {
    const row = y * (W * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < W; x++) {
      const si = (((y / scale) | 0) * w + ((x / scale) | 0)) * 4, di = row + 1 + x * 4;
      raw[di] = src[si]; raw[di + 1] = src[si + 1]; raw[di + 2] = src[si + 2]; raw[di + 3] = src[si + 3];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(h * scale, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// 战局逻辑只依赖这三样外部状态：无头运行时用空壳代替
function stub(G) {
  G.view = { w: 480, h: 270, scale: 1 };
  G.input = { mx: 0, my: 0, sprint: false, touch: false, aim: false, ax: 0, ay: 0, fire: false, fireEdge: false,
    interact: false, reload: false, swap: false, inv: false, pause: false, bandage: false, medkit: false, mouseX: 240, mouseY: 135 };
  G.ui = { toast() {}, openLoot() {}, closeLoot() {}, showResult() {}, refresh() {}, hud() {} };
}

module.exports = { ROOT: ROOT, makeCanvas: makeCanvas, makeSandbox: makeSandbox, load: load, png: png, stub: stub };
