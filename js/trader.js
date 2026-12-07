/* 像素撤离 · trader —— 初始商人「老周」：货架购买、把仓库里的东西卖给他 */
(function (root) {
  'use strict';
  const G = root.G, U = G.util, Inv = G.inv, UI = G.ui;
  const $ = function (id) { return document.getElementById(id); };
  const T = G.trader = {};
  const DEF = G.traders.zhou;
  let say = '', sellArmed = 0;

  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function brief(d) {
    if (d.mag) return '伤害 ' + d.dmg + (d.pellets ? 'x' + d.pellets : '') + ' · 弹匣 ' + d.mag;
    if (d.dur) return '减伤 ' + Math.round(d.reduc * 100) + '%';
    if (d.use) return '回复 ' + d.use.heal + (d.use.bleed ? ' · 止血' : '');
    if (d.grid) return '容量 ' + d.grid[0] + 'x' + d.grid[1];
    if (d.stack) return '可叠 ' + d.stack;
    return d.w + 'x' + d.h + ' 格 · ' + U.fmtKg(d.kg);
  }
  function buyMenu(id) {
    const d = G.items[id], price = G.buyPrice(id), acts = [], st = G.profile().trader.zhou;
    const mk = function (n) { return { label: '买 ' + n + ' · ' + U.fmtMoney(price * n), fn: function () { buy(id, n); } }; };
    acts.push(mk(1));
    if (d.stack > 1) { acts.push(mk(d.stack > 20 ? 30 : 5)); if (d.stack > 20) acts.push(mk(60)); }
    UI.itemMenu(d.name, '单价 ' + U.fmtMoney(price) + ' · 存货 ' + (st[id] || 0) + ' · ' + brief(d), acts);
  }
  function buy(id, n) {
    const err = G.traderBuy(G.profile(), id, n);
    if (err) { UI.toast(err); G.audio.deny(); return; }
    G.persist(); G.audio.pickup(); say = pick(DEF.buy); T.render();
  }
  function sell(it) {
    const v = G.traderSell(G.profile(), it, 'stash');
    G.persist(); G.audio.pickup(); say = pick(DEF.sell);
    UI.toast('卖出 ' + G.items[it.id].name + '  +' + U.fmtMoney(v));
    T.render();
  }
  function sellMenu(it) {
    const d = G.items[it.id], v = G.sellPrice(it);
    UI.itemMenu(d.name, '回收价 ' + U.fmtMoney(v), [{ label: '出售 ' + U.fmtMoney(v), cls: 'gold', fn: function () { sell(it); } }]);
  }
  function sellAll() {
    const p = G.profile();
    if (Date.now() - sellArmed > 3000) { sellArmed = Date.now(); $('trSellAll').textContent = '再点一次确认'; return; }
    sellArmed = 0;
    let n = 0, v = 0;
    p.stash.items.slice().forEach(function (it) {
      const c = G.items[it.id].cat;
      if (c === 'mat' || c === 'val') { v += G.traderSell(p, it, 'stash'); n++; }
    });
    if (!n) { UI.toast('仓库里没有可卖的物资'); T.render(); return; }
    G.persist(); G.audio.pickup(); say = pick(DEF.sell);
    UI.toast('卖出 ' + n + ' 件  +' + U.fmtMoney(v));
    T.render();
  }

  T.render = function () {
    const p = G.profile(), st = p.trader.zhou;
    $('trMoney').textContent = U.fmtMoney(p.money);
    $('trCap').textContent = Inv.used(p.stash) + '/' + Inv.cells(p.stash) + ' 格';
    if (!say) say = pick(DEF.hello);
    $('trName').textContent = DEF.name;
    $('trTitle').textContent = DEF.title;
    $('trSay').textContent = '「' + say + '」';
    if (Date.now() - sellArmed > 3000) $('trSellAll').textContent = '卖出全部物资';
    // 货架占左边，宽度按仓库格子大小反推，保证两栏正好并排
    const box = document.querySelector('#scr-trader .cols'), inner = box.clientWidth - 24;
    const cell = U.clamp(Math.floor((inner - 14 - 220 - 4) / p.stash.cols), 20, 44);
    $('trShop').style.width = (inner - 14 - (p.stash.cols * cell + 4)) + 'px';
    UI.fit([p.stash.cols], inner - 14 - (p.stash.cols * cell + 4));
    const list = $('trList');
    list.innerHTML = '';
    DEF.stock.forEach(function (s) {
      const id = s[0], d = G.items[id], n = st[id] || 0, row = document.createElement('div');
      row.className = 'tr-row' + (n ? '' : ' out');
      row.setAttribute('data-id', id);
      row.innerHTML = '<i></i><div><b></b><span></span></div><em></em>';
      row.querySelector('i').style.backgroundImage = 'url(' + G.art.iconURL(id) + ')';
      row.querySelector('b').textContent = d.name;
      row.querySelector('span').textContent = (n ? brief(d) : '售罄') + ' · 存货 ' + n;
      row.querySelector('em').textContent = U.fmtMoney(G.buyPrice(id));
      row.addEventListener('click', function () { if (G.drag && G.drag.blockClick) return; buyMenu(id); });
      list.appendChild(row);
    });
    UI.drawGrid($('trGrid'), p.stash, sellMenu, 'trstash');
    UI.fitCols();
  };

  // 商人页的拖放：只允许把仓库里的东西拖到商人身上卖掉
  const baseCtx = UI.dragCtx, baseScreen = UI.screen;
  UI.dragCtx = function () {
    if (UI.current() !== 'trader') return baseCtx();
    return {
      can: function (src, dst) { return dst.drop === 'sell' && src.key === 'trstash' ? 1 : 0; },
      move: function (src, dst) { if (dst.drop !== 'sell' || src.key !== 'trstash') return false; sell(src.it); return true; },
      done: function () { T.render(); }
    };
  };
  UI.screen = function (name) { if (name !== 'trader') say = ''; return baseScreen(name); };
  const baseInit = UI.init;
  UI.init = function () {
    baseInit();
    $('trFace').style.backgroundImage = 'url(' + G.art.portrait(DEF.id) + ')';
    $('trSellAll').addEventListener('click', sellAll);
  };
})(typeof window !== 'undefined' ? window : globalThis);
