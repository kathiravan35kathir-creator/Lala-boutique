// Lala Boutique server (no npm packages needed).
// Run:  node server.js   →  shop: http://localhost:5173   admin: http://localhost:5173/admin.html
//
// Where the data lives (see db.js):
//   • With SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY set (in .env or the host's settings):
//     products, orders, settings and the admin password in Supabase; photos in Supabase Storage.
//   • Otherwise: JSON files in ./data and photos in ./uploads (good for testing on your computer).
// ADMIN_PASSWORD (optional) fixes the admin password, so a public link can't be taken over.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* no .env file: use the host's environment */ }
const db = require('./db');

const root = __dirname;
const port = process.env.PORT || 5173;
// Behind a hosting proxy (Render etc.) the visitor's address is in X-Forwarded-For.
const BEHIND_PROXY = !!(process.env.RENDER || process.env.TRUST_PROXY);

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.ico': 'image/x-icon',
};
const CATEGORIES = ['sarees', 'lehengas', 'halfsarees', 'kurtis'];

const DEFAULT_SETTINGS = {
  shopName: 'Lala Boutique',
  whatsapp: '',
  currency: '₹',
  staff: { sarees: 'Priya', lehengas: 'Divya', halfsarees: 'Meena', kurtis: 'Kavya', billing: 'Lakshmi', new: 'Lala' },
};
const settings = async () => ({ ...DEFAULT_SETTINGS, ...((await db.getSettings()) || {}) });

// ---------- admin auth ----------
const sessions = new Map(); // token -> expiry
const SESSION_MS = 12 * 60 * 60 * 1000;
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
// ADMIN_PASSWORD (set on the host, e.g. Render → Environment) locks the admin login to that password:
// nobody can create or change it from the website. Without it, the first visit to /admin.html sets it.
let ENV_ADMIN = null;
if (process.env.ADMIN_PASSWORD) {
  if (process.env.ADMIN_PASSWORD.length < 6) { console.error('ADMIN_PASSWORD must be at least 6 characters.'); process.exit(1); }
  const salt = crypto.randomBytes(16).toString('hex');
  ENV_ADMIN = { salt, hash: hashPw(process.env.ADMIN_PASSWORD, salt) };
}
const adminRecord = async () => ENV_ADMIN || (await db.getAdmin());
async function checkPw(pw) {
  const a = await adminRecord();
  if (!a || typeof pw !== 'string') return false;
  const h = Buffer.from(hashPw(pw, a.salt), 'hex');
  return crypto.timingSafeEqual(h, Buffer.from(a.hash, 'hex'));
}
function setPw(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return db.saveAdmin({ salt, hash: hashPw(pw, salt) });
}
function newSession() {
  const t = crypto.randomBytes(32).toString('hex');
  sessions.set(t, Date.now() + SESSION_MS);
  return t;
}
function authed(req) {
  const t = (req.headers.authorization || '').replace(/^Bearer /, '');
  const exp = sessions.get(t);
  if (!exp || exp < Date.now()) { sessions.delete(t); return false; }
  return true;
}
const failed = new Map(); // ip -> { n, until }
function throttled(ip) { const f = failed.get(ip); return f && f.until > Date.now(); }
function noteFail(ip) {
  const f = failed.get(ip) || { n: 0, until: 0 };
  f.n++; if (f.n >= 5) { f.until = Date.now() + 5 * 60 * 1000; f.n = 0; }
  failed.set(ip, f);
}

