/* 像素撤离 · raid —— 一局战局的全部逻辑：移动、体力、射击、AI、搜刮、撤离、结算 */
(function (root) {
  'use strict';
  const G = root.G, U = G.util, Inv = G.inv;

  G.addXp = function (pr, xp) {
    pr.xp += xp;
    let up = 0;
    while (pr.xp >= G.xpFor(pr.level)) { pr.xp -= G.xpFor(pr.level); pr.level++; up++; }
    return up;
  };

  function Raid(profile, mapDef, seed) {
    this.profile = profile; this.def = mapDef; this.seed = seed;
    this.rnd = U.rng((seed ^ 0x5bd1e995) >>> 0);
    this.map = G.genMap(mapDef, seed);
    this.time = mapDef.time; this.elapsed = 0;
    this.over = null;
    this.actors = []; this.containers = []; this.tracers = []; this.fx = [];
    this.cam = { x: this.map.spawn.x, y: this.map.spawn.y };
    this.shake = 0; this.visT = 0; this.pathBudget = 2; this.stepT = 0;
    this.stats = { kills: 0, shots: 0, hits: 0, looted: 0, value: 0 };
    this.xp = 0;
    this.lootOpen = null; this.near = null;
    this.extractAt = null; this.extractT = 0;
    this._build();
  }
  const P = Raid.prototype;

  P._build = function () {
    const m = this.map, pr = this.profile;
    for (let i = 0; i < m.loot.length; i++) {
      const l = m.loot[i];
      this.addContainer(l.kind, l.tx + 0.5, l.ty + 0.5, G.rollLoot(l.kind, this.rnd), null);
    }
    const p = this.player = {
      isPlayer: true, team: 0, who: 'player', def: null, ai: null,
      x: m.spawn.x, y: m.spawn.y, r: G.P.r, ang: Math.PI * 0.75, moving: false, sprinting: false, speedNow: 0, anim: 0,
      hp: G.P.hp, maxHp: G.P.hp, stam: G.P.stam, maxStam: G.P.stam, stamDelay: 0, winded: false, bleed: 0,
      gear: U.clone(pr.gear), pockets: U.clone(pr.pockets), secure: U.clone(pr.secure), bag: null,
      cur: (pr.gear.primary || !pr.gear.secondary) ? 0 : 1, fireCd: 0, semiCd: 0, bloom: 0, reloading: null, using: null, searching: null,
      dead: false, seen: true, vis: 1, hurtT: 0
    };
    const bp = p.gear.backpack;
    p.bag = bp ? Inv.make(G.items[bp.id].grid[0], G.items[bp.id].grid[1]) : Inv.make(0, 0);
    this.actors.push(p);
    for (let i = 0; i < m.enemies.length; i++) this.actors.push(this.makeEnemy(m.enemies[i]));
  };

  P.makeEnemy = function (e) {
    const def = G.enemies[e.type], r = this.rnd;
    const wid = G.pickWeighted(def.weapons, r), wd = G.items[wid];
    return {
      isPlayer: false, team: 1, who: e.type === 'guard' ? 'guard' : 'scav' + r.int(0, 2), def: def,
      x: e.x, y: e.y, r: G.P.r, ang: r.range(0, U.TAU), moving: false, sprinting: false, speedNow: 0, anim: 0,
      hp: def.hp, maxHp: def.hp, bleed: 0, armor: def.armor,
      w: { id: wid, ammo: wd.mag }, cur: 0, fireCd: 0, bloom: 0, reloading: null, dead: false, seen: false, vis: 0, hurtT: 0,
      ai: {
        state: 'patrol', homeX: e.x, homeY: e.y, aware: 0, sees: false, lastX: e.x, lastY: e.y, lostT: 0,
        path: null, waitT: r.range(0.5, 3), burst: 0, burstCd: r.range(0.2, 0.8), strafe: 0, strafeT: 0,
        penalty: 0, repathT: 0, stuckT: 0
      }
    };
  };

  P.addContainer = function (kind, x, y, items, who) {
    const cd = G.containers[kind];
    const c = {
      kind: kind, name: cd.name, x: x, y: y, inv: Inv.make(cd.grid[0], cd.grid[1]),
      opened: false, seen: false, vis: false, who: who || null, search: cd.search,
      solid: kind !== 'body' && kind !== 'drop', total: 0, revDur: 0.6, revT: 0, counted: false
    };
    const open = kind === 'drop';                 // 丢弃的包裹本来就是敞着的
    for (let i = 0; i < items.length; i++) { items[i].hidden = !open; Inv.add(c.inv, items[i]); }
    c.total = c.inv.items.length;
    c.revDur = c.total > 0 ? U.clamp(c.search / c.total, 0.4, 1.2) : 0;   // 每翻出一件要多久
    c.opened = open;
    this.containers.push(c);
    return c;
  };
  // 还有几件没翻出来
  P.unrevealed = function (c) {
    let n = 0;
    for (let i = 0; i < c.inv.items.length; i++) if (c.inv.items[i].hidden) n++;
    return n;
  };
  // 翻出下一件：便宜的先出，最值钱的留到最后
  P.revealOne = function (c) {
    let best = null;
    for (let i = 0; i < c.inv.items.length; i++) {
      const it = c.inv.items[i];
      if (it.hidden && (!best || G.itemValue(it) < G.itemValue(best))) best = it;
    }
    if (!best) return false;
    best.hidden = false; best.fresh = true;
    G.emit('reveal', best, c);
    return true;
  };

  // ———————————————————— 主循环 ————————————————————
  P.update = function (dt) {
    if (this.over) return;
    const p = this.player;
    this.elapsed += dt; this.time -= dt;
    this.pathBudget = 2;
    this.updatePlayer(dt);
    if (this.over) return;
    for (let i = 0; i < this.actors.length; i++) if (!this.actors[i].isPlayer) this.updateAI(this.actors[i], dt);
    this.updateFx(dt);
    const k = 1 - Math.exp(-dt * 6);
    this.cam.x += (p.x + Math.cos(p.ang) * 0.6 - this.cam.x) * k;
    this.cam.y += (p.y + Math.sin(p.ang) * 0.6 - this.cam.y) * k;
    this.shake = Math.max(0, this.shake - dt * 14);
    // 容器可见性（决定是否显示闪光提示）
    this.visT -= dt;
    if (this.visT <= 0) {
      this.visT = 0.25;
      for (let i = 0; i < this.containers.length; i++) {
        const c = this.containers[i], d = Math.hypot(c.x - p.x, c.y - p.y);
        if (d > 15) { c.vis = false; continue; }
        const q = Math.max(0, (d - 0.8) / d);
        c.vis = d < 2.5 || this.map.los(p.x, p.y, p.x + (c.x - p.x) * q, p.y + (c.y - p.y) * q);
        if (c.vis) c.seen = true;
      }
    }
    // 撤离：站进撤离点 5 秒
    let zone = null;
    if (!p.dead) for (let i = 0; i < this.map.extracts.length; i++) {
      const e = this.map.extracts[i];
      if (Math.hypot(e.x - p.x, e.y - p.y) < e.r) zone = e;
    }
    if (zone) {
      if (this.extractAt !== zone) { this.extractAt = zone; this.extractT = 0; G.emit('extractStart', zone); }
      this.extractT += dt;
      if (this.extractT >= 5) { this.finish('extracted', zone.name); return; }
    } else if (this.extractAt) { this.extractAt = null; this.extractT = 0; }
    if (this.time <= 0) this.finish('mia');
  };

  // ———————————————————— 玩家 ————————————————————
  P.weapons = function (a) { return a.isPlayer ? [a.gear.primary, a.gear.secondary] : [a.w]; };
  P.carryKg = function () {
    const p = this.player;
    return G.gearKg(p.gear) + Inv.kg(p.pockets) + Inv.kg(p.bag) + Inv.kg(p.secure);
  };
  P.reserve = function (ammoId) { const p = this.player; return Inv.count(p.pockets, ammoId) + Inv.count(p.bag, ammoId); };
  P.move = function (a, dx, dy) {
    const m = this.map;
    if (!m.collides(a.x + dx, a.y, a.r)) a.x += dx;
    if (!m.collides(a.x, a.y + dy, a.r)) a.y += dy;
  };

  P.updatePlayer = function (dt) {
    const p = this.player, inp = G.input, C = G.P;
    if (p.dead) return;
    p.fireCd = Math.max(0, p.fireCd - dt);
    p.semiCd = Math.max(0, p.semiCd - dt);
    p.bloom = Math.max(0, p.bloom - dt * 0.8);
    p.hurtT = Math.max(0, p.hurtT - dt);
    if (p.bleed > 0) {
      p.bleed -= dt;
      this.damage(p, 1.6 * dt, null, null, p.x, p.y, true);
      if (p.dead) return;
    }
    const ws = this.weapons(p), w = ws[p.cur], wd = w ? G.items[w.id] : null;
    const kg = this.carryKg(), over = U.clamp((kg - C.softKg) / (C.hardKg - C.softKg), 0, 1);

    // —— 进行中的动作
    if (p.searching) {
      const c = p.searching.c;
      if (Math.hypot(inp.mx, inp.my) > 0.25 || inp.fire) this.cancelSearch();
      else {
        c.revT += dt;
        if (c.revT >= c.revDur) {
          c.revT = 0;
          if (!this.revealOne(c) || this.unrevealed(c) === 0) {   // 最后一件也翻出来了
            p.searching = null;
            if (!c.counted) { c.counted = true; this.stats.looted++; }
            G.emit('searchDone', c);
          }
        }
      }
    }
    if (p.using) {
      const u = p.using;
      u.t += dt;
      if (u.t >= u.dur) { this.applyMed(u); p.using = null; }
    }
    if (p.reloading) {
      const r = p.reloading;
      r.t += dt;
      if (r.t >= r.dur) { p.reloading = null; this.finishReload(r); }
    }
    if (inp.reload) this.reload();
    if (inp.swap) this.swap();
    if (inp.interact) this.interact();
    if (inp.bandage) this.quickMed('bandage');
    if (inp.medkit) this.quickMed('medkit');

    // —— 移动与体力
    const mag = Math.min(1, Math.hypot(inp.mx, inp.my));
    const wantSprint = inp.sprint && mag > 0.5 && !p.winded && over < 0.75 && !p.using && !p.searching;
    let sp = (wantSprint ? C.sprint : C.walk) * (1 - over * 0.5) * Math.max(0.6, mag);
    if (p.using) sp *= 0.35;
    if (p.searching) sp = 0;
    const ox = p.x, oy = p.y;
    if (mag > 0.05 && sp > 0) this.move(p, inp.mx / mag * sp * dt, inp.my / mag * sp * dt);
    const moved = Math.hypot(p.x - ox, p.y - oy);
    p.moving = moved > 0.0005; p.sprinting = wantSprint && p.moving; p.speedNow = moved / dt;
    if (p.moving) p.anim += moved * 2.4;
    if (p.sprinting) {
      p.stam -= C.stamDrain * (1 + over) * dt; p.stamDelay = 0.9;
      if (p.stam <= 0) { p.stam = 0; p.winded = true; }
      this.stepT -= dt;
      if (this.stepT <= 0) { this.stepT = 0.4; this.noise(p.x, p.y, 4.5); G.emit('step', p); }
    } else {
      p.stamDelay -= dt;
      if (p.stamDelay <= 0) p.stam = Math.min(p.maxStam, p.stam + C.stamRegen * dt);
      if (p.winded && p.stam > 30) p.winded = false;
    }

    // —— 瞄准
    if (!inp.touch) {
      const v = G.view, cx = G.iso.sx(this.cam.x, this.cam.y), cy = G.iso.sy(this.cam.x, this.cam.y);
      const sx = inp.mouseX - v.w / 2 + cx, sy = inp.mouseY - v.h / 2 + cy;
      const wx = G.iso.wx(sx, sy), wy = G.iso.wy(sx, sy);
      if (Math.hypot(wx - p.x, wy - p.y) > 0.25) p.ang = Math.atan2(wy - p.y, wx - p.x);
    } else if (inp.aim) {
      p.ang = this.assist(Math.atan2(inp.ay, inp.ax), wd ? wd.range : 10, 0.38);
    } else if (inp.fireDir) {
      p.ang = this.assist(Math.atan2(inp.fireDir.y, inp.fireDir.x), wd ? wd.range : 10, 0.3);
    } else if (inp.fire) {
      const t = this.autoTarget(wd ? wd.range : 10);
      if (t) p.ang = Math.atan2(t.y - p.y, t.x - p.x);
    }
    // —— 开火
    if (inp.fire && w && !p.reloading && !p.using && !p.searching) {
      if (w.ammo <= 0) { if (inp.fireEdge) { G.emit('dry'); this.reload(); } }
      else if (p.fireCd <= 0 && (wd.auto || inp.fireEdge || p.semiCd <= 0)) {
        this.shoot(p, w, wd, p.ang);
        if (!wd.auto) p.semiCd = 0.3;
      }
    }
    this.near = this.findNear();
    if (this.lootOpen && Math.hypot(this.lootOpen.x - p.x, this.lootOpen.y - p.y) > 2.4) { this.lootOpen = null; G.ui.closeLoot(); }
  };

  P.assist = function (ang, range, cone) {
    const p = this.player;
    let best = null, bd = cone;
    for (let i = 0; i < this.actors.length; i++) {
      const o = this.actors[i];
      if (o.isPlayer || o.dead || !o.seen) continue;
      if (Math.hypot(o.x - p.x, o.y - p.y) > range + 1.5) continue;
      const diff = Math.abs(U.angDiff(ang, Math.atan2(o.y - p.y, o.x - p.x)));
      if (diff < bd) { bd = diff; best = o; }
    }
    return best ? Math.atan2(best.y - p.y, best.x - p.x) : ang;
  };
  P.autoTarget = function (range) {
    const p = this.player;
    let best = null, bd = range + 1;
    for (let i = 0; i < this.actors.length; i++) {
      const o = this.actors[i];
      if (o.isPlayer || o.dead || !o.seen) continue;
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  };

  // ———————————————————— 射击与伤害 ————————————————————
  P.ray = function (x, y, ang, range, self) {
    const dx = Math.cos(ang), dy = Math.sin(ang), m = this.map;
    let best = range, hit = null, wall = false;
    for (let i = 0; i < this.actors.length; i++) {
      const o = this.actors[i];
      if (o === self || o.dead || o.team === self.team) continue;
      const px = o.x - x, py = o.y - y, t = px * dx + py * dy;
      if (t < 0 || t > best) continue;
      if (Math.abs(px * dy - py * dx) < o.r + 0.06) { best = t; hit = o; }
    }
    for (let t = 0.25; t < best; t += 0.1) {
      if (m.sightAt(x + dx * t, y + dy * t)) { best = t; hit = null; wall = true; break; }
    }
    return { x: x + dx * best, y: y + dy * best, actor: hit, wall: wall };
  };

  P.shoot = function (a, w, wd, ang) {
    w.ammo--;
    a.fireCd = 60 / wd.rpm;
    const sp = wd.spread * (1 + a.bloom) * (a.moving ? 1.5 : 1), n = wd.pellets || 1, q = G.art.gun(ang, wd.len);
    for (let i = 0; i < n; i++) {
      const res = this.ray(a.x, a.y, ang + U.gauss(this.rnd) * sp, wd.range, a);
      this.tracers.push({ x0: a.x, y0: a.y, x1: res.x, y1: res.y, mx: q.mx, my: q.my, t: 0, life: 0.07, own: a.isPlayer });
      if (res.actor) this.damage(res.actor, wd.dmg * (0.85 + this.rnd() * 0.3), a, wd, res.x, res.y);
      else if (res.wall) this.spark(res.x, res.y, '#e8d9a0', 3);
    }
    a.bloom = Math.min(1.5, a.bloom + (wd.auto ? 0.12 : 0.25));
    this.fx.push({ flash: true, x: a.x, y: a.y, mx: q.mx, my: q.my, t: 0, life: 0.05 });
    if (a.isPlayer) {
      this.stats.shots++;
      this.shake = Math.min(4, this.shake + (wd.id === 'w_shotgun' ? 2.5 : 0.8));
      this.noise(a.x, a.y, wd.noise);
    }
    G.emit('shot', a, wd);
  };

  P.spark = function (x, y, col, n) {
    const r = this.rnd;
    for (let i = 0; i < n; i++) this.fx.push({ x: x, y: y, z: 8 + r() * 4, vx: r.range(-2, 2), vy: r.range(-2, 2), vz: r.range(10, 45), g: 170, t: 0, life: r.range(0.15, 0.35), col: col });
  };

  P.damage = function (t, dmg, src, wd, hx, hy, silent) {
    if (t.dead) return;
    if (t.isPlayer && src && !src.isPlayer) dmg *= G.P.enemyDmg;
    if (!silent) {
      const head = this.rnd() < 0.1;
      if (head) dmg *= 1.8;
      if (t.isPlayer) {
        const gh = t.gear.helmet, ga = t.gear.armor;
        if (head && gh && gh.dur > 0) { dmg *= 1 - G.items[gh.id].reduc; gh.dur = Math.max(0, gh.dur - 6); }
        else if (!head && ga && ga.dur > 0) { dmg *= 1 - G.items[ga.id].reduc; ga.dur = Math.max(0, ga.dur - dmg * 0.4); }
      } else if (t.armor) dmg *= 1 - t.armor;
      if (!head && this.rnd() < 0.22) t.bleed = Math.max(t.bleed, 8);
      this.spark(hx, hy, '#b3202a', head ? 7 : 4);
    }
    t.hp -= dmg; t.hurtT = 0.25;
    if (t.isPlayer) {
      if (!silent) { this.shake = Math.min(6, this.shake + 3); G.emit('hurt', dmg, src); }
      if (t.searching) this.cancelSearch();
      if (t.hp <= 0) { t.hp = 0; t.dead = true; this.finish('dead'); }
    } else {
      if (!silent) {
        G.emit('enemyHit', t);
        if (src && src.isPlayer) {
          this.stats.hits++;
          t.ai.aware = 2; t.ai.lastX = src.x; t.ai.lastY = src.y;
          if (t.ai.state !== 'combat') this.engage(t, src);
        }
      }
      if (t.hp <= 0) this.kill(t, src);
    }
  };

  P.kill = function (t, src) {
    if (t.dead) return;
    t.dead = true; t.hp = 0;
    const items = [], r = this.rnd;
    if (t.w) {
      const w = G.item(t.w.id), ad = G.items[w.id];
      w.ammo = t.w.ammo; items.push(w);
      items.push(G.item(ad.ammo, r.int(4, Math.max(5, Math.round(ad.mag * 0.6)))));
    }
    if (t.def.armor > 0 && r() < 0.5) {
      const ar = G.item('armor_light');
      ar.dur = Math.round(G.items.armor_light.dur * r.range(0.3, 0.8));
      items.push(ar);
    }
    const extra = G.rollLoot('body', r);
    for (let i = 0; i < extra.length; i++) items.push(extra[i]);
    this.addContainer('body', t.x, t.y, items, t.who);
    if (src && src.isPlayer) { this.stats.kills++; this.xp += t.def.xp; G.emit('kill', t); }
  };

  // 枪声 / 脚步声：惊动范围内还没进入战斗的敌人
  P.noise = function (x, y, radius) {
    const r = this.rnd;
    for (let i = 0; i < this.actors.length; i++) {
      const o = this.actors[i];
      if (o.isPlayer || o.dead || o.ai.state === 'combat') continue;
      if (Math.hypot(o.x - x, o.y - y) > radius) continue;
      o.ai.lastX = x + r.range(-1.5, 1.5); o.ai.lastY = y + r.range(-1.5, 1.5);
      o.ai.state = 'alert'; o.ai.path = null; o.ai.waitT = 0;
      o.ai.aware = Math.max(o.ai.aware, 0.35);
    }
  };

  // ———————————————————— 敌人 AI ————————————————————
  P.engage = function (a, target) {
    const ai = a.ai, r = this.rnd;
    ai.state = 'combat'; ai.path = null; ai.lostT = 0; ai.lastX = target.x; ai.lastY = target.y;
    ai.penalty = 1.5; ai.burst = 0; ai.burstCd = r.range(0.25, 0.6);
    G.emit('spotted', a);
    for (let i = 0; i < this.actors.length; i++) {       // 喊附近同伴
      const o = this.actors[i];
      if (o === a || o.isPlayer || o.dead || o.ai.state === 'combat') continue;
      if (Math.hypot(o.x - a.x, o.y - a.y) > 7) continue;
      o.ai.state = 'alert'; o.ai.path = null; o.ai.waitT = 0;
      o.ai.lastX = target.x; o.ai.lastY = target.y;
      o.ai.aware = Math.max(o.ai.aware, 0.5);
    }
  };

  P.goTo = function (a, x, y, speed, dt) {
    const ai = a.ai;
    if (ai.repathT > 0 && ai.path && ai.path.length) { if (speed > 0) this.follow(a, speed, dt); return; }
    if (this.pathBudget <= 0) return;
    this.pathBudget--;
    ai.path = this.map.findPath(a.x, a.y, x, y);
    ai.repathT = 0.5 + this.rnd() * 0.4;
    if (ai.path && speed > 0) this.follow(a, speed, dt);
  };
  P.follow = function (a, speed, dt) {
    const ai = a.ai;
    if (!ai.path || !ai.path.length) return false;
    const n = ai.path[0], dx = n.x - a.x, dy = n.y - a.y, d = Math.hypot(dx, dy);
    if (d < 0.12) { ai.path.shift(); return ai.path.length > 0; }
    const s = Math.min(d, speed * dt);
    this.move(a, dx / d * s, dy / d * s);
    if (ai.state !== 'combat') a.ang = U.turnTo(a.ang, Math.atan2(dy, dx), dt * 6);
    return true;
  };
  P.aiFire = function (a, wd, toP, d, p) {
    if (a.w.ammo <= 0) { a.w.ammo = wd.mag; a.fireCd = wd.reload; G.emit('reload', a); return; }
    const sigma = a.def.acc * (1 + p.speedNow * 0.3) * Math.sqrt(Math.max(1, d) / 6) * (1 + a.ai.penalty);
    this.shoot(a, a.w, wd, toP + U.gauss(this.rnd) * sigma);
  };

  P.updateAI = function (a, dt) {
    if (a.dead) return;
    const ai = a.ai, p = this.player, def = a.def, m = this.map, r = this.rnd;
    a.fireCd = Math.max(0, a.fireCd - dt);
    a.bloom = Math.max(0, a.bloom - dt * 0.8);
    a.hurtT = Math.max(0, a.hurtT - dt);
    ai.repathT = Math.max(0, ai.repathT - dt);
    if (a.bleed > 0) { a.bleed -= dt; a.hp -= 1.6 * dt; if (a.hp <= 0) { this.kill(a, null); return; } }
    const dx = p.x - a.x, dy = p.y - a.y, d = Math.hypot(dx, dy) || 0.001, toP = Math.atan2(dy, dx);
    const wd = G.items[a.w.id];
    const los = d < def.view + 6 && m.los(a.x, a.y, p.x, p.y);
    const sees = !p.dead && d < def.view && los && (d < 1.5 || Math.abs(U.angDiff(a.ang, toP)) < def.fov / 2);
    ai.sees = sees;
    a.seen = los && d < 16;                         // 玩家此刻看不看得见它
    a.vis = U.clamp(a.vis + (a.seen ? dt * 7 : -dt * 7), 0, 1);
    if (sees) {
      ai.aware += (1 / def.react) * (1 + 3 * (1 - d / def.view)) * (ai.state === 'patrol' ? 1 : 2.2) * dt;
      if (ai.aware >= 1) { ai.aware = 1; if (ai.state !== 'combat') this.engage(a, p); }
    } else ai.aware = Math.max(0, ai.aware - dt * 0.4);
    ai.penalty = Math.max(0, ai.penalty - dt * 1.2);

    const ox = a.x, oy = a.y;
    let aim = null;
    if (ai.state === 'combat') {
      if (sees) { ai.lastX = p.x; ai.lastY = p.y; ai.lostT = 0; } else ai.lostT += dt;
      if (ai.lostT > 0.9) { ai.state = 'search'; ai.path = null; ai.waitT = 0; }
      else {
        aim = sees ? toP : Math.atan2(ai.lastY - a.y, ai.lastX - a.x);
        if (!sees) this.goTo(a, ai.lastX, ai.lastY, def.speed * 0.8, dt);
        else if (d > wd.range * 0.65) this.goTo(a, p.x, p.y, def.speed, dt);
        else if (d < 3) this.move(a, -dx / d * def.speed * 0.6 * dt, -dy / d * def.speed * 0.6 * dt);
        else {
          ai.strafeT -= dt;
          if (ai.strafeT <= 0) { ai.strafeT = r.range(0.6, 1.6); ai.strafe = r.pick([-1, 0, 1, 1, -1]); }
          if (ai.strafe) this.move(a, -dy / d * ai.strafe * def.speed * 0.55 * dt, dx / d * ai.strafe * def.speed * 0.55 * dt);
        }
        if (sees && Math.abs(U.angDiff(a.ang, toP)) < 0.2) {
          if (ai.burst > 0) {
            if (a.fireCd <= 0) { this.aiFire(a, wd, toP, d, p); if (--ai.burst <= 0) ai.burstCd = r.range(0.8, 1.8); }
          } else { ai.burstCd -= dt; if (ai.burstCd <= 0) ai.burst = wd.auto ? r.int(3, 6) : r.int(1, 3); }
        }
      }
    } else if (ai.state === 'search' || ai.state === 'alert') {
      if (ai.path && ai.path.length) this.follow(a, def.speed * 0.75, dt);
      else if (ai.waitT > 0) {
        ai.waitT -= dt; a.ang += dt * 1.6;                 // 原地张望
        if (ai.waitT <= 0) { ai.state = 'patrol'; ai.path = null; ai.waitT = 0.5; }
      } else if (this.pathBudget > 0) {
        this.pathBudget--;
        ai.path = m.findPath(a.x, a.y, ai.lastX, ai.lastY);
        ai.repathT = 0.6;
        if (!ai.path || !ai.path.length) ai.waitT = 2.5;
      }
    } else {
      if (ai.path && ai.path.length) this.follow(a, def.speed * 0.45, dt);
      else {
        ai.waitT -= dt;
        if (ai.waitT <= 0) {
          const rad = r.range(2, 6), th = r.range(0, U.TAU);
          this.goTo(a, ai.homeX + Math.cos(th) * rad, ai.homeY + Math.sin(th) * rad, 0, 0);
          ai.waitT = a.def === G.enemies.guard ? r.range(3, 8) : r.range(1.2, 4);
        }
      }
    }
    if (aim !== null) a.ang = U.turnTo(a.ang, aim, dt * 7);
    const moved = Math.hypot(a.x - ox, a.y - oy);
    a.moving = moved > 0.0005; a.speedNow = moved / dt;
    if (a.moving) a.anim += moved * 2.4;
    if (ai.path && ai.path.length && a.speedNow < 0.15) {       // 卡住就丢掉路径重算
      ai.stuckT += dt;
      if (ai.stuckT > 0.8) { ai.stuckT = 0; ai.path = null; ai.repathT = 0; }
    } else ai.stuckT = 0;
  };

  // ———————————————————— 特效 ————————————————————
  P.updateFx = function (dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.t += dt;
      if (t.t >= t.life) this.tracers.splice(i, 1);
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.t += dt;
      if (f.t >= f.life) { this.fx.splice(i, 1); continue; }
      if (f.flash) continue;
      f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; f.vz -= f.g * dt;
      if (f.z < 0) { f.z = 0; f.vz *= -0.3; f.vx *= 0.5; f.vy *= 0.5; }
    }
  };

  // ———————————————————— 武器与物品操作 ————————————————————
  P.reload = function () {
    const p = this.player, w = this.weapons(p)[p.cur];
    if (!w || p.reloading || p.using) return false;
    const wd = G.items[w.id];
    if (w.ammo >= wd.mag) return false;
    if (this.reserve(wd.ammo) <= 0) { G.ui.toast('没有备用弹药'); G.emit('deny'); return false; }
    if (p.searching) this.cancelSearch();
    p.reloading = { t: 0, dur: wd.reload, w: w };
    G.emit('reload', p);
    return true;
  };
  P.finishReload = function (r) {
    const p = this.player, wd = G.items[r.w.id], need = wd.mag - r.w.ammo;
    const got = Inv.take(p.pockets, wd.ammo, need).concat(Inv.take(p.bag, wd.ammo, need));
    let n = 0;
    for (let i = 0; i < got.length; i++) n += got[i].n;
    r.w.ammo += n;
    G.emit('reloaded', p);
  };
  P.swap = function () {
    const p = this.player, ws = this.weapons(p);
    if (!ws[1 - p.cur]) return false;
    p.cur = 1 - p.cur; p.reloading = null; p.fireCd = 0.25;
    G.emit('swap');
    return true;
  };
  P.findNear = function () {
    const p = this.player;
    let best = null, bd = 1.45;
    for (let i = 0; i < this.containers.length; i++) {
      const c = this.containers[i], d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d >= bd) continue;
      const q = Math.max(0, (d - 0.8) / d);
      if (this.map.los(p.x, p.y, p.x + (c.x - p.x) * q, p.y + (c.y - p.y) * q)) { bd = d; best = c; }
    }
    return best;
  };
  P.interact = function () {
    const p = this.player, c = this.near;
    if (!c || p.using) return false;
    if (p.searching && p.searching.c === c) return false;
    p.reloading = null;
    c.opened = true;                              // 盖子当场打开，里面的东西一件一件翻出来
    this.lootOpen = c;
    G.ui.openLoot(c);
    if (this.unrevealed(c) > 0) { p.searching = { c: c }; G.emit('searchStart', c); }
    else {
      if (!c.counted) { c.counted = true; this.stats.looted++; }
      G.emit('open');
    }
    return true;
  };
  P.cancelSearch = function () { this.player.searching = null; G.emit('searchCancel'); };

  // 放进身上：先背包，再口袋
  P.stow = function (it) {
    const p = this.player;
    if (Inv.add(p.bag, it)) return 'bag';
    if (Inv.add(p.pockets, it)) return 'pockets';
    return null;
  };
  P.take = function (c, it, quiet) {
    const p = this.player;
    const no = function (msg) { if (!quiet) { G.ui.toast(msg); G.emit('deny'); } return false; };
    if (it.hidden) return no('还没翻出来');
    if (this.carryKg() + G.itemKg(it) > G.P.hardKg + 6) return no('太重了，带不动');
    Inv.remove(c.inv, it);
    if (!this.stow(it)) { Inv.add(c.inv, it); return no('背包已满'); }
    this.stats.value += G.itemValue(it);
    G.emit('pickup', it);
    return true;
  };
  P.takeAll = function (c) {
    const list = c.inv.items.slice();
    let n = 0;
    for (let i = 0; i < list.length; i++) if (!list[i].hidden && this.take(c, list[i], true)) n++;
    return n;
  };
  P.takeSecure = function (c, it) {
    const p = this.player;
    if (it.hidden) { G.ui.toast('还没翻出来'); G.emit('deny'); return false; }
    Inv.remove(c.inv, it);
    if (!Inv.add(p.secure, it)) { Inv.add(c.inv, it); G.ui.toast('保险箱放不下'); G.emit('deny'); return false; }
    this.stats.value += G.itemValue(it);
    G.emit('pickup', it);
    return true;
  };
  P.use = function (it, inv) {
    const p = this.player, d = G.items[it.id];
    if (!d.use || p.using) return false;
    if (d.use.bleed) { if (p.bleed <= 0 && p.hp >= p.maxHp) { G.ui.toast('不需要包扎'); return false; } }
    else if (p.hp >= p.maxHp) { G.ui.toast('生命值已满'); return false; }
    if (p.searching) this.cancelSearch();
    p.reloading = null;
    p.using = { it: it, inv: inv, t: 0, dur: d.use.time };
    G.emit('useStart', it);
    return true;
  };
  P.applyMed = function (u) {
    const p = this.player, d = G.items[u.it.id];
    if (d.use.bleed) p.bleed = 0;
    p.hp = Math.min(p.maxHp, p.hp + d.use.heal);
    u.it.n -= 1;
    if (u.it.n <= 0) Inv.remove(u.inv, u.it);
    G.emit('healed', p);
  };
  P.quickMed = function (id) {
    const p = this.player, invs = [p.pockets, p.bag];
    for (let k = 0; k < 2; k++) for (let i = 0; i < invs[k].items.length; i++) {
      if (invs[k].items[i].id === id) return this.use(invs[k].items[i], invs[k]);
    }
    G.ui.toast(id === 'bandage' ? '没有绷带了' : '没有急救包了');
    return false;
  };
  P.equip = function (it, inv) {
    const p = this.player, d = G.items[it.id];
    if (!d.slot) return false;
    let slot = d.slot;
    if (slot === 'weapon') slot = !p.gear.primary ? 'primary' : (!p.gear.secondary ? 'secondary' : (p.cur === 0 ? 'primary' : 'secondary'));
    if (slot === 'backpack' && p.bag.items.length) { G.ui.toast('先清空背包再更换'); G.emit('deny'); return false; }
    const old = p.gear[slot];
    Inv.remove(inv, it);
    if (old && !Inv.add(inv, old)) { Inv.add(inv, it); G.ui.toast('没有空间放换下来的装备'); G.emit('deny'); return false; }
    p.gear[slot] = it;
    if (slot === 'backpack') p.bag = Inv.make(d.grid[0], d.grid[1]);
    if (slot === 'primary' || slot === 'secondary') { p.cur = slot === 'primary' ? 0 : 1; p.reloading = null; }
    G.emit('equip', it);
    return true;
  };
  P.unequip = function (slot) {
    const p = this.player, it = p.gear[slot];
    if (!it) return false;
    if (slot === 'backpack' && p.bag.items.length) { G.ui.toast('背包里有东西，不能卸下'); G.emit('deny'); return false; }
    if (!this.stow(it)) { G.ui.toast('没有空间放它'); G.emit('deny'); return false; }
    p.gear[slot] = null;
    if (slot === 'backpack') p.bag = Inv.make(0, 0);
    if ((slot === 'primary' && p.cur === 0) || (slot === 'secondary' && p.cur === 1)) { p.reloading = null; if (p.gear[1 - p.cur]) p.cur = 1 - p.cur; }
    G.emit('equip', null);
    return true;
  };
  P.toSecure = function (it, inv) {
    const p = this.player;
    Inv.remove(inv, it);
    if (!Inv.add(p.secure, it)) { Inv.add(inv, it); G.ui.toast('保险箱放不下'); G.emit('deny'); return false; }
    G.emit('move');
    return true;
  };
  P.fromSecure = function (it) {
    const p = this.player;
    Inv.remove(p.secure, it);
    if (!this.stow(it)) { Inv.add(p.secure, it); G.ui.toast('背包和口袋都满了'); G.emit('deny'); return false; }
    G.emit('move');
    return true;
  };
  P.drop = function (it, inv) {
    const p = this.player;
    Inv.remove(inv, it);
    let c = null;
    for (let i = 0; i < this.containers.length; i++) {
      const o = this.containers[i];
      if (o.kind === 'drop' && Math.hypot(o.x - p.x, o.y - p.y) < 1.2) { c = o; break; }
    }
    if (!c) c = this.addContainer('drop', p.x, p.y, [], null);
    c.seen = true; c.vis = true; it.hidden = false;
    if (!Inv.add(c.inv, it)) { if (!c.inv.items.length) this.containers.pop(); this.stow(it) || Inv.add(inv, it); G.ui.toast('包裹放不下'); return false; }
    G.emit('drop');
    return true;
  };

  // ———————————————————— 结算 ————————————————————
  P.abandon = function () { this.finish('dead', '放弃战局'); };
  P.finish = function (result, info) {
    if (this.over) return;
    const p = this.player, pr = this.profile, alive = result === 'extracted';
    const o = this.over = {
      result: result, info: info || '', time: this.elapsed, kills: this.stats.kills, shots: this.stats.shots,
      xp: 0, levelUp: 0, kept: [], lost: [], lostValue: 0, sold: 0, soldValue: 0, looted: this.stats.looted
    };
    const gear = {};
    for (let i = 0; i < Inv.SLOTS.length; i++) {
      const s = Inv.SLOTS[i], it = p.gear[s];
      gear[s] = alive ? it : null;
      if (it) { if (alive) o.kept.push(it); else o.lost.push(it); }
    }
    const pockets = alive ? p.pockets : Inv.make(p.pockets.cols, p.pockets.rows);
    for (let i = 0; i < p.pockets.items.length; i++) { if (alive) o.kept.push(p.pockets.items[i]); else o.lost.push(p.pockets.items[i]); }
    for (let i = 0; i < p.bag.items.length; i++) { if (alive) o.kept.push(p.bag.items[i]); else o.lost.push(p.bag.items[i]); }
    for (let i = 0; i < p.secure.items.length; i++) o.kept.push(p.secure.items[i]);
    pr.gear = gear; pr.pockets = pockets; pr.secure = p.secure;
    for (let i = 0; i < p.bag.items.length && alive; i++) {          // 背包里的东西回仓库，放不下就折价卖掉
      const it = p.bag.items[i];
      if (!Inv.add(pr.stash, it)) { const v = Math.round(G.itemValue(it) * G.P.sell); pr.money += v; o.sold++; o.soldValue += v; }
    }
    for (let i = 0; i < o.lost.length; i++) o.lostValue += G.itemValue(o.lost[i]);
    o.xp = this.xp + (alive ? 120 : 20) + Math.round(this.stats.value / 200);
    o.levelUp = G.addXp(pr, o.xp);
    pr.stats.raids++;
    if (alive) pr.stats.survived++; else pr.stats.deaths++;
    pr.stats.kills += this.stats.kills;
    G.emit('finish', o);
  };

  // HUD 用到的状态
  P.hud = function () {
    const p = this.player, w = this.weapons(p)[p.cur], wd = w ? G.items[w.id] : null;
    let act = null;
    if (p.searching) {
      const c = p.searching.c, left = this.unrevealed(c);
      act = { label: '搜索 ' + c.name + '  ' + (c.total - left) + '/' + c.total, k: U.clamp((c.total - left - 1 + c.revT / (c.revDur || 1)) / c.total, 0, 1) };
    }
    else if (p.using) act = { label: '使用 ' + G.items[p.using.it.id].name, k: p.using.t / p.using.dur };
    else if (p.reloading) act = { label: '换弹', k: p.reloading.t / p.reloading.dur };
    return {
      hp: p.hp, maxHp: p.maxHp, stam: p.stam, maxStam: p.maxStam, bleed: p.bleed > 0, winded: p.winded,
      kg: this.carryKg(), wName: wd ? wd.name : '空手', ammo: w ? w.ammo : 0, mag: wd ? wd.mag : 0,
      reserve: wd ? this.reserve(wd.ammo) : 0, has2: !!this.weapons(p)[1 - p.cur],
      bandage: Inv.count(p.pockets, 'bandage') + Inv.count(p.bag, 'bandage'),
      medkit: Inv.count(p.pockets, 'medkit') + Inv.count(p.bag, 'medkit'),
      time: this.time, act: act, near: this.near, nearOpened: this.near && this.near.opened,
      nearLeft: this.near ? this.unrevealed(this.near) : 0, searching: !!p.searching,
      extract: this.extractAt, extractT: this.extractT, ang: p.ang
    };
  };

  G.Raid = Raid;
})(typeof window !== 'undefined' ? window : globalThis);
