/* 像素撤离 · 无头自检：node tools/selftest.js */
'use strict';
const H = require('./headless.js');
const sb = H.makeSandbox();
H.load(sb, ['core.js', 'data.js', 'inv.js', 'iso.js', 'mapgen.js', 'art.js', 'raid.js', 'render.js']);
const G = sb.G, U = G.util, Inv = G.inv, Iso = G.iso;
H.stub(G);

let fails = 0;
function ok(c, msg, extra) {
  console.log((c ? '  ✔ ' : '  ✘ ') + msg + (extra ? '  ' + extra : ''));
  if (!c) fails++;
}

console.log('== 1. 随机数与工具 ==');
const a = U.rng(42), b = U.rng(42);
ok(a() === b() && a() === b(), '同种子序列一致');
ok(U.fmtMoney(1234567) === '₽1,234,567' && U.fmtTime(125) === '02:05', '金额与时间格式化', U.fmtMoney(1234567) + ' ' + U.fmtTime(125));

console.log('== 2. 背包网格 ==');
const inv = Inv.make(6, 4);
ok(Inv.add(inv, G.item('w_pistol')) && Inv.add(inv, G.item('w_rifle')), '放入 2x1 手枪与 4x2 步枪');
ok(Inv.used(inv) === 10, '占用 10 格', String(Inv.used(inv)));
Inv.add(inv, G.item('a_9mm', 40)); Inv.add(inv, G.item('a_9mm', 40));
ok(inv.items.length === 4 && Inv.count(inv, 'a_9mm') === 80, '弹药并堆：40+40 叠成 60+20', '物品数 ' + inv.items.length);
ok(Inv.add(inv, G.item('v_toolkit')), '2x2 工具套装放进剩余空间');
ok(Inv.add(inv, G.item('v_intel')), '1x2 机密文件放进剩余空间');
const small = Inv.make(2, 1);
ok(Inv.add(small, G.item('w_pistol')) && !Inv.add(small, G.item('w_pistol')), '2x1 小包只放得下一把手枪');
const tall = Inv.make(2, 4), rifle = G.item('w_rifle');
ok(Inv.add(tall, rifle) && rifle.rot === 1 && Inv.size(rifle, rifle.rot).w === 2, '竖放：4x2 步枪旋转成 2x4');
const taken = Inv.take(inv, 'a_9mm', 25);
ok(Inv.count(inv, 'a_9mm') === 55 && taken.length === 2 && taken[0].n + taken[1].n === 25, '取出 25 发（拆成 20+5 两堆）后剩 55 发');
const kg = Inv.kg(inv);
ok(Math.abs(kg - (0.8 + 3.6 + 0.55 + 2.0 + 0.2)) < 1e-6, '重量计算', U.fmtKg(kg));
const p0 = G.newProfile();
ok(p0.gear.primary && p0.gear.backpack && Inv.count(p0.pockets, 'bandage') === 2, '新档案带手枪、背包与绷带');
ok(Inv.count(p0.stash, 'w_smg') === 1 && Inv.count(p0.stash, 'a_9mm') === 120, '仓库里有冲锋枪和 120 发 9mm');

console.log('== 3. 战利品 ==');
const rnd = U.rng(7);
let bad = 0;
for (let i = 0; i < 400; i++) {
  const items = G.rollLoot('crate', rnd), box = Inv.make(4, 4);
  for (const it of items) if (!Inv.add(box, it)) bad++;
  for (const it of items) if (G.itemValue(it) <= 0 || G.itemKg(it) <= 0) bad++;
}
ok(bad === 0, '补给箱 400 次抽取：物品合法且都放得进 4x4');

