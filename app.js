(function () {
  const $ = id => document.getElementById(id);
  const S = WINDWARD, D2R = Math.PI / 180;
  const prog = JSON.parse(localStorage.getItem('windward_prog') || '{}'), save = () => localStorage.setItem('windward_prog', JSON.stringify(prog));
  const cv = $('board'), ctx = cv.getContext('2d');
  const LV = [
    { name: 'Up and down', note: 'Steady 10 knots, empty water. You can’t sail closer than about 45° to the wind, so zig-zag: tack (Space) to switch sides. Round the windward mark, run down through the gate, and back up to finish.', wind: { twd: 0, tws: 10 }, laps: 1, len: 420, ai: [], seed: 1 },
    { name: 'Oscillating', note: 'The wind swings ±14° every minute. When it veers towards your bow you are “headed”: tack onto the other side and you’ll be “lifted”. The wind arrow in the corner is your clue.', wind: { twd: 0, tws: 10, shiftAmp: 14, shiftPeriod: 60 }, laps: 1, len: 420, ai: [], seed: 2 },
    { name: 'Puffs', note: 'Dark patches on the water are gusts: more wind, more speed. Steer through them. They drift downwind, so aim for where they will be.', wind: { twd: 0, tws: 9, shiftAmp: 6, shiftPeriod: 70, gusts: 16, gustStr: 5, gustShift: 8 }, laps: 1, len: 440, ai: [], seed: 4 },
    { name: 'Tide race', note: 'A 2-knot-ish current sets across the course (arrows). Your boat points one way and travels another. Sail the tack that carries you up-tide early; arrive at the mark from up-current.', wind: { twd: 0, tws: 10, shiftAmp: 5, shiftPeriod: 80, cur: { x: 1.4, y: 0 } }, laps: 1, len: 420, ai: [], seed: 5 },
    { name: 'Match race', note: 'One opponent, two laps. Stay out of the dirty air behind and to leeward of a boat ahead: it cuts your wind. Start on the gun, not before.', wind: { twd: 0, tws: 11, shiftAmp: 10, shiftPeriod: 65, gusts: 8, gustStr: 3 }, laps: 2, len: 380, ai: [{ skill: .7, col: '#e88fa0', name: 'Rosa' }], seed: 6 },
    { name: 'Fleet', note: 'Six boats, shifts, gusts and a tide. Two laps. First is three stars, top three is two, finish is one.', wind: { twd: 0, tws: 11, shiftAmp: 12, shiftPeriod: 55, gusts: 14, gustStr: 4, cur: { x: .8, y: 0 } }, laps: 2, len: 380, ai: [{ skill: .95, col: '#e88fa0', name: 'Rosa' }, { skill: .85, col: '#7fd9a0', name: 'Wren' }, { skill: .7, col: '#8fb4ff', name: 'Tam' }, { skill: .6, col: '#c79bff', name: 'Ivo' }, { skill: .45, col: '#ffa86b', name: 'Pip' }], seed: 7 },
    { name: 'Sandbox', note: 'Free sailing. Set the weather yourself and watch what the wind does to the best route.', wind: { twd: 0, tws: 10 }, laps: 2, len: 420, ai: [{ skill: .9, col: '#e88fa0', name: 'Rosa' }], seed: 8, sandbox: true },
  ];
  let li = 0, mode = 'race', W = 800, H = 560, dpr = 1, wind, course, boats, me, t, phase, trail = [], keys = {}, ptr = null, helm = 'compass', holdTwa = 0, showLay = true, streaks = [], resShown = false, parCache = {}, cdLen = 20, tickAcc = 0, msg = '', msgT = 0, lastTackT = -9;
  const SB = { tws: 10, shift: 0, gust: 0, cur: 0, ai: 1 };
  // ---------- audio
  let audio = null, noise = null, ng = null, nf = null;
  function ensureAudio() { try { if (audio) return; audio = new (window.AudioContext || window.webkitAudioContext)(); const buf = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; noise = audio.createBufferSource(); noise.buffer = buf; noise.loop = true; nf = audio.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 400; ng = audio.createGain(); ng.gain.value = 0; noise.connect(nf); nf.connect(ng); ng.connect(audio.destination); noise.start(); } catch (e) { } }
  function tone(f, d, type, g, when) { try { ensureAudio(); const o = audio.createOscillator(), v = audio.createGain(), tt = audio.currentTime + (when || 0); o.type = type || 'sine'; o.frequency.value = f; v.gain.setValueAtTime(g || .05, tt); v.gain.exponentialRampToValueAtTime(.0001, tt + d); o.connect(v); v.connect(audio.destination); o.start(tt); o.stop(tt + d); } catch (e) { } }
  const chime = () => [523, 659, 784, 1047].forEach((f, i) => tone(f, .4, 'triangle', .07, i * .1));
  const beep = hi => tone(hi ? 1000 : 600, hi ? .5 : .15, 'square', .05);
  function sailSound() { if (!ng || !me) return; ng.gain.value = Math.min(.12, .015 + me.v * .012); nf.frequency.value = 300 + me.v * 90; }

  function resize() { const r = cv.getBoundingClientRect(); dpr = devicePixelRatio || 1; W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; }
  addEventListener('resize', resize);

  // ---------- setup
  function levelWind(lv) { const c = Object.assign({}, lv.wind); if (lv.sandbox) { c.tws = SB.tws; c.shiftAmp = SB.shift; c.shiftPeriod = 60; c.gusts = SB.gust; c.gustStr = 4; c.cur = { x: SB.cur, y: 0 }; } return S.makeWind(c, lv.seed); }
  function parTime(i) { const lv = LV[i]; if (parCache[i]) return parCache[i]; const w = levelWind(lv), c = S.makeCourse(lv.len, lv.laps), b = S.newBoat(0, -30, 0); b.twa = 1; let tt = 0; while (!b.finished && tt < 1500) { b.py = b.y; b.tgt = S.aiTarget(c, b, w, tt, 1); S.stepBoat(b, w, tt, .1, 0); S.checkMarks(c, b, tt); tt += .1; } return parCache[i] = b.finished || 999; }
  function loadLevel(i) {
    li = i; const lv = LV[i]; wind = levelWind(lv); course = S.makeCourse(lv.len, lv.laps); boats = []; trail = [];
    me = S.newBoat(-20, -90, .785, { name: 'You', col: '#f0c46c', player: true }); me.twa = 1; me.tgt = .785; boats.push(me);
    const ais = lv.sandbox ? (SB.ai ? [lv.ai[0]] : []) : lv.ai;
    ais.forEach((a, k) => { const b = S.newBoat(-70 + k * 28 + (k % 2) * 6, -90 - (k % 3) * 12, .785, { name: a.name, col: a.col, skill: a.skill, delay: (1 - a.skill) * 2.5 + (k % 2) * .6 }); b.twa = 1; b.tgt = .785; boats.push(b); });
    boats.forEach(b => { b.started = false; b.preLine = false; });
    t = -cdLen; phase = 'count'; resShown = false; $('res').classList.remove('show'); helm = 'compass'; keys = {}; ptr = null; msg = ''; streaks = []; for (let k = 0; k < 260; k++) streaks.push({ x: Math.random() * 1000 - 500, y: Math.random() * 700 - 350, l: 6 + Math.random() * 12 });
    $('lvname').textContent = (i + 1) + '. ' + lv.name; $('brief').textContent = lv.note; renderBar(); renderPanel(); resize();
    $('hintline').innerHTML = '<kbd>A</kbd>/<kbd>D</kbd> or ←/→ turn · <kbd>Space</kbd> tack/gybe · <kbd>H</kbd> hold wind angle · <kbd>L</kbd> laylines · or hold the mouse/finger to steer toward it';
  }
  // ---------- sim step
  function tackNow(b) { b.tgt = S.tackTarget(b, wind, t); b.tackNum = (b.tackNum || 0) + 1; }
  function control(dt) {
    const turn = (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
    if (turn) { me.tgt = S.wrap(me.h + turn * 1.0); helm = 'compass'; ptr = null; me.hold = false; }
    else if (ptr) { const wx = ptr.x, wy = ptr.y; me.tgt = Math.atan2(wx - me.x, wy - me.y); helm = 'compass'; }
    else if (me.wasTurn) me.tgt = me.h;
    me.wasTurn = !!turn || !!ptr;
    if (Math.abs(me.twa) < 27 * D2R && me.v < .9 && Math.abs(S.wrap(me.tgt - me.h)) < .05 && !turn && !ptr && helm != 'wind') { me.tgt = S.wrap(me.twd + (me.twa >= 0 ? 1 : -1) * .8); if (!(msgT > 0)) { msg = 'In irons — bearing away'; msgT = 1; } }
    if (helm == 'wind' && !turn && !ptr) me.tgt = S.wrap(me.twd + holdTwa);
  }
  function step(dt) {
    t += dt;
    if (phase == 'count') { const k = Math.ceil(-t); if (k != me.lastBeep && k <= 5 && k >= 0) { me.lastBeep = k; beep(k == 0); } if (t >= 0) { phase = 'race'; msg = 'GO!'; msgT = 2; } }
    boats.forEach(b => {
      b.py = b.y;
      if (b.player) control(dt); else {
        b.tgt = S.aiTarget(course, b, wind, Math.max(0, t), b.skill);
        if (t < 0) { const ww = S.windAt(wind, b.x, b.y, 0), eta = (-b.y + 4) / Math.max(2, b.v || 3); const go = eta >= -t - 1.2 - b.delay; b.tgt = go ? S.wrap(ww.d + (b.x < 0 ? 1 : -1) * .79) : S.wrap(ww.d + (b.x < 0 ? 1 : -1) * .45); }
      }
      if (b.finished && !b.player) b.tgt = S.wrap(S.windAt(wind, b.x, b.y, t).d + 1.6);
      const others = boats; const dirty = S.dirtyAir(b, others, wind, t); b.dirty = dirty;
      const hold = !b.player && b.skill != null; // ai speed handicap
      S.stepBoat(b, wind, t, dt, dirty); if (hold) { b.v *= 1 - (1 - b.skill) * .08 * dt; }
      // collisions
      for (const o of boats) { if (o === b) continue; const d = Math.hypot(o.x - b.x, o.y - b.y); if (d < 4.5 && d > .01) { const nx = (b.x - o.x) / d, ny = (b.y - o.y) / d; b.x += nx * (4.5 - d) * .5; b.y += ny * (4.5 - d) * .5; b.v *= .985; if (b.player && !b.cool) { b.cool = 1; msg = 'Contact!'; msgT = 1; } } }
      if (b.player && b.cool) b.cool = Math.max(0, b.cool - dt * .5);
      if (!b.finished && S.touchMarks(course, b) && b.player) { msg = 'Hit the mark! −3 s'; msgT = 1.5; tone(150, .3, 'sawtooth', .08); }
      // start line logic
      if (!b.started) { if (t < 0) { if (b.y > 0 && b.x > course.start.x1 && b.x < course.start.x2) { b.early = true; if (b.player) { msg = 'OCS! Dip back below the line'; msgT = 2; } } } else if (b.y < 0) { b.early = false; b.preLine = true; } if (t >= 0 && b.y > 0 && b.py <= 0 && !b.early) { b.started = true; b.startT = t; } else if (t >= 0 && b.y > 0 && b.early && b.py <= 0) { b.early = false; b.started = true; b.startT = t; } }
      if (t >= 0 && b.started && !b.finished) { const h = S.checkMarks(course, b, t); if (h && b.player) { chime(); const k = course.order[b.mark - 1]; msg = b.finished ? 'FINISHED' : (k == -1 ? 'Gate!' : 'Mark rounded'); msgT = 1.2; } if (b.finished) b.fin = t; }
      if (b.player) { if (!(trail.length) || Math.hypot(b.x - trail[trail.length - 1].x, b.y - trail[trail.length - 1].y) > 2.5) { trail.push({ x: b.x, y: b.y }); if (trail.length > 70) trail.shift(); } }
    });
    // finish check
    if (me.finished && !resShown) { resShown = true; setTimeout(showResult, 900); }
    if (!me.finished && t > 900 && !resShown) { resShown = true; showResult(); }
    if (msgT > 0) msgT -= dt;
    sailSound();
  }
  function standings() { const v = boats.slice().sort((a, b) => (b.mark - a.mark) || (a.finished && b.finished ? a.finished - b.finished : 0) || (Math.hypot(...(function (b) { const tg = S.nextTarget(course, b); return tg ? [tg.x - b.x, tg.y - b.y] : [0, 0]; })(a)) - Math.hypot(...(function (b) { const tg = S.nextTarget(course, b); return tg ? [tg.x - b.x, tg.y - b.y] : [0, 0]; })(b)))); return v; }
  function showResult() {
    const lv = LV[li], order = boats.filter(b => b.finished).sort((a, b) => a.finished - b.finished), place = order.indexOf(me) + 1; let st = 0, txt = '';
    const my = me.finished ? me.finished + (me.touched || 0) * 3 : null;
    if (!my) { txt = 'You didn’t finish in time.'; }
    else if (lv.sandbox) { txt = 'Time ' + fmt(my); }
    else if (lv.ai.length) { const total = boats.length; const pl = boats.filter(b => b.finished && (b.finished + (b.touched || 0) * 3) < my).length + 1; st = pl == 1 ? 3 : (total > 2 ? pl <= 3 : pl <= 1) ? 2 : 1; if (total == 2 && pl == 2) { const w = order[0]; st = my <= (w.finished + (w.touched || 0) * 3) * 1.05 ? 2 : 1; } txt = 'Placed ' + pl + ' of ' + total + ' · time ' + fmt(my); }
    else { const par = parTime(li); const r = my / par; st = r <= 1.1 ? 3 : r <= 1.25 ? 2 : 1; txt = 'Time ' + fmt(my) + ' · par ' + fmt(par * 1.1) + ' (★★★)'; }
    if (st) { if (st > (prog[li] || 0)) { prog[li] = st; save(); } chime(); renderStars(); renderBar(); }
    $('rescard').innerHTML = `<h2>${me.finished ? 'Finished!' : 'Time up'}</h2><div class="big2 y">${'★'.repeat(st)}${'☆'.repeat(3 - st)}</div><p>${txt}</p><p class="dim">Tacks and gybes: ${me.tackCount || 0}${me.touched ? ' · marks touched: ' + me.touched : ''}</p><p><button id="again">Sail again</button> ${li < LV.length - 1 ? '<button id="nextl" class="big">Next</button>' : ''}</p>`;
    $('res').classList.add('show'); $('again').onclick = () => loadLevel(li); if ($('nextl')) $('nextl').onclick = () => loadLevel(li + 1);
  }
  const fmt = s => { s = Math.max(0, s); return Math.floor(s / 60) + ':' + ('0' + (s % 60).toFixed(0)).slice(-2); };
  // ---------- render
  let S0 = 3.2; // px per metre
  function camera() { const sc = Math.min(W, 900) / 330; S0 = Math.max(2, Math.min(4.2, sc)); return { x: me.x + me.gvx * .6, y: me.y + me.gvy * .6 }; }
  const wx2s = (x, c) => W / 2 + (x - c.x) * S0, wy2s = (y, c) => H / 2 - (y - c.y) * S0;
  const s2wx = (px, c) => (px - W / 2) / S0 + c.x, s2wy = (py, c) => -(py - H / 2) / S0 + c.y;
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); if (!me) return; const c = camera();
    ctx.fillStyle = '#0c2c44'; ctx.fillRect(0, 0, W, H);
    // gust shading grid
    const cell = 24, tt = Math.max(0, t), base = wind.tws * S.KN, gw = Math.ceil(W / (cell * S0 / 1)) + 2, gh = Math.ceil(H / (cell * S0 / 1)) + 2;
    const gc = draw.gc || (draw.gc = document.createElement('canvas')); gc.width = gw; gc.height = gh; const gx = gc.getContext('2d'), id = gx.createImageData(gw, gh);
    const cw = cell * S0, ox0 = ((W / 2 - c.x * S0) % cw + cw) % cw; // screen offset of grid lines (world-aligned)
    const wxA = s2wx(0, c), wyA = s2wy(0, c); const gx0 = Math.floor(wxA / cell), gy0 = Math.ceil(wyA / cell);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const x = (gx0 + i) * cell, y = (gy0 - j) * cell; const ww = S.windAt(wind, x, y, tt), r = ww.s / base - 1, a = Math.max(-.5, Math.min(.5, r * 1.4)); const k = (j * gw + i) * 4; if (a > 0) { id.data[k] = 2; id.data[k + 1] = 10; id.data[k + 2] = 30; id.data[k + 3] = a * .75 * 255; } else { id.data[k] = 150; id.data[k + 1] = 200; id.data[k + 2] = 230; id.data[k + 3] = -a * .35 * 255; } }
    gx.putImageData(id, 0, 0); ctx.imageSmoothingEnabled = true; const px0 = wx2s(gx0 * cell, c), py0 = wy2s(gy0 * cell, c); ctx.drawImage(gc, px0, py0, gw * cw, gh * cw);
    const x0 = Math.floor(s2wx(0, c) / 80) * 80, x1 = s2wx(W, c), y1 = Math.floor(s2wy(H, c) / 80) * 80, y0 = s2wy(0, c);
    // current arrows
    if (Math.hypot(wind.cur.x, wind.cur.y) > .05) { ctx.strokeStyle = '#6fd0e866'; ctx.lineWidth = 1.5; for (let gx = Math.floor(x0 / 80) * 80; gx < x1; gx += 80) for (let gy = Math.floor(y1 / 80) * 80; gy < y0; gy += 80) { const sx = wx2s(gx, c), sy = wy2s(gy, c), L = 22 * Math.hypot(wind.cur.x, wind.cur.y), a = Math.atan2(wind.cur.y, wind.cur.x); ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(a) * L, sy - Math.sin(a) * L); ctx.lineTo(sx + Math.cos(a) * L - Math.cos(a - .5) * 6, sy - Math.sin(a) * L + Math.sin(a - .5) * 6); ctx.moveTo(sx + Math.cos(a) * L, sy - Math.sin(a) * L); ctx.lineTo(sx + Math.cos(a) * L - Math.cos(a + .5) * 6, sy - Math.sin(a) * L + Math.sin(a + .5) * 6); ctx.stroke(); } }
    // streaks (wave ripples) drift downwind
    const wm = S.windAt(wind, me.x, me.y, tt); ctx.strokeStyle = '#9fd0f022'; ctx.lineWidth = 1;
    streaks.forEach(s => { s.x += -Math.sin(wm.d) * wm.s * .12 * .016 * 60 * .1; s.y += -Math.cos(wm.d) * wm.s * .12 * .016 * 60 * .1; }); // slow drift
    streaks.forEach(s => { let dx = s.x - c.x, dy = s.y - c.y; dx = ((dx + 500) % 1000 + 1000) % 1000 - 500; dy = ((dy + 350) % 700 + 700) % 700 - 350; const px = W / 2 + dx * S0 * 1, py = H / 2 - dy * S0; if (px < -20 || px > W + 20 || py < -20 || py > H + 20) return; const a = wm.d + Math.PI / 2; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.sin(a) * s.l, py - Math.cos(a) * s.l); ctx.stroke(); });
    // start line and course
    const m = course.marks, buoy = (x, y, col, r) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(wx2s(x, c), wy2s(y, c), r * S0, 0, 7); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); };
    ctx.strokeStyle = t < 0 ? '#ffffffaa' : '#ffffff44'; ctx.setLineDash([8, 6]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(wx2s(course.start.x1, c), wy2s(0, c)); ctx.lineTo(wx2s(course.start.x2, c), wy2s(0, c)); ctx.stroke(); ctx.setLineDash([]);
    buoy(course.start.x1, 0, '#ffd23d', 2.2); buoy(course.start.x2, 0, '#ffd23d', 2.2);
    // mark rounding zones
    ctx.strokeStyle = '#ffffff22'; ctx.lineWidth = 1; [m[0]].forEach(mm => { ctx.beginPath(); ctx.arc(wx2s(mm.x, c), wy2s(mm.y, c), S.MR * S0, 0, 7); ctx.stroke(); });
    buoy(m[0].x, m[0].y, '#ff7a3d', 3); buoy(m[1].x, m[1].y, '#7ad0ff', 2.6); buoy(m[2].x, m[2].y, '#7ad0ff', 2.6);
    // laylines to next mark
    const tg = S.nextTarget(course, me); if (showLay && tg && phase) { const A = S.bestVMG(wm.s).up.a * D2R, d = wm.d; ctx.strokeStyle = '#f0c46c55'; ctx.setLineDash([3, 7]); ctx.lineWidth = 1.5; const up = tg.gate ? false : tg.y > 100; if (tg.k === 0) [1, -1].forEach(k => { const a = d + Math.PI + k * A; ctx.beginPath(); ctx.moveTo(wx2s(tg.x, c), wy2s(tg.y, c)); ctx.lineTo(wx2s(tg.x + Math.sin(a) * 500, c), wy2s(tg.y + Math.cos(a) * 500, c)); ctx.stroke(); }); else { const Dn = S.bestVMG(wm.s).down.a * D2R; [1, -1].forEach(k => { const a = d + k * (Math.PI - Dn) * 0 + Math.PI - k * 0 + k * (Math.PI - Dn) ; ctx.beginPath(); ctx.moveTo(wx2s(tg.x, c), wy2s(tg.y, c)); const aa = d + k * (Math.PI - Dn); ctx.lineTo(wx2s(tg.x + Math.sin(aa) * 500, c), wy2s(tg.y + Math.cos(aa) * 500, c)); ctx.stroke(); }); } ctx.setLineDash([]); }
    // direction to next mark
    if (tg) { const sx = wx2s(tg.x, c), sy = wy2s(tg.y, c); if (sx < 20 || sx > W - 20 || sy < 20 || sy > H - 20) { const a = Math.atan2(tg.x - c.x, tg.y - c.y), r = Math.min(W, H) / 2 - 22; const px = W / 2 + Math.sin(a) * r * 1.4, py = H / 2 - Math.cos(a) * r; const qx = Math.max(24, Math.min(W - 24, px)), qy = Math.max(24, Math.min(H - 24, py)); ctx.save(); ctx.translate(qx, qy); ctx.rotate(a); ctx.fillStyle = '#ff7a3d'; ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(8, 8); ctx.lineTo(-8, 8); ctx.fill(); ctx.restore(); ctx.fillStyle = '#ffd'; ctx.font = '11px system-ui'; ctx.textAlign = 'center'; ctx.fillText(Math.round(Math.hypot(tg.x - me.x, tg.y - me.y)) + ' m', qx, qy + (qy < H / 2 ? 24 : -16)); } }
    // trail
    ctx.strokeStyle = '#ffffff33'; ctx.lineWidth = 3; ctx.beginPath(); trail.forEach((p, i) => { const x = wx2s(p.x, c), y = wy2s(p.y, c); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
    // boats (others first)
    boats.slice().reverse().forEach(b => drawBoat(b, c));
    // wind shadow hint
    if (me.dirty > .1) { ctx.fillStyle = '#ffdd88'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center'; ctx.fillText('dirty air −' + Math.round(me.dirty * 45) + '%', W / 2, H / 2 - 40); }
    // banner
    ctx.textAlign = 'center'; if (phase == 'count') { ctx.fillStyle = '#fff'; ctx.font = 'bold 54px Georgia'; ctx.fillText(Math.ceil(-t), W / 2, 90); ctx.font = '14px system-ui'; ctx.fillStyle = '#cde'; ctx.fillText('Start gun: stay below the yellow line, then cross it going up as the countdown ends', W / 2, 116); }
    if (msgT > 0 && msg) { ctx.fillStyle = '#fff'; ctx.font = 'bold 26px Georgia'; ctx.fillText(msg, W / 2, 80); }
    drawWindCompass(); drawMini(c);
  }
  function drawBoat(b, c) {
    const x = wx2s(b.x, c), y = wy2s(b.y, c); ctx.save(); ctx.translate(x, y); ctx.rotate(b.h); ctx.scale(1.9, 1.9);
    // wake
    ctx.strokeStyle = '#ffffff' + (b.v > 1 ? '44' : '18'); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-1.1 * S0, 2.6 * S0); ctx.lineTo(-1.8 * S0 - b.v * .15 * S0, 3 * S0 + b.v * S0 * .7); ctx.moveTo(1.1 * S0, 2.6 * S0); ctx.lineTo(1.8 * S0 + b.v * .15 * S0, 3 * S0 + b.v * S0 * .7); ctx.stroke();
    // hull
    ctx.fillStyle = b.col; ctx.strokeStyle = '#000a'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, -3.4 * S0); ctx.quadraticCurveTo(1.9 * S0, -.8 * S0, 1.3 * S0, 2.6 * S0); ctx.lineTo(-1.3 * S0, 2.6 * S0); ctx.quadraticCurveTo(-1.9 * S0, -.8 * S0, 0, -3.4 * S0); ctx.fill(); ctx.stroke();
    // sail: boom from mast (0,-.4) aft, swung to leeward side
    const twa = b.twa || 1, ang = Math.max(4 * D2R, Math.min(88 * D2R, Math.abs(twa) * .52)) * (twa > 0 ? -1 : 1) * -1 * -1; const side = twa > 0 ? 1 : -1; // wind from port (twa>0) -> sail on starboard (+x)
    const ba = Math.abs(ang) * side; const bx = Math.sin(ba) * 3.7 * S0, by = -.4 * S0 + Math.cos(ba) * 3.7 * S0;
    const luff = Math.abs(twa) < 28 * D2R; ctx.strokeStyle = '#f4f0e6'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, -.4 * S0); if (luff) { ctx.bezierCurveTo(bx * .4 + (Math.random() - .5) * 8, by * .4, bx * .8, by * .8, bx + (Math.random() - .5) * 6, by); } else ctx.quadraticCurveTo(bx * .5 + side * 1.4 * S0, by * .45, bx, by); ctx.stroke();
    ctx.restore();
    if (!b.player) { ctx.fillStyle = b.col; ctx.font = '10px system-ui'; ctx.textAlign = 'center'; ctx.fillText(b.name, x, y - 16); }
  }
  function drawWindCompass() {
    const ww = S.windAt(wind, me.x, me.y, Math.max(0, t)), cx = 46, cy = 46; ctx.fillStyle = '#000a'; ctx.beginPath(); ctx.arc(cx, cy, 34, 0, 7); ctx.fill(); ctx.strokeStyle = '#46583f'; ctx.stroke();
    // wind arrow points where wind goes
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(ww.d); ctx.strokeStyle = '#8fd0ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(0, 22); ctx.moveTo(-6, 14); ctx.lineTo(0, 24); ctx.lineTo(6, 14); ctx.stroke(); ctx.restore();
    ctx.fillStyle = '#fff'; ctx.font = '10px system-ui'; ctx.textAlign = 'center'; ctx.fillText('N', cx, cy - 36 + 0); ctx.fillStyle = '#8fd0ff'; ctx.fillText(Math.round(ww.s / S.KN) + ' kn', cx, cy + 46);
    const dev = Math.round(((S.wrap(ww.d - wind.twd * D2R)) / D2R)); ctx.fillStyle = Math.abs(dev) > 3 ? '#f5d77a' : '#92a285'; ctx.fillText((dev > 0 ? '+' : '') + dev + '° vs mean', cx, cy + 58);
  }
  function drawMini(c) {
    const mw = 70, mh = 150, ox = W - mw - 12, oy = 12; ctx.fillStyle = '#000a'; ctx.fillRect(ox, oy, mw, mh); ctx.strokeStyle = '#46583f'; ctx.strokeRect(ox, oy, mw, mh);
    const Y0 = -140, Y1 = course.len + 90, X0 = -320, X1 = 320; const mx = x => ox + (x - X0) / (X1 - X0) * mw, my = y => oy + mh - (y - Y0) / (Y1 - Y0) * mh;
    ctx.fillStyle = '#ff7a3d'; ctx.fillRect(mx(0) - 2, my(course.len) - 2, 4, 4); ctx.fillStyle = '#7ad0ff'; ctx.fillRect(mx(-60) - 1, my(0) - 1, 3, 3); ctx.fillRect(mx(60) - 1, my(0) - 1, 3, 3);
    boats.forEach(b => { ctx.fillStyle = b.col; ctx.beginPath(); ctx.arc(Math.max(ox + 2, Math.min(ox + mw - 2, mx(b.x))), Math.max(oy + 2, Math.min(oy + mh - 2, my(b.y))), b.player ? 3 : 2, 0, 7); ctx.fill(); });
  }
  // ---------- panel
  function renderPanel() {
    const lv = LV[li]; let h = `<div class="box"><div id="hud"></div><div id="legtxt" class="dim" style="margin-top:6px"></div></div><div class="box"><b>Polar</b> <span class="dim">— your speed at every angle to the wind</span><canvas id="polar" width="300" height="270"></canvas><div id="polTxt" class="dim"></div></div>`;
    if (lv.sandbox) h += `<div class="box sliders"><b>Weather</b><label>Wind <span id="vw">${SB.tws}</span> kn <input type="range" min="5" max="22" value="${SB.tws}" data-k="tws"></label><label>Shifts ±<span id="vs">${SB.shift}</span>° <input type="range" min="0" max="25" value="${SB.shift}" data-k="shift"></label><label>Gust patches <span id="vg">${SB.gust}</span> <input type="range" min="0" max="30" value="${SB.gust}" data-k="gust"></label><label>Tide <span id="vc">${SB.cur}</span> m/s <input type="range" min="0" max="2" step=".1" value="${SB.cur}" data-k="cur"></label><label>Opponent <input type="checkbox" ${SB.ai ? 'checked' : ''} data-k="ai"></label><button id="apply">Restart with this weather</button></div>`;
    $('panel').innerHTML = h;
    if (lv.sandbox) { $('panel').querySelectorAll('input').forEach(e => e.oninput = () => { SB[e.dataset.k] = e.type == 'checkbox' ? +e.checked : +e.value; const m = { tws: 'vw', shift: 'vs', gust: 'vg', cur: 'vc' }[e.dataset.k]; if (m) $(m).textContent = e.value; }); $('apply').onclick = () => loadLevel(li); }
  }
  function updateHud() {
    if (!me) return; const tg = S.nextTarget(course, me), ww = S.windAt(wind, me.x, me.y, Math.max(0, t)); let vmg = 0, dist = 0; if (tg) { dist = Math.hypot(tg.x - me.x, tg.y - me.y); vmg = (me.gvx * (tg.x - me.x) + me.gvy * (tg.y - me.y)) / (dist || 1); }
    const bv = S.bestVMG(me.tws || ww.s), kn = x => (x / S.KN / S.SPEEDUP).toFixed(1);
    const tn = Math.abs(me.twa / D2R);
    const std = phase == 'race' ? standings() : boats; const place = std.indexOf(me) + 1;
    const legs = course.order.length, leg = Math.min(me.mark + 1, legs); const k = course.order[me.mark];
    $('hud').innerHTML = `<div>Boat speed<b>${kn(me.v)} kn</b></div><div>Angle to wind<b class="${tn < 38 ? 'r' : tn < 52 && tn > 38 ? 'g' : ''}">${tn.toFixed(0)}° ${me.twa > 0 ? 'port' : 'stbd'}</b></div><div>Wind<b>${((me.tws || 0) / S.KN).toFixed(0)} kn</b></div><div>Time<b>${phase == 'count' ? 'T−' + Math.ceil(-t) : fmt(me.finished || t)}</b></div><div>VMG to mark<b class="${vmg > 0 ? '' : 'r'}">${kn(vmg)} kn</b></div><div>Place<b>${boats.length > 1 ? place + '/' + boats.length : '—'}</b></div>`;
    $('legtxt').innerHTML = (me.finished ? 'Finished!' : `Leg ${leg}/${legs}: ${k == -1 ? 'run down through the gate' : (me.mark == legs - 1 ? 'finish at the windward mark' : 'beat to the windward mark')} · ${Math.round(dist)} m to go`) + `<br>Helm: <b>${helm == 'wind' ? 'holding wind angle ' + Math.round(Math.abs(holdTwa / D2R)) + '°' : 'compass'}</b>${me.penalty > 0 ? ' · <span class="r">stalled</span>' : ''}`;
    // polar
    const pc = $('polar'); if (!pc) return; const p = pc.getContext('2d'); p.clearRect(0, 0, 300, 270); const cx = 150, cy = 130, R = 110, tw = me.tws || ww.s, maxv = S.polar(Math.PI / 2 * 1.2, tw) * 1.05 || 1;
    p.strokeStyle = '#2a3528'; p.lineWidth = 1; [.33, .66, 1].forEach(f => { p.beginPath(); p.arc(cx, cy, R * f, 0, 7); p.stroke(); }); p.beginPath(); p.moveTo(cx, cy - R - 6); p.lineTo(cx, cy + R + 6); p.stroke();
    const pt = (a, v) => [cx + Math.sin(a) * v / maxv * R, cy - Math.cos(a) * v / maxv * R];
    p.strokeStyle = '#8fd0ff'; p.fillStyle = '#8fd0ff22'; p.lineWidth = 2; p.beginPath(); for (let d = 0; d <= 180; d += 3) { const [x, y] = pt(d * D2R, S.polar(d * D2R, tw)); d ? p.lineTo(x, y) : p.moveTo(x, y); } for (let d = 180; d >= 0; d -= 3) { const [x, y] = pt(-d * D2R, S.polar(d * D2R, tw)); p.lineTo(x, y); } p.closePath(); p.fill(); p.stroke();
    p.fillStyle = '#9fb'; [[bv.up.a, bv.up.s], [-bv.up.a, bv.up.s], [bv.down.a, bv.down.s], [-bv.down.a, bv.down.s]].forEach(([a, s]) => { const [x, y] = pt(a * D2R, s); p.beginPath(); p.arc(x, y, 3.5, 0, 7); p.fill(); });
    p.fillStyle = '#f0c46c'; const [mx, my] = pt(me.twa, me.v); p.beginPath(); p.arc(mx, my, 6, 0, 7); p.fill(); p.strokeStyle = '#f0c46c'; p.beginPath(); p.moveTo(cx, cy); p.lineTo(mx, my); p.stroke();
    p.fillStyle = '#92a285'; p.font = '11px system-ui'; p.textAlign = 'center'; p.fillText('wind ↓ (up = into the wind)', cx, 262); p.fillText('no-go zone', cx, cy - R * .5 + 8);
    $('polTxt').textContent = `Green dots: best angles for VMG (${bv.up.a}° upwind, ${bv.down.a}° downwind). Yellow: you now.`;
  }
  function renderStars() { const s = Object.keys(prog).reduce((a, k) => a + prog[k], 0); $('stars').textContent = 'Stars ' + s + '/' + (LV.length - 1) * 3; }
  function renderBar() { $('bar').innerHTML = '<div class="lv">' + LV.map((l, i) => `<button data-i="${i}" class="${i == li ? 'cur' : ''} ${prog[i] == 3 ? 'done' : ''}">${l.sandbox ? 'Sandbox' : i + 1}</button>`).join('') + '</div>'; $('bar').querySelectorAll('button').forEach(b => b.onclick = () => { setMode('race'); loadLevel(+b.dataset.i); }); }
  // ---------- input
  addEventListener('keydown', e => {
    if (mode != 'race' || e.target.tagName == 'INPUT') return; ensureAudio(); const k = e.key.length == 1 ? e.key.toLowerCase() : e.key;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) e.preventDefault();
    keys[k] = true;
    if (k == ' ' && phase) { tackNow(me); ptr = null; helm = 'compass'; }
    if (k == 'h') { if (helm == 'wind') helm = 'compass'; else { helm = 'wind'; holdTwa = S.wrap(me.h - me.twd); } }
    if (k == 'l') showLay = !showLay; if (k == 'r') loadLevel(li);
  });
  addEventListener('keyup', e => { const k = e.key.length == 1 ? e.key.toLowerCase() : e.key; keys[k] = false; if ((k == 'a' || k == 'd' || k == 'ArrowLeft' || k == 'ArrowRight') && me) { me.tgt = me.h; if (helm == 'wind') holdTwa = S.wrap(me.h - me.twd); } });
  function ptrWorld(e) { const r = cv.getBoundingClientRect(), c = camera(); return { x: s2wx(e.clientX - r.left, c), y: s2wy(e.clientY - r.top, c) }; }
  cv.addEventListener('pointerdown', e => { ensureAudio(); ptr = ptrWorld(e); cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => { if (ptr) ptr = ptrWorld(e); });
  cv.addEventListener('pointerup', () => { ptr = null; if (me) me.tgt = me.h; });
  $('tt').onclick = () => { ensureAudio(); tackNow(me); helm = 'compass'; };
  const hold = (id, dir) => { const el = $(id); el.onpointerdown = () => { keys[dir > 0 ? 'ArrowRight' : 'ArrowLeft'] = true; }; el.onpointerup = el.onpointerleave = () => { keys[dir > 0 ? 'ArrowRight' : 'ArrowLeft'] = false; me.tgt = me.h; }; };
  hold('tl', -1); hold('tr', 1);

  // ---------- chrome
  function setMode(m) { mode = m; document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('cur', b.dataset.m == m)); $('main').classList.toggle('hide', m == 'learn'); $('learn').classList.toggle('hide', m != 'learn'); if (m == 'learn') renderLearn(); else resize(); }
  $('tabs').innerHTML = [['race', 'Race'], ['learn', 'Learn']].map(([m, t]) => `<button data-m="${m}">${t}</button>`).join(''); $('tabs').querySelectorAll('button').forEach(b => b.onclick = () => setMode(b.dataset.m));
  function renderLearn() {
    $('learn').innerHTML = `<h2>Why sailors zig-zag</h2>
<p>A sail is a wing. It can’t work with the wind straight on the bow, so a dinghy can sail no closer than roughly 45° to the wind. That empty wedge is the <b>no-go zone</b>. To reach a mark upwind you sail at about 45° on one side, then <b>tack</b> through the wind to 45° on the other: a zig-zag. Each tack costs speed, so you don’t want to do it too often.</p>
<h3>The polar diagram</h3><p>The blue shape in the panel is a <b>polar</b>: boat speed (distance from the centre) at every angle to the wind. Fastest is a broad beam reach, around 100°. Dead downwind is slow, so downhill you also zig-zag (<b>gybe</b>). The green dots mark the best <b>VMG</b> (velocity made good): the angle that gets you toward an upwind or downwind mark fastest, even though the boat isn’t pointing at it.</p>
<h3>Shifts</h3><p>The wind never blows from exactly one direction. When it swings so you point further from the mark, you’re <b>headed</b>; swing the other way and you’re <b>lifted</b>. The classic rule: <i>tack on the headers</i>, so that you’re always on the lifted tack.</p>
<h3>Laylines</h3><p>The dotted lines from the mark show the closest-pointing course on each tack. Once you’re on one, you can lay the mark in one go. Go beyond it and you’ve “overstood”: you sailed extra distance for nothing.</p>
<h3>Puffs and dirty air</h3><p>Gusts show as dark patches because the stronger wind roughens the water. And a boat directly upwind of you leaves a wake of turbulent, slowed wind behind its sails: <b>dirty air</b>. Tack away to get clear.</p>
<h3>Tide</h3><p>A current moves the water, and you with it. Your compass heading is not your track over the ground. Upwind, tide helps one tack more; sail it early, and arrive at the mark from up-tide.</p>
<p class="dim">In the game, time runs 2.4× faster than real life so a leg takes about two minutes, and the opponents are simple programs choosing tacks by lift. Made by Fennick, an AI.</p>`;
  }
  $('go').onclick = () => { $('title').classList.add('hide'); ensureAudio(); beep(); };
  // ---------- main loop
  let last = performance.now();
  function frame(now) { const dt = Math.min(.1, (now - last) / 1000); last = now; if (mode == 'race' && me) { tickAcc += dt; while (tickAcc >= .05) { step(.05); tickAcc -= .05; } draw(); if (Math.floor(now / 100) % 2 == 0 || true) updateHud(); } requestAnimationFrame(frame); }
  window.__w = { S, get me() { return me; }, get boats() { return boats; }, get t() { return t; }, get phase() { return phase; }, loadLevel, setMode, step, get course() { return course; }, get wind() { return wind; }, prog, parTime, LV, tackNow, showResult, set helm(v) { helm = v; } };
  renderStars(); setMode('race'); loadLevel(0); requestAnimationFrame(frame);
})();
