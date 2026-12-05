import { createShowroom } from './showroom.js';
import { t, getLang, hasLang, setLang, catLabel, money, line, loadCatalogue, placeOrder, Bag, productImage, whatsappText } from './store.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const body = document.body;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PER_PAGE = 16;
const IS_PHONE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches);
const WA_ICON = '<svg class="wa-ico" viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3zm0 23.6a10.6 10.6 0 0 1-5.4-1.5l-.4-.2-3.9 1 1-3.8-.3-.4A10.6 10.6 0 1 1 16 26.6zm5.8-7.9c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1a8.7 8.7 0 0 1-4.3-3.8c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6a1.2 1.2 0 0 0-.9.4 3.6 3.6 0 0 0-1.1 2.7 6.3 6.3 0 0 0 1.3 3.3 14.4 14.4 0 0 0 5.5 4.9c2 .9 2.8.9 3.8.8a3.3 3.3 0 0 0 2.2-1.5 2.7 2.7 0 0 0 .2-1.5c-.1-.2-.3-.3-.6-.4z"/></svg>';
const SECTIONS = ['croptops', 'anarkali', 'sarees', 'shortkurtis', 'kurtisets', 'pants', 'new'];
const DEFAULT_STAFF = { croptops: 'Divya', anarkali: 'Meena', sarees: 'Priya', shortkurtis: 'Kavya', kurtisets: 'Anitha', pants: 'Revathi', billing: 'Lakshmi', new: 'Lala' };

// ---------- header search ----------
$('#searchBtn').addEventListener('click', () => {
  const bar = $('#searchBar');
  bar.classList.toggle('open');
  if (bar.classList.contains('open')) setTimeout(() => $('input', bar).focus(), 250);
});

// ---------- hero slides ----------
const slides = [
  { eyebrow: 'FESTIVE EDIT', title: 'Silk<br>Splendour', text: 'Handwoven silk sarees with rich<br>zari borders and timeless motifs.' },
  { eyebrow: 'NEW ARRIVAL', title: 'Traditional<br>Elegance', text: 'Sarees, Anarkali suits, kurtis<br>and more for every occasion.' },
  { eyebrow: 'PARTY WEAR', title: 'Graceful<br>Anarkalis', text: 'Flowing Anarkali suits with fine<br>embroidery for your special days.' },
  { eyebrow: 'EVERYDAY STYLE', title: 'Modern<br>Comfort', text: 'Crop tops, kurti sets and pants<br>for easy everyday style.' },
];
const copy = $('#heroCopy');
const dots = $$('.dots button');
let slide = 1, timer;
function showSlide(i) {
  if (i === slide) return;
  slide = i;
  dots.forEach((d, k) => d.classList.toggle('on', k === i));
  copy.classList.add('swap');
  setTimeout(() => {
    $('#slideEyebrow').textContent = slides[i].eyebrow;
    $('#slideTitle').innerHTML = slides[i].title;
    $('#slideText').innerHTML = slides[i].text;
    copy.classList.remove('swap');
  }, 380);
}
const autoplay = () => { clearInterval(timer); timer = setInterval(() => showSlide((slide + 1) % slides.length), 7000); };
dots.forEach((d, i) => d.addEventListener('click', () => { showSlide(i); autoplay(); }));

// ---------- catalogue + 3D boutique ----------
const S = { products: [], settings: { shopName: 'Lala Boutique', staff: {} }, station: null, page: 0, list: [], visited: new Set(), nav: 0, product: null };
const catalogue = loadCatalogue();
const fill = $('#loaderFill');
const showroom = await createShowroom($('#scene'), {
  onProgress: (p) => { fill.style.width = `${Math.round(p * 100)}%`; },
  onPick: (id) => enter(id),
  onScreen: (r) => placeScreen(r),
});
Object.assign(S, await catalogue);
Bag.prune(S.products);
setTimeout(() => $('#loader').classList.add('done'), 350);
autoplay();

const staffName = (id) => (S.settings.staff && S.settings.staff[id]) || DEFAULT_STAFF[id] || 'Lala';
const productsFor = (id) => (id === 'new' ? S.products.filter((p) => p.isNew) : S.products.filter((p) => p.category === id));
const findProduct = (id) => S.products.find((p) => p.id === id);