console.log('== 4. 地图生成 ==');
const def = G.maps.town;
let good = 0, minLoot = 1e9, maxMs = 0, minEn = 1e9;
const hasReach = function (m, reach, l) {
  const i = m.idx(l.tx, l.ty);
  return (l.tx > 0 && reach[i - 1]) || (l.tx < m.w - 1 && reach[i + 1]) || (l.ty > 0 && reach[i - m.w]) || (l.ty < m.h - 1 && reach[i + m.w]);
};
let first = null;
for (let s = 1; s <= 40; s++) {
  const t0 = Date.now(), m = G.genMap(def, s * 101);
  maxMs = Math.max(maxMs, Date.now() - t0);
  const reach = m.reach(m.spawn.x, m.spawn.y);
  let okk = !m.solidAt(m.spawn.x, m.spawn.y) && m.extracts.length >= 2;
  for (const e of m.extracts) if (!reach[m.idx(Math.floor(e.x), Math.floor(e.y))]) okk = false;
  for (const l of m.loot) if (!hasReach(m, reach, l)) okk = false;
  for (const e of m.enemies) if (!reach[m.idx(Math.floor(e.x), Math.floor(e.y))] || Math.hypot(e.x - m.spawn.x, e.y - m.spawn.y) < 16) okk = false;
  if (okk) good++;
  minLoot = Math.min(minLoot, m.loot.length); minEn = Math.min(minEn, m.enemies.length);
  if (s === 1) first = m;
}
ok(good === 40, '40 张地图：出生点、撤离点、容器、敌人全部连通', '通过 ' + good + '/40，容器最少 ' + minLoot + ' 个，敌人最少 ' + minEn + ' 个，最慢 ' + maxMs + 'ms');
const m1 = G.genMap(def, 5), m2 = G.genMap(def, 5);
ok(m1.loot.length === m2.loot.length && m1.spawn.x === m2.spawn.x && m1.spawn.y === m2.spawn.y && m1.enemies.length === m2.enemies.length, '同种子生成同一张图');

console.log('== 5. 寻路 ==');
const walk = function (m, pts) {
  let x = m.spawn.x, y = m.spawn.y, i = 0, steps = 0;
  while (i < pts.length && steps < 40000) {
    const dx = pts[i].x - x, dy = pts[i].y - y, d = Math.hypot(dx, dy);
    if (d < 0.08) { i++; continue; }
    const s = Math.min(d, 0.05), nx = x + dx / d * s, ny = y + dy / d * s;
    if (m.collides(nx, ny, 0.28)) return false;
    x = nx; y = ny; steps++;
  }
  return i >= pts.length;
};
let walked = 0, paths = 0;
for (let s = 1; s <= 10; s++) {
  const m = G.genMap(def, s * 101);
  for (const e of m.extracts) {
    const pts = m.findPath(m.spawn.x, m.spawn.y, e.x, e.y);
    paths++;
    if (pts && walk(m, pts)) walked++;
  }
}
ok(walked === paths, '沿寻路结果从出生点走到每个撤离点，全程不撞墙', walked + '/' + paths);
const t0 = Date.now();
let n = 0;
for (let i = 0; i < 200; i++) n += (first.findPath(first.spawn.x, first.spawn.y, first.extracts[0].x, first.extracts[0].y) || []).length;
ok(Date.now() - t0 < 4000, '200 次跨图寻路耗时可接受', (Date.now() - t0) + 'ms');

