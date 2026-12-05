// Lala Boutique API: shared by server.js (own computer / Render) and netlify/functions/api.js (Netlify).
//
//   handleApi({ method, url, headers, body, ip })  ->  { status, json }
//
// url is the path only (e.g. /api/products); body is the raw request body (string or Buffer) or empty.
// Admin logins are signed tokens (no server memory needed), so they keep working on Netlify,
// where every request may run on a different machine.
const crypto = require('crypto');
const db = require('./db');

const CATEGORIES = ['croptops', 'anarkali', 'sarees', 'shortkurtis', 'kurtisets', 'pants'];
// sections used before December 2026, and where their products belong now
const OLD_CATEGORY = { lehengas: 'anarkali', halfsarees: 'croptops', kurtis: 'shortkurtis' };
const DEFAULT_SETTINGS = {
  shopName: 'Lala Boutique',
  whatsapp: '',
  currency: '₹',
  // the About side panel next to the shop front (all optional; empty fields are not shown)
  about: { title: '', text: '', highlights: '', address: '', hours: '', phone: '', instagram: '', maps: '' },
  staff: { croptops: 'Divya', anarkali: 'Meena', sarees: 'Priya', shortkurtis: 'Kavya', kurtisets: 'Anitha', pants: 'Revathi', billing: 'Lakshmi', new: 'Lala' },
};

// 919876543210 style; a 10-digit Indian mobile gets 91 in front. '' if it doesn't look like a number.
function normWhatsapp(v) {
  let wa = String(v || '').replace(/[^\d]/g, '').replace(/^0+/, '');
  if (wa.length === 10) wa = '91' + wa;
  return wa.length >= 11 && wa.length <= 15 ? wa : '';
}
// WHATSAPP_NUMBER (host setting) is used until the owner saves a number on the admin page.
const ENV_WHATSAPP = normWhatsapp(process.env.WHATSAPP_NUMBER);
async function settings() {
  const saved = (await db.getSettings()) || {};
  const s = { ...DEFAULT_SETTINGS, ...saved, staff: { ...DEFAULT_SETTINGS.staff, ...(saved.staff || {}) }, about: { ...DEFAULT_SETTINGS.about, ...(saved.about || {}) } };
  if (!s.whatsapp) s.whatsapp = ENV_WHATSAPP;
  return s;
}

