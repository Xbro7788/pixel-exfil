/* 像素撤离 · audio —— 全部音效用 WebAudio 现场合成，没有音频文件 */
(function (root) {
  'use strict';
  const G = root.G;
  const Au = G.audio = { ctx: null, master: null, vol: 0.7 };
  let noiseBuf = null;

  Au.init = function () {            // 必须在用户手势里调用（浏览器自动播放策略）
    if (Au.ctx) { if (Au.ctx.state === 'suspended') Au.ctx.resume(); return; }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = Au.ctx = new AC();
      Au.master = ctx.createGain();
      Au.master.gain.value = Au.vol;
      Au.master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { Au.ctx = null; }
  };
  Au.setVol = function (v) { Au.vol = v; if (Au.master) Au.master.gain.value = v; };

  function noise(dur, freq, q, gain, type) {
    const ctx = Au.ctx;
    if (!ctx || Au.vol <= 0) return;
    const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; f.type = type || 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(Au.master);
    s.start(t); s.stop(t + dur + 0.02);
  }
  function tone(f0, f1, dur, gain, type) {
    const ctx = Au.ctx;
    if (!ctx || Au.vol <= 0) return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(Au.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  Au.shot = function (id, dist) {
    const k = dist ? Math.max(0.06, 1 - dist / 24) : 1;
    if (id === 'w_shotgun') { noise(0.3, 520, 0.6, 0.9 * k, 'lowpass'); tone(140, 40, 0.24, 0.7 * k); }
    else if (id === 'w_rifle') { noise(0.17, 1400, 0.7, 0.7 * k); tone(190, 60, 0.13, 0.5 * k); }
    else if (id === 'w_smg') { noise(0.09, 2200, 0.9, 0.5 * k); tone(240, 90, 0.07, 0.3 * k); }
    else { noise(0.12, 1800, 0.8, 0.55 * k); tone(210, 70, 0.1, 0.4 * k); }
  };
  Au.dry = function () { noise(0.04, 3000, 2, 0.25); };
  Au.reload = function () { noise(0.05, 2500, 3, 0.3); setTimeout(function () { noise(0.06, 1500, 3, 0.35); }, 260); };
  Au.click = function () { tone(660, 520, 0.05, 0.18, 'square'); };
  Au.pickup = function () { tone(520, 880, 0.09, 0.2, 'triangle'); };
  Au.deny = function () { tone(200, 150, 0.12, 0.2, 'square'); };
  Au.hit = function () { noise(0.05, 900, 1.5, 0.3); };
  Au.kill = function () { tone(330, 660, 0.16, 0.25, 'triangle'); setTimeout(function () { tone(660, 990, 0.18, 0.22, 'triangle'); }, 110); };
  Au.hurt = function () { noise(0.14, 300, 1, 0.6, 'lowpass'); tone(120, 60, 0.16, 0.5); };
  Au.search = function () { noise(0.3, 2600, 2, 0.12); };
  Au.open = function () { tone(440, 660, 0.1, 0.2, 'triangle'); };
  Au.reveal = function (rar) {            // 翻出一件东西：越稀有音越高，稀有以上再响一声
    const f = [520, 620, 740, 880, 1040][rar || 0];
    tone(f, f * 1.5, 0.12, 0.2, 'triangle');
    if (rar >= 3) setTimeout(function () { tone(f * 1.5, f * 2, 0.16, 0.2, 'triangle'); }, 90);
  };
  Au.heal = function () { tone(520, 780, 0.25, 0.2, 'sine'); };
  Au.alert = function () { tone(880, 880, 0.08, 0.16, 'square'); setTimeout(function () { tone(1175, 1175, 0.1, 0.16, 'square'); }, 90); };
  Au.step = function () { noise(0.05, 400, 1, 0.12, 'lowpass'); };
  Au.finish = function (ok) {
    if (ok) { tone(523, 523, 0.14, 0.25, 'triangle'); setTimeout(function () { tone(659, 659, 0.14, 0.25, 'triangle'); }, 140); setTimeout(function () { tone(784, 784, 0.3, 0.25, 'triangle'); }, 280); }
    else { tone(330, 220, 0.3, 0.3, 'sawtooth'); setTimeout(function () { tone(220, 110, 0.6, 0.3, 'sawtooth'); }, 280); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