console.log('== 6. 战局：移动与体力 ==');
const DT = 1 / 60;
const step = function (r, n, fn) {
  for (let i = 0; i < n; i++) { if (fn) fn(i); r.update(DT); G.input.fireEdge = false; G.input.reload = G.input.swap = G.input.interact = G.input.bandage = G.input.medkit = false; }
};
const newRaid = function (seed) { return new G.Raid(G.newProfile(), def, seed); };
const clearInput = function () { const i = G.input; i.mx = i.my = 0; i.sprint = i.fire = i.fireEdge = i.aim = false; };
const solo = function (r) { r.actors = r.actors.filter(function (x) { return x.isPlayer; }); return r; };
let r = newRaid(101);
ok(r.actors.length === 1 + r.map.enemies.length && r.containers.length === r.map.loot.length, '开局：1 名玩家 + ' + (r.actors.length - 1) + ' 名敌人，' + r.containers.length + ' 个容器');
ok(!r.map.collides(r.player.x, r.player.y, r.player.r), '出生点不在墙里');
const tm = r.time;
step(r, 120);
ok(Math.abs(tm - r.time - 2) < 0.01 && r.player.x === r.map.spawn.x && r.player.y === r.map.spawn.y, '静止 2 秒：时间流逝、人物不动');
let moved = 0, stuck = 0;
[[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
  r = newRaid(101);
  for (let i = 0; i < 30; i++) { G.input.mx = d[0]; G.input.my = d[1]; r.update(DT); if (r.map.collides(r.player.x, r.player.y, r.player.r)) stuck++; }
  moved = Math.max(moved, Math.hypot(r.player.x - r.map.spawn.x, r.player.y - r.map.spawn.y));
});
ok(moved > 1 && stuck === 0, '行走：四个方向各走 0.5 秒，至少一个方向走出 1 格以上，全程不穿墙', moved.toFixed(2) + ' 格');
r = newRaid(101); G.input.mx = 1; G.input.sprint = true; step(r, 20);
ok(r.player.stam < 100 && r.player.sprinting, '冲刺消耗体力', r.player.stam.toFixed(1));
clearInput(); step(r, 120);
ok(r.player.stam > 90, '停下后体力恢复', r.player.stam.toFixed(1));

console.log('== 7. 战局：射击与换弹 ==');
r = solo(newRaid(101));
const gun = r.player.gear.primary, w0 = gun.ammo;
G.input.fire = true; G.input.fireEdge = true; step(r, 1); G.input.fire = false; step(r, 30);
ok(gun.ammo === w0 - 1, '半自动手枪：扣一次扳机只打 1 发');
G.input.fire = true; step(r, 60); G.input.fire = false;
ok(w0 - gun.ammo >= 3, '按住扳机连发（半自动有限速）', '1 秒内共 ' + (w0 - gun.ammo) + ' 发');
const a0 = gun.ammo;
G.input.reload = true; step(r, 1);
ok(!!r.player.reloading, '开始换弹');
step(r, 100);
ok(gun.ammo === 12 && Inv.count(r.player.pockets, 'a_9mm') === 30 - (12 - a0), '换弹完成：弹匣补满，口袋里的 9mm 相应减少', '口袋剩 ' + Inv.count(r.player.pockets, 'a_9mm') + ' 发');
G.input.reload = true; step(r, 2);
ok(!r.player.reloading, '满弹时不会重复换弹');

console.log('== 8. 战局：敌人 AI ==');
r = newRaid(101);
const en = r.actors.find(function (x) { return !x.isPlayer && x.def === G.enemies.scav; });
r.actors = [r.player, en];
let placed = false;
for (let d = 4; d <= 7 && !placed; d += 0.5) for (let k = 0; k < 16 && !placed; k++) {
  const th = k / 16 * Math.PI * 2, x = r.player.x + Math.cos(th) * d, y = r.player.y + Math.sin(th) * d;
  if (!r.map.collides(x, y, 0.4) && r.map.walkable(r.player.x, r.player.y, x, y, 0.3) && r.map.los(r.player.x, r.player.y, x, y)) {
    en.x = x; en.y = y; en.ang = Math.atan2(r.player.y - y, r.player.x - x); en.w = { id: 'w_pistol', ammo: 12 }; placed = true;
  }
}
ok(placed, '在 4~7 格内找到能直视玩家的空位放下敌人');
step(r, 150, function () { r.player.hp = 100; });
ok(en.ai.state === 'combat' && en.seen, '敌人看见玩家后进入战斗', en.ai.state + ' / 警觉 ' + en.ai.aware.toFixed(2));
let dmgSum = 0, dmgMax = 0;
for (let i = 0; i < 420; i++) { r.player.hp = 100; r.update(DT); const d = 100 - r.player.hp; dmgSum += d; dmgMax = Math.max(dmgMax, d); }
ok(dmgSum > 0, '敌人开火并命中玩家', '站桩 7 秒共掉血 ' + dmgSum.toFixed(0) + '，单帧最多 ' + dmgMax.toFixed(0));
let guard = 0;
while (!en.dead && guard++ < 1500) {
  G.input.mouseX = 240 + Iso.sx(en.x - r.cam.x, en.y - r.cam.y);
  G.input.mouseY = 135 + Iso.sy(en.x - r.cam.x, en.y - r.cam.y);
  G.input.fire = true; G.input.fireEdge = guard % 20 === 0;
  r.player.hp = 100;
  r.update(DT);
}
clearInput();
ok(en.dead && r.stats.kills === 1, '玩家瞄准击毙敌人，击杀数 +1', '用时 ' + (guard / 60).toFixed(1) + ' 秒，射击 ' + r.stats.shots + ' 次');
const body = r.containers.find(function (c) { return c.kind === 'body'; });
ok(body && body.inv.items.length >= 2 && body.who === en.who, '敌人尸体变成可搜刮容器', body ? body.inv.items.length + ' 件物品' : '');

