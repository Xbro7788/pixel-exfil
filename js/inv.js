/* 像素撤离 · inv —— 网格背包、装备栏、存档档案 */
(function (root) {
  'use strict';
  const G = root.G;
  const Inv = G.inv = {};

  Inv.make = function (cols, rows) { return { cols: cols, rows: rows, items: [] }; };
  Inv.size = function (it, rot) {
    const d = G.items[it.id];
    return rot ? { w: d.h, h: d.w } : { w: d.w, h: d.h };
  };
  Inv.canPlace = function (inv, it, x, y, rot, ignore) {
    const s = Inv.size(it, rot);
    if (x < 0 || y < 0 || x + s.w > inv.cols || y + s.h > inv.rows) return false;
    for (let i = 0; i < inv.items.length; i++) {
      const o = inv.items[i];
      if (o === it || (ignore && o.uid === ignore)) continue;
      const os = Inv.size(o, o.rot);
      if (x < o.x + os.w && x + s.w > o.x && y < o.y + os.h && y + s.h > o.y) return false;
    }
    return true;
  };
  Inv.findSpot = function (inv, it) {
    for (let r = 0; r < 2; r++) {
      const s = Inv.size(it, r);
      for (let y = 0; y <= inv.rows - s.h; y++) for (let x = 0; x <= inv.cols - s.w; x++) {
        if (Inv.canPlace(inv, it, x, y, r)) return { x: x, y: y, rot: r };
      }
    }
    return null;
  };
  Inv.maxStack = function (id) {
    const d = G.items[id];
    return d.mag || d.dur ? 1 : (d.stack || 1);
  };
  // 放入：先并入同类堆叠，再找空位。完全放下返回 true；放不下时剩余数量留在 it.n 里
  Inv.add = function (inv, it) {
    const max = Inv.maxStack(it.id);
    if (max > 1) {
      if (it.n == null) it.n = 1;
      for (let i = 0; i < inv.items.length && it.n > 0; i++) {
        const o = inv.items[i];
        if (o.id !== it.id || o.n >= max) continue;
        const take = Math.min(max - o.n, it.n);
        o.n += take; it.n -= take;
      }
      if (it.n <= 0) return true;
    }
    const spot = Inv.findSpot(inv, it);
    if (!spot) return false;
    it.x = spot.x; it.y = spot.y; it.rot = spot.rot;
    inv.items.push(it);
    return true;
  };
  Inv.remove = function (inv, it) {
    const i = inv.items.indexOf(it);
    if (i >= 0) { inv.items.splice(i, 1); return true; }
    return false;
  };
  Inv.count = function (inv, id) {
    let n = 0;
    for (let i = 0; i < inv.items.length; i++) if (inv.items[i].id === id) n += inv.items[i].n || 1;
    return n;
  };
  // 取出 n 个某物品（先拆小堆）；返回实际取出的实例数组
  Inv.take = function (inv, id, n) {
    const out = [];
    for (let i = inv.items.length - 1; i >= 0 && n > 0; i--) {
      const o = inv.items[i];
      if (o.id !== id) continue;
      const k = Math.min(n, o.n || 1);
      if (k >= (o.n || 1)) { inv.items.splice(i, 1); out.push(o); }
      else { o.n -= k; const c = G.item(id, k); c.x = o.x; c.y = o.y; c.rot = o.rot; out.push(c); }
      n -= k;
    }
    return out;
  };
  Inv.kg = function (inv) {
    let k = 0;
    for (let i = 0; i < inv.items.length; i++) k += G.itemKg(inv.items[i]);
    return k;
  };
  Inv.value = function (inv) {
    let v = 0;
    for (let i = 0; i < inv.items.length; i++) v += G.itemValue(inv.items[i]);
    return v;
  };
  Inv.cells = function (inv) { return inv.cols * inv.rows; };
  Inv.used = function (inv) {
    let n = 0;
    for (let i = 0; i < inv.items.length; i++) { const s = Inv.size(inv.items[i], inv.items[i].rot); n += s.w * s.h; }
    return n;
  };

  // 装备栏：weapon 可以放主武器或副武器
  Inv.SLOTS = ['primary', 'secondary', 'armor', 'helmet', 'backpack'];
  Inv.slotName = function (s) {
    return { primary: '主武器', secondary: '副武器', armor: '护甲', helmet: '头盔', backpack: '背包' }[s] || s;
  };
  Inv.slotOf = function (id) { return G.items[id].slot || null; };

  // —— 商人：买卖
  G.buyPrice = function (id) { return Math.round(G.items[id].price * G.traders.zhou.markup); };
  G.sellPrice = function (it) { return Math.round(G.itemValue(it) * G.P.sell); };
  G.newTraderState = function () {
    const t = {};
    for (const k in G.traders) { t[k] = {}; G.traders[k].stock.forEach(function (s) { t[k][s[0]] = s[1]; }); }
    return t;
  };
  // 买 n 个：钱够、货架有货、仓库放得下才成交；成功返回 null，否则返回原因
  G.traderBuy = function (pr, id, n) {
    const st = pr.trader.zhou, d = G.items[id];
    if (!d || !G.traders.zhou.stock.some(function (s) { return s[0] === id; })) return '没有这件货';
    n = d.stack > 1 ? Math.max(1, Math.floor(n)) : 1;
    if ((st[id] || 0) < n) return '没货了';
    const cost = G.buyPrice(id) * n;
    if (pr.money < cost) return '钱不够';
    if (!Inv.add(pr.stash, G.item(id, n))) return '仓库放不下了';
    pr.money -= cost; st[id] -= n;
    return null;
  };
  // 卖掉一件（where：stash / pockets / secure / 装备栏名），返回到手的钱
  G.traderSell = function (pr, it, where) {
    const v = G.sellPrice(it);
    pr.money += v; pr.stats.earned += v;
    if (where === 'stash') Inv.remove(pr.stash, it);
    else if (where === 'pockets') Inv.remove(pr.pockets, it);
    else if (where === 'secure') Inv.remove(pr.secure, it);
    else pr.gear[where] = null;
    return v;
  };

  // 新档案：开局给一把手枪、一个背包和少量物资
  G.newProfile = function () {
    const p = {
      v: 1, money: 5000, level: 1, xp: 0,
      stash: Inv.make(10, 16),
      gear: { primary: null, secondary: null, armor: null, helmet: null, backpack: null },
      pockets: Inv.make(G.P.pockets[0], G.P.pockets[1]),
      secure: Inv.make(G.P.secure[0], G.P.secure[1]),
      skills: { stamina: 0, strength: 0, shooting: 0, search: 0, medicine: 0, stealth: 0 },
      stats: { raids: 0, survived: 0, kills: 0, deaths: 0, earned: 0 },
      settings: { sfx: 0.7, shake: true, assist: true },
      trader: G.newTraderState()
    };
    p.gear.primary = G.item('w_pistol');
    p.gear.backpack = G.item('bp_small');
    const put = function (inv, id, n) { Inv.add(inv, G.item(id, n)); };
    put(p.pockets, 'bandage', 2); put(p.pockets, 'medkit', 1); put(p.pockets, 'a_9mm', 30);
    put(p.stash, 'w_smg'); put(p.stash, 'a_9mm', 60); put(p.stash, 'a_9mm', 60);
    put(p.stash, 'w_shotgun'); put(p.stash, 'a_12g', 20);
    put(p.stash, 'armor_light'); put(p.stash, 'helmet');
    put(p.stash, 'medkit', 2); put(p.stash, 'bandage', 4);
    return p;
  };

  G.gearKg = function (gear) {
    let k = 0;
    for (let i = 0; i < Inv.SLOTS.length; i++) { const it = gear[Inv.SLOTS[i]]; if (it) k += G.itemKg(it); }
    return k;
  };
  G.gearValue = function (gear) {
    let v = 0;
    for (let i = 0; i < Inv.SLOTS.length; i++) { const it = gear[Inv.SLOTS[i]]; if (it) v += G.itemValue(it); }
    return v;
  };
})(typeof window !== 'undefined' ? window : globalThis);