// =====================================================================
// Dialogue (the saleswoman speaks, story-game style)
// =====================================================================
const dlg = $('#dialogue'), dlgText = $('#dlgText'), dlgActions = $('#dlgActions');
let typing = null, current = null;
/** speak(make, actions): make() builds the line in the current language, so a language switch can re-say it. */
function speak(make, actions = () => [], speaker = S.station) {
  current = { make, actions, speaker };
  const text = make();
  dlg.hidden = false;
  dlg.classList.remove('done');
  $('#dlgName').textContent = staffName(speaker);
  $('#dlgRole').textContent = speaker === 'new' ? S.settings.shopName : `${S.settings.shopName} · ${catLabel(speaker)}`;
  dlgActions.innerHTML = '';
  if (typing) clearInterval(typing.timer);
  showroom.talk(speaker, true);
  let i = 0;
  const chars = [...text];
  const finish = () => {
    if (!typing) return;
    clearInterval(typing.timer); typing = null;
    dlgText.textContent = text;
    showroom.talk(speaker, false);
    dlg.classList.add('done');
    for (const a of actions()) {
      const b = document.createElement('button');
      b.className = a.primary ? 'primary' : '';
      b.textContent = a.label;
      b.addEventListener('click', (e) => { e.stopPropagation(); a.run(); });
      dlgActions.appendChild(b);
    }
  };
  typing = { finish, timer: setInterval(() => { i += 2; dlgText.textContent = chars.slice(0, i).join(''); if (i >= chars.length) finish(); }, 34) };
  dlgText.textContent = '';
}
dlg.addEventListener('click', () => typing && typing.finish());
function hideDialogue() { if (typing) { clearInterval(typing.timer); typing = null; } dlg.hidden = true; current = null; for (const id of Object.keys(DEFAULT_STAFF)) showroom.talk(id, false); }

// language switch (also re-says the current line)
function applyLang() {
  const l = getLang();
  $$('.dlg-lang button').forEach((b) => b.classList.toggle('on', b.dataset.lang === l));
  $$('[data-t]').forEach((e) => { e.textContent = t(e.dataset.t); });
  if (!$('#aboutCard').hidden) showAbout(); // re-say the About card in the new language
  renderShopbar();
  if (S.station && S.station !== 'billing') renderGrid();
  if (S.station === 'billing' && !$('#checkout').hidden && !$('#checkout').querySelector('.done-card')) renderCheckout();
  if (S.product && !$('#detail').hidden) renderDetail(S.product);
}
$$('.dlg-lang button').forEach((b) => b.addEventListener('click', (e) => {
  e.stopPropagation();
  setLang(b.dataset.lang); applyLang();
  if (current) speak(current.make, current.actions, current.speaker);
}));

// =====================================================================
// Navigation: home ↔ a section's table ↔ billing
// =====================================================================
const cats = $$('.cat');
function setActive(id) {
  body.classList.toggle('at-billing', id === 'billing');
  cats.forEach((c) => c.classList.toggle('active', c.dataset.focus === id));
  $$('#sbCats button').forEach((c) => c.classList.toggle('on', c.dataset.id === id));
}
function renderShopbar() {
  $('#sbCats').innerHTML = SECTIONS.map((id) => `<button data-id="${id}" class="${id === S.station ? 'on' : ''}">${esc(catLabel(id))}</button>`).join('');
  $$('#sbCats button').forEach((b) => b.addEventListener('click', () => enter(b.dataset.id)));
}
renderShopbar();
applyLang();

async function enter(id) {
  if (id === 'home') return goHome();
  if (id === 'billing') return goBilling();
  if (!SECTIONS.includes(id)) return;
  exitModes(); leaveOutside();
  const nav = ++S.nav;
  body.classList.add('in-shop');
  setActive(id);
  hideDialogue(); closeDetail(true);
  S.station = null; S.product = null;
  $('#checkout').hidden = true;
  await showroom.present(id);
  if (nav !== S.nav) return;
  S.station = id; S.page = 0;
  renderGrid();
  if (!hasLang()) askLanguage(() => greet(id)); else greet(id);
}
function greet(id) {
  const name = staffName(id), shop = S.settings.shopName;
  const empty = !productsFor(id).length;
  const kind = id === 'new' ? 'newWelcome' : S.visited.has(id) ? 'again' : 'welcome';
  S.visited.add(id);
  speak(() => line(kind, { name, cat: catLabel(id), shop }) + (empty ? ' ' + line('empty') : ''));
}
let askedLang = false;
function askLanguage(then) {
  if (askedLang) return then(); // asked once already: keep English until they pick
  askedLang = true;
  speak(() => `Vanakkam! Welcome to ${S.settings.shopName}. Which language would you like me to speak? · வணக்கம்! நான் எந்த மொழியில் பேசட்டும்?`, () => [
    { label: 'English', primary: true, run: () => { setLang('en'); applyLang(); then(); } },
    { label: 'தமிழ்', primary: true, run: () => { setLang('ta'); applyLang(); then(); } },
  ]);
}
async function goHome() {
  exitModes(); leaveOutside();
  ++S.nav;
  hideDialogue(); closeDetail(true);
  S.station = null; S.product = null;
  body.classList.remove('in-shop');
  setActive(null);
  await showroom.home();
}
async function goBilling() {
  exitModes(); leaveOutside();
  const nav = ++S.nav;
  body.classList.add('in-shop');
  setActive('billing');
  hideDialogue(); closeDetail(true);
  S.station = null; S.product = null;
  await showroom.present('billing');
  if (nav !== S.nav) return;
  S.station = 'billing';
  renderCheckout();
  const sayBill = () => speak(() => (Bag.count ? line('billing', { name: staffName('billing'), wa: !!S.settings.whatsapp }) : line('billingEmpty')),
    () => (Bag.count ? [] : [{ label: catLabel('sarees'), primary: true, run: () => enter('sarees') }]));
  if (!hasLang()) askLanguage(sayBill); else sayBill();
}