console.log('== 9. 战局：搜刮与物品操作 ==');
r = solo(newRaid(101));
const box = r.containers.find(function (c) { return c.kind === 'crate' && c.inv.items.length >= 2; });
let spot = null;
[[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
  const x = box.x + d[0], y = box.y + d[1];
  if (!spot && !r.map.collides(x, y, r.player.r)) spot = { x: x, y: y };
});
r.player.x = spot.x; r.player.y = spot.y; r.update(DT);
ok(r.near === box, '站到容器旁出现交互提示');
ok(box.inv.items.every(function (x) { return x.hidden; }) && !box.opened, '没搜之前：容器盖着，里面的东西都看不见');
G.input.interact = true; step(r, 1);
ok(box.opened && r.lootOpen === box && !!r.player.searching, '按下搜索：盖子打开、面板弹出、开始翻找');
step(r, Math.ceil(box.revDur / DT) + 2);
ok(r.unrevealed(box) === box.inv.items.length - 1 && !!r.player.searching, '翻出第一件后还在继续搜');
const rev1 = box.inv.items.find(function (x) { return !x.hidden; }), hid1 = box.inv.items.find(function (x) { return x.hidden; });
ok(rev1 && hid1 && !r.take(box, hid1, true) && box.inv.items.indexOf(hid1) >= 0, '没翻出来的东西拿不走');
const kg0 = r.carryKg();
ok(r.take(box, rev1) && box.inv.items.indexOf(rev1) < 0 && r.carryKg() > kg0, '边搜边拿：翻出来的那件已经进了背包');
step(r, Math.ceil(r.unrevealed(box) * box.revDur / DT) + 5);
ok(r.unrevealed(box) === 0 && !r.player.searching && r.stats.looted === 1, '剩下的全部翻出，搜索结束');
const it = box.inv.items[0];
ok(it && !it.hidden && r.take(box, it), '拿取物品');
const left0 = box.inv.items.length;
ok(r.takeAll(box) === left0 && box.inv.items.length === 0, '全部拿取：剩下的几件一次拿完');
const rf = G.item('w_rifle');
Inv.add(r.player.bag, rf);
ok(r.equip(rf, r.player.bag) && r.player.gear.secondary === rf, '从背包把步枪装备到副武器栏');
const main = r.player.gear.primary;
ok(r.weapons(r.player)[r.player.cur] === rf && r.swap() && r.weapons(r.player)[r.player.cur] === main && r.swap() && r.weapons(r.player)[r.player.cur] === rf, '装备后自动切到新枪；切枪在主副武器间来回切换');
ok(r.unequip('secondary') && r.player.bag.items.indexOf(rf) >= 0, '卸下后回到背包');
const coin = G.item('v_coin');
Inv.add(r.player.bag, coin);
ok(r.toSecure(coin, r.player.bag) && Inv.count(r.player.secure, 'v_coin') === 1, '放进保险箱');
ok(r.fromSecure(coin) && Inv.count(r.player.secure, 'v_coin') === 0, '从保险箱取出');
ok(r.drop(coin, r.player.bag) && r.containers.some(function (c) { return c.kind === 'drop' && Inv.count(c.inv, 'v_coin') === 1; }), '丢弃后变成地上的包裹');