// at most 8 orders per visitor address every 10 minutes (stops spam on the public link)
const gzCache = new Map(); // file hash -> gzipped bytes
const orderLog = new Map(); // ip -> [timestamps]
function tooManyOrders(ip) {
  const now = Date.now(), recent = (orderLog.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  orderLog.set(ip, recent);
  if (recent.length >= 8) return true;
  recent.push(now); return false;
}

// ---------- admin is for computers only ----------
const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile|webOS|BlackBerry/i;
const isMobile = (req) => MOBILE_UA.test(req.headers['user-agent'] || '');
const PC_ONLY_PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Lala Boutique · Admin</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:radial-gradient(circle at 30% 20%,#7a2447,#3b0c20);color:#3d2530;padding:20px;box-sizing:border-box}
div{background:#f8f0e5;border-radius:16px;padding:28px;max-width:360px;text-align:center}h1{font:italic 600 30px Georgia,serif;color:#5c1834;margin:0 0 10px}p{line-height:1.5;margin:8px 0}a{color:#5c1834}</style></head>
<body><div><h1>Lala</h1><p><b>The admin panel opens only on a computer.</b></p><p>அட்மின் பேனல் கம்ப்யூட்டரில் மட்டுமே திறக்கும்.</p><p><a href="./">← Back to the shop</a></p></div></body></html>`;

// ---------- helpers ----------
function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function readBody(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}
const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0; };
function cleanProduct(p, id) {
  return {
    id,
    category: CATEGORIES.includes(p.category) ? p.category : 'sarees',
    name: str(p.name, 120) || 'Untitled',
    nameTa: str(p.nameTa, 120),
    price: num(p.price),
    mrp: num(p.mrp),
    fabric: str(p.fabric, 80),
    color: str(p.color, 60),
    swatch: /^#[0-9a-f]{6}$/i.test(p.swatch) ? p.swatch : '#8e1b3a',
    accent: /^#[0-9a-f]{6}$/i.test(p.accent) ? p.accent : '#d9aa55',
    sizes: Array.isArray(p.sizes) ? p.sizes.map((s) => str(s, 12)).filter(Boolean).slice(0, 10) : [],
    stock: num(p.stock),
    isNew: !!p.isNew,
    description: str(p.description, 1200),
    descriptionTa: str(p.descriptionTa, 1200),
    images: Array.isArray(p.images) ? p.images.filter(db.isOwnImage).slice(0, 8) : [],
    updatedAt: new Date().toISOString(),
  };
}

// ---------- API ----------
async function api(req, res, url) {
  const m = req.method;
  const ip = (BEHIND_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress;

  if (url === '/api/products' && m === 'GET') return send(res, 200, await db.listProducts());
  if (url === '/api/settings' && m === 'GET') { const s = await settings(); return send(res, 200, { shopName: s.shopName, currency: s.currency, staff: s.staff, hasWhatsapp: !!s.whatsapp, whatsapp: s.whatsapp }); }

  if (url === '/api/orders' && m === 'POST') {
    const b = await readBody(req, 200 * 1024);
    const products = await db.listProducts();
    const wanted = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((it) => ({ it, p: products.find((x) => x.id === it.id) })).filter((x) => x.p);
    for (const { it, p } of wanted) {
      if (p.stock === 0) return send(res, 409, { error: `Sorry, ${p.name} is sold out. Please remove it from your bag.` });
      if (num(it.qty) > p.stock) return send(res, 409, { error: `Only ${p.stock} left of ${p.name}. Please lower the quantity.` });
    }
    const items = wanted.map(({ it, p }) => ({ id: p.id, name: p.name, size: str(it.size, 12), qty: Math.min(20, Math.max(1, num(it.qty))), price: p.price }));
    const customer = { name: str(b.customer && b.customer.name, 80), phone: str(b.customer && b.customer.phone, 20), address: str(b.customer && b.customer.address, 400), note: str(b.customer && b.customer.note, 300) };
    if (!items.length) return send(res, 400, { error: 'Your bag is empty.' });
    if (!customer.name || !/^[+\d][\d\s-]{6,}$/.test(customer.phone)) return send(res, 400, { error: 'Please give your name and a valid phone number.' });
    if (tooManyOrders(ip)) return send(res, 429, { error: 'Too many orders in a short time. Please wait a few minutes or message the shop on WhatsApp.' });
    const id = 'LB' + Date.now().toString(36).toUpperCase().slice(-6);
    const total = items.reduce((s, i) => s + i.price * i.qty, 0);
    const order = { id, items, customer, total, lang: b.lang === 'ta' ? 'ta' : 'en', status: 'new', createdAt: new Date().toISOString() };
    await db.addOrder(order);
    return send(res, 200, { id, total, items, whatsapp: (await settings()).whatsapp });
  }

  // ----- admin (computers only) -----
  if (url.startsWith('/api/admin/') && isMobile(req)) return send(res, 403, { error: 'The admin panel opens only on a computer.' });
  if (url === '/api/admin/status' && m === 'GET') return send(res, 200, { setup: !!(await adminRecord()), authed: authed(req), locked: !!ENV_ADMIN });
  if (url === '/api/admin/setup' && m === 'POST') {
    if (await adminRecord()) return send(res, 409, { error: 'Admin password is already set.' });
    const b = await readBody(req, 4096);
    if (str(b.password, 200).length < 6) return send(res, 400, { error: 'Use at least 6 characters.' });
    await setPw(b.password); return send(res, 200, { token: newSession() });
  }
  if (url === '/api/admin/login' && m === 'POST') {
    if (throttled(ip)) return send(res, 429, { error: 'Too many tries. Wait 5 minutes.' });
    const b = await readBody(req, 4096);
    if (!(await checkPw(b.password))) { noteFail(ip); return send(res, 401, { error: 'Wrong password.' }); }
    failed.delete(ip); return send(res, 200, { token: newSession() });
  }
  if (!url.startsWith('/api/admin/')) return send(res, 404, { error: 'Not found' });
  if (!authed(req)) return send(res, 401, { error: 'Please log in again.' });

  if (url === '/api/admin/logout' && m === 'POST') { sessions.delete((req.headers.authorization || '').replace(/^Bearer /, '')); return send(res, 200, { ok: true }); }
  if (url === '/api/admin/password' && m === 'POST') {
    const b = await readBody(req, 4096);
    if (ENV_ADMIN) return send(res, 400, { error: 'The password is set in the hosting settings (ADMIN_PASSWORD). Change it there.' });
    if (!(await checkPw(b.current))) return send(res, 401, { error: 'Current password is wrong.' });
    if (str(b.password, 200).length < 6) return send(res, 400, { error: 'Use at least 6 characters.' });
    await setPw(b.password); return send(res, 200, { ok: true });
  }
  if (url === '/api/admin/settings' && m === 'PUT') {
    const b = await readBody(req, 16 * 1024);
    const cur = await settings();
    const staff = { ...cur.staff };
    for (const k of Object.keys(DEFAULT_SETTINGS.staff)) if (b.staff && str(b.staff[k], 30)) staff[k] = str(b.staff[k], 30);
    let wa = str(b.whatsapp, 20).replace(/[^\d]/g, '').replace(/^0+/, '');
    if (wa.length === 10) wa = '91' + wa; // an Indian mobile number typed without the country code
    if (wa && (wa.length < 11 || wa.length > 15)) return send(res, 400, { error: 'Enter the WhatsApp number with country code, e.g. 919876543210.' });
    const next = { shopName: str(b.shopName, 60) || cur.shopName, whatsapp: wa, currency: cur.currency, staff };
    await db.saveSettings(next); return send(res, 200, next);
  }
  if (url === '/api/admin/settings' && m === 'GET') return send(res, 200, await settings());
  if (url === '/api/admin/products' && m === 'POST') {
    const b = await readBody(req);
    const p = cleanProduct(b, 'p' + crypto.randomBytes(5).toString('hex'));
    return send(res, 200, await db.addProduct(p));
  }
  const pm = url.match(/^\/api\/admin\/products\/([\w-]+)$/);
  if (pm && m === 'PUT') {
    const b = await readBody(req);
    const before = await db.getProduct(pm[1]);
    if (!before) return send(res, 404, { error: 'Product not found.' });
    const p = await db.updateProduct(cleanProduct(b, pm[1]));
    await db.removeImages(before.images.filter((u) => !p.images.includes(u))); // photos the owner took off
    return send(res, 200, p);
  }
  if (pm && m === 'DELETE') {
    const p = await db.deleteProduct(pm[1]);
    if (p) await db.removeImages(p.images);
    return send(res, 200, { ok: true });
  }
  if (url === '/api/admin/upload' && m === 'POST') {
    const b = await readBody(req);
    const mm = typeof b.dataUrl === 'string' && b.dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!mm) return send(res, 400, { error: 'Only JPG, PNG or WebP photos.' });
    const name = crypto.randomBytes(8).toString('hex') + '.' + (mm[1] === 'jpeg' ? 'jpg' : mm[1]);
    const url = await db.putImage(name, Buffer.from(mm[2], 'base64'), 'image/' + mm[1]);
    return send(res, 200, { url });
  }
  if (url === '/api/admin/orders' && m === 'GET') return send(res, 200, await db.listOrders());
  const om = url.match(/^\/api\/admin\/orders\/([\w-]+)$/);
  if (om && m === 'PUT') {
    const b = await readBody(req, 4096);
    if (!['new', 'confirmed', 'shipped', 'delivered', 'cancelled'].includes(b.status)) return send(res, 400, { error: 'Unknown status.' });
    const o = await db.setOrderStatus(om[1], b.status);
    if (!o) return send(res, 404, { error: 'Order not found.' });
    return send(res, 200, o);
  }
  return send(res, 404, { error: 'Not found' });
}

http.createServer(async (req, res) => {
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end('Bad request'); }
  if (url.startsWith('/api/')) {
    try { return await api(req, res, url); } catch (e) {
      if (e.message === 'too large') return send(res, 413, { error: 'File is too large.' });
      if (e.message === 'bad json') return send(res, 400, { error: 'Bad request.' });
      console.error(e);
      return send(res, 500, { error: 'Something went wrong on the server. Please try again.' });
    }
  }
  if (url.endsWith('/')) url += 'index.html';
  if ((url === '/admin.html' || url === '/admin') && isMobile(req)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(PC_ONLY_PAGE);
  }
  if (url === '/admin') url = '/admin.html';
  const f = path.normalize(path.join(root, url));
  const rel = path.relative(root, f);
  // never serve server-side data, server code, setup scripts or dotfiles (.env holds the secret key)
  const top = rel.split(path.sep)[0];
  if (rel.startsWith('..') || rel.split(path.sep).some((s) => s.startsWith('.')) ||
      ['data', 'scripts', 'supabase', 'node_modules', 'server.js', 'db.js', 'package.json', 'package-lock.json'].includes(top) || rel.endsWith('.md')) {
    res.writeHead(404); return res.end('Not found');
  }
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const type = types[path.extname(f).toLowerCase()] || 'application/octet-stream';
    // 3D models, fonts and libraries rarely change: let browsers keep them for a day.
    const cache = /^(assets|vendor)$/.test(top) ? 'public, max-age=86400' : 'no-cache';
    const headers = { 'Content-Type': type, 'Cache-Control': cache, Vary: 'Accept-Encoding' };
    // text files (HTML, CSS, JS, SVG, JSON) shrink ~4x with gzip, the 3D model ~25%: much faster on phones
    if (/text|javascript|json|svg|gltf/.test(type) && data.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      const key = crypto.createHash('md5').update(data).digest('hex');
      if (!gzCache.has(key)) gzCache.set(key, zlib.gzipSync(data, { level: 6 }));
      data = gzCache.get(key); headers['Content-Encoding'] = 'gzip';
    }
    res.writeHead(200, headers);
    res.end(data);
  });
}).listen(port, () => console.log(`Lala Boutique running at http://localhost:${port}  (admin: /admin.html) · data: ${db.kind}`));
