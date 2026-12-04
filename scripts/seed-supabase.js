// Copy the shop's current data from this computer into Supabase (run once, after schema.sql).
//
//   node scripts/seed-supabase.js                 products + settings (+ their photos)
//   node scripts/seed-supabase.js --with-orders   also copy data/orders.json
//
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env (or the environment).
// Products that already exist in Supabase (same id) are updated, not duplicated.
// The admin password is NOT copied: set it on the live website the first time you open /admin.html.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* use the environment */ }
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env first (see .env.example).');
  process.exit(1);
}
const db = require('../db');
if (db.kind !== 'supabase') { console.error('Supabase is not configured.'); process.exit(1); }

const URL = process.env.SUPABASE_URL.replace(/\/+$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const read = (f, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(root, 'data', f), 'utf8')); } catch { return fallback; } };
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

async function upsert(table, rows) {
  const r = await fetch(`${URL}/rest/v1/${table}?on_conflict=id`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(rows),
  });
  if (!r.ok) throw new Error(`${table}: ${r.status} ${await r.text()}`);
}

(async () => {
  // 1. photos in ./uploads → Supabase Storage, then products with the new photo links
  const products = read('products.json', []);
  let photos = 0;
  for (const p of products) {
    const out = [];
    for (const img of p.images || []) {
      if (!/^uploads\/[\w.-]+$/.test(img)) { out.push(img); continue; }
      const file = path.join(root, img);
      if (!fs.existsSync(file)) { console.warn(`  missing photo ${img} (${p.name}) — skipped`); continue; }
      const name = path.basename(img);
      try {
        out.push(await db.putImage(name, fs.readFileSync(file), MIME[path.extname(name).toLowerCase()] || 'image/jpeg'));
      } catch (e) {
        if (!/409|Duplicate|already exists/i.test(e.message)) throw e;
        out.push(`${URL}/storage/v1/object/public/${process.env.SUPABASE_BUCKET || 'product-photos'}/${name}`);
      }
      photos++;
    }
    p.images = out;
  }
  // keep the order the shop shows them in: first product = newest
  const now = Date.now();
  const rows = products.map((p, i) => ({
    id: p.id, category: p.category, name: p.name, name_ta: p.nameTa || '', price: p.price || 0, mrp: p.mrp || 0,
    fabric: p.fabric || '', color: p.color || '', swatch: p.swatch || '#8e1b3a', accent: p.accent || '#d9aa55',
    sizes: p.sizes || [], stock: p.stock || 0, is_new: !!p.isNew, description: p.description || '', description_ta: p.descriptionTa || '',
    images: p.images, created_at: new Date(now - i * 1000).toISOString(), updated_at: p.updatedAt || new Date(now).toISOString(),
  }));
  if (rows.length) await upsert('products', rows);
  console.log(`✓ ${rows.length} products (${photos} photos)`);

  // 2. settings (shop name, WhatsApp number, staff names)
  const settings = read('settings.json', null);
  if (settings) { await db.saveSettings(settings); console.log('✓ settings'); } else console.log('· no data/settings.json — set the shop details in the admin page');

  // 3. orders (optional)
  if (process.argv.includes('--with-orders')) {
    const orders = read('orders.json', []);
    if (orders.length) await upsert('orders', orders.map((o) => ({ id: o.id, items: o.items, customer: o.customer, total: o.total, lang: o.lang || 'en', status: o.status || 'new', created_at: o.createdAt })));
    console.log(`✓ ${orders.length} orders`);
  }
  console.log('Done. Open the website, go to /admin.html and create the admin password.');
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
