/* 像素撤离 · render —— 等距视角渲染：地表 → 影子 → 按深度排序的墙/道具/容器/人物 → 标记、弹道与粒子 */
(function (root) {
  'use strict';
  const G = root.G, U = G.util, Iso = G.iso, A = G.art;
  const tileTab = [];
  function tiles(type) {
    return tileTab[type] || (tileTab[type] = [0, 1, 2, 3, 4, 5, 6, 7].map(function (v) { return A.tile(type, v); }));
  }
  const GUN_D = '#1c1e24', GUN_L = '#5a606b';

  // 每个墙格的四邻有没有墙（1 西 2 东 4 北 8 南），算一次存在地图对象上
  function wallMask(m) {
    if (m._wmask) return m._wmask;
    const S = m.w, w = m.wall, out = new Uint8Array(S * S);
    for (let ty = 0; ty < S; ty++) for (let tx = 0; tx < S; tx++) {
      const i = ty * S + tx;
      if (!w[i]) continue;
      out[i] = (tx > 0 && w[i - 1] ? 1 : 0) | (tx < S - 1 && w[i + 1] ? 2 : 0) | (ty > 0 && w[i - S] ? 4 : 0) | (ty < S - 1 && w[i + S] ? 8 : 0);
    }
    return (m._wmask = out);
  }

  G.drawWorld = function (g, view, raid) {
    const m = raid.map, S = m.w, ter = m.terrain, wall = m.wall, sol = m.solid;
    const W = view.w, H = view.h, now = raid.elapsed;
    g.globalAlpha = 1;
    g.fillStyle = '#0c0f12';
    g.fillRect(0, 0, W, H);
    const sh = raid.shake > 0.2 ? raid.shake : 0;
    const ox = Math.round(W / 2) - Math.round(Iso.sx(raid.cam.x, raid.cam.y)) + Math.round((Math.random() - 0.5) * sh);
    const oy = Math.round(H / 2) - Math.round(Iso.sy(raid.cam.x, raid.cam.y)) + Math.round((Math.random() - 0.5) * sh);
    // 屏幕四角对应的世界坐标 → 可见格范围
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    const corners = [[-ox, -oy], [W - ox, -oy], [-ox, H - oy], [W - ox, H - oy]];
    for (let i = 0; i < 4; i++) {
      const wx = Iso.wx(corners[i][0], corners[i][1]), wy = Iso.wy(corners[i][0], corners[i][1]);
      if (wx < x0) x0 = wx; if (wx > x1) x1 = wx; if (wy < y0) y0 = wy; if (wy > y1) y1 = wy;
    }
    // 可见格范围：vx/vy 含地图外（画暗色地表，地图边缘不露大片黑），tx/ty 是地图内的部分
    const vx0 = Math.floor(x0) - 2, vx1 = Math.ceil(x1) + 2, vy0 = Math.floor(y0) - 2, vy1 = Math.ceil(y1) + 2;
    const tx0 = Math.max(0, vx0), tx1 = Math.min(S - 1, vx1), ty0 = Math.max(0, vy0), ty1 = Math.min(S - 1, vy1);
    const wmask = wallMask(m);

    // 1) 地表
    for (let ty = vy0; ty <= vy1; ty++) for (let tx = vx0; tx <= vx1; tx++) {
      // 地图外：必须先判范围再取值（直接读数组时，右/下边缘的越界下标会落到下一行，读到地图另一头的地块）
      const out = tx < 0 || ty < 0 || tx >= S || ty >= S;
      const t = out ? ((tx < -1 || ty < -1 || tx > S || ty > S) ? 9 : 8) : ter[ty * S + tx];
      g.drawImage(tiles(t)[(tx * 7 + ty * 13) & 7], ox + (tx - ty) * 16 - 16, oy + (tx + ty) * 8);
    }
    // 撤离点：地面上一圈流动的绿色虚线
    g.fillStyle = '#7ee08a';
    for (let k = 0; k < m.extracts.length; k++) {
      const e = m.extracts[k], ex = ox + Iso.sx(e.x, e.y), ey = oy + Iso.sy(e.x, e.y);
      if (ex < -90 || ex > W + 90 || ey < -60 || ey > H + 60) continue;
      for (let n = 0; n < 56; n++) {
        if (((n + Math.floor(now * 6)) & 3) > 1) continue;
        const th = n / 56 * U.TAU, cx = Math.cos(th) * e.r, cy = Math.sin(th) * e.r;
        g.fillRect(Math.round(ex + Iso.sx(cx, cy)), Math.round(ey + Iso.sy(cx, cy)), 2, 1);
      }
    }

    // 2) 影子：光从右上来，墙、道具、容器都朝左下投影；墙根再压一圈暗角
    const shW = A.shadow(1, 1, A.HW), ao = A.ao();
    g.globalAlpha = 0.15;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      if (wall[ty * S + tx]) g.drawImage(ao.c, ox + (tx - ty) * 16 + ao.ox, oy + (tx + ty) * 8 + ao.oy);
    }
    g.globalAlpha = 0.27;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      if (wall[ty * S + tx]) g.drawImage(shW.c, ox + (tx - ty) * 16 + shW.ox, oy + (tx + ty) * 8 + shW.oy);
    }
    for (let i = 0; i < m.props.length; i++) {
      const p = m.props[i];
      if (p.tx < tx0 - 2 || p.tx > tx1 + 2 || p.ty < ty0 - 2 || p.ty > ty1 + 2) continue;
      const s = A.propShadow(p.kind, p.w === 2), px = ox + (p.tx - p.ty) * 16, py = oy + (p.tx + p.ty) * 8;
      if (s.oy === 0) g.drawImage(s.c, px + s.ox, py);          // 方盒子：影子和盒子同一个锚点
      else g.drawImage(s.c, px + s.ox, py + 8 + s.oy);          // 圆滚滚的：影子在格子中心
    }
    for (let i = 0; i < raid.containers.length; i++) {
      const c = raid.containers[i];
      if (!c.seen) continue;
      const d = A.contDim[c.kind], s = A.shadow(d[0], d[1], d[2]);
      g.drawImage(s.c, Math.round(ox + Iso.sx(c.x, c.y)) + s.ox, Math.round(oy + Iso.sy(c.x, c.y)) - (c.solid ? 8 : 0));
    }
    g.fillStyle = '#000';
    g.globalAlpha = 0.3;
    for (let i = 0; i < raid.actors.length; i++) {
      const a = raid.actors[i];
      if (a.dead || a.vis < 0.05) continue;
      const fx = Math.round(ox + Iso.sx(a.x, a.y)), fy = Math.round(oy + Iso.sy(a.x, a.y));
      if (fx < -20 || fx > W + 20 || fy < -20 || fy > H + 20) continue;
      g.fillRect(fx - 5, fy - 1, 10, 1); g.fillRect(fx - 6, fy, 12, 2); g.fillRect(fx - 4, fy + 2, 8, 1);
    }
    g.globalAlpha = 1;

    // 3) 按深度排序
    const list = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const w = wall[ty * S + tx];
      if (w) list.push({ d: tx + ty + 1, k: 0, tx: tx, ty: ty, w: w });
    }
    for (let i = 0; i < m.props.length; i++) {
      const p = m.props[i];
      if (p.tx < tx0 - 2 || p.tx > tx1 + 2 || p.ty < ty0 - 2 || p.ty > ty1 + 2) continue;
      list.push({ d: p.tx + p.ty + 1 + ((p.w || 1) - 1) + ((p.d || 1) - 1), k: 1, p: p });
    }
    for (let i = 0; i < raid.containers.length; i++) {
      const c = raid.containers[i];
      if (!c.seen) continue;
      const cx = ox + Iso.sx(c.x, c.y), cy = oy + Iso.sy(c.x, c.y);
      if (cx < -40 || cx > W + 40 || cy < -30 || cy > H + 50) continue;
      list.push({ d: c.x + c.y, k: 2, c: c });
    }
    for (let i = 0; i < raid.actors.length; i++) {
      const a = raid.actors[i];
      if (a.dead || a.vis < 0.05) continue;
      list.push({ d: a.x + a.y, k: 3, a: a });
    }
    list.sort(function (p, q) { return p.d - q.d; });

    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o.k === 0) {
        const s = A.wall(o.w, wmask[o.ty * S + o.tx]);
        g.drawImage(s.c, ox + (o.tx - o.ty) * 16 + s.ox, oy + (o.tx + o.ty) * 8 + s.oy);
      } else if (o.k === 1) {
        const p = o.p, s = A.prop(p.kind, p.v, p.w === 2);
        g.drawImage(s.c, ox + (p.tx - p.ty) * 16 + s.ox, oy + (p.tx + p.ty) * 8 + s.oy);
      } else if (o.k === 2) {
        const c = o.c, s = A.container(c.kind, c.opened, c.who, c.opened && c.inv.items.length === 0);
        g.drawImage(s.c, Math.round(ox + Iso.sx(c.x, c.y) + s.ox), Math.round(oy + Iso.sy(c.x, c.y) + s.oy - (c.solid ? 8 : 0)));
      } else drawActor(g, raid, o.a, ox, oy);
    }

    // 4) 玩家被墙或树挡住时，叠一层半透明剪影
    const p = raid.player;
    if (!p.dead) {
      const px = Math.floor(p.x), py = Math.floor(p.y);
      const hid = (px + 1 < S && sol[py * S + px + 1] === 1) || (py + 1 < S && sol[(py + 1) * S + px] === 1) ||
        (px + 1 < S && py + 1 < S && sol[(py + 1) * S + px + 1] === 1);
      if (hid) {
        g.globalAlpha = 0.38;
        const dir = ((Math.round(p.ang / (Math.PI / 4)) % 8) + 8) % 8, frame = p.moving ? (Math.floor(p.anim) & 3) : 0;
        const s = A.human('player', dir, frame, !!p.gear.backpack), fx = Math.round(ox + Iso.sx(p.x, p.y)), fy = Math.round(oy + Iso.sy(p.x, p.y));
        g.drawImage(s.c, fx + s.ox, fy + s.oy);
        g.globalAlpha = 1;
      }
    }
    // 5) 容器标记：没搜过的闪一下；搜过但还有东西的顶着一个菱形
    for (let i = 0; i < raid.containers.length; i++) {
      const c = raid.containers[i];
      if (!c.seen || !c.vis) continue;
      const d = A.contDim[c.kind];
      const sx = Math.round(ox + Iso.sx(c.x, c.y)), sy = Math.round(oy + Iso.sy(c.x, c.y)) - (c.solid ? 8 : 0) - d[2] - 5;
      if (!c.opened) {
        const ph = (now * 1.6 + c.x * 3.1 + c.y) % 1;
        g.fillStyle = '#fff6c8';
        if (ph < 0.12) g.fillRect(sx, sy, 1, 1);
        else if (ph < 0.24) { g.fillRect(sx - 1, sy, 3, 1); g.fillRect(sx, sy - 1, 1, 3); }
      } else if (c.inv.items.length) {
        const by = sy - 2 - (Math.sin(now * 3.2 + c.x * 1.7 + c.y) > 0.3 ? 1 : 0);
        g.fillStyle = '#16181d'; g.fillRect(sx - 3, by - 1, 7, 3); g.fillRect(sx - 1, by - 3, 3, 7);
        g.fillStyle = c.kind === 'body' || c.kind === 'drop' ? '#8fd0ff' : '#f2b84b';
        g.fillRect(sx - 2, by, 5, 1); g.fillRect(sx, by - 2, 1, 5); g.fillRect(sx - 1, by - 1, 3, 3);
        g.fillStyle = '#fff3c9'; g.fillRect(sx - 1, by - 1, 1, 1);
      }
    }
    // 6) 弹道
    for (let i = 0; i < raid.tracers.length; i++) {
      const t = raid.tracers[i], k = t.t / t.life, h = Math.min(1, k * 2.4), tl = Math.max(0, k * 2.4 - 0.55);
      const ax = ox + Iso.sx(t.x0, t.y0) + t.mx, ay = oy + Iso.sy(t.x0, t.y0) + t.my;
      const bx = ox + Iso.sx(t.x1, t.y1), by = oy + Iso.sy(t.x1, t.y1) - 9;
      A.line(g, Math.round(ax + (bx - ax) * tl), Math.round(ay + (by - ay) * tl), Math.round(ax + (bx - ax) * h), Math.round(ay + (by - ay) * h), t.own ? '#ffe9a0' : '#ffb37a');
    }
    // 7) 粒子与枪口焰
    for (let i = 0; i < raid.fx.length; i++) {
      const f = raid.fx[i], fx = Math.round(ox + Iso.sx(f.x, f.y)), fy = Math.round(oy + Iso.sy(f.x, f.y));
      if (f.flash) {
        const x = fx + Math.round(f.mx), y = fy + Math.round(f.my);
        g.fillStyle = '#ffd66b'; g.fillRect(x - 2, y - 1, 5, 3); g.fillRect(x - 1, y - 2, 3, 5);
        g.fillStyle = '#fffbe6'; g.fillRect(x - 1, y - 1, 3, 3);
      } else {
        g.fillStyle = f.col;
        g.fillRect(fx, Math.round(fy - f.z), 1, 1);
      }
    }
  };

  function drawActor(g, raid, a, ox, oy) {
    const fx = Math.round(ox + Iso.sx(a.x, a.y)), fy = Math.round(oy + Iso.sy(a.x, a.y));
    const dir = ((Math.round(a.ang / (Math.PI / 4)) % 8) + 8) % 8, frame = a.moving ? (Math.floor(a.anim) & 3) : 0;
    const s = A.human(a.who, dir, frame, a.isPlayer && !!a.gear.backpack);
    const w = raid.weapons(a)[a.cur], wd = w ? G.items[w.id] : null;
    if (a.vis < 1) g.globalAlpha = a.vis;
    if (wd && A.gun(a.ang, wd.len).back) A.drawGun(g, fx, fy, a.ang, wd.len, GUN_D, GUN_L);
    g.drawImage(s.c, fx + s.ox, fy + s.oy);
    if (a.hurtT > 0 && ((a.hurtT * 30) & 1)) g.globalAlpha *= 0.45;        // 受击闪烁
    if (wd && !A.gun(a.ang, wd.len).back) A.drawGun(g, fx, fy, a.ang, wd.len, GUN_D, GUN_L);
    g.globalAlpha = 1;
  }
})(typeof window !== 'undefined' ? window : globalThis);
