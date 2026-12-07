/* 像素撤离 · input —— 键鼠与触屏。左半屏摇杆移动（推到最外圈冲刺），右半屏摇杆瞄准并开火（轻点自动瞄准） */
(function (root) {
  'use strict';
  const G = root.G;
  const inp = G.input = {
    mx: 0, my: 0, sprint: false, touch: false, aim: false, ax: 0, ay: 0, fire: false, fireEdge: false,
    interact: false, reload: false, swap: false, inv: false, pause: false, bandage: false, medkit: false,
    mouseX: 240, mouseY: 135, enabled: false
  };
  const keys = {};
  let mdown = false, jx = 0, jy = 0, sprintLock = false, aimOn = false, ax = 0, ay = 0, tapFire = 0, touchMode = false;

  inp.clearEdges = function () {
    inp.fireEdge = inp.interact = inp.reload = inp.swap = inp.inv = inp.pause = inp.bandage = inp.medkit = false;
  };
  inp.reset = function () {
    for (const k in keys) keys[k] = false;
    mdown = false; jx = jy = 0; aimOn = false; sprintLock = false; tapFire = 0;
    inp.clearEdges();
  };

  // 屏幕方向 → 世界方向（等距投影的逆变换）
  function toWorld(sx, sy) {
    const wx = sx / 2 + sy, wy = sy - sx / 2, l = Math.hypot(wx, wy);
    return l > 0.001 ? { x: wx / l, y: wy / l } : null;
  }

  inp.poll = function (dt) {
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
    tapFire = Math.max(0, tapFire - dt);
    inp.fire = mdown || aimOn || tapFire > 0;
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
        move(0, 0, e.timeStamp);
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
          move(dx / R, dy / R, e.timeStamp);
        }
      }, { passive: false });
      const fin = function (e) {
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier !== id) continue;
          id = null; base.style.display = 'none';
          end(e.timeStamp);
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
    let t0 = 0, maxM = 0;
    stick('zoneR', 'stickR', function (x, y, ts) {
      const m = Math.hypot(x, y), w = toWorld(x, y);
      if (m > 0.3 && w) { aimOn = true; ax = w.x; ay = w.y; maxM = Math.max(maxM, m); }
      else { aimOn = false; if (m < 0.1) t0 = ts; }
    }, function (ts) {
      aimOn = false;
      if (ts - t0 < 260 && maxM < 0.3 && inp.enabled) { tapFire = 0.22; inp.fireEdge = true; }   // 轻点：自动瞄准开火
      maxM = 0; t0 = 0;
    });
    const btns = document.querySelectorAll('.tbtn[data-act]');
    for (let i = 0; i < btns.length; i++) {
      btns[i].addEventListener('pointerdown', function (e) {
        e.preventDefault();
        if (inp.enabled) inp[this.getAttribute('data-act')] = true;
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
