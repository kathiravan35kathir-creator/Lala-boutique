// Lala Boutique data store.
//
// Two backends with the same async interface:
//   • Supabase — used when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set (the live website).
//                Products, orders and settings live in Postgres; photos in a Storage bucket.
//   • Local    — JSON files in ./data and photos in ./uploads (for running on your own computer).
//   • Read-only — on Netlify without Supabase: shows the products in data/products.json and lets
//                 customers order on WhatsApp, but nothing is saved (admin changes need Supabase).
//
// The server talks to Supabase with plain fetch (no npm packages) using the service-role key,
// which stays on the server. The tables have row-level security switched on with no policies,
// so nobody can read or change them from a browser with the public key.
const fs = require('fs');
const path = require('path');

const root = __dirname;
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const BUCKET = process.env.SUPABASE_BUCKET || 'product-photos';
const useSupabase = !!(SUPABASE_URL && SUPABASE_KEY);

// ---------------- row <-> object mapping (Postgres uses snake_case) ----------------
const productToRow = (p) => ({
  id: p.id, category: p.category, name: p.name, name_ta: p.nameTa, price: p.price, mrp: p.mrp,
  fabric: p.fabric, color: p.color, swatch: p.swatch, accent: p.accent, sizes: p.sizes, stock: p.stock,
  is_new: p.isNew, description: p.description, description_ta: p.descriptionTa, images: p.images, updated_at: p.updatedAt,
});
const rowToProduct = (r) => ({
  id: r.id, category: r.category, name: r.name, nameTa: r.name_ta || '', price: r.price, mrp: r.mrp || 0,
  fabric: r.fabric || '', color: r.color || '', swatch: r.swatch, accent: r.accent, sizes: r.sizes || [], stock: r.stock,
  isNew: !!r.is_new, description: r.description || '', descriptionTa: r.description_ta || '', images: r.images || [], updatedAt: r.updated_at,
});
const orderToRow = (o) => ({ id: o.id, items: o.items, customer: o.customer, total: o.total, lang: o.lang, status: o.status, created_at: o.createdAt });
const rowToOrder = (r) => ({ id: r.id, items: r.items, customer: r.customer, total: r.total, lang: r.lang, status: r.status, createdAt: r.created_at });

// ---------------- Supabase backend ----------------
function supabase() {
  const H = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
  async function rest(method, pathAndQuery, body, prefer) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
      method,
      headers: { ...H, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`Supabase ${method} ${pathAndQuery.split('?')[0]}: ${r.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  }
  const getConfig = async (key) => {
    const rows = await rest('GET', `shop_config?key=eq.${key}&select=value`);
    return rows.length ? rows[0].value : null;
  };
  const setConfig = (key, value) => rest('POST', 'shop_config?on_conflict=key', { key, value, updated_at: new Date().toISOString() }, 'resolution=merge-duplicates');
  const publicPrefix = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/`;

  return {
    kind: 'supabase',
    isOwnImage: (u) => typeof u === 'string' && u.startsWith(publicPrefix) && /^[\w.-]+$/.test(u.slice(publicPrefix.length)),

    listProducts: async () => (await rest('GET', 'products?select=*&order=created_at.desc,id.asc')).map(rowToProduct),
    getProduct: async (id) => {
      const rows = await rest('GET', `products?id=eq.${encodeURIComponent(id)}&select=*`);
      return rows.length ? rowToProduct(rows[0]) : null;
    },
    addProduct: async (p) => { await rest('POST', 'products', productToRow(p), 'return=minimal'); return p; },
    updateProduct: async (p) => {
      const rows = await rest('PATCH', `products?id=eq.${encodeURIComponent(p.id)}`, productToRow(p), 'return=representation');
      return rows.length ? rowToProduct(rows[0]) : null;
    },
    deleteProduct: async (id) => {
      const rows = await rest('DELETE', `products?id=eq.${encodeURIComponent(id)}`, undefined, 'return=representation');
      return rows.length ? rowToProduct(rows[0]) : null;
    },

    getSettings: () => getConfig('settings'),
    saveSettings: (s) => setConfig('settings', s),
    getAdmin: () => getConfig('admin'),
    saveAdmin: (a) => setConfig('admin', a),

    listOrders: async () => (await rest('GET', 'orders?select=*&order=created_at.desc')).map(rowToOrder),
    addOrder: async (o) => { await rest('POST', 'orders', orderToRow(o), 'return=minimal'); return o; },
    setOrderStatus: async (id, status) => {
      const rows = await rest('PATCH', `orders?id=eq.${encodeURIComponent(id)}`, { status }, 'return=representation');
      return rows.length ? rowToOrder(rows[0]) : null;
    },

    putImage: async (name, buffer, mime) => {
      const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${name}`, {
        method: 'POST',
        headers: { ...H, 'Content-Type': mime, 'Cache-Control': '31536000', 'x-upsert': 'false' },
        body: buffer,
      });
      if (!r.ok) throw new Error(`Supabase upload: ${r.status} ${(await r.text()).slice(0, 300)}`);
      return publicPrefix + name;
    },
    removeImages: async (urls) => {
      const names = urls.filter((u) => typeof u === 'string' && u.startsWith(publicPrefix)).map((u) => u.slice(publicPrefix.length));
      if (!names.length) return;
      await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}`, {
        method: 'DELETE', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: names }),
      }).catch(() => {});
    },
  };
}

