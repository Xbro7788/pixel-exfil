/* 像素撤离 · data —— 物品、武器、容器、战利品表、敌人、地图 */
(function (root) {
  'use strict';
  const G = root.G;

  G.RAR = [
    { name: '普通', col: '#c9cfe0' },
    { name: '精良', col: '#6fcf6a' },
    { name: '稀有', col: '#5aa9f0' },
    { name: '史诗', col: '#b47af0' },
    { name: '传说', col: '#f2b84b' }
  ];

  // 角色基础数值
  G.P = {
    hp: 100, stam: 100, walk: 3.0, sprint: 4.7, stamDrain: 13, stamRegen: 17,
    softKg: 18, hardKg: 34, r: 0.28, secure: [2, 2], pockets: [4, 1], sell: 0.5,
    enemyDmg: 0.65         // 敌人打玩家的伤害系数（整体难度旋钮：越小越容易）
  };
  G.xpFor = function (lvl) { return Math.round(400 * Math.pow(lvl, 1.5)); };

  const items = G.items = {};
  function add(id, name, cat, w, h, kg, price, rar, extra) {
    const o = { id: id, name: name, cat: cat, w: w, h: h, kg: kg, price: price, rar: rar || 0 };
    if (extra) for (const k in extra) o[k] = extra[k];
    items[id] = o;
  }

  // —— 武器：dmg 单发伤害 pellets 弹丸数 rpm 射速 mag 弹匣 ammo 弹药 spread 基础散布(弧度) range 射程 reload 换弹秒 auto 全自动 noise 枪声传播(格) len 枪管长度(像素)
  add('w_pistol', 'P9 手枪', 'weapon', 2, 1, 0.8, 1500, 0,
    { slot: 'weapon', dmg: 20, rpm: 330, mag: 12, ammo: 'a_9mm', spread: 0.055, range: 10, reload: 1.5, auto: false, noise: 10, len: 5 });
  add('w_smg', 'VX 冲锋枪', 'weapon', 3, 2, 2.5, 6500, 1,
    { slot: 'weapon', dmg: 16, rpm: 820, mag: 30, ammo: 'a_9mm', spread: 0.075, range: 11, reload: 2.1, auto: true, noise: 11, len: 7 });
  add('w_shotgun', 'KS-12 霰弹枪', 'weapon', 4, 1, 3.2, 5200, 1,
    { slot: 'weapon', dmg: 10, pellets: 7, rpm: 75, mag: 6, ammo: 'a_12g', spread: 0.13, range: 7, reload: 2.8, auto: false, noise: 13, len: 9 });
  add('w_rifle', 'AR-74 突击步枪', 'weapon', 4, 2, 3.6, 14000, 2,
    { slot: 'weapon', dmg: 28, rpm: 620, mag: 30, ammo: 'a_762', spread: 0.035, range: 16, reload: 2.4, auto: true, noise: 15, len: 10 });

  // —— 弹药：roll 战利品里一次出现的数量范围
  add('a_9mm', '9mm 手枪弹', 'ammo', 1, 1, 0.01, 12, 0, { stack: 60, roll: [8, 30] });
  add('a_12g', '12号霰弹', 'ammo', 1, 1, 0.03, 25, 0, { stack: 20, roll: [4, 10] });
  add('a_762', '7.62 步枪弹', 'ammo', 1, 1, 0.02, 35, 1, { stack: 60, roll: [8, 25] });

  // —— 医疗：use.time 使用秒数 heal 回复量 bleed 是否止血
  add('bandage', '绷带', 'med', 1, 1, 0.05, 180, 0, { stack: 4, use: { time: 2.2, heal: 8, bleed: true } });
  add('medkit', '急救包', 'med', 1, 1, 0.4, 900, 1, { stack: 2, use: { time: 3.5, heal: 50, bleed: false } });

  // —— 护具与背包
  add('armor_light', '轻型防弹衣', 'armor', 3, 3, 2.2, 4500, 1, { slot: 'armor', reduc: 0.25, dur: 50 });
  add('armor_heavy', '重型防弹衣', 'armor', 3, 4, 5.5, 15000, 3, { slot: 'armor', reduc: 0.45, dur: 90 });
  add('helmet', '战术头盔', 'helmet', 2, 2, 1.2, 3800, 1, { slot: 'helmet', reduc: 0.4, dur: 40 });
  add('bp_small', '轻型背包', 'backpack', 3, 3, 0.6, 1200, 0, { slot: 'backpack', grid: [5, 5] });
  add('bp_mid', '战术背包', 'backpack', 3, 4, 1.1, 4200, 1, { slot: 'backpack', grid: [6, 7] });
  add('bp_large', '登山背包', 'backpack', 4, 5, 1.8, 9800, 2, { slot: 'backpack', grid: [6, 10] });

  // —— 物资与贵重品
  add('v_bolts', '螺栓', 'mat', 1, 1, 0.05, 120, 0, { stack: 10 });
  add('v_tape', '绝缘胶带', 'mat', 1, 1, 0.1, 260, 0, { stack: 5 });
  add('v_wire', '电线', 'mat', 1, 1, 0.15, 340, 0, { stack: 5 });
  add('v_driver', '螺丝刀', 'mat', 1, 2, 0.2, 520, 0);
  add('v_wrench', '扳手', 'mat', 1, 2, 0.5, 780, 0);
  add('v_circuit', '电路板', 'mat', 1, 1, 0.1, 1400, 1);
  add('v_battery', '军用电池', 'mat', 1, 2, 0.6, 2600, 2);
  add('v_hdd', '硬盘', 'val', 2, 1, 0.4, 3200, 2);
  add('v_gpu', '显卡', 'val', 2, 1, 0.9, 9000, 3);
  add('v_watch', '金表', 'val', 1, 1, 0.1, 5200, 2);
  add('v_chain', '金链', 'val', 1, 1, 0.1, 3800, 2);
  add('v_coin', '古币', 'val', 1, 1, 0.05, 2200, 1);
  add('v_usb', '加密U盘', 'val', 1, 1, 0.02, 6500, 3);
  add('v_intel', '机密文件', 'val', 1, 2, 0.2, 12000, 3);
  add('v_gold', '金条', 'val', 1, 1, 0.5, 22000, 4);
  add('v_drugs', '药品', 'val', 1, 1, 0.1, 800, 1, { stack: 5 });
  add('v_fuel', '燃料罐', 'mat', 1, 2, 1.2, 1900, 1);
  add('v_toolkit', '工具套装', 'mat', 2, 2, 2.0, 3600, 1);

  // —— 战利品表：[物品id, 权重]
  G.tables = {
    crate: [['v_bolts', 8], ['v_tape', 6], ['v_wire', 6], ['v_driver', 4], ['v_wrench', 3], ['v_circuit', 3], ['v_battery', 1], ['v_hdd', 1], ['bandage', 4], ['a_9mm', 5], ['a_12g', 2], ['v_coin', 1], ['v_fuel', 1]],
    tools: [['v_bolts', 10], ['v_tape', 7], ['v_wire', 8], ['v_driver', 7], ['v_wrench', 7], ['v_circuit', 4], ['v_battery', 2], ['v_toolkit', 2], ['v_fuel', 2]],
    meds: [['bandage', 10], ['medkit', 6], ['v_drugs', 5]],
    locker: [['v_tape', 3], ['v_wire', 3], ['v_coin', 4], ['v_chain', 3], ['v_watch', 2], ['v_usb', 2], ['v_hdd', 2], ['bandage', 3], ['v_drugs', 2], ['a_9mm', 2]],
    guns: [['w_pistol', 3], ['w_smg', 3], ['w_shotgun', 3], ['w_rifle', 1.5], ['a_9mm', 8], ['a_12g', 5], ['a_762', 5], ['armor_light', 2], ['helmet', 2], ['armor_heavy', 0.6]],
    safe: [['v_coin', 6], ['v_chain', 5], ['v_watch', 5], ['v_usb', 4], ['v_intel', 3], ['v_gold', 1.5], ['v_gpu', 1]],
    office: [['v_hdd', 5], ['v_usb', 4], ['v_circuit', 4], ['v_intel', 2], ['v_wire', 3], ['v_gpu', 1]],
    junk: [['v_bolts', 6], ['v_tape', 5], ['v_wire', 5], ['v_coin', 2], ['bandage', 4], ['a_9mm', 5], ['a_12g', 2], ['v_drugs', 2]]
  };

  // —— 容器：search 搜索秒数 rolls 抽取次数范围 table 战利品表 grid 容器格子 tall 是否挡视线
  G.containers = {
    crate: { name: '补给箱', search: 2.0, rolls: [2, 4], table: 'crate', grid: [4, 4], tall: false },
    toolbox: { name: '工具箱', search: 2.4, rolls: [2, 4], table: 'tools', grid: [4, 3], tall: false },
    medbag: { name: '医疗箱', search: 2.4, rolls: [2, 3], table: 'meds', grid: [3, 3], tall: false },
    locker: { name: '储物柜', search: 2.8, rolls: [1, 3], table: 'locker', grid: [4, 4], tall: true },
    wcrate: { name: '武器箱', search: 3.2, rolls: [2, 4], table: 'guns', grid: [5, 3], tall: false },
    safe: { name: '保险箱', search: 4.5, rolls: [2, 3], table: 'safe', grid: [3, 3], tall: true },
    office: { name: '文件柜', search: 2.4, rolls: [1, 3], table: 'office', grid: [4, 3], tall: true },
    body: { name: '尸体', search: 1.6, rolls: [1, 2], table: 'junk', grid: [4, 4], tall: false },
    drop: { name: '丢弃的包裹', search: 0.6, rolls: [0, 0], table: 'junk', grid: [5, 5], tall: false }
  };

  // —— 敌人：acc 瞄准误差(弧度) react 反应秒数 view 视野(格) fov 视野角(弧度)
  G.enemies = {
    scav: { name: '拾荒者', hp: 60, speed: 2.5, acc: 0.11, react: 0.7, view: 8.5, fov: 1.9, armor: 0, xp: 40,
      weapons: [['w_pistol', 5], ['w_smg', 3], ['w_shotgun', 2]] },
    guard: { name: '守卫', hp: 100, speed: 2.7, acc: 0.1, react: 0.6, view: 10, fov: 2.0, armor: 0.25, xp: 90,
      weapons: [['w_smg', 3], ['w_rifle', 3]] }
  };

  G.maps = {
    town: { id: 'town', name: '废弃小镇', size: 56, time: 12 * 60, scavs: 10, guards: 4 }
  };

  // —— 商人：markup 进货加价；stock 货架 [物品id, 数量]，每局结束后补满
  G.traders = {
    zhou: {
      id: 'zhou', name: '老周', title: '杂货商', markup: 1.4,
      hello: ['来了？看看货。', '老规矩，概不退换。', '今天外面不太平，缺什么赶紧买。'],
      buy: ['成交。', '识货。', '拿好，路上小心。'],
      sell: ['这东西我收了。', '行吧，算你便宜。', '下回有货再来。'],
      stock: [['w_pistol', 2], ['w_smg', 1], ['w_shotgun', 1], ['a_9mm', 240], ['a_12g', 60], ['a_762', 120],
        ['bandage', 10], ['medkit', 5], ['armor_light', 2], ['helmet', 2], ['bp_small', 1], ['bp_mid', 1],
        ['v_tape', 3], ['v_wire', 3], ['v_fuel', 2]]
    }
  };

  // —— 技能（第一步先落数据，后续步骤接入效果）
  G.skills = {
    stamina: { name: '耐力', desc: '提升体力上限与恢复速度' },
    strength: { name: '力量', desc: '提升负重上限' },
    shooting: { name: '射击', desc: '降低后坐力与散布' },
    search: { name: '搜索', desc: '加快搜索容器的速度' },
    medicine: { name: '医疗', desc: '加快治疗速度并提高效果' },
    stealth: { name: '潜行', desc: '降低脚步声与被发现距离' }
  };

  // —— 实例与估值
  let uidSeq = 1;
  G.item = function (id, n) {
    const d = G.items[id];
    if (!d) throw new Error('unknown item ' + id);
    const it = { uid: 'i' + Date.now().toString(36) + '_' + (uidSeq++), id: id };
    if ((d.stack || 1) > 1) it.n = n || 1;
    if (d.mag) it.ammo = d.mag;
    if (d.dur) it.dur = d.dur;
    return it;
  };
  G.itemValue = function (it) {
    const d = G.items[it.id];
    let v = d.price * (it.n || 1);
    if (d.dur && it.dur != null) v *= 0.4 + 0.6 * Math.max(0, it.dur) / d.dur;
    return v;
  };
  G.itemKg = function (it) { return G.items[it.id].kg * (it.n || 1); };

  G.pickWeighted = function (list, rnd) {
    let sum = 0;
    for (let i = 0; i < list.length; i++) sum += list[i][1];
    let r = rnd() * sum;
    for (let i = 0; i < list.length; i++) { r -= list[i][1]; if (r <= 0) return list[i][0]; }
    return list[list.length - 1][0];
  };
  // 按容器类型摇出一组战利品实例
  G.rollLoot = function (kind, rnd) {
    const cd = G.containers[kind], out = [];
    const n = rnd.int(cd.rolls[0], cd.rolls[1]);
    for (let i = 0; i < n; i++) {
      const id = G.pickWeighted(G.tables[cd.table], rnd), d = G.items[id], it = G.item(id);
      if (d.roll) it.n = rnd.int(d.roll[0], d.roll[1]);
      else if ((d.stack || 1) > 1) it.n = rnd.int(1, d.stack);
      if (d.mag) it.ammo = rnd.int(Math.ceil(d.mag * 0.3), d.mag);
      out.push(it);
    }
    return out;
  };
})(typeof window !== 'undefined' ? window : globalThis);
