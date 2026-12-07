/* 像素撤离 · iso —— 等距投影、地图网格、视线、寻路 */
(function (root) {
  'use strict';
  const G = root.G, U = G.util;

  // 世界坐标以「格」为单位；格 (tx,ty) 覆盖 [tx,tx+1) x [ty,ty+1)。2:1 菱形地块 32x16
  const Iso = G.iso = {
    sx: function (x, y) { return (x - y) * 16; },
    sy: function (x, y) { return (x + y) * 8; },
    wx: function (sx, sy) { return (sx / 16 + sy / 8) / 2; },
    wy: function (sx, sy) { return (sy / 8 - sx / 16) / 2; }
  };

  function GameMap(w, h) {
    this.w = w; this.h = h;
    const n = w * h;
    this.terrain = new Uint8Array(n);
    this.solid = new Uint8Array(n);   // 0 可通行；1 挡视线也挡移动；2 只挡移动（矮掩体）
    this.wall = new Uint8Array(n);    // 0 无；1 砖墙；2 混凝土墙；3 铁皮墙
    this.props = [];
    this.loot = [];                   // { kind, tx, ty }
    this.spawn = null;
    this.extracts = [];
    this.enemies = [];
  }
  const P = GameMap.prototype;
  P.idx = function (tx, ty) { return ty * this.w + tx; };
  P.inb = function (tx, ty) { return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h; };
  P.solidAt = function (x, y) {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return true;
    return this.solid[ty * this.w + tx] !== 0;
  };
  P.sightAt = function (x, y) {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return true;
    return this.solid[ty * this.w + tx] === 1;
  };
  // 半径 r 的圆是否碰到任何阻挡格
  P.collides = function (x, y, r) {
    const x0 = Math.floor(x - r), x1 = Math.floor(x + r), y0 = Math.floor(y - r), y1 = Math.floor(y + r);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const s = (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) ? true : this.solid[ty * this.w + tx] !== 0;
      if (!s) continue;
      const nx = U.clamp(x, tx, tx + 1), ny = U.clamp(y, ty, ty + 1);
      const dx = x - nx, dy = y - ny;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  };
  P.los = function (x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy), n = Math.ceil(d / 0.2);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.sightAt(x0 + dx * t, y0 + dy * t)) return false;
    }
    return true;
  };
  P.walkable = function (x0, y0, x1, y1, r) {
    const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(d / 0.25));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (this.collides(x0 + dx * t, y0 + dy * t, r)) return false;
    }
    return true;
  };
  // 从 (x,y) 出发能走到的所有格子
  P.reach = function (x, y) {
    const w = this.w, sol = this.solid, out = new Uint8Array(w * this.h);
    const sx = Math.floor(x), sy = Math.floor(y);
    if (!this.inb(sx, sy) || sol[sy * w + sx]) return out;
    const q = [sy * w + sx];
    out[sy * w + sx] = 1;
    while (q.length) {
      const c = q.pop(), cx = c % w, cy = (c / w) | 0;
      if (cx > 0 && !sol[c - 1] && !out[c - 1]) { out[c - 1] = 1; q.push(c - 1); }
      if (cx < w - 1 && !sol[c + 1] && !out[c + 1]) { out[c + 1] = 1; q.push(c + 1); }
      if (cy > 0 && !sol[c - w] && !out[c - w]) { out[c - w] = 1; q.push(c - w); }
      if (cy < this.h - 1 && !sol[c + w] && !out[c + w]) { out[c + w] = 1; q.push(c + w); }
    }
    return out;
  };
  // A* 寻路（8 方向，不切角），返回拉直后的路点数组；找不到返回 null
  P.findPath = function (x0, y0, x1, y1) {
    const w = this.w, h = this.h, sol = this.solid;
    const sx = U.clamp(Math.floor(x0), 0, w - 1), sy = U.clamp(Math.floor(y0), 0, h - 1);
    let gx = U.clamp(Math.floor(x1), 0, w - 1), gy = U.clamp(Math.floor(y1), 0, h - 1);
    if (sol[sy * w + sx]) return null;
    let exact = true;
    if (sol[gy * w + gx]) {
      exact = false;
      let bd = 99, bx = -1, by = -1;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const nx = gx + ox, ny = gy + oy;
        if (this.inb(nx, ny) && !sol[ny * w + nx] && ox * ox + oy * oy < bd) { bd = ox * ox + oy * oy; bx = nx; by = ny; }
      }
      if (bx < 0) return null;
      gx = bx; gy = by;
    }
    const start = sy * w + sx, goal = gy * w + gx, raw = [];
    if (start !== goal) {
      const N = w * h;
      if (!this._ag) {
        this._ag = new Float32Array(N); this._af = new Int32Array(N);
        this._ac = new Uint8Array(N); this._as = new Uint32Array(N); this._run = 0;
      }
      const ag = this._ag, af = this._af, ac = this._ac, as = this._as, run = ++this._run;
      const hf = [], hi = [];
      const push = function (f, i) {
        let k = hf.length;
        hf.push(f); hi.push(i);
        while (k > 0) {
          const p = (k - 1) >> 1;
          if (hf[p] <= f) break;
          hf[k] = hf[p]; hi[k] = hi[p]; k = p;
        }
        hf[k] = f; hi[k] = i;
      };
      const pop = function () {
        const top = hi[0], lf = hf.pop(), li = hi.pop(), n = hf.length;
        if (n > 0) {
          let k = 0;
          for (;;) {
            let c = 2 * k + 1;
            if (c >= n) break;
            if (c + 1 < n && hf[c + 1] < hf[c]) c++;
            if (hf[c] >= lf) break;
            hf[k] = hf[c]; hi[k] = hi[c]; k = c;
          }
          hf[k] = lf; hi[k] = li;
        }
        return top;
      };
      const hfun = function (i) {
        const dx = Math.abs((i % w) - gx), dy = Math.abs(((i / w) | 0) - gy);
        return dx + dy - 0.5858 * Math.min(dx, dy);
      };
      ag[start] = 0; af[start] = -1; as[start] = run; ac[start] = 0;
      push(hfun(start), start);
      let found = false;
      while (hf.length) {
        const cur = pop();
        if (as[cur] !== run || ac[cur] === 2) continue;
        ac[cur] = 2;
        if (cur === goal) { found = true; break; }
        const cx = cur % w, cy = (cur / w) | 0, cg = ag[cur];
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const nx = cx + ox, ny = cy + oy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const ni = ny * w + nx;
          if (sol[ni] || (as[ni] === run && ac[ni] === 2)) continue;
          if (ox && oy && (sol[cy * w + nx] || sol[ny * w + cx])) continue;
          const ng = cg + (ox && oy ? 1.4142 : 1);
          if (as[ni] !== run || ng < ag[ni]) {
            ag[ni] = ng; af[ni] = cur; as[ni] = run; ac[ni] = 1;
            push(ng + hfun(ni), ni);
          }
        }
      }
      if (!found) return null;
      for (let i = goal; i !== start; i = af[i]) raw.push({ x: (i % w) + 0.5, y: ((i / w) | 0) + 0.5 });
      raw.reverse();
    }
    if (exact) raw.push({ x: x1, y: y1 });
    const pts = [];
    let cx = x0, cy = y0, i = 0;
    while (i < raw.length) {
      let j = Math.min(raw.length - 1, i + 10);
      while (j > i && !this.walkable(cx, cy, raw[j].x, raw[j].y, 0.3)) j--;
      pts.push(raw[j]); cx = raw[j].x; cy = raw[j].y; i = j + 1;
    }
    return pts;
  };

  G.GameMap = GameMap;
})(typeof window !== 'undefined' ? window : globalThis);
