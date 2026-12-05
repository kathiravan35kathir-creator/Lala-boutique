// Lala Boutique — admin: products, orders, settings. Only the owner (password) gets in.
import { productImage, money, catLabel } from './store.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let token = sessionStorage.getItem('lala-admin') || '';
let products = [], orders = [];

async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && url.startsWith('api/admin/') && !url.endsWith('login')) { showAuth(true); throw new Error(j.error || 'Please log in again.'); }
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j;
}

// ---------- login / first-time setup ----------
let setupMode = false;
// tablets that pretend to be a Mac get through the server check; stop them here
const touchOnly = matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
async function boot() {
  if (touchOnly || Math.min(screen.width, screen.height) < 600) { $('#pcOnly').hidden = false; return; }
  let st;
  try { st = await fetch('api/admin/status', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json()); }
  catch { showAuth(true); $('#authErr').textContent = 'Cannot reach the shop server. Please try again in a minute.'; return; }
  $('#pwForm').hidden = !!st.locked; // password fixed by the host (ADMIN_PASSWORD)
  if (st.readOnly && !st.setup) { // Netlify without ADMIN_PASSWORD: a password can't be created from here
    showAuth(true);
    $('#authTitle').textContent = 'Admin password not set yet';
    $('#authHint').innerHTML = 'In <b>Netlify → Site configuration → Environment variables</b>, add <b>ADMIN_PASSWORD</b> (at least 6 characters), then <b>Deploys → Trigger deploy</b>. After that, log in here with that password.';
    $('#authPw').hidden = $('#authBtn').hidden = true; $('#authPw').required = false;
    return;
  }
  if (st.readOnly) { // Netlify without Supabase: products can be seen but not saved
    const n = document.createElement('p');
    n.className = 'ro-note';
    n.textContent = 'View only: connect Supabase in the hosting settings to add products, change settings and see orders.' + (st.missing && st.missing.length ? ' Missing in Netlify: ' + st.missing.join(', ') + ' (then Trigger deploy).' : '');
    n.style.cssText = 'margin:0;padding:10px 16px;background:#fff4d6;color:#6b4a00;font-size:14px;text-align:center';
    $('#app').prepend(n);
  }
  if (st.authed) return openApp();
  showAuth(st.setup);
}
function showAuth(isSetUp) {
  setupMode = !isSetUp;
  $('#app').hidden = true; $('#auth').hidden = false;
  $('#authTitle').textContent = setupMode ? 'Create your admin password' : 'Admin login';
  $('#authHint').textContent = setupMode ? 'First time here: choose a password (at least 6 characters). Only someone with this password can add products or see orders.' : 'Enter the admin password to manage your shop.';
  $('#authPw2').hidden = !setupMode; $('#authPw2').required = setupMode;
  $('#authPw').autocomplete = setupMode ? 'new-password' : 'current-password';
  $('#authBtn').textContent = setupMode ? 'Create password' : 'Log in';
  $('#authPw').focus();
}
$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pw = $('#authPw').value;
  if (setupMode && pw !== $('#authPw2').value) { $('#authErr').textContent = 'The two passwords do not match.'; return; }
  try {
    const j = await call('POST', setupMode ? 'api/admin/setup' : 'api/admin/login', { password: pw });
    token = j.token; sessionStorage.setItem('lala-admin', token);
    $('#authPw').value = $('#authPw2').value = ''; $('#authErr').textContent = '';
    openApp();
  } catch (ex) { $('#authErr').textContent = ex.message; }
});
$('#logout').addEventListener('click', async () => {
  await call('POST', 'api/admin/logout').catch(() => {});
  token = ''; sessionStorage.removeItem('lala-admin'); showAuth(true);
});

async function openApp() {
  $('#auth').hidden = true; $('#app').hidden = false;
  await Promise.all([loadProducts(), loadOrders(), loadSettings()]);
}