console.log('== 10. 战局：治疗 ==');
r = solo(newRaid(101));
r.player.hp = 40;
ok(r.quickMed('medkit'), '使用急救包');
step(r, 240);
ok(r.player.hp === 90 && Inv.count(r.player.pockets, 'medkit') === 0, '4 秒后回复 50 点生命，急救包用掉 1 个', String(r.player.hp));
r.player.hp = 50; r.player.bleed = 5;
ok(r.quickMed('bandage'), '使用绷带');
step(r, 150);
ok(r.player.bleed <= 0 && Math.abs(r.player.hp - 54.5) < 0.2, '绷带止血并回复 8 点', r.player.hp.toFixed(1));

console.log('== 11. 战局：撤离、阵亡、超时 ==');
r = solo(newRaid(101));
Inv.add(r.player.bag, G.item('v_gold')); Inv.add(r.player.secure, G.item('v_usb'));
const ex = r.map.extracts[0];
r.player.x = ex.x; r.player.y = ex.y;
step(r, 240);
ok(!r.over, '撤离点内站 4 秒还没撤');
step(r, 90);
ok(r.over && r.over.result === 'extracted' && r.over.info === ex.name, '站满 5 秒成功撤离', ex.name);
let pr = r.profile;
ok(pr.gear.primary && pr.gear.backpack && Inv.count(pr.stash, 'v_gold') === 1 && Inv.count(pr.secure, 'v_usb') === 1 && pr.stats.survived === 1, '带出的装备和物资写回档案');
ok(pr.stats.raids === 1 && pr.xp === r.over.xp && r.over.xp >= 120, '战绩与经验入账', '经验 +' + r.over.xp);
r = solo(newRaid(101));
Inv.add(r.player.secure, G.item('v_usb')); Inv.add(r.player.bag, G.item('v_gold'));
r.damage(r.player, 500, null, null, r.player.x, r.player.y, true);
pr = r.profile;
ok(r.over && r.over.result === 'dead' && !pr.gear.primary && !pr.gear.backpack && pr.pockets.items.length === 0 && Inv.count(pr.stash, 'v_gold') === 0, '阵亡：装备、口袋、背包全丢');
ok(Inv.count(pr.secure, 'v_usb') === 1 && pr.stats.deaths === 1, '阵亡：保险箱里的东西保留');
r = solo(newRaid(101));
r.time = 0.05; step(r, 10);
ok(r.over && r.over.result === 'mia' && !r.profile.gear.primary, '超时未撤离：按失踪处理，装备全丢');
const lv = G.addXp({ level: 1, xp: 0 }, G.xpFor(1) + G.xpFor(2) + 5);
ok(lv === 2, '连续升级：跨两级', 'level 3');

