/* DON'T TRUST THE FLOOR! - game.js */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const rnd = (a, b) => a + Math.random() * (b - a);
    const pick = a => a[Math.floor(Math.random() * a.length)];
    const cv = $('cv'), ctx = cv.getContext('2d'), stage = $('stage');
    const H = 540, GY = 410, CEIL = 105, GRAV = 2300, JUMP = 790, JUMP2 = 710, TAU = Math.PI * 2;
    let W = 960, scale = 1;
    
    /* ---------- save data & settings ---------- */
    const store = {
      get(k, d) { try { const v = localStorage.getItem('dtf_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
      set(k, v) { try { localStorage.setItem('dtf_' + k, JSON.stringify(v)); } catch (e) {} }
    };
    let best = store.get('best', 0), bank = store.get('coins', 0);
    const S = Object.assign({ sfx: true, music: true, shake: true }, store.get('set', {}));
    
    /* ---------- state ---------- */
    let state = 'menu', cur = 'menu', last = 0, T = 0, fin = {};
    let speed = 340, speedMul = 1, scroll = 0, scoreF = 0, mult = 1, streak = 0, streakT = 0, runCoins = 0;
    let segs = [], coins = [], parts = [], genX = 0, flatX = 0, forced = [];
    let ev = null, evTimer = 7, lastEv = '', banner = null, shake = 0, cue = 0, cam = 0, hue = 205;
    let gdir = 1, slipAmt = 0, slipOn = false, boostOn = false, prevL = 0, dustT = 0, gravA = 0, hc = {};
    const P = {};
    const LV = ['WARM-UP', 'SUSPICIOUS', 'SKETCHY', 'CHAOS MODE'];
    const bx = () => Math.max(140, Math.min(210, W * .2));
    const lvl = () => scoreF < 20 ? 0 : scoreF < 50 ? 1 : scoreF < 100 ? 2 : 3;
    
    /* ---------- audio (all procedural, Web Audio) ---------- */
    const AC = window.AudioContext || window.webkitAudioContext;
    let ac, master, mTimer = 0, mStep = 0, mNext = 0;
    const mf = n => 440 * Math.pow(2, (n - 69) / 12);
    const ROOT = [45, 41, 48, 43], CHORD = [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]];
    function initAudio() {
      if (!ac && AC) { ac = new AC(); master = ac.createGain(); master.gain.value = .6; master.connect(ac.destination); }
      if (ac && ac.state === 'suspended' && state !== 'pause') ac.resume();
      startMusic();
    }
    function tone(f, d, type = 'square', v = .12, slide = 0, delay = 0, mus = false) {
      if (!ac || !(mus ? S.music : S.sfx)) return;
      const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + d);
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + d + .03);
    }
    function sched() {
      while (mNext < ac.currentTime + .25) {
        const d = Math.max(0, mNext - ac.currentTime), bar = (mStep >> 3) & 3, s = mStep & 7;
        if (!(s & 1)) tone(mf(ROOT[bar] + (s === 4 ? 12 : 0)), .2, 'triangle', .16, 0, d, true);
        tone(mf(CHORD[bar][[0, 1, 2, 1, 2, 1, 0, 1][s]] + 12), .14, 'square', .035, 0, d, true);
        mNext += .2273; mStep++;
      }
    }
    function startMusic() { if (mTimer || !ac || !S.music) return; mNext = ac.currentTime + .05; mTimer = setInterval(sched, 80); }
    function stopMusic() { clearInterval(mTimer); mTimer = 0; }
    const sfx = {
      jump: () => tone(320, .16, 'square', .1, 2),
      dbl: () => tone(480, .18, 'square', .1, 2.2),
      coin: () => { tone(988, .08, 'square', .09); tone(1319, .14, 'square', .09, 0, .07); },
      land: () => tone(150, .1, 'triangle', .2, .5),
      die: () => tone(440, .7, 'sawtooth', .16, .1),
      troll: () => { tone(300, .12, 'square', .1, .6); tone(300, .12, 'square', .1, .6, .15); },
      click: () => tone(660, .06, 'triangle', .1)
    };
    
    /* ---------- reset ---------- */
    function reset() {
      segs = [{ x: -200, w: 1300, type: 'normal', obs: [], oy: 0, ph: 0 }];
      genX = 1100; flatX = 0; forced = []; coins = []; parts = [];
      Object.assign(P, { x: bx(), y: GY - 52, w: 40, h: 52, vy: 0, on: true, seg: segs[0], jumps: 0, coyote: 0, buf: 0, inv: 0, ox: 0, sy: 1, air: 0, dead: false, deadT: 0, rot: 0, sh: GY });
      speed = 340; speedMul = 1; scoreF = 0; mult = 1; streak = 0; streakT = 0; runCoins = 0;
      ev = null; evTimer = 7; lastEv = ''; banner = null; shake = 0; cue = 0; cam = 0; gdir = 1; gravA = 0;
      slipAmt = 0; slipOn = boostOn = false; prevL = 0; dustT = 0;
    }
    
    /* ---------- level generation (always fair: gaps are jumpable, obstacles never at segment edges) ---------- */
    const CH = [[0, 0, 0, 0, 0], [.12, .25, 0, 0, 0], [.1, .2, .12, .1, .08], [.12, .18, .14, .14, .12]];
    const KIND = ['moving', 'gap', 'ice', 'vanish', 'fake'];
    function arc(cx, y0, h, n = 5, sp = 38) {
      for (let i = 0; i < n; i++) coins.push({ x: cx + (i - (n - 1) / 2) * sp, y: y0 - h * Math.sin(Math.PI * i / (n - 1)), ph: rnd(0, 6) });
    }
    function gen() {
      while (genX < W + 500) {
        const L = lvl(), prev = segs[segs.length - 1], base = 340 + Math.min(240, scoreF * 2.2);
        const gw = () => base * rnd(.24, .38), flatZone = genX < flatX, after = prev.type !== 'normal';
        let type = forced.length ? forced.shift() : 'normal', gap = 0;
        if (type === 'normal' && !flatZone && !after) {
          let r = Math.random();
          for (let i = 0; i < 5; i++) if ((r -= CH[L][i]) < 0) { type = KIND[i]; break; }
        }
        if (flatZone || after) type = 'normal';
        if (type === 'gap') { type = 'normal'; gap = gw(); }
        const w = type === 'normal' ? (flatZone ? 420 : rnd(380, 600 + L * 60)) : type === 'moving' ? rnd(280, 380) : type === 'ice' ? rnd(320, 460) : gw() + (type === 'fake' ? 25 : 8);
        const s = { x: genX + gap, w, type, obs: [], oy: 0, ph: rnd(0, 6) };
        segs.push(s); genX = s.x + w;
        if (type !== 'normal') continue;
        if (!flatZone) {
          const n = Math.random() > [.6, .8, .85, .9][L] ? 0 : (w > 640 && Math.random() < .6 ? 2 : 1);
          for (let i = 0; i < n; i++) {
            const lo = 170 + i * 300, hi = w - 190 - (n - 1 - i) * 300;
            if (hi < lo) break;
            const ball = L > 0 && w >= 500 && Math.random() < .3;
            let ox = rnd(lo, hi);
            if (ball) ox = Math.max(205, Math.min(ox, w - 240));
            s.obs.push({ ox, base: ox, ball, ph: rnd(0, 6) });
          }
        }
        if (gap) arc(s.x - gap / 2, GY - 45, 95);
        if (Math.random() < .7) {
          if (s.obs.length) s.obs.forEach(o => arc(s.x + o.base, GY - 40, 90));
          else { const x0 = s.x + rnd(60, Math.max(61, w - 260)); for (let i = 0; i < 5; i++) coins.push({ x: x0 + i * 38, y: GY - 36, ph: rnd(0, 6) }); }
        }
      }
    }
    
    /* ---------- troll system ---------- */
    const POOL = [['warn'], ['shake', 'moving', 'vanish', 'warn'], ['shake', 'moving', 'vanish', 'slip', 'fakeSafe', 'speed', 'warn'], ['shake', 'moving', 'vanish', 'slip', 'fakeSafe', 'speed', 'gravity', 'warn']];
    const EV = { shake: [.6, 2.2], slip: [.9, 4], speed: [.9, 3], gravity: [1.2, 4.2] };   // [warning time, duration]
    const MSG = {
      shake: ['EARTHQUAKE? MAYBE.', 'THE FLOOR IS VIBING'],
      moving: ['THE FLOOR IS MOVING (RUDE)', 'FLOOR GOT UP & LEFT'],
      vanish: ["WHERE'D THE FLOOR GO?", 'FLOOR.EXE HAS STOPPED'],
      slip: ['OOPS, BUTTER FLOOR!', 'SLIPPERY WHEN ALWAYS'],
      fakeSafe: ["THIS ONE'S TOTALLY SAFE ;)", 'TRUST ME. - THE FLOOR'],
      speed: ['SPEED UP?!', 'ZOOM ZOOM!'],
      gravity: ['GRAVITY: LOADING...', 'UP IS THE NEW DOWN'],
      warn: ['WATCH OUT FOR THE GAP!', "DON'T JUMP!", 'THE FLOOR IS 100% SAFE :)', 'LAVA AHEAD!', 'JUMP NOW!!']
    };
    function say(text, col = '#fff') { banner = { text, col, t: 0, dur: 2.3 }; }
    function startEvent(k) {
      say(pick(MSG[k]), k === 'warn' ? '#ffe14d' : '#ff6b9a'); sfx.troll();
      if (k === 'vanish' || k === 'moving') forced.push(k);
      else if (k === 'fakeSafe') forced.push('fake');
      else if (k === 'warn') { if (lvl() > 1 && Math.random() < .4) forced.push('fake'); }
      else { ev = { k, ph: 0, t: EV[k][0] }; if (k === 'gravity') flatX = genX + speed * 6; }   // safe flat floor for the landing
    }
    function flip(d) {
      gdir = d; P.on = false; P.seg = null; P.jumps = 1; P.inv = .6; P.vy = d < 0 ? -260 : 0;
      sfx.troll(); burst(P.x + 20, P.y + 26, 10, '#b58cff', 220);
    }
    function updEv(dt) {
      if (!ev) {
        if ((evTimer -= dt) <= 0) {
          const pool = POOL[lvl()]; let k;
          for (let i = 0; i < 4; i++) { k = pick(pool); if (k !== lastEv) break; }
          lastEv = k; evTimer = [9, 7, 5.5, 3.6][lvl()] * rnd(.8, 1.25); startEvent(k);
        }
        return;
      }
      ev.t -= dt;
      if (ev.ph === 0) {
        if (ev.k === 'shake') shake = Math.max(shake, 1.5);
        if (ev.t <= 0) { ev.ph = 1; ev.t = EV[ev.k][1]; if (ev.k === 'gravity') flip(-1); else sfx.troll(); }
      } else {
        if (ev.k === 'shake') shake = Math.max(shake, 5);
        if (ev.t <= 0) { if (ev.k === 'gravity') { flip(1); say('GRAVITY IS BACK (PROBABLY)', '#6df0a0'); } ev = null; }
      }
    }
    
    /* ---------- particles ---------- */
    function burst(x, y, n, col, sp = 200, g = 600, life = .6, size = 5) {
      for (let i = 0; i < n; i++) { const a = rnd(0, TAU), v = rnd(.3, 1) * sp; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - sp * .3, g, life, max: life, size: rnd(size * .5, size), col }); }
      if (parts.length > 240) parts.splice(0, parts.length - 240);
    }
    function pop(x, y, txt, col) { parts.push({ x, y, vx: 0, vy: -70, g: 0, life: .8, max: .8, txt, col, size: 20 }); }
    function updParts(dt, dx) {
      for (let i = parts.length - 1; i >= 0; i--) {
        const q = parts[i]; if ((q.life -= dt) <= 0) { parts.splice(i, 1); continue; }
        q.vy += q.g * dt; q.x += q.vx * dt - dx; q.y += q.vy * dt;
      }
    }
    
    /* ---------- player ---------- */
    function launch(v) {
      const p = P; p.vy = -v * gdir; p.on = false; p.coyote = 0; p.seg = null; p.sy = 1.3;
      burst(p.x + 20, p.y + (gdir > 0 ? p.h : 0), 5, '#ffffffcc', 90, 200, .3, 4);
    }
    function jump() {
      if (state !== 'play' || P.dead) return;
      if (P.on || P.coyote > 0) { launch(JUMP); P.jumps = 1; sfx.jump(); }
      else if (P.jumps < 2) { launch(JUMP2); P.jumps = 2; sfx.dbl(); }
      else P.buf = .12;                       // jump buffer: pressed just before landing
    }
    function touch(sg, was) {
      const p = P; p.vy = 0; p.on = true; p.seg = sg; p.jumps = 0; p.coyote = .1;
      if (was) return;
      p.sy = .7; if (p.air > .25) sfx.land();
      burst(p.x + 20, p.y + (gdir > 0 ? p.h : 0), 7, '#ffffffcc', 120, 250, .35, 4);
      p.air = 0; if (p.buf > 0) { p.buf = 0; jump(); }
    }
    function updPlayer(dt) {
      const p = P;
      if (p.dead) { p.deadT += dt; p.vy += GRAV * dt; p.y += p.vy * dt; p.rot += 9 * dt; return; }
      const ice = slipOn || (p.on && p.seg && p.seg.type === 'ice');
      slipAmt += ((ice ? 1 : 0) - slipAmt) * Math.min(1, dt * 4);
      p.ox = Math.sin(T * 3.1) * 55 * slipAmt; p.x = bx() + p.ox;
      p.buf -= dt; p.coyote -= dt; p.inv -= dt;
      p.vy = Math.max(-1100, Math.min(1100, p.vy + GRAV * gdir * dt));
      const was = p.on; let ny = p.y + p.vy * dt; p.on = false; p.sh = Infinity;
      if (gdir > 0) {
        let top = Infinity, sg = null;
        for (const s of segs) if (!s.gone && s.x < p.x + p.w - 10 && s.x + s.w > p.x + 10 && GY + s.oy < top) { top = GY + s.oy; sg = s; }
        p.sh = top;
        if (sg && p.vy >= 0 && ny + p.h >= top - (was ? 14 : 0) && p.y + p.h <= top + 48) {
          const ty = top - p.h;
          ny = was ? p.y + (ty - p.y) * Math.min(1, dt * 30) : ty;
          touch(sg, was);
        }
      } else if (ny <= CEIL && p.vy <= 0) { ny = CEIL; touch(null, was); }
      p.y = ny;
      if (!p.on) { p.air += dt; if (p.coyote <= 0 && p.jumps === 0) p.jumps = 1; }
      if (p.on && p.seg && p.seg.type === 'fake' && p.seg.fk === undefined) p.seg.fk = .3;   // fake platform starts crumbling
      p.sy += ((p.on ? 1 : p.vy * gdir < 0 ? 1.12 : .94) - p.sy) * Math.min(1, dt * 14);
      if (p.y > H + 80) die();
    }
    
    /* ---------- score, death ---------- */
    const MSGS = ['THE FLOOR BETRAYED YOU.', 'YOU TRUSTED THE WRONG PLATFORM.', 'GRAVITY HAS LEFT THE CHAT.', 'THAT WAS EMBARRASSING.', 'THE FLOOR SAID NO.', 'FLOOR: 1, YOU: 0.', 'IT WAS THE FLOOR. NOT YOU. (IT WAS YOU.)'];
    function commit() {
      const sc = Math.floor(scoreF);
      if (sc > best) { best = sc; store.set('best', best); }
      bank += runCoins; runCoins = 0; store.set('coins', bank);
    }
    function die() {
      if (P.dead) return;
      P.vy = P.y > H ? -300 : -560; P.dead = true; P.on = false; P.deadT = 0; state = 'dying'; ev = null; gdir = 1;
      const sc = Math.floor(scoreF); fin = { sc, nb: sc > best && sc > 0, co: runCoins };
      commit(); sfx.die(); shake = 9; burst(P.x + 20, P.y + 26, 26, '#ffd23f', 330);
      if (navigator.vibrate) navigator.vibrate(80);
      $('oMsg').textContent = pick(MSGS); $('oScore').textContent = sc; $('oBest').textContent = best; $('oCoins').textContent = fin.co;
      $('oNew').style.visibility = fin.nb ? 'visible' : 'hidden';
    }
    function collect(c) {
      runCoins++; streak++; streakT = 4; mult = 1 + Math.min(4, Math.floor(streak / 5));
      const pts = 5 * mult; scoreF += pts;
      sfx.coin(); burst(c.x, c.y, 6, '#ffd23f', 160, 300, .4, 4); pop(c.x, c.y - 14, '+' + pts, '#fff6a8');
    }
    
    /* ---------- HUD & screens ---------- */
    const screens = ['menu', 'how', 'set', 'pause', 'over'];
    function show(id) { cur = id; for (const s of screens) $(s).classList.toggle('show', s === id); }
    const hudOn = on => $('hud').classList.toggle('on', on);
    const put = (id, v) => { if (hc[id] !== v) { hc[id] = v; $(id).textContent = v; } };
    
    /* ---------- main update ---------- */
    function update(dt) {
      T += dt;
      const dying = state === 'dying', L = lvl();
      if (dying) speed *= Math.pow(.01, dt);
      else { speedMul += ((boostOn ? 1.32 : 1) - speedMul) * Math.min(1, dt * 3); speed = (340 + Math.min(240, scoreF * 2.2)) * speedMul; }
      const dx = speed * dt; scroll += dx; genX -= dx; flatX -= dx;
      for (const c of coins) c.x -= dx;
      for (const s of segs) {
        s.x -= dx;
        if (s.type === 'moving') s.oy = -(1 + Math.sin(T * 2.2 + s.ph)) * 22;
        for (const o of s.obs) if (o.ball) o.ox = o.base + Math.sin(T * 2.4 + o.ph) * 50;
        if (s.type === 'vanish' && !s.gone) {                       // blinks first, vanishes 0.5s before you reach it
          const lead = s.x - (P.x + P.w);
          if (lead < speed * 1.1) s.blink = true;
          if (lead < speed * .5) { s.gone = true; burst(s.x + s.w / 2, GY, 14, '#8b5a3c', 260); sfx.troll(); }
        }
        if (s.fk > 0 && (s.fk -= dt) <= 0) { s.gone = s.fall = true; s.fy = s.fv = s.rot = 0; s.rd = rnd(-1, 1); burst(s.x + s.w / 2, GY, 16, '#8b5a3c', 280); sfx.troll(); shake = Math.max(shake, 3); }
        if (s.fall) { s.fv += 1800 * dt; s.fy += s.fv * dt; s.rot += s.rd * dt; if (s.fy > 620) s.fall = false; }
      }
      while (segs.length > 1 && segs[0].x + segs[0].w < -160) segs.shift();
      if (!dying) {
        if (L !== prevL) { prevL = L; say(['', 'LEVEL UP: SUSPICIOUS', 'LEVEL UP: SKETCHY', 'CHAOS MODE: GOOD LUCK'][L], '#7df9ff'); sfx.coin(); }
        scoreF += dx / 200 * mult;
        if ((streakT -= dt) <= 0) { mult = 1; streak = 0; }
        gen(); updEv(dt);
      }
      cue = ev && ev.ph === 0 ? 1 : 0; slipOn = !!ev && ev.k === 'slip' && ev.ph === 1; boostOn = !!ev && ev.k === 'speed' && ev.ph === 1;
      updPlayer(dt);
      if (!P.dead) {
        if (P.on && gdir > 0 && (dustT -= dt) <= 0) { dustT = .07; burst(P.x + 8, P.y + P.h - 2, 1, '#ffffffaa', 40, -20, .3, 5); }
        if (P.inv <= 0 && gdir > 0) {
          const hx = P.x + 9, hy = P.y + 8, hw = P.w - 18, hh = P.h - 12;
          for (const s of segs) {
            if (!s.obs.length || s.x > hx + hw + 400 || s.x + s.w < hx - 400) continue;
            for (const o of s.obs) { const ox = s.x + o.ox; if (hx < ox + 30 && hx + hw > ox + 6 && hy < GY && hy + hh > GY - 26) die(); }
          }
        }
      }
      for (let i = coins.length - 1; i >= 0; i--) {
        const c = coins[i];
        if (c.x < -30) { coins.splice(i, 1); continue; }
        if (!P.dead && Math.abs(c.x - P.x - 20) < 30 && Math.abs(c.y - P.y - 26) < 34) { coins.splice(i, 1); collect(c); }
      }
      updParts(dt, dx);
      if (banner && (banner.t += dt) > banner.dur) banner = null;
      shake = Math.max(0, shake - 12 * dt);
      hue += ([205, 235, 275, 330][L] - hue) * Math.min(1, dt * .8);
      gravA += ((gdir < 0 ? 1 : 0) - gravA) * Math.min(1, dt * 6);
      cam += (Math.max(-10, Math.min(24, gdir > 0 ? (GY - (P.y + P.h)) * .12 : 0)) - cam) * Math.min(1, dt * 5);
      put('hScore', Math.floor(scoreF)); put('hMult', mult > 1 ? 'x' + mult : ''); put('hBest', Math.max(best, Math.floor(scoreF)));
      put('hLvl', LV[L]); put('hCoins', runCoins);
      if (dying && P.deadT > 1) { state = 'over'; hudOn(false); show('over'); }
    }
    
    /* ---------- drawing ---------- */
    const rr = (x, y, w, h, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); };
    const circ = (x, y, r) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); };
    function hills(f, base, amp, h, l, s) {
      ctx.fillStyle = `hsl(${h},${s}%,${l}%)`; ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W + 16; x += 16) { const u = (x + scroll * f) * .008; ctx.lineTo(x, base + Math.sin(u) * amp + Math.sin(u * 2.7 + 2) * amp * .4); }
      ctx.lineTo(W + 16, H); ctx.fill();
    }
    function bg() {
      const g = ctx.createLinearGradient(0, 0, 0, GY);
      g.addColorStop(0, `hsl(${hue},75%,60%)`); g.addColorStop(1, `hsl(${hue + 28},90%,84%)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = `hsla(${hue + 70},100%,88%,.9)`; ctx.beginPath(); circ(W * .8, 96, 40); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const m = W + 260, x = (((i * 233 - scroll * (.03 + i % 3 * .015)) % m) + m) % m - 130, y = 55 + i * 41 % 140, k = 1 + i % 2 * .5;
        circ(x, y, 22 * k); circ(x + 26 * k, y + 5, 17 * k); circ(x - 26 * k, y + 6, 15 * k);
      }
      ctx.fill();
      hills(.1, 300, 50, hue + 40, 62, 70); hills(.28, 350, 36, hue + 55, 48, 62);   // parallax layers
    }
    function drawSeg(s) {
      if (s.gone && !s.fall) return;
      const t = s.type, ice = t === 'ice' || (slipOn && t === 'normal');
      let x = s.x, y = GY + s.oy;
      ctx.save();
      if (s.fall) { const cx = x + s.w / 2; ctx.translate(cx, y); ctx.rotate(s.rot); ctx.translate(-cx, -y); y += s.fy; ctx.globalAlpha = Math.max(0, 1 - s.fy / 450); }
      if (s.fk > 0) x += rnd(-2.5, 2.5);
      if (t === 'vanish' && s.blink && Math.sin(T * 32) > 0) ctx.globalAlpha = .3;
      ctx.fillStyle = ice ? '#6fb8dc' : t === 'moving' ? '#c9632a' : '#8b5a3c';
      rr(x, y, s.w, t === 'moving' ? 28 : H + 150 - y, 10); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.13)';
      for (let i = 24; t !== 'moving' && i < s.w - 10; i += 47) ctx.fillRect(x + i, y + 34 + (i * 7) % 46, 9, 6);
      ctx.fillStyle = ice ? '#c4f4ff' : t === 'moving' ? '#ffa94d' : t === 'fake' ? '#6cf07a' : '#58d364';
      rr(x, y, s.w, 15, 7); ctx.fill();
      if (ice) { ctx.fillStyle = '#fff9'; for (let i = 18; i < s.w - 30; i += 70) ctx.fillRect(x + i, y + 3, 28, 3); }
      if (t === 'moving') { ctx.fillStyle = '#7a3512'; ctx.beginPath(); for (let i = 14; i < s.w - 6; i += 36) circ(x + i, y + 21, 3); ctx.fill(); }
      if (t === 'fake') {                                              // subtle cracks = the only hint
        ctx.strokeStyle = s.fk > 0 ? '#3a1f00' : 'rgba(0,0,0,.18)'; ctx.lineWidth = s.fk > 0 ? 3 : 1.5; ctx.beginPath();
        ctx.moveTo(x + s.w * .3, y); ctx.lineTo(x + s.w * .38, y + 15); ctx.lineTo(x + s.w * .33, y + 38);
        ctx.moveTo(x + s.w * .7, y + 4); ctx.lineTo(x + s.w * .64, y + 30); ctx.stroke();
      }
      ctx.restore();
    }
    function drawObs(s, o) {
      const x = s.x + o.ox; if (x < -60 || x > W + 60) return;
      ctx.lineWidth = 3;
      if (o.ball) {
        ctx.fillStyle = '#ff4d6d'; ctx.strokeStyle = '#7a0f2b'; ctx.beginPath(); ctx.arc(x + 18, GY - 18, 18, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.beginPath(); circ(x + 11, GY - 22, 5); circ(x + 25, GY - 22, 5); ctx.fill();
        ctx.fillStyle = '#222'; ctx.beginPath(); circ(x + 12, GY - 21, 2.4); circ(x + 26, GY - 21, 2.4); ctx.fill();
        ctx.beginPath(); ctx.moveTo(x + 5, GY - 31); ctx.lineTo(x + 15, GY - 27); ctx.moveTo(x + 31, GY - 31); ctx.lineTo(x + 21, GY - 27); ctx.stroke();
      } else {
        ctx.fillStyle = '#dfe6f0'; ctx.strokeStyle = '#5b6578'; ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(x + i * 12, GY); ctx.lineTo(x + i * 12 + 6, GY - 32); ctx.lineTo(x + i * 12 + 12, GY); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      }
    }
    function drawCoin(c) {
      if (c.x < -20 || c.x > W + 20) return;
      const k = Math.abs(Math.cos(T * 5 + c.ph)), y = c.y + Math.sin(T * 3 + c.ph) * 3;
      ctx.fillStyle = '#ffcf2e'; ctx.strokeStyle = '#c98a00'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(c.x, y, 11 * k + 1.5, 11, 0, 0, TAU); ctx.fill(); ctx.stroke();
    }
    function drawPlayer() {
      const p = P, cx = p.x + p.w / 2, fy = gdir > 0 ? p.y + p.h : p.y;
      if (!p.dead && gdir > 0 && p.sh < Infinity) {
        const k = Math.max(.35, 1 - (p.sh - (p.y + p.h)) / 220);
        ctx.fillStyle = `rgba(0,0,0,${.25 * k})`; ctx.beginPath(); ctx.ellipse(cx, p.sh + 2, 20 * k, 5 * k, 0, 0, TAU); ctx.fill();
      }
      const air = !p.on && !p.dead, rise = p.vy * gdir < 0, run = state === 'play' && p.on, ph = T * 18;
      ctx.save(); ctx.translate(cx, fy);
      if (gdir < 0) ctx.scale(1, -1);
      if (p.dead) { ctx.translate(0, -26); ctx.rotate(p.rot); ctx.translate(0, 26); }
      ctx.scale(1 / Math.sqrt(p.sy), p.sy);                              // squash & stretch
      ctx.fillStyle = '#e8590c';
      for (let i = -1; i <= 1; i += 2) {
        const lift = run ? Math.max(0, Math.sin(ph + (i > 0 ? Math.PI : 0))) * 9 : air ? (rise ? 5 : 9) : 0;
        ctx.beginPath(); ctx.ellipse(i * 10, -5 - lift, 8, 5.5, 0, 0, TAU); ctx.fill();
      }
      const g = ctx.createLinearGradient(0, -52, 0, -4); g.addColorStop(0, '#ffe066'); g.addColorStop(1, '#ffab1a');
      ctx.fillStyle = g; ctx.strokeStyle = '#8a4b00'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(0, -27, 21, 23, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-4, -49); ctx.quadraticCurveTo(-9, -63, 2, -58); ctx.moveTo(4, -49); ctx.quadraticCurveTo(12, -62, 16, -55); ctx.stroke();
      ctx.lineWidth = 2;
      const blink = (T % 3.2) < .12 ? .15 : 1;
      for (const ex of [-7, 9]) {
        if (p.dead) { ctx.beginPath(); ctx.moveTo(ex - 4, -37); ctx.lineTo(ex + 4, -29); ctx.moveTo(ex + 4, -37); ctx.lineTo(ex - 4, -29); ctx.stroke(); continue; }
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(ex, -33, 7, 8.5 * (air ? 1.1 : blink), 0, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(ex + 2, -33 + (air ? (rise ? -2.5 : 2.5) : 0), 3.6, 0, TAU); ctx.fill();
      }
      ctx.lineWidth = 2.5; ctx.beginPath();
      if (p.dead || air) ctx.ellipse(3, -16, 4, p.dead || !rise ? 5.5 : 3, 0, 0, TAU); else ctx.arc(3, -22, 6, .2, 2.9);
      ctx.stroke();
      ctx.fillStyle = '#ff7aa2aa'; ctx.beginPath(); ctx.ellipse(-12, -21, 4, 2.6, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    function draw() {
      bg();
      const sh = S.shake ? shake : 0;
      ctx.save(); ctx.translate(sh ? rnd(-sh, sh) : 0, (sh ? rnd(-sh, sh) : 0) + cam);
      const a = ctx.createLinearGradient(0, GY, 0, H + 100); a.addColorStop(0, '#3a1f6b'); a.addColorStop(1, '#0d0620');
      ctx.fillStyle = a; ctx.fillRect(-30, GY, W + 60, H);                 // bottomless pit
      for (const s of segs) drawSeg(s);
      for (const s of segs) for (const o of s.obs) drawObs(s, o);
      for (const c of coins) drawCoin(c);
      drawPlayer();
      for (const q of parts) {
        ctx.globalAlpha = Math.min(1, q.life / q.max * 1.5);
        if (q.txt) { ctx.font = '900 20px "Trebuchet MS",sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = '#2a1458'; ctx.strokeText(q.txt, q.x, q.y); ctx.fillStyle = q.col; ctx.fillText(q.txt, q.x, q.y); }
        else { ctx.fillStyle = q.col; ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size); }
      }
      ctx.globalAlpha = 1; ctx.restore();
      if (gravA > .01) {                                                   // ceiling for reverse gravity
        ctx.globalAlpha = gravA; ctx.fillStyle = '#6b4a8c'; ctx.fillRect(0, -40, W, CEIL + 26);
        ctx.fillStyle = '#b58cff'; ctx.fillRect(0, CEIL - 14, W, 14); ctx.globalAlpha = 1;
      }
      if (cue) {                                                           // red pulse = danger incoming
        const al = .22 + .18 * Math.sin(T * 20), g = ctx.createRadialGradient(W / 2, H / 2, H * .35, W / 2, H / 2, H * .95);
        g.addColorStop(0, 'rgba(255,40,90,0)'); g.addColorStop(1, `rgba(255,40,90,${al})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
      if (boostOn) { ctx.fillStyle = 'rgba(255,255,255,.35)'; for (let i = 0; i < 9; i++) ctx.fillRect(((i * 211 - T * 1800) % (W + 200) + W + 200) % (W + 200) - 100, 40 + i * 52 % 380, 90, 3); }
      if (banner) {
        const b = banner, al = Math.max(0, Math.min(1, b.t * 6, (b.dur - b.t) * 3)), k = 1 + .3 * Math.max(0, 1 - b.t * 7);
        ctx.save(); ctx.globalAlpha = al; ctx.translate(W / 2, 100); ctx.scale(k, k);
        ctx.font = '900 34px "Trebuchet MS",Verdana,sans-serif'; ctx.textAlign = 'center'; ctx.lineJoin = 'round'; ctx.lineWidth = 8; ctx.strokeStyle = '#2a1458';
        ctx.strokeText(b.text, 0, 0); ctx.fillStyle = b.col; ctx.fillText(b.text, 0, 0); ctx.restore();
      }
    }
    
    /* ---------- flow control ---------- */
    function labels() {
      const n = { sfx: 'SOUND FX', music: 'MUSIC', shake: 'SCREEN SHAKE' };
      document.querySelectorAll('.tg').forEach(b => { b.textContent = n[b.dataset.k] + ': ' + (S[b.dataset.k] ? 'ON' : 'OFF'); });
    }
    function menuStats() { $('mBest').textContent = best; $('mCoins').textContent = bank; }
    function startGame() {
      initAudio(); if (ac && state === 'pause') ac.resume();
      reset(); state = 'play'; show(null); hudOn(true); hc = {}; say('SPACE / TAP TO JUMP', '#ffffff'); last = performance.now();
    }
    function toMenu() {
      if (state === 'play' || state === 'pause') commit();
      if (ac) ac.resume();
      reset(); state = 'menu'; menuStats(); hudOn(false); show('menu');
    }
    function pause() { if (state !== 'play') return; state = 'pause'; show('pause'); if (ac) ac.suspend(); }
    function resume() { if (state !== 'pause') return; state = 'play'; show(null); last = performance.now(); if (ac) ac.resume(); }
    const ACT = {
      play: startGame, menu: toMenu, pause, resume,
      how: () => show('how'), set: () => show('set'),
      tg: b => { const k = b.dataset.k; S[k] = !S[k]; store.set('set', S); labels(); if (k === 'music') S.music ? startMusic() : stopMusic(); }
    };
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      initAudio(); sfx.click(); b.blur(); ACT[b.dataset.act](b);
    });
    addEventListener('keydown', e => {
      const k = e.code;
      if (k === 'Space' || k === 'ArrowUp' || k === 'KeyW') {
        e.preventDefault(); if (e.repeat) return; initAudio();
        if (state === 'play') jump(); else if ((state === 'menu' && cur === 'menu') || state === 'over') startGame();
      } else if (k === 'Escape' || k === 'KeyP') {
        if (state === 'play') pause(); else if (state === 'pause') resume(); else if (cur === 'how' || cur === 'set') show('menu');
      }
    });
    cv.addEventListener('pointerdown', e => { e.preventDefault(); initAudio(); jump(); });
    addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
    addEventListener('blur', pause);
    
    function fit() {
      const iw = innerWidth, ih = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
      W = Math.round(Math.max(640, Math.min(1100, H * iw / ih))); scale = Math.min(iw / W, ih / H);
      stage.style.width = W * scale + 'px'; stage.style.height = H * scale + 'px'; stage.style.fontSize = Math.max(11, 16 * scale) + 'px';
      cv.width = Math.round(W * scale * dpr); cv.height = Math.round(H * scale * dpr);
      ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
    }
    function frame(now) {
      requestAnimationFrame(frame);                                         // the one and only loop
      const dt = Math.max(0, Math.min(.033, (now - last) / 1000)) || 0; last = now;
      if (state === 'play' || state === 'dying') update(dt);
      else if (state === 'menu') { T += dt; scroll += 40 * dt; P.x = bx(); P.sy = 1 + Math.sin(T * 3) * .03; updParts(dt, 0); }
      draw();
    }
    labels(); menuStats(); fit(); addEventListener('resize', fit); reset(); show('menu'); hudOn(false);
    last = performance.now(); requestAnimationFrame(frame);
    })();