// ---------- tabs ----------
$$('.tabs button').forEach((b) => b.addEventListener('click', () => {
  $$('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  $$('.tab').forEach((t) => { t.hidden = t.id !== `tab-${b.dataset.tab}`; });
  if (b.dataset.tab === 'orders') loadOrders();
}));

// ---------- products ----------
async function loadProducts() { products = await fetch('api/products', { cache: 'no-store' }).then((r) => r.json()); renderProducts(); }
function renderProducts() {
  const q = $('#pSearch').value.trim().toLowerCase(), c = $('#pCat').value;
  const list = products.filter((p) => (!c || (c === 'new' ? p.isNew : p.category === c)) && (!q || [p.name, p.nameTa, p.fabric, p.color].join(' ').toLowerCase().includes(q)));
  $('#plist').innerHTML = list.map((p) => `
    <button class="pcard" data-id="${p.id}">
      <img src="${esc(productImage(p))}" alt="" loading="lazy">
      <div><b>${esc(p.name)}</b><span>${esc(catLabel(p.category, 'en'))}${p.isNew ? ' · New' : ''}</span>
      <span class="price">${money(p.price)}</span><span class="${p.stock ? '' : 'stock0'}">Stock: ${p.stock}</span></div>
    </button>`).join('') || '<p class="empty">No products yet. Click “+ Add product”.</p>';
  $$('.pcard').forEach((b) => b.addEventListener('click', () => edit(products.find((p) => p.id === b.dataset.id))));
}
$('#pSearch').addEventListener('input', renderProducts);
$('#pCat').addEventListener('change', renderProducts);

// ---------- product editor ----------
const ed = $('#editor'), f = $('#pForm');
let editing = null, photos = [];
function edit(p) {
  editing = p || null; photos = p ? [...p.images] : [];
  f.reset();
  $('#edTitle').textContent = p ? 'Edit product' : 'Add product';
  $('#pDelete').hidden = !p; $('#pErr').textContent = ''; $('#upMsg').textContent = '';
  const v = p || { category: $('#pCat').value && $('#pCat').value !== 'new' ? $('#pCat').value : 'sarees', stock: 1, swatch: '#8e1b3a', accent: '#d9aa55', isNew: $('#pCat').value === 'new' };
  for (const k of ['name', 'nameTa', 'category', 'price', 'mrp', 'fabric', 'color', 'stock', 'description', 'descriptionTa', 'swatch', 'accent']) if (v[k] !== undefined) f.elements[k].value = v[k] || (k === 'mrp' ? '' : v[k]);
  f.elements.sizes.value = (v.sizes || []).join(', ');
  f.elements.isNew.checked = !!v.isNew;
  renderPhotos();
  ed.showModal();
}
$('#pAdd').addEventListener('click', () => edit(null));
$('#edClose').addEventListener('click', () => ed.close());
$('#pCancel').addEventListener('click', () => ed.close());
function renderPhotos() {
  $('#photos').innerHTML = photos.map((u, i) => `<div class="photo"><img src="${esc(u)}" alt="">${i ? `<button type="button" class="first" data-i="${i}" title="Make cover">★</button>` : ''}<button type="button" class="rm" data-i="${i}" title="Remove">×</button></div>`).join('');
  $$('#photos .rm').forEach((b) => b.addEventListener('click', () => { photos.splice(+b.dataset.i, 1); renderPhotos(); }));
  $$('#photos .first').forEach((b) => b.addEventListener('click', () => { photos.unshift(...photos.splice(+b.dataset.i, 1)); renderPhotos(); }));
}
// shrink photos in the browser before upload (max 1400px, JPEG)
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1400 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src); resolve(c.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => reject(new Error(`${file.name} is not a photo we can read.`));
    img.src = URL.createObjectURL(file);
  });
}
$('#pFiles').addEventListener('change', async (e) => {
  const files = [...e.target.files].slice(0, 8 - photos.length);
  e.target.value = '';
  for (const [i, file] of files.entries()) {
    $('#upMsg').textContent = `Uploading ${i + 1} of ${files.length}…`;
    try { const { url } = await call('POST', 'api/admin/upload', { dataUrl: await shrink(file) }); photos.push(url); renderPhotos(); } catch (ex) { $('#upMsg').textContent = ex.message; return; }
  }
  $('#upMsg').textContent = files.length ? 'Photos added. Remember to save.' : '';
});
f.addEventListener('submit', async (e) => {
  e.preventDefault();
  const el = f.elements;
  const body = {
    name: el.name.value, nameTa: el.nameTa.value, category: el.category.value, isNew: el.isNew.checked,
    price: el.price.value, mrp: el.mrp.value, fabric: el.fabric.value, color: el.color.value, stock: el.stock.value,
    sizes: el.sizes.value.split(',').map((s) => s.trim()).filter(Boolean),
    description: el.description.value, descriptionTa: el.descriptionTa.value, swatch: el.swatch.value, accent: el.accent.value, images: photos,
  };
  $('#pSave').disabled = true;
  try {
    if (editing) await call('PUT', `api/admin/products/${editing.id}`, body); else await call('POST', 'api/admin/products', body);
    ed.close(); await loadProducts();
  } catch (ex) { $('#pErr').textContent = ex.message; }
  $('#pSave').disabled = false;
});
$('#pDelete').addEventListener('click', async () => {
  if (!editing || !confirm(`Delete “${editing.name}”? This cannot be undone.`)) return;
  try { await call('DELETE', `api/admin/products/${editing.id}`); ed.close(); await loadProducts(); } catch (ex) { $('#pErr').textContent = ex.message; }
});