console.log('== 12. 战局：90 秒随机乱走乱射（含渲染） ==');
r = newRaid(2024);
const rr = U.rng(5), canvas = H.makeCanvas(480, 270), g = canvas.getContext('2d');
bad = 0;
let frames = 0;
for (let i = 0; i < 60 * 90; i++) {
  if (i % 30 === 0) {
    const ang = rr.range(0, 6.28);
    G.input.mx = Math.cos(ang); G.input.my = Math.sin(ang);
    G.input.sprint = rr() < 0.5; G.input.fire = rr() < 0.3; G.input.fireEdge = G.input.fire;
  }
  if (r.player.hp < 50) r.player.hp = 100;
  r.update(DT);
  for (const x of r.actors) {
    if (!isFinite(x.x) || !isFinite(x.y) || x.x < 0 || x.y < 0 || x.x > r.map.w || x.y > r.map.h) bad++;
    if (!x.dead && r.map.collides(x.x, x.y, x.r * 0.9)) bad++;
  }
  if (i % 300 === 0) { G.drawWorld(g, G.view, r); frames++; }
  if (r.over) break;
}
clearInput();
ok(bad === 0 && frames >= 5, '所有角色坐标合法、不卡进墙里；渲染 ' + frames + ' 帧无异常', '结束状态：' + (r.over ? r.over.result : '仍在进行') + '，击杀 ' + r.stats.kills + '，开火 ' + r.stats.shots);

console.log('== 13. 拖放与商人 ==');
H.load(sb, ['drag.js']);
const Dr = G.drag, a1 = Inv.make(4, 4), b1 = Inv.make(3, 3);
const g1 = G.item('v_gpu'), g2 = G.item('v_watch');
Inv.add(a1, g1); Inv.add(b1, g2);
ok(Dr.moveTo(g1, a1, b1, 1, 1) && b1.items.indexOf(g1) >= 0 && a1.items.length === 0 && g1.x === 1 && g1.y === 1, '跨网格拖放：落到指定格子');
ok(!Dr.moveTo(g1, b1, b1, 3, 3) && g1.x === 1 && g1.y === 1, '同网格拖到放不下的位置：保持原位');
const g3 = G.item('v_bolts');
Inv.add(a1, g3);
ok(Dr.moveTo(g3, a1, b1, 0, 0) && g3.x === 1 && g3.y === 0 && b1.items.indexOf(g3) >= 0, '指针处被占：落到最近的空位');
const s1 = G.item('a_9mm', 30), s2 = G.item('a_9mm', 20);
Inv.add(a1, s1); Inv.add(b1, s2);
const n0 = s2.n;
ok(Dr.moveTo(s1, a1, b1, s2.x, s2.y) && s2.n === n0 + 30 && a1.items.indexOf(s1) < 0, '拖到同类物品上：并成一堆');
const full = Inv.make(2, 1), w1 = G.item('w_pistol'), sw = G.item('v_coin');
Inv.add(full, w1); Inv.add(a1, sw);
ok(Dr.moveTo(sw, a1, full, 0, 0) && full.items.indexOf(sw) >= 0 && a1.items.indexOf(w1) >= 0, '目标放不下时和指针下的物品对调');
const pr2 = G.newProfile(), mm0 = pr2.money;
ok(G.traderBuy(pr2, 'medkit', 1) === null && pr2.money === mm0 - G.buyPrice('medkit') && pr2.trader.zhou.medkit === 4 && Inv.count(pr2.stash, 'medkit') === 3, '买急救包：扣钱、货架减一、东西进仓库');
ok(G.traderBuy(pr2, 'w_rifle', 1) === '没有这件货', '货架上没有的货买不了');
ok(G.traderBuy(pr2, 'a_9mm', 30) === null && Inv.count(pr2.stash, 'a_9mm') === 150, '买 30 发 9mm：一次进一格');
const poor = G.newProfile();
poor.money = 10;
ok(G.traderBuy(poor, 'w_smg', 1) === '钱不够' && poor.money === 10, '钱不够买不了');
const cn2 = G.item('v_coin'), mv = G.sellPrice(cn2), mm1 = pr2.money;
Inv.add(pr2.stash, cn2);
ok(G.traderSell(pr2, cn2, 'stash') === mv && pr2.money === mm1 + mv && Inv.count(pr2.stash, 'v_coin') === 0, '卖古币：钱到账、东西出库');

console.log(fails ? '\n有 ' + fails + ' 项未通过' : '\n全部通过');
process.exit(fails ? 1 : 0);
