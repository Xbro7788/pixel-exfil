/* 像素撤离 · main —— 启动、存档、主循环 */
(function (root) {
  'use strict';
  const G = root.G;
  const cv = document.getElementById('game'), g = cv.getContext('2d');
  const view = G.view = { w: 480, h: 270, scale: 1 };
  const qs = new URLSearchParams(root.location.search);

  let prof = G.save.load();
  if (!prof || prof.v !== 1 || !prof.stash || !prof.gear) prof = G.newProfile();
  if (!prof.trader || !prof.trader.zhou) prof.trader = G.newTraderState();
  let raid = null, paused = false, last = 0, state = 'menu', backdrop = null;

  G.profile = function () { return prof; };
  G.persist = function () { G.save.store(prof); };
  G.resetSave = function () { G.save.wipe(); prof = G.newProfile(); G.persist(); };

  function resize() {
    const cw = root.innerWidth, ch = root.innerHeight, dpr = Math.min(root.devicePixelRatio || 1, 3);
    const px = Math.max(1, Math.min(8, Math.floor(Math.min(cw * dpr / 320, ch * dpr / 220))));
    view.scale = px / dpr;
    view.w = Math.ceil(cw / view.scale); view.h = Math.ceil(ch / view.scale);
    cv.width = view.w; cv.height = view.h;
    cv.style.width = (view.w * view.scale) + 'px'; cv.style.height = (view.h * view.scale) + 'px';
    document.body.classList.toggle('portrait', ch > cw);
    if (G.ui.relayout) G.ui.relayout();
  }

  G.startRaid = function () {
    if (state === 'raid') return;
    G.audio.init();
    const seed = Number(qs.get('seed')) || ((Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0) || 1;
    raid = G.raid = new G.Raid(prof, G.maps.town, seed);
    paused = false; state = 'raid';
    G.input.reset(); G.input.enabled = true;
    G.ui.enterRaid(raid);
  };
  G.pause = function (on) {
    if (state !== 'raid' || raid.over) return;
    paused = on;
    G.input.reset();
    G.ui.screen(on ? 'pause' : null);
  };
  G.abandon = function () { if (raid && !raid.over) raid.abandon(); };

  G.on('finish', function (o) {
    state = 'result';
    G.input.enabled = false;
    prof.trader = G.newTraderState();          // 每局结束，商人补货
    G.persist();
    G.audio.finish(o.result === 'extracted');
    G.ui.showResult(o);
  });
  G.on('shot', function (a, wd) { G.audio.shot(wd.id, a.isPlayer ? 0 : Math.hypot(a.x - raid.player.x, a.y - raid.player.y)); });
  G.on('hurt', function () { G.audio.hurt(); G.ui.hurtFlash(); });
  G.on('enemyHit', function () { G.audio.hit(); });
  G.on('kill', function () { G.audio.kill(); });
  G.on('pickup', function () { G.audio.pickup(); });
  G.on('deny', function () { G.audio.deny(); });
  G.on('reload', function () { G.audio.reload(); });
  G.on('dry', function () { G.audio.dry(); });
  G.on('searchStart', function () { G.audio.search(); });
  G.on('searchDone', function () { G.audio.open(); G.ui.refresh(); });
  G.on('reveal', function (it) { G.audio.reveal(G.items[it.id].rar); G.ui.refresh(); });
  G.on('healed', function () { G.audio.heal(); });
  G.on('spotted', function () { G.audio.alert(); });
  G.on('step', function () { G.audio.step(); });
  G.on('swap', function () { G.audio.click(); });
  G.on('equip', function () { G.audio.click(); });
  G.on('move', function () { G.audio.click(); });
  G.on('drop', function () { G.audio.click(); });

  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - last) / 1000));
    last = ts;
    if (state === 'raid' && raid) {
      G.input.poll(dt);
      if (G.input.pause) G.pause(!paused);
      if (G.input.inv && !paused) { if (G.ui.invOpen()) G.ui.closeInv(); else G.ui.openInv(); }
      if (!paused) raid.update(dt);
      G.drawWorld(g, view, raid);
      G.ui.hud(raid);
      G.input.clearEdges();
    } else if (backdrop) {
      const t = ts / 1000;
      backdrop.cam.x = backdrop.map.w / 2 + Math.sin(t * 0.07) * 12;
      backdrop.cam.y = backdrop.map.h / 2 + Math.cos(t * 0.05) * 12;
      G.drawWorld(g, view, backdrop);
    }
    root.requestAnimationFrame(frame);
  }

  function boot() {
    resize();
    root.addEventListener('resize', resize);
    root.addEventListener('orientationchange', resize);
    // 菜单背景：一张不动的地图，镜头缓慢平移
    try { backdrop = new G.Raid(G.newProfile(), G.maps.town, 20251); } catch (e) { backdrop = null; }
    G.audio.vol = prof.settings.sfx;
    G.ui.init();
    G.ui.screen('menu');
    root.requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(typeof window !== 'undefined' ? window : globalThis);
