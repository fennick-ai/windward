// Windward core: wind field, polar, boat dynamics, AI, race logic. Node-testable.
(function (root) {
  const S = {};
  const D2R = Math.PI / 180, TAU = Math.PI * 2;
  S.KN = 0.5144; // m/s per knot
  S.SPEEDUP = 2.4; // game speed multiplier so legs take minutes not quarter-hours
  S.wrap = a => { a %= TAU; if (a > Math.PI) a -= TAU; if (a <= -Math.PI) a += TAU; return a; };
  let _s = 1; S.seed = s => { _s = s >>> 0 || 1; };
  S.rnd = () => { _s = (_s + 0x6D2B79F5) >>> 0; let t = _s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  // ---------- polar: fraction of true-wind speed by |TWA| (deg), a lively dinghy
  const PT = [[0, 0], [28, 0], [34, .36], [40, .52], [45, .6], [52, .66], [60, .72], [75, .8], [90, .86], [105, .9], [120, .86], [135, .78], [150, .68], [165, .6], [180, .56]];
  S.polarFrac = deg => { deg = Math.abs(deg); for (let i = 1; i < PT.length; i++) if (deg <= PT[i][0]) { const a = PT[i - 1], b = PT[i], f = (deg - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * f; } return PT[PT.length - 1][1]; };
  // boat speed (m/s, game units) for true wind angle (rad) and true wind speed (m/s)
  S.polar = (twa, tws) => { const kn = tws / S.KN, sat = 12 * Math.tanh(kn / 12) + .05 * Math.max(0, kn - 12); return S.polarFrac(Math.abs(twa) / D2R) * sat * S.KN * S.SPEEDUP * .75; };
  // best VMG angles
  S.bestVMG = tws => { let bu = { a: 0, v: 0 }, bd = { a: 0, v: 0 }; for (let d = 25; d <= 180; d += 1) { const s = S.polar(d * D2R, tws), vm = s * Math.cos(d * D2R); if (vm > bu.v) bu = { a: d, v: vm, s }; if (-vm > bd.v) bd = { a: d, v: -vm, s }; } return { up: bu, down: bd }; };

  // ---------- wind field
  // cfg: {twd, tws (kn), shiftAmp (deg), shiftPeriod (s), gusts: n, gustStr (kn), gustShift(deg), cur:{x,y} m/s, curShear}
  S.makeWind = (cfg, seed) => {
    S.seed(seed || 1); const w = Object.assign({ twd: 0, tws: 10, shiftAmp: 0, shiftPeriod: 80, gusts: 0, gustStr: 4, gustShift: 6, cur: { x: 0, y: 0 }, curShear: 0 }, cfg);
    w.shiftPhase = S.rnd() * TAU; w.blobs = [];
    for (let i = 0; i < w.gusts; i++) w.blobs.push({ x: (S.rnd() - .5) * 1400, y: (S.rnd() - .5) * 2400, r: 70 + S.rnd() * 90, ds: (S.rnd() < .65 ? 1 : -1) * (.5 + S.rnd() * .7), ph: S.rnd() * TAU, drift: 8 + S.rnd() * 6 });
    return w;
  };
  const DOM_X = 1400, DOM_Y = 2400;
  // returns {d, s} where d = direction wind comes FROM (rad compass, 0=north) and s = m/s (game units)
  S.windAt = (w, x, y, t) => {
    let d = w.twd * D2R + (w.shiftAmp * D2R) * (Math.sin(TAU * t / w.shiftPeriod + w.shiftPhase) * .75 + Math.sin(TAU * t / (w.shiftPeriod * .37) + w.shiftPhase * 2) * .25);
    let sk = w.tws;
    // gusts drift downwind: wind blows toward direction d+pi => velocity (-sin d, -cos d)
    const base = w.twd * D2R, vx = -Math.sin(base), vy = -Math.cos(base);
    for (const b of w.blobs) { let bx = b.x + vx * b.drift * t, by = b.y + vy * b.drift * t; let dx = x - bx, dy = y - by; dx -= Math.round(dx / DOM_X) * DOM_X; dy -= Math.round(dy / DOM_Y) * DOM_Y; const g = Math.exp(-(dx * dx + dy * dy) / (2 * b.r * b.r)) * (.8 + .2 * Math.sin(t * .13 + b.ph)); sk += w.gustStr * b.ds * g; d += w.gustShift * D2R * b.ds * g * (b.ph > 3 ? -1 : 1); }
    return { d, s: Math.max(1, sk) * S.KN };
  };
  S.currentAt = (w, x, y) => ({ x: w.cur.x + (w.curShear || 0) * (x / 400), y: w.cur.y });

  // ---------- boat
  S.newBoat = (x, y, h, o) => Object.assign({ x, y, h, v: 0, tgt: h, wake: 0, lastTack: -99, penalty: 0, mark: 0, finished: null, name: 'You', col: '#f0c46c', ai: null, tackCount: 0, turned: 0 }, o || {});
  const MAXTURN = 62 * D2R; // rad/s at speed
  // step boat with target heading (rad). dirty: 0..1 wind reduction from other boats
  S.stepBoat = (b, w, t, dt, dirty) => {
    const ww = S.windAt(w, b.x, b.y, t); const tws = ww.s * (1 - (dirty || 0) * .45);
    // turn toward tgt
    let dh = S.wrap(b.tgt - b.h); const rate = MAXTURN * (.55 + .45 * Math.min(1, b.v / 3)); const step = Math.max(-rate * dt, Math.min(rate * dt, dh)); b.h = S.wrap(b.h + step);
    b.turned += Math.abs(step);
    const twa = S.wrap(b.h - ww.d); const tgtV = S.polar(twa, tws);
    // bleed speed when turning, accelerate gently
    b.v *= Math.exp(-Math.abs(step) / D2R * .0042);
    const tau = tgtV > b.v ? 2.4 : 1.3; b.v += (tgtV - b.v) * (1 - Math.exp(-dt / tau));
    if (Math.abs(twa) < 26 * D2R) b.v *= Math.exp(-dt * .8); // in irons
    if (b.penalty > 0) { b.penalty -= dt; b.v *= Math.exp(-dt * 1.2); }
    const c = S.currentAt(w, b.x, b.y);
    b.x += (Math.sin(b.h) * b.v + c.x) * dt; b.y += (Math.cos(b.h) * b.v + c.y) * dt; b.twa = twa; b.tws = tws; b.twd = ww.d;
    b.gvx = Math.sin(b.h) * b.v + c.x; b.gvy = Math.cos(b.h) * b.v + c.y;
    // apparent wind
    const wvx = -Math.sin(ww.d) * tws, wvy = -Math.cos(ww.d) * tws; // wind velocity vector (toward)
    const avx = wvx - Math.sin(b.h) * b.v, avy = wvy - Math.cos(b.h) * b.v; b.aws = Math.hypot(avx, avy); b.awa = S.wrap(Math.atan2(-avx, -avy) - b.h);
    b.sailSide = twa > 0 ? -1 : 1; if (b._ps && b._ps != Math.sign(twa) && Math.abs(twa) < Math.PI * .75 | Math.abs(twa) > Math.PI * .75) { b.tackCount++; } b._ps = Math.sign(twa) || b._ps;
  };
  // helm command: tack/gybe = mirror heading about wind
  S.tackTarget = (b, w, t) => { const ww = S.windAt(w, b.x, b.y, t); const twa = S.wrap(b.h - ww.d); return S.wrap(ww.d - twa); };
  // dirty air: how much boat 'b' is shadowed by the others
  S.dirtyAir = (b, others, w, t) => { let worst = 0; const ww = S.windAt(w, b.x, b.y, t); const wx = -Math.sin(ww.d), wy = -Math.cos(ww.d); // downwind unit
    for (const o of others) { if (o === b) continue; const dx = b.x - o.x, dy = b.y - o.y; const along = dx * wx + dy * wy; if (along < 3 || along > 55) continue; const perp = Math.abs(-dx * wy + dy * wx); const half = 4 + along * Math.tan(22 * D2R); if (perp > half) continue; const f = (1 - along / 55) * (1 - perp / half * .6); if (f > worst) worst = f; } return Math.min(1, worst * 1.1); };

  // ---------- course + race
  // course: {marks:[{x,y,name}], order:[mark indices], start:{x1,y1,x2,y2}, laps}
  S.MR = 26; // rounding radius
  S.makeCourse = (len, laps) => { const marks = [{ x: 0, y: len, name: 'Windward' }, { x: -60, y: 0, name: 'Leeward' }, { x: 60, y: 0, name: 'Leeward' }];
    const order = []; for (let l = 0; l < laps; l++) { order.push(0); order.push(-1); } order.push(0); return { marks, order, laps, len, start: { x1: -150, y1: 0, x2: 150, y2: 0 } }; };
  // target point for the boat's next mark (gate = nearest of the two)
  S.nextTarget = (c, b) => { const k = c.order[b.mark]; if (k == null) return null; if (k == -1) { const a = c.marks[1], d = c.marks[2]; return { x: (a.x + d.x) / 2, y: (a.y + d.y) / 2, gate: true, x1: a.x, x2: d.x, y1: a.y, y2: d.y }; } return { x: c.marks[k].x, y: c.marks[k].y, k }; };
  S.checkMarks = (c, b, t) => { const k = c.order[b.mark]; if (k == null) return null; let hit = null;
    if (k == -1) { // gate: pass between the two marks line y~0 going down
      const g1 = c.marks[1], g2 = c.marks[2]; if (b.y < g1.y + 4 && b.py >= g1.y + 4 && b.x > g1.x - 12 && b.x < g2.x + 12) hit = 'gate'; }
    else { if (Math.hypot(b.x - c.marks[k].x, b.y - c.marks[k].y) < S.MR) hit = 'mark'; }
    if (hit) { b.mark++; if (b.mark >= c.order.length) b.finished = t; return hit; } return null; };
  // marks have physical radius: touching one costs time
  S.touchMarks = (c, b) => { for (const m of c.marks) if (Math.hypot(b.x - m.x, b.y - m.y) < 6 && b.penalty <= 0) { b.penalty = 3; b.touched = (b.touched || 0) + 1; return true; } return false; };

  // ---------- AI: skill 0..1. Sails to the mark, choosing the better tack with hysteresis; lays the mark when it can.
  S.aiTarget = (c, b, w, t, skill, others) => {
    const tg = S.nextTarget(c, b); if (!tg) return b.tgt; const ww = S.windAt(w, b.x, b.y, t); const bv = S.bestVMG(ww.s);
    const A = bv.up.a * D2R, Dn = bv.down.a * D2R, ai = b.ai || (b.ai = { tack: b.twa > 0 ? 1 : -1, lastTack: -99 });
    // aim a bit short of the mark upwind so the AI doesn't overstand
    const cu = S.currentAt(w, b.x, b.y), T = Math.min(Math.hypot(tg.x - b.x, tg.y - b.y) / 3.5, 150), ax = tg.x - cu.x * T, ay = tg.y - cu.y * T;
    const bearing = Math.atan2(ax - b.x, ay - b.y); const rel = S.wrap(bearing - ww.d), ar = Math.abs(rel);
    // current-corrected bearing (AI knows the tide roughly)
    const mode = ai.mode || 'beat'; if (ar >= A + .03 && ar <= Dn - .03 && (mode != 'beat' || ar > A + .06)) { ai.mode = 'direct'; return bearing; } if (ai.mode == 'direct' && ar > A - .04 && ar < Dn + .04 && ar > A) return bearing; ai.mode = 'beat';
    const beat = ar < Math.PI / 2, base = beat ? ww.d : ww.d + Math.PI, off = beat ? A : Math.PI - Dn;
    const hd = k => S.wrap(base + k * off), refB = Math.atan2(ax, ay - b.y), score = k => Math.cos(S.wrap(hd(k) - refB));
    const margin = (.02 + (1 - skill) * .05) , cool = 6 + (1 - skill) * 12;
    const out = Math.abs(b.x) > 220 * (.8 + .4 * skill) && ((Math.sin(b.h) > 0) == (b.x > 0)) && Math.abs(b.x) > Math.abs(tg.x) + 60;
    if (out && t - ai.lastTack > cool) { ai.tack = -ai.tack; ai.lastTack = t; return hd(ai.tack); }
    if (score(-ai.tack) > score(ai.tack) + margin && t - ai.lastTack > cool) { ai.tack = -ai.tack; ai.lastTack = t; }
    return hd(ai.tack);
  };
  root.WINDWARD = S; if (typeof module != 'undefined') module.exports = S;
})(typeof window != 'undefined' ? window : globalThis);
