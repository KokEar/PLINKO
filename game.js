'use strict';
/* ============ Config ============ */
const PAYTABLES = {
  8:  { low:[5.6,2.1,1.1,1,.5,1,1.1,2.1,5.6], medium:[13,3,1.3,.7,.4,.7,1.3,3,13], high:[29,4,1.5,.3,.2,.3,1.5,4,29] },
  12: { low:[10,3,1.6,1.4,1.1,1,.5,1,1.1,1.4,1.6,3,10], medium:[33,11,4,2,1.1,.6,.3,.6,1.1,2,4,11,33], high:[170,24,8.1,2,.7,.2,.2,.2,.7,2,8.1,24,170] },
  16: { low:[16,9,2,1.4,1.4,1.2,1.1,1,.5,1,1.1,1.2,1.4,1.4,2,9,16], medium:[110,41,10,5,3,1.5,1,.5,.3,.5,1,1.5,3,5,10,41,110], high:[1000,130,26,9,4,2,.2,.2,.2,.2,.2,2,4,9,26,130,1000] }
};
const W = 800;
const $ = id => document.getElementById(id);
const fmt = n => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtM = m => (m >= 100 ? m.toFixed(0) : m >= 10 ? m.toFixed(1) : m) + '×';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ============ State ============ */
const S = {
  mode: 'manual', risk: 'medium', rows: 12,
  balance: 1000, drops: 0, pnl: 0, best: 0, id: 0,
  sound: true, txs: [], hist: [], balls: [], auto: null,
  serverSeed: '', clientSeed: '', nonce: 0, bets: [], // bets for current server seed
};
const PERSIST = ['balance', 'drops', 'pnl', 'best', 'id', 'sound', 'risk', 'rows', 'txs', 'hist'];
const pick = () => Object.fromEntries(PERSIST.map(k => [k, S[k]]));
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
S.user = lsGet('plinko_session', null);
const accounts = () => lsGet('plinko_accounts', {});
if (S.user && !accounts()[S.user]) S.user = null;
// guest data lives under 'plinko'; account data lives inside the account record
Object.assign(S, S.user ? accounts()[S.user].data : (lsGet('plinko', {}).s || {}));
if (!S.user) S.balance = 1000; // guests always start at $1,000
if (!Array.isArray(S.txs)) S.txs = [];
const DAY = 24 * 3600 * 1000;
const pruneHist = () => { S.hist = (Array.isArray(S.hist) ? S.hist : []).filter(r => r && Date.now() - r.t < DAY).slice(0, 200); };
pruneHist();
S.balls = []; S.auto = null;
const save = () => {
  if (S.user) { const a = accounts(); if (a[S.user]) { a[S.user].data = pick(); lsSet('plinko_accounts', a); } }
  else lsSet('plinko', { s: pick() });
};

