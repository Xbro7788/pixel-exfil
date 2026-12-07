/* 像素撤离 · core —— 命名空间、工具函数、事件、存档 */
(function (root) {
  'use strict';
  const G = root.G = root.G || {};
  G.VERSION = '0.1.0';

  const U = G.util = {};
  U.TAU = Math.PI * 2;
  U.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  U.lerp = function (a, b, t) { return a + (b - a) * t; };
  U.dist = function (ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); };
  U.angDiff = function (a, b) {
    let d = (b - a) % U.TAU;
    if (d > Math.PI) d -= U.TAU; else if (d < -Math.PI) d += U.TAU;
    return d;
  };
  U.turnTo = function (a, target, maxStep) {
    const d = U.angDiff(a, target);
    if (Math.abs(d) <= maxStep) return target;
    return a + (d > 0 ? maxStep : -maxStep);
  };
  U.gauss = function (rnd) {
    let u = 0, v = 0;
    while (u === 0) u = rnd();
    while (v === 0) v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(U.TAU * v);
  };
  // 可复现的伪随机数（mulberry32）
  U.rng = function (seed) {
    let s = (seed >>> 0) || 1;
    const f = function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.range = function (a, b) { return a + f() * (b - a); };
    f.int = function (a, b) { return a + Math.floor(f() * (b - a + 1)); };
    f.pick = function (arr) { return arr[Math.floor(f() * arr.length)]; };
    f.chance = function (p) { return f() < p; };
    f.shuffle = function (arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(f() * (i + 1)), t = arr[i];
        arr[i] = arr[j]; arr[j] = t;
      }
      return arr;
    };
    return f;
  };
  U.fmtMoney = function (n) {
    n = Math.round(n);
    const s = String(Math.abs(n)), out = [];
    for (let i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 === 0) out.push(',');
      out.push(s[i]);
    }
    return (n < 0 ? '-' : '') + '₽' + out.join('');
  };
  U.fmtTime = function (s) {
    s = Math.max(0, Math.ceil(s));
    const m = Math.floor(s / 60), r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  };
  U.fmtKg = function (kg) { return (Math.round(kg * 10) / 10).toFixed(1) + ' kg'; };
  U.clone = function (o) { return JSON.parse(JSON.stringify(o)); };

  // 事件总线
  const handlers = {};
  G.on = function (ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); };
  G.emit = function (ev, a, b, c, d) {
    const l = handlers[ev];
    if (l) for (let i = 0; i < l.length; i++) l[i](a, b, c, d);
  };

  // 存档（localStorage）
  const KEY = 'pixel-exfil-save-v1';
  G.save = {
    load: function () {
      try { const s = root.localStorage.getItem(KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
    },
    store: function (obj) {
      try { root.localStorage.setItem(KEY, JSON.stringify(obj)); return true; } catch (e) { return false; }
    },
    wipe: function () { try { root.localStorage.removeItem(KEY); } catch (e) { /* ignore */ } }
  };
})(typeof window !== 'undefined' ? window : globalThis);
