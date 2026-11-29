'use strict';
// Jaxycapie server: akun, penyimpanan data pengguna, dan proxy AI untuk rencana latihan.
// Tanpa dependensi luar. Node 18+.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = +process.env.PORT || 3000;
const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUB = path.join(__dirname, 'public');
const ORIGIN = process.env.ALLOW_ORIGIN || '*';
fs.mkdirSync(DIR, { recursive: true });
const DBF = path.join(DIR, 'db.json'), SF = path.join(DIR, 'secret.key');
let db = { users: {} };
try { db = JSON.parse(fs.readFileSync(DBF, 'utf8')); } catch {}
const SECRET = process.env.SECRET || (() => { try { return fs.readFileSync(SF, 'utf8'); } catch { const s = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(SF, s, { mode: 0o600 }); return s; } })();
const persist = () => { const t = DBF + '.tmp'; fs.writeFileSync(t, JSON.stringify(db)); fs.renameSync(t, DBF); };

/* ---------- kunci & model AI (isi lewat environment variable) ---------- */
const K = { claude: process.env.ANTHROPIC_API_KEY, openai: process.env.OPENAI_API_KEY, gemini: process.env.GEMINI_API_KEY, deepseek: process.env.DEEPSEEK_API_KEY };
const M = { claude: process.env.CLAUDE_MODEL || 'claude-sonnet-5-5', openai: process.env.OPENAI_MODEL || 'gpt-4o-mini', gemini: process.env.GEMINI_MODEL || 'gemini-2.0-flash', deepseek: process.env.DEEPSEEK_MODEL || 'deepseek-chat' };
const B = { openai: process.env.OPENAI_BASE || 'https://api.openai.com/v1', deepseek: process.env.DEEPSEEK_BASE || 'https://api.deepseek.com' };

/* ---------- keamanan ---------- */
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const sign = p => { const b = Buffer.from(JSON.stringify(p)).toString('base64url'); return b + '.' + crypto.createHmac('sha256', SECRET).update(b).digest('base64url'); };
function verify(t) {
  try {
    const [b, s] = String(t).split('.'); const e = crypto.createHmac('sha256', SECRET).update(b).digest('base64url');
    if (s.length !== e.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(e))) return null;
    const p = JSON.parse(Buffer.from(b, 'base64url')); return p.exp > Date.now() ? p : null;
  } catch { return null; }
}
const hits = new Map();
function limited(key, max, ms) { const n = Date.now(), a = (hits.get(key) || []).filter(t => n - t < ms); a.push(n); hits.set(key, a); return a.length > max; }
const num = (v, lo, hi) => { v = +v; return Number.isFinite(v) && v >= lo && v <= hi ? v : 0; };
const prof = b => ({ name: String(b.name || '').trim().slice(0, 40), weight: num(b.weight, 25, 300), height: num(b.height, 100, 250), age: num(b.age, 10, 100), goalW: num(b.goalW, 25, 300) });
const pub = u => ({ email: u.email, ...u.profile });

