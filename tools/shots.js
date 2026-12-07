/* 开发用：把程序化美术和实际画面导出成 PNG 预览。node tools/shots.js [sprites|frame|all] */
'use strict';
const fs = require('fs'), path = require('path');
const H = require('./headless.js');
const OUT = path.join(__dirname, 'out');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT);
const ALL = ['core.js', 'data.js', 'inv.js', 'iso.js', 'mapgen.js', 'art.js', 'raid.js', 'render.js'];

function sprites() {
  const sb = H.makeSandbox();
  H.load(sb, ALL.slice(0, 6));
  const G = sb.G, A = G.art;
  const c = H.makeCanvas(360, 150), g = c.getContext('2d');
  g.fillStyle = '#2a3138'; g.fillRect(0, 0, 360, 150);
  let x = 4;
  ['tree', 'tree', 'pine', 'bush', 'rock', 'barrel', 'barrel', 'sandbag', 'pcrate', 'car', 'car'].forEach(function (k, i) {
    const s = A.prop(k, i % 3, i === 9);
    g.drawImage(s.c, x, 62 - s.oy - 30);
    x += s.c.width + 2;
  });
  x = 4;
  ['crate', 'toolbox', 'medbag', 'locker', 'wcrate', 'safe', 'office', 'drop'].forEach(function (k) {
    const s = A.container(k, false), o = A.container(k, true);
    g.drawImage(s.c, x, 100 - s.oy); g.drawImage(o.c, x + s.c.width + 1, 100 - s.oy);
    x += s.c.width * 2 + 4;
  });
  ['player', 'scav0', 'scav1', 'scav2', 'guard'].forEach(function (who, row) {
    for (let d = 0; d < 8; d++) {
      const s = A.human(who, d, 1), px = 150 + d * 26, py = 22 + row * 26;
      if (A.gun(d * Math.PI / 4, 9).back) A.drawGun(g, px, py, d * Math.PI / 4, 9, '#22242a', '#6c7380');
      g.drawImage(s.c, px + s.ox, py + s.oy);
      if (!A.gun(d * Math.PI / 4, 9).back) A.drawGun(g, px, py, d * Math.PI / 4, 9, '#22242a', '#6c7380');
    }
  });
  fs.writeFileSync(path.join(OUT, 'sprites.png'), H.png(c, 4));
  const ic = H.makeCanvas(16 * 12 + 4, 16 * 3 + 4), ig = ic.getContext('2d');
  ig.fillStyle = '#2a3138'; ig.fillRect(0, 0, ic.width, ic.height);
  Object.keys(G.items).forEach(function (id, i) { ig.drawImage(A.icon(id).c, 2 + (i % 12) * 16, 2 + Math.floor(i / 12) * 16); });
  fs.writeFileSync(path.join(OUT, 'icons.png'), H.png(ic, 6));
  console.log('已导出 tools/out/sprites.png, tools/out/icons.png');
}

// 把玩家放到 (x,y)，让附近的东西都可见，跑几帧后出图
function shot(name, seed, pick, scale) {
  const sb = H.makeSandbox();
  H.load(sb, ALL);
  const G = sb.G;
  H.stub(G);
  const view = { w: 480, h: 270, scale: 1 }, c = H.makeCanvas(view.w, view.h), g = c.getContext('2d');
  const r = new G.Raid(G.newProfile(), G.maps.town, seed);
  const pos = pick(r, G);
  r.player.x = pos.x; r.player.y = pos.y; r.cam.x = pos.x; r.cam.y = pos.y;
  for (const a of r.actors) if (!a.isPlayer) { a.seen = true; a.vis = 1; }
  for (const k of r.containers) { k.seen = true; k.vis = true; }
  r.player.hp = 100;
  for (let i = 0; i < 20; i++) { r.player.hp = 100; r.update(1 / 60); }
  G.drawWorld(g, view, r);
  fs.writeFileSync(path.join(OUT, name + '.png'), H.png(c, scale || 3));
  console.log('已导出 tools/out/' + name + '.png');
}
function freeNear(r, x, y) {
  const ds = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
  for (const d of ds) if (!r.map.collides(x + d[0], y + d[1], 0.4)) return { x: x + d[0], y: y + d[1] };
  return { x: x, y: y };
}
function frame() {
  shot('frame-road', 101, function (r) { return { x: r.map.w / 2 + 0.5, y: r.map.h / 2 + 0.5 }; });
  shot('frame-warehouse', 101, function (r) {
    const c = r.containers.find(function (k) { return k.kind === 'wcrate'; });
    return freeNear(r, c.x, c.y);
  });
  shot('frame-forest', 303, function (r) {
    let best = null, bn = -1;
    for (const p of r.map.props) {
      if (p.kind !== 'tree' && p.kind !== 'pine') continue;
      let n = 0;
      for (const q of r.map.props) if ((q.kind === 'tree' || q.kind === 'pine') && Math.hypot(q.tx - p.tx, q.ty - p.ty) < 6) n++;
      if (n > bn && !r.map.collides(p.tx + 1.5, p.ty + 1.5, 0.4)) { bn = n; best = p; }
    }
    return { x: best.tx + 1.5, y: best.ty + 1.5 };
  });
}

const what = process.argv[2] || 'all';
if (what === 'sprites' || what === 'all') sprites();
if (what === 'frame' || what === 'all') frame();
