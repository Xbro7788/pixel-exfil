/* 像素撤离 · ui —— HUD、仓库与装备、战局内背包、结算（全部用 DOM，文字清晰、方便触屏） */
(function (root) {
  'use strict';
  const G = root.G, U = G.util, Inv = G.inv;
  const $ = function (id) { return document.getElementById(id); };
  const UI = G.ui = {};

  let raid = null, cur = 'menu', helpFrom = 'menu', invOpen = false, lootOpen = false;
  let toastTimer = 0, hurtA = 0, abandonArmed = false, raidArmed = 0;
  let exRows = [], compassMarks = [], labels = [];
  const cache = {}, SCREENS = ['menu', 'stash', 'result', 'pause', 'help', 'inv'];

  function txt(id, v) { if (cache[id] !== v) { cache[id] = v; $(id).textContent = v; } }
  function html(id, v) { if (cache[id] !== v) { cache[id] = v; $(id).innerHTML = v; } }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  function prof() { return G.profile(); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
  function span(parent, text, cls) {
    const s = document.createElement('span');
    s.textContent = text;
    if (cls) s.className = cls;
    parent.appendChild(s);
    return s;
  }

  // ———————————————————— 界面切换 ————————————————————
  UI.screen = function (name) {
    for (let i = 0; i < SCREENS.length; i++) show('scr-' + SCREENS[i], SCREENS[i] === name);
    cur = name || null;
    if (name !== 'inv') { invOpen = false; lootOpen = false; if (raid) raid.lootOpen = null; }
    if (name !== 'pause') { abandonArmed = false; $('btnAbandon').textContent = '放弃战局'; }
    UI.itemMenu(null);
    if (name === 'menu') renderMenu();
    if (name === 'stash') renderStash();
  };
  UI.invOpen = function () { return invOpen; };

  UI.toast = function (msg) {
    const t = $('toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('on'); }, 1600);
  };
  UI.hurtFlash = function () { hurtA = Math.min(0.85, hurtA + 0.4); $('hurt').style.opacity = hurtA.toFixed(2); };

  // 物品操作菜单（底部弹出）
  UI.itemMenu = function (title, sub, actions) {
    const m = $('itemmenu');
    if (!title) { m.classList.add('hidden'); return; }
    m.innerHTML = '<div class="im-t"><b></b><span></span></div><div class="im-a"></div>';
    m.querySelector('b').textContent = title;
    m.querySelector('span').textContent = sub || '';
    const box = m.querySelector('.im-a');
    actions.forEach(function (a) {
      const b = document.createElement('button');
      b.textContent = a.label;
      if (a.cls) b.className = a.cls;
      b.addEventListener('click', function () { UI.itemMenu(null); a.fn(); });
      box.appendChild(b);
    });
    m.classList.remove('hidden');
  };

  function desc(it) {
    const d = G.items[it.id], p = [d.w + 'x' + d.h + ' 格', U.fmtKg(G.itemKg(it)), U.fmtMoney(G.itemValue(it))];
    if (d.mag) p.push('伤害 ' + d.dmg + (d.pellets ? 'x' + d.pellets : '') + ' · 弹匣 ' + it.ammo + '/' + d.mag + ' · 射速 ' + d.rpm);
    if (d.dur) p.push('减伤 ' + Math.round(d.reduc * 100) + '% · 耐久 ' + Math.round(it.dur) + '/' + d.dur);
    if (d.use) p.push('回复 ' + d.use.heal + (d.use.bleed ? ' · 止血' : '') + ' · 用时 ' + d.use.time + ' 秒');
    if (d.grid) p.push('容量 ' + d.grid[0] + 'x' + d.grid[1]);
    return p.join(' · ');
  }

  // ———————————————————— 网格与装备栏 ————————————————————
  // 面板里左栏（装备栏/口袋/保险箱）宽度固定，其余网格并排；按可用宽度算格子大小
  let cellPx = 44, slotPx = 64;
  function fitLayout(gridCols) {
    const w = root.innerWidth, n = gridCols.length;
    slotPx = w >= 900 ? 64 : (w >= 700 ? 52 : (w >= 600 ? 46 : 40));
    let sum = 0;
    for (let i = 0; i < n; i++) sum += gridCols[i];
    // 按面板内容区的实测宽度算：窗口两侧各有 8px 边距，窄屏上按窗口宽估算会差出十几像素，各栏就被挤到下一行（屏幕外）
    const box = document.querySelector('.screen:not(.hidden) .cols');
    const inner = box ? box.clientWidth - 24 : Math.min(w, 980) - 44;
    const avail = inner - (5 * slotPx + 24) - 14 * n - 4 * n;
    cellPx = U.clamp(Math.floor(avail / Math.max(1, sum)), w >= 640 ? 26 : 20, 44);
    document.documentElement.style.setProperty('--slot', slotPx + 'px');
  }
  // 各栏最高只到面板内容区的高度，超出的部分在栏内自己滚动（否则整块被裁掉、又滚不动）
  function fitCols() {
    const sheets = document.querySelectorAll('.sheet');
    for (let i = 0; i < sheets.length; i++) {
      const cols = sheets[i].querySelector('.cols');
      if (!cols || cols.clientHeight === 0) continue;          // 没显示的面板
      const h = cols.clientHeight - 20;                         // 去掉上下内边距
      for (let j = 0; j < cols.children.length; j++) cols.children[j].style.maxHeight = h > 0 ? h + 'px' : '';
    }
  }
  function drawGrid(el, inv, onTap) {
    const cell = cellPx;
    el.style.setProperty('--cell', cell + 'px');
    el.style.width = (inv.cols * cell + 4) + 'px';
    el.style.height = (inv.rows * cell + 4) + 'px';
    el.innerHTML = '';
    for (let i = 0; i < inv.items.length; i++) {
      const it = inv.items[i], d = G.items[it.id], s = Inv.size(it, it.rot);
      const e = document.createElement('div');
      e.className = 'it rar' + d.rar;
      e.style.left = (it.x * cell) + 'px'; e.style.top = (it.y * cell) + 'px';
      e.style.width = (s.w * cell) + 'px'; e.style.height = (s.h * cell) + 'px';
      const ic = document.createElement('i'), sc = Math.max(1, Math.floor((Math.min(s.w, s.h) * cell - 6) / 16));
      ic.style.backgroundImage = 'url(' + G.art.iconURL(it.id) + ')';
      ic.style.width = (sc * 16) + 'px'; ic.style.height = (sc * 16) + 'px';
      if (it.rot) ic.style.transform = 'rotate(90deg)';
      e.appendChild(ic);
      const tag = it.n > 1 ? 'x' + it.n : (d.mag ? it.ammo + '/' + d.mag : (d.dur ? String(Math.round(it.dur)) : ''));
      if (tag) { const b = document.createElement('b'); b.textContent = tag; e.appendChild(b); }
      e.addEventListener('click', function (ev) { ev.stopPropagation(); onTap(it, inv); });
      el.appendChild(e);
    }
  }
  function slotEl(label, it, onTap) {
    const e = document.createElement('div');
    e.className = 'slot' + (it ? ' full rar' + G.items[it.id].rar : '');
    span(e, label);
    if (it) {
      const ic = document.createElement('i'), nm = document.createElement('em');
      ic.style.backgroundImage = 'url(' + G.art.iconURL(it.id) + ')';
      nm.textContent = G.items[it.id].name;
      e.appendChild(ic); e.appendChild(nm);
      e.addEventListener('click', function (ev) { ev.stopPropagation(); onTap(it); });
    }
    return e;
  }

  // ———————————————————— 主菜单 ————————————————————
  function renderMenu() {
    const p = prof(), need = G.xpFor(p.level);
    html('me',
      '<div class="lv">Lv.<b>' + p.level + '</b></div>' +
      '<div class="xp"><i style="width:' + Math.round(p.xp / need * 100) + '%"></i></div>' +
      '<div class="mn">' + U.fmtMoney(p.money) + '</div>' +
      '<div class="st">战局 ' + p.stats.raids + ' · 撤离 ' + p.stats.survived + ' · 击杀 ' + p.stats.kills + '</div>');
  }

  // ———————————————————— 仓库与装备 ————————————————————
  function renderStash() {
    const p = prof();
    fitLayout([p.stash.cols]);
    txt('stashMoney', U.fmtMoney(p.money));
    txt('stashCap', Inv.used(p.stash) + '/' + Inv.cells(p.stash) + ' 格');
    const slots = $('stSlots');
    slots.innerHTML = '';
    Inv.SLOTS.forEach(function (s) {
      slots.appendChild(slotEl(Inv.slotName(s), p.gear[s], function (it) { stashMenu(it, s); }));
    });
    drawGrid($('stPockets'), p.pockets, function (it) { stashMenu(it, 'pockets'); });
    drawGrid($('stSecure'), p.secure, function (it) { stashMenu(it, 'secure'); });
    drawGrid($('stGrid'), p.stash, function (it) { stashMenu(it, 'stash'); });
    fitCols();
  }
  function stashMenu(it, where) {
    const d = G.items[it.id], acts = [], price = Math.round(G.itemValue(it) * G.P.sell);
    if (where === 'stash') {
      if (d.slot) acts.push({ label: '装备', fn: function () { equipFromStash(it); } });
    } else {
      acts.push({ label: '放回仓库', fn: function () { toStash(it, where); } });
    }
    acts.push({ label: '出售 ' + U.fmtMoney(price), cls: 'gold', fn: function () { sell(it, where); } });
    UI.itemMenu(d.name, desc(it), acts);
  }
  function equipFromStash(it) {
    const p = prof(), d = G.items[it.id];
    let slot = d.slot;
    if (slot === 'weapon') {
      // 长枪放主武器栏，手枪放副武器栏；那一栏已经有东西、另一栏空着，就两栏对调
      slot = it.id === 'w_pistol' ? 'secondary' : 'primary';
      const other = slot === 'primary' ? 'secondary' : 'primary';
      if (p.gear[slot] && !p.gear[other]) {
        p.gear[other] = p.gear[slot]; p.gear[slot] = it;
        Inv.remove(p.stash, it); G.persist(); renderStash();
        return;
      }
    }
    const old = p.gear[slot];
    if (old && !Inv.canPlace(p.stash, old, 0, 0, 0)) {           // 粗略判断：仓库至少要有它原来的位置
      Inv.remove(p.stash, it);
      if (!Inv.add(p.stash, old)) { Inv.add(p.stash, it); UI.toast('仓库没有空间放换下来的装备'); return; }
      p.gear[slot] = it; G.persist(); renderStash();
      return;
    }
    Inv.remove(p.stash, it);
    if (old && !Inv.add(p.stash, old)) { Inv.add(p.stash, it); UI.toast('仓库没有空间放换下来的装备'); return; }
    p.gear[slot] = it;
    G.persist(); renderStash();
  }
  function toStash(it, where) {
    const p = prof(), inv = where === 'pockets' ? p.pockets : p.secure;
    if (!Inv.add(p.stash, it)) { UI.toast('仓库已满'); G.audio.deny(); return; }
    if (inv) Inv.remove(inv, it); else p.gear[where] = null;
    G.persist(); renderStash();
  }
  function sell(it, where) {
    const p = prof();
    p.money += Math.round(G.itemValue(it) * G.P.sell);
    p.stats.earned += Math.round(G.itemValue(it) * G.P.sell);
    if (where === 'stash') Inv.remove(p.stash, it);
    else if (where === 'pockets') Inv.remove(p.pockets, it);
    else if (where === 'secure') Inv.remove(p.secure, it);
    else p.gear[where] = null;
    G.persist(); renderStash();
  }

  // ———————————————————— 战局 HUD ————————————————————
  UI.enterRaid = function (r) {
    raid = r; invOpen = false; lootOpen = false; hurtA = 0;
    for (const k in cache) delete cache[k];
    const ex = $('extracts'), lb = $('labels'), cp = $('compass');
    ex.innerHTML = ''; lb.innerHTML = '';
    Array.prototype.slice.call(cp.querySelectorAll('span')).forEach(function (s) { s.remove(); });
    exRows = []; labels = []; compassMarks = [];
    [['北', -Math.PI / 2], ['东', 0], ['南', Math.PI / 2], ['西', Math.PI]].forEach(function (c) {
      compassMarks.push({ el: span(cp, c[0]), ang: c[1], ex: false });
    });
    r.map.extracts.forEach(function (e) {
      const row = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span');
      b.textContent = e.name; row.appendChild(b); row.appendChild(s); ex.appendChild(row);
      exRows.push({ e: e, s: s, v: -1 });
      const lab = document.createElement('div');
      lb.appendChild(lab);
      labels.push({ e: e, el: lab, v: '' });
      compassMarks.push({ el: span(cp, '▲', 'ex'), e: e, ex: true });
    });
    $('hurt').style.opacity = '0';
    document.body.classList.add('playing');
    show('hud', true);
    UI.screen(null);
  };

  UI.hud = function (r) {
    const h = r.hud(), p = r.player, v = G.view, cam = r.cam;
    $('hpFill').style.width = Math.max(0, h.hp / h.maxHp * 100).toFixed(1) + '%';
    txt('hpTxt', String(Math.ceil(h.hp)));
    $('stFill').style.width = (h.stam / h.maxStam * 100).toFixed(1) + '%';
    txt('timer', U.fmtTime(h.time));
    $('timer').classList.toggle('low', h.time < 60);
    txt('wName', h.wName);
    txt('wAmmo', h.ammo + ' / ' + h.reserve);
    $('wAmmo').classList.toggle('low', h.mag > 0 && h.ammo <= h.mag * 0.25);
    txt('qBandN', 'x' + h.bandage); txt('qMedN', 'x' + h.medkit);
    $('qBand').classList.toggle('empty', h.bandage === 0);
    $('qMed').classList.toggle('empty', h.medkit === 0);
    html('status', (h.bleed ? '<span class="bad">流血</span>' : '') + (h.winded ? '<span class="warn">力竭</span>' : '') + (h.kg > G.P.hardKg ? '<span class="warn">超重</span>' : ''));
    if (h.act) { show('progress', true); txt('progTxt', h.act.label); $('progFill').style.width = (h.act.k * 100).toFixed(0) + '%'; }
    else show('progress', false);
    const can = !!h.near && !h.act;
    if (can) txt('prompt', (h.nearOpened ? '查看 ' : '搜索 ') + h.near.name + (G.input.touch ? '' : '  [E]'));
    show('prompt', can);
    $('tbInteract').classList.toggle('show', can);
    if (h.extract) { show('banner', true); txt('banner', '撤离中 · ' + h.extract.name + ' · ' + Math.max(0, 5 - h.extractT).toFixed(1) + ' 秒'); }
    else show('banner', false);
    for (let i = 0; i < compassMarks.length; i++) {
      const m = compassMarks[i], ang = m.ex ? Math.atan2(m.e.y - p.y, m.e.x - p.x) : m.ang, d = U.angDiff(h.ang, ang);
      if (Math.abs(d) < 1.05) { m.el.style.display = 'block'; m.el.style.left = (110 + d / 1.05 * 104).toFixed(0) + 'px'; }
      else m.el.style.display = 'none';
    }
    for (let i = 0; i < exRows.length; i++) {
      const row = exRows[i], d = Math.round(Math.hypot(row.e.x - p.x, row.e.y - p.y));
      if (d !== row.v) { row.v = d; row.s.textContent = d + ' 米'; }
    }
    for (let i = 0; i < labels.length; i++) {
      const l = labels[i];
      if (h.extract === l.e) { l.el.style.display = 'none'; continue; }      // 正在撤离：横幅已经写着名字和倒计时
      const sx = (G.iso.sx(l.e.x - cam.x, l.e.y - cam.y) + v.w / 2) * v.scale;
      const sy = (G.iso.sy(l.e.x - cam.x, l.e.y - cam.y) + v.h / 2 - 24) * v.scale;
      if (sx < -60 || sx > root.innerWidth + 60 || sy < 0 || sy > root.innerHeight) { l.el.style.display = 'none'; continue; }
      l.el.style.display = 'block';
      l.el.style.left = sx.toFixed(0) + 'px'; l.el.style.top = sy.toFixed(0) + 'px';
      const s = l.e.name + ' ' + Math.round(Math.hypot(l.e.x - p.x, l.e.y - p.y)) + '米';
      if (s !== l.v) { l.v = s; l.el.textContent = s; }
    }
    if (hurtA > 0) { hurtA = Math.max(0, hurtA - 0.03); $('hurt').style.opacity = hurtA.toFixed(2); }
  };

  // ———————————————————— 战局内背包 ————————————————————
  UI.openInv = function () { invOpen = true; lootOpen = false; UI.screen('inv'); renderInv(); };
  UI.closeInv = function () { invOpen = false; lootOpen = false; if (raid) raid.lootOpen = null; UI.screen(null); };
  UI.openLoot = function () { invOpen = true; lootOpen = true; UI.screen('inv'); renderInv(); };
  UI.closeLoot = function () { if (lootOpen) UI.closeInv(); };
  UI.refresh = function () { if (cur === 'inv') renderInv(); };
  UI.relayout = function () { if (cur === 'stash') renderStash(); else if (cur === 'inv') renderInv(); };

  function renderInv() {
    if (!raid) return;
    const p = raid.player, c = raid.lootOpen, cols = [];
    if (p.gear.backpack) cols.push(p.bag.cols);
    if (c) cols.push(c.inv.cols);
    fitLayout(cols);
    txt('invKg', '负重 ' + U.fmtKg(raid.carryKg()));
    const slots = $('invSlots');
    slots.innerHTML = '';
    Inv.SLOTS.forEach(function (s) {
      slots.appendChild(slotEl(Inv.slotName(s), p.gear[s], function (it) { raidMenu(it, s); }));
    });
    drawGrid($('invPockets'), p.pockets, function (it) { raidMenu(it, 'pockets'); });
    drawGrid($('invSecure'), p.secure, function (it) { raidMenu(it, 'secure'); });
    if (p.gear.backpack) drawGrid($('invBag'), p.bag, function (it) { raidMenu(it, 'bag'); });
    else $('invBag').innerHTML = '<p class="hint">没有装备背包</p>';
    show('invLootSec', !!c);
    if (c) {
      txt('invLootName', c.name);
      drawGrid($('invLoot'), c.inv, function (it) { raidMenu(it, 'loot', c); });
      txt('invLootHint', c.inv.items.length ? '点物品拿取' : '已经搜空了');
    }
    fitCols();
  }
  function raidMenu(it, where, c) {
    const d = G.items[it.id], acts = [], p = raid.player;
    const inv = where === 'bag' ? p.bag : p.pockets, again = function () { renderInv(); };
    if (where === 'loot') {
      acts.push({ label: '拿取', fn: function () { raid.take(c, it); again(); } });
      acts.push({ label: '放入保险箱', fn: function () { raid.takeSecure(c, it); again(); } });
    } else if (where === 'gear') {
      acts.push({ label: '卸下', fn: function () { raid.unequip(where); again(); } });
    } else if (where === 'secure') {
      acts.push({ label: '取出', fn: function () { raid.fromSecure(it); again(); } });
    } else {
      if (d.use) acts.push({ label: '使用', fn: function () { if (raid.use(it, inv)) UI.closeInv(); else again(); } });
      if (d.slot) acts.push({ label: '装备', fn: function () { raid.equip(it, inv); again(); } });
      acts.push({ label: '放入保险箱', fn: function () { raid.toSecure(it, inv); again(); } });
      acts.push({ label: '丢弃', cls: 'red', fn: function () { raid.drop(it, inv); again(); } });
    }
    UI.itemMenu(d.name, desc(it), acts);
  }

  // ———————————————————— 结算 ————————————————————
  UI.showResult = function (o) {
    const title = { extracted: '成功撤离', dead: '你倒下了', mia: '失踪' }[o.result];
    txt('resTitle', title);
    $('resTitle').className = o.result;
    txt('resSub', o.result === 'extracted' ? '从「' + o.info + '」带出 ' + o.kept.length + ' 件物品'
      : (o.result === 'mia' ? '倒计时结束，没能赶到撤离点' : (o.info || '倒在了战局里')) + '，只保住保险箱');
    const rows = [['用时', U.fmtTime(o.time)], ['击杀', o.kills], ['搜过的容器', o.looted],
      ['经验', '+' + o.xp + (o.levelUp ? '（升 ' + o.levelUp + ' 级）' : '')], ['带出', o.kept.length + ' 件']];
    if (o.sold) rows.push(['仓库放不下，折价卖出 ' + o.sold + ' 件', '+' + U.fmtMoney(o.soldValue)]);
    if (o.lost.length) rows.push(['损失', o.lost.length + ' 件，约 ' + U.fmtMoney(o.lostValue)]);
    html('resStats', rows.map(function (r) { return '<span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b>'; }).join(''));
    html('resItems', o.kept.map(function (it) {
      const d = G.items[it.id];
      return '<div><i style="background-image:url(' + G.art.iconURL(it.id) + ')"></i>' + esc(d.name) + (it.n > 1 ? ' x' + it.n : '') + '</div>';
    }).join(''));
    document.body.classList.remove('playing');
    show('hud', false);
    raid = null;
    UI.screen('result');
  };

  // ———————————————————— 事件绑定 ————————————————————
  function toggleFullscreen() {
    const d = document, el = d.documentElement;
    if (d.fullscreenElement || d.webkitFullscreenElement) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return;
    const p = req.call(el);
    if (p && p.then) p.then(function () {
      if (root.screen && root.screen.orientation && root.screen.orientation.lock) root.screen.orientation.lock('landscape').catch(function () {});
    }).catch(function () {});
  }
  function tryRaid(btn) {
    const p = prof();
    if (!p.gear.primary && !p.gear.secondary && Date.now() - raidArmed > 3000) {
      raidArmed = Date.now();
      UI.toast('没带武器！再点一次仍然空手进图');
      return;
    }
    G.startRaid();
  }

  UI.init = function () {
    document.addEventListener('click', function (e) {
      const t = e.target.closest ? e.target.closest('[data-act],[data-close]') : null;
      if (!t) return;
      const act = t.getAttribute('data-act') || ('close-' + t.getAttribute('data-close'));
      G.audio.init();
      if (act !== 'abandon') G.audio.click();
      switch (act) {
        case 'raid': tryRaid(t); break;
        case 'stash': UI.screen('stash'); break;
        case 'help': helpFrom = cur; UI.screen('help'); break;
        case 'helpback': UI.screen(helpFrom || 'menu'); break;
        case 'menu': UI.screen('menu'); break;
        case 'resume': G.pause(false); break;
        case 'abandon':
          if (!abandonArmed) { abandonArmed = true; t.textContent = '再点一次确认（装备全丢）'; }
          else { abandonArmed = false; t.textContent = '放弃战局'; G.abandon(); }
          break;
        case 'fs': toggleFullscreen(); break;
        case 'close-inv': UI.closeInv(); break;
        case 'close-stash': UI.screen('menu'); break;
      }
    });
    $('btnPause').addEventListener('click', function () { G.audio.init(); G.audio.click(); if (invOpen) UI.closeInv(); G.pause(true); });
    $('prompt').addEventListener('click', function () { if (raid && !raid.over) raid.interact(); });
    $('qBand').addEventListener('click', function () { if (raid) raid.quickMed('bandage'); });
    $('qMed').addEventListener('click', function () { if (raid) raid.quickMed('medkit'); });
    $('itemmenu').addEventListener('click', function (e) { if (e.target === this) UI.itemMenu(null); });
    $('qBand').firstElementChild.style.backgroundImage = 'url(' + G.art.iconURL('bandage') + ')';
    $('qMed').firstElementChild.style.backgroundImage = 'url(' + G.art.iconURL('medkit') + ')';
  };
})(typeof window !== 'undefined' ? window : globalThis);