// ---- About: walk out of the shop and see it from the road ----
const aboutCard = $('#aboutCard'), aboutSide = $('#aboutSide'), companyCard = $('#companyCard');
const hidePanel = (el) => { el.classList.remove('show'); el.hidden = true; };
const showPanel = (el) => { el.hidden = false; requestAnimationFrame(() => el.classList.add('show')); };
function leaveOutside() { body.classList.remove('outside'); for (const el of [aboutCard, aboutSide, companyCard]) hidePanel(el); }
// the owner's own About details (admin page → Settings → About panel), drawn into the side panel
// (big screens) and into the About card (phones, where the side panel has no room)
const ICONS = {
  address: '<path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/>',
  hours: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 10.4 3.6 2.1-.8 1.4L11 13V6h2z"/>',
  phone: '<path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.3" cy="6.7" r="1.2"/>',
};
function aboutDetails(root) {
  const a = S.settings.about || {};
  root.replaceChildren();
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  if (a.title) root.append(el('h3', 'ab-title', a.title));
  if (a.text) root.append(el('p', 'ab-text', a.text));
  const hl = (a.highlights || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (hl.length) { const ul = el('ul', 'ab-list'); hl.forEach((x) => ul.append(el('li', '', x))); root.append(ul); }
  const rows = [];
  if (a.address) rows.push(['address', a.address, a.maps || '']);
  if (a.hours) rows.push(['hours', a.hours, '']);
  if (a.phone) rows.push(['phone', a.phone, 'tel:' + a.phone.replace(/[^\d+]/g, '')]);
  if (a.instagram) rows.push(['instagram', '@' + a.instagram, `https://www.instagram.com/${encodeURIComponent(a.instagram)}/`]);
  if (rows.length) {
    const box = el('div', 'ab-rows');
    for (const [k, text, href] of rows) {
      const r = el(href ? 'a' : 'p', 'ab-row');
      if (href) { r.href = href; if (href.startsWith('https:')) { r.target = '_blank'; r.rel = 'noopener'; } }
      r.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;
      r.append(el('span', '', text)); box.append(r);
    }
    root.append(box);
  }
}
function showAbout() {
  aboutDetails($('#aboutSideBody')); aboutDetails($('#aboutMore'));
  $('#aboutName').textContent = S.settings.shopName || 'Lala Boutique';
  const wa = $('#aboutWa'), num = S.settings.whatsapp;
  wa.hidden = !num;
  if (num) wa.href = `https://wa.me/${num}?text=${encodeURIComponent(getLang() === 'ta' ? 'வணக்கம்! உங்க கடையைப் பற்றி தெரிந்துகொள்ள விரும்புகிறேன்.' : 'Hello! I would like to know more about your shop.')}`;
  hidePanel(companyCard); showPanel(aboutCard); showPanel(aboutSide);
}
async function goAbout() {
  exitModes();
  const nav = ++S.nav;
  hideDialogue(); closeDetail(true);
  S.station = null; S.product = null;
  $('#checkout').hidden = true;
  leaveOutside();
  body.classList.remove('in-shop'); body.classList.add('outside');
  setActive(null);
  await showroom.about();
  if (nav !== S.nav) return;
  showAbout();
}
$('#aboutBtn').addEventListener('click', goAbout);
$('#aboutIn').addEventListener('click', goHome);
// "Powered by BytBeta Solutions": turn round to the company's tower across the road
async function goCompany(e) {
  e.preventDefault();
  const nav = ++S.nav;
  if (!body.classList.contains('outside')) { // still inside: walk out onto the road first
    exitModes(); hideDialogue(); closeDetail(true);
    S.station = null; S.product = null;
    $('#checkout').hidden = true;
    body.classList.remove('in-shop'); body.classList.add('outside');
    setActive(null);
    await showroom.about();
    if (nav !== S.nav) return;
  }
  hidePanel(aboutCard); hidePanel(aboutSide);
  await showroom.company();
  if (nav !== S.nav) return;
  showPanel(companyCard);
}
document.querySelectorAll('[data-company]').forEach((a) => a.addEventListener('click', goCompany));
$('#companyBack').addEventListener('click', goAbout);

cats.forEach((c) => c.addEventListener('click', () => enter(c.dataset.focus)));
$('.logo').addEventListener('click', (e) => { e.preventDefault(); goHome(); });
$('#sbHome').addEventListener('click', goHome);
$('#shopBtn').addEventListener('click', (e) => { e.preventDefault(); enter('sarees'); });
$('#finishBtn').addEventListener('click', goBilling);
$('#cartBtn').addEventListener('click', goBilling);
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || body.classList.contains('exploring')) return;
  if (!$('#detail').hidden) closeDetail(); else if (body.classList.contains('in-shop') || body.classList.contains('outside')) goHome();
});

