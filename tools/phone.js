/* 像素撤离 · 手机模拟测试（零依赖）
 * 需要本机装有 Edge 或 Chrome，并且已经启动 serve.js。
 * 用法：node tools/phone.js [宽] [高] [场景] [种子]    例：node tools/phone.js 844 390 full 101
 *   环境变量 GOD=1：机器人不会死（只用来把撤离成功 → 结算 → 物资回仓这条界面链路走完）
 *   smoke    只截主菜单
 *   full     菜单 → 仓库 → 说明 → 进图 → 移动 → 冲刺 → 开火 → 搜刮 → 撤离 → 结算（触摸）
 *   extract  仓库装冲锋枪 → 进图 → 打到撤离点 → 结算（触摸）
 *   abandon  进图后暂停并放弃战局（触摸）
 *   desk     桌面键鼠：仓库布局 → 进图 → 移动/冲刺/瞄准开火/换弹/切枪/背包/暂停 → 搜刮 → 地图边缘 → 放弃战局
 * 用无头浏览器 + 调试协议模拟手机尺寸和真实触摸，截图存到 tools/out-phone/。 */
'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const W = Number(process.argv[2]) || 844, H = Number(process.argv[3]) || 390;
const SCEN = process.argv[4] || 'full';
const PORT = Number(process.env.PORT) || 8766;
const SEED = process.argv[5] || '101';
const URL = process.env.URL || 'http://localhost:' + PORT + '/?seed=' + SEED;   // 环境变量 URL 可指向线上地址
const OUT = path.join(__dirname, 'out-phone');
const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
].filter(function (p) { return fs.existsSync(p); })[0];

const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
const notes = [];
function note(s) { notes.push(s); console.log(s); }

function getJson(url) {
  return new Promise(function (res, rej) {
    http.get(url, function (r) {
      let d = '';
      r.on('data', function (c) { d += c; });
      r.on('end', function () { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
    }).on('error', rej);
  });
}

function connect(wsUrl) {
  return new Promise(function (res, rej) {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pend = {}, waiters = [], errors = [];
    ws.addEventListener('open', function () {
      res({
        errors: errors,
        send: function (method, params) {
          return new Promise(function (ok, bad) {
            const n = ++id;
            pend[n] = { ok: ok, bad: bad, method: method };
            ws.send(JSON.stringify({ id: n, method: method, params: params || {} }));
          });
        },
        once: function (method, ms) {
          return new Promise(function (ok, bad) {
            const w = { method: method, ok: ok };
            waiters.push(w);
            setTimeout(function () { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); bad(new Error('等待超时 ' + method)); } }, ms || 15000);
          });
        }
      });
    });
    ws.addEventListener('error', function () { rej(new Error('WebSocket 连接失败')); });
    ws.addEventListener('message', function (ev) {
      const m = JSON.parse(ev.data);
      if (m.id) {
        const p = pend[m.id];
        if (!p) return;
        delete pend[m.id];
        if (m.error) p.bad(new Error(p.method + ': ' + m.error.message)); else p.ok(m.result);
        return;
      }
      for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].method === m.method) { waiters[i].ok(m.params); waiters.splice(i, 1); }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        errors.push('异常: ' + (d.exception && d.exception.description ? d.exception.description : d.text));
      } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        errors.push('console.error: ' + m.params.args.map(function (a) { return a.value || a.description || ''; }).join(' '));
      } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
        errors.push('log: ' + m.params.entry.text + (m.params.entry.url ? ' ← ' + m.params.entry.url : ''));
      }
    });
  });
}