/* ============ Provably fair ============ */
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const rndHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const enc = new TextEncoder();
async function sha256(str) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(str))); }
async function hmacBytes(seed, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(seed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
let serverHash = '';
async function newSeed() {
  S.serverSeed = rndHex(32); S.nonce = 0; S.bets = [];
  if (!S.clientSeed) S.clientSeed = rndHex(6);
  serverHash = await sha256(S.serverSeed);
}

/* ============ Audio ============ */
let actx;
function tone(f, d = .07, type = 'sine', v = .05, slide = 0) {
  if (!S.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(f * slide, t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d);
  } catch (e) {}
}
const pegSound = v => tone(480 + Math.random() * 420, .05, 'triangle', .012 + .03 * v);
const landSound = m => { const base = m >= 1 ? 440 : 220; tone(base, .15, 'sine', .08, 1.5); if (m >= 2) setTimeout(() => tone(base * 1.5, .2, 'sine', .07, 1.5), 90); if (m >= 10) setTimeout(() => tone(base * 2, .3, 'square', .04, 1.3), 190); };

/* ============ Board / rendering ============ */
const cv = $('cv'), ctx = cv.getContext('2d');
let G = {};           // geometry
let pegPulse = {};    // "r,i" -> pulse 0..1
let bucketBump = [];  // per bucket 0..1
let sparks = [];
function layout() {
  const n = S.rows, sx = Math.min(50, (W - 70) / (n + 1.6)), sy = sx * .88;
  const top = 70, pegR = Math.max(3, sx * .085), ballR = sx * .2;
  const bucketY = top + (n - 1) * sy + sy * .85, bh = sx * .62;
  const H = Math.round(bucketY + bh + 40);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr; cv.height = H * dpr; cv.style.aspectRatio = `${W}/${H}`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  G = { n, sx, sy, top, pegR, ballR, bucketY, bh, H, cx: W / 2 };
  pegPulse = {}; bucketBump = new Array(n + 1).fill(0);
}
const pegX = (r, i) => G.cx + (i - 1 - r / 2) * G.sx;
const pegY = r => G.top + r * G.sy;
function mColor(m) {
  if (m >= 100) return ['#ff2e63', '#ff7a45'];
  if (m >= 20) return ['#ff4fd8', '#ff7a7a'];
  if (m >= 5) return ['#ff9a3d', '#ffc542'];
  if (m >= 2) return ['#ffd84a', '#ffe98a'];
  if (m >= 1) return ['#3dffb0', '#35f0ff'];
  return ['#6d6a99', '#8c89b8'];
}
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

function draw(t) {
  ctx.clearRect(0, 0, W, G.H);
  // soft backdrop glow
  const bg = ctx.createRadialGradient(G.cx, G.top, 10, G.cx, G.top + G.n * G.sy * .5, W * .6);
  bg.addColorStop(0, 'rgba(139,92,255,.16)'); bg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, G.H);

  // pegs
  for (let r = 0; r < G.n; r++) for (let i = 0; i < r + 3; i++) {
    const x = pegX(r, i), y = pegY(r), p = pegPulse[r + ',' + i] || 0;
    if (p > 0) {
      ctx.fillStyle = `rgba(53,240,255,${p * .35})`;
      ctx.beginPath(); ctx.arc(x, y, G.pegR + 10 * p, 0, 7); ctx.fill();
    }
    ctx.fillStyle = p > .05 ? '#fff' : 'rgba(235,232,255,.75)';
    ctx.beginPath(); ctx.arc(x, y, G.pegR * (1 + .5 * p), 0, 7); ctx.fill();
    if (p > 0) pegPulse[r + ',' + i] = p * .9 < .02 ? 0 : p * .9;
  }

  // buckets
  const tbl = PAYTABLES[G.n][S.risk], bw = G.sx * .88;
  tbl.forEach((m, i) => {
    const x = G.cx + (i - G.n / 2) * G.sx, b = bucketBump[i];
    const y = G.bucketY + b * 8, [c1, c2] = mColor(m);
    const g = ctx.createLinearGradient(0, y, 0, y + G.bh);
    g.addColorStop(0, c2); g.addColorStop(1, c1);
    ctx.save();
    ctx.shadowColor = c1; ctx.shadowBlur = 6 + b * 26;
    ctx.fillStyle = g; rr(x - bw / 2, y, bw, G.bh, 8); ctx.fill();
    ctx.restore();
    ctx.fillStyle = m < 1 ? '#fff' : 'rgba(10,6,25,.92)';
    ctx.font = `700 ${Math.max(9, G.sx * .24)}px JetBrains Mono, monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(fmtM(m), x, y + G.bh / 2 + 1);
    bucketBump[i] = b * .88 < .01 ? 0 : b * .88;
  });

  // balls + trails
  for (const b of S.balls) {
    b.trail.forEach((p, k) => {
      const a = k / b.trail.length;
      ctx.fillStyle = `rgba(53,240,255,${a * .28})`;
      ctx.beginPath(); ctx.arc(p[0], p[1], G.ballR * (.35 + a * .55), 0, 7); ctx.fill();
    });
    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, G.ballR * 3.2);
    g.addColorStop(0, 'rgba(255,79,216,.55)'); g.addColorStop(1, 'rgba(255,79,216,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, G.ballR * 3.2, 0, 7); ctx.fill();
    const sp = Math.hypot(b.sim.vx, b.sim.vy), ang = Math.atan2(b.sim.vy, b.sim.vx);
    const stretch = 1 + Math.min(.18, sp * .02) - b.squash * .22, thin = 1 / stretch;
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(ang); ctx.scale(stretch, thin); ctx.rotate(-ang); // motion stretch / impact squash
    const R = G.ballR, bb = ctx.createRadialGradient(-R * .35, -R * .35, 1, 0, 0, R);
    bb.addColorStop(0, '#fff'); bb.addColorStop(.35, '#ff9bea'); bb.addColorStop(1, '#c026d3');
    ctx.fillStyle = bb; ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill();
    ctx.rotate(b.spin); ctx.fillStyle = 'rgba(255,255,255,.75)'; // spinning glint so rolling is visible
    ctx.beginPath(); ctx.arc(R * .5, 0, R * .17, 0, 7); ctx.fill();
    ctx.restore();
  }

  // sparks
  sparks = sparks.filter(s => s.life > 0);
  for (const s of sparks) {
    s.x += s.vx; s.y += s.vy; s.vy += .12; s.life -= .03;
    ctx.fillStyle = s.c.replace('A', Math.max(0, s.life)); ctx.beginPath(); ctx.arc(s.x, s.y, 2.2, 0, 7); ctx.fill();
  }
}

/* ============ Ball simulation (real physics, see sim.js) ============ */
const MAX_STEPS_PER_FRAME = 80;
const PLAYBACK_SPEED = 1.5; // replays the identical simulation faster; outcomes are unchanged
function spawnBall(bytes, bet, meta) {
  const sim = PlinkoSim.create(bytes, meta.rows);
  S.balls.push({ sim, acc: 0, trail: [], bet, meta, x: 0, y: 0, last: performance.now(), spin: 0, squash: 0 });
  syncActive();
}
function stepBalls(now) {
  for (const b of S.balls) {
    b.acc += Math.min(.05, (now - b.last) / 1000) * PLAYBACK_SPEED; b.last = now;
    let n = 0;
    while (b.acc >= PlinkoSim.DT && !b.sim.done && n++ < MAX_STEPS_PER_FRAME) {
      b.acc -= PlinkoSim.DT;
      for (const e of PlinkoSim.step(b.sim)) {
        pegPulse[e.r + ',' + e.i] = Math.min(1, .35 + e.v / 4);
        if (e.v > .6) pegSound(Math.min(1, e.v / 5));
        b.squash = Math.max(b.squash, Math.min(1, e.v / 4));
      }
    }
    const s = b.sim;
    b.squash *= .82; b.spin += s.vx * .09;
    b.x = G.cx + s.x * G.sx; b.y = G.top + s.y * G.sx;
    b.trail.push([b.x, b.y]); if (b.trail.length > 14) b.trail.shift();
    if (s.done) { b.bucket = s.bucket; b.done = true; land(b); }
  }
  S.balls = S.balls.filter(b => !b.done);
  syncActive();
}
let lockedUI = null;
function syncActive() {
  $('active').textContent = S.balls.length;
  const lock = S.balls.length > 0;
  if (lock === lockedUI) return;
  lockedUI = lock;
  document.querySelector('.controls').classList.toggle('locked', lock);
  document.querySelectorAll('.controls button, .controls input, .controls select').forEach(el => { if (el.id !== 'drop' && !el.closest('.bet, .bet-chips')) el.disabled = lock; });
}
function land(b) {
  const tbl = PAYTABLES[b.meta.rows][b.meta.risk], m = tbl[b.bucket], payout = b.bet * m, net = payout - b.bet;
  bucketBump[b.bucket] = 1;
  const rec = S.bets.find(x => x.id === b.meta.id); if (rec) rec.bucket = b.bucket;
  const [c] = mColor(m), x = b.x;
  for (let i = 0; i < (m >= 2 ? 26 : 10); i++) sparks.push({ x, y: G.bucketY, vx: (Math.random() - .5) * 4, vy: -Math.random() * 4 - 1, life: 1, c: hexToRgbaTpl(c) });
  S.balance = Math.round((S.balance + payout) * 100) / 100; S.pnl += net; S.drops++; S.best = Math.max(S.best, m);
  landSound(m);
  flashBalance(net >= 0);
  addRecent(m); addHistory(b, m, payout, net); recordTop(b, m);
  updateUI(); save();
}
/* ============ Top 10 biggest hits (shared by every player on this device) ============ */
const binom = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
function recordTop(b, m) {
  const rows = b.meta.rows, odds = Math.round(2 ** rows / binom(rows, b.bucket));
  const list = lsGet('plinko_top', []);
  list.push({ user: S.user || 'Guest', m, rows, risk: b.meta.risk, odds, t: Date.now() });
  list.sort((a, c) => c.m - a.m || a.t - c.t);
  const mine = {}, keep = [];
  for (const r of list) { mine[r.user] = (mine[r.user] || 0) + 1; if (keep.length < 200 && mine[r.user] <= 10) keep.push(r); }
  lsSet('plinko_top', keep); renderTop();
}
let t10Who = 'world';
function renderTop() {
  const me = S.user || 'Guest';
  const list = lsGet('plinko_top', []).filter(r => t10Who === 'world' || r.user === me).slice(0, 10);
  const tb = $('t10'); tb.innerHTML = '';
  list.forEach((r, i) => {
    const tr = document.createElement('tr'); if (i < 3) tr.className = 'p' + (i + 1);
    const d = new Date(r.t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const name = document.createElement('b'); name.textContent = r.user;
    tr.innerHTML = `<td><span class="rk">${i + 1}</span></td><td class="pl"></td><td class="r"><span class="hit" style="background:linear-gradient(120deg,${mColor(r.m)[0]},${mColor(r.m)[1]})">${fmtM(r.m)}</span><small>1 in ${r.odds.toLocaleString('en-US')}</small></td><td class="r">${d}<small>${r.rows} rows · ${r.risk}</small></td>`;
    tr.querySelector('.pl').append(name);
    tb.append(tr);
  });
  $('t10Empty').hidden = list.length > 0;
}
document.querySelectorAll('#t10Seg button').forEach(b => b.onclick = () => {
  t10Who = b.dataset.w; document.querySelectorAll('#t10Seg button').forEach(x => x.classList.toggle('on', x === b)); renderTop();
});
function hexToRgbaTpl(h) { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},A)`; }

/* ============ UI ============ */
function flashBalance(up) {
  const el = $('balance').parentElement; el.classList.remove('up', 'dn'); void el.offsetWidth; el.classList.add(up ? 'up' : 'dn');
}
function updateUI() {
  $('balance').textContent = fmt(S.balance);
  $('sDrops').textContent = S.drops;
  const p = $('sPnl'); p.textContent = fmt(S.pnl); p.className = S.pnl > 0 ? 'pos' : S.pnl < 0 ? 'neg' : '';
  $('sBest').textContent = S.best ? fmtM(S.best) : '—';
  $('maxMult').textContent = fmtM(Math.max(...PAYTABLES[S.rows][S.risk]));
}
function addRecent(m) {
  const el = document.createElement('span'); el.className = 'pill'; el.textContent = fmtM(m);
  el.style.background = `linear-gradient(120deg,${mColor(m)[0]},${mColor(m)[1]})`;
  if (m < 1) el.style.color = '#fff';
  const box = $('recent'); box.prepend(el); while (box.children.length > 14) box.lastChild.remove();
}
function histRow(r) {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td>${r.id}</td><td>${fmt(r.bet)}</td><td>${r.rows} rows · ${r.risk}</td><td style="color:${mColor(r.m)[0]}">${fmtM(r.m)}</td><td>${fmt(r.payout)}</td><td class="${r.net >= 0 ? 'pos' : 'neg'}">${r.net >= 0 ? '+' : ''}${fmt(r.net)}</td>`;
  return tr;
}
function renderHist() {
  pruneHist();
  const tb = $('hist'); tb.innerHTML = '';
  for (const r of S.hist) tb.append(histRow(r));
  $('histEmpty').hidden = S.hist.length > 0;
}
function addHistory(b, m, payout, net) {
  S.hist.unshift({ id: b.meta.id, bet: b.bet, rows: b.meta.rows, risk: b.meta.risk, m, payout, net, t: Date.now() });
  renderHist();
}
const betEl = $('bet');
const getBet = () => Math.round((parseFloat(betEl.value) || 0) * 100) / 100;
const syncClear = () => { $('betClear').hidden = getBet() <= 0; };
const setBet = v => { betEl.value = clamp(Math.round(v * 100) / 100, 0.1, Math.max(.1, S.balance)).toFixed(2); syncClear(); };
$('half').onclick = () => setBet(getBet() / 2);
$('double').onclick = () => setBet(getBet() * 2);
$('max').onclick = () => setBet(Math.floor(S.balance * 100) / 100);
$('betClear').onclick = () => { betEl.value = (0).toFixed(2); syncClear(); };
document.querySelectorAll('[data-bet]').forEach(b => b.onclick = () => setBet(getBet() + +b.dataset.bet));
const betDlg = $('betDlg'), betIn = $('betIn');
const openBet = () => { $('betBal').textContent = fmt(S.balance); betIn.value = getBet().toFixed(2); betDlg.showModal(); betIn.focus(); betIn.select(); };
betEl.addEventListener('click', openBet);
betEl.addEventListener('keydown', e => { if (e.key === 'Enter' && !betDlg.open) { e.preventDefault(); openBet(); } });
$('betForm').addEventListener('submit', e => { e.preventDefault(); setBet(parseFloat(betIn.value) || 0); betDlg.close(); betEl.blur(); });
$('betX').onclick = () => { betDlg.close(); betEl.blur(); };
betDlg.addEventListener('click', e => { if (e.target === betDlg) { betDlg.close(); betEl.blur(); } });
const dv = () => parseFloat(betIn.value) || 0, dset = v => { betIn.value = clamp(Math.round(v * 100) / 100, 0.1, Math.max(.1, S.balance)).toFixed(2); };
$('dHalf').onclick = () => dset(dv() / 2); $('dDouble').onclick = () => dset(dv() * 2); $('dMax').onclick = () => dset(Math.floor(S.balance * 100) / 100);
betDlg.querySelectorAll('[data-dbet]').forEach(b => b.onclick = () => { betIn.value = (+b.dataset.dbet).toFixed(2); });
const bankDlg = $('bankDlg');
bankDlg.addEventListener('close', () => stopQ());
let bankPick = null, bankAmt = 0, bankMode = 'dep';
const logTx = (type, bank, amount) => { S.txs.unshift({ type, bank, amount, t: Date.now() }); if (S.txs.length > 100) S.txs.length = 100; };
function renderTx() {
  const L = $('txList'); L.innerHTML = '';
  $('txEmpty').hidden = S.txs.length > 0; $('txClear').hidden = !S.txs.length;
  for (const x of S.txs) {
    const d = document.createElement('div'); d.className = 'tx ' + x.type;
    const when = new Date(x.t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    d.innerHTML = `<span class="ti">${x.type === 'dep' ? '↓' : '↑'}</span><div><b>${x.type === 'dep' ? 'Deposit' : 'Withdraw'}</b><small></small></div><em>${x.type === 'dep' ? '+' : '−'}$${x.amount.toFixed(2)}</em>`;
    d.querySelector('small').textContent = `${x.bank} · ${when}`;
    L.appendChild(d);
  }
}
$('txClear').onclick = () => {
  const b = $('txClear');
  if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Click again to confirm'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Clear history'; }, 3000); return; }
  delete b.dataset.sure; b.textContent = 'Clear history';
  S.txs = []; save(); renderTx();
};
const setMode = m => {
  stopQ();
  if (m === 'hist') {
    document.querySelectorAll('#bankTabs button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    ['bankStep1', 'bankStep2', 'bankStep3'].forEach(i => $(i).hidden = true);
    $('bankStep4').hidden = false; renderTx(); return;
  }
  bankMode = m;
  document.querySelectorAll('#bankTabs button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
  const wd = m === 'wd';
  $('bankLead').textContent = wd ? 'Choose the bank to withdraw to.' : 'Choose your bank to continue.';
  $('dAcctWrap').hidden = !wd; $('dAvail').hidden = !wd;
  $('dAvail').textContent = 'Available: $' + S.balance.toFixed(2);
  $('dAmtLbl').textContent = wd ? 'Withdraw amount' : 'Amount';
  $('dGo').textContent = wd ? 'Withdraw' : 'Continue';
  bankStep(1);
};
document.querySelectorAll('#bankTabs button').forEach(b => b.onclick = () => setMode(b.dataset.m));
const resetDPhoto = () => { const p = $('dPrev'); if (p.src) URL.revokeObjectURL(p.src); p.hidden = true; p.removeAttribute('src'); $('dFile').value = ''; $('dUplTxt').textContent = '📷 Upload photo'; };
$('dFile').onchange = () => {
  const f = $('dFile').files[0]; if (!f) return resetDPhoto();
  const p = $('dPrev'); if (p.src) URL.revokeObjectURL(p.src);
  p.src = URL.createObjectURL(f); p.hidden = false; $('dUplTxt').textContent = '✔ ' + f.name + ' (tap to change)'; $('dMsg').hidden = true;
};
const bankStep = n => { $('bankStep1').hidden = n !== 1; $('bankStep2').hidden = n !== 2; $('bankStep3').hidden = n !== 3; $('bankStep4').hidden = true; $('dMsg').hidden = true; };
$('topup').onclick = () => { $('dAmt').value = ''; $('dAcct').value = ''; $('dName').value = ''; resetDPhoto(); setMode('dep'); bankDlg.showModal(); };
document.querySelectorAll('.bank[data-bank]').forEach(b => b.onclick = () => {
  bankPick = b.dataset.bank;
  $('dBankName').textContent = bankPick;
  const ic = $('dBankIc'), src = b.querySelector('.bi');
  ic.className = src.className; ic.textContent = src.textContent;
  bankStep(2); $('dAmt').focus();
});
$('dBack').onclick = () => bankStep(1);
$('dBack2').onclick = () => bankStep(1);
document.querySelectorAll('[data-amt]').forEach(b => b.onclick = () => { $('dAmt').value = b.dataset.amt; });
$('dGo').onclick = () => {
  const v = Math.round((parseFloat($('dAmt').value) || 0) * 100) / 100;
  if (!$('dName').value.trim()) { const m = $('dMsg'); m.textContent = 'Enter the account name.'; m.hidden = false; return; }
  if (!$('dFile').files[0]) { const m = $('dMsg'); m.textContent = 'Upload a photo.'; m.hidden = false; return; }
  const minAmt = bankMode === 'wd' ? 1 : 5;
  if (v < minAmt) { const m = $('dMsg'); m.textContent = 'Enter an amount of at least $' + minAmt + '.'; m.hidden = false; return; }
  if (bankMode === 'wd') {
    const acct = $('dAcct').value.replace(/\s/g, '');
    const err = m => { const e = $('dMsg'); e.textContent = m; e.hidden = false; };
    if (acct.length < 6) return err('Enter a valid account number.');
    if (v > S.balance) return err('Amount exceeds your balance ($' + S.balance.toFixed(2) + ').');
    S.balance = Math.round((S.balance - v) * 100) / 100;
    logTx('wd', bankPick, v);
    flashBalance(false); updateUI(); save(); bankDlg.close();
    return;
  }
  bankAmt = v;
  $('qBankName').textContent = bankPick;
  $('qBankIc').className = $('dBankIc').className; $('qBankIc').textContent = $('dBankIc').textContent;
  $('qAmt').textContent = '$' + v.toFixed(2);
  $('qApp').textContent = bankPick;
  showQR();
};
let qTimer = null;
const QR_SECS = 300;
// 9-digit agent account numbers (edit these to the real ones)
const AGENT_ACCT = { 'ABA Bank': '001234567', 'ACLEDA Bank': '002345678', 'Wing Bank': '003456789' };
const stopQ = () => { clearInterval(qTimer); qTimer = null; };
function showQR() {
  stopQ(); $('qFile').value = ''; $('qFile').onchange(); $('qMsg').hidden = true;
  const n = AGENT_ACCT[bankPick] || '000000000';
  $('qrImg').textContent = n.replace(/(\d{3})(?=\d)/g, '$1 ');
  $('qrImg').dataset.num = n;
  $('qrBox').classList.remove('expired'); $('qDone').disabled = false;
  const end = Date.now() + QR_SECS * 1000;
  const tick = () => {
    const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    $('qTime').textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    $('qTime').classList.toggle('low', left <= 30);
    if (!left) { stopQ(); $('qrBox').classList.add('expired'); $('qDone').disabled = true; }
  };
  tick(); qTimer = setInterval(tick, 250);
  bankStep(3);
}
$('qRenew').onclick = showQR;
$('qFile').onchange = () => {
  const f = $('qFile').files[0], p = $('qPrev');
  if (p.src) URL.revokeObjectURL(p.src);
  if (!f) { p.hidden = true; p.removeAttribute('src'); $('qUplTxt').textContent = '📷 Upload payment photo'; return; }
  p.src = URL.createObjectURL(f); p.hidden = false; $('qUplTxt').textContent = '✔ ' + f.name + ' (tap to change)'; $('qMsg').hidden = true;
};
$('qCopy').onclick = () => { navigator.clipboard?.writeText($('qrImg').dataset.num); const s = $('qCopy').querySelector('span'); s.textContent = 'Copied'; setTimeout(() => s.textContent = 'Copy', 1200); };
$('qBack').onclick = () => { stopQ(); bankStep(2); };
$('qBack2').onclick = () => { stopQ(); bankStep(2); };
// click outside the dialog: go back one step; close from the first step / history
bankDlg.addEventListener('click', e => {
  if (e.target !== bankDlg) return;
  if (!$('bankStep3').hidden) { stopQ(); bankStep(2); }
  else if (!$('bankStep2').hidden) bankStep(1);
  else bankDlg.close();
});
$('qDone').onclick = () => { if (!$('qFile').files[0]) { $('qMsg').textContent = 'Upload a photo of your payment first.'; $('qMsg').hidden = false; return; } stopQ(); bankDlg.close(); S.balance += bankAmt; logTx('dep', bankPick, bankAmt); flashBalance(true); updateUI(); save(); };
$('dAmt').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('dGo').click(); } });
$('sound').onclick = () => { S.sound = !S.sound; $('sound').textContent = S.sound ? '🔊' : '🔇'; save(); };
$('resetStats').onclick = () => { S.drops = 0; S.pnl = 0; S.best = 0; updateUI(); save(); };

function group(id, attr, cb) {
  const g = $(id);
  g.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    cb(b.dataset[attr]);
  });
}
function syncGroups() {
  document.querySelectorAll('#riskGrp button').forEach(b => b.classList.toggle('on', b.dataset.risk === S.risk));
  document.querySelectorAll('#rowGrp button').forEach(b => b.classList.toggle('on', +b.dataset.rows === S.rows));
}
group('riskGrp', 'risk', v => { S.risk = v; updateUI(); save(); });
group('rowGrp', 'rows', v => { S.rows = +v; layout(); updateUI(); save(); });

document.querySelectorAll('#modeSeg button').forEach(b => b.onclick = () => {
  stopAuto(); S.mode = b.dataset.mode;
  document.querySelectorAll('#modeSeg button').forEach(x => x.classList.toggle('on', x === b));
  $('modeSeg').classList.toggle('auto', S.mode === 'auto');
  $('autoOpts').hidden = S.mode !== 'auto';
  $('dropTxt').textContent = S.mode === 'auto' ? 'START AUTO' : 'DROP BALL';
});

/* ============ Dropping ============ */
let toastEl = null, toastT = 0;
function showToast(msg) {
  if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'alert'); document.body.appendChild(toastEl); }
  toastEl.textContent = msg; toastEl.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), 2000);
}
let busy = false;
async function dropOne() {
  const bet = getBet();
  S.balance = Math.round(S.balance * 100) / 100;
  if (bet > S.balance + 1e-9) showToast('Not enough balance');
  if (bet < 0.1 || bet > S.balance + 1e-9) { flashBalance(false); return false; }
  if (S.balls.length >= 40) return false;
  const rows = S.rows, risk = S.risk, nonce = S.nonce++;
  S.balance = Math.round((S.balance - bet) * 100) / 100; updateUI(); save();
  const id = ++S.id;
  let bytes;
  try { bytes = await hmacBytes(S.serverSeed, `${S.clientSeed}:${nonce}`); }
  catch (e) { bytes = crypto.getRandomValues(new Uint8Array(32)); }
  S.bets.push({ id, nonce, rows, risk, bucket: null, client: S.clientSeed });
  spawnBall(bytes, bet, { rows, risk, id });
  tone(300, .08, 'sine', .05, 1.6);
  return true;
}
$('drop').onclick = () => { if (S.mode === 'auto') (S.auto ? stopAuto() : startAuto()); else dropOne(); };
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && !/INPUT|SELECT|BUTTON/.test(document.activeElement.tagName) && !$('fairDlg').open) { e.preventDefault(); $('drop').click(); }
});

function startAuto() {
  const a = S.auto = {};
  $('drop').classList.add('stop'); $('dropTxt').textContent = 'STOP AUTO';
  (async function loop() {
    while (S.auto === a) {
      if (!(await dropOne()) && S.balance < getBet()) break;
      await new Promise(r => setTimeout(r, +$('autoSpeed').value));
    }
    if (S.auto === a) stopAuto();
  })();
}
function stopAuto() {
  S.auto = null; $('drop').classList.remove('stop');
  $('dropTxt').textContent = S.mode === 'auto' ? 'START AUTO' : 'DROP BALL';
}

/* ============ Fairness dialog ============ */
const dlg = $('fairDlg');
if ($('fairBtn')) $('fairBtn').onclick = () => { $('fHash').value = serverHash; $('fClient').value = S.clientSeed; $('fNonce').value = S.nonce; $('fOut').hidden = true; dlg.showModal(); };
$('fClient').addEventListener('change', e => { S.clientSeed = e.target.value.trim() || rndHex(6); e.target.value = S.clientSeed; });
$('fReveal').onclick = async () => {
  const old = S.serverSeed, hash = serverHash, bets = S.bets.slice(), out = $('fOut');
  let ok = 0;
  const landed = bets.filter(b => b.bucket !== null);
  for (const b of landed) {
    if (PlinkoSim.run(await hmacBytes(old, `${b.client}:${b.nonce}`), b.rows) === b.bucket) ok++;
  }
  const check = await sha256(old);
  await newSeed();
  out.hidden = false;
  out.innerHTML = `Previous server seed:<br><b>${old}</b><br>SHA-256 matches commitment: <b>${check === hash ? 'YES ✓' : 'NO ✗'}</b><br>Physics re-simulated: <b>${ok}/${landed.length} ✓</b><br><br>New commitment:<br>${serverHash}`;
  $('fHash').value = serverHash; $('fNonce').value = 0;
};


/* ============ Account (local demo accounts) ============ */
const adlg = $('acctDlg');
let authMode = 'login';
const aMsg = (t, ok) => { const m = $('aMsg'); m.hidden = !t; m.textContent = t || ''; m.classList.toggle('ok', !!ok); };
async function pwHash(pw, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: 120000, hash: 'SHA-256' }, k, 256));
}
function renderAcct() {
  const on = !!S.user;
  $('acctOut').hidden = !on; $('acctIn').hidden = on;
  $('whoTag').hidden = !on; $('whoTag').textContent = S.user || '';
  $('topup').hidden = !on;
  $('icoGear').toggleAttribute('hidden', on); $('icoUser').toggleAttribute('hidden', !on);
  $('settings').title = on ? `Signed in as ${S.user}` : 'Account settings';
  if (on) { $('acctName').textContent = S.user; $('aAvatar').textContent = S.user[0]; $('aBal').textContent = fmt(S.balance); $('aDrops').textContent = S.drops; $('aPnl').textContent = fmt(S.pnl); }
  $('aPwBox').hidden = true; aMsg('');
}
function resetView() {
  renderHist(); renderTop(); $('recent').innerHTML = '';
  syncGroups(); layout(); updateUI(); setBet(Math.min(getBet() || 1, Math.max(.1, S.balance)));
  $('sound').textContent = S.sound ? '🔊' : '🔇';
}
async function switchTo(user) {            // user === null → guest
  if (S.balls.length) { aMsg('Wait for the balls in play to land first.'); return false; }
  stopAuto(); save();
  S.user = user; lsSet('plinko_session', user);
  const d = user ? accounts()[user].data : (lsGet('plinko', {}).s || {});
  Object.assign(S, { balance: 1000, drops: 0, pnl: 0, best: 0, id: 0, risk: 'medium', rows: 12, txs: [], hist: [] }, d);
  pruneHist();
  if (!Array.isArray(S.txs)) S.txs = [];
  S.bets = []; S.nonce = 0;
  if (!user) { lsSet('plinko_lastuser', ''); $('aUser').value = ''; $('aPass').value = ''; }
  resetView(); renderAcct(); return true;
}
$('settings').onclick = () => { renderAcct(); if (!$('aUser').value) $('aUser').value = lsGet('plinko_lastuser', ''); $('aPass').type = 'password'; $('aPass2').type = 'password'; adlg.showModal(); };
$('acctX').onclick = () => adlg.close();
$('laX').onclick = $('laSkip').onclick = () => $('loginAlert').close();
const openAuth = mode => { $('loginAlert').close(); $('settings').click(); $('authSeg').querySelector(`[data-a="${mode}"]`).click(); };
$('laLogin').onclick = () => openAuth('login');
$('laSignup').onclick = () => openAuth('signup');
$('authSeg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  authMode = b.dataset.a;
  $('authSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  $('authSeg').classList.toggle('auto', authMode === 'signup');
  $('aSubmit').textContent = authMode === 'signup' ? 'Create account' : 'Log in';
  document.querySelector('#acctIn .ttl').textContent = authMode === 'signup' ? 'Create your account' : 'Welcome back';
  $('aConfWrap').hidden = authMode !== 'signup'; $('aPass2').value = '';
  $('aPass').autocomplete = authMode === 'signup' ? 'new-password' : 'current-password'; aMsg('');
});
async function submitAuth() {
  const user = $('aUser').value.trim(), pw = $('aPass').value;
  if (!crypto.subtle) return aMsg('Accounts need a secure context (use localhost or https).');
  if (!/^[A-Za-z0-9_]{3,20}$/.test(user)) return aMsg('Username: 3–20 letters, numbers or underscores.');
  if (pw.length < 6) return aMsg('Password must be at least 6 characters.');
  if (authMode === 'signup' && $('aPass2').value !== pw) return aMsg('Passwords do not match.');
  if (authMode === 'login' && user.toLowerCase() === 'demo') await seedDemoAccount();
  const key = user.toLowerCase(), acc = accounts();
  const found = Object.keys(acc).find(k => k.toLowerCase() === key);
  if (authMode === 'signup') {
    if (found) return aMsg('That username is taken.');
    const salt = rndHex(16);
    acc[user] = { salt, hash: await pwHash(pw, salt), data: { ...pick(), balance: 1000, drops: 0, pnl: 0, best: 0, id: 0 } };
    lsSet('plinko_accounts', acc); lsSet('plinko_lastuser', user);
    if (await switchTo(user)) aMsg(`Welcome, ${user}! You start with $1,000.00.`, true);
  } else {
    if (!found || (await pwHash(pw, acc[found].salt)) !== acc[found].hash) return aMsg('Wrong username or password.');
    lsSet('plinko_lastuser', found);
    if (await switchTo(found)) aMsg(`Welcome back, ${found}!`, true);
  }
}
$('aSubmit').onclick = submitAuth;
$('aGuest').onclick = () => adlg.close();
$('aEye').onclick = () => { const p = $('aPass'); p.type = p.type === 'password' ? 'text' : 'password'; $('aPass2').type = p.type; };
['aUser', 'aPass'].forEach(id => $(id).addEventListener('keydown', e => { if (e.key === 'Enter') submitAuth(); }));
$('aDeposit').onclick = () => { $('acctDlg').close(); $('dAmt').value = ''; $('dAcct').value = ''; $('dName').value = ''; resetDPhoto(); setMode('dep'); bankDlg.showModal(); };
$('aWithdraw').onclick = () => { $('acctDlg').close(); $('dAmt').value = ''; $('dAcct').value = ''; $('dName').value = ''; resetDPhoto(); setMode('wd'); bankDlg.showModal(); };
$('aLogout').onclick = async () => { if (await switchTo(null)) aMsg('Logged out. You are playing as Guest.', true); };
$('aChange').onclick = () => { $('aPwBox').hidden = !$('aPwBox').hidden; };
$('aPwSave').onclick = async () => {
  const pw = $('aNewPw').value; if (pw.length < 6) return aMsg('Password must be at least 6 characters.');
  const acc = accounts(), salt = rndHex(16); acc[S.user].salt = salt; acc[S.user].hash = await pwHash(pw, salt);
  lsSet('plinko_accounts', acc); $('aNewPw').value = ''; $('aPwBox').hidden = true; aMsg('Password updated.', true);
};
$('aDelete').onclick = async () => {
  if (!confirm(`Delete account "${S.user}" and its saved balance? This can't be undone.`)) return;
  if (S.balls.length) return aMsg('Wait for the balls in play to land first.');
  const acc = accounts(), u = S.user; delete acc[u]; lsSet('plinko_accounts', acc);
  if (u.toLowerCase() === 'demo') lsSet('plinko_demo_deleted', true);
  await switchTo(null); aMsg(`Account "${u}" deleted.`, true);
};

// demo account for testing login (play money). Re-created on demand unless you deleted it yourself.
async function seedDemoAccount() {
  try {
    if (!crypto.subtle || lsGet('plinko_demo_deleted', false) || accounts().demo) return;
    const salt = rndHex(16), hash = await pwHash('demo1234', salt);
    const acc = accounts();                       // re-read after the await so nothing is overwritten
    if (acc.demo) return;
    acc.demo = { salt, hash, data: { balance: 1000, drops: 0, pnl: 0, best: 0, id: 0, sound: true, risk: 'medium', rows: 12 } };
    lsSet('plinko_accounts', acc);
  } catch (e) {}
}

/* ============ Boot ============ */
function frame(now) { stepBalls(now); draw(now); requestAnimationFrame(frame); }
(async function init() {
  $('sound').textContent = S.sound ? '🔊' : '🔇'; renderAcct();
  renderHist(); renderTop();
  S.rows = PAYTABLES[S.rows] ? S.rows : 12; S.risk = ['low', 'medium', 'high'].includes(S.risk) ? S.risk : 'medium';
  if (S.balance < 0.1) S.balance = 1000;
  syncGroups(); layout(); updateUI(); setBet(1);
  await newSeed();
  seedDemoAccount();
  if (!S.user) $('loginAlert').showModal();
  requestAnimationFrame(frame);
})();
window.addEventListener('resize', () => { if (!S.balls.length) layout(); });

// Mobile: move the Drop button directly under the board
(function(){
  const btn=document.getElementById('drop'),home=document.getElementById('dropHome'),slot=document.getElementById('dropSlot');
  if(!btn||!home||!slot||!window.matchMedia)return;
  const mq=matchMedia('(max-width:980px)');
  const place=()=>{ if(mq.matches)slot.appendChild(btn); else home.after(btn); };
  mq.addEventListener?mq.addEventListener('change',place):mq.addListener(place);
  place();
})();