// search: jump to the product's table and open it
$('#searchBar input').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const q = e.target.value.trim().toLowerCase();
  if (!q) return;
  const p = S.products.find((x) => [x.name, x.nameTa, x.fabric, x.color, x.category].join(' ').toLowerCase().includes(q));
  $('#searchBar').classList.remove('open'); e.target.blur();
  if (!p) { toast(getLang() === 'ta' ? 'பொருள் கிடைக்கவில்லை' : 'No match found'); return; }
  showProduct(p);
});
/** Walk to the product's table and open it (search, and ?p= links in WhatsApp orders). */
async function showProduct(p) {
  await enter(p.category);
  if (S.station !== p.category) return;
  const idx = productsFor(p.category).indexOf(p);
  S.page = Math.floor(idx / PER_PAGE); renderGrid();
  setTimeout(() => { if (S.station === p.category) openProduct(p, $(`#grid [data-id="${p.id}"]`)); }, 900);
}

// =====================================================================
// The screen beside the saleswoman (follows the 3D screen)
// =====================================================================
const scr = $('#screen');
let lastRect = '';
function placeScreen(r) {
  const ready = r && r.open > 0.97 && r.station === S.station && S.station;
  scr.classList.toggle('on', !!ready);
  if (!r) return;
  const sheet = innerWidth < innerHeight;
  scr.classList.toggle('sheet', sheet);
  if (sheet) { if (lastRect) { scr.removeAttribute('style'); lastRect = ''; } return; }
  const key = [r.x, r.y, r.w, r.h].map((v) => Math.round(v)).join(',');
  if (key === lastRect) return;
  lastRect = key;
  Object.assign(scr.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, fontSize: `${Math.max(9, r.w / 42)}px` });
}

function renderGrid() {
  const id = S.station;
  if (!id || id === 'billing') return;
  const list = productsFor(id);
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  S.page = Math.min(S.page, pages - 1);
  $('#scrEyebrow').textContent = `${S.settings.shopName.toUpperCase()} · ${list.length} ${getLang() === 'ta' ? 'டிசைன்கள்' : 'DESIGNS'}`;
  $('#scrTitle').textContent = catLabel(id);
  $('#scrPager').hidden = pages < 2;
  $('#pgNum').textContent = `${S.page + 1} / ${pages}`;
  $('#grid').hidden = false;
  const items = list.slice(S.page * PER_PAGE, S.page * PER_PAGE + PER_PAGE);
  const l = getLang();
  $('#grid').innerHTML = items.map((p) => `
    <button class="tile" data-id="${p.id}">
      <img src="${productImage(p)}" alt="" loading="lazy">
      ${p.isNew && id !== 'new' ? '<i class="tag">NEW</i>' : ''}${p.stock === 0 ? `<i class="tag out">${esc(t('soldOut'))}</i>` : ''}${p.images && p.images.length > 1 ? `<i class="tag pics"><svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="2"/><circle cx="12" cy="13" r="3.5"/><path d="M8 6l1.5-2h5L16 6"/></svg>${p.images.length}</i>` : ''}
      <span class="t-info"><b>${esc(l === 'ta' && p.nameTa ? p.nameTa : p.name)}</b><span>${money(p.price)}${p.mrp > p.price ? ` <s>${money(p.mrp)}</s>` : ''}</span></span>
    </button>`).join('') || `<p class="scr-empty">${esc(t('comingSoon'))}</p>`;
  $$('#grid .tile').forEach((b) => b.addEventListener('click', () => openProduct(findProduct(b.dataset.id), b)));
}
$('#pgPrev').addEventListener('click', () => { if (S.page > 0) { S.page--; renderGrid(); } });
$('#pgNext').addEventListener('click', () => { S.page++; renderGrid(); });

