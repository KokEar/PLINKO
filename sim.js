'use strict';
/* Deterministic Plinko physics (units: 1 = horizontal peg spacing).
   Gravity, circle-vs-peg collisions with restitution + friction, air drag.
   Everything random (drop position, tiny per-impact scatter) comes from a
   PRNG seeded by the HMAC bytes, so a bet can be re-simulated and verified. */
(function (root) {
  const DT = 1 / 240;
  const P = { g: 30, ballR: .2, pegR: .085, rest: .75, fric: .03, drag: 6.06, scatter: .4, nj: 1, restVar: .35, rowH: .88, maxT: 40 };

  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const seedFrom = b => ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;

  function create(bytes, rows) {
    const r = rng(seedFrom(bytes));
    return {
      n: rows, r, t: 0, done: false, bucket: -1,
      x: (r() - .5) * 1.0, y: -1.3, vx: (r() - .5) * .6, vy: 0,
      landY: (rows - 1) * P.rowH + P.rowH * .85,
    };
  }

  // advances one fixed step; returns array of impact events [{r,i,v}]
  function step(s) {
    const ev = [];
    if (s.done) return ev;
    s.vy += P.g * DT;
    const k = 1 - P.drag * DT; s.vx *= k; s.vy *= k;
    s.x += s.vx * DT; s.y += s.vy * DT; s.t += DT;

    // invisible funnel walls just outside the outermost pegs
    const rowf = Math.max(0, s.y / P.rowH);
    const hw = (Math.min(rowf, s.n - 1) + 2) / 2 + .35;
    if (s.x > hw) { s.x = hw; if (s.vx > 0) s.vx *= -P.rest; }
    if (s.x < -hw) { s.x = -hw; if (s.vx < 0) s.vx *= -P.rest; }

    // pegs near the ball
    const r0 = Math.round(s.y / P.rowH), R = P.ballR + P.pegR;
    for (let r = Math.max(0, r0 - 1); r <= Math.min(s.n - 1, r0 + 1); r++) {
      const py = r * P.rowH;
      if (Math.abs(s.y - py) > R) continue;
      const c = Math.round(s.x + 1 + r / 2);
      for (let i = Math.max(0, c - 1); i <= Math.min(r + 2, c + 1); i++) {
        const px = i - 1 - r / 2, dx = s.x - px, dy = s.y - py, d2 = dx * dx + dy * dy;
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2) || 1e-6, nx = dx / d, ny = dy / d;
        s.x = px + nx * R; s.y = py + ny * R;                 // push out
        const vn0 = s.vx * nx + s.vy * ny;
        if (vn0 < 0) {
          // rough surface: tilt the contact normal a little, vary bounciness per impact
          const a = (s.r() - .5) * P.nj, ca = Math.cos(a), sa = Math.sin(a);
          const mx = nx * ca - ny * sa, my = nx * sa + ny * ca, vn = s.vx * mx + s.vy * my;
          const tx = -my, ty = mx, vt = s.vx * tx + s.vy * ty;
          const rest = P.rest * (1 + (s.r() - .5) * 2 * P.restVar);
          const nvn = -vn * rest, nvt = vt * (1 - P.fric);
          s.vx = nvn * mx + nvt * tx; s.vy = nvn * my + nvt * ty;
          s.vx += (s.r() - .5) * P.scatter * Math.min(1, -vn / 3); // micro-roughness, seeded
          ev.push({ r, i, v: -vn });
        }
      }
    }

    if (s.y + P.ballR >= s.landY || s.t > P.maxT) {
      s.y = Math.min(s.y, s.landY - P.ballR); s.done = true;
      s.bucket = Math.max(0, Math.min(s.n, Math.floor(s.x + s.n / 2 + .5)));
    }
    return ev;
  }

  function run(bytes, rows) { const s = create(bytes, rows); while (!s.done) step(s); return s.bucket; }

  const api = { DT, P, create, step, run };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PlinkoSim = api;
})(typeof self !== 'undefined' ? self : globalThis);