async function main() {
  if (!EDGE) throw new Error('找不到 Edge 或 Chrome');
  fs.mkdirSync(OUT, { recursive: true });
  const dbg = 9300 + Math.floor(Math.random() * 400);
  const profile = path.join(__dirname, '.edge-profile');
  const edge = spawn(EDGE, [
    '--headless=new', '--remote-debugging-port=' + dbg, '--remote-allow-origins=*', '--user-data-dir=' + profile,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--window-size=' + W + ',' + H
  ].concat(process.env.EDGE_ARGS ? process.env.EDGE_ARGS.split('|') : [], ['about:blank']), { stdio: 'ignore' });   // EDGE_ARGS 可给浏览器加参数，多个参数用 | 分隔（例如 DNS 映射）

  let cdp = null;
  try {
    let target = null;
    for (let i = 0; i < 100 && !target; i++) {
      await sleep(200);
      try { target = (await getJson('http://127.0.0.1:' + dbg + '/json/list')).filter(function (t) { return t.type === 'page'; })[0]; } catch (e) { /* 还没起来 */ }
    }
    if (!target) throw new Error('调试端口没起来');
    cdp = await connect(target.webSocketDebuggerUrl);
    const send = cdp.send;

    await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
    const DESK = SCEN === 'desk';   // 桌面场景：不用触摸，发真实的键鼠事件
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DESK ? 1.5 : 2, mobile: !DESK });
    if (!DESK) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

    const ev = function (expr) {
      return send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }).then(function (r) {
        if (r.exceptionDetails) throw new Error('页面脚本出错: ' + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text));
        return r.result.value;
      });
    };
    const shot = async function (name) {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
    };
    const tp = function (p) { return { x: Math.round(p.x), y: Math.round(p.y), id: p.id, radiusX: 10, radiusY: 10, force: 1 }; };
    const tStart = function (pts) { return send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts.map(tp) }); };
    const tMove = function (pts) { return send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts.map(tp) }); };
    const tEnd = function () { return send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    const vis = function (sel) {
      return ev('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return false;var r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=="hidden";})()');
    };
    const waitFor = async function (sel, ms) {
      const t0 = Date.now();
      while (Date.now() - t0 < (ms || 8000)) { if (await vis(sel)) return true; await sleep(100); }
      throw new Error('等不到元素显示: ' + sel);
    };
    const center = function (sel) {
      return ev('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;if(e.scrollIntoView)e.scrollIntoView({block:"nearest",inline:"nearest"});var r=e.getBoundingClientRect();var t=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,top:t?(t.id||t.className||t.tagName):null};})()');
    };
    const tap = async function (sel) {
      const c = await center(sel);
      if (!c) throw new Error('找不到元素: ' + sel);
      if (c.top !== null && String(c.top).indexOf('zone') === 0) throw new Error('元素被摇杆区域挡住: ' + sel);
      await tStart([{ x: c.x, y: c.y, id: 9 }]); await sleep(70); await tEnd();
      await sleep(120);
      return c;
    };
    const tapText = async function (text, rootSel) {
      const c = await ev('(function(){var root=document.querySelector(' + JSON.stringify(rootSel || 'body') + ');var bs=root.querySelectorAll("button");for(var i=0;i<bs.length;i++){if(bs[i].textContent.trim().indexOf(' + JSON.stringify(text) + ')===0){var r=bs[i].getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};}}return null;})()');
      if (!c) throw new Error('找不到按钮: ' + text);
      await tStart([{ x: c.x, y: c.y, id: 9 }]); await sleep(70); await tEnd();
      await sleep(120);
    };
    // —— 键鼠（桌面场景）
    const KEYS = {
      KeyW: ['w', 87], KeyA: ['a', 65], KeyS: ['s', 83], KeyD: ['d', 68], KeyE: ['e', 69], KeyR: ['r', 82], KeyQ: ['q', 81],
      ShiftLeft: ['Shift', 16], Tab: ['Tab', 9], Escape: ['Escape', 27], Digit4: ['4', 52], Digit5: ['5', 53]
    };
    const held = {};
    const keyDown = function (code) {
      if (held[code]) return Promise.resolve();
      held[code] = true;
      const k = KEYS[code];
      return send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k[0], code: code, windowsVirtualKeyCode: k[1], nativeVirtualKeyCode: k[1], modifiers: code === 'ShiftLeft' ? 8 : 0 });
    };
    const keyUp = function (code) {
      if (!held[code]) return Promise.resolve();
      held[code] = false;
      const k = KEYS[code];
      return send('Input.dispatchKeyEvent', { type: 'keyUp', key: k[0], code: code, windowsVirtualKeyCode: k[1], nativeVirtualKeyCode: k[1] });
    };
    const keyTap = async function (code) { await keyDown(code); await sleep(60); await keyUp(code); await sleep(120); };
    let MP = { x: Math.round(W / 2), y: Math.round(H / 2) };
    const mMove = function (x, y) {
      MP = { x: Math.round(x), y: Math.round(y) };
      return send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: MP.x, y: MP.y });
    };
    const mDown = function () { return send('Input.dispatchMouseEvent', { type: 'mousePressed', x: MP.x, y: MP.y, button: 'left', buttons: 1, clickCount: 1 }); };
    const mUp = function () { return send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: MP.x, y: MP.y, button: 'left', buttons: 0, clickCount: 1 }); };
    const mClick = async function (sel) {
      const c = await center(sel);
      if (!c) throw new Error('找不到元素: ' + sel);
      await mMove(c.x, c.y); await sleep(40); await mDown(); await sleep(60); await mUp(); await sleep(140);
      return c;
    };
    const mClickText = async function (text, rootSel) {
      const c = await ev('(function(){var root=document.querySelector(' + JSON.stringify(rootSel || 'body') + ');var bs=root.querySelectorAll("button");for(var i=0;i<bs.length;i++){if(bs[i].textContent.trim().indexOf(' + JSON.stringify(text) + ')===0){var r=bs[i].getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};}}return null;})()');
      if (!c) throw new Error('找不到按钮: ' + text);
      await mMove(c.x, c.y); await sleep(40); await mDown(); await sleep(60); await mUp(); await sleep(140);
    };
    // 世界坐标 → 页面像素（鼠标要指到敌人身上）
    const SCREEN = function (x, y) {
      return '(function(){var r=G.raid,c=r.cam,v=G.view,s=v.scale,x0=v.w/2+G.iso.sx(' + x + '-c.x,' + y + '-c.y),y0=v.h/2+G.iso.sy(' + x + '-c.x,' + y + '-c.y),px=Math.max(' + Math.round(W * 0.2) + ',Math.min(' + Math.round(W * 0.8) + ',x0*s)),py=Math.max(' + Math.round(H * 0.25) + ',Math.min(' + Math.round(H * 0.75) + ',y0*s)),t=document.elementFromPoint(px,py);return {x:px,y:py,top:t?(t.id||t.className||t.tagName):null};})()';
    };
    // WASD 八个组合对应的世界方向（屏幕方向经等距逆变换）
    const DIRS = [
      { c: ['KeyS', 'KeyD'], x: 0.9487, y: 0.3162 }, { c: ['KeyS'], x: 0.7071, y: 0.7071 },
      { c: ['KeyS', 'KeyA'], x: 0.3162, y: 0.9487 }, { c: ['KeyA'], x: -0.7071, y: 0.7071 },
      { c: ['KeyW', 'KeyA'], x: -0.9487, y: -0.3162 }, { c: ['KeyW'], x: -0.7071, y: -0.7071 },
      { c: ['KeyW', 'KeyD'], x: -0.3162, y: -0.9487 }, { c: ['KeyD'], x: 0.7071, y: -0.7071 }
    ];
    // 键盘走位：按路点方向挑最接近的按键组合，遇敌停下用鼠标瞄准开火
    const travelKeys = async function (tx, ty, opts) {
      opts = opts || {};
      const t0 = Date.now(), maxMs = opts.maxMs || 90000, all = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft'], want = {};
      const setKeys = async function (codes) {
        for (let i = 0; i < all.length; i++) {
          const on = codes.indexOf(all[i]) >= 0;
          if (on && !want[all[i]]) await keyDown(all[i]);
          if (!on && want[all[i]]) await keyUp(all[i]);
          want[all[i]] = on;
        }
      };
      while (Date.now() - t0 < maxMs) {
        const s = await ev(STATE);
        if (!s || s.over || s.dead) break;
        if (opts.stopNear && s.near) break;
        if (opts.stopExtract && s.extract) break;
        if (Math.hypot(tx - s.x, ty - s.y) <= (opts.tol || 0.7)) break;
        const nav = await ev(NAV(tx, ty));
        if (!nav) { note('  找不到路'); break; }
        if (nav.th) {
          await setKeys([]);
          if (s.ammo === 0) { await keyTap('KeyR'); await sleep(2400); continue; }
          const pt = await ev(SCREEN(nav.th.x, nav.th.y));
          await mMove(pt.x, pt.y); await mDown(); await sleep(260); await mUp();
          continue;
        }
        const dx = nav.x - s.x, dy = nav.y - s.y, l = Math.hypot(dx, dy) || 1;
        let best = DIRS[0], bd = -9;
        for (let i = 0; i < DIRS.length; i++) { const d = DIRS[i].x * dx / l + DIRS[i].y * dy / l; if (d > bd) { bd = d; best = DIRS[i]; } }
        const codes = best.c.slice();
        if (opts.sprint !== false && s.stam > 35 && l > 2) codes.push('ShiftLeft');
        await setKeys(codes);
        await sleep(110);
      }
      await setKeys([]);
      return ev(STATE);
    };

    const layout = function (sel) {
      return ev('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;var r=e.getBoundingClientRect();var o={x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height),fits:r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1};var c=e.querySelector(".cols");if(c){o.cols={sh:c.scrollHeight,ch:c.clientHeight,sw:c.scrollWidth,cw:c.clientWidth};}o.doc={sw:document.documentElement.scrollWidth,iw:innerWidth};return o;})()');
    };

    const loaded = cdp.once('Page.loadEventFired', 20000);
    await send('Page.navigate', { url: URL });
    await loaded;
    await sleep(700);
    // 每次从全新存档开始（上一轮如果阵亡，装备全丢，进图会被提醒“没带武器”）
    await ev('localStorage.clear()');
    const reloaded = cdp.once('Page.loadEventFired', 20000);
    await send('Page.reload');
    await reloaded;
    await sleep(700);

    // 记录每次受伤的来源（敌人种类、武器、距离、伤害），用于看平衡
    await ev('(function(){window.__hurt=[];window.__heal=[];G.on("hurt",function(dmg,src){if(src&&G.raid)window.__hurt.push({who:src.who,wid:src.w?src.w.id:null,d:+Math.hypot(src.x-G.raid.player.x,src.y-G.raid.player.y).toFixed(1),dmg:Math.round(dmg),hp:Math.round(G.raid.player.hp),t:+G.raid.time.toFixed(1)});});G.on("healed",function(){if(G.raid)window.__heal.push({hp:Math.round(G.raid.player.hp),t:+G.raid.time.toFixed(1)});});window.__trace=[];setInterval(function(){var r=G.raid;if(r)window.__trace.push(r.time.toFixed(1)+"|"+r.player.hp.toFixed(0)+"|"+(r.player.using?"using":"")+"|"+r.player.bleed.toFixed(0)+"|"+r.actors.length);},500);})()');
    // 仅测试用：GOD=1 时机器人不会死（只用来把撤离成功 → 结算 → 物资回仓这条界面链路走完）
    if (process.env.GOD) await ev('setInterval(function(){var r=G.raid;if(r&&!r.over&&!r.player.dead)r.player.hp=Math.max(r.player.hp,100);},100)');
    const env = await ev('(function(){return {iw:innerWidth,ih:innerHeight,dpr:devicePixelRatio,coarse:matchMedia("(pointer: coarse)").matches,touchPts:navigator.maxTouchPoints,body:document.body.className,view:G.view};})()');
    note('环境 ' + W + 'x' + H + ' → ' + JSON.stringify(env));

    const L = { x: Math.round(W * 0.17), y: Math.round(H * 0.70) }, R = { x: Math.round(W * 0.78), y: Math.round(H * 0.70) };
    const STATE = '(function(){var r=G.raid;if(!r)return null;var p=r.player,h=r.hud(),w=r.weapons(p)[p.cur];return {x:+p.x.toFixed(2),y:+p.y.toFixed(2),hp:Math.round(p.hp),stam:Math.round(p.stam),time:Math.round(r.time),over:r.over,dead:p.dead,ammo:w?w.ammo:null,near:h.near?h.near.name:null,act:h.act?h.act.label:null,extract:h.extract?h.extract.name:null,extractT:h.extractT,kg:+r.carryKg().toFixed(1),bag:p.bag.items.length,looted:r.stats.looted,kills:r.stats.kills};})()';
    const NAV = function (tx, ty) {
      return '(function(){var r=G.raid,p=r.player,m=r.map,pa=m.findPath(p.x,p.y,' + tx + ',' + ty + ');if(!pa||!pa.length)return null;var t=pa[0];if(pa.length>1&&Math.hypot(pa[0].x-p.x,pa[0].y-p.y)<0.45)t=pa[1];' +
        'var th=null,bd=7.5;for(var i=0;i<r.actors.length;i++){var a=r.actors[i];if(a.isPlayer||a.dead)continue;var d=Math.hypot(a.x-p.x,a.y-p.y);if(d<bd&&m.los(p.x,p.y,a.x,a.y)){bd=d;th={x:a.x,y:a.y,d:d};}}' +
        'return {x:t.x,y:t.y,th:th};})()';
    };
    const stick = function (bx, by, dx, dy, mag, id) {
      let sx = dx - dy, sy = (dx + dy) / 2;
      const l = Math.hypot(sx, sy) || 1;
      sx = sx / l * mag; sy = sy / l * mag;
      return { x: bx + sx, y: by + sy, id: id };
    };
    // 朝目标走（遇敌就停下转身开火），直到满足停止条件
    const travel = async function (tx, ty, opts) {
      opts = opts || {};
      const t0 = Date.now(), maxMs = opts.maxMs || 90000;
      let left = false, right = false, healed = false;
      while (Date.now() - t0 < maxMs) {
        const s = await ev(STATE);
        if (!s || s.over || s.dead) break;
        if (opts.stopNear && s.near) break;
        if (opts.stopExtract && s.extract) break;
        if (Math.hypot(tx - s.x, ty - s.y) <= (opts.tol || 0.7)) break;
        const nav = await ev(NAV(tx, ty));
        if (!nav) { note('  找不到路'); break; }
        if (nav.th) {
          // 遇敌：站定，连点右半屏（自动瞄准最近的敌人开火）
          if (left || right) { await tEnd(); left = right = false; }
          if (s.ammo === 0) { await tap('#tbReload'); await sleep(2400); continue; }
          await tStart([{ x: R.x, y: R.y, id: 2 }]); await sleep(60); await tEnd();
          await sleep(260);
          continue;
        } else {
          if (right) { await tEnd(); left = right = false; }
          if (s.hp < 55 && !healed) { if (left || right) { await tEnd(); left = right = false; } healed = true; await tap('#qMed'); await sleep(4300); continue; }
          const p = stick(L.x, L.y, nav.x - s.x, nav.y - s.y, (opts.sprint !== false && s.stam > 35) ? 50 : 40, 1);
          if (!left) { await tStart([{ x: L.x, y: L.y, id: 1 }]); left = true; }
          await tMove([p]);
        }
        await sleep(110);
      }
      if (left || right) await tEnd();
      return ev(STATE);
    };

    // 挑沿途敌人最少的撤离点
    const pickExtract = function () {
      return ev('(function(){var r=G.raid,p=r.player,best=null;for(var i=0;i<r.map.extracts.length;i++){var e=r.map.extracts[i],pa=r.map.findPath(p.x,p.y,e.x,e.y);if(!pa)continue;var n=0,px=p.x,py=p.y;for(var k=0;k<pa.length;k++){for(var t=0;t<=1;t+=0.25){var x=px+(pa[k].x-px)*t,y=py+(pa[k].y-py)*t;for(var j=0;j<r.actors.length;j++){var a=r.actors[j];if(a.isPlayer||a.dead)continue;if(Math.hypot(a.x-x,a.y-y)<7)n++;}}px=pa[k].x;py=pa[k].y;}if(!best||n<best.n)best={x:e.x,y:e.y,name:e.name,d:Math.hypot(e.x-p.x,e.y-p.y),n:n};}return best;})()');
    };
    const RESULT = '(function(){var q=function(s){return document.querySelector(s).textContent;};return {title:q("#resTitle"),sub:q("#resSub"),stats:q("#resStats"),items:q("#resItems").trim().slice(0,300)};})()';
    const SMG_POS = '(function(){var p=G.profile(),it=null,i;for(i=0;i<p.stash.items.length;i++)if(p.stash.items[i].id==="w_smg")it=p.stash.items[i];if(!it)return null;var s=G.inv.size(it,it.rot),g=document.querySelector("#stGrid"),r=g.getBoundingClientRect(),c=(r.width-4)/p.stash.cols;return {x:r.left+2+(it.x+s.w/2)*c,y:r.top+2+(it.y+s.h/2)*c};})()';
    const NEAREST_BOX = '(function(){var r=G.raid,p=r.player,b=null,bd=1e9;for(var i=0;i<r.containers.length;i++){var c=r.containers[i];if(c.kind==="body"||c.kind==="drop")continue;var d=Math.hypot(c.x-p.x,c.y-p.y);if(d<bd){bd=d;b=c;}}return b?{x:b.x,y:b.y,name:b.name,kind:b.kind,d:bd,search:b.search,n:b.inv.items.length}:null;})()';
    const EDGE = '(function(){var r=G.raid,p=r.player,m=r.map,w=m.w,h=m.h,c=[];for(var ty=0;ty<h;ty++)for(var tx=0;tx<w;tx++){if(tx>0&&ty>0&&tx<w-1&&ty<h-1)continue;if(m.solid[ty*w+tx])continue;var d=Math.hypot(tx+0.5-p.x,ty+0.5-p.y);if(d<4)continue;c.push({x:tx+0.5,y:ty+0.5,d:d});}c.sort(function(a,b){return a.d-b.d;});for(var i=0;i<c.length&&i<15;i++){var pa=m.findPath(p.x,p.y,c[i].x,c[i].y);if(pa&&pa.length){c[i].len=pa.length;return c[i];}}return null;})()';

    // 装备上仓库里的冲锋枪 → 进图 → 走到撤离点 → 结算
    async function runExtract() {
      await tap('#scr-menu [data-act="stash"]');
      await waitFor('#scr-stash');
      const smg = await ev('(function(){var p=G.profile(),it=null,i;for(i=0;i<p.stash.items.length;i++)if(p.stash.items[i].id==="w_smg")it=p.stash.items[i];if(!it)return null;var s=G.inv.size(it,it.rot),g=document.querySelector("#stGrid"),r=g.getBoundingClientRect(),c=(r.width-4)/p.stash.cols;return {x:r.left+2+(it.x+s.w/2)*c,y:r.top+2+(it.y+s.h/2)*c};})()');
      if (!smg) throw new Error('仓库里没有冲锋枪');
      await tStart([{ x: smg.x, y: smg.y, id: 9 }]); await sleep(70); await tEnd(); await sleep(150);
      await waitFor('#itemmenu', 4000);
      await shot('30-stash-itemmenu');
      await tapText('装备', '#itemmenu');
      await sleep(250);
      note('装备后主武器 ' + await ev('G.profile().gear.primary.id'));
      await tap('#scr-stash [data-close="stash"]');
      await waitFor('#scr-menu');
      await tap('#scr-menu [data-act="raid"]');
      await waitFor('#hud');
      await sleep(400);
      const ex = await pickExtract();
      note('目标撤离点 ' + JSON.stringify(ex));
      const s = await travel(ex.x, ex.y, { stopExtract: true, maxMs: 200000, tol: 0.5 });
      note('到达撤离点 ' + JSON.stringify(s));
      await shot('31-extracting');
      await waitFor('#scr-result', 12000);
      await sleep(400);
      note('结算 ' + JSON.stringify(await ev(RESULT)));
      note('受伤记录 ' + JSON.stringify(await ev('window.__hurt')));
      note('治疗记录 ' + JSON.stringify(await ev('window.__heal')));
      note('血量采样 ' + (await ev('window.__trace')).join(' '));
      await shot('32-result');
      await tap('#scr-result [data-act="menu"]');
      await waitFor('#scr-menu');
      note('回基地 ' + await ev('document.querySelector("#me").textContent'));
      await shot('33-menu-after');
    }

    if (SCEN === 'smoke') {
      await shot('smoke-menu');
      note('主菜单截图完成');
    } else if (SCEN === 'full') {
      await runFull();
    } else if (SCEN === 'extract') {
      await runExtract();
    } else if (SCEN === 'abandon') {
      await runAbandon();
    } else if (SCEN === 'desk') {
      await runDesk();
    }
  // ———————————————————— 场景 ————————————————————
  async function runFull() {

    // 1. 菜单 → 仓库
    await shot('01-menu');
    await tap('#scr-menu [data-act="stash"]');
    await waitFor('#scr-stash');
    await sleep(200);
    note('仓库面板 ' + JSON.stringify(await layout('#scr-stash .sheet')));
    await shot('02-stash');
    await tap('#scr-stash [data-close="stash"]');
    await waitFor('#scr-menu');
    // 2. 操作说明
    await tap('#scr-menu [data-act="help"]');
    await waitFor('#scr-help');
    await shot('03-help');
    await tap('#scr-help [data-act="helpback"]');
    await waitFor('#scr-menu');
    // 3. 进图
    await tap('#scr-menu [data-act="raid"]');
    await waitFor('#hud');
    await sleep(500);
    const s0 = await ev(STATE);
    note('进图 ' + JSON.stringify(s0) + ' body=' + (await ev('document.body.className')));
    await shot('04-raid');
    // 4. 左摇杆移动
    await tStart([{ x: L.x, y: L.y, id: 1 }]); await tMove([{ x: L.x, y: L.y - 40, id: 1 }]);
    await sleep(1500);
    const s1 = await ev(STATE);
    await tEnd();
    note('左摇杆上推 1.5 秒：移动了 ' + Math.hypot(s1.x - s0.x, s1.y - s0.y).toFixed(2) + ' 格');
    // 5. 推到外圈冲刺
    await tStart([{ x: L.x, y: L.y, id: 1 }]); await tMove([{ x: L.x, y: L.y - 50, id: 1 }]);
    await sleep(1300);
    const s2 = await ev(STATE);
    await tEnd();
    note('左摇杆推到外圈 1.3 秒：体力 ' + s1.stam + ' → ' + s2.stam);
    // 6. 右摇杆瞄准开火
    await tStart([{ x: R.x, y: R.y, id: 2 }]); await tMove([{ x: R.x + 45, y: R.y, id: 2 }]);
    await sleep(900);
    const s3 = await ev(STATE);
    await tEnd();
    note('右摇杆右推 0.9 秒：弹药 ' + s2.ammo + ' → ' + s3.ammo);
    await shot('05-after-fire');
    // 7. 走到最近的容器并搜索
    const box = await ev('(function(){var r=G.raid,p=r.player,b=null,bd=1e9;for(var i=0;i<r.containers.length;i++){var c=r.containers[i];if(c.kind==="body"||c.kind==="drop")continue;var d=Math.hypot(c.x-p.x,c.y-p.y);if(d<bd){bd=d;b=c;}}return b?{x:b.x,y:b.y,name:b.name,kind:b.kind,d:bd,search:b.search,n:b.inv.items.length}:null;})()');
    note('最近容器 ' + JSON.stringify(box));
    let s4 = await travel(box.x, box.y, { stopNear: true, maxMs: 60000 });
    note('到达容器旁 ' + JSON.stringify(s4));
    await sleep(250);
    await shot('06-near');
    if (s4 && s4.near && !s4.over) {
      await tap('#tbInteract');
      await waitFor('#scr-inv', 12000);
      await sleep(250);
      note('背包面板 ' + JSON.stringify(await layout('#scr-inv .sheet')));
      await shot('07-loot');
      const first = await center('#invLoot .it');
      if (first) {
        await tStart([{ x: first.x, y: first.y, id: 9 }]); await sleep(70); await tEnd();
        await waitFor('#itemmenu', 4000);
        await sleep(200);
        await shot('08-itemmenu');
        await tapText('拿取', '#itemmenu');
        await sleep(250);
      }
      const s5 = await ev(STATE);
      note('拿取后 ' + JSON.stringify(s5));
      await shot('09-after-take');
      await tap('#scr-inv [data-close="inv"]');
      await sleep(300);
    }
    // 8. 走到最近的撤离点
    if (s4 && !s4.over && !s4.dead) {
      const ex = await ev('(function(){var r=G.raid,p=r.player,best=null;for(var i=0;i<r.map.extracts.length;i++){var e=r.map.extracts[i],pa=r.map.findPath(p.x,p.y,e.x,e.y);if(!pa)continue;var n=0,px=p.x,py=p.y;for(var k=0;k<pa.length;k++){for(var t=0;t<=1;t+=0.25){var x=px+(pa[k].x-px)*t,y=py+(pa[k].y-py)*t;for(var j=0;j<r.actors.length;j++){var a=r.actors[j];if(a.isPlayer||a.dead)continue;if(Math.hypot(a.x-x,a.y-y)<7)n++;}}px=pa[k].x;py=pa[k].y;}if(!best||n<best.n)best={x:e.x,y:e.y,name:e.name,d:Math.hypot(e.x-p.x,e.y-p.y),n:n};}return best;})()');
      note('最近撤离点 ' + JSON.stringify(ex));
      const s6 = await travel(ex.x, ex.y, { stopExtract: true, maxMs: 150000, tol: 0.5 });
      note('进入撤离点 ' + JSON.stringify(s6));
      await shot('10-extracting');
      await waitFor('#scr-result', 12000);
      await sleep(400);
      note('结算 ' + JSON.stringify(await ev('(function(){var q=function(s){return document.querySelector(s).textContent;};return {title:q("#resTitle"),sub:q("#resSub"),stats:q("#resStats"),items:q("#resItems").trim().slice(0,200)};})()')));
      await shot('11-result');
      await tap('#scr-result [data-act="menu"]');
      await waitFor('#scr-menu');
      await sleep(300);
      note('回基地 ' + await ev('document.querySelector("#me").textContent'));
      await shot('12-menu-after');
    } else {
      note('没走到容器就结束了');
      await waitFor('#scr-result', 5000).catch(function () {});
      await shot('11-result');
    }
  }

  async function runAbandon() {
    await tap('#scr-menu [data-act="raid"]');
    await waitFor('#hud');
    await sleep(400);
    await tap('#btnPause');
    await waitFor('#scr-pause');
    await shot('20-pause');
    await tap('#btnAbandon');
    await sleep(200);
    await shot('21-abandon-armed');
    await tap('#btnAbandon');
    await waitFor('#scr-result', 6000);
    await sleep(300);
    note('结算 ' + JSON.stringify(await ev('(function(){var q=function(s){return document.querySelector(s).textContent;};return {title:q("#resTitle"),sub:q("#resSub"),stats:q("#resStats")};})()')));
    await shot('22-result-mia');
  }

  // 桌面键鼠：仓库布局 → 进图 → 移动/冲刺/瞄准开火/换弹/切枪/背包/暂停 → 搜刮 → 地图边缘 → 放弃战局
  async function runDesk() {
    const WNAME = '(function(){var r=G.raid,p=r.player,w=r.weapons(p)[p.cur];return w?G.items[w.id].name:"空手";})()';
    const sect = function (root) {
      return '(function(){var o=[],ss=document.querySelectorAll(' + JSON.stringify(root + ' .cols > section') + ');for(var i=0;i<ss.length;i++){var e=ss[i],r=e.getBoundingClientRect();o.push({w:Math.round(r.width),h:Math.round(r.height),sh:e.scrollHeight,ch:e.clientHeight,sw:e.scrollWidth,cw:e.clientWidth});}return o;})()';
    };
    // 1. 菜单 → 仓库：量布局，把冲锋枪装到主武器栏
    await shot('40-desk-menu');
    await mClick('#scr-menu [data-act="stash"]');
    await waitFor('#scr-stash');
    await sleep(250);
    note('仓库面板 ' + JSON.stringify(await layout('#scr-stash .sheet')));
    note('仓库各栏 ' + JSON.stringify(await ev(sect('#scr-stash'))));
    await shot('41-desk-stash');
    const smg = await ev(SMG_POS);
    if (!smg) throw new Error('仓库里没有冲锋枪');
    await mMove(smg.x, smg.y); await sleep(60); await mDown(); await sleep(70); await mUp(); await sleep(200);
    await waitFor('#itemmenu', 4000);
    await shot('41b-desk-itemmenu');
    await mClickText('装备', '#itemmenu');
    await sleep(250);
    note('装备后主武器 ' + await ev('G.profile().gear.primary.id'));
    await mClick('#scr-stash [data-close="stash"]');
    await waitFor('#scr-menu');
    // 2. 进图
    await mClick('#scr-menu [data-act="raid"]');
    await waitFor('#hud');
    await sleep(500);
    const s0 = await ev(STATE);
    note('进图 ' + JSON.stringify(s0) + ' body=' + (await ev('document.body.className')));
    await shot('42-desk-raid');
    // 3. 按住 W
    await keyDown('KeyW'); await sleep(1500);
    const s1 = await ev(STATE);
    await keyUp('KeyW');
    note('按住 W 1.5 秒：移动了 ' + Math.hypot(s1.x - s0.x, s1.y - s0.y).toFixed(2) + ' 格，体力 ' + s0.stam + ' → ' + s1.stam);
    // 4. 按住 Shift + D 冲刺
    await keyDown('ShiftLeft'); await keyDown('KeyD'); await sleep(1300);
    const s2 = await ev(STATE);
    await keyUp('KeyD'); await keyUp('ShiftLeft');
    note('按住 Shift+D 1.3 秒：移动了 ' + Math.hypot(s2.x - s1.x, s2.y - s1.y).toFixed(2) + ' 格，体力 ' + s1.stam + ' → ' + s2.stam);
    // 5. 鼠标瞄准 + 按住左键开火
    await mMove(W * 0.72, H * 0.5); await sleep(150);
    const a0 = await ev('G.raid.player.ang');
    await mDown(); await sleep(700);
    const s3 = await ev(STATE);
    await mUp();
    const a1 = await ev('G.raid.player.ang');
    note('鼠标移到右侧按住左键 0.7 秒：朝向 ' + a0.toFixed(2) + ' → ' + a1.toFixed(2) + '，弹药 ' + s2.ammo + ' → ' + s3.ammo);
    await shot('43-desk-fire');
    // 6. R 换弹
    await keyTap('KeyR');
    for (let i = 0; i < 40; i++) { await sleep(150); if ((await ev(STATE)).ammo >= (await ev('G.raid.hud().mag'))) break; }
    note('按 R 换弹后弹药 ' + (await ev(STATE)).ammo);
    // 7. Q 切枪
    const w0 = await ev(WNAME); await keyTap('KeyQ'); await sleep(350);
    const w1 = await ev(WNAME); await keyTap('KeyQ'); await sleep(350);
    const w2 = await ev(WNAME);
    note('按 Q 切枪：' + w0 + ' → ' + w1 + ' → ' + w2);
    // 8. Tab 背包
    await keyTap('Tab'); await waitFor('#scr-inv'); await sleep(250);
    note('背包面板 ' + JSON.stringify(await layout('#scr-inv .sheet')));
    note('背包各栏 ' + JSON.stringify(await ev(sect('#scr-inv'))));
    await shot('44-desk-inv');
    await keyTap('Tab'); await sleep(300);
    note('再按 Tab：背包面板可见=' + (await vis('#scr-inv')));
    // 9. Esc 暂停 → 继续
    await keyTap('Escape'); await waitFor('#scr-pause'); await sleep(150);
    await shot('45-desk-pause');
    await mClick('#scr-pause [data-act="resume"]'); await sleep(300);
    note('Esc 暂停后点继续：暂停面板可见=' + (await vis('#scr-pause')));
    // 10. 走到最近的容器，按 E 搜索
    const box = await ev(NEAREST_BOX);
    note('最近容器 ' + JSON.stringify(box));
    const s4 = await travelKeys(box.x, box.y, { stopNear: true, maxMs: 90000 });
    note('到达容器旁 ' + JSON.stringify(s4));
    await sleep(250);
    if (s4 && s4.near && !s4.over) {
      await keyTap('KeyE');
      await waitFor('#scr-inv', 12000);
      await sleep(250);
      note('搜索面板 ' + JSON.stringify(await layout('#scr-inv .sheet')));
      await shot('46-desk-loot');
      const first = await center('#invLoot .it');
      if (first) {
        await mMove(first.x, first.y); await sleep(60); await mDown(); await sleep(70); await mUp(); await sleep(200);
        await waitFor('#itemmenu', 4000);
        await mClickText('拿取', '#itemmenu');
        await sleep(250);
      }
      note('拿取后 ' + JSON.stringify(await ev(STATE)));
      await keyTap('Tab'); await sleep(300);
    }
    // 11. 走到最近的地图边缘
    if (s4 && !s4.over && !s4.dead) {
      const edge = await ev(EDGE);
      note('目标边缘格 ' + JSON.stringify(edge));
      const s6 = await travelKeys(edge.x, edge.y, { maxMs: 150000, tol: 0.8 });
      note('到达边缘 ' + JSON.stringify(s6));
      await sleep(300);
      await shot('47-desk-edge');
      // 12. Esc → 放弃战局（点两次确认）
      if (s6 && !s6.over) {
        await keyTap('Escape'); await waitFor('#scr-pause'); await sleep(150);
        await mClick('#btnAbandon'); await sleep(250);
        await shot('48-desk-abandon-armed');
        await mClick('#btnAbandon');
        await waitFor('#scr-result', 6000);
        await sleep(300);
        note('结算 ' + JSON.stringify(await ev(RESULT)));
        await shot('49-desk-result');
        await mClick('#scr-result [data-act="menu"]');
        await waitFor('#scr-menu');
        note('回基地 ' + await ev('document.querySelector("#me").textContent'));
      }
    }
  }
    note('页面报错 ' + cdp.errors.length + ' 条' + (cdp.errors.length ? '：' + cdp.errors.join(' | ') : ''));
  } finally {
    if (cdp) { try { await cdp.send('Browser.close'); } catch (e) { /* 已退出 */ } }
    edge.kill();
    spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
  }
}

main().then(function () { process.exit(0); }, function (e) { console.error('失败：' + (e && e.stack ? e.stack : e)); process.exit(1); });
