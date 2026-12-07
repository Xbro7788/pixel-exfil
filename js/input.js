/* 像素撤离 · input —— 键鼠与触屏。
 * 左半屏摇杆移动（推到最外圈冲刺）；右半屏摇杆只瞄准；
 * 右下角「开火」按钮按住连发（按住时拖动可以边打边转方向，没拖动就自动瞄准最近的敌人）。 */
(function (root) {
  'use strict';
  const G = root.G;
  const inp = G.input = {
    mx: 0, my: 0, sprint: false, touch: false, aim: false, ax: 0, ay: 0, fire: false, fireEdge: false, fireDir: null,
    interact: false, reload: false, swap: false, inv: false, pause: false, bandage: false, medkit: false,
    mouseX: 240, mouseY: 135, enabled: false
  };
  const keys = {};
  let mdown = false, jx = 0, jy = 0, sprintLock = false, aimOn = false, ax = 0, ay = 0, touchMode = false;
  let btnFire = false, fireDir = null, fireId = null, fx0 = 0, fy0 = 0;

  inp.clearEdges = function () {
    inp.fireEdge = inp.interact = inp.reload = inp.swap = inp.inv = inp.pause = inp.bandage = inp.medkit = false;
  };
  inp.reset = function () {
    for (const k in keys) keys[k] = false;
    mdown = false; jx = jy = 0; aimOn = false; sprintLock = false;
    btnFire = false; fireDir = null; fireId = null;
    const fb = document.getElementById('tbFire');
    if (fb) fb.classList.remove('on');
    inp.clearEdges();
  };

  // 屏幕方向 → 世界方向（等距投影的逆变换）
  function toWorld(sx, sy) {
    const wx = sx / 2 + sy, wy = sy - sx / 2, l = Math.hypot(wx, wy);
    return l > 0.001 ? { x: wx / l, y: wy / l } : null;
  }

  inp.poll = function () {
    let kx = 0, ky = 0;
    if (keys.KeyW || keys.ArrowUp) ky -= 1;
    if (keys.KeyS || keys.ArrowDown) ky += 1;
    if (keys.KeyA || keys.ArrowLeft) kx -= 1;
    if (keys.KeyD || keys.ArrowRight) kx += 1;
    const kb = kx !== 0 || ky !== 0, w = toWorld(kx + jx, ky + jy);
    if (w) { const m = kb ? 1 : Math.min(1, Math.hypot(jx, jy)); inp.mx = w.x * m; inp.my = w.y * m; }
    else { inp.mx = 0; inp.my = 0; }
    inp.sprint = !!(keys.ShiftLeft || keys.ShiftRight) || sprintLock;
    inp.touch = touchMode; inp.aim = aimOn; inp.ax = ax; inp.ay = ay;
    inp.fireDir = fireDir;
    inp.fire = mdown || btnFire;
  };

  function setTouch(on) {
    if (touchMode === on) return;
    touchMode = on;
    document.body.classList.toggle('touch', on);
  }

  function init() {
    const cv = document.getElementById('game');
    // —— 键盘
    root.addEventListener('keydown', function (e) {
      if (!inp.enabled) return;
      if (e.code === 'Tab' || e.code === 'Space' || e.code.indexOf('Arrow') === 0) e.preventDefault();
      if (e.repeat) return;
      keys[e.code] = true;
      switch (e.code) {
        case 'KeyR': inp.reload = true; break;
        case 'KeyE': case 'KeyF': inp.interact = true; break;
        case 'KeyQ': case 'Digit1': case 'Digit2': inp.swap = true; break;
        case 'Tab': case 'KeyI': case 'KeyB': inp.inv = true; break;
        case 'Escape': case 'KeyP': inp.pause = true; break;
        case 'Digit4': inp.bandage = true; break;
        case 'Digit5': case 'KeyH': inp.medkit = true; break;
        case 'Space': case 'KeyJ': inp.fireEdge = true; break;
      }
    });
    root.addEventListener('keyup', function (e) { keys[e.code] = false; });
    root.addEventListener('blur', function () { inp.reset(); });
    // —— 鼠标
    cv.addEventListener('mousemove', function (e) {
      const r = cv.getBoundingClientRect(), s = G.view.scale;
      inp.mouseX = (e.clientX - r.left) / s; inp.mouseY = (e.clientY - r.top) / s;
    });
    cv.addEventListener('mousedown', function (e) {
      if (!inp.enabled) return;
      setTouch(false);
      if (e.button === 0) { mdown = true; inp.fireEdge = true; }
      e.preventDefault();
    });
    root.addEventListener('mouseup', function (e) { if (e.button === 0) mdown = false; });
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    // —— 触屏
    root.addEventListener('touchstart', function () { setTouch(true); }, { passive: true });
    if (root.matchMedia && root.matchMedia('(pointer: coarse)').matches) setTouch(true);
    const R = 50;
    function stick(zoneId, baseId, move, end) {
      const zone = document.getElementById(zoneId), base = document.getElementById(baseId), knob = base.firstElementChild;
      let id = null, ox = 0, oy = 0;
      zone.addEventListener('touchstart', function (e) {
        e.preventDefault();
        if (id !== null || !inp.enabled) return;
        const t = e.changedTouches[0];
        id = t.identifier; ox = t.clientX; oy = t.clientY;
        base.style.display = 'block';
        base.style.left = (ox - R - 6) + 'px'; base.style.top = (oy - R - 6) + 'px';
        knob.style.transform = 'translate(0px,0px)';
        move(0, 0);
      }, { passive: false });
      zone.addEventListener('touchmove', function (e) {
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier !== id) continue;
          let dx = t.clientX - ox, dy = t.clientY - oy;
          const d = Math.hypot(dx, dy);
          if (d > R) { dx = dx / d * R; dy = dy / d * R; }
          knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
          move(dx / R, dy / R);
        }
      }, { passive: false });
      const fin = function (e) {
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier !== id) continue;
          id = null; base.style.display = 'none';
          end();
        }
      };
      zone.addEventListener('touchend', fin);
      zone.addEventListener('touchcancel', fin);
    }
    stick('zoneL', 'stickL', function (x, y) {
      jx = x; jy = y;
      const m = Math.hypot(x, y);
      if (m > 0.92) sprintLock = true; else if (m < 0.7) sprintLock = false;
    }, function () { jx = 0; jy = 0; sprintLock = false; });
    // 右摇杆：只瞄准，不开火
    stick('zoneR', 'stickR', function (x, y) {
      const m = Math.hypot(x, y), w = toWorld(x, y);
      if (m > 0.3 && w) { aimOn = true; ax = w.x; ay = w.y; }
      else aimOn = false;
    }, function () { aimOn = false; });
    // 其余按钮：点一下触发
    const btns = document.querySelectorAll('.tbtn[data-act]');
    for (let i = 0; i < btns.length; i++) {
      btns[i].addEventListener('pointerdown', function (e) {
        e.preventDefault();
        if (inp.enabled) inp[this.getAttribute('data-act')] = true;
      });
    }
    // 开火按钮：按住连发；按住时拖动 = 边打边转方向
    const fb = document.getElementById('tbFire');
    if (fb) {
      fb.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        if (!inp.enabled || fireId !== null) return;
        fireId = e.pointerId; fx0 = e.clientX; fy0 = e.clientY;
        try { fb.setPointerCapture(e.pointerId); } catch (err) { /* 不支持捕获也能用，只是手指滑出按钮会断） */ }
        btnFire = true; fireDir = null; inp.fireEdge = true;
        fb.classList.add('on');
      });
      fb.addEventListener('pointermove', function (e) {
        if (e.pointerId !== fireId) return;
        const dx = e.clientX - fx0, dy = e.clientY - fy0;
        fireDir = Math.hypot(dx, dy) > 14 ? toWorld(dx, dy) : null;
      });
      const fEnd = function (e) {
        if (e.pointerId !== fireId) return;
        fireId = null; btnFire = false; fireDir = null;
        fb.classList.remove('on');
      };
      fb.addEventListener('pointerup', fEnd);
      fb.addEventListener('pointercancel', fEnd);
      fb.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