/* ---------- AI ---------- */
const SYS = 'Kamu pelatih kebugaran untuk pemula yang ingin menurunkan berat badan secara bertahap dan aman. Balas HANYA dengan JSON valid, tanpa teks atau markdown lain.';
function prompt(p, prev) {
  return JSON.stringify({
    tugas: 'Susun rencana latihan 7 hari (index 0 = Senin sampai 6 = Minggu) untuk pekan ini.',
    pengguna: { usia: p.age || null, berat_kg: p.weight || null, tinggi_cm: p.height || null, target_berat_kg: p.goalW || null },
    aturan: [
      '4 sampai 5 hari latihan, minimal 1 hari istirahat penuh, sisanya jalan santai',
      'tiap sesi total 20 sampai 40 menit (jumlah s), mulai dengan pemanasan dan akhiri dengan pendinginan',
      'tanpa alat, rendah benturan, aman untuk pemula; jangan beri klaim medis atau target diet ekstrem',
      'variasikan latihan dan HINDARI nama latihan berikut dari pekan lalu: ' + (prev.slice(0, 60).join(', ') || '(tidak ada)'),
      'nama dan deskripsi dalam Bahasa Indonesia, ringkas'
    ],
    skema: { title: 'string', tip: 'string', days: [{ focus: 'string', rest: 'boolean', steps: [{ n: 'nama', d: 'deskripsi singkat', s: 'detik 20-1800', met: 'MET 2-8' }] }] }
  });
}
async function callAI(prov, user) {
  const j = (u, h, b) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b), signal: AbortSignal.timeout(50000) })
    .then(r => { if (!r.ok) throw new Error(prov + ' ' + r.status); return r.json(); });
  if (prov === 'claude') { const r = await j('https://api.anthropic.com/v1/messages', { 'x-api-key': K.claude, 'anthropic-version': '2023-06-01' }, { model: M.claude, max_tokens: 4000, system: SYS, messages: [{ role: 'user', content: user }] }); return r.content.map(c => c.text || '').join(''); }
  if (prov === 'openai' || prov === 'deepseek') { const r = await j(B[prov] + '/chat/completions', { authorization: 'Bearer ' + K[prov] }, { model: M[prov], messages: [{ role: 'system', content: SYS }, { role: 'user', content: user }], response_format: { type: 'json_object' } }); return r.choices[0].message.content; }
  if (prov === 'gemini') { const r = await j(`https://generativelanguage.googleapis.com/v1beta/models/${M.gemini}:generateContent`, { 'x-goog-api-key': K.gemini }, { systemInstruction: { parts: [{ text: SYS }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { responseMimeType: 'application/json' } }); return r.candidates[0].content.parts.map(p => p.text || '').join(''); }
  throw new Error('provider');
}
function clean(p, src) {
  const cl = (v, lo, hi) => { v = +v; if (!Number.isFinite(v)) throw new Error('angka'); return Math.min(hi, Math.max(lo, v)); };
  if (!p || !Array.isArray(p.days) || p.days.length !== 7) throw new Error('format');
  return {
    title: String(p.title || 'Rencana pekan ini').slice(0, 60), tip: String(p.tip || '').slice(0, 200), src,
    days: p.days.map(d => ({
      focus: String(d.focus || '').slice(0, 30),
      steps: d.rest ? [] : (Array.isArray(d.steps) ? d.steps : []).slice(0, 12).map(s => ({ n: String(s.n).slice(0, 40), d: String(s.d || '').slice(0, 70), s: Math.round(cl(s.s, 20, 1800)), met: Math.round(cl(s.met, 1.5, 9) * 10) / 10 }))
    }))
  };
}
async function makePlan(u, want, prev) {
  const have = ['claude', 'openai', 'gemini', 'deepseek'].filter(k => K[k]);
  const order = have.includes(want) ? [want, ...have.filter(k => k !== want)] : have;
  for (const prov of order) {
    try {
      let t = (await callAI(prov, prompt(u.profile, prev))).trim().replace(/^```(?:json)?/i, '').replace(/```$/, '');
      return clean(JSON.parse(t), prov);
    } catch (e) { console.error('AI gagal:', prov, e.message); }
  }
  return null;
}

/* ---------- HTTP ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };
const send = (res, c, o) => { res.writeHead(c, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
const body = req => new Promise((ok, no) => { let d = '', n = 0; req.on('data', c => { n += c.length; if (n > 1.5e6) { no(new Error('besar')); req.destroy(); } else d += c; }); req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch { no(new Error('json')); } }); });

async function api(req, res, url) {
  const ip = req.socket.remoteAddress;
  let b; try { b = await body(req); } catch { return send(res, 400, { error: 'Permintaan tidak valid' }); }
  if (url === '/api/register') {
    if (limited('r' + ip, 10, 36e5)) return send(res, 429, { error: 'Terlalu banyak percobaan, coba lagi nanti' });
    const email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) return send(res, 400, { error: 'Format email tidak valid' });
    if (pw.length < 8 || pw.length > 128) return send(res, 400, { error: 'Kata sandi minimal 8 karakter' });
    const p = prof(b); if (!p.weight) return send(res, 400, { error: 'Isi berat badan yang valid (25–300 kg)' });
    if (db.users[email]) return send(res, 409, { error: 'Email sudah terdaftar' });
    const salt = crypto.randomBytes(16).toString('hex');
    db.users[email] = { email, salt, hash: hashPw(pw, salt), profile: p, store: {}, created: Date.now() }; persist();
    return send(res, 200, { token: sign({ e: email, exp: Date.now() + 30 * 864e5 }), user: pub(db.users[email]), data: {} });
  }
  if (url === '/api/login') {
    if (limited('l' + ip, 10, 6e5)) return send(res, 429, { error: 'Terlalu banyak percobaan, coba lagi nanti' });
    const email = String(b.email || '').trim().toLowerCase(), u = db.users[email], salt = u ? u.salt : 'x'.repeat(32);
    const h = hashPw(String(b.password || ''), salt);
    if (!u || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(u.hash))) return send(res, 401, { error: 'Email atau kata sandi salah' });
    return send(res, 200, { token: sign({ e: email, exp: Date.now() + 30 * 864e5 }), user: pub(u), data: u.store || {} });
  }
  const auth = verify((req.headers.authorization || '').replace(/^Bearer /, '')), u = auth && db.users[auth.e];
  if (!u) return send(res, 401, { error: 'Sesi berakhir, silakan masuk lagi' });
  if (url === '/api/me') return send(res, 200, { user: pub(u), data: u.store || {} });
  if (url === '/api/sync') {
    if (b.profile && typeof b.profile === 'object') u.profile = { ...u.profile, ...Object.fromEntries(Object.entries(prof(b.profile)).filter(([k, v]) => v || k === 'name')) };
    const s = u.store = u.store || {};
    if (b.data && typeof b.data === 'object') s.data = b.data;
    if (Array.isArray(b.alarms)) s.alarms = b.alarms.slice(0, 50);
    if (b.set && typeof b.set === 'object') s.set = b.set;
    if (b.plans && typeof b.plans === 'object') s.plans = b.plans;
    persist(); return send(res, 200, { ok: true });
  }
  if (url === '/api/plan') {
    if (limited('p' + u.email, 12, 36e5)) return send(res, 429, { error: 'Terlalu sering membuat rencana' });
    const prev = Array.isArray(b.prev) ? b.prev.map(String) : [];
    const plan = await makePlan(u, String(b.provider || 'auto'), prev);
    return plan ? send(res, 200, { plan }) : send(res, 503, { error: 'AI tidak tersedia' });
  }
  send(res, 404, { error: 'Tidak ditemukan' });
}

http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', ORIGIN);
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url.startsWith('/api/')) { if (req.method !== 'POST') return send(res, 405, { error: 'Metode tidak diizinkan' }); return api(req, res, url).catch(e => { console.error(e); send(res, 500, { error: 'Kesalahan server' }); }); }
  const f = path.join(PUB, url === '/' ? 'index.html' : url);
  if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('Not found'); } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
}).listen(PORT, () => console.log('Jaxycapie berjalan di http://localhost:' + PORT + ' | AI aktif: ' + (Object.keys(K).filter(k => K[k]).join(', ') || 'tidak ada (rencana disusun otomatis di aplikasi)')));