// ---------------- read-only backend (serverless host, no database) ----------------
function readOnly() {
  let products = [];
  try { products = require('./data/products.json'); } catch {
    for (const d of [path.join(root, 'data'), path.join(process.cwd(), 'data'), path.join(process.env.LAMBDA_TASK_ROOT || '', 'data')]) {
      try { products = JSON.parse(fs.readFileSync(path.join(d, 'products.json'), 'utf8')); break; } catch { /* try the next place */ }
    }
  }
  const no = async () => { const e = new Error('read-only: connect Supabase to save changes'); e.code = 'READ_ONLY'; throw e; };
  return {
    kind: 'read-only (connect Supabase to save)',
    readOnly: true,
    isOwnImage: () => false,
    listProducts: async () => products,
    getProduct: async (id) => products.find((p) => p.id === id) || null,
    addProduct: no, updateProduct: no, deleteProduct: no,
    getSettings: async () => null, saveSettings: no,
    getAdmin: async () => null, saveAdmin: no,
    listOrders: async () => [],
    addOrder: async (o) => o, // the order still goes to the shop on WhatsApp
    setOrderStatus: no,
    putImage: no, removeImages: async () => {},
  };
}

// ---------------- local JSON backend ----------------
function local() {
  const DATA = path.join(root, 'data');
  const UPLOADS = path.join(root, 'uploads');
  for (const d of [DATA, UPLOADS]) fs.mkdirSync(d, { recursive: true });
  const file = (n) => path.join(DATA, n);
  const load = (name, fallback) => { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; } };
  const save = (name, value) => { const tmp = file(name + '.tmp'); fs.writeFileSync(tmp, JSON.stringify(value, null, 2)); fs.renameSync(tmp, file(name)); };

  return {
    kind: 'local',
    isOwnImage: (u) => typeof u === 'string' && /^uploads\/[\w.-]+$/.test(u),

    listProducts: async () => load('products.json', []),
    getProduct: async (id) => load('products.json', []).find((p) => p.id === id) || null,
    addProduct: async (p) => { const list = load('products.json', []); list.unshift(p); save('products.json', list); return p; },
    updateProduct: async (p) => {
      const list = load('products.json', []);
      const i = list.findIndex((x) => x.id === p.id);
      if (i < 0) return null;
      list[i] = p; save('products.json', list); return p;
    },
    deleteProduct: async (id) => {
      const list = load('products.json', []);
      const p = list.find((x) => x.id === id);
      save('products.json', list.filter((x) => x.id !== id));
      return p || null;
    },

    getSettings: async () => load('settings.json', null),
    saveSettings: async (s) => save('settings.json', s),
    getAdmin: async () => load('admin.json', null),
    saveAdmin: async (a) => save('admin.json', a),

    listOrders: async () => load('orders.json', []),
    addOrder: async (o) => { const list = load('orders.json', []); list.unshift(o); save('orders.json', list); return o; },
    setOrderStatus: async (id, status) => {
      const list = load('orders.json', []);
      const o = list.find((x) => x.id === id);
      if (!o) return null;
      o.status = status; save('orders.json', list); return o;
    },

    putImage: async (name, buffer) => { fs.writeFileSync(path.join(UPLOADS, name), buffer); return 'uploads/' + name; },
    removeImages: async (urls) => {
      for (const u of urls) if (typeof u === 'string' && /^uploads\/[\w.-]+$/.test(u)) fs.rm(path.join(root, u), () => {});
    },
  };
}

// Netlify / AWS Lambda: the files can't be changed, so without Supabase the shop is read-only.
const serverless = !!(process.env.LALA_SERVERLESS || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
module.exports = useSupabase ? supabase() : serverless ? readOnly() : local();