// ---------- product detail: the tile zooms out to fill the screen ----------
const detail = $('#detail');
let detailSize = null, detailImg = 0;
function openProduct(p, tile) {
  if (!p) return;
  S.product = p; detailImg = 0;
  detailSize = p.sizes && p.sizes.length === 1 ? p.sizes[0] : null;
  renderDetail(p);
  detail.hidden = false;
  if (tile) {
    const a = tile.getBoundingClientRect(), b = scr.getBoundingClientRect();
    const sx = a.width / b.width, sy = a.height / b.height;
    detail.animate([
      { transformOrigin: '0 0', transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${sx}, ${sy})`, opacity: 0.4, borderRadius: '2em' },
      { transformOrigin: '0 0', transform: 'none', opacity: 1, borderRadius: '0.6em' },
    ], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  showroom.glance(S.station);
  speak(() => line('explain', { p: S.product }));
}
function closeDetail(instant) {
  if (detail.hidden) return;
  S.product = null;
  if (instant) { detail.hidden = true; return; }
  detail.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.92)' }], { duration: 260, easing: 'ease-in' }).onfinish = () => { detail.hidden = true; };
  if (S.station && S.station !== 'billing') greetShort();
}
function greetShort() {
  speak(() => (getLang() === 'ta' ? 'வேறு ஏதாவது பார்க்கலாமா? ஸ்கிரீன்ல தொட்டுப் பாருங்க.' : 'Would you like to see another one? Just touch it on the screen.'));
}
function renderDetail(p) {
  const l = getLang();
  const imgs = p.images && p.images.length ? p.images : [productImage(p)];
  const save = p.mrp > p.price ? Math.round((1 - p.price / p.mrp) * 100) : 0;
  const stock = p.stock === 0 ? t('soldOut') : p.stock <= 3 ? t('fewLeft', { n: p.stock }) : t('inStock');
  detail.innerHTML = `
    <button class="d-back" id="dBack"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>${esc(t('back'))}</button>
    <div class="d-media">
      <div class="d-stage" id="dStage">
        <img class="d-img" id="dImg" src="${esc(imgs[detailImg] || imgs[0])}" alt="${esc(p.name)}" draggable="false">
        ${imgs.length > 1 ? `
          <button class="d-nav prev" data-step="-1" aria-label="Previous photo"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
          <button class="d-nav next" data-step="1" aria-label="Next photo"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>
          <span class="d-count" id="dCount">${detailImg + 1} / ${imgs.length}</span>` : ''}
        <button class="d-full" id="dFull" aria-label="View full screen"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
      </div>
      ${imgs.length > 1 ? `<div class="d-thumbs">${imgs.map((u, i) => `<button data-i="${i}" class="${i === detailImg ? 'on' : ''}" aria-label="Photo ${i + 1}"><img src="${esc(u)}" alt=""></button>`).join('')}</div>` : ''}
    </div>
    <div class="d-info">
      <p class="d-cat">${esc(catLabel(p.category))}${p.isNew ? ' · NEW' : ''}</p>
      <h3>${esc(l === 'ta' && p.nameTa ? p.nameTa : p.name)}</h3>
      ${p.nameTa ? `<p class="d-alt">${esc(l === 'ta' ? p.name : p.nameTa)}</p>` : ''}
      <p class="d-price">${money(p.price)}${save ? ` <s>${money(p.mrp)}</s> <em>${save}% ${esc(t('off'))}</em>` : ''}</p>
      <dl class="d-meta">
        ${p.fabric ? `<div><dt>${esc(t('fabric'))}</dt><dd>${esc(p.fabric)}</dd></div>` : ''}
        ${p.color ? `<div><dt>${esc(t('colour'))}</dt><dd>${esc(p.color)}</dd></div>` : ''}
      </dl>
      ${p.sizes && p.sizes.length ? `<p class="d-label">${esc(t('size'))}</p><div class="d-sizes">${p.sizes.map((s) => `<button class="${s === detailSize ? 'on' : ''}" data-s="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}
      <div class="d-buy">
        <div class="qty"><button data-q="-1" aria-label="Less">−</button><span id="dQty">1</span><button data-q="1" aria-label="More">+</button></div>
        <button class="d-add" id="dAdd" ${p.stock === 0 ? 'disabled' : ''}>${esc(t('addToBag'))}</button>
      </div>
      <p class="d-stock ${p.stock === 0 ? 'out' : p.stock <= 3 ? 'low' : ''}">${esc(stock)}</p>
    </div>`;
  let qty = 1;
  $('#dBack').addEventListener('click', () => closeDetail());
  // photo gallery: thumbnails, arrows, swipe, full screen
  const show = (i) => {
    detailImg = (i + imgs.length) % imgs.length;
    const img = $('#dImg');
    img.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 260 });
    img.src = imgs[detailImg];
    $$('.d-thumbs button', detail).forEach((b, k) => b.classList.toggle('on', k === detailImg));
    if ($('#dCount')) $('#dCount').textContent = `${detailImg + 1} / ${imgs.length}`;
  };
  $$('.d-thumbs button', detail).forEach((b) => b.addEventListener('click', () => show(+b.dataset.i)));
  $$('.d-nav', detail).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); show(detailImg + +b.dataset.step); }));
  $('#dFull').addEventListener('click', (e) => { e.stopPropagation(); openViewer(imgs, detailImg, show); });
  swipe($('#dStage'), (dir) => { if (imgs.length > 1) show(detailImg + dir); }, () => openViewer(imgs, detailImg, show));
  $$('.d-sizes button', detail).forEach((b) => b.addEventListener('click', () => { detailSize = b.dataset.s; $$('.d-sizes button', detail).forEach((x) => x.classList.toggle('on', x === b)); }));
  $$('.qty button', detail).forEach((b) => b.addEventListener('click', () => { qty = Math.max(1, Math.min(Math.max(1, p.stock || 20), qty + +b.dataset.q)); $('#dQty').textContent = qty; }));
  $('#dAdd').addEventListener('click', () => {
    if (p.sizes && p.sizes.length && !detailSize) { toast(t('chooseSize')); $('.d-sizes', detail).classList.add('shake'); setTimeout(() => $('.d-sizes', detail).classList.remove('shake'), 500); return; }
    Bag.add(p.id, detailSize || '', qty);
    const btn = $('#dAdd'); btn.textContent = t('added'); btn.classList.add('ok');
    setTimeout(() => { if (btn.isConnected) { btn.textContent = t('addToBag'); btn.classList.remove('ok'); } }, 1600);
    speak(() => line('added'), () => [
      { label: t('finish'), primary: true, run: goBilling },
      { label: t('keepShopping'), run: () => closeDetail() },
    ]);
  });
}

// ---------- swipe helper: left/right swipes, or a plain tap ----------
function swipe(el, onSwipe, onTap) {
  let start = null;
  el.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; start = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  el.addEventListener('pointerup', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    start = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
    else if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && onTap) onTap(e);
  });
  el.addEventListener('pointercancel', () => { start = null; });
}

// ---------- full-screen photo viewer with zoom ----------
const viewer = document.createElement('div');
viewer.className = 'viewer';
viewer.hidden = true;
viewer.innerHTML = `
  <div class="v-stage" id="vStage"><img id="vImg" alt="" draggable="false"></div>
  <button class="v-close" id="vClose" aria-label="Close">×</button>
  <button class="v-nav prev" data-step="-1" aria-label="Previous photo"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
  <button class="v-nav next" data-step="1" aria-label="Next photo"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>
  <div class="v-bottom"><span id="vCount"></span><span class="v-hint" id="vHint"></span><div class="v-thumbs" id="vThumbs"></div></div>`;
document.body.appendChild(viewer);
const V = { imgs: [], i: 0, zoom: false, sync: null };
function openViewer(imgs, i, sync) {
  Object.assign(V, { imgs, i, sync, zoom: false });
  viewer.hidden = false;
  viewer.classList.toggle('single', imgs.length < 2);
  $('#vThumbs').innerHTML = imgs.length > 1 ? imgs.map((u, k) => `<button data-i="${k}"><img src="${esc(u)}" alt=""></button>`).join('') : '';
  $$('#vThumbs button').forEach((b) => b.addEventListener('click', () => viewerShow(+b.dataset.i)));
  viewerShow(i);
  viewer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
}
function viewerShow(i) {
  V.i = (i + V.imgs.length) % V.imgs.length;
  setZoom(false);
  $('#vImg').src = V.imgs[V.i];
  $('#vCount').textContent = V.imgs.length > 1 ? `${V.i + 1} / ${V.imgs.length}` : '';
  $('#vHint').textContent = getLang() === 'ta' ? 'பெரிதாக்க தொடவும்' : 'Tap to zoom';
  $$('#vThumbs button').forEach((b, k) => b.classList.toggle('on', k === V.i));
  if (V.sync) V.sync(V.i);
}
function setZoom(on, e) {
  V.zoom = on;
  const img = $('#vImg');
  viewer.classList.toggle('zoomed', on);
  if (on && e) {
    const r = img.getBoundingClientRect();
    img.style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`;
  }
  img.style.transform = on ? 'scale(2.5)' : '';
}
function closeViewer() { viewer.hidden = true; setZoom(false); }
$('#vClose').addEventListener('click', closeViewer);
$$('.v-nav', viewer).forEach((b) => b.addEventListener('click', () => viewerShow(V.i + +b.dataset.step)));
swipe($('#vStage'), (dir) => { if (!V.zoom && V.imgs.length > 1) viewerShow(V.i + dir); }, (e) => {
  if (e.target === $('#vImg')) setZoom(!V.zoom, e); else if (!V.zoom) closeViewer();
});
// zoomed: move the mouse (or drag a finger) to look around the fabric
$('#vStage').addEventListener('pointermove', (e) => {
  if (!V.zoom || (e.pointerType !== 'mouse' && !e.buttons)) return;
  const img = $('#vImg'), r = $('#vStage').getBoundingClientRect();
  img.style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`;
});
window.addEventListener('keydown', (e) => {
  if (viewer.hidden) return;
  if (e.key === 'Escape') { e.stopImmediatePropagation(); closeViewer(); }
  if (e.key === 'ArrowRight') viewerShow(V.i + 1);
  if (e.key === 'ArrowLeft') viewerShow(V.i - 1);
}, true);

// ---------- bag badge + finish shopping ----------
Bag.onChange(() => {
  const n = Bag.count;
  $('#cartCount').textContent = n;
  $('#finishCount').textContent = n;
  $('#finishBtn').hidden = n === 0;
});

// =====================================================================
// Billing counter: bag review + order → WhatsApp
// =====================================================================
const co = $('#checkout');
const form = { name: '', phone: '', address: '', note: '' };
try { Object.assign(form, JSON.parse(localStorage.getItem('lala-customer') || '{}')); } catch { /* fresh */ }
function renderCheckout() {
  $('#grid').hidden = true; detail.hidden = true; $('#scrPager').hidden = true;
  co.hidden = false;
  $('#scrEyebrow').textContent = `${S.settings.shopName.toUpperCase()} · ${catLabel('billing').toUpperCase()}`;
  $('#scrTitle').textContent = t('yourBag');
  const rows = Bag.items.map((it, i) => ({ it, i, p: findProduct(it.id) })).filter((r) => r.p);
  const total = rows.reduce((s, r) => s + r.p.price * r.it.qty, 0);
  const l = getLang();
  if (!rows.length) {
    co.innerHTML = `<div class="co-empty"><p>${esc(t('empty'))}</p><button class="btn" id="coShop">${esc(t('keepShopping'))}</button></div>`;
    $('#coShop').addEventListener('click', () => enter('sarees'));
    return;
  }
  co.innerHTML = `
    <div class="co-list">
      ${rows.map(({ it, i, p }) => `
        <div class="co-row">
          <img src="${productImage(p)}" alt="">
          <div class="co-name"><b>${esc(l === 'ta' && p.nameTa ? p.nameTa : p.name)}</b><span>${it.size ? `${esc(t('size'))}: ${esc(it.size)} · ` : ''}${money(p.price)}</span></div>
          <div class="qty"><button data-i="${i}" data-q="-1" aria-label="Less">−</button><span>${it.qty}</span><button data-i="${i}" data-q="1" aria-label="More">+</button></div>
          <b class="co-sum">${money(p.price * it.qty)}</b>
          <button class="co-rm" data-rm="${i}" aria-label="${esc(t('remove'))}">×</button>
        </div>`).join('')}
    </div>
    <div class="co-side">
      <div class="co-total"><span>${esc(t('subtotal'))} · ${Bag.count} ${esc(t('items'))}</span><b>${money(total)}</b></div>
      <p class="co-note">${esc(t('delivery'))}</p>
      <form class="co-form" id="coForm" novalidate>
        <input name="name" autocomplete="name" placeholder="${esc(t('name'))}" value="${esc(form.name)}" required>
        <input name="phone" autocomplete="tel" inputmode="tel" placeholder="${esc(t('phone'))}" value="${esc(form.phone)}" required>
        <textarea name="address" autocomplete="street-address" rows="2" placeholder="${esc(t('address'))}">${esc(form.address)}</textarea>
        <input name="note" placeholder="${esc(t('note'))}" value="${esc(form.note)}">
        <p class="co-err" id="coErr"></p>
        ${S.settings.whatsapp
          ? `<button class="btn wa big" type="submit" id="coPlace">${WA_ICON}<span>${esc(t('orderWa'))}</span></button><p class="co-wa-note">${esc(t('waHow'))}</p>`
          : `<button class="btn primary" type="submit" id="coPlace">${esc(t('placeOrder'))}</button>`}
      </form>
    </div>`;
  $$('.co-row .qty button', co).forEach((b) => b.addEventListener('click', () => { const it = Bag.items[+b.dataset.i], p = findProduct(it.id); Bag.setQty(+b.dataset.i, Math.min(it.qty + +b.dataset.q, p && p.stock > 0 ? p.stock : 20)); renderCheckout(); }));
  $$('.co-rm', co).forEach((b) => b.addEventListener('click', () => { Bag.remove(+b.dataset.rm); renderCheckout(); }));
  const f = $('#coForm');
  f.addEventListener('input', () => { for (const k of Object.keys(form)) form[k] = f.elements[k].value; });
  f.addEventListener('submit', submitOrder);
}
async function submitOrder(e) {
  e.preventDefault();
  const err = $('#coErr');
  const customer = { ...form };
  if (!customer.name.trim() || !/^[+\d][\d\s-]{6,}$/.test(customer.phone.trim())) { err.textContent = t('needDetails'); return; }
  err.textContent = '';
  localStorage.setItem('lala-customer', JSON.stringify(customer));
  const btn = $('#coPlace'); const label = btn.innerHTML; btn.disabled = true; btn.textContent = t('placing');
  // Phones: go straight into the WhatsApp app. Computers: open WhatsApp (Desktop/Web) in a new
  // tab, opened now inside the click so pop-up blockers allow it.
  const win = S.settings.whatsapp && !IS_PHONE ? window.open('', '_blank') : null;
  try {
    const order = await placeOrder({ items: Bag.items, customer, lang: getLang() });
    const text = whatsappText(order, customer, S.settings.shopName, getLang(), location.origin + location.pathname);
    const num = order.whatsapp, msg = encodeURIComponent(text);
    // wa.me: the fallback link (a real tap on it opens the app straight away)
    const wa = num ? `https://wa.me/${num}?text=${msg}` : '';
    // computers: straight into the chat on WhatsApp Web, no "Continue to chat" page
    const waWeb = num ? `https://web.whatsapp.com/send?phone=${num}&text=${msg}` : '';
    if (win) { if (waWeb) win.location.href = waWeb; else win.close(); }
    Bag.clear();
    co.innerHTML = `
      <div class="done-card">
        <div class="tick">✓</div>
        <h3>${esc(t('thanks'))}</h3>
        <p>${esc(t('orderNo'))} <b>${esc(order.id)}</b> · ${money(order.total)}</p>
        ${wa ? `<p class="co-wa-note">${esc(t('waAgain'))}</p><a class="btn wa big" href="${esc(IS_PHONE ? wa : waWeb)}" target="_blank" rel="noopener">${WA_ICON}<span>${esc(t('sendWa'))}</span></a>` : ''}
        <button class="btn" id="coMore">${esc(t('keepShopping'))}</button>
      </div>`;
    $('#coMore').addEventListener('click', () => enter('sarees'));
    const cust = customer.name.trim().split(' ')[0];
    speak(() => line(wa ? 'ordered' : 'orderedNoWa', { cust, id: order.id }));
    if (num && IS_PHONE) openWhatsAppApp(`whatsapp://send?phone=${num}&text=${msg}`, wa);
  } catch (ex) {
    if (win) win.close();
    btn.disabled = false; btn.innerHTML = label;
    err.textContent = ex.message;
  }
}

/** Phones: open the WhatsApp app itself with the order typed in. If the app does not open
 *  (not installed, or the browser refused), fall back to wa.me after a moment. */
function openWhatsAppApp(appUrl, webUrl) {
  let left = false;
  const gone = () => { left = true; };
  // when WhatsApp opens, the browser page goes to the background
  document.addEventListener('visibilitychange', gone, { once: true });
  window.addEventListener('pagehide', gone, { once: true });
  setTimeout(() => { location.href = appUrl; }, 300);
  setTimeout(() => {
    document.removeEventListener('visibilitychange', gone);
    window.removeEventListener('pagehide', gone);
    if (!left && document.visibilityState === 'visible') location.href = webUrl;
  }, 2200);
}

// ---------- toast ----------
let toastT;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2200); }

// =====================================================================
// 3D walk & 360 view (from the entrance)
// =====================================================================
const b3d = $('#btn3d'), b360 = $('#btn360');
function exitModes() {
  if (!body.classList.contains('exploring')) return;
  body.classList.remove('exploring');
  b3d.setAttribute('aria-pressed', false);
  b360.setAttribute('aria-pressed', false);
}
b3d.addEventListener('click', () => {
  const on = b3d.getAttribute('aria-pressed') !== 'true';
  b360.setAttribute('aria-pressed', false);
  b3d.setAttribute('aria-pressed', on);
  body.classList.toggle('exploring', on);
  $('#exploreHint').firstChild.textContent = 'Drag to look around · Scroll / W A S D to walk · ';
  showroom.setExplore(on);
});
b360.addEventListener('click', () => {
  const on = b360.getAttribute('aria-pressed') !== 'true';
  b3d.setAttribute('aria-pressed', false);
  b360.setAttribute('aria-pressed', on);
  body.classList.toggle('exploring', on);
  $('#exploreHint').firstChild.textContent = '360° view · Drag to spin · Scroll to zoom · ';
  showroom.set360(on);
});
const leave = () => { exitModes(); showroom.reset(); };
$('#exitExplore').addEventListener('click', leave);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && body.classList.contains('exploring')) leave(); });

// ---------- shared product link: index.html?p=<id> opens that product at its table ----------
{
  const id = new URLSearchParams(location.search).get('p');
  const p = id && findProduct(id);
  if (p) setTimeout(() => showProduct(p), 900);
}