// ---------- orders ----------
async function loadOrders() { orders = await call('GET', 'api/admin/orders'); renderOrders(); }
function renderOrders() {
  const s = $('#oStatus').value;
  const n = orders.filter((o) => o.status === 'new').length;
  $('#newOrders').hidden = !n; $('#newOrders').textContent = n;
  const list = orders.filter((o) => !s || o.status === s);
  $('#olist').innerHTML = list.map((o) => {
    const phone = o.customer.phone.replace(/[^\d]/g, '');
    const wa = `https://wa.me/${phone.length === 10 ? '91' + phone : phone}`;
    return `<article class="order">
      <div>
        <h3>${esc(o.id)} <span class="status ${o.status}">${o.status}</span> <time>${new Date(o.createdAt).toLocaleString('en-IN')}</time></h3>
        <ul>${o.items.map((i) => `<li>${esc(i.name)}${i.size ? ` (${esc(i.size)})` : ''} × ${i.qty} — ${money(i.price * i.qty)}</li>`).join('')}</ul>
        <p class="cust"><b>${esc(o.customer.name)}</b> · <a href="tel:${esc(o.customer.phone)}">${esc(o.customer.phone)}</a> · <a href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>${o.customer.address ? `<br>${esc(o.customer.address)}` : ''}${o.customer.note ? `<br><i>${esc(o.customer.note)}</i>` : ''}</p>
      </div>
      <div class="side"><span class="total">${money(o.total)}</span>
        <select data-id="${o.id}">${['new', 'confirmed', 'shipped', 'delivered', 'cancelled'].map((x) => `<option ${x === o.status ? 'selected' : ''}>${x}</option>`).join('')}</select>
      </div>
    </article>`;
  }).join('') || '<p class="empty">No orders yet.</p>';
  $$('#olist select').forEach((sel) => sel.addEventListener('change', async () => {
    try {
      const o = await call('PUT', `api/admin/orders/${sel.dataset.id}`, { status: sel.value });
      Object.assign(orders.find((x) => x.id === o.id), o);
    } catch (ex) { alert(ex.message); }
    renderOrders();
  }));
}
$('#oStatus').addEventListener('change', renderOrders);
$('#oReload').addEventListener('click', loadOrders);

// ---------- settings ----------
async function loadSettings() {
  const s = await call('GET', 'api/admin/settings');
  const el = $('#sForm').elements;
  el.shopName.value = s.shopName; el.whatsapp.value = s.whatsapp || '';
  $('#waWarn').hidden = !!s.whatsapp;
  for (const k of Object.keys(s.staff || {})) if (el[`staff.${k}`]) el[`staff.${k}`].value = s.staff[k];
  for (const k of ABOUT_KEYS) el[`about.${k}`].value = (s.about && s.about[k]) || '';
}
const ABOUT_KEYS = ['title', 'text', 'highlights', 'address', 'hours', 'phone', 'instagram', 'maps'];
$('#sForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const el = e.target.elements, staff = {};
  for (const k of ['croptops', 'anarkali', 'sarees', 'shortkurtis', 'kurtisets', 'pants', 'billing']) staff[k] = el[`staff.${k}`].value;
  const about = {};
  for (const k of ABOUT_KEYS) about[k] = el[`about.${k}`].value;
  try {
    const s = await call('PUT', 'api/admin/settings', { shopName: el.shopName.value, whatsapp: el.whatsapp.value, staff, about });
    el.whatsapp.value = s.whatsapp; $('#waWarn').hidden = !!s.whatsapp;
    for (const k of ABOUT_KEYS) el[`about.${k}`].value = (s.about && s.about[k]) || '';
    $('#sMsg').textContent = s.whatsapp ? `Saved ✓ Orders will go to WhatsApp +${s.whatsapp}` : 'Saved ✓ (no WhatsApp number yet)';
  } catch (ex) { $('#sMsg').textContent = ex.message; }
  setTimeout(() => { $('#sMsg').textContent = ''; }, 6000);
});
$('#pwForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const el = e.target.elements;
  try { await call('POST', 'api/admin/password', { current: el.current.value, password: el.password.value }); $('#pwMsg').textContent = 'Password changed ✓'; e.target.reset(); } catch (ex) { $('#pwMsg').textContent = ex.message; }
});

$('#waFix').addEventListener('click', () => { $('[data-tab=settings]').click(); $('#sForm').elements.whatsapp.focus(); });

boot();