// ---------- admin auth ----------
const SESSION_MS = 12 * 60 * 60 * 1000;
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
// ADMIN_PASSWORD (host setting) locks the admin login to that password: nobody can create or
// change it from the website. Without it, the first visit to /admin.html sets it.
let ENV_ADMIN = null;
if (process.env.ADMIN_PASSWORD) {
  if (process.env.ADMIN_PASSWORD.length < 6) throw new Error('ADMIN_PASSWORD must be at least 6 characters.');
  const salt = sha256('lala-admin-salt:' + process.env.ADMIN_PASSWORD).slice(0, 32); // same on every server copy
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
// Token = expiry time + signature. The key comes from SESSION_SECRET, or else from the password
// hash, so changing the password logs everyone out.
const signKey = (a) => process.env.SESSION_SECRET || sha256('lala-session:' + a.salt + a.hash);
const sign = (a, exp) => crypto.createHmac('sha256', signKey(a)).update('lala-admin:' + exp).digest('hex');
async function newToken() {
  const exp = Date.now() + SESSION_MS;
  return exp + '.' + sign(await adminRecord(), exp);
}
async function authed(headers) {
  const m = String(headers.authorization || '').match(/^Bearer (\d{13})\.([0-9a-f]{64})$/);
  if (!m || Number(m[1]) < Date.now()) return false;
  const a = await adminRecord();
  if (!a) return false;
  return crypto.timingSafeEqual(Buffer.from(sign(a, m[1]), 'hex'), Buffer.from(m[2], 'hex'));
}

// Best effort per server copy (on Netlify each copy keeps its own count).
const failed = new Map(); // ip -> { n, until }
function throttled(ip) { const f = failed.get(ip); return f && f.until > Date.now(); }
function noteFail(ip) {
  const f = failed.get(ip) || { n: 0, until: 0 };
  f.n++; if (f.n >= 5) { f.until = Date.now() + 5 * 60 * 1000; f.n = 0; }
  failed.set(ip, f);
}
// at most 8 orders per visitor address every 10 minutes (stops spam on the public link)
const orderLog = new Map(); // ip -> [timestamps]
function tooManyOrders(ip) {
  const now = Date.now(), recent = (orderLog.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  orderLog.set(ip, recent);
  if (recent.length >= 8) return true;
  recent.push(now); return false;
}

const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile|webOS|BlackBerry/i;
const isMobile = (headers) => MOBILE_UA.test(headers['user-agent'] || '');

// ---------- helpers ----------
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
function parseBody(raw, limit = 12 * 1024 * 1024) {
  if (raw == null || raw.length === 0) return {};
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw), 'utf8');
  if (buf.length > limit) throw new HttpError(413, 'File is too large.');
  try { const v = JSON.parse(buf.toString('utf8')); return v && typeof v === 'object' ? v : {}; } catch { throw new HttpError(400, 'Bad request.'); }
}
const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0; };
function cleanProduct(p, id) {
  return {
    id,
    category: CATEGORIES.includes(p.category) ? p.category : OLD_CATEGORY[p.category] || 'sarees',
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

// products saved under an old section show in the section that replaced it
const listProducts = async () => (await db.listProducts()).map((p) => (OLD_CATEGORY[p.category] ? { ...p, category: OLD_CATEGORY[p.category] } : p));

// ---------- routes ----------
async function route({ method: m, url, headers, body: raw, ip }) {
  const ok = (json) => ({ status: 200, json });
  const err = (status, error) => ({ status, json: { error } });
  const body = (limit) => parseBody(raw, limit);

  if (url === '/api/products' && m === 'GET') return ok(await listProducts());
  if (url === '/api/settings' && m === 'GET') { const s = await settings(); return ok({ shopName: s.shopName, currency: s.currency, staff: s.staff, hasWhatsapp: !!s.whatsapp, whatsapp: s.whatsapp, about: s.about }); }

  if (url === '/api/orders' && m === 'POST') {
    const b = body(200 * 1024);
    const products = await listProducts();
    const wanted = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((it) => ({ it, p: products.find((x) => x.id === (it && it.id)) })).filter((x) => x.p);
    for (const { it, p } of wanted) {
      if (p.stock === 0) return err(409, `Sorry, ${p.name} is sold out. Please remove it from your bag.`);
      if (num(it.qty) > p.stock) return err(409, `Only ${p.stock} left of ${p.name}. Please lower the quantity.`);
    }
    const items = wanted.map(({ it, p }) => ({ id: p.id, name: p.name, size: str(it.size, 12), qty: Math.min(20, Math.max(1, num(it.qty))), price: p.price }));
    const c = b.customer || {};
    const customer = { name: str(c.name, 80), phone: str(c.phone, 20), address: str(c.address, 400), note: str(c.note, 300) };
    if (!items.length) return err(400, 'Your bag is empty.');
    if (!customer.name || !/^[+\d][\d\s-]{6,}$/.test(customer.phone)) return err(400, 'Please give your name and a valid phone number.');
    if (tooManyOrders(ip)) return err(429, 'Too many orders in a short time. Please wait a few minutes or message the shop on WhatsApp.');
    const id = 'LB' + Date.now().toString(36).toUpperCase().slice(-6);
    const total = items.reduce((s, i) => s + i.price * i.qty, 0);
    const order = { id, items, customer, total, lang: b.lang === 'ta' ? 'ta' : 'en', status: 'new', createdAt: new Date().toISOString() };
    await db.addOrder(order);
    return ok({ id, total, items, whatsapp: (await settings()).whatsapp });
  }

  // ----- admin (computers only) -----
  if (!url.startsWith('/api/admin/')) return err(404, 'Not found');
  if (isMobile(headers)) return err(403, 'The admin panel opens only on a computer.');
  if (url === '/api/admin/status' && m === 'GET') return ok({ setup: !!(await adminRecord()), authed: await authed(headers), locked: !!ENV_ADMIN, readOnly: !!db.readOnly, ...(db.readOnly ? { missing: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].filter((k) => !(process.env[k] || '').trim()) } : {}) });
  if (url === '/api/admin/setup' && m === 'POST') {
    if (await adminRecord()) return err(409, 'Admin password is already set.');
    if (db.readOnly) return err(503, 'Set ADMIN_PASSWORD in the hosting settings (Netlify → Site configuration → Environment variables), then redeploy.');
    const b = body(4096);
    if (str(b.password, 200).length < 6) return err(400, 'Use at least 6 characters.');
    await setPw(b.password); return ok({ token: await newToken() });
  }
  if (url === '/api/admin/login' && m === 'POST') {
    if (throttled(ip)) return err(429, 'Too many tries. Wait 5 minutes.');
    const b = body(4096);
    if (!(await checkPw(b.password))) { noteFail(ip); return err(401, 'Wrong password.'); }
    failed.delete(ip); return ok({ token: await newToken() });
  }
  if (!(await authed(headers))) return err(401, 'Please log in again.');

  if (url === '/api/admin/logout' && m === 'POST') return ok({ ok: true }); // the page forgets its token
  if (url === '/api/admin/password' && m === 'POST') {
    const b = body(4096);
    if (ENV_ADMIN) return err(400, 'The password is set in the hosting settings (ADMIN_PASSWORD). Change it there.');
    if (!(await checkPw(b.current))) return err(401, 'Current password is wrong.');
    if (str(b.password, 200).length < 6) return err(400, 'Use at least 6 characters.');
    await setPw(b.password); return ok({ ok: true });
  }
  if (url === '/api/admin/settings' && m === 'PUT') {
    const b = body(16 * 1024);
    const cur = await settings();
    const staff = { ...cur.staff };
    for (const k of Object.keys(DEFAULT_SETTINGS.staff)) if (b.staff && str(b.staff[k], 30)) staff[k] = str(b.staff[k], 30);
    const typed = str(b.whatsapp, 20), wa = normWhatsapp(typed);
    if (typed.replace(/[^\d]/g, '') && !wa) return err(400, 'Enter the WhatsApp number with country code, e.g. 919876543210.');
    let about = cur.about;
    if (b.about && typeof b.about === 'object') {
      const a = b.about, maps = str(a.maps, 500);
      about = {
        title: str(a.title, 80), text: str(a.text, 800), highlights: str(a.highlights, 800),
        address: str(a.address, 300), hours: str(a.hours, 200), phone: str(a.phone, 30),
        instagram: str(a.instagram, 60).replace(/^@+/, '').replace(/[^\w.]/g, ''),
        maps: /^https:\/\//i.test(maps) ? maps : '',
      };
    }
    const next = { shopName: str(b.shopName, 60) || cur.shopName, whatsapp: wa, currency: cur.currency, staff, about };
    await db.saveSettings(next); return ok(next);
  }
  if (url === '/api/admin/settings' && m === 'GET') return ok(await settings());
  if (url === '/api/admin/products' && m === 'POST') {
    const p = cleanProduct(body(), 'p' + crypto.randomBytes(5).toString('hex'));
    return ok(await db.addProduct(p));
  }
  const pm = url.match(/^\/api\/admin\/products\/([\w-]+)$/);
  if (pm && m === 'PUT') {
    const b = body();
    const before = await db.getProduct(pm[1]);
    if (!before) return err(404, 'Product not found.');
    const p = await db.updateProduct(cleanProduct(b, pm[1]));
    await db.removeImages(before.images.filter((u) => !p.images.includes(u))); // photos the owner took off
    return ok(p);
  }
  if (pm && m === 'DELETE') {
    const p = await db.deleteProduct(pm[1]);
    if (p) await db.removeImages(p.images);
    return ok({ ok: true });
  }
  if (url === '/api/admin/upload' && m === 'POST') {
    const b = body();
    const mm = typeof b.dataUrl === 'string' && b.dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!mm) return err(400, 'Only JPG, PNG or WebP photos.');
    const name = crypto.randomBytes(8).toString('hex') + '.' + (mm[1] === 'jpeg' ? 'jpg' : mm[1]);
    return ok({ url: await db.putImage(name, Buffer.from(mm[2], 'base64'), 'image/' + mm[1]) });
  }
  if (url === '/api/admin/orders' && m === 'GET') return ok(await db.listOrders());
  const om = url.match(/^\/api\/admin\/orders\/([\w-]+)$/);
  if (om && m === 'PUT') {
    const b = body(4096);
    if (!['new', 'confirmed', 'shipped', 'delivered', 'cancelled'].includes(b.status)) return err(400, 'Unknown status.');
    const o = await db.setOrderStatus(om[1], b.status);
    if (!o) return err(404, 'Order not found.');
    return ok(o);
  }
  return err(404, 'Not found');
}

async function handleApi(req) {
  try {
    return await route({ ...req, headers: req.headers || {}, ip: req.ip || 'unknown' });
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, json: { error: e.message } };
    if (e.code === 'READ_ONLY') return { status: 503, json: { error: 'Saving needs the database. Connect Supabase in the hosting settings (see DEPLOY.md), then try again.' } };
    console.error(e);
    return { status: 500, json: { error: 'Something went wrong on the server. Please try again.' } };
  }
}

module.exports = { handleApi, isMobile, dataKind: db.kind };
