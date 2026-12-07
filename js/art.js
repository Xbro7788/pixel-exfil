/* 像素撤离 · art —— 全部像素美术都在运行时用代码画出来，不依赖任何图片文件 */
(function (root) {
  'use strict';
  const G = root.G, U = G.util;
  const A = G.art = {};

  function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function rgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function shade(hex, f) {
    const c = rgb(hex);
    const k = function (v) { return U.clamp(Math.round(v * f), 0, 255); };
    return 'rgb(' + k(c[0]) + ',' + k(c[1]) + ',' + k(c[2]) + ')';
  }
  function line(g, x0, y0, x1, y1, col) {
    g.fillStyle = col;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      g.fillRect(x0, y0, 1, 1);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  A.line = line;
  // 给不透明像素的外圈描 1 像素深色边
  function outline(c, col) {
    const g = c.getContext('2d'), w = c.width, h = c.height;
    const im = g.getImageData(0, 0, w, h), d = im.data, add = [], k = rgb(col);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] > 0) continue;
      if ((x > 0 && d[i - 1] > 0) || (x < w - 1 && d[i + 7] > 0) || (y > 0 && d[i - w * 4 + 3] > 0) || (y < h - 1 && d[i + w * 4 + 3] > 0)) add.push(i);
    }
    for (let j = 0; j < add.length; j++) { const i = add[j]; d[i] = k[0]; d[i + 1] = k[1]; d[i + 2] = k[2]; d[i + 3] = 255; }
    g.putImageData(im, 0, 0);
  }
  // 边缘带随机抖动的椭圆色块
  function blob(g, cx, cy, rx, ry, col, r) {
    g.fillStyle = col;
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1 - r() * 0.28) g.fillRect(x, y, 1, 1);
    }
  }

  // ———————————————————— 地块 ————————————————————
  const TP = {
    0: ['#4d6b3c', '#44603a', '#5a7a45', '#3d5733'],   // 草
    1: ['#7b6a50', '#6e5f47', '#8a785b', '#5f513c'],   // 土
    2: ['#4b4b54', '#44444d', '#55555f', '#3c3c44'],   // 沥青
    5: ['#8b6b47', '#7d5f3f', '#9a7850', '#6b5035'],   // 木地板
    6: ['#87878a', '#7c7c80', '#939396', '#6e6e72'],   // 水泥
    7: ['#74828c', '#697781', '#81909a', '#5c6871'],   // 瓷砖
    8: ['#2f4229', '#293a24', '#364a2f', '#222f1f'],   // 地图外：近处（暗草）
    9: ['#1c261b', '#182018', '#202b1e', '#131a13']    // 地图外：远处（更暗）
  };
  const tileCache = {};
  A.tile = function (type, v) {
    const key = type + '_' + v;
    if (tileCache[key]) return tileCache[key];
    const c = mk(32, 16), g = c.getContext('2d'), r = U.rng(type * 97 + v * 13 + 5);
    const pal = TP[type === 3 || type === 4 ? 2 : type];
    for (let j = 0; j < 16; j++) {
      const k = j < 8 ? j : 15 - j;
      for (let x = 15 - 2 * k; x <= 16 + 2 * k; x++) {
        const n = r();
        let col;
        if (type === 5) {                       // 木地板：木板沿世界 x 方向
          const u = x - 2 * j + 64, pl = Math.floor(u / 9);
          col = (pl * 7 + v) % 3 === 0 ? pal[2] : pal[0];
          if (u % 9 === 0) col = pal[3];
          else if ((x + 2 * j + pl * 11) % 23 === 0) col = pal[1];
          else if (n < 0.06) col = pal[1];
        } else if (type === 7) {                // 瓷砖
          const u = Math.floor((x - 2 * j + 64) / 8), w2 = Math.floor((x + 2 * j) / 8);
          col = ((u + w2) & 1) ? pal[0] : pal[2];
          if ((x - 2 * j + 64) % 8 === 0 || (x + 2 * j) % 8 === 0) col = pal[3];
          else if (n < 0.04) col = pal[1];
        } else if (type === 6) {                // 水泥：伸缩缝
          col = pal[0];
          if ((x - 2 * j + 64) % 16 === 0 || (x + 2 * j) % 16 === 0) col = pal[3];
          else if (n < 0.1) col = pal[1]; else if (n < 0.16) col = pal[2];
        } else if (type === 3 || type === 4) {  // 公路中线
          col = n < 0.1 ? pal[1] : n < 0.16 ? pal[2] : pal[0];
          if (type === 3 ? Math.abs(2 * (j - 8) - (x - 16)) < 2 : Math.abs(2 * (j - 8) + (x - 16)) < 2) col = n < 0.15 ? '#a89f5e' : '#c9c06e';
        } else {
          col = n < 0.13 ? pal[1] : n < 0.22 ? pal[2] : pal[0];
          if (type === 0 && n > 0.965) col = pal[3];
          if (type === 2 && n > 0.97) col = pal[3];
        }
        g.fillStyle = col; g.fillRect(x, j, 1, 1);
      }
    }
    return (tileCache[key] = c);
  };

  // ———————————————————— 等距长方体 ————————————————————
  // 占地 [x0,x1]x[y0,y1]（格），高 z0..z1（像素）。col(face, u, v, vEnd) 返回颜色；face 0 顶面 1 左面 2 右面
  function isoBox(g, ox, oy, x0, y0, x1, y1, z0, z1, col) {
    const sxL = Math.round((x0 - y1) * 16), sxR = Math.round((x1 - y0) * 16);
    const sxM = Math.round((x1 - y1) * 16), sxT = Math.round((x0 - y0) * 16);
    for (let sx = sxL; sx < sxR; sx++) {
      const yu = (x0 + y0) * 8 + Math.abs(sx + 0.5 - sxT) / 2;
      const yl = sx < sxM ? (x0 + y1) * 8 + (sx + 0.5 - sxL) / 2 : (x1 + y1) * 8 - (sx + 0.5 - sxM) / 2;
      const t0 = Math.round(yu - z1), t1 = Math.round(yl - z1), b1 = Math.round(yl - z0);
      for (let y = t0; y < t1; y++) { g.fillStyle = col(0, sx - sxL, y - t0, t1 - t0); g.fillRect(ox + sx, oy + y, 1, 1); }
      const face = sx < sxM ? 1 : 2;
      for (let y = t1; y < b1; y++) { g.fillStyle = col(face, face === 1 ? sx - sxL : sx - sxM, y - t1, b1 - t1); g.fillRect(ox + sx, oy + y, 1, 1); }
    }
  }
  // 以格子原点为锚点的长方体精灵
  function boxSprite(w, d, h, col) {
    const sxL = -Math.round(d * 16), sxR = Math.round(w * 16);
    const c = mk(sxR - sxL, h + 8 * (w + d) + 2), g = c.getContext('2d');
    isoBox(g, -sxL, h, 0, 0, w, d, 0, h, col);
    return { c: c, ox: sxL, oy: -h };
  }
  // 带描边的通用箱子，deco(face,u,v,vEnd) 可覆盖个别像素
  function bakeBox(w, d, h, col, opened, deco) {
    const dk = shade(col, 0.5), tm = opened ? 0.66 : 1;
    return boxSprite(w, d, h, function (face, u, v, vEnd) {
      if (face === 0) {
        if (v === 0 || v === vEnd - 1) return shade(col, 0.7 * tm);
        const o = deco ? deco(0, u, v, vEnd) : null;
        return o || shade(col, 1.22 * tm);
      }
      if (v === 0 || v === h - 1) return dk;
      const o = deco ? deco(face, u, v, vEnd) : null;
      return o || shade(col, (face === 1 ? 0.72 : 0.92) * (opened ? 0.85 : 1));
    });
  }

  // ———————————————————— 墙 ————————————————————
  A.HW = 22;
  const WALL = {
    1: { top: '#b0897a', left: '#7d4638', right: '#96563f', mortar: '#5e342b' },   // 砖
    2: { top: '#a9abb0', left: '#6c6e75', right: '#858890', mortar: '#5a5c63' },   // 混凝土
    3: { top: '#8f9aa3', left: '#56626b', right: '#6c7983', mortar: '#48525a' }    // 铁皮
  };
  const wallCache = {};
  A.wall = function (mat) {
    if (wallCache[mat]) return wallCache[mat];
    const P = WALL[mat], h = A.HW, r = U.rng(mat * 77 + 3);
    const s = boxSprite(1, 1, h, function (face, u, v) {
      if (face === 0) return r() < 0.07 ? shade(P.top, 0.93) : P.top;
      const base = face === 1 ? P.left : P.right;
      let c = base;
      if (mat === 1) {                       // 砖
        const row = Math.floor(v / 4), off = (row & 1) * 4;
        if (v % 4 === 3 || (u + off) % 8 === 7) c = P.mortar;
        else if ((Math.floor((u + off) / 8) * 5 + row * 3) % 7 === 0) c = shade(base, 1.13);
        else if (r() < 0.05) c = shade(base, 0.9);
      } else if (mat === 2) {                // 混凝土
        if (v === h - 1) c = P.mortar;
        else if (u === 15) c = shade(base, 0.86);
        else if (r() < 0.07) c = shade(base, 0.93);
      } else {                               // 铁皮：竖向波纹 + 锈点
        if (u % 4 === 3) c = P.mortar;
        else if (v === 0) c = shade(base, 1.18);
        else if (r() < 0.035) c = '#7a5a44';
      }
      if (v === h - 1) c = shade(c, 0.78);
      return c;
    });
    return (wallCache[mat] = s);
  };

  // ———————————————————— 野外道具 ————————————————————
  function bakeTree(v) {
    const c = mk(32, 44), g = c.getContext('2d'), r = U.rng(100 + v * 17);
    g.fillStyle = '#4a3526'; g.fillRect(14, 30, 4, 12);
    g.fillStyle = '#3a291d'; g.fillRect(16, 30, 2, 12);
    g.fillStyle = '#5c4330'; g.fillRect(14, 31, 1, 10);
    const cols = v === 0 ? ['#2f4a2a', '#3d6134', '#4f7a3f'] : v === 1 ? ['#2c4630', '#3a5a3a', '#4b7046'] : ['#3a4a26', '#4d6030', '#637a3c'];
    blob(g, 16, 19, 13, 12, cols[0], r);
    blob(g, 14, 17, 10.5, 9.5, cols[1], r);
    blob(g, 12, 14, 7, 6, cols[2], r);
    for (let i = 0; i < 16; i++) {
      g.fillStyle = r() < 0.5 ? cols[2] : cols[1];
      g.fillRect(4 + Math.floor(r() * 18), 7 + Math.floor(r() * 16), 2, 1);
    }
    return { c: c, ox: -16, oy: -34 };
  }
  function bakePine(v) {
    const c = mk(30, 46), g = c.getContext('2d');
    g.fillStyle = '#4a3526'; g.fillRect(14, 36, 2, 8);
    const cols = v === 1 ? ['#22382e', '#2e4a3c', '#3b5c4a'] : ['#1f3a2c', '#2a4d38', '#356245'];
    for (let L = 0; L < 4; L++) {
      const top = 2 + L * 8, wdt = 5 + L * 2.7, hgt = 13;
      for (let y = 0; y < hgt; y++) {
        const hw = Math.round(y * wdt / hgt);
        g.fillStyle = cols[0]; g.fillRect(15 - hw, top + y, hw * 2, 1);
        g.fillStyle = cols[1]; g.fillRect(15 - hw, top + y, Math.max(1, hw), 1);
        g.fillStyle = cols[2]; g.fillRect(15 - hw, top + y, Math.max(1, Math.round(hw * 0.4)), 1);
      }
    }
    return { c: c, ox: -15, oy: -36 };
  }
  function bakeBush(v) {
    const c = mk(20, 16), g = c.getContext('2d'), r = U.rng(300 + v * 7);
    const cols = v ? ['#33502f', '#44683a', '#578046'] : ['#3a5228', '#4d6630', '#637c3c'];
    blob(g, 10, 9, 8.5, 5.5, cols[0], r);
    blob(g, 9, 8, 6.5, 4, cols[1], r);
    blob(g, 7, 6.5, 4, 2.5, cols[2], r);
    return { c: c, ox: -10, oy: -8 };
  }
  function bakeRock(v) {
    const c = mk(20, 16), g = c.getContext('2d'), r = U.rng(400 + v * 7);
    blob(g, 10, 9, 8.5, 5.5, '#5b5f66', r);
    blob(g, 9, 8, 6.5, 4, '#7a7f87', r);
    blob(g, 7, 6.5, 3.5, 2, '#9a9fa6', r);
    g.fillStyle = '#44474d'; g.fillRect(4, 12, 12, 1);
    return { c: c, ox: -10, oy: -8 };
  }
  function bakeBarrel(v) {
    const c = mk(14, 20), g = c.getContext('2d');
    const body = v ? '#3f6a8a' : '#8a4038';
    for (let y = 4; y < 18; y++) {
      g.fillStyle = shade(body, 0.62); g.fillRect(1, y, 12, 1);
      g.fillStyle = body; g.fillRect(2, y, 9, 1);
      g.fillStyle = shade(body, 1.25); g.fillRect(4, y, 2, 1);
    }
    g.fillStyle = shade(body, 0.5); g.fillRect(1, 8, 12, 1); g.fillRect(1, 14, 12, 1);
    for (let y = 1; y < 6; y++) {
      const hw = (y === 1 || y === 5) ? 4 : 5;
      g.fillStyle = y < 3 ? shade(body, 1.35) : shade(body, 1.05);
      g.fillRect(7 - hw, y, hw * 2, 1);
    }
    return { c: c, ox: -7, oy: -10 };
  }
  function bakeSandbag(v) {
    const col = v ? '#9c8a62' : '#a8956a';
    return boxSprite(0.92, 0.92, 8, function (face, u, vv) {
      if (face === 0) return shade(col, 1.12);
      const base = face === 1 ? shade(col, 0.74) : shade(col, 0.92);
      if (vv % 3 === 2) return shade(base, 0.72);
      if ((u + (Math.floor(vv / 3) & 1) * 4) % 8 === 0) return shade(base, 0.8);
      return base;
    });
  }
  function bakeCrate(col, mark) {
    return boxSprite(0.82, 0.82, 11, function (face, u, v, vEnd) {
      const dk = shade(col, 0.55);
      if (face === 0) {
        if (v === 0 || v === vEnd - 1 || u < 2 || u > 23) return dk;
        return (u + v) % 6 === 0 ? shade(col, 0.88) : col;
      }
      const base = face === 1 ? shade(col, 0.8) : shade(col, 0.98);
      if (v === 0 || v === 9) return dk;
      if (u < 2 || u > 11) return dk;
      if (face === 1 && mark && u > 3 && u < 10 && v > 2 && v < 7) return (u + v) % 2 ? '#d9b84a' : dk;
      return v % 4 === 2 ? shade(base, 0.88) : base;
    });
  }
  function bakeCar(v, horiz) {
    const w = horiz ? 2 : 1, d = horiz ? 1 : 2;
    const sxL = -Math.round(d * 16), sxR = Math.round(w * 16), oy = 20;
    const c = mk(sxR - sxL, 46), g = c.getContext('2d');
    const body = ['#7a3b33', '#3d5a73', '#8a8a82'][v], dk = shade(body, 0.68);
    isoBox(g, -sxL, oy, 0, 0, w, d, 0, 8, function (face, u, vv) {
      if (face === 0) return vv < 2 ? shade(body, 1.15) : body;
      const base = face === 1 ? dk : body;
      if (vv >= 5) return (u % 7 > 1 && u % 7 < 5) ? '#16171a' : shade(base, 0.8);
      return base;
    });
    isoBox(g, -sxL, oy, 0.4, 0.15, w - 0.4, d - 0.15, 8, 15, function (face, u, vv) {
      if (face === 0) return shade(body, 1.12);
      if (vv < 1 || vv > 5) return face === 1 ? dk : body;
      return u % 6 === 0 ? (face === 1 ? dk : body) : '#1e2a33';
    });
    return { c: c, ox: sxL, oy: -oy };
  }
  const propCache = {};
  A.prop = function (kind, v, horiz) {
    const key = kind + (v || 0) + (horiz ? 'h' : 'v');
    if (propCache[key]) return propCache[key];
    let s;
    if (kind === 'tree') s = bakeTree(v);
    else if (kind === 'pine') s = bakePine(v);
    else if (kind === 'bush') s = bakeBush(v);
    else if (kind === 'rock') s = bakeRock(v);
    else if (kind === 'barrel') s = bakeBarrel(v);
    else if (kind === 'sandbag') s = bakeSandbag(v);
    else if (kind === 'pcrate') s = bakeCrate(v ? '#7d6a4a' : '#8a6a45', false);
    else if (kind === 'car') s = bakeCar(v, horiz);
    else s = { c: mk(2, 2), ox: 0, oy: 0 };
    return (propCache[key] = s);
  };

  // ———————————————————— 人物 ————————————————————
  const PAL = {
    player: { skin: '#e0b08a', hat: '#3a2c22', top: '#5d7a52', belt: '#2e2a26', pants: '#4a4f5c', boot: '#2a2622', vest: null, kind: 'cap', cap: '#3f5a3a' },
    scav0: { skin: '#d6a57e', hat: '#6b4a34', top: '#7a5a44', belt: '#2e2a26', pants: '#4b4a44', boot: '#2a2622', vest: null, kind: 'cap', cap: '#8a3b34' },
    scav1: { skin: '#c99a78', hat: '#3a3f4a', top: '#4f6272', belt: '#2e2a26', pants: '#3c3a36', boot: '#2a2622', vest: null, kind: 'hood', hood: '#4f6272' },
    scav2: { skin: '#d6a57e', hat: '#5a5a52', top: '#8a7a4a', belt: '#2e2a26', pants: '#5a4a3a', boot: '#2a2622', vest: null, kind: 'cap', cap: '#3a3f4a' },
    guard: { skin: '#d6a57e', hat: '#39453a', top: '#4b5a45', belt: '#23261f', pants: '#3d4639', boot: '#1f1f1c', vest: '#2f3830', kind: 'helmet' }
  };
  A.PAL = PAL;
  const humCache = {};
  A.human = function (who, dir, frame) {
    const key = who + dir + '_' + frame;
    if (humCache[key]) return humCache[key];
    const P = PAL[who], c = mk(28, 34), g = c.getContext('2d');
    const cx = 14, fy = 30, a = dir * Math.PI / 4, wx = Math.cos(a), wy = Math.sin(a);
    const vx = wx - wy, vy = (wx + wy) / 2, nl = Math.hypot(vx, vy) || 1, nx = vx / nl, ny = vy / nl;
    const toward = wx + wy, side = Math.abs(vx) > 1;
    const R = function (x, y, w, h, col) { g.fillStyle = col; g.fillRect(cx + x, fy + y, w, h); };
    const Px = function (x, y, col) { g.fillStyle = col; g.fillRect(cx + x, fy + y, 1, 1); };
    // 腿
    const stride = [0, 1, 0, -1][frame], bx = side ? 0.5 : 1.5;
    const legs = [
      { x: Math.round(-bx + nx * stride * 1.3 - 1), y: Math.max(0, Math.round(ny * stride * 1.3)), lift: frame === 1 ? 1 : 0 },
      { x: Math.round(bx - nx * stride * 1.3 - 1), y: Math.max(0, Math.round(-ny * stride * 1.3)), lift: frame === 3 ? 1 : 0 }
    ];
    legs.sort(function (p, q) { return p.y - q.y; });
    for (let i = 0; i < 2; i++) {
      const L = legs[i];
      R(L.x, -6 + L.y, 2, 5, P.pants);
      Px(L.x, -6 + L.y, shade(P.pants, 0.8));
      R(L.x, -1 + L.y - L.lift, 2, 1, P.boot);
    }
    // 躯干
    const td = shade(P.top, 0.76);
    R(-3, -14, 6, 8, P.top);
    if (toward > 0.5) { R(-3, -14, 1, 7, td); R(2, -14, 1, 7, td); Px(0, -13, td); Px(0, -12, td); }
    else if (toward < -0.5) { R(-3, -14, 1, 7, td); R(2, -14, 1, 7, td); }
    else if (vx > 0) R(-3, -14, 2, 7, td);
    else R(1, -14, 2, 7, td);
    if (P.vest) {
      R(-3, -13, 6, 5, P.vest);
      R(-3, -13, 1, 5, shade(P.vest, 0.8)); R(2, -13, 1, 5, shade(P.vest, 0.8));
      R(-2, -10, 4, 1, shade(P.vest, 1.3));
    }
    R(-3, -7, 6, 1, P.belt);
    // 手臂：从肩到握把
    const gx = Math.round(nx * 3), gy = -10 + Math.round(ny * 2);
    line(g, cx - 3, fy - 12, cx + gx, fy + gy, shade(P.top, 0.9));
    line(g, cx + 2, fy - 12, cx + gx, fy + gy, shade(P.top, 0.9));
    Px(gx, gy, P.skin);
    // 头
    const eye = '#1e1a1a';
    R(-1, -15, 3, 1, shade(P.skin, 0.82));
    R(-2, -20, 5, 5, P.skin);
    if (dir === 1) { Px(-2, -18, eye); Px(1, -18, eye); }
    else if (dir === 0) { Px(0, -18, eye); Px(2, -18, eye); }
    else if (dir === 2) { Px(-2, -18, eye); Px(0, -18, eye); }
    else if (dir === 7) { Px(2, -18, eye); R(-2, -20, 3, 4, P.hat); }
    else if (dir === 3) { Px(-2, -18, eye); R(0, -20, 3, 4, P.hat); }
    else if (dir === 6) { R(-2, -20, 4, 5, P.hat); Px(2, -18, P.skin); Px(2, -17, P.skin); }
    else if (dir === 4) { R(-1, -20, 4, 5, P.hat); Px(-2, -18, P.skin); Px(-2, -17, P.skin); }
    else R(-2, -20, 5, 5, P.hat);
    if (P.kind === 'helmet') {
      R(-3, -22, 7, 3, P.hat);
      R(-3, -19, 1, 3, shade(P.hat, 0.8)); R(3, -19, 1, 3, shade(P.hat, 0.8));
      R(-2, -22, 5, 1, shade(P.hat, 1.3));
      if (toward < -0.5) R(-3, -19, 7, 3, shade(P.hat, 0.9));
    } else if (P.kind === 'hood') {
      R(-3, -22, 7, 3, P.hood);
      R(-3, -19, 1, 4, P.hood); R(3, -19, 1, 4, P.hood);
      if (toward < -0.5) R(-3, -19, 7, 4, P.hood);
    } else {
      R(-2, -22, 5, 2, P.hat);
      if (P.cap) {
        R(-2, -22, 5, 2, P.cap);
        const brim = shade(P.cap, 0.72);
        if (dir === 1) R(-2, -20, 5, 1, brim);
        else if (dir === 0) R(1, -20, 3, 1, brim);
        else if (dir === 2) R(-3, -20, 3, 1, brim);
        else if (dir === 7) R(2, -20, 2, 1, brim);
        else if (dir === 3) R(-3, -20, 2, 1, brim);
      }
    }
    outline(c, '#16181d');
    return (humCache[key] = { c: c, ox: -14, oy: -30, gx: gx, gy: gy, back: toward < -0.5 });
  };
  // 枪：按瞄准角画一条 2 像素粗的线；返回枪口相对脚底的屏幕偏移
  A.gun = function (ang, len) {
    const wx = Math.cos(ang), wy = Math.sin(ang), vx = wx - wy, vy = (wx + wy) / 2;
    const nl = Math.hypot(vx, vy) || 1, nx = vx / nl, ny = vy / nl;
    const gx = Math.round(nx * 3), gy = -10 + Math.round(ny * 2), L = len / 1.2;
    return { gx: gx, gy: gy, mx: gx + vx * L, my: gy + vy * L, back: wx + wy < -0.5 };
  };
  A.drawGun = function (g, x, y, ang, len, dark, light) {
    const q = A.gun(ang, len);
    line(g, x + q.gx, y + q.gy, x + Math.round(q.mx), y + Math.round(q.my), dark);
    line(g, x + q.gx, y + q.gy - 1, x + Math.round(q.mx), y + Math.round(q.my) - 1, light);
  };
  const corpseCache = {};
  A.corpse = function (who) {
    if (corpseCache[who]) return corpseCache[who];
    const P = PAL[who], c = mk(26, 16), g = c.getContext('2d');
    g.fillStyle = '#5a1418';
    for (let y = 0; y < 16; y++) for (let x = 0; x < 26; x++) {
      const dx = (x - 12.5) / 12, dy = (y - 9.5) / 5.5;
      if (dx * dx + dy * dy < 1) g.fillRect(x, y, 1, 1);
    }
    const R = function (x, y, w, h, col) { g.fillStyle = col; g.fillRect(x, y, w, h); };
    R(11, 7, 8, 3, P.pants); R(18, 7, 2, 3, P.boot);
    R(4, 6, 7, 4, P.top); R(4, 9, 7, 1, P.belt);
    R(5, 4, 5, 2, shade(P.top, 0.85));
    R(0, 5, 4, 4, P.skin); R(0, 5, 4, 2, P.hat);
    outline(c, '#16181d');
    return (corpseCache[who] = { c: c, ox: -13, oy: -11 });
  };

  // ———————————————————— 容器 ————————————————————
  const contCache = {};
  A.container = function (kind, opened, who) {
    const key = kind + (opened ? 'o' : 'c') + (who || '');
    if (contCache[key]) return contCache[key];
    let s;
    if (kind === 'crate') s = bakeBox(0.82, 0.82, 11, '#9a7a4e', opened, function (f, u, v) {
      if (f === 0) return (u + v) % 6 === 0 ? shade('#9a7a4e', 1.0) : null;
      if (f === 1 && u > 3 && u < 10 && v > 2 && v < 7) return (u + v) % 2 ? '#d9b84a' : '#6b5330';
      return v % 4 === 2 ? shade('#9a7a4e', 0.66) : null;
    });
    else if (kind === 'toolbox') s = bakeBox(0.74, 0.46, 7, '#b23a3a', opened, function (f, u, v) {
      if (f === 0 && u > 6 && u < 13 && v > 1 && v < 4) return '#2a2c33';
      return v === 3 ? '#7a2424' : null;
    });
    else if (kind === 'medbag') s = bakeBox(0.62, 0.52, 7, '#d9dde4', opened, function (f, u, v, vEnd) {
      if (f === 0) { const du = u - 8, dv = v - (vEnd >> 1); return (Math.abs(du) <= 1 && Math.abs(dv) <= 2) || (Math.abs(du) <= 3 && Math.abs(dv) <= 1) ? '#d8434b' : null; }
      return null;
    });
    else if (kind === 'locker') s = bakeBox(0.7, 0.5, 20, '#5f7386', opened, function (f, u, v) {
      if (f === 1) { if (u === 5) return '#3a4956'; if ((v === 4 || v === 6 || v === 8) && u > 1 && u < 5) return '#3a4956'; if (v === 10 && u > 6 && u < 10) return '#c9d2da'; }
      return null;
    });
    else if (kind === 'wcrate') s = bakeBox(1.0, 0.5, 8, '#56683f', opened, function (f, u, v) {
      if (v === 3) return '#7d9160';
      if (f === 2 && (u === 4 || u === 11) && v > 3 && v < 6) return '#c9d2da';
      return null;
    });
    else if (kind === 'safe') s = bakeBox(0.7, 0.6, 13, '#4a4e57', opened, function (f, u, v) {
      if (f === 1) { if (u > 2 && u < 6 && v > 4 && v < 8) return (u === 4 && v === 6) ? '#22242a' : '#d9b84a'; if (u === 8 && v > 5 && v < 9) return '#a9b0bc'; }
      return null;
    });
    else if (kind === 'office') s = bakeBox(0.7, 0.5, 17, '#b8a67a', opened, function (f, u, v) {
      if (f === 1) { if (v === 5 || v === 11) return '#7d6f4d'; if ((v === 2 || v === 8 || v === 14) && u > 3 && u < 8) return '#5e5438'; }
      return null;
    });
    else if (kind === 'drop') {
      const c = mk(22, 14), g = c.getContext('2d'), r = U.rng(77);
      blob(g, 11, 8, 9, 5, '#3f4a3a', r);
      blob(g, 10, 7, 7, 3.5, '#56624d', r);
      g.fillStyle = '#2a2f27'; g.fillRect(7, 4, 1, 8); g.fillRect(14, 4, 1, 8);
      g.fillStyle = '#8a8f84'; g.fillRect(10, 3, 2, 2);
      outline(c, '#16181d');
      s = { c: c, ox: -11, oy: -8 };
    } else s = A.corpse(who || 'scav0');
    return (contCache[key] = s);
  };

  // ———————————————————— 物品图标（16x16） ————————————————————
  const M1 = '#3a3d46', M2 = '#6c7380', M3 = '#a9b0bc', WD = '#8a5a34', WD2 = '#5e3c22', GD = '#f2c14b', GD2 = '#c9972e';
  const RD = '#d8434b', BL = '#4d8fd6', WH = '#e8ecf2', BK = '#22242a', TN = '#c9a26a', OR = '#e58a3c', YE = '#f5d76e';
  const BR = '#c9a23a', CU = '#d98a5a', OL = '#5b6b4a', OL2 = '#4a583c', NV = '#3f4a5a', NV2 = '#56637a', GN = '#5fae5b';
  const ICONS = {
    w_pistol: [['r', 2, 5, 11, 3, M2], ['r', 2, 5, 11, 1, M3], ['r', 3, 8, 3, 5, M1], ['r', 6, 8, 1, 2, M1], ['p', 7, 9, M1], ['r', 2, 7, 2, 1, M1]],
    w_smg: [['r', 1, 6, 12, 3, M2], ['r', 3, 5, 7, 1, M3], ['r', 13, 7, 2, 1, M1], ['r', 0, 7, 1, 3, M1], ['r', 7, 9, 2, 5, M1], ['r', 4, 9, 2, 3, BK], ['r', 10, 9, 2, 2, M1]],
    w_shotgun: [['r', 1, 6, 14, 1, M1], ['r', 1, 7, 14, 1, M2], ['r', 7, 8, 4, 2, WD], ['r', 0, 7, 5, 3, WD], ['r', 4, 6, 4, 3, M2], ['p', 4, 9, M1]],
    w_rifle: [['r', 0, 7, 15, 1, M1], ['r', 4, 6, 5, 3, WD], ['r', 9, 6, 3, 3, M2], ['r', 12, 7, 3, 3, WD], ['r', 7, 9, 2, 5, M1], ['r', 10, 9, 2, 3, BK], ['p', 10, 5, M1], ['p', 2, 6, M1]],
    a_9mm: [['r', 2, 5, 2, 2, CU], ['r', 2, 7, 2, 6, BR], ['r', 2, 12, 2, 1, GD2], ['r', 7, 5, 2, 2, CU], ['r', 7, 7, 2, 6, BR], ['r', 7, 12, 2, 1, GD2], ['r', 12, 5, 2, 2, CU], ['r', 12, 7, 2, 6, BR], ['r', 12, 12, 2, 1, GD2]],
    a_12g: [['r', 3, 4, 3, 8, RD], ['r', 3, 11, 3, 2, BR], ['p', 3, 4, '#f07b7b'], ['r', 9, 4, 3, 8, RD], ['r', 9, 11, 3, 2, BR], ['p', 9, 4, '#f07b7b']],
    a_762: [['r', 3, 2, 2, 2, CU], ['r', 3, 4, 2, 8, BR], ['r', 3, 11, 2, 2, GD2], ['r', 9, 2, 2, 2, CU], ['r', 9, 4, 2, 8, BR], ['r', 9, 11, 2, 2, GD2]],
    bandage: [['r', 2, 5, 12, 7, WH], ['r', 2, 5, 12, 1, '#b9c0cc'], ['r', 7, 6, 2, 5, RD], ['r', 5, 8, 6, 1, RD], ['r', 2, 11, 12, 1, '#b9c0cc']],
    medkit: [['r', 2, 5, 12, 9, RD], ['r', 2, 5, 12, 1, '#f07b7b'], ['r', 7, 7, 2, 5, WH], ['r', 5, 9, 6, 1, WH], ['r', 6, 3, 4, 2, M1], ['r', 2, 13, 12, 1, '#8f2a31']],
    armor_light: [['r', 3, 3, 10, 11, OL], ['r', 3, 2, 3, 2, OL], ['r', 10, 2, 3, 2, OL], ['r', 6, 2, 4, 2, BK], ['r', 4, 9, 3, 3, OL2], ['r', 9, 9, 3, 3, OL2], ['r', 6, 5, 4, 1, OL2]],
    armor_heavy: [['r', 2, 2, 12, 12, NV], ['r', 2, 1, 3, 2, NV], ['r', 11, 1, 3, 2, NV], ['r', 5, 1, 6, 2, BK], ['r', 4, 4, 8, 5, NV2], ['r', 3, 10, 3, 3, '#2f3846'], ['r', 10, 10, 3, 3, '#2f3846'], ['r', 4, 4, 8, 1, '#6d7c96']],
    helmet: [['r', 4, 3, 8, 2, OL], ['r', 3, 5, 10, 5, OL], ['r', 4, 10, 8, 2, OL2], ['r', 4, 7, 8, 2, BK], ['r', 5, 3, 4, 1, '#7d8f66'], ['r', 3, 11, 2, 2, OL2], ['r', 11, 11, 2, 2, OL2]],
    bp_small: [['r', 4, 4, 8, 10, WD], ['r', 4, 4, 8, 3, '#a8743f'], ['r', 5, 9, 6, 4, WD2], ['r', 6, 2, 1, 2, WD2], ['r', 9, 2, 1, 2, WD2], ['r', 7, 6, 2, 1, GD]],
    bp_mid: [['r', 3, 3, 10, 11, OL], ['r', 3, 3, 10, 3, '#6f8260'], ['r', 1, 7, 2, 5, OL2], ['r', 13, 7, 2, 5, OL2], ['r', 5, 8, 6, 4, OL2], ['r', 6, 1, 1, 2, OL2], ['r', 9, 1, 1, 2, OL2], ['r', 7, 5, 2, 1, GD]],
    bp_large: [['r', 3, 2, 10, 12, NV], ['r', 4, 1, 8, 2, NV2], ['r', 1, 6, 2, 6, '#2f3846'], ['r', 13, 6, 2, 6, '#2f3846'], ['r', 5, 7, 6, 5, NV2], ['r', 5, 11, 6, 1, '#2f3846'], ['r', 7, 4, 2, 1, GD]],
    v_bolts: [['r', 4, 4, 8, 8, M2], ['r', 5, 3, 6, 10, M2], ['r', 3, 5, 10, 6, M2], ['r', 6, 6, 4, 4, M1], ['r', 5, 5, 6, 1, M3]],
    v_tape: [['r', 2, 4, 12, 8, BK], ['r', 3, 3, 10, 10, BK], ['r', 5, 6, 6, 4, M2], ['r', 6, 7, 4, 2, '#111317'], ['r', 3, 4, 5, 1, '#4a4d55']],
    v_wire: [['r', 3, 3, 10, 10, OR], ['r', 2, 5, 12, 6, OR], ['r', 5, 5, 6, 6, OR], ['r', 6, 6, 4, 4, '#7a441c'], ['r', 2, 5, 12, 1, '#f3a868'], ['p', 13, 12, OR], ['p', 14, 13, OR]],
    v_driver: [['r', 6, 1, 4, 6, RD], ['r', 6, 1, 4, 1, '#f07b7b'], ['r', 7, 7, 2, 7, M3], ['p', 7, 14, M2]],
    v_wrench: [['r', 5, 1, 2, 4, M3], ['r', 9, 1, 2, 4, M3], ['r', 5, 4, 6, 2, M3], ['r', 7, 6, 2, 8, M2], ['p', 7, 14, M3]],
    v_circuit: [['r', 2, 3, 12, 10, '#2f7d4f'], ['r', 3, 5, 4, 4, BK], ['r', 9, 7, 3, 3, BK], ['r', 3, 4, 2, 1, GD], ['r', 8, 4, 4, 1, GD], ['r', 8, 11, 3, 1, GD], ['p', 11, 5, GD], ['p', 4, 11, GD]],
    v_battery: [['r', 5, 3, 6, 11, '#4d6a3a'], ['r', 6, 2, 4, 1, M3], ['r', 7, 6, 2, 4, YE], ['r', 6, 7, 4, 1, YE], ['r', 5, 13, 6, 1, '#36492a']],
    v_hdd: [['r', 1, 4, 14, 8, M2], ['r', 2, 5, 6, 6, M3], ['r', 3, 6, 4, 4, M1], ['p', 4, 7, M3], ['r', 9, 5, 4, 2, M1], ['r', 9, 9, 4, 1, M1], ['p', 12, 10, GN]],
    v_gpu: [['r', 1, 4, 14, 7, M1], ['r', 2, 5, 5, 5, BK], ['r', 9, 5, 5, 5, BK], ['p', 4, 7, M3], ['p', 11, 7, M3], ['r', 1, 3, 1, 9, M3], ['r', 4, 11, 8, 1, GD], ['r', 4, 12, 1, 1, GD], ['r', 7, 12, 1, 1, GD], ['r', 10, 12, 1, 1, GD]],
    v_watch: [['r', 6, 1, 4, 14, WD2], ['r', 4, 4, 8, 8, GD], ['r', 5, 5, 6, 6, WH], ['r', 7, 6, 1, 3, BK], ['r', 7, 8, 3, 1, BK], ['r', 4, 4, 8, 1, GD2]],
    v_chain: [['p', 4, 3, GD], ['p', 5, 2, GD], ['p', 7, 2, GD], ['p', 9, 2, GD], ['p', 10, 3, GD], ['p', 11, 4, GD], ['p', 12, 6, GD], ['p', 11, 8, GD], ['p', 10, 9, GD], ['p', 9, 10, GD], ['p', 8, 11, GD], ['p', 6, 11, GD], ['p', 5, 10, GD], ['p', 4, 9, GD], ['p', 3, 8, GD], ['p', 3, 6, GD], ['p', 3, 4, GD], ['r', 6, 12, 4, 3, GD2], ['r', 7, 12, 2, 2, GD]],
    v_coin: [['r', 5, 2, 6, 12, GD], ['r', 3, 4, 10, 8, GD], ['r', 2, 5, 12, 6, GD], ['r', 5, 4, 6, 8, GD2], ['r', 4, 5, 8, 6, GD2], ['r', 7, 6, 2, 4, GD], ['r', 6, 7, 4, 2, GD]],
    v_usb: [['r', 5, 2, 6, 5, M3], ['r', 5, 7, 6, 7, BL], ['p', 6, 4, M1], ['p', 9, 4, M1], ['r', 6, 9, 4, 3, '#2f5a94'], ['r', 5, 12, 6, 1, '#2f5a94']],
    v_intel: [['r', 2, 3, 5, 2, TN], ['r', 2, 5, 12, 9, '#d9b47a'], ['r', 4, 7, 8, 1, '#6e5a3a'], ['r', 4, 9, 8, 1, '#6e5a3a'], ['r', 4, 11, 5, 1, '#6e5a3a'], ['r', 10, 10, 3, 3, RD]],
    v_gold: [['r', 2, 6, 12, 6, GD], ['r', 3, 4, 10, 3, '#ffe08a'], ['r', 3, 4, 10, 1, '#fff2bd'], ['r', 2, 11, 12, 1, GD2], ['r', 5, 7, 6, 1, GD2]],
    v_drugs: [['r', 6, 1, 4, 3, OR], ['r', 5, 4, 6, 10, WH], ['r', 5, 7, 6, 4, BL], ['r', 5, 13, 6, 1, '#b9c0cc'], ['r', 7, 8, 2, 2, WH]],
    v_fuel: [['r', 4, 4, 8, 10, RD], ['r', 6, 2, 4, 2, M1], ['r', 5, 4, 6, 1, '#f07b7b'], ['r', 6, 7, 4, 4, '#8f2a31'], ['r', 7, 8, 2, 2, RD], ['r', 4, 13, 8, 1, '#8f2a31']],
    v_toolkit: [['r', 2, 6, 12, 7, RD], ['r', 2, 6, 12, 1, '#f07b7b'], ['r', 5, 3, 6, 2, M1], ['r', 4, 8, 2, 2, M3], ['r', 10, 8, 2, 2, M3], ['r', 2, 12, 12, 1, '#8f2a31']],
    _default: [['r', 4, 4, 8, 8, M2]]
  };
  const iconCache = {};
  A.icon = function (id) {
    if (iconCache[id]) return iconCache[id];
    const c = mk(16, 16), g = c.getContext('2d');
    const ops = ICONS[id] || ICONS._default;
    for (let i = 0; i < ops.length; i++) {
      const o = ops[i];
      g.fillStyle = o[o.length - 1];
      if (o[0] === 'r') g.fillRect(o[1], o[2], o[3], o[4]); else g.fillRect(o[1], o[2], 1, 1);
    }
    outline(c, '#14161b');
    return (iconCache[id] = { c: c, url: c.toDataURL() });
  };
  A.iconURL = function (id) { return A.icon(id).url; };
})(typeof window !== 'undefined' ? window : globalThis);
