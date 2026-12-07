/* 像素撤离 · drag —— 物品拖放：网格之间、装备栏之间；鼠标和触屏通用（Pointer Events）。
 * 界面只负责画出物品和提供 move(src, dst) 回调，拖拽手势、落点计算、预览都在这里。 */
(function (root) {
  'use strict';
  const G = root.G, U = G.util, Inv = G.inv;
  const D = G.drag = { blockClick: false };
  let cur = null, ghost = null, hl = null, hot = null;

  D.active = function () { return !!cur && cur.on; };

  // ———————————————————— 底层移动 ————————————————————
  D.itemAt = function (inv, x, y) {
    for (let i = 0; i < inv.items.length; i++) {
      const o = inv.items[i], s = Inv.size(o, o.rot);
      if (x >= o.x && x < o.x + s.w && y >= o.y && y < o.y + s.h) return o;
    }
    return null;
  };
  // 算落点（srcInv 为 null 表示从装备栏拖出来）：
  //   kind 1 正好落在指针处（放不下就自动转个方向；merge 表示并到同类堆里）
  //   kind 2 指针处放不下，落在离指针最近的空位
  //   kind 3 整栏都放不下，和指针下的物品对调
  //   null   放不了
  D.landing = function (it, srcInv, dstInv, x, y) {
    const alt = it.rot ? 0 : 1;
    if (srcInv === dstInv) {
      if (Inv.canPlace(dstInv, it, x, y, it.rot, it.uid)) return { x: x, y: y, rot: it.rot, kind: 1 };
      if (Inv.canPlace(dstInv, it, x, y, alt, it.uid)) return { x: x, y: y, rot: alt, kind: 1 };
      return null;
    }
    const under = D.itemAt(dstInv, x, y);
    if (under && under.id === it.id && Inv.maxStack(it.id) > 1 && under.n < Inv.maxStack(it.id)) return { x: under.x, y: under.y, rot: under.rot, kind: 1, merge: under };
    if (Inv.canPlace(dstInv, it, x, y, it.rot)) return { x: x, y: y, rot: it.rot, kind: 1 };
    if (Inv.canPlace(dstInv, it, x, y, alt)) return { x: x, y: y, rot: alt, kind: 1 };
    let best = null, bd = 1e9;
    for (let r = 0; r < 2; r++) {
      const s = Inv.size(it, r);
      for (let cy = 0; cy <= dstInv.rows - s.h; cy++) for (let cx = 0; cx <= dstInv.cols - s.w; cx++) {
        if (!Inv.canPlace(dstInv, it, cx, cy, r)) continue;
        const d = (cx - x) * (cx - x) + (cy - y) * (cy - y) + r * 0.3;
        if (d < bd) { bd = d; best = { x: cx, y: cy, rot: r, kind: 2 }; }
      }
    }
    if (best) return best;
    if (under && srcInv) return { x: under.x, y: under.y, rot: it.rot, kind: 3, swap: under };
    return null;
  };
  D.moveTo = function (it, srcInv, dstInv, x, y) {
    const L = D.landing(it, srcInv, dstInv, x, y);
    if (!L) return false;
    if (srcInv === dstInv) { it.x = L.x; it.y = L.y; it.rot = L.rot; return true; }
    if (L.merge) {                                 // 并堆：能并多少并多少，剩的再找地方
      const take = Math.min(Inv.maxStack(it.id) - L.merge.n, it.n);
      L.merge.n += take; it.n -= take;
      if (it.n <= 0) { if (srcInv) Inv.remove(srcInv, it); return true; }
      return D.moveTo(it, srcInv, dstInv, x, y);
    }
    if (L.kind === 3) {
      const u = L.swap;
      Inv.remove(srcInv, it); Inv.remove(dstInv, u);
      if (Inv.canPlace(dstInv, it, u.x, u.y, it.rot) && Inv.add(srcInv, u)) {
        it.x = u.x; it.y = u.y; dstInv.items.push(it);
        return true;
      }
      dstInv.items.push(u); srcInv.items.push(it);
      return false;
    }
    if (srcInv) Inv.remove(srcInv, it);
    it.x = L.x; it.y = L.y; it.rot = L.rot; dstInv.items.push(it);
    return true;
  };

  // ———————————————————— 手势 ————————————————————
  function slotOk(it, slot) {
    const d = G.items[it.id];
    if (!d.slot) return 0;
    return d.slot === 'weapon' ? (slot === 'primary' || slot === 'secondary' ? 1 : 0) : (d.slot === slot ? 1 : 0);
  }
  function srcOf(el) {
    const slot = el.closest('.slot'), grid = el.closest('.grid');
    if (slot) return { it: el._it, slot: slot._slot, key: slot._slot };
    return { it: el._it, inv: grid._inv, key: grid._key };
  }
  function targetAt(x, y) {
    const t = document.elementFromPoint(x, y);
    if (!t || !t.closest) return null;
    const grid = t.closest('.grid'), slot = t.closest('.slot'), drop = t.closest('[data-drop]');
    if (grid && grid._inv) {
      const r = grid.getBoundingClientRect(), cell = (r.width - 4) / grid._inv.cols, s = Inv.size(cur.it, cur.it.rot);
      // 物品左上角跟着手指走；从装备栏拖出来的，物品中心在手指下
      const ox = cur.src.slot ? x - s.w * cell / 2 : x - cur.gx, oy = cur.src.slot ? y - s.h * cell / 2 : y - cur.gy;
      return { grid: grid, inv: grid._inv, key: grid._key, cell: cell, x: Math.floor((ox - r.left - 2) / cell), y: Math.floor((oy - r.top - 2) / cell) };
    }
    if (slot && slot._slot) return { slot: slot._slot, el: slot };
    if (drop) return { drop: drop.getAttribute('data-drop'), el: drop };
    return null;
  }
  function clearPaint() {
    if (hl && hl.parentNode) hl.parentNode.removeChild(hl);
    hl = null;
    if (hot) { hot.classList.remove('drop-ok', 'drop-no', 'drop-hot'); hot = null; }
  }
  function paint() {
    clearPaint();
    const d = cur.dst;
    if (!d) return;
    const st = cur.ctx.can ? cur.ctx.can(cur.src, d) : (d.grid || d.drop ? 1 : slotOk(cur.src.it, d.slot));
    if (d.grid) {
      const cell = d.cell, L = D.landing(cur.it, cur.src.inv || null, d.inv, d.x, d.y);
      const s = Inv.size(cur.it, L ? L.rot : cur.it.rot), hx = L ? L.x : U.clamp(d.x, 0, Math.max(0, d.inv.cols - s.w)), hy = L ? L.y : U.clamp(d.y, 0, Math.max(0, d.inv.rows - s.h));
      hl = document.createElement('div');
      hl.className = 'drophl ' + (!L ? 'bad' : (L.kind === 3 ? 'auto' : 'ok'));
      hl.style.left = (hx * cell) + 'px';
      hl.style.top = (hy * cell) + 'px';
      hl.style.width = (s.w * cell) + 'px'; hl.style.height = (s.h * cell) + 'px';
      d.grid.appendChild(hl);
    } else if (d.el) {
      hot = d.el;
      hot.classList.add(d.drop ? (st ? 'drop-hot' : '') : (st ? 'drop-ok' : 'drop-no'));
    }
  }
  function start() {
    cur.on = true;
    ghost = cur.el.cloneNode(true);
    ghost.className = cur.el.className.replace(/\bpop\b/, '') + ' drag-ghost';
    ghost.style.position = 'fixed'; ghost.style.margin = '0'; ghost.style.zIndex = '100';
    ghost.style.left = (cur.x0 - cur.gx) + 'px'; ghost.style.top = (cur.y0 - cur.gy) + 'px';
    ghost.style.width = cur.w + 'px'; ghost.style.height = cur.h + 'px';
    document.body.appendChild(ghost);
    cur.el.classList.add('dragging');
    G.ui.itemMenu(null);
    if (G.audio) G.audio.click();
  }
  function onDown(e) {
    if (cur || (e.button != null && e.button > 0)) return;
    const el = e.target && e.target.closest ? e.target.closest('.it, .slot.full') : null;
    if (!el || !el._it || el.classList.contains('unk')) return;
    const ctx = G.ui.dragCtx();
    if (!ctx) return;
    const r = el.getBoundingClientRect();
    cur = {
      el: el, it: el._it, src: srcOf(el), ctx: ctx, id: e.pointerId, x0: e.clientX, y0: e.clientY,
      gx: e.clientX - r.left, gy: e.clientY - r.top, w: r.width, h: r.height, touch: e.pointerType === 'touch', on: false, dst: null
    };
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);
  }
  function onMove(e) {
    if (!cur || e.pointerId !== cur.id) return;
    if (!cur.on) {
      if (Math.hypot(e.clientX - cur.x0, e.clientY - cur.y0) < (cur.touch ? 10 : 6)) return;
      start();
    }
    ghost.style.left = (e.clientX - cur.gx) + 'px'; ghost.style.top = (e.clientY - cur.gy) + 'px';
    cur.dst = targetAt(e.clientX, e.clientY);
    paint();
  }
  function onUp(e) {
    if (!cur || e.pointerId !== cur.id) return;
    root.removeEventListener('pointermove', onMove);
    root.removeEventListener('pointerup', onUp);
    root.removeEventListener('pointercancel', onUp);
    const c = cur;
    cur = null;
    if (!c.on) return;                                   // 没拖动：算点击，交给 click
    D.blockClick = true;
    setTimeout(function () { D.blockClick = false; }, 80);
    clearPaint();
    if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
    ghost = null;
    c.el.classList.remove('dragging');
    let ok = false;
    if (e.type === 'pointerup' && c.dst) ok = c.ctx.move(c.src, c.dst);
    c.ctx.done(ok);
  }

  document.addEventListener('pointerdown', onDown);
  document.addEventListener('contextmenu', function (e) {
    if (e.target && e.target.closest && e.target.closest('.it, .slot')) e.preventDefault();
  });
})(typeof window !== 'undefined' ? window : globalThis);
