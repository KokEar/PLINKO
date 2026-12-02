'use strict';
/* PLINKO server: static files + JSON API + SQLite (no npm dependencies, Node >= 22.5).
   Accounts, balances, bets and history live here, so a user can log in from any device.
   The server settles every bet itself (provably-fair HMAC seed -> deterministic physics in sim.js),
   so the client can't edit its balance. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const PlinkoSim = require('./sim.js');

const PORT = +process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SECURE_COOKIE = process.env.COOKIE_SECURE === '1';
const SESSION_MS = 30 * 24 * 3600 * 1000;
const DAY = 24 * 3600 * 1000;
fs.mkdirSync(DATA_DIR, { recursive: true });

const PAYTABLES = {
  8:  { low:[5.6,2.1,1.1,1,.5,1,1.1,2.1,5.6], medium:[13,3,1.3,.7,.4,.7,1.3,3,13], high:[29,4,1.5,.3,.2,.3,1.5,4,29] },
  12: { low:[10,3,1.6,1.4,1.1,1,.5,1,1.1,1.4,1.6,3,10], medium:[33,11,4,2,1.1,.6,.3,.6,1.1,2,4,11,33], high:[170,24,8.1,2,.7,.2,.2,.2,.7,2,8.1,24,170] },
  16: { low:[16,9,2,1.4,1.4,1.2,1.1,1,.5,1,1.1,1.2,1.4,1.4,2,9,16], medium:[110,41,10,5,3,1.5,1,.5,.3,.5,1,1.5,3,5,10,41,110], high:[1000,130,26,9,4,2,.2,.2,.2,.2,.2,2,4,9,26,130,1000] }
};
const RISKS = ['low', 'medium', 'high'];

/* ---------- database ---------- */
const db = new DatabaseSync(path.join(DATA_DIR, 'plinko.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, name_lc TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL, hash TEXT NOT NULL,
  balance INTEGER NOT NULL DEFAULT 100000,      -- cents
  drops INTEGER NOT NULL DEFAULT 0, pnl INTEGER NOT NULL DEFAULT 0, best REAL NOT NULL DEFAULT 0,
  bet_seq INTEGER NOT NULL DEFAULT 0,
  sound INTEGER NOT NULL DEFAULT 1, risk TEXT NOT NULL DEFAULT 'medium', rows INTEGER NOT NULL DEFAULT 12,
  server_seed TEXT NOT NULL, client_seed TEXT NOT NULL, nonce INTEGER NOT NULL DEFAULT 0, epoch INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS bets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, bet INTEGER NOT NULL, rows INTEGER NOT NULL, risk TEXT NOT NULL,
  bucket INTEGER NOT NULL, mult REAL NOT NULL, payout INTEGER NOT NULL,
  epoch INTEGER NOT NULL, nonce INTEGER NOT NULL, client_seed TEXT NOT NULL, t INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS bets_user ON bets(user_id, id DESC);
CREATE TABLE IF NOT EXISTS txs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL, bank TEXT NOT NULL, amount INTEGER NOT NULL, t INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS txs_user ON txs(user_id, id DESC);
CREATE TABLE IF NOT EXISTS tops (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, m REAL NOT NULL, rows INTEGER NOT NULL, risk TEXT NOT NULL, odds INTEGER NOT NULL, t INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tops_m ON tops(m DESC, t ASC);
`);
const q = {};
const prep = (k, sql) => (q[k] = db.prepare(sql));
prep('userByLc', 'SELECT * FROM users WHERE name_lc = ?');
prep('userById', 'SELECT * FROM users WHERE id = ?');
prep('insUser', 'INSERT INTO users (name,name_lc,salt,hash,server_seed,client_seed,created) VALUES (?,?,?,?,?,?,?)');
prep('insSess', 'INSERT INTO sessions (token_hash,user_id,expires) VALUES (?,?,?)');
prep('sessByHash', 'SELECT s.user_id, s.expires FROM sessions s WHERE token_hash = ?');
prep('delSess', 'DELETE FROM sessions WHERE token_hash = ?');
prep('delUserSess', 'DELETE FROM sessions WHERE user_id = ?');
prep('purgeSess', 'DELETE FROM sessions WHERE expires < ?');
prep('setPw', 'UPDATE users SET salt=?, hash=? WHERE id=?');
prep('delUser', 'DELETE FROM users WHERE id = ?');
prep('settings', 'UPDATE users SET risk=?, rows=?, sound=?, client_seed=? WHERE id=?');
prep('resetStats', 'UPDATE users SET drops=0, pnl=0, best=0 WHERE id=?');
prep('settle', 'UPDATE users SET balance=?, drops=drops+1, pnl=pnl+?, best=MAX(best,?), bet_seq=?, nonce=nonce+1 WHERE id=?');
prep('insBet', 'INSERT INTO bets (user_id,seq,bet,rows,risk,bucket,mult,payout,epoch,nonce,client_seed,t) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
prep('hist', 'SELECT seq,bet,rows,risk,mult,payout,t FROM bets WHERE user_id=? AND t > ? ORDER BY id DESC LIMIT 200');
prep('epochBets', 'SELECT rows,bucket,nonce,client_seed FROM bets WHERE user_id=? AND epoch=? ORDER BY id');
prep('rotate', 'UPDATE users SET server_seed=?, nonce=0, epoch=epoch+1 WHERE id=?');
prep('setBal', 'UPDATE users SET balance=? WHERE id=?');
prep('insTx', 'INSERT INTO txs (user_id,type,bank,amount,t) VALUES (?,?,?,?,?)');
prep('txs', 'SELECT type,bank,amount,t FROM txs WHERE user_id=? ORDER BY id DESC LIMIT 100');
prep('clearTxs', 'DELETE FROM txs WHERE user_id=?');
prep('insTop', 'INSERT INTO tops (user_id,name,m,rows,risk,odds,t) VALUES (?,?,?,?,?,?,?)');
prep('pruneTop', 'DELETE FROM tops WHERE user_id=? AND id NOT IN (SELECT id FROM tops WHERE user_id=? ORDER BY m DESC, t ASC LIMIT 10)');
prep('topWorld', 'SELECT name,m,rows,risk,odds,t FROM tops ORDER BY m DESC, t ASC LIMIT 10');
prep('topMine', 'SELECT name,m,rows,risk,odds,t FROM tops WHERE user_id=? ORDER BY m DESC, t ASC LIMIT 10');
const tx = fn => (...a) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(...a); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

/* ---------- crypto helpers ---------- */
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const rndHex = n => crypto.randomBytes(n).toString('hex');
const pwHash = (pw, salt) => crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
const pwOk = (pw, salt, hash) => { const a = Buffer.from(pwHash(pw, salt), 'hex'), b = Buffer.from(hash, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const hmacBytes = (seed, msg) => new Uint8Array(crypto.createHmac('sha256', seed).update(msg).digest());
const toHex = b => Buffer.from(b).toString('hex');
const binom = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
const dollars = c => c / 100;

/* ---------- http helpers ---------- */
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg, status = 400) => new HttpError(status, msg);
function send(res, status, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 16 * 1024) { reject(bad('Request too large', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(bad('Invalid JSON')); } });
    req.on('error', reject);
  });
}
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const cookieHeader = (token, maxAge) => `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${SECURE_COOKIE ? '; Secure' : ''}`;
function sessionUser(req) {
  const t = cookies(req).sid; if (!t || !/^[0-9a-f]{64}$/.test(t)) return null;
  const s = q.sessByHash.get(sha256(t)); if (!s || s.expires < Date.now()) return null;
  return q.userById.get(s.user_id) || null;
}
function startSession(res, userId, extra = {}) {
  const token = rndHex(32);
  q.insSess.run(sha256(token), userId, Date.now() + SESSION_MS);
  return cookieHeader(token, SESSION_MS / 1000);
}
// brute-force limiter: 10 failed logins / 15 min per ip+username
const fails = new Map();
const failKey = (req, name) => (req.socket.remoteAddress || '') + '|' + name.toLowerCase();
function checkFails(k) { const f = fails.get(k); if (f && f.until > Date.now() && f.n >= 10) throw bad('Too many attempts. Try again in a few minutes.', 429); }
function addFail(k) { const f = fails.get(k); if (!f || f.until < Date.now()) fails.set(k, { n: 1, until: Date.now() + 15 * 60000 }); else f.n++; }
// drop-rate limiter: 30 drops/second per user
const dropRate = new Map();
function checkRate(uid) { const now = Date.now(), r = dropRate.get(uid) || []; while (r.length && now - r[0] > 1000) r.shift(); if (r.length >= 30) throw bad('Slow down', 429); r.push(now); dropRate.set(uid, r); }

/* ---------- state shaping ---------- */
function stateOf(u) {
  return {
    user: u.name, balance: dollars(u.balance), drops: u.drops, pnl: dollars(u.pnl), best: u.best, id: u.bet_seq,
    sound: !!u.sound, risk: u.risk, rows: u.rows, clientSeed: u.client_seed, nonce: u.nonce, serverHash: sha256(u.server_seed),
    txs: q.txs.all(u.id).map(x => ({ type: x.type, bank: x.bank, amount: dollars(x.amount), t: x.t })),
    hist: q.hist.all(u.id, Date.now() - DAY).map(r => ({ id: r.seq, bet: dollars(r.bet), rows: r.rows, risk: r.risk, m: r.mult, payout: dollars(r.payout), net: dollars(r.payout - r.bet), t: r.t })),
  };
}
const money = v => { const n = Math.round(+v * 100); if (!Number.isFinite(n)) throw bad('Invalid amount'); return n; };

/* ---------- routes ---------- */
const routes = {
  'GET /api/me': (req, res, u) => ({ body: u ? stateOf(u) : { user: null } }),

  'POST /api/signup': async (req, res, u, b) => {
    const name = String(b.username || '').trim(), pw = String(b.password || '');
    if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) throw bad('Username: 3–20 letters, numbers or underscores.');
    if (pw.length < 6 || pw.length > 200) throw bad('Password must be at least 6 characters.');
    if (q.userByLc.get(name.toLowerCase())) throw bad('That username is taken.', 409);
    const salt = rndHex(16);
    const id = tx(() => Number(q.insUser.run(name, name.toLowerCase(), salt, pwHash(pw, salt), rndHex(32), rndHex(6), Date.now()).lastInsertRowid))();
    return { body: stateOf(q.userById.get(id)), cookie: startSession(res, id) };
  },

  'POST /api/login': async (req, res, u, b) => {
    const name = String(b.username || '').trim(), pw = String(b.password || '');
    const k = failKey(req, name); checkFails(k);
    const row = q.userByLc.get(name.toLowerCase());
    if (!row || !pwOk(pw, row.salt, row.hash)) { addFail(k); throw bad('Wrong username or password.', 401); }
    fails.delete(k);
    return { body: stateOf(row), cookie: startSession(res, row.id) };
  },

  'POST /api/logout': (req, res) => {
    const t = cookies(req).sid; if (t) q.delSess.run(sha256(t));
    return { body: { ok: true }, cookie: cookieHeader('', 0) };
  },

  'POST /api/password': (req, res, u, b) => {
    if (!u) throw bad('Not signed in', 401);
    const pw = String(b.password || ''); if (pw.length < 6 || pw.length > 200) throw bad('Password must be at least 6 characters.');
    const salt = rndHex(16); q.setPw.run(salt, pwHash(pw, salt), u.id);
    return { body: { ok: true } };
  },

  'POST /api/delete': (req, res, u) => {
    if (!u) throw bad('Not signed in', 401);
    q.delUser.run(u.id);
    return { body: { ok: true }, cookie: cookieHeader('', 0) };
  },

  'POST /api/settings': (req, res, u, b) => {
    if (!u) throw bad('Not signed in', 401);
    const risk = RISKS.includes(b.risk) ? b.risk : u.risk, rows = PAYTABLES[b.rows] ? +b.rows : u.rows;
    let cs = typeof b.clientSeed === 'string' ? b.clientSeed.trim().slice(0, 64) : u.client_seed; if (!cs) cs = rndHex(6);
    q.settings.run(risk, rows, b.sound === false ? 0 : b.sound === true ? 1 : u.sound, cs, u.id);
    return { body: { clientSeed: cs } };
  },

  'POST /api/reset-stats': (req, res, u) => { if (!u) throw bad('Not signed in', 401); q.resetStats.run(u.id); return { body: { ok: true } }; },

  'POST /api/drop': (req, res, u, b) => {
    if (!u) throw bad('Not signed in', 401);
    checkRate(u.id);
    const rows = +b.rows, risk = b.risk, betC = money(b.bet);
    if (!PAYTABLES[rows] || !RISKS.includes(risk)) throw bad('Invalid game settings');
    if (betC < 10 || betC > 100000000) throw bad('Invalid bet');
    return { body: tx(() => {
      const me = q.userById.get(u.id);
      if (betC > me.balance) throw bad('Not enough balance', 402);
      const bytes = hmacBytes(me.server_seed, `${me.client_seed}:${me.nonce}`);
      const bucket = PlinkoSim.run(bytes, rows), mult = PAYTABLES[rows][risk][bucket];
      const payout = Math.round(betC * mult), bal = me.balance - betC + payout, seq = me.bet_seq + 1;
      q.settle.run(bal, payout - betC, mult, seq, me.id);
      q.insBet.run(me.id, seq, betC, rows, risk, bucket, mult, payout, me.epoch, me.nonce, me.client_seed, Date.now());
      q.insTop.run(me.id, me.name, mult, rows, risk, Math.round(2 ** rows / binom(rows, bucket)), Date.now());
      q.pruneTop.run(me.id, me.id);
      return { id: seq, nonce: me.nonce, bytes: toHex(bytes), bucket, mult, payout: dollars(payout), balance: dollars(bal), drops: me.drops + 1, pnl: dollars(me.pnl + payout - betC), best: Math.max(me.best, mult) };
    })() };
  },

  'POST /api/reveal': (req, res, u) => {
    if (!u) throw bad('Not signed in', 401);
    return { body: tx(() => {
      const me = q.userById.get(u.id), seed = rndHex(32);
      const out = { seed: me.server_seed, hash: sha256(me.server_seed), bets: q.epochBets.all(me.id, me.epoch).map(r => ({ rows: r.rows, bucket: r.bucket, nonce: r.nonce, client: r.client_seed })), newHash: sha256(seed) };
      q.rotate.run(seed, me.id);
      return out;
    })() };
  },

  'POST /api/tx': (req, res, u, b) => {
    if (!u) throw bad('Not signed in', 401);
    const type = b.type === 'wd' ? 'wd' : b.type === 'dep' ? 'dep' : null; if (!type) throw bad('Invalid transaction');
    const bank = ['ABA Bank', 'ACLEDA Bank', 'Wing Bank'].includes(b.bank) ? b.bank : null; if (!bank) throw bad('Choose a bank.');
    const amt = money(b.amount);
    if (amt < (type === 'wd' ? 100 : 500)) throw bad(`Enter an amount of at least $${type === 'wd' ? 1 : 5}.`);
    if (amt > 100000000) throw bad('Amount too large.');
    if (type === 'wd' && String(b.account || '').replace(/\s/g, '').length < 6) throw bad('Enter a valid account number.');
    return { body: tx(() => {
      const me = q.userById.get(u.id);
      if (type === 'wd' && amt > me.balance) throw bad(`Amount exceeds your balance ($${dollars(me.balance).toFixed(2)}).`);
      const bal = me.balance + (type === 'dep' ? amt : -amt);
      q.setBal.run(bal, me.id); q.insTx.run(me.id, type, bank, amt, Date.now());
      return { balance: dollars(bal), txs: q.txs.all(me.id).map(x => ({ type: x.type, bank: x.bank, amount: dollars(x.amount), t: x.t })) };
    })() };
  },

  'POST /api/tx-clear': (req, res, u) => { if (!u) throw bad('Not signed in', 401); q.clearTxs.run(u.id); return { body: { ok: true } }; },

  'GET /api/top': (req, res, u, b, url) => {
    const rows = url.searchParams.get('who') === 'mine' && u ? q.topMine.all(u.id) : q.topWorld.all();
    return { body: rows.map(r => ({ user: r.name, m: r.m, rows: r.rows, risk: r.risk, odds: r.odds, t: r.t })) };
  },
};

/* ---------- static files ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
const STATIC = new Set(fs.readdirSync(__dirname).filter(f => /\.(html|js|css|png)$/.test(f) && f !== 'server.js'));
function serveStatic(req, res, pathname) {
  let name = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
  if (!STATIC.has(name)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
  const file = path.join(__dirname, name);
  res.writeHead(200, { 'Content-Type': MIME[path.extname(name)], 'Cache-Control': name.endsWith('.png') ? 'public, max-age=86400' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}

/* ---------- server ---------- */
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'), key = `${req.method} ${url.pathname}`;
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw bad('Method not allowed', 405);
      return serveStatic(req, res, url.pathname);
    }
    const route = routes[key]; if (!route) throw bad('Not found', 404);
    if (req.method === 'POST') { // CSRF guard on top of SameSite=Lax
      const origin = req.headers.origin;
      if (origin) { let h; try { h = new URL(origin).host; } catch (e) {} if (h !== req.headers.host) throw bad('Bad origin', 403); }
    }
    const body = req.method === 'POST' ? await readBody(req) : {};
    const user = sessionUser(req);
    const out = await route(req, res, user, body, url);
    send(res, 200, out.body, out.cookie ? { 'Set-Cookie': out.cookie } : {});
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    console.error(e); send(res, 500, { error: 'Server error' });
  }
});
setInterval(() => { q.purgeSess.run(Date.now()); }, 3600 * 1000).unref();
server.listen(PORT, HOST, () => console.log(`PLINKO running on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}  (db: ${path.join(DATA_DIR, 'plinko.db')})`));
