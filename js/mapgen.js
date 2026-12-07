/* 像素撤离 · mapgen —— 程序化生成「废弃小镇」：十字公路、建筑、掩体、战利品、出生点与撤离点 */
(function (root) {
  'use strict';
  const G = root.G, U = G.util;

  const T = G.T = { GRASS: 0, DIRT: 1, ASPH: 2, LINE_H: 3, LINE_V: 4, WOOD: 5, CONC: 6, TILE: 7 };
  const W = G.W = { BRICK: 1, CONC: 2, METAL: 3 };

  // size: [宽min, 宽max, 深min, 深max]；loot: [容器, 最少, 最多, 出现概率]
  const KINDS = {
    house: { floor: T.WOOD, wall: W.BRICK, size: [6, 8, 5, 7],
      loot: [['locker', 1, 2], ['crate', 0, 1], ['safe', 0, 1, 0.25], ['medbag', 0, 1, 0.3]] },
    office: { floor: T.TILE, wall: W.CONC, size: [6, 9, 6, 8],
      loot: [['office', 1, 2], ['locker', 1, 1], ['safe', 0, 1, 0.5]] },
    warehouse: { floor: T.CONC, wall: W.METAL, size: [9, 12, 7, 9],
      loot: [['wcrate', 1, 2], ['crate', 2, 2], ['toolbox', 1, 1]] },
    shop: { floor: T.CONC, wall: W.BRICK, size: [6, 8, 5, 6],
      loot: [['toolbox', 1, 1], ['crate', 1, 2], ['medbag', 0, 1, 0.3]] }
  };
  const WANT = ['warehouse', 'house', 'office', 'house', 'shop', 'warehouse', 'house', 'office', 'house', 'shop', 'house'];
  const EX_NAMES = ['北侧公路口', '东南排水渠', '废弃检查站', '西侧铁丝网', '南侧林地', '东北岗亭', '西南涵洞', '东侧河滩'];

  function fail(why) { G._mapFail = why; return null; }

  function tryGen(def, seed) {
    const S = def.size, rnd = U.rng(seed), m = new G.GameMap(S, S);
    const ter = m.terrain, sol = m.solid, wall = m.wall;
    const res = new Uint8Array(S * S);     // 1 = 不放装饰物
    const mid = S >> 1;
    const R = function (a, b) { return rnd.int(a, b); };
    const inb = function (x, y) { return x >= 0 && y >= 0 && x < S && y < S; };
    const mark = function (x, y, w, h) {
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (inb(xx, yy)) res[yy * S + xx] = 1;
    };
    // 只标记矩形的外圈（建筑四周 1 格），室内保持可用
    const markRing = function (x, y, w, h) {
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
        if (inb(xx, yy) && (xx < x + 1 || yy < y + 1 || xx >= x + w - 1 || yy >= y + h - 1)) res[yy * S + xx] = 1;
      }
    };
    const free = function (x, y, w, h) {
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (!inb(xx, yy) || res[yy * S + xx]) return false;
      return true;
    };

    // 1) 地表：草地 + 泥土斑块
    for (let i = 0; i < S * S; i++) ter[i] = T.GRASS;
    for (let k = 0; k < 30; k++) {
      const cx = R(0, S - 1), cy = R(0, S - 1), r = rnd.range(1.2, 3.4);
      for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        if (inb(x, y) && (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r && rnd() < 0.8) ter[y * S + x] = T.DIRT;
      }
    }

    // 2) 十字公路
    for (let i = 0; i < S; i++) for (let o = -1; o <= 1; o++) {
      ter[(mid + o) * S + i] = (o === 0 && (i >> 1) % 2 === 0) ? T.LINE_H : T.ASPH;
      ter[i * S + (mid + o)] = (o === 0 && (i >> 1) % 2 === 0) ? T.LINE_V : T.ASPH;
    }
    mark(mid - 2, 0, 5, S); mark(0, mid - 2, S, 5);

    // 3) 建筑
    const quads = rnd.shuffle([0, 1, 2, 3]), buildings = [];
    function putLoot(kind, x, y) {
      m.loot.push({ kind: kind, tx: x, ty: y });
      sol[y * S + x] = G.containers[kind].tall ? 1 : 2;
      res[y * S + x] = 1;
    }
    function build(b) {
      const K = KINDS[b.type];
      for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
        const i = y * S + x, edge = x === b.x || y === b.y || x === b.x + b.w - 1 || y === b.y + b.h - 1;
        ter[i] = K.floor;
        if (edge) { sol[i] = 1; wall[i] = K.wall; }
      }
      const px = b.w >= 8 ? b.x + (b.w >> 1) : -1;
      // 门：仓库 3 扇，其余 2 扇，各在不同墙面
      const sides = rnd.shuffle([0, 1, 2, 3]), nd = b.type === 'warehouse' ? 3 : 2;
      for (let k = 0; k < nd; k++) {
        const s = sides[k];
        let dx, dy;
        if (s < 2) {
          dy = s ? b.y + b.h - 1 : b.y;
          do { dx = R(b.x + 1, b.x + b.w - 2); } while (dx === px);
        } else {
          dx = s === 3 ? b.x + b.w - 1 : b.x;
          dy = R(b.y + 1, b.y + b.h - 2);
        }
        sol[dy * S + dx] = 0; wall[dy * S + dx] = 0; res[dy * S + dx] = 1;
        b.doors.push({ x: dx, y: dy });
        const ix = dx + (s === 3 ? -1 : s === 2 ? 1 : 0), iy = dy + (s === 1 ? -1 : s === 0 ? 1 : 0);
        const ox = dx + (s === 3 ? 1 : s === 2 ? -1 : 0), oy = dy + (s === 1 ? 1 : s === 0 ? -1 : 0);
        mark(ix, iy, 1, 1); mark(ix + (ix - dx), iy + (iy - dy), 1, 1);
        mark(ox, oy, 1, 1); mark(ox + (ox - dx), oy + (oy - dy), 1, 1);
      }
      // 隔墙：宽建筑从中间隔开，留 2 格门洞
      if (px >= 0) {
        const gap = R(b.y + 1, b.y + b.h - 3);
        for (let y = b.y + 1; y < b.y + b.h - 1; y++) {
          if (y === gap || y === gap + 1) { res[y * S + px] = 1; res[y * S + px - 1] = 1; res[y * S + px + 1] = 1; continue; }
          sol[y * S + px] = 1; wall[y * S + px] = K.wall;
        }
      }
      // 室内战利品：贴着墙的空格，彼此不相邻
      const spots = [];
      for (let y = b.y + 1; y < b.y + b.h - 1; y++) for (let x = b.x + 1; x < b.x + b.w - 1; x++) {
        const i = y * S + x;
        if (sol[i] || res[i]) continue;
        if (sol[i - 1] === 1 || sol[i + 1] === 1 || sol[i - S] === 1 || sol[i + S] === 1) spots.push({ x: x, y: y });
      }
      rnd.shuffle(spots);
      const taken = [];
      K.loot.forEach(function (L) {
        const n = R(L[1], L[2]);
        for (let c = 0; c < n; c++) {
          if (L[3] !== undefined && !rnd.chance(L[3])) continue;
          const s = spots.find(function (sp) {
            return !taken.some(function (o) { return Math.abs(o.x - sp.x) + Math.abs(o.y - sp.y) < 2; });
          });
          if (!s) return;
          taken.push(s);
          putLoot(L[0], s.x, s.y);
        }
      });
      // 仓库里堆些木箱当掩体
      if (b.type === 'warehouse') {
        const n = R(3, 6);
        for (let k = 0; k < n; k++) {
          const x = R(b.x + 1, b.x + b.w - 2), y = R(b.y + 1, b.y + b.h - 2), i = y * S + x;
          if (sol[i] || res[i]) continue;
          if (taken.some(function (o) { return Math.abs(o.x - x) + Math.abs(o.y - y) < 2; })) continue;
          m.props.push({ kind: 'pcrate', tx: x, ty: y, v: R(0, 1) });
          sol[i] = 2; res[i] = 1;
        }
      }
      // 屋外偶尔有箱子和工具箱
      if (rnd.chance(0.6)) {
        for (let t = 0; t < 12; t++) {
          const s = R(0, 3);
          let x, y;
          if (s < 2) { x = R(b.x + 1, b.x + b.w - 2); y = s ? b.y + b.h : b.y - 1; }
          else { x = s === 3 ? b.x + b.w : b.x - 1; y = R(b.y + 1, b.y + b.h - 2); }
          if (!inb(x, y) || sol[y * S + x] || ter[y * S + x] === T.ASPH) continue;
          if (b.doors.some(function (d) { return Math.abs(d.x - x) + Math.abs(d.y - y) <= 2; })) continue;
          putLoot(rnd.pick(['crate', 'toolbox', 'crate', 'medbag']), x, y);
          break;
        }
      }
    }
    WANT.forEach(function (type, i) {
      const K = KINDS[type];
      for (let t = 0; t < 80; t++) {
        const w = R(K.size[0], K.size[1]), h = R(K.size[2], K.size[3]);
        const q = quads[i % 4], qx = q & 1, qy = q >> 1;
        const x0 = qx ? mid + 4 : 1, x1 = qx ? S - 1 - w : mid - 3 - w;
        const y0 = qy ? mid + 4 : 1, y1 = qy ? S - 1 - h : mid - 3 - h;
        if (x1 < x0 || y1 < y0) continue;
        const x = R(x0, x1), y = R(y0, y1);
        if (!free(x - 1, y - 1, w + 2, h + 2)) continue;
        markRing(x - 1, y - 1, w + 2, h + 2);
        const b = { type: type, x: x, y: y, w: w, h: h, doors: [] };
        buildings.push(b);
        build(b);
        break;
      }
    });
    m.buildings = buildings;
    if (buildings.length < 8) return fail('建筑太少 ' + buildings.length);

    // 4) 野外：成片的树林、灌木、石头
    const groves = [];
    for (let k = 0; k < 9; k++) groves.push({ x: R(0, S - 1), y: R(0, S - 1), r: rnd.range(3, 7) });
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x;
      if (sol[i] || res[i] || (ter[i] !== T.GRASS && ter[i] !== T.DIRT)) continue;
      let d = 0;
      for (let k = 0; k < groves.length; k++) {
        const g = groves[k], dd = Math.hypot(x - g.x, y - g.y);
        if (dd < g.r) d += 1 - dd / g.r;
      }
      const r = rnd();
      if (r < 0.014 + d * 0.11) { m.props.push({ kind: rnd() < 0.7 ? 'tree' : 'pine', tx: x, ty: y, v: R(0, 2) }); sol[i] = 1; }
      else if (r < 0.04 + d * 0.13) m.props.push({ kind: 'bush', tx: x, ty: y, v: R(0, 1) });
      else if (r < 0.055 + d * 0.13) { m.props.push({ kind: 'rock', tx: x, ty: y, v: R(0, 1) }); sol[i] = 2; }
      else if (r < 0.058 + d * 0.13) { m.props.push({ kind: 'barrel', tx: x, ty: y, v: R(0, 1) }); sol[i] = 2; }
    }
    // 野外散落的箱子和工具箱
    for (let k = 0, put = 0; k < 60 && put < 6; k++) {
      const x = R(2, S - 3), y = R(2, S - 3), i = y * S + x;
      if (sol[i] || res[i] || (ter[i] !== T.GRASS && ter[i] !== T.DIRT)) continue;
      if (buildings.some(function (b) { return x >= b.x - 3 && x < b.x + b.w + 3 && y >= b.y - 3 && y < b.y + b.h + 3; })) continue;
      putLoot(rnd.pick(['crate', 'toolbox', 'crate', 'medbag']), x, y);
      put++;
    }
    // 路边：沙袋与油桶
    for (let k = 0; k < 12; k++) {
      const horiz = rnd.chance(0.5);
      const a = R(3, S - 4), o = mid + (rnd.chance(0.5) ? -2 : 2);
      const x = horiz ? a : o, y = horiz ? o : a;
      if (Math.abs(a - mid) < 4 || sol[y * S + x]) continue;
      m.props.push({ kind: rnd.chance(0.6) ? 'sandbag' : 'barrel', tx: x, ty: y, v: R(0, 1) });
      sol[y * S + x] = 2;
    }
    // 公路上的废弃汽车
    for (let k = 0; k < 4; k++) {
      const horiz = rnd.chance(0.5);
      const a = R(4, S - 6), lane = mid + (rnd.chance(0.5) ? -1 : 1);
      if (Math.abs(a - mid) < 5) continue;
      const x = horiz ? a : lane, y = horiz ? lane : a;
      const x2 = horiz ? x + 1 : x, y2 = horiz ? y : y + 1;
      if (sol[y * S + x] || sol[y2 * S + x2]) continue;
      sol[y * S + x] = 1; sol[y2 * S + x2] = 1;
      m.props.push({ kind: 'car', tx: x, ty: y, w: horiz ? 2 : 1, d: horiz ? 1 : 2, v: R(0, 2) });
    }

    // 5) 出生点与撤离点：地图边缘的候选点
    const cands = [[3, 3], [S - 4, 3], [3, S - 4], [S - 4, S - 4], [mid, 3], [mid, S - 4], [3, mid], [S - 4, mid]];
    cands.forEach(function (c) {
      for (let y = c[1] - 2; y <= c[1] + 2; y++) for (let x = c[0] - 2; x <= c[0] + 2; x++) {
        if (!inb(x, y) || wall[y * S + x]) continue;
        sol[y * S + x] = 0;
      }
    });
    m.props = m.props.filter(function (p) {
      return !cands.some(function (c) { return Math.abs(p.tx - c[0]) <= 2 && Math.abs(p.ty - c[1]) <= 2; });
    });
    const sp = rnd.pick(cands);
    m.spawn = { x: sp[0] + 0.5, y: sp[1] + 0.5 };
    const order = rnd.shuffle(cands.slice()).sort(function (a, b) {
      return Math.hypot(b[0] - sp[0], b[1] - sp[1]) - Math.hypot(a[0] - sp[0], a[1] - sp[1]);
    });
    const names = rnd.shuffle(EX_NAMES.slice());
    order.forEach(function (c) {
      if (m.extracts.length >= 3) return;
      if (Math.hypot(c[0] - sp[0], c[1] - sp[1]) < S * 0.55) return;
      if (m.extracts.some(function (e) { return Math.hypot(e.x - c[0] - 0.5, e.y - c[1] - 0.5) < S * 0.45; })) return;
      m.extracts.push({ name: names[m.extracts.length], x: c[0] + 0.5, y: c[1] + 0.5, r: 1.7 });
    });
    if (m.extracts.length < 2) return fail('撤离点不足');

    // 6) 连通性：撤离点、每个容器旁边都必须走得到
    const reach = m.reach(m.spawn.x, m.spawn.y);
    G._mapLast = m; G._mapLootBefore = m.loot.length;
    m.loot = m.loot.filter(function (l) {
      const i = l.ty * S + l.tx;
      return (l.tx > 0 && reach[i - 1]) || (l.tx < S - 1 && reach[i + 1]) || (l.ty > 0 && reach[i - S]) || (l.ty < S - 1 && reach[i + S]);
    });
    if (m.loot.length < 16) return fail('容器太少 ' + m.loot.length + ' / 建筑 ' + buildings.length);
    for (let k = 0; k < m.extracts.length; k++) {
      const e = m.extracts[k];
      if (!reach[Math.floor(e.y) * S + Math.floor(e.x)]) return fail('撤离点不连通');
    }

    // 7) 敌人：守卫守在仓库和办公楼里，拾荒者在建筑附近游荡
    const spots = [];
    for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
      if (!reach[y * S + x] || Math.hypot(x + 0.5 - m.spawn.x, y + 0.5 - m.spawn.y) < 17) continue;
      spots.push({ x: x, y: y });
    }
    if (spots.length < 20) return fail('敌人位置太少');
    rnd.shuffle(spots);
    const used = [];
    function takeSpot(filter) {
      const s = spots.find(function (sp) {
        if (used.some(function (o) { return Math.abs(o.x - sp.x) + Math.abs(o.y - sp.y) < 3; })) return false;
        return filter ? filter(sp) : true;
      });
      if (s) used.push(s);
      return s;
    }
    function inBuilding(type, pad) {
      return function (sp) {
        return buildings.some(function (b) {
          return b.type === type && sp.x >= b.x - pad && sp.x < b.x + b.w + pad && sp.y >= b.y - pad && sp.y < b.y + b.h + pad;
        });
      };
    }
    const strong = buildings.filter(function (b) { return b.type === 'warehouse' || b.type === 'office'; });
    for (let k = 0; k < def.guards; k++) {
      const s = takeSpot(strong.length ? inBuilding(rnd.pick(strong).type, 1) : null) || takeSpot(null);
      if (s) m.enemies.push({ type: 'guard', x: s.x + 0.5, y: s.y + 0.5 });
    }
    const anyB = function (sp) {
      return buildings.some(function (b) {
        return sp.x >= b.x - 4 && sp.x < b.x + b.w + 4 && sp.y >= b.y - 4 && sp.y < b.y + b.h + 4;
      });
    };
    for (let k = 0; k < def.scavs; k++) {
      const s = takeSpot(anyB) || takeSpot(null);
      if (s) m.enemies.push({ type: 'scav', x: s.x + 0.5, y: s.y + 0.5 });
    }
    m.seed = seed;
    return m;
  }

  G.genMap = function (def, seed) {
    for (let k = 0; k < 40; k++) {
      const m = tryGen(def, (seed + k * 7919) >>> 0);
      if (m) return m;
    }
    throw new Error('地图生成失败：' + G._mapFail);
  };
})(typeof window !== 'undefined' ? window : globalThis);
